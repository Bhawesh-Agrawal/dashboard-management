"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Calendar, Clock, Star } from "lucide-react";
import { toast } from "sonner";
import { useSemesterDetailLocal, useUserPrefsLocal } from "@/lib/sync/read-hooks";
import { semesterStatus } from "@/features/semesters/lib/status";
import { getTodayInTimezone } from "@/lib/timezone";
import { setActiveSemester } from "@/features/semesters/lib/actions";
import { setLocalActiveSemester } from "@/lib/sync/local-mutations";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { CreateCourseDialog } from "@/features/courses/components/course-form";
import { EditSemesterDialog } from "@/features/semesters/components/edit-semester-dialog";
import { FileManager } from "@/features/files/components/FileManager";

export function SemesterDetailClient({
  semesterId,
  backHref = "/semesters",
}: {
  semesterId: string;
  backHref?: string;
}) {
  const detail = useSemesterDetailLocal(semesterId);
  const userPrefs = useUserPrefsLocal();
  const [pendingActive, startTransition] = useTransition();
  const [isMarkedActive, setIsMarkedActive] = useState<boolean | null>(null);

  const todayDateOnly = useMemo(() => {
    const tz =
      userPrefs?.timezone ||
      (typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : "UTC");
    return getTodayInTimezone(tz, new Date());
  }, [userPrefs?.timezone]);

  if (detail === undefined) {
    return (
      <div className="space-y-4">
        <div className="h-16 rounded-lg bg-card border border-border animate-pulse" />
        <div className="h-32 rounded-lg bg-card border border-border animate-pulse" />
      </div>
    );
  }

  if (detail === null) {
    return (
      <EmptyState
        title="Semester not found"
        description="This semester may not have synced locally yet."
        action={
          <Link href="/semesters" className="text-sm text-primary hover:underline">
            Back to Semesters
          </Link>
        }
      />
    );
  }

  const { semester, courses, sgpa, totalCredits, gradingConfigs, attendanceMarksConfigs } =
    detail;
  const lifecycle = semesterStatus(semester, todayDateOnly);
  const effectiveActive = isMarkedActive ?? semester.isActive;

  return (
    <div>
      <PageHeader
        title={semester.name}
        subtitle={`${new Date(semester.startDate).toLocaleDateString()} – ${new Date(
          semester.endDate
        ).toLocaleDateString()} · ${lifecycle}`}
        backHref={backHref}
        action={
          <div className="flex items-center gap-2 flex-wrap">
            {!effectiveActive && (
              <button
                type="button"
                disabled={pendingActive}
                onClick={() =>
                  startTransition(async () => {
                    try {
                      await setActiveSemester(semester.id);
                      await setLocalActiveSemester(semester.id);
                      setIsMarkedActive(true);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "Could not set active semester");
                    }
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent transition-colors disabled:opacity-50"
              >
                <Star className="h-3.5 w-3.5" />
                Set Active
              </button>
            )}
            <Link
              href={`/semesters/${semester.id}/timetable`}
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              <Clock className="h-3.5 w-3.5" />
              Timetable
            </Link>
            <Link
              href={`/semesters/${semester.id}/calendar`}
              prefetch={false}
              className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              <Calendar className="h-3.5 w-3.5" />
              Calendar
            </Link>
            <EditSemesterDialog
              semester={{
                id: semester.id,
                name: semester.name,
                startDate: new Date(semester.startDate),
                endDate: new Date(semester.endDate),
                gradingScale: semester.gradingScale,
                gradingConfigs: gradingConfigs.map((g) => ({
                  minPercent: g.minPercent,
                  gradePoint: g.gradePoint,
                })),
                attendanceMarksConfigs: attendanceMarksConfigs.map((a) => ({
                  minPercent: a.minPercent,
                  marks: a.marks,
                })),
              }}
            />
            <CreateCourseDialog semesterId={semester.id} />
          </div>
        }
      />

      {/* Summary metrics */}
      <div className="grid grid-cols-3 gap-4 mb-8">
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="section-label">Courses</p>
          <p className="text-2xl font-serif mt-1">{courses.length}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="section-label">Total Credits</p>
          <p className="text-2xl font-serif mt-1">{totalCredits}</p>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <p className="section-label">SGPA</p>
          <p className="text-2xl font-serif mt-1">{sgpa ?? "—"}</p>
        </div>
      </div>

      {/* Course cards */}
      {courses.length === 0 ? (
        <EmptyState
          title="No courses in this semester"
          description="Add a course to track attendance, marks, tasks, and notes."
          action={<CreateCourseDialog semesterId={semester.id} />}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 mb-10">
          {courses.map((course) => (
            <Link
              key={course.id}
              href={`/courses/${course.id}`}
              prefetch={false}
              className="rounded-lg border border-border bg-card p-5 transition-colors hover:border-foreground/20 block"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {course.color && (
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: course.color }}
                      />
                    )}
                    <h3 className="font-medium truncate">{course.name}</h3>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {course.code ? `${course.code} · ` : ""}
                    {course.credits} credits
                    {course.instructor ? ` · ${course.instructor}` : ""}
                  </p>
                </div>
                {course.gradePoint !== null && (
                  <span className="text-lg font-serif shrink-0">{course.gradePoint}</span>
                )}
              </div>
              <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
                <span>Attendance {course.attendancePercent.toFixed(0)}%</span>
                <span>{course.taskCount} tasks</span>
                <span>{course.noteCount} notes</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <FileManager semesterId={semester.id} semesterName={semester.name} />
    </div>
  );
}
