/* Service worker compartido: permite instalar la app y usarla sin internet.
 * Estrategia "primero la red": siempre trae lo último publicado y, si no hay
 * conexión, usa la última copia guardada. Cada app lo carga desde su sw.js.
 * También guarda la librería de Firebase (gstatic) para el modo nube sin conexión. */
const CACHE = 'cotizador-v3:' + self.registration.scope;
const esFirebaseCDN = (url) => url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE && k.endsWith(self.registration.scope)) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const mismoOrigen = url.origin === self.location.origin;
  if (!mismoOrigen && !esFirebaseCDN(url)) return; // Firestore/Auth usan su propia caché

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // La librería de Firebase tiene versión fija en la URL: se usa la copia guardada si existe.
    if (esFirebaseCDN(url)) {
      const copia = await cache.match(req);
      if (copia) return copia;
    }
    try {
      // 'no-cache': pregunta siempre al servidor si hay versión nueva (si no cambió, responde rápido).
      const res = await fetch(req, mismoOrigen ? { cache: 'no-cache' } : undefined);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const copia = await cache.match(req, { ignoreSearch: true });
      if (copia) return copia;
      throw err;
    }
  })());
});
