import { prisma } from "@/lib/prisma";
import { getTodayInTimezone } from "@/lib/timezone";
import { currentSemesterWhere } from "@/features/semesters/lib/current";
import type { ReviewType } from "@prisma/client";
import { getNow } from "@/lib/clock";
import {
  subDays,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  startOfQuarter,
  endOfQuarter,
  format,
  differenceInCalendarDays,
} from "date-fns";
import type { ReviewDataSummary } from "./types";

type DayOfWeekEnum = "MON" | "TUE" | "WED" | "THU" | "FRI" | "SAT" | "SUN";
const JS_DAY_TO_ENUM: DayOfWeekEnum[] = [
  "SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT",
];

/**
 * Get the user's local time from a timezone string.
 * Falls back to server time if no timezone is provided.
 */
function getUserLocalTime(timezone: string | null | undefined): Date {
  if (!timezone) return getNow();

  try {
    const now = getNow();
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });

    const parts = formatter.formatToParts(now);
    const get = (type: string) =>
      parts.find((p) => p.type === type)?.value || "0";

    return new Date(
      parseInt(get("year")),
      parseInt(get("month")) - 1,
      parseInt(get("day")),
      parseInt(get("hour")),
      parseInt(get("minute")),
      parseInt(get("second"))
    );
  } catch {
    return getNow();
  }
}

export function getPeriodBounds(
  type: ReviewType,
  date: Date,
  timezone?: string
): { periodStart: Date; periodEnd: Date } {
  switch (type) {
    case "daily": {
      // Use the provided date parameter for consistency with callers.
      // Only fall back to getUserLocalTime if no date is provided.
      const ref = date || getUserLocalTime(timezone);
      const localYear = ref.getFullYear();
      const localMonth = ref.getMonth();
      const localDay = ref.getDate();

      const start = new Date(localYear, localMonth, localDay, 0, 0, 0, 0);
      const end = new Date(localYear, localMonth, localDay, 23, 59, 59, 999);
      return { periodStart: start, periodEnd: end };
    }
    case "weekly":
      return {
        periodStart: startOfWeek(date, { weekStartsOn: 1 }),
        periodEnd: endOfWeek(date, { weekStartsOn: 1 }),
      };
    case "monthly":
      return {
        periodStart: startOfMonth(date),
        periodEnd: endOfMonth(date),
      };
    case "quarterly":
      return {
        periodStart: startOfQuarter(date),
        periodEnd: endOfQuarter(date),
      };
  }
}

