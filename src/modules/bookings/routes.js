import { bookingConfirmController } from "./controller.js";

export function bookingRoutes(app) {
  app.post("/api/bookings/confirm", bookingConfirmController);
}
