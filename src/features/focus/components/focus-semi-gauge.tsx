"use client";

import { cn } from "@/lib/utils";

interface FocusSemiGaugeProps {
  /** Progress from 0 to 1 */
  progress: number;
  /** Primary display text inside the semi-circle (e.g. "1h 20m" or "24:15") */
  valueText: string;
  /** Small label directly under the primary value */
  subText?: string;
  /** Optional eyebrow label above the value */
  eyebrowText?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

export function FocusSemiGauge({
  progress,
  valueText,
  subText,
  eyebrowText,
  size = "md",
  className,
}: FocusSemiGaugeProps) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));

  const dims =
    size === "lg"
      ? { width: 260, height: 148, stroke: 12, radius: 108 }
      : size === "sm"
        ? { width: 156, height: 92, stroke: 9, radius: 64 }
        : { width: 200, height: 116, stroke: 10, radius: 82 };

  const cx = dims.width / 2;
  const cy = dims.height - 14;
  const xStart = cx - dims.radius;
  const xEnd = cx + dims.radius;
  const arcPath = `M ${xStart} ${cy} A ${dims.radius} ${dims.radius} 0 0 1 ${xEnd} ${cy}`;
  const arcLength = Math.PI * dims.radius;
  const dashOffset = arcLength * (1 - clamped);

  return (
    <div className={cn("relative flex flex-col items-center", className)}>
      <svg
        width={dims.width}
        height={dims.height}
        viewBox={`0 0 ${dims.width} ${dims.height}`}
        className="overflow-visible"
        aria-hidden="true"
      >
        {/* Background track */}
        <path
          d={arcPath}
          fill="none"
          className="stroke-muted"
          strokeWidth={dims.stroke}
          strokeLinecap="round"
        />
        {/* Active progress arc */}
        <path
          d={arcPath}
          fill="none"
          className="stroke-primary transition-all duration-500 ease-out"
          strokeWidth={dims.stroke}
          strokeLinecap="round"
          strokeDasharray={arcLength}
          strokeDashoffset={dashOffset}
        />
      </svg>

      <div
        className={cn(
          "flex flex-col items-center text-center pointer-events-none",
          size === "lg" ? "-mt-16" : size === "sm" ? "-mt-10" : "-mt-12"
        )}
      >
        {eyebrowText && (
          <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            {eyebrowText}
          </span>
        )}
        <span
          className={cn(
            "font-mono font-bold tracking-tight tabular-nums text-foreground",
            size === "lg" ? "text-4xl" : size === "sm" ? "text-lg" : "text-2xl"
          )}
        >
          {valueText}
        </span>
        {subText && (
          <span className="text-[11px] text-muted-foreground mt-0.5">{subText}</span>
        )}
      </div>
    </div>
  );
}
