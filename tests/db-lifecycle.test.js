import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const prismaClientInstance = {
    $connect: vi.fn().mockResolvedValue(undefined),
    $disconnect: vi.fn().mockResolvedValue(undefined),
  };

  const PrismaPgMock = vi.fn(function PrismaPg(config) {
    this.config = config;
  });

  const PrismaClientMock = vi.fn(function PrismaClient(options) {
    this.options = options;
    this.$connect = prismaClientInstance.$connect;
    this.$disconnect = prismaClientInstance.$disconnect;
  });

  return { prismaClientInstance, PrismaPgMock, PrismaClientMock };
});

vi.mock("@prisma/adapter-pg", () => ({
  PrismaPg: hoisted.PrismaPgMock,
}));

vi.mock("node:module", async () => {
  const actual = await vi.importActual("node:module");
  return {
    ...actual,
    createRequire: () => () => ({ PrismaClient: hoisted.PrismaClientMock }),
  };
});

describe("database lifecycle", () => {
  beforeEach(() => {
    vi.resetModules();
    hoisted.PrismaPgMock.mockClear();
    hoisted.PrismaClientMock.mockClear();
    hoisted.prismaClientInstance.$connect.mockReset().mockResolvedValue(undefined);
    hoisted.prismaClientInstance.$disconnect.mockReset().mockResolvedValue(undefined);

    process.env.NODE_ENV = "test";
    process.env.PORT = "4000";
    process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/railbondhu_test?schema=public";
    process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-at-least-32-characters-long";
    process.env.BETTER_AUTH_URL = "http://localhost:4000";
    process.env.FRONTEND_URL = "http://localhost:3000";
    process.env.PAYMENT_MODE = "sandbox";
    delete process.env.DB_POOL_MAX;
    delete process.env.DB_POOL_CONNECTION_TIMEOUT_MS;
    delete process.env.DB_POOL_IDLE_TIMEOUT_MS;
  });

  it("passes validated pool configuration to PrismaPg and exports singleton prisma", async () => {
    const db = await import("../src/db/prisma.js");

    expect(hoisted.PrismaPgMock).toHaveBeenCalledTimes(1);
    expect(hoisted.PrismaPgMock).toHaveBeenCalledWith({
      connectionString: "postgresql://user:pass@localhost:5432/railbondhu_test?schema=public",
      max: 10,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
    });

    expect(hoisted.PrismaClientMock).toHaveBeenCalledTimes(1);
    expect(hoisted.PrismaClientMock).toHaveBeenCalledWith({
      adapter: hoisted.PrismaPgMock.mock.instances[0],
    });
    expect(db.prisma).toBe(hoisted.PrismaClientMock.mock.instances[0]);
  });

  it("uses explicit validated pool env values when configured", async () => {
    process.env.DB_POOL_MAX = "7";
    process.env.DB_POOL_CONNECTION_TIMEOUT_MS = "0";
    process.env.DB_POOL_IDLE_TIMEOUT_MS = "60000";

    await import("../src/db/prisma.js");

    expect(hoisted.PrismaPgMock).toHaveBeenCalledWith({
      connectionString: "postgresql://user:pass@localhost:5432/railbondhu_test?schema=public",
      max: 7,
      connectionTimeoutMillis: 0,
      idleTimeoutMillis: 60000,
    });
  });

  it("connectDatabase calls $connect on the default prisma client", async () => {
    const db = await import("../src/db/prisma.js");

    await db.connectDatabase();

    expect(hoisted.prismaClientInstance.$connect).toHaveBeenCalledTimes(1);
    expect(hoisted.prismaClientInstance.$connect).toHaveBeenCalledWith();
  });

  it("disconnectDatabase calls $disconnect on the default prisma client", async () => {
    const db = await import("../src/db/prisma.js");

    await db.disconnectDatabase();

    expect(hoisted.prismaClientInstance.$disconnect).toHaveBeenCalledTimes(1);
    expect(hoisted.prismaClientInstance.$disconnect).toHaveBeenCalledWith();
  });

  it("propagates connect errors", async () => {
    const db = await import("../src/db/prisma.js");
    const err = new Error("connect failed");
    hoisted.prismaClientInstance.$connect.mockRejectedValueOnce(err);

    await expect(db.connectDatabase()).rejects.toBe(err);
  });

  it("propagates disconnect errors", async () => {
    const db = await import("../src/db/prisma.js");
    const err = new Error("disconnect failed");
    hoisted.prismaClientInstance.$disconnect.mockRejectedValueOnce(err);

    await expect(db.disconnectDatabase()).rejects.toBe(err);
  });

  it("supports injected clients for lifecycle helpers", async () => {
    const db = await import("../src/db/prisma.js");
    const custom = {
      $connect: vi.fn().mockResolvedValue(undefined),
      $disconnect: vi.fn().mockResolvedValue(undefined),
    };

    await db.connectDatabase(custom);
    await db.disconnectDatabase(custom);

    expect(custom.$connect).toHaveBeenCalledTimes(1);
    expect(custom.$disconnect).toHaveBeenCalledTimes(1);
    expect(hoisted.prismaClientInstance.$connect).not.toHaveBeenCalled();
    expect(hoisted.prismaClientInstance.$disconnect).not.toHaveBeenCalled();
  });
});
