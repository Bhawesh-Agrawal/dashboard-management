"use client";

import { useTasks, useEvents, useDeletedEventIds } from "@/lib/sync/hooks";
import {
  useAcademicCalendarEntriesLocal,
  useCalendarSchedulesLocal,
  useGoogleCalendarEventsLocal,
  useUserPrefsLocal,
} from "@/lib/sync/read-hooks";
import { CalendarView } from "@/features/calendar/components/calendar-view";

export default function CalendarPageClient({
  userTimezone,
}: {
  userTimezone?: string;
}) {
  const dexieTasks = useTasks();
  const dexieEvents = useEvents();
  const deletedEventIds = useDeletedEventIds();
  const userPrefs = useUserPrefsLocal();
  const academicEntriesLocal = useAcademicCalendarEntriesLocal();
  const googleEventsLocal = useGoogleCalendarEventsLocal();
  const { schedules: localSchedules, semesters: localSemesters } =
    useCalendarSchedulesLocal();

  const effectiveTz =
    userTimezone ||
    userPrefs?.timezone ||
    (typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : undefined);

  // Pass Dexie data to CalendarView for local-first rendering
  return (
    <div>
      <CalendarView
        userTimezone={effectiveTz}
        deletedEventIds={deletedEventIds}
        externalSemesters={localSemesters}
        externalClassSchedules={localSchedules}
        externalAcademicEntries={academicEntriesLocal.map((e) => ({
          id: e.id,
          semesterId: e.semesterId,
          kind: e.kind as "holiday" | "exam_period" | "break" | "follows_weekday" | "note",
          title: e.title,
          startDate: e.startDate,
          endDate: e.endDate,
          cancelsClasses: e.cancelsClasses,
          followsWeekday: e.followsWeekday,
          notes: e.notes,
        }))}
        externalGoogleEvents={googleEventsLocal}
        externalTasks={dexieTasks.map((t) => ({
          id: t.id,
          title: t.title,
          dueDate: t.dueDate,
          courseId: t.courseId,
          courseName: t.courseName,
          courseColor: t.courseColor,
        }))}
        externalEvents={dexieEvents.map((e) => ({
          id: e.id,
          title: e.title,
          dateTime: e.dateTime,
          endTime: e.endTime,
          location: e.location,
          notes: e.notes,
          eventType: e.eventType,
          recurrenceRule: e.recurrenceRule,
          recurrenceEnd: e.recurrenceEnd,
        }))}
      />
    </div>
  );
}
