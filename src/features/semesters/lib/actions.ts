"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getCurrentUserId, UnauthorizedError } from "@/lib/auth";
import { ownerWhere } from "@/lib/owner-scoping";
import { invalidateGradingConfigCache } from "@/features/assessments/lib/calculations";

export async function createSemester(data: {
  name: string;
  startDate: string;
  endDate: string;
  gradingScale?: "ten_point" | "four_point";
}) {
  const userId = await getCurrentUserId();
  const semester = await prisma.semester.create({
    data: {
      name: data.name,
      startDate: new Date(data.startDate),
      endDate: new Date(data.endDate),
      gradingScale: data.gradingScale || "ten_point",
      userId,
    },
  });

  revalidatePath("/semesters");
  return semester;
}

export async function updateSemester(
  id: string,
  data: {
    name?: string;
    startDate?: string;
    endDate?: string;
    gradingScale?: "ten_point" | "four_point";
  }
) {
  const userId = await getCurrentUserId();
  const existing = await prisma.semester.findFirst({
    where: { id, ...ownerWhere(userId) },
  });
  if (!existing) {
    throw new UnauthorizedError("Semester not found or unauthorized");
  }

  const semester = await prisma.semester.update({
    where: { id },
    data: {
      ...data,
      startDate: data.startDate ? new Date(data.startDate) : undefined,
      endDate: data.endDate ? new Date(data.endDate) : undefined,
    },
  });

  if (data.gradingScale && data.gradingScale !== existing.gradingScale) {
    const courses = await prisma.course.findMany({
      where: { semesterId: id },
      select: { id: true },
    });
    const courseIds = courses.map((c) => c.id);
    invalidateGradingConfigCache(courseIds);
    for (const cid of courseIds) {
      revalidatePath(`/courses/${cid}`);
    }
  }

  revalidatePath("/semesters");
  revalidatePath(`/semesters/${id}`);
  revalidatePath("/today");
  return semester;
}

export async function deleteSemester(id: string) {
  const userId = await getCurrentUserId();
  const existing = await prisma.semester.findFirst({
    where: { id, ...ownerWhere(userId) },
  });
  if (!existing) {
    throw new UnauthorizedError("Semester not found or unauthorized");
  }

  await prisma.semester.delete({ where: { id } });
  revalidatePath("/semesters");
}

export async function setActiveSemester(id: string) {
  const userId = await getCurrentUserId();
  const existing = await prisma.semester.findFirst({
    where: { id, ...ownerWhere(userId) },
  });
  if (!existing) {
    throw new UnauthorizedError("Semester not found or unauthorized");
  }

  // Deactivate all user's semesters, then activate the selected one
  await prisma.$transaction([
    prisma.semester.updateMany({
      where: { ...ownerWhere(userId) },
      data: { isActive: false },
    }),
    prisma.semester.update({ where: { id }, data: { isActive: true } }),
  ]);

  revalidatePath("/semesters");
  revalidatePath("/today");
}
