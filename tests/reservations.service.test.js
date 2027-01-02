import { describe, expect, it, vi } from "vitest";

import {
  calculateCancellationDeadline,
  calculateDepartureInstant,
  cancelReservation,
} from "../src/modules/reservations/service.js";

const NOW = new Date("2026-12-30T06:00:00.000Z");
const SERVICE_DATE = new Date("2026-12-30T00:00:00.000Z");
const DEPARTURE_TIME = new Date("1970-01-01T08:00:00.000Z");

function buildReservation(overrides = {}) {
  return {
    id: "reservation-1",
    userId: "user-1",
    bookingId: null,
    scheduleId: "schedule-1",
    seatId: "seat-1",
    serviceDate: SERVICE_DATE,
    fromStopOrder: 1,
    toStopOrder: 2,
    status: "HELD",
    holdExpiresAt: new Date("2026-12-30T06:10:00.000Z"),
    fromStop: {
      departureTime: DEPARTURE_TIME,
      departureDayOffset: 0,
    },
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function setup(reservation, updatedReservation = reservation) {
  const tx = {
    seatReservation: {
      findUnique: vi
        .fn()
        .mockResolvedValueOnce(reservation)
        .mockResolvedValueOnce(updatedReservation),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi
      .fn()
      .mockResolvedValueOnce(
        reservation
          ? [
              {
                id: reservation.id,
                userId: reservation.userId,
                bookingId: reservation.bookingId,
                scheduleId: reservation.scheduleId,
                serviceDate: reservation.serviceDate,
                status: reservation.status,
                fromStopOrder: reservation.fromStopOrder,
                departureTime: reservation.fromStop?.departureTime,
                departureDayOffset: reservation.fromStop?.departureDayOffset,
              },
            ]
          : [],
      )
      .mockResolvedValueOnce([{ databaseNow: NOW }]),
  };
  const db = {
    $transaction: vi.fn((callback) => callback(tx)),
  };

  return { db, tx };
}

describe("reservation departure calculations", () => {
  it("calculates UTC departure using a zero day offset", () => {
    expect(
      calculateDepartureInstant({
        serviceDate: SERVICE_DATE,
        departureTime: DEPARTURE_TIME,
        departureDayOffset: 0,
      }),
    ).toEqual(new Date("2026-12-30T08:00:00.000Z"));
  });

  it("calculates UTC departure using a non-zero day offset", () => {
    expect(
      calculateDepartureInstant({
        serviceDate: SERVICE_DATE,
        departureTime: DEPARTURE_TIME,
        departureDayOffset: 1,
      }),
    ).toEqual(new Date("2026-12-31T08:00:00.000Z"));
  });

  it("calculates the 2-hour deadline", () => {
    expect(
      calculateCancellationDeadline(new Date("2026-12-30T08:00:00.000Z")),
    ).toEqual(new Date("2026-12-30T06:00:00.000Z"));
  });
});

describe("cancelReservation", () => {
  it("cancels an owned HELD reservation with bookingId null", async () => {
    const reservation = buildReservation();
    const updated = {
      ...reservation,
      status: "CANCELLED",
      fromStop: undefined,
    };
    const { db, tx } = setup(reservation, updated);

    const result = await cancelReservation(
      { reservationId: "reservation-1", userId: "user-1" },
      {
        prisma: db,
        now: () => new Date("2026-12-30T05:59:59.999Z"),
      },
    );

    expect(tx.seatReservation.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        id: "reservation-1",
        userId: "user-1",
        status: "HELD",
        bookingId: null,
      },
      data: { status: "CANCELLED" },
    });
    expect(result.status).toBe("CANCELLED");
  });

  it("returns 404 for a foreign-owned reservation", async () => {
    const { db } = setup(buildReservation({ userId: "user-2" }));

    await expect(
      cancelReservation(
        { reservationId: "reservation-1", userId: "user-1" },
        { prisma: db, now: () => NOW },
      ),
    ).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND",
    });
  });

  it("returns 404 for a genuinely missing reservation", async () => {
    const { db } = setup(null);

    await expect(
      cancelReservation(
        { reservationId: "missing-reservation", userId: "user-1" },
        { prisma: db, now: () => NOW },
      ),
    ).rejects.toMatchObject({
      status: 404,
      code: "NOT_FOUND",
    });
  });

  it("rejects HELD reservation with a non-null bookingId", async () => {
    const { db } = setup(buildReservation({ bookingId: "booking-1" }));

    await expect(
      cancelReservation(
        { reservationId: "reservation-1", userId: "user-1" },
        { prisma: db, now: () => NOW },
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "RESERVATION_UNAVAILABLE",
    });
  });

  it("allows cancellation of an expired HELD reservation", async () => {
    const reservation = buildReservation({
      holdExpiresAt: new Date("2026-12-30T05:59:59.999Z"),
    });
    const updated = {
      ...reservation,
      status: "CANCELLED",
      fromStop: undefined,
    };
    const { db, tx } = setup(reservation, updated);

    await expect(
      cancelReservation(
        { reservationId: "reservation-1", userId: "user-1" },
        { prisma: db, now: () => NOW },
      ),
    ).resolves.toMatchObject({ status: "CANCELLED" });

    expect(tx.seatReservation.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        id: "reservation-1",
        userId: "user-1",
        status: "HELD",
        bookingId: null,
      },
      data: { status: "CANCELLED" },
    });
  });

  it.each([
    ["1ms before", new Date("2026-12-30T05:59:59.999Z"), false],
    ["exactly at", new Date("2026-12-30T06:00:00.000Z"), true],
    ["1ms after", new Date("2026-12-30T06:00:00.001Z"), true],
  ])("applies the confirmed cancellation deadline %s", async (_label, now, rejected) => {
    const reservation = buildReservation({
      status: "CONFIRMED",
      bookingId: "booking-1",
    });
    const updated = {
      ...reservation,
      status: "CANCELLED",
      fromStop: undefined,
    };
    const { db, tx } = setup(reservation, updated);
    tx.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([
        {
          id: reservation.id,
          userId: reservation.userId,
          bookingId: reservation.bookingId,
          scheduleId: reservation.scheduleId,
          serviceDate: reservation.serviceDate,
          status: reservation.status,
          fromStopOrder: reservation.fromStopOrder,
          departureTime: DEPARTURE_TIME,
          departureDayOffset: 0,
        },
      ])
      .mockResolvedValueOnce([{ databaseNow: now }]);

    const promise = cancelReservation(
      { reservationId: "reservation-1", userId: "user-1" },
      { prisma: db, now: () => now },
    );

    if (rejected) {
      await expect(promise).rejects.toMatchObject({
        status: 409,
        code: "RESERVATION_CANCELLATION_DEADLINE_PASSED",
      });
      expect(tx.seatReservation.updateMany).not.toHaveBeenCalled();
    } else {
      await expect(promise).resolves.toMatchObject({ status: "CANCELLED" });
    }
  });

  it("supports confirmed cancellation with a departure day offset", async () => {
    const reservation = buildReservation({
      status: "CONFIRMED",
      bookingId: "booking-1",
      fromStop: {
        departureTime: DEPARTURE_TIME,
        departureDayOffset: 1,
      },
    });
    const updated = { ...reservation, status: "CANCELLED", fromStop: undefined };
    const { db, tx } = setup(reservation, updated);
    tx.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([
        {
          id: reservation.id,
          userId: reservation.userId,
          bookingId: reservation.bookingId,
          scheduleId: reservation.scheduleId,
          serviceDate: reservation.serviceDate,
          status: reservation.status,
          fromStopOrder: reservation.fromStopOrder,
          departureTime: DEPARTURE_TIME,
          departureDayOffset: 1,
        },
      ])
      .mockResolvedValueOnce([
        { databaseNow: new Date("2026-12-31T05:59:59.999Z") },
      ]);

    await expect(
      cancelReservation(
        { reservationId: "reservation-1", userId: "user-1" },
        {
          prisma: db,
          now: () => new Date("2026-12-31T05:59:59.999Z"),
        },
      ),
    ).resolves.toMatchObject({ status: "CANCELLED" });
  });

  it("rejects EXPIRED reservations", async () => {
    const { db } = setup(buildReservation({ status: "EXPIRED" }));

    await expect(
      cancelReservation(
        { reservationId: "reservation-1", userId: "user-1" },
        { prisma: db, now: () => NOW },
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "RESERVATION_CANCELLATION_NOT_ALLOWED",
    });
  });

  it("rejects already CANCELLED reservations", async () => {
    const { db } = setup(buildReservation({ status: "CANCELLED" }));

    await expect(
      cancelReservation(
        { reservationId: "reservation-1", userId: "user-1" },
        { prisma: db, now: () => NOW },
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "RESERVATION_ALREADY_CANCELLED",
    });
  });

  it("rejects when the conditional update affects no rows", async () => {
    const reservation = buildReservation();
    const { db, tx } = setup(reservation);
    tx.seatReservation.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      cancelReservation(
        { reservationId: "reservation-1", userId: "user-1" },
        { prisma: db, now: () => NOW },
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "RESERVATION_UNAVAILABLE",
    });
  });

  it("rejects confirmed cancellation when the database update affects no rows", async () => {
    const reservation = buildReservation({
      status: "CONFIRMED",
      bookingId: "booking-1",
    });
    const { db, tx } = setup(reservation);
    tx.$executeRaw.mockResolvedValue(0);
    tx.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([
        {
          id: reservation.id,
          userId: reservation.userId,
          bookingId: reservation.bookingId,
          scheduleId: reservation.scheduleId,
          serviceDate: reservation.serviceDate,
          status: reservation.status,
          fromStopOrder: reservation.fromStopOrder,
          departureTime: DEPARTURE_TIME,
          departureDayOffset: 0,
        },
      ])
      .mockResolvedValueOnce([
        { databaseNow: new Date("2026-12-30T05:59:59.999Z") },
      ]);

    await expect(
      cancelReservation(
        { reservationId: "reservation-1", userId: "user-1" },
        { prisma: db, now: () => new Date("2026-12-30T05:59:59.999Z") },
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "RESERVATION_UNAVAILABLE",
    });
  });

  it("uses clock_timestamp in the authoritative confirmed deadline predicate", async () => {
    const reservation = buildReservation({
      status: "CONFIRMED",
      bookingId: "booking-1",
    });
    const { db, tx } = setup(reservation);
    tx.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([
        {
          id: reservation.id,
          userId: reservation.userId,
          bookingId: reservation.bookingId,
          scheduleId: reservation.scheduleId,
          serviceDate: reservation.serviceDate,
          status: reservation.status,
          fromStopOrder: reservation.fromStopOrder,
          departureTime: DEPARTURE_TIME,
          departureDayOffset: 0,
        },
      ])
      .mockResolvedValueOnce([
        { databaseNow: new Date("2026-12-30T05:59:59.999Z") },
      ]);

    await cancelReservation(
      { reservationId: "reservation-1", userId: "user-1" },
      { prisma: db, now: () => new Date("2026-12-30T05:59:59.999Z") },
    );

    const [sql, ...values] = tx.$executeRaw.mock.calls[0];
    const sqlText = sql.join("");

    expect(sqlText).toContain("clock_timestamp()");
    expect(sqlText).not.toContain("CURRENT_TIMESTAMP");
    expect(sqlText).toContain("reservation.\"status\" = 'CONFIRMED'");
    expect(sqlText).toContain("reservation.\"bookingId\" =");
    expect(sqlText).toContain("reservation.\"userId\" =");
    expect(values).toEqual(["reservation-1", "user-1", "booking-1"]);
  });

  it("acquires the row lock before reading database time", async () => {
    const reservation = buildReservation({
      status: "CONFIRMED",
      bookingId: "booking-1",
    });
    const { db, tx } = setup(reservation);
    tx.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([
        {
          id: reservation.id,
          userId: reservation.userId,
          bookingId: reservation.bookingId,
          scheduleId: reservation.scheduleId,
          serviceDate: reservation.serviceDate,
          status: reservation.status,
          fromStopOrder: reservation.fromStopOrder,
          departureTime: DEPARTURE_TIME,
          departureDayOffset: 0,
        },
      ])
      .mockResolvedValueOnce([
        { databaseNow: new Date("2026-12-30T05:59:59.999Z") },
      ]);

    await cancelReservation(
      { reservationId: "reservation-1", userId: "user-1" },
      { prisma: db, now: () => NOW },
    );

    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.$queryRaw.mock.invocationCallOrder[1],
    );
    expect(tx.$queryRaw.mock.invocationCallOrder[1]).toBeLessThan(
      tx.$executeRaw.mock.invocationCallOrder[0],
    );
    const [lockSql, ...lockValues] = tx.$queryRaw.mock.calls[0];
    expect(lockSql.join("")).toContain("FOR UPDATE OF reservation");
    expect(lockValues).toEqual(["reservation-1", "user-1", "booking-1"]);
    const [clockSql] = tx.$queryRaw.mock.calls[1];
    expect(clockSql.join("")).toContain("clock_timestamp()");
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it("rejects confirmed cancellation when database time reaches the deadline while waiting", async () => {
    const reservation = buildReservation({
      status: "CONFIRMED",
      bookingId: "booking-1",
    });
    const { db, tx } = setup(reservation);
    tx.$queryRaw
      .mockResolvedValueOnce([
        {
          id: reservation.id,
          userId: reservation.userId,
          bookingId: reservation.bookingId,
          scheduleId: reservation.scheduleId,
          serviceDate: reservation.serviceDate,
          status: reservation.status,
          fromStopOrder: reservation.fromStopOrder,
          departureTime: DEPARTURE_TIME,
          departureDayOffset: 0,
        },
      ])
      .mockResolvedValueOnce([
        { databaseNow: new Date("2026-12-30T06:00:00.000Z") },
      ]);

    await expect(
      cancelReservation(
        { reservationId: "reservation-1", userId: "user-1" },
        { prisma: db, now: () => new Date("2026-12-30T05:59:59.999Z") },
      ),
    ).rejects.toMatchObject({
      status: 409,
      code: "RESERVATION_CANCELLATION_DEADLINE_PASSED",
    });

    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  it("re-fetches and returns the updated reservation", async () => {
    const reservation = buildReservation();
    const updated = {
      ...reservation,
      status: "CANCELLED",
      updatedAt: new Date("2026-12-30T06:00:01.000Z"),
      fromStop: undefined,
    };
    const { db, tx } = setup(reservation, updated);

    const result = await cancelReservation(
      { reservationId: "reservation-1", userId: "user-1" },
      { prisma: db, now: () => NOW },
    );

    expect(tx.seatReservation.findUnique).toHaveBeenCalledTimes(2);
    expect(result.status).toBe("CANCELLED");
    expect(result.updatedAt).toEqual(updated.updatedAt);
  });

  it("does not update Booking or Passenger records", async () => {
    const reservation = buildReservation();
    const updated = { ...reservation, status: "CANCELLED", fromStop: undefined };
    const { db, tx } = setup(reservation, updated);
    tx.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([
        {
          id: reservation.id,
          userId: reservation.userId,
          bookingId: reservation.bookingId,
          scheduleId: reservation.scheduleId,
          serviceDate: reservation.serviceDate,
          status: reservation.status,
          fromStopOrder: reservation.fromStopOrder,
          departureTime: DEPARTURE_TIME,
          departureDayOffset: 0,
        },
      ])
      .mockResolvedValueOnce([
        { databaseNow: new Date("2026-12-30T05:59:59.999Z") },
      ]);
    tx.booking = { update: vi.fn(), updateMany: vi.fn() };
    tx.passenger = { update: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() };

    await cancelReservation(
      { reservationId: "reservation-1", userId: "user-1" },
      {
        prisma: db,
        now: () => new Date("2026-12-30T05:59:59.999Z"),
      },
    );

    expect(tx.booking.update).not.toHaveBeenCalled();
    expect(tx.passenger.deleteMany).not.toHaveBeenCalled();
  });

  it("supports partial cancellation by changing only the requested reservation", async () => {
    const reservation = buildReservation({
      bookingId: "booking-1",
      status: "CONFIRMED",
    });
    const updated = { ...reservation, status: "CANCELLED", fromStop: undefined };
    const { db, tx } = setup(reservation, updated);
    tx.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([
        {
          id: reservation.id,
          userId: reservation.userId,
          bookingId: reservation.bookingId,
          scheduleId: reservation.scheduleId,
          serviceDate: reservation.serviceDate,
          status: reservation.status,
          fromStopOrder: reservation.fromStopOrder,
          departureTime: DEPARTURE_TIME,
          departureDayOffset: 0,
        },
      ])
      .mockResolvedValueOnce([
        { databaseNow: new Date("2026-12-30T05:59:59.999Z") },
      ]);

    await cancelReservation(
      { reservationId: "reservation-1", userId: "user-1" },
      {
        prisma: db,
        now: () => new Date("2026-12-30T05:59:59.999Z"),
      },
    );

    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
});
