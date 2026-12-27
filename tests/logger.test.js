import pino from "pino";
import { describe, expect, it } from "vitest";

import { logger, redact, scrubSensitiveStrings } from "../src/lib/logger.js";
import { requestSerializer, responseSerializer } from "../src/lib/http-logger.js";

const SECRETS = {
  cookie: "SESSION_COOKIE_SENTINEL",
  authorization: "BEARER_TOKEN_SENTINEL",
  apiKey: "API_KEY_SENTINEL",
  proxyAuth: "PROXY_AUTH_SENTINEL",
  setCookie: "SET_COOKIE_SENTINEL",
  dbPassword: "DB_PASSWORD_SENTINEL",
};

function captureLogger() {
  const lines = [];
  const stream = {
    write: (line) => {
      lines.push(JSON.parse(line));
    },
  };
  return { testLogger: pino({ level: "info", redact }, stream), lines };
}

describe("logger sensitive header redaction", () => {
  it("removes sensitive headers from serialized requests", () => {
    const result = requestSerializer({
      id: "req-safe-1",
      method: "GET",
      originalUrl: "/health",
      socket: { remoteAddress: "127.0.0.1", remotePort: 50000 },
      headers: {
        cookie: SECRETS.cookie,
        authorization: `Bearer ${SECRETS.authorization}`,
        "x-api-key": SECRETS.apiKey,
        "proxy-authorization": `Basic ${SECRETS.proxyAuth}`,
        "x-safe": "kept",
      },
    });

    expect(result.id).toBe("req-safe-1");
    expect(result.method).toBe("GET");
    expect(result.url).toBe("/health");
    expect(result.headers["x-safe"]).toBe("kept");
    expect(result.headers.cookie).toBeUndefined();
    expect(result.headers.authorization).toBeUndefined();
    expect(result.headers["x-api-key"]).toBeUndefined();
    expect(result.headers["proxy-authorization"]).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/SENTINEL/);
  });

  it("removes sensitive headers from serialized responses", () => {
    const result = responseSerializer({
      headersSent: true,
      statusCode: 200,
      getHeaders: () => ({ "set-cookie": [SECRETS.setCookie], "content-type": "application/json" }),
    });

    expect(result.statusCode).toBe(200);
    expect(result.headers["content-type"]).toBe("application/json");
    expect(result.headers["set-cookie"]).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/SENTINEL/);
  });

  it("redacts sensitive headers through Pino redaction as defense in depth", () => {
    const { testLogger, lines } = captureLogger();

    testLogger.info(
      {
        requestId: "req-safe-2",
        req: {
          headers: {
            cookie: SECRETS.cookie,
            authorization: `Bearer ${SECRETS.authorization}`,
            "x-api-key": SECRETS.apiKey,
            "proxy-authorization": `Basic ${SECRETS.proxyAuth}`,
            "x-safe": "kept",
          },
        },
        res: { headers: { "set-cookie": [SECRETS.setCookie] } },
      },
      "request completed",
    );

    const output = JSON.stringify(lines[0]);
    expect(output).toContain("request completed");
    expect(output).toContain('"x-safe":"kept"');
    expect(output).not.toMatch(/SENTINEL/);
    expect(lines[0].req.headers.cookie).toBe("[redacted]");
    expect(lines[0].req.headers.authorization).toBe("[redacted]");
    expect(lines[0].req.headers["x-api-key"]).toBe("[redacted]");
    expect(lines[0].req.headers["proxy-authorization"]).toBe("[redacted]");
    expect(lines[0].res.headers["set-cookie"]).toBe("[redacted]");
  });

  it("scrubs credentials from error messages and stacks via Pino redaction", () => {
    const { testLogger, lines } = captureLogger();
    const err = new Error(
      `connect postgresql://app:${SECRETS.dbPassword}@db:5432/railbondhu failed; ` +
        `authorization: Bearer ${SECRETS.authorization}; cookie: sid=${SECRETS.cookie}; ` +
        `api_key=${SECRETS.apiKey}; password=${SECRETS.dbPassword}`,
    );

    testLogger.error({ err, requestId: "req-safe-3", method: "GET", path: "/api/auth" }, "request error");

    const output = JSON.stringify(lines[0]);
    expect(output).toContain('"requestId":"req-safe-3"');
    expect(output).toContain('"type":"Error"');
    expect(output).not.toMatch(/SENTINEL/);
  });

  it("preserves existing redaction of password, token, and secret fields", () => {
    const { testLogger, lines } = captureLogger();

    testLogger.info(
      { password: SECRETS.dbPassword, token: SECRETS.authorization, secret: SECRETS.apiKey, safe: "ok" },
      "fields",
    );

    expect(lines[0].password).toBe("[redacted]");
    expect(lines[0].token).toBe("[redacted]");
    expect(lines[0].secret).toBe("[redacted]");
    expect(lines[0].safe).toBe("ok");
  });

  it("keeps the shared logger functional", () => {
    expect(typeof logger.info).toBe("function");
    expect(typeof logger.error).toBe("function");
    expect(logger.level).toBe("silent");
    expect(scrubSensitiveStrings("plain text")).toBe("plain text");
  });
});
