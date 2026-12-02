// Makes BoatLive installable and loads repeat visits instantly with stale-while-revalidate.
// Live ship data (/api/*) always comes from the network.
const CACHE = 'boatlive-v36';
const SHELL = ['/', '/style.css', '/app.js', '/icons/icon.svg', '/icons/icon-180.png', '/icons/icon-192.png', '/icons/icon-512.png', '/manifest.webmanifest'];
const MAPLIBRE_CDN = 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);

  // Versioned MapLibre CDN assets are immutable: serve cache-first for fast mobile loads.
  if (e.request.url.startsWith(MAPLIBRE_CDN)) {
    e.respondWith(caches.open(CACHE).then((cache) => cache.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    }))));
    return;
  }

  if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Navigation requests stay network-first so updates to index.html show immediately, with offline fallback.
  if (e.request.mode === 'navigate' || url.pathname === '/') {
    e.respondWith(caches.open(CACHE).then((cache) => fetch(e.request).then((res) => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    }).catch(() => cache.match(e.request) || cache.match('/'))));
    return;
  }

  // Static assets and data files use stale-while-revalidate for instant repeat loads.
  e.respondWith(caches.open(CACHE).then((cache) => cache.match(e.request).then((hit) => {
    const fresh = fetch(e.request).then((res) => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    }).catch(() => hit);
    return hit || fresh;
  })));
});
