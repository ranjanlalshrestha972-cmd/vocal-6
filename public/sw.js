const CACHE_VERSION = "v6-shell-v5";
const PRECACHE_ASSETS = [
  "/",
  "/css/style.css",
  "/js/preloader-init.js",
  "/js/app.js",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/v6-icon.svg",
  "/icons/v6-logo.svg",
  "/favicon.png",
  "/favicon.ico",
  "/assets/players/player-1.webp",
  "/assets/players/player-2.webp",
  "/assets/players/player-3.webp",
  "/public/icons/v6-icon.svg",
  "/public/icons/icon-maskable-512.png"
];

function isPrivateOrDynamic(url) {
  const path = url.pathname;
  return (
    path.startsWith("/api/") ||
    path.startsWith("/control-room") ||
    path.startsWith("/admin") ||
    path.startsWith("/js/admin") ||
    path.startsWith("/uploads/")
  );
}

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys =>
        Promise.all(
          keys
            .filter(key => key !== CACHE_VERSION)
            .map(key => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isPrivateOrDynamic(url)) return;

  // HTML navigations: network-first so updates show immediately.
  if (request.mode === "navigate" || (request.headers.get("accept") || "").includes("text/html")) {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response.ok && !isPrivateOrDynamic(url)) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then(hit => hit || caches.match("/")))
    );
    return;
  }

  // Static public assets: stale-while-revalidate.
  event.respondWith(
    caches.match(request).then(cached => {
      const networkFetch = fetch(request)
        .then(response => {
          if (response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then(cache => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
