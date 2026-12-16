export interface AvatarStyleOption {
  id: string;
  label: string;
}

export const DICEBEAR_STYLES: AvatarStyleOption[] = [
  { id: "open-peeps", label: "Open Peeps" },
  { id: "notionists", label: "Notionists" },
  { id: "lorelei", label: "Lorelei" },
  { id: "adventurer", label: "Adventurer" },
  { id: "avataaars", label: "Avataaars" },
  { id: "thumbs", label: "Thumbs" },
];

export const DEFAULT_AVATAR_SEEDS = [
  "aurora",
  "kai",
  "milo",
  "luna",
  "nova",
  "river",
  "sage",
  "rio",
];

/**
 * Builds an open-source DiceBear v9 SVG avatar URL.
 */
export function buildDiceBearAvatarUrl(
  seed: string,
  style: string = "open-peeps"
): string {
  const safeSeed = encodeURIComponent(seed.trim() || "partner");
  const safeStyle = encodeURIComponent(style);
  return `https://api.dicebear.com/9.x/${safeStyle}/svg?seed=${safeSeed}&radius=50&backgroundColor=efeae1,e5ddd0,f2ece2,d8cec0`;
}

/**
 * Returns the explicit avatarUrl if set, or a deterministic DiceBear Open Peeps avatar URL
 * seeded by the user's name/slot so every profile has a hand-drawn ink avatar out of the box.
 */
export function resolveAvatarUrl(
  avatarUrl: string | null | undefined,
  fallbackSeed: string
): string {
  if (avatarUrl && avatarUrl.trim().length > 0) {
    return avatarUrl;
  }
  return buildDiceBearAvatarUrl(fallbackSeed, "open-peeps");
}
