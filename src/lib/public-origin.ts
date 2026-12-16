/**
 * Resolves the public origin (scheme + host) for auth redirects and email links
 * behind reverse proxies such as Cloud Run where request.url binds to 0.0.0.0.
 */
export function getPublicOriginFromHeaders(
  headersList: Headers,
  fallbackOrigin?: string
): string {
  const forwardedHost = headersList
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host =
    forwardedHost || headersList.get("host")?.split(",")[0]?.trim();

  if (host && !host.startsWith("0.0.0.0")) {
    const forwardedProto = headersList
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim();
    const isLocal =
      host.startsWith("localhost") || host.startsWith("127.0.0.1");
    const proto = forwardedProto || (isLocal ? "http" : "https");
    return `${proto}://${host}`;
  }

  const originHeader = headersList.get("origin")?.trim();
  if (originHeader && !originHeader.includes("0.0.0.0")) {
    return originHeader.replace(/\/+$/, "");
  }

  const envUrl = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  if (envUrl) {
    try {
      return new URL(envUrl).origin;
    } catch {
      // Ignore malformed env var
    }
  }

  return fallbackOrigin || "http://localhost:3000";
}

