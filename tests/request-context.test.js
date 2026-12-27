import { describe, expect, it, vi } from "vitest";

import { requestContext } from "../src/middleware/request-context.js";

const SAFE_REQUEST_ID = /^[a-zA-Z0-9._-]{1,64}$/;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function mockExchange(incomingId) {
  const req = { header: vi.fn((name) => (name === "x-request-id" ? incomingId : undefined)) };
  const headers = {};
  const res = {
    setHeader: vi.fn((name, value) => {
      headers[name] = value;
    }),
  };
  const next = vi.fn();

  requestContext(req, res, next);

  return { req, res, next, headers };
}

describe("request context", () => {
  it("preserves a valid incoming request ID", () => {
    const { req, headers, next } = mockExchange("req_ABC-123.xyz");

    expect(req.id).toBe("req_ABC-123.xyz");
    expect(headers["x-request-id"]).toBe("req_ABC-123.xyz");
    expect(next).toHaveBeenCalledOnce();
  });

  it("generates a UUID when the request ID is missing", () => {
    const { req, headers } = mockExchange(undefined);

    expect(req.id).toMatch(UUID_V4);
    expect(headers["x-request-id"]).toBe(req.id);
  });

  it.each([
    "bad id with spaces",
    "bad\r\nX-Injected: true",
    "<script>alert(1)</script>",
    "bad/id:123",
    "non-ascii-é",
    "a".repeat(65),
  ])("replaces invalid request ID %j with a UUID", (incoming) => {
    const { req, res, headers } = mockExchange(incoming);

    expect(req.id).toMatch(UUID_V4);
    expect(headers["x-request-id"]).toBe(req.id);
    expect(SAFE_REQUEST_ID.test(headers["x-request-id"])).toBe(true);
    expect(res.setHeader).not.toThrow();
  });

  it("accepts a request ID at the maximum safe length", () => {
    const incoming = "a".repeat(64);
    const { req, headers } = mockExchange(incoming);

    expect(req.id).toBe(incoming);
    expect(headers["x-request-id"]).toBe(incoming);
  });
});
