/* Atelier service worker: Web Push, plus a cache-first store for your photos (wardrobe pieces, portrait and try-on
   renders), so they load from the device instead of the network. Keep it small. */
const RENDER_CACHE = "atelier-renders-v1";
/** Least-recently-used files are dropped past this size. */
const RENDER_CACHE_MAX_BYTES = 200 * 1024 * 1024;
const INDEX_KEY = "/__atelier-render-index";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("atelier-renders-") && k !== RENDER_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);

/**
 * Photo files only: /api/files/uploads/<user folder>/…/<file>.(png|jpg|webp), optionally resized (?w=<px>). Their
 * names are unique per write (the content behind a URL never changes), and the URL carries the user's own folder, so
 * one person's cached photos can never answer another person's request.
 */
function isRender(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.search && !/^\?w=\d{1,4}$/.test(url.search)) return false;
  return /^\/api\/files\/uploads\/[^/]+\/(?:[^/]+\/)*[^/]+\.(png|jpe?g|webp)$/i.test(url.pathname);
}

// ---- LRU bookkeeping: { url: { size, at } } stored as one JSON entry in the cache ----
let index = null;
let saving = Promise.resolve();

async function loadIndex(cache) {
  if (index) return index;
  try {
    const res = await cache.match(INDEX_KEY);
    index = res ? await res.json() : {};
  } catch {
    index = {};
  }
  return index;
}

function saveIndex(cache) {
  saving = saving.then(() => cache.put(INDEX_KEY, new Response(JSON.stringify(index), { headers: { "content-type": "application/json" } }))).catch(() => {});
  return saving;
}

async function touch(cache, url, size) {
  const idx = await loadIndex(cache);
  idx[url] = { size: size ?? (idx[url] && idx[url].size) ?? 0, at: Date.now() };
  let total = 0;
  for (const k in idx) total += idx[k].size || 0;
  if (total > RENDER_CACHE_MAX_BYTES) {
    const oldest = Object.keys(idx).sort((a, b) => idx[a].at - idx[b].at);
    for (const k of oldest) {
      if (total <= RENDER_CACHE_MAX_BYTES * 0.8) break;
      if (k === url) continue;
      total -= idx[k].size || 0;
      delete idx[k];
      await cache.delete(k);
    }
  }
  return saveIndex(cache);
}

async function renderFromCache(request) {
  const cache = await caches.open(RENDER_CACHE);
  const hit = await cache.match(request.url);
  if (hit) {
    touch(cache, request.url).catch(() => {});
    return hit;
  }
  const res = await fetch(request);
  // Only a real image from our own server is kept: never an error, a redirect (sign-in), HTML or an opaque reply.
  const type = res.headers.get("content-type") || "";
  if (res.ok && res.status === 200 && res.type === "basic" && type.startsWith("image/")) {
    const copy = res.clone();
    const size = Number(res.headers.get("content-length")) || 0;
    cache
      .put(request.url, copy)
      .then(() => touch(cache, request.url, size))
      .catch(() => {});
  }
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (!isRender(url)) return;
  event.respondWith(renderFromCache(req).catch(() => fetch(req)));
});

/** The page asks to forget every cached render (sign-out). */
self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "atelier:clear-renders") return;
  index = {};
  event.waitUntil(
    caches
      .delete(RENDER_CACHE)
      .catch(() => {})
      .then(() => {
        if (event.ports && event.ports[0]) event.ports[0].postMessage("cleared");
      }),
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Atelier", body: event.data ? event.data.text() : "" };
  }
  const url = typeof data.url === "string" && data.url.startsWith("/") && !data.url.startsWith("//") ? data.url : "/today";
  event.waitUntil(
    self.registration.showNotification(data.title || "Atelier", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: data.tag || undefined,
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/today", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin && "focus" in w) {
          return w.focus().then((c) => (c && "navigate" in c ? c.navigate(target) : c));
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
