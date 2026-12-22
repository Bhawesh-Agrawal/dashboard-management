import { describe, expect, it } from "vitest";
import {
  buildHeatmapCalendar,
  buildMonthHeatmapCalendar,
  formatHeatmapDateLabel,
  getHeatmapIntensityLevel,
  shiftMonthKey,
} from "../activity-heatmap";

describe("buildHeatmapCalendar", () => {
  it("pads leading and trailing cells so every row aligns to its weekday (Monday start)", () => {
    // 2026-12-21 is Monday; 10-day window starts 2026-12-12 (Saturday -> 5 leading nulls)
    const grid = buildHeatmapCalendar({
      todayStr: "2026-12-21",
      windowDays: 10,
      activityMap: {
        "2026-12-12": 1,
        "2026-12-20": 4,
        "2026-12-21": 7,
      },
      weekStartsOn: 1,
    });

    expect(grid.weeks[0].slice(0, 5)).toEqual([null, null, null, null, null]);
    expect(grid.weeks[0][5]?.dateStr).toBe("2026-12-12"); // Saturday
    expect(grid.weeks[0][6]?.dateStr).toBe("2026-12-13"); // Sunday
    expect(grid.weeks[2][0]?.dateStr).toBe("2026-12-21"); // Monday (today)
    expect(grid.weeks[2][0]?.isToday).toBe(true);
    expect(grid.weeks[2].slice(1)).toEqual([null, null, null, null, null, null]);

    expect(grid.stats).toEqual({
      total: 12,
      activeDays: 3,
      totalDays: 10,
      consistencyPercent: 30,
      currentStreak: 2,
      longestStreak: 2,
      avgPerActiveDay: 4,
    });
  });

  it("keeps empty days strictly level 0 with zero stats when user has no activity", () => {
    const grid = buildHeatmapCalendar({
      todayStr: "2026-12-21",
      windowDays: 90,
      activityMap: {},
      weekStartsOn: 1,
    });

    for (const week of grid.weeks) {
      for (const cell of week) {
        if (!cell) continue;
        expect(cell.value).toBe(0);
        expect(cell.level).toBe(0);
      }
    }

    expect(grid.stats).toEqual({
      total: 0,
      activeDays: 0,
      totalDays: 90,
      consistencyPercent: 0,
      currentStreak: 0,
      longestStreak: 0,
      avgPerActiveDay: 0,
    });
  });

  it("supports custom streak predicate (e.g., Duo Streak requires level >= 2) and month labels", () => {
    const grid = buildHeatmapCalendar({
      todayStr: "2026-12-10",
      windowDays: 20, // Nov 21 .. Dec 10
      activityMap: {
        "2026-12-08": 1, // only one active
        "2026-12-09": 2, // both active
        "2026-12-10": 3, // both active
      },
      weekStartsOn: 1,
      isStreakDay: (v) => v >= 2,
    });

    expect(grid.stats.currentStreak).toBe(2);
    expect(grid.stats.longestStreak).toBe(2);
    expect(grid.monthLabels.map((m) => m.label)).toEqual(["Nov", "Dec"]);
    expect(formatHeatmapDateLabel("2026-12-21")).toBe("Mon, Dec 21, 2026");
    expect(getHeatmapIntensityLevel(0)).toBe(0);
    expect(getHeatmapIntensityLevel(1)).toBe(1);
    expect(getHeatmapIntensityLevel(3)).toBe(2);
    expect(getHeatmapIntensityLevel(5)).toBe(3);
    expect(getHeatmapIntensityLevel(7)).toBe(4);
  });

  it("builds exact 28–31 day monthly calendar grids and highlights today mid-month", () => {
    const dec = buildMonthHeatmapCalendar({
      monthKey: "2026-12",
      todayStr: "2026-12-21",
      activityMap: {
        "2026-12-01": 2,
        "2026-12-20": 3,
        "2026-12-21": 5,
        "2026-12-25": 9, // future relative to Dec 21 -> must be ignored
      },
      weekStartsOn: 1,
    });

    expect(dec.daysInMonth).toBe(31);
    expect(dec.cells.length % 7).toBe(0);
    const validDays = dec.cells.filter((c) => c !== null);
    expect(validDays).toHaveLength(31);

    const todayCell = validDays.find((c) => c?.dateStr === "2026-12-21");
    expect(todayCell?.isToday).toBe(true);
    expect(todayCell?.isFuture).toBe(false);

    const futureCell = validDays.find((c) => c?.dateStr === "2026-12-25");
    expect(futureCell?.isFuture).toBe(true);
    expect(futureCell?.value).toBe(0);
    expect(futureCell?.level).toBe(0);

    expect(dec.stats.total).toBe(10);
    expect(dec.stats.activeDays).toBe(3);
    expect(dec.stats.currentStreak).toBe(2);

    const feb = buildMonthHeatmapCalendar({
      monthKey: "2026-02",
      todayStr: "2026-12-21",
      activityMap: {},
      weekStartsOn: 1,
    });
    expect(feb.daysInMonth).toBe(28);
    expect(shiftMonthKey("2026-01", -1)).toBe("2025-12");
    expect(shiftMonthKey("2026-12", 1)).toBe("2027-01");
  });
});
