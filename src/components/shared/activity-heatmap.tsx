"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  buildHeatmapCalendar,
  formatHeatmapDateLabel,
  type HeatmapCell,
  type HeatmapStats,
} from "@/lib/activity-heatmap";
import { cn } from "@/lib/utils";

export const DEFAULT_HEATMAP_PALETTE: readonly [string, string, string, string, string] = [
  "var(--heatmap-0)",
  "var(--heatmap-1)",
  "var(--heatmap-2)",
  "var(--heatmap-3)",
  "var(--heatmap-4)",
];

interface ActivityHeatmapProps {
  todayStr: string;
  windowDays: number;
  activityMap: Record<string, number>;
  palette?: readonly [string, string, string, string, string];
  thresholds?: readonly [number, number, number, number];
  weekStartsOn?: 0 | 1;
  selectedDay?: string | null;
  onSelectDay?: (dateStr: string | null) => void;
  showStats?: boolean;
  showLegend?: boolean;
  legendFooter?: ReactNode;
  isStreakDay?: (value: number) => boolean;
  formatAriaLabel?: (cell: HeatmapCell) => string;
  renderDetail?: (cell: HeatmapCell | null, stats: HeatmapStats) => ReactNode;
  className?: string;
}

export function ActivityHeatmap({
  todayStr,
  windowDays,
  activityMap,
  palette = DEFAULT_HEATMAP_PALETTE,
  thresholds = [1, 3, 5, 7],
  weekStartsOn = 1,
  selectedDay,
  onSelectDay,
  showStats = true,
  showLegend = true,
  legendFooter,
  isStreakDay,
  formatAriaLabel,
  renderDetail,
  className,
}: ActivityHeatmapProps) {
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [internalSelectedDay, setInternalSelectedDay] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const controlled = onSelectDay !== undefined;
  const activeSelected = controlled ? (selectedDay ?? null) : internalSelectedDay;

  const grid = useMemo(
    () =>
      buildHeatmapCalendar({
        todayStr,
        windowDays,
        activityMap,
        weekStartsOn,
        thresholds,
        isStreakDay,
      }),
    [todayStr, windowDays, activityMap, weekStartsOn, thresholds, isStreakDay]
  );

  const monthByCol = useMemo(() => {
    const map = new Map<number, string>();
    for (const m of grid.monthLabels) {
      map.set(m.colIndex, m.label);
    }
    return map;
  }, [grid.monthLabels]);

  const activeDayStr = hoveredDay ?? activeSelected;
  const activeCell = useMemo<HeatmapCell | null>(() => {
    if (!activeDayStr) return null;
    for (const week of grid.weeks) {
      for (const cell of week) {
        if (cell && cell.dateStr === activeDayStr) return cell;
      }
    }
    return null;
  }, [activeDayStr, grid.weeks]);

  const handleToggleDay = (dateStr: string) => {
    const next = activeSelected === dateStr ? null : dateStr;
    if (controlled) onSelectDay(next);
    else setInternalSelectedDay(next);
  };

  // Single unified CSS Grid: column 0 is weekday gutter, columns 1..N are exact equal weeks.
  // Each cell uses `aspect-square w-full` so squares NEVER stretch into rectangles.
  const gridColsStyle = {
    gridTemplateColumns: `28px repeat(${grid.weeks.length}, minmax(10px, 1fr))`,
  };

  // Minimum comfortable width per week so mobile scrolls cleanly without squishing squares.
  const minGridWidthPx = 28 + grid.weeks.length * 14;

  // On narrow/mobile screens, start scrolled to the latest months (right edge) so today is visible.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [windowDays, todayStr]);

  return (
    <div className={cn("space-y-2.5 min-w-0", className)}>
      {showStats && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
          <span>
            <strong className="font-semibold text-foreground">{grid.stats.total}</strong>{" "}
            total
          </span>
          <span>
            <strong className="font-semibold text-foreground">
              {grid.stats.activeDays}
            </strong>
            /{grid.stats.totalDays} active ({grid.stats.consistencyPercent}%)
          </span>
          <span>
            Best{" "}
            <strong className="font-semibold text-foreground">
              {grid.stats.longestStreak}d
            </strong>
          </span>
          <span>
            Avg{" "}
            <strong className="font-semibold text-foreground">
              {grid.stats.avgPerActiveDay}
            </strong>
            /active
          </span>
        </div>
      )}

      {/* Calendar grid — unified column template guarantees pixel-exact month & weekday alignment */}
      <div
        ref={scrollRef}
        className="w-full overflow-x-auto overscroll-x-contain touch-pan-x p-[2px] scrollbar-none"
      >
        <div
          className="w-full space-y-1"
          style={{ minWidth: `${minGridWidthPx}px` }}
        >
          {/* Month labels row */}
          <div className="grid gap-[3px]" style={gridColsStyle}>
            <div className="sticky left-0 z-10 bg-card" aria-hidden="true" />
            {grid.weeks.map((_, colIdx) => {
              const label = monthByCol.get(colIdx);
              return (
                <div
                  key={colIdx}
                  className="relative h-3.5 text-[10px] leading-none text-muted-foreground select-none"
                >
                  {label && (
                    <span className="absolute left-0 top-0 whitespace-nowrap">
                      {label}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* 7 weekday rows rendered row-major so gutter labels and cell heights stay locked */}
          <div
            className="grid gap-[3px]"
            style={gridColsStyle}
            role="grid"
            aria-label="Activity heatmap"
          >
            {grid.weekdayLabels.map((dayLabel, rowIdx) => (
              <Fragment key={dayLabel}>
                <div
                  className="sticky left-0 z-10 bg-card flex items-center justify-end pr-1.5 text-[10px] leading-none text-muted-foreground select-none"
                  aria-hidden="true"
                >
                  {rowIdx === 0 || rowIdx === 2 || rowIdx === 4 ? dayLabel : ""}
                </div>
                {grid.weeks.map((week, colIdx) => {
                  const cell = week[rowIdx];
                  if (!cell) {
                    return (
                      <div
                        key={`empty-${colIdx}-${rowIdx}`}
                        className="aspect-square w-full pointer-events-none"
                        aria-hidden="true"
                      />
                    );
                  }
                  const isSelected = activeSelected === cell.dateStr;
                  const isHovered = hoveredDay === cell.dateStr;
                  const ariaLabel = formatAriaLabel
                    ? formatAriaLabel(cell)
                    : `${formatHeatmapDateLabel(cell.dateStr)}: ${
                        cell.value === 0 ? "No activity" : `${cell.value} activity`
                      }`;

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      role="gridcell"
                      aria-label={ariaLabel}
                      aria-pressed={isSelected}
                      title={ariaLabel}
                      onMouseEnter={() => setHoveredDay(cell.dateStr)}
                      onMouseLeave={() => setHoveredDay(null)}
                      onFocus={() => setHoveredDay(cell.dateStr)}
                      onBlur={() => setHoveredDay(null)}
                      onClick={() => handleToggleDay(cell.dateStr)}
                      className={cn(
                        "aspect-square w-full min-h-0 min-w-0 p-0 rounded-[3px] touch-manipulation focus-visible:outline-none",
                        // Use inset/non-scaling rings so hovering NEVER shifts layout or clips scroll bounds
                        (isHovered || isSelected) && "ring-2 ring-inset ring-foreground/80",
                        cell.isToday && !isHovered && !isSelected && "ring-1 ring-inset ring-foreground/50"
                      )}
                      style={{ backgroundColor: palette[cell.level] }}
                    />
                  );
                })}
              </Fragment>
            ))}
          </div>
        </div>
      </div>

      {/* Fixed-height interactive day detail strip — zero vertical jitter on hover */}
      {renderDetail && (
        <div className="h-7 flex items-center overflow-hidden">
          {renderDetail(activeCell, grid.stats)}
        </div>
      )}

      {/* Legend */}
      {showLegend && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground pt-0.5">
          <div className="flex items-center gap-1">
            <span>Less</span>
            {palette.map((color, idx) => (
              <span
                key={idx}
                className="h-2.5 w-2.5 rounded-[2px] border border-black/5 dark:border-white/5"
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
