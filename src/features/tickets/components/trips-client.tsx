"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Plane, Plus, Ticket, Calendar } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { useTripsLocal } from "@/lib/sync/read-hooks";

function formatSegDate(iso: string, tz: string): string {
  const date = new Date(iso);
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace("T", " ");
  }
}

export function TripsClient() {
  const { trips, segments } = useTripsLocal();
  const [mountNowMs] = useState(() => Date.now());

  const { upcoming, pastOrCancelled } = useMemo(() => {
    const segsByTrip = new Map<string, typeof segments>();
    for (const seg of segments) {
      const list = segsByTrip.get(seg.tripId) ?? [];
      list.push(seg);
      segsByTrip.set(seg.tripId, list);
    }

    const enriched = trips.map((t) => ({
      ...t,
      segments: (segsByTrip.get(t.id) ?? []).sort((a, b) => a.order - b.order),
    }));

    const cutoffMs = mountNowMs - 2 * 60 * 60_000;
    const up = enriched.filter(
      (t) =>
        t.status === "active" &&
        t.segments.some((s) => new Date(s.arriveAt).getTime() >= cutoffMs)
    );
    const upSet = new Set(up.map((t) => t.id));
    const past = enriched.filter((t) => !upSet.has(t.id));

    return { upcoming: up, pastOrCancelled: past };
  }, [trips, segments, mountNowMs]);

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          title="Trips & Tickets"
          subtitle="Offline ticket wallet and travel schedule"
        />
        <Link
          href="/trips/new"
          className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 transition-opacity"
        >
          <Plus className="h-4 w-4" />
          Add ticket
        </Link>
      </div>

      {trips.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center space-y-3">
          <div className="mx-auto w-fit rounded-full bg-primary/10 p-3 text-primary">
            <Plane className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-foreground">No trips saved yet</h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            Upload a flight, train, or bus ticket PDF to add it to your calendar and keep it
            available offline.
          </p>
          <Link
            href="/trips/new"
            className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            <Plus className="h-4 w-4" />
            Upload first ticket
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          {upcoming.length > 0 && (
            <section className="space-y-3">
              <h2 className="section-label">Upcoming</h2>
              <div className="space-y-3">
                {upcoming.map((trip) => {
                  const first = trip.segments[0];
                  return (
                    <div
                      key={trip.id}
                      className="rounded-xl border border-border bg-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <Plane className="h-4 w-4 text-primary shrink-0" />
                          <Link
                            href={`/trips/${trip.id}`}
                            prefetch={false}
                            className="text-sm font-semibold text-foreground hover:underline truncate"
                          >
                            {trip.title}
                          </Link>
                        </div>
                        {first && (
                          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 shrink-0" />
                            <span>
                              {formatSegDate(first.departAt, first.departTz)} ·{" "}
                              {trip.segments.length} leg
                              {trip.segments.length === 1 ? "" : "s"}
                            </span>
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Link
                          href={`/trips/${trip.id}/ticket`}
                          prefetch={false}
                          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground"
                        >
                          <Ticket className="h-3.5 w-3.5" />
                          Open ticket
                        </Link>
                        <Link
                          href={`/trips/${trip.id}`}
                          prefetch={false}
                          className="min-h-[44px] inline-flex items-center rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground"
                        >
                          Details
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {pastOrCancelled.length > 0 && (
            <section className="space-y-3">
              <h2 className="section-label">Past & Cancelled</h2>
              <div className="space-y-2">
                {pastOrCancelled.map((trip) => {
                  const first = trip.segments[0];
                  return (
                    <Link
                      key={trip.id}
                      href={`/trips/${trip.id}`}
                      prefetch={false}
                      className="block rounded-xl border border-border bg-card/60 p-3.5 hover:bg-card transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-foreground truncate">
                          {trip.title}
                        </span>
                        <span className="text-xs text-muted-foreground capitalize">
                          {trip.status}
                        </span>
                      </div>
                      {first && (
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {formatSegDate(first.departAt, first.departTz)}
                        </p>
                      )}
                    </Link>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
