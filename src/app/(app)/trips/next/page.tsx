import { redirect } from "next/navigation";
import { getCurrentUserId } from "@/lib/auth";
import { getNextUpcomingTrip } from "@/features/tickets/lib/queries";

export const revalidate = 0;

export default async function NextTripRedirectPage() {
  const userId = await getCurrentUserId();
  const next = await getNextUpcomingTrip(userId, new Date(), 14);
  if (next) {
    redirect(`/trips/${next.tripId}/ticket`);
  }
  redirect("/trips");
}
