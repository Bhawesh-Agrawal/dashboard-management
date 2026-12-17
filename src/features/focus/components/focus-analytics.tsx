"use client";

import { useState } from "react";
import type { FocusAnalyticsReport } from "../lib/analytics-pure";
import type { WeeklyFocusSessionInput } from "../lib/weekly-hours";
import { formatMinutesHuman } from "../lib/timer-math";
import { EmptyState } from "@/components/shared/empty-state";
import { WeeklyFocusHoursCard } from "./weekly-focus-hours-card";

interface FocusAnalyticsProps {
  analytics7d: FocusAnalyticsReport;
  analytics30d: FocusAnalyticsReport;
  analytics90d: FocusAnalyticsReport;
  dailyGoalMinutes: number;
  sessions?: WeeklyFocusSessionInput[];
  todayStr?: string;
}

type RangeKey = "7d" | "30d" | "90d";

export function FocusAnalytics({
  analytics7d,
  analytics30d,
  analytics90d,
  dailyGoalMinutes,
  sessions,
  todayStr,
}: FocusAnalyticsProps) {
  const [range, setRange] = useState<RangeKey>("7d");
  const resolvedTodayStr =
    todayStr ??
    analytics7d.dailySeries[analytics7d.dailySeries.length - 1]?.date ??
    new Date().toISOString().split("T")[0];
  const weeklySessions: WeeklyFocusSessionInput[] =
    sessions ??
    analytics90d.dailySeries.map((d) => ({
      localDate: d.date,
      durationSeconds: d.minutes * 60,
      status: "completed",
    }));

  const report =
    range === "7d" ? analytics7d : range === "30d" ? analytics30d : analytics90d;

  const maxDailyMin = Math.max(
    dailyGoalMinutes,
    ...report.dailySeries.map((d) => d.minutes),
    1
  );
  const maxHourMin = Math.max(...report.hourlyMinutes, 1);

  return (
    <div className="space-y-8">
      {/* Range switcher */}
      <div className="flex items-center justify-between gap-3">
        <p className="section-label">Performance Overview</p>
        <div className="flex gap-1 p-1 bg-muted rounded-lg">
          {(["7d", "30d", "90d"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setRange(key)}
              className={`px-3 py-1.5 min-h-[36px] rounded-md text-xs font-medium uppercase transition-colors ${
                range === key
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      {/* Weekly Focus Hours Balance Widget (Mon-Sun + Total + Daily Avg) */}
      <WeeklyFocusHoursCard
        sessions={weeklySessions}
        todayStr={resolvedTodayStr}
        title="Weekly Focus Hours"
      />

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total Focus</p>
          <p className="text-2xl font-bold tracking-tight tabular-nums mt-1">
            {formatMinutesHuman(report.totalMinutes)}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {report.completedSessions} session{report.completedSessions === 1 ? "" : "s"} ·{" "}
            {formatMinutesHuman(report.dailyAvgMinutes)}/day avg
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Focus Streak</p>
          <p className="text-2xl font-bold tracking-tight tabular-nums mt-1">
            {report.streakDays}d
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Best streak: {report.longestStreak}d
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Completion Rate</p>
          <p className="text-2xl font-bold tracking-tight tabular-nums mt-1">
            {report.completionRate !== null ? `${report.completionRate}%` : "—"}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Avg session: {report.avgSessionMinutes > 0 ? `${report.avgSessionMinutes}m` : "—"}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Focus Quality</p>
          <p className="text-2xl font-bold tracking-tight tabular-nums mt-1">
            {report.avgRating !== null ? `${report.avgRating}/5` : "—"}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {report.cancelledSessions} cancelled in window
          </p>
        </div>
      </div>

      {report.completedSessions === 0 ? (
        <EmptyState
          title="No focus sessions in this window"
          description="Start a Pomodoro or Stopwatch session from the Timer tab or any task/course to see detailed analytics."
        />
      ) : (
        <>
          {/* Daily Focus Bar Chart */}
          <section className="rounded-xl border border-border bg-card p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="section-label">Daily Focus vs Goal ({formatMinutesHuman(dailyGoalMinutes)})</h3>
              <span className="text-xs text-muted-foreground">
                Peak day: {formatMinutesHuman(Math.max(...report.dailySeries.map((d) => d.minutes)))}
              </span>
            </div>

            <div className="relative h-40 pt-4">
              {/* Goal line */}
              <div
                className="absolute inset-x-0 border-t border-dashed border-primary/40 pointer-events-none"
                style={{
                  bottom: `${Math.min(100, (dailyGoalMinutes / maxDailyMin) * 100)}%`,
                }}
              />
              <div className="flex items-end gap-1 h-full">
                {report.dailySeries.map((point) => {
                  const pct = Math.max(
                    point.minutes > 0 ? 4 : 0,
                    Math.round((point.minutes / maxDailyMin) * 100)
                  );
                  return (
                    <div
                      key={point.date}
                      className="flex-1 flex flex-col items-center justify-end h-full min-w-0 group"
                      title={`${point.date}: ${formatMinutesHuman(point.minutes)} (${point.sessions} sessions)`}
                    >
                      <div
                        className={`w-full rounded-t transition-all ${
                          point.minutes >= dailyGoalMinutes
                            ? "bg-primary"
                            : point.minutes > 0
                              ? "bg-primary/50"
                              : "bg-muted/60"
                        }`}
                        style={{ height: `${Math.max(3, pct)}%` }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
              <span>{report.dailySeries[0]?.label}</span>
              <span>
                {report.dailySeries[Math.floor(report.dailySeries.length / 2)]?.label}
              </span>
              <span>{report.dailySeries[report.dailySeries.length - 1]?.label}</span>
            </div>
          </section>

          {/* Breakdowns: Category + Subject/Target */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-xl border border-border bg-card p-4 space-y-3">
              <h3 className="section-label">By Category</h3>
              <div className="space-y-3">
                {report.byTargetType.map((item) => (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-foreground">{item.label}</span>
                      <span className="text-muted-foreground font-mono tabular-nums">
                        {formatMinutesHuman(item.minutes)} ({item.sharePercent}%) · {item.sessions}x
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${Math.max(4, item.sharePercent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-border bg-card p-4 space-y-3">
              <h3 className="section-label">Top Subjects & Targets</h3>
              <div className="space-y-3">
                {report.bySubject.map((item) => (
                  <div key={item.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-foreground truncate">
                        {item.label}
                      </span>
                      <span className="text-muted-foreground font-mono tabular-nums shrink-0">
                        {formatMinutesHuman(item.minutes)} · {item.sessions}x
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-primary/75 transition-all"
                        style={{ width: `${Math.max(4, item.sharePercent)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Peak Productivity Windows + 24h Distribution */}
          <section className="rounded-xl border border-border bg-card p-4 space-y-4">
            <h3 className="section-label">Peak Productivity Hours</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {report.timeBuckets.map((bucket) => (
                <div
                  key={bucket.id}
                  className="rounded-lg border border-border p-3 space-y-1"
                >
                  <p className="text-xs font-medium text-foreground">{bucket.label}</p>
                  <p className="text-[10px] text-muted-foreground">{bucket.hoursLabel}</p>
                  <p className="text-base font-bold font-mono tabular-nums pt-1">
                    {formatMinutesHuman(bucket.minutes)}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {bucket.sessions}x
                    {bucket.avgRating !== null ? ` · ★ ${bucket.avgRating}` : ""}
                  </p>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-end gap-0.5 h-16">
                {report.hourlyMinutes.map((mins, hour) => {
                  const pct = Math.round((mins / maxHourMin) * 100);
                  return (
                    <div
                      key={hour}
                      className="flex-1 flex flex-col justify-end h-full"
                      title={`${String(hour).padStart(2, "0")}:00 — ${formatMinutesHuman(mins)}`}
                    >
                      <div
                        className={`w-full rounded-t ${
                          mins > 0 ? "bg-primary/70" : "bg-muted/50"
                        }`}
                        style={{ height: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                <span>00:00</span>
                <span>06:00</span>
                <span>12:00</span>
                <span>18:00</span>
                <span>23:00</span>
              </div>
            </div>
          </section>

          {/* 12-week Consistency Heatmap */}
          <section className="rounded-xl border border-border bg-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="section-label">12-Week Consistency</h3>
              <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <span>Less</span>
                <span className="h-2.5 w-2.5 rounded-sm bg-muted" />
                <span className="h-2.5 w-2.5 rounded-sm bg-primary/25" />
                <span className="h-2.5 w-2.5 rounded-sm bg-primary/50" />
                <span className="h-2.5 w-2.5 rounded-sm bg-primary/75" />
                <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
                <span>More</span>
              </div>
            </div>
            <div className="grid grid-cols-12 sm:grid-cols-[repeat(21,minmax(0,1fr))] gap-1">
              {report.heatmapDays.map((day) => {
                const bg =
                  day.level === 0
                    ? "bg-muted"
                    : day.level === 1
                      ? "bg-primary/25"
                      : day.level === 2
                        ? "bg-primary/50"
                        : day.level === 3
                          ? "bg-primary/75"
                          : "bg-primary";
                return (
                  <div
                    key={day.date}
                    title={`${day.date}: ${formatMinutesHuman(day.minutes)}`}
                    className={`aspect-square rounded-sm ${bg}`}
                  />
                );
              })}
            </div>
          </section>

          {/* Task Estimate vs Actual */}
          {report.estimatedVsActual.length > 0 && (
            <section className="rounded-xl border border-border bg-card p-4 space-y-3">
              <h3 className="section-label">Task Estimate vs Actual Focus</h3>
              <div className="divide-y divide-border">
                {report.estimatedVsActual.map((row) => (
                  <div
                    key={row.taskId}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="font-medium text-foreground truncate">
                      {row.title}
                    </span>
                    <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                      <span className="text-muted-foreground">
                        Est {formatMinutesHuman(row.estimatedMin)}
                      </span>
                      <span className="text-foreground font-medium">
                        Actual {formatMinutesHuman(row.actualMin)}
                      </span>
                      <span
                        className={
                          row.deltaMin > 15
                            ? "text-destructive"
                            : "text-muted-foreground"
                        }
                      >
                        {row.deltaMin > 0 ? `+${row.deltaMin}m` : `${row.deltaMin}m`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
