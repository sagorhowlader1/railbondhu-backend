import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { PrismaPg } from "@prisma/adapter-pg";

import { AppError } from "../../src/common/errors.js";
import { prisma } from "../../src/db/prisma.js";
import { env } from "../../src/config/env.js";
import {
  HOLD_DURATION_MINUTES,
  cancelReservation,
  createSeatHold,
  expireHeldReservations,
} from "../../src/modules/reservations/service.js";

const require = createRequire(import.meta.url);
const { PrismaClient } = require("../../src/generated/prisma/client.js");

const created = {
  reservationIds: [],
  seatIds: [],
  seatClassIds: [],
  scheduleIds: [],
  trainIds: [],
  stationIds: [],
  userIds: [],
  bookingIds: [],
  passengerIds: [],
};

function track(list, id) {
  list.push(id);
  return id;
}

function utcDateOnly(dateString) {
  return new Date(`${dateString}T00:00:00.000Z`);
}

async function assertShadowDatabase() {
  const rows = await prisma.$queryRaw`SELECT current_database() AS database`;
  expect(rows).toHaveLength(1);
  expect(rows[0].database).toBe("railbondhu_shadow");
}

async function createUserFixture(label) {
  const id = randomUUID();
  const user = await prisma.user.create({
    data: {
      id,
      name: `Seat Reservation ${label}`,
      email: `seat-reservation-${label}-${id}@example.test`,
    },
    select: { id: true },
  });
  track(created.userIds, user.id);
  return user;
}

async function createScheduleFixture(label) {
  const suffix = randomUUID().slice(0, 8);
  const stationA = await prisma.station.create({
    data: {
      code: `SA${suffix}`.slice(0, 10),
      name: `Station A ${label}`,
      city: "Dhaka",
    },
    select: { id: true },
  });
  track(created.stationIds, stationA.id);

  const stationB = await prisma.station.create({
    data: {
      code: `SB${suffix}`.slice(0, 10),
      name: `Station B ${label}`,
      city: "Chattogram",
    },
    select: { id: true },
  });
  track(created.stationIds, stationB.id);

  const stationC = await prisma.station.create({
    data: {
      code: `SC${suffix}`.slice(0, 10),
      name: `Station C ${label}`,
      city: "Sylhet",
    },
    select: { id: true },
  });
  track(created.stationIds, stationC.id);

  const train = await prisma.train.create({
    data: {
      trainNumber: `TR-${suffix}`,
      name: `Train ${label}`,
      trainType: "INTERCITY",
    },
    select: { id: true },
  });
  track(created.trainIds, train.id);

  const schedule = await prisma.trainSchedule.create({
    data: {
      trainId: train.id,
      runningDays: ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"],
    },
    select: { id: true },
  });
  track(created.scheduleIds, schedule.id);

  await prisma.trainStop.createMany({
    data: [
      {
        scheduleId: schedule.id,
        stationId: stationA.id,
        stopOrder: 1,
        departureTime: new Date("1970-01-01T08:00:00.000Z"),
        departureDayOffset: 0,
        arrivalDayOffset: 0,
      },
      {
        scheduleId: schedule.id,
        stationId: stationB.id,
        stopOrder: 2,
        arrivalTime: new Date("1970-01-01T10:00:00.000Z"),
        departureTime: new Date("1970-01-01T10:10:00.000Z"),
        arrivalDayOffset: 0,
        departureDayOffset: 0,
      },
      {
        scheduleId: schedule.id,
        stationId: stationC.id,
        stopOrder: 3,
        arrivalTime: new Date("1970-01-01T12:00:00.000Z"),
        arrivalDayOffset: 0,
        departureDayOffset: 0,
      },
    ],
  });

  const seatClass = await prisma.seatClass.create({
    data: {
      code: `CLS-${suffix}`,
      name: `Class ${label}`,
    },
    select: { id: true },
  });
  track(created.seatClassIds, seatClass.id);

  const seat = await prisma.seat.create({
    data: {
      scheduleId: schedule.id,
      seatClassId: seatClass.id,
      seatNumber: `A-${suffix}`,
    },
    select: { id: true, scheduleId: true },
  });
  track(created.seatIds, seat.id);

  return { stationA, stationB, stationC, train, schedule, seatClass, seat };
}

async function cleanupCreated() {
  if (created.passengerIds.length > 0) {
    await prisma.passenger.deleteMany({ where: { id: { in: created.passengerIds } } });
  }
  if (created.reservationIds.length > 0) {
    await prisma.seatReservation.deleteMany({ where: { id: { in: created.reservationIds } } });
  }
  if (created.bookingIds.length > 0) {
    await prisma.booking.deleteMany({ where: { id: { in: created.bookingIds } } });
  }
  if (created.seatIds.length > 0) {
    await prisma.seat.deleteMany({ where: { id: { in: created.seatIds } } });
  }
  if (created.seatClassIds.length > 0) {
    await prisma.seatClass.deleteMany({ where: { id: { in: created.seatClassIds } } });
  }
  if (created.scheduleIds.length > 0) {
    await prisma.trainStop.deleteMany({ where: { scheduleId: { in: created.scheduleIds } } });
    await prisma.trainSchedule.deleteMany({ where: { id: { in: created.scheduleIds } } });
  }
  if (created.trainIds.length > 0) {
    await prisma.train.deleteMany({ where: { id: { in: created.trainIds } } });
  }
  if (created.stationIds.length > 0) {
    await prisma.station.deleteMany({ where: { id: { in: created.stationIds } } });
  }
  if (created.userIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: created.userIds } } });
  }

  for (const key of Object.keys(created)) {
    created[key] = [];
  }
}

