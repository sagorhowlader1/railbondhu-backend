import pino from "pino";
import { afterEach, describe, expect, it, vi } from "vitest";

import { logger, redact } from "../src/lib/logger.js";
import { errorHandler } from "../src/middleware/error-handler.js";

function mockRes() {
  return {
    statusCode: 200,
    body: undefined,
    headersSent: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("centralized error logging", () => {
  it("logs server errors through Pino with structured fields instead of console.error", () => {
    const errorSpy = vi.spyOn(logger, "error");
    const consoleSpy = vi.spyOn(console, "error");
    const err = new Error("boom");
    const req = { id: "req-err-1", method: "POST", originalUrl: "/api/auth/sign-in" };
    const res = mockRes();

    errorHandler(err, req, res, () => {});

    expect(errorSpy).toHaveBeenCalledOnce();
    expect(errorSpy).toHaveBeenCalledWith(
      {
        err,
        requestId: "req-err-1",
        method: "POST",
        path: "/api/auth/sign-in",
      },
      "request error",
    );
    expect(consoleSpy).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      error: { code: "INTERNAL_ERROR", message: "Internal server error", requestId: "req-err-1" },
    });
  });

  it("redacts sensitive values before writing structured error logs", () => {
    const lines = [];
    const stream = {
      write: (line) => {
        lines.push(JSON.parse(line));
      },
    };
    const testLogger = pino({ level: "info", redact }, stream);
    vi.spyOn(logger, "error").mockImplementation((fields, msg) => testLogger.error(fields, msg));

    const err = new Error(
      "connect postgresql://app:DB_PASSWORD_SENTINEL@db:5432/railbondhu; " +
        "authorization: Bearer BEARER_SENTINEL; cookie: sid=COOKIE_SENTINEL",
    );
    const req = { id: "req-err-2", method: "GET", originalUrl: "/health" };
    const res = mockRes();

    errorHandler(err, req, res, () => {});

    expect(lines).toHaveLength(1);
    const output = JSON.stringify(lines[0]);
    expect(output).toContain('"requestId":"req-err-2"');
    expect(output).toContain('"method":"GET"');
    expect(output).toContain('"path":"/health"');
    expect(output).toContain('"type":"Error"');
    expect(output).not.toMatch(/SENTINEL/);
    expect(res.statusCode).toBe(500);
    expect(res.body.error.message).toBe("Internal server error");
  });
});
