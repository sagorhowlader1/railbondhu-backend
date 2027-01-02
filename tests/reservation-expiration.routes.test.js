import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockExpireHeldReservations } = vi.hoisted(() => ({
  mockExpireHeldReservations: vi.fn(),
}));

vi.mock("../src/modules/reservations/service.js", () => ({
  createSeatHold: vi.fn(),
  cancelReservation: vi.fn(),
  expireHeldReservations: mockExpireHeldReservations,
}));

import { createApp } from "../src/app.js";

describe("reservation expiration route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret-at-least-16";
  });

  it("rejects missing credentials", async () => {
    const server = createApp().listen(0);
    const { port } = server.address();

    try {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/reservations/expire`,
        { method: "POST" },
      );

      expect(response.status).toBe(401);
      expect(mockExpireHeldReservations).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it("accepts valid Vercel-style bearer credentials", async () => {
    mockExpireHeldReservations.mockResolvedValue({
      lockAcquired: true,
      processed: 0,
      expiredReservationIds: [],
    });
    const server = createApp().listen(0);
    const { port } = server.address();

    try {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/reservations/expire`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${process.env.CRON_SECRET}`,
          },
        },
      );

      expect(response.status).toBe(200);
      expect(mockExpireHeldReservations).toHaveBeenCalledTimes(1);
    } finally {
      server.close();
    }
  });
});
