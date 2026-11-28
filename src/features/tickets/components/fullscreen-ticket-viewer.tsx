"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { useHideMobileNav } from "@/lib/ui/fullscreen-flow";
import { getCachedDocumentBlobUrl } from "@/lib/pdf/offline-cache";

interface FullscreenTicketViewerProps {
  tripId: string;
  title: string;
  bookingRef: string | null;
  segmentLabel: string;
  fileId: string | null;
  fileMime: string | null;
}

export function FullscreenTicketViewer({
  tripId,
  title,
  bookingRef,
  segmentLabel,
  fileId,
  fileMime,
}: FullscreenTicketViewerProps) {
  useHideMobileNav("fullscreen-ticket-viewer", true);

  const [zoom, setZoom] = useState(1);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  // Request Screen Wake Lock for barcode/gate scanning
  useEffect(() => {
    let sentinel: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (nav.wakeLock) {
      void nav.wakeLock
        .request("screen")
        .then((s) => {
          sentinel = s;
        })
        .catch(() => {});
    }
    return () => {
      if (sentinel) void sentinel.release().catch(() => {});
    };
  }, []);

  // Offline-first file resolution
  useEffect(() => {
    if (!fileId) return;
    const remoteUrl = `/api/tickets/${fileId}/file`;
    let revokedUrl: string | null = null;
    let active = true;

    void getCachedDocumentBlobUrl(remoteUrl)
      .then((cachedUrl) => {
        if (!active) return;
        if (cachedUrl) {
          revokedUrl = cachedUrl;
          setBlobUrl(cachedUrl);
        } else {
          setBlobUrl(remoteUrl);
        }
      })
      .catch(() => {
        if (active) setBlobUrl(remoteUrl);
      });

    return () => {
      active = false;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [fileId]);

  const srcUrl = blobUrl ?? (fileId ? `/api/tickets/${fileId}/file` : null);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-background text-foreground">
      {/* Compact Top Bar */}
      <header className="flex items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href={`/trips/${tripId}`}
            aria-label="Back to trip"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-muted"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{title}</p>
            <p className="text-xs text-muted-foreground truncate">
              {segmentLabel}
              {bookingRef ? ` · Ref ${bookingRef}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-muted"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Reset zoom"
            onClick={() => setZoom(1)}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-muted"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg hover:bg-muted"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* High-contrast white surface for PDF / barcode readability */}
      <main className="flex-1 overflow-auto bg-white p-2 sm:p-4">
        {!srcUrl ? (
          <div className="mx-auto max-w-md rounded-xl border border-border bg-card p-6 text-center text-sm text-foreground mt-8">
            No PDF or image file attached to this trip. Use the details screen to view or edit
            itinerary information.
          </div>
        ) : fileMime === "application/pdf" ? (
          <div
            className="h-full w-full origin-top-left"
            style={{
              transform: `scale(${zoom})`,
              width: `${100 / zoom}%`,
              height: `${100 / zoom}%`,
            }}
          >
            <iframe
              src={srcUrl}
              title="Ticket PDF"
              className="h-full w-full border-0 bg-white"
            />
          </div>
        ) : (
          <div className="flex min-h-full items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={srcUrl}
              alt={title}
              style={{ transform: `scale(${zoom})` }}
              className="max-w-full object-contain origin-center transition-transform"
            />
          </div>
        )}
      </main>
    </div>
  );
}
