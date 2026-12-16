import { prisma } from "@/lib/prisma";
import { cache } from "react";
import { getCurrentUserId } from "@/lib/auth";
import { ownerWhere } from "@/lib/owner-scoping";

export const getRoutines = cache(async () => {
  const userId = await getCurrentUserId();
  return prisma.routine.findMany({
    where: ownerWhere(userId),
    orderBy: [{ timeOfDay: "asc" }, { name: "asc" }],
  });
});
