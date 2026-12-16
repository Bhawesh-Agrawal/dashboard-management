"use client";

import { cn } from "@/lib/utils";

export type SketchSceneKey =
  | "reading"
  | "meditation"
  | "sleep"
  | "exercise"
  | "hydration"
  | "writing"
  | "focus"
  | "routine";

export interface SketchOption {
  key: SketchSceneKey;
  label: string;
  storedValue: string;
}

export const SKETCH_OPTIONS: SketchOption[] = [
  { key: "reading", label: "Read", storedValue: "sketch:reading" },
  { key: "meditation", label: "Yoga", storedValue: "sketch:meditation" },
  { key: "sleep", label: "Sleep", storedValue: "sketch:sleep" },
  { key: "exercise", label: "Move", storedValue: "sketch:exercise" },
  { key: "hydration", label: "Hydrate", storedValue: "sketch:hydration" },
  { key: "writing", label: "Write", storedValue: "sketch:writing" },
  { key: "focus", label: "Focus", storedValue: "sketch:focus" },
  { key: "routine", label: "Daily", storedValue: "sketch:routine" },
];

const KEYWORD_MATCHERS: Array<{ key: SketchSceneKey; pattern: RegExp }> = [
  { key: "sleep", pattern: /\b(sleep|bed|nap|rest|night|wake)\b/i },
  { key: "meditation", pattern: /\b(meditat|yoga|breathe|breath|calm|mindful|stretch)\b/i },
  { key: "reading", pattern: /\b(read|book|study|learn|article|chapter|pages)\b/i },
  { key: "exercise", pattern: /\b(walk|run|jog|gym|workout|exercise|cardio|pushup|pilates|swim)\b/i },
  { key: "hydration", pattern: /\b(water|hydrat|drink|tea|coffee|glass|glasses|vitamins)\b/i },
  { key: "writing", pattern: /\b(write|journal|diary|plan|notes|review|reflect)\b/i },
  { key: "focus", pattern: /\b(code|build|design|work|project|presentation|deep|focus|report)\b/i },
];

/**
 * Resolves a sketch scene key from an explicit `sketch:*` icon value or by
 * matching keywords in the task/routine/habit title.
 */
export function resolveSketchKey(
  title: string,
  icon?: string | null
): SketchSceneKey {
  if (icon && icon.startsWith("sketch:")) {
    const k = icon.slice("sketch:".length) as SketchSceneKey;
    if (SKETCH_OPTIONS.some((o) => o.key === k)) return k;
  }

  for (const matcher of KEYWORD_MATCHERS) {
    if (matcher.pattern.test(title)) {
      return matcher.key;
    }
  }
  return "routine";
}

/**
 * Hand-drawn dual-tone espresso ink & warm cream SVG character sketches
 * styled after Open Doodles / editorial wellness illustrations.
 */
