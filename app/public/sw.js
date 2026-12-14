// Norte service worker. Pushes carry no payload: on a push we ask the server
// what to say, so nothing readable travels through the push service.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let n = null
      try {
        const res = await fetch("/api/notifications/latest", { credentials: "include" })
        if (res.ok) n = await res.json()
      } catch {}
      await self.registration.showNotification(n?.title ?? "Norte", {
        body: n?.body ?? "Something is waiting for you.",
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        tag: "norte",
        renotify: true,
        data: { url: n?.url ?? "/" },
      })
    })(),
  )
})

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url ?? "/", self.location.origin).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
      for (const w of windows) {
        if (w.url.startsWith(self.location.origin)) {
          await w.focus()
          return w.navigate(url)
        }
      }
      return self.clients.openWindow(url)
    })(),
  )
})

// Offline: keep the app itself (page, scripts, styles) so it opens with no connection. Data lives in the app's own saved cache.
const CACHE = "norte-app"
const MAX_ENTRIES = 300

// A new worker starts clean; the cache refills as the app is used. While running, it is trimmed to the newest entries.
self.addEventListener("activate", (event) => event.waitUntil(caches.delete(CACHE)))

async function remember(req, res) {
  const cache = await caches.open(CACHE)
  await cache.put(req.mode === "navigate" ? "/" : req, res)
  const keys = await cache.keys()
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES)).map((k) => cache.delete(k)))
}

self.addEventListener("fetch", (event) => {
  const req = event.request
  const url = new URL(req.url)
  // Voice samples (#167) stream with range requests (206s can't be cached) and would push the app out of the cache.
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/voices/")) return
  const cached = () => caches.match(req.mode === "navigate" ? "/" : req)
  const network = fetch(req).then((res) => {
    if (res.ok) event.waitUntil(remember(req, res.clone()))
    return res
  })
  // A page open on a bad connection falls back to the saved copy after a few seconds.
  const slow = req.mode === "navigate" ? new Promise((resolve) => setTimeout(async () => resolve(await cached()), 3500)) : null
  event.respondWith(
    (slow ? Promise.race([network, slow.then((r) => r ?? network)]) : network).catch(async () => (await cached()) ?? Response.error()),
  )
})
