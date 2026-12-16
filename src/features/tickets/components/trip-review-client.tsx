"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  ChevronUp,
  FileText,
  Loader2,
  Plane,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { TicketAiConsentDialog } from "./ticket-ai-consent-dialog";
import { recordTicketAiConsentAction } from "@/features/tickets/lib/consent-actions";
import { checkTripConflictsAction } from "@/features/tickets/lib/conflict-actions";
import { saveTripAction } from "@/features/tickets/lib/trip-actions";
import { syncDexieAfterServerAction } from "@/lib/sync/local-mutations";
import type { TripConflict } from "@/features/tickets/lib/conflicts";
import type { TicketExtractionResult } from "@/features/tickets/lib/extract";

export interface EditableSegment {
  mode: "flight" | "train" | "bus";
  carrier: string;
  flightOrTrainNumber: string;
  originCode: string;
  originCity: string;
  originTerminal: string;
  originTimezone: string;
  destinationCode: string;
  destinationCity: string;
  destinationTerminal: string;
  destinationTimezone: string;
  departDate: string;
  departTime: string;
  arriveDate: string;
  arriveTime: string;
  seat: string;
  cabinOrClass: string;
  ungroundedFields: string[];
}

export interface SaveTripPayload {
  clientRequestId: string;
  fileId: string | null;
  kind: "flight" | "train" | "bus" | "mixed";
  title: string;
  bookingRef: string;
  passengerNames: string[];
  checkinReminder: boolean;
  leaveReminder: boolean;
  segments: EditableSegment[];
}

interface TripReviewClientProps {
  initialConsentEnabled: boolean;
  initialConsentAt: string | null;
  userTimezone: string;
  initialFile?: {
    id: string;
    fileName: string;
    mimeType: string;
  } | null;
  onSaveTrip?: (payload: SaveTripPayload) => Promise<{ tripId: string }>;
  onDiscard?: () => void;
  compact?: boolean;
}

function makeEmptySegment(tz: string): EditableSegment {
  return {
    mode: "flight",
    carrier: "",
    flightOrTrainNumber: "",
    originCode: "",
    originCity: "",
    originTerminal: "",
    originTimezone: tz,
    destinationCode: "",
    destinationCity: "",
    destinationTerminal: "",
    destinationTimezone: tz,
    departDate: "",
    departTime: "",
    arriveDate: "",
    arriveTime: "",
    seat: "",
    cabinOrClass: "",
    ungroundedFields: [],
  };
}

