"use server";

import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { getCurrentUserId } from "@/lib/auth";
import { getUserPrefs, invalidateUserPrefs } from "@/lib/user-prefs";

export type DashboardLayout = {
  widgetOrder: string[];
  hiddenWidgets: string[];
  accentColor: string | null;
  themeMode: string;
};

export async function getDashboardLayout(): Promise<DashboardLayout> {
  const prefs = await getUserPrefs();
  return prefs.dashboardLayout;
}

export async function saveDashboardLayout(
  widgetOrder: string[],
  hiddenWidgets: string[]
) {
  const userId = await getCurrentUserId();
  await prisma.userDashboardPreference.upsert({
    where: { userId },
    create: {
      userId,
      widgetOrder,
      hiddenWidgets,
    },
    update: {
      widgetOrder,
      hiddenWidgets,
    },
  });
  invalidateUserPrefs(userId);
  revalidatePath("/today");
}

export async function saveThemePreference(
  accentColor: string | null,
  themeMode: string
) {
  const userId = await getCurrentUserId();
  await prisma.userDashboardPreference.upsert({
    where: { userId },
    create: {
      userId,
      accentColor,
      themeMode,
    },
    update: {
      accentColor,
      themeMode,
    },
  });
  const cookieStore = await cookies();
  if (accentColor) {
    cookieStore.set("accent_color", accentColor, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
  } else {
    cookieStore.delete("accent_color");
  }
  cookieStore.set("theme_mode", themeMode, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  });
  revalidatePath("/settings");
  invalidateUserPrefs(userId);
  revalidatePath("/today");
}
