"use client";

import { createContext, useContext, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  CalendarDays,
  Home,
  Loader2,
  LogOut,
  Plus,
  Settings,
  Timer,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useSync } from "@/lib/sync/provider";
import { resetLocalSyncState } from "@/lib/sync/db";
import { createClient } from "@/features/auth/lib/supabase-browser";
import { usePartnerSync } from "../lib/use-partner-sync";
import type { PartnerBundle, PartnerRoutineItem, PartnerTaskItem } from "../types";
import { PartnerAvatar } from "./partner-avatar";
import {
  PartnerQuickCreateSheet,
  type QuickCreateKind,
} from "./partner-quick-create-sheet";
import { PartnerWelcomeTour } from "./partner-welcome-tour";
import { PartnerNotificationPrompt } from "./partner-notification-prompt";

type PartnerSyncValue = ReturnType<typeof usePartnerSync> & {
  openCreateSheet: (opts?: {
    kind?: QuickCreateKind;
    dateStr?: string | null;
    hourStr?: string | null;
  }) => void;
  openEditTaskSheet: (task: PartnerTaskItem) => void;
  openEditRoutineSheet: (routine: PartnerRoutineItem) => void;
  startFocusForTask: (task: PartnerTaskItem) => void;
  startFocusForRoutine: (routine: PartnerRoutineItem) => void;
  openRoutineDetail: (routine: PartnerRoutineItem) => void;
};

const PartnerContext = createContext<PartnerSyncValue | null>(null);

