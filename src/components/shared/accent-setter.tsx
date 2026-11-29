"use client";

import { useEffect } from "react";
import { getDashboardLayout } from "@/features/dashboard/lib/actions";

export function AccentSetter({
  accentColor,
  hasCookie = true,
}: {
  accentColor: string | null;
  hasCookie?: boolean;
}) {
  useEffect(() => {
    if (accentColor) {
      document.documentElement.setAttribute("data-accent", accentColor);
      return;
    }
    if (!hasCookie) {
      // First-time device fallback: lazily fetch accent without blocking layout SSR
      void getDashboardLayout()
        .then((layout) => {
          if (layout.accentColor) {
            document.documentElement.setAttribute("data-accent", layout.accentColor);
          } else {
            document.documentElement.removeAttribute("data-accent");
          }
        })
        .catch(() => {});
    } else {
      document.documentElement.removeAttribute("data-accent");
    }
  }, [accentColor, hasCookie]);

  return null;
}
