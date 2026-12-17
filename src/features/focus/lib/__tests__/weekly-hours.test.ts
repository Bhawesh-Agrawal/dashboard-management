import { describe, expect, it } from "vitest";
import {
  computeWeeklyFocusHours,
  formatBarHourColon,
  formatHoursMinutesShort,
  getMondayOfWeek,
} from "../weekly-hours";

describe("weekly-hours analytics", () => {
  it("computes Mon-Sun totals and 7-day average matching weekly balance", () => {
    // 33h 17m across Nov 23 (Mon) .. Nov 29 (Sun) 2026 -> 4h 45m / day avg
    const sessions = [
      { localDate: "2026-11-23", durationSeconds: (5 * 60 + 7) * 60, status: "completed" },
      { localDate: "2026-11-24", durationSeconds: 6 * 3600, status: "completed" },
      { localDate: "2026-11-25", durationSeconds: 6 * 3600, status: "completed" },
      { localDate: "2026-11-26", durationSeconds: 4 * 3600, status: "completed" },
      { localDate: "2026-11-27", durationSeconds: (8 * 60 + 1) * 60, status: "completed" },
      { localDate: "2026-11-28", durationSeconds: (2 * 60 + 48) * 60, status: "completed" },
      { localDate: "2026-11-29", durationSeconds: (1 * 60 + 21) * 60, status: "completed" },
      // Cancelled session should be excluded
      { localDate: "2026-11-29", durationSeconds: 3600, status: "cancelled" },
    ];

    const summary = computeWeeklyFocusHours({
      sessions,
      todayStr: "2026-11-29",
      weekOffset: 0,
    });

    expect(getMondayOfWeek("2026-11-29")).toBe("2026-11-23");
    expect(summary.rangeLabel).toBe("November 23–29");
    expect(summary.totalFormatted).toBe("33h 17m");
    expect(summary.avgDailyFormatted).toBe("4h 45m / day");
    expect(summary.yAxisMaxHours).toBe(10);
    expect(summary.yAxisMidHours).toBe(5);
    expect(summary.days.map((d) => d.hoursLabel)).toEqual([
      "5:07",
      "6:00",
      "6:00",
      "4:00",
      "8:01",
      "2:48",
      "1:21",
    ]);
  });

  it("formats empty weeks cleanly with 2h scale", () => {
    const summary = computeWeeklyFocusHours({
      sessions: [],
      todayStr: "2026-12-17",
      weekOffset: 0,
    });

    expect(summary.weekStartStr).toBe("2026-12-14");
    expect(summary.weekEndStr).toBe("2026-12-20");
    expect(summary.totalFormatted).toBe("0h 0m");
    expect(summary.avgDailyFormatted).toBe("0h 0m / day");
    expect(summary.yAxisMaxHours).toBe(2);
  });

  it("formats short and colon hour helpers", () => {
    expect(formatHoursMinutesShort(0)).toBe("0h 0m");
    expect(formatBarHourColon(5 * 3600 + 7 * 60)).toBe("5:07");
  });
});
