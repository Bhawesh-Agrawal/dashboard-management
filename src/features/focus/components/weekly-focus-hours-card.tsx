"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  computeWeeklyFocusHours,
  type WeeklyFocusSessionInput,
} from "../lib/weekly-hours";

interface WeeklyFocusHoursCardProps {
  sessions: WeeklyFocusSessionInput[];
  todayStr: string;
  title?: string;
  variant?: "personal" | "partner";
  barColor?: string;
  headerRight?: ReactNode;
}

export function WeeklyFocusHoursCard({
  sessions,
  todayStr,
  title = "Weekly Focus",
  variant = "personal",
  barColor,
  headerRight,
}: WeeklyFocusHoursCardProps) {
  const [weekOffset, setWeekOffset] = useState(0);

  const summary = useMemo(
    () =>
      computeWeeklyFocusHours({
        sessions,
        todayStr,
        weekOffset,
      }),
    [sessions, todayStr, weekOffset]
  );

  const isPartner = variant === "partner";
  const resolvedBarColor =
    barColor ?? (isPartner ? "#9C6B4E" : "#08B2D8");
  const todayBarColor = isPartner ? "#432E22" : "#06B6D4";

  const yMaxSeconds = summary.yAxisMaxHours * 3600;

  return (
    <section
      className={cn(
        "min-w-0",
        isPartner
          ? "rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-4 sm:p-5 space-y-4"
          : "rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4"
      )}
    >
      {/* Top Bar: Title + Date Range + Week Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3
              className={cn(
                "text-sm font-bold",
                isPartner && "text-base partner-serif"
              )}
            >
              {title}
            </h3>
            <span className="text-[11px] font-medium text-muted-foreground">
              {summary.rangeLabel}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {headerRight}
          <div
            className={cn(
              "inline-flex items-center rounded-full p-0.5",
              isPartner
                ? "bg-[#FAF8F4] dark:bg-[#1B1410]"
                : "bg-muted"
            )}
          >
            <button
              type="button"
              onClick={() => setWeekOffset((w) => w - 1)}
              aria-label="Previous week"
              title="Previous week"
              className="h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors touch-manipulation"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={weekOffset === 0}
              onClick={() => setWeekOffset((w) => Math.min(0, w + 1))}
              aria-label="Next week"
              title="Next week"
              className="h-7 w-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-35 transition-colors touch-manipulation"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Inner Display Card (matching Time Balance hero + bar plot) */}
      <div
        className={cn(
          "rounded-2xl p-4 sm:p-5 space-y-5",
          isPartner
            ? "bg-[#FAF8F4] dark:bg-[#2F251F]"
            : "bg-[#191D24] text-[#F8FAFC]"
        )}
      >
        {/* Hero Total & Daily Average */}
        <div className="text-center space-y-0.5">
          <p
            className={cn(
              "text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums",
              isPartner && "partner-serif text-foreground"
            )}
          >
            {summary.totalFormatted}
          </p>
          <p
            className={cn(
              "text-xs sm:text-sm font-medium tabular-nums",
              isPartner ? "text-muted-foreground" : "text-[#A3AAB8]"
            )}
          >
            {summary.avgDailyFormatted}
          </p>
        </div>

        {/* Bar Chart + Right-Side Y-Axis Scale */}
        <div className="flex items-stretch gap-2.5">
          <div className="relative flex-1 min-w-0 h-44">
            {/* Horizontal grid lines aligned with 0h / mid / max */}
            <div
              className={cn(
                "pointer-events-none absolute inset-x-0 top-0 border-t",
                isPartner ? "border-black/10 dark:border-white/10" : "border-white/10"
              )}
            />
            <div
              className={cn(
                "pointer-events-none absolute inset-x-0 top-1/2 border-t",
                isPartner ? "border-black/10 dark:border-white/10" : "border-white/10"
              )}
            />
            <div
              className={cn(
                "pointer-events-none absolute inset-x-0 bottom-0 border-t",
                isPartner ? "border-black/15 dark:border-white/15" : "border-white/15"
              )}
            />

            {/* 7 Mon-Sun Bars */}
            <div className="relative z-10 grid grid-cols-7 gap-2 sm:gap-3 h-full items-end px-1">
              {summary.days.map((day) => {
                const ratio =
                  yMaxSeconds > 0 ? Math.min(1, day.seconds / yMaxSeconds) : 0;
                const heightPct = day.seconds > 0 ? Math.max(4, ratio * 100) : 0;
                return (
                  <div
                    key={day.dateStr}
                    className="h-full flex flex-col justify-end items-center min-w-0"
                    title={`${day.dateStr}: ${day.hoursLabel}`}
                  >
                    {day.seconds > 0 && (
                      <span
                        className={cn(
                          "text-[10px] sm:text-[11px] font-semibold tabular-nums mb-1 leading-none truncate",
                          isPartner ? "text-foreground" : "text-[#F1F5F9]"
                        )}
                      >
                        {day.hoursLabel}
                      </span>
                    )}
                    <div
                      className="w-full max-w-[34px] rounded-t-lg transition-all duration-300"
                      style={{
                        height: `${heightPct}%`,
                        backgroundColor: day.isToday ? todayBarColor : resolvedBarColor,
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Y-axis ticks */}
          <div
            className={cn(
              "flex flex-col justify-between text-[11px] font-medium tabular-nums shrink-0 leading-none py-0.5 select-none",
              isPartner ? "text-muted-foreground" : "text-[#A3AAB8]"
            )}
          >
            <span>{summary.yAxisMaxHours} h</span>
            <span>{summary.yAxisMidHours} h</span>
            <span>0 h</span>
          </div>
        </div>

        {/* Bottom Day Initials Row (M T W T F S S) */}
        <div className="flex items-center gap-2.5 -mt-3">
          <div className="flex-1 grid grid-cols-7 gap-2 sm:gap-3 px-1">
            {summary.days.map((day) => (
              <span
                key={day.dateStr}
                className={cn(
                  "text-center text-xs font-semibold",
                  day.isToday
                    ? isPartner
                      ? "text-[#432E22] dark:text-[#FAF8F4] font-extrabold underline underline-offset-4"
                      : "text-[#08B2D8] font-bold"
                    : isPartner
                      ? "text-muted-foreground"
                      : "text-[#A3AAB8]"
                )}
              >
                {day.dayLetter}
              </span>
            ))}
          </div>
          {/* Spacer matching right Y-axis width */}
          <span className="text-[11px] opacity-0 select-none shrink-0">
            {summary.yAxisMaxHours} h
          </span>
        </div>
      </div>
    </section>
  );
}
