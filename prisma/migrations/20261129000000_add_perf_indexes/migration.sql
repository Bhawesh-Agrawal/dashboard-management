-- Additive performance indexes (Phase 12 - C11)
-- DO NOT run destructive operations. Indexes only.

CREATE INDEX IF NOT EXISTS "courses_semester_id_idx" ON "courses"("semester_id");
CREATE INDEX IF NOT EXISTS "assessments_course_id_idx" ON "assessments"("course_id");
CREATE INDEX IF NOT EXISTS "tasks_user_id_status_due_date_idx" ON "tasks"("user_id", "status", "due_date");
CREATE INDEX IF NOT EXISTS "events_user_id_date_time_idx" ON "events"("user_id", "date_time");
CREATE INDEX IF NOT EXISTS "routine_completions_routine_id_completed_at_idx" ON "routine_completions"("routine_id", "completed_at");
