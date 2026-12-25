"use client";

import { useEffect } from "react";
import { runPosSyncPass } from "@/lib/offline/pos-sync";
import { resetPendingRetryTimes } from "@/lib/offline/sync-queue";
import { CONNECTIVITY_RESTORED_EVENT } from "@/lib/offline/connectivity-events";

export function PosSyncBootstrap() {
  useEffect(() => {
    let stop = false;
    const run = () => {
      if (stop) return;
      runPosSyncPass().catch(() => undefined);
    };
    // Connection came back: pending sales go out now, not after their backoff.
    const onRestored = () => {
      if (stop) return;
      resetPendingRetryTimes(["pos_transaction"])
        .catch(() => undefined)
        .then(run);
    };
    run();
    window.addEventListener("online", onRestored);
    window.addEventListener(CONNECTIVITY_RESTORED_EVENT, onRestored);
    const timer = window.setInterval(run, 30_000);
    return () => {
      stop = true;
      window.removeEventListener("online", onRestored);
      window.removeEventListener(CONNECTIVITY_RESTORED_EVENT, onRestored);
      window.clearInterval(timer);
    };
  }, []);
  return null;
}
