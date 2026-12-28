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

const stationCodeSchema = z
  .string({ required_error: "Station code is required.", invalid_type_error: "Station code must be a string." })
  .trim()
  .min(1, "Station code is required.");

const dateSchema = z
  .string({ required_error: "Date is required.", invalid_type_error: "Date must be a string." })
  .refine((value) => DATE_PATTERN.test(value), {
    message: "Date must be in YYYY-MM-DD format.",
  })
  .refine((value) => isValidCalendarDate(value), {
    message: "Date must be a valid calendar date.",
  });

export const trainSearchQuerySchema = z
  .object({
    from: stationCodeSchema,
    to: stationCodeSchema,
    date: dateSchema,
  })
  .superRefine((value, ctx) => {
    if (value.from === value.to) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["to"],
        message: "Departure and destination stations must be different.",
      });
    }
  });
