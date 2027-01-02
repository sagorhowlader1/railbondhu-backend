import { z } from "zod";

const PLACEHOLDER_MARKERS = [
  "change_me",
  "changeme",
  "replace_with",
  "replacewith",
  "example_secret",
  "examplesecret",
  "development_only_placeholder",
  "developmentonlyplaceholder",
  "placeholder",
  "your_secret",
  "yoursecret",
  "insert_secret",
  "insertsecret",
];

function isPlaceholderSecret(value) {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  return PLACEHOLDER_MARKERS.some((marker) => normalized.includes(marker));
}

const STRICT_INTEGER = /^-?\d+$/;

function strictInteger(options) {
  const { min, max } = options;
  return z
    .union([z.string(), z.number()])
    .refine(
      (value) =>
        typeof value === "number" ? Number.isInteger(value) : STRICT_INTEGER.test(value),
      { message: "must be an integer value" },
    )
    .transform((value) => (typeof value === "number" ? value : Number(value)))
    .refine((value) => Number.isSafeInteger(value), {
      message: "must be a safe integer",
    })
    .refine((value) => value >= min && value <= max, {
      message: `must be between ${min} and ${max}`,
    });
}

const TRUST_PROXY_MODES = new Set(["false", "loopback"]);

function isTrustProxyValue(value) {
  if (TRUST_PROXY_MODES.has(value)) return true;
  if (!STRICT_INTEGER.test(value)) return false;
  const hops = Number(value);
  return Number.isSafeInteger(hops) && hops >= 0 && hops <= 10;
}

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url(),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32)
    .refine((value) => !isPlaceholderSecret(value), {
      message: "BETTER_AUTH_SECRET must be a random value, not a placeholder",
    }),
  BETTER_AUTH_URL: z.string().url(),
  FRONTEND_URL: z.string().url(),
  PAYMENT_MODE: z.enum(["sandbox", "live"]).default("sandbox"),
  CRON_SECRET: z.string().min(16).optional(),
  DB_POOL_MAX: strictInteger({ min: 1, max: 100 }).default(10),
  DB_POOL_CONNECTION_TIMEOUT_MS: strictInteger({ min: 0, max: 120000 }).default(10000),
  DB_POOL_IDLE_TIMEOUT_MS: strictInteger({ min: 0, max: 600000 }).default(30000),
  TRUST_PROXY: z
    .string()
    .refine(isTrustProxyValue, {
      message:
        "must be false, loopback, or an integer hop count between 0 and 10",
    })
    .default("false"),
  RATE_LIMIT_AUTH_WINDOW_MS: strictInteger({ min: 1000, max: 3600000 }).default(900000),
  RATE_LIMIT_AUTH_MAX: strictInteger({ min: 1, max: 10000 }).default(20),
  SHUTDOWN_TIMEOUT_MS: strictInteger({ min: 1, max: 120000 }).default(10000),
});
