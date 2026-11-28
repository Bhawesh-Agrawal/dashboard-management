"use client";

import { ShieldAlert } from "lucide-react";

interface TicketAiConsentDialogProps {
  open: boolean;
  busy?: boolean;
  onAccept: () => void;
  onDecline: () => void;
}

export function TicketAiConsentDialog({
  open,
  busy = false,
  onAccept,
  onDecline,
}: TicketAiConsentDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-background/80 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ticket-ai-consent-title"
    >
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-lg space-y-4">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-primary/10 p-2 text-primary">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h2
              id="ticket-ai-consent-title"
              className="text-base font-semibold text-foreground"
            >
              Use AI to read your ticket?
            </h2>
            <p className="text-sm text-muted-foreground leading-relaxed">
              To read your ticket, its text (with emails, phone numbers and long numbers hidden)
              is sent to your AI provider (OpenRouter and the model host). Continue?
            </p>
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onDecline}
            className="min-h-[44px] rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
          >
            Enter manually
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onAccept}
            className="min-h-[44px] rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {busy ? "Starting..." : "Continue with AI"}
          </button>
        </div>
      </div>
    </div>
  );
}
