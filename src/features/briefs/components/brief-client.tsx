"use client";

import { PageHeader } from "@/components/shared/page-header";
import { useDailyBriefsLocal } from "@/lib/sync/read-hooks";
import { BriefView } from "@/features/briefs/components/brief-view";

export function BriefClient() {
  const { morning, midday, evening, cardOrder, enabledCards, middayEnabled, isLoaded } =
    useDailyBriefsLocal();

  return (
    <div>
      <PageHeader
        title="Daily Brief"
        subtitle="Personalized morning, midday, and evening brief"
        backHref="/today"
      />
      <BriefView
        initialMorning={morning}
        initialMidday={midday}
        initialEvening={evening}
        cardOrder={cardOrder}
        enabledCards={enabledCards}
        middayEnabled={middayEnabled}
        isLoaded={isLoaded}
      />
    </div>
  );
}
