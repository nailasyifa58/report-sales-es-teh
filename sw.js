// Membuat aplikasi tetap bisa dibuka walau internet putus (halaman Kasir bisa mencatat penjualan offline).
const V = 'kasir-esteh-v3';
const INTI = ['./', 'index.html', 'style.css', 'konfigurasi.js', 'supabase.js', 'app.js', 'icon.svg', 'ikon-180.png', 'ikon-192.png', 'manifest.webmanifest'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(INTI.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== V) await caches.delete(k); await self.clients.claim(); })());
});
// File aplikasi: ambil versi terbaru bila online, pakai simpanan bila offline. Data (Supabase) tidak pernah disimpan di sini.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(V);
    try {
      const r = await fetch(e.request, { cache: 'no-cache' });
      if (r.ok) e.waitUntil(c.put(e.request, r.clone()));
      return r;
    } catch (x) {
      const ada = await c.match(e.request, { ignoreSearch: true });
      if (ada) return ada;
      if (e.request.mode === 'navigate') return c.match('index.html');
      throw x;
    }
  })());
});
