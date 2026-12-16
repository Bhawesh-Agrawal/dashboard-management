"use client";

import { usePartnerContext } from "@/features/partner/components/partner-app-shell";
import { PartnerCalendarView } from "@/features/partner/components/partner-calendar-view";

export default function PartnerCalendarPage() {
  const ctx = usePartnerContext();

  return (
    <PartnerCalendarView
      activeProfile={ctx.activeProfile}
      otherProfile={ctx.otherProfile}
      tasks={ctx.tasks}
      routines={ctx.routines}
      routineCompletions={ctx.routineCompletions}
      onToggleTask={ctx.togglePartnerTask}
      onDeleteTask={ctx.deletePartnerTask}
      onEditTask={ctx.openEditTaskSheet}
      onToggleRoutine={ctx.togglePartnerRoutineCompletion}
      onEditRoutine={ctx.openEditRoutineSheet}
      onStartFocusTask={ctx.startFocusForTask}
      onCheer={(type, id) =>
        ctx.sendReaction({ targetType: type, targetId: id, emoji: "👏" }).then(() => {})
      }
      onOpenCreateAtSlot={(dateStr, hourStr) =>
        ctx.openCreateSheet({ kind: "todo", dateStr, hourStr })
      }
    />
  );
}
