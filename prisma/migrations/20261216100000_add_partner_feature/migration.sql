-- CreateEnum
CREATE TYPE "ProfileSlot" AS ENUM ('primary', 'partner');

-- CreateEnum
CREATE TYPE "ProfileAppMode" AS ENUM ('full', 'partner_lite');

-- CreateEnum
CREATE TYPE "RoutineKind" AS ENUM ('daily_task', 'habit');

-- CreateEnum
CREATE TYPE "PartnerReactionTarget" AS ENUM ('task', 'routine_completion', 'focus_session');

-- AlterTable: tasks (additive)
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "profile_id" TEXT;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "share_with_partner" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduled_start" TEXT;
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "scheduled_end" TEXT;

-- AlterTable: routines (additive)
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "profile_id" TEXT;
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "kind" "RoutineKind" NOT NULL DEFAULT 'daily_task';
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "icon" TEXT;
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "color" TEXT;
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "target_value" INTEGER;
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "unit" TEXT;
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "share_with_partner" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable: routine_completions (additive)
ALTER TABLE "routine_completions" ADD COLUMN IF NOT EXISTS "value" INTEGER NOT NULL DEFAULT 1;

-- AlterTable: focus_sessions (additive)
ALTER TABLE "focus_sessions" ADD COLUMN IF NOT EXISTS "profile_id" TEXT;
ALTER TABLE "focus_sessions" ADD COLUMN IF NOT EXISTS "share_with_partner" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable: person_profiles
CREATE TABLE "person_profiles" (
    "id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "slot" "ProfileSlot" NOT NULL,
    "app_mode" "ProfileAppMode" NOT NULL DEFAULT 'full',
    "display_name" TEXT NOT NULL,
    "username" TEXT,
    "avatar_url" TEXT,
    "avatar_key" TEXT,
    "bio" TEXT,
    "accent_color" TEXT,
    "identity_color" TEXT,
    "theme_mode" TEXT NOT NULL DEFAULT 'light',
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "daily_todo_goal" INTEGER NOT NULL DEFAULT 5,
    "daily_habit_goal" INTEGER NOT NULL DEFAULT 3,
    "daily_focus_goal_min" INTEGER NOT NULL DEFAULT 120,
    "pomodoro_work_min" INTEGER NOT NULL DEFAULT 25,
    "short_break_min" INTEGER NOT NULL DEFAULT 5,
    "long_break_min" INTEGER NOT NULL DEFAULT 15,
    "sound_enabled" BOOLEAN NOT NULL DEFAULT true,
    "auto_start_breaks" BOOLEAN NOT NULL DEFAULT false,
    "share_todos" BOOLEAN NOT NULL DEFAULT true,
    "share_routines" BOOLEAN NOT NULL DEFAULT true,
    "share_habits" BOOLEAN NOT NULL DEFAULT true,
    "share_live_focus" BOOLEAN NOT NULL DEFAULT true,
    "pair_code_hash" TEXT,
    "pair_code_expires_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "person_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable: partner_reactions
CREATE TABLE "partner_reactions" (
    "id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "from_profile_id" TEXT NOT NULL,
    "to_profile_id" TEXT NOT NULL,
    "target_type" "PartnerReactionTarget" NOT NULL,
    "target_id" TEXT NOT NULL,
    "emoji" TEXT NOT NULL DEFAULT '👏',
    "message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "partner_reactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tasks_user_id_profile_id_status_idx" ON "tasks"("user_id", "profile_id", "status");
CREATE INDEX "routines_user_id_profile_id_kind_idx" ON "routines"("user_id", "profile_id", "kind");
CREATE INDEX "focus_sessions_user_id_profile_id_local_date_idx" ON "focus_sessions"("user_id", "profile_id", "local_date");
CREATE UNIQUE INDEX "person_profiles_owner_user_id_slot_key" ON "person_profiles"("owner_user_id", "slot");
CREATE INDEX "person_profiles_owner_user_id_idx" ON "person_profiles"("owner_user_id");
CREATE INDEX "partner_reactions_owner_user_id_to_profile_id_created_at_idx" ON "partner_reactions"("owner_user_id", "to_profile_id", "created_at");
CREATE INDEX "partner_reactions_target_type_target_id_idx" ON "partner_reactions"("target_type", "target_id");
