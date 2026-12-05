"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { useIsFullscreenFlowActive } from "@/lib/ui/fullscreen-flow";
import { getTabItems } from "@/config/navigation";

const tabs = getTabItems();

export function MobileTabs() {
  const pathname = usePathname();
  const hideNav = useIsFullscreenFlowActive();

  if (hideNav) return null;

  const matchedPrimaryIndex = tabs
    .slice(0, 4)
    .findIndex((t) => pathname === t.href || pathname.startsWith(t.href + "/"));

  const activeIndex =
    matchedPrimaryIndex !== -1
      ? matchedPrimaryIndex
      : pathname === "/more" || pathname !== "/"
        ? 4
        : -1;

  return (
    <div
      className="lg:hidden fixed inset-x-0 bottom-0 z-50 pointer-events-none flex justify-center px-3 sm:px-6"
      style={{
        paddingBottom: "max(0.75rem, env(safe-area-inset-bottom, 0.75rem))",
      }}
    >
      <nav
        aria-label="Mobile navigation"
        className="pointer-events-auto relative w-full max-w-md rounded-full p-1.5 liquid-glass-dock"
      >
        <div className="relative z-10 grid grid-cols-5 items-center">
          {activeIndex !== -1 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-1/5 rounded-full liquid-glass-pill transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ transform: `translateX(${activeIndex * 100}%)` }}
            />
          )}
          {tabs.map((tab, index) => {
            const isActive = index === activeIndex;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative z-10 flex flex-col items-center justify-center gap-0.5 h-12 rounded-full px-1 text-[0.625rem] leading-none transition-all duration-200 active:scale-95 touch-manipulation select-none",
                  isActive
                    ? "text-foreground font-semibold"
                    : "text-foreground/75 hover:text-foreground font-medium"
                )}
              >
                <tab.icon
                  className={cn(
                    "h-[19px] w-[19px] shrink-0 transition-transform duration-200",
                    isActive && "scale-105"
                  )}
                  strokeWidth={isActive ? 2.2 : 1.75}
                />
                <span className="truncate max-w-full">{tab.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
