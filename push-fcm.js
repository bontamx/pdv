// Bonta PDV - Avisos push con Firebase Cloud Messaging (multi-dispositivo).
// Cada telefono registra SU token asociado al usuario en sesion; el servidor
// avisa a TODOS los tokens activos (los 8 telefonos). Configuracion publica.
(function () {
  'use strict';
  var FIREBASE_CONFIG = {
    apiKey: 'AIzaSyCi_oRwqA8RzHOd5Ug_uURcLuUv8flRlBo',
    authDomain: 'bonta-pdv.firebaseapp.com',
    projectId: 'bonta-pdv',
    storageBucket: 'bonta-pdv.firebasestorage.app',
    messagingSenderId: '413449760007',
    appId: '1:413449760007:web:a9d9b62cdafa7327bb29a2'
  };
  var VAPID_KEY = 'BLXrLFi83m5iDUOiY8ARb1iaIy-Dunu8nvDq3YE8rKXpmiVGtkYLUuGI_XHiqfbkc3ykdJD_b353M2nf-jEmMhM';
  var PUSH_API_URL = 'https://script.google.com/macros/s/AKfycbzbEJe-kN-B_WdNdz2Wuz7QgJMkWUb5UB5jXNqWaMJtWHjaJTFxm5pmJknXlsMvB73z-w/exec';
  var messaging = null;
  var registrando = null; // promesa en curso: toques repetidos esperan la misma, no fallan
  // La sesion del PDV se guarda como JSON {token, usuario:{nombre,correo}}.
  function sesionDatos() {
    try {
      var raw = localStorage.getItem('bonta_sesion') || '';
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (s && s.token) return s;
      if (typeof s === 'string' && s) return { token: s };
      return null;
    } catch (e) {
      try { var r = localStorage.getItem('bonta_sesion'); return r ? { token: r } : null; } catch (x) { return null; }
    }
  }
  function usuarioActual() {
    var s = sesionDatos();
    if (s && s.usuario) {
      var n = s.usuario.nombre || s.usuario.correo || '';
      if (n) return String(n).slice(0, 80);
    }
    try {
      var el = document.getElementById('iSaludo');
      if (el && el.textContent) {
        var t = el.textContent.replace(/^Hola,?\s*/i, '').trim();
        if (t) return t.slice(0, 80);
      }
    } catch (e) {}
    return 'PDV';
  }
  function dispositivo() {
    var id = '';
    try {
      id = localStorage.getItem('bonta_push_dispositivo') || '';
      if (!id) {
        id = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'disp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
        localStorage.setItem('bonta_push_dispositivo', id);
      }
    } catch (e) { id = 'disp-sin-id'; }
    var ua = navigator.userAgent || '';
    var etiqueta = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : 'Web';
    etiqueta += /Chrome/i.test(ua) ? ' Chrome' : /Safari/i.test(ua) ? ' Safari' : '';
    return id + ' \u00b7 ' + etiqueta;
  }
  // Marca el pedido como ya avisado para que la revision local de 45 s
  // (y el service worker) no repitan la misma notificacion.
  function marcarVisto(datos) {
    try {
      var ids = [datos.idPedido, datos.folio].filter(Boolean);
      var estados = ['Por cobrar', 'Por aceptar', 'Borrador', 'Revisar', 'Registrado', 'Pendiente'];
      var vistos = [];
      try { vistos = JSON.parse(localStorage.getItem('bonta_avisos_vistos') || '[]'); } catch (e) {}
      if (!Array.isArray(vistos)) vistos = [];
      ids.forEach(function (id) {
        estados.forEach(function (est) {
          var c = id + '|' + est;
          if (vistos.indexOf(c) < 0) vistos.push(c);
        });
      });
      if (datos.clave && vistos.indexOf(datos.clave) < 0) vistos.push(datos.clave);
      vistos = vistos.slice(-300);
      localStorage.setItem('bonta_avisos_vistos', JSON.stringify(vistos));
      if (window.caches) {
        caches.open('bonta-avisos').then(function (c) {
          return c.match('./__avisos_config').then(function (r) { return r ? r.json() : null; }).then(function (cfg) {
            if (!cfg) return;
            cfg.vistos = vistos;
            return c.put('./__avisos_config', new Response(JSON.stringify(cfg), { headers: { 'Content-Type': 'application/json' } }));
          });
        }).catch(function () {});
      }
    } catch (e) {}
  }
  function obtenerMessaging() {
    if (messaging) return messaging;
    if (!window.firebase || !firebase.initializeApp || !firebase.messaging) throw new Error('Firebase no cargo');
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    messaging = firebase.messaging();
    // Primer plano: mostrar una sola vez (mismo tag que el aviso local) y
    // refrescar el panel; marcarVisto evita el duplicado de los 45 s.
    messaging.onMessage(function (payload) {
      var d = (payload && payload.data) || {};
      var titulo = d.title || (payload.notification && payload.notification.title) || 'Nuevo pedido Bonta';
      var cuerpo = d.body || (payload.notification && payload.notification.body) || 'Hay un pedido nuevo en el PDV';
      marcarVisto(d);
      if ('Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
        navigator.serviceWorker.ready.then(function (r) {
          r.showNotification(titulo, {
            body: cuerpo,
            icon: 'https://bontamx.github.io/bonta.mx/icon-192.png',
            tag: d.tag || ('bonta-' + (d.clave || d.idPedido || d.folio || 'pedido')),
            vibrate: [200, 100, 200],
            data: { url: d.url || './index.html' }
          });
        }).catch(function () {});
      }
      try { window.dispatchEvent(new Event('bonta:visible')); } catch (e) {}
    });
    return messaging;
  }
  function actualizarBoton() {
    var b = document.getElementById('bNotificaciones');
    if (!b) return;
    if ('Notification' in window && Notification.permission === 'granted') {
      var ok = false;
      try { ok = !!localStorage.getItem('bonta_push_registrado'); } catch (e) {}
      if (ok) b.textContent = '\uD83D\uDD14 Notificaciones activas (push)';
    }
  }
  function registrarToken(forzarNuevo) {
    if (registrando) return registrando; // candado: compartir, nunca falso fallo
    registrando = registrarTokenInterno(forzarNuevo).finally(function(){ registrando = null; });
    return registrando;
  }
  async function registrarTokenInterno(forzarNuevo) {
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return false;
      var s = sesionDatos() || {};
      var ident=null; try{ident=JSON.parse(localStorage.getItem('bonta_push_identidad')||'null');}catch(e){}
      if(!s.usuario && ident) s.usuario=ident;
      if (!s.usuario || !s.usuario.correo) return false; // identidad guardada al entrar; push no depende de sesion vigente
      if (!('serviceWorker' in navigator)) return false;
      var reg = await navigator.serviceWorker.ready; // SW existente, alcance /pdv/
      try { await reg.update(); } catch (e) {}
      var m = obtenerMessaging();
      if (forzarNuevo && m.deleteToken) { try { await m.deleteToken(); } catch (e) {} }
      var token = await m.getToken({ vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
      if (!token) return false;
      // Idempotente: mismo token+correo ya confirmado por servidor = no reenviar.
      var huella = token.slice(-24) + '|' + s.usuario.correo;
      try {
        if (!forzarNuevo && localStorage.getItem('bonta_push_huella') === huella) { actualizarBoton(); return true; }
      } catch (e) {}
      var resp = await fetch(PUSH_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'push_registrar', push: { token: token, dispositivo: dispositivo(), correo: s.usuario.correo } })
      });
      var j = await resp.json().catch(function () { return null; });
      if (j && j.ok) {
        try { localStorage.setItem('bonta_push_registrado', new Date().toISOString()); localStorage.setItem('bonta_push_huella', huella); } catch (e) {}
        actualizarBoton();
        return true;
      }
      console.warn('Push: no se pudo registrar el token', j);
      return false;
    } catch (e) {
      console.warn('Push FCM:', e);
      return false;
    }
  }
  window.BontaPush = { activar: registrarToken, registrarToken: registrarToken };
  // El boton ya pide permiso y activa avisos locales (index.html); aqui solo
  // esperamos ese permiso y registramos el token FCM de este telefono.
  function alTocarBoton() {
    var intentos = 0;
    var t = setInterval(function () {
      intentos++;
      if ('Notification' in window && Notification.permission === 'granted') {
        clearInterval(t);
        registrarToken(false).then(function (ok) {
          if (!ok) alert('Notificaciones activadas en este telefono, pero el registro push no se completo. Revisa tu conexion, inicia sesion y toca de nuevo el boton.');
          actualizarBoton();
        });
      } else if (('Notification' in window && Notification.permission === 'denied') || intentos > 120) {
        clearInterval(t);
      }
    }, 500);
  }
  // Evita que Chrome/Android borre datos del sitio (y con eso la
  // suscripcion push) por falta de uso o presion de almacenamiento.
  function pedirPersistencia() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persisted().then(function (ya) {
          if (!ya) return navigator.storage.persist();
        }).catch(function () {});
      }
    } catch (e) {}
  }
  // Si el permiso cambia o la app vuelve a primer plano, re-registrar:
  // token rotado se cura solo sin que el usuario toque el boton.
  function vigilarPermiso() {
    try {
      if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'notifications' }).then(function (st) {
          st.onchange = function () {
            actualizarBoton();
            if (st.state === 'granted') { pedirPersistencia(); registrarToken(); }
          };
        }).catch(function () {});
      }
    } catch (e) {}
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        registrarToken();
      }
    });
  }
  function alCargar() {
    var b = document.getElementById('bNotificaciones');
    if (b && !b.__bontaPush) { b.__bontaPush = true; b.addEventListener('click', alTocarBoton); }
    actualizarBoton();
    pedirPersistencia();
    vigilarPermiso();
    if ('Notification' in window && Notification.permission === 'granted') {
      try { obtenerMessaging(); } catch (e) {}
      registrarToken(); // token rotado o cambio de usuario: re-registra solo
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alCargar);
  else alCargar();
})();
