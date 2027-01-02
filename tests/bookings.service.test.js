import { describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {},
}));

vi.mock("../src/db/prisma.js", () => ({
  prisma: prismaMock,
}));

import { notFound } from "../src/common/errors.js";
import { confirmBooking } from "../src/modules/bookings/service.js";

const NOW = new Date("2026-12-30T10:00:00.000Z");
const SERVICE_DATE = new Date("2026-12-30T00:00:00.000Z");
const HOLD_EXPIRES_AT = new Date("2026-12-30T10:10:00.000Z");
const USER_ID = "user-1";

function buildReservation(overrides = {}) {
  return {
    id: "res-1",
    userId: USER_ID,
    scheduleId: "schedule-1",
    serviceDate: SERVICE_DATE,
    status: "HELD",
    holdExpiresAt: HOLD_EXPIRES_AT,
    bookingId: null,
    ...overrides,
  };
}

function buildPassenger(index, overrides = {}) {
  const id = `res-${index + 1}`;
  return {
    seatReservationId: id,
    fullName: `Passenger ${index + 1}`,
    age: 25 + index,
    ...overrides,
  };
}

function p2002Error(constraint, table = "Booking") {
  const error = new Error("Unique constraint failed");
  error.code = "P2002";
  error.meta = {
    modelName: table,
    driverAdapterError: {
      cause: { kind: "UniqueConstraintViolation", table, constraint },
    },
  };
  return error;
}

