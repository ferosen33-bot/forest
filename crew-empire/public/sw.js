// Offline-Cache für Crew Empire: Modelle, Texturen, Sounds und Programmteile werden nach dem
// ersten Laden lokal gespeichert → der zweite Start lädt fast nichts mehr aus dem Netz.
// Dateien mit Hash im Namen (assets/*-abc123.js) ändern sich nie → "erst Cache".
// Die Startseite holt immer zuerst die neueste Version und fällt offline auf den Cache zurück.
const CACHE = 'crew-empire-v10';
const MEDIA = /\.(glb|webp|jpg|png|svg|mp3|ogg|m4a|wav|js|css|woff2?)(\?|$)/i;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && (res.type === 'basic' || res.type === 'cors')) cache.put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
  const same = url.origin === self.location.origin;
  if (MEDIA.test(url.pathname) && (same || req.mode === 'cors')) e.respondWith(cacheFirst(req));
  else if (same) e.respondWith(networkFirst(req));
});
