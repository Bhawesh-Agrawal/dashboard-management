import { describe, it, expect, vi, beforeEach } from "vitest";

const buildStateSnapshotMock = vi.fn().mockResolvedValue({
  timezone: "Asia/Kathmandu",
  nowIso: "2026-11-29T12:00:00Z",
  activeSemester: "Fall 2026",
  courses: ["CS301"],
});

vi.mock("../runner", () => ({
  buildStateSnapshot: (...args: unknown[]) => buildStateSnapshotMock(...args),
}));

import { getCachedStateSnapshot, clearSnapshotCache } from "../snapshot-cache";

describe("Assistant snapshot cache (C12)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearSnapshotCache();
  });

  it("caches state snapshot for 5 minutes per user/conversation", async () => {
    const s1 = await getCachedStateSnapshot("u1", "c1");
    const s2 = await getCachedStateSnapshot("u1", "c1");
    expect(s1).toEqual(s2);
    expect(buildStateSnapshotMock).toHaveBeenCalledTimes(1);

    // Different conversation triggers fresh snapshot
    await getCachedStateSnapshot("u1", "c2");
    expect(buildStateSnapshotMock).toHaveBeenCalledTimes(2);
  });
});
