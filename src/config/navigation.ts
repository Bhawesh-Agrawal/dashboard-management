/**
 * Unified navigation configuration.
 * All navigation components (bottom tabs, /more page, desktop sidebar, command palette)
 * must read from this file. Add a new page here before wiring it to any component.
 *
 * appearsIn values:
 *   - "tabs"    : bottom tab bar (mobile)
 *   - "more"    : /more page list
 *   - "sidebar" : desktop sidebar nav
 *   - "palette" : search/command palette
 *
 * hiddenWithReason: intentional non-menu pages that should NOT appear in any nav.
 */

import {
  Calendar,
  CheckSquare,
  CalendarDays,
  FileText,
  MoreHorizontal,
  GraduationCap,
  Repeat,
  Briefcase,
  Settings,
  MessageSquare,
  Search,
  Newspaper,
  GitBranch,
  Code2,
  Plane,
  FileText as BriefIcon,
  Timer,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type NavAppearance = "tabs" | "more" | "sidebar" | "palette";

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  group: "primary" | "study" | "tools" | "system";
  appearsIn: NavAppearance[];
}

export interface HiddenPage {
  href: string;
  reason: string;
}

/** All navigable pages. Order matters for display. */
export const NAV_ITEMS: NavItem[] = [
  // ── Primary (bottom tabs) ──────────────────────────────────────────
  {
    id: "today",
    label: "Today",
    href: "/today",
    icon: Calendar,
    group: "primary",
    appearsIn: ["tabs", "sidebar", "palette"],
  },
  {
    id: "tasks",
    label: "Tasks",
    href: "/tasks",
    icon: CheckSquare,
    group: "primary",
    appearsIn: ["tabs", "sidebar", "palette"],
  },
  {
    id: "calendar",
    label: "Calendar",
    href: "/calendar",
    icon: CalendarDays,
    group: "primary",
    appearsIn: ["tabs", "sidebar", "palette"],
  },
  {
    id: "notes",
    label: "Notes",
    href: "/notes",
    icon: FileText,
    group: "primary",
    appearsIn: ["tabs", "sidebar", "palette"],
  },
  {
    id: "more",
    label: "More",
    href: "/more",
    icon: MoreHorizontal,
    group: "primary",
    appearsIn: ["tabs"],
  },
  // ── Study ──────────────────────────────────────────────────────────
  {
    id: "brief",
    label: "Brief",
    href: "/brief",
    icon: BriefIcon,
    group: "study",
    appearsIn: ["more", "sidebar", "palette"],
  },
  {
    id: "semesters",
    label: "Semesters & Courses",
    href: "/semesters",
    icon: GraduationCap,
    group: "study",
    appearsIn: ["more", "sidebar", "palette"],
  },
  {
    id: "dsa",
    label: "DSA",
    href: "/dsa",
    icon: Code2,
    group: "study",
    appearsIn: ["more", "sidebar", "palette"],
  },
  {
    id: "focus",
    label: "Focus",
    href: "/focus",
    icon: Timer,
    group: "study",
    appearsIn: ["more", "sidebar", "palette"],
  },
  {
    id: "reviews",
    label: "Reviews",
    href: "/reviews",
    icon: Newspaper,
    group: "study",
    appearsIn: ["more", "sidebar", "palette"],
  },
  {
    id: "graph",
    label: "Graph",
    href: "/notes/graph",
    icon: GitBranch,
    group: "study",
    appearsIn: ["more", "sidebar", "palette"],
  },
  // ── Tools ──────────────────────────────────────────────────────────
  {
    id: "ask",
    label: "Ask",
    href: "/ask",
    icon: MessageSquare,
    group: "tools",
    appearsIn: ["more", "sidebar", "palette"],
  },
  {
    id: "trips",
    label: "Trips & Tickets",
    href: "/trips",
    icon: Plane,
    group: "tools",
    appearsIn: ["more", "sidebar", "palette"],
  },
  {
    id: "projects",
    label: "Projects",
    href: "/projects",
    icon: Briefcase,
    group: "tools",
    appearsIn: ["more", "sidebar", "palette"],
  },
  {
    id: "routines",
    label: "Routines",
    href: "/routines",
    icon: Repeat,
    group: "tools",
    appearsIn: ["more", "sidebar", "palette"],
  },
  {
    id: "partner",
    label: "Partner",
    href: "/partner",
    icon: Users,
    group: "tools",
    appearsIn: ["more", "sidebar", "palette"],
  },
  // ── System ─────────────────────────────────────────────────────────
  {
    id: "search",
    label: "Search",
    href: "/search",
    icon: Search,
    group: "system",
    appearsIn: ["more", "sidebar", "palette"],
  },
  {
    id: "settings",
    label: "Settings",
    href: "/settings",
    icon: Settings,
    group: "system",
    appearsIn: ["more", "sidebar", "palette"],
  },
];

/** Pages intentionally excluded from all nav menus. */
export const HIDDEN_PAGES: HiddenPage[] = [
  { href: "/trips/next", reason: "redirect/alias for /trips — not a standalone page" },
  { href: "/capture/share", reason: "Web Share Target entry point — no nav needed" },
  { href: "/notifications/digest", reason: "redirects to /brief — legacy URL" },
  { href: "/semesters/setup", reason: "wizard step — entered from /semesters or /today card" },
  { href: "/trips/new", reason: "wizard step — entered from /trips or /today card" },
];

/** Returns items that appear in the given surface, in display order. */
export function getNavItems(surface: NavAppearance): NavItem[] {
  return NAV_ITEMS.filter((item) => item.appearsIn.includes(surface));
}

/** Returns tab items (always the fixed 5). */
export function getTabItems(): NavItem[] {
  return NAV_ITEMS.filter((item) => item.appearsIn.includes("tabs"));
}
