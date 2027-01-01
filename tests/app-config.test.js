import { describe, expect, it } from "vitest";

import { createApp, parseTrustProxy } from "../src/app.js";
import { env } from "../src/config/env.js";

describe("application configuration", () => {
  it.each([
    ["false", false],
    ["loopback", "loopback"],
    ["0", 0],
    ["1", 1],
    ["10", 10],
  ])("parses TRUST_PROXY value %s", (value, expected) => {
    expect(parseTrustProxy(value)).toBe(expected);
  });

  it("applies the parsed trust proxy value when creating the app", () => {
    const app = createApp();

    expect(app.get("trust proxy")).toBe(parseTrustProxy(env.TRUST_PROXY));
  });
});
