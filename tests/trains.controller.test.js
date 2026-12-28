import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../src/common/errors.js";

const { mockSearchTrains, mockSafeParse } = vi.hoisted(() => ({
  mockSearchTrains: vi.fn(),
  mockSafeParse: vi.fn(),
}));

vi.mock("../src/modules/trains/service.js", () => ({
  searchTrains: mockSearchTrains,
}));

vi.mock("../src/modules/trains/validator.js", () => ({
  trainSearchQuerySchema: {
    safeParse: mockSafeParse,
  },
}));

import { searchTrainsController } from "../src/modules/trains/controller.js";

function createRes() {
  const res = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

describe("searchTrainsController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns HTTP 200 for a valid query", async () => {
    const req = { query: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" } };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: true,
      data: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" },
    });
    mockSearchTrains.mockResolvedValue([]);

    await searchTrainsController(req, res, next);

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("returns success true for a valid query", async () => {
    const req = { query: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" } };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: true,
      data: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" },
    });
    mockSearchTrains.mockResolvedValue([]);

    await searchTrainsController(req, res, next);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    );
  });

  it("returns journeyDate matching the validated query date", async () => {
    const req = { query: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" } };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: true,
      data: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" },
    });
    mockSearchTrains.mockResolvedValue([{ scheduleId: "schedule-1" }]);

    await searchTrainsController(req, res, next);

    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: {
        journeyDate: "2026-12-30",
        trains: [{ scheduleId: "schedule-1" }],
      },
    });
  });

  it("returns the service result in data.trains", async () => {
    const req = { query: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" } };
    const res = createRes();
    const next = vi.fn();
    const trains = [
      { scheduleId: "schedule-1", train: { trainNumber: "DEMO-101" } },
      { scheduleId: "schedule-2", train: { trainNumber: "DEMO-102" } },
    ];
    mockSafeParse.mockReturnValue({
      success: true,
      data: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" },
    });
    mockSearchTrains.mockResolvedValue(trains);

    await searchTrainsController(req, res, next);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: {
        journeyDate: "2026-12-30",
        trains,
      },
    });
  });

  it("returns an empty array when the service finds no trains", async () => {
    const req = { query: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" } };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: true,
      data: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" },
    });
    mockSearchTrains.mockResolvedValue([]);

    await searchTrainsController(req, res, next);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: {
        journeyDate: "2026-12-30",
        trains: [],
      },
    });
  });

  it("forwards a validation error to next for an invalid date", async () => {
    const req = { query: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-02-30" } };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: false,
      error: { issues: [{ message: "Date must be a valid calendar date." }] },
    });

    await searchTrainsController(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.message).toBe("Date must be a valid calendar date.");
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it("forwards a validation error to next when from is missing", async () => {
    const req = { query: { to: "DEMO-RJH", date: "2026-12-30" } };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: false,
      error: { issues: [{ message: "Station code is required." }] },
    });

    await searchTrainsController(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.message).toBe("Station code is required.");
  });

  it("forwards a validation error to next when to is missing", async () => {
    const req = { query: { from: "DEMO-DHK", date: "2026-12-30" } };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: false,
      error: { issues: [{ message: "Station code is required." }] },
    });

    await searchTrainsController(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.message).toBe("Station code is required.");
  });

  it("forwards a validation error to next when departure and destination are the same", async () => {
    const req = { query: { from: "DEMO-DHK", to: "DEMO-DHK", date: "2026-12-30" } };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: false,
      error: {
        issues: [{ message: "Departure and destination stations must be different." }],
      },
    });

    await searchTrainsController(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.message).toBe("Departure and destination stations must be different.");
  });

  it("combines multiple Zod issues into a single validation error message", async () => {
    const req = { query: { from: "", to: "", date: "bad" } };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: false,
      error: {
        issues: [
          { message: "Station code is required." },
          { message: "Station code is required." },
          { message: "Date must be in YYYY-MM-DD format." },
        ],
      },
    });

    await searchTrainsController(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect(err.status).toBe(400);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(err.message).toBe(
      "Station code is required. Station code is required. Date must be in YYYY-MM-DD format.",
    );
  });

  it("does not call the service when validation fails", async () => {
    const req = { query: { from: "DEMO-DHK", to: "DEMO-DHK", date: "2026-12-30" } };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: false,
      error: {
        issues: [{ message: "Departure and destination stations must be different." }],
      },
    });

    await searchTrainsController(req, res, next);

    expect(mockSearchTrains).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("calls the service with only validated from, to, and date", async () => {
    const req = {
      query: {
        from: "DEMO-DHK",
        to: "DEMO-RJH",
        date: "2026-12-30",
        extra: "ignored",
      },
    };
    const res = createRes();
    const next = vi.fn();
    mockSafeParse.mockReturnValue({
      success: true,
      data: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" },
    });
    mockSearchTrains.mockResolvedValue([]);

    await searchTrainsController(req, res, next);

    expect(mockSearchTrains).toHaveBeenCalledTimes(1);
    expect(mockSearchTrains).toHaveBeenCalledWith({
      from: "DEMO-DHK",
      to: "DEMO-RJH",
      date: "2026-12-30",
    });
  });

  it("forwards service errors, including AppError, to next", async () => {
    const req = { query: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" } };
    const res = createRes();
    const next = vi.fn();
    const serviceError = new AppError("Departure station not found.", 404, "NOT_FOUND");
    mockSafeParse.mockReturnValue({
      success: true,
      data: { from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" },
    });
    mockSearchTrains.mockRejectedValue(serviceError);

    await searchTrainsController(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(serviceError);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });
});
