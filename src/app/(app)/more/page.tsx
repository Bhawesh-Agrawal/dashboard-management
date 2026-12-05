import { logout } from "@/features/auth/lib/actions";
import { LogOut } from "lucide-react";
import Link from "next/link";
import { getNavItems } from "@/config/navigation";
import { SyncStatusIndicator } from "@/components/layout/sync-status-indicator";

export const revalidate = 0;

// Group items by group, in display order
const moreItems = getNavItems("more");

const groups: Array<{ label: string; key: string }> = [
  { label: "Study", key: "study" },
  { label: "Tools", key: "tools" },
  { label: "System", key: "system" },
];

export default function MorePage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="page-heading">More</h1>
        <SyncStatusIndicator />
      </div>

      {groups.map((group) => {
        const items = moreItems.filter((item) => item.group === group.key);
        if (items.length === 0) return null;
        return (
          <section key={group.key} className="space-y-2">
            <h2 className="section-label">{group.label}</h2>
            <div className="divide-y divide-border rounded-xl border border-border bg-card overflow-hidden">
              {items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  className="flex items-center gap-3 px-4 py-3 min-h-[44px] hover:bg-accent/50 transition-colors"
                >
                  <item.icon className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span className="flex-1 text-sm font-medium text-foreground">
                    {item.label}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        );
      })}

      <section className="space-y-2">
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <form action={logout}>
            <button
              type="submit"
              className="flex items-center gap-3 px-4 py-3 min-h-[44px] w-full text-left hover:bg-accent/50 transition-colors"
            >
              <LogOut className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="flex-1 text-sm font-medium text-destructive">
                Sign Out
              </span>
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
