import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { getUserPrefs, invalidateUserPrefs } from "@/lib/user-prefs";

/**
 * Returns the configured timezone for a user, falling back to "Asia/Kathmandu".
 */
export async function getUserTimezone(userId?: string): Promise<string> {
  const prefs = await getUserPrefs(userId);
  return prefs.timezone;
}

/**
 * Sets the configured timezone for a user in their daily summary preferences.
 */
export async function setUserTimezone(timezone: string, userId?: string): Promise<void> {
  const targetUserId = userId || (await getCurrentUserId());
  if (!targetUserId) return;

  await prisma.notificationPreference.upsert({
    where: {
      userId_type: {
        userId: targetUserId,
        type: "daily_summary",
      },
    },
    update: { timezone },
    create: {
      userId: targetUserId,
      type: "daily_summary",
      timezone,
    },
  });
  invalidateUserPrefs(targetUserId);
}
