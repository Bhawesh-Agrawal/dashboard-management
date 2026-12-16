"use client";

import Link from "next/link";
import { useMemo, useState, useEffect, useRef, useCallback } from "react";
import type { CalendarEvent } from "@/types";
import type { DayOfWeek } from "@prisma/client";
import { getCalendarEventsAction } from "@/features/calendar/lib/google-actions";
import { generateOccurrences } from "@/features/attendance/lib/occurrences";
import {
  academicEntriesToCalendarEvents,
  formatCalendarDayLabel,
} from "@/features/calendar/lib/academic-calendar-events";
import {
  isoWeekdayName,
  type AcademicCalendarEntryItem,
} from "@/features/semesters/lib/academic-calendar-dates";
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  LayoutGrid,
  Clock,
  MapPin,
  BookOpen,
  CheckSquare,
  Sparkles,
  Cake,
  X,
  Plus,
  ExternalLink,
  Pencil,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/lib/use-is-mobile";
import { useDeleteEvent } from "@/lib/sync/hooks";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { groupDayEvents } from "@/features/calendar/lib/calendar-selection";
import {
  expandLocalEventOccurrences,
  extractRawEventId,
  parseCalendarDisplayDate,
} from "@/features/calendar/lib/event-formatting";
import {
  EventCreationDialog,
  type EditableCalendarEvent,
} from "./event-creation-dialog";
import { getTripByCalendarEventIdAction } from "@/features/tickets/lib/trip-actions";
import {
  getDocumentLibraryChoicesAction,
  getEventTravelMetadataAction,
  updateEventTravelMetadataAction,
  type DocumentLibraryChoice,
} from "@/features/briefs/lib/travel";

// ─── Constants ────────────────────────────────────────────────────────────────

export type CalendarViewType = "week" | "month" | "day";

export const SHORT_DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const FULL_DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTH_NAMES = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];

export const HOURS = Array.from({ length: 24 }, (_, i) => i);
export const SLOT_HEIGHT = 60; // px per hour
export const TIME_COL_WIDTH = 48; // px

// ─── Event color system (matches warm editorial palette) ─────────────────────

export const EVENT_STYLES: Record<string, { bg: string; text: string; dot: string; border: string }> = {
  class:      { bg: "bg-primary/10", text: "text-primary",          dot: "bg-primary",          border: "border-primary/30" },
  assessment: { bg: "bg-destructive/10", text: "text-destructive",  dot: "bg-destructive",      border: "border-destructive/30" },
  task:       { bg: "bg-muted",      text: "text-foreground",       dot: "bg-foreground",       border: "border-border" },
  event:      { bg: "bg-accent",     text: "text-accent-foreground",dot: "bg-foreground/70",    border: "border-border" },
  birthday:   { bg: "bg-secondary",  text: "text-secondary-foreground", dot: "bg-primary/70",   border: "border-border" },
  academic:   { bg: "bg-secondary/70", text: "text-secondary-foreground", dot: "bg-primary/60", border: "border-border" },
};

export function getEventStyle(event: CalendarEvent) {
  if (event.isBirthday) return EVENT_STYLES.birthday;
  return EVENT_STYLES[event.type] ?? EVENT_STYLES.event;
}

export function getEventIcon(event: CalendarEvent) {
  if (event.isBirthday) return <Cake className="h-3 w-3 shrink-0" />;
  if (event.type === "academic") return <CalendarDays className="h-3 w-3 shrink-0" />;
  if (event.type === "class") return <BookOpen className="h-3 w-3 shrink-0" />;
  if (event.type === "assessment") return <Sparkles className="h-3 w-3 shrink-0" />;
  if (event.type === "task") return <CheckSquare className="h-3 w-3 shrink-0" />;
  return <CalendarDays className="h-3 w-3 shrink-0" />;
}

// ─── Date helpers ─────────────────────────────────────────────────────────────

