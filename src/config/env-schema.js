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
});
