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

  async function startListeningServer({ exit = vi.fn(), timeoutMs } = {}) {
    app.listen.mockImplementation(() => {
      queueMicrotask(() => fakeServer.emit("listening"));
      return fakeServer;
    });
    const { startServer } = await import("../src/server.js");
    await startServer({ exit, timeoutMs });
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
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
    });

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

  it("exits with code 0 only after server.close callback executes and db disconnect succeeds", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    sigterm();

    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalled();
    expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();

    fakeServer.closeCallback();

    await vi.waitFor(() => {
      expect(hoisted.disconnectDatabase).toHaveBeenCalledTimes(1);
    });
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
    });
  });

  it("does not disconnect database before server close callback", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    sigterm();

    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();
  });

  it("disconnects database after successful server close and then exits 0", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    sigterm();
    fakeServer.closeCallback();

    await vi.waitFor(() => {
      expect(hoisted.disconnectDatabase).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
    });
    expect(hoisted.disconnectDatabase).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("logs database disconnect rejection and exits with code 1", async () => {
    const exit = vi.fn();
    const err = new Error("disconnect failed");
    hoisted.disconnectDatabase.mockRejectedValueOnce(err);
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    sigterm();
    fakeServer.closeCallback();

    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(1);
    });
    expect(hoisted.logger.error).toHaveBeenCalledWith({ err, signal: "SIGTERM" }, "shutdown failed");
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalledWith(0);
  });

  it("logs synchronous database disconnect throw and exits with code 1", async () => {
    const exit = vi.fn();
    const err = new Error("disconnect threw");
    hoisted.disconnectDatabase.mockImplementationOnce(() => {
      throw err;
    });
    await startListeningServer({ exit });

    const sigint = registeredSignals.find(([event]) => event === "SIGINT")[1];
    sigint();
    fakeServer.closeCallback();

    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(1);
    });
    expect(hoisted.logger.error).toHaveBeenCalledWith({ err, signal: "SIGINT" }, "shutdown failed");
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).not.toHaveBeenCalledWith(0);
  });

  it("does not duplicate cleanup or exit when signals repeat during database cleanup", async () => {
    const exit = vi.fn();
    let resolveDisconnect;
    hoisted.disconnectDatabase.mockImplementationOnce(
      () => new Promise((resolve) => { resolveDisconnect = resolve; }),
    );
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    const sigint = registeredSignals.find(([event]) => event === "SIGINT")[1];

    sigterm();
    fakeServer.closeCallback();
    sigint();
    sigterm();

    expect(fakeServer.close).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      expect(hoisted.disconnectDatabase).toHaveBeenCalledTimes(1);
    });
    expect(exit).not.toHaveBeenCalled();

    resolveDisconnect();
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(0);
    });
    expect(exit).toHaveBeenCalledTimes(1);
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

  it("prevents database disconnect when server close callback reports error", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    sigterm();
    fakeServer.closeCallback(new Error("close failed"));

    expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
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
    expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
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

  it("prevents database disconnect when server.close throws synchronously", async () => {
    const exit = vi.fn();
    await startListeningServer({ exit });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    fakeServer.close.mockImplementation(() => {
      throw new Error("close threw");
    });

    sigterm();

    expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledWith(1);
    expect(exit).not.toHaveBeenCalledWith(0);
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

  it("uses injected disconnect on startServer shutdown and waits for it before exit(0)", async () => {
    const exit = vi.fn();
    let resolveDisconnect;
    const customDisconnect = vi.fn(() => new Promise((resolve) => { resolveDisconnect = resolve; }));
    app.listen.mockImplementation(() => {
      queueMicrotask(() => fakeServer.emit("listening"));
      return fakeServer;
    });

    const { startServer } = await import("../src/server.js");
    await startServer({ exit, disconnect: customDisconnect });

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    sigterm();
    fakeServer.closeCallback();

    await vi.waitFor(() => {
      expect(customDisconnect).toHaveBeenCalledTimes(1);
    });
    expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();

    sigterm();
    expect(customDisconnect).toHaveBeenCalledTimes(1);

    resolveDisconnect();
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
    });
    expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("uses injected disconnect during successful runServer shutdown", async () => {
    const exit = vi.fn();
    let resolveDisconnect;
    const customDisconnect = vi.fn(() => new Promise((resolve) => { resolveDisconnect = resolve; }));

    app.listen.mockImplementation(() => {
      queueMicrotask(() => fakeServer.emit("listening"));
      return fakeServer;
    });

    const { runServer } = await import("../src/server.js");
    const server = await runServer({ exit, disconnect: customDisconnect });

    expect(server).toBe(fakeServer);

    const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
    sigterm();
    fakeServer.closeCallback();

    await vi.waitFor(() => {
      expect(customDisconnect).toHaveBeenCalledTimes(1);
    });
    expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
    expect(exit).not.toHaveBeenCalled();

    sigterm();
    expect(customDisconnect).toHaveBeenCalledTimes(1);

    resolveDisconnect();
    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(0);
    });
    expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it("exits with code 1 when server.close callback is pending past timeout", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      await startListeningServer({ exit, timeoutMs: 50 });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      sigterm();

      expect(fakeServer.close).toHaveBeenCalledTimes(1);
      expect(exit).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(50);

      expect(hoisted.logger.error).toHaveBeenCalledWith(
        { signal: "SIGTERM", timeoutMs: 50 },
        "shutdown timed out",
      );
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);
      expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("exits with code 1 when database disconnect is pending past timeout", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      hoisted.disconnectDatabase.mockImplementationOnce(() => new Promise(() => {}));
      await startListeningServer({ exit, timeoutMs: 50 });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      sigterm();
      fakeServer.closeCallback();
      await vi.advanceTimersByTimeAsync(0);

      expect(hoisted.disconnectDatabase).toHaveBeenCalledTimes(1);
      expect(exit).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(50);

      expect(hoisted.logger.error).toHaveBeenCalledWith(
        { signal: "SIGTERM", timeoutMs: 50 },
        "shutdown timed out",
      );
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("successful shutdown clears timeout and does not exit again after timeout window", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      await startListeningServer({ exit, timeoutMs: 50 });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      sigterm();
      fakeServer.closeCallback();
      await vi.advanceTimersByTimeAsync(0);

      expect(exit).toHaveBeenCalledWith(0);
      expect(exit).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(100);

      expect(exit).toHaveBeenCalledTimes(1);
      expect(hoisted.logger.error).not.toHaveBeenCalledWith(
        { signal: "SIGTERM", timeoutMs: 50 },
        "shutdown timed out",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("close callback error clears timeout and does not produce timeout exit", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      const err = new Error("close failed");
      await startListeningServer({ exit, timeoutMs: 50 });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      sigterm();
      fakeServer.closeCallback(err);

      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);
      expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(100);

      expect(exit).toHaveBeenCalledTimes(1);
      expect(hoisted.logger.error).toHaveBeenCalledWith({ err, signal: "SIGTERM" }, "shutdown failed");
      expect(hoisted.logger.error).not.toHaveBeenCalledWith(
        { signal: "SIGTERM", timeoutMs: 50 },
        "shutdown timed out",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("synchronous server.close throw clears timeout and does not produce timeout exit", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      const err = new Error("close threw");
      await startListeningServer({ exit, timeoutMs: 50 });

      fakeServer.close.mockImplementation(() => {
        throw err;
      });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      sigterm();

      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);

      await vi.advanceTimersByTimeAsync(100);

      expect(exit).toHaveBeenCalledTimes(1);
      expect(hoisted.logger.error).toHaveBeenCalledWith({ err, signal: "SIGTERM" }, "shutdown failed");
      expect(hoisted.logger.error).not.toHaveBeenCalledWith(
        { signal: "SIGTERM", timeoutMs: 50 },
        "shutdown timed out",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("synchronous database disconnect throw clears timeout and does not produce timeout exit", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      const err = new Error("disconnect threw");
      hoisted.disconnectDatabase.mockImplementationOnce(() => {
        throw err;
      });
      await startListeningServer({ exit, timeoutMs: 50 });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      sigterm();
      fakeServer.closeCallback();
      await vi.advanceTimersByTimeAsync(0);

      expect(exit).toHaveBeenCalledWith(1);
      expect(exit).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(100);

      expect(exit).toHaveBeenCalledTimes(1);
      expect(hoisted.logger.error).toHaveBeenCalledWith({ err, signal: "SIGTERM" }, "shutdown failed");
      expect(hoisted.logger.error).not.toHaveBeenCalledWith(
        { signal: "SIGTERM", timeoutMs: 50 },
        "shutdown timed out",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("asynchronous database disconnect rejection clears timeout and does not produce timeout exit", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      const err = new Error("disconnect failed");
      hoisted.disconnectDatabase.mockRejectedValueOnce(err);
      await startListeningServer({ exit, timeoutMs: 50 });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      sigterm();
      fakeServer.closeCallback();
      await vi.advanceTimersByTimeAsync(0);

      expect(exit).toHaveBeenCalledWith(1);
      expect(exit).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(100);

      expect(exit).toHaveBeenCalledTimes(1);
      expect(hoisted.logger.error).toHaveBeenCalledWith({ err, signal: "SIGTERM" }, "shutdown failed");
      expect(hoisted.logger.error).not.toHaveBeenCalledWith(
        { signal: "SIGTERM", timeoutMs: 50 },
        "shutdown timed out",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("late close callback after timeout does not cause another exit", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      await startListeningServer({ exit, timeoutMs: 50 });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      sigterm();

      await vi.advanceTimersByTimeAsync(50);
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);

      fakeServer.closeCallback();
      await vi.advanceTimersByTimeAsync(0);

      expect(exit).toHaveBeenCalledTimes(1);
      expect(hoisted.disconnectDatabase).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("late disconnect resolution after timeout does not cause another exit", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      let resolveDisconnect;
      hoisted.disconnectDatabase.mockImplementationOnce(
        () => new Promise((resolve) => { resolveDisconnect = resolve; }),
      );
      await startListeningServer({ exit, timeoutMs: 50 });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      sigterm();
      fakeServer.closeCallback();

      await vi.advanceTimersByTimeAsync(0);
      expect(hoisted.disconnectDatabase).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(50);
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);

      resolveDisconnect();
      await vi.advanceTimersByTimeAsync(0);

      expect(exit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("late disconnect rejection after timeout does not cause another exit", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      let rejectDisconnect;
      hoisted.disconnectDatabase.mockImplementationOnce(
        () => new Promise((_resolve, reject) => { rejectDisconnect = reject; }),
      );
      await startListeningServer({ exit, timeoutMs: 50 });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      sigterm();
      fakeServer.closeCallback();

      await vi.waitFor(() => {
        expect(hoisted.disconnectDatabase).toHaveBeenCalledTimes(1);
      });

      await vi.advanceTimersByTimeAsync(50);
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);

      rejectDisconnect(new Error("late disconnect failure"));
      await vi.advanceTimersByTimeAsync(0);

      expect(exit).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("repeated signals do not create multiple timers or duplicate timeout exits", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      await startListeningServer({ exit, timeoutMs: 50 });

      const sigterm = registeredSignals.find(([event]) => event === "SIGTERM")[1];
      const sigint = registeredSignals.find(([event]) => event === "SIGINT")[1];

      sigterm();
      sigint();
      sigterm();

      expect(fakeServer.close).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(100);

      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);
      expect(hoisted.logger.error).toHaveBeenCalledWith(
        { signal: "SIGTERM", timeoutMs: 50 },
        "shutdown timed out",
      );
      expect(hoisted.logger.error).not.toHaveBeenCalledWith(
        expect.objectContaining({ signal: "SIGINT" }),
        "shutdown timed out",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("honors custom injected timeout value", async () => {
    vi.useFakeTimers();
    try {
      const exit = vi.fn();
      await startListeningServer({ exit, timeoutMs: 25 });

      const sigint = registeredSignals.find(([event]) => event === "SIGINT")[1];
      sigint();

      await vi.advanceTimersByTimeAsync(24);
      expect(exit).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(exit).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledWith(1);
      expect(hoisted.logger.error).toHaveBeenCalledWith(
        { signal: "SIGINT", timeoutMs: 25 },
        "shutdown timed out",
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
