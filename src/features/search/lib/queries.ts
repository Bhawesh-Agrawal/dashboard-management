import { prisma } from "@/lib/prisma";
import { cache } from "react";
import { getCurrentUserId } from "@/lib/auth";
import { ownerWhere } from "@/lib/owner-scoping";

export type SearchResult = {
  id: string;
  type: "note" | "task" | "course" | "project";
  title: string;
  snippet: string;
  courseId?: string;
  courseName?: string;
  courseColor?: string;
  url: string;
};

/**
 * Global search across Notes, Tasks, Courses, and Projects.
 * Pure DB query — no AI dependency, works even if OpenRouter is down.
 */
export const globalSearch = cache(
  async (query: string): Promise<SearchResult[]> => {
    if (!query.trim()) return [];

    const searchTerm = query.trim();
    const results: SearchResult[] = [];
    const userId = await getCurrentUserId();

    const [notes, tasks, courses, projects] = await Promise.all([
      prisma.note.findMany({
        where: {
          AND: [
            ownerWhere(userId),
            { content: { contains: searchTerm, mode: "insensitive" } },
          ],
        },
        take: 10,
        select: {
          id: true,
          content: true,
          courseId: true,
          course: { select: { id: true, name: true, color: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.task.findMany({
        where: {
          AND: [
            { OR: [{ userId }, { userId: null }] },
            {
              OR: [
                { title: { contains: searchTerm, mode: "insensitive" } },
                { notes: { contains: searchTerm, mode: "insensitive" } },
              ],
            },
          ],
        },
        take: 10,
        select: {
          id: true,
          title: true,
          notes: true,
          courseId: true,
          course: { select: { id: true, name: true, color: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.course.findMany({
        where: {
          AND: [
            { semester: ownerWhere(userId) },
            {
              OR: [
                { name: { contains: searchTerm, mode: "insensitive" } },
                { code: { contains: searchTerm, mode: "insensitive" } },
              ],
            },
          ],
        },
        take: 10,
        select: {
          id: true,
          name: true,
          code: true,
          instructor: true,
          color: true,
        },
        orderBy: { name: "asc" },
      }),
      prisma.project.findMany({
        where: {
          AND: [
            { domain: ownerWhere(userId) },
            {
              OR: [
                { name: { contains: searchTerm, mode: "insensitive" } },
                { description: { contains: searchTerm, mode: "insensitive" } },
              ],
            },
          ],
        },
        take: 10,
        select: {
          id: true,
          name: true,
          description: true,
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    for (const note of notes) {
      results.push({
        id: note.id,
        type: "note",
        title: note.content.slice(0, 50) + (note.content.length > 50 ? "..." : ""),
        snippet: note.content.slice(0, 120),
        courseId: note.courseId ?? undefined,
        courseName: note.course?.name,
        courseColor: note.course?.color ?? undefined,
        url: `/notes/${note.id}`,
      });
    }

    for (const task of tasks) {
      results.push({
        id: task.id,
        type: "task",
        title: task.title,
        snippet: task.notes || task.title,
        courseId: task.courseId ?? undefined,
        courseName: task.course?.name,
        courseColor: task.course?.color ?? undefined,
        url: `/tasks`,
      });
    }

    for (const course of courses) {
      results.push({
        id: course.id,
        type: "course",
        title: course.name + (course.code ? ` (${course.code})` : ""),
        snippet: course.instructor || course.name,
        courseColor: course.color ?? undefined,
        url: `/courses/${course.id}`,
      });
    }

    for (const project of projects) {
      results.push({
        id: project.id,
        type: "project",
        title: project.name,
        snippet: project.description || project.name,
        url: `/projects/${project.id}`,
      });
    }

    return results;
  }
);
