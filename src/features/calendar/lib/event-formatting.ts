import type { FetchedGoogleEvent } from "@/features/calendar/lib/google-calendar";
import {
  DEFAULT_TIMEZONE,
  formatDateOnly,
  getTimeInTimezone,
  getTodayInTimezone,
} from "@/lib/timezone";
import type { CalendarEvent } from "@/types";

export interface LocalCalendarEventInput {
  id: string;
  title: string;
  dateTime: Date | string;
  endTime?: Date | string | null;
  location?: string | null;
  notes?: string | null;
  eventType?: string | null;
  recurrenceRule?: string | null;
  recurrenceEnd?: Date | string | null;
}

function toIsoStringOrUndefined(value?: Date | string | null): string | undefined {
  if (!value) return undefined;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/**
 * Maps a persisted user Event into a CalendarEvent with date/time resolved in `timezone`
 * instead of the server process's OS timezone.
 */
export function formatLocalEventForCalendar(
  event: LocalCalendarEventInput,
  timezone: string = DEFAULT_TIMEZONE
): CalendarEvent {
  const startDate =
    event.dateTime instanceof Date ? event.dateTime : new Date(event.dateTime);
  const endDate = event.endTime
    ? event.endTime instanceof Date
      ? event.endTime
      : new Date(event.endTime)
    : null;
  const hasValidStart = !Number.isNaN(startDate.getTime());
  const hasValidEnd = endDate !== null && !Number.isNaN(endDate.getTime());

  const localDateStr = hasValidStart
    ? getTodayInTimezone(timezone, startDate)
    : formatDateOnly(String(event.dateTime));
  const localTime = hasValidStart
    ? getTimeInTimezone(timezone, startDate).timeStr
    : undefined;
  const localEndTime = hasValidEnd
    ? getTimeInTimezone(timezone, endDate).timeStr
    : undefined;

  return {
    id: `event-${event.id}`,
    title: event.title,
    date: `${localDateStr}T00:00:00.000Z`,
    time: localTime,
    endTime: localEndTime,
    type: event.eventType === "birthday" ? "birthday" : "event",
    isBirthday: event.eventType === "birthday" ? true : undefined,
    location: event.location ?? undefined,
    notes: event.notes ?? undefined,
    dateTime: hasValidStart ? startDate.toISOString() : undefined,
    endDateTime: hasValidEnd ? endDate.toISOString() : undefined,
    recurrenceRule: event.recurrenceRule ?? undefined,
    recurrenceEnd: toIsoStringOrUndefined(event.recurrenceEnd),
  };
}

/**
 * Maps a fetched Google Calendar event into a CalendarEvent in `timezone`.
 */
export function formatGoogleEventForCalendar(
  event: FetchedGoogleEvent,
  timezone: string = DEFAULT_TIMEZONE
): CalendarEvent {
  const localDateStr = event.isAllDay
    ? formatDateOnly(event.start)
    : getTodayInTimezone(timezone, event.start);

  return {
    id: `google-${event.id}`,
    title: event.title,
    date: `${localDateStr}T00:00:00.000Z`,
    time: event.isAllDay
      ? undefined
      : getTimeInTimezone(timezone, event.start).timeStr,
    endTime:
      event.isAllDay || !event.end
        ? undefined
        : getTimeInTimezone(timezone, event.end).timeStr,
    type: event.isBirthday ? "birthday" : "event",
    isBirthday: event.isBirthday ? true : undefined,
    location: event.location ?? undefined,
    courseName: event.isBirthday ? "Birthday" : event.calendarName,
    courseColor: event.isBirthday ? undefined : event.calendarColor ?? undefined,
  };
}

/**
 * Strips the `"event-"` prefix added for CalendarEvent IDs to obtain the underlying Event UUID.
 */
export function extractRawEventId(calendarEventId: string): string {
  return calendarEventId.startsWith("event-")
    ? calendarEventId.slice("event-".length)
    : calendarEventId;
}

/**
 * Parses a CalendarEvent date string (`YYYY-MM-DD...`) as a local calendar Date
 * without UTC-midnight day-shift.
 */
export function parseCalendarDisplayDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!match) return new Date(dateStr);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}