function deferred() {
  let resolve;
  const promise = new Promise((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

async function withTimeout(promise, timeoutMs, message) {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}

async function waitFor(condition, timeoutMs, message) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }

  throw new Error(message);
}

function createIndependentPrismaClient(applicationName) {
  const connectionString = new URL(env.DATABASE_URL);
  connectionString.searchParams.set("application_name", applicationName);
  const adapter = new PrismaPg({ connectionString: connectionString.toString() });
  return new PrismaClient({ adapter });
}

async function terminateBackend(client, pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new Error("Cannot terminate PostgreSQL backend without a valid backend PID.");
  }

  const rows = await client.$queryRaw`
    SELECT pg_terminate_backend(${pid}) AS terminated
  `;
  const terminated = rows[0]?.terminated === true;
  if (!terminated) {
    throw new Error(`Failed to terminate PostgreSQL backend ${pid}.`);
  }
}

async function waitForBackendExit(client, pid, timeoutMs = 5000) {
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new Error("Cannot verify PostgreSQL backend exit without a valid backend PID.");
  }

  await waitFor(
    async () => {
      const rows = await client.$queryRaw`
        SELECT EXISTS(
          SELECT 1
          FROM pg_stat_activity
          WHERE pid = ${pid}
        ) AS exists
      `;
      return rows[0]?.exists === false;
    },
    timeoutMs,
    `Backend ${pid} did not exit before cleanup.`,
  );
}

