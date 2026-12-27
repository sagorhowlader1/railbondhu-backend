import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const logger = {
    info: vi.fn(),
    error: vi.fn(),
  };
  const createApp = vi.fn();
  const connectDatabase = vi.fn().mockResolvedValue(undefined);
  const disconnectDatabase = vi.fn().mockResolvedValue(undefined);
  return { logger, createApp, connectDatabase, disconnectDatabase };
});

vi.mock("../src/app.js", () => ({
  createApp: hoisted.createApp,
}));

vi.mock("../src/config/env.js", () => ({
  env: {
    NODE_ENV: "test",
    PORT: 4000,
    SHUTDOWN_TIMEOUT_MS: 10000,
  },
}));

vi.mock("../src/db/prisma.js", () => ({
  connectDatabase: hoisted.connectDatabase,
  disconnectDatabase: hoisted.disconnectDatabase,
}));

vi.mock("../src/lib/logger.js", () => ({
  logger: hoisted.logger,
}));

function createFakeServer() {
  const handlers = {};
  const server = {
    on: vi.fn((event, cb) => {
      handlers[event] = cb;
      return server;
    }),
    once: vi.fn((event, cb) => {
      handlers[event] = cb;
      return server;
    }),
    removeListener: vi.fn((event, cb) => {
      if (handlers[event] === cb) delete handlers[event];
      return server;
    }),
    close: vi.fn((cb) => {
      server.closeCallback = cb;
      return server;
    }),
    closeCallback: undefined,
    emit(event, arg) {
      handlers[event]?.(arg);
    },
  };
  return server;
}

