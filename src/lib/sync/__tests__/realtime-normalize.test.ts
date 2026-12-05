import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sync/db", () => ({
  db: {},
}));

import { normalizeSyncRecord } from "../sync-manager";

describe("normalizeSyncRecord (Supabase Realtime snake_case -> Dexie camelCase)", () => {
  it("maps snake_case event columns to camelCase so dateTime is never dropped", () => {
    const normalized = normalizeSyncRecord("events", {
      id: "ev-1",
      user_id: "u-1",
      title: "Codeforces Round 1139 (Div. 2)",
      date_time: "2026-12-05T14:35:00.000Z",
      end_time: "2026-12-05T16:35:00.000Z",
      location: "https://codeforces.com/contests",
      notes: null,
      event_type: "general",
      recurrence_rule: "FREQ=WEEKLY;BYDAY=SA",
      recurrence_end: null,
      parent_event_id: null,
      created_at: "2026-12-05T04:00:00.000Z",
      updated_at: "2026-12-05T04:00:00.000Z",
    });

    expect(normalized.dateTime).toBe("2026-12-05T14:35:00.000Z");
    expect(normalized.endTime).toBe("2026-12-05T16:35:00.000Z");
    expect(normalized.eventType).toBe("general");
    expect(normalized.recurrenceRule).toBe("FREQ=WEEKLY;BYDAY=SA");
    expect(normalized.userId).toBe("u-1");
  });

  it("maps snake_case task columns and preserves existing denormalized course/project info", () => {
    const normalized = normalizeSyncRecord(
      "tasks",
      {
        id: "t-1",
        user_id: "u-1",
        title: "Submit assignment",
        due_date: "2026-12-06T12:00:00.000Z",
        course_id: "c-1",
        status: "open",
        updated_at: "2026-12-05T05:00:00.000Z",
      },
      {
        id: "t-1",
        courseName: "Algorithms",
        courseColor: "#3b82f6",
        projectName: null,
        projectColor: null,
      }
    );

    expect(normalized.dueDate).toBe("2026-12-06T12:00:00.000Z");
    expect(normalized.courseId).toBe("c-1");
    expect(normalized.courseName).toBe("Algorithms");
    expect(normalized.courseColor).toBe("#3b82f6");
  });
});
