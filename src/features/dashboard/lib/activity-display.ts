import { formatLocalDateKey } from "@/lib/timezone";

export interface ActivityDayBreakdown {
  routines: number;
  tasks: number;
  dsa: number;
  focus: number;
}

export function formatActivityCountLabel(count: number): string {
  return count === 1 ? "1 activity" : `${count} activities`;
}

export function formatActivityBreakdownSummary(
  breakdown?: ActivityDayBreakdown | null
): string {
  if (!breakdown) return "";
  const parts: string[] = [];
  if (breakdown.routines > 0) {
    parts.push(
      `${breakdown.routines} ${breakdown.routines === 1 ? "routine" : "routines"}`
    );
  }
  if (breakdown.tasks > 0) {
    parts.push(`${breakdown.tasks} ${breakdown.tasks === 1 ? "task" : "tasks"}`);
  }
  if (breakdown.dsa > 0) {
    parts.push(`${breakdown.dsa} DSA`);
  }
  if (breakdown.focus > 0) {
    parts.push(`${breakdown.focus} focus`);
  }
  return parts.join(" · ");
}

export function sumActivityWindow(
  activityMap: Record<string, number>,
  activityBreakdown: Record<string, ActivityDayBreakdown> | undefined,
  today: Date,
  startDaysAgo: number,
  numDays: number
): { total: number; breakdown: ActivityDayBreakdown } {
  let total = 0;
  const breakdown: ActivityDayBreakdown = {
    routines: 0,
    tasks: 0,
    dsa: 0,
    focus: 0,
  };

  for (let i = startDaysAgo; i < startDaysAgo + numDays; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const key = formatLocalDateKey(d);
    total += activityMap[key] || 0;
    const day = activityBreakdown?.[key];
    if (day) {
      breakdown.routines += day.routines;
      breakdown.tasks += day.tasks;
      breakdown.dsa += day.dsa;
      breakdown.focus += day.focus;
    }
  }

  return { total, breakdown };
}
