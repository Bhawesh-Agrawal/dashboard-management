import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FetchedGoogleEvent } from "@/features/calendar/lib/google-calendar";

const mocks = vi.hoisted(() => ({
  tripFindMany: vi.fn(),
  tripCreate: vi.fn(),
  segmentFindMany: vi.fn(),
  segmentCreate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    trip: {
      findMany: mocks.tripFindMany,
      create: mocks.tripCreate,
    },
    tripSegment: {
      findMany: mocks.segmentFindMany,
      create: mocks.segmentCreate,
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        trip: { create: mocks.tripCreate },
        tripSegment: { create: mocks.segmentCreate },
      }),
  },
}));

import {
  buildGcalClientRequestId,
  detectTravelFromGoogleEvent,
  syncDetectedTravelFromGoogleEvents,
} from "../gcal-travel-sync";

function makeGoogleEvent(overrides: Partial<FetchedGoogleEvent> = {}): FetchedGoogleEvent {
  return {
    id: "acc1-primary-evt1",
    title: "Train to New Delhi",
    start: new Date("2026-12-20T06:30:00.000Z"),
    end: new Date("2026-12-20T14:15:00.000Z"),
    isAllDay: false,
    location: "Howrah Jn",
    description: "IRCTC Train 12301\nPNR: 4512345678\nCoach B2, Berth 24",
    htmlLink: "https://calendar.google.com/event?eid=1",
    isBirthday: false,
    calendarId: "primary",
    calendarName: "Personal",
    calendarColor: null,
    accountEmail: "user@example.com",
    ...overrides,
  };
}

describe("Google Calendar travel detection & Tickets sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.tripFindMany.mockResolvedValue([]);
    mocks.segmentFindMany.mockResolvedValue([]);
    mocks.tripCreate.mockImplementation(async ({ data }) => ({
      id: "trip-created-1",
      title: data.title,
      kind: data.kind,
    }));
    mocks.segmentCreate.mockResolvedValue({ id: "seg-1" });
  });

  it("detects Gmail-style train bookings with route, train number, PNR, and seat/berth", () => {
    const detected = detectTravelFromGoogleEvent(makeGoogleEvent(), "Asia/Kolkata");
    expect(detected).not.toBeNull();
    expect(detected!.kind).toBe("train");
    expect(detected!.title).toBe("Train: Howrah Jn → New Delhi");
    expect(detected!.number).toBe("12301");
    expect(detected!.carrier).toBe("IRCTC");
    expect(detected!.bookingRef).toBe("4512345678");
    expect(detected!.seat).toBe("B2-24");
  });

  it("detects flight and bus bookings", () => {
    const flight = detectTravelFromGoogleEvent(
      makeGoogleEvent({
        id: "acc1-primary-flight1",
        title: "Flight from DEL to BOM (AI 805)",
        location: "Indira Gandhi International Airport",
        description: "Terminal 3\nConfirmation: XYZ789",
      }),
      "Asia/Kolkata"
    );
    expect(flight).not.toBeNull();
    expect(flight!.kind).toBe("flight");
    expect(flight!.originCode).toBe("DEL");
    expect(flight!.destCode).toBe("BOM");
    expect(flight!.number).toBe("AI 805");
    expect(flight!.terminalDep).toBe("3");

    const bus = detectTravelFromGoogleEvent(
      makeGoogleEvent({
        id: "acc1-primary-bus1",
        title: "Bus to Pune",
        location: "Mumbai",
        description: "RedBus booking",
      }),
      "Asia/Kolkata"
    );
    expect(bus).not.toBeNull();
    expect(bus!.kind).toBe("bus");
    expect(bus!.originCity).toBe("Mumbai");
    expect(bus!.destCity).toBe("Pune");
  });

  it("rejects non-travel events and birthdays to prevent false positives", () => {
    expect(
      detectTravelFromGoogleEvent(
        makeGoogleEvent({ title: "ML model training session", description: null })
      )
    ).toBeNull();
    expect(
      detectTravelFromGoogleEvent(
        makeGoogleEvent({ title: "Flight simulator club", description: null })
      )
    ).toBeNull();
    expect(
      detectTravelFromGoogleEvent(
        makeGoogleEvent({ title: "USB bus debugging", description: null })
      )
    ).toBeNull();
    expect(
      detectTravelFromGoogleEvent(
        makeGoogleEvent({ title: "Train to Delhi", isBirthday: true })
      )
    ).toBeNull();
    expect(
      detectTravelFromGoogleEvent(
        makeGoogleEvent({ title: "Train to Delhi", isAllDay: true, description: null })
      )
    ).toBeNull();
  });

  it("skips DB writes completely when no travel events are detected", async () => {
    const res = await syncDetectedTravelFromGoogleEvents(
      "u1",
      [makeGoogleEvent({ title: "Algorithms lecture", description: null })],
      "Asia/Kolkata"
    );
    expect(res).toEqual([]);
    expect(mocks.tripFindMany).not.toHaveBeenCalled();
    expect(mocks.tripCreate).not.toHaveBeenCalled();
  });

  it("creates Trip + TripSegment once and stays idempotent on subsequent syncs", async () => {
    const event = makeGoogleEvent();
    const expectedClientReqId = buildGcalClientRequestId(event.id);

    const first = await syncDetectedTravelFromGoogleEvents("u1", [event], "Asia/Kolkata");
    expect(first).toHaveLength(1);
    expect(mocks.tripCreate).toHaveBeenCalledTimes(1);
    expect(mocks.segmentCreate).toHaveBeenCalledTimes(1);

    // Second sync: clientRequestId already exists in DB
    mocks.tripFindMany.mockResolvedValueOnce([{ clientRequestId: expectedClientReqId }]);
    const second = await syncDetectedTravelFromGoogleEvents("u1", [event], "Asia/Kolkata");
    expect(second).toEqual([]);
    expect(mocks.tripCreate).toHaveBeenCalledTimes(1);
  });

  it("does not duplicate an existing manually added trip departing at the same time", async () => {
    const event = makeGoogleEvent();
    mocks.segmentFindMany.mockResolvedValueOnce([
      {
        departAt: new Date("2026-12-20T06:45:00.000Z"),
        trip: { kind: "train" },
      },
    ]);

    const res = await syncDetectedTravelFromGoogleEvents("u1", [event], "Asia/Kolkata");
    expect(res).toEqual([]);
    expect(mocks.tripCreate).not.toHaveBeenCalled();
  });
});
