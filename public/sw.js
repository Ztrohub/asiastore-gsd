const SHELL_CACHE = "asiatek-shell-v5";
const SHELL_ASSETS = [
  "/",
  "/offline",
  "/login",
  "/app",
  "/app/pos",
  "/app/transaksi",
  "/app/inventory",
  "/app/barang-masuk",
  "/app/sync-queue",
  "/app/kas",
  "/app/settings/printer",
  "/manifest.webmanifest",
];

// The scripts, styles and fonts a page needs. Without them a cached page that was
// never opened online would show up offline but not work.
async function cachePageAssets(cache, html) {
  const urls = new Set(html.match(/\/_next\/static\/[^"'\\\s<>)]+/g) ?? []);
  await Promise.all(
    [...urls].map(async (url) => {
      if (await cache.match(url)) return;
      const response = await fetch(url);
      if (response.ok) await cache.put(url, response);
      else await response.body?.cancel();
    }),
  );
}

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
          const html = await response.clone().text();
          await cache.put(url, response);
          await cachePageAssets(cache, html).catch(() => undefined);
          return true;
        }
        // An unread body keeps its connection open. With several of them the browser
        // runs out of connections and the install never finishes.
        await response.body?.cancel();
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

// Pages behind the login cannot be cached on the login page. The app asks for the
// missing ones once the user is in, so every page works offline on a new device.
async function fillMissingPages() {
  const cache = await caches.open(SHELL_CACHE);
  for (const url of SHELL_ASSETS) {
    try {
      if (await cache.match(url)) continue;
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok || response.redirected) {
        await response.body?.cancel();
        continue;
      }
      const html = await response.clone().text();
      await cache.put(url, response);
      await cachePageAssets(cache, html);
    } catch {
      return; // Offline: tried again on the next page load.
    }
  }
}

self.addEventListener("message", (event) => {
  if (event.data !== "fill-missing-pages") return;
  // A page that was loading while this worker activated is missed by the first claim.
  event.waitUntil(Promise.all([self.clients.claim(), fillMissingPages()]));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== SHELL_CACHE).map((key) => caches.delete(key))),
    ).then(() => self.clients.claim()),
  );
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

  // Page data changes with every release and login, so ask the server first.
  if (request.headers.get("RSC") || url.searchParams.has("_rsc")) {
    event.respondWith(
      fetch(request)
        .then(async (response) => {
          if (response.ok && response.type === "basic") {
            const cache = await caches.open(SHELL_CACHE);
            await cache.put(request, response.clone());
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) ?? Response.error()),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) {
        return cached;
      }

      return fetch(request)
        .then((response) => {
          if (!response.ok) {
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
