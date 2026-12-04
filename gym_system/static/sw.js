/* Service worker de Body-Fit.
 * - Permite instalar la app en el celular.
 * - NO guarda páginas con datos (son privadas y cambian): siempre van a la red.
 * - Si no hay internet al abrir una página, muestra /offline.
 * - Guarda en caché solo íconos y archivos estáticos (css/js/img) para abrir más rápido. */
const VERSION = 'bf-v1';
const OFFLINE_URL = '/offline';
const PRECACHE = [OFFLINE_URL, '/static/icons/icon-192.png', '/static/icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;                       // POST (login, formularios) siempre a la red
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;             // CDNs: que los maneje el navegador

  // Páginas: red primero; sin internet → pantalla "sin conexión"
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL)));
    return;
  }

  // Estáticos propios (excepto subidas de usuarios y música): actualiza en segundo plano
  if (url.pathname.startsWith('/static/') &&
      !url.pathname.startsWith('/static/uploads/') &&
      !url.pathname.startsWith('/static/music/')) {
    e.respondWith(
      caches.open(VERSION).then((cache) =>
        cache.match(req).then((hit) => {
          const net = fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          }).catch(() => hit);
          return hit || net;
        })
      )
    );
  }
});
