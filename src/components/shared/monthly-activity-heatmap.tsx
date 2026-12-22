"use client";

import { useMemo } from "react";
import {
  buildMonthHeatmapCalendar,
  formatHeatmapDateLabel,
  type MonthHeatmapCell,
} from "@/lib/activity-heatmap";
import { cn } from "@/lib/utils";

interface MonthlyActivityHeatmapProps {
  monthKey: string; // YYYY-MM
  todayStr: string; // YYYY-MM-DD
  activityMap: Record<string, number>;
  palette: readonly [string, string, string, string, string];
  thresholds?: readonly [number, number, number, number];
  weekStartsOn?: 0 | 1;
  selectedDay?: string | null;
  onSelectDay?: (dateStr: string) => void;
  isStreakDay?: (value: number) => boolean;
  formatAriaLabel?: (cell: MonthHeatmapCell) => string;
  showStats?: boolean;
  showLegend?: boolean;
  legendFooter?: React.ReactNode;
  className?: string;
}

const SHORT_DAY_HEADERS_MON = ["M", "T", "W", "T", "F", "S", "S"];
const SHORT_DAY_HEADERS_SUN = ["S", "M", "T", "W", "T", "F", "S"];

/**
 * Exact 28–31-day monthly calendar heatmap (7 columns × 4–6 rows).
 * Every cell is a crisp 1:1 square that fits cleanly inside half-width cards
 * and phones with zero horizontal scrolling, highlighting the active/today cell
 * even when it falls in the middle of the month.
 */
export function MonthlyActivityHeatmap({
  monthKey,
  todayStr,
  activityMap,
  palette,
  thresholds = [1, 2, 4, 6],
  weekStartsOn = 1,
  selectedDay,
  onSelectDay,
  isStreakDay,
  formatAriaLabel,
  showStats = true,
  showLegend = false,
  legendFooter,
  className,
}: MonthlyActivityHeatmapProps) {
  const month = useMemo(
    () =>
      buildMonthHeatmapCalendar({
        monthKey,
        todayStr,
        activityMap,
        weekStartsOn,
        thresholds,
        isStreakDay,
      }),
    [monthKey, todayStr, activityMap, weekStartsOn, thresholds, isStreakDay]
  );

  const headers =
    weekStartsOn === 1 ? SHORT_DAY_HEADERS_MON : SHORT_DAY_HEADERS_SUN;

  return (
    <div className={cn("space-y-2.5 min-w-0", className)}>
      {showStats && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
          <span>
            <strong className="font-bold text-foreground">{month.stats.total}</strong>{" "}
            total
          </span>
          <span>
            <strong className="font-bold text-foreground">
              {month.stats.activeDays}
            </strong>
            /{month.daysInMonth} days
          </span>
          <span>
            Best{" "}
            <strong className="font-bold text-foreground">
              {month.stats.longestStreak}d
            </strong>
          </span>
        </div>
      )}

      {/* 7-column weekday header */}
      <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-bold text-muted-foreground select-none">
        {headers.map((letter, idx) => (
          <div key={idx} className="leading-none pb-0.5">
            {letter}
          </div>
        ))}
      </div>

      {/* Exact monthly square grid — guaranteed 1:1 cells, zero overflow */}
      <div
        className="grid grid-cols-7 gap-1.5"
        role="grid"
        aria-label={`${month.monthLabel} activity heatmap`}
      >
        {month.cells.map((cell, idx) => {
          if (!cell) {
            return (
              <div
                key={`pad-${idx}`}
                className="aspect-square w-full pointer-events-none"
                aria-hidden="true"
              />
            );
          }

          const isSelected = selectedDay === cell.dateStr;
          const isDarkFill = cell.level >= 3;
          const ariaLabel = formatAriaLabel
            ? formatAriaLabel(cell)
            : `${formatHeatmapDateLabel(cell.dateStr)}: ${
                cell.isFuture
                  ? "Upcoming"
                  : cell.value === 0
                    ? "No activity"
                    : `${cell.value} activity`
              }`;

          return (
            <button
              key={cell.dateStr}
              type="button"
              role="gridcell"
              disabled={cell.isFuture}
              aria-label={ariaLabel}
              aria-pressed={isSelected}
              title={ariaLabel}
              onClick={() => onSelectDay?.(cell.dateStr)}
              className={cn(
                "aspect-square w-full min-h-0 min-w-0 p-0 rounded-lg flex items-center justify-center text-[11px] font-semibold tabular-nums touch-manipulation transition-colors focus-visible:outline-none",
                cell.isFuture
                  ? "opacity-35 cursor-default text-muted-foreground"
                  : isDarkFill
                    ? "text-[#FAF8F4]"
                    : "text-foreground/80",
                // Clear highlight on TODAY anywhere inside the month, distinct from selection
                cell.isToday &&
                  !isSelected &&
                  "ring-2 ring-inset ring-[#9C6B4E] dark:ring-[#D49F7E] font-extrabold",
                isSelected &&
                  "ring-2 ring-inset ring-[#432E22] dark:ring-[#FAF8F4] font-extrabold"
              )}
              style={{
                backgroundColor: cell.isFuture ? palette[0] : palette[cell.level],
              }}
            >
              {cell.dayOfMonth}
            </button>
          );
        })}
      </div>

      {showLegend && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold text-muted-foreground pt-0.5">
          <div className="flex items-center gap-1">
            <span>Less</span>
            {palette.map((color, idx) => (
              <span
                key={idx}
                className="h-2.5 w-2.5 rounded-[3px] border border-black/5 dark:border-white/5"
                style={{ backgroundColor: color }}
                aria-hidden="true"
              />
            ))}
            <span>More</span>
          </div>
          {legendFooter && <div>{legendFooter}</div>}
        </div>
      )}
    </div>
  );
}
