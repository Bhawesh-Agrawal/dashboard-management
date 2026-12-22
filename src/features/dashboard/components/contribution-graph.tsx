"use client";

import { useState } from "react";
import { Flame } from "lucide-react";
import type { DashboardData } from "@/types";
import { formatLocalDateKey } from "@/lib/timezone";
import { formatHeatmapDateLabel } from "@/lib/activity-heatmap";
import { ActivityHeatmap } from "@/components/shared/activity-heatmap";
import {
  formatActivityBreakdownSummary,
  formatActivityCountLabel,
} from "@/features/dashboard/lib/activity-display";
import { cn } from "@/lib/utils";

type RangeDays = 90 | 180 | 365;

const RANGE_OPTIONS: ReadonlyArray<{ days: RangeDays; label: string }> = [
  { days: 90, label: "90D" },
  { days: 180, label: "180D" },
  { days: 365, label: "1Y" },
];

export function ContributionGraph({
  streakData,
  todayStr,
}: {
  streakData: DashboardData["streakData"];
  todayStr?: string;
}) {
  const [rangeDays, setRangeDays] = useState<RangeDays>(365);
  const { activityMap, activityBreakdown, currentStreak } = streakData;
  const resolvedTodayStr = todayStr || formatLocalDateKey(new Date());

  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <p className="section-label">ACTIVITY</p>
          {currentStreak > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground tabular-nums">
              <Flame className="h-3 w-3 text-muted-foreground" />
              {currentStreak}d streak
            </span>
          )}
        </div>

        <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5 text-[10px] font-medium">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.days}
              type="button"
              onClick={() => setRangeDays(opt.days)}
              className={cn(
                "rounded-[4px] px-2.5 py-0.5 transition-colors touch-manipulation",
                rangeDays === opt.days
                  ? "bg-card text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <ActivityHeatmap
        todayStr={resolvedTodayStr}
        windowDays={rangeDays}
        activityMap={activityMap}
        weekStartsOn={1}
        thresholds={[1, 3, 5, 7]}
        formatAriaLabel={(cell) => {
          const daySummary = formatActivityBreakdownSummary(
            activityBreakdown?.[cell.dateStr]
          );
          const countLabel =
            cell.value === 0 ? "No activity" : formatActivityCountLabel(cell.value);
          return `${formatHeatmapDateLabel(cell.dateStr)}: ${countLabel}${
            daySummary ? ` (${daySummary})` : ""
          }`;
        }}
        renderDetail={(cell) => {
          if (!cell) {
            return (
              <p className="text-xs text-muted-foreground truncate">
                Hover or tap any square to inspect that day
              </p>
            );
          }
          const breakdown = formatActivityBreakdownSummary(
            activityBreakdown?.[cell.dateStr]
          );
          return (
            <p className="text-xs text-muted-foreground truncate tabular-nums">
              <span className="font-medium text-foreground">
                {formatHeatmapDateLabel(cell.dateStr)}
              </span>
              :{" "}
              {cell.value === 0
                ? "No activity"
                : formatActivityCountLabel(cell.value)}
              {breakdown && (
                <span className="ml-1.5 text-foreground/80">({breakdown})</span>
              )}
            </p>
          );
        }}
        legendFooter={<span>Routines · Tasks · DSA · Focus</span>}
      />
    </section>
  );
}
