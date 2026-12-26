export const DEFAULT_PDFCRAFT_UPSTREAM_URL = "https://pdfcraft.bhaweshagrawal.com.np";

const FORWARDED_RESPONSE_HEADERS = [
  "content-type",
  "content-encoding",
  "cache-control",
  "etag",
  "last-modified",
  "vary",
  "cross-origin-opener-policy",
] as const;

const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "accept-encoding",
  "if-none-match",
  "if-modified-since",
] as const;

/**
 * Resolves the configured upstream pdfcraft-web origin safely.
 */
export function getPdfCraftUpstreamBase(rawUrl?: string): URL {
  const candidate = (rawUrl || "").trim() || DEFAULT_PDFCRAFT_UPSTREAM_URL;
  const parsed = new URL(candidate);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("PDFCRAFT_UPSTREAM_URL must use http or https");
  }
  return parsed;
}

/**
 * Validates and builds the upstream target URL for a `/pdfcraft/[...path]` request.
 * Returns null if the path attempts traversal, smuggling, or escapes the upstream origin.
 */
export function buildUpstreamAssetUrl(
  segments: string[],
  rawUpstream?: string
): URL | null {
  if (!Array.isArray(segments) || segments.length === 0) {
    return null;
  }

  const safeSegments: string[] = [];
  for (const raw of segments) {
    if (!raw || raw.includes("\0") || raw.includes("\\") || raw.includes("..")) {
      return null;
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (
      !decoded ||
      decoded === "." ||
      decoded === ".." ||
      decoded.includes("/") ||
      decoded.includes("\\") ||
      decoded.includes("\0")
    ) {
      return null;
    }
    safeSegments.push(encodeURIComponent(decoded));
  }

  const base = getPdfCraftUpstreamBase(rawUpstream);
  const basePath = base.pathname.replace(/\/+$/, "");
  const target = new URL(`${base.origin}${basePath}/${safeSegments.join("/")}`);

  if (target.origin !== base.origin) {
    return null;
  }
  if (basePath && !target.pathname.startsWith(`${basePath}/`)) {
    return null;
  }

  return target;
}

/**
 * Picks safe request headers to forward to the upstream static server.
 */
export function pickRequestHeaders(incoming: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = incoming.get(name);
    if (value) {
      out[name] = value;
    }
  }
  return out;
}

/**
 * Picks safe response headers from upstream.
 * Intentionally omits `content-length` so Cloud Run streams via chunked encoding
 * (avoiding the 32 MiB HTTP/1 non-streaming response limit on large `.wasm` files).
 */
export function pickResponseHeaders(
  upstreamHeaders: Record<string, string | string[] | undefined>
): Headers {
  const headers = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstreamHeaders[name];
    if (typeof value === "string" && value.length > 0) {
      headers.set(name, value);
    } else if (Array.isArray(value) && value.length > 0) {
      headers.set(name, value.join(", "));
    }
  }

  // Ensure iframe compatibility and opener isolation
  if (!headers.has("cross-origin-opener-policy")) {
    headers.set("cross-origin-opener-policy", "same-origin");
  }
  headers.delete("x-frame-options");
  headers.delete("content-length");

  return headers;
}
