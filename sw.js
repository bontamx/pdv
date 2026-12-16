/* sw.js — service worker mínimo del PDV de Bonta.
   Cachea el shell para que Chrome ofrezca instalar la app y para abrir
   sin conexión; con conexión siempre pide la versión más reciente
   (red primero) para no servir pantallas viejas tras publicar cambios.
   Las llamadas a la API (POST a otro origen) nunca pasan por la caché. */
var CACHE = 'bonta-pdv-v1';
var SHELL = [
  './',
  './index.html',
  './bonta.js',
  './manifest.webmanifest',
  './icon.svg',
  './venta.html',
  './pedidos.html',
  './cocina.html',
  './conteo.html',
  './clientes.html',
  './cancelar.html',
  './marketing.html',
  './usuarios.html'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (url) {
        return c.add(url).catch(function () { /* un archivo que falle no bloquea la instalación */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copia = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copia); });
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (cacheado) {
        if (cacheado) return cacheado;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
