"use client";

import { useParams, useRouter } from "next/navigation";
import { usePartnerContext } from "@/features/partner/components/partner-app-shell";
import { PartnerRoutineDetailView } from "@/features/partner/components/partner-routine-detail-view";

export default function PartnerHabitDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const ctx = usePartnerContext();

  const routine = ctx.routines.find((r) => r.id === params.id);

  if (!routine) {
    return (
      <div className="rounded-3xl bg-[#EFEAE1] dark:bg-[#271E19] p-6 text-center space-y-3">
        <h1 className="text-xl font-bold partner-serif">Habit or Routine Not Found</h1>
        <p className="text-xs text-muted-foreground">
          It may have been deleted or is still syncing.
        </p>
        <button
          type="button"
          onClick={() => router.push("/p")}
          className="rounded-full px-4 py-2 text-xs font-bold bg-[#432E22] text-[#FAF8F4]"
        >
          Back to Home
        </button>
      </div>
    );
  }

  return (
    <PartnerRoutineDetailView
      routine={routine}
      activeProfile={ctx.activeProfile}
      otherProfile={ctx.otherProfile}
      routineCompletions={ctx.routineCompletions}
      focusSessions={ctx.focusSessions}
      onBack={() => router.push("/p")}
      onToggleCompletion={ctx.togglePartnerRoutineCompletion}
      onStartFocus={ctx.startFocusForRoutine}
      onEdit={ctx.openEditRoutineSheet}
      onToggleShare={(id, nextShare) =>
        ctx.updatePartnerRoutine(id, { shareWithPartner: nextShare })
      }
      onDelete={ctx.deletePartnerRoutine}
      onCheer={(type, id) =>
        ctx.sendReaction({ targetType: type, targetId: id, emoji: "👏" }).then(() => {})
      }
    />
  );
}
