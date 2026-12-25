const SHELL_CACHE = "asiatek-shell-v3";
const SHELL_ASSETS = [
  "/",
  "/offline",
  "/login",
  "/app",
  "/app/pos",
  "/app/transaksi",
  "/app/inventory",
  "/app/sync-queue",
  "/manifest.webmanifest",
];

// Precache each shell page on install so it works offline right after an update,
// without the user opening it first. Pages that redirect (for example /app when
// logged out) are skipped, so a login redirect is never cached as a dashboard.
// A failure for one page does not block the others.
async function precacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  const results = await Promise.all(
    SHELL_ASSETS.map(async (url) => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        if (response.ok && !response.redirected) {
          await cache.put(url, response);
          return true;
        }
      } catch {
        // Offline during install: the page is cached later when visited online.
      }
      return false;
    }),
  );
  // If nothing could be cached (for example the update was installed offline),
  // fail the install so the previous worker and its cache stay in place.
  if (!results.some(Boolean)) {
    throw new Error("Shell precache failed; keeping previous service worker.");
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== SHELL_CACHE).map((key) => caches.delete(key))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response.ok && response.type === "basic") {
            const cache = await caches.open(SHELL_CACHE);
            await cache.put(request, response.clone());
          }
          return response;
        } catch {
          const cachedPage = await caches.match(request);
          if (cachedPage) {
            return cachedPage;
          }
          const cachedRoot = await caches.match("/");
          if (cachedRoot) {
            return cachedRoot;
          }

          const cachedOffline = await caches.match("/offline");
          return cachedOffline ?? Response.error();
        }
      })().catch(async () => {
        const cachedRoot = await caches.match("/");
        if (cachedRoot) {
          return cachedRoot;
        }
        const cachedOffline = await caches.match("/offline");
        return cachedOffline ?? Response.error();
      }),
    );
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    return;
  }

  if (request.method !== "GET") {
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        return cached;
      }

      return fetch(request)
        .then((response) => {
          if (response.type === "opaqueredirect") {
            return response;
          }
          const cloned = response.clone();
          caches.open(SHELL_CACHE).then((cache) => {
            cache.put(request, cloned);
          });
          return response;
        })
        .catch(() => caches.match("/offline"));
    }),
  );
});
