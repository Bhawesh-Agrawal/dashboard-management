import { getActiveActor } from "@/features/partner/lib/actor";
import { getPartnerBundle } from "@/features/partner/lib/queries";
import { PartnerHubClient } from "@/features/partner/components/partner-hub-client";

export const dynamic = "force-dynamic";

export default async function PartnerHubPage() {
  const actor = await getActiveActor();
  const bundle = await getPartnerBundle(actor);

  return <PartnerHubClient initialBundle={bundle} />;
}
