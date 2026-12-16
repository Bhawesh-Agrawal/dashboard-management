"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Users } from "lucide-react";

function JoinInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCode = searchParams.get("code") || "";

  const [mode, setMode] = useState<"signup" | "connect_existing">("signup");
  const [code, setCode] = useState(initialCode);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [appMode, setAppMode] = useState<"partner_lite" | "full">("partner_lite");
  const [connectNow, setConnectNow] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function handleInviteSignup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await fetch("/api/partner/join-signup", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          displayName,
          email,
          password,
          appMode,
          connectImmediately: connectNow,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.error || "Could not create account.");
        return;
      }
      if (body.needsEmailConfirmation) {
        setMessage("Account created! Check your email to confirm, then sign in.");
        return;
      }
      router.replace(body.redirectTo || "/p");
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectExisting(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await fetch("/api/partner/partnership", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "accept_invite", code }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.push(`/login?returnUrl=${encodeURIComponent(`/partner/join?code=${code}`)}`);
        return;
      }
      if (!res.ok) {
        setError(body.error || "Invalid invite code.");
        return;
      }
      setMessage("Connected! Redirecting...");
      setTimeout(() => router.replace("/p"), 600);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-dvh bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-6 shadow-lg space-y-5">
        <div className="text-center space-y-2">
          <div
            className="mx-auto h-12 w-12 rounded-2xl flex items-center justify-center text-white"
            style={{ backgroundColor: "#F06A4E" }}
          >
            <Users className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">Join Your Workspace</h1>
          <p className="text-xs text-muted-foreground">
            Create your own personal account for To-Dos, Routines, Habits &amp; Pomodoro—and optionally connect with your partner.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-muted">
          <button
            type="button"
            onClick={() => setMode("signup")}
            className={`rounded-xl py-2 text-xs font-semibold transition-all ${
              mode === "signup" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
            }`}
          >
            Create New Account
          </button>
          <button
            type="button"
            onClick={() => setMode("connect_existing")}
            className={`rounded-xl py-2 text-xs font-semibold transition-all ${
              mode === "connect_existing"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground"
            }`}
          >
            Already Signed In
          </button>
        </div>

        {error && (
          <div className="rounded-2xl bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive font-medium">
            {error}
          </div>
        )}
        {message && (
          <div className="rounded-2xl bg-muted px-3.5 py-2.5 text-xs text-foreground font-medium flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: "#10B981" }} />
            <span>{message}</span>
          </div>
        )}

        {mode === "signup" ? (
          <form onSubmit={handleInviteSignup} className="space-y-3.5">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Invite Code
              </label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="ABCD-1234"
                className="w-full rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm font-mono uppercase"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Your Name
              </label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Maya"
                className="w-full rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Email
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                App Experience
              </label>
              <select
                value={appMode}
                onChange={(e) => setAppMode(e.target.value as "partner_lite" | "full")}
                className="w-full rounded-2xl border border-border bg-background px-3.5 py-2.5 text-xs"
              >
                <option value="partner_lite">
                  Simple Mobile Workspace (To-Dos, Routines, Habits &amp; Focus)
                </option>
                <option value="full">Full Academic Workspace</option>
              </select>
            </div>

            <label className="flex items-center justify-between rounded-2xl bg-muted/70 px-3.5 py-2.5 text-xs font-semibold cursor-pointer">
              <span>Connect with partner right away</span>
              <input
                type="checkbox"
                checked={connectNow}
                onChange={(e) => setConnectNow(e.target.checked)}
                className="h-4 w-4 accent-foreground"
              />
            </label>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-full py-3 text-sm font-bold text-white shadow-sm disabled:opacity-50"
              style={{ backgroundColor: "#F06A4E" }}
            >
              {busy ? "Creating account..." : "Create My Account"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleConnectExisting} className="space-y-3.5">
            <div>
              <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
                Partner Invite Code
              </label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="ABCD-1234"
                className="w-full rounded-2xl border border-border bg-background px-3.5 py-2.5 text-sm font-mono uppercase"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-full py-3 text-sm font-bold text-white shadow-sm disabled:opacity-50"
              style={{ backgroundColor: "#F06A4E" }}
            >
              {busy ? "Connecting..." : "Connect Partner"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function PartnerJoinPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-background" />}>
      <JoinInner />
    </Suspense>
  );
}