export async function fetchReviewData(
  userId: string,
  type: ReviewType,
  date: Date,
  timezone?: string
): Promise<ReviewDataSummary> {
  const { periodStart, periodEnd } = getPeriodBounds(type, date, timezone);

  const lookbackDays =
    type === "daily"
      ? 2
      : type === "weekly"
        ? 7
        : type === "monthly"
          ? 30
          : 90;
  const lookbackStart = subDays(periodStart, lookbackDays);
  const periodSpanMs = Math.max(24 * 60 * 60 * 1000, periodEnd.getTime() - periodStart.getTime());
  const prevPeriodStart = new Date(periodStart.getTime() - periodSpanMs);
  const prevPeriodEnd = new Date(periodStart.getTime() - 1);
  const semesterWhere = currentSemesterWhere(
    userId,
    getTodayInTimezone(timezone, date)
  );

  const [
    tasks,
    routinesWithCompletions,
    attendanceRecords,
    notes,
    assessments,
    projects,
    classSchedules,
    focusSessions,
    prevFocusSessions,
  ] = await Promise.all([
    prisma.task.findMany({
      where: {
        userId,
        OR: [
          { createdAt: { gte: lookbackStart, lte: periodEnd } },
          { dueDate: { gte: lookbackStart, lte: periodEnd } },
          { completedAt: { gte: lookbackStart, lte: periodEnd } },
        ],
      },
      select: {
        title: true,
        status: true,
        priority: true,
        dueDate: true,
        completedAt: true,
        estimatedDuration: true,
        course: { select: { name: true } },
        project: { select: { name: true } },
      },
      orderBy: [{ priority: "asc" }, { dueDate: "asc" }],
    }),

    prisma.routine.findMany({
      where: { userId },
      select: {
        name: true,
        activeDays: true,
        category: true,
        completions: {
          where: { date: { gte: lookbackStart, lte: periodEnd } },
          select: { date: true },
        },
      },
    }),

    prisma.attendanceRecord.findMany({
      where: {
        course: { semester: semesterWhere },
        date: { gte: periodStart, lte: periodEnd },
      },
      select: {
        status: true,
        date: true,
        course: { select: { name: true, code: true } },
      },
    }),

    prisma.note.findMany({
      where: {
        userId,
        createdAt: { gte: lookbackStart, lte: periodEnd },
      },
      select: { tags: true, courseId: true, createdAt: true },
    }),

    prisma.assessment.findMany({
      where: {
        course: { semester: semesterWhere },
      },
      select: {
        componentType: true,
        maxMarks: true,
        obtainedMarks: true,
        date: true,
        course: { select: { name: true, code: true } },
      },
    }),

    prisma.project.findMany({
      where: { domain: { userId } },
      select: {
        name: true,
        status: true,
        updatedAt: true,
        milestones: { select: { name: true, isDone: true } },
      },
    }),

    prisma.classSchedule.findMany({
      where: {
        course: { semester: semesterWhere },
      },
      select: {
        dayOfWeek: true,
        startTime: true,
        endTime: true,
        location: true,
        course: { select: { name: true, code: true } },
      },
      orderBy: { startTime: "asc" },
    }),

    prisma.focusSession
      .findMany({
        where: {
          userId,
          startedAt: { gte: periodStart, lte: periodEnd },
          status: { in: ["completed", "cancelled"] },
        },
        select: {
          targetType: true,
          status: true,
          title: true,
          taskId: true,
          focusRating: true,
          durationSeconds: true,
          startedAt: true,
          course: { select: { name: true } },
          task: { select: { title: true, estimatedDuration: true } },
        },
      })
      .catch(() => []),

    prisma.focusSession
      .findMany({
        where: {
          userId,
          startedAt: { gte: prevPeriodStart, lte: prevPeriodEnd },
          status: "completed",
        },
        select: { durationSeconds: true },
      })
      .catch(() => []),
  ]);

  const userLocalTime = getUserLocalTime(timezone);
  const dayEnum = JS_DAY_TO_ENUM[userLocalTime.getDay()] as any;
  const classes = type === "daily"
    ? classSchedules
        .filter((c) => c.dayOfWeek === dayEnum)
        .map((c) => ({
          courseName: c.course.name,
          courseCode: c.course.code,
          startTime: c.startTime,
          endTime: c.endTime,
          location: c.location,
        }))
    : [];

  // Focus & Deep Work aggregation
  const completedFocus = focusSessions.filter((f) => f.status === "completed");
  const cancelledFocus = focusSessions.filter((f) => f.status === "cancelled");
  const totalFocusMinutes = Math.round(
    completedFocus.reduce((acc, f) => acc + f.durationSeconds, 0) / 60
  );
  const previousPeriodMinutes = Math.round(
    prevFocusSessions.reduce((acc, f) => acc + f.durationSeconds, 0) / 60
  );
  const byTargetType: Record<string, number> = {};
  const targetTotals = new Map<
    string,
    { label: string; targetType: string; seconds: number }
  >();
  const windowSeconds: Record<string, number> = {
    morning: 0,
    afternoon: 0,
    evening: 0,
    night: 0,
  };
  const taskEstimateMap = new Map<
    string,
    { title: string; estimatedMin: number; seconds: number }
  >();
  let ratingSum = 0;
  let ratingCount = 0;

  for (const f of completedFocus) {
    byTargetType[f.targetType] =
      (byTargetType[f.targetType] ?? 0) + Math.round(f.durationSeconds / 60);
    const label = f.course?.name || f.title;
    const key = `${f.targetType}:${label}`;
    const prevT = targetTotals.get(key) ?? {
      label,
      targetType: f.targetType,
      seconds: 0,
    };
    prevT.seconds += f.durationSeconds;
    targetTotals.set(key, prevT);

    const hr = f.startedAt.getHours();
    const win =
      hr >= 5 && hr < 12
        ? "morning"
        : hr >= 12 && hr < 17
          ? "afternoon"
          : hr >= 17 && hr < 21
            ? "evening"
            : "night";
    windowSeconds[win] += f.durationSeconds;

    if (typeof f.focusRating === "number") {
      ratingSum += f.focusRating;
      ratingCount += 1;
    }

    if (f.taskId && f.task?.estimatedDuration) {
      const prevTask = taskEstimateMap.get(f.taskId) ?? {
        title: f.task.title,
        estimatedMin: f.task.estimatedDuration,
        seconds: 0,
      };
      prevTask.seconds += f.durationSeconds;
      taskEstimateMap.set(f.taskId, prevTask);
    }
  }

  const topWindowEntry = Object.entries(windowSeconds).sort(([, a], [, b]) => b - a)[0];
  const peakWindow =
    topWindowEntry && topWindowEntry[1] > 0 ? topWindowEntry[0] : null;

  return {
    tasks: tasks.map((t) => ({
      title: t.title,
      status: t.status,
      priority: t.priority,
      dueDate: t.dueDate,
      completedAt: t.completedAt,
      courseName: t.course?.name ?? null,
      projectName: t.project?.name ?? null,
    })),
    routines: routinesWithCompletions.map((r) => ({
      name: r.name,
      activeDays: r.activeDays,
      category: r.category,
      completions: r.completions.map((c) => c.date),
    })),
    attendance: attendanceRecords.map((a) => ({
      courseName: a.course.name,
      courseCode: a.course.code,
      status: a.status,
      date: a.date,
    })),
    notes: notes.map((n) => ({
      tags: n.tags,
      courseId: n.courseId,
      createdAt: n.createdAt,
    })),
    assessments: assessments.map((a) => ({
      componentType: a.componentType,
      maxMarks: a.maxMarks,
      obtainedMarks: a.obtainedMarks,
      date: a.date,
      courseName: a.course.name,
      courseCode: a.course.code,
    })),
    projects: projects.map((p) => ({
      name: p.name,
      status: p.status,
      updatedAt: p.updatedAt,
      milestones: p.milestones,
    })),
    classes,
    focus: {
      totalMinutes: totalFocusMinutes,
      previousPeriodMinutes,
      sessionsCount: focusSessions.length,
      completedCount: completedFocus.length,
      cancelledCount: cancelledFocus.length,
      avgRating:
        ratingCount > 0 ? Math.round((ratingSum / ratingCount) * 10) / 10 : null,
      byTargetType,
      topTargets: Array.from(targetTotals.values())
        .sort((a, b) => b.seconds - a.seconds)
        .slice(0, 6)
        .map((t) => ({
          label: t.label,
          targetType: t.targetType,
          minutes: Math.round(t.seconds / 60),
        })),
      peakWindow,
      estimateComparisons: Array.from(taskEstimateMap.values())
        .slice(0, 5)
        .map((t) => ({
          title: t.title,
          estimatedMin: t.estimatedMin,
          actualMin: Math.round(t.seconds / 60),
        })),
    },
    periodStart,
    periodEnd,
  };
}

