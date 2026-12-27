import { randomBytes } from "node:crypto";
import { config } from "dotenv";

config({ quiet: true });

process.env.NODE_ENV = "test";

const rawUrl = process.env.DATABASE_URL;
if (!rawUrl) {
  throw new Error("Integration tests require DATABASE_URL from apps/api/.env");
}

let parsed;
try {
  parsed = new URL(rawUrl);
} catch {
  throw new Error("Integration tests require a valid DATABASE_URL");
}

const database = parsed.pathname.replace(/^\//, "");
const isLocalRailbondhu =
  (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
  parsed.port === "5432" &&
  database === "railbondhu";

if (!isLocalRailbondhu) {
  throw new Error(
    "Integration tests are restricted to the local railbondhu database on 127.0.0.1:5432",
  );
}

process.env.BETTER_AUTH_SECRET ||= randomBytes(32).toString("hex");
process.env.BETTER_AUTH_URL ||= "http://localhost:4000";
process.env.FRONTEND_URL ||= "http://localhost:3000";
