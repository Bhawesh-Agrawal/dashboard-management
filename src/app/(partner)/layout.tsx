import { getActiveActor } from "@/features/partner/lib/actor";
import { getPartnerBundle } from "@/features/partner/lib/queries";
import { PartnerAppShell } from "@/features/partner/components/partner-app-shell";

export const dynamic = "force-dynamic";

export default async function PartnerRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const actor = await getActiveActor();
  const bundle = await getPartnerBundle(actor);

  return <PartnerAppShell initialBundle={bundle}>{children}</PartnerAppShell>;
}
