"use client";

import { useRouter } from "next/navigation";
import { Timer } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  buildFocusLaunchUrl,
  type FocusTargetLaunchParams,
} from "../lib/timer-math";

interface StartFocusTriggerProps extends FocusTargetLaunchParams {
  variant?: "icon" | "button" | "compact";
  buttonLabel?: string;
  className?: string;
  title?: string;
}

export function StartFocusTrigger({
  variant = "icon",
  buttonLabel = "Focus",
  className,
  title,
  ...launchParams
}: StartFocusTriggerProps) {
  const router = useRouter();

  function handleClick(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    router.push(buildFocusLaunchUrl(launchParams));
  }

  if (variant === "button") {
    return (
      <button
        type="button"
        onClick={handleClick}
        title={title ?? "Start focus session"}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 min-h-[44px] text-xs font-medium text-foreground hover:bg-accent transition-colors touch-manipulation",
          className
        )}
      >
        <Timer className="h-3.5 w-3.5 text-primary shrink-0" />
        <span>{buttonLabel}</span>
      </button>
    );
  }

  if (variant === "compact") {
    return (
      <button
        type="button"
        onClick={handleClick}
        title={title ?? "Start focus session"}
        className={cn(
          "inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-foreground hover:bg-accent transition-colors touch-manipulation shrink-0",
          className
        )}
      >
        <Timer className="h-3.5 w-3.5 text-primary shrink-0" />
        <span>{buttonLabel}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={title ?? "Start focus session"}
      title={title ?? "Start focus session"}
      className={cn(
        "p-2 min-w-[36px] min-h-[36px] sm:p-2.5 sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center shrink-0 touch-manipulation text-muted-foreground hover:text-primary transition-colors",
        className
      )}
    >
      <Timer className="h-3.5 w-3.5" />
    </button>
  );
}
