// Shows alerts while JARVIS is closed. It stores nothing and never touches the page's own requests.
self.addEventListener("push", (event) => {
  let alert = { title: "JARVIS", body: "", path: "/" };
  try { alert = { ...alert, ...event.data.json() }; } catch { /* show the plain name instead */ }
  event.waitUntil(self.registration.showNotification(alert.title, { body: alert.body, icon: "/icon-512.png", badge: "/icon-180.png", data: { path: alert.path } }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.path ?? "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!open) return self.clients.openWindow(url.href);
    await open.focus();
    open.postMessage({ path: url.pathname + url.search });
  })());
});
