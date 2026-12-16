"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { resolveAvatarUrl } from "../lib/avatars";

interface PartnerAvatarProps {
  name: string;
  avatarUrl?: string | null;
  color?: string | null;
  size?: "xs" | "sm" | "md" | "lg";
  isLive?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: "h-5 w-5 text-[10px]",
  sm: "h-7 w-7 text-xs",
  md: "h-10 w-10 text-sm",
  lg: "h-16 w-16 text-xl",
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function PartnerAvatar({
  name,
  avatarUrl,
  color,
  size = "md",
  isLive = false,
  className,
}: PartnerAvatarProps) {
  const bg = color || "#F06A4E";
  const resolvedSrc = resolveAvatarUrl(avatarUrl, name || "user");
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showFallback = failedSrc === resolvedSrc;

  return (
    <div className={cn("relative inline-flex shrink-0", className)}>
      {!showFallback ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolvedSrc}
          alt={name}
          onError={() => setFailedSrc(resolvedSrc)}
          className={cn(
            "rounded-full object-cover ring-2 ring-background shadow-sm bg-muted",
            SIZE_MAP[size]
          )}
        />
      ) : (
        <div
          aria-label={name}
          className={cn(
            "rounded-full flex items-center justify-center font-semibold text-white ring-2 ring-background shadow-sm select-none",
            SIZE_MAP[size]
          )}
          style={{ backgroundColor: bg }}
        >
          {getInitials(name)}
        </div>
      )}
      {isLive && (
        <span
          title={`${name} is currently focusing`}
          className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-background animate-pulse"
          style={{ backgroundColor: "#10B981" }}
        />
      )}
    </div>
  );
}
