import { db } from "./db";
import { syncManager } from "./sync-manager";

function toIsoString(val: Date | string): string {
  return val instanceof Date ? val.toISOString() : String(val);
}

/**
 * Triggers a non-blocking incremental delta pull after a direct Server Action
 * mutates Postgres so Phase 4 Dexie read hooks reflect the latest server state.
 */
export function syncDexieAfterServerAction(): void {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const attempt = () => {
    void syncManager.pullAll().catch(() => {});
  };
  setTimeout(attempt, 50);
}

export async function upsertLocalSemester(semester: {
  id: string;
  userId?: string | null;
  name: string;
  startDate: Date | string;
  endDate: Date | string;
  gradingScale: string;
  isActive: boolean;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}): Promise<void> {
  const now = new Date().toISOString();
  await db.semesters.put({
    id: semester.id,
    userId: semester.userId ?? null,
    name: semester.name,
    startDate: toIsoString(semester.startDate),
    endDate: toIsoString(semester.endDate),
    gradingScale: semester.gradingScale,
    isActive: semester.isActive,
    createdAt: semester.createdAt ? toIsoString(semester.createdAt) : now,
    updatedAt: semester.updatedAt ? toIsoString(semester.updatedAt) : now,
  });
}

export async function deleteLocalSemester(semesterId: string): Promise<void> {
  await db.semesters.delete(semesterId).catch(() => {});
  const courses = await db.courses
    .where("semesterId")
    .equals(semesterId)
    .toArray()
    .catch(() => []);
  const courseIds = courses.map((c) => c.id);
  if (courseIds.length > 0) {
    await db.courses.bulkDelete(courseIds).catch(() => {});
    for (const cid of courseIds) {
      await db.assessments.where("courseId").equals(cid).delete().catch(() => {});
      await db.classSchedules.where("courseId").equals(cid).delete().catch(() => {});
      await db.attendance.where("courseId").equals(cid).delete().catch(() => {});
    }
  }
}

export async function setLocalActiveSemester(semesterId: string): Promise<void> {
  const all = await db.semesters.toArray().catch(() => []);
  if (all.length === 0) return;
  const now = new Date().toISOString();
  await db.semesters.bulkPut(
    all.map((s) => ({
      ...s,
      isActive: s.id === semesterId,
      updatedAt: now,
    }))
  );
}

export async function upsertLocalCourse(course: {
  id: string;
  semesterId: string;
  name: string;
  code: string | null;
  credits: number;
  instructor: string | null;
  color: string | null;
  targetGrade?: string | null;
  attendanceMode?: string | null;
  manualPresent?: number | null;
  manualTotalClasses?: number | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}): Promise<void> {
  const now = new Date().toISOString();
  await db.courses.put({
    id: course.id,
    semesterId: course.semesterId,
    name: course.name,
    code: course.code,
    credits: course.credits,
    instructor: course.instructor,
    color: course.color,
    targetGrade: course.targetGrade ?? null,
    attendanceMode: (course.attendanceMode as "auto" | "manual") ?? "auto",
    manualPresent: course.manualPresent ?? null,
    manualTotalClasses: course.manualTotalClasses ?? null,
    createdAt: course.createdAt ? toIsoString(course.createdAt) : now,
    updatedAt: course.updatedAt ? toIsoString(course.updatedAt) : now,
    dirty: 0,
    _deleted: 0,
  });
}

export async function upsertLocalAssessment(assessment: {
  id: string;
  courseId: string;
  componentType: string;
  date: Date | string | null;
  maxMarks: number;
  obtainedMarks: number | null;
  courseName?: string | null;
  courseColor?: string | null;
}): Promise<void> {
  let courseName = assessment.courseName ?? null;
  let courseColor = assessment.courseColor ?? null;
  if (!courseName) {
    const c = await db.courses.get(assessment.courseId).catch(() => undefined);
    if (c) {
      courseName = c.name;
      courseColor = c.color;
    }
  }
  await db.assessments.put({
    id: assessment.id,
    courseId: assessment.courseId,
    componentType: assessment.componentType,
    date: assessment.date ? toIsoString(assessment.date) : null,
    maxMarks: assessment.maxMarks,
    obtainedMarks: assessment.obtainedMarks,
    courseName: courseName ?? "",
    courseColor,
    dirty: 0,
    _deleted: 0,
  });
}

