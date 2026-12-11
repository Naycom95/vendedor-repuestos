/* Vendedor de Repuestos — app de venta en el celular para el ERP Repuestos (Excel).
   Funciona sin internet. Los datos quedan solo en este celular (localStorage).
   Catálogo: archivo .json que genera el ERP (ENVIAR CATÁLOGO AL CELULAR).
   Ventas y cobros: archivo .txt que se importa en el ERP (IMPORTAR VENTAS DEL CELULAR).
   Por internet: botón SINCRONIZAR (buzón en una hoja de Google del dueño; mismos formatos). */
'use strict';
const APP_VER = '1.4.0';
const KEY = 'erpcel_v1';
const LISTAS = ['PÚBLICO', 'TALLER', 'MAYORISTA'];
const PAGOS = ['EFECTIVO', 'QR', 'TRANSFERENCIA', 'CRÉDITO'];
const CREDITO = 'CRÉDITO';

// ------------------------------------------------------------------ estado
let S = cargar();
let CAT = null;          // catálogo indexado
let vista = 'vender';
let carrito = nuevoCarrito();
let ultimaBusqueda = '';

function estadoVacio() {
  return { ver: 1, cat: null, seqNM: 1, seqCM: 1, seqPM: 1, seqGM: 1, ventas: [], cobros: [], clientesNuevos: [], pedidos: [], gastos: [], pedCambios: {},
           ajustes: { vendedor: '', cols: 48, escpos: true, verCostos: false }, ultEnvio: null,
           sync: { url: '', clave: '', ult: null, ultTexto: '' } };
}
function cargar() {
  try {
    const t = localStorage.getItem(KEY);
    if (t) { const o = JSON.parse(t); return Object.assign(estadoVacio(), o, { ajustes: Object.assign(estadoVacio().ajustes, o.ajustes || {}), sync: Object.assign(estadoVacio().sync, o.sync || {}) }); }
  } catch (e) { console.error(e); }
  return estadoVacio();
}
function guardar() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); return true; }
  catch (e) { aviso('No se pudo guardar en el celular: ' + e.message + '. Envíe sus ventas al ERP cuanto antes.'); return false; }
}
function nuevoCarrito() { return { cliente: 'SIN NOMBRE', pago: 'EFECTIVO', items: [], obs: '' }; }

// ------------------------------------------------------------------ utilidades
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = x => Math.round((+x + Number.EPSILON) * 100) / 100;
const bs = x => (+x || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const codNorm = s => norm(s).replace(/[^a-z0-9]/g, '');
const pad = (n, w = 6) => String(n).padStart(w, '0');
function hoyISO(d = new Date()) { return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }
function horaHM(d = new Date()) { return pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2); }
function fechaBO(iso) { if (!iso) return ''; const [y, m, d] = iso.split('-'); return d + '/' + m + '/' + y; }
function sumaDias(iso, n) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return hoyISO(d); }
function toast(m, ms = 2200) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = 'none', ms); }
function numIn(v) { return parseFloat(String(v).replace(',', '.')) || 0; }

// ------------------------------------------------------------------ modal
function modal(html, onOpen) { $('#mbox').innerHTML = html; $('#modal').classList.add('on'); if (onOpen) onOpen($('#mbox')); }
function cerrarModal() { $('#modal').classList.remove('on'); $('#mbox').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') cerrarModal(); });
function aviso(msg, titulo = 'Aviso') {
  return new Promise(res => modal(`<h3>${esc(titulo)}</h3><div style="white-space:pre-line">${esc(msg)}</div><br><button class="btn block" id="mOk">Aceptar</button>`,
    b => b.querySelector('#mOk').onclick = () => { cerrarModal(); res(); }));
}
function confirmar(msg, si = 'Sí', no = 'Cancelar', titulo = 'Confirmar') {
  return new Promise(res => modal(`<h3>${esc(titulo)}</h3><div style="white-space:pre-line">${esc(msg)}</div><br>
    <div class="row"><button class="btn sec grow" id="mNo">${esc(no)}</button><button class="btn grow" id="mSi">${esc(si)}</button></div>`,
    b => { b.querySelector('#mSi').onclick = () => { cerrarModal(); res(true); }; b.querySelector('#mNo').onclick = () => { cerrarModal(); res(false); }; }));
}

// ------------------------------------------------------------------ catálogo
function indexar() {
  CAT = null;
  if (!S.cat) return;
  const prods = S.cat.p.map(a => ({
    cod: a[0], desc: a[1], cat: a[2], sub: a[3], marca: a[4], oem: a[5], ref: a[6], veh: a[7], equiv: a[8], unidad: a[9] || 'PZA',
    fac: +a[10] || 1, stockErp: +a[11] || 0, pr: a[12] || [0, 0, 0, 0, 0, 0], pmin: +a[13] || 0, ubic: a[14] || ''
  }));
  for (const p of prods) {
    p.txt = norm([p.cod, p.desc, p.cat, p.sub, p.marca, p.oem, p.ref, p.veh, p.ubic].join(' '));
    p.cods = '|' + [p.cod, p.oem, p.ref].join(',').split(/[,;\/]/).map(codNorm).filter(x => x.length >= 3).join('|') + '|';
  }
  const porCod = new Map(prods.map(p => [p.cod.toUpperCase(), p]));
  CAT = { prods, porCod };
}
function prod(cod) { return CAT ? CAT.porCod.get(String(cod).toUpperCase()) : null; }

// ventas del celular que el ERP todavía no tiene
const pendVentas = () => S.ventas.filter(v => !v.enErp && v.estado === 'VIGENTE');
const pendCobros = () => S.cobros.filter(c => !c.enErp && c.estado === 'VIGENTE');
const pendPedidos = () => S.pedidos.filter(p => !p.enErp);
const pendGastos = () => S.gastos.filter(g => !g.enErp);
const cambiosPedEnviar = () => Object.keys(S.pedCambios).filter(n => S.pedCambios[n].enviar && !S.pedCambios[n].enviadoEn);
const ahoraTxt = (d = new Date()) => hoyISO(d) + ' ' + horaHM(d);
function totalPendientes() {
  return S.ventas.filter(v => !v.enErp).length + S.cobros.filter(c => !c.enErp).length + S.clientesNuevos.length +
    pendPedidos().length + pendGastos().length + Object.keys(S.pedCambios).filter(n => S.pedCambios[n].enviar).length;
}

function vendidoLocal(cod) {
  let b = 0;
  for (const v of pendVentas()) for (const it of v.items) if (it.cod === cod) b += it.base;
  return b;
}
function stockDisp(p) { return Math.round((p.stockErp - vendidoLocal(p.cod)) * 10000) / 10000; }
function stockTxt(p) {
  const s = stockDisp(p);
  if (p.fac <= 1) return fmtN(s) + ' ' + p.unidad;
  const ent = Math.floor(s + 1e-6), resto = Math.round((s - ent) * p.fac);
  return ent + ' ' + p.unidad + (resto > 0 ? ' + ' + resto + ' und' : '');
}
function fmtN(x) { return (Math.round(x * 100) / 100).toLocaleString('es-BO'); }

function buscar(q, max = 60) {
  if (!CAT) return [];
  q = q.trim(); if (!q) return [];
  const qn = codNorm(q), pal = norm(q).split(/\s+/).filter(Boolean);
  const exactos = [], otros = [];
  for (const p of CAT.prods) {
    if (qn.length >= 3 && p.cods.includes('|' + qn + '|')) { exactos.push(p); continue; }
    let ok = true;
    for (const w of pal) {
      if (!p.txt.includes(w) && !(w.length >= 3 && p.cods.includes(codNorm(w)))) { ok = false; break; }
    }
    if (ok) otros.push(p);
  }
  const res = exactos.concat(otros).slice(0, max);
  // equivalentes con stock de los que no tienen
  const vistos = new Set(res.map(p => p.cod));
  for (const p of res.slice()) {
    if (stockDisp(p) > 0 || !p.equiv) continue;
    for (const c of p.equiv.split(/[,;]/).map(s => s.trim()).filter(Boolean)) {
      const e = prod(c);
      if (e && !vistos.has(e.cod) && stockDisp(e) > 0) { res.push(Object.assign(Object.create(e), { _eqDe: p.cod })); vistos.add(e.cod); }
    }
  }
  return res;
}

// ------------------------------------------------------------------ clientes
function clientes() {
  const m = new Map();
  if (S.cat) for (const c of S.cat.c) m.set(c[0].toUpperCase(), { nombre: c[0], nit: c[1], tel: c[2], lista: c[3] || 'PÚBLICO', limite: +c[4] || 0, dias: +c[5] || 0, saldoErp: +c[6] || 0, dir: c[7] || '', tipo: c[8] || '' });
  for (const c of S.clientesNuevos) if (!m.has(c.nombre.toUpperCase())) m.set(c.nombre.toUpperCase(), Object.assign({ limite: 0, dias: 0, saldoErp: 0, nuevo: true }, c));
  if (!m.has('SIN NOMBRE')) m.set('SIN NOMBRE', { nombre: 'SIN NOMBRE', nit: '0', tel: '', lista: 'PÚBLICO', limite: 0, dias: 0, saldoErp: 0 });
  return m;
}
function cliente(nombre) { return clientes().get(String(nombre).toUpperCase()) || { nombre, nit: '0', tel: '', lista: 'PÚBLICO', limite: 0, dias: 0, saldoErp: 0 }; }
function idxLista(l) { const i = LISTAS.indexOf(String(l).toUpperCase()); return i < 0 ? 0 : i; }
// deudas: las del ERP + ventas a crédito del celular, menos cobros del celular (FIFO)
function deudas(nombre) {
  const N = nombre.toUpperCase();
  const docs = [];
  if (S.cat) for (const d of S.cat.pend) if (d[2].toUpperCase() === N) docs.push({ nro: d[0], fecha: d[1], total: +d[3], saldo: +d[4], vence: d[5] });
  for (const v of pendVentas()) if (v.pago === CREDITO && v.cliente.toUpperCase() === N) docs.push({ nro: v.nro, fecha: v.fecha, total: v.total, saldo: v.total, vence: v.vence });
  docs.sort((a, b) => (a.fecha || '').localeCompare(b.fecha || ''));
  let pagado = pendCobros().filter(c => c.cliente.toUpperCase() === N).reduce((s, c) => s + c.monto, 0);
  for (const d of docs) { const a = Math.min(pagado, d.saldo); d.saldo = r2(d.saldo - a); pagado = r2(pagado - a); }
  return docs.filter(d => d.saldo > 0.001);
}
const saldoCliente = n => r2(deudas(n).reduce((s, d) => s + d.saldo, 0));

// ------------------------------------------------------------------ precios
function precioDe(p, lista, suelto) { const i = idxLista(lista) + (suelto && p.fac > 1 ? 3 : 0); return +p.pr[i] || 0; }
function recalcCarrito() {
  const cli = cliente(carrito.cliente);
  for (const it of carrito.items) {
    const p = prod(it.cod); if (!p) continue;
    if (!it.manual) it.precio = precioDe(p, cli.lista, it.pres === 'UND');
  }
}
function lineaInfo(it) {
  const p = prod(it.cod);
  const fac = p ? p.fac : 1;
  it.base = it.pres === 'UND' && fac > 1 ? Math.round(it.cant / fac * 10000) / 10000 : it.cant;
  it.sub = r2(it.cant * it.precio * (1 - (it.dsc || 0)));
  const porBase = it.base > 0 ? it.sub / it.base : 0;
  it.bajoMin = !!(p && p.pmin > 0 && porBase < p.pmin - 0.001);
  return it;
}
const totalCarrito = () => r2(carrito.items.reduce((s, it) => s + lineaInfo(it).sub, 0));

// ------------------------------------------------------------------ navegación
document.querySelectorAll('nav button').forEach(b => b.onclick = () => ir(b.dataset.v));
function ir(v) { vista = v; document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); render(); window.scrollTo(0, 0); }
function cabecera() {
  $('#hTienda').textContent = S.cat?.tienda?.nombre || 'Vendedor de Repuestos';
  const nP = pendVentas().length + pendCobros().length + S.ventas.filter(v => !v.enErp && v.estado === 'ANULADA').length + pendPedidos().length + pendGastos().length;
  const b = $('#hEstado');
  if (!S.cat) { b.textContent = 'sin catálogo'; b.className = 'badge alert'; }
  else if (nP && syncListo() && !S.sync.error && subidoAlBuzon()) { b.textContent = nP + ' enviado(s), el ERP los registra'; b.className = 'badge'; }
  else if (nP) { b.textContent = nP + (syncListo() ? (S.sync.error || navigator.onLine === false ? ' sin enviar (sin internet)' : ' enviando...') : ' por pasar al ERP'); b.className = 'badge alert'; }
  else { b.textContent = 'al día'; b.className = 'badge'; }
  $('#hSync').classList.toggle('hide', !syncListo());
}
function subidoAlBuzon() {
  try { const t = textoParaErp(); return t.slice(t.indexOf('\n')) === S.sync.ultTexto; } catch (e) { return false; }
}
function render() {
  cabecera();
  const m = $('#main');
  if (!S.cat && vista !== 'menu') { m.innerHTML = sinCatalogoHTML(); enlazarSinCat(); return; }
  ({ vender: renderVender, cobrar: renderCobrar, pedidos: renderPedidos, gastos: renderGastos, notas: renderNotas, menu: renderMenu })[vista]();
}
function sinCatalogoHTML() {
  return `<div class="card"><h2>Bienvenido</h2>
  <p>Para empezar cargue el catálogo que genera su ERP:</p>
  <ol class="small"><li>En la PC, en el ERP: <b>INICIO › ENVIAR CATÁLOGO AL CELULAR</b>.</li>
  <li>Mande ese archivo a este celular (por WhatsApp a usted mismo).</li>
  <li>Aquí presione <b>Cargar catálogo</b> y elija el archivo <i>catalogo_celular_….json</i>.</li></ol>
  <button class="btn block" id="bCargarCat">Cargar catálogo</button></div>`;
}
function enlazarSinCat() { $('#bCargarCat').onclick = () => $('#fileCat').click(); }

