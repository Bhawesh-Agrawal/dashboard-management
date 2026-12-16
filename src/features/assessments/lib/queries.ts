import { prisma } from "@/lib/prisma";
import {
  computeAttendanceMarks,
  getGradingConfig,
  getAttendanceMarksConfig,
} from "./calculations";
import {
  computeCourseGradeSummary,
  defaultGradingConfigForScale,
  resolveCourseAttendancePercent,
} from "./grade-math";
import { DEFAULT_ATTENDANCE_MARKS_CONFIG } from "@/lib/constants";
import type { Assessment, AttendanceRecord } from "@prisma/client";

export type CourseGradeInput = {
  id: string;
  credits: number;
  semesterId: string;
  attendanceMode?: "auto" | "manual" | null;
  manualPresent?: number | null;
  manualTotalClasses?: number | null;
};

/**
 * Compute grade point for a single course, including auto-computed
 * attendance marks. Used by course detail and single-course callers.
 */
export async function computeCourseGrade(
  course: CourseGradeInput,
  prefetched?: {
    assessments: Assessment[];
    attendanceRecords: AttendanceRecord[];
  }
): Promise<{ credits: number; gradePoint: number | null }> {
  const [assessments, gradingConfigs, attendanceRecords, attConfigs] =
    await Promise.all([
      prefetched?.assessments || prisma.assessment.findMany({ where: { courseId: course.id } }),
      getGradingConfig(course.id, course.semesterId),
      prefetched?.attendanceRecords || prisma.attendanceRecord.findMany({ where: { courseId: course.id } }),
      getAttendanceMarksConfig(course.id, course.semesterId),
    ]);

  // Backfill: if no attendance assessment row exists, create one.
  const hasAttendanceRow = assessments.some((a) => a.componentType === "attendance");
  if (!hasAttendanceRow) {
    const existing = await prisma.assessment.findFirst({
      where: { courseId: course.id, componentType: "attendance" },
    });
    if (!existing) {
      await prisma.assessment.create({
        data: {
          courseId: course.id,
          componentType: "attendance",
          maxMarks: 5,
          obtainedMarks: null,
        },
      });
    }
  }

  const attPercent = resolveCourseAttendancePercent(course, attendanceRecords);
  const attMarks = computeAttendanceMarks(
    attPercent,
    attConfigs.map((c) => ({ minPercent: c.minPercent, marks: c.marks }))
  );

  const normalizedAssessments = hasAttendanceRow
    ? assessments
    : [...assessments, { componentType: "attendance", maxMarks: 5, obtainedMarks: null }];

  const summary = computeCourseGradeSummary(
    normalizedAssessments,
    attMarks,
    gradingConfigs
  );

  return { credits: course.credits, gradePoint: summary.gradePoint ?? null };
}

/**
 * Batch-compute grades for many courses across one or more semesters in at most
 * 5 parallel queries total (assessments, attendanceRecords, gradingConfigs,
 * attendanceMarksConfigs, semester gradingScales) — eliminating N+1 queries.
 */
