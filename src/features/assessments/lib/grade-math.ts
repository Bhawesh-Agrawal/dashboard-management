import type { AttendanceMarksTier, GradingTier } from "./calculations";
import {
  DEFAULT_GRADING_CONFIG,
  FOUR_POINT_GRADING_CONFIG,
} from "@/lib/constants";

export function defaultGradingConfigForScale(
  gradingScale?: string | null
): GradingTier[] {
  const source =
    gradingScale === "four_point"
      ? FOUR_POINT_GRADING_CONFIG
      : DEFAULT_GRADING_CONFIG;
  return source.map((tier) => ({
    minPercent: tier.minPercent,
    gradePoint: tier.gradePoint,
  }));
}

export function resolveCourseAttendancePercent(
  course: {
    attendanceMode?: "auto" | "manual" | null;
    manualPresent?: number | null;
    manualTotalClasses?: number | null;
  },
  attendanceRecords: Array<{ status: string }>
): number {
  if (
    course.attendanceMode === "manual" &&
    course.manualPresent != null &&
    course.manualTotalClasses != null &&
    course.manualTotalClasses > 0
  ) {
    return (course.manualPresent / course.manualTotalClasses) * 100;
  }
  const present = attendanceRecords.filter((r) => r.status === "present").length;
  const absent = attendanceRecords.filter((r) => r.status === "absent").length;
  const total = present + absent;
  return total === 0 ? 0 : (present / total) * 100;
}

export function lookupGradePoint(
  percent: number,
  config: GradingTier[]
): number {
  const sorted = [...config].sort((a, b) => b.minPercent - a.minPercent);
  for (const tier of sorted) {
    if (percent >= tier.minPercent) {
      return tier.gradePoint;
    }
  }
  return 0;
}

export function lookupAttendanceMarks(
  percent: number,
  config: AttendanceMarksTier[]
): number {
  const sorted = [...config].sort((a, b) => b.minPercent - a.minPercent);
  for (const tier of sorted) {
    if (percent >= tier.minPercent) {
      return tier.marks;
    }
  }
  return 0;
}

export function computeCourseGradeSummary(
  assessments: Array<{
    componentType: string;
    maxMarks: number;
    obtainedMarks: number | null;
  }>,
  attendanceMarks: number,
  gradingConfig: GradingTier[]
): {
  obtained: number;
  max: number;
  percentage: number;
  gradePoint: number;
} {
  let manualObtained = 0;
  let manualMax = 0;
  let hasAttendanceRow = false;

  for (const a of assessments) {
    if (a.componentType === "attendance") {
      hasAttendanceRow = true;
      continue;
    }
    if (a.obtainedMarks !== null) {
      manualObtained += a.obtainedMarks;
    }
    manualMax += a.maxMarks;
  }

  const obtained = manualObtained + (hasAttendanceRow ? attendanceMarks : 0);
  const max = manualMax + (hasAttendanceRow ? 5 : 0);
  const percentage = max === 0 ? 0 : (obtained / max) * 100;
  const gradePoint = lookupGradePoint(percentage, gradingConfig);

  return { obtained, max, percentage, gradePoint };
}
