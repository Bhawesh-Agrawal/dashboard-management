import { prisma } from "@/lib/prisma";
import { DEFAULT_ATTENDANCE_MARKS_CONFIG } from "@/lib/constants";
import { memCache, TTL } from "@/lib/mem-cache";
import { defaultGradingConfigForScale } from "./grade-math";

export type GradingTier = { minPercent: number; gradePoint: number };
export type AttendanceMarksTier = { minPercent: number; marks: number };

export { defaultGradingConfigForScale };

export function invalidateGradingConfigCache(courseIds: string[]): void {
  for (const id of courseIds) {
    memCache.invalidate(`gradingConfig:${id}`);
  }
}

export function invalidateAttendanceMarksConfigCache(courseIds: string[]): void {
  for (const id of courseIds) {
    memCache.invalidate(`attMarksConfig:${id}`);
  }
}


/**
 * Compute attendance percentage for a course.
 * Formula: present / (present + absent) × 100
 * Cancelled classes are fully excluded from the denominator.
 */
export function computeAttendancePercent(present: number, absent: number): number {
  const total = present + absent;
  if (total === 0) return 0;
  return (present / total) * 100;
}

/**
 * Look up attendance marks (out of 5) from the config table.
 * Uses the course-specific config if available, otherwise falls back to semester defaults,
 * then to the built-in default table.
 */
export function computeAttendanceMarks(
  percent: number,
  config: { minPercent: number; marks: number }[]
): number {
  // Sort descending by minPercent so we find the highest matching tier
  const sorted = [...config].sort((a, b) => b.minPercent - a.minPercent);
  for (const tier of sorted) {
    if (percent >= tier.minPercent) {
      return tier.marks;
    }
  }
  return 0;
}

/**
 * Look up grade point from marks percentage using the grading config.
 * Uses course-specific config if available, otherwise semester defaults, then built-in defaults.
 */
export function computeGradePoint(
  percent: number,
  config: { minPercent: number; gradePoint: number }[]
): number {
  // Sort descending by minPercent
  const sorted = [...config].sort((a, b) => b.minPercent - a.minPercent);
  for (const tier of sorted) {
    if (percent >= tier.minPercent) {
      return tier.gradePoint;
    }
  }
  return 0;
}

/**
 * Compute SGPA for a semester.
 * Formula: Σ(credit × gradePoint) / Σ(credits)
 * Returns null if no courses have grades yet.
 */
export function computeSGPA(
  courses: { credits: number; gradePoint: number | null }[]
): number | null {
  const graded = courses.filter((c) => c.gradePoint !== null);
  if (graded.length === 0) return null;

  const totalWeighted = graded.reduce(
    (sum, c) => sum + c.credits * c.gradePoint!,
    0
  );
  const totalCredits = graded.reduce((sum, c) => sum + c.credits, 0);

  if (totalCredits === 0) return null;
  return Math.round((totalWeighted / totalCredits) * 100) / 100;
}

/**
 * Compute CGPA across all semesters.
 * Formula: Σ(SGPA × semesterCredits) / Σ(semesterCredits)
 * Returns null if no semesters have SGPA computed.
 */
export function computeCGPA(
  semesters: { sgpa: number | null; totalCredits: number }[]
): number | null {
  const withSGPA = semesters.filter((s) => s.sgpa !== null && s.totalCredits > 0);
  if (withSGPA.length === 0) return null;

  const totalWeighted = withSGPA.reduce(
    (sum, s) => sum + s.sgpa! * s.totalCredits,
    0
  );
  const totalCredits = withSGPA.reduce((sum, s) => sum + s.totalCredits, 0);

  if (totalCredits === 0) return null;
  return Math.round((totalWeighted / totalCredits) * 100) / 100;
}

/**
 * Get effective grading config for a course:
 * 1. Course-specific override (`courseId`)
 * 2. Semester default (`semesterId`, `courseId: null`)
 * 3. Built-in default for the semester's grading scale (without writing rows on read)
 *
 * Cached in memory for 10 minutes and invalidated on grading mutations.
 */
export async function getGradingConfig(courseId: string, semesterId: string) {
  return memCache.get(`gradingConfig:${courseId}`, TTL.CONFIG, async () => {
    const sel = { select: { minPercent: true, gradePoint: true } } as const;

    // 1. Course-specific override
    let rows = await prisma.gradingConfig.findMany({
      where: { courseId },
      orderBy: { minPercent: "desc" },
      ...sel,
    });

    if (rows.length > 0) return rows;

    // 2. Semester default
    rows = await prisma.gradingConfig.findMany({
      where: { semesterId, courseId: null },
      orderBy: { minPercent: "desc" },
      ...sel,
    });

    if (rows.length > 0) return rows;

    // 3. Built-in default based on semester scale
    const semester = await prisma.semester.findUnique({
      where: { id: semesterId },
      select: { gradingScale: true },
    });

    return defaultGradingConfigForScale(semester?.gradingScale);
  });
}

/**
 * Get effective attendance marks config for a course:
 * 1. Course-specific override (`courseId`)
 * 2. Semester default (`semesterId`, `courseId: null`)
 * 3. Built-in default table (without writing rows on read)
 *
 * Cached in memory for 10 minutes and invalidated on attendance-config mutations.
 */
export async function getAttendanceMarksConfig(courseId: string, semesterId: string) {
  return memCache.get(`attMarksConfig:${courseId}`, TTL.CONFIG, async () => {
    const sel = { select: { minPercent: true, marks: true } } as const;

    let rows = await prisma.attendanceMarksConfig.findMany({
      where: { courseId },
      orderBy: { minPercent: "desc" },
      ...sel,
    });

    if (rows.length > 0) return rows;

    rows = await prisma.attendanceMarksConfig.findMany({
      where: { semesterId, courseId: null },
      orderBy: { minPercent: "desc" },
      ...sel,
    });

    if (rows.length > 0) return rows;

    return DEFAULT_ATTENDANCE_MARKS_CONFIG.map((tier) => ({
      minPercent: tier.minPercent,
      marks: tier.marks,
    }));
  });
}
