import { describe, expect, it } from "vitest";

import { cancelReservationSchema } from "../src/modules/reservations/validator.js";

describe("cancelReservationSchema", () => {
  it("accepts a valid reservation ID and server-derived user ID", () => {
    const result = cancelReservationSchema.safeParse({
      reservationId: " reservation-1 ",
      userId: " user-1 ",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        reservationId: "reservation-1",
        userId: "user-1",
      });
    }
  });

  it.each([
    {},
    { reservationId: "", userId: "user-1" },
    { reservationId: "   ", userId: "user-1" },
    { reservationId: 42, userId: "user-1" },
    { reservationId: "reservation-1", userId: "" },
  ])("rejects invalid cancellation input %#", (input) => {
    expect(cancelReservationSchema.safeParse(input).success).toBe(false);
  });
});
