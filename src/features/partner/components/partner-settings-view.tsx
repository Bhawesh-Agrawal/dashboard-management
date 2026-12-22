"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bell,
  BellOff,
  Camera,
  Check,
  Copy,
  Globe,
  Link2,
  Loader2,
  LogOut,
  Shuffle,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import { createClient } from "@/features/auth/lib/supabase-browser";
import { resetLocalSyncState } from "@/lib/sync/db";
import {
  getPushStatus,
  requestPushSubscription,
  unsubscribePush,
} from "@/features/notifications/lib/push-client";
import { cn } from "@/lib/utils";
import {
  buildDiceBearAvatarUrl,
  DEFAULT_AVATAR_SEEDS,
  DICEBEAR_STYLES,
} from "../lib/avatars";
import type { PartnerProfileSummary } from "../types";
import { PartnerAvatar } from "./partner-avatar";
import { resetWelcomeTourSeen } from "./partner-welcome-tour";

interface PartnerSettingsViewProps {
  activeProfile: PartnerProfileSummary;
  otherProfile?: PartnerProfileSummary;
  partnerConnected?: boolean;
  initialInviteCode?: string | null;
  onUpdateProfile: (patch: Partial<PartnerProfileSummary>) => Promise<PartnerProfileSummary>;
}

const IDENTITY_COLORS = ["#432E22", "#9C6B4E", "#786559", "#B4835E", "#5A3D2B", "#6B4E3D"];
const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "Asia/Kathmandu",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
];

async function compressAvatarFile(file: File): Promise<{ blob: Blob; dataUrl: string; mime: "image/webp" | "image/jpeg" }> {
  const bitmap = await createImageBitmap(file);
  const maxSize = 256;
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unsupported");
  ctx.drawImage(bitmap, 0, 0, width, height);

  const mime = "image/jpeg";
  const dataUrl = canvas.toDataURL(mime, 0.82);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Compression failed"))), mime, 0.82);
  });
  return { blob, dataUrl, mime };
}

