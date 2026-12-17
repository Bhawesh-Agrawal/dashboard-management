import { describe, expect, it } from "vitest";
import {
  isOwnedByCurrentUser,
  type PersonalOwnershipScope,
} from "../hooks";

describe("Personal Dexie ownership isolation", () => {
  const scope: PersonalOwnershipScope = {
    activeUserId: "user-owner-1",
    excludedProfileIds: new Set(["profile-single-partner"]),
  };

  it("keeps owner rows and locally created unsynced rows (userId = null)", () => {
    expect(
      isOwnedByCurrentUser(
        { userId: "user-owner-1", profileId: "profile-owner-primary" },
        scope
      )
    ).toBe(true);

    expect(
      isOwnedByCurrentUser({ userId: null, profileId: null }, scope)
    ).toBe(true);
  });

  it("excludes two-account partner rows even when partner profileId is not in excludedProfileIds", () => {
    // In two-account mode, partner's profile has slot="primary" on their account,
    // so only userId distinguishes their hydrated rows from the owner's rows.
    expect(
      isOwnedByCurrentUser(
        { userId: "user-partner-2", profileId: "profile-partner-account-primary" },
        scope
      )
    ).toBe(false);

    expect(
      isOwnedByCurrentUser(
        { userId: "user-partner-2", profileId: null },
        scope
      )
    ).toBe(false);
  });

  it("excludes single-account partner profile rows sharing owner userId", () => {
    expect(
      isOwnedByCurrentUser(
        { userId: "user-owner-1", profileId: "profile-single-partner" },
        scope
      )
    ).toBe(false);
  });
});