export async function computeCoursesGradesBatch(
  courses: CourseGradeInput[],
  prefetched?: {
    assessments?: Assessment[];
    attendanceRecords?: AttendanceRecord[];
  }
): Promise<Map<string, { credits: number; gradePoint: number | null }>> {
  const results = new Map<string, { credits: number; gradePoint: number | null }>();
  if (courses.length === 0) return results;

  const courseIds = Array.from(new Set(courses.map((c) => c.id)));
  const semesterIds = Array.from(new Set(courses.map((c) => c.semesterId)));

  const [assessments, attendanceRecords, gradingRows, attConfigRows, semesters] =
    await Promise.all([
      prefetched?.assessments
        ? Promise.resolve(prefetched.assessments)
        : prisma.assessment.findMany({
            where: { courseId: { in: courseIds } },
            select: {
              id: true,
              courseId: true,
              componentType: true,
              maxMarks: true,
              obtainedMarks: true,
            },
          }),
      prefetched?.attendanceRecords
        ? Promise.resolve(prefetched.attendanceRecords)
        : prisma.attendanceRecord.findMany({
            where: { courseId: { in: courseIds } },
            select: { courseId: true, status: true },
          }),
      prisma.gradingConfig.findMany({
        where: {
          OR: [
            { courseId: { in: courseIds } },
            { semesterId: { in: semesterIds }, courseId: null },
          ],
        },
        orderBy: { minPercent: "desc" },
        select: { courseId: true, semesterId: true, minPercent: true, gradePoint: true },
      }),
      prisma.attendanceMarksConfig.findMany({
        where: {
          OR: [
            { courseId: { in: courseIds } },
            { semesterId: { in: semesterIds }, courseId: null },
          ],
        },
        orderBy: { minPercent: "desc" },
        select: { courseId: true, semesterId: true, minPercent: true, marks: true },
      }),
      prisma.semester.findMany({
        where: { id: { in: semesterIds } },
        select: { id: true, gradingScale: true },
      }),
    ]);

  const assessmentsByCourse = new Map<
    string,
    Array<{ componentType: string; maxMarks: number; obtainedMarks: number | null }>
  >();
  for (const a of assessments) {
    const list = assessmentsByCourse.get(a.courseId) ?? [];
    list.push(a);
    assessmentsByCourse.set(a.courseId, list);
  }

  const attendanceByCourse = new Map<string, Array<{ status: string }>>();
  for (const r of attendanceRecords) {
    const list = attendanceByCourse.get(r.courseId) ?? [];
    list.push(r);
    attendanceByCourse.set(r.courseId, list);
  }

  const courseGradingMap = new Map<string, Array<{ minPercent: number; gradePoint: number }>>();
  const semGradingMap = new Map<string, Array<{ minPercent: number; gradePoint: number }>>();
  for (const row of gradingRows) {
    if (row.courseId) {
      const list = courseGradingMap.get(row.courseId) ?? [];
      list.push({ minPercent: row.minPercent, gradePoint: row.gradePoint });
      courseGradingMap.set(row.courseId, list);
    } else if (row.semesterId) {
      const list = semGradingMap.get(row.semesterId) ?? [];
      list.push({ minPercent: row.minPercent, gradePoint: row.gradePoint });
      semGradingMap.set(row.semesterId, list);
    }
  }

  const courseAttConfigMap = new Map<string, Array<{ minPercent: number; marks: number }>>();
  const semAttConfigMap = new Map<string, Array<{ minPercent: number; marks: number }>>();
  for (const row of attConfigRows) {
    if (row.courseId) {
      const list = courseAttConfigMap.get(row.courseId) ?? [];
      list.push({ minPercent: row.minPercent, marks: row.marks });
      courseAttConfigMap.set(row.courseId, list);
    } else if (row.semesterId) {
      const list = semAttConfigMap.get(row.semesterId) ?? [];
      list.push({ minPercent: row.minPercent, marks: row.marks });
      semAttConfigMap.set(row.semesterId, list);
    }
  }

  const semesterScaleMap = new Map(semesters.map((s) => [s.id, s.gradingScale]));
  const defaultAttConfig = DEFAULT_ATTENDANCE_MARKS_CONFIG.map((t) => ({
    minPercent: t.minPercent,
    marks: t.marks,
  }));

  for (const course of courses) {
    const courseAssessments = assessmentsByCourse.get(course.id) ?? [];
    const hasAttendanceRow = courseAssessments.some((a) => a.componentType === "attendance");
    const normalizedAssessments = hasAttendanceRow
      ? courseAssessments
      : [...courseAssessments, { componentType: "attendance", maxMarks: 5, obtainedMarks: null }];

    const courseAttRecords = attendanceByCourse.get(course.id) ?? [];
    const attPercent = resolveCourseAttendancePercent(course, courseAttRecords);
    const attConfig =
      courseAttConfigMap.get(course.id) ??
      semAttConfigMap.get(course.semesterId) ??
      defaultAttConfig;
    const attMarks = computeAttendanceMarks(attPercent, attConfig);

    const gradingConfig =
      courseGradingMap.get(course.id) ??
      semGradingMap.get(course.semesterId) ??
      defaultGradingConfigForScale(semesterScaleMap.get(course.semesterId));

    const summary = computeCourseGradeSummary(normalizedAssessments, attMarks, gradingConfig);
    results.set(course.id, {
      credits: course.credits,
      gradePoint: summary.gradePoint ?? null,
    });
  }

  return results;
}
