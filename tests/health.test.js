import { describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";

describe("health endpoint", () => {
  it("returns ok status", async () => {
    const server = createApp().listen(0);
    const { port } = server.address();

    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(body).toMatchObject({ status: "ok", service: "railbondhu-api" });
    } finally {
      server.close();
    }
  });
});