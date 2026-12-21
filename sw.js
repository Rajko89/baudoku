// Service Worker: App-Shell offline verfügbar (Cache-first), Daten liegen in IndexedDB.
// Alle URLs werden relativ zum Skript aufgelöst, damit die App unter einem Unterpfad
// (z. B. https://rajko89.github.io/baudoku/) funktioniert.
// v1.10.11: Kataster legt bei Zusatzoptionen die Variante und eine Blanko-Skizze an.
const VERSION = 'baudoku-v1.10.11';
const ASSET_PATHS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/db.js',
  './js/util.js',
  './js/media.js',
  './js/exif.js',
  './js/geom.js',
  './js/measure.js',
  './js/pdf.js',
  './js/backup.js',
  './js/sketch.js',
  './js/sketch-calc.js',
  './js/draw.js',
  './js/plan.js',
  './js/kataster.js',
  './js/pdf-skizze.js',
  './js/gebaeude.js',
  './js/dachformen.js',
  './js/dach-rechnen.js',
  './js/diktat.js',
  './js/aufmass-blatt.js',
  './js/aufmass-3d.js',
  './js/mengen.js',
  './js/ki.js',
  './js/archiv.js',
  './vendor/jspdf.umd.min.js',
  './vendor/jszip.min.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];
const assetUrl = (path) => new URL(path, self.location).href;
const ASSETS = ASSET_PATHS.map(assetUrl);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('baudoku-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      .then((cs) => cs.forEach((c) => c.postMessage({ type: 'NEW_VERSION', version: VERSION })))
  );
});
self.addEventListener('message', (e) => {
  if (e.data === 'skip-waiting') self.skipWaiting();
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return; // z. B. Nominatim: direkt ans Netz
  if (u.pathname.endsWith('/sw.js')) return; // Update-Prüfung darf nicht aus dem App-Cache kommen
  if (u.pathname.includes('/zwei/') || u.pathname.includes('/gaeb/')) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(e.request);
      if (res.ok && res.type === 'basic') cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      if (e.request.mode === 'navigate') {
        return (await cache.match(assetUrl('./index.html'))) || (await cache.match(assetUrl('./'))) || Response.error();
      }
      return Response.error();
    }
  })());
});
