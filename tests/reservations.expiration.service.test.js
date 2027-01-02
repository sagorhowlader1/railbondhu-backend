import { describe, expect, it, vi } from "vitest";

import {
  EXPIRATION_ADVISORY_LOCK_KEY,
  expireHeldReservations,
} from "../src/modules/reservations/service.js";

function setup({ lockAcquired = true, expiredIds = [] } = {}) {
  const tx = {
    $queryRaw: vi
      .fn()
      .mockResolvedValueOnce([{ acquired: lockAcquired }])
      .mockResolvedValueOnce(expiredIds.map((id) => ({ id }))),
  };
  const db = {
    $transaction: vi.fn((callback) => callback(tx)),
  };

  return { db, tx };
}

describe("expireHeldReservations", () => {
  it("uses PostgreSQL time and expires only eligible HELD rows", async () => {
    const { db, tx } = setup({ expiredIds: ["reservation-1"] });

    const result = await expireHeldReservations({}, { prisma: db });

    expect(result).toEqual({
      lockAcquired: true,
      processed: 1,
      expiredReservationIds: ["reservation-1"],
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);

    const [lockSql, ...lockValues] = tx.$queryRaw.mock.calls[0];
    expect(lockSql.join("")).toContain("pg_try_advisory_xact_lock");
    expect(lockValues).toEqual([EXPIRATION_ADVISORY_LOCK_KEY]);

    const [expirationSql, ...expirationValues] = tx.$queryRaw.mock.calls[1];
    const expirationText = expirationSql.join("");
    expect(expirationText).toContain('"status" = \'HELD\'');
    expect(expirationText).toContain('"bookingId" IS NULL');
    expect(expirationText).toContain('"holdExpiresAt" IS NOT NULL');
    expect(expirationText).toContain('"holdExpiresAt" <= clock_timestamp()');
    expect(expirationText).toContain("FOR UPDATE SKIP LOCKED");
    expect(expirationValues).toEqual([500]);
  });

  it("exits safely when another worker holds the advisory lock", async () => {
    const { db, tx } = setup({ lockAcquired: false });

    await expect(expireHeldReservations({}, { prisma: db })).resolves.toEqual({
      lockAcquired: false,
      processed: 0,
      expiredReservationIds: [],
    });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it("respects a valid custom batch limit", async () => {
    const { db, tx } = setup({ expiredIds: [] });

    await expireHeldReservations({ batchSize: 25 }, { prisma: db });

    const [, ...values] = tx.$queryRaw.mock.calls[1];
    expect(values).toEqual([25]);
  });

  it("rejects invalid batch limits", async () => {
    await expect(
      expireHeldReservations({ batchSize: 0 }, { prisma: {} }),
    ).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
    });
  });
});
