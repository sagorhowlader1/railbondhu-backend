import { describe, expect, it } from "vitest";

import { env } from "../src/config/env.js";

describe("environment validation", () => {
  it("exposes validated environment values", () => {
    expect(env.PORT).toBeGreaterThan(0);
    expect(["development", "test", "production"]).toContain(env.NODE_ENV);
  });
});