import pino from "pino";

import { env } from "../config/env.js";

export const redactPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-api-key"]',
  'req.headers["proxy-authorization"]',
  'req.headers["set-cookie"]',
  'res.headers["set-cookie"]',
  "res.headers.authorization",
  "res.headers.cookie",
  'res.headers["x-api-key"]',
  'res.headers["proxy-authorization"]',
  "password",
  "token",
  "secret",
  "BETTER_AUTH_SECRET",
  "cookie",
  "apiKey",
  "api_key",
  "authorization",
  "*.password",
  "*.token",
  "*.secret",
  "*.BETTER_AUTH_SECRET",
  "*.cookie",
  "*.apiKey",
  "*.api_key",
  "err.message",
  "err.stack",
];

export function scrubSensitiveStrings(value) {
  if (typeof value !== "string") return value;

  return value
    .replace(/(postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+(@)/gi, "$1[redacted]$2")
    .replace(/\b(bearer|basic)\s+[^\s,;"']+/gi, "$1 [redacted]")
    .replace(
      /\b(password|secret|token|api[_-]?key|cookie|authorization|sid|session)\s*([=:])\s*["']?[^\s,;"']+/gi,
      "$1$2[redacted]",
    );
}

function censor(value, path) {
  const key = path?.[path.length - 1];
  if (key === "message" || key === "stack") {
    return scrubSensitiveStrings(value);
  }
  return "[redacted]";
}

export const redact = {
  paths: redactPaths,
  censor,
};

export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : "info",
  redact,
});
