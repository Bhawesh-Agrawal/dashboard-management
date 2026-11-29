import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { getCurrentUserId } from "@/lib/auth";
import { getTripById } from "@/features/tickets/lib/queries";
import { TripDetailClient } from "@/features/tickets/components/trip-detail-client";

export const revalidate = 0;

export default async function TripDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const [{ id }, userId] = await Promise.all([params, getCurrentUserId()]);
  const trip = await getTripById(userId, id);
  if (!trip) notFound();

  const passengers = Array.isArray(trip.passengers)
    ? trip.passengers.filter((p): p is string => typeof p === "string")
    : [];

  return (
    <div className="space-y-6">
      <PageHeader title={trip.title} subtitle="Trip itinerary and ticket details" backHref="/trips" />
      <TripDetailClient
        trip={{
          id: trip.id,
          kind: trip.kind,
          title: trip.title,
          bookingRef: trip.bookingRef,
          passengers,
          notes: trip.notes,
          status: trip.status,
          segments: trip.segments.map((s) => ({
            id: s.id,
            order: s.order,
            carrier: s.carrier,
            number: s.number,
            originCode: s.originCode,
            originName: s.originName,
            originCity: s.originCity,
            destCode: s.destCode,
            destName: s.destName,
            destCity: s.destCity,
            departAtIso: s.departAt.toISOString(),
            arriveAtIso: s.arriveAt.toISOString(),
            departTz: s.departTz,
            arriveTz: s.arriveTz,
            terminalDep: s.terminalDep,
            gateDep: s.gateDep,
            terminalArr: s.terminalArr,
            seat: s.seat,
            cabin: s.cabin,
          })),
          files: trip.files,
        }}
      />
    </div>
  );
}