export function formatReviewDataSummary(
  data: ReviewDataSummary,
  type: ReviewType
): string {
  const now = getNow();
  const lines: string[] = [];

  // ── Tasks ──
  const completedTasks = data.tasks.filter((t) => t.status === "done");
  const openTasks = data.tasks.filter((t) => t.status === "open");
  const overdueTasks = openTasks.filter(
    (t) => t.dueDate && t.dueDate < now
  );

  lines.push(`== TASKS (${type} period) ==`);
  lines.push(
    `Total: ${data.tasks.length} | Completed: ${completedTasks.length} | Open: ${openTasks.length} | Overdue: ${overdueTasks.length}`
  );
  lines.push(
    `Completion rate: ${data.tasks.length > 0 ? Math.round((completedTasks.length / data.tasks.length) * 100) : 0}%`
  );

  if (type === "daily") {
    const relevantTasks = openTasks.filter((t) => !t.dueDate || t.dueDate <= data.periodEnd);
    if (relevantTasks.length > 0) {
      lines.push(
        `Tasks to focus on: ${relevantTasks.slice(0, 10).map((t) => `"${t.title}"${t.dueDate ? ` (due ${format(t.dueDate, "MMM d")})` : ""}`).join(", ")}`
      );
    } else {
      lines.push(`No specific tasks due today.`);
    }
    
    lines.push(`\n== TODAY'S SCHEDULE ==`);
    if (data.classes.length === 0) {
      lines.push("No classes scheduled today.");
    } else {
      for (const c of data.classes) {
        lines.push(`- ${c.startTime}-${c.endTime}: ${c.courseName} (${c.courseCode || ""}) ${c.location ? `at ${c.location}` : ""}`);
      }
    }
  } else {
    const highPriorityOpen = openTasks
      .filter((t) => t.priority === 1)
      .slice(0, 5);
    if (highPriorityOpen.length > 0) {
      lines.push(
        `High priority open: ${highPriorityOpen.map((t) => `"${t.title}"${t.dueDate ? ` (due ${format(t.dueDate, "MMM d")})` : ""}`).join(", ")}`
      );
    }
  }

  // ── Routines ──
  lines.push(`\n== ROUTINES ==`);
  if (data.routines.length === 0) {
    lines.push("No routines configured");
  } else {
    for (const r of data.routines) {
      let activeDaysInPeriod = 0;
      const periodDays = differenceInCalendarDays(data.periodEnd, data.periodStart) + 1;
      for (let i = 0; i < periodDays; i++) {
        const day = new Date(data.periodStart);
        day.setDate(day.getDate() + i);
        const dayEnum = JS_DAY_TO_ENUM[day.getDay()];
        if (r.activeDays.includes(dayEnum)) {
          activeDaysInPeriod++;
        }
      }
      const rate =
        activeDaysInPeriod > 0
          ? Math.round((r.completions.length / activeDaysInPeriod) * 100)
          : 0;
      lines.push(
        `${r.name}: ${rate}% adherence (${r.completions.length}/${activeDaysInPeriod} active days)`
      );
    }
  }

  // ── Attendance ──
  if (data.attendance.length > 0) {
    lines.push(`\n== ATTENDANCE ==`);
    const byCourse: Record<string, { present: number; absent: number; name: string }> = {};
    for (const a of data.attendance) {
      const key = a.courseCode || a.courseName;
      if (!byCourse[key]) byCourse[key] = { present: 0, absent: 0, name: a.courseName };
      if (a.status === "present") byCourse[key].present++;
      if (a.status === "absent") byCourse[key].absent++;
    }
    for (const [code, d] of Object.entries(byCourse)) {
      const total = d.present + d.absent;
      const pct = total > 0 ? Math.round((d.present / total) * 100) : 0;
      lines.push(`${code}: ${pct}% (${d.present}/${total} present)`);
    }
  }


  // ── Notes ──
  lines.push(`\n== NOTES ==`);
  lines.push(`${data.notes.length} notes created`);
  if (data.notes.length > 0) {
    const tagFreq: Record<string, number> = {};
    for (const n of data.notes) {
      for (const tag of n.tags) {
        tagFreq[tag] = (tagFreq[tag] || 0) + 1;
      }
    }
    const topTags = Object.entries(tagFreq)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8);
    if (topTags.length > 0) {
      lines.push(
        `Top tags: ${topTags.map(([t, c]) => `${t}(${c})`).join(", ")}`
      );
    }
  }

  // ── Assessments ──
  const graded = data.assessments.filter((a) => a.obtainedMarks !== null);
  if (graded.length > 0) {
    lines.push(`\n== ASSESSMENTS (graded) ==`);
    for (const a of graded) {
      lines.push(
        `${a.courseCode || a.courseName} ${a.componentType}: ${a.obtainedMarks}/${a.maxMarks} (${Math.round(((a.obtainedMarks || 0) / a.maxMarks) * 100)}%)`
      );
    }
  }

  // ── Projects ──
  if (data.projects.length > 0) {
    lines.push(`\n== PROJECTS ==`);
    for (const p of data.projects) {
      const done = p.milestones.filter((m) => m.isDone).length;
      const total = p.milestones.length;
      const daysSinceUpdate = differenceInCalendarDays(now, p.updatedAt);
      lines.push(
        `${p.name} (${p.status}): ${total > 0 ? Math.round((done / total) * 100) : 0}% (${done}/${total} milestones, updated ${daysSinceUpdate}d ago)`
      );
    }
  }

  // ── Focus & Deep Work ──
  lines.push(`\n== FOCUS & DEEP WORK ==`);
  if (!data.focus || data.focus.sessionsCount === 0) {
    lines.push("No focus/pomodoro/stopwatch sessions logged in this period.");
  } else {
    const f = data.focus;
    const hours = Math.round((f.totalMinutes / 60) * 10) / 10;
    const prevHours = Math.round((f.previousPeriodMinutes / 60) * 10) / 10;
    const deltaStr =
      f.previousPeriodMinutes > 0
        ? ` (${f.totalMinutes >= f.previousPeriodMinutes ? "+" : ""}${Math.round(((f.totalMinutes - f.previousPeriodMinutes) / f.previousPeriodMinutes) * 100)}% vs prior period ${prevHours}h)`
        : "";
    lines.push(
      `Total deep work: ${hours}h (${f.totalMinutes} min)${deltaStr} | Completed: ${f.completedCount}/${f.sessionsCount} sessions (cancelled: ${f.cancelledCount})`
    );
    if (f.avgRating !== null) {
      lines.push(`Average focus quality rating: ${f.avgRating}/5`);
    }
    if (f.peakWindow) {
      lines.push(`Peak productivity window: ${f.peakWindow}`);
    }
    const categoryParts = Object.entries(f.byTargetType)
      .filter(([, mins]) => mins > 0)
      .map(([cat, mins]) => `${cat}: ${mins}m`);
    if (categoryParts.length > 0) {
      lines.push(`By category: ${categoryParts.join(", ")}`);
    }
    if (f.topTargets.length > 0) {
      lines.push(
        `Top focus targets: ${f.topTargets.map((t) => `"${t.label}" (${t.targetType}, ${t.minutes}m)`).join(", ")}`
      );
    }
    if (f.estimateComparisons.length > 0) {
      lines.push(
        `Estimate vs actual: ${f.estimateComparisons.map((e) => `"${e.title}" est ${e.estimatedMin}m vs actual ${e.actualMin}m`).join("; ")}`
      );
    }
  }

  return lines.join("\n");
}
