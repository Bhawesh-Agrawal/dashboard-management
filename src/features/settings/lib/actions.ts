"use server";

import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getCurrentUserId, UnauthorizedError } from "@/lib/auth";
import { ownerWhere } from "@/lib/owner-scoping";
import { setUserTimezone } from "@/lib/timezone-server";
import {
  invalidateAttendanceMarksConfigCache,
  invalidateGradingConfigCache,
} from "@/features/assessments/lib/calculations";

const GradingTierSchema = z.object({
  minPercent: z.number().min(0).max(100),
  gradePoint: z.number().int().min(0).max(10),
});

const AttendanceTierSchema = z.object({
  minPercent: z.number().min(0).max(100),
  marks: z.number().int().min(0).max(5),
});

const GradingConfigArraySchema = z.array(GradingTierSchema).min(1).max(20);
const AttendanceConfigArraySchema = z.array(AttendanceTierSchema).min(1).max(20);

function normalizeGradingConfig(
  config: { minPercent: number; gradePoint: number }[]
) {
  const parsed = GradingConfigArraySchema.parse(config);
  return [...parsed].sort((a, b) => b.minPercent - a.minPercent);
}

function normalizeAttendanceConfig(
  config: { minPercent: number; marks: number }[]
) {
  const parsed = AttendanceConfigArraySchema.parse(config);
  return [...parsed].sort((a, b) => b.minPercent - a.minPercent);
}

function revalidateAcademicPaths(semesterId: string, courseIds: string[]) {
  revalidatePath("/settings");
  revalidatePath("/semesters");
  revalidatePath(`/semesters/${semesterId}`);
  revalidatePath("/today");
  for (const id of courseIds) {
    revalidatePath(`/courses/${id}`);
  }
}

export async function updateGradingConfig(
  courseId: string,
  config: { minPercent: number; gradePoint: number }[]
) {
  const userId = await getCurrentUserId();
  const course = await prisma.course.findFirst({
    where: { id: courseId, semester: ownerWhere(userId) },
    select: { id: true, semesterId: true },
  });
  if (!course) {
    throw new UnauthorizedError("Course not found or unauthorized");
  }

  const normalized = normalizeGradingConfig(config);

  await prisma.$transaction([
    prisma.gradingConfig.deleteMany({ where: { courseId } }),
    prisma.gradingConfig.createMany({
      data: normalized.map((c) => ({
        courseId,
        minPercent: c.minPercent,
        gradePoint: c.gradePoint,
      })),
    }),
  ]);

  invalidateGradingConfigCache([courseId]);
  revalidateAcademicPaths(course.semesterId, [courseId]);
}

export async function resetGradingToDefaults(courseId: string) {
  const userId = await getCurrentUserId();
  const course = await prisma.course.findFirst({
    where: { id: courseId, semester: ownerWhere(userId) },
    select: { id: true, semesterId: true },
  });
  if (!course) {
    throw new UnauthorizedError("Course not found or unauthorized");
  }

  // Delete course-specific override so the course inherits its semester default
  // (or built-in default if the semester has no custom grading table).
  await prisma.gradingConfig.deleteMany({ where: { courseId } });

  invalidateGradingConfigCache([courseId]);
  revalidateAcademicPaths(course.semesterId, [courseId]);
}

export async function updateSemesterGradingConfig(
  semesterId: string,
  config: { minPercent: number; gradePoint: number }[],
  options: { clearCourseOverrides?: boolean } = { clearCourseOverrides: true }
) {
  const userId = await getCurrentUserId();
  const semester = await prisma.semester.findFirst({
    where: { id: semesterId, ...ownerWhere(userId) },
    select: { id: true, courses: { select: { id: true } } },
  });
  if (!semester) {
    throw new UnauthorizedError("Semester not found or unauthorized");
  }

  const normalized = normalizeGradingConfig(config);
  const courseIds = semester.courses.map((c) => c.id);
  const clearCourseOverrides = options.clearCourseOverrides ?? true;

  await prisma.$transaction([
    prisma.gradingConfig.deleteMany({ where: { semesterId, courseId: null } }),
    ...(clearCourseOverrides && courseIds.length > 0
      ? [prisma.gradingConfig.deleteMany({ where: { courseId: { in: courseIds } } })]
      : []),
    prisma.gradingConfig.createMany({
      data: normalized.map((c) => ({
        semesterId,
        courseId: null,
        minPercent: c.minPercent,
        gradePoint: c.gradePoint,
      })),
    }),
  ]);

  invalidateGradingConfigCache(courseIds);
  revalidateAcademicPaths(semesterId, courseIds);
}

