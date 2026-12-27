import { describe, expect, it } from "vitest";

import { AppError, badRequest } from "../src/common/errors.js";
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

describe("centralized error handling", () => {
  it("maps AppError to its status and code", () => {
    const req = { id: "test-request" };
    const res = mockRes();

    errorHandler(badRequest("bad input", "BAD_INPUT"), req, res, () => {});

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: { code: "BAD_INPUT", message: "bad input", requestId: "test-request" },
    });
  });

  it("hides internal details for unknown errors", () => {
    const req = { id: "test-request" };
    const res = mockRes();

    errorHandler(new Error("secret detail"), req, res, () => {});

    expect(res.statusCode).toBe(500);
    expect(res.body.error.message).toBe("Internal server error");
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
  });

  it("exports error constructors", () => {
    expect(new AppError("x", 418, "TEAPOT").status).toBe(418);
  });
});