import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    station: { findFirst: vi.fn() },
    trainSchedule: { findMany: vi.fn() },
  },
}));

vi.mock("../src/db/prisma.js", () => ({
  prisma: prismaMock,
}));

import { searchTrains } from "../src/modules/trains/service.js";

function utcTime(hours, minutes) {
  return new Date(Date.UTC(1970, 0, 1, hours, minutes, 0));
}

const dhakaStation = {
  id: "station-dhk",
  code: "DEMO-DHK",
  name: "Dhaka",
  city: "Dhaka",
};

const rajshahiStation = {
  id: "station-rjh",
  code: "DEMO-RJH",
  name: "Rajshahi",
  city: "Rajshahi",
};

function buildSchedule(overrides = {}) {
  const {
    id = "schedule-101",
    runningDays = ["WEDNESDAY"],
    train = {
      id: "train-101",
      trainNumber: "DEMO-101",
      name: "Demo Northbound Express",
      trainType: "INTERCITY",
    },
    stops = [
      {
        stationId: dhakaStation.id,
        stopOrder: 1,
        arrivalTime: null,
        departureTime: utcTime(8, 0),
        arrivalDayOffset: 0,
        departureDayOffset: 0,
      },
      {
        stationId: rajshahiStation.id,
        stopOrder: 7,
        arrivalTime: utcTime(14, 30),
        departureTime: null,
        arrivalDayOffset: 0,
        departureDayOffset: 0,
      },
    ],
  } = overrides;

  return { id, runningDays, train, stops };
}

