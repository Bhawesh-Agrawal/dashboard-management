import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireDsaUserId: vi.fn(),
  problemFindUnique: vi.fn(),
  problemFindFirst: vi.fn(),
  problemCreate: vi.fn(),
  topicFindMany: vi.fn(),
  topicCreate: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../ownership", () => ({
  requireDsaUserId: mocks.requireDsaUserId,
  assertDsaProblemOwner: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    dsaProblem: {
      findUnique: mocks.problemFindUnique,
      findFirst: mocks.problemFindFirst,
      create: mocks.problemCreate,
    },
    dsaTopic: {
      findMany: mocks.topicFindMany,
      create: mocks.topicCreate,
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        dsaTopic: {
          findMany: mocks.topicFindMany,
          create: mocks.topicCreate,
        },
        dsaProblem: {
          findFirst: mocks.problemFindFirst,
          create: mocks.problemCreate,
        },
      }),
  },
}));

import { createDsaProblem } from "../problem-actions";

describe("createDsaProblem", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireDsaUserId.mockResolvedValue("u1");
    mocks.problemFindUnique.mockResolvedValue(null);
    mocks.topicFindMany.mockResolvedValue([{ id: "t1", name: "Hashing", order: 1 }]);
    mocks.problemFindFirst.mockResolvedValue({ orderInTopic: 3 });
    mocks.problemCreate.mockResolvedValue({ id: "p-new" });
  });

  it("creates a single problem in an existing topic with inferred platform and auto order", async () => {
    const res = await createDsaProblem({
      topicName: "Hashing",
      subtopic: "Hash Maps",
      title: "Group Anagrams",
      difficulty: "medium",
      sourceUrl: "https://leetcode.com/problems/group-anagrams/",
      platform: "",
      platformId: "49",
      tags: ["hash-map", "sorting"],
      importKey: "leetcode-49",
    });

    expect(res).toEqual({ ok: true, problemId: "p-new" });
    expect(mocks.problemCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "u1",
          topicId: "t1",
          title: "Group Anagrams",
          platform: "leetcode",
          platformId: "49",
          orderInTopic: 4,
          importKey: "leetcode-49",
          archived: false,
        }),
      })
    );
  });

  it("rejects duplicate importKey without modifying existing problems", async () => {
    mocks.problemFindUnique.mockResolvedValue({ id: "p-existing", archived: false });

    const res = await createDsaProblem({
      topicName: "Hashing",
      subtopic: "",
      title: "Group Anagrams",
      difficulty: "medium",
      sourceUrl: "",
      platform: "",
      platformId: null,
      tags: [],
      importKey: "leetcode-49",
    });

    expect(res.ok).toBe(false);
    expect(mocks.problemCreate).not.toHaveBeenCalled();
  });
});