export function toDateStr(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function parseTime(t?: string): number {
  if (!t) return 0;
  const [h, m] = t.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function formatHour(h: number): string {
  if (h === 0) return "12 AM";
  if (h < 12) return `${h} AM`;
  if (h === 12) return "12 PM";
  return `${h - 12} PM`;
}

export function formatTime(t?: string): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ampm = h < 12 ? "AM" : "PM";
  const displayH = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${displayH}:${String(m).padStart(2, "0")} ${ampm}`;
}

export function getWeekStart(date: Date): Date {
  const d = new Date(date);
  d.setDate(d.getDate() - d.getDay());
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(date: Date, n: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
}

// ─── Skeleton ─────────────────────────────────────────────────────────────────

function CalendarSkeleton() {
  return (
    <div className="animate-pulse space-y-3">
      <div className="flex items-center justify-between">
        <div className="h-8 w-48 bg-muted rounded-lg" />
        <div className="flex gap-2">
          <div className="h-8 w-24 bg-muted rounded-lg" />
          <div className="h-8 w-8 bg-muted rounded-lg" />
          <div className="h-8 w-8 bg-muted rounded-lg" />
        </div>
      </div>
      <div className="grid grid-cols-7 gap-px bg-border rounded-xl overflow-hidden">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="bg-background p-2">
            <div className="h-4 w-full bg-muted rounded mb-2" />
            <div className="space-y-1">
              <div className="h-6 bg-muted rounded" />
              <div className="h-6 bg-muted rounded opacity-60" />
            </div>
          </div>
        ))}
      </div>
      <div className="h-64 bg-muted/30 rounded-xl border border-border" />
    </div>
  );
}

// ─── Event chip (used in month view and day panel) ────────────────────────────

export function EventChip({
  event,
  onClick,
  compact = false,
}: {
  event: CalendarEvent;
  onClick?: () => void;
  compact?: boolean;
}) {
  const style = getEventStyle(event);
  return (
    <button
      onClick={onClick}
      className={cn(
        "w-full text-left flex items-center gap-1.5 rounded-md border px-1.5 py-1 transition-all",
        "hover:scale-[1.02] hover:shadow-sm active:scale-[0.98]",
        style.bg, style.text, style.border,
        compact ? "text-[0.55rem] py-0.5 gap-1" : "text-xs"
      )}
    >
      <span className={cn("shrink-0 rounded-full", style.dot, compact ? "w-1.5 h-1.5" : "w-2 h-2")} />
      <span className="truncate font-medium leading-tight">
        {event.time && !compact && (
          <span className="opacity-70 font-normal mr-1">{formatTime(event.time)}</span>
        )}
        {event.title}
      </span>
    </button>
  );
}

// ─── Week/Day event block (positioned in time grid) ───────────────────────────

export function TimeEventBlock({
  event,
  slotHeight,
  onClick,
}: {
  event: CalendarEvent;
  slotHeight: number;
  onClick: () => void;
}) {
  const style = getEventStyle(event);
  const startMin = parseTime(event.time);
  const rawEndMin = event.endTime ? parseTime(event.endTime) : startMin + 60;
  const endMin = event.endTime && rawEndMin < startMin ? 24 * 60 : rawEndMin;
  const durationMin = Math.max(endMin - startMin, 30);

  const topPx = (startMin / 60) * slotHeight;
  const heightPx = Math.max((durationMin / 60) * slotHeight - 2, 22);
  const isShort = heightPx < 38;

  return (
    <button
      onClick={onClick}
      style={{ top: topPx, height: heightPx }}
      className={cn(
        "absolute left-0.5 right-0.5 rounded-md border px-1.5 py-1 text-left",
        "overflow-hidden transition-all hover:scale-[1.02] hover:shadow-md hover:z-10",
        "active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-ring",
        style.bg, style.border, style.text
      )}
    >
      {isShort ? (
        <p className="text-[0.6rem] font-medium leading-tight truncate">{event.title}</p>
      ) : (
        <>
          <div className="flex items-center gap-1 mb-0.5">
            {getEventIcon(event)}
            <p className="text-[0.65rem] font-semibold leading-tight truncate">{event.title}</p>
          </div>
          {event.time && (
            <p className="text-[0.6rem] opacity-70 leading-tight">
              {formatTime(event.time)}{event.endTime ? ` – ${formatTime(event.endTime)}` : ""}
            </p>
          )}
          {event.location && !isShort && (
            <p className="text-[0.6rem] opacity-60 truncate mt-0.5">{event.location}</p>
          )}
        </>
      )}
    </button>
  );
}

// ─── Week View ────────────────────────────────────────────────────────────────

export function WeekView({
  weekStart,
  eventsByDate,
  today,
  selectedDate,
  onSelectDate,
  onSelectEvent,
}: {
  weekStart: Date;
  eventsByDate: Record<string, CalendarEvent[]>;
  today: Date;
  selectedDate: Date;
  onSelectDate: (d: Date) => void;
  onSelectEvent: (e: CalendarEvent) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  // Scroll to 7 AM on mount
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 7 * SLOT_HEIGHT;
    }
  }, [weekStart]);

  // Find earliest event for initial scroll hint
  const nowMin = today.getHours() * 60 + today.getMinutes();

  return (
    <div className="flex flex-col min-h-0 flex-1">
      {/* Day headers */}
      <div
        className="grid border-b border-border bg-background"
        style={{ gridTemplateColumns: `${TIME_COL_WIDTH}px repeat(7, 1fr)` }}
      >
        <div className="py-2" /> {/* time gutter */}
        {days.map((day) => {
          const isToday = isSameDay(day, today);
          const isSelected = isSameDay(day, selectedDate);
          return (
            <button
              key={day.toISOString()}
              onClick={() => onSelectDate(day)}
              className={cn(
                "flex flex-col items-center py-2 gap-0.5 border-l border-border",
                "hover:bg-accent/50 transition-colors"
              )}
            >
              <span className={cn(
                "text-[0.6rem] tracking-widest uppercase font-medium",
                isToday ? "text-primary" : "text-muted-foreground"
              )}>
                {SHORT_DAY_NAMES[day.getDay()]}
              </span>
              <span className={cn(
                "text-sm font-semibold w-7 h-7 flex items-center justify-center rounded-full transition-colors",
                isToday && "bg-primary text-primary-foreground",
                isSelected && !isToday && "bg-muted text-foreground ring-2 ring-primary/40",
                !isToday && !isSelected && "text-foreground hover:bg-accent"
              )}>
                {day.getDate()}
              </span>
            </button>
          );
        })}
      </div>

      {/* Scrollable time grid */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto scrollbar-none relative"
        style={{ minHeight: 0 }}
      >
        <div
          className="relative grid"
          style={{
            gridTemplateColumns: `${TIME_COL_WIDTH}px repeat(7, 1fr)`,
            height: 24 * SLOT_HEIGHT,
          }}
        >
          {/* Hour labels */}
          <div className="relative">
            {HOURS.map((h) => (
              <div
                key={h}
                className="absolute flex items-start justify-end pr-2"
                style={{ top: h * SLOT_HEIGHT - 8, height: SLOT_HEIGHT, width: TIME_COL_WIDTH }}
              >
                {h > 0 && (
                  <span className="text-[0.6rem] text-muted-foreground select-none">
                    {formatHour(h)}
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* Day columns */}
          {days.map((day, colIdx) => {
            const dateStr = toDateStr(day);
            const dayEvents = eventsByDate[dateStr] || [];
            const isToday = isSameDay(day, today);

            return (
              <div
                key={dateStr}
                className={cn(
                  "relative border-l border-border",
                  isToday && "bg-primary/[0.02]"
                )}
              >
                {/* Hour grid lines */}
                {HOURS.map((h) => (
                  <div
                    key={h}
                    className="absolute w-full border-t border-border/50"
                    style={{ top: h * SLOT_HEIGHT }}
                  />
                ))}
                {/* Half-hour lines */}
                {HOURS.map((h) => (
                  <div
                    key={`h-${h}`}
                    className="absolute w-full border-t border-border/20"
                    style={{ top: h * SLOT_HEIGHT + SLOT_HEIGHT / 2 }}
                  />
                ))}

                {/* Now line */}
                {isToday && (
                  <div
                    className="absolute left-0 right-0 z-20 pointer-events-none"
                    style={{ top: (nowMin / 60) * SLOT_HEIGHT }}
                  >
                    <div className="relative flex items-center">
                      <div className="w-2 h-2 rounded-full bg-destructive -ml-1 shrink-0" />
                      <div className="flex-1 h-px bg-destructive" />
                    </div>
                  </div>
                )}

                {/* Events */}
                {dayEvents
                  .filter((e) => e.time)
                  .map((event) => (
                    <TimeEventBlock
                      key={event.id}
                      event={event}
                      slotHeight={SLOT_HEIGHT}
                      onClick={() => onSelectEvent(event)}
                    />
                  ))}

                {/* All-day / no-time events */}
                {dayEvents.filter((e) => !e.time).length > 0 && (
                  <div
                    className="absolute top-1 left-0.5 right-0.5 space-y-0.5"
                    style={{ zIndex: 5 }}
                  >
                    {dayEvents
                      .filter((e) => !e.time)
                      .slice(0, 2)
                      .map((event) => {
                        const s = getEventStyle(event);
                        return (
                          <button
                            key={event.id}
                            onClick={() => onSelectEvent(event)}
                            className={cn(
                              "w-full text-left px-1 py-0.5 rounded text-[0.55rem] font-medium truncate border",
                              s.bg, s.text, s.border
                            )}
                          >
                            {event.title}
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ─── Mobile Week Strip (compact horizontal week for iOS-style mobile) ──────────

export function MobileWeekStrip({
  weekStart,
  eventsByDate,
  today,
  selectedDate,
  onSelectDate,
}: {
  weekStart: Date;
  eventsByDate: Record<string, CalendarEvent[]>;
  today: Date;
  selectedDate: Date;
  onSelectDate: (d: Date) => void;
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  return (
    <div className="grid grid-cols-7 border-b border-border">
      {days.map((day) => {
        const dateStr = toDateStr(day);
        const dayEvents = eventsByDate[dateStr] || [];
        const isToday = isSameDay(day, today);
        const isSelected = isSameDay(day, selectedDate);

        return (
          <button
            key={day.toISOString()}
            onClick={() => onSelectDate(day)}
            className="flex flex-col items-center py-2 gap-1 hover:bg-accent/50 transition-colors"
          >
            <span
              className={cn(
                "text-[0.6rem] tracking-widest uppercase font-medium",
                isToday ? "text-primary" : "text-muted-foreground"
              )}
            >
              {SHORT_DAY_NAMES[day.getDay()]}
            </span>
            <span
              className={cn(
                "text-sm font-semibold w-8 h-8 flex items-center justify-center rounded-full transition-colors",
                isToday && "bg-primary text-primary-foreground",
                isSelected && !isToday && "bg-muted ring-2 ring-primary/40",
                !isToday && !isSelected && "text-foreground"
              )}
            >
              {day.getDate()}
            </span>
            {/* Event indicator dots */}
            <div className="flex gap-0.5 h-1.5">
              {dayEvents.length > 0 && (
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    dayEvents.some((e) => e.type === "class")
                      ? "bg-primary"
                      : dayEvents.some((e) => e.type === "assessment")
                        ? "bg-destructive"
                        : dayEvents.some((e) => e.type === "task")
                          ? "bg-foreground"
                          : "bg-muted-foreground"
                  )}
                />
              )}
              {dayEvents.length > 1 && (
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    dayEvents[1].type === "class"
                      ? "bg-primary"
                      : dayEvents[1].type === "assessment"
                        ? "bg-destructive"
                        : dayEvents[1].type === "task"
                          ? "bg-foreground"
                          : "bg-muted-foreground"
                  )}
                />
              )}
              {dayEvents.length > 2 && (
                <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40" />
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ─── Day View ─────────────────────────────────────────────────────────────────

export function DayView({
  date,
  eventsByDate,
  today,
  onSelectEvent,
}: {
  date: Date;
  eventsByDate: Record<string, CalendarEvent[]>;
  today: Date;
  onSelectEvent: (e: CalendarEvent) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const dateStr = toDateStr(date);
  const dayEvents = eventsByDate[dateStr] || [];
  const isToday = isSameDay(date, today);
  const nowMin = today.getHours() * 60 + today.getMinutes();

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 7 * SLOT_HEIGHT;
    }
  }, [date]);

  return (
    <div className="flex flex-col min-h-0 flex-1">
      {/* Day header */}
      <div className="border-b border-border px-4 py-3 bg-background flex items-center gap-3">
        <div>
          <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium">
            {formatCalendarDayLabel(FULL_DAY_NAMES[date.getDay()], dayEvents)}
          </p>
          <p className={cn("text-2xl font-bold", isToday && "text-primary")}>
            {date.getDate()} {MONTH_NAMES[date.getMonth()]}
          </p>
        </div>
        <div className="ml-auto text-xs text-muted-foreground">
          {dayEvents.length} event{dayEvents.length !== 1 ? "s" : ""}
        </div>
      </div>

      {/* All-day events */}
      {dayEvents.filter((e) => !e.time).length > 0 && (
        <div className="border-b border-border px-4 py-2 space-y-1 bg-muted/20">
          <p className="text-[0.6rem] text-muted-foreground uppercase tracking-widest font-medium mb-1">All Day</p>
          {dayEvents.filter((e) => !e.time).map((event) => (
            <EventChip key={event.id} event={event} onClick={() => onSelectEvent(event)} />
          ))}
        </div>
      )}

      {/* Time grid */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-none">
        <div
          className="relative"
          style={{
            height: 24 * SLOT_HEIGHT,
            display: "grid",
            gridTemplateColumns: `${TIME_COL_WIDTH}px 1fr`,
          }}
        >
          {/* Hour labels */}
          <div className="relative">
            {HOURS.map((h) => (
              <div
                key={h}
                className="absolute flex items-start justify-end pr-2"
                style={{ top: h * SLOT_HEIGHT - 8, height: SLOT_HEIGHT, width: TIME_COL_WIDTH }}
              >
                {h > 0 && (
                  <span className="text-[0.6rem] text-muted-foreground">{formatHour(h)}</span>
                )}
              </div>
            ))}
          </div>

          {/* Events column */}
          <div className="relative border-l border-border">
            {HOURS.map((h) => (
              <div key={h} className="absolute w-full border-t border-border/50" style={{ top: h * SLOT_HEIGHT }} />
            ))}
            {HOURS.map((h) => (
              <div key={`h-${h}`} className="absolute w-full border-t border-border/20" style={{ top: h * SLOT_HEIGHT + SLOT_HEIGHT / 2 }} />
            ))}

            {isToday && (
              <div className="absolute left-0 right-0 z-20 pointer-events-none" style={{ top: (nowMin / 60) * SLOT_HEIGHT }}>
                <div className="relative flex items-center">
                  <div className="w-2 h-2 rounded-full bg-destructive -ml-1 shrink-0" />
                  <div className="flex-1 h-px bg-destructive" />
                </div>
              </div>
            )}

            {dayEvents
              .filter((e) => e.time)
              .map((event) => (
                <TimeEventBlock key={event.id} event={event} slotHeight={SLOT_HEIGHT} onClick={() => onSelectEvent(event)} />
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Month View ───────────────────────────────────────────────────────────────

export function MonthView({
  year,
  month,
  eventsByDate,
  today,
  selectedDate,
  onSelectDate,
  onSelectEvent,
}: {
  year: number;
  month: number;
  eventsByDate: Record<string, CalendarEvent[]>;
  today: Date;
  selectedDate: Date;
  onSelectDate: (d: Date) => void;
  onSelectEvent: (e: CalendarEvent) => void;
}) {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const cells: { date: Date; isCurrentMonth: boolean }[] = [];

  // Previous month fill
  for (let i = firstDay - 1; i >= 0; i--) {
    cells.push({ date: new Date(year, month - 1, prevMonthDays - i), isCurrentMonth: false });
  }
  // Current month
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ date: new Date(year, month, d), isCurrentMonth: true });
  }
  // Next month fill
  const remaining = 42 - cells.length;
  for (let d = 1; d <= remaining; d++) {
    cells.push({ date: new Date(year, month + 1, d), isCurrentMonth: false });
  }

  const MAX_LINES = 4;

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Day name headers */}
      <div className="grid grid-cols-7 border-b border-border">
        {SHORT_DAY_NAMES.map((day) => (
          <div key={day} className="py-2 text-center text-[0.6rem] uppercase tracking-widest font-medium text-muted-foreground">
            {day}
          </div>
        ))}
      </div>

      {/* Calendar grid */}
      <div className="grid grid-cols-7 flex-1 auto-rows-fr">
        {cells.map(({ date, isCurrentMonth }, idx) => {
          const dateStr = toDateStr(date);
          const dayEvents = eventsByDate[dateStr] || [];
          const academicEvents = dayEvents.filter((e) => e.type === "academic");
          const hasCancelledAcademic = academicEvents.some(
            (e) => e.academicMeta?.cancelsClasses
          );
          const isToday = isSameDay(date, today);
          const isSelected = isSameDay(date, selectedDate);
          const isWeekend = date.getDay() === 0 || date.getDay() === 6;

          return (
            <div
              key={idx}
              onClick={() => onSelectDate(date)}
              className={cn(
                "border-b border-r border-border p-1 cursor-pointer min-h-[80px] sm:min-h-[100px]",
                "hover:bg-accent/30 transition-colors group",
                hasCancelledAcademic && "bg-muted/60",
                isToday && "bg-primary/[0.03]",
                isSelected && !isToday && "bg-accent/50",
                !isCurrentMonth && "opacity-40"
              )}
            >
              {/* Date number & academic marker */}
              <div className="flex items-center justify-between gap-1 mb-1">
                {academicEvents.length > 0 ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectEvent(academicEvents[0]);
                    }}
                    className="truncate text-[0.6rem] font-medium text-muted-foreground hover:text-foreground text-left"
                    title={academicEvents.map((a) => a.title).join(" · ")}
                  >
                    {academicEvents[0].academicMeta?.shortLabel ?? "Academic"}
                  </button>
                ) : (
                  <span />
                )}
                <span className={cn(
                  "text-xs font-medium w-6 h-6 flex items-center justify-center rounded-full transition-colors shrink-0",
                  isToday && "bg-primary text-primary-foreground font-bold",
                  isSelected && !isToday && "ring-2 ring-primary/50",
                  !isToday && isWeekend && "text-muted-foreground",
                  !isToday && !isWeekend && "text-foreground"
                )}>
                  {date.getDate()}
                </span>
              </div>

              {/* Event lines — colored accent bars */}
              <div className="space-y-[3px]">
                {dayEvents.slice(0, MAX_LINES).map((event) => {
                  const style = getEventStyle(event);
                  return (
                    <button
                      key={event.id}
                      onClick={(e) => { e.stopPropagation(); onSelectEvent(event); }}
                      className={cn(
                        "w-full flex items-center gap-1 rounded-sm text-left transition-all",
                        "hover:ring-1 hover:ring-foreground/20"
                      )}
                    >
                      <span className={cn("w-full h-[3px] rounded-full shrink-0", style.dot)} />
                    </button>
                  );
                })}
                {dayEvents.length > MAX_LINES && (
                  <span className="text-[0.5rem] text-muted-foreground leading-none block">
                    +{dayEvents.length - MAX_LINES}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Mini Calendar (sidebar) ──────────────────────────────────────────────────

function MiniCalendar({
  year,
  month,
  selectedDate,
  today,
  eventsByDate,
  onSelectDate,
  onChangeMonth,
}: {
  year: number;
  month: number;
  selectedDate: Date;
  today: Date;
  eventsByDate: Record<string, CalendarEvent[]>;
  onSelectDate: (d: Date) => void;
  onChangeMonth: (delta: number) => void;
}) {
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const cells: { date: Date; isCurrentMonth: boolean }[] = [];
  for (let i = firstDay - 1; i >= 0; i--) {
    cells.push({ date: new Date(year, month - 1, prevMonthDays - i), isCurrentMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ date: new Date(year, month, d), isCurrentMonth: true });
  }
  const remaining = 42 - cells.length;
  for (let d = 1; d <= remaining; d++) {
    cells.push({ date: new Date(year, month + 1, d), isCurrentMonth: false });
  }

  return (
    <div className="p-3">
      {/* Month header */}
      <div className="flex items-center justify-between mb-3">
        <button
          onClick={() => onChangeMonth(-1)}
          className="p-1 rounded-md hover:bg-accent transition-colors"
        >
          <ChevronLeft className="h-3.5 w-3.5 text-muted-foreground" />
        </button>
        <span className="text-xs font-semibold text-foreground">
          {MONTH_NAMES[month]} {year}
        </span>
        <button
          onClick={() => onChangeMonth(1)}
          className="p-1 rounded-md hover:bg-accent transition-colors"
        >
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
        </button>
      </div>

      {/* Day headers */}
      <div className="grid grid-cols-7 mb-1">
        {SHORT_DAY_NAMES.map((d) => (
          <div key={d} className="text-center text-[0.55rem] uppercase tracking-wider text-muted-foreground py-0.5">
            {d[0]}
          </div>
        ))}
      </div>

      {/* Cells */}
      <div className="grid grid-cols-7 gap-px">
        {cells.map(({ date, isCurrentMonth }, idx) => {
          const dateStr = toDateStr(date);
          const hasEvents = (eventsByDate[dateStr] || []).length > 0;
          const isToday = isSameDay(date, today);
          const isSelected = isSameDay(date, selectedDate);

          return (
            <button
              key={idx}
              onClick={() => onSelectDate(date)}
              className={cn(
                "relative flex flex-col items-center justify-center aspect-square rounded-md",
                "text-[0.65rem] font-medium transition-all hover:bg-accent",
                isToday && "bg-primary text-primary-foreground hover:bg-primary/90",
                isSelected && !isToday && "bg-muted ring-1 ring-primary/40",
                !isCurrentMonth && "opacity-30",
                !isToday && !isSelected && "text-foreground"
              )}
            >
              {date.getDate()}
              {hasEvents && !isToday && (
                <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-primary/60" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Day Detail Panel (sidebar) ───────────────────────────────────────────────

export function DayDetailPanel({
  date,
  events,
  onSelectEvent,
  onClose,
}: {
  date: Date;
  events: CalendarEvent[];
  onSelectEvent: (e: CalendarEvent) => void;
  onClose?: () => void;
}) {
  const timedEvents = events.filter((e) => e.time).sort((a, b) =>
    (a.time || "").localeCompare(b.time || "")
  );
  const allDayEvents = events.filter((e) => !e.time);

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-border flex items-center justify-between">
        <div>
          <p className="section-label">
            {formatCalendarDayLabel(FULL_DAY_NAMES[date.getDay()], events)}
          </p>
          <p className="text-lg font-semibold text-foreground">
            {date.getDate()} {MONTH_NAMES[date.getMonth()]}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close agenda panel"
            className="p-1.5 rounded-md hover:bg-accent transition-colors lg:hidden"
          >
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-none p-3 space-y-4">
        {events.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-center">
            <CalendarDays className="h-8 w-8 text-muted-foreground/40 mb-3" />
            <p className="text-sm text-muted-foreground">No events</p>
            <p className="text-xs text-muted-foreground/60 mt-1">Enjoy your free time!</p>
          </div>
        )}

        {allDayEvents.length > 0 && (
          <div>
            <p className="text-[0.6rem] uppercase tracking-widest font-medium text-muted-foreground mb-2">All Day</p>
            <div className="space-y-1.5">
              {allDayEvents.map((event) => (
                <DetailEventCard key={event.id} event={event} onClick={() => onSelectEvent(event)} />
              ))}
            </div>
          </div>
        )}

        {timedEvents.length > 0 && (
          <div>
            <p className="text-[0.6rem] uppercase tracking-widest font-medium text-muted-foreground mb-2">Schedule</p>
            <div className="space-y-1.5">
              {timedEvents.map((event) => (
                <DetailEventCard key={event.id} event={event} onClick={() => onSelectEvent(event)} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function DetailEventCard({ event, onClick }: { event: CalendarEvent; onClick: () => void }) {
  const style = getEventStyle(event);
  return (
    <button
      onClick={onClick}
      className={cn(
        "w-full text-left rounded-lg border p-3 transition-all",
        "hover:shadow-sm hover:scale-[1.01] active:scale-[0.99]",
        style.bg, style.border
      )}
    >
      <div className="flex items-start gap-2">
        <div className={cn("mt-0.5 p-1 rounded-md", style.bg, style.text)}>
          {getEventIcon(event)}
        </div>
        <div className="min-w-0 flex-1">
          <p className={cn("text-xs font-semibold leading-tight truncate", style.text)}>{event.title}</p>
          {event.courseName && (
            <p className="text-[0.65rem] text-muted-foreground mt-0.5 truncate">{event.courseName}</p>
          )}
          <div className="flex flex-wrap gap-x-2 mt-1">
            {event.time && (
              <span className="flex items-center gap-0.5 text-[0.6rem] text-muted-foreground">
                <Clock className="h-2.5 w-2.5" />
                {formatTime(event.time)}{event.endTime ? ` – ${formatTime(event.endTime)}` : ""}
              </span>
            )}
            {event.location && (
              <span className="flex items-center gap-0.5 text-[0.6rem] text-muted-foreground">
                <MapPin className="h-2.5 w-2.5" />
                {event.location}
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  );
}

// ─── Event Detail Modal ───────────────────────────────────────────────────────

function EventDetailModal({
  event,
  onClose,
  onEdit,
  onDelete,
}: {
  event: CalendarEvent;
  onClose: () => void;
  onEdit?: (event: CalendarEvent) => void;
  onDelete?: (rawEventId: string) => Promise<void> | void;
}) {
  const style = getEventStyle(event);
  const isEditableLocalEvent =
    event.type === "event" && event.id.startsWith("event-");
  const rawEventId = extractRawEventId(event.id);
  const [isTravel, setIsTravel] = useState(false);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [docChoices, setDocChoices] = useState<DocumentLibraryChoice[]>([]);
  const [travelLoaded, setTravelLoaded] = useState(false);
  const [savingTravel, setSavingTravel] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [linkedTrip, setLinkedTrip] = useState<{ tripId: string; title: string } | null>(null);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  useEffect(() => {
    if (!isEditableLocalEvent) return;
    let active = true;
    void Promise.all([
      getEventTravelMetadataAction(rawEventId),
      getDocumentLibraryChoicesAction(),
      getTripByCalendarEventIdAction(rawEventId).catch(() => null),
    ]).then(([meta, choices, trip]) => {
      if (!active) return;
      setIsTravel(meta.isTravel);
      setSelectedNoteIds(meta.noteIds);
      setDocChoices(choices);
      setLinkedTrip(trip);
      setTravelLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [rawEventId, isEditableLocalEvent]);

  async function persistTravel(nextTravel: boolean, nextNoteIds: string[]) {
    setSavingTravel(true);
    try {
      await updateEventTravelMetadataAction({
        eventId: rawEventId,
        isTravel: nextTravel,
        noteIds: nextNoteIds,
      });
    } finally {
      setSavingTravel(false);
    }
  }

  async function handleConfirmDelete() {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(rawEventId);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className={cn(
          "w-full max-w-sm rounded-2xl border bg-card shadow-2xl p-5",
          "animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        )}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Type badge */}
        <div className="flex items-center justify-between mb-4">
          <span className={cn(
            "inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border",
            style.bg, style.text, style.border
          )}>
            {getEventIcon(event)}
            <span className="capitalize">{event.isBirthday ? "Birthday" : event.type}</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event details"
            className="p-1.5 rounded-md hover:bg-accent transition-colors"
          >
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>

        <h2 className="font-serif text-xl font-bold text-foreground leading-tight mb-3">
          {event.title}
        </h2>

        <div className="space-y-2">
          {event.time && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Clock className="h-4 w-4 shrink-0" />
              <span>
                {formatTime(event.time)}
                {event.endTime && ` – ${formatTime(event.endTime)}`}
              </span>
            </div>
          )}
          {event.location && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <MapPin className="h-4 w-4 shrink-0" />
              <span>{event.location}</span>
            </div>
          )}
          {event.courseName && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <BookOpen className="h-4 w-4 shrink-0" />
              <span>{event.courseName}</span>
            </div>
          )}
          {event.notes && (
            <p className="text-sm text-muted-foreground whitespace-pre-wrap pt-1">
              {event.notes}
            </p>
          )}
          {event.type === "academic" && event.academicMeta && (
            <div className="space-y-2 pt-1 text-sm text-muted-foreground">
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 shrink-0" />
                <span>
                  {event.academicMeta.startDate === event.academicMeta.endDate
                    ? event.academicMeta.startDate
                    : `${event.academicMeta.startDate} to ${event.academicMeta.endDate} (day ${event.academicMeta.day} of ${event.academicMeta.totalDays})`}
                </span>
              </div>
              <p className="text-xs text-foreground font-medium">
                {event.academicMeta.cancelsClasses
                  ? "Classes cancelled"
                  : event.academicMeta.kind === "follows_weekday"
                    ? `Follows ${isoWeekdayName(event.academicMeta.followsWeekday)} timetable`
                    : "Classes as scheduled"}
              </p>
              {event.academicMeta.semesterName && (
                <p className="text-xs">Semester: {event.academicMeta.semesterName}</p>
              )}
              {event.academicMeta.notes && (
                <p className="text-xs">{event.academicMeta.notes}</p>
              )}
              <Link
                href={`/semesters/${event.academicMeta.semesterId}/calendar`}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline pt-1 min-h-[44px]"
              >
                Edit in academic calendar
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
        </div>

        {/* Travel & Ticket Attachments (for calendar events) */}
        {isEditableLocalEvent && travelLoaded && (
          <div className="mt-4 pt-3 border-t border-border space-y-2">
            <label className="flex items-center justify-between text-xs font-medium text-foreground min-h-[44px]">
              <span>Travel</span>
              <input
                type="checkbox"
                checked={isTravel}
                disabled={savingTravel}
                onChange={(e) => {
                  const next = e.target.checked;
                  setIsTravel(next);
                  void persistTravel(next, selectedNoteIds);
                }}
                className="h-4 w-4"
              />
            </label>

            {linkedTrip && (
              <Link
                href={`/trips/${linkedTrip.tripId}/ticket`}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-primary hover:bg-muted transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open ticket
              </Link>
            )}

            {isTravel && docChoices.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">Documents</p>
                <div className="max-h-32 overflow-y-auto divide-y divide-border rounded-lg border border-border">
                  {docChoices.map((doc) => {
                    const checked = selectedNoteIds.includes(doc.id);
                    return (
                      <label
                        key={doc.id}
                        className="flex items-center gap-2 px-3 py-2 text-xs text-foreground cursor-pointer hover:bg-muted/50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={savingTravel}
                          onChange={(e) => {
                            const nextIds = e.target.checked
                              ? [...selectedNoteIds, doc.id]
                              : selectedNoteIds.filter((id) => id !== doc.id);
                            setSelectedNoteIds(nextIds);
                            void persistTravel(isTravel, nextIds);
                          }}
                          className="h-4 w-4"
                        />
                        <span className="truncate">{doc.title}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Date & Actions */}
        <div className="mt-4 pt-3 border-t border-border flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {parseCalendarDisplayDate(event.date).toLocaleDateString("en-US", {
              weekday: "long", month: "long", day: "numeric", year: "numeric",
            })}
          </p>
        </div>

        {isEditableLocalEvent && (onEdit || onDelete) && (
          <div className="mt-3 pt-3 border-t border-border flex items-center gap-2">
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(event)}
                className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
            )}
            {onDelete && !confirmingDelete && (
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-destructive/30 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
            {onDelete && confirmingDelete && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                  className="min-h-[40px] rounded-lg bg-destructive text-destructive-foreground px-3 py-1.5 text-xs font-medium hover:bg-destructive/90 transition-colors disabled:opacity-50"
                >
                  {deleting ? "Deleting..." : "Confirm"}
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmingDelete(false)}
                  className="min-h-[40px] rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent transition-colors"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Legend ───────────────────────────────────────────────────────────────────

function CalendarLegend() {
  const entries = [
    { label: "Class", style: EVENT_STYLES.class },
    { label: "Assessment", style: EVENT_STYLES.assessment },
    { label: "Task", style: EVENT_STYLES.task },
    { label: "Event", style: EVENT_STYLES.event },
    { label: "Birthday", style: EVENT_STYLES.birthday },
  ];
  return (
    <div className="p-3 border-t border-border">
      <p className="text-[0.6rem] uppercase tracking-widest font-medium text-muted-foreground mb-2">Categories</p>
      <div className="space-y-1.5">
        {entries.map(({ label, style }) => (
          <div key={label} className="flex items-center gap-2">
            <span className={cn("w-2.5 h-2.5 rounded-full shrink-0", style.dot)} />
            <span className="text-xs text-muted-foreground">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Main CalendarView ────────────────────────────────────────────────────────

import {
  db,
  type SyncClassSchedule,
  type SyncGoogleCalendarEvent,
  type SyncSemester,
} from "@/lib/sync/db";

export function CalendarView({
  userTimezone,
  deletedEventIds,
  externalTasks,
  externalEvents,
  externalAcademicEntries,
  externalGoogleEvents,
  externalSemesters,
  externalClassSchedules,
}: {
  userTimezone?: string;
  deletedEventIds?: string[];
  externalTasks?: { id: string; title: string; dueDate: string | null; courseId: string | null; courseName: string | null; courseColor: string | null }[];
  externalEvents?: {
    id: string;
    title: string;
    dateTime: string;
    endTime?: string | null;
    location: string | null;
    notes?: string | null;
    eventType: string | null;
    recurrenceRule?: string | null;
    recurrenceEnd?: string | null;
  }[];
  externalAcademicEntries?: AcademicCalendarEntryItem[];
  externalGoogleEvents?: SyncGoogleCalendarEvent[];
  externalSemesters?: SyncSemester[];
  externalClassSchedules?: Array<SyncClassSchedule & { semesterId: string | null }>;
} = {}) {
  const isMobile = useIsMobile();
  const deleteEvent = useDeleteEvent();
  const effectiveTimezone =
    userTimezone ||
    (typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone
      : undefined);
  const [view, setView] = useState<CalendarViewType>("week");
  const [serverEvents, setServerEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [today] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState<Date>(() => new Date());
  const [weekStart, setWeekStart] = useState<Date>(() => getWeekStart(new Date()));
  const [currentMonth, setCurrentMonth] = useState(() => new Date().getMonth());
  const [currentYear, setCurrentYear] = useState(() => new Date().getFullYear());
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [editingEvent, setEditingEvent] = useState<EditableCalendarEvent | null>(null);
  const [showDetailPanel, setShowDetailPanel] = useState(false);
  const [showEventCreation, setShowEventCreation] = useState(false);
  const [monthSheetOpen, setMonthSheetOpen] = useState(false);
  const [academicEntries, setAcademicEntries] = useState<AcademicCalendarEntryItem[]>([]);
  const [academicOffline, setAcademicOffline] = useState(false);
  const [showAcademic, setShowAcademic] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    const saved = window.localStorage.getItem("calendar:showAcademicCalendar");
    return saved === null ? true : saved === "true";
  });

  function toggleAcademic() {
    setShowAcademic((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        window.localStorage.setItem("calendar:showAcademicCalendar", String(next));
      }
      return next;
    });
  }

  // Touch / swipe state
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  // Listen for custom event from mobile FAB
  useEffect(() => {
    const handler = () => setShowEventCreation(true);
    window.addEventListener("open-event-creation", handler);
    return () => window.removeEventListener("open-event-creation", handler);
  }, []);

  // Keep latest external data in refs for server sync request without re-fetching on every keystroke/edit
  const externalTasksRef = useRef(externalTasks);
  const externalEventsRef = useRef(externalEvents);
  const deletedEventIdsRef = useRef(deletedEventIds);
  useEffect(() => {
    externalTasksRef.current = externalTasks;
    externalEventsRef.current = externalEvents;
    deletedEventIdsRef.current = deletedEventIds;
  }, [externalTasks, externalEvents, deletedEventIds]);
  const hasExternalSource = Boolean(externalTasks || externalEvents);

  // Fetch server-sourced events (classes, assessments, Google Calendar, Postgres-only events)
  const inFlightFetchKeyRef = useRef<string | null>(null);
  const fetchEvents = useCallback(async (year: number, month: number) => {
    const startOfMonth = new Date(year, month - 1, 1);
    const endOfMonth = new Date(year, month + 2, 0, 23, 59, 59, 999);

    const startStr = toDateStr(startOfMonth);
    const endStr = toDateStr(endOfMonth);
    const requestKey = `${startStr}_${endStr}_${effectiveTimezone ?? ""}_${hasExternalSource ? "1" : "0"}`;
    if (inFlightFetchKeyRef.current === requestKey) {
      return;
    }
    inFlightFetchKeyRef.current = requestKey;
    const academicPromise = fetch(
      `/api/academic-calendar?start=${encodeURIComponent(startStr)}&end=${encodeURIComponent(endStr)}`,
      { credentials: "include" }
    )
      .then(async (r) => {
        if (!r.ok) throw new Error("Academic calendar fetch failed");
        const data = (await r.json()) as { entries?: AcademicCalendarEntryItem[] };
        setAcademicEntries(data.entries ?? []);
        setAcademicOffline(false);
      })
      .catch(() => {
        setAcademicEntries([]);
        setAcademicOffline(true);
      });

    if (hasExternalSource) {
      try {
        const tzParam = effectiveTimezone
          ? `&tz=${encodeURIComponent(effectiveTimezone)}`
          : "";
        const res = await fetch(
          `/api/sync/calendar?start=${startOfMonth.toISOString()}&end=${endOfMonth.toISOString()}${tzParam}`,
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              tasks: externalTasksRef.current ?? [],
              events: externalEventsRef.current ?? [],
              deletedEventIds: deletedEventIdsRef.current ?? [],
            }),
          }
        );
        if (res.ok) {
          const data = await res.json();
          const fetched = data.events as CalendarEvent[];
          setServerEvents(fetched);

          // Mirror external Google events in Dexie for offline calendar rendering
          if ("googleCalendarEvents" in db && Array.isArray(fetched)) {
            const googleRows: SyncGoogleCalendarEvent[] = fetched
              .filter((ev) => ev.id.startsWith("gcal-") || ev.isBirthday)
              .map((ev) => ({
                id: ev.id,
                title: ev.title,
                dateTime: ev.dateTime ?? ev.date,
                endTime: ev.endDateTime ?? ev.endTime ?? null,
                location: ev.location ?? null,
                notes: ev.notes ?? null,
                sourceName: null,
                sourceColor: ev.courseColor ?? null,
                isAllDay: !ev.time,
              }));
            if (googleRows.length > 0) {
              void db.googleCalendarEvents.bulkPut(googleRows).catch(() => {});
            }
          }
        }
      } catch (error) {
        console.error("Failed to fetch calendar events:", error);
      }
    } else {
      // Fallback to original server action
      const result = await getCalendarEventsAction(
        startOfMonth.toISOString(),
        endOfMonth.toISOString()
      );
      setServerEvents(result.events as unknown as CalendarEvent[]);
    }
    await academicPromise;
    if (inFlightFetchKeyRef.current === requestKey) {
      inFlightFetchKeyRef.current = null;
    }
    setLoading(false);
  }, [hasExternalSource, effectiveTimezone]);

  const handleEditCalendarEvent = useCallback(
    (calendarEvent: CalendarEvent) => {
      const rawId = extractRawEventId(calendarEvent.id);
      const source = externalEvents?.find((e) => e.id === rawId);
      const dateTime = source?.dateTime ?? calendarEvent.dateTime ?? calendarEvent.date;
      setSelectedEvent(null);
      setEditingEvent({
        id: rawId,
        title: source?.title ?? calendarEvent.title,
        dateTime,
        endTime: source?.endTime ?? calendarEvent.endDateTime ?? null,
        location: source?.location ?? calendarEvent.location ?? null,
        notes: source?.notes ?? calendarEvent.notes ?? null,
        recurrenceRule:
          source?.recurrenceRule ?? calendarEvent.recurrenceRule ?? null,
        recurrenceEnd:
          source?.recurrenceEnd ?? calendarEvent.recurrenceEnd ?? null,
      });
      setShowEventCreation(true);
    },
    [externalEvents]
  );

  const handleDeleteCalendarEvent = useCallback(
    async (rawEventId: string) => {
      await deleteEvent(rawEventId);
      setSelectedEvent(null);
    },
    [deleteEvent]
  );

  useEffect(() => {
    fetchEvents(currentYear, currentMonth);
  }, [currentYear, currentMonth, fetchEvents]);

  const effectiveAcademicEntries =
    academicEntries.length > 0 ? academicEntries : (externalAcademicEntries ?? []);

  const academicCalendarEvents = useMemo(() => {
    if (!showAcademic || effectiveAcademicEntries.length === 0) return [];
    const rangeStart = toDateStr(new Date(currentYear, currentMonth - 1, 1));
    const rangeEnd = toDateStr(new Date(currentYear, currentMonth + 2, 0));
    return academicEntriesToCalendarEvents(effectiveAcademicEntries, rangeStart, rangeEnd);
  }, [showAcademic, effectiveAcademicEntries, currentYear, currentMonth]);

  // Merge local Dexie events/tasks (instant & offline-safe) with server events (classes, assessments, Google Calendar, Postgres-only)
  const events = useMemo(() => {
    if (!hasExternalSource) {
      return serverEvents;
    }

    const rangeStartStr = toDateStr(new Date(currentYear, currentMonth - 1, 1));
    const rangeEndStr = toDateStr(new Date(currentYear, currentMonth + 2, 0));
    const localEventIds = new Set((externalEvents ?? []).map((e) => e.id));
    const deletedSet = new Set(deletedEventIds ?? []);
    const localTaskIds = new Set((externalTasks ?? []).map((t) => t.id));

    const merged: CalendarEvent[] = [];
    const seenScheduleIds = new Set<string>();

    // Keep server-sourced items (classes, assessments, Google, plus any Postgres-only events not in Dexie)
    if (serverEvents.length > 0) {
      for (const ev of serverEvents) {
        if (ev.id.startsWith("task-")) {
          const rawTaskId = ev.id.slice("task-".length);
          if (localTaskIds.has(rawTaskId)) continue;
        }
        if (ev.id.startsWith("event-")) {
          const rawEventId = extractRawEventId(ev.id);
          if (localEventIds.has(rawEventId) || deletedSet.has(rawEventId)) continue;
        }
        if (ev.id.startsWith("schedule-")) {
          seenScheduleIds.add(ev.id);
        }
        merged.push(ev);
      }
    } else if (externalGoogleEvents && externalGoogleEvents.length > 0) {
      for (const g of externalGoogleEvents) {
        merged.push({
          id: g.id,
          title: g.title,
          date: g.dateTime.slice(0, 10),
          dateTime: g.dateTime,
          endDateTime: g.endTime ?? undefined,
          location: g.location ?? undefined,
          notes: g.notes ?? undefined,
          type: "event",
          courseColor: g.sourceColor ?? undefined,
        });
      }
    }

    // Expand local Dexie class schedules immediately (and offline / pre-sync)
    if (externalClassSchedules && externalClassSchedules.length > 0 && externalSemesters && externalSemesters.length > 0) {
      const schedBySem = new Map<string, typeof externalClassSchedules>();
      for (const s of externalClassSchedules) {
        if (!s.semesterId) continue;
        const list = schedBySem.get(s.semesterId) ?? [];
        list.push(s);
        schedBySem.set(s.semesterId, list);
      }
      for (const sem of externalSemesters) {
        const semEndStr = sem.endDate.slice(0, 10);
        const semStartStr = sem.startDate.slice(0, 10);
        if (semStartStr > rangeEndStr || semEndStr < rangeStartStr) continue;
        const semSchedules = schedBySem.get(sem.id);
        if (!semSchedules || semSchedules.length === 0) continue;
        const scheduleMap = new Map(semSchedules.map((s) => [s.id, s]));
        const occurrences = generateOccurrences({
          schedules: semSchedules.map((s) => ({
            id: s.id,
            courseId: s.courseId,
            dayOfWeek: s.dayOfWeek as DayOfWeek,
            startTime: s.startTime,
            endTime: s.endTime,
            location: s.location,
            effectiveStartDate: s.effectiveStartDate,
            effectiveEndDate: s.effectiveEndDate,
          })),
          exceptions: [],
          calendarEntries: effectiveAcademicEntries.filter(
            (e) => e.semesterId === sem.id
          ),
          semesterId: sem.id,
          semesterStartDate: sem.startDate,
          semesterEndDate: sem.endDate,
          startDate: rangeStartStr,
          endDate: rangeEndStr,
        });
        for (const occ of occurrences) {
          if (occ.status === "cancelled") continue;
          const evId = `schedule-${occ.classScheduleId}-${occ.date}`;
          if (seenScheduleIds.has(evId)) continue;
          const schedule = scheduleMap.get(occ.classScheduleId);
          if (!schedule) continue;
          seenScheduleIds.add(evId);
          merged.push({
            id: evId,
            title: schedule.courseName,
            date: `${occ.date}T00:00:00.000Z`,
            time: occ.startTime,
            endTime: occ.endTime,
            type: "class",
            courseId: schedule.courseId,
            courseName: schedule.courseCode || schedule.courseName,
            courseColor: schedule.courseColor ?? undefined,
            location: occ.location ?? undefined,
          });
        }
      }
    }

    // Add live Dexie tasks
    for (const task of externalTasks ?? []) {
      if (!task.dueDate) continue;
      merged.push({
        id: `task-${task.id}`,
        title: task.title,
        date: task.dueDate,
        type: "task",
        courseId: task.courseId || undefined,
        courseName: task.courseName || undefined,
        courseColor: task.courseColor || undefined,
      });
    }

    // Add live Dexie events formatted in user's timezone (with recurring expansion)
    for (const ev of externalEvents ?? []) {
      if (deletedSet.has(ev.id)) continue;
      merged.push(
        ...expandLocalEventOccurrences(ev, rangeStartStr, rangeEndStr, effectiveTimezone)
      );
    }

    merged.sort((a, b) => {
      const dateCompare = a.date.localeCompare(b.date);
      if (dateCompare !== 0) return dateCompare;
      return (a.time || "").localeCompare(b.time || "");
    });

    return merged;
  }, [
    hasExternalSource,
    serverEvents,
    externalEvents,
    externalTasks,
    externalGoogleEvents,
    externalClassSchedules,
    externalSemesters,
    effectiveAcademicEntries,
    deletedEventIds,
    currentYear,
    currentMonth,
    effectiveTimezone,
  ]);

  // Events by date map (academic entries first so all-day strips show them prominently)
  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    for (const event of academicCalendarEvents) {
      const key = event.date.slice(0, 10);
      if (!map[key]) map[key] = [];
      map[key].push(event);
    }
    for (const event of events) {
      const key = event.date.slice(0, 10);
      if (!map[key]) map[key] = [];
      map[key].push(event);
    }
    return map;
  }, [academicCalendarEvents, events]);

  // Selected day events
  const selectedDayEvents = useMemo(() => {
    const key = toDateStr(selectedDate);
    return eventsByDate[key] || [];
  }, [eventsByDate, selectedDate]);

  // Navigation
  function navigatePrev() {
    if (view === "week") {
      const newStart = addDays(weekStart, -7);
      setWeekStart(newStart);
      setSelectedDate(newStart);
      setCurrentMonth(newStart.getMonth());
      setCurrentYear(newStart.getFullYear());
    } else if (view === "day") {
      const newDate = addDays(selectedDate, -1);
      setSelectedDate(newDate);
      setWeekStart(getWeekStart(newDate));
      setCurrentMonth(newDate.getMonth());
      setCurrentYear(newDate.getFullYear());
    } else {
      const newMonth = currentMonth === 0 ? 11 : currentMonth - 1;
      const newYear = currentMonth === 0 ? currentYear - 1 : currentYear;
      setCurrentMonth(newMonth);
      setCurrentYear(newYear);
    }
  }

  function navigateNext() {
    if (view === "week") {
      const newStart = addDays(weekStart, 7);
      setWeekStart(newStart);
      setSelectedDate(newStart);
      setCurrentMonth(newStart.getMonth());
      setCurrentYear(newStart.getFullYear());
    } else if (view === "day") {
      const newDate = addDays(selectedDate, 1);
      setSelectedDate(newDate);
      setWeekStart(getWeekStart(newDate));
      setCurrentMonth(newDate.getMonth());
      setCurrentYear(newDate.getFullYear());
    } else {
      const newMonth = currentMonth === 11 ? 0 : currentMonth + 1;
      const newYear = currentMonth === 11 ? currentYear + 1 : currentYear;
      setCurrentMonth(newMonth);
      setCurrentYear(newYear);
    }
  }

  function goToToday() {
    const now = new Date();
    setSelectedDate(now);
    setWeekStart(getWeekStart(now));
    setCurrentMonth(now.getMonth());
    setCurrentYear(now.getFullYear());
  }

  function handleSelectDate(date: Date) {
    setSelectedDate(date);
    setWeekStart(getWeekStart(date));
    setCurrentMonth(date.getMonth());
    setCurrentYear(date.getFullYear());
    setShowDetailPanel(true);
  }

  function handleMiniCalendarMonthChange(delta: number) {
    const newDate = new Date(currentYear, currentMonth + delta, 1);
    setCurrentMonth(newDate.getMonth());
    setCurrentYear(newDate.getFullYear());
    if (view === "month") {
      // also update main view
    }
  }

  // Swipe navigation
  function handleTouchStart(e: React.TouchEvent) {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    const dy = e.changedTouches[0].clientY - touchStartY.current;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 50) {
      if (dx < 0) navigateNext();
      else navigatePrev();
    }
    touchStartX.current = null;
    touchStartY.current = null;
  }

  // Header label
  const headerLabel = useMemo(() => {
    if (view === "week") {
      const weekEnd = addDays(weekStart, 6);
      if (weekStart.getMonth() === weekEnd.getMonth()) {
        return `${MONTH_NAMES[weekStart.getMonth()]} ${weekStart.getFullYear()}`;
      }
      return `${MONTH_NAMES[weekStart.getMonth()].slice(0, 3)} – ${MONTH_NAMES[weekEnd.getMonth()].slice(0, 3)} ${weekEnd.getFullYear()}`;
    }
    if (view === "day") {
      return `${MONTH_NAMES[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
    }
    return `${MONTH_NAMES[currentMonth]} ${currentYear}`;
  }, [view, weekStart, selectedDate, currentMonth, currentYear]);

  if (loading && !hasExternalSource) return <CalendarSkeleton />;

  // Mobile layout: single unified mobile-first day agenda + week strip + month sheet
  if (isMobile) {
    const { allDay, timed } = groupDayEvents(selectedDayEvents);
    const dayHeading = formatCalendarDayLabel(
      FULL_DAY_NAMES[selectedDate.getDay()] ?? "",
      selectedDayEvents
    );

    return (
      <div
        className="flex flex-col -mx-4 min-h-[calc(100dvh-10rem)]"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Mobile top toolbar */}
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border bg-background/90 sticky top-0 z-20">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={() => handleSelectDate(addDays(selectedDate, -7))}
              className="p-2 rounded-md hover:bg-accent min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
              aria-label="Previous week"
            >
              <ChevronLeft className="h-4 w-4 text-muted-foreground" />
            </button>
            <button
              type="button"
              onClick={() => setMonthSheetOpen(true)}
              className="px-2 py-2 rounded-md hover:bg-accent text-sm font-serif font-bold text-foreground truncate min-h-[44px] inline-flex items-center gap-1"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
              <span className="truncate">
                {MONTH_NAMES[selectedDate.getMonth()].slice(0, 3)} {selectedDate.getFullYear()}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectDate(addDays(selectedDate, 7))}
              className="p-2 rounded-md hover:bg-accent min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
              aria-label="Next week"
            >
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={toggleAcademic}
              aria-pressed={showAcademic}
              className={cn(
                "text-xs font-medium px-2.5 py-2 rounded-md border transition-colors min-h-[44px]",
                showAcademic
                  ? "border-primary/40 bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:bg-accent"
              )}
              title="Show academic calendar"
            >
              Academic
            </button>
            <button
              type="button"
              onClick={goToToday}
              className="text-xs font-medium px-2.5 py-2 rounded-md border border-border hover:bg-accent transition-colors min-h-[44px]"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setShowEventCreation(true)}
              aria-label="Add event"
              className="p-2 rounded-md bg-primary text-primary-foreground hover:bg-primary/90 min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>

        {academicOffline && showAcademic && (
          <div className="px-4 py-1.5 border-b border-border bg-muted/40 text-xs text-muted-foreground">
            Academic calendar unavailable offline
          </div>
        )}

        {/* Week strip */}
        <MobileWeekStrip
          weekStart={weekStart}
          eventsByDate={eventsByDate}
          today={today}
          selectedDate={selectedDate}
          onSelectDate={handleSelectDate}
        />

        {/* Day agenda */}
        <div className="flex-1 px-4 py-4 space-y-4 overflow-y-auto">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <p className="section-label">{dayHeading}</p>
              <h2 className="text-lg font-semibold text-foreground">
                {selectedDate.getDate()} {MONTH_NAMES[selectedDate.getMonth()]}
              </h2>
            </div>
            <span className="text-xs text-muted-foreground">
              {selectedDayEvents.length} item{selectedDayEvents.length === 1 ? "" : "s"}
            </span>
          </div>

          {selectedDayEvents.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-6 text-center space-y-1">
              <p className="text-sm text-muted-foreground">No classes or events</p>
              <p className="text-xs text-muted-foreground/70">
                Tap + to add an event for this day.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {allDay.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[0.65rem] uppercase tracking-widest font-medium text-muted-foreground">
                    All Day
                  </p>
                  {allDay.map((event) => {
                    const style = getEventStyle(event);
                    return (
                      <button
                        key={event.id}
                        type="button"
                        onClick={() => setSelectedEvent(event)}
                        className={cn(
                          "w-full flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left min-h-[44px]",
                          style.bg,
                          style.border
                        )}
                      >
                        <span className={cn("h-2 w-2 rounded-full shrink-0", style.dot)} />
                        <span className={cn("text-sm font-medium flex-1 truncate", style.text)}>
                          {event.title}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {timed.length > 0 && (
                <div className="space-y-1.5">
                  {timed.map((event) => {
                    const style = getEventStyle(event);
                    return (
                      <button
                        key={event.id}
                        type="button"
                        onClick={() => setSelectedEvent(event)}
                        className="w-full flex items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-left hover:bg-accent/40 transition-colors min-h-[44px]"
                      >
                        <span className={cn("w-1 self-stretch rounded-full shrink-0", style.dot)} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-foreground truncate">
                            {event.title}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {event.time ? formatTime(event.time) : "All Day"}
                            {event.endTime ? ` – ${formatTime(event.endTime)}` : ""}
                            {event.location ? ` · ${event.location}` : ""}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Month overview bottom sheet */}
        <Sheet open={monthSheetOpen} onOpenChange={setMonthSheetOpen}>
          <SheetContent side="bottom" className="h-[80dvh] rounded-t-2xl p-0 flex flex-col">
            <SheetTitle className="sr-only">Month Overview</SheetTitle>
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <button
                type="button"
                onClick={() => {
                  if (currentMonth === 0) {
                    setCurrentMonth(11);
                    setCurrentYear((y) => y - 1);
                  } else {
                    setCurrentMonth((m) => m - 1);
                  }
                }}
                aria-label="Previous month"
                className="p-2 rounded-md hover:bg-accent min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="font-serif text-base font-bold text-foreground">
                {MONTH_NAMES[currentMonth]} {currentYear}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (currentMonth === 11) {
                    setCurrentMonth(0);
                    setCurrentYear((y) => y + 1);
                  } else {
                    setCurrentMonth((m) => m + 1);
                  }
                }}
                aria-label="Next month"
                className="p-2 rounded-md hover:bg-accent min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <MonthView
                year={currentYear}
                month={currentMonth}
                eventsByDate={eventsByDate}
                today={today}
                selectedDate={selectedDate}
                onSelectDate={(d) => {
                  handleSelectDate(d);
                  setMonthSheetOpen(false);
                }}
                onSelectEvent={(e) => {
                  setMonthSheetOpen(false);
                  setSelectedEvent(e);
                }}
              />
            </div>
          </SheetContent>
        </Sheet>

        {/* Event detail bottom sheet */}
        {selectedEvent && (
          <EventDetailModal
            key={selectedEvent.id}
            event={selectedEvent}
            onClose={() => setSelectedEvent(null)}
            onEdit={handleEditCalendarEvent}
            onDelete={handleDeleteCalendarEvent}
          />
        )}

        {/* Event creation / editing dialog */}
        <EventCreationDialog
          open={showEventCreation}
          onOpenChange={(nextOpen) => {
            setShowEventCreation(nextOpen);
            if (!nextOpen) setEditingEvent(null);
          }}
          selectedDate={selectedDate}
          userTimezone={effectiveTimezone}
          eventToEdit={editingEvent}
        />
      </div>
    );
  }

  // Desktop layout: traditional sidebar layout
  return (
    <div
      className="flex flex-col gap-0 -mx-4 sm:-mx-6 md:-mx-8"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* ── Top toolbar ── */}
      <div className="flex items-center justify-between px-4 sm:px-6 md:px-8 py-3 border-b border-border bg-background/80 backdrop-blur-sm sticky top-0 z-30">
        {/* Left: month/year + navigation */}
        <div className="flex items-center gap-2">
          <h2 className="font-serif text-lg font-bold text-foreground mr-1 min-w-[160px]">
            {headerLabel}
          </h2>
          <div className="flex items-center border border-border rounded-lg overflow-hidden">
            <button
              onClick={navigatePrev}
              className="p-1.5 hover:bg-accent transition-colors"
              aria-label="Previous"
            >
              <ChevronLeft className="h-4 w-4 text-muted-foreground" />
            </button>
            <button
              onClick={navigateNext}
              className="p-1.5 hover:bg-accent transition-colors border-l border-border"
              aria-label="Next"
            >
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </button>
          </div>
          <button
            onClick={goToToday}
            className="hidden sm:inline-flex items-center text-xs font-medium px-3 py-1.5 rounded-lg border border-border hover:bg-accent transition-colors"
          >
            Today
          </button>
        </div>

        {/* Right: academic toggle + view switcher + Add Event button */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleAcademic}
            aria-pressed={showAcademic}
            className={cn(
              "hidden sm:inline-flex items-center text-xs font-medium px-2.5 py-1.5 rounded-lg border transition-colors",
              showAcademic
                ? "border-primary/40 bg-primary/10 text-foreground"
                : "border-border text-muted-foreground hover:bg-accent"
            )}
          >
            Show academic calendar
          </button>
          <button
            onClick={() => setShowEventCreation(true)}
            className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Event
          </button>
          <div className="flex items-center bg-muted rounded-lg p-0.5 gap-0.5">
            {(["day", "week", "month"] as CalendarViewType[]).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={cn(
                  "px-3 py-1.5 rounded-md text-xs font-medium transition-all capitalize",
                  view === v
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Main area ── */}
      {academicOffline && showAcademic && (
        <div className="px-4 sm:px-6 md:px-8 py-1.5 border-b border-border bg-muted/40 text-xs text-muted-foreground">
          Academic calendar unavailable offline
        </div>
      )}
      <div className="flex flex-row" style={{ height: "calc(100dvh - 220px)", minHeight: 480 }}>
        {/* Main calendar panel */}
        <div className="flex-1 flex flex-col min-w-0 border-r border-border overflow-hidden">
          {view === "week" && (
            <WeekView
              weekStart={weekStart}
              eventsByDate={eventsByDate}
              today={today}
              selectedDate={selectedDate}
              onSelectDate={handleSelectDate}
              onSelectEvent={setSelectedEvent}
            />
          )}
          {view === "day" && (
            <DayView
              date={selectedDate}
              eventsByDate={eventsByDate}
              today={today}
              onSelectEvent={setSelectedEvent}
            />
          )}
          {view === "month" && (
            <MonthView
              year={currentYear}
              month={currentMonth}
              eventsByDate={eventsByDate}
              today={today}
              selectedDate={selectedDate}
              onSelectDate={handleSelectDate}
              onSelectEvent={setSelectedEvent}
            />
          )}
        </div>

        {/* Right sidebar — hidden on mobile, visible on lg+ */}
        <div className="hidden lg:flex flex-col w-64 shrink-0 bg-background overflow-hidden">
          {/* Mini calendar */}
          <MiniCalendar
            year={currentYear}
            month={currentMonth}
            selectedDate={selectedDate}
            today={today}
            eventsByDate={eventsByDate}
            onSelectDate={handleSelectDate}
            onChangeMonth={handleMiniCalendarMonthChange}
          />

          <div className="border-t border-border flex-1 overflow-hidden flex flex-col">
            <DayDetailPanel
              date={selectedDate}
              events={selectedDayEvents}
              onSelectEvent={setSelectedEvent}
            />
          </div>

          <CalendarLegend />
        </div>
      </div>

      {/* Event detail modal */}
      {selectedEvent && (
        <EventDetailModal
          key={selectedEvent.id}
          event={selectedEvent}
          onClose={() => setSelectedEvent(null)}
          onEdit={handleEditCalendarEvent}
          onDelete={handleDeleteCalendarEvent}
        />
      )}

      {/* Event creation / editing dialog */}
      <EventCreationDialog
        open={showEventCreation}
        onOpenChange={(nextOpen) => {
          setShowEventCreation(nextOpen);
          if (!nextOpen) setEditingEvent(null);
        }}
        selectedDate={selectedDate}
        userTimezone={effectiveTimezone}
        eventToEdit={editingEvent}
      />
    </div>
  );
}
