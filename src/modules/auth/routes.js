import { authHandler } from "../../lib/auth-handler.js";
import { rateLimiters } from "../../middleware/rate-limit.js";

export const authRoutes = (app) => {
  app.all("/api/auth/*splat", rateLimiters.auth, authHandler);
};