"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Plane,
  Ticket,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import {
  cancelTripAction,
  deleteTripAction,
  updateTripAction,
} from "@/features/tickets/lib/trip-actions";
import { isDocumentCached, saveDocumentOffline } from "@/lib/pdf/offline-cache";
import { db } from "@/lib/sync/db";
import { syncDexieAfterServerAction } from "@/lib/sync/local-mutations";

export interface TripDetailData {
  id: string;
  kind: string;
  title: string;
  bookingRef: string | null;
  passengers: string[];
  notes: string | null;
  status: string;
  segments: Array<{
    id: string;
    order: number;
    carrier: string;
    number: string;
    originCode: string;
    originName: string;
    originCity: string;
    destCode: string;
    destName: string;
    destCity: string;
    departAtIso: string;
    arriveAtIso: string;
    departTz: string;
    arriveTz: string;
    terminalDep: string | null;
    gateDep: string | null;
    terminalArr: string | null;
    seat: string | null;
    cabin: string | null;
  }>;
  files: Array<{
    id: string;
    fileName: string;
    mime: string;
    size: number;
  }>;
}

function formatInTz(iso: string, tz: string): string {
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

export function TripDetailClient({ trip }: { trip: TripDetailData }) {
  const router = useRouter();
  const [revealRef, setRevealRef] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [savingOffline, setSavingOffline] = useState(false);
  const [pending, startTransition] = useTransition();

  const [segEdits, setSegEdits] = useState<
    Record<string, { seat: string; gateDep: string; terminalDep: string }>
  >(() =>
    Object.fromEntries(
      trip.segments.map((s) => [
        s.id,
        {
          seat: s.seat ?? "",
          gateDep: s.gateDep ?? "",
          terminalDep: s.terminalDep ?? "",
        },
      ])
    )
  );

  const primaryFile = trip.files[0] ?? null;

  useEffect(() => {
    if (!primaryFile) return;
    void isDocumentCached(primaryFile.id).then((cached) => {
      setOfflineReady(cached);
    });
  }, [primaryFile]);

  async function handleSaveOffline() {
    if (!primaryFile) return;
    setSavingOffline(true);
    try {
      await saveDocumentOffline(primaryFile.id, `/api/tickets/${primaryFile.id}/file`);
      setOfflineReady(true);
      toast.success("Ticket saved for offline viewing");
    } catch {
      toast.error("Could not cache ticket offline");
    } finally {
      setSavingOffline(false);
    }
  }

  function handleSaveDetails() {
    startTransition(async () => {
      try {
        await updateTripAction(trip.id, {
          segmentUpdates: Object.entries(segEdits).map(([id, v]) => ({
            id,
            seat: v.seat,
            gateDep: v.gateDep,
            terminalDep: v.terminalDep,
          })),
        });
        syncDexieAfterServerAction();
        toast.success("Trip updated");
        router.refresh();
      } catch {
        toast.error("Failed to update trip");
      }
    });
  }

  function handleCancel() {
    startTransition(async () => {
      try {
        await cancelTripAction(trip.id);
        await db.trips.update(trip.id, { status: "cancelled" }).catch(() => {});
        syncDexieAfterServerAction();
        toast.success("Trip cancelled and removed from calendar");
        router.refresh();
      } catch {
        toast.error("Failed to cancel trip");
      }
    });
  }

  function handleDelete() {
    startTransition(async () => {
      try {
        await deleteTripAction(trip.id);
        await db.trips.delete(trip.id).catch(() => {});
        await db.tripSegments.where("tripId").equals(trip.id).delete().catch(() => {});
        syncDexieAfterServerAction();
        toast.success("Trip deleted");
        router.push("/trips");
      } catch {
        toast.error("Failed to delete trip");
      }
    });
  }

  return (
    <div className="space-y-5 pb-24">
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Plane className="h-5 w-5 text-primary" />
            <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {trip.kind} · {trip.status}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {primaryFile && (
              <button
                type="button"
                disabled={savingOffline}
                onClick={() => void handleSaveOffline()}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground"
              >
                {offlineReady ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                    Saved offline
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    {savingOffline ? "Saving..." : "Save offline"}
                  </>
                )}
              </button>
            )}
            <Link
              href={`/trips/${trip.id}/ticket`}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground"
            >
              <Ticket className="h-3.5 w-3.5" />
              Open ticket
            </Link>
          </div>
        </div>

        {trip.bookingRef && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Booking ref:</span>
            <span className="font-mono font-semibold text-foreground">
              {revealRef ? trip.bookingRef : "••••••"}
            </span>
            <button
              type="button"
              onClick={() => setRevealRef((v) => !v)}
              aria-label={revealRef ? "Hide booking reference" : "Show booking reference"}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
            >
              {revealRef ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        )}

        {trip.passengers.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Passengers: {trip.passengers.join(", ")}
          </p>
        )}
      </div>

      <div className="space-y-3">
        {trip.segments.map((seg, i) => {
          const edit = segEdits[seg.id] ?? { seat: "", gateDep: "", terminalDep: "" };
          return (
            <div key={seg.id} className="rounded-xl border border-border bg-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-foreground">
                  Leg {i + 1}: {seg.originCode || seg.originCity} → {seg.destCode || seg.destCity}
                </p>
                {seg.number && (
                  <span className="text-xs font-medium text-muted-foreground">
                    {seg.carrier ? `${seg.carrier} ` : ""}
                    {seg.number}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-muted-foreground">
                <div>
                  <span className="font-medium text-foreground">Depart: </span>
                  {formatInTz(seg.departAtIso, seg.departTz)} ({seg.departTz})
                </div>
                <div>
                  <span className="font-medium text-foreground">Arrive: </span>
                  {formatInTz(seg.arriveAtIso, seg.arriveTz)} ({seg.arriveTz})
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1">
                <label className="space-y-1">
                  <span className="text-[11px] text-muted-foreground">Terminal</span>
                  <input
                    type="text"
                    value={edit.terminalDep}
                    onChange={(e) =>
                      setSegEdits((prev) => ({
                        ...prev,
                        [seg.id]: { ...edit, terminalDep: e.target.value },
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-muted-foreground">Gate</span>
                  <input
                    type="text"
                    value={edit.gateDep}
                    onChange={(e) =>
                      setSegEdits((prev) => ({
                        ...prev,
                        [seg.id]: { ...edit, gateDep: e.target.value },
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-muted-foreground">Seat</span>
                  <input
                    type="text"
                    value={edit.seat}
                    onChange={(e) =>
                      setSegEdits((prev) => ({
                        ...prev,
                        [seg.id]: { ...edit, seat: e.target.value },
                      }))
                    }
                    className="w-full min-h-[44px] rounded-lg border border-input bg-background px-2.5 text-sm"
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {trip.status === "active" && (
            <button
              type="button"
              disabled={pending}
              onClick={handleCancel}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-medium text-foreground"
            >
              <XCircle className="h-3.5 w-3.5" />
              Cancel trip
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={handleDelete}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-medium text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>

        <button
          type="button"
          disabled={pending}
          onClick={handleSaveDetails}
          className="min-h-[44px] rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground"
        >
          {pending ? "Saving..." : "Save gate / seat"}
        </button>
      </div>
    </div>
  );
}
