import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "../src/common/errors.js";

const { mockSearchTrains } = vi.hoisted(() => ({
  mockSearchTrains: vi.fn(),
}));

vi.mock("../src/modules/trains/service.js", () => ({
  searchTrains: mockSearchTrains,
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

describe("train search routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 200 with the expected structure for a successful search", async () => {
    mockSearchTrains.mockResolvedValue([
      {
        scheduleId: "schedule-101",
        train: {
          id: "train-101",
          trainNumber: "DEMO-101",
          name: "Demo Northbound Express",
          trainType: "INTERCITY",
        },
        from: {
          stationId: "station-dhk",
          stationCode: "DEMO-DHK",
          stationName: "Dhaka",
          city: "Dhaka",
          departureDate: "2026-12-30",
          departureTime: "08:00",
        },
        to: {
          stationId: "station-rjh",
          stationCode: "DEMO-RJH",
          stationName: "Rajshahi",
          city: "Rajshahi",
          arrivalDate: "2026-12-30",
          arrivalTime: "14:30",
        },
      },
    ]);

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/trains/search?from=DEMO-DHK&to=DEMO-RJH&date=2026-12-30`,
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body).toEqual({
        success: true,
        data: {
          journeyDate: "2026-12-30",
          trains: [
            {
              scheduleId: "schedule-101",
              train: {
                id: "train-101",
                trainNumber: "DEMO-101",
                name: "Demo Northbound Express",
                trainType: "INTERCITY",
              },
              from: {
                stationId: "station-dhk",
                stationCode: "DEMO-DHK",
                stationName: "Dhaka",
                city: "Dhaka",
                departureDate: "2026-12-30",
                departureTime: "08:00",
              },
              to: {
                stationId: "station-rjh",
                stationCode: "DEMO-RJH",
                stationName: "Rajshahi",
                city: "Rajshahi",
                arrivalDate: "2026-12-30",
                arrivalTime: "14:30",
              },
            },
          ],
        },
      });
    });
  });

  it("forwards query parameters to the search service", async () => {
    mockSearchTrains.mockResolvedValue([]);

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/trains/search?from=DEMO-DHK&to=DEMO-RJH&date=2026-12-30`,
      );

      expect(response.status).toBe(200);
      expect(mockSearchTrains).toHaveBeenCalledTimes(1);
      expect(mockSearchTrains).toHaveBeenCalledWith({
        from: "DEMO-DHK",
        to: "DEMO-RJH",
        date: "2026-12-30",
      });
    });
  });

  it("returns 400 VALIDATION_ERROR when from is missing", async () => {
    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/trains/search?to=DEMO-RJH&date=2026-12-30`,
      );
      const body = await response.json();

      expect(response.status).toBe(400);
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(typeof body.error.message).toBe("string");
      expect(body.error.message.length).toBeGreaterThan(0);
      expect(typeof body.error.requestId).toBe("string");
      expect(mockSearchTrains).not.toHaveBeenCalled();
    });
  });

  it("returns 400 VALIDATION_ERROR when to is missing", async () => {
    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/trains/search?from=DEMO-DHK&date=2026-12-30`,
      );
      const body = await response.json();

      expect(response.status).toBe(400);
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(typeof body.error.message).toBe("string");
      expect(body.error.message.length).toBeGreaterThan(0);
      expect(typeof body.error.requestId).toBe("string");
      expect(mockSearchTrains).not.toHaveBeenCalled();
    });
  });

  it("returns 400 VALIDATION_ERROR for an invalid date", async () => {
    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/trains/search?from=DEMO-DHK&to=DEMO-RJH&date=2026-02-30`,
      );
      const body = await response.json();

      expect(response.status).toBe(400);
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.message).toContain("Date must be a valid calendar date.");
      expect(typeof body.error.requestId).toBe("string");
      expect(mockSearchTrains).not.toHaveBeenCalled();
    });
  });

  it("returns 400 VALIDATION_ERROR when departure and destination are the same", async () => {
    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/trains/search?from=DEMO-DHK&to=DEMO-DHK&date=2026-12-30`,
      );
      const body = await response.json();

      expect(response.status).toBe(400);
      expect(body.error.code).toBe("VALIDATION_ERROR");
      expect(body.error.message).toContain("Departure and destination stations must be different.");
      expect(typeof body.error.requestId).toBe("string");
      expect(mockSearchTrains).not.toHaveBeenCalled();
    });
  });

  it("returns 404 NOT_FOUND for an unknown departure station", async () => {
    mockSearchTrains.mockRejectedValue(new AppError("Departure station not found.", 404, "NOT_FOUND"));

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/trains/search?from=DEMO-XXX&to=DEMO-RJH&date=2026-12-30`,
      );
      const body = await response.json();

      expect(response.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
      expect(body.error.message).toBe("Departure station not found.");
      expect(typeof body.error.requestId).toBe("string");
      expect(mockSearchTrains).toHaveBeenCalledTimes(1);
    });
  });

  it("returns 404 NOT_FOUND for an unknown destination station", async () => {
    mockSearchTrains.mockRejectedValue(new AppError("Destination station not found.", 404, "NOT_FOUND"));

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/trains/search?from=DEMO-DHK&to=DEMO-YYY&date=2026-12-30`,
      );
      const body = await response.json();

      expect(response.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
      expect(body.error.message).toBe("Destination station not found.");
      expect(typeof body.error.requestId).toBe("string");
      expect(mockSearchTrains).toHaveBeenCalledTimes(1);
    });
  });

  it("returns 200 with an empty trains array when no results are found", async () => {
    mockSearchTrains.mockResolvedValue([]);

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/trains/search?from=DEMO-DHK&to=DEMO-RJH&date=2026-12-30`,
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body).toEqual({
        success: true,
        data: {
          journeyDate: "2026-12-30",
          trains: [],
        },
      });
    });
  });

  it("returns 500 INTERNAL_ERROR for an unexpected service error", async () => {
    mockSearchTrains.mockRejectedValue(new Error("database unavailable"));

    await withServer(async (port) => {
      const response = await fetch(
        `http://127.0.0.1:${port}/api/trains/search?from=DEMO-DHK&to=DEMO-RJH&date=2026-12-30`,
      );
      const body = await response.json();

      expect(response.status).toBe(500);
      expect(body.error.code).toBe("INTERNAL_ERROR");
      expect(body.error.message).toBe("Internal server error");
      expect(typeof body.error.requestId).toBe("string");
      expect(mockSearchTrains).toHaveBeenCalledTimes(1);
    });
  });

  it("preserves the existing 404 contract for unknown routes", async () => {
    await withServer(async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/api/unknown-route`);
      const body = await response.json();

      expect(response.status).toBe(404);
      expect(body.error.code).toBe("NOT_FOUND");
      expect(body.error.message).toBe("Route not found");
      expect(typeof body.error.requestId).toBe("string");
    });
  });
});
