"use client";

import { ThemeProvider } from "next-themes";
import { SyncProvider, useSync } from "@/lib/sync/provider";

function SeedLoadingGate({ children }: { children: React.ReactNode }) {
  const { isSeeding } = useSync();

  return (
    <>
      {isSeeding && (
        <div
          aria-live="polite"
          className="fixed top-2 right-3 z-50 pointer-events-none rounded-full border border-border bg-card/95 px-3 py-1 text-xs text-muted-foreground shadow-sm"
        >
          Syncing your data...
        </div>
      )}
      {children}
    </>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
      <SyncProvider>
        <SeedLoadingGate>{children}</SeedLoadingGate>
      </SyncProvider>
    </ThemeProvider>
  );
}
