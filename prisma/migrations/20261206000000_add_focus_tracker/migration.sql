-- CreateEnum
CREATE TYPE "FocusMode" AS ENUM ('pomodoro', 'stopwatch');

-- CreateEnum
CREATE TYPE "FocusTargetType" AS ENUM ('course', 'assessment', 'task', 'dsa', 'project', 'general');

-- CreateEnum
CREATE TYPE "FocusSessionStatus" AS ENUM ('active', 'paused', 'completed', 'cancelled');

-- CreateTable
CREATE TABLE "focus_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "mode" "FocusMode" NOT NULL,
    "target_type" "FocusTargetType" NOT NULL,
    "status" "FocusSessionStatus" NOT NULL DEFAULT 'active',
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "focus_rating" INTEGER,
    "course_id" TEXT,
    "task_id" TEXT,
    "assessment_id" TEXT,
    "project_id" TEXT,
    "dsa_topic_id" TEXT,
    "dsa_problem_id" TEXT,
    "planned_minutes" INTEGER,
    "pomodoro_work_min" INTEGER,
    "pomodoro_break_min" INTEGER,
    "completed_cycles" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paused_at" TIMESTAMP(3),
    "paused_seconds" INTEGER NOT NULL DEFAULT 0,
    "ended_at" TIMESTAMP(3),
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "local_date" DATE NOT NULL,
    "client_request_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "focus_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "focus_settings" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "default_mode" "FocusMode" NOT NULL DEFAULT 'pomodoro',
    "pomodoro_work_min" INTEGER NOT NULL DEFAULT 25,
    "short_break_min" INTEGER NOT NULL DEFAULT 5,
    "long_break_min" INTEGER NOT NULL DEFAULT 15,
    "cycles_before_long_break" INTEGER NOT NULL DEFAULT 4,
    "daily_goal_minutes" INTEGER NOT NULL DEFAULT 120,
    "auto_start_breaks" BOOLEAN NOT NULL DEFAULT false,
    "sound_enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "focus_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "focus_sessions_user_id_client_request_id_key" ON "focus_sessions"("user_id", "client_request_id");

-- CreateIndex
CREATE INDEX "focus_sessions_user_id_local_date_idx" ON "focus_sessions"("user_id", "local_date");

-- CreateIndex
CREATE INDEX "focus_sessions_user_id_started_at_idx" ON "focus_sessions"("user_id", "started_at");

-- CreateIndex
CREATE INDEX "focus_sessions_user_id_target_type_started_at_idx" ON "focus_sessions"("user_id", "target_type", "started_at");

-- CreateIndex
CREATE INDEX "focus_sessions_user_id_status_idx" ON "focus_sessions"("user_id", "status");

-- CreateIndex
CREATE INDEX "focus_sessions_task_id_idx" ON "focus_sessions"("task_id");

-- CreateIndex
CREATE INDEX "focus_sessions_course_id_idx" ON "focus_sessions"("course_id");

-- CreateIndex
CREATE UNIQUE INDEX "focus_settings_user_id_key" ON "focus_settings"("user_id");

-- AddForeignKey
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_dsa_topic_id_fkey" FOREIGN KEY ("dsa_topic_id") REFERENCES "dsa_topics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "focus_sessions" ADD CONSTRAINT "focus_sessions_dsa_problem_id_fkey" FOREIGN KEY ("dsa_problem_id") REFERENCES "dsa_problems"("id") ON DELETE SET NULL ON UPDATE CASCADE;
