// Guarda la app en el celular para que funcione sin internet.
const CACHE = 'vendedor-v1.0.1';
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const ARCHIVOS = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(async c => {
    await c.addAll(ARCHIVOS);
    try { await c.add(new Request(CDN, { mode: 'cors' })); } catch (err) {}
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (e.request.url === CDN) {
    // librería de PDF: primero lo guardado
    e.respondWith(caches.match(CDN).then(r => r || fetch(e.request).then(x => { const cp = x.clone(); caches.open(CACHE).then(c => c.put(CDN, cp)); return x; })));
    return;
  }
  if (url.origin !== location.origin) return;
  // la app: primero la red (para recibir actualizaciones); sin internet usa lo guardado
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
