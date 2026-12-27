"use client";

import { DURATION_PRESETS, formatDurationLabel } from "@/lib/time-range";
import { cn } from "@/lib/utils";

interface DurationPresetPickerProps {
  /** Currently selected duration in minutes, or null when unset / manual custom. */
  selectedMinutes: number | null;
  /** Called when a user clicks a preset pill. */
  onSelectPreset: (minutes: number) => void;
  /** Optional custom/manual action button (e.g. focuses the manual end input). */
  onSelectCustom?: () => void;
  /** Whether the current range is a manual/custom duration not matching a preset. */
  isCustomActive?: boolean;
  /** Label shown above the preset chips. */
  label?: string;
  /** Right-aligned summary text (e.g. "1 hr 30 min" or "Custom"). */
  summaryText?: string | null;
  /** Pill style variant. */
  rounded?: "md" | "full";
  /** Allow toggling the active preset off by clicking it again. */
  allowDeselect?: boolean;
  onDeselect?: () => void;
  /** Disable interactions. */
  disabled?: boolean;
  className?: string;
}

export function DurationPresetPicker({
  selectedMinutes,
  onSelectPreset,
  onSelectCustom,
  isCustomActive = false,
  label = "Duration",
  summaryText,
  rounded = "md",
  allowDeselect = false,
  onDeselect,
  disabled = false,
  className,
}: DurationPresetPickerProps) {
  const pillRadius = rounded === "full" ? "rounded-full" : "rounded-md";
  const resolvedSummary =
    summaryText !== undefined
      ? summaryText
      : selectedMinutes !== null && selectedMinutes > 0
        ? formatDurationLabel(selectedMinutes)
        : isCustomActive
          ? "Custom"
          : null;

  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </span>
        {resolvedSummary && (
          <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
            {resolvedSummary}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {DURATION_PRESETS.map((preset) => {
          const isActive = !isCustomActive && selectedMinutes === preset.minutes;
          return (
            <button
              key={preset.minutes}
              type="button"
              disabled={disabled}
              aria-pressed={isActive}
              onClick={() => {
                if (allowDeselect && isActive && onDeselect) {
                  onDeselect();
                } else {
                  onSelectPreset(preset.minutes);
                }
              }}
              className={cn(
                "px-2.5 py-1.5 text-xs font-medium border transition-colors touch-manipulation min-h-[34px] disabled:opacity-50",
                pillRadius,
                isActive
                  ? "bg-primary text-primary-foreground border-primary shadow-xs"
                  : "bg-background text-foreground border-border hover:bg-muted"
              )}
            >
              {preset.shortLabel}
            </button>
          );
        })}
        {onSelectCustom && (
          <button
            type="button"
            disabled={disabled}
            aria-pressed={isCustomActive}
            onClick={onSelectCustom}
            className={cn(
              "px-2.5 py-1.5 text-xs font-medium border transition-colors touch-manipulation min-h-[34px] disabled:opacity-50",
              pillRadius,
              isCustomActive
                ? "bg-primary text-primary-foreground border-primary shadow-xs"
                : "bg-muted/60 text-muted-foreground border-border hover:bg-muted hover:text-foreground"
            )}
          >
            Custom
          </button>
        )}
      </div>
    </div>
  );
}
