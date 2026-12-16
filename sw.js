/* sw.js — service worker del PDV de Bonta.
   - Cachea el shell para que Chrome ofrezca instalar la app y para abrir sin
     conexión; con conexión siempre pide la versión más reciente (red primero)
     para no servir pantallas viejas tras publicar cambios.
   - Muestra las notificaciones de pedidos/cobros nuevos y al tocarlas abre el PDV.
   - Periodic Background Sync (si Chrome lo permite en la app instalada) revisa
     pedidos nuevos aunque la app esté cerrada, usando la sesión guardada en el
     propio teléfono (caché bonta-avisos, que se borra al cerrar sesión).
     Ojo: Chrome/Android no garantiza la frecuencia ni que el proceso viva;
     el push verdadero con la app cerrada requiere un servidor push (VAPID/FCM),
     para lo que ya queda el manejador 'push' de abajo.
   Las llamadas a la API (POST a otro origen) nunca pasan por la caché. */
var CACHE = 'bonta-pdv-v2';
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
var ICONO = 'https://bontamx.github.io/bonta.mx/icon-192.png';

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
        return (k === CACHE || k === 'bonta-avisos') ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/__avisos_config')) return;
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

/* Al tocar la notificación: enfocar el PDV si ya está abierto (sin navegar,
   para no interrumpir una venta en curso) o abrirlo en Pedidos. */
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var destino = (e.notification.data && e.notification.data.url) || 'pedidos.html';
  var urlDestino = new URL(destino, self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (lista) {
      for (var i = 0; i < lista.length; i++) {
        if (lista[i].url.indexOf(self.registration.scope) === 0 && 'focus' in lista[i]) return lista[i].focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(urlDestino);
    })
  );
});

/* Push verdadero (cuando exista servidor push con VAPID/FCM): el servidor
   manda {title, body, tag, url} y aquí se muestra igual que los avisos locales. */
self.addEventListener('push', function (e) {
  var datos = {};
  try { datos = e.data ? e.data.json() : {}; } catch (x) { datos = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(datos.title || '🔔 Bonta PDV', {
    body: datos.body || 'Hay un movimiento nuevo en el PDV.',
    tag: datos.tag || 'bonta-push',
    icon: ICONO,
    badge: ICONO,
    data: { url: datos.url || 'pedidos.html' }
  }));
});

function dineroAviso(n) {
  return '$' + (Number(n) || 0).toLocaleString('es-MX', { maximumFractionDigits: 0 });
}

function revisarPedidosSW() {
  return caches.open('bonta-avisos').then(function (c) {
    return c.match('./__avisos_config').then(function (r) { return r ? r.json() : null; }).then(function (cfg) {
      if (!cfg || !cfg.api || !cfg.token) return;
      if (self.Notification && Notification.permission !== 'granted') return;
      return fetch(cfg.api, {
        method: 'POST',
        body: JSON.stringify({ accion: 'negocio', token: cfg.token, datos: { fn: 'inicioResumenApp', args: [] } }),
        redirect: 'follow'
      }).then(function (r) { return r.text(); }).then(function (txt) {
        var j; try { j = JSON.parse(txt); } catch (x) { return; }
        if (!j || !j.ok) return;
        var d = j.resultado || {};
        var movs = [];
        (d.pendientes || []).forEach(function (x) {
          movs.push({ clave: String(x.id) + '|' + (x.estado || 'Por cobrar'), titulo: '🛎️ Nuevo pedido en Bonta', cuerpo: 'Folio ' + x.id + ' · ' + (x.cliente || 'Cliente') + ' · ' + dineroAviso(x.total) + (x.estado ? ' · ' + x.estado : '') });
        });
        (d.recientes || []).forEach(function (x) {
          movs.push({ clave: String(x.id) + '|Pagado', titulo: '💰 Cobro registrado en Bonta', cuerpo: 'Folio ' + x.id + ' · ' + (x.cliente || 'Cliente') + ' · ' + dineroAviso(x.total) + (x.forma ? ' · ' + x.forma : '') });
        });
        var vistos = cfg.vistos || [];
        var nuevos = movs.filter(function (m) { return vistos.indexOf(m.clave) < 0; });
        var promesas = [];
        if (nuevos.length > 3) {
          promesas.push(self.registration.showNotification('🔔 Movimientos nuevos en Bonta', {
            body: nuevos.length + ' compras/movimientos nuevos. Toca para abrir el PDV.',
            tag: 'bonta-movimientos', icon: ICONO, badge: ICONO, data: { url: 'pedidos.html' }
          }));
        } else {
          nuevos.forEach(function (m) {
            promesas.push(self.registration.showNotification(m.titulo, {
              body: m.cuerpo, tag: 'bonta-' + m.clave, icon: ICONO, badge: ICONO, data: { url: 'pedidos.html' }
            }));
          });
        }
        cfg.vistos = vistos.concat(nuevos.map(function (m) { return m.clave; })).slice(-200);
        promesas.push(c.put('./__avisos_config', new Response(JSON.stringify(cfg), { headers: { 'Content-Type': 'application/json' } })));
        return Promise.all(promesas);
      });
    });
  }).catch(function () { /* sin conexión o sin sesión: se reintenta en la siguiente sincronización */ });
}

self.addEventListener('periodicsync', function (e) {
  if (e.tag === 'bonta-pedidos') e.waitUntil(revisarPedidosSW());
});
