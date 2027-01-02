import { badRequest, conflict, notFound } from "../../common/errors.js";
import { prisma as defaultPrisma } from "../../db/prisma.js";
import { cancelReservationSchema, createSeatHoldSchema } from "./validator.js";

export const HOLD_DURATION_MINUTES = 10;
export const CONFIRMED_CANCELLATION_DEADLINE_HOURS = 2;
export const EXPIRATION_BATCH_SIZE = 500;
export const EXPIRATION_ADVISORY_LOCK_KEY = "railbondhu:reservation-expiration";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseServiceDateParts(serviceDate) {
  const match = DATE_PATTERN.exec(serviceDate);
  if (!match) {
    throw badRequest("Service date must be in YYYY-MM-DD format.", "VALIDATION_ERROR");
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const isValid =
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day;

  if (!isValid) {
    throw badRequest("Service date must be a valid calendar date.", "VALIDATION_ERROR");
  }

  return { year, month, day, utcDate };
}

function normalizeServiceDate(serviceDate) {
  const { utcDate } = parseServiceDateParts(serviceDate);
  return utcDate;
}

function formatServiceDate(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function calculateDepartureInstant({
  serviceDate,
  departureTime,
  departureDayOffset,
}) {
  if (
    !(serviceDate instanceof Date) ||
    Number.isNaN(serviceDate.getTime()) ||
    !(departureTime instanceof Date) ||
    Number.isNaN(departureTime.getTime()) ||
    !Number.isInteger(departureDayOffset)
  ) {
    throw new TypeError("Invalid departure date, time, or day offset.");
  }

  const departureDate = new Date(
    Date.UTC(
      serviceDate.getUTCFullYear(),
      serviceDate.getUTCMonth(),
      serviceDate.getUTCDate() + departureDayOffset,
    ),
  );

  return new Date(
    departureDate.getTime() +
      departureTime.getUTCHours() * 60 * 60 * 1000 +
      departureTime.getUTCMinutes() * 60 * 1000 +
      departureTime.getUTCSeconds() * 1000 +
      departureTime.getUTCMilliseconds(),
  );
}

export function calculateCancellationDeadline(departureInstant) {
  return new Date(
    departureInstant.getTime() -
      CONFIRMED_CANCELLATION_DEADLINE_HOURS * 60 * 60 * 1000,
  );
}

export function calculateHoldExpiresAt(now = new Date(), minutes = HOLD_DURATION_MINUTES) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) {
    throw new TypeError("now must be a valid Date.");
  }
  if (!Number.isInteger(minutes) || minutes <= 0) {
    throw new TypeError("minutes must be a positive integer.");
  }

  return new Date(now.getTime() + minutes * 60 * 1000);
}

function validationError(error) {
  const message = error.issues.map((issue) => issue.message).join(" ");
  return badRequest(message, "VALIDATION_ERROR");
}

function isRecord(value) {
  return typeof value === "object" && value !== null;
}

function toErrorRecord(error) {
  const records = [];
  const queue = [error];
  const seen = new Set();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!isRecord(current) || seen.has(current)) continue;
    seen.add(current);
    records.push(current);

    if (isRecord(current.cause)) queue.push(current.cause);
    if (isRecord(current.driverAdapterError)) queue.push(current.driverAdapterError);
    if (isRecord(current.originalError)) queue.push(current.originalError);
    if (isRecord(current.error)) queue.push(current.error);
  }

  return records;
}

function isSeatReservationExclusionConflict(error) {
  return (
    error?.code === "P2039" &&
    error?.meta?.driverAdapterError?.cause?.code === "23P01"
  );
}

function mapSeatReservationWriteError(error) {
  if (error?.name === "AppError") {
    return error;
  }

  if (isSeatReservationExclusionConflict(error)) {
    return conflict(
      "This seat is already reserved for the selected segment.",
      "SEAT_RESERVATION_CONFLICT",
    );
  }

  // Unresolved: only the verified P2039 + driverAdapterError.cause.code=23P01
  // shape is mapped. Other exclusion/error shapes remain unmapped until observed.
  return error;
}

async function assertScheduleExists(tx, scheduleId) {
  const schedule = await tx.trainSchedule.findUnique({
    where: { id: scheduleId },
    select: { id: true, isActive: true },
  });

  if (!schedule || !schedule.isActive) {
    throw notFound("Train schedule not found.");
  }
}

async function assertSeatBelongsToSchedule(tx, { scheduleId, seatId }) {
  const seat = await tx.seat.findFirst({
    where: { id: seatId, scheduleId },
    select: { id: true, isActive: true },
  });

  if (!seat || !seat.isActive) {
    throw notFound("Seat not found for the selected schedule.");
  }
}

async function assertUserExists(tx, userId) {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });

  if (!user) {
    throw notFound("User not found.");
  }
}

