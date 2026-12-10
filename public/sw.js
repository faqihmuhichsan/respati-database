/**
 * Service worker sederhana.
 * Hanya menyimpan berkas tampilan (CSS, JS, logo, ikon). Data presensi dan
 * halaman login tidak disimpan, supaya isi layar selalu baru dan aman.
 */
const CACHE = 'respati-tampilan-v1';
const ASET = ['/app.css', '/app.js', '/logo.webp', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASET))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!/^\/(app\.css|app\.js|logo\.webp|icons\/)/.test(url.pathname)) return;

  // Pakai salinan simpanan dulu, lalu perbarui di latar belakang.
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((tersimpan) => {
      const dariJaringan = fetch(request)
        .then((respons) => {
          if (respons && respons.ok) {
            const salinan = respons.clone();
            caches.open(CACHE).then((cache) => cache.put(request, salinan));
          }
          return respons;
        })
        .catch(() => tersimpan);
      return tersimpan || dariJaringan;
    })
  );
});
