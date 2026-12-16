/* bonta.js — comunica las pantallas con la API de Bonta y emula google.script.run.
   Las pantallas siguen escritas igual; este archivo manda cada llamada a la API con la sesión del usuario.
   La sesión vive en localStorage (bonta_sesion) y se queda abierta hasta que el
   usuario cierra sesión en el panel o el servidor la rechaza (SESION/DEBE_CAMBIAR);
   ya no caduca sola a las 12 horas en el navegador. */
(function () {
  var API = ''; try { API = localStorage.getItem('bonta_api') || ''; } catch (e) {}
  function leerToken() { try { var s = JSON.parse(localStorage.getItem('bonta_sesion') || 'null'); return s && s.token ? s.token : ''; } catch (e) { return ''; } }
  function irLogin(borrarSesion) {
    if (borrarSesion !== false) { try { localStorage.removeItem('bonta_sesion'); } catch (e) {} try { if (window.caches) caches.delete('bonta-avisos'); } catch (e) {} }
    location.replace('index.html');
  }
  if (!leerToken()) irLogin();
  else if (!API) irLogin(false); /* falta configurar la API: no se borra la sesión guardada */

  /* App instalable: manifest, color de tema y service worker también en las
     pantallas internas, no solo en el panel. */
  try {
    var head = document.head || document.documentElement;
    if (!document.querySelector('link[rel="manifest"]')) {
      var lm = document.createElement('link'); lm.rel = 'manifest'; lm.href = 'manifest.webmanifest'; head.appendChild(lm);
    }
    if (!document.querySelector('meta[name="theme-color"]')) {
      var mt = document.createElement('meta'); mt.name = 'theme-color'; mt.content = '#7F5C0E'; head.appendChild(mt);
    }
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { /* sin SW la app sigue funcionando */ });
      });
    }
  } catch (e) {}

  /* Al regresar con el botón atrás, Chrome puede restaurar esta pantalla desde
     su caché de historial sin volver a ejecutar el script. Si en ese momento ya
     no hay sesión (cierre explícito), se vuelve al acceso; si la hay, la
     pantalla se queda como estaba. */
  window.addEventListener('pageshow', function (e) {
    if (e.persisted && !leerToken()) irLogin();
  });

  /* ---------- notificaciones de pedidos/cobros nuevos ----------
   Revisión continua cada 45 s mientras la app esté abierta o en segundo plano
   (Chrome puede espaciar temporizadores en segundo plano), sin duplicar avisos:
   los folios ya vistos se guardan en localStorage, compartidos con el panel. */
