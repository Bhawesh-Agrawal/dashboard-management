import type { FetchedGoogleEvent } from "@/features/calendar/lib/google-calendar";
import {
  DEFAULT_TIMEZONE,
  formatDateOnly,
  getTimeInTimezone,
  getTodayInTimezone,
  localWallTimeToInstant,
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

const WEEKDAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

function toIsoStringOrUndefined(value?: Date | string | null): string | undefined {
  if (!value) return undefined;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

function parseDateParts(dateStr: string): { year: number; month: number; day: number } {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  return { year: y, month: m, day: d };
}

function dateStrToUtcDayMs(dateStr: string): number {
  const { year, month, day } = parseDateParts(dateStr);
  return Date.UTC(year, month - 1, day);
}

function addDaysToDateStr(dateStr: string, days: number): string {
  const d = new Date(dateStrToUtcDayMs(dateStr));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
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
 * Expands a user Event (including optional iCal RRULE recurrence) into CalendarEvent
 * occurrences within `[rangeStartStr, rangeEndStr]` in `timezone`.
 */
export function expandLocalEventOccurrences(
  event: LocalCalendarEventInput,
  rangeStartStr: string,
  rangeEndStr: string,
  timezone: string = DEFAULT_TIMEZONE
): CalendarEvent[] {
  const base = formatLocalEventForCalendar(event, timezone);
  const baseDateStr = base.date.slice(0, 10);

  if (!event.recurrenceRule) {
    return baseDateStr >= rangeStartStr && baseDateStr <= rangeEndStr ? [base] : [];
  }

  const ruleParts: Record<string, string> = {};
  for (const segment of event.recurrenceRule.split(";")) {
    const [k, v] = segment.split("=");
    if (k && v) ruleParts[k.trim().toUpperCase()] = v.trim().toUpperCase();
  }

  const freq = ruleParts.FREQ;
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY") {
    return baseDateStr >= rangeStartStr && baseDateStr <= rangeEndStr ? [base] : [];
  }

  const interval = Math.max(1, Number.parseInt(ruleParts.INTERVAL ?? "1", 10) || 1);
  const byDays = ruleParts.BYDAY
    ? ruleParts.BYDAY.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const baseParts = parseDateParts(baseDateStr);
  const baseUtcDate = new Date(Date.UTC(baseParts.year, baseParts.month - 1, baseParts.day));
  const baseDow = baseUtcDate.getUTCDay();
  const baseDayCode = WEEKDAY_CODES[baseDow];
  const targetMonthDay = Number.parseInt(ruleParts.BYMONTHDAY ?? String(baseParts.day), 10) || baseParts.day;

  const recEndDate = event.recurrenceEnd ? new Date(event.recurrenceEnd) : null;
  const recEndStr =
    recEndDate && !Number.isNaN(recEndDate.getTime())
      ? getTodayInTimezone(timezone, recEndDate)
      : null;
  const effectiveEndStr =
    recEndStr && recEndStr < rangeEndStr ? recEndStr : rangeEndStr;

  if (effectiveEndStr < baseDateStr) {
    return [];
  }

  const startScanStr = baseDateStr > rangeStartStr ? baseDateStr : rangeStartStr;
  const baseWeekStartMs = dateStrToUtcDayMs(baseDateStr) - baseDow * 86_400_000;
  const baseDayMs = dateStrToUtcDayMs(baseDateStr);
  const durationMs =
    base.dateTime && base.endDateTime
      ? Math.max(0, new Date(base.endDateTime).getTime() - new Date(base.dateTime).getTime())
      : null;

  const results: CalendarEvent[] = [];
  let curStr = startScanStr;
  for (let steps = 0; steps < 400 && curStr <= effectiveEndStr; steps++) {
    const curParts = parseDateParts(curStr);
    const curUtcDate = new Date(Date.UTC(curParts.year, curParts.month - 1, curParts.day));
    const curMs = curUtcDate.getTime();
    let matches = false;

    if (curStr === baseDateStr) {
      matches = true;
    } else if (freq === "DAILY") {
      const daysDiff = Math.round((curMs - baseDayMs) / 86_400_000);
      matches = daysDiff >= 0 && daysDiff % interval === 0;
    } else if (freq === "WEEKLY") {
      const curDow = curUtcDate.getUTCDay();
      const curDayCode = WEEKDAY_CODES[curDow];
      const curWeekStartMs = curMs - curDow * 86_400_000;
      const weeksDiff = Math.round((curWeekStartMs - baseWeekStartMs) / (7 * 86_400_000));
      const dayMatches =
        byDays.length > 0 ? byDays.includes(curDayCode) : curDayCode === baseDayCode;
      matches = weeksDiff >= 0 && weeksDiff % interval === 0 && dayMatches;
    } else if (freq === "MONTHLY") {
      const monthsDiff =
        (curParts.year - baseParts.year) * 12 + (curParts.month - baseParts.month);
      matches =
        monthsDiff >= 0 &&
        monthsDiff % interval === 0 &&
        curParts.day === targetMonthDay;
    }

    if (matches) {
      if (curStr === baseDateStr) {
        results.push(base);
      } else {
        const occStart = base.time
          ? localWallTimeToInstant(`${curStr}T${base.time}`, timezone)
          : new Date(`${curStr}T00:00:00.000Z`);
        const occEnd =
          durationMs !== null
            ? new Date(occStart.getTime() + durationMs)
            : null;
        results.push({
          ...base,
          id: `event-${event.id}::${curStr}`,
          date: `${curStr}T00:00:00.000Z`,
          dateTime: occStart.toISOString(),
          endDateTime: occEnd ? occEnd.toISOString() : undefined,
        });
      }
    }

    curStr = addDaysToDateStr(curStr, 1);
  }

  return results;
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
 * Strips the `"event-"` prefix and any `::YYYY-MM-DD` recurrence suffix
 * added for CalendarEvent IDs to obtain the underlying Event UUID.
 */
export function extractRawEventId(calendarEventId: string): string {
  return calendarEventId
    .replace(/^event-/, "")
    .replace(/::\d{4}-\d{2}-\d{2}$/, "");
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
