/**
 * RailBondhu demo seed data.
 *
 * IMPORTANT: All seeded train schedules and times are fictional demo data.
 * They are NOT verified Bangladesh Railway schedules and must not be treated
 * as real operational information.
 */

import { disconnectDatabase, prisma } from "../src/db/prisma.js";

function time(hhmmss) {
  // Prisma Time(0) column: use a stable UTC clock time on a fixed date.
  return new Date(`1970-01-01T${hhmmss}Z`);
}

const stations = [
  {
    id: "demo-station-dhk",
    code: "DEMO-DHK",
    name: "Dhaka",
    city: "Dhaka",
    isActive: true,
  },
  {
    id: "demo-station-bbn",
    code: "DEMO-BBN",
    name: "Biman Bandar",
    city: "Dhaka",
    isActive: true,
  },
  {
    id: "demo-station-jbp",
    code: "DEMO-JBP",
    name: "Joydebpur",
    city: "Gazipur",
    isActive: true,
  },
  {
    id: "demo-station-tng",
    code: "DEMO-TNG",
    name: "Tangail",
    city: "Tangail",
    isActive: true,
  },
  {
    id: "demo-station-isb",
    code: "DEMO-ISB",
    name: "Ishwardi Bypass",
    city: "Pabna",
    isActive: true,
  },
  {
    id: "demo-station-ntr",
    code: "DEMO-NTR",
    name: "Natore",
    city: "Natore",
    isActive: true,
  },
  {
    id: "demo-station-rjh",
    code: "DEMO-RJH",
    name: "Rajshahi",
    city: "Rajshahi",
    isActive: true,
  },
  {
    id: "demo-station-ctg",
    code: "DEMO-CTG",
    name: "Chattogram",
    city: "Chattogram",
    isActive: true,
  },
];

const trains = [
  {
    id: "demo-train-101",
    trainNumber: "DEMO-101",
    name: "Demo Northbound Express",
    trainType: "INTERCITY",
    isActive: true,
  },
  {
    id: "demo-train-102",
    trainNumber: "DEMO-102",
    name: "Demo Overnight Mail",
    trainType: "INTERCITY",
    isActive: true,
  },
];

const schedules = [
  {
    id: "demo-schedule-101",
    trainId: "demo-train-101",
    runningDays: ["MONDAY", "WEDNESDAY", "FRIDAY"],
    isActive: true,
  },
  {
    id: "demo-schedule-102",
    trainId: "demo-train-102",
    runningDays: ["SUNDAY", "TUESDAY", "THURSDAY"],
    isActive: true,
  },
];

