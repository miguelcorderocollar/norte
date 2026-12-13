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
