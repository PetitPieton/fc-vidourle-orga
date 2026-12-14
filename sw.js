// Service worker : réseau d'abord (toujours la dernière version), cache en secours hors connexion
const CACHE = "fcv-v2";
self.addEventListener("install", e => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request)));
});

// ===== Notifications =====
self.addEventListener("push", e => {
  const d = e.data ? e.data.json() : {title: "FC Vidourle", body: ""};
  e.waitUntil(self.registration.showNotification(d.title, {
    body: d.body, icon: "icon-192.png", badge: "icon-192.png", data: {url: d.url || "./"}, vibrate: [80, 40, 80]
  }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = e.notification.data?.url || "./";
  e.waitUntil(clients.matchAll({type: "window", includeUncontrolled: true}).then(list => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.focus(); return c.navigate(url); }
    return clients.openWindow(url);
  }));
});
