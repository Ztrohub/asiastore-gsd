"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CONNECTIVITY_RESTORED_EVENT } from "@/lib/offline/connectivity-events";

const CONNECTIVITY_POLL_MS = 30_000;

type ServerCheck = {
  reachable: boolean;
  authenticated: boolean;
};

// Online status is decided by asking the server, not by navigator.onLine alone.
// The refresh endpoint also re-issues the session cookie, so every successful
// check keeps the login alive while the device is online.
async function checkServer(): Promise<ServerCheck> {
  try {
    const response = await fetch("/api/auth/refresh", {
      method: "POST",
      cache: "no-store",
    });
    if (response.status >= 500) {
      return { reachable: false, authenticated: false };
    }
    return { reachable: true, authenticated: response.ok };
  } catch {
    return { reachable: false, authenticated: false };
  }
}

export function useConnectivity() {
  const [online, setOnline] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const wasReachable = useRef(true);

  const sync = useCallback(async () => {
    const result = await checkServer();
    if (result.reachable && !wasReachable.current) {
      window.dispatchEvent(new Event(CONNECTIVITY_RESTORED_EVENT));
    }
    wasReachable.current = result.reachable;
    setOnline(result.reachable);
    setSessionExpired(result.reachable && !result.authenticated);
  }, []);

  useEffect(() => {
    const kickoff = window.setTimeout(() => {
      sync().catch(() => undefined);
    }, 0);
    const onOffline = () => {
      // Browser reports offline: show it right away, the next check confirms it.
      setOnline(false);
      sync().catch(() => undefined);
    };
    const onOnline = () => {
      sync().catch(() => undefined);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const timer = window.setInterval(() => {
      sync().catch(() => undefined);
    }, CONNECTIVITY_POLL_MS);
    return () => {
      window.clearTimeout(kickoff);
      window.clearInterval(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [sync]);

  return { online, sessionExpired };
}
