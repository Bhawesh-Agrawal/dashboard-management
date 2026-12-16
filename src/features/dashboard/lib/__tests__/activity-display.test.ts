import { describe, it, expect } from "vitest";
import {
  formatActivityBreakdownSummary,
  formatActivityCountLabel,
  sumActivityWindow,
} from "../activity-display";

describe("activity display helpers", () => {
  it("formats singular and plural activity count labels", () => {
    expect(formatActivityCountLabel(0)).toBe("0 activities");
    expect(formatActivityCountLabel(1)).toBe("1 activity");
    expect(formatActivityCountLabel(4)).toBe("4 activities");
  });

  it("formats only non-zero breakdown categories", () => {
    expect(
      formatActivityBreakdownSummary({
        routines: 1,
        tasks: 2,
        dsa: 3,
        focus: 1,
      })
    ).toBe("1 routine · 2 tasks · 3 DSA · 1 focus");

    expect(
      formatActivityBreakdownSummary({
        routines: 0,
        tasks: 0,
        dsa: 2,
        focus: 0,
      })
    ).toBe("2 DSA");

    expect(
      formatActivityBreakdownSummary({
        routines: 0,
        tasks: 0,
        dsa: 0,
        focus: 0,
      })
    ).toBe("");
  });

  it("sums a 7-day activity window and its breakdown", () => {
    const today = new Date(2026, 11, 9); // Dec 9, 2026 local
    const activityMap = {
      "2026-12-09": 3,
      "2026-12-07": 2,
      "2026-12-01": 5, // outside 7-day window (0..6 days ago = Dec 3..Dec 9)
    };
    const activityBreakdown = {
      "2026-12-09": { routines: 1, tasks: 0, dsa: 1, focus: 1 },
      "2026-12-07": { routines: 0, tasks: 1, dsa: 1, focus: 0 },
      "2026-12-01": { routines: 5, tasks: 0, dsa: 0, focus: 0 },
    };

    const res = sumActivityWindow(activityMap, activityBreakdown, today, 0, 7);
    expect(res.total).toBe(5);
    expect(res.breakdown).toEqual({
      routines: 1,
      tasks: 1,
      dsa: 2,
      focus: 1,
    });
  });
});
