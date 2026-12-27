import requestIp from "express-rate-limit";

export const rateLimiters = {
  auth: requestIp({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-7",
    legacyHeaders: false,
  }),
};