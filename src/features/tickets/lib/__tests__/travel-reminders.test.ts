import { describe, expect, it, vi, beforeEach } from "vitest";
import { generateTravelReminderCandidates } from "@/features/notifications/lib/scheduler";

const { findManyMock } = vi.hoisted(() => ({
  findManyMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    tripSegment: {
      findMany: findManyMock,
    },
  },
}));

describe("travel reminders scheduler", () => {
  beforeEach(() => {
    findManyMock.mockReset();
  });

  it("emits travel_checkin and travel_leave across 12 hourly/15-min ticks without leaking bookingRef", async () => {
    const departAt = new Date("2026-12-18T10:00:00Z");
    findManyMock.mockResolvedValue([
      {
        id: "seg-1",
        tripId: "trip-1",
        carrier: "IndiGo",
        number: "6E1152",
        originCode: "KTM",
        originCity: "Kathmandu",
        destCode: "DEL",
        destCity: "New Delhi",
        departAt,
        terminalDep: "I",
        trip: { id: "trip-1", kind: "flight", title: "KTM → DEL" },
      },
    ]);

    const emittedTypes: string[] = [];
    const dedupKeys = new Set<string>();

    // Simulate 12 ticks: T-25h, T-24h (checkin), T-18h, ..., T-3h, T-2h45m (leave for 120+45=165m), T-2h, ...
    const offsetsMinutes = [
      -25 * 60,
      -24 * 60 + 2, // checkin window
      -18 * 60,
      -12 * 60,
      -6 * 60,
      -4 * 60,
      -180,
      -165 + 3, // leave window (120 + 45 = 165m before)
      -150,
      -120,
      -60,
      -30,
    ];

    for (const offsetMin of offsetsMinutes) {
      const tickNow = new Date(departAt.getTime() + offsetMin * 60_000);
      const cands = await generateTravelReminderCandidates("user-1", tickNow, "Asia/Kathmandu", {
        checkinHours: 24,
        airportBufferMinutes: 120,
        travelToAirportMinutes: 45,
        travelNotifications: true,
        ignoreQuietHoursForTravel: true,
      });
      for (const c of cands) {
        emittedTypes.push(c.type);
        dedupKeys.add(c.dedupKey);
        expect(c.url).toBe("/trips/trip-1/ticket");
        expect(c.title).not.toContain("PNR");
        expect(c.body).not.toContain("PNR");
        expect(c.data?.ignoreQuietHours).toBe(true);
      }
    }

    expect(emittedTypes).toEqual(["travel_checkin", "travel_leave"]);
    expect(Array.from(dedupKeys)).toEqual([
      "travel_checkin:seg-1:2026-12-18",
      "travel_leave:seg-1:2026-12-18",
    ]);
  });

  it("uses 45m base buffer for train/bus instead of 120m airport buffer", async () => {
    const departAt = new Date("2026-12-18T10:00:00Z");
    findManyMock.mockResolvedValue([
      {
        id: "seg-train",
        tripId: "trip-2",
        carrier: "IRCTC",
        number: "12301",
        originCode: "",
        originCity: "Howrah",
        destCode: "",
        destCity: "New Delhi",
        departAt,
        terminalDep: null,
        trip: { id: "trip-2", kind: "train", title: "Howrah → New Delhi" },
      },
    ]);

    // 45 + min(45, 30) = 75m before
    const tickAtLeave = new Date(departAt.getTime() - 75 * 60_000 + 60_000);
    const cands = await generateTravelReminderCandidates("user-1", tickAtLeave, "Asia/Kolkata", {
      airportBufferMinutes: 120,
      travelToAirportMinutes: 45,
      travelNotifications: true,
    });

    expect(cands).toHaveLength(1);
    expect(cands[0].type).toBe("travel_leave");
    expect(cands[0].title).toContain("Time to leave: 12301");
  });
});