export function SketchCharacter({
  scene,
  className,
}: {
  scene: SketchSceneKey;
  className?: string;
}) {
  const ink = "var(--espresso-ink, #3D2A1F)";
  const shade = "var(--espresso-latte, #D8CEC0)";
  const cream = "var(--espresso-cream, #FAF8F4)";

  switch (scene) {
    case "reading":
      return (
        <svg viewBox="0 0 96 96" fill="none" className={cn("shrink-0", className)} aria-hidden="true">
          {/* Cross-legged reader holding open book */}
          <path d="M22 76c6-7 16-9 26-9s20 2 26 9" stroke={ink} strokeWidth="2.4" strokeLinecap="round" fill={shade} />
          <path d="M35 50c0-8 6-14 13-14s13 6 13 14" fill={cream} stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
          {/* Messy ink hair + head */}
          <circle cx="48" cy="27" r="10" fill={cream} stroke={ink} strokeWidth="2.4" />
          <path d="M37 25c1-8 7-12 13-11 5 1 9 5 9 11-4-3-8-4-12-3-4 1-7 2-10 3Z" fill={ink} />
          <circle cx="45" cy="27.5" r="1.1" fill={ink} />
          <circle cx="51" cy="27.5" r="1.1" fill={ink} />
          <path d="M46.5 31c1.2 1 2.2 1 3.2 0" stroke={ink} strokeWidth="1.6" strokeLinecap="round" />
          {/* Open book */}
          <path d="M28 48l20 5 20-5v22l-20 5-20-5V48Z" fill={cream} stroke={ink} strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M48 53v22" stroke={ink} strokeWidth="2" />
          <path d="M33 55l10 2.5M33 61l10 2.5M53 57.5L63 55M53 63.5L63 61" stroke={ink} strokeWidth="1.6" strokeLinecap="round" />
          {/* Sparkles */}
          <path d="M74 24l1.5 3.5L79 29l-3.5 1.5L74 34l-1.5-3.5L69 29l3.5-1.5Z" fill={ink} />
          <circle cx="23" cy="30" r="1.8" fill={ink} />
        </svg>
      );

    case "meditation":
      return (
        <svg viewBox="0 0 96 96" fill="none" className={cn("shrink-0", className)} aria-hidden="true">
          {/* Calm radiating rays */}
          <path d="M48 8v5M32 14l3 4M64 14l-3 4M22 28l5 2M74 28l-5 2" stroke={ink} strokeWidth="2" strokeLinecap="round" />
          {/* Lotus legs */}
          <path d="M24 72c6-6 14-8 24-8s18 2 24 8c-4 5-13 7-24 7s-20-2-24-7Z" fill={ink} />
          {/* Torso & hands on knees */}
          <path d="M35 64l3-19c1-4 4-6 10-6s9 2 10 6l3 19" fill={cream} stroke={ink} strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M37 47l-11 16 7 3M59 47l11 16-7 3" stroke={ink} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
          {/* Head & bun */}
          <circle cx="48" cy="28" r="9.5" fill={cream} stroke={ink} strokeWidth="2.4" />
          <circle cx="48" cy="17.5" r="4.5" fill={ink} />
          <path d="M38.5 26c2-5 17-5 19 0" fill={ink} />
          <path d="M44 28.5c1 .9 2 .9 3 0M50 28.5c1 .9 2 .9 3 0" stroke={ink} strokeWidth="1.6" strokeLinecap="round" />
          <path d="M46.5 32.5c1 .8 2 .8 3 0" stroke={ink} strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case "sleep":
      return (
        <svg viewBox="0 0 96 96" fill="none" className={cn("shrink-0", className)} aria-hidden="true">
          {/* Cozy bed frame & blanket */}
          <path d="M16 70V48M80 70V54M16 64h64" stroke={ink} strokeWidth="2.6" strokeLinecap="round" />
          <rect x="20" y="49" width="16" height="10" rx="5" fill={cream} stroke={ink} strokeWidth="2.2" />
          <path d="M33 49h37c5 0 9 4 9 9v6H33V49Z" fill={shade} stroke={ink} strokeWidth="2.3" strokeLinejoin="round" />
          {/* Sleeping head */}
          <circle cx="28" cy="49" r="7.5" fill={cream} stroke={ink} strokeWidth="2.2" />
          <path d="M22 46c3-4 9-4 12 0" fill={ink} />
          <path d="M25.5 50.5c1 .8 2 .8 3 0" stroke={ink} strokeWidth="1.5" strokeLinecap="round" />
          {/* Floating Zzz */}
          <path d="M48 30h8l-8 8h8M61 21h6l-6 6h6" stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case "exercise":
      return (
        <svg viewBox="0 0 96 96" fill="none" className={cn("shrink-0", className)} aria-hidden="true">
          {/* Striding / brisk walking character */}
          <circle cx="51" cy="21" r="8.5" fill={cream} stroke={ink} strokeWidth="2.4" />
          <path d="M43 18c2-5 12-6 15 0-3-1-8-1-15 0Z" fill={ink} />
          <path d="M48 30l-4 22 14 2 2-21-12-3Z" fill={cream} stroke={ink} strokeWidth="2.4" strokeLinejoin="round" />
          {/* Arms swinging */}
          <path d="M45 35l-12 10 5 4M57 35l10 10-4 5" stroke={ink} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          {/* Striding legs */}
          <path d="M46 52l-10 21-6 1M54 53l10 19 6-1" stroke={ink} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          {/* Motion lines */}
          <path d="M18 46h9M15 56h10" stroke={ink} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case "hydration":
      return (
        <svg viewBox="0 0 96 96" fill="none" className={cn("shrink-0", className)} aria-hidden="true">
          {/* Character holding warm mug / glass of water */}
          <circle cx="44" cy="26" r="9.5" fill={cream} stroke={ink} strokeWidth="2.4" />
          <path d="M35 23c2-6 14-7 18 0-5-2-11-2-18 0Z" fill={ink} />
          <circle cx="42" cy="27" r="1.1" fill={ink} />
          <circle cx="48" cy="27" r="1.1" fill={ink} />
          <path d="M33 69c0-18 5-28 11-28s11 10 11 28" fill={shade} stroke={ink} strokeWidth="2.4" strokeLinejoin="round" />
          {/* Glass / cup */}
          <path d="M59 42h15l-2 21H61l-2-21Z" fill={cream} stroke={ink} strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M60.5 52c3-2 9 2 12 0" stroke={ink} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M51 48l9 3" stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M66 26c0 4-3.5 6.5-3.5 9a3.5 3.5 0 0 0 7 0c0-2.5-3.5-5-3.5-9Z" fill={shade} stroke={ink} strokeWidth="1.8" />
        </svg>
      );

    case "writing":
      return (
        <svg viewBox="0 0 96 96" fill="none" className={cn("shrink-0", className)} aria-hidden="true">
          {/* Sketch notebook & pencil character */}
          <rect x="24" y="24" width="38" height="48" rx="7" fill={cream} stroke={ink} strokeWidth="2.4" />
          <path d="M33 37h20M33 46h20M33 55h12" stroke={ink} strokeWidth="2.2" strokeLinecap="round" />
          {/* Friendly pencil */}
          <path d="M56 64l18-24 6 4-18 24-8 2 2-6Z" fill={shade} stroke={ink} strokeWidth="2.3" strokeLinejoin="round" />
          <path d="M70 46l6 4" stroke={ink} strokeWidth="2" />
          <circle cx="40" cy="18" r="2" fill={ink} />
        </svg>
      );

    case "focus":
      return (
        <svg viewBox="0 0 96 96" fill="none" className={cn("shrink-0", className)} aria-hidden="true">
          {/* Character focused at desk / laptop */}
          <circle cx="48" cy="24" r="9" fill={cream} stroke={ink} strokeWidth="2.4" />
          <path d="M39 21c2-6 15-6 18 0-4-2-12-2-18 0Z" fill={ink} />
          <path d="M36 47c0-7 5-11 12-11s12 4 12 11" fill={shade} stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
          {/* Laptop */}
          <rect x="27" y="47" width="42" height="24" rx="4" fill={cream} stroke={ink} strokeWidth="2.4" />
          <path d="M20 71h56" stroke={ink} strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="48" cy="59" r="3" fill={ink} />
          {/* Focus rays */}
          <path d="M24 22l4 3M72 22l-4 3" stroke={ink} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );

    case "routine":
    default:
      return (
        <svg viewBox="0 0 96 96" fill="none" className={cn("shrink-0", className)} aria-hidden="true">
          {/* Calm joyful sunrise / daily checklist buddy */}
          <circle cx="48" cy="36" r="11" fill={cream} stroke={ink} strokeWidth="2.4" />
          <path d="M37 33c2-7 19-7 22 0-5-2-16-2-22 0Z" fill={ink} />
          <circle cx="44" cy="37" r="1.2" fill={ink} />
          <circle cx="52" cy="37" r="1.2" fill={ink} />
          <path d="M45 41c1.8 1.5 4.2 1.5 6 0" stroke={ink} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M31 71c2-12 8-19 17-19s15 7 17 19" fill={shade} stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
          {/* Waving arm & sparkle */}
          <path d="M62 56l11-11" stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M74 26l1.5 3.5L79 31l-3.5 1.5L74 36l-1.5-3.5L69 31l3.5-1.5Z" fill={ink} />
        </svg>
      );
  }
}
