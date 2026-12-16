import { describe, expect, it } from "vitest";
import { filterUpNextDeadlines } from "../up-next";

describe("filterUpNextDeadlines", () => {
  it("excludes past events, past birthdays, overdue tasks, and today items while keeping future items", () => {
    const now = new Date(2026, 11, 9, 9, 0, 0); // Dec 9, 2026 09:00 AM local

    const result = filterUpNextDeadlines(
      [
        {
          id: "ev-past",
          title: "Codeforces Round 1139 (Div. 2)",
          date: new Date(2026, 11, 5, 20, 20, 0),
          type: "event",
        },
        {
          id: "bday-past",
          title: "Past Birthday",
          date: new Date(2026, 11, 8, 5, 45, 0),
          type: "birthday",
        },
        {
          id: "task-past",
          title: "Overdue Task",
          date: new Date(2026, 11, 7, 12, 0, 0),
          type: "task",
        },
        {
          id: "ev-today-later",
          title: "Today Event Later",
          date: new Date(2026, 11, 9, 23, 59, 0),
          type: "event",
        },
        {
          id: "bday-future",
          title: "Vidhi's birthday",
          date: new Date(2026, 11, 12, 5, 45, 0),
          type: "birthday",
        },
        {
          id: "ev-future",
          title: "Flight IX 2893: IXB → HYD",
          date: new Date(2026, 11, 15, 11, 5, 0),
          type: "event",
        },
      ],
      now
    );

    expect(result.map((r) => r.id)).toEqual(["bday-future", "ev-future"]);
  });

  it("ignores invalid dates", () => {
    const now = new Date(2026, 11, 9, 9, 0, 0);
    const result = filterUpNextDeadlines(
      [
        {
          id: "bad-date",
          title: "Broken",
          date: new Date("invalid"),
          type: "event",
        },
      ],
      now
    );
    expect(result).toEqual([]);
  });
});
