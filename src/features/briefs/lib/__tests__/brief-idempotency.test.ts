import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BriefPayloadV2 } from "../payload-v2";

const mocks = vi.hoisted(() => ({
  getDailyBriefByDate: vi.fn(),
  saveDailyBrief: vi.fn(),
  narrateBrief: vi.fn(),
}));

vi.mock("../storage", () => ({
  getDailyBriefByDate: mocks.getDailyBriefByDate,
  saveDailyBrief: mocks.saveDailyBrief,
}));

vi.mock("../narrate", () => ({
  narrateBrief: mocks.narrateBrief,
}));

import { generateAndPersistBrief } from "../generate";
import { parseStoredBriefPayload } from "../payload-v2";

describe("Daily brief idempotency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns existing stored v2 brief without regenerating or calling LLM", async () => {
    const existingPayload: BriefPayloadV2 = {
      schemaVersion: 2,
      kind: "morning",
      forDate: "2026-12-17",
      generatedAt: "2026-12-17T01:30:00.000Z",
      isEmptyDay: true,
      headline: { text: "Existing brief", source: "ai" },
      summary: "Already generated once.",
      pushSummary: "Already generated once.",
    };

    mocks.getDailyBriefByDate.mockResolvedValue({
      id: "brief-1",
      userId: "u1",
      kind: "morning",
      forDate: new Date("2026-12-17T00:00:00.000Z"),
      generatedAt: new Date("2026-12-17T01:30:00.000Z"),
      payload: existingPayload,
    });

    const result = await generateAndPersistBrief({
      userId: "u1",
      kind: "morning",
      now: new Date("2026-12-17T03:00:00.000Z"),
      timezone: "Asia/Kolkata",
    });

    expect(mocks.getDailyBriefByDate).toHaveBeenCalledWith("u1", "morning", "2026-12-17");
    expect(mocks.narrateBrief).not.toHaveBeenCalled();
    expect(mocks.saveDailyBrief).not.toHaveBeenCalled();
    expect(result).toEqual(existingPayload);
  });

  it("resolves evening brief forDate as tomorrow in user timezone", async () => {
    const existingPayload: BriefPayloadV2 = {
      schemaVersion: 2,
      kind: "evening",
      forDate: "2026-12-18",
      generatedAt: "2026-12-17T15:00:00.000Z",
      isEmptyDay: true,
      headline: { text: "Evening brief", source: "ai" },
      summary: "Tomorrow is open.",
      pushSummary: "Tomorrow is open.",
    };

    mocks.getDailyBriefByDate.mockResolvedValue({
      id: "brief-2",
      userId: "u1",
      kind: "evening",
      forDate: new Date("2026-12-18T00:00:00.000Z"),
      generatedAt: new Date("2026-12-17T15:00:00.000Z"),
      payload: existingPayload,
    });

    const result = await generateAndPersistBrief({
      userId: "u1",
      kind: "evening",
      now: new Date("2026-12-17T15:30:00.000Z"), // 21:00 IST on 2026-12-17
      timezone: "Asia/Kolkata",
    });

    expect(mocks.getDailyBriefByDate).toHaveBeenCalledWith("u1", "evening", "2026-12-18");
    expect(result).toEqual(existingPayload);
  });

  it("parses stringified JSONB brief payloads safely", () => {
    const raw = JSON.stringify({
      schemaVersion: 2,
      kind: "morning",
      forDate: "2026-12-17",
      generatedAt: "2026-12-17T01:30:00.000Z",
      isEmptyDay: true,
      pushSummary: "Summary",
    });
    const parsed = parseStoredBriefPayload(raw);
    expect(parsed).not.toBeNull();
    expect((parsed as BriefPayloadV2).schemaVersion).toBe(2);
  });
});
