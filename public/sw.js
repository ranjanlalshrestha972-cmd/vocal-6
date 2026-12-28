const CACHE_VERSION = "v6-shell-v8";
const PRECACHE_ASSETS = [
  "/",
  "/css/style.css",
  "/js/preloader-init.js",
  "/js/app.js",
  "/js/bottom-nav.js",
  "/js/notifications.js",
  "/js/check-registration.js",
  "/check-registration.html",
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

// WEB PUSH
self.addEventListener("push", event => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Vocal 6 Tournament", body: event.data ? event.data.text() : "" };
  }

  const title = String(data.title || "Vocal 6 Tournament").slice(0, 120);
  const body = String(data.body || "").slice(0, 240);
  const rawUrl = String(data.url || "/").trim();
  const url = (rawUrl.startsWith("/") && !rawUrl.startsWith("//"))
    ? new URL(rawUrl, self.location.origin).toString()
    : new URL(rawUrl, self.location.origin).origin === self.location.origin
      ? rawUrl
      : "/";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      vibrate: [120, 60, 120],
      tag: data.category || "v6-notification",
      data: { url }
    })
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = String((event.notification.data && event.notification.data.url) || "/");

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clients => {
      const existing = clients.find(client => client.url === target) || clients[0];
      if (existing && "focus" in existing) {
        if (existing.url !== target && "navigate" in existing) {
          return existing.navigate(target).then(() => existing.focus());
        }
        return existing.focus();
      }
      return self.clients.openWindow(target);
    })
  );
});
