import { describe, expect, it, vi } from "vitest";
import { buildBriefPayloadV2 } from "@/features/briefs/lib/sections";
import { narrateBrief } from "@/features/briefs/lib/narrate";
import { formatReviewDataSummary } from "@/features/reviews/lib/data-summary";
import type { ReviewDataSummary } from "@/features/reviews/lib/types";

describe("Evening Brief & AI Reviews Focus integration", () => {
  it("surfaces focus recap in Evening Brief fallback summary and narrateBrief facts", async () => {
    const payload = buildBriefPayloadV2({
      kind: "evening",
      forDate: "2026-12-07",
      nowHm: "20:30",
      generatedAt: "2026-12-06T14:45:00.000Z",
      hasCurrentSemester: false,
      classes: [],
      events: [],
      tasksToday: [],
      overdueTasks: [],
      tasksWithin3Days: [],
      assessmentsWithin7Days: [],
      travel: [],
      focus: {
        todayMinutes: 95,
        todaySessions: 3,
        goalMinutes: 120,
        goalPercent: 79,
        streakDays: 4,
        pomodoroCompletionRate: 100,
        topTargets: [{ label: "DSA Practice", targetType: "dsa", minutes: 60 }],
      },
    });

    expect(payload.focus?.todayMinutes).toBe(95);
    expect(payload.pushSummary).toContain("Focused 1h 35m today");

    const llmCall = vi.fn().mockResolvedValue(
      JSON.stringify({
        headline: "Focused 95 minutes across 3 sessions today",
        summary: "You hit 79 percent of your 120 minute goal with a 4 day streak.",
      })
    );

    const narrated = await narrateBrief(payload, { aiHeadline: true, llmCall });
    expect(narrated.headline.source).toBe("ai");
    expect(narrated.headline.text).toContain("95");
  });

  it("includes FOCUS & DEEP WORK metrics in AI review data summaries across daily, weekly, and quarterly", () => {
    const baseData: ReviewDataSummary = {
      tasks: [],
      routines: [],
      attendance: [],
      notes: [],
      assessments: [],
      projects: [],
      classes: [],
      focus: {
        totalMinutes: 360,
        previousPeriodMinutes: 240,
        sessionsCount: 9,
        completedCount: 8,
        cancelledCount: 1,
        avgRating: 4.3,
        byTargetType: { course: 210, dsa: 150 },
        topTargets: [
          { label: "Operating Systems", targetType: "course", minutes: 210 },
          { label: "DSA Practice", targetType: "dsa", minutes: 150 },
        ],
        peakWindow: "morning",
        estimateComparisons: [
          { title: "OS Lab 3", estimatedMin: 60, actualMin: 90 },
        ],
      },
      periodStart: new Date("2026-12-01T00:00:00.000Z"),
      periodEnd: new Date("2026-12-07T23:59:59.000Z"),
    };

    for (const reviewType of ["daily", "weekly", "quarterly"] as const) {
      const text = formatReviewDataSummary(baseData, reviewType);
      expect(text).toContain("== FOCUS & DEEP WORK ==");
      expect(text).toContain("Total deep work: 6h (360 min) (+50% vs prior period 4h)");
      expect(text).toContain("Peak productivity window: morning");
      expect(text).toContain("Operating Systems");
      expect(text).toContain("OS Lab 3");
    }
  });
});
