"use client";

import { useEffect, useState } from "react";
import { Loader2, Sparkles, Timer } from "lucide-react";
import { toast } from "sonner";
import type { PartnerFocusSessionItem, PartnerProfileSummary } from "../types";
import { PartnerAvatar } from "./partner-avatar";

interface PartnerLiveBannerProps {
  partner: PartnerProfileSummary;
  liveSession: PartnerFocusSessionItem | null;
  onCheer: (sessionId: string) => Promise<void>;
  onOpenFocus?: () => void;
}

function formatClock(totalSeconds: number): string {
  const rounded = Math.trunc(totalSeconds);
  const negative = rounded < 0;
  const abs = Math.abs(rounded);
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  const base =
    h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return negative ? `-${base}` : base;
}

export function PartnerLiveBanner({
  partner,
  liveSession,
  onCheer,
  onOpenFocus,
}: PartnerLiveBannerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [cheered, setCheered] = useState(false);
  const [cheering, setCheering] = useState(false);

  useEffect(() => {
    if (!liveSession || liveSession.status !== "active") return;
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [liveSession]);

  if (!liveSession) return null;

  const startMs = new Date(liveSession.startedAt).getTime();
  const effectiveNow =
    liveSession.status === "paused" && liveSession.pausedAt
      ? new Date(liveSession.pausedAt).getTime()
      : nowMs;
  const elapsedSec = Math.max(
    0,
    Math.floor((effectiveNow - startMs) / 1000) - (liveSession.pausedSeconds || 0)
  );
  const plannedSec = liveSession.plannedMinutes ? liveSession.plannedMinutes * 60 : null;
  const remainingSec =
    liveSession.mode === "pomodoro" && plannedSec ? plannedSec - elapsedSec : null;
  const isOvertime = remainingSec !== null && remainingSec < 0;
  const displayClock =
    remainingSec !== null ? formatClock(remainingSec) : formatClock(elapsedSec);

  async function handleCheer() {
    if (!liveSession || cheered || cheering) return;
    setCheering(true);
    try {
      await onCheer(liveSession.id);
      setCheered(true);
      setTimeout(() => setCheered(false), 2500);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send cheer");
    } finally {
      setCheering(false);
    }
  }

  return (
    <div
      className="rounded-3xl bg-[#432E22] text-[#FAF8F4] dark:bg-[#2D211A] flex items-center justify-between gap-3 px-4 py-3 transition-all"
    >
      <button
        type="button"
        onClick={onOpenFocus}
        className="flex items-center gap-2.5 min-w-0 text-left flex-1 touch-manipulation"
      >
        <PartnerAvatar
          name={partner.displayName}
          avatarUrl={partner.avatarUrl}
          color={partner.identityColor}
          size="sm"
          isLive={liveSession.status === "active"}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium opacity-80">
            <Timer className="h-3 w-3 shrink-0" />
            <span>
              {partner.displayName} is {liveSession.status === "paused" ? "paused on" : "focusing on"}
            </span>
          </div>
          <p className="text-xs font-bold truncate">
            {liveSession.title}
          </p>
        </div>
      </button>

      <div className="flex items-center gap-2 shrink-0">
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-mono font-bold tabular-nums ${
            isOvertime ? "bg-[#B26E4D] text-[#FAF8F4]" : "bg-white/15"
          }`}
        >
          {displayClock}
        </span>
        <button
          type="button"
          onClick={() => void handleCheer()}
          disabled={cheered || cheering}
          className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F4] text-[#3D2A1F] px-3 py-1.5 min-h-[34px] text-xs font-bold transition-transform active:scale-95 disabled:opacity-60 touch-manipulation"
          aria-label={`Cheer ${partner.displayName}`}
        >
          {cheering ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Sparkles className="h-3 w-3" />
          )}
          <span>{cheering ? "Sending..." : cheered ? "Sent!" : "Cheer"}</span>
        </button>
      </div>
    </div>
  );
}
