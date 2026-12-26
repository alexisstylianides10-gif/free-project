/*
 * Caches the app shell only. Family data under /api is never stored on the device, so offline
 * Kinora opens and says it is offline rather than showing old information as if it were current.
 */
const CACHE = 'kinora-shell-v1'

/** Keeps files from earlier versions from piling up. The oldest go first. */
async function store(cache, request, response) {
  await cache.put(request, response)
  const built = (await cache.keys()).filter((k) => new URL(k.url).pathname.startsWith('/assets/'))
  await Promise.all(built.slice(0, -80).map((k) => cache.delete(k)))
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    const page = await fetch('/', { cache: 'no-cache' })
    const html = await page.clone().text()
    await cache.put('/', page)
    const files = [...html.matchAll(/(?:src|href)="(\/[^"]+)"/g)].map((m) => m[1])
    await cache.addAll([...new Set(files)])
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return
  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      try {
        const page = await fetch(event.request)
        if (page.ok && page.headers.get('content-type')?.includes('text/html')) event.waitUntil(cache.put('/', page.clone()))
        return page
      } catch {
        return (await cache.match('/')) ?? Response.error()
      }
    })())
    return
  }
  // Built files carry a hash in their name, so a cached copy is always the right one.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      const hit = await cache.match(event.request)
      if (hit) return hit
      const res = await fetch(event.request)
      if (res.ok) event.waitUntil(store(cache, event.request, res.clone()))
      return res
    })())
    return
  }
  event.respondWith(fetch(event.request).catch(async () => (await caches.match(event.request)) ?? Response.error()))
})

/* Pushes arrive empty. The text is loaded from Kinora, so push providers never see it. */
self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let title = 'Kinora'
    let options = { body: 'You have something new.', data: { link: '/' }, tag: 'kinora' }
    try {
      const res = await fetch('/api/notifications', { credentials: 'same-origin' })
      const [latest] = res.ok ? await res.json() : []
      if (latest) {
        title = latest.title
        options = { body: latest.body ?? '', data: { link: latest.link }, tag: latest.id }
      }
    } catch {
      // Signed out or offline: the plain message is still shown.
    }
    await self.registration.showNotification(title, { ...options, icon: '/icons/icon-192.png' })
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const link = new URL(event.notification.data?.link ?? '/', location.origin).href
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (!open) return self.clients.openWindow(link)
    await open.focus()
    return open.navigate(link).catch(() => self.clients.openWindow(link))
  })())
})