export async function resetSemesterGradingConfig(semesterId: string) {
  const userId = await getCurrentUserId();
  const semester = await prisma.semester.findFirst({
    where: { id: semesterId, ...ownerWhere(userId) },
    select: { id: true, courses: { select: { id: true } } },
  });
  if (!semester) {
    throw new UnauthorizedError("Semester not found or unauthorized");
  }

  const courseIds = semester.courses.map((c) => c.id);

  await prisma.$transaction([
    prisma.gradingConfig.deleteMany({ where: { semesterId, courseId: null } }),
    ...(courseIds.length > 0
      ? [prisma.gradingConfig.deleteMany({ where: { courseId: { in: courseIds } } })]
      : []),
  ]);

  invalidateGradingConfigCache(courseIds);
  revalidateAcademicPaths(semesterId, courseIds);
}

export async function updateAttendanceMarksConfig(
  courseId: string,
  config: { minPercent: number; marks: number }[]
) {
  const userId = await getCurrentUserId();
  const course = await prisma.course.findFirst({
    where: { id: courseId, semester: ownerWhere(userId) },
    select: { id: true, semesterId: true },
  });
  if (!course) {
    throw new UnauthorizedError("Course not found or unauthorized");
  }

  const normalized = normalizeAttendanceConfig(config);

  await prisma.$transaction([
    prisma.attendanceMarksConfig.deleteMany({ where: { courseId } }),
    prisma.attendanceMarksConfig.createMany({
      data: normalized.map((c) => ({
        courseId,
        minPercent: c.minPercent,
        marks: c.marks,
      })),
    }),
  ]);

  invalidateAttendanceMarksConfigCache([courseId]);
  revalidateAcademicPaths(course.semesterId, [courseId]);
}

export async function resetAttendanceToDefaults(courseId: string) {
  const userId = await getCurrentUserId();
  const course = await prisma.course.findFirst({
    where: { id: courseId, semester: ownerWhere(userId) },
    select: { id: true, semesterId: true },
  });
  if (!course) {
    throw new UnauthorizedError("Course not found or unauthorized");
  }

  await prisma.attendanceMarksConfig.deleteMany({ where: { courseId } });

  invalidateAttendanceMarksConfigCache([courseId]);
  revalidateAcademicPaths(course.semesterId, [courseId]);
}

export async function updateSemesterAttendanceMarksConfig(
  semesterId: string,
  config: { minPercent: number; marks: number }[],
  options: { clearCourseOverrides?: boolean } = { clearCourseOverrides: true }
) {
  const userId = await getCurrentUserId();
  const semester = await prisma.semester.findFirst({
    where: { id: semesterId, ...ownerWhere(userId) },
    select: { id: true, courses: { select: { id: true } } },
  });
  if (!semester) {
    throw new UnauthorizedError("Semester not found or unauthorized");
  }

  const normalized = normalizeAttendanceConfig(config);
  const courseIds = semester.courses.map((c) => c.id);
  const clearCourseOverrides = options.clearCourseOverrides ?? true;

  await prisma.$transaction([
    prisma.attendanceMarksConfig.deleteMany({
      where: { semesterId, courseId: null },
    }),
    ...(clearCourseOverrides && courseIds.length > 0
      ? [
          prisma.attendanceMarksConfig.deleteMany({
            where: { courseId: { in: courseIds } },
          }),
        ]
      : []),
    prisma.attendanceMarksConfig.createMany({
      data: normalized.map((c) => ({
        semesterId,
        courseId: null,
        minPercent: c.minPercent,
        marks: c.marks,
      })),
    }),
  ]);

  invalidateAttendanceMarksConfigCache(courseIds);
  revalidateAcademicPaths(semesterId, courseIds);
}

export async function resetSemesterAttendanceMarksConfig(semesterId: string) {
  const userId = await getCurrentUserId();
  const semester = await prisma.semester.findFirst({
    where: { id: semesterId, ...ownerWhere(userId) },
    select: { id: true, courses: { select: { id: true } } },
  });
  if (!semester) {
    throw new UnauthorizedError("Semester not found or unauthorized");
  }

  const courseIds = semester.courses.map((c) => c.id);

  await prisma.$transaction([
    prisma.attendanceMarksConfig.deleteMany({
      where: { semesterId, courseId: null },
    }),
    ...(courseIds.length > 0
      ? [
          prisma.attendanceMarksConfig.deleteMany({
            where: { courseId: { in: courseIds } },
          }),
        ]
      : []),
  ]);

  invalidateAttendanceMarksConfigCache(courseIds);
  revalidateAcademicPaths(semesterId, courseIds);
}

export async function updateUserTimezoneAction(timezone: string) {
  const userId = await getCurrentUserId();
  await setUserTimezone(timezone, userId);
  revalidatePath("/settings");
  revalidatePath("/today");
  revalidatePath("/courses");
  return { success: true };
}
