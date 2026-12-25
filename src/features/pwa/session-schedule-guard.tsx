"use client";

import { useEffect } from "react";
import { offlineDb } from "@/lib/offline/db";
import { mustReloginBySchedule } from "@/lib/session/policy";

const CHECK_INTERVAL_MS = 60_000;

// Weekly re-login (every Monday). Applies online and offline: when the local
// session's schedule has passed, send the user to /login. Offline, the login
// page verifies the password on the device, so work is not blocked.
// Only the schedule is checked here; there is no idle timeout.
export function SessionScheduleGuard() {
  useEffect(() => {
    let cancelled = false;

    async function check() {
      if (cancelled || window.location.pathname.startsWith("/login")) {
        return;
      }
      const current = await offlineDb.localSessions.get("active");
      if (!current || cancelled) {
        return;
      }
      if (mustReloginBySchedule(current.mustReloginAt)) {
        // Full navigation so the service worker serves the cached /login page offline.
        window.location.assign("/login");
      }
    }

    check().catch(() => undefined);
    const timer = window.setInterval(() => {
      check().catch(() => undefined);
    }, CHECK_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  return null;
}
