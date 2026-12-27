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

describe("server shutdown lifecycle", () => {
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

  async function startListeningServer({ exit = vi.fn() } = {}) {
    app.listen.mockImplementation(() => {
      queueMicrotask(() => fakeServer.emit("listening"));
      return fakeServer;
    });
    const { startServer } = await import("../src/server.js");
    await startServer({ exit });
    return { exit };
  }

  it("SIGTERM initiates shutdown", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM");
    expect(sigterm).toBeDefined();

    sigterm[1]();

    expect(hoisted.logger.info).toHaveBeenCalledWith({ signal: "SIGTERM" }, "shutting down");
    expect(fakeServer.close).toHaveBeenCalledTimes(1);
  });

  it("SIGINT initiates shutdown", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigint = registeredSignals.find(([event]) => event === "SIGINT");
    expect(sigint).toBeDefined();

    sigint[1]();

    expect(hoisted.logger.info).toHaveBeenCalledWith({ signal: "SIGINT" }, "shutting down");
    expect(fakeServer.close).toHaveBeenCalledTimes(1);
  });

  it("uses the same shutdown lifecycle for SIGTERM and SIGINT", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    const sigint = registeredSignals.find(([event]) => event === "SIGINT")[1];

    sigterm();
    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    expect(hoisted.logger.info).toHaveBeenCalledTimes(2); // api listening + shutting down

    fakeServer.closeCallback();

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);

    sigint();
    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    expect(hoisted.logger.info).toHaveBeenCalledTimes(2);
  });

  it("does not call server.close more than once for repeated signals", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];

    sigterm();
    sigterm();
    sigterm();

    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    expect(hoisted.logger.info).toHaveBeenCalledWith({ signal: "SIGTERM" }, "shutting down");
    expect(hoisted.logger.info).toHaveBeenCalledTimes(2);
  });

  it("exits with code 0 only after server.close callback executes", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    sigterm();

    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();

    fakeServer.closeCallback();

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("logs close callback error and exits with code 1", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    const err = new Error("Server is not running.");

    sigterm();
    fakeServer.closeCallback(err);

    expect(hoisted.logger.error).toHaveBeenCalledWith({ err, signal: "SIGTERM" }, "shutdown failed");
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(exit).not.toHaveBeenCalledWith(0);
  });

  it("never calls exit(0) after a failed close callback", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigint = registeredSignals.find(([event]) => event === "SIGINT")[1];
    sigint();
    fakeServer.closeCallback(new Error("close failed"));

    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(exit).not.toHaveBeenCalledWith(0);
  });

  it("does not trigger another close or exit after a failed close when signals repeat", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    const sigint = registeredSignals.find(([event]) => event === "SIGINT")[1];
    const err = new Error("close failed");

    sigterm();
    fakeServer.closeCallback(err);
    sigint();
    sigterm();

    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(exit).not.toHaveBeenCalledWith(0);
  });

  it("logs synchronous server.close throw and keeps shutdown idempotent", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    const sigint = registeredSignals.find(([event]) => event === "SIGINT")[1];
    const err = new Error("close threw");

    fakeServer.close.mockImplementation(() => {
      throw err;
    });

    sigterm();

    expect(hoisted.logger.error).toHaveBeenCalledWith({ err, signal: "SIGTERM" }, "shutdown failed");
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith(1);
    expect(exit).not.toHaveBeenCalledWith(0);

    sigint();

    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("registers signal handlers only after successful HTTP listening", async () => {
    const order = [];
    processOnSpy.mockImplementation((event, handler) => {
      order.push(`process.on:${event}`);
      registeredSignals.push([event, handler]);
      return process;
    });
    hoisted.connectDatabase.mockImplementation(async () => {
      order.push("connect");
    });
    hoisted.createApp.mockImplementation(() => {
      order.push("createApp");
      return app;
    });
    app.listen.mockImplementation(() => {
      order.push("listen");
      queueMicrotask(() => {
        order.push("listening");
        fakeServer.emit("listening");
      });
      return fakeServer;
    });

    const { startServer } = await import("../src/server.js");
    await startServer({ exit: vi.fn() });

    expect(order).toEqual(["connect", "createApp", "listen", "listening", "process.on:SIGTERM", "process.on:SIGINT"]);
  });

  it("does not register signal handlers when startup fails before listening", async () => {
    const err = new Error("db down");
    hoisted.connectDatabase.mockRejectedValueOnce(err);

    const { startServer } = await import("../src/server.js");
    await expect(startServer({ exit: vi.fn() })).rejects.toBe(err);

    expect(registeredSignals).toHaveLength(0);
  });
});
