/**
 * Haki Service Worker
 *
 * Strategy:
 *   - App shell (HTML, JS, icons, manifest) → Cache-first, updated in background
 *   - API calls to the backend (/ask, /feed, /docs, /scrape) → Network-first,
 *     fall back to cached response if offline
 *   - Everything else → Network-first
 */

const CACHE_VERSION = "haki-v1";
const SHELL_CACHE   = `${CACHE_VERSION}-shell`;
const API_CACHE     = `${CACHE_VERSION}-api`;

// Files to pre-cache on install (the app shell)
const SHELL_ASSETS = [
  "/",
  "/manifest.json",
  "/favicon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

// ─── Install ──────────────────────────────────────────────────────────────────
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

// ─── Activate ─────────────────────────────────────────────────────────────────
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("haki-") && k !== SHELL_CACHE && k !== API_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

// ─── Fetch ────────────────────────────────────────────────────────────────────
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET and cross-origin chrome-extension requests
  if (request.method !== "GET") return;
  if (url.protocol === "chrome-extension:") return;
  // Streamed answers must go straight to the network, never through a cache.
  if (url.pathname === "/ask/stream") return;

  // API calls → network-first, cache fallback
  const isApiCall =
    url.pathname.startsWith("/ask") ||
    url.pathname.startsWith("/feed") ||
    url.pathname.startsWith("/docs") ||
    url.pathname.startsWith("/scrape") ||
    url.pathname.startsWith("/healthz");

  if (isApiCall) {
    event.respondWith(networkFirstApi(request));
    return;
  }

  // App shell & assets → cache-first
  event.respondWith(cacheFirstShell(request));
});

async function networkFirstApi(request) {
  const cache = await caches.open(API_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    // Return a JSON offline indicator so the app can handle it gracefully
    return new Response(
      JSON.stringify({ error: "offline", message: "No network. Showing cached data." }),
      { status: 503, headers: { "Content-Type": "application/json" } }
    );
  }
}

async function cacheFirstShell(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    fetch(request).then((r) => { if (r.ok) cache.put(request, r); }).catch(() => {});
    return cached;
  }
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch {
    if (request.mode === "navigate") {
      const shell = await cache.match("/");
      if (shell) return shell;
    }
    return new Response("Offline", { status: 503 });
  }
}

// ─── Push notifications ───────────────────────────────────────────────────────
self.addEventListener("push", (event) => {
  if (!event.data) return;
  let data;
  try { data = event.data.json(); } catch { data = { title: "Haki", body: event.data.text() }; }

  event.waitUntil(
    self.registration.showNotification(data.title ?? "Haki", {
      body:  data.body  ?? "",
      icon:  "/icons/icon-192.png",
      badge: "/icons/icon-96.png",
      data:  { url: data.url ?? "/" },
      tag:   "haki-feed",
      renotify: true,
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url ?? "/";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
      const existing = cs.find((c) => c.url === url && "focus" in c);
      if (existing) return existing.focus();
      return clients.openWindow(url);
    })
  );
});
