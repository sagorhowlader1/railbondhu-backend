import { unauthorized } from "../../common/errors.js";
import { auth } from "../../config/auth.js";
import { confirmBooking } from "./service.js";

export async function bookingConfirmController(req, res, next) {
  try {
    const { headers, response } = await auth.api.getSession({
      headers: req.headers,
      returnHeaders: true,
    });

    // Missing session or missing user: same non-disclosing 401.
    if (response === null || !response?.user) {
      return next(unauthorized());
    }

    // Forward refreshed/rotated session cookies before the service call so a
    // refresh is never lost, even when the booking later fails.
    for (const cookie of headers.getSetCookie()) {
      res.append("Set-Cookie", cookie);
    }

    // Server-derived userId is placed last so it overrides any client-supplied
    // userId in the body; the service strips every other untrusted field.
    const result = await confirmBooking({
      ...req.body,
      userId: response.user.id,
    });

    return res.status(201).json({
      success: true,
      message: "Booking confirmed successfully",
      data: {
        booking: {
          id: result.id,
          bookingReference: result.bookingReference,
          status: result.status,
          serviceDate: result.serviceDate,
        },
        passengers: result.passengers,
        reservations: result.reservationIds,
      },
    });
  } catch (error) {
    // AppError (400/404/409) and infrastructure errors alike flow to the
    // global error handler; getSession() failures are never turned into 401.
    return next(error);
  }
}
