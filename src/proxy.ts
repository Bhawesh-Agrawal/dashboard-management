import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { buildLoginRedirectUrl } from "@/features/auth/lib/return-url";
import {
  extractSupabaseAccessToken,
  verifySupabaseJwtLocally,
  cacheVerifiedToken,
} from "@/lib/auth-jwt";
import { signProxyUserId } from "@/lib/proxy-sig";

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const { pathname } = request.nextUrl;

  // Bypasses / exclusions: exact /api/health, /api/notifications/trigger, /api/cron/, /api/widget/, static PWA assets
  if (
    pathname === "/api/health" ||
    pathname.startsWith("/api/cron/") ||
    pathname === "/api/notifications/trigger" ||
    pathname.startsWith("/api/widget/") ||
    pathname === "/sw.js" ||
    pathname.startsWith("/manifest") ||
    pathname.startsWith("/icons") ||
    pathname === "/offline.html" ||
    pathname === "/offline" ||
    pathname.startsWith("/pdfcraft/")
  ) {
    return supabaseResponse;
  }

  // Strip any client-supplied x-user-id and x-proxy-sig headers for spoofing protection
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete("x-user-id");
  requestHeaders.delete("x-proxy-sig");

  // 1. Try local JWT verification first (avoids Supabase Auth network round-trip)
  const accessToken = extractSupabaseAccessToken(request.cookies.getAll());
  const localJwt = await verifySupabaseJwtLocally(accessToken);
  let user: { id: string } | null = localJwt ? { id: localJwt.userId } : null;

  // 2. Fallback to Supabase Auth (handles token refresh or missing local verification config)
  if (!user) {
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet, headers) {
            cookiesToSet.forEach(({ name, value }) =>
              request.cookies.set(name, value)
            );
            supabaseResponse = NextResponse.next({
              request: {
                headers: requestHeaders,
              },
            });
            cookiesToSet.forEach(({ name, value, options }) =>
              supabaseResponse.cookies.set(name, value, options)
            );
            Object.entries(headers).forEach(([key, value]) =>
              supabaseResponse.headers.set(key, value)
            );
          },
        },
      }
    );

    const {
      data: { user: fetchedUser },
    } = await supabase.auth.getUser();
    if (fetchedUser?.id) {
      user = { id: fetchedUser.id };
      if (accessToken) {
        await cacheVerifiedToken(accessToken, fetchedUser.id);
      }
    }
  }

  // Allow access to auth routes & invite join routes
  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/auth") ||
    pathname.startsWith("/partner/join") ||
    pathname === "/api/partner/join-signup"
  ) {
    // If already logged in, redirect away from login/signup to app
    if (user && (pathname === "/login" || pathname === "/signup")) {
      const url = request.nextUrl.clone();
      url.pathname = "/today";
      return NextResponse.redirect(url);
    }
    return supabaseResponse;
  }

  // Handle unauthenticated requests
  if (!user) {
    // API endpoints return 401 JSON instead of redirecting
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.redirect(buildLoginRedirectUrl(request.nextUrl));
  }

  // Propagate verified user ID + HMAC signature downstream so Server Actions and Route Handlers
  // avoid a redundant second round-trip to Supabase Auth while preventing header spoofing.
  requestHeaders.set("x-user-id", user.id);
  const proxySecret = process.env.PROXY_SIGNING_SECRET;
  if (proxySecret) {
    const sig = await signProxyUserId(user.id, proxySecret);
    requestHeaders.set("x-proxy-sig", sig);
  }

  const finalResponse = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  // Preserve any cookies set by Supabase SSR
  supabaseResponse.cookies.getAll().forEach((cookie) => {
    finalResponse.cookies.set(cookie.name, cookie.value, cookie);
  });

  return finalResponse;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - static media (.svg, .png, .jpg, .jpeg, .gif, .webp, .ico)
     * - sw.js (service worker)
     * - manifest.json / manifest.webmanifest
     * - icons/*
     * - offline.html / offline
     * - pdfjs/* (PDF.js workers, cmaps, standard fonts)
     * - pdfcraft/* (PdfCraft WASM static assets & proxy)
     * - /api/health
     * - /api/cron/*
     * - /api/notifications/trigger
     * - /api/widget/*
     */
    "/((?!_next/static|_next/image|favicon\\.ico|sw\\.js|manifest|icons|offline|pdfjs/|pdfcraft/|api/health$|api/cron/|api/notifications/trigger$|api/widget/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
