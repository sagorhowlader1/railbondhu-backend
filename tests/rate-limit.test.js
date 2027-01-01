import { describe, expect, it, vi } from "vitest";

const { mockRateLimit, mockEnv } = vi.hoisted(() => ({
  mockRateLimit: vi.fn(() => vi.fn()),
  mockEnv: {
    RATE_LIMIT_AUTH_WINDOW_MS: 60000,
    RATE_LIMIT_AUTH_MAX: 7,
  },
}));

vi.mock("express-rate-limit", () => ({
  default: mockRateLimit,
}));

vi.mock("../src/config/env.js", () => ({
  env: mockEnv,
}));

import { rateLimiters } from "../src/middleware/rate-limit.js";

describe("authentication rate limiter", () => {
  it("uses the parsed environment values", () => {
    expect(rateLimiters.auth).toBeTypeOf("function");
    expect(mockRateLimit).toHaveBeenCalledWith({
      windowMs: 60000,
      limit: 7,
      standardHeaders: "draft-7",
      legacyHeaders: false,
    });
  });
});
