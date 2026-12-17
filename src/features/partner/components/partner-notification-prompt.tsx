"use client";

import { useEffect, useState } from "react";
import { Bell, Check, Sparkles, Timer, X } from "lucide-react";
import {
  getPushStatus,
  isPushSupported,
  requestPushSubscription,
} from "@/features/notifications/lib/push-client";
import { getWelcomeSeenStorageKey } from "./partner-welcome-tour";

const NOTIF_PROMPT_DISMISSED_PREFIX = "partner_notif_prompt_dismissed_v1:";

export function getNotifPromptDismissKey(profileId: string): string {
  return `${NOTIF_PROMPT_DISMISSED_PREFIX}${profileId}`;
}

export function PartnerNotificationPrompt({
  activeProfileId,
}: {
  activeProfileId: string;
}) {
  const [open, setOpen] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [enabledDone, setEnabledDone] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !activeProfileId) return;
    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const evaluateAndShow = async () => {
      try {
        if (!isPushSupported()) return;
        const tourSeen =
          window.localStorage.getItem(getWelcomeSeenStorageKey(activeProfileId)) === "1";
        if (!tourSeen) return;

        const dismissed =
          window.localStorage.getItem(getNotifPromptDismissKey(activeProfileId)) === "1";
        if (dismissed) return;

        const status = await getPushStatus();
        if (cancelled) return;
        if (!status.supported || status.subscribed || status.permission === "denied") {
          return;
        }

        timerId = setTimeout(() => {
          if (!cancelled) setOpen(true);
        }, 700);
      } catch {
        // Ignore browser notification check errors
      }
    };

    void evaluateAndShow();

    const onTourChange = () => {
      void evaluateAndShow();
    };
    window.addEventListener("partner-welcome-tour-change", onTourChange);

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      window.removeEventListener("partner-welcome-tour-change", onTourChange);
    };
  }, [activeProfileId]);

  function dismissPrompt() {
    if (typeof window !== "undefined" && activeProfileId) {
      try {
        window.localStorage.setItem(getNotifPromptDismissKey(activeProfileId), "1");
      } catch {
        // Ignore storage errors
      }
    }
    setOpen(false);
  }

  async function handleEnable() {
    if (subscribing) return;
    setSubscribing(true);
    setErrorMsg(null);
    try {
      const res = await requestPushSubscription();
      if (res.success) {
        setEnabledDone(true);
        if (typeof window !== "undefined" && activeProfileId) {
          try {
            window.localStorage.setItem(getNotifPromptDismissKey(activeProfileId), "1");
          } catch {
            // Ignore storage errors
          }
        }
        setTimeout(() => {
          setOpen(false);
        }, 900);
      } else {
        setErrorMsg(
          res.error ||
            "Permission wasn't granted. You can enable notifications anytime in Settings."
        );
      }
    } catch {
      setErrorMsg("Could not enable notifications right now.");
    } finally {
      setSubscribing(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/45 backdrop-blur-[2px] animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="partner-notif-prompt-title"
    >
      <div className="w-full max-w-sm rounded-3xl bg-[#FAF8F4] dark:bg-[#231B16] text-foreground p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="h-11 w-11 rounded-2xl bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] flex items-center justify-center shrink-0">
              {enabledDone ? <Check className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
            </span>
            <div>
              <h2
                id="partner-notif-prompt-title"
                className="text-lg font-bold partner-serif leading-tight"
              >
                {enabledDone ? "Notifications enabled!" : "Stay in sync together"}
              </h2>
              <p className="text-[11px] font-medium text-muted-foreground mt-0.5">
                Never miss a live study session or reminder
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={dismissPrompt}
            aria-label="Dismiss notification prompt"
            className="h-8 w-8 rounded-full flex items-center justify-center text-muted-foreground hover:bg-black/5 dark:hover:bg-white/10 transition-colors touch-manipulation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 rounded-2xl bg-[#EFEAE1] dark:bg-[#2F251F] p-3.5 text-xs">
          <div className="flex items-center gap-2.5">
            <Timer className="h-4 w-4 shrink-0 text-[#8C5E3C]" />
            <span>Instant alert when your partner goes live on Pomodoro</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-4 w-4 shrink-0 text-[#8C5E3C]" />
            <span>Gentle reminders for scheduled habits, routines &amp; tasks</span>
          </div>
        </div>

        {errorMsg && (
          <p className="text-xs font-medium text-destructive">{errorMsg}</p>
        )}

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={dismissPrompt}
            className="flex-1 rounded-full bg-[#EFEAE1] dark:bg-[#2F251F] py-2.5 text-xs font-bold text-foreground hover:opacity-90 transition-opacity touch-manipulation"
          >
            Maybe later
          </button>
          <button
            type="button"
            disabled={subscribing || enabledDone}
            onClick={() => void handleEnable()}
            className="flex-1 rounded-full py-2.5 text-xs font-bold espresso-pill disabled:opacity-60 transition-transform active:scale-95 touch-manipulation"
          >
            {enabledDone
              ? "Enabled"
              : subscribing
                ? "Enabling..."
                : "Turn On Alerts"}
          </button>
        </div>
      </div>
    </div>
  );
}
