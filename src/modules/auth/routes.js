import { authHandler } from "../../lib/auth-handler.js";

export const authRoutes = (app) => {
  app.all("/api/auth/*splat", authHandler);
};