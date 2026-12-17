import { describe, expect, it, vi, beforeEach } from "vitest";

const { dispatchMock, state } = vi.hoisted(() => ({
  dispatchMock: vi.fn(async () => ({
    sent: 1,
    deliveredPushes: 1,
    skippedDedup: 0,
    skippedDisabled: 0,
    skippedQuietHours: 0,
    skippedNoSubscription: 0,
    removedSubscriptions: 0,
    failed: 0,
  })),
  state: {
    partnership: {
      requesterUserId: "user-a",
      partnerUserId: "user-b",
    } as { requesterUserId: string; partnerUserId: string | null } | null,
    starterProfile: { displayName: "Bhawesh", shareLiveFocus: true } as {
      displayName: string;
      shareLiveFocus: boolean;
    } | null,
    recipientProfile: { appMode: "partner_lite", timezone: "Asia/Kolkata" } as {
      appMode: "full" | "partner_lite";
      timezone: string;
    } | null,
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    partnership: {
      findFirst: vi.fn(async () => state.partnership),
    },
    personProfile: {
      findUnique: vi.fn(async ({ where }: { where: { ownerUserId_slot: { ownerUserId: string } } }) => {
        if (where.ownerUserId_slot.ownerUserId === "user-a") return state.starterProfile;
        if (where.ownerUserId_slot.ownerUserId === "user-b") return state.recipientProfile;
        return null;
      }),
    },
  },
}));

vi.mock("@/features/notifications/lib/engine", () => ({
  buildDedupKey: (type: string, entityId: string, date: string) =>
    `${type}:${entityId}:${date}`,
  dispatchNotifications: dispatchMock,
}));

import { notifyPartnerFocusStarted } from "../push-notifications";

describe("notifyPartnerFocusStarted", () => {
  beforeEach(() => {
    dispatchMock.mockClear();
    state.partnership = { requesterUserId: "user-a", partnerUserId: "user-b" };
    state.starterProfile = { displayName: "Bhawesh", shareLiveFocus: true };
    state.recipientProfile = { appMode: "partner_lite", timezone: "Asia/Kolkata" };
  });

  it("dispatches a partner_live_focus push notification to the partner", async () => {
    await notifyPartnerFocusStarted({
      starterUserId: "user-a",
      sessionId: "sess-1",
      sessionTitle: "Graph BFS",
      mode: "pomodoro",
      shareWithPartner: true,
    });

    expect(dispatchMock).toHaveBeenCalledTimes(1);
    const [candidates] = dispatchMock.mock.calls[0] as unknown as [
      Array<{ userId: string; type: string; url: string; title: string; body: string }>
    ];
    expect(candidates[0]).toMatchObject({
      userId: "user-b",
      type: "partner_live_focus",
      url: "/p/focus",
      title: "Bhawesh started focusing",
      body: "Pomodoro: Graph BFS",
    });
  });

  it("skips dispatching when shareLiveFocus is disabled", async () => {
    state.starterProfile = { displayName: "Bhawesh", shareLiveFocus: false };
    await notifyPartnerFocusStarted({
      starterUserId: "user-a",
      sessionId: "sess-2",
      sessionTitle: "Private work",
      mode: "stopwatch",
      shareWithPartner: true,
    });

    expect(dispatchMock).not.toHaveBeenCalled();
  });
});
