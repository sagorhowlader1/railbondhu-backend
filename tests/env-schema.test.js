import { describe, expect, it } from "vitest";

import { envSchema } from "../src/config/env-schema.js";

const validEnv = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/railbondhu",
  BETTER_AUTH_SECRET: "9f4c2a7e1b8d6035c2a4e7f109b8d3c6e5a1f4b8c2d7e903",
  BETTER_AUTH_URL: "http://localhost:4000",
  FRONTEND_URL: "http://localhost:3000",
};

describe("environment schema", () => {
  it("accepts a valid environment and applies defaults", () => {
    const result = envSchema.safeParse(validEnv);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.PAYMENT_MODE).toBe("sandbox");
      expect(result.data.DB_POOL_MAX).toBe(10);
      expect(result.data.DB_POOL_CONNECTION_TIMEOUT_MS).toBe(10000);
      expect(result.data.DB_POOL_IDLE_TIMEOUT_MS).toBe(30000);
      expect(result.data.TRUST_PROXY).toBe("false");
      expect(result.data.RATE_LIMIT_AUTH_WINDOW_MS).toBe(900000);
      expect(result.data.RATE_LIMIT_AUTH_MAX).toBe(20);
      expect(result.data.SHUTDOWN_TIMEOUT_MS).toBe(10000);
    }
  });

  it("accepts explicitly configured runtime values", () => {
    const result = envSchema.safeParse({
      ...validEnv,
      DB_POOL_MAX: "5",
      DB_POOL_CONNECTION_TIMEOUT_MS: "0",
      DB_POOL_IDLE_TIMEOUT_MS: "60000",
      TRUST_PROXY: "1",
      RATE_LIMIT_AUTH_WINDOW_MS: "60000",
      RATE_LIMIT_AUTH_MAX: "100",
      SHUTDOWN_TIMEOUT_MS: "15000",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.DB_POOL_MAX).toBe(5);
      expect(result.data.DB_POOL_CONNECTION_TIMEOUT_MS).toBe(0);
      expect(result.data.DB_POOL_IDLE_TIMEOUT_MS).toBe(60000);
      expect(result.data.TRUST_PROXY).toBe("1");
      expect(result.data.RATE_LIMIT_AUTH_WINDOW_MS).toBe(60000);
      expect(result.data.RATE_LIMIT_AUTH_MAX).toBe(100);
      expect(result.data.SHUTDOWN_TIMEOUT_MS).toBe(15000);
    }
  });

  it("accepts supported trust proxy modes", () => {
    for (const TRUST_PROXY of ["false", "loopback", "0", "1", "2", "10"]) {
      const result = envSchema.safeParse({ ...validEnv, TRUST_PROXY });
      expect(result.success).toBe(true);
    }
  });

  it("rejects a short auth secret", () => {
    const result = envSchema.safeParse({ ...validEnv, BETTER_AUTH_SECRET: "short" });

    expect(result.success).toBe(false);
  });

  it("rejects a malformed database URL", () => {
    const result = envSchema.safeParse({ ...validEnv, DATABASE_URL: "not-a-url" });

    expect(result.success).toBe(false);
  });

  it("rejects an unknown payment mode", () => {
    const result = envSchema.safeParse({ ...validEnv, PAYMENT_MODE: "nope" });

    expect(result.success).toBe(false);
  });

  it("accepts a valid random-looking secret", () => {
    const result = envSchema.safeParse(validEnv);

    expect(result.success).toBe(true);
  });

  it.each([
    "CHANGE_ME",
    "replace-with-a-random-secret-of-32-characters",
    "example-secret-that-is-at-least-32-chars",
    "development-only-placeholder-32-chars",
    "CHANGE_ME_" + "a".repeat(40),
    "replace_with_" + "b".repeat(40),
    "placeholder-" + "c".repeat(40),
  ])("rejects placeholder secret %s", (secret) => {
    const result = envSchema.safeParse({ ...validEnv, BETTER_AUTH_SECRET: secret });

    expect(result.success).toBe(false);
  });

  it.each([
    ["DB_POOL_MAX", "0"],
    ["DB_POOL_MAX", "101"],
    ["DB_POOL_MAX", "1.5"],
    ["DB_POOL_MAX", "abc"],
    ["DB_POOL_CONNECTION_TIMEOUT_MS", "-1"],
    ["DB_POOL_CONNECTION_TIMEOUT_MS", "120001"],
    ["DB_POOL_CONNECTION_TIMEOUT_MS", "10ms"],
    ["DB_POOL_IDLE_TIMEOUT_MS", "-1"],
    ["DB_POOL_IDLE_TIMEOUT_MS", "600001"],
    ["DB_POOL_IDLE_TIMEOUT_MS", "30000.0"],
    ["RATE_LIMIT_AUTH_WINDOW_MS", "999"],
    ["RATE_LIMIT_AUTH_WINDOW_MS", "3600001"],
    ["RATE_LIMIT_AUTH_MAX", "0"],
    ["RATE_LIMIT_AUTH_MAX", "10001"],
    ["RATE_LIMIT_AUTH_MAX", "20req"],
    ["SHUTDOWN_TIMEOUT_MS", "0"],
    ["SHUTDOWN_TIMEOUT_MS", "-1"],
    ["SHUTDOWN_TIMEOUT_MS", "120001"],
    ["SHUTDOWN_TIMEOUT_MS", "1.5"],
    ["SHUTDOWN_TIMEOUT_MS", "abc"],
  ])("rejects invalid %s value %s", (key, value) => {
    const result = envSchema.safeParse({ ...validEnv, [key]: value });

    expect(result.success).toBe(false);
  });

  it.each(["true", "TRUE", "FALSE", "yes", "no", "1.0", "-1", "11", "127.0.0.1", "0.0.0.0/0", " "])(
    "rejects malformed or unsafe trust proxy value %s",
    (TRUST_PROXY) => {
      const result = envSchema.safeParse({ ...validEnv, TRUST_PROXY });

      expect(result.success).toBe(false);
    },
  );
});