function setup({ reservations = [], createId } = {}) {
  const tx = {
    seatReservation: {
      findMany: vi.fn().mockResolvedValue(reservations),
      updateMany: vi.fn().mockResolvedValue({ count: reservations.length }),
    },
    booking: { create: vi.fn() },
    passenger: {
      createMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };

  tx.booking.create.mockImplementation(async ({ data }) => ({
    id: "booking-1",
    bookingReference: data.bookingReference,
    status: data.status,
    scheduleId: data.scheduleId,
    serviceDate: data.serviceDate,
    createdAt: NOW,
  }));

  const $transaction = vi.fn((fn) => fn(tx));

  let sequence = 0;
  const deps = {
    prisma: { $transaction },
    now: () => NOW,
    createId: createId ?? vi.fn(() => `cuid-${++sequence}`),
  };

  return { tx, $transaction, deps };
}

function singleReservationInput(overrides = {}) {
  return {
    userId: USER_ID,
    reservationIds: ["res-1"],
    passengers: [buildPassenger(0, { fullName: "Rahim Ahmed" })],
    ...overrides,
  };
}

function multiReservationInput() {
  return {
    userId: USER_ID,
    reservationIds: ["res-2", "res-1"],
    passengers: [
      buildPassenger(0, { fullName: "Rahim Ahmed" }),
      buildPassenger(1, { fullName: "Karim Ahmed", age: 30 }),
    ],
  };
}

function twoReservations() {
  return [buildReservation({ id: "res-1" }), buildReservation({ id: "res-2" })];
}

async function captureError(promise) {
  try {
    await promise;
    return null;
  } catch (error) {
    return error;
  }
}

describe("confirmBooking", () => {
  describe("successful confirmation", () => {
    it("confirms a single reservation and returns the booking result", async () => {
      const { tx, deps } = setup({ reservations: [buildReservation()] });

      const result = await confirmBooking(singleReservationInput(), deps);

      expect(result).toEqual({
        id: "booking-1",
        bookingReference: "RB-cuid-1",
        status: "CONFIRMED",
        scheduleId: "schedule-1",
        serviceDate: "2026-12-30",
        createdAt: NOW,
        reservationIds: ["res-1"],
        passengers: [
          { seatReservationId: "res-1", fullName: "Rahim Ahmed", age: 25 },
        ],
      });

      expect(tx.seatReservation.findMany).toHaveBeenCalledTimes(1);
      expect(tx.booking.create).toHaveBeenCalledTimes(1);
      expect(tx.seatReservation.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.passenger.createMany).toHaveBeenCalledTimes(1);
    });

    it("confirms multiple reservations with one passenger each", async () => {
      const { tx, deps } = setup({ reservations: twoReservations() });

      const result = await confirmBooking(multiReservationInput(), deps);

      expect(result.reservationIds).toEqual(["res-1", "res-2"]);
      expect(result.passengers).toEqual([
        { seatReservationId: "res-1", fullName: "Rahim Ahmed", age: 25 },
        { seatReservationId: "res-2", fullName: "Karim Ahmed", age: 30 },
      ]);

      expect(tx.passenger.createMany).toHaveBeenCalledWith({
        data: [
          { bookingId: "booking-1", seatReservationId: "res-1", fullName: "Rahim Ahmed", age: 25 },
          { bookingId: "booking-1", seatReservationId: "res-2", fullName: "Karim Ahmed", age: 30 },
        ],
      });
    });

    it("generates an RB- prefixed reference from the injected createId", async () => {
      const createId = vi.fn().mockReturnValueOnce("fixedcuidvalue");
      const { deps } = setup({ reservations: [buildReservation()], createId });

      const result = await confirmBooking(singleReservationInput(), deps);

      expect(createId).toHaveBeenCalledTimes(1);
      expect(result.bookingReference).toBe("RB-fixedcuidvalue");
    });

    it("derives scheduleId and serviceDate from the database rows, not the request", async () => {
      const { tx, deps } = setup({ reservations: [buildReservation()] });

      const result = await confirmBooking(
        singleReservationInput({
          scheduleId: "client-supplied-schedule",
          serviceDate: "1999-01-01",
          bookingId: "client-supplied-booking",
          bookingReference: "RB-client-supplied",
        }),
        deps,
      );

      expect(tx.booking.create).toHaveBeenCalledWith({
        data: {
          bookingReference: "RB-cuid-1",
          userId: USER_ID,
          scheduleId: "schedule-1",
          serviceDate: SERVICE_DATE,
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

      expect(result.scheduleId).toBe("schedule-1");
      expect(result.serviceDate).toBe("2026-12-30");
      expect(result).not.toHaveProperty("userId");
      expect(result).not.toHaveProperty("bookingId");
      expect(result.bookingReference).toBe("RB-cuid-1");
    });

    it("creates passenger rows containing only the four approved fields", async () => {
      const { tx, deps } = setup({ reservations: twoReservations() });

      await confirmBooking(multiReservationInput(), deps);

      const rows = tx.passenger.createMany.mock.calls[0][0].data;
      expect(rows).toHaveLength(2);
      for (const row of rows) {
        expect(Object.keys(row).sort()).toEqual([
          "age",
          "bookingId",
          "fullName",
          "seatReservationId",
        ]);
      }
    });

    it("runs findMany, booking.create, updateMany, then passenger.createMany in order", async () => {
      const { tx, deps } = setup({ reservations: twoReservations() });

      await confirmBooking(multiReservationInput(), deps);

      const order = [
        tx.seatReservation.findMany.mock.invocationCallOrder[0],
        tx.booking.create.mock.invocationCallOrder[0],
        tx.seatReservation.updateMany.mock.invocationCallOrder[0],
        tx.passenger.createMany.mock.invocationCallOrder[0],
      ];

      for (let index = 1; index < order.length; index += 1) {
        expect(order[index]).toBeGreaterThan(order[index - 1]);
      }
    });
  });

  describe("validation and ownership", () => {
    it("rejects an invalid request without opening a transaction", async () => {
      const { $transaction, deps } = setup();

      const error = await captureError(
        confirmBooking({ userId: USER_ID, reservationIds: [], passengers: [] }, deps),
      );

      expect(error).toMatchObject({ name: "AppError", status: 400, code: "VALIDATION_ERROR" });
      expect($transaction).not.toHaveBeenCalled();
    });

    it("rejects a missing server-supplied userId", async () => {
      const { $transaction, deps } = setup();

      const error = await captureError(
        confirmBooking({ reservationIds: ["res-1"], passengers: [buildPassenger(0)] }, deps),
      );

      expect(error).toMatchObject({ name: "AppError", status: 400, code: "VALIDATION_ERROR" });
      expect($transaction).not.toHaveBeenCalled();
    });

    it("returns 404 when a requested reservation does not exist", async () => {
      const { tx, deps } = setup({ reservations: [] });

      const error = await captureError(confirmBooking(singleReservationInput(), deps));

      expect(error).toMatchObject({
        name: "AppError",
        status: 404,
        code: "NOT_FOUND",
        message: "One or more reservations could not be found.",
      });
      expect(tx.booking.create).not.toHaveBeenCalled();
    });

    it("returns 404 when a requested reservation belongs to another user", async () => {
      const { tx, deps } = setup({
        reservations: [buildReservation({ userId: "someone-else" })],
      });

      const error = await captureError(confirmBooking(singleReservationInput(), deps));

      expect(error).toMatchObject({
        name: "AppError",
        status: 404,
        code: "NOT_FOUND",
        message: "One or more reservations could not be found.",
      });
      expect(tx.booking.create).not.toHaveBeenCalled();
    });

    it("returns identical 404 errors for missing and foreign-owned reservations", async () => {
      const missing = setup({ reservations: [] });
      const missingError = await captureError(
        confirmBooking(singleReservationInput(), missing.deps),
      );

      const foreign = setup({
        reservations: [buildReservation({ userId: "someone-else" })],
      });
      const foreignError = await captureError(
        confirmBooking(singleReservationInput(), foreign.deps),
      );

      expect(missingError).toBeTruthy();
      expect(foreignError).toBeTruthy();
      expect({
        status: foreignError.status,
        code: foreignError.code,
        message: foreignError.message,
      }).toEqual({
        status: missingError.status,
        code: missingError.code,
        message: missingError.message,
      });
    });

    it("returns 409 when a reservation is not HELD", async () => {
      const { deps } = setup({
        reservations: [buildReservation({ status: "CONFIRMED" })],
      });

      const error = await captureError(confirmBooking(singleReservationInput(), deps));

      expect(error).toMatchObject({
        name: "AppError",
        status: 409,
        code: "RESERVATION_UNAVAILABLE",
        message: "Reservation is no longer available.",
      });
    });

    it("returns 409 when a reservation hold has expired", async () => {
      const { deps } = setup({
        reservations: [
          buildReservation({ holdExpiresAt: new Date(NOW.getTime() - 1) }),
        ],
      });

      const error = await captureError(confirmBooking(singleReservationInput(), deps));

      expect(error).toMatchObject({ status: 409, code: "RESERVATION_UNAVAILABLE" });
    });

    it("returns 409 when a reservation hold expires exactly at now", async () => {
      const { deps } = setup({
        reservations: [buildReservation({ holdExpiresAt: NOW })],
      });

      const error = await captureError(confirmBooking(singleReservationInput(), deps));

      expect(error).toMatchObject({ status: 409, code: "RESERVATION_UNAVAILABLE" });
    });

    it("returns 409 when holdExpiresAt is null", async () => {
      const { deps } = setup({
        reservations: [buildReservation({ holdExpiresAt: null })],
      });

      const error = await captureError(confirmBooking(singleReservationInput(), deps));

      expect(error).toMatchObject({ status: 409, code: "RESERVATION_UNAVAILABLE" });
    });

    it("returns 409 when a reservation already has a bookingId", async () => {
      const { deps } = setup({
        reservations: [buildReservation({ bookingId: "booking-0" })],
      });

      const error = await captureError(confirmBooking(singleReservationInput(), deps));

      expect(error).toMatchObject({ status: 409, code: "RESERVATION_UNAVAILABLE" });
    });

    it("returns 400 when reservations span different schedules", async () => {
      const { tx, deps } = setup({
        reservations: [
          buildReservation({ id: "res-1", scheduleId: "schedule-1" }),
          buildReservation({ id: "res-2", scheduleId: "schedule-2" }),
        ],
      });

      const error = await captureError(confirmBooking(multiReservationInput(), deps));

      expect(error).toMatchObject({
        name: "AppError",
        status: 400,
        code: "VALIDATION_ERROR",
        message: "All reservations must be for the same schedule and service date.",
      });
      expect(tx.booking.create).not.toHaveBeenCalled();
    });

    it("returns 400 when reservations span different service dates", async () => {
      const { tx, deps } = setup({
        reservations: [
          buildReservation({ id: "res-1", serviceDate: SERVICE_DATE }),
          buildReservation({
            id: "res-2",
            serviceDate: new Date("2026-12-31T00:00:00.000Z"),
          }),
        ],
      });

      const error = await captureError(confirmBooking(multiReservationInput(), deps));

      expect(error).toMatchObject({
        name: "AppError",
        status: 400,
        code: "VALIDATION_ERROR",
        message: "All reservations must be for the same schedule and service date.",
      });
      expect(tx.booking.create).not.toHaveBeenCalled();
    });
  });

  describe("concurrency", () => {
    it("throws 409 when the claim updateMany affects fewer rows than requested", async () => {
      const { tx, deps } = setup({ reservations: twoReservations() });
      tx.seatReservation.updateMany.mockResolvedValue({ count: 1 });

      const error = await captureError(confirmBooking(multiReservationInput(), deps));

      expect(error).toMatchObject({
        name: "AppError",
        status: 409,
        code: "RESERVATION_UNAVAILABLE",
        message: "Reservation is no longer available.",
      });
      expect(tx.booking.create).toHaveBeenCalledTimes(1);
      expect(tx.passenger.createMany).not.toHaveBeenCalled();
    });

    it("asserts the complete conditional claim WHERE clause and update data", async () => {
      const { tx, deps } = setup({ reservations: twoReservations() });

      await confirmBooking(multiReservationInput(), deps);

      expect(tx.seatReservation.updateMany).toHaveBeenCalledExactlyOnceWith({
        where: {
          id: { in: ["res-1", "res-2"] },
          userId: USER_ID,
          scheduleId: "schedule-1",
          serviceDate: SERVICE_DATE,
          status: "HELD",
          holdExpiresAt: { gt: NOW },
          bookingId: null,
        },
        data: {
          bookingId: "booking-1",
          status: "CONFIRMED",
          holdExpiresAt: null,
        },
      });
    });

    it("sorts reservation IDs before the claim, regardless of submission order", async () => {
      const { tx, deps } = setup({ reservations: twoReservations() });

      await confirmBooking(
        {
          userId: USER_ID,
          reservationIds: ["res-2", "res-1"],
          passengers: multiReservationInput().passengers,
        },
        deps,
      );

      const { where } = tx.seatReservation.updateMany.mock.calls[0][0];
      expect(where.id.in).toEqual(["res-1", "res-2"]);
    });

    it("re-reads reservations inside every transaction attempt", async () => {
      const { tx, deps } = setup({ reservations: twoReservations() });

      await confirmBooking(multiReservationInput(), deps);

      expect(tx.seatReservation.findMany).toHaveBeenCalledExactlyOnceWith({
        where: { id: { in: ["res-1", "res-2"] } },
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
    });
  });

  describe("time safety", () => {
    const collision = () =>
      p2002Error({ index: "Booking_bookingReference_key" }, "Booking");

    it("obtains a fresh timestamp for every retry attempt", async () => {
      const attemptOneTime = new Date("2026-12-30T10:00:00.000Z");
      const attemptTwoTime = new Date("2026-12-30T10:05:00.000Z");
      const claimTime = new Date("2026-12-30T10:07:00.000Z");
      const nowFn = vi
        .fn()
        .mockReturnValueOnce(attemptOneTime)
        .mockReturnValueOnce(attemptTwoTime)
        .mockReturnValueOnce(claimTime);

      const { tx, $transaction, deps } = setup({
        reservations: [buildReservation()],
      });
      deps.now = nowFn;
      tx.booking.create.mockRejectedValueOnce(collision());

      const result = await confirmBooking(singleReservationInput(), deps);

      expect($transaction).toHaveBeenCalledTimes(2);
      // attempt 1 pre-read, attempt 2 pre-read, attempt 2 claim — no timestamp
      // is ever carried over from a previous attempt.
      expect(nowFn).toHaveBeenCalledTimes(3);
      expect(tx.seatReservation.updateMany).toHaveBeenCalledTimes(1);
      expect(
        tx.seatReservation.updateMany.mock.calls[0][0].where.holdExpiresAt,
      ).toEqual({ gt: claimTime });
      expect(result.bookingReference).toBe("RB-cuid-2");
    });

    it("rejects with RESERVATION_UNAVAILABLE when the hold expires before the next retry attempt", async () => {
      const beforeExpiry = new Date("2026-12-30T10:00:00.000Z"); // hold ends 10:10
      const afterExpiry = new Date("2026-12-30T10:20:00.000Z");
      const nowFn = vi
        .fn()
        .mockReturnValueOnce(beforeExpiry)
        .mockReturnValue(afterExpiry);

      const { tx, $transaction, deps } = setup({
        reservations: [buildReservation()],
      });
      deps.now = nowFn;
      tx.booking.create.mockRejectedValueOnce(collision());

      const error = await captureError(confirmBooking(singleReservationInput(), deps));

      // Attempt 1: pre-read at 10:00 passes, booking reference collides.
      // Attempt 2: refreshed clock reads 10:20 > holdExpiresAt 10:10, so the
      // stale timestamp from attempt 1 can no longer authorize confirmation.
      expect(error).toMatchObject({
        name: "AppError",
        status: 409,
        code: "RESERVATION_UNAVAILABLE",
        message: "Reservation is no longer available.",
      });
      expect($transaction).toHaveBeenCalledTimes(2);
      expect(nowFn).toHaveBeenCalledTimes(2); // one pre-read per attempt; claim never reached
      expect(tx.booking.create).toHaveBeenCalledTimes(1);
      expect(tx.seatReservation.updateMany).not.toHaveBeenCalled();
      expect(tx.passenger.createMany).not.toHaveBeenCalled();
    });

    it("uses a freshly obtained claim timestamp for the updateMany expiry predicate", async () => {
      const attemptTime = new Date("2026-12-30T10:00:00.000Z");
      const claimTime = new Date("2026-12-30T10:01:30.000Z");
      const nowFn = vi
        .fn()
        .mockReturnValueOnce(attemptTime)
        .mockReturnValueOnce(claimTime);

      const { tx, deps } = setup({ reservations: [buildReservation()] });
      deps.now = nowFn;

      await confirmBooking(singleReservationInput(), deps);

      expect(nowFn).toHaveBeenCalledTimes(2); // attempt pre-read + claim, each fresh
      const { where } = tx.seatReservation.updateMany.mock.calls[0][0];
      expect(where.holdExpiresAt).toEqual({ gt: claimTime });
      expect(where.holdExpiresAt).not.toEqual({ gt: attemptTime });
    });
  });

  describe("retry", () => {
    const collision = () =>
      p2002Error({ index: "Booking_bookingReference_key" }, "Booking");

    it("retries a booking reference collision and succeeds with a fresh reference", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      tx.booking.create.mockRejectedValueOnce(collision());

      const result = await confirmBooking(singleReservationInput(), deps);

      expect($transaction).toHaveBeenCalledTimes(2);
      expect(tx.booking.create).toHaveBeenCalledTimes(2);
      expect(deps.createId).toHaveBeenCalledTimes(2);
      expect(result.bookingReference).toBe("RB-cuid-2");
      expect(result.id).toBe("booking-1");
    });

    it("retries three collisions and succeeds on the fourth attempt", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      tx.booking.create
        .mockRejectedValueOnce(collision())
        .mockRejectedValueOnce(collision())
        .mockRejectedValueOnce(collision());

      const result = await confirmBooking(singleReservationInput(), deps);

      expect($transaction).toHaveBeenCalledTimes(4);
      expect(tx.booking.create).toHaveBeenCalledTimes(4);
      expect(deps.createId).toHaveBeenCalledTimes(4);
      expect(result.bookingReference).toBe("RB-cuid-4");
    });

    it("returns 409 after the initial attempt plus three retries are exhausted", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      tx.booking.create.mockRejectedValue(collision());

      const error = await captureError(confirmBooking(singleReservationInput(), deps));

      expect(error).toMatchObject({
        name: "AppError",
        status: 409,
        code: "BOOKING_REFERENCE_CONFLICT",
      });
      expect($transaction).toHaveBeenCalledTimes(4);
      expect(deps.createId).toHaveBeenCalledTimes(4);
      expect(tx.passenger.createMany).not.toHaveBeenCalled();
    });

    it("does not retry a Passenger unique constraint collision", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      const error = p2002Error(
        { index: "Passenger_seatReservationId_key" },
        "Passenger",
      );
      tx.passenger.createMany.mockRejectedValueOnce(error);

      await expect(confirmBooking(singleReservationInput(), deps)).rejects.toBe(error);
      expect($transaction).toHaveBeenCalledTimes(1);
    });

    it("does not retry a Booking primary key collision", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      const error = p2002Error({ index: "Booking_pkey" }, "Booking");
      tx.booking.create.mockRejectedValueOnce(error);

      await expect(confirmBooking(singleReservationInput(), deps)).rejects.toBe(error);
      expect($transaction).toHaveBeenCalledTimes(1);
    });

    it("does not retry a P2002 with an unknown constraint shape", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      const error = p2002Error(undefined, "Booking");
      tx.booking.create.mockRejectedValueOnce(error);

      await expect(confirmBooking(singleReservationInput(), deps)).rejects.toBe(error);
      expect($transaction).toHaveBeenCalledTimes(1);
    });

    it("does not retry a P2002 on an unrelated constraint index", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      const error = p2002Error({ index: "User_email_key" }, "User");
      tx.booking.create.mockRejectedValueOnce(error);

      await expect(confirmBooking(singleReservationInput(), deps)).rejects.toBe(error);
      expect($transaction).toHaveBeenCalledTimes(1);
    });

    it("recognizes the constraint.fields fallback for bookingReference", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      tx.booking.create.mockRejectedValueOnce(
        p2002Error({ fields: ["bookingReference"] }, "Booking"),
      );

      const result = await confirmBooking(singleReservationInput(), deps);

      expect($transaction).toHaveBeenCalledTimes(2);
      expect(result.bookingReference).toBe("RB-cuid-2");
    });

    it("does not retry a constraint.fields fallback containing extra columns", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      const error = p2002Error(
        { fields: ["userId", "bookingReference"] },
        "Booking",
      );
      tx.booking.create.mockRejectedValueOnce(error);

      await expect(confirmBooking(singleReservationInput(), deps)).rejects.toBe(error);
      expect($transaction).toHaveBeenCalledTimes(1);
    });

    it("propagates unexpected errors unchanged without retrying", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      const dbError = new Error("database unavailable");
      tx.seatReservation.findMany.mockRejectedValueOnce(dbError);

      await expect(confirmBooking(singleReservationInput(), deps)).rejects.toBe(dbError);
      expect($transaction).toHaveBeenCalledTimes(1);
    });

    it("passes AppError through unchanged without retrying", async () => {
      const { tx, $transaction, deps } = setup({ reservations: [buildReservation()] });
      tx.seatReservation.findMany.mockRejectedValueOnce(
        notFound("One or more reservations could not be found."),
      );

      const error = await captureError(confirmBooking(singleReservationInput(), deps));

      expect(error).toMatchObject({
        name: "AppError",
        status: 404,
        code: "NOT_FOUND",
        message: "One or more reservations could not be found.",
      });
      expect($transaction).toHaveBeenCalledTimes(1);
      expect(tx.booking.create).not.toHaveBeenCalled();
    });
  });
});