const stops = [
  // DEMO-101 (daytime, same-day): Dhaka -> Rajshahi (fictional demo times)
  {
    id: "demo-stop-101-01",
    scheduleId: "demo-schedule-101",
    stationId: "demo-station-dhk",
    stopOrder: 1,
    arrivalTime: null,
    departureTime: time("08:00:00"),
    arrivalDayOffset: 0,
    departureDayOffset: 0,
  },
  {
    id: "demo-stop-101-02",
    scheduleId: "demo-schedule-101",
    stationId: "demo-station-bbn",
    stopOrder: 2,
    arrivalTime: time("08:25:00"),
    departureTime: time("08:28:00"),
    arrivalDayOffset: 0,
    departureDayOffset: 0,
  },
  {
    id: "demo-stop-101-03",
    scheduleId: "demo-schedule-101",
    stationId: "demo-station-jbp",
    stopOrder: 3,
    arrivalTime: time("09:10:00"),
    departureTime: time("09:15:00"),
    arrivalDayOffset: 0,
    departureDayOffset: 0,
  },
  {
    id: "demo-stop-101-04",
    scheduleId: "demo-schedule-101",
    stationId: "demo-station-tng",
    stopOrder: 4,
    arrivalTime: time("10:45:00"),
    departureTime: time("10:48:00"),
    arrivalDayOffset: 0,
    departureDayOffset: 0,
  },
  {
    id: "demo-stop-101-05",
    scheduleId: "demo-schedule-101",
    stationId: "demo-station-isb",
    stopOrder: 5,
    arrivalTime: time("12:30:00"),
    departureTime: time("12:33:00"),
    arrivalDayOffset: 0,
    departureDayOffset: 0,
  },
  {
    id: "demo-stop-101-06",
    scheduleId: "demo-schedule-101",
    stationId: "demo-station-ntr",
    stopOrder: 6,
    arrivalTime: time("13:20:00"),
    departureTime: time("13:23:00"),
    arrivalDayOffset: 0,
    departureDayOffset: 0,
  },
  {
    id: "demo-stop-101-07",
    scheduleId: "demo-schedule-101",
    stationId: "demo-station-rjh",
    stopOrder: 7,
    arrivalTime: time("14:30:00"),
    departureTime: null,
    arrivalDayOffset: 0,
    departureDayOffset: 0,
  },

  // DEMO-102 (overnight): Chattogram -> Dhaka (fictional demo times)
  // Departs day 0 and arrives next calendar day (arrivalDayOffset 1).
  {
    id: "demo-stop-102-01",
    scheduleId: "demo-schedule-102",
    stationId: "demo-station-ctg",
    stopOrder: 1,
    arrivalTime: null,
    departureTime: time("22:00:00"),
    arrivalDayOffset: 0,
    departureDayOffset: 0,
  },
  {
    id: "demo-stop-102-02",
    scheduleId: "demo-schedule-102",
    stationId: "demo-station-jbp",
    stopOrder: 2,
    arrivalTime: time("04:30:00"),
    departureTime: time("04:35:00"),
    arrivalDayOffset: 1,
    departureDayOffset: 1,
  },
  {
    id: "demo-stop-102-03",
    scheduleId: "demo-schedule-102",
    stationId: "demo-station-bbn",
    stopOrder: 3,
    arrivalTime: time("05:10:00"),
    departureTime: time("05:13:00"),
    arrivalDayOffset: 1,
    departureDayOffset: 1,
  },
  {
    id: "demo-stop-102-04",
    scheduleId: "demo-schedule-102",
    stationId: "demo-station-dhk",
    stopOrder: 4,
    arrivalTime: time("05:45:00"),
    departureTime: null,
    arrivalDayOffset: 1,
    departureDayOffset: 1,
  },
];

async function upsertStation(station) {
  return prisma.station.upsert({
    where: { id: station.id },
    create: station,
    update: {
      code: station.code,
      name: station.name,
      city: station.city,
      isActive: station.isActive,
    },
  });
}

async function upsertTrain(train) {
  return prisma.train.upsert({
    where: { id: train.id },
    create: train,
    update: {
      trainNumber: train.trainNumber,
      name: train.name,
      trainType: train.trainType,
      isActive: train.isActive,
    },
  });
}

async function upsertSchedule(schedule) {
  return prisma.trainSchedule.upsert({
    where: { id: schedule.id },
    create: schedule,
    update: {
      trainId: schedule.trainId,
      runningDays: schedule.runningDays,
      isActive: schedule.isActive,
    },
  });
}

async function upsertStop(stop) {
  return prisma.trainStop.upsert({
    where: { id: stop.id },
    create: stop,
    update: {
      scheduleId: stop.scheduleId,
      stationId: stop.stationId,
      stopOrder: stop.stopOrder,
      arrivalTime: stop.arrivalTime,
      departureTime: stop.departureTime,
      arrivalDayOffset: stop.arrivalDayOffset,
      departureDayOffset: stop.departureDayOffset,
    },
  });
}

async function main() {
  console.log(
    "[seed] Starting RailBondhu demo seed. All seeded train schedules and times are fictional demo data, not verified Bangladesh Railway schedules.",
  );

  for (const station of stations) {
    await upsertStation(station);
  }
  console.log(`[seed] Upserted ${stations.length} demo stations.`);

  for (const train of trains) {
    await upsertTrain(train);
  }
  console.log(`[seed] Upserted ${trains.length} demo trains (DEMO-101, DEMO-102).`);

  for (const schedule of schedules) {
    await upsertSchedule(schedule);
  }
  console.log(`[seed] Upserted ${schedules.length} demo schedules with fictional weekday patterns.`);

  for (const stop of stops) {
    await upsertStop(stop);
  }
  console.log(
    `[seed] Upserted ${stops.length} demo train stops (includes one overnight journey using day offsets).`,
  );

  console.log(
    "[seed] Completed. Reminder: all seeded train schedules and times are fictional demo data, not verified Bangladesh Railway schedules.",
  );
}

main()
  .catch((error) => {
    console.error("[seed] Failed to seed demo data.", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDatabase();
  });
