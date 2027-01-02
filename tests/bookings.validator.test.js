import { describe, expect, it } from "vitest";

import { confirmBookingSchema } from "../src/modules/bookings/validator.js";

const singleReservationRequest = {
  reservationIds: ["reservation_id_1"],
  passengers: [
    {
      seatReservationId: "reservation_id_1",
      fullName: "Rahim Ahmed",
      age: 25,
    },
  ],
};

const multipleReservationRequest = {
  reservationIds: ["reservation_id_1", "reservation_id_2"],
  passengers: [
    {
      seatReservationId: "reservation_id_1",
      fullName: "Rahim Ahmed",
      age: 25,
    },
    {
      seatReservationId: "reservation_id_2",
      fullName: "Karim Ahmed",
      age: 30,
    },
  ],
};

describe("confirmBookingSchema", () => {
  it("accepts a valid single-reservation request", () => {
    const result = confirmBookingSchema.safeParse(singleReservationRequest);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(singleReservationRequest);
    }
  });

  it("accepts a valid multiple-reservation request", () => {
    const result = confirmBookingSchema.safeParse(multipleReservationRequest);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(multipleReservationRequest);
    }
  });

  it("trims fullName and reservation IDs in the parsed output", () => {
    const result = confirmBookingSchema.safeParse({
      reservationIds: ["  reservation_id_1  "],
      passengers: [
        {
          seatReservationId: " reservation_id_1 ",
          fullName: "  Rahim Ahmed  ",
          age: 25,
        },
      ],
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        reservationIds: ["reservation_id_1"],
        passengers: [
          {
            seatReservationId: "reservation_id_1",
            fullName: "Rahim Ahmed",
            age: 25,
          },
        ],
      });
    }
  });

  it("rejects missing reservationIds", () => {
    const { reservationIds, ...request } = multipleReservationRequest;
    const result = confirmBookingSchema.safeParse(request);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join(".") === "reservationIds")).toBe(
        true,
      );
    }
  });

  it("rejects empty reservationIds", () => {
    const result = confirmBookingSchema.safeParse({
      ...multipleReservationRequest,
      reservationIds: [],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join(".") === "reservationIds")).toBe(
        true,
      );
    }
  });

  it("rejects reservationIds that are not an array of non-empty strings", () => {
    const cases = [
      "reservation_id_1",
      [""],
      ["   "],
      [42],
      [null],
      [undefined],
    ];

    for (const reservationIds of cases) {
      const result = confirmBookingSchema.safeParse({
        ...multipleReservationRequest,
        reservationIds,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(
          result.error.issues.some((issue) => issue.path[0] === "reservationIds"),
        ).toBe(true);
      }
    }
  });

  it("rejects duplicate reservationIds", () => {
    const result = confirmBookingSchema.safeParse({
      reservationIds: ["reservation_id_1", "reservation_id_1"],
      passengers: multipleReservationRequest.passengers,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["reservationIds", 1],
          message: "Reservation IDs must be unique.",
        }),
      );
    }
  });

  it("rejects missing passengers", () => {
    const { passengers, ...request } = singleReservationRequest;
    const result = confirmBookingSchema.safeParse(request);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join(".") === "passengers")).toBe(true);
    }
  });

  it("rejects empty passengers", () => {
    const result = confirmBookingSchema.safeParse({
      ...singleReservationRequest,
      passengers: [],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.join(".") === "passengers")).toBe(true);
    }
  });

  it("rejects invalid passenger fields", () => {
    const cases = [
      { seatReservationId: "", fullName: "Rahim Ahmed", age: 25 },
      { seatReservationId: "   ", fullName: "Rahim Ahmed", age: 25 },
      { seatReservationId: 42, fullName: "Rahim Ahmed", age: 25 },
      { fullName: "Rahim Ahmed", age: 25 },
      { seatReservationId: "reservation_id_1", fullName: "", age: 25 },
      { seatReservationId: "reservation_id_1", fullName: "   ", age: 25 },
      { seatReservationId: "reservation_id_1", fullName: 42, age: 25 },
      { seatReservationId: "reservation_id_1", age: 25 },
      { seatReservationId: "reservation_id_1", fullName: "Rahim Ahmed" },
    ];

    for (const passenger of cases) {
      const result = confirmBookingSchema.safeParse({
        ...singleReservationRequest,
        passengers: [passenger],
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.path[0] === "passengers")).toBe(true);
      }
    }
  });

  it("rejects age below 1", () => {
    for (const age of [0, -1, -120]) {
      const result = confirmBookingSchema.safeParse({
        ...singleReservationRequest,
        passengers: [{ ...singleReservationRequest.passengers[0], age }],
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toContainEqual(
          expect.objectContaining({ path: ["passengers", 0, "age"] }),
        );
      }
    }
  });

  it("rejects age above 120", () => {
    for (const age of [121, 200, 999]) {
      const result = confirmBookingSchema.safeParse({
        ...singleReservationRequest,
        passengers: [{ ...singleReservationRequest.passengers[0], age }],
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toContainEqual(
          expect.objectContaining({ path: ["passengers", 0, "age"] }),
        );
      }
    }
  });

  it("rejects non-integer age", () => {
    for (const age of [25.5, 1.1, 120.001]) {
      const result = confirmBookingSchema.safeParse({
        ...singleReservationRequest,
        passengers: [{ ...singleReservationRequest.passengers[0], age }],
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toContainEqual(
          expect.objectContaining({
            path: ["passengers", 0, "age"],
            message: "Passenger age must be an integer.",
          }),
        );
      }
    }
  });

  it("rejects non-numeric age", () => {
    for (const age of ["25", null, undefined, Number.NaN]) {
      const result = confirmBookingSchema.safeParse({
        ...singleReservationRequest,
        passengers: [{ ...singleReservationRequest.passengers[0], age }],
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.path.join(".") === "passengers.0.age")).toBe(
          true,
        );
      }
    }
  });

  it("accepts boundary ages of 1 and 120", () => {
    for (const age of [1, 120]) {
      const result = confirmBookingSchema.safeParse({
        ...singleReservationRequest,
        passengers: [{ ...singleReservationRequest.passengers[0], age }],
      });

      expect(result.success).toBe(true);
    }
  });

  it("rejects a passenger whose seatReservationId is not in reservationIds", () => {
    const result = confirmBookingSchema.safeParse({
      reservationIds: ["reservation_id_1"],
      passengers: [
        {
          seatReservationId: "reservation_other",
          fullName: "Rahim Ahmed",
          age: 25,
        },
      ],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["passengers", 0, "seatReservationId"],
          message:
            "Passenger seat reservation must be one of the submitted reservation IDs.",
        }),
      );
    }
  });

  it("rejects a missing passenger for a submitted reservation", () => {
    const result = confirmBookingSchema.safeParse({
      reservationIds: ["reservation_id_1", "reservation_id_2"],
      passengers: [multipleReservationRequest.passengers[0]],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["reservationIds", 1],
          message: "Exactly one passenger is required for each reservation.",
        }),
      );
    }
  });

  it("rejects duplicate passenger seatReservationIds", () => {
    const result = confirmBookingSchema.safeParse({
      reservationIds: ["reservation_id_1", "reservation_id_2"],
      passengers: [
        multipleReservationRequest.passengers[0],
        { ...multipleReservationRequest.passengers[0] },
      ],
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ["passengers", 1, "seatReservationId"],
          message: "Each passenger must belong to a different reservation.",
        }),
      );
    }
  });

  it("strips untrusted client fields from the parsed output", () => {
    const result = confirmBookingSchema.safeParse({
      ...multipleReservationRequest,
      userId: "client-supplied-user",
      bookingId: "client-supplied-booking",
      bookingReference: "RB-client-supplied",
      scheduleId: "client-supplied-schedule",
      serviceDate: "2026-12-30",
      passengers: multipleReservationRequest.passengers.map((passenger) => ({
        ...passenger,
        id: "client-supplied-passenger-id",
        bookingId: "client-supplied-booking",
        userId: "client-supplied-user",
      })),
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(multipleReservationRequest);
      expect(result.data).not.toHaveProperty("userId");
      expect(result.data).not.toHaveProperty("bookingId");
      expect(result.data).not.toHaveProperty("bookingReference");
      expect(result.data).not.toHaveProperty("scheduleId");
      expect(result.data).not.toHaveProperty("serviceDate");
      expect(result.data.passengers[0]).not.toHaveProperty("id");
      expect(result.data.passengers[0]).not.toHaveProperty("bookingId");
      expect(result.data.passengers[0]).not.toHaveProperty("userId");
    }
  });

  it("does not require scheduleId or serviceDate in the request", () => {
    const result = confirmBookingSchema.safeParse(singleReservationRequest);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).not.toHaveProperty("scheduleId");
      expect(result.data).not.toHaveProperty("serviceDate");
    }
  });

  it("rejects a non-object request body", () => {
    for (const input of [null, undefined, "booking", 42, []]) {
      const result = confirmBookingSchema.safeParse(input);

      expect(result.success).toBe(false);
    }
  });
});
