// Offline-Cache. Bei Änderungen die Version erhöhen.
const CACHE = 'spielesammlung-v1';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg'];
// lib/ (PDF, Texterkennung) wird beim ersten Gebrauch geladen und dann zwischengespeichert
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((resp) => {
    if (resp.ok && new URL(e.request.url).pathname.indexOf('/lib/') >= 0) { const cp = resp.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); }
    return resp;
  })));
});
