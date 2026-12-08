// Sinyal service worker: push notifications + cached map tiles for offline use.
const TILE_CACHE = 'sinyal-tiles-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: 'Sinyal', body: e.data?.text() }; }
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const visible = wins.some(w => w.visibilityState === 'visible' && w.focused);
    if (visible && !d.urgent) return; // app is open: it already plays the message
    await self.registration.showNotification(d.title || 'Sinyal', {
      body: d.body || '', tag: d.tag || 'sinyal', renotify: true,
      icon: 'icon-192.png', badge: 'favicon-64.png',
      vibrate: d.urgent ? [400, 150, 400, 150, 800] : [180, 80, 180],
      requireInteraction: !!d.urgent, data: { url: d.url || './' }
    });
  })());
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) { try { await w.focus(); w.postMessage({ type: 'open', url }); return; } catch { /* next */ } }
    await self.clients.openWindow(url);
  })());
});

// Offline map: serve saved tiles from cache, fall back to network.
self.addEventListener('fetch', e => {
  const u = e.request.url;
  if (!/tile\.openstreetmap\.org|arcgisonline\.com\/ArcGIS\/rest\/services\/(World_Imagery|World_Street_Map)/.test(u)) return;
  e.respondWith((async () => {
    const c = await caches.open(TILE_CACHE);
    const hit = await c.match(u);
    if (hit) return hit;
    try { return await fetch(e.request); } catch { return new Response('', { status: 504 }); }
  })());
});
