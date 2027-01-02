import { randomBytes } from "node:crypto";
import { config } from "dotenv";

config({ quiet: true });

process.env.NODE_ENV = "test";

const TARGET_OVERRIDE_PARAMS = new Set([
  "host",
  "hostaddr",
  "port",
  "database",
  "dbname",
]);

function parseDatabaseUrl(value, name) {
  if (!value) {
    throw new Error(`Integration tests require ${name} from apps/api/.env`);
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Integration tests require a valid ${name}`);
  }

  const rejectedParams = [
    ...new Set(
      [...parsed.searchParams.keys()]
        .map((key) => key.toLowerCase())
        .filter((key) => TARGET_OVERRIDE_PARAMS.has(key)),
    ),
  ];

  if (rejectedParams.length > 0) {
    throw new Error(
      `Integration tests reject ${name} query parameters that can override the database target: ${rejectedParams.join(", ")}`,
    );
  }

  return parsed;
}

function databaseName(url) {
  return url.pathname.replace(/^\//, "");
}

function databaseTarget(url) {
  return `${url.hostname}:${url.port}/${databaseName(url)}`;
}

const rawUrl = process.env.DATABASE_URL;
const parsed = parseDatabaseUrl(rawUrl, "DATABASE_URL");
const database = databaseName(parsed);
const isLocalRailbondhu =
  (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
  parsed.port === "5432" &&
  database === "railbondhu";

if (!isLocalRailbondhu) {
  throw new Error(
    "Integration tests are restricted to the local railbondhu database on 127.0.0.1:5432",
  );
}

const rawShadowUrl = process.env.SHADOW_DATABASE_URL;
const parsedShadow = parseDatabaseUrl(rawShadowUrl, "SHADOW_DATABASE_URL");
const shadowDatabase = databaseName(parsedShadow);
const isLocalRailbondhuShadow =
  parsedShadow.hostname === "127.0.0.1" &&
  parsedShadow.port === "5432" &&
  shadowDatabase === "railbondhu_shadow";

if (!isLocalRailbondhuShadow) {
  throw new Error(
    "Integration tests require SHADOW_DATABASE_URL to target the local railbondhu_shadow database on 127.0.0.1:5432",
  );
}

if (databaseTarget(parsed) === databaseTarget(parsedShadow)) {
  throw new Error(
    "Integration tests require DATABASE_URL and SHADOW_DATABASE_URL to target different databases",
  );
}

process.env.DATABASE_URL = rawShadowUrl;

process.env.BETTER_AUTH_SECRET ||= randomBytes(32).toString("hex");
process.env.BETTER_AUTH_URL ||= "http://localhost:4000";
process.env.FRONTEND_URL ||= "http://localhost:3000";
