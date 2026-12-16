import { NextRequest, NextResponse } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/features/auth/lib/supabase-server";
import { sanitizeReturnUrl } from "@/features/auth/lib/return-url";
import { ensureProfilesForOwner } from "@/features/partner/lib/actor";
import { getPublicOriginFromHeaders } from "@/lib/public-origin";

export async function GET(request: NextRequest) {
  const origin = getPublicOriginFromHeaders(
    request.headers,
    request.nextUrl.origin
  );
  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const nextRaw = searchParams.get("next");
  const authError =
    searchParams.get("error_description") || searchParams.get("error");

  if (authError) {
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(authError)}`, origin)
    );
  }

  const supabase = await createClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      return NextResponse.redirect(
        new URL(`/login?error=${encodeURIComponent(error.message)}`, origin)
      );
    }
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    if (error) {
      return NextResponse.redirect(
        new URL(`/login?error=${encodeURIComponent(error.message)}`, origin)
      );
    }
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.id) {
    return NextResponse.redirect(new URL("/login", origin));
  }

  try {
    await ensureProfilesForOwner(user.id);
  } catch (err) {
    console.error("[Auth Callback] ensureProfilesForOwner warning:", err);
  }

  const defaultPath =
    user.user_metadata?.preferred_app_mode === "partner_lite" ? "/p" : "/today";
  const destination = nextRaw ? sanitizeReturnUrl(nextRaw) : defaultPath;

  return NextResponse.redirect(new URL(destination, origin));
}

