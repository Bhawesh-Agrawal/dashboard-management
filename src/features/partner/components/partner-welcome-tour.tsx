"use client";

import { useState, useSyncExternalStore } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  CheckCircle2,
  Eye,
  Flame,
  Home,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  Timer,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { PartnerProfileSummary } from "../types";
import { PartnerAvatar } from "./partner-avatar";
import { SketchCharacter, type SketchSceneKey } from "./sketch-illustrations";

const WELCOME_STORAGE_PREFIX = "partner_welcome_seen_v1:";
const TOUR_EVENT_NAME = "partner-welcome-tour-change";

export function getWelcomeSeenStorageKey(profileId: string): string {
  return `${WELCOME_STORAGE_PREFIX}${profileId}`;
}

export function markWelcomeTourSeen(profileId: string): void {
  if (typeof window === "undefined" || !profileId) return;
  try {
    window.localStorage.setItem(getWelcomeSeenStorageKey(profileId), "1");
    window.dispatchEvent(new Event(TOUR_EVENT_NAME));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function resetWelcomeTourSeen(profileId: string): void {
  if (typeof window === "undefined" || !profileId) return;
  try {
    window.localStorage.removeItem(getWelcomeSeenStorageKey(profileId));
    window.dispatchEvent(new Event(TOUR_EVENT_NAME));
  } catch {
    // Ignore storage errors
  }
}

function subscribeToWelcomeStore(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(TOUR_EVENT_NAME, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(TOUR_EVENT_NAME, handler);
  };
}

interface TourSlide {
  id: string;
  badge: string;
  title: string;
  description: string;
  scene: SketchSceneKey;
  navLabel: string;
  navIcon: React.ComponentType<{ className?: string }>;
  highlights: Array<{ icon: React.ComponentType<{ className?: string }>; text: string }>;
}

const TOUR_SLIDES: TourSlide[] = [
  {
    id: "home",
    badge: "1 · Home & Today's Mission",
    title: "Your calm daily command center",
    description:
      "Start each day with the 7-day strip and Today's Mission spotlighting what matters next. Switch seamlessly between your own items and both partners.",
    scene: "reading",
    navLabel: "Home",
    navIcon: Home,
    highlights: [
      { icon: Users, text: "Tap the single or double user icon anytime to filter Mine vs Both" },
      { icon: CheckCircle2, text: "Switch between Left, Done, and Upcoming pills to track progress" },
      { icon: Sparkles, text: "Cheer completed tasks when your partner finishes something" },
    ],
  },
  {
    id: "items",
    badge: "2 · To-Dos, Routines & Habits",
    title: "Track tasks, daily checklists & streaks",
    description:
      "Tap the + button in the bottom bar to add a To-Do, Daily Routine, or Habit with its own sketch character, count target, and privacy switch.",
    scene: "routine",
    navLabel: "+ New Item",
    navIcon: Plus,
    highlights: [
      { icon: Flame, text: "Habits include 14-day dot matrices and bar trackers on each card" },
      { icon: BarChart3, text: "Tap any Routine or Habit card to open its full History & Streak page" },
      { icon: Pencil, text: "Edit any item or toggle visibility with the eye icon anytime" },
    ],
  },
  {
    id: "focus",
    badge: "3 · Pomodoro & Routine Timers",
    title: "Focus on To-Dos, Habits & Routines",
    description:
      "Run Pomodoro intervals or a Stopwatch linked directly to a To-Do, Habit, or Daily Routine—and check it off automatically when you finish.",
    scene: "meditation",
    navLabel: "Focus",
    navIcon: Timer,
    highlights: [
      { icon: Timer, text: "Tap the Timer icon on any To-Do, Routine, or Habit to start immediately" },
      { icon: Sparkles, text: "Your partner sees a live focus banner and can cheer you on" },
      { icon: Check, text: "Rate your session and save minutes straight to your daily goals" },
    ],
  },
  {
    id: "calendar",
    badge: "4 · Shared Timeline & Month Grid",
    title: "Plan your hours side by side",
    description:
      "See timed To-Dos, Habits, and Routines across a clean hourly timeline or switch to Month view to spot upcoming days at a glance.",
    scene: "writing",
    navLabel: "Calendar",
    navIcon: CalendarDays,
    highlights: [
      { icon: Plus, text: "Tap any empty hour slot to schedule a task right at that time" },
      { icon: CalendarDays, text: "Tap any block to complete, edit, start focus, or cheer" },
      { icon: Users, text: "Filter Mine vs Both right from the top of the calendar" },
    ],
  },
  {
    id: "stats",
    badge: "5 · Momentum & 90-Day Heatmaps",
    title: "Celebrate streaks & compare together",
    description:
      "Watch your consistency build with 28-day habit trackers, weekly rhythm bars, Duo Streaks, and side-by-side 90-day GitHub-style heatmaps.",
    scene: "exercise",
    navLabel: "Stats",
    navIcon: BarChart3,
    highlights: [
      { icon: Flame, text: "Duo Streak grows on every day both you and your partner stay active" },
      { icon: BarChart3, text: "Tap any day square on the heatmap to compare completions & focus minutes" },
      { icon: CheckCircle2, text: "Ring gauges track your daily To-Do, Habit, and Focus minute goals" },
    ],
  },
  {
    id: "settings",
    badge: "6 · Profile, Avatars & Pairing",
    title: "Make it yours & connect anytime",
    description:
      "Pick a hand-drawn Open Peeps avatar or upload a photo, tune your Pomodoro lengths and timezone, and connect a partner via invite code whenever you're ready.",
    scene: "hydration",
    navLabel: "Profile & Settings",
    navIcon: Settings,
    highlights: [
      { icon: Eye, text: "Control sharing defaults separately for To-Dos, Routines, Habits & Live Focus" },
      { icon: Settings, text: "Tap your avatar or name at the top of Home anytime to open Settings" },
      { icon: Users, text: "Generate or enter an invite code to link accounts in seconds" },
    ],
  },
];

export function PartnerWelcomeTour({
  activeProfile,
  partnerConnected,
}: {
  activeProfile: PartnerProfileSummary;
  partnerConnected: boolean;
}) {
  const storageKey = activeProfile.id
    ? getWelcomeSeenStorageKey(activeProfile.id)
    : "";

  const seenValue = useSyncExternalStore(
    subscribeToWelcomeStore,
    () => {
      if (!storageKey || typeof window === "undefined") return "1";
      try {
        return window.localStorage.getItem(storageKey) ?? "0";
      } catch {
        return "1";
      }
    },
    () => "1"
  );

  // step = -1 is the Welcome hero screen; 0..TOUR_SLIDES.length-1 are the tour slides
  const [step, setStep] = useState<number>(-1);

  if (!storageKey || seenValue === "1") {
    return null;
  }

  const handleFinish = () => {
    setStep(-1);
    markWelcomeTourSeen(activeProfile.id);
  };

  const isWelcomeScreen = step < 0;
  const activeSlide = !isWelcomeScreen ? TOUR_SLIDES[step] : null;
  const isLastSlide = step === TOUR_SLIDES.length - 1;

  return (
    <div
      className="fixed inset-0 z-50 partner-theme partner-ambient-bg overflow-y-auto flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label={isWelcomeScreen ? "Welcome to Partner Companion" : "App feature tour"}
    >
      <div className="w-full max-w-lg my-auto">
        {isWelcomeScreen ? (
          /* ─── ONE-TIME WELCOME SCREEN (IMAGE 1 LEFT MOCKUP INSPIRED) ─── */
          <div className="rounded-[2rem] bg-[#FAF8F4] dark:bg-[#231B16] p-6 sm:p-8 shadow-2xl space-y-6 text-center relative overflow-hidden">
            <button
              type="button"
              onClick={handleFinish}
              aria-label="Skip welcome screen"
              className="absolute top-4 right-4 h-9 w-9 rounded-full bg-[#EFEAE1] dark:bg-[#3A2C23] flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors touch-manipulation"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Fanned Layered Sketch Cards */}
            <div className="relative h-44 flex items-center justify-center pt-2" aria-hidden="true">
              <div className="absolute -translate-x-16 translate-y-2 -rotate-12 w-32 rounded-2xl bg-[#EFEAE1] dark:bg-[#2F251F] p-3 shadow-md">
                <SketchCharacter scene="exercise" className="h-16 w-16 mx-auto" />
                <p className="text-[10px] font-bold partner-serif mt-1 truncate">Evening Walk</p>
              </div>
              <div className="absolute translate-x-16 translate-y-2 rotate-12 w-32 rounded-2xl bg-[#EFEAE1] dark:bg-[#2F251F] p-3 shadow-md">
                <SketchCharacter scene="reading" className="h-16 w-16 mx-auto" />
                <p className="text-[10px] font-bold partner-serif mt-1 truncate">Read 30 Mins</p>
              </div>
              <div className="relative z-10 w-36 rounded-2xl bg-[#F2ECE2] dark:bg-[#362921] p-3.5 shadow-xl">
                <SketchCharacter scene="meditation" className="h-20 w-20 mx-auto" />
                <p className="text-xs font-bold partner-serif mt-1">Daily Momentum</p>
              </div>
            </div>

            {/* Greeting & Avatar */}
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full bg-[#EFEAE1] dark:bg-[#2F251F] px-3 py-1">
                <PartnerAvatar
                  name={activeProfile.displayName}
                  avatarUrl={activeProfile.avatarUrl}
                  color={activeProfile.identityColor}
                  size="xs"
                />
                <span className="text-xs font-bold text-foreground">
                  Welcome, {activeProfile.displayName}
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-bold partner-serif text-foreground leading-tight">
                Daily Momentum
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-sm mx-auto leading-relaxed">
                Consistency, one small habit at a time. Track your To-Dos, Daily Routines, Habits, and Focus sessions{" "}
                {partnerConnected ? "together with your partner." : "solo or with a partner anytime."}
              </p>
            </div>

            {/* Two Warm Preview Tiles */}
            <div className="grid grid-cols-2 gap-3 text-left">
              <div className="rounded-2xl bg-[#EFEAE1] dark:bg-[#2B211B] p-3.5">
                <p className="text-lg font-bold partner-serif">3-in-1</p>
                <p className="text-[11px] font-medium text-muted-foreground mt-0.5">
                  To-Dos, Routines &amp; Habits in one calm flow
                </p>
              </div>
              <div className="rounded-2xl bg-[#EFEAE1] dark:bg-[#2B211B] p-3.5">
                <p className="text-lg font-bold partner-serif">Live Sync</p>
                <p className="text-[11px] font-medium text-muted-foreground mt-0.5">
                  Focus timers, 90-day heatmaps &amp; cheers
                </p>
              </div>
            </div>

            {/* Actions */}
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => setStep(0)}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full py-3.5 text-sm font-bold bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-lg transition-transform active:scale-[0.98] touch-manipulation"
              >
                <span>Take a 1-Minute Tour</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleFinish}
                className="w-full rounded-full py-2.5 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors touch-manipulation"
              >
                Skip to App
              </button>
            </div>
          </div>
        ) : activeSlide ? (
          /* ─── GUIDED FEATURE TOUR SLIDES (STEPS 1..6) ─────────────────── */
          <div className="rounded-[2rem] bg-[#FAF8F4] dark:bg-[#231B16] p-6 sm:p-7 shadow-2xl space-y-5 relative">
            {/* Top Bar: Step Badge + Skip */}
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-full bg-[#EFEAE1] dark:bg-[#3A2C23] px-3 py-1 text-[11px] font-bold text-foreground">
                {activeSlide.badge}
              </span>
              <button
                type="button"
                onClick={handleFinish}
                className="rounded-full px-3 py-1 text-xs font-bold text-muted-foreground hover:text-foreground transition-colors touch-manipulation"
              >
                Skip tour
              </button>
            </div>

            {/* Illustrated Focus Preview */}
            <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#2B211B] p-5 flex items-center justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] px-2.5 py-0.5 text-[10px] font-bold">
                  <activeSlide.navIcon className="h-2.5 w-2.5" />
                  {activeSlide.navLabel}
                </span>
                <h2 className="text-xl sm:text-2xl font-bold partner-serif text-foreground leading-snug">
                  {activeSlide.title}
                </h2>
              </div>
              <SketchCharacter
                scene={activeSlide.scene}
                className="h-24 w-24 shrink-0"
              />
            </div>

            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              {activeSlide.description}
            </p>

            {/* Key Capabilities List */}
            <div className="space-y-2">
              {activeSlide.highlights.map((h) => (
                <div
                  key={h.text}
                  className="flex items-start gap-2.5 rounded-2xl bg-[#EFEAE1]/75 dark:bg-[#2B211B]/80 px-3.5 py-2.5"
                >
                  <span className="h-6 w-6 rounded-full bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] flex items-center justify-center shrink-0 mt-0.5">
                    <h.icon className="h-3.5 w-3.5" />
                  </span>
                  <p className="text-xs font-semibold text-foreground leading-snug">
                    {h.text}
                  </p>
                </div>
              ))}
            </div>

            {/* Progress Dots */}
            <div className="flex items-center justify-center gap-1.5 pt-1" aria-label={`Step ${step + 1} of ${TOUR_SLIDES.length}`}>
              {TOUR_SLIDES.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStep(idx)}
                  aria-label={`Go to tour step ${idx + 1}: ${s.navLabel}`}
                  className={cn(
                    "h-2 rounded-full transition-all touch-manipulation",
                    idx === step
                      ? "w-6 bg-[#432E22] dark:bg-[#E7DDD0]"
                      : "w-2 bg-[#D8CEC0] dark:bg-[#4A3B31]"
                  )}
                />
              ))}
            </div>

            {/* Footer Controls */}
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setStep((s) => s - 1)}
                className="inline-flex items-center justify-center gap-1 rounded-full bg-[#EFEAE1] dark:bg-[#3A2C23] px-4 py-3 text-xs font-bold text-foreground transition-transform active:scale-95 touch-manipulation"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>

              {isLastSlide ? (
                <button
                  type="button"
                  onClick={handleFinish}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-full py-3 text-sm font-bold bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-md transition-transform active:scale-[0.98] touch-manipulation"
                >
                  <Check className="h-4 w-4" />
                  <span>Get Started</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStep((s) => s + 1)}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-full py-3 text-sm font-bold bg-[#432E22] text-[#FAF8F4] dark:bg-[#E7DDD0] dark:text-[#231B16] shadow-md transition-transform active:scale-[0.98] touch-manipulation"
                >
                  <span>Next</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
