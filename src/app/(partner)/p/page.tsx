"use client";

import { useRouter } from "next/navigation";
import { usePartnerContext } from "@/features/partner/components/partner-app-shell";
import { PartnerHomeView } from "@/features/partner/components/partner-home-view";

export default function PartnerHomePage() {
  const router = useRouter();
  const ctx = usePartnerContext();

  return (
    <PartnerHomeView
      activeProfile={ctx.activeProfile}
      otherProfile={ctx.otherProfile}
      partnerConnected={ctx.partnerConnected}
      tasks={ctx.tasks}
      routines={ctx.routines}
      routineCompletions={ctx.routineCompletions}
      focusSessions={ctx.focusSessions}
      dsaActivity={ctx.dsaActivity}
      livePartnerSession={ctx.livePartnerSession}
      onToggleTask={ctx.togglePartnerTask}
      onToggleTaskShare={(id, nextShare) =>
        ctx.updatePartnerTask(id, { shareWithPartner: nextShare })
      }
      onDeleteTask={ctx.deletePartnerTask}
      onEditTask={ctx.openEditTaskSheet}
      onToggleRoutine={ctx.togglePartnerRoutineCompletion}
      onDeleteRoutine={ctx.deletePartnerRoutine}
      onEditRoutine={ctx.openEditRoutineSheet}
      onStartFocusTask={ctx.startFocusForTask}
      onStartFocusRoutine={ctx.startFocusForRoutine}
      onOpenRoutineDetail={ctx.openRoutineDetail}
      onCheer={(type, id) =>
        ctx.sendReaction({ targetType: type, targetId: id, emoji: "👏" }).then(() => {})
      }
      onOpenCreate={(kind) => ctx.openCreateSheet({ kind })}
      onOpenFocusPage={() => router.push("/p/focus")}
      onOpenSettings={() => router.push("/p/settings")}
    />
  );
}