describe("searchTrains", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns a normal same-day journey with the expected train", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(dhakaStation)
      .mockResolvedValueOnce(rajshahiStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([buildSchedule()]);

    const result = await searchTrains({
      from: "DEMO-DHK",
      to: "DEMO-RJH",
      date: "2026-12-30",
    });

    expect(result).toEqual([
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
  });

  it("returns a match when boarding at an intermediate station with lower stopOrder", async () => {
    const tangailStation = {
      id: "station-tng",
      code: "DEMO-TNG",
      name: "Tangail",
      city: "Tangail",
    };

    prismaMock.station.findFirst
      .mockResolvedValueOnce(tangailStation)
      .mockResolvedValueOnce(rajshahiStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([
      buildSchedule({
        stops: [
          {
            stationId: tangailStation.id,
            stopOrder: 4,
            arrivalTime: utcTime(10, 45),
            departureTime: utcTime(10, 48),
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
          {
            stationId: rajshahiStation.id,
            stopOrder: 7,
            arrivalTime: utcTime(14, 30),
            departureTime: null,
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
        ],
      }),
    ]);

    const result = await searchTrains({
      from: "DEMO-TNG",
      to: "DEMO-RJH",
      date: "2026-12-30",
    });

    expect(result).toHaveLength(1);
    expect(result[0].from.stationCode).toBe("DEMO-TNG");
    expect(result[0].from.departureTime).toBe("10:48");
    expect(result[0].to.stationCode).toBe("DEMO-RJH");
    expect(result[0].to.arrivalTime).toBe("14:30");
  });

  it("rejects reverse station order when departure stopOrder is not lower", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(rajshahiStation)
      .mockResolvedValueOnce(dhakaStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([
      buildSchedule({
        stops: [
          {
            stationId: dhakaStation.id,
            stopOrder: 1,
            arrivalTime: null,
            departureTime: utcTime(8, 0),
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
          {
            stationId: rajshahiStation.id,
            stopOrder: 7,
            arrivalTime: utcTime(14, 30),
            departureTime: null,
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
        ],
      }),
    ]);

    const result = await searchTrains({
      from: "DEMO-RJH",
      to: "DEMO-DHK",
      date: "2026-12-30",
    });

    expect(result).toEqual([]);
  });

  it("calculates the correct arrival date for an overnight journey", async () => {
    const chattogramStation = {
      id: "station-ctg",
      code: "DEMO-CTG",
      name: "Chattogram",
      city: "Chattogram",
    };

    prismaMock.station.findFirst
      .mockResolvedValueOnce(chattogramStation)
      .mockResolvedValueOnce(dhakaStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([
      buildSchedule({
        id: "schedule-102",
        runningDays: ["TUESDAY"],
        train: {
          id: "train-102",
          trainNumber: "DEMO-102",
          name: "Demo Overnight Mail",
          trainType: "INTERCITY",
        },
        stops: [
          {
            stationId: chattogramStation.id,
            stopOrder: 1,
            arrivalTime: null,
            departureTime: utcTime(22, 0),
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
          {
            stationId: dhakaStation.id,
            stopOrder: 4,
            arrivalTime: utcTime(5, 45),
            departureTime: null,
            arrivalDayOffset: 1,
            departureDayOffset: 1,
          },
        ],
      }),
    ]);

    const result = await searchTrains({
      from: "DEMO-CTG",
      to: "DEMO-DHK",
      date: "2026-12-29",
    });

    expect(result).toHaveLength(1);
    expect(result[0].from.departureDate).toBe("2026-12-29");
    expect(result[0].from.departureTime).toBe("22:00");
    expect(result[0].to.arrivalDate).toBe("2026-12-30");
    expect(result[0].to.arrivalTime).toBe("05:45");
  });

  it("matches weekday using the original service date from departureDayOffset", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(dhakaStation)
      .mockResolvedValueOnce(rajshahiStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([
      buildSchedule({
        runningDays: ["WEDNESDAY"],
        stops: [
          {
            stationId: dhakaStation.id,
            stopOrder: 2,
            arrivalTime: utcTime(4, 30),
            departureTime: utcTime(4, 35),
            arrivalDayOffset: 1,
            departureDayOffset: 1,
          },
          {
            stationId: rajshahiStation.id,
            stopOrder: 5,
            arrivalTime: utcTime(9, 0),
            departureTime: null,
            arrivalDayOffset: 1,
            departureDayOffset: 1,
          },
        ],
      }),
    ]);

    const result = await searchTrains({
      from: "DEMO-DHK",
      to: "DEMO-RJH",
      date: "2026-12-31",
    });

    expect(result).toHaveLength(1);
    expect(result[0].from.departureDate).toBe("2026-12-31");
    expect(result[0].to.arrivalDate).toBe("2026-12-31");
  });

  it("does not use destination arrivalDayOffset for weekday matching", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(dhakaStation)
      .mockResolvedValueOnce(rajshahiStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([
      buildSchedule({
        runningDays: ["WEDNESDAY"],
        stops: [
          {
            stationId: dhakaStation.id,
            stopOrder: 1,
            arrivalTime: null,
            departureTime: utcTime(22, 0),
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
          {
            stationId: rajshahiStation.id,
            stopOrder: 2,
            arrivalTime: utcTime(5, 30),
            departureTime: null,
            arrivalDayOffset: 1,
            departureDayOffset: 1,
          },
        ],
      }),
    ]);

    const result = await searchTrains({
      from: "DEMO-DHK",
      to: "DEMO-RJH",
      date: "2026-12-30",
    });

    expect(result).toHaveLength(1);
    expect(result[0].from.departureDate).toBe("2026-12-30");
    expect(result[0].to.arrivalDate).toBe("2026-12-31");
  });

  it("throws a 404 AppError when the departure station is missing or inactive", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(rajshahiStation);

    await expect(
      searchTrains({ from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" }),
    ).rejects.toMatchObject({
      name: "AppError",
      status: 404,
      code: "NOT_FOUND",
      message: "Departure station not found.",
    });

    expect(prismaMock.station.findFirst).toHaveBeenNthCalledWith(1, {
      where: { code: "DEMO-DHK", isActive: true },
      select: { id: true, code: true, name: true, city: true },
    });
    expect(prismaMock.station.findFirst).toHaveBeenNthCalledWith(2, {
      where: { code: "DEMO-RJH", isActive: true },
      select: { id: true, code: true, name: true, city: true },
    });
  });

  it("throws a 404 AppError when the destination station is missing or inactive", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(dhakaStation)
      .mockResolvedValueOnce(null);

    await expect(
      searchTrains({ from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" }),
    ).rejects.toMatchObject({
      name: "AppError",
      status: 404,
      code: "NOT_FOUND",
      message: "Destination station not found.",
    });

    expect(prismaMock.station.findFirst).toHaveBeenNthCalledWith(1, {
      where: { code: "DEMO-DHK", isActive: true },
      select: { id: true, code: true, name: true, city: true },
    });
    expect(prismaMock.station.findFirst).toHaveBeenNthCalledWith(2, {
      where: { code: "DEMO-RJH", isActive: true },
      select: { id: true, code: true, name: true, city: true },
    });
  });

  it("queries only active schedules and active trains", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(dhakaStation)
      .mockResolvedValueOnce(rajshahiStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([]);

    await searchTrains({ from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" });

    expect(prismaMock.trainSchedule.findMany).toHaveBeenCalledTimes(1);
    const args = prismaMock.trainSchedule.findMany.mock.calls[0][0];
    expect(args.where.isActive).toBe(true);
    expect(args.where.train).toEqual({ isActive: true });
  });

  it("excludes a candidate when the departure stop has no departureTime", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(dhakaStation)
      .mockResolvedValueOnce(rajshahiStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([
      buildSchedule({
        stops: [
          {
            stationId: dhakaStation.id,
            stopOrder: 1,
            arrivalTime: null,
            departureTime: null,
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
          {
            stationId: rajshahiStation.id,
            stopOrder: 7,
            arrivalTime: utcTime(14, 30),
            departureTime: null,
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
        ],
      }),
    ]);

    const result = await searchTrains({
      from: "DEMO-DHK",
      to: "DEMO-RJH",
      date: "2026-12-30",
    });

    expect(result).toEqual([]);
  });

  it("excludes a candidate when the arrival stop has no arrivalTime", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(dhakaStation)
      .mockResolvedValueOnce(rajshahiStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([
      buildSchedule({
        stops: [
          {
            stationId: dhakaStation.id,
            stopOrder: 1,
            arrivalTime: null,
            departureTime: utcTime(8, 0),
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
          {
            stationId: rajshahiStation.id,
            stopOrder: 7,
            arrivalTime: null,
            departureTime: null,
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
        ],
      }),
    ]);

    const result = await searchTrains({
      from: "DEMO-DHK",
      to: "DEMO-RJH",
      date: "2026-12-30",
    });

    expect(result).toEqual([]);
  });

  it("returns an empty array when no schedules match", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(dhakaStation)
      .mockResolvedValueOnce(rajshahiStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([]);

    const result = await searchTrains({
      from: "DEMO-DHK",
      to: "DEMO-RJH",
      date: "2026-12-30",
    });

    expect(result).toEqual([]);
  });

  it("sorts results by departure time then train number", async () => {
    prismaMock.station.findFirst
      .mockResolvedValueOnce(dhakaStation)
      .mockResolvedValueOnce(rajshahiStation);
    prismaMock.trainSchedule.findMany.mockResolvedValue([
      buildSchedule({
        id: "schedule-b",
        runningDays: ["WEDNESDAY"],
        train: {
          id: "train-b",
          trainNumber: "DEMO-200",
          name: "Later B",
          trainType: "INTERCITY",
        },
        stops: [
          {
            stationId: dhakaStation.id,
            stopOrder: 1,
            arrivalTime: null,
            departureTime: utcTime(9, 0),
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
          {
            stationId: rajshahiStation.id,
            stopOrder: 2,
            arrivalTime: utcTime(12, 0),
            departureTime: null,
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
        ],
      }),
      buildSchedule({
        id: "schedule-a2",
        runningDays: ["WEDNESDAY"],
        train: {
          id: "train-a2",
          trainNumber: "DEMO-150",
          name: "Early B",
          trainType: "INTERCITY",
        },
        stops: [
          {
            stationId: dhakaStation.id,
            stopOrder: 1,
            arrivalTime: null,
            departureTime: utcTime(8, 0),
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
          {
            stationId: rajshahiStation.id,
            stopOrder: 2,
            arrivalTime: utcTime(11, 0),
            departureTime: null,
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
        ],
      }),
      buildSchedule({
        id: "schedule-a1",
        runningDays: ["WEDNESDAY"],
        train: {
          id: "train-a1",
          trainNumber: "DEMO-100",
          name: "Early A",
          trainType: "INTERCITY",
        },
        stops: [
          {
            stationId: dhakaStation.id,
            stopOrder: 1,
            arrivalTime: null,
            departureTime: utcTime(8, 0),
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
          {
            stationId: rajshahiStation.id,
            stopOrder: 2,
            arrivalTime: utcTime(10, 30),
            departureTime: null,
            arrivalDayOffset: 0,
            departureDayOffset: 0,
          },
        ],
      }),
    ]);

    const result = await searchTrains({
      from: "DEMO-DHK",
      to: "DEMO-RJH",
      date: "2026-12-30",
    });

    expect(result.map((item) => [item.from.departureTime, item.train.trainNumber])).toEqual([
      ["08:00", "DEMO-100"],
      ["08:00", "DEMO-150"],
      ["09:00", "DEMO-200"],
    ]);
  });

  it("propagates Prisma errors without swallowing them", async () => {
    const prismaError = new Error("database unavailable");
    prismaMock.station.findFirst
      .mockResolvedValueOnce(dhakaStation)
      .mockResolvedValueOnce(rajshahiStation);
    prismaMock.trainSchedule.findMany.mockRejectedValue(prismaError);

    await expect(
      searchTrains({ from: "DEMO-DHK", to: "DEMO-RJH", date: "2026-12-30" }),
    ).rejects.toBe(prismaError);
  });
});
