import { notFound } from "next/navigation";
import { getCurrentUserId } from "@/lib/auth";
import { getTripById } from "@/features/tickets/lib/queries";
import { FullscreenTicketViewer } from "@/features/tickets/components/fullscreen-ticket-viewer";

export const revalidate = 0;

export default async function FullscreenTicketPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, userId] = await Promise.all([params, getCurrentUserId()]);
  const trip = await getTripById(userId, id);
  if (!trip) notFound();

  const first = trip.segments[0];
  const file = trip.files[0] ?? null;
  const segmentLabel = first
    ? [
        first.number || null,
        first.terminalDep ? `Terminal ${first.terminalDep}` : null,
        first.gateDep ? `Gate ${first.gateDep}` : null,
        first.seat ? `Seat ${first.seat}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : trip.kind;

  return (
    <FullscreenTicketViewer
      tripId={trip.id}
      title={trip.title}
      bookingRef={trip.bookingRef}
      segmentLabel={segmentLabel}
      fileId={file?.id ?? null}
      fileMime={file?.mime ?? null}
    />
  );
}
