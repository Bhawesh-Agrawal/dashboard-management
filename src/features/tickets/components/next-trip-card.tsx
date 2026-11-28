"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Plane, Ticket, Plus } from "lucide-react";
import type { NextTripSummary } from "@/features/tickets/lib/queries";
import { saveDocumentOffline, isDocumentCached } from "@/lib/pdf/offline-cache";

function formatTripLocal(iso: string, tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

export function NextTripCard({ nextTrip }: { nextTrip: NextTripSummary | null }) {
  useEffect(() => {
    if (!nextTrip?.fileId) return;
    const fileId = nextTrip.fileId;
    const fileUrl = `/api/tickets/${fileId}/file`;
    void isDocumentCached(fileUrl).then((cached) => {
      if (!cached) {
        void saveDocumentOffline(fileId, fileUrl).catch(() => {});
      }
    });
  }, [nextTrip?.fileId]);

  if (!nextTrip) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="rounded-lg bg-primary/10 p-2 text-primary shrink-0">
            <Plane className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">No upcoming trips</p>
            <p className="text-xs text-muted-foreground truncate">
              Upload a flight, train, or bus ticket for offline access
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Link
            href="/trips/new"
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add ticket
          </Link>
        </div>
      </div>
    );
  }

  const seg = nextTrip.segment;
  const route = `${seg.originCode || seg.originCity} → ${seg.destCode || seg.destCity}`;

  return (
    <div
      className={`rounded-xl border p-4 space-y-3 ${
        nextTrip.isWithin24h
          ? "border-primary bg-primary/5"
          : "border-border bg-card"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="rounded-lg bg-primary/10 p-2 text-primary shrink-0">
            <Plane className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-semibold text-foreground">{route}</span>
              {seg.number && (
                <span className="text-xs font-medium text-muted-foreground">
                  {seg.carrier ? `${seg.carrier} ` : ""}
                  {seg.number}
                </span>
              )}
              {nextTrip.isWithin24h && (
                <span className="rounded bg-primary px-1.5 py-0.5 text-[11px] font-medium text-primary-foreground">
                  Departing soon
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {formatTripLocal(seg.departAtIso, seg.departTz)} ({seg.departTz})
              {seg.terminalDep ? ` · Terminal ${seg.terminalDep}` : ""}
              {seg.gateDep ? ` · Gate ${seg.gateDep}` : ""}
              {seg.seat ? ` · Seat ${seg.seat}` : ""}
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={`/trips/${nextTrip.tripId}/ticket`}
          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground hover:opacity-90 transition-opacity"
        >
          <Ticket className="h-3.5 w-3.5" />
          Open ticket
        </Link>
        <Link
          href={`/trips/${nextTrip.tripId}`}
          className="min-h-[44px] inline-flex items-center rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors"
        >
          Trip details
        </Link>
        <Link
          href="/trips"
          className="min-h-[44px] inline-flex items-center px-2 py-2 text-xs text-muted-foreground hover:text-foreground"
        >
          All trips
        </Link>
      </div>
    </div>
  );
}
