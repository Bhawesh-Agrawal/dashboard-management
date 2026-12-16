import type { DashboardData } from "@/types";

/**
 * Filter deadlines for the "COMING UP" widget:
 * - Excludes invalid dates
 * - Excludes past items (tasks, events, birthdays, assessments)
 * - Excludes today's items (shown in DailyTimeline)
 */
export function filterUpNextDeadlines(
  deadlines: DashboardData["upcomingDeadlines"],
  now: Date = new Date()
): DashboardData["upcomingDeadlines"] {
  const startOfTomorrow = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );

  return deadlines.filter((d) => {
    const itemDate = new Date(d.date);
    if (Number.isNaN(itemDate.getTime())) return false;
    return itemDate >= startOfTomorrow;
  });
}
