import { describe, it, expect, vi, beforeEach } from "vitest";
import { getDsaDueSummary } from "../summary";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    dsaSettings: { findUnique: vi.fn() },
    dsaProblem: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

describe("getDsaDueSummary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns unconfigured when neither settings nor active problems exist", async () => {
    (prisma.dsaSettings.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    (prisma.dsaProblem.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    (prisma.dsaProblem.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const res = await getDsaDueSummary(
      "user-1",
      new Date("2026-04-10T10:00:00.000Z"),
      "UTC"
    );

    expect(res).toEqual({
      isConfigured: false,
      dueToday: 0,
      overdue: 0,
      topOverdue: [],
    });
  });

  it("queries only due/overdue problems bounded by today's date", async () => {
    (prisma.dsaSettings.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "set-1",
    });
    (prisma.dsaProblem.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "p1",
    });
    (prisma.dsaProblem.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: "p1",
        topicId: "t1",
        subtopic: "Arrays",
        title: "Two Sum",
        difficulty: "easy",
        sourceUrl: "",
        archived: false,
        lastClassification: "independent",
        intervalDays: 3,
        consecutiveIndependent: 1,
        nextRevisionDate: new Date("2026-04-08T00:00:00.000Z"),
        manualNextRevisionDate: null,
        topic: { name: "Arrays" },
        attempts: [],
      },
      {
        id: "p2",
        topicId: "t1",
        subtopic: "Arrays",
        title: "Best Time to Buy",
        difficulty: "easy",
        sourceUrl: "",
        archived: false,
        lastClassification: "independent",
        intervalDays: 1,
        consecutiveIndependent: 1,
        nextRevisionDate: new Date("2026-04-10T00:00:00.000Z"),
        manualNextRevisionDate: null,
        topic: { name: "Arrays" },
        attempts: [],
      },
    ]);

    const res = await getDsaDueSummary(
      "user-1",
      new Date("2026-04-10T10:00:00.000Z"),
      "UTC"
    );

    expect(prisma.dsaProblem.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "user-1",
          archived: false,
          OR: [
            { manualNextRevisionDate: { lte: new Date("2026-04-10T00:00:00.000Z") } },
            {
              manualNextRevisionDate: null,
              nextRevisionDate: { lte: new Date("2026-04-10T00:00:00.000Z") },
            },
          ],
        }),
      })
    );
    expect(res.isConfigured).toBe(true);
    expect(res.overdue).toBe(1);
    expect(res.dueToday).toBe(1);
    expect(res.topOverdue).toEqual(["Two Sum"]);
  });
});
