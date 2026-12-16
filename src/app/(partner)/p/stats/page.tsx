"use client";

import { useRouter } from "next/navigation";
import { usePartnerContext } from "@/features/partner/components/partner-app-shell";
import { PartnerStatsView } from "@/features/partner/components/partner-stats-view";

export default function PartnerStatsPage() {
  const router = useRouter();
  const ctx = usePartnerContext();

  return (
    <PartnerStatsView
      activeProfile={ctx.activeProfile}
      otherProfile={ctx.otherProfile}
      partnerConnected={ctx.partnerConnected}
      tasks={ctx.tasks}
      routines={ctx.routines}
      routineCompletions={ctx.routineCompletions}
      focusSessions={ctx.focusSessions}
      dsaActivity={ctx.dsaActivity}
      onOpenSettings={() => router.push("/p/settings")}
      onCheer={(type, id) =>
        ctx.sendReaction({ targetType: type, targetId: id, emoji: "👏" }).then(() => {})
      }
    />
  );
}
