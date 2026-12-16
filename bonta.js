/* bonta.js — comunica las pantallas con la API de Bonta y emula google.script.run.
   Las pantallas siguen escritas igual; este archivo manda cada llamada a la API con la sesión del usuario.
   La sesión vive en localStorage (bonta_sesion) y se queda abierta hasta que el
   usuario cierra sesión en el panel o el servidor la rechaza (SESION/DEBE_CAMBIAR);
   ya no caduca sola a las 12 horas en el navegador. */
(function () {
  var API = ''; try { API = localStorage.getItem('bonta_api') || ''; } catch (e) {}
  function leerToken() { try { var s = JSON.parse(localStorage.getItem('bonta_sesion') || 'null'); return s && s.token ? s.token : ''; } catch (e) { return ''; } }
  function irLogin(borrarSesion) {
    if (borrarSesion !== false) { try { localStorage.removeItem('bonta_sesion'); } catch (e) {} }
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
    document.body.insertBefore(b, document.body.firstChild);
  });
})();
