import { describe, expect, it } from "vitest";

import { envSchema } from "../src/config/env-schema.js";

const validEnv = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/railbondhu",
  BETTER_AUTH_SECRET: "9f4c2a7e1b8d6035c2a4e7f109b8d3c6e5a1f4b8c2d7e903",
  BETTER_AUTH_URL: "http://localhost:4000",
  FRONTEND_URL: "http://localhost:3000",
};

describe("environment schema", () => {
  it("accepts a valid environment", () => {
    const result = envSchema.safeParse(validEnv);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.PAYMENT_MODE).toBe("sandbox");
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
});