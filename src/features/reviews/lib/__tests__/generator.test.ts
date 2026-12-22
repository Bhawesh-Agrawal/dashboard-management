import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetAIProviderCooldowns } from "@/lib/ai/openrouter";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  fetchReviewData: vi.fn(),
  formatReviewDataSummary: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    review: {
      findFirst: mocks.findFirst,
      create: mocks.create,
      update: mocks.update,
    },
  },
}));

vi.mock("../data-summary", () => ({
  getPeriodBounds: (_type: string, date: Date) => ({
    periodStart: new Date("2026-12-07T00:00:00.000Z"),
    periodEnd: date,
  }),
  fetchReviewData: mocks.fetchReviewData,
  formatReviewDataSummary: mocks.formatReviewDataSummary,
}));

import { FALLBACK_MARKER, generateReview, parseAIResponse } from "../generator";

describe("Review generator multi-provider failover", () => {
  const savedOpenRouter = process.env.OPENROUTER_API_KEY;
  const savedGemini = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    resetAIProviderCooldowns();
    process.env.OPENROUTER_API_KEY = "test-openrouter";
    process.env.GEMINI_API_KEY = "test-gemini";

    mocks.fetchReviewData.mockResolvedValue({
      tasks: [],
      routines: [],
      attendance: [],
      notes: [],
      assessments: [],
      projects: [],
      classes: [],
      focus: {
        totalMinutes: 120,
        previousPeriodMinutes: 60,
        sessionsCount: 2,
        completedCount: 2,
        cancelledCount: 0,
        avgRating: 4,
        byTargetType: { course: 120 },
        topTargets: [],
        peakWindow: "morning",
        estimateComparisons: [],
      },
      periodStart: new Date("2026-12-07T00:00:00.000Z"),
      periodEnd: new Date("2026-12-14T23:59:59.999Z"),
    });
    mocks.formatReviewDataSummary.mockReturnValue("== TASKS ==\nTotal: 4 | Completed: 3");
  });

  afterEach(() => {
    if (savedOpenRouter === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = savedOpenRouter;
    if (savedGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = savedGemini;
    resetAIProviderCooldowns();
  });

  it("rejects empty summary or empty sections in parseAIResponse", () => {
    expect(() => parseAIResponse('{"summary": "", "sections": []}')).toThrow();
    expect(() =>
      parseAIResponse('{"summary": "Ok", "sections": [{"title": "Empty", "content": "   "}]}')
    ).toThrow();
  });

  it("regenerates an existing failed fallback review using backup Gemini Flash when OpenRouter hits limit", async () => {
    const existingFallback = {
      id: "rev-1",
      userId: "u1",
      type: "weekly" as const,
      periodStart: new Date("2026-12-07T00:00:00.000Z"),
      periodEnd: new Date("2026-12-14T23:59:59.999Z"),
      summary: `weekly review for Dec 7, 2026. ${FALLBACK_MARKER}`,
    };
    mocks.findFirst.mockResolvedValue(existingFallback);
    mocks.update.mockImplementation(async ({ data }) => ({
      id: "rev-1",
      type: "weekly",
      periodStart: data.periodStart,
      periodEnd: data.periodEnd,
      summary: data.summary,
    }));

    const validReviewJson = JSON.stringify({
      summary: "Strong week with 75% task completion and 2h deep work.",
      sections: [
        { title: "Execution Snapshot", content: "Completed 3 of 4 tasks.", order: 0 },
      ],
      actions: [{ text: "Finish remaining task", type: "focus", priority: "high" }],
      metrics: { tasksCompleted: 3, tasksTotal: 4, completionRate: 75, routineAdherence: 80 },
    });

    const fakeFetch: typeof fetch = async (url) => {
      if (String(url).includes("openrouter.ai")) {
        return new Response("Credit limit exceeded", { status: 402 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: validReviewJson }, finish_reason: "stop" }],
          usage: { prompt_tokens: 100, completion_tokens: 120, total_tokens: 220 },
        }),
        { status: 200 }
      );
    };

    // Even with replaceExisting=false (cron path), fallback reviews should retry
    const result = await generateReview("u1", "weekly", new Date("2026-12-08T00:00:00.000Z"), {
      fetchFn: fakeFetch,
    });

    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(result.id).toBe("rev-1");
    expect(result.isFallback).toBe(false);
    expect(result.provider).toBe("gemini");
    expect(result.summary).toContain("Strong week");
  });

  it("preserves an existing valid review if all providers fail during regeneration", async () => {
    const existingGood = {
      id: "rev-good",
      userId: "u1",
      type: "weekly" as const,
      periodStart: new Date("2026-12-07T00:00:00.000Z"),
      periodEnd: new Date("2026-12-14T23:59:59.999Z"),
      summary: "Existing valid weekly review summary.",
    };
    mocks.findFirst.mockResolvedValue(existingGood);

    const fakeFetch: typeof fetch = async () => new Response("rate limited", { status: 429 });

    const result = await generateReview("u1", "weekly", new Date("2026-12-08T00:00:00.000Z"), {
      replaceExisting: true,
      fetchFn: fakeFetch,
    });

    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(result.id).toBe("rev-good");
    expect(result.isFallback).toBe(false);
    expect(result.failureReason).toContain("rate limits");
  });

  it("returns existing valid daily review without regenerating", async () => {
    const existingDaily = {
      id: "rev-daily-1",
      userId: "u1",
      type: "daily" as const,
      periodStart: new Date("2026-12-08T00:00:00.000Z"),
      periodEnd: new Date("2026-12-08T23:59:59.999Z"),
      summary: "Already generated daily brief summary.",
    };
    mocks.findFirst.mockResolvedValue(existingDaily);

    const fakeFetch: typeof fetch = vi.fn();
    const result = await generateReview("u1", "daily", new Date("2026-12-08T08:00:00.000Z"), {
      fetchFn: fakeFetch,
    });

    expect(result.id).toBe("rev-daily-1");
    expect(result.summary).toBe("Already generated daily brief summary.");
    expect(fakeFetch).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("creates a fallback review when no review exists and all providers fail", async () => {
    mocks.findFirst.mockResolvedValue(null);
    mocks.create.mockImplementation(async ({ data }) => ({
      id: "rev-fallback",
      type: data.type,
      periodStart: data.periodStart,
      periodEnd: data.periodEnd,
      summary: data.summary,
    }));

    const fakeFetch: typeof fetch = async () => new Response("rate limited", { status: 429 });

    const result = await generateReview("u1", "weekly", new Date("2026-12-08T00:00:00.000Z"), {
      fetchFn: fakeFetch,
    });

    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(result.isFallback).toBe(true);
    expect(result.summary).toContain(FALLBACK_MARKER);
    expect(result.failureReason).toContain("rate limits");
  });
});
