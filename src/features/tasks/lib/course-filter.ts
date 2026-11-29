/**
 * Pure helper to filter out courses belonging to ended semesters (C6).
 */
export function filterActiveCourses<T extends { semesterId?: string | null }>(
  courses: T[],
  endedSemesterIds: string[] | Set<string>
): T[] {
  const ended = endedSemesterIds instanceof Set ? endedSemesterIds : new Set(endedSemesterIds);
  return courses.filter((c) => !c.semesterId || !ended.has(c.semesterId));
}
