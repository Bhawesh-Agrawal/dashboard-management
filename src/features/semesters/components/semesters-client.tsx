"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useSemestersWithGpaLocal, useUserPrefsLocal } from "@/lib/sync/read-hooks";
import { semesterStatus, type SemesterLifecycleStatus } from "@/features/semesters/lib/status";
import { getTodayInTimezone } from "@/lib/timezone";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { CreateSemesterDialog } from "@/features/semesters/components/semester-form";

function getStatusBadge(status: SemesterLifecycleStatus) {
  switch (status) {
    case "active":
      return { label: "Active", className: "bg-primary/10 text-primary" };
    case "upcoming":
      return { label: "Upcoming", className: "bg-secondary text-secondary-foreground" };
    case "ended":
      return { label: "Ended", className: "bg-muted text-muted-foreground" };
  }
}

export function SemestersClient() {
  const { semesters, cgpa, isLoaded } = useSemestersWithGpaLocal();
  const userPrefs = useUserPrefsLocal();

  const todayDateOnly = useMemo(() => {
    const tz =
      userPrefs?.timezone ||
      (typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone
        : "UTC");
    return getTodayInTimezone(tz, new Date());
  }, [userPrefs?.timezone]);

  return (
    <div>
      <PageHeader
        title="Semesters"
        subtitle="Manage your academic semesters and courses"
        action={<CreateSemesterDialog />}
      />

      {cgpa !== null && (
        <div className="mb-8 rounded-lg border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <div>
              <p className="section-label">Cumulative GPA</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Across {semesters.length} semester{semesters.length !== 1 ? "s" : ""}
              </p>
            </div>
            <div className="text-right">
              <span className="text-3xl font-serif">{cgpa}</span>
            </div>
          </div>
        </div>
      )}

      {!isLoaded ? (
        <div className="space-y-4">
          <div className="h-28 rounded-lg border border-border bg-card animate-pulse" />
          <div className="h-28 rounded-lg border border-border bg-card animate-pulse" />
        </div>
      ) : semesters.length === 0 ? (
        <EmptyState
          title="No semesters yet"
          description="Create your first semester to start tracking courses, attendance, and grades."
          action={<CreateSemesterDialog />}
        />
      ) : (
        <div className="space-y-4">
          {semesters.map((sem) => {
            const totalCredits = sem.courses.reduce((sum, c) => sum + c.credits, 0);
            const lifecycle = semesterStatus(sem, todayDateOnly);
            const badge = getStatusBadge(lifecycle);

            return (
              <div
                key={sem.id}
                className="rounded-lg border border-border bg-card p-5 transition-colors hover:border-foreground/20"
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <Link
                        href={`/semesters/${sem.id}`}
                        prefetch={false}
                        className="text-lg font-medium hover:underline"
                      >
                        {sem.name}
                      </Link>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[0.65rem] font-medium uppercase tracking-wider ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      {sem.isActive && (
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground">
                          Default
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {new Date(sem.startDate).toLocaleDateString("en-US", {
                        month: "short",
                        year: "numeric",
                      })}{" "}
                      –{" "}
                      {new Date(sem.endDate).toLocaleDateString("en-US", {
                        month: "short",
                        year: "numeric",
                      })}
                      {" · "}
                      {sem.courses.length} course{sem.courses.length !== 1 ? "s" : ""} · {totalCredits} credits
                    </p>
                  </div>

                  {sem.sgpa !== null && (
                    <div className="text-right shrink-0">
                      <p className="section-label">SGPA</p>
                      <p className="text-xl font-serif">{sem.sgpa}</p>
                    </div>
                  )}
                </div>

                {sem.courses.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    {sem.courses.map((course) => (
                      <Link
                        key={course.id}
                        href={`/courses/${course.id}`}
                        prefetch={false}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs hover:bg-accent transition-colors"
                      >
                        {course.color && (
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: course.color }}
                          />
                        )}
                        <span>{course.name}</span>
                        {course.code && (
                          <span className="text-muted-foreground">({course.code})</span>
                        )}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
