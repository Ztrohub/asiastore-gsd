"use client";

import { useEffect } from "react";
import { startInventorySyncLoop } from "@/lib/offline/inventory-sync";
import { purgeOldHistory } from "@/lib/offline/retention";
import { purgeAckedQueue } from "@/lib/offline/sync-queue";

const PURGE_INTERVAL_MS = 60 * 60 * 1_000;

export function InventorySyncBootstrap() {
  useEffect(() => {
    const stop = startInventorySyncLoop();
    const purge = () => {
      purgeAckedQueue().catch(() => undefined);
      purgeOldHistory().catch(() => undefined);
    };
    purge();
    const timer = window.setInterval(purge, PURGE_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      stop();
    };
  }, []);

  return null;
}
