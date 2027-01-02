import { createId as defaultCreateId } from "@paralleldrive/cuid2";

import { badRequest, conflict, notFound } from "../../common/errors.js";
import { prisma as defaultPrisma } from "../../db/prisma.js";
import { confirmBookingSchema } from "./validator.js";

export const MAX_BOOKING_REFERENCE_RETRIES = 3;

const BOOKING_REFERENCE_INDEX = "Booking_bookingReference_key";

function formatServiceDate(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// Rebuilds a DB DATE value as UTC midnight, mirroring the reservation
// service's date normalization so comparisons and writes are consistent.
function normalizeServiceDate(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function validationError(error) {
  const message = error.issues.map((issue) => issue.message).join(" ");
  return badRequest(message, "VALIDATION_ERROR");
}

// Fail-closed classifier: only the verified adapter error shapes for the
// Booking_bookingReference_key unique constraint count as a retryable
// booking reference collision. Every other P2002 (Booking_pkey,
// Passenger_seatReservationId_key, unknown shapes) is NOT retried.
function isBookingReferenceCollision(error) {
  if (error?.code !== "P2002") return false;

  const constraint = error?.meta?.driverAdapterError?.cause?.constraint;

  if (constraint?.index === BOOKING_REFERENCE_INDEX) return true;

  if (Array.isArray(constraint?.fields)) {
    return constraint.fields.length === 1 && constraint.fields[0] === "bookingReference";
  }

  return false;
}

async function runConfirmationAttempt({ db, userId, sortedReservationIds, passengers, nowFn, createId }) {
  return db.$transaction(async (tx) => {
    // Fresh timestamp per transaction attempt: a hold may expire while earlier
    // attempts were busy (e.g. booking reference collisions), so each attempt
    // must re-evaluate expiry with its own current time.
    const attemptNow = nowFn();

    // Advisory pre-read: precise error messages only. Concurrency safety is
    // enforced authoritatively by the conditional updateMany + count check.
    const reservations = await tx.seatReservation.findMany({
      where: { id: { in: sortedReservationIds } },
      select: {
        id: true,
        userId: true,
        scheduleId: true,
        serviceDate: true,
        status: true,
        holdExpiresAt: true,
        bookingId: true,
      },
    });

    const byId = new Map(reservations.map((row) => [row.id, row]));

    // Missing and foreign-owned ids produce the identical, non-disclosing 404.
    for (const reservationId of sortedReservationIds) {
      const row = byId.get(reservationId);
      if (!row || row.userId !== userId) {
        throw notFound("One or more reservations could not be found.");
      }
    }

    // Only the caller's own rows are described precisely (safe to disclose).
    for (const row of reservations) {
      const unavailable =
        row.status !== "HELD" ||
        row.holdExpiresAt === null ||
        row.holdExpiresAt.getTime() <= attemptNow.getTime() ||
        row.bookingId !== null;

      if (unavailable) {
        throw conflict("Reservation is no longer available.", "RESERVATION_UNAVAILABLE");
      }
    }

    const scheduleId = reservations[0].scheduleId;
    const serviceDate = normalizeServiceDate(reservations[0].serviceDate);
    const serviceDateMs = serviceDate.getTime();

    for (const row of reservations) {
      if (
        row.scheduleId !== scheduleId ||
        normalizeServiceDate(row.serviceDate).getTime() !== serviceDateMs
      ) {
        throw badRequest(
          "All reservations must be for the same schedule and service date.",
          "VALIDATION_ERROR",
        );
      }
    }

    const booking = await tx.booking.create({
      data: {
        bookingReference: `RB-${createId()}`,
        userId,
        scheduleId,
        serviceDate,
        status: "CONFIRMED",
      },
      select: {
        id: true,
        bookingReference: true,
        status: true,
        scheduleId: true,
        serviceDate: true,
        createdAt: true,
      },
    });

    // Authoritative atomic claim. Under READ COMMITTED a concurrent
    // confirmation that committed first makes these rows stop matching the
    // WHERE (bookingId no longer NULL, status no longer HELD), so our count
    // comes back short and the whole transaction rolls back.
    // claimNow is obtained fresh here — never a timestamp carried over from a
    // previous retry attempt — so the expiry predicate cannot be stale.
    const claimNow = nowFn();
    const { count } = await tx.seatReservation.updateMany({
      where: {
        id: { in: sortedReservationIds },
        userId,
        scheduleId,
        serviceDate,
        status: "HELD",
        holdExpiresAt: { gt: claimNow },
        bookingId: null,
      },
      data: {
        bookingId: booking.id,
        status: "CONFIRMED",
        holdExpiresAt: null,
      },
    });

    if (count !== sortedReservationIds.length) {
      throw conflict("Reservation is no longer available.", "RESERVATION_UNAVAILABLE");
    }

    // Runs only after the claim, because the composite Passenger FK requires
    // SeatReservation.bookingId to already point at this Booking.
    await tx.passenger.createMany({
      data: passengers.map((passenger) => ({
        bookingId: booking.id,
        seatReservationId: passenger.seatReservationId,
        fullName: passenger.fullName,
        age: passenger.age,
      })),
    });

    return { booking, scheduleId, serviceDate };
  });
}

export async function confirmBooking(input, deps = {}) {
  const { userId, ...body } = input ?? {};

  const parsed = confirmBookingSchema.safeParse(body);
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  if (typeof userId !== "string" || userId.trim() === "") {
    throw badRequest("User ID is required.", "VALIDATION_ERROR");
  }

  const db = deps.prisma ?? defaultPrisma;
  // Keep the clock as a function so every attempt (and the claim inside it)
  // obtains a fresh timestamp; deterministic tests inject a stub.
  const nowFn = typeof deps.now === "function" ? deps.now : () => new Date();
  const createId = typeof deps.createId === "function" ? deps.createId : defaultCreateId;
  const sortedReservationIds = [...parsed.data.reservationIds].sort();

  for (let attempt = 0; attempt <= MAX_BOOKING_REFERENCE_RETRIES; attempt += 1) {
    try {
      const result = await runConfirmationAttempt({
        db,
        userId,
        sortedReservationIds,
        passengers: parsed.data.passengers,
        nowFn,
        createId,
      });

      return {
        id: result.booking.id,
        bookingReference: result.booking.bookingReference,
        status: result.booking.status,
        scheduleId: result.booking.scheduleId,
        serviceDate: formatServiceDate(result.booking.serviceDate),
        createdAt: result.booking.createdAt,
        reservationIds: sortedReservationIds,
        passengers: parsed.data.passengers.map((passenger) => ({
          seatReservationId: passenger.seatReservationId,
          fullName: passenger.fullName,
          age: passenger.age,
        })),
      };
    } catch (error) {
      if (error?.name === "AppError") {
        throw error;
      }

      if (isBookingReferenceCollision(error)) {
        if (attempt < MAX_BOOKING_REFERENCE_RETRIES) {
          // Fresh RB- reference is generated inside the next attempt.
          continue;
        }

        throw conflict(
          "Booking reference could not be generated. Please try again.",
          "BOOKING_REFERENCE_CONFLICT",
        );
      }

      throw error;
    }
  }
}
