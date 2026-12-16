import { prisma } from "@/lib/prisma";
import { cache } from "react";
import { getCurrentUserId } from "@/lib/auth";
import { ownerWhere } from "@/lib/owner-scoping";

export const getAllCourses = cache(async () => {
  const userId = await getCurrentUserId();
  return prisma.course.findMany({
    where: { semester: ownerWhere(userId) },
    orderBy: [{ semester: { startDate: "desc" } }, { name: "asc" }],
    include: {
      semester: {
        select: {
          id: true,
          name: true,
          gradingScale: true,
          gradingConfigs: {
            where: { courseId: null },
            orderBy: { minPercent: "desc" },
          },
          attendanceMarksConfigs: {
            where: { courseId: null },
            orderBy: { minPercent: "desc" },
          },
        },
      },
      gradingConfigs: { orderBy: { minPercent: "desc" } },
      attendanceMarksConfigs: { orderBy: { minPercent: "desc" } },
    },
  });
});
