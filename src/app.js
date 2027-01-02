import express from "express";

import { env } from "./config/env.js";
import { logger } from "./lib/logger.js";
import { httpLogger } from "./lib/http-logger.js";
import { authRoutes } from "./modules/auth/routes.js";
import { trainRoutes } from "./modules/trains/routes.js";
import { bookingRoutes } from "./modules/bookings/routes.js";
import { reservationRoutes } from "./modules/reservations/routes.js";
import { healthHandler } from "./modules/health/controller.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { requestContext } from "./middleware/request-context.js";

export function parseTrustProxy(value) {
  if (value === "false") return false;
  if (value === "loopback") return value;
  return Number(value);
}

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", parseTrustProxy(env.TRUST_PROXY));

  app.use(requestContext);
  app.use(httpLogger);
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", healthHandler);
  authRoutes(app);
  trainRoutes(app);
  bookingRoutes(app);
  reservationRoutes(app);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}