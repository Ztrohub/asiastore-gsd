"use client";

import { LogoutButton } from "@/components/auth/logout-button";
import { useLocalUser } from "@/hooks/use-local-role";

export function SidebarUser() {
  const user = useLocalUser();

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0 text-sm">
        {user ? (
          <>
            <p className="truncate font-medium" title={user.username}>
              {user.username}
            </p>
            <p className="text-xs text-muted-foreground">{user.role === "OWNER" ? "Owner" : "Kasir"}</p>
          </>
        ) : null}
      </div>
      <LogoutButton />
    </div>
  );
}
