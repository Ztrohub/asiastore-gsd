"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

export function ServiceWorkerRegister() {
  const insideApp = usePathname().startsWith("/app");

  useEffect(() => {
    if (!insideApp || !("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") {
      return;
    }
    navigator.serviceWorker.ready
      .then((registration) => registration.active?.postMessage("fill-missing-pages"))
      .catch(() => undefined);
  }, [insideApp]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      return;
    }
    if (process.env.NODE_ENV !== "production") {
      const cleanupKey = "__dev_sw_cleanup_done__";
      if (window.sessionStorage.getItem(cleanupKey) === "1") {
        return;
      }
      window.sessionStorage.setItem(cleanupKey, "1");

      (async () => {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(
          registrations.map((registration) => registration.unregister().catch(() => false)),
        );
        if ("caches" in window) {
          const cacheKeys = await caches.keys();
          await Promise.all(cacheKeys.map((key) => caches.delete(key)));
        }
      })().catch(() => undefined);
      return;
    }

    // updateViaCache "none": always fetch sw.js from the server, never from the HTTP cache.
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((registration) => {
        // Check for a new sw.js when the app becomes visible again and every 30 minutes.
        // Offline checks fail silently and are retried on the next tick.
        const checkForUpdate = () => {
          registration.update().catch(() => undefined);
        };
        const onVisible = () => {
          if (document.visibilityState === "visible") {
            checkForUpdate();
          }
        };
        document.addEventListener("visibilitychange", onVisible);
        window.setInterval(checkForUpdate, 30 * 60 * 1000);
      })
      .catch((error) => {
        console.error("Service worker registration failed:", error);
      });
  }, []);

  return null;
}
