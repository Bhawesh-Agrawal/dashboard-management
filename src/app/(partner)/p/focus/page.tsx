"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { usePartnerContext } from "@/features/partner/components/partner-app-shell";
import { PartnerFocusView } from "@/features/partner/components/partner-focus-view";

function PartnerFocusInner() {
  const searchParams = useSearchParams();
  const taskId = searchParams.get("taskId");
  const routineId = searchParams.get("routineId");
  const ctx = usePartnerContext();

  return (
    <PartnerFocusView
      activeProfile={ctx.activeProfile}
      otherProfile={ctx.otherProfile}
      tasks={ctx.tasks}
      routines={ctx.routines}
      focusSessions={ctx.focusSessions}
      myActiveSession={ctx.myActiveFocusSession}
      livePartnerSession={ctx.livePartnerSession}
      preselectedTaskId={taskId}
      preselectedRoutineId={routineId}
      onFocusAction={ctx.runFocusAction}
      onCheer={(type, id) =>
        ctx.sendReaction({ targetType: type, targetId: id, emoji: "👏" }).then(() => {})
      }
    />
  );
}

export default function PartnerFocusPage() {
  return (
    <Suspense fallback={<div className="h-64 rounded-3xl bg-muted animate-pulse" />}>
      <PartnerFocusInner />
    </Suspense>
  );
}
