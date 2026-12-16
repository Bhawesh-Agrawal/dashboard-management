"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { useOpenTasks } from "@/lib/sync/hooks";

/**
 * Displays a persistent banner when open tasks in local Dexie are past due.
 * Runs 100% client-side so AppLayout never executes DB queries on navigation.
 */
export function OverdueBanner() {
  const openTasks = useOpenTasks();
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      setNowMs(Date.now());
    }, 0);
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, []);

  const overdueCount = useMemo(() => {
    if (nowMs === null) return 0;
    let count = 0;
    for (const task of openTasks) {
      if (task.dueDate) {
        const dueMs = Date.parse(task.dueDate);
        if (!Number.isNaN(dueMs) && dueMs < nowMs) {
          count += 1;
        }
      }
    }
    return count;
  }, [nowMs, openTasks]);

  if (nowMs === null || overdueCount === 0) return null;

  return (
    <div className="bg-destructive/10 border-b border-destructive/20 px-4 py-2 text-xs sm:text-sm font-medium text-destructive">
      <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 truncate">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="truncate">
            You have <strong className="font-semibold">{overdueCount}</strong> overdue task{overdueCount > 1 ? "s" : ""} requiring attention.
          </span>
        </div>
        <Link
          href="/tasks"
          prefetch={false}
          className="inline-flex items-center gap-1 shrink-0 font-medium hover:underline text-destructive"
        >
          <span>View Tasks</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
