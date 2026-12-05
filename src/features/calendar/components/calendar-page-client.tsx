"use client";

import { useTasks, useEvents, useDeletedEventIds } from "@/lib/sync/hooks";
import { CalendarView } from "@/features/calendar/components/calendar-view";

export default function CalendarPageClient({
  userTimezone,
}: {
  userTimezone?: string;
}) {
  const dexieTasks = useTasks();
  const dexieEvents = useEvents();
  const deletedEventIds = useDeletedEventIds();

  // Pass Dexie data to CalendarView for local-first rendering
  return (
    <div>
      <CalendarView
        userTimezone={userTimezone}
        deletedEventIds={deletedEventIds}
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