export function PartnerSettingsView({
  activeProfile,
  otherProfile,
  partnerConnected = false,
  initialInviteCode = null,
  onUpdateProfile,
}: PartnerSettingsViewProps) {
  const { setTheme } = useTheme();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [displayName, setDisplayName] = useState(activeProfile.displayName);
  const [username, setUsername] = useState(activeProfile.username ?? "");
  const [bio, setBio] = useState(activeProfile.bio ?? "");
  const [avatarUrl, setAvatarUrl] = useState(activeProfile.avatarUrl);
  const [identityColor, setIdentityColor] = useState(activeProfile.identityColor || "#F06A4E");
  const [timezone, setTimezone] = useState(activeProfile.timezone || "Asia/Kolkata");
  const [themeMode, setThemeMode] = useState(activeProfile.themeMode || "light");

  const [dailyFocusGoalMin, setDailyFocusGoalMin] = useState(String(activeProfile.dailyFocusGoalMin));

  const [pomodoroWorkMin, setPomodoroWorkMin] = useState(String(activeProfile.pomodoroWorkMin));
  const [shortBreakMin, setShortBreakMin] = useState(String(activeProfile.shortBreakMin));
  const [longBreakMin, setLongBreakMin] = useState(String(activeProfile.longBreakMin));
  const [soundEnabled, setSoundEnabled] = useState(activeProfile.soundEnabled);
  const [autoStartBreaks, setAutoStartBreaks] = useState(activeProfile.autoStartBreaks);

  const [shareTodos, setShareTodos] = useState(activeProfile.shareTodos);
  const [shareRoutines, setShareRoutines] = useState(activeProfile.shareRoutines);
  const [shareHabits, setShareHabits] = useState(activeProfile.shareHabits);
  const [shareLiveFocus, setShareLiveFocus] = useState(activeProfile.shareLiveFocus);

  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(initialInviteCode);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [partnerActionMsg, setPartnerActionMsg] = useState<string | null>(null);
  const [partnerActionErr, setPartnerActionErr] = useState<string | null>(null);
  const [partnerBusy, setPartnerBusy] = useState<
    "create_invite" | "accept_invite" | "disconnect" | "sign_out" | null
  >(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [avatarStyle, setAvatarStyle] = useState<string>("open-peeps");
  const [avatarBatch, setAvatarBatch] = useState<number>(0);

  const [pushSupported, setPushSupported] = useState(true);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushPermission, setPushPermission] =
    useState<NotificationPermission>("default");
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void getPushStatus()
      .then((status) => {
        if (!active) return;
        setPushSupported(status.supported);
        setPushSubscribed(status.subscribed);
        setPushPermission(status.permission);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleTogglePush() {
    if (pushBusy) return;
    setPushBusy(true);
    setPushMessage(null);
    try {
      if (pushSubscribed) {
        const res = await unsubscribePush();
        if (res.success) {
          setPushSubscribed(false);
          setPushMessage("Push notifications turned off.");
        }
      } else {
        const res = await requestPushSubscription();
        const latest = await getPushStatus().catch(() => null);
        if (latest) {
          setPushSubscribed(latest.subscribed);
          setPushPermission(latest.permission);
        }
        if (res.success) {
          setPushSubscribed(true);
          setPushMessage("Push notifications enabled!");
        } else {
          setPushMessage(
            res.error ||
              "Permission not granted. Check browser notification settings."
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update push notifications.";
      setPushMessage(msg);
      toast.error(msg);
    } finally {
      setPushBusy(false);
    }
  }

  const presetSeeds = DEFAULT_AVATAR_SEEDS.map((s) =>
    avatarBatch === 0 ? s : `${s}-${avatarBatch}`
  );

  async function handlePickPresetAvatar(url: string) {
    if (uploadingAvatar) return;
    setUploadingAvatar(true);
    try {
      await onUpdateProfile({ avatarUrl: url });
      setAvatarUrl(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update avatar");
    } finally {
      setUploadingAvatar(false);
    }
  }

  const timezoneOptions = COMMON_TIMEZONES.includes(timezone)
    ? COMMON_TIMEZONES
    : [timezone, ...COMMON_TIMEZONES];

  async function handleAvatarSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const { blob, dataUrl, mime } = await compressAvatarFile(file);

      // Try presigned S3 upload first, gracefully falling back to compressed data URL
      const presignRes = await fetch("/api/partner/profile/avatar", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "presign", contentType: mime }),
      });

      let finalUrl = dataUrl;
      if (presignRes.ok) {
        const presign = (await presignRes.json()) as {
          s3Available?: boolean;
          uploadUrl?: string;
          publicUrl?: string;
          key?: string;
        };
        if (presign.s3Available && presign.uploadUrl && presign.publicUrl) {
          const putRes = await fetch(presign.uploadUrl, {
            method: "PUT",
            headers: { "Content-Type": mime },
            body: blob,
          });
          if (putRes.ok) {
            finalUrl = presign.publicUrl;
            await onUpdateProfile({ avatarUrl: finalUrl });
            setAvatarUrl(finalUrl);
            return;
          }
        }
      }

      const dataRes = await fetch("/api/partner/profile/avatar", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "data_url", dataUrl: finalUrl }),
      });
      if (!dataRes.ok) {
        const errData = await dataRes.json().catch(() => ({}));
        throw new Error(errData.error || "Could not upload avatar");
      }
      const body = (await dataRes.json()) as { activeProfile: PartnerProfileSummary };
      setAvatarUrl(body.activeProfile.avatarUrl);
      await onUpdateProfile({ avatarUrl: body.activeProfile.avatarUrl });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload avatar");
    } finally {
      setUploadingAvatar(false);
      e.target.value = "";
    }
  }

  async function handleClearAvatar() {
    if (uploadingAvatar) return;
    setUploadingAvatar(true);
    try {
      const res = await fetch("/api/partner/profile/avatar", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "clear" }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Could not remove avatar");
      }
      setAvatarUrl(null);
      await onUpdateProfile({ avatarUrl: null });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove avatar");
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleSaveAll(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await onUpdateProfile({
        displayName: displayName.trim() || activeProfile.displayName,
        username: username.trim() || null,
        bio: bio.trim() || null,
        identityColor,
        timezone,
        themeMode,
        dailyFocusGoalMin: Math.max(10, parseInt(dailyFocusGoalMin, 10) || 120),
        pomodoroWorkMin: Math.max(5, parseInt(pomodoroWorkMin, 10) || 25),
        shortBreakMin: Math.max(1, parseInt(shortBreakMin, 10) || 5),
        longBreakMin: Math.max(5, parseInt(longBreakMin, 10) || 15),
        soundEnabled,
        autoStartBreaks,
        shareTodos,
        shareRoutines,
        shareHabits,
        shareLiveFocus,
      });
      setTheme(themeMode);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2500);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save settings — please retry");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateInvite() {
    if (partnerBusy) return;
    setPartnerBusy("create_invite");
    setPartnerActionErr(null);
    setPartnerActionMsg(null);
    try {
      const res = await fetch("/api/partner/partnership", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_invite" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPartnerActionErr(data.error || "Failed to create invite code.");
        return;
      }
      setInviteCode(data.inviteCode);
    } catch (err) {
      setPartnerActionErr(
        err instanceof Error ? err.message : "Network error creating invite code."
      );
    } finally {
      setPartnerBusy(null);
    }
  }

  async function handleAcceptInvite() {
    if (!joinCodeInput.trim() || partnerBusy) return;
    setPartnerBusy("accept_invite");
    setPartnerActionErr(null);
    setPartnerActionMsg(null);
    try {
      const res = await fetch("/api/partner/partnership", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "accept_invite", code: joinCodeInput.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPartnerActionErr(data.error || "Invalid invite code.");
        return;
      }
      setPartnerActionMsg("Partner connected! Refreshing...");
      setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      setPartnerActionErr(
        err instanceof Error ? err.message : "Network error connecting partner."
      );
    } finally {
      setPartnerBusy(null);
    }
  }

  async function handleDisconnectPartner() {
    if (partnerBusy) return;
    setPartnerBusy("disconnect");
    setPartnerActionErr(null);
    try {
      const res = await fetch("/api/partner/partnership", {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setPartnerActionErr(data.error || "Failed to disconnect partner.");
        return;
      }
      window.location.reload();
    } catch (err) {
      setPartnerActionErr(
        err instanceof Error ? err.message : "Network error disconnecting partner."
      );
    } finally {
      setPartnerBusy(null);
    }
  }

  async function handleSignOut() {
    if (partnerBusy) return;
    setPartnerBusy("sign_out");
    try {
      await resetLocalSyncState();
      const supabase = createClient();
      await supabase.auth.signOut();
      window.location.href = "/login";
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sign out — please retry");
      setPartnerBusy(null);
    }
  }

  return (
    <form onSubmit={handleSaveAll} className="space-y-5">
      {/* Avatar & Identity Card */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-4">
        <h2 className="text-lg font-bold partner-serif">Profile &amp; Avatar</h2>

        <div className="flex items-center gap-4">
          <div className="relative">
            <PartnerAvatar
              name={displayName || activeProfile.displayName}
              avatarUrl={avatarUrl}
              color={identityColor}
              size="lg"
            />
            <button
              type="button"
              disabled={uploadingAvatar}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Upload avatar"
              className="absolute -bottom-1 -right-1 h-7 w-7 rounded-full bg-foreground text-background flex items-center justify-center shadow-md touch-manipulation"
            >
              <Camera className="h-3.5 w-3.5" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleAvatarSelect}
            />
          </div>

          <div className="space-y-1.5 flex-1">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileInputRef.current?.click()}
                className="rounded-full bg-muted px-3 py-1.5 text-xs font-semibold hover:bg-muted/80"
              >
                {uploadingAvatar ? "Uploading..." : "Change Photo"}
              </button>
              {avatarUrl && (
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => void handleClearAvatar()}
                  className="inline-flex items-center gap-1 rounded-full bg-background/70 px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Remove</span>
                </button>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Shown on tasks, calendar blocks, live focus &amp; stats.
            </p>
          </div>
        </div>

        {/* Open-Source DiceBear Avatar Picker */}
        <div className="rounded-2xl bg-background/55 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Choose an Avatar
            </span>
            <button
              type="button"
              onClick={() => setAvatarBatch((b) => b + 1)}
              className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold hover:bg-muted/80"
            >
              <Shuffle className="h-3 w-3" />
              <span>Shuffle</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {DICEBEAR_STYLES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setAvatarStyle(st.id)}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors",
                  avatarStyle === st.id
                    ? "bg-foreground text-background"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
            {presetSeeds.map((seed) => {
              const url = buildDiceBearAvatarUrl(seed, avatarStyle);
              const selected = avatarUrl === url;
              return (
                <button
                  key={url}
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => void handlePickPresetAvatar(url)}
                  aria-label={`Choose avatar ${seed}`}
                  className={cn(
                    "rounded-full p-0.5 flex items-center justify-center transition-transform hover:scale-105 active:scale-95",
                    selected ? "ring-2 ring-foreground" : "ring-1 ring-border"
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={seed}
                    className="h-10 w-10 rounded-full bg-muted object-cover"
                  />
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
              Display Name
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-2xl bg-background/70 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
              Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="@nickname"
              className="w-full rounded-2xl bg-background/70 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
          </div>
        </div>

        <div>
          <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1">
            Status / Bio
          </label>
          <input
            type="text"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="What are you focusing on this week?"
            className="w-full rounded-2xl bg-background/70 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
          />
        </div>

        <div>
          <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block mb-1.5">
            Identity Color
          </label>
          <div className="flex gap-2.5">
            {IDENTITY_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Select identity color ${c}`}
                onClick={() => setIdentityColor(c)}
                className={cn(
                  "h-8 w-8 rounded-full transition-transform",
                  identityColor === c ? "scale-110 ring-2 ring-offset-2 ring-foreground" : ""
                )}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Timezone & Theme */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-3.5">
        <h3 className="text-base font-bold partner-serif">Timezone &amp; Appearance</h3>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-muted-foreground" />
              Timezone
            </label>
            <button
              type="button"
              onClick={() => {
                const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
                if (detected) setTimezone(detected);
              }}
              className="text-xs font-semibold"
              style={{ color: "#F06A4E" }}
            >
              Detect Current
            </button>
          </div>
          <select
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full rounded-2xl bg-background/70 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
          >
            {timezoneOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        <div>
          <p className="text-xs font-semibold mb-1.5">Theme Mode</p>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-muted">
            {(["light", "dark", "system"] as const).map((tm) => (
              <button
                key={tm}
                type="button"
                onClick={() => setThemeMode(tm)}
                className={cn(
                  "rounded-xl py-2 text-xs font-semibold capitalize transition-all",
                  themeMode === tm ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                )}
              >
                {tm}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Personal Goals & Pomodoro Defaults */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-3.5">
        <div>
          <h3 className="text-base font-bold partner-serif">Daily Goals &amp; Pomodoro Defaults</h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            To-Do and Habit daily targets adjust automatically from your tasks and scheduled habits for today.
          </p>
        </div>

        <div>
          <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
            Daily Focus Goal (min)
          </label>
          <input
            type="number"
            min={10}
            max={720}
            value={dailyFocusGoalMin}
            onChange={(e) => setDailyFocusGoalMin(e.target.value)}
            className="w-full rounded-xl bg-background/70 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
          />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
              Work (min)
            </label>
            <input
              type="number"
              min={5}
              max={120}
              value={pomodoroWorkMin}
              onChange={(e) => setPomodoroWorkMin(e.target.value)}
              className="w-full rounded-xl bg-background/70 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
              Short Break
            </label>
            <input
              type="number"
              min={1}
              max={45}
              value={shortBreakMin}
              onChange={(e) => setShortBreakMin(e.target.value)}
              className="w-full rounded-xl bg-background/70 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-muted-foreground block mb-1">
              Long Break
            </label>
            <input
              type="number"
              min={5}
              max={60}
              value={longBreakMin}
              onChange={(e) => setLongBreakMin(e.target.value)}
              className="w-full rounded-xl bg-background/70 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-foreground/20"
            />
          </div>
        </div>

        <div className="space-y-2 pt-1">
          {[
            {
              label: "Timer completion sound",
              checked: soundEnabled,
              onChange: setSoundEnabled,
            },
            {
              label: "Auto-start break timer",
              checked: autoStartBreaks,
              onChange: setAutoStartBreaks,
            },
          ].map((item) => (
            <label key={item.label} className="flex items-center justify-between text-xs font-medium cursor-pointer">
              <span>{item.label}</span>
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => item.onChange(e.target.checked)}
                className="h-4 w-4 accent-foreground"
              />
            </label>
          ))}
        </div>
      </section>

      {/* Privacy & Sharing */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-3">
        <h3 className="text-base font-bold partner-serif">Partner Sharing &amp; Privacy</h3>
        {[
          {
            label: "Share my To-Dos",
            desc: "Show tasks marked visible on partner's Both / Partner filter",
            checked: shareTodos,
            onChange: setShareTodos,
          },
          {
            label: "Share my Daily Routines",
            desc: "Let partner see your daily checklist progress",
            checked: shareRoutines,
            onChange: setShareRoutines,
          },
          {
            label: "Share my Habits",
            desc: "Compare streaks and GitHub activity heatmaps together",
            checked: shareHabits,
            onChange: setShareHabits,
          },
          {
            label: "Share Live Pomodoro Status",
            desc: "Show what you're currently focusing on in real time",
            checked: shareLiveFocus,
            onChange: setShareLiveFocus,
          },
        ].map((toggle) => (
          <div key={toggle.label} className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold">{toggle.label}</p>
              <p className="text-[11px] text-muted-foreground">{toggle.desc}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={toggle.checked}
              aria-label={toggle.label}
              onClick={() => toggle.onChange(!toggle.checked)}
              className="relative inline-flex h-6 w-11 shrink-0 rounded-full p-0.5 transition-colors touch-manipulation"
              style={{ backgroundColor: toggle.checked ? "#432E22" : "#D8CEC0" }}
            >
              <span
                className={cn(
                  "inline-block h-5 w-5 rounded-full bg-white shadow transition-transform",
                  toggle.checked ? "translate-x-5" : "translate-x-0"
                )}
              />
            </button>
          </div>
        ))}
      </section>

      <button
        type="submit"
        disabled={saving}
        className="w-full inline-flex items-center justify-center gap-2 rounded-full py-3.5 text-sm font-bold espresso-pill disabled:opacity-75 transition-transform active:scale-[0.99] touch-manipulation"
      >
        {saving ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Saving...</span>
          </>
        ) : savedToast ? (
          <>
            <Check className="h-4 w-4" />
            <span>Saved!</span>
          </>
        ) : (
          <span>Save All Settings</span>
        )}
      </button>

      {/* Push Notifications Card */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-9 w-9 rounded-2xl bg-[#FAF8F4] dark:bg-[#2F251F] flex items-center justify-center shrink-0">
              {pushSubscribed ? (
                <Bell className="h-4 w-4 text-[#8C5E3C]" />
              ) : (
                <BellOff className="h-4 w-4 text-muted-foreground" />
              )}
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-bold partner-serif">
                Push Notifications
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Live partner Pomodoro alerts and scheduled habit reminders
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!pushSupported || pushBusy}
            onClick={() => void handleTogglePush()}
            className={cn(
              "shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-all touch-manipulation disabled:opacity-50",
              pushSubscribed
                ? "bg-[#FAF8F4] dark:bg-[#2F251F] text-foreground"
                : "espresso-pill"
            )}
          >
            {pushBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>
              {pushBusy
                ? "Updating..."
                : pushSubscribed
                  ? "Turn Off"
                  : "Turn On"}
            </span>
          </button>
        </div>

        {!pushSupported ? (
          <p className="text-[11px] text-muted-foreground">
            Push notifications aren&apos;t supported in this browser.
          </p>
        ) : pushPermission === "denied" && !pushSubscribed ? (
          <p className="text-[11px] text-destructive font-medium">
            Notifications are blocked in your browser settings. Allow notifications for this site to receive live partner alerts.
          </p>
        ) : pushMessage ? (
          <p className="text-[11px] font-medium text-foreground">{pushMessage}</p>
        ) : null}
      </section>

      {/* Pairing & Device Controls */}
      <section className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-4">
        <div className="space-y-1">
          <h3 className="text-base font-bold partner-serif">Connect a Partner</h3>
          <p className="text-[11px] text-muted-foreground">
            Your partner can create their own personal account, use the app solo, and connect with you anytime via an invite code.
          </p>
        </div>

        {partnerActionErr && (
          <div className="rounded-2xl bg-destructive/10 px-3 py-2 text-xs text-destructive font-medium">
            {partnerActionErr}
          </div>
        )}
        {partnerActionMsg && (
          <div className="rounded-2xl bg-muted px-3 py-2 text-xs font-medium">
            {partnerActionMsg}
          </div>
        )}

        {partnerConnected && otherProfile ? (
          <div className="space-y-3 rounded-2xl bg-muted/60 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <PartnerAvatar
                  name={otherProfile.displayName}
                  avatarUrl={otherProfile.avatarUrl}
                  color={otherProfile.identityColor}
                  size="sm"
                />
                <div>
                  <p className="text-xs font-bold">{otherProfile.displayName}</p>
                  <p className="text-[11px] text-muted-foreground">Connected partner</p>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(partnerBusy)}
                onClick={() => void handleDisconnectPartner()}
                className="inline-flex items-center gap-1.5 rounded-full bg-background/70 px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                {partnerBusy === "disconnect" && <Loader2 className="h-3 w-3 animate-spin" />}
                <span>{partnerBusy === "disconnect" ? "Disconnecting..." : "Disconnect"}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Create & Share Invite Code */}
            <div className="rounded-2xl bg-background/55 p-3 space-y-2.5">
              <p className="text-xs font-semibold">1. Invite your partner</p>
              {!inviteCode ? (
                <button
                  type="button"
                  disabled={Boolean(partnerBusy)}
                  onClick={() => void handleCreateInvite()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-bold espresso-pill disabled:opacity-60"
                >
                  {partnerBusy === "create_invite" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Link2 className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {partnerBusy === "create_invite"
                      ? "Generating..."
                      : "Generate Partner Invite Code"}
                  </span>
                </button>
              ) : (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2">
                    <span className="font-mono text-sm font-bold tracking-wider">
                      {inviteCode}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const joinUrl =
                            typeof window !== "undefined"
                              ? `${window.location.origin}/partner/join?code=${encodeURIComponent(inviteCode)}`
                              : `/partner/join?code=${encodeURIComponent(inviteCode)}`;
                          await navigator.clipboard.writeText(joinUrl);
                          setCopiedInvite(true);
                          setTimeout(() => setCopiedInvite(false), 2000);
                        } catch {
                          toast.error("Could not copy link — copy the code manually");
                        }
                      }}
                      className="rounded-full bg-foreground text-background px-3 py-1 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Copy className="h-3 w-3" />
                      <span>{copiedInvite ? "Link Copied!" : "Copy Join Link"}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Send this link or code to your partner so they can sign up with their own email or connect an existing account.
                  </p>
                </div>
              )}
            </div>

            {/* Or Enter Partner's Code */}
            <div className="rounded-2xl bg-background/55 p-3 space-y-2">
              <p className="text-xs font-semibold">2. Or enter your partner&apos;s invite code</p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="ABCD-1234"
                  className="flex-1 rounded-xl bg-background/70 px-3 py-2 text-xs font-mono uppercase focus:outline-none focus:ring-2 focus:ring-foreground/20"
                />
                <button
                  type="button"
                  disabled={!joinCodeInput.trim() || Boolean(partnerBusy)}
                  onClick={() => void handleAcceptInvite()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-foreground text-background px-4 py-2 text-xs font-semibold disabled:opacity-50"
                >
                  {partnerBusy === "accept_invite" && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>{partnerBusy === "accept_invite" ? "Connecting..." : "Connect"}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Replay Welcome Tour (Partner App) */}
        {activeProfile.appMode === "partner_lite" && (
          <button
            type="button"
            onClick={() => resetWelcomeTourSeen(activeProfile.id)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-background/70 py-2.5 text-xs font-semibold text-foreground hover:opacity-85 transition-opacity touch-manipulation"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Replay Welcome &amp; App Tour</span>
          </button>
        )}

        {/* Account Sign Out */}
        <button
          type="button"
          disabled={Boolean(partnerBusy)}
          onClick={() => void handleSignOut()}
          className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-background/70 py-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors disabled:opacity-50"
        >
          {partnerBusy === "sign_out" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <LogOut className="h-3.5 w-3.5" />
          )}
          <span>{partnerBusy === "sign_out" ? "Signing out..." : "Sign Out"}</span>
        </button>
      </section>
    </form>
  );
}
