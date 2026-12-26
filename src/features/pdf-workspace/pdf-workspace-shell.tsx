"use client";

import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";
import {
  PdfWorkspaceProvider,
  usePdfWorkspace,
} from "./pdf-workspace-provider";
import { PdfWorkspaceTabBar } from "./pdf-workspace-tab-bar";

const PdfCraftHost = dynamic(
  () => import("./pdfcraft-host").then((m) => m.PdfCraftHost),
  { ssr: false }
);

const BuiltinPdfHost = dynamic(
  () => import("./builtin-pdf-host").then((m) => m.BuiltinPdfHost),
  { ssr: false }
);

function PdfWorkspaceHost() {
  const { tabs, activeTabId, isDesktopWorkspace, engine, pdfCraftAvailable } =
    usePdfWorkspace();

  if (!isDesktopWorkspace || tabs.length === 0) {
    return null;
  }

  const isPdfActive = activeTabId !== null;
  const shouldMountPdfCraft = engine === "pdfcraft" && pdfCraftAvailable === true;

  return (
    <div className={cn("hidden lg:block w-full", !isPdfActive && "lg:hidden")}>
      {shouldMountPdfCraft ? (
        <PdfCraftHost visible={isPdfActive} />
      ) : (
        <BuiltinPdfHost visible={isPdfActive} />
      )}
    </div>
  );
}

function PdfWorkspaceMain({ children }: { children: React.ReactNode }) {
  const { activeTabId, isDesktopWorkspace } = usePdfWorkspace();
  const isPdfActive = isDesktopWorkspace && activeTabId !== null;

  return (
    <>
      <PdfWorkspaceTabBar />
      <div className={cn(isPdfActive && "lg:hidden")}>{children}</div>
      <PdfWorkspaceHost />
    </>
  );
}

export function PdfWorkspaceRoot({
  children,
}: {
  children: React.ReactNode;
}) {
  return <PdfWorkspaceProvider>{children}</PdfWorkspaceProvider>;
}

export { PdfWorkspaceMain };
