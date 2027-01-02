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

import { bookingConfirmController } from "../src/modules/bookings/controller.js";

function createRes() {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.append = vi.fn().mockReturnValue(res);
  return res;
}

function createSession({ cookies = [], user = { id: "user-1", email: "user@example.com" } } = {}) {
  return {
    headers: { getSetCookie: vi.fn().mockReturnValue(cookies) },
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

describe("bookingConfirmController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves the session with returnHeaders and returns the exact 201 contract", async () => {
    const req = { headers: { cookie: "session=abc" }, body: { ...requestBody } };
    const res = createRes();
    const next = vi.fn();
    mockGetSession.mockResolvedValue(createSession());
    mockConfirmBooking.mockResolvedValue(serviceResult);

    await bookingConfirmController(req, res, next);

    expect(mockGetSession).toHaveBeenCalledExactlyOnceWith({
      headers: req.headers,
      returnHeaders: true,
    });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({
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
    expect(next).not.toHaveBeenCalled();
    expect(mockConfirmBooking).toHaveBeenCalledExactlyOnceWith({
      ...requestBody,
      userId: "user-1",
    });
  });

  it("does not expose scheduleId or createdAt in the booking response", async () => {
    const req = { headers: {}, body: { ...requestBody } };
    const res = createRes();
    const next = vi.fn();
    mockGetSession.mockResolvedValue(createSession());
    mockConfirmBooking.mockResolvedValue(serviceResult);

    await bookingConfirmController(req, res, next);

    const payload = res.json.mock.calls[0][0];
    expect(payload.data.booking).not.toHaveProperty("scheduleId");
    expect(payload.data.booking).not.toHaveProperty("createdAt");
    expect(payload.data).not.toHaveProperty("reservationIds");
    expect(Object.keys(payload.data.booking).sort()).toEqual([
      "bookingReference",
      "id",
      "serviceDate",
      "status",
    ]);
  });

  it("forwards unauthorized to next when the session is missing", async () => {
    const req = { headers: {}, body: { ...requestBody } };
    const res = createRes();
    const next = vi.fn();
    mockGetSession.mockResolvedValue(createSession({ user: null }));

    await bookingConfirmController(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toMatchObject({
      name: "AppError",
      status: 401,
      code: "UNAUTHORIZED",
    });
    expect(mockConfirmBooking).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it("forwards unauthorized when the session response has no user", async () => {
    const req = { headers: {}, body: { ...requestBody } };
    const res = createRes();
    const next = vi.fn();
    mockGetSession.mockResolvedValue({
      headers: { getSetCookie: vi.fn().mockReturnValue([]) },
      response: { session: { id: "session-1" } },
    });

    await bookingConfirmController(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toMatchObject({
      name: "AppError",
      status: 401,
      code: "UNAUTHORIZED",
    });
    expect(mockConfirmBooking).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it("uses the server-derived userId even when the body supplies one", async () => {
    const req = {
      headers: {},
      body: { ...requestBody, userId: "client-supplied-user" },
    };
    const res = createRes();
    const next = vi.fn();
    mockGetSession.mockResolvedValue(createSession());
    mockConfirmBooking.mockResolvedValue(serviceResult);

    await bookingConfirmController(req, res, next);

    expect(mockConfirmBooking).toHaveBeenCalledExactlyOnceWith({
      ...requestBody,
      userId: "user-1",
    });
    expect(mockConfirmBooking.mock.calls[0][0].userId).toBe("user-1");
    expect(next).not.toHaveBeenCalled();
  });

  it("forwards refreshed Set-Cookie headers before calling the service", async () => {
    const cookies = ["session=rotated; Path=/; HttpOnly", "session.sig=abc; Path=/"];
    const req = { headers: {}, body: { ...requestBody } };
    const res = createRes();
    const next = vi.fn();
    mockGetSession.mockResolvedValue(createSession({ cookies }));
    mockConfirmBooking.mockResolvedValue(serviceResult);

    await bookingConfirmController(req, res, next);

    expect(res.append).toHaveBeenCalledTimes(2);
    expect(res.append).toHaveBeenNthCalledWith(1, "Set-Cookie", cookies[0]);
    expect(res.append).toHaveBeenNthCalledWith(2, "Set-Cookie", cookies[1]);
    expect(res.append.mock.invocationCallOrder[0]).toBeLessThan(
      mockConfirmBooking.mock.invocationCallOrder[0],
    );
    expect(next).not.toHaveBeenCalled();
  });

  it("does not append cookies when the session returns none", async () => {
    const req = { headers: {}, body: { ...requestBody } };
    const res = createRes();
    const next = vi.fn();
    mockGetSession.mockResolvedValue(createSession({ cookies: [] }));
    mockConfirmBooking.mockResolvedValue(serviceResult);

    await bookingConfirmController(req, res, next);

    expect(res.append).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("forwards service AppErrors to next and still delivers refreshed cookies", async () => {
    const cookies = ["session=rotated; Path=/; HttpOnly"];
    const req = { headers: {}, body: { ...requestBody } };
    const res = createRes();
    const next = vi.fn();
    const serviceError = new AppError(
      "Reservation is no longer available.",
      409,
      "RESERVATION_UNAVAILABLE",
    );
    mockGetSession.mockResolvedValue(createSession({ cookies }));
    mockConfirmBooking.mockRejectedValue(serviceError);

    await bookingConfirmController(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(serviceError);
    expect(res.append).toHaveBeenCalledWith("Set-Cookie", cookies[0]);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it("forwards getSession errors to next without converting them to 401", async () => {
    const req = { headers: {}, body: { ...requestBody } };
    const res = createRes();
    const next = vi.fn();
    const authInfraError = new Error("session store unavailable");
    mockGetSession.mockRejectedValue(authInfraError);

    await bookingConfirmController(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(authInfraError);
    expect(mockConfirmBooking).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });
});
