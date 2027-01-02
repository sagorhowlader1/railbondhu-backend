import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../src/common/errors.js";
import { createSeatHoldSchema } from "../src/modules/reservations/validator.js";

const { mockGetSession, mockCreateSeatHold, mockCancelReservation } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockCreateSeatHold: vi.fn(),
  mockCancelReservation: vi.fn(),
}));

vi.mock("../src/config/auth.js", () => ({
  auth: { api: { getSession: mockGetSession } },
}));

vi.mock("../src/modules/reservations/service.js", () => ({
  createSeatHold: mockCreateSeatHold,
  cancelReservation: mockCancelReservation,
}));

import { createApp } from "../src/app.js";

async function withServer(handler) {
  const server = createApp().listen(0);
  const { port } = server.address();
  try {
    await handler(port);
  } finally {
    server.close();
  }
}

function createSession({ cookies = [], user = { id: "user-1" } } = {}) {
  const headers = new Headers();
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }
  return {
    headers,
    response: user === null ? null : { user, session: { id: "session-1" } },
  };
}

const requestBody = {
  scheduleId: "schedule-1",
  seatId: "seat-1",
  serviceDate: "2026-12-30",
  fromStopOrder: 1,
  toStopOrder: 2,
};

describe("reservation hold routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a hold for an authenticated POST", async () => {
    mockGetSession.mockResolvedValue(createSession());
    mockCreateSeatHold.mockResolvedValue({
      id: "reservation-1",
      ...requestBody,
      userId: "user-1",
      status: "HELD",
    });

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/reservations/holds`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(requestBody),
        },
      );
      const body = await response.json();

      expect(response.status).toBe(201);
      expect(body).toEqual({
        success: true,
        message: "Seat hold created successfully",
        data: {
          id: "reservation-1",
          ...requestBody,
          userId: "user-1",
          status: "HELD",
        },
      });
      expect(mockCreateSeatHold).toHaveBeenCalledExactlyOnceWith({
        ...requestBody,
        userId: "user-1",
      });
    });
  });

  it("returns 401 for unauthenticated requests", async () => {
    mockGetSession.mockResolvedValue(createSession({ user: null }));

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/reservations/holds`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(requestBody),
        },
      );
      const body = await response.json();

      expect(response.status).toBe(401);
      expect(body.error.code).toBe("UNAUTHORIZED");
      expect(mockCreateSeatHold).not.toHaveBeenCalled();
    });
  });

  it("returns 400 for invalid input reported by the service", async () => {
    mockGetSession.mockResolvedValue(createSession());
    mockCreateSeatHold.mockRejectedValue(
      new AppError("Schedule ID is required.", 400, "VALIDATION_ERROR"),
    );

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/reservations/holds`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const body = await response.json();

      expect(response.status).toBe(400);
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(mockCreateSeatHold).toHaveBeenCalledExactlyOnceWith({
        userId: "user-1",
      });
    });
  });

  it("rejects malformed input through the real Zod validator", () => {
    const result = createSeatHoldSchema.safeParse({
      scheduleId: "schedule-1",
      seatId: "seat-1",
      userId: "user-1",
      serviceDate: "2026-02-30",
      fromStopOrder: 1,
      toStopOrder: 2,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["serviceDate"],
          message: "Service date must be a valid calendar date.",
        }),
      );
    }
  });
});

describe("reservation cancellation routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("cancels an authenticated reservation", async () => {
    mockGetSession.mockResolvedValue(createSession());
    mockCancelReservation.mockResolvedValue({
      id: "reservation-1",
      status: "CANCELLED",
      userId: "user-1",
      serviceDate: "2026-12-30",
    });

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/reservations/reservation-1`,
        { method: "DELETE" },
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body).toEqual({
        success: true,
        message: "Reservation cancelled successfully",
        data: {
          id: "reservation-1",
          status: "CANCELLED",
          userId: "user-1",
          serviceDate: "2026-12-30",
        },
      });
      expect(mockCancelReservation).toHaveBeenCalledExactlyOnceWith({
        reservationId: "reservation-1",
        userId: "user-1",
      });
    });
  });

  it("returns 401 for unauthenticated cancellation", async () => {
    mockGetSession.mockResolvedValue(createSession({ user: null }));

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/reservations/reservation-1`,
        { method: "DELETE" },
      );
      const body = await response.json();

      expect(response.status).toBe(401);
      expect(body.error.code).toBe("UNAUTHORIZED");
      expect(mockCancelReservation).not.toHaveBeenCalled();
    });
  });

  it("routes cancellation conflicts through the global error handler", async () => {
    mockGetSession.mockResolvedValue(createSession());
    mockCancelReservation.mockRejectedValue(
      new AppError(
        "Reservation is already cancelled.",
        409,
        "RESERVATION_ALREADY_CANCELLED",
      ),
    );

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/reservations/reservation-1`,
        { method: "DELETE" },
      );
      const body = await response.json();

      expect(response.status).toBe(409);
      expect(body.error.code).toBe("RESERVATION_ALREADY_CANCELLED");
    });
  });
});
