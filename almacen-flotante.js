/* Almacén PDV flotante — botón fijo de existencias en tiempo real.
   Incluir en venta.html, pedidos.html, cancelar.html, conteo.html,
   marketing.html, cocina.html y usuarios.html antes de </body>:
     <script src="almacen-flotante.js?v=1"></script>
   Solo lectura, todos los roles con sesión. No navega ni recarga:
   abre un modal sobre la pantalla actual, así la captura en curso
   (ej. una venta a medias) queda intacta al cerrar.
   Reutiliza almacenPDVApp (solo lectura) y cae a listarConteoApp. */
(function () {
  'use strict';
  if (window.__bontaAlmacenFlotante) return;
  window.__bontaAlmacenFlotante = true;

  function sesion() {
    try { var s = JSON.parse(localStorage.getItem('bonta_sesion') || 'null'); return s && s.token ? s.token : ''; }
    catch (e) { return ''; }
  }
  function apiUrl() { try { return localStorage.getItem('bonta_api') || ''; } catch (e) { return ''; } }
  if (!sesion() || !apiUrl()) return; /* sin sesión no aparece */

  var css = document.createElement('style');
  css.textContent =
    '#almFab{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:9000;width:auto;margin:0;padding:14px 18px;border:0;border-radius:999px;background:#7F5C0E;color:#fff;box-shadow:0 6px 20px rgba(42,30,22,.35);font-size:16px;font-weight:bold;cursor:pointer;font-family:Arial,Helvetica,sans-serif}' +
    '#almFab:active{transform:scale(.97)}' +
    '#almOverlay{position:fixed;inset:0;z-index:9500;background:rgba(42,30,22,.55);display:none;font-family:Arial,Helvetica,sans-serif}' +
    '#almOverlay.abierto{display:block}' +
    '#almPanel{position:absolute;left:0;right:0;bottom:0;top:6%;max-width:520px;margin:0 auto;background:#FFF8E1;border-radius:18px 18px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom));overflow-y:auto;-webkit-overflow-scrolling:touch;color:#222}' +
    '#almPanel h2{margin:0 0 4px;font-size:19px;color:#2A1E16}' +
    '#almCerrar{position:sticky;top:0;float:right;width:auto;margin:0;padding:10px 16px;border:0;background:#2A1E16;color:#fff;border-radius:999px;font-weight:bold;cursor:pointer}' +
    '.almTop{display:flex;gap:8px;align-items:center;margin-top:10px}' +
    '.almTop input{flex:1;padding:13px;border:1px solid #bbb;border-radius:9px;font-size:16px;background:#fff}' +
    '.almTop button{width:auto;margin:0;padding:12px 16px;border:0;border-radius:10px;background:#7F5C0E;color:#fff;font-weight:bold;cursor:pointer}' +
    '.almMeta{color:#5A4A3C;font-size:13px;margin:8px 0}' +
    '.almCard{background:#fff;border:1px solid #EFC86D;border-radius:12px;padding:12px 14px;margin-top:10px}' +
    '.almCard .fila{display:flex;justify-content:space-between;align-items:baseline;gap:10px}' +
    '.almNom{font-weight:bold;color:#2A1E16}.almCant{font-size:22px;font-weight:bold;color:#7F5C0E;white-space:nowrap}' +
    '.almSub{color:#5A4A3C;font-size:13px;margin-top:3px}.almWarn{color:#b00020;font-weight:bold}' +
    '.almCero{opacity:.62}.almCero .almCant{color:#b00020}' +
    'body.almBloqueado{overflow:hidden}';
  document.head.appendChild(css);

  var fab = document.createElement('button');
  fab.type = 'button'; fab.id = 'almFab'; fab.textContent = '📦 Existencias';
  fab.setAttribute('aria-label', 'Ver existencias del almacén PDV');
  document.body.appendChild(fab);

  var overlay = document.createElement('div');
  overlay.id = 'almOverlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Almacén PDV en tiempo real');
  overlay.innerHTML =
    '<div id="almPanel">' +
    '<button type="button" id="almCerrar">✕ Cerrar</button>' +
    '<h2>📦 Almacén PDV</h2>' +
    '<div class="almMeta">Existencias en tiempo real. Solo lectura; al cerrar vuelves a donde estabas.</div>' +
    '<div class="almTop"><input id="almFBuscar" type="search" placeholder="Buscar producto... (ej. tortellini)" autocomplete="off">' +
    '<button type="button" id="almFActualizar">↻</button></div>' +
    '<div class="almMeta" id="almFMeta"></div><div id="almFLista"></div></div>';
  document.body.appendChild(overlay);

  var $ = function (id) { return document.getElementById(id); };
  var productos = [], cargando = false, hora = '', focoPrevio = null;

  function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  function api(fn) {
    return fetch(apiUrl(), {
      method: 'POST', redirect: 'follow',
      body: JSON.stringify({ accion: 'negocio', token: sesion(), datos: { fn: fn, args: [] } })
    }).then(function (r) { return r.text(); }).then(function (txt) {
      var j; try { j = JSON.parse(txt); } catch (x) { throw new Error('El servidor respondió algo inesperado.'); }
      if (j && j.ok) return j;
      var e = new Error((j && j.error) || 'No se pudo completar la acción.'); e.codigo = j && j.codigo; throw e;
    });
  }

  function pintar() {
    var q = $('almFBuscar').value.trim().toLowerCase(), l = $('almFLista'); l.innerHTML = '';
    var total = 0, descuadres = 0;
    productos.forEach(function (p) { total += Number(p.sistema) || 0; if (Number(p.sistema) !== Number(p.lotes)) descuadres++; });
    $('almFMeta').textContent = productos.length + ' productos · ' + total + ' piezas en sistema' +
      (descuadres ? ' · ⚠ ' + descuadres + ' con descuadre lotes/sistema' : ' · sin descuadres') +
      (hora ? ' · actualizado ' + hora : '');
    productos.filter(function (p) { return !q || String(p.nombre).toLowerCase().indexOf(q) !== -1; })
      .forEach(function (p) {
        var sis = Number(p.sistema) || 0, lot = Number(p.lotes) || 0, desc = sis !== lot;
        var d = document.createElement('div'); d.className = 'almCard' + (sis === 0 ? ' almCero' : '');
        d.innerHTML = '<div class="fila"><span class="almNom">' + esc(p.nombre) + '</span><span class="almCant">' + sis + '</span></div>' +
          '<div class="almSub">Sistema: <b>' + sis + '</b> · En lotes: ' + lot +
          (desc ? ' · <span class="almWarn">⚠ no cuadra con el sistema</span>' : '') +
          (sis === 0 ? ' · <span class="almWarn">sin existencia</span>' : '') + '</div>';
        l.appendChild(d);
      });
    if (!l.children.length) l.innerHTML = '<div class="almCard">No hay productos que coincidan.</div>';
  }

  function cargar() {
    if (cargando) { pintar(); return; }
    cargando = true;
    $('almFActualizar').disabled = true; $('almFMeta').textContent = 'Cargando existencias...';
    api('almacenPDVApp').catch(function (e) {
      if (e && (e.codigo === 'SESION' || e.codigo === 'DEBE_CAMBIAR')) throw e;
      return api('listarConteoApp');
    }).then(function (r) {
      var d = r.resultado || {};
      productos = (d.productos || []).slice().sort(function (a, b) { return String(a.nombre).localeCompare(String(b.nombre), 'es'); });
      hora = new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      pintar();
    }).catch(function (e) {
      $('almFMeta').textContent = '';
      $('almFLista').innerHTML = '<div class="almCard"><span class="almWarn">No pude cargar el almacén:</span> ' + esc(e.message) + '</div>';
    }).then(function () { cargando = false; $('almFActualizar').disabled = false; });
  }

  function abrir() {
    focoPrevio = document.activeElement;
    overlay.className = 'abierto';
    document.body.className += ' almBloqueado';
    cargar();
    setTimeout(function () { $('almFBuscar').focus(); }, 60);
  }
  function cerrar() {
    overlay.className = '';
    document.body.className = document.body.className.replace(/\s*almBloqueado/g, '');
    if (focoPrevio && focoPrevio.focus) focoPrevio.focus();
  }

  fab.addEventListener('click', abrir);
  $('almCerrar').addEventListener('click', cerrar);
  overlay.addEventListener('click', function (e) { if (e.target === overlay) cerrar(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && overlay.className === 'abierto') cerrar(); });
  $('almFBuscar').addEventListener('input', pintar);
  $('almFActualizar').addEventListener('click', cargar);
})();
