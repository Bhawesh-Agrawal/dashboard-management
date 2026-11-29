import { describe, it, expect, vi, beforeEach } from "vitest";

const findUniqueMock = vi.fn().mockResolvedValue(null);
const findManyMock = vi.fn().mockResolvedValue([]);

vi.mock("@/lib/prisma", () => ({
  prisma: {
    userDashboardPreference: {
      findUnique: (...args: unknown[]) => findUniqueMock(...args),
    },
    notificationPreference: {
      findMany: (...args: unknown[]) => findManyMock(...args),
    },
  },
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUserId: vi.fn().mockResolvedValue("user-prefs-1"),
}));

import { getUserPrefs, invalidateUserPrefs } from "../user-prefs";

describe("getUserPrefs (C4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateUserPrefs();
  });

  it("loads dashboard and notification prefs in a single pass and caches for 60s", async () => {
    findUniqueMock.mockResolvedValueOnce({
      widgetOrder: ["TopThree"],
      hiddenWidgets: [],
      accentColor: "#123456",
      themeMode: "dark",
    });
    findManyMock.mockResolvedValueOnce([
      { type: "daily_summary", timezone: "Asia/Kolkata" },
      { type: "morning_brief", enabled: true, dailySummaryTime: "07:30", locationName: "Delhi", locationLat: 28.6, locationLon: 77.2 },
    ]);

    const first = await getUserPrefs("user-prefs-1");
    expect(first.timezone).toBe("Asia/Kolkata");
    expect(first.weatherLocation.name).toBe("Delhi");
    expect(first.dashboardLayout.accentColor).toBe("#123456");

    // Second call hits 60s cache — no extra DB calls
    const second = await getUserPrefs("user-prefs-1");
    expect(second.timezone).toBe("Asia/Kolkata");
    expect(findUniqueMock).toHaveBeenCalledTimes(1);
    expect(findManyMock).toHaveBeenCalledTimes(1);

    // Invalidating clears cache
    invalidateUserPrefs("user-prefs-1");
    await getUserPrefs("user-prefs-1");
    expect(findUniqueMock).toHaveBeenCalledTimes(2);
  });
});
