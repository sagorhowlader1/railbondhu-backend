import { z } from "zod";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(value) {
  if (!DATE_PATTERN.test(value)) return false;

  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12) return false;

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= daysInMonth;
}

const requiredIdSchema = (name) =>
  z
    .string({
      error: (issue) =>
        issue.input === undefined ? `${name} is required.` : `${name} must be a string.`,
    })
    .trim()
    .min(1, { error: `${name} is required.` });

const stopOrderSchema = (name) =>
  z
    .number({
      error: (issue) =>
        issue.input === undefined ? `${name} is required.` : `${name} must be an integer.`,
    })
    .int({ error: `${name} must be an integer.` });

const serviceDateSchema = z
  .string({
    error: (issue) =>
      issue.input === undefined ? "Service date is required." : "Service date must be a string.",
  })
  .refine((value) => DATE_PATTERN.test(value), {
    error: "Service date must be in YYYY-MM-DD format.",
  })
  .refine((value) => isValidCalendarDate(value), {
    error: "Service date must be a valid calendar date.",
  });

export const createSeatHoldSchema = z
  .object({
    scheduleId: requiredIdSchema("Schedule ID"),
    seatId: requiredIdSchema("Seat ID"),
    userId: requiredIdSchema("User ID"),
    serviceDate: serviceDateSchema,
    fromStopOrder: stopOrderSchema("fromStopOrder"),
    toStopOrder: stopOrderSchema("toStopOrder"),
  })
  .superRefine((value, ctx) => {
    if (!Number.isInteger(value.fromStopOrder) || value.fromStopOrder < 0) {
      ctx.addIssue({
        code: "custom",
        path: ["fromStopOrder"],
        message: "fromStopOrder must be an integer greater than or equal to 0.",
      });
    }

    if (!Number.isInteger(value.toStopOrder) || value.toStopOrder < 0) {
      ctx.addIssue({
        code: "custom",
        path: ["toStopOrder"],
        message: "toStopOrder must be an integer greater than or equal to 0.",
      });
    }

    if (
      Number.isInteger(value.fromStopOrder) &&
      Number.isInteger(value.toStopOrder) &&
      value.fromStopOrder >= value.toStopOrder
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["toStopOrder"],
        message: "fromStopOrder must be less than toStopOrder.",
      });
    }
  });

export const cancelReservationSchema = z.object({
  reservationId: requiredIdSchema("Reservation ID"),
  userId: requiredIdSchema("User ID"),
});