export function TripReviewClient({
  initialConsentEnabled,
  initialConsentAt,
  userTimezone,
  initialFile = null,
  onSaveTrip,
  onDiscard,
  compact = false,
}: TripReviewClientProps) {
  const router = useRouter();
  const [consentEnabled, setConsentEnabled] = useState(
    initialConsentEnabled && Boolean(initialConsentAt)
  );
  const [showConsentDialog, setShowConsentDialog] = useState(false);
  const [pendingParseFileId, setPendingParseFileId] = useState<string | null>(null);

  const [fileId, setFileId] = useState<string | null>(initialFile?.id ?? null);
  const [fileName, setFileName] = useState<string | null>(initialFile?.fileName ?? null);
  const [fileMime, setFileMime] = useState<string | null>(initialFile?.mimeType ?? null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [manualReason, setManualReason] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [conflicts, setConflicts] = useState<TripConflict[]>([]);

  const [kind, setKind] = useState<"flight" | "train" | "bus" | "mixed">("flight");
  const [title, setTitle] = useState("");
  const [bookingRef, setBookingRef] = useState("");
  const [passengersText, setPassengersText] = useState("");
  const [segments, setSegments] = useState<EditableSegment[]>([
    makeEmptySegment(userTimezone),
  ]);
  const [checkinReminder, setCheckinReminder] = useState(true);
  const [leaveReminder, setLeaveReminder] = useState(true);
  const [clientRequestId] = useState(() =>
    typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
  const [saving, startSaving] = useTransition();
  const initialParsedRef = useRef(false);

  useEffect(() => {
    if (initialParsedRef.current || !initialFile) return;
    initialParsedRef.current = true;
    if (initialFile.mimeType !== "application/pdf") {
      setManualReason("image_attachment");
      return;
    }
    if (!consentEnabled) {
      setPendingParseFileId(initialFile.id);
      setShowConsentDialog(true);
    } else {
      void runParse(initialFile.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyExtraction(ext: TicketExtractionResult, nextConflicts: TripConflict[]) {
    setKind(ext.kind);
    setTitle(ext.title);
    setBookingRef(ext.bookingRef ?? "");
    setPassengersText(ext.passengerNames.join(", "));
    setWarnings(ext.warnings);
    setConflicts(nextConflicts);
    setSegments(
      ext.segments.map((s) => ({
        mode: s.mode,
        carrier: s.carrier ?? "",
        flightOrTrainNumber: s.flightOrTrainNumber ?? "",
        originCode: s.originCode ?? "",
        originCity: s.originCity ?? "",
        originTerminal: s.originTerminal ?? "",
        originTimezone: s.originTimezone || userTimezone,
        destinationCode: s.destinationCode ?? "",
        destinationCity: s.destinationCity ?? "",
        destinationTerminal: s.destinationTerminal ?? "",
        destinationTimezone: s.destinationTimezone || userTimezone,
        departDate: s.departDate ?? "",
        departTime: s.departTime ?? "",
        arriveDate: s.arriveDate ?? s.departDate ?? "",
        arriveTime: s.arriveTime ?? "",
        seat: s.seat ?? "",
        cabinOrClass: s.cabinOrClass ?? "",
        ungroundedFields: s.ungroundedFields,
      }))
    );
  }

  async function runParse(targetFileId: string) {
    setParsing(true);
    setManualReason(null);
    try {
      const res = await fetch("/api/tickets/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileId: targetFileId }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.error === "ai_consent_required") {
          setPendingParseFileId(targetFileId);
          setShowConsentDialog(true);
          return;
        }
        toast.error("Could not parse ticket automatically. You can enter details manually.");
        setManualReason("parse_error");
        return;
      }

      if (data.mode === "manual") {
        setManualReason(data.reason || "manual");
        toast.info(
          data.reason === "image_attachment"
            ? "Image attached — please enter trip details manually."
            : "Scanned PDF detected — please enter trip details manually."
        );
        return;
      }

      applyExtraction(data.extraction, data.conflicts ?? []);
      toast.success("Ticket parsed — review details below before saving.");
    } catch {
      toast.error("Network error while parsing ticket.");
      setManualReason("network_error");
    } finally {
      setParsing(false);
    }
  }

  async function handleFileSelect(file: File) {
    setUploading(true);
    setManualReason(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/tickets/upload", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data?.error || "Failed to upload ticket file");
        return;
      }
      const uploadedMime: string = data.mime || data.mimeType || file.type || "";
      setFileId(data.fileId);
      setFileName(data.fileName || file.name);
      setFileMime(uploadedMime);

      if (uploadedMime !== "application/pdf") {
        setManualReason("image_attachment");
        toast.info("Image attached. Enter trip details below.");
        return;
      }

      if (!consentEnabled) {
        setPendingParseFileId(data.fileId);
        setShowConsentDialog(true);
      } else {
        await runParse(data.fileId);
      }
    } catch {
      toast.error("Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleAcceptConsent() {
    try {
      const updated = await recordTicketAiConsentAction(true);
      setConsentEnabled(updated.ticketAiEnabled);
      setShowConsentDialog(false);
      if (pendingParseFileId) {
        const id = pendingParseFileId;
        setPendingParseFileId(null);
        await runParse(id);
      }
    } catch {
      toast.error("Could not save consent preference");
    }
  }

  function handleDeclineConsent() {
    setShowConsentDialog(false);
    setPendingParseFileId(null);
    setManualReason("manual_entry");
  }

  function updateSegment(index: number, patch: Partial<EditableSegment>) {
    setSegments((prev) =>
      prev.map((seg, i) => (i === index ? { ...seg, ...patch } : seg))
    );
  }

  async function refreshConflicts() {
    try {
      const next = await checkTripConflictsAction(
        segments.map((s) => ({
          mode: s.mode,
          departAtIso:
            s.departDate && s.departTime ? `${s.departDate}T${s.departTime}:00` : null,
          arriveAtIso:
            s.arriveDate && s.arriveTime ? `${s.arriveDate}T${s.arriveTime}:00` : null,
          originCity: s.originCity,
          destinationCity: s.destinationCity,
        }))
      );
      setConflicts(next);
    } catch {
      // Ignore silent conflict refresh errors
    }
  }

  function handleSave() {
    if (segments.length === 0) {
      toast.error("Add at least one trip leg.");
      return;
    }
    const invalid = segments.some(
      (s) => !s.departDate || !s.departTime || (!s.originCity && !s.originCode) || (!s.destinationCity && !s.destinationCode)
    );
    if (invalid) {
      toast.error("Each leg needs origin, destination, departure date, and departure time.");
      return;
    }

    startSaving(async () => {
      try {
        const payload: SaveTripPayload = {
          clientRequestId,
          fileId,
          kind,
          title:
            title.trim() ||
            `${segments[0].originCity || segments[0].originCode} → ${segments[segments.length - 1].destinationCity || segments[segments.length - 1].destinationCode}`,
          bookingRef: bookingRef.trim(),
          passengerNames: passengersText
            .split(",")
            .map((p) => p.trim())
            .filter(Boolean),
          checkinReminder,
          leaveReminder,
          segments,
        };
        const res = onSaveTrip
          ? await onSaveTrip(payload)
          : await saveTripAction(payload);
        syncDexieAfterServerAction();
        toast.success("Trip saved to calendar & wallet");
        router.push(`/trips/${res.tripId}`);
      } catch {
        toast.error("Failed to save trip");
      }
    });
  }

  const checkBadge = (seg: EditableSegment, field: string) =>
    seg.ungroundedFields.includes(field) ? (
      <span className="ml-1.5 inline-flex items-center rounded bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-foreground">
        Check this
      </span>
    ) : null;

  return (
    <div className={compact ? "space-y-5" : "mx-auto max-w-2xl space-y-5 pb-24"}>
      <TicketAiConsentDialog
        open={showConsentDialog}
        onAccept={() => void handleAcceptConsent()}
        onDecline={handleDeclineConsent}
      />

      {/* Upload Box */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-primary/10 p-2 text-primary">
              <Upload className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">
                {fileName ? fileName : "Upload ticket (PDF or image)"}
              </p>
              <p className="text-xs text-muted-foreground">
                PDFs are parsed automatically after consent; images are attached for manual entry.
              </p>
            </div>
          </div>

          <label className="min-h-[44px] inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3.5 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors">
            <FileText className="h-4 w-4" />
            <span>{uploading ? "Uploading..." : fileId ? "Replace file" : "Choose file"}</span>
            <input
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              className="hidden"
              disabled={uploading || parsing}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFileSelect(f);
              }}
            />
          </label>
        </div>

        {parsing && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground pt-1">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Extracting ticket details...</span>
          </div>
        )}

        {fileId && fileMime && (
          <div className="border-t border-border pt-2">
            <button
              type="button"
              onClick={() => setPreviewOpen((v) => !v)}
              className="min-h-[44px] flex w-full items-center justify-between text-sm font-medium text-foreground"
            >
              <span>Preview attached ticket</span>
              {previewOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {previewOpen && (
              <div className="mt-2 overflow-hidden rounded-lg border border-border bg-background">
                {fileMime === "application/pdf" ? (
                  <iframe
                    src={`/api/tickets/${fileId}/file`}
                    title="Ticket PDF preview"
                    className="h-80 w-full"
                  />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/tickets/${fileId}/file`}
                    alt="Ticket attachment"
                    className="max-h-80 w-full object-contain"
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {manualReason && (
        <div className="rounded-xl border border-border bg-muted/40 p-3.5 text-sm text-foreground">
          Enter your trip details below. Your attached file will be saved with the trip for offline viewing.
        </div>
      )}

      {warnings.length > 0 && (
        <div className="rounded-xl border border-border bg-accent/40 p-3.5 space-y-1">
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            <AlertTriangle className="h-4 w-4 text-primary" />
            <span>Please verify</span>
          </div>
          <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-0.5">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {conflicts.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-foreground">Schedule conflicts (non-blocking)</span>
            <button
              type="button"
              onClick={() => void refreshConflicts()}
              className="min-h-[44px] px-2 text-xs text-primary underline"
            >
              Re-check
            </button>
          </div>
          <ul className="space-y-1.5">
            {conflicts.map((c, idx) => (
              <li key={idx} className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{c.title}:</span> {c.detail}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Trip Summary */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-4">
        <div className="flex items-center gap-2">
          <Plane className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">Trip Details</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Trip Title</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Kathmandu → New Delhi"
              className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Type</span>
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
              className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="flight">Flight</option>
              <option value="train">Train</option>
              <option value="bus">Bus</option>
              <option value="mixed">Mixed</option>
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Booking Ref / PNR</span>
            <input
              type="text"
              value={bookingRef}
              onChange={(e) => setBookingRef(e.target.value)}
              placeholder="ABC123"
              className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Passengers (comma-separated)</span>
            <input
              type="text"
              value={passengersText}
              onChange={(e) => setPassengersText(e.target.value)}
              placeholder="Passenger name"
              className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            />
          </label>
        </div>
      </div>

      {/* Segments */}
      <div className="space-y-3">
        {segments.map((seg, idx) => (
          <div key={idx} className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Leg {idx + 1}</h3>
              {segments.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSegments((prev) => prev.filter((_, i) => i !== idx))}
                  className="min-h-[44px] inline-flex items-center gap-1 px-2 text-xs text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Mode</span>
                <select
                  value={seg.mode}
                  onChange={(e) =>
                    updateSegment(idx, { mode: e.target.value as EditableSegment["mode"] })
                  }
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                >
                  <option value="flight">Flight</option>
                  <option value="train">Train</option>
                  <option value="bus">Bus</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Carrier</span>
                <input
                  type="text"
                  value={seg.carrier}
                  onChange={(e) => updateSegment(idx, { carrier: e.target.value })}
                  placeholder="IndiGo / Air India"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Flight / Train #{checkBadge(seg, "flightOrTrainNumber")}
                </span>
                <input
                  type="text"
                  value={seg.flightOrTrainNumber}
                  onChange={(e) => updateSegment(idx, { flightOrTrainNumber: e.target.value })}
                  placeholder="6E 1152"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  From Code{checkBadge(seg, "originCode")}
                </span>
                <input
                  type="text"
                  value={seg.originCode}
                  onChange={(e) => updateSegment(idx, { originCode: e.target.value.toUpperCase() })}
                  placeholder="KTM"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  From City{checkBadge(seg, "originCity")}
                </span>
                <input
                  type="text"
                  value={seg.originCity}
                  onChange={(e) => updateSegment(idx, { originCity: e.target.value })}
                  placeholder="Kathmandu"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  To Code{checkBadge(seg, "destinationCode")}
                </span>
                <input
                  type="text"
                  value={seg.destinationCode}
                  onChange={(e) =>
                    updateSegment(idx, { destinationCode: e.target.value.toUpperCase() })
                  }
                  placeholder="DEL"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  To City{checkBadge(seg, "destinationCity")}
                </span>
                <input
                  type="text"
                  value={seg.destinationCity}
                  onChange={(e) => updateSegment(idx, { destinationCity: e.target.value })}
                  placeholder="New Delhi"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Depart Date{checkBadge(seg, "departDate")}
                </span>
                <input
                  type="date"
                  value={seg.departDate}
                  onChange={(e) => updateSegment(idx, { departDate: e.target.value })}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Depart Time{checkBadge(seg, "departTime")}
                </span>
                <input
                  type="time"
                  value={seg.departTime}
                  onChange={(e) => updateSegment(idx, { departTime: e.target.value })}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Arrive Date{checkBadge(seg, "arriveDate")}
                </span>
                <input
                  type="date"
                  value={seg.arriveDate}
                  onChange={(e) => updateSegment(idx, { arriveDate: e.target.value })}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Arrive Time{checkBadge(seg, "arriveTime")}
                </span>
                <input
                  type="time"
                  value={seg.arriveTime}
                  onChange={(e) => updateSegment(idx, { arriveTime: e.target.value })}
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  From Terminal{checkBadge(seg, "originTerminal")}
                </span>
                <input
                  type="text"
                  value={seg.originTerminal}
                  onChange={(e) => updateSegment(idx, { originTerminal: e.target.value })}
                  placeholder="T1"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  To Terminal{checkBadge(seg, "destinationTerminal")}
                </span>
                <input
                  type="text"
                  value={seg.destinationTerminal}
                  onChange={(e) => updateSegment(idx, { destinationTerminal: e.target.value })}
                  placeholder="T3"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Seat{checkBadge(seg, "seat")}
                </span>
                <input
                  type="text"
                  value={seg.seat}
                  onChange={(e) => updateSegment(idx, { seat: e.target.value })}
                  placeholder="14A"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Class</span>
                <input
                  type="text"
                  value={seg.cabinOrClass}
                  onChange={(e) => updateSegment(idx, { cabinOrClass: e.target.value })}
                  placeholder="Economy"
                  className="w-full min-h-[44px] rounded-lg border border-input bg-background px-3 text-sm text-foreground"
                />
              </label>
            </div>
          </div>
        ))}

        <button
          type="button"
          onClick={() => setSegments((prev) => [...prev, makeEmptySegment(userTimezone)])}
          className="min-h-[44px] inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          <Plus className="h-4 w-4" />
          Add connecting leg
        </button>
      </div>

      {/* Reminders */}
      <div className="rounded-xl border border-border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">Reminders</h2>
        </div>
        <label className="flex min-h-[44px] items-center justify-between gap-3">
          <span className="text-sm text-foreground">Check-in reminder (24h before departure)</span>
          <input
            type="checkbox"
            checked={checkinReminder}
            onChange={(e) => setCheckinReminder(e.target.checked)}
            className="h-5 w-5 accent-primary"
          />
        </label>
        <label className="flex min-h-[44px] items-center justify-between gap-3 border-t border-border pt-2">
          <span className="text-sm text-foreground">Leave for airport / station reminder</span>
          <input
            type="checkbox"
            checked={leaveReminder}
            onChange={(e) => setLeaveReminder(e.target.checked)}
            className="h-5 w-5 accent-primary"
          />
        </label>
      </div>

      {/* Actions */}
      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        <button
          type="button"
          onClick={() => (onDiscard ? onDiscard() : router.push("/trips"))}
          className="min-h-[44px] rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          Discard
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="min-h-[44px] rounded-lg bg-primary px-5 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          {saving ? "Saving..." : "Confirm & Save Trip"}
        </button>
      </div>
    </div>
  );
}
