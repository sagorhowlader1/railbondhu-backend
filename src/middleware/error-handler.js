import { AppError } from "../common/errors.js";
import { logger } from "../lib/logger.js";

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return;

  const isKnown = err instanceof AppError || (err?.status >= 400 && err?.status < 500 && err?.code);
  const status = isKnown ? err.status : 500;
  const code = isKnown ? err.code : "INTERNAL_ERROR";
  const message = isKnown ? err.message : "Internal server error";

  if (status >= 500) {
    logger.error(
      {
        err,
        requestId: req.id,
        method: req.method,
        path: req.originalUrl,
      },
      "request error",
    );
  }

  res.status(status).json({
    error: {
      code,
      message,
      requestId: req.id,
    },
  });
}

export const notFoundHandler = (req, res) => {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "Route not found",
      requestId: req.id,
    },
  });
};