import { createRequire } from "node:module";
import { PrismaPg } from "@prisma/adapter-pg";

import { env } from "../config/env.js";

const require = createRequire(import.meta.url);
const { PrismaClient } = require("../generated/prisma/client.js");

const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_MAX,
  connectionTimeoutMillis: env.DB_POOL_CONNECTION_TIMEOUT_MS,
  idleTimeoutMillis: env.DB_POOL_IDLE_TIMEOUT_MS,
});

export const prisma = new PrismaClient({ adapter });

export async function connectDatabase(client = prisma) {
  await client.$connect();
}

export async function disconnectDatabase(client = prisma) {
  await client.$disconnect();
}
