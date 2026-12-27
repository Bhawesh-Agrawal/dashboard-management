import { describe, expect, it } from "vitest";
import {
  DEFAULT_DURATION_MINUTES,
  DURATION_PRESETS,
  addMinutesToClockTime,
  addMinutesToWallTime,
  diffClockMinutes,
  diffWallTimeMinutes,
  ensureClockEndNotBeforeStart,
  ensureWallEndNotBeforeStart,
  formatDurationLabel,
  formatDurationShort,
  isValidWallTime,
  matchDurationPreset,
  parseClockMinutes,
  recomputeClockEndForStartChange,
  recomputeWallEndForStartChange,
} from "@/lib/time-range";

describe("DURATION_PRESETS and formatting", () => {
  it("includes requested Google Calendar-style presets", () => {
    const minutes = DURATION_PRESETS.map((p) => p.minutes);
    expect(minutes).toEqual([15, 30, 45, 60, 90, 120, 180, 240]);
  });

  it("formats short and readable labels accurately", () => {
    expect(formatDurationShort(15)).toBe("15m");
    expect(formatDurationShort(60)).toBe("1h");
    expect(formatDurationShort(90)).toBe("1h 30m");
    expect(formatDurationShort(180)).toBe("3h");
    expect(formatDurationLabel(15)).toBe("15 min");
    expect(formatDurationLabel(60)).toBe("1 hr");
    expect(formatDurationLabel(90)).toBe("1 hr 30 min");
    expect(formatDurationLabel(240)).toBe("4 hr");
  });

  it("matches presets and falls back to custom", () => {
    expect(matchDurationPreset(90)).toBe(90);
    expect(matchDurationPreset(50)).toBe("custom");
    expect(matchDurationPreset(0)).toBe("custom");
    expect(matchDurationPreset(null)).toBe("custom");
  });
});

describe("wall-time helpers (datetime-local)", () => {
  it("validates wall-time strings including leap days", () => {
    expect(isValidWallTime("2026-12-27T09:00")).toBe(true);
    expect(isValidWallTime("2024-02-29T10:30")).toBe(true);
    expect(isValidWallTime("2026-02-29T10:30")).toBe(false);
    expect(isValidWallTime("2026-13-01T10:30")).toBe(false);
    expect(isValidWallTime("")).toBe(false);
  });

  it("adds minutes across midnight, month-end, and year-end without TZ skew", () => {
    expect(addMinutesToWallTime("2026-12-27T09:00", 90)).toBe("2026-12-27T10:30");
    expect(addMinutesToWallTime("2026-12-27T23:30", 60)).toBe("2026-12-28T00:30");
    expect(addMinutesToWallTime("2026-12-31T22:00", 240)).toBe("2027-01-01T02:00");
    expect(addMinutesToWallTime("2026-02-28T23:45", 30)).toBe("2026-03-01T00:15");
  });

  it("computes diffs and ensures end is never before start", () => {
    expect(diffWallTimeMinutes("2026-12-27T09:00", "2026-12-27T10:30")).toBe(90);
    expect(diffWallTimeMinutes("2026-12-27T10:00", "2026-12-27T09:30")).toBe(-30);
    expect(ensureWallEndNotBeforeStart("2026-12-27T10:00", "2026-12-26T23:00")).toBe(
      "2026-12-27T10:00"
    );
    expect(ensureWallEndNotBeforeStart("2026-12-27T10:00", "2026-12-27T10:00")).toBe(
      "2026-12-27T10:00"
    );
    expect(ensureWallEndNotBeforeStart("2026-12-27T10:00", "2026-12-27T11:15")).toBe(
      "2026-12-27T11:15"
    );
  });

  it("recomputes end on start change while preserving duration or defaulting", () => {
    // Active preset duration wins
    expect(
      recomputeWallEndForStartChange(
        "2026-12-27T09:00",
        "2026-12-27T10:00",
        "2026-12-28T14:00",
        90
      )
    ).toBe("2026-12-28T15:30");

    // Preserves previous custom duration when active preset is null
    expect(
      recomputeWallEndForStartChange(
        "2026-12-27T09:00",
        "2026-12-27T09:45",
        "2026-12-28T14:00",
        null
      )
    ).toBe("2026-12-28T14:45");

    // Preserves zero-minute custom duration (same as start)
    expect(
      recomputeWallEndForStartChange(
        "2026-12-27T09:00",
        "2026-12-27T09:00",
        "2026-12-28T14:00",
        null
      )
    ).toBe("2026-12-28T14:00");

    // Falls back to default duration when previous end was empty or before start
    expect(
      recomputeWallEndForStartChange("2026-12-27T09:00", "", "2026-12-28T14:00", null)
    ).toBe(addMinutesToWallTime("2026-12-28T14:00", DEFAULT_DURATION_MINUTES));
    expect(
      recomputeWallEndForStartChange(
        "2026-12-27T11:00",
        "2026-12-27T09:00",
        "2026-12-28T14:00",
        null
      )
    ).toBe(addMinutesToWallTime("2026-12-28T14:00", DEFAULT_DURATION_MINUTES));
  });
});

describe("clock-time helpers (HH:mm)", () => {
  it("parses valid times and rejects invalid values", () => {
    expect(parseClockMinutes("09:15")).toBe(555);
    expect(parseClockMinutes("23:59")).toBe(1439);
    expect(parseClockMinutes("24:00")).toBeNull();
    expect(parseClockMinutes("")).toBeNull();
  });

  it("adds minutes and clamps to 23:59 when overflowing midnight", () => {
    expect(addMinutesToClockTime("09:00", 90)).toEqual({ time: "10:30", clamped: false });
    expect(addMinutesToClockTime("23:30", 60)).toEqual({ time: "23:59", clamped: true });
  });

  it("ensures end time is not before start time", () => {
    expect(diffClockMinutes("09:00", "10:30")).toBe(90);
    expect(diffClockMinutes("10:00", "09:30")).toBe(-30);
    expect(ensureClockEndNotBeforeStart("10:00", "09:30")).toBe("10:00");
    expect(ensureClockEndNotBeforeStart("10:00", "11:00")).toBe("11:00");
  });

  it("recomputes end time when start time changes or clears", () => {
    expect(recomputeClockEndForStartChange("09:00", "10:00", "", 60)).toEqual({
      time: "",
      clamped: false,
    });
    expect(recomputeClockEndForStartChange("", "", "09:00", null)).toEqual({
      time: "10:00",
      clamped: false,
    });
    expect(recomputeClockEndForStartChange("09:00", "10:00", "14:00", 180)).toEqual({
      time: "17:00",
      clamped: false,
    });
    expect(recomputeClockEndForStartChange("09:00", "10:00", "22:30", 120)).toEqual({
      time: "23:59",
      clamped: true,
    });
  });
});
