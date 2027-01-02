
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";

import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, describe, expect, it } from "vitest";

import { auth } from "../../src/config/auth.js";
import { prisma } from "../../src/db/prisma.js";

const require = createRequire(import.meta.url);
const { PrismaClient } = require("../../src/generated/prisma/client.js");

const REQUIRED_TABLES = ["User", "Session", "Account", "Verification", "Seat", "SeatClass", "SeatReservation"];
const REQUIRED_MODELS = ["Account", "Booking", "Passenger", "Seat", "SeatClass", "SeatReservation", "Session", "Station", "Train", "TrainSchedule", "TrainStop", "User", "Verification"];

afterAll(async () => {
  await prisma.$disconnect();
});

describe("local database integration (railbondhu_shadow)", () => {
  it("initializes Prisma Client with the PrismaPg adapter and Better Auth and Seat Reservation models", () => {
    const adapter = new PrismaPg({ connectionString: "postgresql://u:p@127.0.0.1:5432/railbondhu" });
    const client = new PrismaClient({ adapter });

    expect(client._engineConfig.adapter.constructor.name).toBe("PrismaPgAdapterFactory");
    expect(Object.keys(client._runtimeDataModel.models).sort()).toEqual([...REQUIRED_MODELS].sort());
    expect(typeof client.$disconnect).toBe("function");
    expect(prisma._engineConfig.adapter.constructor.name).toBe("PrismaPgAdapterFactory");
  });

  it("connects to the local railbondhu_shadow database", async () => {
    const rows = await prisma.$queryRaw`SELECT current_database() AS database, inet_server_addr()::text AS host, inet_server_port() AS port`;

    expect(rows).toHaveLength(1);
    expect(rows[0].database).toBe("railbondhu_shadow");
    const hostPart = rows[0].host.split("/")[0];
    expect(hostPart).toBe("127.0.0.1");
    expect(rows[0].port).toBe(5432);
  });

  it("has all required Better Auth and seat reservation tables", async () => {
    const rows = await prisma.$queryRaw`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name IN ('User', 'Session', 'Account', 'Verification', 'Seat', 'SeatClass', 'SeatReservation')
    `;

    expect(rows.map((row) => row.table_name).sort()).toEqual([...REQUIRED_TABLES].sort());
  });

  it("queries all required authentication models", async () => {
    const [users, sessions, accounts, verifications] = await Promise.all([
      prisma.user.count(),
      prisma.session.count(),
      prisma.account.count(),
      prisma.verification.count(),
    ]);

    for (const count of [users, sessions, accounts, verifications]) {
      expect(typeof count).toBe("number");
    }
  });

  it("stores and reads verification records through Prisma", async () => {
    const identifier = `phase2a-verification-${randomUUID()}`;
    const expiresAt = new Date(Date.now() + 60_000);

    try {
      const created = await prisma.verification.create({
        data: { identifier, value: randomBytes(16).toString("hex"), expiresAt },
      });
      const found = await prisma.verification.findUnique({ where: { id: created.id } });

      expect(found?.identifier).toBe(identifier);
      expect(found?.expiresAt).toBeInstanceOf(Date);
    } finally {
      await prisma.verification.deleteMany({ where: { identifier } });
    }
  });

  it("agrees with Better Auth on user, account, and session storage", async () => {
    const email = `phase2a-test-${randomUUID()}@example.test`;
    const password = randomBytes(24).toString("hex");
    let userId;

    try {
      const signUp = await auth.api.signUpEmail({
        body: { name: "Phase 2A Integration Test", email, password },
      });
      userId = signUp.user.id;

      expect(signUp.user.email).toBe(email);

      const storedUser = await prisma.user.findUnique({
        where: { id: userId },
        include: { accounts: true, sessions: true },
      });

      expect(storedUser?.email).toBe(email);
      expect(storedUser?.emailVerified).toBe(false);
      expect(storedUser?.accounts).toHaveLength(1);
      expect(storedUser?.accounts[0].providerId).toBe("credential");
      expect(storedUser?.sessions.length).toBeGreaterThan(0);

      const signIn = await auth.api.signInEmail({ body: { email, password } });
      expect(signIn.user.id).toBe(userId);
    } finally {
      if (userId) {
        await prisma.user.delete({ where: { id: userId } });
      }
    }
  });
});
