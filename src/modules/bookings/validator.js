import { z } from "zod";

const requiredStringSchema = (name) =>
  z
    .string({
      error: (issue) =>
        issue.input === undefined ? `${name} is required.` : `${name} must be a string.`,
    })
    .trim()
    .min(1, { error: `${name} is required.` });

const ageSchema = z
  .number({
    error: (issue) =>
      issue.input === undefined ? "Passenger age is required." : "Passenger age must be a number.",
  })
  .int({ error: "Passenger age must be an integer." })
  .min(1, { error: "Passenger age must be at least 1." })
  .max(120, { error: "Passenger age must be at most 120." });

const passengerSchema = z.object({
  seatReservationId: requiredStringSchema("Seat reservation ID"),
  fullName: requiredStringSchema("Full name"),
  age: ageSchema,
});

export const confirmBookingSchema = z
  .object({
    reservationIds: z
      .array(requiredStringSchema("Reservation ID"), {
        error: (issue) =>
          issue.input === undefined
            ? "Reservation IDs are required."
            : "Reservation IDs must be an array of strings.",
      })
      .min(1, { error: "At least one reservation ID is required." }),
    passengers: z
      .array(passengerSchema, {
        error: (issue) =>
          issue.input === undefined
            ? "Passengers are required."
            : "Passengers must be an array.",
      })
      .min(1, { error: "At least one passenger is required." }),
  })
  .superRefine((value, ctx) => {
    const seenReservationIds = new Set();

    value.reservationIds.forEach((reservationId, index) => {
      if (seenReservationIds.has(reservationId)) {
        ctx.addIssue({
          code: "custom",
          path: ["reservationIds", index],
          message: "Reservation IDs must be unique.",
        });
      }
      seenReservationIds.add(reservationId);
    });

    const seenSeatReservationIds = new Set();

    value.passengers.forEach((passenger, index) => {
      if (seenSeatReservationIds.has(passenger.seatReservationId)) {
        ctx.addIssue({
          code: "custom",
          path: ["passengers", index, "seatReservationId"],
          message: "Each passenger must belong to a different reservation.",
        });
      }
      seenSeatReservationIds.add(passenger.seatReservationId);
    });

    value.passengers.forEach((passenger, index) => {
      if (!seenReservationIds.has(passenger.seatReservationId)) {
        ctx.addIssue({
          code: "custom",
          path: ["passengers", index, "seatReservationId"],
          message: "Passenger seat reservation must be one of the submitted reservation IDs.",
        });
      }
    });

    const passengerCounts = new Map();

    for (const passenger of value.passengers) {
      passengerCounts.set(
        passenger.seatReservationId,
        (passengerCounts.get(passenger.seatReservationId) ?? 0) + 1,
      );
    }

    value.reservationIds.forEach((reservationId, index) => {
      if (passengerCounts.get(reservationId) !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["reservationIds", index],
          message: "Exactly one passenger is required for each reservation.",
        });
      }
    });
  });
