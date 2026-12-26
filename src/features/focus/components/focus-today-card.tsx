"use client";

import Link from "next/link";
import { ArrowRight, Play, Timer } from "lucide-react";
import type { FocusTodaySummary } from "../lib/analytics-pure";
import { formatDurationClock, formatMinutesHuman } from "../lib/timer-math";
import { FocusSemiGauge } from "./focus-semi-gauge";
import { useFocusTimer } from "./focus-provider";
import { StartFocusTrigger } from "./start-focus-trigger";

export function FocusTodayCard({
  summary,
}: {
  summary?: FocusTodaySummary | null;
}) {
  const { activeTimer, snapshot } = useFocusTimer();

  const todayMinutes = summary?.todayMinutes ?? 0;
  const goalMinutes = summary?.goalMinutes ?? 120;
  const goalPercent = summary?.goalPercent ?? 0;
  const streakDays = summary?.streakDays ?? 0;
  const todaySessions = summary?.todaySessions ?? 0;
  const topTargets = summary?.topTargetsToday ?? [];

  const isRunning = Boolean(activeTimer && snapshot);
  const liveSeconds =
    activeTimer && snapshot
      ? activeTimer.mode === "pomodoro"
        ? snapshot.phaseRemainingSeconds
        : snapshot.totalWorkSeconds
      : 0;

  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Timer className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">Focus</h3>
          {streakDays > 0 && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {streakDays}d streak
            </span>
          )}
        </div>
        <Link
          href="/focus"
          prefetch={false}
          className="text-xs text-muted-foreground hover:text-foreground hover:underline"
        >
          Dashboard
        </Link>
      </div>

      {/* Semi-circle visual */}
      <div className="flex flex-col items-center pt-1">
        <FocusSemiGauge
          size="sm"
          progress={
            isRunning && snapshot
              ? snapshot.progressRatio
              : goalPercent / 100
          }
          eyebrowText={
            isRunning && activeTimer
              ? activeTimer.status === "paused"
                ? "Paused"
                : activeTimer.mode === "pomodoro" &&
                    (snapshot?.phaseRemainingSeconds ?? 0) < 0
                  ? "Overtime"
                  : "Focusing"
              : "Today"
          }
          valueText={
            isRunning
              ? formatDurationClock(liveSeconds)
              : formatMinutesHuman(todayMinutes)
          }
          subText={
            isRunning && activeTimer
              ? activeTimer.title
              : `${goalPercent}% of ${formatMinutesHuman(goalMinutes)} · ${todaySessions}x`
          }
        />
      </div>

      {topTargets.length > 0 && !isRunning && (
        <div className="space-y-1 border-t border-border pt-2.5">
          {topTargets.slice(0, 2).map((t, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-2 text-xs"
            >
              <span className="truncate text-muted-foreground">{t.label}</span>
              <span className="font-mono text-foreground shrink-0">
                {formatMinutesHuman(t.minutes)}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-2 pt-0.5">
        {isRunning ? (
          <Link
            href="/focus"
            prefetch={false}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary text-primary-foreground px-3 min-h-[44px] text-xs font-medium"
          >
            Open Active Timer
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        ) : (
          <>
            <StartFocusTrigger
              variant="button"
              buttonLabel="Start Focus"
              targetType="general"
              mode="pomodoro"
              className="flex-1 bg-primary text-primary-foreground border-primary hover:bg-primary/90 hover:text-primary-foreground [&>svg]:text-primary-foreground"
            />
            <Link
              href="/focus"
              prefetch={false}
              className="inline-flex items-center justify-center rounded-lg border border-border px-3 min-h-[44px] text-xs font-medium hover:bg-muted"
            >
              <Play className="h-3 w-3 mr-1" />
              Pick
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
