// Service worker Stand Tunjungan: syarat aplikasi bisa dipasang + halaman cadangan saat offline
const CACHE = 'st-v1';
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/app.css', '/common.js', '/icon-192.png']))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).pathname.startsWith('/api/')) return;
  // selalu ambil versi terbaru dari internet; cache hanya dipakai bila offline
  e.respondWith(fetch(e.request).then(r => { if (r.ok && e.request.mode === 'navigate') { const salin = r.clone(); caches.open(CACHE).then(c => c.put('/', salin)); } return r; })
    .catch(() => caches.match(e.request).then(m => m || caches.match('/'))));
});
