"use client";

import { usePartnerContext } from "@/features/partner/components/partner-app-shell";
import { PartnerSettingsView } from "@/features/partner/components/partner-settings-view";

export default function PartnerSettingsPage() {
  const ctx = usePartnerContext();

  return (
    <PartnerSettingsView
      activeProfile={ctx.activeProfile}
      otherProfile={ctx.otherProfile}
      partnerConnected={ctx.partnerConnected}
      initialInviteCode={ctx.inviteCode}
      onUpdateProfile={ctx.updateProfileSettings}
    />
  );
}