async function assertStopsBelongToSchedule(tx, { scheduleId, fromStopOrder, toStopOrder }) {
  const stops = await tx.trainStop.findMany({
    where: {
      scheduleId,
      stopOrder: { in: [fromStopOrder, toStopOrder] },
    },
    select: { stopOrder: true },
  });

  const found = new Set(stops.map((stop) => stop.stopOrder));
  if (!found.has(fromStopOrder) || !found.has(toStopOrder)) {
    throw badRequest(
      "Origin or destination stop was not found for the selected schedule.",
      "VALIDATION_ERROR",
    );
  }
}

export async function createSeatHold(input, deps = {}) {
  const parsed = createSeatHoldSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  const { scheduleId, seatId, userId, serviceDate, fromStopOrder, toStopOrder } = parsed.data;
  const db = deps.prisma ?? defaultPrisma;
  const now = typeof deps.now === "function" ? deps.now() : new Date();
  const holdExpiresAt = calculateHoldExpiresAt(now, HOLD_DURATION_MINUTES);
  const normalizedServiceDate = normalizeServiceDate(serviceDate);

  try {
    const reservation = await db.$transaction(async (tx) => {
      await assertScheduleExists(tx, scheduleId);
      await assertSeatBelongsToSchedule(tx, { scheduleId, seatId });
      await assertUserExists(tx, userId);
      await assertStopsBelongToSchedule(tx, { scheduleId, fromStopOrder, toStopOrder });

      await tx.seatReservation.updateMany({
        where: {
          scheduleId,
          seatId,
          serviceDate: normalizedServiceDate,
          status: "HELD",
          holdExpiresAt: { lte: now },
        },
        data: { status: "EXPIRED" },
      });

      return tx.seatReservation.create({
        data: {
          scheduleId,
          seatId,
          userId,
          serviceDate: normalizedServiceDate,
          fromStopOrder,
          toStopOrder,
          status: "HELD",
          holdExpiresAt,
        },
        select: {
          id: true,
          scheduleId: true,
          seatId: true,
          userId: true,
          serviceDate: true,
          fromStopOrder: true,
          toStopOrder: true,
          status: true,
          holdExpiresAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    });

    return {
      ...reservation,
      serviceDate: formatServiceDate(reservation.serviceDate),
    };
  } catch (error) {
    throw mapSeatReservationWriteError(error);
  }
}

export async function expireHeldReservations(input = {}, deps = {}) {
  const batchSize =
    input.batchSize === undefined ? EXPIRATION_BATCH_SIZE : input.batchSize;

  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 10000) {
    throw badRequest("Batch size must be an integer between 1 and 10000.", "VALIDATION_ERROR");
  }

  const db = deps.prisma ?? defaultPrisma;

  return db.$transaction(async (tx) => {
    const lockRows = await tx.$queryRaw`
      SELECT pg_try_advisory_xact_lock(
        hashtext(${EXPIRATION_ADVISORY_LOCK_KEY})
      ) AS acquired
    `;

    if (lockRows[0]?.acquired !== true) {
      return {
        lockAcquired: false,
        processed: 0,
        expiredReservationIds: [],
      };
    }

    const expiredReservations = await tx.$queryRaw`
      WITH candidates AS (
        SELECT "id"
        FROM "SeatReservation"
        WHERE "status" = 'HELD'
          AND "bookingId" IS NULL
          AND "holdExpiresAt" IS NOT NULL
          AND "holdExpiresAt" <= clock_timestamp()
        ORDER BY "holdExpiresAt", "id"
        LIMIT ${batchSize}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "SeatReservation" AS reservation
      SET
        "status" = 'EXPIRED',
        "updatedAt" = clock_timestamp()
      FROM candidates
      WHERE reservation."id" = candidates."id"
        AND reservation."status" = 'HELD'
        AND reservation."bookingId" IS NULL
        AND reservation."holdExpiresAt" IS NOT NULL
        AND reservation."holdExpiresAt" <= clock_timestamp()
      RETURNING reservation."id"
    `;

    return {
      lockAcquired: true,
      processed: expiredReservations.length,
      expiredReservationIds: expiredReservations.map((reservation) => reservation.id),
    };
  });
}

export async function cancelReservation(input, deps = {}) {
  const parsed = cancelReservationSchema.safeParse(input);
  if (!parsed.success) {
    throw validationError(parsed.error);
  }

  const { reservationId, userId } = parsed.data;
  const db = deps.prisma ?? defaultPrisma;
  const now = typeof deps.now === "function" ? deps.now : () => new Date();

  return db.$transaction(async (tx) => {
    const reservation = await tx.seatReservation.findUnique({
      where: { id: reservationId },
      select: {
        id: true,
        userId: true,
        bookingId: true,
        scheduleId: true,
        serviceDate: true,
        status: true,
        holdExpiresAt: true,
        fromStopOrder: true,
        fromStop: {
          select: {
            departureTime: true,
            departureDayOffset: true,
          },
        },
      },
    });

    if (!reservation || reservation.userId !== userId) {
      throw notFound("Reservation not found.");
    }

    let where;

    if (reservation.status === "HELD") {
      if (reservation.bookingId !== null) {
        throw conflict("Reservation is no longer available.", "RESERVATION_UNAVAILABLE");
      }

      where = {
        id: reservationId,
        userId,
        status: "HELD",
        bookingId: null,
      };
    } else if (reservation.status === "CONFIRMED") {
      if (reservation.bookingId === null) {
        throw conflict("Reservation is no longer available.", "RESERVATION_UNAVAILABLE");
      }

      const lockedReservationRows = await tx.$queryRaw`
        SELECT
          reservation."id",
          reservation."userId",
          reservation."bookingId",
          reservation."scheduleId",
          reservation."serviceDate",
          reservation."status",
          reservation."fromStopOrder",
          origin_stop."departureTime",
          origin_stop."departureDayOffset"
        FROM "SeatReservation" AS reservation
        JOIN "TrainStop" AS origin_stop
          ON origin_stop."scheduleId" = reservation."scheduleId"
         AND origin_stop."stopOrder" = reservation."fromStopOrder"
        WHERE reservation."id" = ${reservationId}
          AND reservation."userId" = ${userId}
          AND reservation."status" = 'CONFIRMED'
          AND reservation."bookingId" = ${reservation.bookingId}
        FOR UPDATE OF reservation
      `;

      const lockedReservation = lockedReservationRows[0];

      if (!lockedReservation) {
        throw conflict("Reservation is no longer available.", "RESERVATION_UNAVAILABLE");
      }

      const databaseNowRows = await tx.$queryRaw`
        SELECT clock_timestamp() AS "databaseNow"
      `;
      const databaseNow = databaseNowRows[0]?.databaseNow;

      if (!(databaseNow instanceof Date) || Number.isNaN(databaseNow.getTime())) {
        throw conflict("Reservation is no longer available.", "RESERVATION_UNAVAILABLE");
      }

      const departureInstant = calculateDepartureInstant({
        serviceDate: lockedReservation.serviceDate,
        departureTime: lockedReservation.departureTime,
        departureDayOffset: lockedReservation.departureDayOffset,
      });
      const cancellationDeadline = calculateCancellationDeadline(departureInstant);

      if (databaseNow.getTime() >= cancellationDeadline.getTime()) {
        throw conflict(
          "Reservation cancellation deadline has passed.",
          "RESERVATION_CANCELLATION_DEADLINE_PASSED",
        );
      }

      const count = await tx.$executeRaw`
        UPDATE "SeatReservation" AS reservation
        SET "status" = 'CANCELLED', "updatedAt" = clock_timestamp()
        FROM "TrainStop" AS origin_stop
        WHERE reservation."id" = ${reservationId}
          AND reservation."userId" = ${userId}
          AND reservation."status" = 'CONFIRMED'
          AND reservation."bookingId" = ${reservation.bookingId}
          AND origin_stop."scheduleId" = reservation."scheduleId"
          AND origin_stop."stopOrder" = reservation."fromStopOrder"
          AND (
            reservation."serviceDate"
            + (origin_stop."departureDayOffset" * INTERVAL '1 day')
            + CAST(origin_stop."departureTime" AS interval)
            - INTERVAL '2 hours'
          ) > clock_timestamp()
      `;

      if (count !== 1) {
        throw conflict("Reservation is no longer available.", "RESERVATION_UNAVAILABLE");
      }

      const updatedReservation = await tx.seatReservation.findUnique({
        where: { id: reservationId },
        select: {
          id: true,
          scheduleId: true,
          seatId: true,
          userId: true,
          bookingId: true,
          serviceDate: true,
          fromStopOrder: true,
          toStopOrder: true,
          status: true,
          holdExpiresAt: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      if (!updatedReservation) {
        throw conflict("Reservation is no longer available.", "RESERVATION_UNAVAILABLE");
      }

      return {
        ...updatedReservation,
        serviceDate: formatServiceDate(updatedReservation.serviceDate),
      };
    } else if (reservation.status === "CANCELLED") {
      throw conflict("Reservation is already cancelled.", "RESERVATION_ALREADY_CANCELLED");
    } else if (reservation.status === "EXPIRED") {
      throw conflict("Expired reservations cannot be cancelled.", "RESERVATION_CANCELLATION_NOT_ALLOWED");
    } else {
      throw conflict("Reservation cannot be cancelled.", "RESERVATION_CANCELLATION_NOT_ALLOWED");
    }

    const { count } = await tx.seatReservation.updateMany({
      where,
      data: { status: "CANCELLED" },
    });

    if (count !== 1) {
      throw conflict("Reservation is no longer available.", "RESERVATION_UNAVAILABLE");
    }

    const updatedReservation = await tx.seatReservation.findUnique({
      where: { id: reservationId },
      select: {
        id: true,
        scheduleId: true,
        seatId: true,
        userId: true,
        bookingId: true,
        serviceDate: true,
        fromStopOrder: true,
        toStopOrder: true,
        status: true,
        holdExpiresAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!updatedReservation) {
      throw conflict("Reservation is no longer available.", "RESERVATION_UNAVAILABLE");
    }

    return {
      ...updatedReservation,
      serviceDate: formatServiceDate(updatedReservation.serviceDate),
    };
  });
}
