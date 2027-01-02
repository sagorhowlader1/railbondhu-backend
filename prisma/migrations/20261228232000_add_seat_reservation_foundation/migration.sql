-- Phase 2D seat reservation foundation (segment-based holds/reservations).
-- NOTE: btree_gist is required for the exclusion constraint below.
-- Precheck (local dev): PostgreSQL 19.0, btree_gist available (default 1.9), not installed.
-- Current local role was superuser with CREATE privilege, but actual CREATE EXTENSION execution
-- was NOT performed. Shadow DB readiness is unknown (no shadowDatabaseUrl configured).
-- Verify extension permission/readiness in every environment (including shadow DB) before apply.

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('HELD', 'CONFIRMED', 'CANCELLED', 'EXPIRED');

-- CreateTable
CREATE TABLE "SeatClass" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeatClass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Seat" (
    "id" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "seatClassId" TEXT NOT NULL,
    "seatNumber" TEXT NOT NULL,
    "coachNumber" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Seat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeatReservation" (
    "id" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "seatId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "serviceDate" DATE NOT NULL,
    "fromStopOrder" INTEGER NOT NULL,
    "toStopOrder" INTEGER NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'HELD',
    "holdExpiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeatReservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SeatClass_code_key" ON "SeatClass"("code");

-- CreateIndex
CREATE INDEX "Seat_scheduleId_seatClassId_isActive_idx" ON "Seat"("scheduleId", "seatClassId", "isActive");

-- CreateIndex
CREATE INDEX "Seat_seatClassId_idx" ON "Seat"("seatClassId");

-- CreateIndex
CREATE UNIQUE INDEX "Seat_scheduleId_seatNumber_key" ON "Seat"("scheduleId", "seatNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Seat_scheduleId_id_key" ON "Seat"("scheduleId", "id");

-- CreateIndex
CREATE INDEX "SeatReservation_scheduleId_serviceDate_status_idx" ON "SeatReservation"("scheduleId", "serviceDate", "status");

-- CreateIndex
CREATE INDEX "SeatReservation_userId_createdAt_idx" ON "SeatReservation"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "SeatReservation_status_holdExpiresAt_idx" ON "SeatReservation"("status", "holdExpiresAt");

-- AddForeignKey
ALTER TABLE "Seat" ADD CONSTRAINT "Seat_scheduleId_fkey" FOREIGN KEY ("scheduleId") REFERENCES "TrainSchedule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Seat" ADD CONSTRAINT "Seat_seatClassId_fkey" FOREIGN KEY ("seatClassId") REFERENCES "SeatClass"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatReservation" ADD CONSTRAINT "SeatReservation_scheduleId_seatId_fkey" FOREIGN KEY ("scheduleId", "seatId") REFERENCES "Seat"("scheduleId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeatReservation" ADD CONSTRAINT "SeatReservation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey (custom: enforce from-stop belongs to same schedule)
ALTER TABLE "SeatReservation" ADD CONSTRAINT "SeatReservation_scheduleId_fromStopOrder_fkey" FOREIGN KEY ("scheduleId", "fromStopOrder") REFERENCES "TrainStop"("scheduleId", "stopOrder") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey (custom: enforce to-stop belongs to same schedule)
ALTER TABLE "SeatReservation" ADD CONSTRAINT "SeatReservation_scheduleId_toStopOrder_fkey" FOREIGN KEY ("scheduleId", "toStopOrder") REFERENCES "TrainStop"("scheduleId", "stopOrder") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddCheck (segment bounds; half-open range [fromStopOrder, toStopOrder))
ALTER TABLE "SeatReservation" ADD CONSTRAINT "SeatReservation_stop_order_range_chk" CHECK ("fromStopOrder" >= 0 AND "toStopOrder" > "fromStopOrder");

-- AddCheck (HELD requires holdExpiresAt; EXPIRED/CANCELLED may retain original holdExpiresAt for audit; CONFIRMED should have holdExpiresAt set to NULL by application logic)
ALTER TABLE "SeatReservation"
ADD CONSTRAINT "SeatReservation_hold_expiry_chk"
CHECK (
    "status" <> 'HELD'
    OR "holdExpiresAt" IS NOT NULL
);

-- Exclusion constraint (approved): prevent overlapping active segment reservations
-- for the same seat, schedule, and service date. Active statuses: HELD, CONFIRMED.
-- Uses half-open range [fromStopOrder, toStopOrder) so adjacent segments do not conflict.
-- No now()/CURRENT_TIMESTAMP in predicate.
ALTER TABLE "SeatReservation" ADD CONSTRAINT "SeatReservation_no_overlap_active" EXCLUDE USING gist (
    "scheduleId" WITH =,
    "serviceDate" WITH =,
    "seatId" WITH =,
    int4range("fromStopOrder", "toStopOrder", '[)') WITH &&
) WHERE ("status" IN ('HELD', 'CONFIRMED'));
