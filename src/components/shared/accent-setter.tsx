"use client";

import { useEffect } from "react";
import { getDashboardLayout } from "@/features/dashboard/lib/actions";

const ACCENT_CHECKED_KEY = "acc_accent_checked_v1";
const ACCENT_VALUE_KEY = "acc_accent_value_v1";

function readAccentCookie(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith("accent_color="));
  if (!match) return null;
  return decodeURIComponent(match.slice("accent_color=".length)) || null;
}

function applyAccent(color: string | null) {
  if (color) {
    document.documentElement.setAttribute("data-accent", color);
  } else {
    document.documentElement.removeAttribute("data-accent");
  }
}

export function AccentSetter({
  accentColor,
  hasCookie,
}: {
  accentColor?: string | null;
  hasCookie?: boolean;
}) {
  useEffect(() => {
    const cookieValue = accentColor ?? readAccentCookie();
    if (cookieValue) {
      applyAccent(cookieValue);
      try {
        window.localStorage.setItem(ACCENT_CHECKED_KEY, "1");
        window.localStorage.setItem(ACCENT_VALUE_KEY, cookieValue);
      } catch {
        // Ignore storage errors
      }
      return;
    }

    if (hasCookie) {
      applyAccent(null);
      return;
    }

    try {
      if (window.localStorage.getItem(ACCENT_CHECKED_KEY) === "1") {
        const cached = window.localStorage.getItem(ACCENT_VALUE_KEY);
        applyAccent(cached || null);
        return;
      }
    } catch {
      // Ignore storage errors
    }

    // First-time device fallback: lazily fetch accent once without blocking layout SSR
    void getDashboardLayout()
      .then((layout) => {
        const color = layout.accentColor ?? null;
        applyAccent(color);
        try {
          window.localStorage.setItem(ACCENT_CHECKED_KEY, "1");
          window.localStorage.setItem(ACCENT_VALUE_KEY, color ?? "");
        } catch {
          // Ignore storage errors
        }
      })
      .catch(() => {});
  }, [accentColor, hasCookie]);

  return null;
}
