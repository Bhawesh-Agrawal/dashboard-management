"use client";

import { useEffect, useState } from "react";
import { useDsaDashboardLocal } from "@/lib/sync/read-hooks";
import { DsaShell } from "@/features/dsa/components/dsa-shell";
import { DsaDashboardView } from "@/features/dsa/components/dsa-dashboard-view";
import type { DsaDashboardData } from "@/features/dsa/lib/dashboard-pure";
import type { WeeklyTopicTrendData } from "@/features/dsa/lib/analytics";

export function DsaClient() {
  const { data: localData, isLoaded } = useDsaDashboardLocal();
  const [serverPayload, setServerPayload] = useState<{
    data: DsaDashboardData;
    weeklyTrend?: WeeklyTopicTrendData;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/dsa/dashboard", { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as {
          data: DsaDashboardData;
          weeklyTrend?: WeeklyTopicTrendData;
        };
        if (active) setServerPayload(json);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const effectiveData = serverPayload?.data ?? localData;

  if (!isLoaded && !effectiveData) {
    return (
      <DsaShell title="DSA Tracker" subtitle="Loading programme...">
        <div className="h-48 rounded-xl border border-border bg-card animate-pulse" />
      </DsaShell>
    );
  }

  if (!effectiveData) {
    return (
      <DsaShell title="DSA Tracker" subtitle="Day 1 of 90">
        <div className="h-48 rounded-xl border border-border bg-card animate-pulse" />
      </DsaShell>
    );
  }

  return (
    <DsaShell
      title="DSA Tracker"
      subtitle={`Day ${effectiveData.programmeDay} of ${effectiveData.programmeLengthDays}${
        effectiveData.currentPhase ? ` · ${effectiveData.currentPhase}` : ""
      }`}
    >
      <DsaDashboardView
        data={effectiveData}
        weeklyTrend={serverPayload?.weeklyTrend}
      />
    </DsaShell>
  );
}