var AVISOS_CLAVE = 'bonta_avisos_vistos';
function avisosVistos() { try { return JSON.parse(localStorage.getItem(AVISOS_CLAVE) || 'null'); } catch (e) { return null; } }
function guardarVistos(v) { try { localStorage.setItem(AVISOS_CLAVE, JSON.stringify(v.slice(-200))); } catch (e) {} }
function dineroAviso(n) { return '$' + (Number(n) || 0).toLocaleString('es-MX', { maximumFractionDigits: 0 }); }
function guardarConfigAvisos() { try { if (!window.caches || !('Notification' in window) || Notification.permission !== 'granted') return; var t = leerToken(); if (!t) return; var cfg = { api: API, token: t, vistos: avisosVistos() || [] }; caches.open('bonta-avisos').then(function (c) { return c.put('./__avisos_config', new Response(JSON.stringify(cfg), { headers: { 'Content-Type': 'application/json' } })); }).catch(function () {}); } catch (e) {} }
function mostrarAviso(titulo, cuerpo, tag) { if (!('Notification' in window) || Notification.permission !== 'granted') return; var opts = { body: cuerpo, tag: tag, icon: 'https://bontamx.github.io/bonta.mx/icon-192.png', badge: 'https://bontamx.github.io/bonta.mx/icon-192.png', data: { url: 'pedidos.html' } }; if (navigator.serviceWorker && navigator.serviceWorker.ready) { navigator.serviceWorker.ready.then(function (reg) { return reg.showNotification(titulo, opts); }).catch(function () { try { new Notification(titulo, opts); } catch (e) {} }); } else { try { new Notification(titulo, opts); } catch (e) {} } }
function fusionarVistosSW() { if (!window.caches) return Promise.resolve(); return caches.open('bonta-avisos').then(function (c) { return c.match('./__avisos_config'); }).then(function (r) { return r ? r.json() : null; }).then(function (cfg) { if (cfg && cfg.vistos && cfg.vistos.length) { var v = avisosVistos(); if (v) { var cambio = false; cfg.vistos.forEach(function (k) { if (v.indexOf(k) < 0) { v.push(k); cambio = true; } }); if (cambio) guardarVistos(v); } } }).catch(function () {}); }
function revisarNuevos(d) { if (!d) return; fusionarVistosSW().then(function () { revisarNuevosInterno(d); }); }
function revisarNuevosInterno(d) { if (!d) return; var movs = []; (d.pendientes || []).forEach(function (x) { movs.push({ clave: String(x.id) + '|' + (x.estado || 'Por cobrar'), titulo: '🛎️ Nuevo pedido en Bonta', cuerpo: 'Folio ' + x.id + ' · ' + (x.cliente || 'Cliente') + ' · ' + dineroAviso(x.total) + (x.estado ? ' · ' + x.estado : '') }); }); (d.recientes || []).forEach(function (x) { movs.push({ clave: String(x.id) + '|Pagado', titulo: '💰 Cobro registrado en Bonta', cuerpo: 'Folio ' + x.id + ' · ' + (x.cliente || 'Cliente') + ' · ' + dineroAviso(x.total) + (x.forma ? ' · ' + x.forma : '') }); }); var vistos = avisosVistos(); if (!vistos) { guardarVistos(movs.map(function (m) { return m.clave; })); guardarConfigAvisos(); return; } var nuevos = movs.filter(function (m) { return vistos.indexOf(m.clave) < 0; }); if (nuevos.length) { if (nuevos.length > 3) mostrarAviso('🔔 Movimientos nuevos en Bonta', nuevos.length + ' compras/movimientos nuevos. Toca para abrir el PDV.', 'bonta-movimientos'); else nuevos.forEach(function (m) { mostrarAviso(m.titulo, m.cuerpo, 'bonta-' + m.clave); }); guardarVistos(vistos.concat(nuevos.map(function (m) { return m.clave; }))); } guardarConfigAvisos(); }
function registrarSync() { try { if (!navigator.serviceWorker || !navigator.serviceWorker.ready) return; navigator.serviceWorker.ready.then(function (reg) { if (reg.periodicSync) return reg.periodicSync.register('bonta-pedidos', { minInterval: 60 * 60 * 1000 }); }).catch(function () {}); } catch (e) {} }
var revisandoAvisos = false, fallosAvisos = 0, intervaloAvisos = null;
function revisarPedidos() { if (revisandoAvisos || !leerToken() || !API) return; revisandoAvisos = true; llamar('inicioResumenApp', []).then(function (d) { fallosAvisos = 0; revisarNuevos(d); }).catch(function () { fallosAvisos++; if (fallosAvisos >= 5 && intervaloAvisos) { clearInterval(intervaloAvisos); intervaloAvisos = null; } }).then(function () { revisandoAvisos = false; }); }
if (leerToken() && API) { setTimeout(revisarPedidos, 5000); intervaloAvisos = setInterval(revisarPedidos, 45000); document.addEventListener('visibilitychange', function () { if (!document.hidden) { fallosAvisos = 0; if (!intervaloAvisos) intervaloAvisos = setInterval(revisarPedidos, 45000); revisarPedidos(); } }); window.addEventListener('pageshow', function (e) { if (e.persisted && leerToken()) revisarPedidos(); }); window.addEventListener('online', revisarPedidos); if ('Notification' in window && Notification.permission === 'granted') { guardarConfigAvisos(); registrarSync(); } }
function llamar(fn, args) {
    return fetch(API, { method: 'POST', body: JSON.stringify({ accion: 'negocio', token: leerToken(), datos: { fn: fn, args: args } }), redirect: 'follow' })
      .then(function (r) { return r.text(); }, function () { throw new Error('No se pudo conectar con el servidor. Revisa tu internet e intenta de nuevo.'); })
      .then(function (txt) {
        var j; try { j = JSON.parse(txt); } catch (x) { throw new Error('El servidor respondió algo inesperado. Intenta de nuevo.'); }
        if (j && j.ok) return j.resultado;
        var e = new Error((j && j.error) || 'No se pudo completar la acción.'); e.codigo = j && j.codigo; throw e;
      });
  }
  function runner(ok, fallo) {
    return new Proxy({}, { get: function (_, nombre) {
      if (nombre === 'withSuccessHandler') return function (f) { return runner(f, fallo); };
      if (nombre === 'withFailureHandler') return function (f) { return runner(ok, f); };
      return function () {
        var args = Array.prototype.slice.call(arguments);
        llamar(String(nombre), args).then(function (r) { if (ok) ok(r); }, function (e) {
          if (e && (e.codigo === 'SESION' || e.codigo === 'DEBE_CAMBIAR')) { irLogin(); return; }
          if (fallo) fallo(e); else console.error(e);
        });
      };
    } });
  }
  /* Cerrar una pantalla reemplaza su entrada en el historial por el panel:
     así el botón regresar no vuelve a la venta/ejecución ya terminada ni
     apila paneles, y la sesión abierta se mantiene. */
  window.google = { script: { run: runner(null, null), host: { close: function () { location.replace('index.html'); } } } };

  document.addEventListener('DOMContentLoaded', function () {
    var b = document.createElement('div');
    b.style.cssText = 'position:sticky;top:0;z-index:50;background:#222;padding:10px 12px;margin:-12px -12px 10px';
    b.innerHTML = '<a href="index.html" style="color:#fff;text-decoration:none;font-weight:bold;font-size:15px">\u2190 Inicio \u00b7 Bonta</a>';
    b.querySelector('a').addEventListener('click', function (e) {
      e.preventDefault();
      location.replace('index.html');
    });
    var bn = document.createElement('button'); bn.type = 'button'; bn.style.cssText = 'float:right;background:#7F5C0E;color:#fff;border:0;border-radius:8px;padding:6px 10px;font-size:13px;font-weight:bold;cursor:pointer'; function pintarBotonNotif() { bn.textContent = !('Notification' in window) ? '🔕 Sin notificaciones' : Notification.permission === 'granted' ? '🔔 Notificaciones activadas' : Notification.permission === 'denied' ? '🔕 Notificaciones bloqueadas' : '🔔 Activar notificaciones'; } pintarBotonNotif(); bn.addEventListener('click', function () { if (!('Notification' in window)) return; Notification.requestPermission().then(function (p) { pintarBotonNotif(); if (p === 'granted') { guardarConfigAvisos(); registrarSync(); mostrarAviso('🔔 Notificaciones de Bonta activadas', 'Te avisaremos cuando haya pedidos o cobros nuevos.', 'bonta-activadas'); revisarPedidos(); } }).catch(function () { pintarBotonNotif(); }); }); b.appendChild(bn);
    document.body.insertBefore(b, document.body.firstChild);
  });
})();
