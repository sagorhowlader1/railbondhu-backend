import { describe, expect, it } from "vitest";

import { trainSearchQuerySchema } from "../src/modules/trains/validator.js";

const validQuery = {
  from: "DEMO-DHK",
  to: "DEMO-RJH",
  date: "2026-12-30",
};

describe("trainSearchQuerySchema", () => {
  it("accepts a valid query", () => {
    const result = trainSearchQuerySchema.safeParse(validQuery);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(validQuery);
    }
  });

  it("accepts a valid past date", () => {
    const result = trainSearchQuerySchema.safeParse({
      ...validQuery,
      date: "2020-01-15",
    });

    expect(result.success).toBe(true);
  });

  it("rejects missing from", () => {
    const { from, ...query } = validQuery;
    const result = trainSearchQuerySchema.safeParse(query);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join(".") === "from")).toBe(true);
    }
  });

  it("rejects missing to", () => {
    const { to, ...query } = validQuery;
    const result = trainSearchQuerySchema.safeParse(query);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join(".") === "to")).toBe(true);
    }
  });

  it("rejects missing date", () => {
    const { date, ...query } = validQuery;
    const result = trainSearchQuerySchema.safeParse(query);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join(".") === "date")).toBe(true);
    }
  });

  it("rejects empty or whitespace-only station codes", () => {
    const cases = [
      { ...validQuery, from: "" },
      { ...validQuery, from: "   " },
      { ...validQuery, to: "" },
      { ...validQuery, to: "   " },
    ];

    for (const input of cases) {
      const result = trainSearchQuerySchema.safeParse(input);
      expect(result.success).toBe(false);
    }
  });

  it("rejects invalid date format", () => {
    for (const date of ["2026/12/30", "30-12-2026", "2026-1-1", "20261230", "Dec 30 2026"]) {
      const result = trainSearchQuerySchema.safeParse({ ...validQuery, date });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.path.join(".") === "date")).toBe(true);
      }
    }
  });

  it("rejects impossible calendar dates", () => {
    for (const date of ["2026-02-30", "2026-13-01", "2026-00-10", "2025-02-29", "2026-04-31"]) {
      const result = trainSearchQuerySchema.safeParse({ ...validQuery, date });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.path.join(".") === "date")).toBe(true);
      }
    }
  });

  it("rejects same station codes", () => {
    const result = trainSearchQuerySchema.safeParse({
      ...validQuery,
      from: "DEMO-DHK",
      to: "DEMO-DHK",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["to"],
          message: "Departure and destination stations must be different.",
        }),
      );
    }
  });

  it("rejects same station codes with surrounding whitespace after trimming", () => {
    const result = trainSearchQuerySchema.safeParse({
      ...validQuery,
      from: "  DEMO-DHK  ",
      to: "DEMO-DHK   ",
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["to"],
          message: "Departure and destination stations must be different.",
        }),
      );
    }
  });

  it("accepts different station codes", () => {
    const result = trainSearchQuerySchema.safeParse({
      from: "DEMO-DHK",
      to: "DEMO-CTG",
      date: "2026-12-30",
    });

    expect(result.success).toBe(true);
  });
});
