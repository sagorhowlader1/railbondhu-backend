import requestIp from "express-rate-limit";

import { env } from "../config/env.js";

export const rateLimiters = {
  auth: requestIp({
    windowMs: env.RATE_LIMIT_AUTH_WINDOW_MS,
    limit: env.RATE_LIMIT_AUTH_MAX,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
};