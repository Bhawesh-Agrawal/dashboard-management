"use server";

import {
  generateWidgetToken,
  revokeWidgetToken,
  getActiveWidgetTokenInfo,
} from "./auth";
import { getCurrentUserId } from "@/lib/auth";
import { revalidatePath } from "next/cache";

export async function generateWidgetTokenAction(): Promise<{
  token: string | null;
  error?: string;
}> {
  try {
    const userId = await getCurrentUserId();
    const { token } = await generateWidgetToken(userId);
    revalidatePath("/settings");
    return { token };
  } catch (error) {
    return {
      token: null,
      error: error instanceof Error ? error.message : "Failed to generate token",
    };
  }
}

export async function revokeWidgetTokenAction(): Promise<{
  success: boolean;
}> {
  const userId = await getCurrentUserId();
  const result = await revokeWidgetToken(userId);
  revalidatePath("/settings");
  return result;
}

export async function getWidgetTokenStatus(): Promise<{
  exists: boolean;
  lastUsedAt: Date | null;
}> {
  const userId = await getCurrentUserId();
  return getActiveWidgetTokenInfo(userId);
}
