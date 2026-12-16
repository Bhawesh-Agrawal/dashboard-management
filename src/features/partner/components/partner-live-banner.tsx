"use client";

import { useEffect, useState } from "react";
import { Sparkles, Timer } from "lucide-react";
import type { PartnerFocusSessionItem, PartnerProfileSummary } from "../types";
import { PartnerAvatar } from "./partner-avatar";

interface PartnerLiveBannerProps {
  partner: PartnerProfileSummary;
  liveSession: PartnerFocusSessionItem | null;
  onCheer: (sessionId: string) => Promise<void>;
  onOpenFocus?: () => void;
}

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function PartnerLiveBanner({
  partner,
  liveSession,
  onCheer,
  onOpenFocus,
}: PartnerLiveBannerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [cheered, setCheered] = useState(false);

  useEffect(() => {
    if (!liveSession || liveSession.status !== "active") return;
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
  const displayClock =
    liveSession.mode === "pomodoro" && plannedSec
      ? formatClock(Math.max(0, plannedSec - elapsedSec))
      : formatClock(elapsedSec);

  async function handleCheer() {
    if (!liveSession || cheered) return;
    setCheered(true);
    try {
      await onCheer(liveSession.id);
    } finally {
      setTimeout(() => setCheered(false), 2500);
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
        <span className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-mono font-bold tabular-nums">
          {displayClock}
        </span>
        <button
          type="button"
          onClick={handleCheer}
          disabled={cheered}
          className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F4] text-[#3D2A1F] px-3 py-1.5 min-h-[34px] text-xs font-bold transition-transform active:scale-95 touch-manipulation"
          aria-label={`Cheer ${partner.displayName}`}
        >
          <Sparkles className="h-3 w-3" />
          <span>{cheered ? "Sent!" : "Cheer"}</span>
        </button>
      </div>
    </div>
  );
}
