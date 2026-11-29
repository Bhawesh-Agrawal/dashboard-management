import TasksPageClient from "@/features/tasks/components/tasks-page-client";
import { getCurrentUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getNow } from "@/lib/clock";
import { getTodayInTimezone } from "@/lib/timezone";
import { getUserTimezone } from "@/lib/timezone-server";
import { semesterStatus } from "@/features/semesters/lib/status";

export const revalidate = 0;

export default async function TasksPage() {
  let projects: Array<{ id: string; name: string; color: string | null }> = [];
  let endedSemesterIds: string[] = [];

  try {
    const userId = await getCurrentUserId();
    const now = getNow();
    const [tz, projectRows, semesters] = await Promise.all([
      getUserTimezone(userId),
      prisma.project.findMany({
        where: { domain: { userId } },
        select: { id: true, name: true, color: true },
        orderBy: { name: "asc" },
      }),
      prisma.semester.findMany({
        where: { userId },
        select: { id: true, startDate: true, endDate: true },
      }),
    ]);

    projects = projectRows;
    const todayStr = getTodayInTimezone(tz, now);
    endedSemesterIds = semesters
      .filter((s) => semesterStatus(s, todayStr) === "ended")
      .map((s) => s.id);
  } catch {
    projects = [];
    endedSemesterIds = [];
  }

  return (
    <div>
      <TasksPageClient
        projects={projects}
        endedSemesterIds={endedSemesterIds}
      />
    </div>
  );
}
