import { randomUUID } from "node:crypto";

export class AppError extends Error {
  constructor(message, status = 500, code = "INTERNAL_ERROR") {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (message, code = "BAD_REQUEST") => new AppError(message, 400, code);
export const unauthorized = (message = "Unauthorized") => new AppError(message, 401, "UNAUTHORIZED");
export const forbidden = (message = "Forbidden") => new AppError(message, 403, "FORBIDDEN");
export const notFound = (message = "Not found") => new AppError(message, 404, "NOT_FOUND");
export const conflict = (message, code = "CONFLICT") => new AppError(message, 409, code);

export const isAuthError = (error) =>
  error instanceof AppError ? false : error?.status >= 400 && error?.status < 500;

export const requestId = () => randomUUID();