// ------------------------------------------------------------------ VENDER
function renderVender() {
  recalcCarrito();
  const cli = cliente(carrito.cliente);
  const tot = totalCarrito();
  const sal = saldoCliente(cli.nombre);
  $('#main').innerHTML = `
  <div class="card">
    <div class="row"><div class="grow"><div class="muted">Cliente</div><div class="t" style="font-weight:700">${esc(cli.nombre)}</div>
      <div class="muted">Lista ${esc(cli.lista)}${sal > 0 ? ` · <span style="color:var(--orange)">debe Bs ${bs(sal)}</span>` : ''}</div></div>
      <button class="btn sec sm" id="bCli">Cambiar</button></div>
  </div>
  <div class="card">
    <input id="q" type="search" placeholder="Buscar: nombre, código, SN, vehículo…" value="${esc(ultimaBusqueda)}" autocomplete="off">
    <div id="res" class="list res"></div>
    <button class="btn sec sm" id="bLibre" style="margin-top:8px">+ Repuesto que no está en el catálogo (pedido)</button>
  </div>
  <div class="card" id="cCarro">
    <h2>Nota de venta ${carrito.items.length ? `<span class="pill">${carrito.items.length} ítem(s)</span>` : ''}</h2>
    ${carrito.pedidoRef ? `<div class="okbox row"><div class="grow">Entregando el pedido <b>${esc(carrito.pedidoRef)}</b></div><button class="btn sec sm" id="bQuitarPed">Quitar</button></div>` : ''}
    <div id="items" class="list"></div>
    ${carrito.items.length ? `
    <label class="lbl">Forma de pago</label>
    <div class="seg" id="sPago">${PAGOS.map(p => `<button data-p="${p}" class="${carrito.pago === p ? 'on' : ''}">${p === 'TRANSFERENCIA' ? 'TRANSF.' : p}</button>`).join('')}</div>
    ${carrito.pago === CREDITO ? `<div class="muted" style="margin-top:6px">Vence: ${fechaBO(sumaDias(hoyISO(), cli.dias || S.cat.cfg.diasCredito || 30))}${cli.limite ? ` · Límite Bs ${bs(cli.limite)}` : ''}</div>` : ''}
    <label class="lbl">Observaciones (opcional)</label>
    <input id="obs" value="${esc(carrito.obs)}" placeholder="Ej.: placa, mecánico, entrega…">
    <div class="tot" style="margin-top:12px"><span>Total</span><span class="money">Bs ${bs(tot)}</span></div>
    <div class="row" style="margin-top:12px"><button class="btn bad sm" id="bVaciar">Vaciar</button>${carrito.pedidoRef ? '' : '<button class="btn sec grow" id="bPed">GUARDAR PEDIDO</button>'}</div>
    <button class="btn or block" id="bReg" style="margin-top:8px">REGISTRAR VENTA</button>` : '<div class="empty">Busque un repuesto y tóquelo para agregarlo. Para un encargo, arme la lista y toque GUARDAR PEDIDO.</div>'}
  </div>`;
  $('#bCli').onclick = () => elegirCliente(n => { carrito.cliente = n; carrito.items.forEach(i => i.manual = false); renderVender(); });
  const q = $('#q');
  q.oninput = () => { ultimaBusqueda = q.value; pintarResultados(); };
  pintarResultados();
  pintarItems();
  if (carrito.items.length) {
    $('#sPago').onclick = e => { const p = e.target.closest('button')?.dataset.p; if (p) { carrito.pago = p; renderVender(); } };
    $('#obs').oninput = e => carrito.obs = e.target.value;
    $('#bVaciar').onclick = async () => { if (await confirmar('¿Vaciar la nota?')) { carrito = Object.assign(nuevoCarrito(), { cliente: carrito.cliente }); renderVender(); } };
    $('#bReg').onclick = registrarVenta;
    $('#bPed') && ($('#bPed').onclick = guardarPedido);
  }
  $('#bLibre').onclick = () => itemLibre();
  $('#bQuitarPed') && ($('#bQuitarPed').onclick = () => { carrito.pedidoRef = ''; renderVender(); });
}
function itemLibre() {
  modal(`<h3>Repuesto fuera del catálogo</h3><div class="muted">Solo para PEDIDOS: se encarga y se compra al mayorista. Para venderlo, primero debe crearse en el ERP.</div>
    <label class="lbl">Descripción (repuesto, vehículo, motor…)</label><input id="lDesc" placeholder="Ej.: Alternador Hilux 2010 2KD">
    <label class="lbl">Cantidad</label><input id="lCant" inputmode="decimal" value="1">
    <label class="lbl">Precio estimado c/u (opcional)</label><input id="lPre" inputmode="decimal" placeholder="0">
    <br><div class="row"><button class="btn sec grow" id="lCan">Cancelar</button><button class="btn grow" id="lOk">Agregar</button></div>`, b => {
    b.querySelector('#lDesc').focus();
    b.querySelector('#lCan').onclick = cerrarModal;
    b.querySelector('#lOk').onclick = () => {
      const desc = b.querySelector('#lDesc').value.trim().toUpperCase(), cant = numIn(b.querySelector('#lCant').value), pre = numIn(b.querySelector('#lPre').value);
      if (desc.length < 3) return toast('Escriba qué repuesto es');
      if (cant <= 0) return toast('Cantidad no válida');
      carrito.items.push({ cod: '', libre: true, desc, pres: '', cant, precio: r2(Math.max(0, pre)), dsc: 0, manual: true });
      cerrarModal(); renderVender();
    };
  });
}
function pintarResultados() {
  const box = $('#res'); if (!box) return;
  const q = ultimaBusqueda.trim();
  if (q.length < 2) { box.innerHTML = q ? '' : `<div class="muted" style="padding-top:8px">${CAT.prods.length} repuestos en el catálogo.</div>`; return; }
  const cli = cliente(carrito.cliente);
  const r = buscar(q);
  if (!r.length) { box.innerHTML = '<div class="empty">Sin resultados</div>'; return; }
  box.innerHTML = r.map(p => {
    const s = stockDisp(p);
    return `<div class="it" data-c="${esc(p.cod)}"><div class="grow"><div class="t">${esc(p.desc)}</div>
      <div class="s">${esc(p.cod)}${p.ref ? ' · ' + esc(p.ref) : ''}${p.veh ? ' · ' + esc(p.veh) : ''}${p.marca ? ' · ' + esc(p.marca) : ''}</div>
      ${p._eqDe ? `<div class="s" style="color:var(--orange)">Equivalente de ${esc(p._eqDe)} (sin stock)</div>` : ''}</div>
      <div style="text-align:right"><div class="money" style="font-weight:700">Bs ${bs(precioDe(p, cli.lista, false))}</div>
      <div class="stock ${s <= 0 ? 'zero' : ''}">${s <= 0 ? 'SIN STOCK' : esc(stockTxt(p))}</div></div></div>`;
  }).join('');
  box.onclick = e => { const it = e.target.closest('.it'); if (it) agregar(it.dataset.c); };
}
function agregar(cod) {
  const p = prod(cod); if (!p) return;
  const ex = carrito.items.find(i => i.cod === cod && i.pres === '');
  if (ex) ex.cant += 1;
  else carrito.items.push({ cod, desc: p.desc, pres: '', cant: 1, precio: precioDe(p, cliente(carrito.cliente).lista, false), dsc: 0, manual: false });
  toast('Agregado: ' + p.desc);
  renderVender();
  setTimeout(() => $('#cCarro')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
}
function pintarItems() {
  const box = $('#items'); if (!box) return;
  box.innerHTML = carrito.items.map((it, i) => {
    lineaInfo(it);
    const p = prod(it.cod);
    const falta = p && it.base > stockDisp(p) + 1e-6;
    return `<div class="it" data-i="${i}" style="flex-wrap:wrap">
      <div class="grow" style="min-width:60%"><div class="t">${esc(it.desc)}${it.pres === 'UND' ? ' <span class="pill">suelto</span>' : ''}${it.libre ? ' <span class="pill warn">fuera de catálogo</span>' : ''}</div>
      <div class="s">${esc(it.cod || 'solo pedido')} · Bs ${bs(it.precio)}${it.dsc ? ' − ' + Math.round(it.dsc * 100) + '%' : ''} c/u</div>
      ${it.bajoMin ? '<div class="s" style="color:var(--bad)">Precio por debajo del mínimo</div>' : ''}
      ${falta ? '<div class="s" style="color:var(--bad)">Stock insuficiente (' + esc(stockTxt(p)) + ')</div>' : ''}</div>
      <div style="text-align:right"><div class="money" style="font-weight:700">Bs ${bs(it.sub)}</div></div>
      <div class="row" style="width:100%;margin-top:6px">
        <div class="qty"><button data-a="m">−</button><input data-a="c" inputmode="decimal" value="${it.cant}"><button data-a="p">+</button></div>
        <div class="grow"></div>
        <button class="btn sec sm" data-a="e">Precio</button><button class="btn bad sm" data-a="x">✕</button>
      </div></div>`;
  }).join('');
  box.onclick = e => {
    const b = e.target.closest('[data-a]'); if (!b || b.tagName === 'INPUT') return;
    const i = +b.closest('.it').dataset.i, it = carrito.items[i];
    if (b.dataset.a === 'm') { it.cant = Math.max(1, it.cant - 1); renderVender(); }
    if (b.dataset.a === 'p') { it.cant += 1; renderVender(); }
    if (b.dataset.a === 'x') { carrito.items.splice(i, 1); renderVender(); }
    if (b.dataset.a === 'e') editarLinea(i);
  };
  box.onchange = e => {
    if (e.target.dataset.a !== 'c') return;
    const i = +e.target.closest('.it').dataset.i; const v = numIn(e.target.value);
    carrito.items[i].cant = v > 0 ? v : 1; renderVender();
  };
}
function editarLinea(i) {
  const it = carrito.items[i], p = prod(it.cod), cli = cliente(carrito.cliente);
  if (!p) {
    modal(`<h3>${esc(it.desc)}</h3><label class="lbl">Precio estimado c/u</label><input id="ePrecio" inputmode="decimal" value="${it.precio}">
      <br><div class="row"><button class="btn sec grow" id="eCan">Cancelar</button><button class="btn grow" id="eOk">Aplicar</button></div>`, b => {
      b.querySelector('#eCan').onclick = cerrarModal;
      b.querySelector('#eOk').onclick = () => { it.precio = r2(Math.max(0, numIn(b.querySelector('#ePrecio').value))); cerrarModal(); renderVender(); };
    });
    return;
  }
  modal(`<h3>${esc(it.desc)}</h3>
    ${p && p.fac > 1 ? `<label class="lbl">Presentación</label><div class="seg" id="ePres"><button data-p="" class="${it.pres === '' ? 'on' : ''}">${esc(p.unidad)} (x${p.fac})</button><button data-p="UND" class="${it.pres === 'UND' ? 'on' : ''}">Suelto (unidad)</button></div>` : ''}
    <label class="lbl">Precio unitario (lista ${esc(cli.lista)}: Bs <span id="ePl"></span>)</label><input id="ePrecio" inputmode="decimal" value="${it.precio}">
    <label class="lbl">Descuento %</label><input id="eDsc" inputmode="decimal" value="${Math.round((it.dsc || 0) * 100)}">
    ${p && p.pmin ? `<div class="muted" style="margin-top:6px">Precio mínimo sugerido: Bs ${bs(p.pmin * (it.pres === 'UND' ? 1 / p.fac : 1))}</div>` : ''}
    <br><div class="row"><button class="btn sec grow" id="eCan">Cancelar</button><button class="btn grow" id="eOk">Aplicar</button></div>`, b => {
    let pres = it.pres;
    const pl = () => b.querySelector('#ePl').textContent = bs(precioDe(p, cli.lista, pres === 'UND'));
    pl();
    b.querySelector('#ePres')?.addEventListener('click', e => {
      const x = e.target.closest('button'); if (!x) return; pres = x.dataset.p;
      b.querySelectorAll('#ePres button').forEach(y => y.classList.toggle('on', y === x));
      b.querySelector('#ePrecio').value = precioDe(p, cli.lista, pres === 'UND'); pl();
    });
    b.querySelector('#eCan').onclick = cerrarModal;
    b.querySelector('#eOk').onclick = () => {
      const pr = numIn(b.querySelector('#ePrecio').value), d = numIn(b.querySelector('#eDsc').value) / 100;
      if (pr <= 0) return toast('Precio no válido');
      if (d < 0 || d >= 1) return toast('Descuento entre 0 y 99%');
      it.pres = pres; it.precio = r2(pr); it.dsc = d;
      it.manual = Math.abs(it.precio - precioDe(p, cli.lista, pres === 'UND')) > 0.001;
      cerrarModal(); renderVender();
    };
  });
}

async function registrarVenta() {
  if (!carrito.items.length) return;
  if (carrito.items.some(it => it.libre || !prod(it.cod))) return aviso('Hay repuestos que no están en el catálogo: solo se pueden guardar como PEDIDO.\nQuítelos para registrar la venta (o guarde todo como pedido).');
  const cli = cliente(carrito.cliente);
  const tot = totalCarrito();
  const alertas = [];
  for (const it of carrito.items) {
    lineaInfo(it);
    const p = prod(it.cod);
    if (it.bajoMin) alertas.push('· ' + it.desc + ': precio por debajo del mínimo');
    if (p && it.base > stockDisp(p) + 1e-6) alertas.push('· ' + it.desc + ': stock insuficiente (' + stockTxt(p) + ')');
  }
  if (carrito.pago === CREDITO) {
    if (cli.nombre.toUpperCase() === 'SIN NOMBRE') return aviso('Para vender a CRÉDITO elija o registre al cliente.');
    const sal = saldoCliente(cli.nombre);
    if (cli.limite > 0 && sal + tot > cli.limite + 0.001) alertas.push(`· El cliente supera su límite de crédito (límite Bs ${bs(cli.limite)}, debe Bs ${bs(sal)}, esta venta Bs ${bs(tot)})`);
  }
  if (alertas.length && !(await confirmar('Atención:\n' + alertas.join('\n') + '\n\n¿Registrar de todas formas?', 'Registrar igual'))) return;
  if (!(await confirmar(`Cliente: ${cli.nombre}\nPago: ${carrito.pago}\nTotal: Bs ${bs(tot)}`, 'Registrar', 'Volver', 'Registrar venta'))) return;
  const ahora = new Date();
  const v = {
    nro: 'NM-' + pad(S.seqNM), fecha: hoyISO(ahora), hora: horaHM(ahora), cliente: cli.nombre, nit: cli.nit || '0', lista: cli.lista,
    pago: carrito.pago, obs: carrito.obs.trim(), estado: 'VIGENTE', enErp: false, vendedor: S.ajustes.vendedor, pedido: carrito.pedidoRef || '',
    items: carrito.items.map(it => { lineaInfo(it); return { cod: it.cod, desc: it.desc, pres: it.pres, cant: it.cant, precio: r2(it.precio), dsc: it.dsc || 0, base: it.base, sub: it.sub }; })
  };
  v.bruto = r2(v.items.reduce((s, i) => s + i.cant * i.precio, 0));
  v.total = r2(v.items.reduce((s, i) => s + i.sub, 0));
  if (v.pago === CREDITO) { v.saldoAnt = saldoCliente(cli.nombre); v.vence = sumaDias(v.fecha, cli.dias || S.cat.cfg.diasCredito || 30); }
  S.ventas.push(v); S.seqNM++;
  if (v.pedido) marcarPedidoEntregado(v.pedido, v.nro);
  if (!guardar()) { S.ventas.pop(); S.seqNM--; return; }
  pedirSync();
  carrito = Object.assign(nuevoCarrito(), { cliente: 'SIN NOMBRE' });
  ultimaBusqueda = '';
  render();
  opcionesDocumento(v, 'V');
}

// ------------------------------------------------------------------ elegir / crear cliente
function elegirCliente(cb, soloConDeuda = false) {
  modal(`<h3>${soloConDeuda ? 'Cliente que paga' : 'Cliente'}</h3>
    <input id="cq" type="search" placeholder="Buscar cliente…" autocomplete="off">
    <div id="cl" class="list res" style="margin-top:6px"></div>
    ${soloConDeuda ? '' : '<br><button class="btn sec block" id="cNuevo">+ Nuevo cliente</button>'}
    <br><button class="btn sec block" id="cCan">Cancelar</button>`, b => {
    const pintar = () => {
      const q = norm(b.querySelector('#cq').value);
      let arr = [...clientes().values()];
      if (soloConDeuda) arr = arr.filter(c => saldoCliente(c.nombre) > 0);
      arr = arr.filter(c => !q || norm(c.nombre + ' ' + c.nit + ' ' + c.tel).includes(q)).sort((a, b) => a.nombre.localeCompare(b.nombre)).slice(0, 80);
      b.querySelector('#cl').innerHTML = arr.length ? arr.map(c => {
        const s = saldoCliente(c.nombre);
        return `<div class="it" data-n="${esc(c.nombre)}"><div class="grow"><div class="t">${esc(c.nombre)}</div><div class="s">${esc(c.lista)}${c.tel ? ' · ' + esc(c.tel) : ''}${c.nuevo ? ' · nuevo' : ''}</div></div>${s > 0 ? `<div class="money" style="color:var(--orange);font-weight:700">Bs ${bs(s)}</div>` : ''}</div>`;
      }).join('') : `<div class="empty">${soloConDeuda ? 'Ningún cliente tiene deuda.' : 'Sin resultados'}</div>`;
    };
    pintar();
    b.querySelector('#cq').oninput = pintar;
    b.querySelector('#cl').onclick = e => { const it = e.target.closest('.it'); if (it) { cerrarModal(); cb(it.dataset.n); } };
    b.querySelector('#cCan').onclick = cerrarModal;
    b.querySelector('#cNuevo')?.addEventListener('click', () => nuevoCliente(cb));
  });
}
function nuevoCliente(cb) {
  modal(`<h3>Nuevo cliente</h3>
    <label class="lbl">Nombre o razón social *</label><input id="nN" autocapitalize="characters">
    <label class="lbl">NIT / CI</label><input id="nNit" inputmode="numeric" value="0">
    <label class="lbl">Teléfono / WhatsApp</label><input id="nTel" inputmode="tel">
    <label class="lbl">Dirección</label><input id="nDir">
    <label class="lbl">Tipo / lista de precios</label>
    <div class="seg" id="nTipo"><button data-t="TALLER" class="on">TALLER</button><button data-t="PARTICULAR">PARTICULAR</button><button data-t="MAYORISTA">MAYORISTA</button></div>
    <br><div class="row"><button class="btn sec grow" id="nCan">Cancelar</button><button class="btn grow" id="nOk">Guardar</button></div>`, b => {
    let tipo = 'TALLER';
    b.querySelector('#nTipo').onclick = e => { const x = e.target.closest('button'); if (!x) return; tipo = x.dataset.t; b.querySelectorAll('#nTipo button').forEach(y => y.classList.toggle('on', y === x)); };
    b.querySelector('#nCan').onclick = cerrarModal;
    b.querySelector('#nOk').onclick = () => {
      const nombre = b.querySelector('#nN').value.trim().toUpperCase().replace(/\s+/g, ' ');
      if (!nombre) return toast('Escriba el nombre');
      if (clientes().has(nombre)) { cerrarModal(); toast('Ese cliente ya existe'); return cb(clientes().get(nombre).nombre); }
      S.clientesNuevos.push({ nombre, nit: b.querySelector('#nNit').value.trim() || '0', tel: b.querySelector('#nTel').value.trim(), dir: b.querySelector('#nDir').value.trim(),
        tipo, lista: tipo === 'PARTICULAR' ? 'PÚBLICO' : tipo });
      guardar(); cerrarModal(); toast('Cliente registrado'); cb(nombre); pedirSync();
    };
  });
}

// ------------------------------------------------------------------ COBRAR
let cobroCliente = null;
function renderCobrar() {
  const m = $('#main');
  const conDeuda = [...clientes().values()].map(c => ({ c, s: saldoCliente(c.nombre) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
  const totalDeuda = r2(conDeuda.reduce((s, x) => s + x.s, 0));
  if (!cobroCliente) {
    m.innerHTML = `<div class="card"><h2>Por cobrar</h2><div class="tot"><span>Total</span><span class="money">Bs ${bs(totalDeuda)}</span></div></div>
    <div class="card"><div class="list res" id="lDeu">${conDeuda.length ? conDeuda.map(x => `<div class="it" data-n="${esc(x.c.nombre)}"><div class="grow"><div class="t">${esc(x.c.nombre)}</div><div class="s">${deudas(x.c.nombre).length} nota(s)${vencidas(x.c.nombre) ? ' · <span style="color:var(--bad)">vencida</span>' : ''}</div></div><div class="money" style="font-weight:700;color:var(--orange)">Bs ${bs(x.s)}</div></div>`).join('') : '<div class="empty">Nadie le debe. 👍</div>'}</div></div>`;
    $('#lDeu').onclick = e => { const it = e.target.closest('.it'); if (it) { cobroCliente = it.dataset.n; renderCobrar(); } };
    return;
  }
  const cli = cliente(cobroCliente), docs = deudas(cli.nombre), sal = saldoCliente(cli.nombre);
  m.innerHTML = `<div class="card"><div class="row"><button class="btn sec sm" id="bVolver">‹ Volver</button><div class="grow"></div>${cli.tel ? `<button class="btn sec sm" id="bWaEC">WhatsApp</button>` : ''}</div>
    <h2 style="margin-top:10px">${esc(cli.nombre)}</h2>
    <div class="list">${docs.map(d => `<div class="it"><div class="grow"><div class="t">${esc(d.nro)}</div><div class="s">${fechaBO(d.fecha)}${d.vence ? ' · vence ' + fechaBO(d.vence) : ''}${d.vence && d.vence < hoyISO() ? ' <span class="pill bad">vencida</span>' : ''}</div></div><div class="money">Bs ${bs(d.saldo)}</div></div>`).join('')}</div>
    <div class="tot" style="margin-top:8px"><span>Debe</span><span class="money">Bs ${bs(sal)}</span></div></div>
    <div class="card"><h2>Registrar pago</h2>
    <label class="lbl">Monto que paga (Bs)</label><input id="cMonto" inputmode="decimal" value="${sal.toFixed(2)}">
    <label class="lbl">Forma de pago</label><div class="seg" id="cForma"><button data-f="EFECTIVO" class="on">EFECTIVO</button><button data-f="QR">QR</button><button data-f="TRANSFERENCIA">TRANSF.</button></div>
    <label class="lbl">Observaciones</label><input id="cObs">
    <br><button class="btn ok block" id="bCobrar">REGISTRAR COBRO</button>
    <div class="muted" style="margin-top:8px">El pago se aplica a las notas más antiguas primero.</div></div>`;
  let forma = 'EFECTIVO';
  $('#cForma').onclick = e => { const x = e.target.closest('button'); if (!x) return; forma = x.dataset.f; document.querySelectorAll('#cForma button').forEach(y => y.classList.toggle('on', y === x)); };
  $('#bVolver').onclick = () => { cobroCliente = null; renderCobrar(); };
  $('#bWaEC') && ($('#bWaEC').onclick = () => abrirWhatsApp(cli.tel, textoEstadoCuenta(cli.nombre)));
  $('#bCobrar').onclick = async () => {
    const monto = r2(numIn($('#cMonto').value));
    if (monto <= 0) return toast('Monto no válido');
    if (monto > sal + 0.001) return aviso(`El monto (Bs ${bs(monto)}) es mayor a la deuda (Bs ${bs(sal)}).`);
    if (!(await confirmar(`${cli.nombre}\nPaga: Bs ${bs(monto)} (${forma})\nNuevo saldo: Bs ${bs(sal - monto)}`, 'Registrar', 'Volver', 'Registrar cobro'))) return;
    const ahora = new Date();
    const aplicado = []; let resto = monto;
    for (const d of docs) { if (resto <= 0.001) break; const a = r2(Math.min(resto, d.saldo)); aplicado.push([d.nro, a]); resto = r2(resto - a); }
    const c = { nro: 'CM-' + pad(S.seqCM), fecha: hoyISO(ahora), hora: horaHM(ahora), cliente: cli.nombre, monto, forma, obs: $('#cObs').value.trim(),
      estado: 'VIGENTE', enErp: false, saldoAnt: sal, saldoNuevo: r2(sal - monto), aplicado, vendedor: S.ajustes.vendedor };
    S.cobros.push(c); S.seqCM++;
    if (!guardar()) { S.cobros.pop(); S.seqCM--; return; }
    pedirSync();
    cobroCliente = null; render();
    opcionesDocumento(c, 'C');
  };
}
const vencidas = n => deudas(n).some(d => d.vence && d.vence < hoyISO());

// ------------------------------------------------------------------ NOTAS
let filtroNotas = 'hoy';
function renderNotas() {
  const hoy = hoyISO();
  let docs = S.ventas.map(v => ({ t: 'V', d: v })).concat(S.cobros.map(c => ({ t: 'C', d: c })));
  if (filtroNotas === 'hoy') docs = docs.filter(x => x.d.fecha === hoy);
  if (filtroNotas === 'pend') docs = docs.filter(x => !x.d.enErp);
  docs.sort((a, b) => (b.d.fecha + b.d.hora + b.d.nro).localeCompare(a.d.fecha + a.d.hora + a.d.nro));
  const vHoy = S.ventas.filter(v => v.fecha === hoy && v.estado === 'VIGENTE');
  const cHoy = S.cobros.filter(c => c.fecha === hoy && c.estado === 'VIGENTE');
  const contado = r2(vHoy.filter(v => v.pago !== CREDITO).reduce((s, v) => s + v.total, 0));
  const credito = r2(vHoy.filter(v => v.pago === CREDITO).reduce((s, v) => s + v.total, 0));
  const cobrado = r2(cHoy.reduce((s, c) => s + c.monto, 0));
  const gHoy = S.gastos.filter(g => g.fecha === hoy && g.estado === 'VIGENTE');
  const gastado = r2(gHoy.reduce((s, g) => s + g.monto, 0));
  const efectivo = r2(vHoy.filter(v => v.pago === 'EFECTIVO').reduce((s, v) => s + v.total, 0) + cHoy.filter(c => c.forma === 'EFECTIVO').reduce((s, c) => s + c.monto, 0)
    - gHoy.filter(g => g.forma === 'EFECTIVO').reduce((s, g) => s + g.monto, 0));
  $('#main').innerHTML = `<div class="card"><h2>Resumen de hoy</h2>
    <div class="row small"><div class="grow">Ventas al contado</div><div class="money">Bs ${bs(contado)}</div></div>
    <div class="row small"><div class="grow">Ventas a crédito</div><div class="money">Bs ${bs(credito)}</div></div>
    <div class="row small"><div class="grow">Cobros</div><div class="money">Bs ${bs(cobrado)}</div></div>
    <div class="row small"><div class="grow">Gastos</div><div class="money">− Bs ${bs(gastado)}</div></div>
    <div class="row" style="margin-top:6px;font-weight:700"><div class="grow">Efectivo en mano</div><div class="money">Bs ${bs(efectivo)}</div></div></div>
    <div class="seg" id="fN" style="margin-bottom:12px"><button data-f="hoy" class="${filtroNotas === 'hoy' ? 'on' : ''}">Hoy</button><button data-f="pend" class="${filtroNotas === 'pend' ? 'on' : ''}">Por pasar al ERP</button><button data-f="todo" class="${filtroNotas === 'todo' ? 'on' : ''}">Todas</button></div>
    <div class="card"><div class="list res" id="lN">${docs.length ? docs.map(x => {
      const d = x.d;
      return `<div class="it" data-t="${x.t}" data-n="${esc(d.nro)}"><div class="grow"><div class="t">${esc(d.nro)} · ${esc(d.cliente)}</div>
      <div class="s">${fechaBO(d.fecha)} ${esc(d.hora)} · ${x.t === 'V' ? esc(d.pago) : 'cobro ' + esc(d.forma)}
      ${d.estado === 'ANULADA' || d.estado === 'ANULADO' ? ' <span class="pill bad">anulado</span>' : ''}${d.enErp ? ' <span class="pill ok">en ERP</span>' : ' <span class="pill warn">falta ERP</span>'}</div></div>
      <div class="money" style="font-weight:700">Bs ${bs(x.t === 'V' ? d.total : d.monto)}</div></div>`;
    }).join('') : '<div class="empty">Sin documentos</div>'}</div></div>`;
  $('#fN').onclick = e => { const x = e.target.closest('button'); if (x) { filtroNotas = x.dataset.f; renderNotas(); } };
  $('#lN').onclick = e => {
    const it = e.target.closest('.it'); if (!it) return;
    const d = (it.dataset.t === 'V' ? S.ventas : S.cobros).find(z => z.nro === it.dataset.n);
    if (d) opcionesDocumento(d, it.dataset.t);
  };
}

// ------------------------------------------------------------------ opciones del documento
function opcionesDocumento(d, t) {
  const cli = cliente(d.cliente);
  const anulado = d.estado !== 'VIGENTE';
  modal(`<h3>${t === 'V' ? 'Nota de venta' : 'Recibo de cobro'} ${esc(d.nro)}</h3>
    <div class="muted">${esc(d.cliente)} · Bs ${bs(t === 'V' ? d.total : d.monto)}${anulado ? ' · ANULADO' : ''}</div>
    <pre class="ticket" style="margin-top:10px">${esc(textoTicket(d, t, Math.min(S.ajustes.cols, 42)))}</pre>
    <button class="btn block" id="oImp" ${anulado ? 'disabled' : ''}>🖨️  Imprimir 80 mm (RawBT)</button><br><br>
    <div class="row"><button class="btn sec grow" id="oPdf" ${anulado ? 'disabled' : ''}>PDF media carta</button><button class="btn sec grow" id="oPdf80" ${anulado ? 'disabled' : ''}>PDF 80 mm</button></div><br>
    <button class="btn sec block" id="oWa" ${anulado ? 'disabled' : ''}>Enviar por WhatsApp${cli.tel ? ' a ' + esc(cli.tel) : ''}</button><br><br>
    ${!d.enErp && !anulado ? `<button class="btn bad block" id="oAnu">Anular</button><br><br>` : ''}
    <button class="btn sec block" id="oCer">Cerrar</button>`, b => {
    b.querySelector('#oCer').onclick = cerrarModal;
    b.querySelector('#oImp').onclick = () => imprimirRawBT(textoTicket(d, t, S.ajustes.cols, S.ajustes.escpos));
    b.querySelector('#oPdf').onclick = () => compartirPDF(d, t, 'carta');
    b.querySelector('#oPdf80').onclick = () => compartirPDF(d, t, '80');
    b.querySelector('#oWa').onclick = () => abrirWhatsApp(cli.tel, textoTicket(d, t, 40, false, true));
    b.querySelector('#oAnu')?.addEventListener('click', async () => {
      if (!(await confirmar(`¿Anular ${d.nro}? ${t === 'V' ? 'El stock vuelve al celular.' : 'La deuda vuelve a quedar pendiente.'}`, 'Anular'))) return;
      d.estado = t === 'V' ? 'ANULADA' : 'ANULADO'; d.anuladoEn = new Date().toISOString();
      if (t === 'V' && d.pedido) revertirPedido(d.pedido);
      guardar(); render(); toast(d.nro + ' anulado'); pedirSync();
    });
  });
}

// ------------------------------------------------------------------ textos de nota / recibo
function centro(s, w) { s = String(s); if (s.length >= w) return s.slice(0, w); const l = Math.floor((w - s.length) / 2); return ' '.repeat(l) + s; }
function lr(a, b, w) { a = String(a); b = String(b); if (!b) return a; const sp = w - a.length - b.length; return sp >= 1 ? a + ' '.repeat(sp) + b : a.slice(0, Math.max(0, w - b.length - 1)) + ' ' + b; }
function wrap(s, w) { const out = []; let line = ''; for (const word of String(s).split(/\s+/)) { if ((line + ' ' + word).trim().length > w) { if (line) out.push(line); line = word; } else line = (line + ' ' + word).trim(); } if (line) out.push(line); return out; }
function textoTicket(d, t, w = 48, escpos = false, whatsapp = false) {
  const T = S.cat?.tienda || {};
  const ESC = '\x1b', GS = '\x1d';
  const B1 = escpos ? ESC + 'E\x01' : '', B0 = escpos ? ESC + 'E\x00' : '';
  const C1 = escpos ? ESC + 'a\x01' : '', C0 = escpos ? ESC + 'a\x00' : '';
  const DBL = escpos ? GS + '!\x11' : '', NRM = escpos ? GS + '!\x00' : '';
  const raya = '-'.repeat(w);
  const L = [];
  const cen = s => escpos ? s : centro(s, w);
  if (escpos) L.push(ESC + '@' + C1);
  L.push(DBL + B1 + (escpos ? (T.nombre || 'MI TIENDA') : cen(T.nombre || 'MI TIENDA')) + B0 + NRM);
  for (const x of [T.nit ? 'NIT: ' + T.nit : '', T.dir, T.ciudad, T.tel ? 'Tel/WhatsApp: ' + T.tel : ''].filter(Boolean)) wrap(x, w).forEach(z => L.push(cen(z)));
  if (escpos) L.push(C0);
  L.push(raya);
  if (t === 'V') {
    L.push(B1 + lr('NOTA DE VENTA', d.nro, w) + B0);
    L.push(lr('Fecha: ' + fechaBO(d.fecha) + ' ' + d.hora, d.estado !== 'VIGENTE' ? 'ANULADA' : '', w));
    wrap('Cliente: ' + d.cliente, w).forEach(z => L.push(z));
    if (d.nit && d.nit !== '0') L.push('NIT/CI: ' + d.nit);
    L.push('Pago: ' + (d.pago === CREDITO ? 'CRÉDITO (vence ' + fechaBO(d.vence) + ')' : 'CONTADO - ' + d.pago));
    L.push(raya);
    for (const it of d.items) {
      wrap(it.desc + (it.pres === 'UND' ? ' (suelto)' : ''), w).forEach(z => L.push(z));
      const izq = '  ' + fmtN(it.cant) + ' x ' + bs(it.precio) + (it.dsc ? ' -' + Math.round(it.dsc * 100) + '%' : '');
      L.push(lr(izq, bs(it.sub), w));
    }
    L.push(raya);
    if (d.bruto && r2(d.bruto - d.total) > 0) { L.push(lr('Subtotal', bs(d.bruto), w)); L.push(lr('Descuento', '-' + bs(d.bruto - d.total), w)); }
    L.push(B1 + (escpos ? GS + '!\x01' : '') + lr('TOTAL Bs', bs(d.total), escpos ? w : w) + (escpos ? NRM : '') + B0);
    wrap('Son: ' + numLetras(d.total), w).forEach(z => L.push(z));
    if (d.pago === CREDITO) {
      L.push(raya);
      L.push(lr('Saldo anterior', bs(d.saldoAnt || 0), w));
      L.push(lr('Esta nota', bs(d.total), w));
      L.push(B1 + lr('SALDO TOTAL Bs', bs((d.saldoAnt || 0) + d.total), w) + B0);
    }
    if (d.obs) wrap('Obs.: ' + d.obs, w).forEach(z => L.push(z));
  } else if (t === 'P') {
    L.push(B1 + lr('PEDIDO', d.nro, w) + B0);
    L.push(lr('Fecha: ' + fechaBO(d.fecha) + ' ' + (d.hora || ''), d.estado === 'ANULADO' ? 'ANULADO' : '', w));
    wrap('Cliente: ' + d.cliente, w).forEach(z => L.push(z));
    if (d.entrega) L.push('Entrega: ' + fechaBO(d.entrega));
    L.push(raya);
    for (const it of d.items) {
      wrap(it.desc, w).forEach(z => L.push(z));
      L.push(lr('  ' + fmtN(it.cant) + ' x ' + (it.precio ? bs(it.precio) : 'a cotizar'), it.precio ? bs(r2(it.cant * it.precio)) : '', w));
    }
    L.push(raya);
    if (d.total) L.push(B1 + lr('TOTAL ESTIMADO Bs', bs(d.total), w) + B0);
    if (d.obs) wrap('Obs.: ' + d.obs, w).forEach(z => L.push(z));
    wrap(d.estado === 'LISTO' ? 'Su pedido ya está LISTO para entregar.' : 'Le avisaremos cuando esté listo.', w).forEach(z => L.push(z));
  } else {
    L.push(B1 + lr('RECIBO DE COBRO', d.nro, w) + B0);
    L.push(lr('Fecha: ' + fechaBO(d.fecha) + ' ' + d.hora, d.estado !== 'VIGENTE' ? 'ANULADO' : '', w));
    wrap('Recibí de: ' + d.cliente, w).forEach(z => L.push(z));
    L.push(raya);
    L.push(B1 + lr('MONTO Bs', bs(d.monto), w) + B0);
    wrap('Son: ' + numLetras(d.monto), w).forEach(z => L.push(z));
    L.push('Forma de pago: ' + d.forma);
    if (d.aplicado?.length) { L.push('Aplicado a:'); for (const [n, a] of d.aplicado) L.push(lr('  ' + n, bs(a), w)); }
    L.push(raya);
    L.push(lr('Saldo anterior', bs(d.saldoAnt), w));
    L.push(B1 + lr('SALDO ACTUAL Bs', bs(d.saldoNuevo), w) + B0);
    if (d.obs) wrap('Obs.: ' + d.obs, w).forEach(z => L.push(z));
  }
  L.push(raya);
  if (d.vendedor) L.push('Atendido por: ' + d.vendedor);
  if (t === 'V' && T.pie && !whatsapp) wrap(T.pie, w).forEach(z => L.push(z));
  if (!whatsapp) { L.push(''); L.push(cen(t === 'V' ? '¡Gracias por su compra!' : t === 'P' ? '¡Gracias por su pedido!' : '¡Gracias por su pago!')); }
  if (escpos) L.push('\n\n\n');
  else if (!whatsapp) L.push('', '');
  return L.join('\n');
}
function textoEstadoCuenta(nombre) {
  const T = S.cat?.tienda || {};
  const docs = deudas(nombre);
  return `*${T.nombre || ''}*\nEstado de cuenta de ${nombre} al ${fechaBO(hoyISO())}:\n` +
    docs.map(d => `• ${d.nro} del ${fechaBO(d.fecha)}: Bs ${bs(d.saldo)}${d.vence ? ' (vence ' + fechaBO(d.vence) + ')' : ''}`).join('\n') +
    `\n*Total: Bs ${bs(saldoCliente(nombre))}*\nGracias.`;
}

// número a letras (bolivianos)
function numLetras(n) {
  n = r2(n); const ent = Math.floor(n), dec = Math.round((n - ent) * 100);
  const U = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
  const D = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
  const C = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
  function m(x) {
    if (x === 0) return '';
    if (x === 100) return 'cien';
    let s = '';
    const c = Math.floor(x / 100), r = x % 100;
    if (c) s = C[c];
    if (r) { s += (s ? ' ' : '') + (r < 30 ? U[r] : D[Math.floor(r / 10)] + (r % 10 ? ' y ' + U[r % 10] : '')); }
    return s;
  }
  function t(x) {
    if (x === 0) return 'cero';
    let s = '';
    const mill = Math.floor(x / 1e6), miles = Math.floor((x % 1e6) / 1000), r = x % 1000;
    if (mill) s += (mill === 1 ? 'un millón' : t(mill) + ' millones') + ' ';
    if (miles) s += (miles === 1 ? 'mil' : m(miles).replace(/uno$/, 'un') + ' mil') + ' ';
    if (r) s += m(r);
    return s.trim();
  }
  const txt = t(ent);
  return txt.charAt(0).toUpperCase() + txt.slice(1) + ' ' + pad(dec, 2) + '/100 Bolivianos';
}

// ------------------------------------------------------------------ impresión y envío
function imprimirRawBT(texto) {
  // RawBT (Android) recibe el texto y lo imprime en la impresora Bluetooth configurada en esa app.
  const url = 'intent:' + encodeURIComponent(texto) + '#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;';
  try { window.location.href = url; } catch (e) { aviso('No se pudo abrir RawBT. ¿Está instalada? Instálela desde Play Store y elija su impresora en esa app.'); }
}
function abrirWhatsApp(tel, texto) {
  let n = String(tel || '').replace(/\D/g, '');
  const cp = String(S.cat?.cfg?.codPais || '591');
  if (n && n.length <= 8) n = cp + n;
  const url = (n ? 'https://wa.me/' + n : 'https://wa.me/') + '?text=' + encodeURIComponent(texto);
  window.open(url, '_blank');
}
async function compartirArchivo(blob, nombre, titulo, texto) {
  const file = new File([blob], nombre, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: titulo, text: texto }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nombre; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  toast('Archivo descargado: ' + nombre, 3500);
  return true;
}
function compartirPDF(d, t, tam) {
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) return aviso('No se pudo cargar el generador de PDF.');
  const doc = tam === '80' ? pdf80(jsPDF, d, t) : pdfCarta(jsPDF, d, t);
  const nombre = (t === 'V' ? 'Nota_' : 'Recibo_') + d.nro + '_' + d.cliente.replace(/[^A-Za-z0-9]+/g, '_').slice(0, 30) + '.pdf';
  compartirArchivo(doc.output('blob'), nombre, (t === 'V' ? 'Nota de venta ' : 'Recibo ') + d.nro, '');
}
function pdf80(jsPDF, d, t) {
  const txt = textoTicket(d, t, 42).split('\n');
  const h = Math.max(80, 10 + txt.length * 3.6);
  const doc = new jsPDF({ unit: 'mm', format: [80, h] });
  doc.setFont('courier', 'normal'); doc.setFontSize(8.2);
  txt.forEach((l, i) => doc.text(l, 3, 7 + i * 3.6));
  return doc;
}
function pdfCarta(jsPDF, d, t) {
  // media carta vertical: 139.7 x 215.9 mm
  const T = S.cat?.tienda || {};
  const W = 139.7, H = 215.9, M = 9;
  const doc = new jsPDF({ unit: 'mm', format: [W, H] });
  let y = M + 4;
  const navy = [31, 56, 100];
  const cab = () => {
    doc.setFillColor(...navy); doc.rect(0, 0, W, 4, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(...navy); doc.text(T.nombre || 'MI TIENDA', M, y);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(60);
    const sub = [T.nit ? 'NIT ' + T.nit : '', T.dir, T.ciudad, T.tel ? 'Tel/WhatsApp ' + T.tel : ''].filter(Boolean).join('  ·  ');
    doc.text(doc.splitTextToSize(sub, W - 2 * M - 42), M, y + 4.5);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...navy);
    doc.text(t === 'V' ? 'NOTA DE VENTA' : 'RECIBO DE COBRO', W - M, y, { align: 'right' });
    doc.setFontSize(11); doc.setTextColor(197, 90, 17); doc.text(d.nro, W - M, y + 5, { align: 'right' });
    y += 13; doc.setDrawColor(200); doc.line(M, y, W - M, y); y += 5;
    doc.setTextColor(30); doc.setFontSize(8.5);
  };
  cab();
  const dato = (k, v, x) => { doc.setFont('helvetica', 'bold'); doc.text(k, x, y); doc.setFont('helvetica', 'normal'); doc.text(String(v), x + doc.getTextWidth(k) + 1.5, y); };
  dato('Cliente:', d.cliente.slice(0, 45), M); y += 4.5;
  dato('Fecha:', fechaBO(d.fecha) + ' ' + d.hora, M);
  if (t === 'V') { if (d.nit && d.nit !== '0') dato('NIT/CI:', d.nit, M + 45); dato('Pago:', d.pago === CREDITO ? 'CRÉDITO' : 'CONTADO ' + d.pago, M + 78); }
  y += 4.5;
  if (t === 'V' && d.pago === CREDITO) { dato('Vence:', fechaBO(d.vence), M); y += 4.5; }
  y += 1.5;
  if (t === 'V') {
    const cols = [{ h: 'Cant.', x: M, a: 'left' }, { h: 'Descripción', x: M + 12, a: 'left' }, { h: 'P. unit.', x: W - M - 22, a: 'right' }, { h: 'Subtotal', x: W - M, a: 'right' }];
    const head = () => { doc.setFillColor(64, 64, 64); doc.rect(M, y - 3.6, W - 2 * M, 5.2, 'F'); doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(8); cols.forEach(c => doc.text(c.h, c.x + (c.a === 'left' ? 1 : -1), y, { align: c.a })); doc.setTextColor(30); doc.setFont('helvetica', 'normal'); y += 5; };
    head();
    for (const it of d.items) {
      const desc = doc.splitTextToSize(it.desc + (it.pres === 'UND' ? ' (suelto)' : '') + '  [' + it.cod + ']' + (it.dsc ? '  desc. ' + Math.round(it.dsc * 100) + '%' : ''), W - 2 * M - 12 - 40);
      const hh = desc.length * 3.6 + 1.4;
      if (y + hh > H - 40) { doc.addPage([W, H]); y = M + 4; cab(); head(); }
      doc.text(fmtN(it.cant) + (it.pres === 'UND' ? ' u' : ''), M + 1, y);
      doc.text(desc, M + 13, y);
      doc.text(bs(it.precio), W - M - 23, y, { align: 'right' });
      doc.text(bs(it.sub), W - M - 1, y, { align: 'right' });
      y += hh; doc.setDrawColor(230); doc.line(M, y - 2.6, W - M, y - 2.6);
    }
    y += 2;
    if (d.bruto && r2(d.bruto - d.total) > 0) { doc.text('Subtotal  ' + bs(d.bruto), W - M - 1, y, { align: 'right' }); y += 4; doc.text('Descuento  -' + bs(d.bruto - d.total), W - M - 1, y, { align: 'right' }); y += 4.5; }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...navy);
    doc.text('TOTAL Bs ' + bs(d.total), W - M - 1, y + 1, { align: 'right' }); y += 6;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(60);
    doc.text(doc.splitTextToSize('Son: ' + numLetras(d.total), W - 2 * M), M, y); y += 6;
    if (d.pago === CREDITO) {
      doc.setTextColor(30);
      doc.text('Saldo anterior: Bs ' + bs(d.saldoAnt || 0) + '    Esta nota: Bs ' + bs(d.total) + '    Saldo total: Bs ' + bs((d.saldoAnt || 0) + d.total), M, y); y += 6;
    }
  } else {
    doc.setFontSize(10); doc.setFont('helvetica', 'bold'); doc.setTextColor(...navy);
    doc.text('Recibí la suma de Bs ' + bs(d.monto), M, y); y += 5;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(30);
    doc.text(doc.splitTextToSize('Son: ' + numLetras(d.monto) + '   ·   Forma de pago: ' + d.forma, W - 2 * M), M, y); y += 8;
    if (d.aplicado?.length) { doc.setFont('helvetica', 'bold'); doc.text('Aplicado a:', M, y); doc.setFont('helvetica', 'normal'); y += 4.5; for (const [n, a] of d.aplicado) { doc.text(n, M + 4, y); doc.text('Bs ' + bs(a), M + 50, y, { align: 'right' }); y += 4; } y += 2; }
    doc.text('Saldo anterior: Bs ' + bs(d.saldoAnt) + '     Saldo actual: Bs ' + bs(d.saldoNuevo), M, y); y += 6;
  }
  if (d.obs) { doc.text(doc.splitTextToSize('Observaciones: ' + d.obs, W - 2 * M), M, y); y += 6; }
  if (d.estado !== 'VIGENTE') { doc.setTextColor(198, 40, 40); doc.setFontSize(28); doc.text('ANULADO', W / 2, H / 2, { align: 'center', angle: 25 }); }
  // firmas y pie
  const yf = H - 26;
  doc.setDrawColor(150); doc.setTextColor(90); doc.setFontSize(7.5);
  doc.line(M + 5, yf, M + 50, yf); doc.text('Entregué conforme', M + 27.5, yf + 3.5, { align: 'center' });
  doc.line(W - M - 50, yf, W - M - 5, yf); doc.text('Recibí conforme', W - M - 27.5, yf + 3.5, { align: 'center' });
  if (t === 'V' && T.pie) doc.text(doc.splitTextToSize(T.pie, W - 2 * M), M, H - 15);
  doc.setFontSize(6.5); doc.text('Nota emitida desde el celular' + (d.vendedor ? ' · atendió ' + d.vendedor : ''), M, H - 6);
  return doc;
}

// ------------------------------------------------------------------ PEDIDOS
const pillEstado = e => ({ PENDIENTE: '<span class="pill warn">pendiente</span>', LISTO: '<span class="pill ok">LISTO</span>', ENTREGADO: '<span class="pill">entregado</span>', ANULADO: '<span class="pill bad">anulado</span>' })[e] || '';
const abierto = p => p.estado === 'PENDIENTE' || p.estado === 'LISTO';
function marcarEnviadosPG() {
  const t = ahoraTxt();
  for (const p of S.pedidos) if (!p.enErp) p.enviadoEn = t;
  for (const g of S.gastos) if (!g.enErp) g.enviadoEn = t;
  for (const n of Object.keys(S.pedCambios)) if (!S.pedCambios[n].enviadoEn) S.pedCambios[n].enviadoEn = t;
}
// pedidos del celular + los que trae el catálogo del ERP (con los cambios hechos aquí)
function listaPedidos() {
  const out = [], locales = new Set(S.pedidos.map(p => p.nro));
  for (const p of S.pedidos) out.push(Object.assign({ local: true }, p));
  for (const e of (S.cat?.ped || [])) {
    if (locales.has(e[0])) continue;
    const p = { nro: e[0], fecha: e[1], hora: e[2], cliente: e[3], tel: e[4], entrega: e[5], estado: e[6], total: +e[7] || 0, venta: e[8], obs: e[9], local: false, enErp: true,
      items: (e[10] || []).map(i => ({ cod: i[0], desc: i[1], pres: i[2], cant: +i[3] || 0, precio: +i[4] || 0 })) };
    const c = S.pedCambios[p.nro]; if (c) { p.estado = c.estado; if (c.venta) p.venta = c.venta; }
    out.push(p);
  }
  return out;
}
const buscarPedido = nro => listaPedidos().find(p => p.nro === nro);
function marcarPedidoEntregado(ref, venta) {
  const p = S.pedidos.find(x => x.nro === ref);
  if (p) { p.estado = 'ENTREGADO'; p.venta = venta; if (p.enErp) { p.enErp = false; p.reenvio = true; } p.enviadoEn = ''; }
  else S.pedCambios[ref] = { estado: 'ENTREGADO', venta, enviar: false, enviadoEn: '' };
}
function revertirPedido(ref) {
  const p = S.pedidos.find(x => x.nro === ref);
  if (p && p.estado === 'ENTREGADO') { p.estado = 'PENDIENTE'; p.venta = ''; }
  else if (S.pedCambios[ref] && S.pedCambios[ref].estado === 'ENTREGADO') delete S.pedCambios[ref];
}
function guardarPedido() {
  if (!carrito.items.length) return;
  const cli = cliente(carrito.cliente);
  modal(`<h3>Guardar pedido</h3><div class="muted">${esc(cli.nombre)} · ${carrito.items.length} ítem(s) · Bs ${bs(totalCarrito())} estimado</div>
    ${cli.nombre.toUpperCase() === 'SIN NOMBRE' ? '<div class="warnbox" style="margin-top:8px">Mejor elija el cliente (botón Cambiar) para poder avisarle cuando llegue.</div>' : ''}
    <label class="lbl">¿Para cuándo lo necesita?</label><input id="pEnt" type="date" value="${sumaDias(hoyISO(), 1)}">
    <label class="lbl">Teléfono / WhatsApp del cliente</label><input id="pTel" inputmode="tel" value="${esc(cli.tel || '')}">
    <div class="muted" style="margin-top:6px">El pedido no descuenta stock. Cuando lo entregue, ábralo en Pedidos y toque ENTREGAR.</div>
    <br><div class="row"><button class="btn sec grow" id="pCan">Volver</button><button class="btn grow" id="pOk">Guardar pedido</button></div>`, b => {
    b.querySelector('#pCan').onclick = cerrarModal;
    b.querySelector('#pOk').onclick = () => {
      const ahora = new Date();
      const p = { nro: 'PM-' + pad(S.seqPM), fecha: hoyISO(ahora), hora: horaHM(ahora), cliente: cli.nombre, tel: b.querySelector('#pTel').value.trim(),
        entrega: b.querySelector('#pEnt').value || '', obs: (carrito.obs || '').trim(), estado: 'PENDIENTE', venta: '', enErp: false, vendedor: S.ajustes.vendedor,
        items: carrito.items.map(it => { lineaInfo(it); return { cod: it.cod || '', desc: it.desc + (it.pres === 'UND' ? ' (suelto)' : ''), pres: it.pres || '', cant: it.cant, precio: r2(it.precio * (1 - (it.dsc || 0))) }; }) };
      p.total = r2(p.items.reduce((s, i) => s + r2(i.cant * i.precio), 0));
      S.pedidos.push(p); S.seqPM++;
      if (!guardar()) { S.pedidos.pop(); S.seqPM--; return; }
      pedirSync();
      cerrarModal();
      carrito = nuevoCarrito(); ultimaBusqueda = '';
      render();
      opcionesPedido(p.nro);
    };
  });
}
let filtroPed = 'abiertos';
function renderPedidos() {
  let ps = listaPedidos();
  const ab = ps.filter(abierto), hoy = hoyISO();
  if (filtroPed === 'abiertos') ps = ab;
  ps.sort((a, b) => (abierto(b) - abierto(a)) || (b.fecha + (b.hora || '') + b.nro).localeCompare(a.fecha + (a.hora || '') + a.nro));
  const nListo = ab.filter(p => p.estado === 'LISTO').length;
  $('#main').innerHTML = `<div class="card"><h2>Pedidos de talleres</h2>
    <div class="small">${ab.length} abierto(s)${nListo ? ` · <b style="color:var(--ok)">${nListo} LISTO(S) para entregar</b>` : ''}</div>
    <div class="muted" style="margin-top:6px">Para tomar un pedido: en <b>Vender</b> arme la lista (puede agregar repuestos que no están en el catálogo) y toque <b>GUARDAR PEDIDO</b>.</div>
    <br><button class="btn block" id="pNuevo">+ NUEVO PEDIDO</button></div>
    <div class="seg" id="fP" style="margin-bottom:12px"><button data-f="abiertos" class="${filtroPed === 'abiertos' ? 'on' : ''}">Abiertos</button><button data-f="todos" class="${filtroPed === 'todos' ? 'on' : ''}">Todos</button></div>
    <div class="card"><div class="list res" id="lP">${ps.length ? ps.map(p => `<div class="it" data-n="${esc(p.nro)}"><div class="grow"><div class="t">${esc(p.nro)} · ${esc(p.cliente)}</div>
      <div class="s">${fechaBO(p.fecha)}${p.entrega ? ' · entrega ' + fechaBO(p.entrega) : ''} · ${p.items.length} ítem(s) ${pillEstado(p.estado)}${abierto(p) && p.entrega && p.entrega < hoy ? ' <span class="pill bad">atrasado</span>' : ''}${p.local && !p.enErp ? ' <span class="pill warn">falta ERP</span>' : ''}</div></div>
      <div class="money" style="font-weight:700">${p.total ? 'Bs ' + bs(p.total) : ''}</div></div>`).join('') : '<div class="empty">Sin pedidos</div>'}</div></div>`;
  $('#pNuevo').onclick = () => { ir('vender'); toast('Arme el pedido y toque GUARDAR PEDIDO', 3500); };
  $('#fP').onclick = e => { const x = e.target.closest('button'); if (x) { filtroPed = x.dataset.f; renderPedidos(); } };
  $('#lP').onclick = e => { const it = e.target.closest('.it'); if (it) opcionesPedido(it.dataset.n); };
}
function opcionesPedido(nro) {
  const p = buscarPedido(nro); if (!p) return;
  const tel = p.tel || cliente(p.cliente).tel || '';
  modal(`<h3>Pedido ${esc(p.nro)} ${pillEstado(p.estado)}</h3>
    <div class="muted">${esc(p.cliente)}${p.venta ? ' · venta ' + esc(p.venta) : ''}${p.local ? '' : ' · registrado en el ERP'}</div>
    <pre class="ticket" style="margin-top:10px">${esc(textoTicket(p, 'P', Math.min(S.ajustes.cols, 42)))}</pre>
    ${abierto(p) ? `<button class="btn or block" id="qEnt">ENTREGAR (VENDER)</button><br><br>` : ''}
    <div class="row"><button class="btn sec grow" id="qWa">WhatsApp${tel ? ' ' + esc(tel) : ''}</button><button class="btn sec grow" id="qImp">Imprimir</button></div><br>
    ${abierto(p) ? `<button class="btn bad block" id="qAnu">Anular pedido</button><br><br>` : ''}
    <button class="btn sec block" id="qCer">Cerrar</button>`, b => {
    b.querySelector('#qCer').onclick = cerrarModal;
    b.querySelector('#qWa').onclick = () => abrirWhatsApp(tel, textoTicket(p, 'P', 40, false, true));
    b.querySelector('#qImp').onclick = () => imprimirRawBT(textoTicket(p, 'P', S.ajustes.cols, S.ajustes.escpos));
    b.querySelector('#qEnt')?.addEventListener('click', () => { cerrarModal(); entregarPedido(p.nro); });
    b.querySelector('#qAnu')?.addEventListener('click', async () => {
      if (!(await confirmar(`¿Anular el pedido ${p.nro} de ${p.cliente}?`, 'Anular'))) return;
      anularPedido(p.nro); render(); toast(p.nro + ' anulado');
    });
  });
}
function anularPedido(nro) {
  const p = S.pedidos.find(x => x.nro === nro);
  if (p) { p.estado = 'ANULADO'; if (p.enErp) { p.enErp = false; p.reenvio = true; } p.enviadoEn = ''; }
  else S.pedCambios[nro] = { estado: 'ANULADO', venta: '', enviar: true, enviadoEn: '' };
  guardar(); pedirSync();
}
async function entregarPedido(nro) {
  const p = buscarPedido(nro); if (!p) return;
  if (carrito.items.length && !(await confirmar('La nota de venta actual tiene repuestos. ¿Reemplazarla por este pedido?', 'Reemplazar'))) return;
  const cli = cliente(p.cliente), libres = [];
  carrito = Object.assign(nuevoCarrito(), { cliente: cli.nombre, pedidoRef: p.nro, obs: 'Pedido ' + p.nro });
  for (const it of p.items) {
    const pr = it.cod ? prod(it.cod) : null;
    if (!pr) { libres.push('· ' + it.desc + ' x ' + fmtN(it.cant)); continue; }
    const suelto = it.pres === 'UND' && pr.fac > 1;
    const lista = precioDe(pr, cli.lista, suelto);
    carrito.items.push({ cod: pr.cod, desc: pr.desc, pres: suelto ? 'UND' : '', cant: it.cant, precio: it.precio > 0 ? it.precio : lista, dsc: 0, manual: it.precio > 0 && Math.abs(it.precio - lista) > 0.001 });
  }
  ultimaBusqueda = '';
  ir('vender');
  if (libres.length) aviso('Estos repuestos del pedido no están en el catálogo del celular y no se agregaron:\n' + libres.join('\n') +
    '\n\nCréelos en el ERP (NUEVO REPUESTO + COMPRA), sincronice, y véndalos. O véndalos aparte.', 'Revise el pedido');
}

// ------------------------------------------------------------------ GASTOS
const CATS_DEF = ['COMBUSTIBLE', 'TRANSPORTE / PASAJES', 'ALIMENTACIÓN', 'TELÉFONO / INTERNET', 'FLETE / ENVÍOS', 'MANTENIMIENTO VEHÍCULO', 'OTROS'];
let gastoCat = '', gastoForma = 'EFECTIVO';
function renderGastos() {
  const cats = S.cat?.catGastos?.length ? S.cat.catGastos : CATS_DEF;
  const hoy = hoyISO(), mes = hoy.slice(0, 7);
  const vig = S.gastos.filter(g => g.estado === 'VIGENTE');
  const tHoy = r2(vig.filter(g => g.fecha === hoy).reduce((s, g) => s + g.monto, 0));
  const tMes = r2(vig.filter(g => g.fecha.slice(0, 7) === mes).reduce((s, g) => s + g.monto, 0));
  const lista = S.gastos.slice().sort((a, b) => (b.fecha + b.hora + b.nro).localeCompare(a.fecha + a.hora + a.nro)).slice(0, 60);
  $('#main').innerHTML = `<div class="card"><h2>Nuevo gasto</h2>
    <label class="lbl">Categoría</label><div class="chips" id="gCats">${cats.map(c => `<button class="chip ${gastoCat === c ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <label class="lbl">Monto (Bs)</label><input id="gMonto" inputmode="decimal" placeholder="0.00">
    <label class="lbl">Detalle (opcional)</label><input id="gDet" placeholder="Ej.: gasolina 20 lt, pasaje a El Alto">
    <label class="lbl">Forma de pago</label><div class="seg" id="gForma">${['EFECTIVO', 'QR', 'TRANSFERENCIA'].map(f => `<button data-f="${f}" class="${gastoForma === f ? 'on' : ''}">${f === 'TRANSFERENCIA' ? 'TRANSF.' : f}</button>`).join('')}</div>
    <br><button class="btn ok block" id="gReg">REGISTRAR GASTO</button></div>
    <div class="card"><div class="row small"><div class="grow">Gastos de hoy</div><div class="money">Bs ${bs(tHoy)}</div></div>
    <div class="row small"><div class="grow">Este mes (anotados en el celular)</div><div class="money">Bs ${bs(tMes)}</div></div></div>
    <div class="card"><div class="list res" id="lG">${lista.length ? lista.map(g => `<div class="it" data-n="${esc(g.nro)}"><div class="grow"><div class="t">${esc(g.cat)}${g.det ? ' · ' + esc(g.det) : ''}</div>
      <div class="s">${esc(g.nro)} · ${fechaBO(g.fecha)} ${esc(g.hora)} · ${esc(g.forma)}${g.estado !== 'VIGENTE' ? ' <span class="pill bad">anulado</span>' : ''}${g.enErp ? ' <span class="pill ok">en ERP</span>' : ' <span class="pill warn">falta ERP</span>'}</div></div>
      <div class="money" style="font-weight:700">Bs ${bs(g.monto)}</div></div>`).join('') : '<div class="empty">Sin gastos anotados</div>'}</div></div>`;
  $('#gCats').onclick = e => { const x = e.target.closest('button'); if (!x) return; gastoCat = x.dataset.c; document.querySelectorAll('#gCats .chip').forEach(y => y.classList.toggle('on', y === x)); };
  $('#gForma').onclick = e => { const x = e.target.closest('button'); if (!x) return; gastoForma = x.dataset.f; document.querySelectorAll('#gForma button').forEach(y => y.classList.toggle('on', y === x)); };
  $('#gReg').onclick = () => registrarGasto(gastoCat, numIn($('#gMonto').value), $('#gDet').value, gastoForma);
  $('#lG').onclick = e => { const it = e.target.closest('.it'); if (it) opcionesGasto(it.dataset.n); };
}
function registrarGasto(cat, monto, det, forma) {
  if (!cat) return toast('Elija la categoría');
  monto = r2(monto);
  if (!(monto > 0)) return toast('Escriba el monto');
  const ahora = new Date();
  const g = { nro: 'GM-' + pad(S.seqGM), fecha: hoyISO(ahora), hora: horaHM(ahora), cat, det: String(det || '').trim().toUpperCase(), monto, forma: forma || 'EFECTIVO',
    estado: 'VIGENTE', enErp: false, vendedor: S.ajustes.vendedor };
  S.gastos.push(g); S.seqGM++;
  if (!guardar()) { S.gastos.pop(); S.seqGM--; return; }
  pedirSync();
  gastoCat = '';
  render(); toast('Gasto ' + g.nro + ' registrado: Bs ' + bs(monto));
  return g;
}
function opcionesGasto(nro) {
  const g = S.gastos.find(x => x.nro === nro); if (!g) return;
  modal(`<h3>Gasto ${esc(g.nro)}</h3><div>${esc(g.cat)}${g.det ? '<br>' + esc(g.det) : ''}</div>
    <div class="muted">${fechaBO(g.fecha)} ${esc(g.hora)} · ${esc(g.forma)} · <b>Bs ${bs(g.monto)}</b>${g.estado !== 'VIGENTE' ? ' · ANULADO' : ''}</div><br>
    ${g.estado === 'VIGENTE' ? '<button class="btn bad block" id="gAnu">Anular gasto</button><br><br>' : ''}
    <button class="btn sec block" id="gCer">Cerrar</button>`, b => {
    b.querySelector('#gCer').onclick = cerrarModal;
    b.querySelector('#gAnu')?.addEventListener('click', async () => {
      if (!(await confirmar(`¿Anular el gasto ${g.nro} (Bs ${bs(g.monto)})?`, 'Anular'))) return;
      anularGasto(g.nro); render(); toast(g.nro + ' anulado');
    });
  });
}
function anularGasto(nro) {
  const g = S.gastos.find(x => x.nro === nro); if (!g) return;
  g.estado = 'ANULADO'; if (g.enErp) { g.enErp = false; g.reenvio = true; } g.enviadoEn = '';
  guardar(); pedirSync();
}

// ------------------------------------------------------------------ MENÚ
function renderMenu() {
  const nV = S.ventas.filter(v => !v.enErp).length, nC = S.cobros.filter(c => !c.enErp).length, nK = S.clientesNuevos.length;
  const nPG = pendPedidos().length + Object.keys(S.pedCambios).filter(n => S.pedCambios[n].enviar).length + pendGastos().length;
  $('#main').innerHTML = `
  <div class="card"><h2>Sincronizar por internet</h2>
    ${syncListo() ? `<button class="btn block" id="mSync">SINCRONIZAR AHORA</button>
      <div class="muted" style="margin-top:6px"><b>Es automático:</b> cada nota, cobro, pedido o gasto se envía solo apenas hay internet, y cada 2 minutos se baja el stock, precios y deudas al día. El ERP los registra solo mientras está abierto en la PC. Este botón lo hace al instante.</div>
      ${S.sync.error ? `<div class="warnbox" style="margin-top:6px">Último intento sin conexión: ${esc(S.sync.error)}. Se reintenta solo.</div>` : ''}
      ${S.sync.ult ? `<div class="muted" style="margin-top:4px">Última sincronización: ${esc(S.sync.ult)}</div>` : ''}`
    : '<div class="small">Todavía no está configurado. Se configura solo al cargar un catálogo del ERP que ya tenga la sincronización activada, o escriba aquí los datos.</div>'}
    <details style="margin-top:8px"><summary class="small">Datos del buzón</summary>
      <label class="lbl">Dirección (termina en /exec)</label><input id="sUrl" value="${esc(S.sync.url)}" autocomplete="off">
      <label class="lbl">Clave</label><input id="sClave" value="${esc(S.sync.clave)}" autocomplete="off">
      <br><button class="btn sec block" id="sGuardar" style="margin-top:8px">Guardar y probar</button></details></div>
  <div class="card"><h2>Pasar al ERP por archivo</h2>
    ${nV + nC + nK + nPG ? `<div class="warnbox">${nV} nota(s), ${nC} cobro(s), ${nK} cliente(s) nuevo(s)${nPG ? ` y ${nPG} pedido(s)/gasto(s)` : ''} todavía no están en el ERP.</div>` : '<div class="okbox">Todo lo del celular ya está en el ERP.</div>'}
    <button class="btn or block" id="mEnviar" ${nV + nC + nK + nPG ? '' : 'disabled'}>ENVIAR VENTAS AL ERP</button>
    <div class="muted" style="margin-top:6px">Genera un archivo .txt: mándelo a su PC (WhatsApp) y en el ERP use <b>IMPORTAR VENTAS DEL CELULAR</b>. Puede enviarlo las veces que quiera: el ERP no duplica.</div>
    ${S.ultEnvio ? `<div class="muted" style="margin-top:4px">Último envío: ${esc(S.ultEnvio)}</div>` : ''}</div>
  <div class="card"><h2>Catálogo del ERP</h2>
    <div class="small">${S.cat ? `Generado: <b>${esc(S.cat.generado)}</b> · ${S.cat.p.length} repuestos · ${S.cat.c.length} clientes` : 'Sin catálogo'}</div>
    <br><button class="btn block" id="mCargar">CARGAR CATÁLOGO DEL ERP</button>
    <div class="muted" style="margin-top:6px">Cárguelo cada vez que salga a vender: trae stock, precios y deudas al día, y marca lo que el ERP ya importó.</div></div>
  <div class="card"><h2>Ajustes</h2>
    <label class="lbl">Nombre de quien vende (sale en la nota)</label><input id="aVend" value="${esc(S.ajustes.vendedor)}">
    <label class="lbl">Ancho de la impresora</label>
    <div class="seg" id="aCols"><button data-c="48" class="${S.ajustes.cols == 48 ? 'on' : ''}">80 mm (48)</button><button data-c="42" class="${S.ajustes.cols == 42 ? 'on' : ''}">80 mm (42)</button><button data-c="32" class="${S.ajustes.cols == 32 ? 'on' : ''}">58 mm (32)</button></div>
    <label class="lbl">Negritas y letra grande (ESC/POS)</label>
    <div class="seg" id="aEsc"><button data-e="1" class="${S.ajustes.escpos ? 'on' : ''}">Sí</button><button data-e="0" class="${!S.ajustes.escpos ? 'on' : ''}">No (texto simple)</button></div>
    <br><button class="btn sec block" id="mPrueba">Imprimir página de prueba</button></div>
  <div class="card"><h2>Respaldo</h2>
    <div class="row"><button class="btn sec grow" id="mResp">Guardar respaldo</button><button class="btn sec grow" id="mRest">Restaurar</button></div>
    <div class="muted" style="margin-top:6px">El respaldo guarda todo lo del celular (ventas, cobros, clientes nuevos y catálogo) en un archivo.</div></div>
  <div class="card"><h2>Empezar de cero</h2>
    <div class="small">Borra las notas, cobros, pedidos, gastos y clientes nuevos de este celular y reinicia la numeración (NM-000001…). Conserva el catálogo, el buzón y los ajustes. Úselo para quitar pruebas antes de empezar a vender.</div>
    <br><button class="btn bad block" id="mCero">BORRAR PRUEBAS Y EMPEZAR DE CERO</button></div>
  <div class="card"><h2>Ayuda</h2><div class="small">
    <p><b>Impresora:</b> instale <b>RawBT</b> desde Play Store, empareje la impresora por Bluetooth y elíjala en RawBT. En RawBT › Ajustes ponga la página de códigos <i>CP858</i> o <i>PC850</i> para que salgan las tildes y la ñ.</p>
    <p><b>Instalar como app:</b> en Chrome toque ⋮ › <i>Agregar a pantalla principal</i> (o <i>Instalar app</i>). Funciona sin internet.</p>
    <p><b>Importante:</b> los datos viven solo en este celular. Pase sus ventas al ERP seguido y no borre los datos de Chrome.</p>
    <p class="muted">Versión ${APP_VER}</p></div></div>`;
  $('#mEnviar').onclick = enviarAlErp;
  if ($('#mSync')) $('#mSync').onclick = () => sincronizar();
  $('#sGuardar').onclick = async () => {
    S.sync.url = $('#sUrl').value.trim(); S.sync.clave = $('#sClave').value.trim(); guardar();
    try { await llamarBuzon({ accion: 'ping' }); toast('Conexión correcta'); renderMenu(); cabecera(); }
    catch (err) { aviso('No se pudo conectar: ' + err.message); }
  };
  $('#mCargar').onclick = () => $('#fileCat').click();
  $('#aVend').onchange = e => { S.ajustes.vendedor = e.target.value.trim(); guardar(); toast('Guardado'); };
  $('#aCols').onclick = e => { const x = e.target.closest('button'); if (!x) return; S.ajustes.cols = +x.dataset.c; guardar(); renderMenu(); };
  $('#aEsc').onclick = e => { const x = e.target.closest('button'); if (!x) return; S.ajustes.escpos = x.dataset.e === '1'; guardar(); renderMenu(); };
  $('#mPrueba').onclick = () => {
    const w = S.ajustes.cols, E = S.ajustes.escpos;
    const t = (E ? '\x1b@\x1ba\x01\x1d!\x11' : '') + 'PRUEBA' + (E ? '\x1d!\x00' : '') + '\n' + (E ? '' : '') + 'Impresora OK\n' + (E ? '\x1ba\x00' : '') + '-'.repeat(w) + '\n' + '1234567890'.repeat(Math.ceil(w / 10)).slice(0, w) + '\nÁÉÍÓÚ áéíóú Ññ ¿? ¡!\nBs 1.234,50\n' + '-'.repeat(w) + '\n\n\n';
    imprimirRawBT(t);
  };
  $('#mResp').onclick = () => compartirArchivo(new Blob([JSON.stringify(S)], { type: 'application/json' }), 'respaldo_vendedor_' + hoyISO() + '.json', 'Respaldo', '');
  $('#mRest').onclick = () => $('#fileResp').click();
  $('#mCero').onclick = empezarDeCero;
}
function empezarDeCero() {
  const n = S.ventas.length + S.cobros.length + S.pedidos.length + S.gastos.length + S.clientesNuevos.length;
  const nf = totalPendientes();
  modal(`<h3>Empezar de cero</h3>
    <div>Se borrarán <b>${n}</b> documento(s) de este celular: ${S.ventas.length} nota(s), ${S.cobros.length} cobro(s), ${S.pedidos.length} pedido(s), ${S.gastos.length} gasto(s) y ${S.clientesNuevos.length} cliente(s) nuevo(s).</div>
    ${nf ? `<div class="warnbox" style="margin-top:8px">${nf} de ellos todavía NO están en el ERP. Si alguno es una venta real, cancele y páselo al ERP primero.</div>` : ''}
    <div class="muted" style="margin-top:8px">Se conservan el catálogo, el buzón de internet y los ajustes. Esto no se puede deshacer (salvo con un respaldo).</div>
    <label class="lbl">Para confirmar escriba BORRAR</label><input id="zConf" autocomplete="off" autocapitalize="characters">
    <br><div class="row" style="margin-top:10px"><button class="btn sec grow" id="zNo">Cancelar</button><button class="btn bad grow" id="zSi">Borrar todo</button></div>`, b => {
    b.querySelector('#zNo').onclick = cerrarModal;
    b.querySelector('#zSi').onclick = () => {
      if (b.querySelector('#zConf').value.trim().toUpperCase() !== 'BORRAR') return toast('Escriba BORRAR para confirmar');
      Object.assign(S, { ventas: [], cobros: [], clientesNuevos: [], pedidos: [], gastos: [], pedCambios: {},
        seqNM: 1, seqCM: 1, seqPM: 1, seqGM: 1, ultEnvio: null });
      S.sync.ult = null; S.sync.ultTexto = ''; S.sync.catFecha = '';
      carrito = nuevoCarrito();
      if (S.cat) cargarCatalogo(S.cat, true);
      guardar(); cerrarModal(); indexar(); ir('vender');
      aviso('Listo: el celular quedó limpio. La próxima nota será NM-' + pad(S.seqNM) + '.', 'Empezar de cero');
    };
  });
}

// ------------------------------------------------------------------ archivos
$('#fileCat').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    let t = await f.text(); t = t.replace(/^\uFEFF/, '');
    const o = JSON.parse(t);
    if (o.tipo !== 'ERP-REPUESTOS-CATALOGO') throw new Error('El archivo no es un catálogo del ERP.');
    cargarCatalogo(o);
  } catch (err) { aviso('No se pudo cargar el catálogo: ' + err.message); }
};
function cargarCatalogo(o, silencioso = false) {
  const impNM = new Set(o.imp?.NM || []), impCM = new Set(o.imp?.CM || []);
  let marcadas = 0;
  for (const v of S.ventas) if (!v.enErp && impNM.has(v.nro)) { v.enErp = true; marcadas++; }
  for (const c of S.cobros) if (!c.enErp && impCM.has(c.nro)) { c.enErp = true; marcadas++; }
  // las anuladas en el celular ya enviadas al ERP se dan por cerradas al recibir un catálogo posterior al envío
  for (const v of S.ventas) if (!v.enErp && v.estado !== 'VIGENTE' && v.enviado) v.enErp = true;
  for (const c of S.cobros) if (!c.enErp && c.estado !== 'VIGENTE' && c.enviado) c.enErp = true;
  S.seqNM = Math.max(S.seqNM, (+o.imp?.ultNM || 0) + 1);
  S.seqCM = Math.max(S.seqCM, (+o.imp?.ultCM || 0) + 1);
  const nombres = new Set(o.c.map(c => c[0].toUpperCase()));
  S.clientesNuevos = S.clientesNuevos.filter(c => !nombres.has(c.nombre.toUpperCase()));
  // limpia lo ya pasado al ERP con más de 60 días
  const lim = sumaDias(hoyISO(), -60);
  S.ventas = S.ventas.filter(v => !(v.enErp && v.fecha < lim));
  S.cobros = S.cobros.filter(c => !(c.enErp && c.fecha < lim));
  // pedidos y gastos: "en ERP" si el ERP los tiene y, si se reenviaron (anulado/entregado), el catálogo es posterior al envío
  const impPM = new Set(o.imp?.PM || []), impGM = new Set(o.imp?.GM || []), gen = o.generado || '';
  const pedErp = new Map((o.ped || []).map(x => [x[0], x]));
  for (const p of S.pedidos) {
    if (!p.enErp && impPM.has(p.nro) && (!p.reenvio || (p.enviadoEn && gen > p.enviadoEn))) { p.enErp = true; p.reenvio = false; marcadas++; }
    else if (!p.enErp && !impPM.has(p.nro) && p.estado === 'ANULADO' && p.enviadoEn && gen > p.enviadoEn) p.enErp = true;
    const e = pedErp.get(p.nro);
    if (e && p.enErp && e[6] !== p.estado && (e[6] === 'ENTREGADO' || e[6] === 'ANULADO' || (e[6] === 'LISTO' && p.estado === 'PENDIENTE'))) { p.estado = e[6]; if (e[8]) p.venta = e[8]; }
  }
  for (const g of S.gastos) {
    if (!g.enErp && impGM.has(g.nro) && (!g.reenvio || (g.enviadoEn && gen > g.enviadoEn))) { g.enErp = true; g.reenvio = false; marcadas++; }
    else if (!g.enErp && !impGM.has(g.nro) && g.estado !== 'VIGENTE' && g.enviadoEn && gen > g.enviadoEn) g.enErp = true;
  }
  for (const n of Object.keys(S.pedCambios)) if (S.pedCambios[n].enviadoEn && gen > S.pedCambios[n].enviadoEn) delete S.pedCambios[n];
  S.seqPM = Math.max(S.seqPM || 1, (+o.imp?.ultPM || 0) + 1);
  S.seqGM = Math.max(S.seqGM || 1, (+o.imp?.ultGM || 0) + 1);
  S.pedidos = S.pedidos.filter(p => !(p.enErp && p.fecha < lim && (p.estado === 'ENTREGADO' || p.estado === 'ANULADO')));
  S.gastos = S.gastos.filter(g => !(g.enErp && g.fecha < lim));
  S.cat = o;
  if (o.sync && o.sync.url) { S.sync.url = o.sync.url; S.sync.clave = o.sync.clave || ''; }
  guardar(); indexar(); if (silencioso !== 'auto') render();
  const faltan = pendVentas().length + pendCobros().length;
  if (silencioso) return { marcadas, faltan };
  aviso(`Catálogo del ${o.generado} cargado: ${o.p.length} repuestos y ${o.c.length} clientes.` +
    (marcadas ? `\n${marcadas} documento(s) del celular ya figuran en el ERP.` : '') +
    (faltan ? `\n\nOjo: ${faltan} documento(s) del celular todavía no están en el ERP; su stock y deudas se descuentan aquí hasta que los importe.` : ''), 'Catálogo cargado');
}
$('#fileResp').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const o = JSON.parse((await f.text()).replace(/^\uFEFF/, ''));
    if (!o || !Array.isArray(o.ventas)) throw new Error('No es un respaldo de esta app.');
    if (!(await confirmar('Esto reemplaza TODOS los datos del celular por los del respaldo. ¿Continuar?', 'Restaurar'))) return;
    S = Object.assign(estadoVacio(), o); guardar(); indexar(); render(); toast('Respaldo restaurado');
  } catch (err) { aviso('No se pudo restaurar: ' + err.message); }
};

const limpia = s => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
function textoParaErp() {
  const L = ['ERP-REPUESTOS-VENTAS\t1\t' + limpia(S.ajustes.vendedor) + '\t' + new Date().toISOString()];
  for (const c of S.clientesNuevos) L.push(['K', c.nombre, c.nit, c.tel, c.lista, c.dir, c.tipo].map(limpia).join('\t'));
  for (const v of S.ventas.filter(v => !v.enErp)) {
    L.push(['V', v.nro, v.fecha, v.hora, v.cliente, v.nit, v.lista, v.pago, v.total.toFixed(2), (v.vendedor ? 'Vendió ' + v.vendedor + '. ' : '') + v.obs, v.estado, v.pedido || ''].map(limpia).join('\t'));
    for (const it of v.items) L.push(['D', v.nro, it.cod, it.pres, String(it.cant), it.precio.toFixed(2), String(it.dsc || 0)].map(limpia).join('\t'));
  }
  for (const c of S.cobros.filter(c => !c.enErp)) L.push(['C', c.nro, c.fecha, c.hora, c.cliente, c.monto.toFixed(2), c.forma, c.obs, c.estado].map(limpia).join('\t'));
  for (const p of S.pedidos.filter(p => !p.enErp)) {
    L.push(['P', p.nro, p.fecha, p.hora, p.cliente, p.tel, p.entrega || '', p.total.toFixed(2), (p.vendedor ? 'Tomó ' + p.vendedor + '. ' : '') + (p.obs || ''), p.estado, p.venta || ''].map(limpia).join('\t'));
    for (const it of p.items) L.push(['Q', p.nro, it.cod || '', it.desc, it.pres || '', String(it.cant), (+it.precio || 0).toFixed(2)].map(limpia).join('\t'));
  }
  for (const n of Object.keys(S.pedCambios)) if (S.pedCambios[n].enviar) L.push(['P', n, '', '', '', '', '', '', '', S.pedCambios[n].estado, S.pedCambios[n].venta || ''].map(limpia).join('\t'));
  for (const g of S.gastos.filter(g => !g.enErp)) L.push(['G', g.nro, g.fecha, g.hora, g.cat, g.det, g.monto.toFixed(2), g.forma, g.estado].map(limpia).join('\t'));
  return L.join('\r\n') + '\r\n';
}
async function enviarAlErp() {
  const txt = textoParaErp();
  const ahora = new Date();
  const nombre = 'ventas_celular_' + hoyISO(ahora) + '_' + horaHM(ahora).replace(':', '') + '.txt';
  const ok = await compartirArchivo(new Blob([txt], { type: 'text/plain' }), nombre, 'Ventas del celular', 'Ventas del celular para importar en el ERP');
  if (ok) {
    for (const v of S.ventas) if (!v.enErp) v.enviado = true;
    for (const c of S.cobros) if (!c.enErp) c.enviado = true;
    marcarEnviadosPG();
    S.ultEnvio = fechaBO(hoyISO(ahora)) + ' ' + horaHM(ahora);
    guardar(); render();
    aviso('Mande el archivo a su PC y en el ERP use IMPORTAR VENTAS DEL CELULAR.\n\nDespués, en el ERP use ENVIAR CATÁLOGO AL CELULAR y cárguelo aquí: así estas notas quedan marcadas como "en ERP".', 'Archivo listo');
  }
}

// ------------------------------------------------------------------ SINCRONIZACIÓN POR INTERNET
function syncListo() { return !!(S.sync && /^https:\/\/script\.google(usercontent)?\.com\//.test(S.sync.url) && S.sync.clave); }
async function llamarBuzon(cuerpo, ms = 45000) {
  if (!navigator.onLine) throw new Error('No hay internet en este momento.');
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    // text/plain evita la verificación previa (CORS) de Google
    const r = await fetch(S.sync.url, { method: 'POST', body: JSON.stringify(Object.assign({ clave: S.sync.clave }, cuerpo)), redirect: 'follow', signal: ctl.signal });
    const o = JSON.parse(await r.text());
    if (!o.ok) throw new Error(o.error || 'el buzón respondió con error');
    return o;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('El buzón tardó demasiado. Intente de nuevo.');
    if (e instanceof SyntaxError) throw new Error('Respuesta rara del buzón: revise la dirección.');
    throw e;
  } finally { clearTimeout(t); }
}
let sincronizando = false;
// Sincronización automática: después de cada venta/cobro/pedido/gasto, al abrir la app,
// al volver la conexión y cada 2 minutos mientras la app está en pantalla.
function pedirSync(ms = 1500) {
  if (!syncListo()) return;
  clearTimeout(pedirSync._h);
  pedirSync._h = setTimeout(() => sincronizar('auto'), ms);
}
async function sincronizar(silencioso = false) {
  const auto = silencioso === 'auto';
  if (sincronizando || !syncListo()) return;
  if (auto && navigator.onLine === false) { cabecera(); return; }
  sincronizando = true; $('#hSync').classList.add('gira');
  let subidas = 0, res = null;
  try {
    const nTot = totalPendientes();
    if (nTot) {
      const txt = textoParaErp();
      const sinCab = txt.slice(txt.indexOf('\n'));        // la cabecera lleva la hora: no cuenta para comparar
      if (sinCab !== S.sync.ultTexto) {
        await llamarBuzon({ accion: 'subirVentas', vendedor: S.ajustes.vendedor, datos: txt });
        for (const v of S.ventas) if (!v.enErp) v.enviado = true;
        for (const c of S.cobros) if (!c.enErp) c.enviado = true;
        marcarEnviadosPG();
        S.sync.ultTexto = sinCab; subidas = nTot;
      }
    }
    // en automático solo baja el catálogo si el ERP subió uno nuevo (ahorra datos del celular)
    let bajar = !auto || subidas > 0 || totalPendientes() > 0;
    if (!bajar) { const pg = await llamarBuzon({ accion: 'ping' }); bajar = !!pg.catalogo && pg.catalogo !== S.sync.catFecha; }
    if (bajar) {
      const o = await llamarBuzon({ accion: 'bajarCatalogo' });
      if (o.datos) {
        const cat = JSON.parse(o.datos);
        if (cat.tipo === 'ERP-REPUESTOS-CATALOGO') res = cargarCatalogo(cat, auto ? 'auto' : true);
        S.sync.catFecha = o.fecha || '';
      }
    }
    const ahora = new Date();
    S.sync.ult = fechaBO(hoyISO(ahora)) + ' ' + horaHM(ahora);
    S.sync.error = '';
    guardar();
    if (auto) {                       // no redibuja la pantalla de venta (no se pierde lo que se está escribiendo)
      cabecera();
      if (vista === 'notas' || vista === 'menu' || vista === 'pedidos' || vista === 'gastos') render();
      if (subidas) toast('✓ ' + subidas + ' documento(s) enviados al ERP por internet', 2500);
      return;
    }
    render();
    const msg = (subidas ? `Subidos ${subidas} documento(s). ` : '') +
      (res ? `Catálogo del ${S.cat.generado}.` + (res.faltan ? ` Faltan ${res.faltan} en el ERP: en la PC use SINCRONIZAR CELULAR.` : ' Todo al día.') : 'El ERP todavía no subió catálogo.');
    if (silencioso) toast(msg, 3500); else aviso(msg, 'Sincronizado');
  } catch (err) {
    S.sync.error = err.message;
    guardar();
    if (auto) { cabecera(); return; }
    if (silencioso) toast('Sin sincronizar: ' + err.message, 3500);
    else aviso('No se pudo sincronizar: ' + err.message + '\n\nSus ventas siguen guardadas en el celular. También puede usar ENVIAR VENTAS AL ERP (archivo).');
  } finally { sincronizando = false; $('#hSync').classList.remove('gira'); }
}
$('#hSync').onclick = () => sincronizar();
setInterval(() => { if (document.visibilityState === 'visible') sincronizar('auto'); }, 120000);
window.addEventListener('online', () => pedirSync(500));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pedirSync(800); });

// ------------------------------------------------------------------ inicio
indexar();
render();
pedirSync(3000);
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
window.addEventListener('beforeunload', guardar);
// para pruebas automáticas
window.__app = { sincronizar, llamarBuzon, listaPedidos, entregarPedido, anularPedido, registrarGasto, anularGasto, guardarPedido, itemLibre, totalPendientes, carritoSet: c => { carrito = c; }, ir, pdfB64: (d, t, tam) => { const { jsPDF } = window.jspdf; return (tam === '80' ? pdf80(jsPDF, d, t) : pdfCarta(jsPDF, d, t)).output('datauristring'); }, S: () => S, cargarCatalogo, textoParaErp, textoTicket, numLetras, buscar, saldoCliente, deudas, stockDisp: c => stockDisp(prod(c)), carrito: () => carrito, agregar, registrarVenta };
