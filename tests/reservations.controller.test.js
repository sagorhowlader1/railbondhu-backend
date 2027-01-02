import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../src/common/errors.js";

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

import {
  cancelReservationController,
  createSeatHoldController,
} from "../src/modules/reservations/controller.js";

function createRes() {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  res.append = vi.fn().mockReturnValue(res);
  return res;
}

function createSession({ cookies = [], user = { id: "user-1" } } = {}) {
  return {
    headers: { getSetCookie: vi.fn().mockReturnValue(cookies) },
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

const reservation = {
  id: "reservation-1",
  scheduleId: "schedule-1",
  seatId: "seat-1",
  userId: "user-1",
  serviceDate: "2026-12-30",
  fromStopOrder: 1,
  toStopOrder: 2,
  status: "HELD",
  holdExpiresAt: new Date("2026-12-30T04:10:00.000Z"),
  createdAt: new Date("2026-12-30T04:00:00.000Z"),
  updatedAt: new Date("2026-12-30T04:00:00.000Z"),
};

describe("createSeatHoldController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates a hold using the authenticated server-derived userId", async () => {
    const req = {
      headers: { cookie: "session=abc" },
      body: { ...requestBody, userId: "client-supplied-user" },
    };
    const res = createRes();
    const next = vi.fn();
    mockGetSession.mockResolvedValue(createSession());
    mockCreateSeatHold.mockResolvedValue(reservation);

    await createSeatHoldController(req, res, next);

    expect(mockGetSession).toHaveBeenCalledExactlyOnceWith({
      headers: req.headers,
      returnHeaders: true,
    });
    expect(mockCreateSeatHold).toHaveBeenCalledExactlyOnceWith({
      ...requestBody,
      userId: "user-1",
    });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      message: "Seat hold created successfully",
      data: reservation,
    });
    expect(next).not.toHaveBeenCalled();
  });

  it("forwards refreshed cookies in order before creating the hold", async () => {
    const cookies = [
      "session=rotated; Path=/; HttpOnly",
      "session.sig=abc; Path=/",
    ];
    const req = {
      headers: { cookie: "session=old" },
      body: { ...requestBody, userId: "client-supplied-user" },
    };
    const res = createRes();
    const next = vi.fn();
    mockGetSession.mockResolvedValue(createSession({ cookies }));
    mockCreateSeatHold.mockResolvedValue(reservation);

    await createSeatHoldController(req, res, next);

    expect(res.append).toHaveBeenCalledTimes(2);
    expect(res.append).toHaveBeenNthCalledWith(1, "Set-Cookie", cookies[0]);
    expect(res.append).toHaveBeenNthCalledWith(2, "Set-Cookie", cookies[1]);
    expect(res.append.mock.invocationCallOrder[0]).toBeLessThan(
      mockCreateSeatHold.mock.invocationCallOrder[0],
    );
    expect(mockCreateSeatHold).toHaveBeenCalledExactlyOnceWith({
      ...requestBody,
      userId: "user-1",
    });
  });

  describe("cancelReservationController", () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it("cancels using the authenticated server-derived userId", async () => {
      const req = {
        headers: { cookie: "session=abc" },
        params: { reservationId: "reservation-1" },
        body: { userId: "client-supplied-user" },
      };
      const res = createRes();
      const next = vi.fn();
      mockGetSession.mockResolvedValue(createSession());
      mockCancelReservation.mockResolvedValue({
        ...reservation,
        status: "CANCELLED",
      });

      await cancelReservationController(req, res, next);

      expect(mockCancelReservation).toHaveBeenCalledExactlyOnceWith({
        reservationId: "reservation-1",
        userId: "user-1",
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: "Reservation cancelled successfully",
        data: {
          ...reservation,
          status: "CANCELLED",
        },
      });
      expect(next).not.toHaveBeenCalled();
    });

    it("forwards refreshed cookies before cancelling", async () => {
      const cookies = [
        "session=rotated; Path=/; HttpOnly",
        "session.sig=abc; Path=/",
      ];
      const req = {
        headers: { cookie: "session=old" },
        params: { reservationId: "reservation-1" },
      };
      const res = createRes();
      const next = vi.fn();
      mockGetSession.mockResolvedValue(createSession({ cookies }));
      mockCancelReservation.mockResolvedValue({
        ...reservation,
        status: "CANCELLED",
      });

      await cancelReservationController(req, res, next);

      expect(res.append).toHaveBeenNthCalledWith(1, "Set-Cookie", cookies[0]);
      expect(res.append).toHaveBeenNthCalledWith(2, "Set-Cookie", cookies[1]);
      expect(res.append.mock.invocationCallOrder[0]).toBeLessThan(
        mockCancelReservation.mock.invocationCallOrder[0],
      );
    });

    it("returns unauthorized when the session is missing", async () => {
      const req = {
        headers: {},
        params: { reservationId: "reservation-1" },
      };
      const res = createRes();
      const next = vi.fn();
      mockGetSession.mockResolvedValue(createSession({ user: null }));

      await cancelReservationController(req, res, next);

      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 401,
          code: "UNAUTHORIZED",
        }),
      );
      expect(mockCancelReservation).not.toHaveBeenCalled();
    });

    it("forwards cancellation service errors", async () => {
      const req = {
        headers: {},
        params: { reservationId: "reservation-1" },
      };
      const res = createRes();
      const next = vi.fn();
      const error = new AppError(
        "Reservation is already cancelled.",
        409,
        "RESERVATION_ALREADY_CANCELLED",
      );
      mockGetSession.mockResolvedValue(createSession());
      mockCancelReservation.mockRejectedValue(error);

      await cancelReservationController(req, res, next);

      expect(next).toHaveBeenCalledWith(error);
      expect(res.status).not.toHaveBeenCalled();
    });
  });

  it("returns unauthorized when the session is missing", async () => {
    const req = { headers: {}, body: requestBody };
    const res = createRes();
    const next = vi.fn();
    mockGetSession.mockResolvedValue(createSession({ user: null }));

    await createSeatHoldController(req, res, next);

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "AppError",
        status: 401,
        code: "UNAUTHORIZED",
      }),
    );
    expect(mockCreateSeatHold).not.toHaveBeenCalled();
  });

  it("forwards service validation errors", async () => {
    const req = { headers: {}, body: requestBody };
    const res = createRes();
    const next = vi.fn();
    const error = new AppError("Schedule ID is required.", 400, "VALIDATION_ERROR");
    mockGetSession.mockResolvedValue(createSession());
    mockCreateSeatHold.mockRejectedValue(error);

    await createSeatHoldController(req, res, next);

    expect(next).toHaveBeenCalledWith(error);
    expect(res.status).not.toHaveBeenCalled();
  });
});
