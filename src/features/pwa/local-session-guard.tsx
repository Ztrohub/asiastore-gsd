"use client";

import { useEffect } from "react";
import { offlineDb } from "@/lib/offline/db";
import { persistLocalSession } from "@/lib/session/offline-session";
import {
  decideLocalSessionAction,
  type ServerSessionUser,
} from "@/lib/session/local-session-guard";

async function fetchServerUser(): Promise<ServerSessionUser | null> {
  try {
    const response = await fetch("/api/auth/session", { cache: "no-store" });
    if (!response.ok) return null;
    const body = (await response.json()) as {
      user?: { id: string; username: string; role: "OWNER" | "CASHIER"; passwordVersion: number };
    };
    if (!body.user) return null;
    return {
      userId: body.user.id,
      username: body.user.username,
      role: body.user.role,
      passwordVersion: body.user.passwordVersion,
    };
  } catch {
    // Offline or unreachable: no server confirmation.
    return null;
  }
}

// Runs once per full page load of /app. It only looks at the device's local
// session record and does not clear it, so the weekly schedule and the
// logout flow keep their existing behavior.
export function LocalSessionGuard() {
  useEffect(() => {
    let cancelled = false;

    async function check() {
      const local = await offlineDb.localSessions.get("active");
      if (cancelled) return;

      const serverUser = local ? null : await fetchServerUser();
      if (cancelled) return;

      const action = decideLocalSessionAction({
        hasLocalSession: Boolean(local),
        serverUser,
      });

      if (action === "restore" && serverUser) {
        await persistLocalSession(serverUser);
        return;
      }
      if (action === "relogin") {
        window.location.assign("/login");
      }
    }

    check().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