describe("seat reservation integration (railbondhu_shadow)", () => {
  beforeEach(async () => {
    await assertShadowDatabase();
  });

  afterAll(async () => {
    await cleanupCreated();
    await prisma.$disconnect();
  });

  it("creates a 10-minute HELD reservation", async () => {
    const fixture = await createScheduleFixture("hold");
    const user = await createUserFixture("hold");
    const now = new Date("2026-12-29T04:00:00.000Z");

    try {
      const reservation = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 2,
        },
        { now: () => now },
      );
      track(created.reservationIds, reservation.id);

      expect(reservation.status).toBe("HELD");
      expect(reservation.scheduleId).toBe(fixture.schedule.id);
      expect(reservation.seatId).toBe(fixture.seat.id);
      expect(reservation.userId).toBe(user.id);
      expect(reservation.serviceDate).toBe("2026-12-30");
      expect(reservation.fromStopOrder).toBe(1);
      expect(reservation.toStopOrder).toBe(2);
      expect(reservation.holdExpiresAt).toBeInstanceOf(Date);
      expect(reservation.holdExpiresAt.getTime() - now.getTime()).toBe(HOLD_DURATION_MINUTES * 60 * 1000);

      const stored = await prisma.seatReservation.findUnique({ where: { id: reservation.id } });
      expect(stored?.status).toBe("HELD");
      expect(stored?.holdExpiresAt?.toISOString()).toBe("2026-12-29T04:10:00.000Z");
    } finally {
      await cleanupCreated();
    }
  });

  it("rejects overlapping active reservations for the same seat and service date", async () => {
    const fixture = await createScheduleFixture("overlap");
    const userA = await createUserFixture("overlap-a");
    const userB = await createUserFixture("overlap-b");
    const now = new Date("2026-12-29T04:00:00.000Z");

    try {
      const first = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userA.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 3,
        },
        { now: () => now },
      );
      track(created.reservationIds, first.id);

      let error;
      try {
        const second = await createSeatHold(
          {
            scheduleId: fixture.schedule.id,
            seatId: fixture.seat.id,
            userId: userB.id,
            serviceDate: "2026-12-30",
            fromStopOrder: 2,
            toStopOrder: 3,
          },
          { now: () => new Date("2026-12-29T04:01:00.000Z") },
        );
        track(created.reservationIds, second.id);
      } catch (caught) {
        error = caught;
      }

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({
        status: 409,
        code: "SEAT_RESERVATION_CONFLICT",
      });

      const reservations = await prisma.seatReservation.findMany({
        where: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          serviceDate: utcDateOnly("2026-12-30"),
        },
      });
      expect(reservations).toHaveLength(1);
      expect(reservations[0].id).toBe(first.id);
    } finally {
      await cleanupCreated();
    }
  });

  it("allows adjacent segments for the same seat and service date", async () => {
    const fixture = await createScheduleFixture("adjacent");
    const userA = await createUserFixture("adjacent-a");
    const userB = await createUserFixture("adjacent-b");
    const now = new Date("2026-12-29T04:00:00.000Z");

    try {
      const first = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userA.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 2,
        },
        { now: () => now },
      );
      track(created.reservationIds, first.id);

      const second = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userB.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 2,
          toStopOrder: 3,
        },
        { now: () => new Date("2026-12-29T04:01:00.000Z") },
      );
      track(created.reservationIds, second.id);

      expect(second.status).toBe("HELD");
      expect(second.fromStopOrder).toBe(2);
      expect(second.toStopOrder).toBe(3);
    } finally {
      await cleanupCreated();
    }
  });

  it("expires stale overlapping HELD reservations before creating a new hold", async () => {
    const fixture = await createScheduleFixture("expired-overlap");
    const userA = await createUserFixture("expired-overlap-a");
    const userB = await createUserFixture("expired-overlap-b");

    try {
      const stale = await prisma.seatReservation.create({
        data: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userA.id,
          serviceDate: utcDateOnly("2026-12-30"),
          fromStopOrder: 1,
          toStopOrder: 3,
          status: "HELD",
          holdExpiresAt: new Date("2026-12-29T03:59:59.000Z"),
        },
        select: { id: true },
      });
      track(created.reservationIds, stale.id);

      const replacement = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userB.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 2,
          toStopOrder: 3,
        },
        { now: () => new Date("2026-12-29T04:00:00.000Z") },
      );
      track(created.reservationIds, replacement.id);

      const staleAfter = await prisma.seatReservation.findUnique({ where: { id: stale.id } });
      expect(staleAfter?.status).toBe("EXPIRED");
      expect(replacement.status).toBe("HELD");
    } finally {
      await cleanupCreated();
    }
  });

  it("expires non-overlapping stale HELD reservations for the same seat and service date", async () => {
    const fixture = await createScheduleFixture("expired-non-overlap");
    const userA = await createUserFixture("expired-non-overlap-a");
    const userB = await createUserFixture("expired-non-overlap-b");

    try {
      const stale = await prisma.seatReservation.create({
        data: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userA.id,
          serviceDate: utcDateOnly("2026-12-30"),
          fromStopOrder: 1,
          toStopOrder: 2,
          status: "HELD",
          holdExpiresAt: new Date("2026-12-29T03:59:59.000Z"),
        },
        select: { id: true },
      });
      track(created.reservationIds, stale.id);

      const createdHold = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userB.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 2,
          toStopOrder: 3,
        },
        { now: () => new Date("2026-12-29T04:00:00.000Z") },
      );
      track(created.reservationIds, createdHold.id);

      const staleAfter = await prisma.seatReservation.findUnique({ where: { id: stale.id } });
      expect(staleAfter?.status).toBe("EXPIRED");
      expect(createdHold.status).toBe("HELD");
    } finally {
      await cleanupCreated();
    }
  });

  it("allows only one concurrent overlapping hold request to succeed", async () => {
    const fixture = await createScheduleFixture("concurrent");
    const userA = await createUserFixture("concurrent-a");
    const userB = await createUserFixture("concurrent-b");
    const now = new Date("2026-12-29T04:00:00.000Z");

    try {
      const [resultA, resultB] = await Promise.allSettled([
        createSeatHold(
          {
            scheduleId: fixture.schedule.id,
            seatId: fixture.seat.id,
            userId: userA.id,
            serviceDate: "2026-12-30",
            fromStopOrder: 1,
            toStopOrder: 3,
          },
          { now: () => now },
        ),
        createSeatHold(
          {
            scheduleId: fixture.schedule.id,
            seatId: fixture.seat.id,
            userId: userB.id,
            serviceDate: "2026-12-30",
            fromStopOrder: 2,
            toStopOrder: 3,
          },
          { now: () => now },
        ),
      ]);

      const fulfilled = [resultA, resultB].filter((result) => result.status === "fulfilled");
      const rejected = [resultA, resultB].filter((result) => result.status === "rejected");

      for (const result of fulfilled) {
        track(created.reservationIds, result.value.id);
      }

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const loserReason = rejected[0].reason;
      expect(loserReason).toBeInstanceOf(AppError);
      expect(loserReason).toMatchObject({ status: 409, code: "SEAT_RESERVATION_CONFLICT" });

      const reservations = await prisma.seatReservation.findMany({
        where: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          serviceDate: utcDateOnly("2026-12-30"),
          status: "HELD",
        },
      });
      expect(reservations).toHaveLength(1);
    } finally {
      await cleanupCreated();
    }
  });

  it("rejects invalid input and missing or inactive resources", async () => {
    const fixture = await createScheduleFixture("invalid");
    const user = await createUserFixture("invalid");

    try {
      await expect(
        createSeatHold({
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          serviceDate: "2026-02-30",
          fromStopOrder: 1,
          toStopOrder: 2,
        }),
      ).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });

      await expect(
        createSeatHold({
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 2,
          toStopOrder: 2,
        }),
      ).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });

      await expect(
        createSeatHold({
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 99,
        }),
      ).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });

      await expect(
        createSeatHold({
          scheduleId: "missing-schedule",
          seatId: fixture.seat.id,
          userId: user.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 2,
        }),
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

      await expect(
        createSeatHold({
          scheduleId: fixture.schedule.id,
          seatId: "missing-seat",
          userId: user.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 2,
        }),
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

      await expect(
        createSeatHold({
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: "missing-user",
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 2,
        }),
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

      await prisma.trainSchedule.update({
        where: { id: fixture.schedule.id },
        data: { isActive: false },
      });

      await expect(
        createSeatHold({
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 2,
        }),
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

      await prisma.trainSchedule.update({
        where: { id: fixture.schedule.id },
        data: { isActive: true },
      });

      await prisma.seat.update({
        where: { id: fixture.seat.id },
        data: { isActive: false },
      });

      await expect(
        createSeatHold({
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 2,
        }),
      ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
    } finally {
      await cleanupCreated();
    }
  });

  it("allows the same seat to be held for a different service date", async () => {
    const fixture = await createScheduleFixture("different-date");
    const userA = await createUserFixture("different-date-a");
    const userB = await createUserFixture("different-date-b");
    const now = new Date("2026-12-29T04:00:00.000Z");

    try {
      const first = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userA.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 2,
        },
        { now: () => now },
      );
      track(created.reservationIds, first.id);

      const second = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userB.id,
          serviceDate: "2026-12-31",
          fromStopOrder: 1,
          toStopOrder: 2,
        },
        { now: () => new Date("2026-12-29T04:01:00.000Z") },
      );
      track(created.reservationIds, second.id);

      expect(first.status).toBe("HELD");
      expect(second.status).toBe("HELD");
      expect(first.serviceDate).toBe("2026-12-30");
      expect(second.serviceDate).toBe("2026-12-31");

      const reservations = await prisma.seatReservation.findMany({
        where: {
          id: { in: [first.id, second.id] },
        },
        select: { id: true, status: true, serviceDate: true },
      });
      expect(reservations).toHaveLength(2);
      expect(reservations.every((reservation) => reservation.status === "HELD")).toBe(true);
    } finally {
      await cleanupCreated();
    }
  });

  it("allows overlapping segments when the seats are different", async () => {
    const fixture = await createScheduleFixture("different-seat");
    const userA = await createUserFixture("different-seat-a");
    const userB = await createUserFixture("different-seat-b");
    const otherSeat = await prisma.seat.create({
      data: {
        scheduleId: fixture.schedule.id,
        seatClassId: fixture.seatClass.id,
        seatNumber: `B-${randomUUID().slice(0, 8)}`,
      },
      select: { id: true },
    });
    track(created.seatIds, otherSeat.id);
    const now = new Date("2026-12-29T04:00:00.000Z");

    try {
      const first = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userA.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 1,
          toStopOrder: 3,
        },
        { now: () => now },
      );
      track(created.reservationIds, first.id);

      const second = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: otherSeat.id,
          userId: userB.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 2,
          toStopOrder: 3,
        },
        { now: () => new Date("2026-12-29T04:01:00.000Z") },
      );
      track(created.reservationIds, second.id);

      expect(first.status).toBe("HELD");
      expect(second.status).toBe("HELD");
      expect(first.seatId).toBe(fixture.seat.id);
      expect(second.seatId).toBe(otherSeat.id);

      const reservations = await prisma.seatReservation.findMany({
        where: {
          scheduleId: fixture.schedule.id,
          serviceDate: utcDateOnly("2026-12-30"),
          id: { in: [first.id, second.id] },
        },
      });
      expect(reservations).toHaveLength(2);
    } finally {
      await cleanupCreated();
    }
  });

  it("expires a stale HELD reservation when holdExpiresAt is exactly now", async () => {
    const fixture = await createScheduleFixture("expires-at-now");
    const userA = await createUserFixture("expires-at-now-a");
    const userB = await createUserFixture("expires-at-now-b");
    const now = new Date("2026-12-29T04:00:00.000Z");

    try {
      const stale = await prisma.seatReservation.create({
        data: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userA.id,
          serviceDate: utcDateOnly("2026-12-30"),
          fromStopOrder: 1,
          toStopOrder: 3,
          status: "HELD",
          holdExpiresAt: now,
        },
        select: { id: true },
      });
      track(created.reservationIds, stale.id);

      const replacement = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userB.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 2,
          toStopOrder: 3,
        },
        { now: () => now },
      );
      track(created.reservationIds, replacement.id);

      const staleAfter = await prisma.seatReservation.findUnique({ where: { id: stale.id } });
      expect(staleAfter?.status).toBe("EXPIRED");
      expect(replacement.status).toBe("HELD");
      expect(replacement.holdExpiresAt.toISOString()).toBe("2026-12-29T04:10:00.000Z");
    } finally {
      await cleanupCreated();
    }
  });

  it("does not expire a CONFIRMED reservation when creating a non-overlapping hold", async () => {
    const fixture = await createScheduleFixture("confirmed-not-expired");
    const userA = await createUserFixture("confirmed-not-expired-a");
    const userB = await createUserFixture("confirmed-not-expired-b");
    const now = new Date("2026-12-29T04:00:00.000Z");

    try {
      const confirmed = await prisma.seatReservation.create({
        data: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userA.id,
          serviceDate: utcDateOnly("2026-12-30"),
          fromStopOrder: 1,
          toStopOrder: 2,
          status: "CONFIRMED",
          holdExpiresAt: new Date("2026-12-29T03:00:00.000Z"),
        },
        select: { id: true },
      });
      track(created.reservationIds, confirmed.id);

      const createdHold = await createSeatHold(
        {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: userB.id,
          serviceDate: "2026-12-30",
          fromStopOrder: 2,
          toStopOrder: 3,
        },
        { now: () => now },
      );
      track(created.reservationIds, createdHold.id);

      const confirmedAfter = await prisma.seatReservation.findUnique({ where: { id: confirmed.id } });
      expect(confirmedAfter?.status).toBe("CONFIRMED");
      expect(confirmedAfter?.holdExpiresAt?.toISOString()).toBe("2026-12-29T03:00:00.000Z");
      expect(createdHold.status).toBe("HELD");
    } finally {
      await cleanupCreated();
    }
  });

  it("expires only eligible HELD reservations in a bounded batch", async () => {
    const fixture = await createScheduleFixture("expire-batch");
    const user = await createUserFixture("expire-batch");
    const now = new Date("2026-12-29T04:00:00.000Z");

    try {
      const expired = await prisma.seatReservation.create({
        data: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          serviceDate: utcDateOnly("2026-12-30"),
          fromStopOrder: 1,
          toStopOrder: 2,
          status: "HELD",
          holdExpiresAt: new Date("2026-12-29T03:59:59.999Z"),
        },
        select: { id: true },
      });
      track(created.reservationIds, expired.id);

      const future = await prisma.seatReservation.create({
        data: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          serviceDate: utcDateOnly("2026-12-31"),
          fromStopOrder: 1,
          toStopOrder: 2,
          status: "HELD",
          holdExpiresAt: new Date("2099-12-31T23:59:59.999Z"),
        },
        select: { id: true },
      });
      track(created.reservationIds, future.id);

      const confirmedBooking = await prisma.booking.create({
        data: {
          bookingReference: `RB-expire-${randomUUID()}`,
          userId: user.id,
          scheduleId: fixture.schedule.id,
          serviceDate: utcDateOnly("2026-12-30"),
          status: "CONFIRMED",
        },
        select: { id: true },
      });
      track(created.bookingIds, confirmedBooking.id);

      const confirmed = await prisma.seatReservation.create({
        data: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          bookingId: confirmedBooking.id,
          serviceDate: utcDateOnly("2027-01-01"),
          fromStopOrder: 1,
          toStopOrder: 2,
          status: "CONFIRMED",
          holdExpiresAt: null,
        },
        select: { id: true },
      });
      track(created.reservationIds, confirmed.id);

      const heldWithBooking = await prisma.seatReservation.create({
        data: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          bookingId: confirmedBooking.id,
          serviceDate: utcDateOnly("2027-01-02"),
          fromStopOrder: 1,
          toStopOrder: 2,
          status: "HELD",
          holdExpiresAt: new Date("2026-12-29T03:00:00.000Z"),
        },
        select: { id: true },
      });
      track(created.reservationIds, heldWithBooking.id);

      const result = await expireHeldReservations(
        { batchSize: 10 },
        { prisma },
      );

      expect(result.lockAcquired).toBe(true);
      expect(result.expiredReservationIds).toContain(expired.id);

      const stored = await prisma.seatReservation.findMany({
        where: {
          id: {
            in: [
              expired.id,
              future.id,
              confirmed.id,
              heldWithBooking.id,
            ],
          },
        },
        select: { id: true, status: true, bookingId: true },
      });
      const byId = new Map(stored.map((reservation) => [reservation.id, reservation]));

      expect(byId.get(expired.id)?.status).toBe("EXPIRED");
      expect(byId.get(future.id)?.status).toBe("HELD");
      expect(byId.get(confirmed.id)?.status).toBe("CONFIRMED");
      expect(byId.get(heldWithBooking.id)?.status).toBe("HELD");
    } finally {
      await cleanupCreated();
    }
  });

  it("uses the advisory lock to prevent concurrent expiration processing", async () => {
    const fixture = await createScheduleFixture("expire-lock");
    const user = await createUserFixture("expire-lock");
    const lockClient = createIndependentPrismaClient("bsr3-expire-lock-test");
    const secondClient = createIndependentPrismaClient("bsr3-expire-second-test");
    let lockTransaction;
    let lockOutcome;
    let lockPid;
    let secondExecution;
    let secondOutcome;
    let originalError;
    const cleanupErrors = [];
    let lockTransactionClosed = false;
    let secondExecutionClosed = false;
    let fixtureCleanupAllowed = false;
    const lockAcquired = deferred();
    const releaseLock = deferred();

    try {
      const expired = await prisma.seatReservation.create({
        data: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          serviceDate: utcDateOnly("2026-12-30"),
          fromStopOrder: 1,
          toStopOrder: 2,
          status: "HELD",
          holdExpiresAt: new Date("2026-12-29T03:59:59.999Z"),
        },
        select: { id: true },
      });
      track(created.reservationIds, expired.id);

      lockTransaction = lockClient.$transaction(async (tx) => {
        const pidRows = await tx.$queryRaw`
          SELECT pg_backend_pid() AS pid
        `;
        lockPid = pidRows[0]?.pid;

        const lockRows = await tx.$queryRaw`
          SELECT pg_try_advisory_xact_lock(
            hashtext('railbondhu:reservation-expiration')
          ) AS acquired
        `;
        expect(lockRows[0]?.acquired).toBe(true);
        lockAcquired.resolve();
        await releaseLock.promise;
      });
      lockOutcome = lockTransaction.then(
        (value) => ({ value }),
        (error) => ({ error }),
      );

      await withTimeout(
        lockAcquired.promise,
        5000,
        "Transaction A did not acquire the expiration advisory lock.",
      );

      secondExecution = expireHeldReservations(
        { batchSize: 10 },
        { prisma: secondClient },
      );
      secondOutcome = secondExecution.then(
        (value) => ({ value }),
        (error) => ({ error }),
      );

      const secondExecutionResult = await withTimeout(
        secondOutcome,
        5000,
        "Second expiration execution did not exit after lock contention.",
      );
      if (secondExecutionResult.error) {
        throw secondExecutionResult.error;
      }
      const secondResult = secondExecutionResult.value;

      expect(secondResult).toEqual({
        lockAcquired: false,
        processed: 0,
        expiredReservationIds: [],
      });

      const stillHeld = await prisma.seatReservation.findUnique({
        where: { id: expired.id },
        select: { status: true },
      });
      expect(stillHeld?.status).toBe("HELD");

      secondExecution = undefined;
      secondOutcome = undefined;

      releaseLock.resolve();
      const lockResult = await withTimeout(
        lockOutcome,
        5000,
        "Lock transaction did not complete.",
      );
      if (lockResult.error) {
        throw lockResult.error;
      }
      lockTransaction = undefined;
      lockOutcome = undefined;

      const retry = await expireHeldReservations(
        { batchSize: 10 },
        { prisma: secondClient },
      );
      expect(retry.lockAcquired).toBe(true);
      expect(retry.expiredReservationIds).toEqual([expired.id]);

      const expiredAfterRetry = await prisma.seatReservation.findUnique({
        where: { id: expired.id },
        select: { status: true },
      });
      expect(expiredAfterRetry?.status).toBe("EXPIRED");
    } catch (error) {
      originalError = error;
      throw error;
    } finally {
      releaseLock.resolve();

      try {
        if (lockTransaction) {
          try {
            const lockResult = await withTimeout(
              lockOutcome,
              5000,
              "Lock transaction did not finish.",
            );
            if (lockResult.error && lockResult.error !== originalError) {
              cleanupErrors.push(lockResult.error);
            }
            lockTransactionClosed = true;
          } catch (lockError) {
            if (!Number.isInteger(lockPid) || lockPid <= 0) {
              cleanupErrors.push(
                new Error(
                  "Lock transaction did not finish and its backend PID is unavailable.",
                ),
              );
              cleanupErrors.push(lockError);
              lockTransactionClosed = false;
            } else {
              try {
                await terminateBackend(lockClient, lockPid);
                await lockTransaction.catch(() => undefined);
                await waitForBackendExit(lockClient, lockPid);
                lockTransactionClosed = true;
              } catch (terminationError) {
                cleanupErrors.push(terminationError);
              }

              if (lockError instanceof Error) {
                cleanupErrors.push(lockError);
              } else {
                cleanupErrors.push(new Error(String(lockError)));
              }
            }
          }
        }

        if (!lockTransaction) {
          lockTransactionClosed = true;
        }

        if (secondExecution) {
          try {
            const secondExecutionResult = await withTimeout(
              secondOutcome,
              5000,
              "Second expiration execution did not finish.",
            );
            if (
              secondExecutionResult.error &&
              secondExecutionResult.error !== originalError
            ) {
              cleanupErrors.push(secondExecutionResult.error);
            }
            secondExecutionClosed = true;
          } catch (secondError) {
            let secondPid;
            try {
              const rows = await withTimeout(
                lockClient.$queryRaw`
                  SELECT pid
                  FROM pg_stat_activity
                  WHERE application_name = 'bsr3-expire-second-test'
                    AND datname = current_database()
                `,
                5000,
                "Could not identify the second expiration backend.",
              );
              secondPid = rows[0]?.pid;
            } catch (lookupError) {
              cleanupErrors.push(lookupError);
            }

            if (!Number.isInteger(secondPid) || secondPid <= 0) {
              cleanupErrors.push(
                new Error(
                  "Second expiration execution did not finish and its backend PID is unavailable.",
                ),
              );
              secondExecutionClosed = false;
            } else {
              try {
                await terminateBackend(lockClient, secondPid);
                await secondExecution.catch(() => undefined);
                await waitForBackendExit(lockClient, secondPid);
                secondExecutionClosed = true;
              } catch (terminationError) {
                cleanupErrors.push(terminationError);
              }
            }

            if (secondError instanceof Error) {
              cleanupErrors.push(secondError);
            } else {
              cleanupErrors.push(new Error(String(secondError)));
            }
          }
        }

        if (!secondExecution) {
          secondExecutionClosed = true;
        }

        fixtureCleanupAllowed =
          lockTransactionClosed &&
          (secondExecution ? secondExecutionClosed : true);
      } finally {
        try {
          await withTimeout(
            secondClient.$disconnect(),
            5000,
            "Second expiration client did not disconnect.",
          );
        } catch (disconnectError) {
          cleanupErrors.push(disconnectError);
        } finally {
          try {
            await withTimeout(
              lockClient.$disconnect(),
              5000,
              "Lock transaction client did not disconnect.",
            );
          } catch (disconnectError) {
            cleanupErrors.push(disconnectError);
          } finally {
            try {
              if (fixtureCleanupAllowed) {
                await cleanupCreated();
              } else {
                cleanupErrors.push(
                  new Error(
                    "Fixture cleanup skipped because transaction termination could not be verified.",
                  ),
                );
              }
            } catch (cleanupError) {
              cleanupErrors.push(cleanupError);
            }
          }
        }
      }

      if (cleanupErrors.length > 0) {
        const message = originalError
          ? "Reservation expiration lock test failed and cleanup also failed."
          : "Reservation expiration lock test cleanup failed.";
        throw new AggregateError(
          originalError ? [originalError, ...cleanupErrors] : cleanupErrors,
          message,
        );
      }
    }
  });

  it("expires no more than the requested batch and processes the remainder on retry", async () => {
    const fixture = await createScheduleFixture("expire-batch-cutoff");
    const user = await createUserFixture("expire-batch-cutoff");
    const batchSize = 2;
    const expiredCandidates = [];

    try {
      for (let index = 0; index < 5; index += 1) {
        const serviceDate = new Date(Date.UTC(2026, 11, 30 + index));
        const reservation = await prisma.seatReservation.create({
          data: {
            scheduleId: fixture.schedule.id,
            seatId: fixture.seat.id,
            userId: user.id,
            serviceDate,
            fromStopOrder: 1,
            toStopOrder: 2,
            status: "HELD",
            holdExpiresAt: new Date(
              `2026-12-29T03:${String(index).padStart(2, "0")}:00.000Z`,
            ),
          },
          select: { id: true },
        });
        expiredCandidates.push(reservation.id);
        track(created.reservationIds, reservation.id);
      }

      const first = await expireHeldReservations(
        { batchSize },
        { prisma },
      );
      expect(first.lockAcquired).toBe(true);
      expect(first.processed).toBe(batchSize);
      expect(first.expiredReservationIds).toHaveLength(batchSize);

      const afterFirst = await prisma.seatReservation.findMany({
        where: { id: { in: expiredCandidates } },
        select: { id: true, status: true },
      });
      expect(afterFirst.filter((row) => row.status === "EXPIRED")).toHaveLength(batchSize);
      expect(afterFirst.filter((row) => row.status === "HELD")).toHaveLength(
        expiredCandidates.length - batchSize,
      );

      const second = await expireHeldReservations(
        { batchSize },
        { prisma },
      );
      expect(second.lockAcquired).toBe(true);
      expect(second.processed).toBe(batchSize);

      const afterSecond = await prisma.seatReservation.findMany({
        where: { id: { in: expiredCandidates } },
        select: { id: true, status: true },
      });
      expect(afterSecond.filter((row) => row.status === "EXPIRED")).toHaveLength(
        batchSize * 2,
      );
      expect(afterSecond.filter((row) => row.status === "HELD")).toHaveLength(1);

      const third = await expireHeldReservations(
        { batchSize },
        { prisma },
      );
      expect(third.lockAcquired).toBe(true);
      expect(third.processed).toBe(1);

      const fourth = await expireHeldReservations(
        { batchSize },
        { prisma },
      );
      expect(fourth.lockAcquired).toBe(true);
      expect(fourth.processed).toBe(0);
      expect(fourth.expiredReservationIds).toEqual([]);

      const afterFourth = await prisma.seatReservation.findMany({
        where: { id: { in: expiredCandidates } },
        select: { id: true, status: true },
      });
      expect(afterFourth).toHaveLength(expiredCandidates.length);
      expect(afterFourth.every((row) => row.status === "EXPIRED")).toBe(true);
    } finally {
      await cleanupCreated();
    }
  });

  it("rejects confirmed cancellation after waiting for a row lock past the deadline", async () => {
    const fixture = await createScheduleFixture("cancel-lock-wait");
    const user = await createUserFixture("cancel-lock-wait");
    const lockClient = createIndependentPrismaClient("bsr2-lock-test");
    const cancellationClient = createIndependentPrismaClient("bsr2-cancellation-test");
    const lockAcquired = deferred();
    const releaseLock = deferred();
    let transactionA;
    let cancellationPromise;
    let cancellationOutcome;
    let transactionAPid;
    let cancellationBackendPid;
    let originalError;
    const cleanupErrors = [];
    let transactionAClosed = false;
    let cancellationTransactionClosed = false;
    let fixtureCleanupAllowed = false;

    try {
      const database = await lockClient.$queryRaw`
        SELECT current_database() AS database
      `;
      expect(database[0]?.database).toBe("railbondhu_shadow");

      const databaseNowRows = await lockClient.$queryRaw`
        SELECT clock_timestamp() AS "databaseNow"
      `;
      const databaseNow = databaseNowRows[0]?.databaseNow;
      expect(databaseNow).toBeInstanceOf(Date);

      const departureInstant = new Date(databaseNow.getTime() + 2 * 60 * 60 * 1000 + 3000);
      const serviceDate = utcDateOnly(
        `${departureInstant.getUTCFullYear()}-${String(
          departureInstant.getUTCMonth() + 1,
        ).padStart(2, "0")}-${String(departureInstant.getUTCDate()).padStart(2, "0")}`,
      );
      const departureTime = new Date(
        Date.UTC(
          1970,
          0,
          1,
          departureInstant.getUTCHours(),
          departureInstant.getUTCMinutes(),
          departureInstant.getUTCSeconds(),
        ),
      );

      await prisma.trainStop.updateMany({
        where: { scheduleId: fixture.schedule.id, stopOrder: 1 },
        data: {
          departureTime,
          departureDayOffset: 0,
        },
      });

      const booking = await prisma.booking.create({
        data: {
          bookingReference: `RB-lock-${randomUUID()}`,
          userId: user.id,
          scheduleId: fixture.schedule.id,
          serviceDate,
          status: "CONFIRMED",
        },
        select: { id: true },
      });
      track(created.bookingIds, booking.id);

      const reservation = await prisma.seatReservation.create({
        data: {
          scheduleId: fixture.schedule.id,
          seatId: fixture.seat.id,
          userId: user.id,
          bookingId: booking.id,
          serviceDate,
          fromStopOrder: 1,
          toStopOrder: 2,
          status: "CONFIRMED",
          holdExpiresAt: null,
        },
        select: { id: true },
      });
      track(created.reservationIds, reservation.id);

      const passenger = await prisma.passenger.create({
        data: {
          bookingId: booking.id,
          seatReservationId: reservation.id,
          fullName: "Lock Wait Passenger",
          age: 30,
        },
        select: { id: true },
      });
      track(created.passengerIds, passenger.id);

      const deadline = new Date(departureInstant.getTime() - 2 * 60 * 60 * 1000);

      transactionA = lockClient.$transaction(async (tx) => {
        const pidRows = await tx.$queryRaw`
          SELECT pg_backend_pid() AS pid
        `;
        transactionAPid = pidRows[0]?.pid;

        await tx.$queryRaw`
          SELECT "id"
          FROM "SeatReservation"
          WHERE "id" = ${reservation.id}
          FOR UPDATE
        `;
        lockAcquired.resolve();
        await releaseLock.promise;
      });

      await withTimeout(
        lockAcquired.promise,
        5000,
        "Transaction A did not acquire the reservation row lock.",
      );

      cancellationPromise = cancelReservation(
        { reservationId: reservation.id, userId: user.id },
        { prisma: cancellationClient },
      );
      cancellationOutcome = cancellationPromise.then(
        (value) => ({ value }),
        (error) => ({ error }),
      );

      await waitFor(
        async () => {
          const blockers = await lockClient.$queryRaw`
            SELECT
              pid,
              query,
              pg_blocking_pids(pid) AS blockers
            FROM pg_stat_activity
            WHERE application_name = 'bsr2-cancellation-test'
              AND datname = current_database()
              AND wait_event_type = 'Lock'
              AND query ILIKE '%FROM "SeatReservation" AS reservation%'
              AND query ILIKE '%FOR UPDATE OF reservation%'
              AND ${transactionAPid} = ANY(pg_blocking_pids(pid))
          `;

          if (blockers.length === 0) return false;
          cancellationBackendPid = blockers[0].pid;
          return true;
        },
        5000,
        "Cancellation did not reach the row-lock wait.",
      );

      await waitFor(
        async () => {
          const rows = await lockClient.$queryRaw`
            SELECT clock_timestamp() AS "databaseNow"
          `;
          const currentDatabaseTime = rows[0]?.databaseNow;
          return (
            currentDatabaseTime instanceof Date &&
            currentDatabaseTime.getTime() >= deadline.getTime()
          );
        },
        10000,
        "The PostgreSQL deadline did not pass before releasing the row lock.",
      );

      releaseLock.resolve();
      await withTimeout(transactionA, 5000, "Transaction A did not finish.");
      transactionA = undefined;

      const cancellationResult = await cancellationOutcome;
      expect(cancellationResult.error).toMatchObject({
        status: 409,
        code: "RESERVATION_CANCELLATION_DEADLINE_PASSED",
      });
      cancellationPromise = undefined;

      const [storedReservation, storedBooking, storedPassenger] = await Promise.all([
        prisma.seatReservation.findUnique({
          where: { id: reservation.id },
          select: { status: true, bookingId: true },
        }),
        prisma.booking.findUnique({
          where: { id: booking.id },
          select: { id: true, status: true },
        }),
        prisma.passenger.findUnique({
          where: { id: passenger.id },
          select: { id: true, bookingId: true, seatReservationId: true },
        }),
      ]);

      expect(storedReservation).toMatchObject({
        status: "CONFIRMED",
        bookingId: booking.id,
      });
      expect(storedBooking).toMatchObject({
        id: booking.id,
        status: "CONFIRMED",
      });
      expect(storedPassenger).toMatchObject({
        id: passenger.id,
        bookingId: booking.id,
        seatReservationId: reservation.id,
      });
    } catch (error) {
      originalError = error;
      throw error;
    } finally {
      releaseLock.resolve();

      try {
        if (transactionA) {
          try {
            await withTimeout(transactionA, 5000, "Transaction A did not finish.");
            transactionAClosed = true;
          } catch (transactionAError) {
            if (!Number.isInteger(transactionAPid) || transactionAPid <= 0) {
              cleanupErrors.push(
                new Error(
                  "Transaction A did not finish and its backend PID is unavailable.",
                ),
              );
              cleanupErrors.push(transactionAError);
              transactionAClosed = false;
            } else {
              try {
                await terminateBackend(lockClient, transactionAPid);
                await transactionA.catch(() => undefined);
                await waitForBackendExit(lockClient, transactionAPid);
                transactionAClosed = true;
              } catch (terminationError) {
                cleanupErrors.push(terminationError);
              }

              if (transactionAError instanceof Error) {
                cleanupErrors.push(transactionAError);
              } else {
                cleanupErrors.push(new Error(String(transactionAError)));
              }
            }
          }

        }

        if (!transactionA) {
          transactionAClosed = true;
        }

        if (cancellationPromise) {
          try {
            await withTimeout(cancellationPromise, 5000, "Cancellation did not finish.");
            cancellationTransactionClosed = true;
          } catch (cancellationError) {
            if (!Number.isInteger(cancellationBackendPid) || cancellationBackendPid <= 0) {
              cleanupErrors.push(
                new Error(
                  "Cancellation transaction did not finish and its backend PID is unavailable.",
                ),
              );
              cancellationTransactionClosed = false;
            } else {
              try {
                await terminateBackend(lockClient, cancellationBackendPid);
                await cancellationPromise.catch(() => undefined);
                await waitForBackendExit(lockClient, cancellationBackendPid);
                cancellationTransactionClosed = true;
              } catch (terminationError) {
                cleanupErrors.push(terminationError);
              }
            }

            if (cancellationError instanceof Error) {
              cleanupErrors.push(cancellationError);
            } else {
              cleanupErrors.push(new Error(String(cancellationError)));
            }
          }

          if (!cancellationPromise) {
            cancellationTransactionClosed = true;
          }
        }

        fixtureCleanupAllowed =
          transactionAClosed &&
          (cancellationPromise ? cancellationTransactionClosed : true);
      } finally {
        try {
          await cancellationClient.$disconnect();
        } catch (disconnectError) {
          cleanupErrors.push(disconnectError);
        } finally {
          try {
            await lockClient.$disconnect();
          } catch (disconnectError) {
            cleanupErrors.push(disconnectError);
          } finally {
            try {
              if (fixtureCleanupAllowed) {
                await cleanupCreated();
              } else {
                cleanupErrors.push(
                  new Error(
                    "Fixture cleanup skipped because transaction termination could not be verified.",
                  ),
                );
              }
            } catch (cleanupError) {
              cleanupErrors.push(cleanupError);
            }
          }
        }
      }

      if (cleanupErrors.length > 0) {
        const message = originalError
          ? "Reservation lock-wait test failed and cleanup also failed."
          : "Reservation lock-wait test cleanup failed.";
        throw new AggregateError(
          originalError ? [originalError, ...cleanupErrors] : cleanupErrors,
          message,
        );
      }
    }
  });
});
