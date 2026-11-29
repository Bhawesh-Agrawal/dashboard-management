import { PageHeader } from "@/components/shared/page-header";
import { getCurrentUserId } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getUserTimezone } from "@/lib/timezone-server";
import { getTicketAiConsentAction } from "@/features/tickets/lib/consent-actions";
import { TripReviewClient } from "@/features/tickets/components/trip-review-client";

export const revalidate = 0;

export default async function NewTripPage({
  searchParams,
}: {
  searchParams: Promise<{ fileId?: string }>;
}) {
  const [userId, consent, userTimezone, resolvedParams] = await Promise.all([
    getCurrentUserId(),
    getTicketAiConsentAction(),
    getUserTimezone(),
    searchParams,
  ]);

  let initialFile: { id: string; fileName: string; mimeType: string } | null = null;
  if (resolvedParams.fileId) {
    const f = await prisma.tripFile.findFirst({
      where: { id: resolvedParams.fileId, userId },
      select: { id: true, fileName: true, mime: true },
    });
    if (f) initialFile = { id: f.id, fileName: f.fileName, mimeType: f.mime };
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Add Ticket & Trip"
        subtitle="Upload a PDF or image ticket, review the extracted itinerary, and add it to your calendar"
        backHref="/trips"
      />
      <TripReviewClient
        initialConsentEnabled={consent.ticketAiEnabled}
        initialConsentAt={consent.ticketAiConsentAt}
        userTimezone={userTimezone}
        initialFile={initialFile}
      />
    </div>
  );
}
