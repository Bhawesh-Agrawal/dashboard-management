"use client";

import Link from "next/link";
import type {
  Assessment,
  AssessmentType,
  AttendanceMode,
  AttendanceRecord,
  AttendanceStatus,
  ClassSchedule,
  DayOfWeek,
  GradingScale,
  Note,
  Semester,
  SourceType,
  Task,
  TaskStatus,
} from "@prisma/client";
import { useCourseDetailLocal } from "@/lib/sync/read-hooks";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { ScheduleSection } from "@/features/schedule/components/schedule-grid";
import { CourseAttendanceSection } from "@/features/attendance/components/course-attendance-section";
import { AssessmentSection } from "@/features/assessments/components/assessment-table";
import { CourseTasksSection } from "@/features/courses/components/course-tasks";
import { CourseNotesSection } from "@/features/courses/components/course-notes";
import { FileManager } from "@/features/files/components/FileManager";
import { EditCourseDialog } from "@/features/courses/components/edit-course-dialog";
import { AttendanceModeToggle } from "@/features/courses/components/attendance-mode-toggle";
import { StartFocusTrigger } from "@/features/focus/components/start-focus-trigger";
import type { OccurrenceCalendarEntry } from "@/features/attendance/lib/occurrences";

export function CourseDetailClient({
  courseId,
  backHref = "/semesters",
}: {
  courseId: string;
  backHref?: string;
}) {
  const detail = useCourseDetailLocal(courseId);

  if (detail === undefined) {
    return (
      <div className="space-y-4">
        <div className="h-16 rounded-lg bg-card border border-border animate-pulse" />
        <div className="h-40 rounded-lg bg-card border border-border animate-pulse" />
      </div>
    );
  }

  if (detail === null) {
    return (
      <EmptyState
        title="Course not found"
        description="This course may not have synced locally yet."
        action={
          <Link href={backHref} className="text-sm text-primary hover:underline">
            Back to Semesters
          </Link>
        }
      />
    );
  }

  const {
    course,
    semester,
    schedules,
    attendanceRecords,
    assessments,
    tasks,
    notes,
    academicEntries,
    attendancePercent,
    attendanceMarks,
    gradingConfig,
    semesterGradingConfig,
    hasCustomGrading,
    attConfig,
    semesterAttendanceMarksConfig,
    hasCustomAttendance,
  } = detail;

  const editableCourse = {
    id: course.id,
    name: course.name,
    code: course.code,
    credits: course.credits,
    instructor: course.instructor,
    color: course.color,
    targetGrade: course.targetGrade,
    semesterId: course.semesterId,
    gradingConfig,
    semesterGradingConfig,
    hasCustomGrading,
    attendanceMarksConfig: attConfig,
    semesterAttendanceMarksConfig,
    hasCustomAttendance,
  };

  const mappedSchedules: ClassSchedule[] = schedules.map((s) => ({
    id: s.id,
    courseId: s.courseId,
    dayOfWeek: s.dayOfWeek as DayOfWeek,
    startTime: s.startTime,
    endTime: s.endTime,
    location: s.location,
    effectiveStartDate: s.effectiveStartDate ? new Date(s.effectiveStartDate) : null,
    effectiveEndDate: s.effectiveEndDate ? new Date(s.effectiveEndDate) : null,
    createdAt: new Date(),
  }));

  const mappedAttendance: AttendanceRecord[] = attendanceRecords.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    classScheduleId: null,
    date: new Date(`${r.date}T00:00:00.000Z`),
    status: r.status as AttendanceStatus,
  }));

  const mappedAssessments: Assessment[] = assessments.map((a) => ({
    id: a.id,
    courseId: a.courseId,
    componentType: a.componentType as AssessmentType,
    maxMarks: a.maxMarks,
    obtainedMarks: a.obtainedMarks,
    date: a.date ? new Date(a.date) : null,
  }));

  const mappedSemester: Semester & { academicCalendarEntries: OccurrenceCalendarEntry[] } = {
    id: semester.id,
    userId: semester.userId,
    name: semester.name,
    startDate: new Date(semester.startDate),
    endDate: new Date(semester.endDate),
    gradingScale: semester.gradingScale as GradingScale,
    isActive: semester.isActive,
    createdAt: new Date(semester.createdAt),
    updatedAt: new Date(semester.updatedAt),
    academicCalendarEntries: academicEntries.map((e) => ({
      id: e.id,
      semesterId: e.semesterId,
      kind: e.kind as OccurrenceCalendarEntry["kind"],
      title: e.title,
      startDate: e.startDate,
      endDate: e.endDate,
      cancelsClasses: e.cancelsClasses,
      followsWeekday: e.followsWeekday,
      notes: e.notes,
    })),
  };

  const mappedTasks: Task[] = tasks.map((t) => ({
    id: t.id,
    userId: t.userId,
    title: t.title,
    notes: t.notes,
    dueDate: t.dueDate ? new Date(t.dueDate) : null,
    priority: t.priority,
    status: t.status as TaskStatus,
    courseId: t.courseId,
    projectId: t.projectId,
    domainId: t.domainId,
    starred: t.starred,
    completedAt: t.completedAt ? new Date(t.completedAt) : null,
    estimatedDuration: t.estimatedDuration,
    energyRequirement: null,
    optimalTimeOfDay: null,
    sortPriority: t.sortPriority,
    profileId: t.profileId ?? null,
    shareWithPartner: t.shareWithPartner ?? false,
    scheduledStart: t.scheduledStart ?? null,
    scheduledEnd: t.scheduledEnd ?? null,
    createdAt: new Date(t.createdAt),
    updatedAt: new Date(t.updatedAt),
  }));

  const mappedNotes: Note[] = notes.map((n) => ({
    id: n.id,
    userId: n.userId,
    title: n.title,
    content: n.content,
    sourceType: (n.sourceType || "typed") as SourceType,
    sourceLink: n.sourceLink,
    tags: n.tags,
    courseId: n.courseId,
    taskId: n.taskId,
    projectId: n.projectId,
    isDocumentLibraryEntry: n.isDocumentLibraryEntry,
    folderId: n.folderId,
    documentType: (n.documentType as Note["documentType"]) ?? null,
    s3Key: n.s3Key,
    s3Url: n.s3Url,
    fileSize: n.fileSize,
    fileName: n.fileName,
    mimeType: n.mimeType,
    pageCount: n.pageCount,
    thumbnailUrl: n.thumbnailUrl,
    originalUrl: n.originalUrl,
    embedHtml: n.embedHtml,
    extractedText: n.extractedText,
    lastViewedAt: n.lastViewedAt ? new Date(n.lastViewedAt) : null,
    viewCount: n.viewCount,
    isPinned: n.isPinned,
    isFavorite: n.isFavorite,
    lastReviewedAt: n.lastReviewedAt ? new Date(n.lastReviewedAt) : null,
    reviewCount: n.reviewCount,
    kind: "note",
    meta: null,
    archivedAt: null,
    createdAt: new Date(n.createdAt),
    updatedAt: new Date(n.updatedAt),
  }));

  return (
    <div>
      <PageHeader
        title={course.name}
        subtitle={`${course.code ? course.code + " · " : ""}${course.credits} credits${
          course.instructor ? ` · ${course.instructor}` : ""
        }`}
        backHref={`/semesters/${course.semesterId}`}
        action={
          <div className="flex items-center gap-2">
            <StartFocusTrigger
              variant="button"
              buttonLabel="Study"
              targetType="course"
              targetId={course.id}
              label={course.name}
              title={`Start focus session for ${course.name}`}
            />
            <EditCourseDialog course={editableCourse} />
          </div>
        }
      />

      <div className="space-y-10">
        <ScheduleSection courseId={course.id} schedules={mappedSchedules} />
        <AttendanceModeToggle
          courseId={course.id}
          mode={(course.attendanceMode ?? "auto") as AttendanceMode}
          manualPresent={course.manualPresent}
          manualTotalClasses={course.manualTotalClasses}
        />
        <CourseAttendanceSection
          courseId={course.id}
          semester={mappedSemester}
          attendanceMode={course.attendanceMode}
          manualPresent={course.manualPresent}
          manualTotalClasses={course.manualTotalClasses}
          schedules={mappedSchedules}
          records={mappedAttendance}
        />
        <AssessmentSection
          courseId={course.id}
          assessments={mappedAssessments}
          attendanceMarks={attendanceMarks}
          attendancePercent={attendancePercent}
          attendanceMode={(course.attendanceMode ?? "auto") as AttendanceMode}
          manualPresent={course.manualPresent}
          manualTotalClasses={course.manualTotalClasses}
          gradingConfig={gradingConfig}
          courseForEdit={editableCourse}
        />
        <CourseTasksSection courseId={course.id} tasks={mappedTasks} />
        <CourseNotesSection courseId={course.id} notes={mappedNotes} />
        <FileManager courseId={course.id} courseName={course.name} />
      </div>
    </div>
  );
}
