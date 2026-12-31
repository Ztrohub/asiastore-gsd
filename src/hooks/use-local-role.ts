"use client";

import { useEffect, useState } from "react";
import { liveQuery } from "dexie";
import { offlineDb } from "@/lib/offline/db";

export type LocalRole = "OWNER" | "CASHIER";
export type LocalUser = { username: string; role: LocalRole };

// User logged in on this device, readable offline. null until it is known.
export function useLocalUser() {
  const [user, setUser] = useState<LocalUser | null>(null);

  useEffect(() => {
    const subscription = liveQuery(() => offlineDb.localSessions.get("active")).subscribe({
      next: (session) =>
        setUser(session ? { username: session.username, role: session.role } : null),
      error: () => setUser(null),
    });
    return () => subscription.unsubscribe();
  }, []);

  return user;
}

export function useLocalRole() {
  return useLocalUser()?.role ?? null;
}
