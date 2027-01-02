import { timingSafeEqual } from "node:crypto";

import { unauthorized } from "../../common/errors.js";
import { auth } from "../../config/auth.js";
import {
  cancelReservation,
  createSeatHold,
  expireHeldReservations,
} from "./service.js";

function hasValidCronSecret(req) {
  const expected = process.env.CRON_SECRET;
  const authorization = req.headers.authorization;

  if (!expected || !authorization) return false;

  const prefix = "Bearer ";
  if (!authorization.startsWith(prefix)) return false;

  const supplied = authorization.slice(prefix.length);
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);

  return (
    expectedBuffer.length === suppliedBuffer.length &&
    timingSafeEqual(expectedBuffer, suppliedBuffer)
  );
}

export async function createSeatHoldController(req, res, next) {
  try {
    const { headers, response } = await auth.api.getSession({
      headers: req.headers,
      returnHeaders: true,
    });

    if (response === null || !response?.user) {
      return next(unauthorized());
    }

    for (const cookie of headers.getSetCookie()) {
      res.append("Set-Cookie", cookie);
    }

    const reservation = await createSeatHold({
      ...req.body,
      userId: response.user.id,
    });

    return res.status(201).json({
      success: true,
      message: "Seat hold created successfully",
      data: reservation,
    });
  } catch (error) {
    return next(error);
  }
}

export async function cancelReservationController(req, res, next) {
  try {
    const { headers, response } = await auth.api.getSession({
      headers: req.headers,
      returnHeaders: true,
    });

    if (response === null || !response?.user) {
      return next(unauthorized());
    }

    for (const cookie of headers.getSetCookie()) {
      res.append("Set-Cookie", cookie);
    }

    const reservation = await cancelReservation({
      reservationId: req.params.reservationId,
      userId: response.user.id,
    });

    return res.status(200).json({
      success: true,
      message: "Reservation cancelled successfully",
      data: reservation,
    });
  } catch (error) {
    return next(error);
  }
}

export async function expireReservationsController(req, res, next) {
  try {
    if (!hasValidCronSecret(req)) {
      return next(unauthorized("Unauthorized"));
    }

    const result = await expireHeldReservations();

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
}
