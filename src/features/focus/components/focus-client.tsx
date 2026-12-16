"use client";

import { Suspense } from "react";
import { useFocusPageLocal } from "@/lib/sync/read-hooks";
import { FocusView } from "@/features/focus/components/focus-view";

export function FocusClient() {
  const { data, isLoaded } = useFocusPageLocal();

  if (!isLoaded || !data) {
    return <div className="h-64 rounded-xl border border-border bg-card animate-pulse" />;
  }

  return (
    <Suspense
      fallback={<div className="h-64 rounded-xl border border-border bg-card animate-pulse" />}
    >
      <FocusView data={data} />
    </Suspense>
  );
}
