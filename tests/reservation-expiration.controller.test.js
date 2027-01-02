import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockExpireHeldReservations } = vi.hoisted(() => ({
  mockExpireHeldReservations: vi.fn(),
}));

vi.mock("../src/modules/reservations/service.js", () => ({
  createSeatHold: vi.fn(),
  cancelReservation: vi.fn(),
  expireHeldReservations: mockExpireHeldReservations,
}));

import { expireReservationsController } from "../src/modules/reservations/controller.js";

function createRes() {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

describe("expireReservationsController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret-at-least-16";
  });

  it("rejects missing credentials", async () => {
    const req = { headers: {} };
    const res = createRes();
    const next = vi.fn();

    await expireReservationsController(req, res, next);

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 401,
        code: "UNAUTHORIZED",
      }),
    );
    expect(mockExpireHeldReservations).not.toHaveBeenCalled();
  });

  it("rejects invalid credentials", async () => {
    const req = { headers: { authorization: "Bearer wrong-secret" } };
    const res = createRes();
    const next = vi.fn();

    await expireReservationsController(req, res, next);

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 401,
        code: "UNAUTHORIZED",
      }),
    );
    expect(mockExpireHeldReservations).not.toHaveBeenCalled();
  });

  it("runs expiration and returns execution statistics", async () => {
    const req = {
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    };
    const res = createRes();
    const next = vi.fn();
    mockExpireHeldReservations.mockResolvedValue({
      lockAcquired: true,
      processed: 2,
      expiredReservationIds: ["reservation-1", "reservation-2"],
    });

    await expireReservationsController(req, res, next);

    expect(mockExpireHeldReservations).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: {
        lockAcquired: true,
        processed: 2,
        expiredReservationIds: ["reservation-1", "reservation-2"],
      },
    });
  });
});
