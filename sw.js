/* Service worker Pulsar : l'app s'ouvre même sans réseau, les mises à jour passent en priorité,
   et les notifications s'affichent même quand l'app est fermée. */
const BUILD = 'a8dc0e0da3'; // rempli par « npm run build »
const V = 'pulsar-v2-' + BUILD;
const SHELL = ['./', 'index.html', 'sync.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  if (u.origin === location.origin) {
    e.respondWith(fetch(r).then((res) => {
      if (res.ok && res.status !== 206) { const cp = res.clone(); e.waitUntil(caches.open(V).then((c) => c.put(r, cp))); }
      return res;
    }).catch(() => caches.match(r).then((m) => m || (r.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
    return;
  }
  if (/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) {
    e.respondWith(caches.open(V).then((c) => c.match(r).then((m) => m || fetch(r).then((res) => { c.put(r, res.clone()); return res; }))));
  }
});

/* ---------- notifications ---------- */
const isIOS = /iPad|iPhone|iPod/.test(self.navigator.userAgent) || (/Safari/.test(self.navigator.userAgent) && !/Chrome|Chromium|Edg|Android/.test(self.navigator.userAgent));

self.addEventListener('push', (e) => {
  let p = {};
  try { p = e.data.json(); } catch { p = { body: e.data ? e.data.text() : '' }; }
  const d = p.data || p.notification || p;
  e.waitUntil(show(d));
});

async function show(d) {
  const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  // App déjà à l'écran : elle affiche sa propre bannière. Safari exige toujours une notification visible.
  if (!isIOS && d.kind !== 'test' && wins.some((w) => w.visibilityState === 'visible')) return;
  const tag = (d.kind || 'info') + '-' + (d.cid || '');
  const same = await self.registration.getNotifications({ tag });
  const again = d.id && same.some((n) => n.data && n.data.id === d.id);
  await self.registration.showNotification(d.title || 'Pulsar', {
    body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', lang: 'fr',
    tag, renotify: !again, data: { url: d.url || './', id: d.id, kind: d.kind, cid: d.cid },
  });
}

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const d = e.notification.data || {};
  let url = new URL(d.url || './', self.registration.scope);
  if (url.origin !== location.origin) url = new URL(self.registration.scope);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    const w = wins.find((x) => x.url.startsWith(self.registration.scope));
    if (!w) return self.clients.openWindow(url.href);
    w.postMessage({ type: 'px-open', kind: d.kind, cid: d.cid });
    return w.focus();
  }));
});
