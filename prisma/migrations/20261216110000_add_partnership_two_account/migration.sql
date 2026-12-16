-- CreateEnum
CREATE TYPE "PartnershipStatus" AS ENUM ('pending', 'active', 'ended');

-- CreateTable: partnerships
CREATE TABLE "partnerships" (
    "id" TEXT NOT NULL,
    "requester_user_id" TEXT NOT NULL,
    "partner_user_id" TEXT,
    "invite_code" TEXT NOT NULL,
    "status" "PartnershipStatus" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partnerships_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "partnerships_invite_code_key" ON "partnerships"("invite_code");
CREATE INDEX "partnerships_requester_user_id_status_idx" ON "partnerships"("requester_user_id", "status");
CREATE INDEX "partnerships_partner_user_id_status_idx" ON "partnerships"("partner_user_id", "status");
