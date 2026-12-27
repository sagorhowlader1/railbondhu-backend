import { config } from "dotenv";

import { envSchema } from "./env-schema.js";

config({ quiet: true });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("[env] Invalid configuration:", parsed.error.flatten());
  process.exit(1);
}

export const env = parsed.data;
