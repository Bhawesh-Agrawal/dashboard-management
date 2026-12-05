import CalendarPageClient from "@/features/calendar/components/calendar-page-client";
import { getCurrentUserId } from "@/lib/auth";
import { DEFAULT_TIMEZONE } from "@/lib/timezone";
import { getUserTimezone } from "@/lib/timezone-server";

export const revalidate = 0;

export default async function CalendarPage() {
  let userTimezone = DEFAULT_TIMEZONE;
  try {
    const userId = await getCurrentUserId();
    userTimezone = await getUserTimezone(userId);
  } catch {
    userTimezone = DEFAULT_TIMEZONE;
  }

  return (
    <div>
      <CalendarPageClient userTimezone={userTimezone} />
    </div>
  );
}
