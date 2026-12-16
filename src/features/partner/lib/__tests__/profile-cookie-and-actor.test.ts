import { describe, expect, it, vi, beforeEach } from "vitest";

const { mockFindUnique } = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    personProfile: {
      findUnique: mockFindUnique,
      upsert: vi.fn(),
    },
    partnership: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUserId: vi.fn().mockResolvedValue("user-1"),
}));

import { getPrimaryAppMode } from "../actor";

describe("Partner actor appMode resolution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("defaults to full mode when no profile exists yet", async () => {
    mockFindUnique.mockResolvedValue(null);
    const mode = await getPrimaryAppMode("user-1");
    expect(mode).toBe("full");
  });

  it("returns partner_lite when the user profile is configured for personal-lite mode", async () => {
    mockFindUnique.mockResolvedValue({ appMode: "partner_lite" });
    const mode = await getPrimaryAppMode("user-2");
    expect(mode).toBe("partner_lite");
  });
});
