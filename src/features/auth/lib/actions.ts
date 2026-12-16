"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/features/auth/lib/supabase-server";
import { isSignupAllowed } from "@/features/auth/lib/signup-guard";
import { sanitizeReturnUrl } from "@/features/auth/lib/return-url";

export async function login(formData: FormData) {
  const supabase = await createClient();
  const returnUrl = sanitizeReturnUrl(formData.get("returnUrl") as string | null);

  const data = {
    email: formData.get("email") as string,
    password: formData.get("password") as string,
  };

  const { error } = await supabase.auth.signInWithPassword(data);

  if (error) {
    const returnParam =
      returnUrl !== "/today" ? `&returnUrl=${encodeURIComponent(returnUrl)}` : "";
    redirect("/login?error=" + encodeURIComponent(error.message) + returnParam);
  }

  redirect(returnUrl);
}

export async function signup(formData: FormData) {
  if (!isSignupAllowed()) {
    redirect("/signup?error=" + encodeURIComponent("Registration is closed."));
    return;
  }

  const supabase = await createClient();

  const rawAppMode = formData.get("appMode");
  const preferredAppMode = rawAppMode === "partner_lite" ? "partner_lite" : "full";
  const displayName = (formData.get("displayName") as string | null)?.trim() || undefined;

  const data = {
    email: formData.get("email") as string,
    password: formData.get("password") as string,
    ...(rawAppMode || displayName
      ? {
          options: {
            data: {
              preferred_app_mode: preferredAppMode,
              ...(displayName ? { display_name: displayName } : {}),
            },
          },
        }
      : {}),
  };

  const { data: signedUp, error } = await supabase.auth.signUp(data);

  if (error) {
    redirect("/signup?error=" + encodeURIComponent(error.message));
  }

  if (signedUp?.user?.id && signedUp.session) {
    // Auto-confirmed session: initialize profile immediately with chosen mode
    const { prisma } = await import("@/lib/prisma");
    await prisma.personProfile
      .upsert({
        where: {
          ownerUserId_slot: { ownerUserId: signedUp.user.id, slot: "primary" },
        },
        create: {
          ownerUserId: signedUp.user.id,
          slot: "primary",
          appMode: preferredAppMode,
          displayName: displayName || "Me",
          identityColor: preferredAppMode === "partner_lite" ? "#F06A4E" : "#2563EB",
          accentColor: preferredAppMode === "partner_lite" ? "#F06A4E" : "#18181B",
        },
        update: {
          appMode: preferredAppMode,
          ...(displayName ? { displayName } : {}),
        },
      })
      .catch(() => {});
    redirect(preferredAppMode === "partner_lite" ? "/p" : "/today");
  }

  redirect("/login?message=" + encodeURIComponent("Check your email for a confirmation link."));
}

export async function logout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
