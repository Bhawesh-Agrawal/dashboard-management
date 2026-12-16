import { prisma } from "@/lib/prisma";
import { cache } from "react";
import { getCurrentUserId } from "@/lib/auth";
import { ownerWhere } from "@/lib/owner-scoping";

/**
 * Get all projects grouped by domain, with milestone/task counts.
 */
export const getProjectsByDomain = cache(async (domainId: string) => {
  const userId = await getCurrentUserId();
  return prisma.project.findMany({
    where: { domainId, domain: ownerWhere(userId) },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { milestones: true, tasks: true } },
      milestones: { select: { isDone: true, weight: true } },
    },
  });
});

/**
 * Get all projects across all domains (for the projects list page).
 */
export const getAllProjects = cache(async () => {
  const userId = await getCurrentUserId();
  return prisma.project.findMany({
    where: { domain: ownerWhere(userId) },
    orderBy: { createdAt: "desc" },
    include: {
      domain: { select: { id: true, name: true, color: true } },
      _count: { select: { milestones: true, tasks: true } },
      milestones: { select: { isDone: true, weight: true } },
    },
  });
});

/**
 * Get a single project by ID with full detail.
 */
export const getProjectById = cache(async (id: string) => {
  const userId = await getCurrentUserId();
  return prisma.project.findFirst({
    where: { id, domain: ownerWhere(userId) },
    include: {
      domain: true,
      milestones: { orderBy: { createdAt: "asc" } },
      tasks: {
        orderBy: [{ priority: "asc" }, { dueDate: "asc" }],
        include: {
          course: { select: { id: true, name: true, color: true } },
          project: { select: { id: true, name: true, color: true } },
        },
      },
    },
  });
});

/**
 * Lightweight project list for the Link-to picker.
 */
export const getAllProjectsForPicker = cache(async () => {
  const userId = await getCurrentUserId();
  return prisma.project.findMany({
    where: { domain: ownerWhere(userId) },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      color: true,
      domain: { select: { name: true } },
    },
  });
});
