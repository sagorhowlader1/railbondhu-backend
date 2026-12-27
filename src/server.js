import { pathToFileURL } from "node:url";

import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { connectDatabase, disconnectDatabase } from "./db/prisma.js";
import { logger } from "./lib/logger.js";

function listen(app, port) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port);

    const onError = (err) => {
      server.removeListener("listening", onListening);
      reject(err);
    };

    const onListening = () => {
      server.removeListener("error", onError);
      resolve(server);
    };

    server.once("error", onError);
    server.once("listening", onListening);
  });
}

export async function startServer({
  port = env.PORT,
  connect = connectDatabase,
  disconnect = disconnectDatabase,
  createServerApp = createApp,
  log = logger,
  exit = process.exit,
} = {}) {
  await connect();
  const app = createServerApp();
  const server = await listen(app, port);

  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ signal }, "shutting down");
    try {
      server.close((err) => {
        if (err) {
          log.error({ err, signal }, "shutdown failed");
          exit(1);
          return;
        }
        Promise.resolve()
          .then(() => disconnect())
          .then(() => {
            exit(0);
          })
          .catch((cleanupErr) => {
            log.error({ err: cleanupErr, signal }, "shutdown failed");
            exit(1);
          });
      });
    } catch (err) {
      log.error({ err, signal }, "shutdown failed");
      exit(1);
    }
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  log.info({ port, environment: env.NODE_ENV }, "api listening");
  return server;
}

export async function runServer({
  connect = connectDatabase,
  disconnect = disconnectDatabase,
  log = logger,
  exit = process.exit,
} = {}) {
  try {
    return await startServer({ connect, disconnect, createServerApp: createApp, log, exit });
  } catch (err) {
    log.error({ err }, "startup failed");
    try {
      await disconnect();
    } catch (cleanupErr) {
      log.error({ err: cleanupErr }, "shutdown cleanup failed");
    }
    exit(1);
    return undefined;
  }
}

const isDirectExecution =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  void runServer();
}
