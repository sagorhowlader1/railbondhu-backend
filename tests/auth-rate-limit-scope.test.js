import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuthLimiter, mockAuthHandler } = vi.hoisted(() => ({
  mockAuthLimiter: vi.fn((request, response, next) => next()),
  mockAuthHandler: vi.fn((request, response) => response.status(204).end()),
}));

vi.mock("../src/middleware/rate-limit.js", () => ({
  rateLimiters: {
    auth: mockAuthLimiter,
  },
}));

vi.mock("../src/lib/auth-handler.js", () => ({
  authHandler: mockAuthHandler,
}));

import { createApp } from "../src/app.js";

describe("authentication rate limiter scope", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("applies only to authentication routes", async () => {
    const server = createApp().listen(0);
    const { port } = server.address();

    try {
      const healthResponse = await fetch(`http://127.0.0.1:${port}/health`);
      const authResponse = await fetch(`http://127.0.0.1:${port}/api/auth/test`);
      const trainResponse = await fetch(
        `http://127.0.0.1:${port}/api/trains/search`,
      );
      const bookingResponse = await fetch(
        `http://127.0.0.1:${port}/api/bookings/confirm`,
        { method: "POST" },
      );

      expect(healthResponse.status).toBe(200);
      expect(authResponse.status).toBe(204);
      expect(trainResponse.status).toBe(400);
      expect(bookingResponse.status).toBe(401);
      expect(mockAuthLimiter).toHaveBeenCalledTimes(1);
      expect(mockAuthHandler).toHaveBeenCalledTimes(1);
    } finally {
      server.close();
    }
  });
});
