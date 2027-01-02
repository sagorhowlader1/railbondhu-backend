import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../src/common/errors.js";

const { mockGetSession, mockConfirmBooking } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockConfirmBooking: vi.fn(),
}));

vi.mock("../src/config/auth.js", () => ({
  auth: { api: { getSession: mockGetSession } },
}));

vi.mock("../src/modules/bookings/service.js", () => ({
  confirmBooking: mockConfirmBooking,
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

function createSession({
  cookies = [],
  user = { id: "user-1", email: "user@example.com" },
} = {}) {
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
  reservationIds: ["res-1"],
  passengers: [{ seatReservationId: "res-1", fullName: "Rahim Ahmed", age: 25 }],
};

const serviceResult = {
  id: "booking-1",
  bookingReference: "RB-cuidvalue",
  status: "CONFIRMED",
  scheduleId: "schedule-1",
  serviceDate: "2026-12-30",
  createdAt: new Date("2026-12-30T10:00:00.000Z"),
  reservationIds: ["res-1"],
  passengers: [{ seatReservationId: "res-1", fullName: "Rahim Ahmed", age: 25 }],
};

function postBooking(port, path = "/api/bookings/confirm", body = requestBody) {
  return fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("booking confirm routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns the exact approved 201 response for an authenticated POST", async () => {
    mockGetSession.mockResolvedValue(createSession());
    mockConfirmBooking.mockResolvedValue(serviceResult);

    await withServer(async (port) => {
      const response = await postBooking(port);
      const body = await response.json();

      expect(response.status).toBe(201);
      expect(body).toEqual({
        success: true,
        message: "Booking confirmed successfully",
        data: {
          booking: {
            id: "booking-1",
            bookingReference: "RB-cuidvalue",
            status: "CONFIRMED",
            serviceDate: "2026-12-30",
          },
          passengers: [
            { seatReservationId: "res-1", fullName: "Rahim Ahmed", age: 25 },
          ],
          reservations: ["res-1"],
        },
      });

      // The contract must not leak private service fields.
      expect(body.data.booking).not.toHaveProperty("scheduleId");
      expect(body.data.booking).not.toHaveProperty("createdAt");
      expect(body.data).not.toHaveProperty("reservationIds");

      expect(mockGetSession).toHaveBeenCalledTimes(1);
      expect(mockConfirmBooking).toHaveBeenCalledExactlyOnceWith({
        ...requestBody,
        userId: "user-1",
      });
    });
  });

  it("forwards refreshed Set-Cookie headers on the 201 response", async () => {
    const cookies = [
      "session=rotated; Path=/; HttpOnly",
      "session.sig=abc; Path=/",
    ];
    mockGetSession.mockResolvedValue(createSession({ cookies }));
    mockConfirmBooking.mockResolvedValue(serviceResult);

    await withServer(async (port) => {
      const response = await postBooking(port);

      expect(response.status).toBe(201);
      expect(response.headers.getSetCookie()).toEqual(cookies);
      expect(mockConfirmBooking).toHaveBeenCalledTimes(1);
    });
  });

  it("returns 401 UNAUTHORIZED when the session is missing", async () => {
    mockGetSession.mockResolvedValue(createSession({ user: null }));

    await withServer(async (port) => {
      const response = await postBooking(port);
      const body = await response.json();

      expect(response.status).toBe(401);
      expect(body).toEqual({
        error: {
          code: "UNAUTHORIZED",
          message: "Unauthorized",
          requestId: expect.any(String),
        },
      });
      expect(mockConfirmBooking).not.toHaveBeenCalled();
    });
  });

  it("routes a service 409 AppError through the global error handler", async () => {
    mockGetSession.mockResolvedValue(createSession());
    mockConfirmBooking.mockRejectedValue(
      new AppError(
        "One or more reservations are no longer available.",
        409,
        "RESERVATION_UNAVAILABLE",
      ),
    );

    await withServer(async (port) => {
      const response = await postBooking(port);
      const body = await response.json();

      expect(response.status).toBe(409);
      expect(body.error.code).toBe("RESERVATION_UNAVAILABLE");
      expect(body.error.message).toBe(
        "One or more reservations are no longer available.",
      );
      expect(typeof body.error.requestId).toBe("string");
      expect(mockConfirmBooking).toHaveBeenCalledTimes(1);
    });
  });

  it("routes a service 400 AppError through the global error handler", async () => {
    mockGetSession.mockResolvedValue(createSession());
    mockConfirmBooking.mockRejectedValue(
      new AppError(
        "reservationIds must contain at least 1 item.",
        400,
        "VALIDATION_ERROR",
      ),
    );

    await withServer(async (port) => {
      const response = await postBooking(port);
      const body = await response.json();

      expect(response.status).toBe(400);
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.message).toBe(
        "reservationIds must contain at least 1 item.",
      );
      expect(typeof body.error.requestId).toBe("string");
      expect(mockConfirmBooking).toHaveBeenCalledTimes(1);
    });
  });

  it("returns 404 for GET /api/bookings/confirm (POST only)", async () => {
    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/bookings/confirm`,
      );
      const body = await response.json();

      expect(response.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
      expect(body.error.message).toBe("Route not found");
      expect(typeof body.error.requestId).toBe("string");
      expect(mockGetSession).not.toHaveBeenCalled();
      expect(mockConfirmBooking).not.toHaveBeenCalled();
    });
  });

  it("returns 404 for an unknown booking path", async () => {
    await withServer(async (port) => {
      const response = await postBooking(port, "/api/bookings/unknown");
      const body = await response.json();

      expect(response.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
      expect(body.error.message).toBe("Route not found");
      expect(mockGetSession).not.toHaveBeenCalled();
      expect(mockConfirmBooking).not.toHaveBeenCalled();
    });
  });

  it("returns 404 when the /api prefix is missing", async () => {
    mockGetSession.mockResolvedValue(createSession());
    mockConfirmBooking.mockResolvedValue(serviceResult);

    await withServer(async (port) => {
      const response = await postBooking(port, "/bookings/confirm");
      const body = await response.json();

      expect(response.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
      expect(body.error.message).toBe("Route not found");
      expect(mockGetSession).not.toHaveBeenCalled();
      expect(mockConfirmBooking).not.toHaveBeenCalled();
    });
  });

  it("succeeds with the correct /api prefix", async () => {
    mockGetSession.mockResolvedValue(createSession());
    mockConfirmBooking.mockResolvedValue(serviceResult);

    await withServer(async (port) => {
      const response = await postBooking(port, "/api/bookings/confirm");
      const body = await response.json();

      expect(response.status).toBe(201);
      expect(body.success).toBe(true);
      expect(body.message).toBe("Booking confirmed successfully");
      expect(mockGetSession).toHaveBeenCalledTimes(1);
      expect(mockConfirmBooking).toHaveBeenCalledTimes(1);
    });
  });

});
