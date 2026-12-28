import { notFound } from "../../common/errors.js";
import { prisma } from "../../db/prisma.js";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEKDAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

function parseDateParts(date) {
  const match = DATE_PATTERN.exec(date);
  if (!match) {
    throw new Error("Invalid date format; expected YYYY-MM-DD.");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return { year, month, day };
}

function toUtcDate(date) {
  const { year, month, day } = parseDateParts(date);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDateUtc(date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(date, days) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function weekdayForDate(date) {
  return WEEKDAYS[date.getUTCDay()];
}

function formatTimeUtc(value) {
  const hours = String(value.getUTCHours()).padStart(2, "0");
  const minutes = String(value.getUTCMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function selectEligibleStop(stops, stationId, role) {
  const matches = stops.filter((stop) => stop.stationId === stationId);
  if (matches.length === 0) return null;

  if (role === "departure") {
    return matches.find((stop) => stop.departureTime !== null) ?? null;
  }
  return matches.find((stop) => stop.arrivalTime !== null) ?? null;
}

export async function searchTrains(query) {
  const { from, to, date } = query;

  const [fromStation, toStation] = await Promise.all([
    prisma.station.findFirst({
      where: { code: from, isActive: true },
      select: { id: true, code: true, name: true, city: true },
    }),
    prisma.station.findFirst({
      where: { code: to, isActive: true },
      select: { id: true, code: true, name: true, city: true },
    }),
  ]);

  if (!fromStation) {
    throw notFound("Departure station not found.");
  }
  if (!toStation) {
    throw notFound("Destination station not found.");
  }

  const boardingDate = toUtcDate(date);

  const schedules = await prisma.trainSchedule.findMany({
    where: {
      isActive: true,
      train: { isActive: true },
      AND: [
        { stops: { some: { stationId: fromStation.id } } },
        { stops: { some: { stationId: toStation.id } } },
      ],
    },
    select: {
      id: true,
      runningDays: true,
      train: {
        select: {
          id: true,
          trainNumber: true,
          name: true,
          trainType: true,
        },
      },
      stops: {
        where: {
          stationId: { in: [fromStation.id, toStation.id] },
        },
        orderBy: { stopOrder: "asc" },
        select: {
          stationId: true,
          stopOrder: true,
          arrivalTime: true,
          departureTime: true,
          arrivalDayOffset: true,
          departureDayOffset: true,
        },
      },
    },
  });

  const results = [];

  for (const schedule of schedules) {
    const departureStop = selectEligibleStop(schedule.stops, fromStation.id, "departure");
    const arrivalStop = selectEligibleStop(schedule.stops, toStation.id, "arrival");

    if (!departureStop || !arrivalStop) continue;
    if (departureStop.stopOrder >= arrivalStop.stopOrder) continue;

    const serviceDate = addDays(boardingDate, -departureStop.departureDayOffset);
    const serviceWeekday = weekdayForDate(serviceDate);
    if (!schedule.runningDays.includes(serviceWeekday)) continue;

    const arrivalDate = addDays(
      boardingDate,
      arrivalStop.arrivalDayOffset - departureStop.departureDayOffset,
    );

    results.push({
      scheduleId: schedule.id,
      train: {
        id: schedule.train.id,
        trainNumber: schedule.train.trainNumber,
        name: schedule.train.name,
        trainType: schedule.train.trainType,
      },
      from: {
        stationId: fromStation.id,
        stationCode: fromStation.code,
        stationName: fromStation.name,
        city: fromStation.city,
        departureDate: date,
        departureTime: formatTimeUtc(departureStop.departureTime),
      },
      to: {
        stationId: toStation.id,
        stationCode: toStation.code,
        stationName: toStation.name,
        city: toStation.city,
        arrivalDate: formatDateUtc(arrivalDate),
        arrivalTime: formatTimeUtc(arrivalStop.arrivalTime),
      },
    });
  }

  results.sort((a, b) => {
    if (a.from.departureTime !== b.from.departureTime) {
      return a.from.departureTime.localeCompare(b.from.departureTime);
    }
    return a.train.trainNumber.localeCompare(b.train.trainNumber);
  });

  return results;
}
