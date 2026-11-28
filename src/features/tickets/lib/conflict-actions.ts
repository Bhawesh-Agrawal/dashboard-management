"use server";

import { getCurrentUserId } from "@/lib/auth";
import { getUserTimezone } from "@/lib/timezone-server";
import { prisma } from "@/lib/prisma";
import {
  detectTripConflicts,
  type ConflictSegmentInput,
  type TripConflict,
} from "./conflicts";

export async function checkTripConflictsAction(
  segments: ConflictSegmentInput[]
): Promise<TripConflict[]> {
  const userId = await getCurrentUserId();
  const [tz, pref] = await Promise.all([
    getUserTimezone(),
    prisma.userDashboardPreference.findUnique({
      where: { userId },
      select: { airportBufferMinutes: true, travelToAirportMinutes: true },
    }),
  ]);
  return detectTripConflicts(userId, segments, {
    userTimezone: tz,
    airportBufferMinutes: pref?.airportBufferMinutes,
    travelToAirportMinutes: pref?.travelToAirportMinutes,
  });
}