export async function deleteLocalAssessment(id: string): Promise<void> {
  await db.assessments.delete(id).catch(() => {});
}

export async function upsertLocalAttendance(record: {
  id: string;
  courseId: string;
  date: Date | string;
  status: string;
}): Promise<void> {
  const dateStr =
    record.date instanceof Date
      ? record.date.toISOString().split("T")[0]
      : String(record.date).split("T")[0];
  await db.attendance.put({
    id: record.id,
    courseId: record.courseId,
    date: dateStr,
    status: record.status as "present" | "absent" | "cancelled" | "not_marked",
    dirty: 0,
    _deleted: 0,
  });
}

export async function upsertLocalProject(project: {
  id: string;
  domainId: string;
  name: string;
  description?: string | null;
  color?: string | null;
  status: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}): Promise<void> {
  const existing = await db.projects.get(project.id).catch(() => undefined);
  const now = new Date().toISOString();
  await db.projects.put({
    id: project.id,
    domainId: project.domainId,
    name: project.name,
    description: project.description ?? null,
    color: project.color ?? null,
    status: project.status,
    domainName: existing?.domainName ?? null,
    domainColor: existing?.domainColor ?? null,
    createdAt: project.createdAt ? toIsoString(project.createdAt) : existing?.createdAt ?? now,
    updatedAt: project.updatedAt ? toIsoString(project.updatedAt) : now,
  });
}

export async function deleteLocalProject(projectId: string): Promise<void> {
  await db.projects.delete(projectId).catch(() => {});
  await db.milestones.where("projectId").equals(projectId).delete().catch(() => {});
}

export async function upsertLocalMilestone(milestone: {
  id: string;
  projectId: string;
  name: string;
  weight: number;
  isDone: boolean;
  createdAt?: Date | string;
}): Promise<void> {
  await db.milestones.put({
    id: milestone.id,
    projectId: milestone.projectId,
    name: milestone.name,
    weight: milestone.weight,
    isDone: milestone.isDone,
    createdAt: milestone.createdAt ? toIsoString(milestone.createdAt) : new Date().toISOString(),
  });
}

export async function deleteLocalMilestone(id: string): Promise<void> {
  await db.milestones.delete(id).catch(() => {});
}

export async function patchLocalUserPrefs(
  patch: Partial<{
    timezone: string;
    widgetOrder: string[];
    hiddenWidgets: string[];
    accentColor: string | null;
    themeMode: string;
  }>
): Promise<void> {
  const existing = await db.userPrefs.toCollection().first().catch(() => undefined);
  if (!existing) return;
  await db.userPrefs.update(existing.id, {
    ...patch,
    updatedAt: new Date().toISOString(),
  });
}

export async function upsertLocalClassSchedules(
  slots: Array<{
    id: string;
    courseId: string;
    dayOfWeek: string;
    startTime: string;
    endTime: string;
    location: string | null;
    effectiveStartDate?: Date | string | null;
    effectiveEndDate?: Date | string | null;
    courseName?: string;
    courseCode?: string | null;
    courseColor?: string | null;
  }>
): Promise<void> {
  if (slots.length === 0) return;
  const rows = await Promise.all(
    slots.map(async (s) => {
      let courseName = s.courseName;
      let courseCode = s.courseCode ?? null;
      let courseColor = s.courseColor ?? null;
      if (!courseName) {
        const course = await db.courses.get(s.courseId).catch(() => undefined);
        if (course) {
          courseName = course.name;
          courseCode = course.code;
          courseColor = course.color;
        }
      }
      return {
        id: s.id,
        courseId: s.courseId,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        location: s.location,
        effectiveStartDate: s.effectiveStartDate ? toIsoString(s.effectiveStartDate) : null,
        effectiveEndDate: s.effectiveEndDate ? toIsoString(s.effectiveEndDate) : null,
        courseName: courseName ?? "Course",
        courseCode,
        courseColor,
        dirty: 0 as const,
        _deleted: 0 as const,
      };
    })
  );
  await db.classSchedules.bulkPut(rows).catch(() => {});
}

export async function deleteLocalClassSchedule(id: string): Promise<void> {
  await db.classSchedules.delete(id).catch(() => {});
}

export async function deleteLocalCourseSchedules(courseId: string): Promise<void> {
  await db.classSchedules.where("courseId").equals(courseId).delete().catch(() => {});
}

