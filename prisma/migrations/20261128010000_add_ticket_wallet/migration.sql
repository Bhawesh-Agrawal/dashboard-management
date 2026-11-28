-- CreateEnum
CREATE TYPE "TripKind" AS ENUM ('flight', 'train', 'bus', 'other');

-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('active', 'cancelled');

-- CreateEnum
CREATE TYPE "TripFileStatus" AS ENUM ('pending', 'attached');

-- AlterTable: additive ticket wallet settings
ALTER TABLE "user_dashboard_preferences"
ADD COLUMN "ticket_ai_consent_at" TIMESTAMP(3),
ADD COLUMN "ticket_ai_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "airport_buffer_minutes" INTEGER NOT NULL DEFAULT 150,
ADD COLUMN "travel_to_airport_minutes" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN "checkin_reminder_hours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN "travel_notifications" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "ignore_quiet_hours_for_travel" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "trips" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" "TripKind" NOT NULL DEFAULT 'flight',
    "title" TEXT NOT NULL,
    "booking_ref" TEXT,
    "passengers" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "status" "TripStatus" NOT NULL DEFAULT 'active',
    "client_request_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_segments" (
    "id" TEXT NOT NULL,
    "trip_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "carrier" TEXT NOT NULL DEFAULT '',
    "number" TEXT NOT NULL DEFAULT '',
    "origin_code" TEXT NOT NULL DEFAULT '',
    "origin_name" TEXT NOT NULL DEFAULT '',
    "origin_city" TEXT NOT NULL DEFAULT '',
    "dest_code" TEXT NOT NULL DEFAULT '',
    "dest_name" TEXT NOT NULL DEFAULT '',
    "dest_city" TEXT NOT NULL DEFAULT '',
    "depart_at" TIMESTAMP(3) NOT NULL,
    "arrive_at" TIMESTAMP(3) NOT NULL,
    "depart_tz" TEXT NOT NULL,
    "arrive_tz" TEXT NOT NULL,
    "terminal_dep" TEXT,
    "gate_dep" TEXT,
    "terminal_arr" TEXT,
    "seat" TEXT,
    "cabin" TEXT,
    "baggage" TEXT,
    "calendar_event_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_files" (
    "id" TEXT NOT NULL,
    "trip_id" TEXT,
    "user_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "bytes" BYTEA NOT NULL,
    "status" "TripFileStatus" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trips_user_id_client_request_id_key" ON "trips"("user_id", "client_request_id");

-- CreateIndex
CREATE INDEX "trips_user_id_status_idx" ON "trips"("user_id", "status");

-- CreateIndex
CREATE INDEX "trip_segments_user_id_depart_at_idx" ON "trip_segments"("user_id", "depart_at");

-- CreateIndex
CREATE INDEX "trip_segments_trip_id_idx" ON "trip_segments"("trip_id");

-- CreateIndex
CREATE INDEX "trip_files_trip_id_idx" ON "trip_files"("trip_id");

-- CreateIndex
CREATE INDEX "trip_files_user_id_status_created_at_idx" ON "trip_files"("user_id", "status", "created_at");

-- AddForeignKey
ALTER TABLE "trip_segments" ADD CONSTRAINT "trip_segments_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_files" ADD CONSTRAINT "trip_files_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;
