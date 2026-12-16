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
  var PUSH_API_URL = 'https://script.google.com/macros/s/AKfycbxcJETuRZHIAhREQJydJme91wZJIC14bJsrMe4ObkzVSZSJLNFWD8oJD81WZutae_G-/exec';
  var messaging = null;
  var registrando = false;
  function sesion() { try { return localStorage.getItem('bonta_sesion') || ''; } catch (e) { return ''; } }
  function usuarioActual() {
    try {
      var u = localStorage.getItem('bonta_usuario') || localStorage.getItem('bonta_nombre') || '';
      if (u) return u.slice(0, 80);
      var s = document.getElementById('iSaludo');
      if (s && s.textContent) {
        var n = s.textContent.replace(/^Hola,?\s*/i, '').trim();
        if (n) return n.slice(0, 80);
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
      localStorage.setItem('bonta_avisos_vistos', JSON.stringify(vistos.slice(-300)));
      if (typeof window.guardarConfigAvisos === 'function') window.guardarConfigAvisos();
    } catch (e) {}
  }
  function obtenerMessaging() {
    if (messaging) return messaging;
    if (!window.firebase || !firebase.initializeApp || !firebase.messaging) throw new Error('Firebase no cargo');
    if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG);
    messaging = firebase.messaging();
    messaging.onMessage(function (payload) {
      var d = (payload && payload.data) || {};
      var titulo = d.title || (payload.notification && payload.notification.title) || 'Nuevo pedido Bonta';
      var cuerpo = d.body || (payload.notification && payload.notification.body) || 'Hay un pedido nuevo en el PDV';
      marcarVisto(d);
      if (typeof window.mostrarAviso === 'function') {
        window.mostrarAviso(titulo, cuerpo, 'bonta-' + (d.clave || d.idPedido || d.folio || 'pedido'));
      } else if ('Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
        navigator.serviceWorker.ready.then(function (r) {
          r.showNotification(titulo, { body: cuerpo, icon: 'icon.svg', tag: d.tag || 'bonta-pedido', data: { url: d.url || './index.html' } });
        });
      }
      if (typeof window.cargar === 'function') window.cargar();
    });
    return messaging;
  }
  function actualizarBoton() {
    var b = document.getElementById('bNotificaciones');
    if (!b) return;
    if ('Notification' in window && Notification.permission === 'granted') {
      var ok = false;
      try { ok = !!localStorage.getItem('bonta_push_registrado'); } catch (e) {}
      b.textContent = ok ? '\uD83D\uDD14 Notificaciones activas (push)' : '\uD83D\uDD14 Notificaciones activas';
    }
  }
  async function registrarToken() {
    if (registrando) return false;
    registrando = true;
    try {
      if (!('Notification' in window) || Notification.permission !== 'granted') return false;
      if (!sesion()) return false;
      if (!('serviceWorker' in navigator)) return false;
      var reg = await navigator.serviceWorker.ready;
      try { await reg.update(); } catch (e) {}
      var m = obtenerMessaging();
      var token = await m.getToken({ vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
      if (!token) return false;
      var resp = await fetch(PUSH_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'registrarPushToken', tokenFCM: token, dispositivo: dispositivo(), usuario: usuarioActual(), sesion: sesion() })
      });
      var j = await resp.json().catch(function () { return null; });
      if (j && j.ok) {
        try { localStorage.setItem('bonta_push_registrado', new Date().toISOString()); } catch (e) {}
        actualizarBoton();
        return true;
      }
      console.warn('Push: no se pudo registrar el token', j);
      return false;
    } catch (e) {
      console.warn('Push FCM:', e);
      return false;
    } finally { registrando = false; }
  }
  window.BontaPush = { activar: registrarToken, registrarToken: registrarToken };
  if (typeof window.activarNotificaciones === 'function' && !window.activarNotificaciones.__bontaPush) {
    var original = window.activarNotificaciones;
    var envuelta = async function () {
      await original();
      if ('Notification' in window && Notification.permission === 'granted') {
        var ok = await registrarToken();
        if (!ok) alert('Notificaciones activadas en este telefono, pero el registro push no se completo. Revisa tu conexion, inicia sesion y toca de nuevo el boton.');
        actualizarBoton();
      }
    };
    envuelta.__bontaPush = true;
    window.activarNotificaciones = envuelta;
  }
  function alCargar() {
    actualizarBoton();
    if ('Notification' in window && Notification.permission === 'granted' && sesion()) {
      try { obtenerMessaging(); } catch (e) {}
      registrarToken();
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', alCargar);
  else alCargar();
})();