export function usePartnerContext(): PartnerSyncValue {
  const ctx = useContext(PartnerContext);
  if (!ctx) throw new Error("usePartnerContext must be used inside PartnerAppShell");
  return ctx;
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

export function PartnerAppShell({
  initialBundle,
  children,
}: {
  initialBundle: PartnerBundle;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { isOnline, isSyncing, dirtyCount } = useSync();
  const partnerSync = usePartnerSync(initialBundle);

  const [createOpen, setCreateOpen] = useState(false);
  const [createKind, setCreateKind] = useState<QuickCreateKind>("todo");
  const [createDate, setCreateDate] = useState<string | null>(null);
  const [createHour, setCreateHour] = useState<string | null>(null);
  const [editingTask, setEditingTask] = useState<PartnerTaskItem | null>(null);
  const [editingRoutine, setEditingRoutine] = useState<PartnerRoutineItem | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const openCreateSheet = (opts?: {
    kind?: QuickCreateKind;
    dateStr?: string | null;
    hourStr?: string | null;
  }) => {
    setEditingTask(null);
    setEditingRoutine(null);
    setCreateKind(opts?.kind ?? "todo");
    setCreateDate(opts?.dateStr ?? null);
    setCreateHour(opts?.hourStr ?? null);
    setCreateOpen(true);
  };

  const openEditTaskSheet = (task: PartnerTaskItem) => {
    setEditingRoutine(null);
    setEditingTask(task);
    setCreateOpen(true);
  };

  const openEditRoutineSheet = (routine: PartnerRoutineItem) => {
    setEditingTask(null);
    setEditingRoutine(routine);
    setCreateOpen(true);
  };

  const startFocusForTask = (task: PartnerTaskItem) => {
    router.push(`/p/focus?taskId=${encodeURIComponent(task.id)}`);
  };

  const startFocusForRoutine = (routine: PartnerRoutineItem) => {
    router.push(`/p/focus?routineId=${encodeURIComponent(routine.id)}`);
  };

  const openRoutineDetail = (routine: PartnerRoutineItem) => {
    router.push(`/p/habits/${encodeURIComponent(routine.id)}`);
  };

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await resetLocalSyncState();
      const supabase = createClient();
      await supabase.auth.signOut();
      window.location.href = "/login";
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sign out — please retry");
      setSigningOut(false);
    }
  }

  const navItems = [
    { href: "/p", label: "Home", icon: Home, match: (p: string) => p === "/p" },
    {
      href: "/p/calendar",
      label: "Calendar",
      icon: CalendarDays,
      match: (p: string) => p.startsWith("/p/calendar"),
    },
    {
      href: "/p/focus",
      label: "Focus",
      icon: Timer,
      match: (p: string) => p.startsWith("/p/focus"),
      badge: Boolean(partnerSync.livePartnerSession),
    },
    {
      href: "/p/stats",
      label: "Stats",
      icon: BarChart3,
      match: (p: string) => p.startsWith("/p/stats"),
    },
  ];

  const desktopNavItems = [
    ...navItems,
    {
      href: "/p/settings",
      label: "Settings",
      icon: Settings,
      match: (p: string) => p.startsWith("/p/settings"),
      badge: false,
    },
  ];

  return (
    <PartnerContext.Provider
      value={{
        ...partnerSync,
        openCreateSheet,
        openEditTaskSheet,
        openEditRoutineSheet,
        startFocusForTask,
        startFocusForRoutine,
        openRoutineDetail,
      }}
    >
      <div className="min-h-dvh partner-theme partner-ambient-bg text-foreground">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 glass-surface !rounded-none z-30">
          <div className="p-5">
            <Link
              href="/p/settings"
              className="flex items-center gap-3 min-w-0 hover:opacity-90 transition-opacity"
            >
              <PartnerAvatar
                name={partnerSync.activeProfile.displayName}
                avatarUrl={partnerSync.activeProfile.avatarUrl}
                color={partnerSync.activeProfile.identityColor}
                size="md"
              />
              <div className="min-w-0">
                <p className="text-base font-bold partner-serif leading-tight text-foreground">
                  {getGreeting()}
                </p>
                <p className="text-xs font-semibold text-muted-foreground truncate mt-0.5">
                  {partnerSync.activeProfile.displayName}
                </p>
              </div>
            </Link>

            <button
              type="button"
              onClick={() => openCreateSheet({ kind: "todo" })}
              className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-bold espresso-pill transition-transform active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" />
              <span>New Item</span>
            </button>
          </div>

          <nav aria-label="Desktop navigation" className="flex-1 p-3 space-y-1">
            {desktopNavItems.map((item) => {
              const active = item.match(pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center justify-between rounded-full px-4 py-2.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] font-bold shadow-xs"
                      : "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5 hover:text-foreground"
                  )}
                >
                  <span className="flex items-center gap-3">
                    <item.icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge && (
                    <span
                      className="h-2 w-2 rounded-full animate-pulse"
                      style={{ backgroundColor: "#C89D7C" }}
                    />
                  )}
                </Link>
              );
            })}
          </nav>

          <div className="p-4 space-y-3">
            {partnerSync.partnerConnected && (
              <div className="flex items-center gap-2.5 rounded-2xl bg-[#EFEAE1] dark:bg-[#271E19] px-3 py-2">
                <PartnerAvatar
                  name={partnerSync.otherProfile.displayName}
                  avatarUrl={partnerSync.otherProfile.avatarUrl}
                  color={partnerSync.otherProfile.identityColor}
                  size="sm"
                  isLive={Boolean(partnerSync.livePartnerSession)}
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">
                    {partnerSync.otherProfile.displayName}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {partnerSync.livePartnerSession ? "Focusing now" : "Connected"}
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50"
            >
              {signingOut ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogOut className="h-3.5 w-3.5" />
              )}
              <span>{signingOut ? "Signing out..." : "Sign Out"}</span>
            </button>
          </div>
        </aside>

        {/* Mobile Top Header (scrolls naturally with content, editorial warm typography) */}
        <header
          className="lg:hidden relative"
          style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
        >
          <div className="max-w-5xl mx-auto flex items-center justify-between gap-3 px-4 sm:px-6 pt-4 pb-1">
            <Link
              href="/p/settings"
              className="flex items-center gap-3 min-w-0 flex-1 touch-manipulation"
            >
              <PartnerAvatar
                name={partnerSync.activeProfile.displayName}
                avatarUrl={partnerSync.activeProfile.avatarUrl}
                color={partnerSync.activeProfile.identityColor}
                size="md"
              />
              <div className="min-w-0">
                <p className="text-sm font-medium text-muted-foreground leading-none">
                  {getGreeting()}
                </p>
                <p className="text-2xl font-bold partner-serif tracking-tight leading-tight text-foreground truncate mt-0.5">
                  {partnerSync.activeProfile.displayName}
                </p>
              </div>
            </Link>

            {(!isOnline || isSyncing || dirtyCount > 0) && (
              <span className="shrink-0 rounded-full bg-[#EFEAE1] dark:bg-[#271E19] px-2.5 py-1 text-[10px] font-bold text-muted-foreground">
                {!isOnline ? "Offline" : isSyncing ? "Syncing" : `${dirtyCount} pending`}
              </span>
            )}
          </div>
        </header>

        {/* Main Content (full responsive desktop width, padded on mobile for tab bar) */}
        <main className="lg:pl-64 min-h-dvh pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] lg:pb-10">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 lg:pt-8">
            {children}
          </div>
        </main>

        {/* Mobile Bottom Detached Two-Pill Navigation Bar (Solid Dock + Espresso Nav Pill + '+' Circle) */}
        <div
          className="lg:hidden fixed inset-x-0 bottom-0 z-40 bg-[#FAF8F4] dark:bg-[#1E1712] pt-2.5 px-4 flex justify-center shadow-[0_-10px_28px_-14px_rgba(61,42,31,0.14)]"
          style={{ paddingBottom: "max(0.85rem, env(safe-area-inset-bottom, 0.85rem))" }}
        >
          <div className="flex items-center justify-center gap-2.5 max-w-md w-full">
            <nav
              aria-label="Partner navigation"
              className="bg-[#432E22] text-[#FAF8F4] dark:bg-[#36251B] dark:text-[#F4EDE4] espresso-pill rounded-full p-1.5 flex items-center gap-1"
            >
              {navItems.map((item) => {
                const active = item.match(pathname);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    aria-label={item.label}
                    className={cn(
                      "relative flex items-center justify-center gap-1.5 h-10 rounded-full text-xs font-bold transition-all duration-200 touch-manipulation",
                      active
                        ? "bg-[#FAF8F4] text-[#3D2A1F] dark:bg-[#F4EDE4] dark:text-[#231B16] px-4 shadow-xs"
                        : "w-10 text-[#FAF8F4]/75 hover:text-[#FAF8F4]"
                    )}
                  >
                    <item.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.3 : 1.8} />
                    {active && <span>{item.label}</span>}
                    {item.badge && !active && (
                      <span
                        className="absolute top-2 right-2 h-2 w-2 rounded-full animate-pulse"
                        style={{ backgroundColor: "#E6A87C" }}
                      />
                    )}
                  </Link>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={() => openCreateSheet({ kind: "todo" })}
              aria-label="Create To-Do, Routine, or Habit"
              className="bg-[#432E22] text-[#FAF8F4] dark:bg-[#36251B] dark:text-[#F4EDE4] espresso-pill h-[52px] w-[52px] shrink-0 rounded-full flex items-center justify-center transition-transform active:scale-95 touch-manipulation"
            >
              <Plus className="h-5 w-5" strokeWidth={2.4} />
            </button>
          </div>
        </div>

        <PartnerQuickCreateSheet
          open={createOpen}
          onClose={() => {
            setCreateOpen(false);
            setEditingTask(null);
            setEditingRoutine(null);
          }}
          timezone={partnerSync.activeProfile.timezone}
          initialKind={createKind}
          initialDate={createDate}
          initialHour={createHour}
          editingTask={editingTask}
          editingRoutine={editingRoutine}
          onCreateTask={partnerSync.createPartnerTask}
          onUpdateTask={partnerSync.updatePartnerTask}
          onCreateRoutine={partnerSync.createPartnerRoutine}
          onUpdateRoutine={partnerSync.updatePartnerRoutine}
        />

        <PartnerWelcomeTour
          activeProfile={partnerSync.activeProfile}
          partnerConnected={partnerSync.partnerConnected}
        />

        <PartnerNotificationPrompt
          activeProfileId={partnerSync.activeProfile.id}
        />
      </div>
    </PartnerContext.Provider>
  );
}
