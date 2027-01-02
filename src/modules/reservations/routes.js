import {
  cancelReservationController,
  createSeatHoldController,
  expireReservationsController,
} from "./controller.js";

export function reservationRoutes(app) {
  app.post("/api/reservations/holds", createSeatHoldController);
  app.delete("/api/reservations/:reservationId", cancelReservationController);
  app.post("/api/reservations/expire", expireReservationsController);
}
