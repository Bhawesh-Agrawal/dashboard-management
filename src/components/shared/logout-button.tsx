"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { logout } from "@/features/auth/lib/actions";
import { resetLocalSyncState } from "@/lib/sync/db";
import { cn } from "@/lib/utils";

interface LogoutButtonProps {
  className?: string;
  labelClassName?: string;
  iconClassName?: string;
}

export function LogoutButton({
  className,
  labelClassName,
  iconClassName,
}: LogoutButtonProps) {
  const [signingOut, setSigningOut] = useState(false);

  async function handleClick() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await resetLocalSyncState();
    } finally {
      await logout();
    }
  }

  return (
    <button
      type="button"
      disabled={signingOut}
      onClick={() => void handleClick()}
      className={cn(
        "flex w-full items-center gap-3 text-left transition-colors disabled:opacity-60",
        className
      )}
    >
      <LogOut className={cn("h-4 w-4 shrink-0", iconClassName)} />
      <span className={labelClassName}>
        {signingOut ? "Signing out..." : "Sign Out"}
      </span>
    </button>
  );
}

