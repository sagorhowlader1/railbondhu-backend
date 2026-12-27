import { randomUUID } from "node:crypto";

const SAFE_REQUEST_ID = /^[a-zA-Z0-9._-]{1,64}$/;

export function requestContext(req, res, next) {
  const incoming = req.header("x-request-id");
  req.id =
    typeof incoming === "string" && SAFE_REQUEST_ID.test(incoming)
      ? incoming
      : randomUUID();
  res.setHeader("x-request-id", req.id);
  next();
}