describe("server startup", () => {
  let fakeServer;
  let app;
  let processOnSpy;
  let registeredSignals;

  beforeEach(() => {
    vi.resetModules();
    fakeServer = createFakeServer();
    app = { listen: vi.fn(() => fakeServer) };
    hoisted.logger.info.mockReset();
    hoisted.logger.error.mockReset();
    hoisted.createApp.mockReset().mockReturnValue(app);
    hoisted.connectDatabase.mockReset().mockResolvedValue(undefined);
    hoisted.disconnectDatabase.mockReset().mockResolvedValue(undefined);

    registeredSignals = [];
    processOnSpy = vi.spyOn(process, "on").mockImplementation((event, handler) => {
      registeredSignals.push([event, handler]);
      return process;
    });
  });

  afterEach(() => {
    processOnSpy.mockRestore();
  });

  it("connects to database before creating app and listening", async () => {
    const order = [];
    hoisted.connectDatabase.mockImplementation(async () => {
      order.push("connect");
    });
    hoisted.createApp.mockImplementation(() => {
      order.push("createApp");
      return app;
    });
    app.listen.mockImplementation(() => {
      order.push("listen");
      queueMicrotask(() => fakeServer.emit("listening"));
      return fakeServer;
    });

    const { startServer } = await import("../src/server.js");
    await startServer();

    expect(order).toEqual(["connect", "createApp", "listen"]);
  });

  it("starts HTTP server after successful database connection", async () => {
    app.listen.mockImplementation(() => {
      queueMicrotask(() => fakeServer.emit("listening"));
      return fakeServer;
    });

    const { startServer } = await import("../src/server.js");
    const server = await startServer();

    expect(hoisted.connectDatabase).toHaveBeenCalledTimes(1);
    expect(hoisted.createApp).toHaveBeenCalledTimes(1);
    expect(app.listen).toHaveBeenCalledTimes(1);
    expect(app.listen).toHaveBeenCalledWith(4000);
    expect(server).toBe(fakeServer);
    expect(hoisted.logger.info).toHaveBeenCalledWith(
      { port: 4000, environment: "test" },
      "api listening",
    );
  });

  it("does not listen when database connection fails", async () => {
    const err = new Error("db down");
    hoisted.connectDatabase.mockRejectedValueOnce(err);

    const { startServer } = await import("../src/server.js");

    await expect(startServer()).rejects.toBe(err);
    expect(hoisted.createApp).not.toHaveBeenCalled();
    expect(app.listen).not.toHaveBeenCalled();
  });

  it("logs startup failure, attempts cleanup, and exits nonzero on startup failure", async () => {
    const err = new Error("db down");
    const exit = vi.fn();
    hoisted.connectDatabase.mockRejectedValueOnce(err);

    const { runServer } = await import("../src/server.js");
    await runServer({ exit });

    expect(hoisted.logger.error).toHaveBeenCalledWith({ err }, "startup failed");
    expect(hoisted.disconnectDatabase).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(app.listen).not.toHaveBeenCalled();
  });

  it("does not let cleanup failure mask original startup error", async () => {
    const startupErr = new Error("db down");
    const cleanupErr = new Error("cleanup failed");
    const exit = vi.fn();
    hoisted.connectDatabase.mockRejectedValueOnce(startupErr);
    hoisted.disconnectDatabase.mockRejectedValueOnce(cleanupErr);

    const { runServer } = await import("../src/server.js");
    await runServer({ exit });

    expect(hoisted.logger.error).toHaveBeenNthCalledWith(1, { err: startupErr }, "startup failed");
    expect(hoisted.logger.error).toHaveBeenNthCalledWith(2, { err: cleanupErr }, "shutdown cleanup failed");
    expect(exit).toHaveBeenCalledWith(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("handles asynchronous listener error through runServer cleanup and exit", async () => {
    const listenErr = new Error("bind failed");
    const exit = vi.fn();
    app.listen.mockImplementation(() => {
      queueMicrotask(() => fakeServer.emit("error", listenErr));
      return fakeServer;
    });

    const { runServer } = await import("../src/server.js");
    await runServer({ exit });

    expect(hoisted.logger.error).toHaveBeenCalledWith({ err: listenErr }, "startup failed");
    expect(hoisted.disconnectDatabase).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(app.listen).toHaveBeenCalledTimes(1);
  });

  it("handles synchronous app.listen failure through runServer cleanup and exit", async () => {
    const listenErr = new Error("listen threw");
    const exit = vi.fn();
    app.listen.mockImplementation(() => {
      throw listenErr;
    });

    const { runServer } = await import("../src/server.js");
    await runServer({ exit });

    expect(hoisted.logger.error).toHaveBeenCalledWith({ err: listenErr }, "startup failed");
    expect(hoisted.disconnectDatabase).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("returns server on successful runServer startup", async () => {
    const exit = vi.fn();
    app.listen.mockImplementation(() => {
      queueMicrotask(() => fakeServer.emit("listening"));
      return fakeServer;
    });

    const { runServer } = await import("../src/server.js");
    const server = await runServer({ exit });

    expect(server).toBe(fakeServer);
    expect(exit).not.toHaveBeenCalled();
    expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
  });

  it("registers SIGTERM and SIGINT handlers after successful listen and closes server on signal", async () => {
    const exit = vi.fn();
    app.listen.mockImplementation(() => {
      queueMicrotask(() => fakeServer.emit("listening"));
      return fakeServer;
    });

    const { startServer } = await import("../src/server.js");
    await startServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM");
    const sigint = registeredSignals.find(([event]) => event === "SIGINT");

    expect(sigterm).toBeDefined();
    expect(sigint).toBeDefined();
    expect(fakeServer.close).not.toHaveBeenCalled();

    sigterm[1]();
    expect(hoisted.logger.info).toHaveBeenCalledWith({ signal: "SIGTERM" }, "shutting down");
    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();

    fakeServer.closeCallback();
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(0);
    });

    sigint[1]();
    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(hoisted.logger.info).not.toHaveBeenCalledWith({ signal: "SIGINT" }, "shutting down");
  });

  it("does not register signal handlers when startup fails before listening", async () => {
    const err = new Error("db down");
    hoisted.connectDatabase.mockRejectedValueOnce(err);

    const { startServer } = await import("../src/server.js");
    await expect(startServer()).rejects.toBe(err);

    expect(registeredSignals).toHaveLength(0);
  });
});
