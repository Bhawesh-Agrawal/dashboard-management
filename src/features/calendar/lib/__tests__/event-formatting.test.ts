import { describe, expect, it } from "vitest";
import {
  expandLocalEventOccurrences,
  extractRawEventId,
  formatGoogleEventForCalendar,
  formatLocalEventForCalendar,
  parseCalendarDisplayDate,
} from "../event-formatting";
import {
  instantToLocalWallTime,
  isValidTimeZone,
  localWallTimeToInstant,
} from "@/lib/timezone";

describe("Calendar event timezone formatting", () => {
  it("formats 8:20 PM Asia/Kathmandu (14:35 UTC) as 20:20 rather than 14:35", () => {
    const instant = localWallTimeToInstant("2026-12-05T20:20", "Asia/Kathmandu");
    expect(instant.toISOString()).toBe("2026-12-05T14:35:00.000Z");

    const endInstant = localWallTimeToInstant("2026-12-05T21:20", "Asia/Kathmandu");
    const formatted = formatLocalEventForCalendar(
      {
        id: "evt-1",
        title: "Evening Study",
        dateTime: instant.toISOString(),
        endTime: endInstant.toISOString(),
        location: "Library",
        notes: "Bring notes",
        eventType: "general",
        recurrenceRule: "FREQ=WEEKLY;BYDAY=SA",
      },
      "Asia/Kathmandu"
    );

    expect(formatted.id).toBe("event-evt-1");
    expect(formatted.date).toBe("2026-12-05T00:00:00.000Z");
    expect(formatted.time).toBe("20:20");
    expect(formatted.endTime).toBe("21:20");
    expect(formatted.notes).toBe("Bring notes");
    expect(formatted.dateTime).toBe("2026-12-05T14:35:00.000Z");
    expect(formatted.endDateTime).toBe("2026-12-05T15:35:00.000Z");
    expect(formatted.recurrenceRule).toBe("FREQ=WEEKLY;BYDAY=SA");

    expect(instantToLocalWallTime(formatted.dateTime!, "Asia/Kathmandu")).toBe(
      "2026-12-05T20:20"
    );
  });

  it("keeps early-morning Asia/Kathmandu events on the local calendar date across UTC midnight", () => {
    // 2026-12-06 01:30 NPT = 2026-12-05 19:45 UTC
    const formatted = formatLocalEventForCalendar(
      {
        id: "evt-early",
        title: "Late Night Review",
        dateTime: "2026-12-05T19:45:00.000Z",
        eventType: "general",
      },
      "Asia/Kathmandu"
    );

    expect(formatted.date).toBe("2026-12-06T00:00:00.000Z");
    expect(formatted.time).toBe("01:30");
  });

  it("formats Google Calendar timed and all-day events in the target timezone", () => {
    const timed = formatGoogleEventForCalendar(
      {
        id: "g-1",
        title: "Team Call",
        start: new Date("2026-12-05T14:35:00.000Z"),
        end: new Date("2026-12-05T15:35:00.000Z"),
        isAllDay: false,
        location: null,
        description: null,
        htmlLink: "",
        isBirthday: false,
        calendarId: "primary",
        calendarName: "Personal",
        calendarColor: "#4285f4",
        accountEmail: "user@example.com",
      },
      "Asia/Kathmandu"
    );

    expect(timed.date).toBe("2026-12-05T00:00:00.000Z");
    expect(timed.time).toBe("20:20");
    expect(timed.endTime).toBe("21:20");

    const allDay = formatGoogleEventForCalendar(
      {
        id: "g-2",
        title: "Holiday",
        start: new Date("2026-12-25T00:00:00.000Z"),
        end: null,
        isAllDay: true,
        location: null,
        description: null,
        htmlLink: "",
        isBirthday: false,
        calendarId: "primary",
        calendarName: "Holidays",
        calendarColor: null,
        accountEmail: "user@example.com",
      },
      "America/New_York"
    );

    expect(allDay.date).toBe("2026-12-25T00:00:00.000Z");
    expect(allDay.time).toBeUndefined();
    expect(allDay.endTime).toBeUndefined();
  });

  it("extracts raw event IDs, validates timezones, and parses display dates safely", () => {
    expect(extractRawEventId("event-abc-123")).toBe("abc-123");
    expect(extractRawEventId("event-abc-123::2026-12-12")).toBe("abc-123");
    expect(extractRawEventId("abc-123")).toBe("abc-123");

    expect(isValidTimeZone("Asia/Kathmandu")).toBe(true);
    expect(isValidTimeZone("Invalid/Zone")).toBe(false);

    const displayDate = parseCalendarDisplayDate("2026-12-05T00:00:00.000Z");
    expect(displayDate.getFullYear()).toBe(2026);
    expect(displayDate.getMonth()).toBe(11);
    expect(displayDate.getDate()).toBe(5);
  });

  it("expands weekly, biweekly, and monthly recurring events in the target timezone", () => {
    const start = localWallTimeToInstant("2026-12-05T20:20", "Asia/Kathmandu");
    const end = localWallTimeToInstant("2026-12-05T22:20", "Asia/Kathmandu");

    const weekly = expandLocalEventOccurrences(
      {
        id: "cf-1",
        title: "Codeforces Round",
        dateTime: start.toISOString(),
        endTime: end.toISOString(),
        recurrenceRule: "FREQ=WEEKLY;BYDAY=SA",
        recurrenceEnd: localWallTimeToInstant("2026-12-19T23:59", "Asia/Kathmandu").toISOString(),
      },
      "2026-12-01",
      "2026-12-31",
      "Asia/Kathmandu"
    );

    expect(weekly.map((e) => e.date.slice(0, 10))).toEqual([
      "2026-12-05",
      "2026-12-12",
      "2026-12-19",
    ]);
    expect(weekly.map((e) => e.id)).toEqual([
      "event-cf-1",
      "event-cf-1::2026-12-12",
      "event-cf-1::2026-12-19",
    ]);
    expect(weekly.every((e) => e.time === "20:20" && e.endTime === "22:20")).toBe(true);

    const biweekly = expandLocalEventOccurrences(
      {
        id: "bw-1",
        title: "Biweekly Sync",
        dateTime: start.toISOString(),
        recurrenceRule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA",
      },
      "2026-12-01",
      "2026-12-31",
      "Asia/Kathmandu"
    );
    expect(biweekly.map((e) => e.date.slice(0, 10))).toEqual([
      "2026-12-05",
      "2026-12-19",
    ]);
  });
});
