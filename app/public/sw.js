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
self.addEventListener("fetch", (event) => {
  const req = event.request
  const url = new URL(req.url)
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone()
          event.waitUntil(caches.open("norte-app").then((c) => c.put(req.mode === "navigate" ? "/" : req, copy)))
        }
        return res
      })
      .catch(async () => (await caches.match(req.mode === "navigate" ? "/" : req)) ?? Response.error()),
  )
})
