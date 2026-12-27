import pinoHttp from "pino-http";

import { logger } from "./logger.js";

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "proxy-authorization",
]);

function safeHeaders(headers) {
  const safe = {};
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (!SENSITIVE_HEADERS.has(name.toLowerCase())) {
      safe[name] = value;
    }
  }
  return safe;
}

export function requestSerializer(req) {
  return {
    id: req.id,
    method: req.method,
    url: req.originalUrl ?? req.url,
    remoteAddress: req.socket?.remoteAddress,
    remotePort: req.socket?.remotePort,
    headers: safeHeaders(req.headers),
  };
}

export function responseSerializer(res) {
  return {
    statusCode: res.headersSent ? res.statusCode : null,
    headers: safeHeaders(res.getHeaders ? res.getHeaders() : res._headers),
  };
}

export const httpLogger = pinoHttp({
  logger,
  serializers: {
    req: requestSerializer,
    res: responseSerializer,
  },
});
