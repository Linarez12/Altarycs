// Armazón de la ventana de control: barra superior, menú lateral, barra de estado,
// atajos de teclado y enrutamiento entre vistas.
import { S, api, call, h, icon, btn, toast, modal, emit, on, reloadData } from './core.js';
import { fmtClock } from 'app://ui/shared/render.js';

const VIEWS = [
  { id: 'home', label: 'Inicio', icon: 'home' },
  { id: 'songs', label: 'Canciones', icon: 'music' },
  { id: 'bible', label: 'Biblia', icon: 'book' },
  { id: 'presentations', label: 'Presentaciones', icon: 'slides' },
  { id: 'playlists', label: 'Lista del servicio', icon: 'list' },
  { id: 'themes', label: 'Temas', icon: 'palette' },
  { id: 'media', label: 'Fondos y medios', icon: 'image' },
  { id: 'ai', label: 'IA Asistente', icon: 'sparkles', cls: 'ai' },
  { sep: true },
  { id: 'team', label: 'Equipo y agenda', icon: 'users' },
  { id: 'reports', label: 'Reportes', icon: 'chart' },
  { id: 'import', label: 'Importar / Migrar', icon: 'import' },
  { id: 'backups', label: 'Respaldos', icon: 'database' },
  { id: 'settings', label: 'Configuración', icon: 'settings' }
];

const loaded = {};
async function loadView(id) {
  if (!loaded[id]) loaded[id] = await import(`./views/${id}.js`);
  return loaded[id];
}

let cleanup = null;
export async function go(view, opts = {}) {
  S.view = view;
  Object.assign(S, opts);
  cleanup?.(); cleanup = null;
  const root = document.getElementById('view');
  root.innerHTML = '';
  renderSidebar();
  try {
    const mod = await loadView(view);
    if (S.view !== view) return;
    cleanup = (await mod.render(root)) || null;
  } catch (e) { console.error(e); root.appendChild(h('div.empty', 'Error al abrir la vista: ' + e.message)); }
}
window.__go = go;

function renderSidebar() {
  const nav = document.getElementById('sidebar');
  nav.innerHTML = '';
  for (const v of VIEWS) {
    if (v.sep) { nav.appendChild(h('div.nav-sep')); continue; }
    nav.appendChild(h('button.nav-item', { class: (S.view === v.id ? 'active ' : '') + (v.cls || ''), title: v.label, onclick: () => go(v.id) }, icon(v.icon, 19), h('span', v.label)));
  }
}

// ---------- Barra superior ----------
const L = cmd => call('live.cmd', cmd);
function renderTopbar() {
  const tb = document.getElementById('topbar');
  const s = S.live || {};
  const t = s.timer || {};
  tb.innerHTML = '';
  const tbtn = (label, ic, on, onclick, extra = '', title) => h('button.tb-btn', { class: (on ? 'on ' : '') + extra, onclick, title: title || label }, icon(ic, 20), h('span', label));
  tb.append(
    h('div.brand', { title: 'Altarycs — Proyección y Letras en Vivo' }, h('img.brand-sym', { src: 'app://ui/assets/simbolo.png', alt: '' }), h('span', h('b', 'Altarycs'), h('small', 'Proyección y Letras en Vivo'))),
    tbtn('Proyección', 'monitor', S.windows.output, () => call('windows.toggle', 'output').then(w => { S.windows = w; renderTopbar(); }), '', 'Abrir/cerrar la proyección principal'),
    tbtn('Escenario', 'stage', S.windows.stage, () => call('windows.toggle', 'stage').then(w => { S.windows = w; renderTopbar(); }), '', 'Monitor de retorno para músicos y predicador'),
    tbtn('Transmisión', 'live', S.windows.stream, () => call('windows.toggle', 'stream').then(w => { S.windows = w; renderTopbar(); }), '', 'Ventana con croma para OBS / transmisión en vivo'),
    h('div.tb-sep'),
    tbtn('Logo', 'cross', s.logo, () => L({ action: 'logo' }), '', 'Mostrar/ocultar logo (L)'),
    tbtn('Negro', 'square', s.blackout, () => L({ action: 'black' }), 'danger', 'Pantalla negra (B)'),
    tbtn('Solo fondo', 'image', s.clearText, () => L({ action: 'clearText' }), 'warn', 'Ocultar la letra y dejar solo el fondo, p. ej. mientras se ministra. Podés seguir cambiando de diapositiva sin que se vea (C)'),
    tbtn('Limpiar', 'x', false, () => L({ action: 'clearAll' }), '', 'Quitar todo de la pantalla (Esc)'),
    tbtn('Alerta', 'bell', !!s.alert, () => s.alert ? L({ action: 'alert', alert: null }) : openAlert(), s.alert ? 'danger' : '', 'Aviso rápido en pantalla (A)'),
    h('div.tb-sep'),
    h('div.tb-timer', { title: 'Temporizador' },
      icon('timer', 18),
      h('span.clock#tb-clock', { onclick: openTimer }, timerLabel(t)),
      h('button.icon-btn', { title: t.mode === 'running' ? 'Pausar' : 'Iniciar', onclick: () => timerCmd(t.mode === 'running' ? 'pause' : 'start') }, icon(t.mode === 'running' ? 'pause' : 'play', 16)),
      h('button.icon-btn', { title: 'Reiniciar', onclick: () => timerCmd('reset') }, icon('stop', 15))
    ),
    h('div.grow'),
    h('div.livepill', { class: s.item && !s.blackout ? 'on' : '' }, h('span.d'), s.item && !s.blackout ? 'EN VIVO' : 'En espera'),
    h('button.icon-btn', { title: 'Apariencia: ' + appearanceLabel(), onclick: cycleAppearance }, icon(S.settings.appearance === 'light' ? 'sun' : S.settings.appearance === 'dark' ? 'moon' : 'auto', 19)),
    h('button.icon-btn', { title: 'Configuración', onclick: () => go('settings') }, icon('settings', 19))
  );
}
export function timerCmd(op, extra = {}) { return call('live.cmd', { action: 'timer', op, ...extra }).catch(e => toast(e.message, 'error')); }

function timerLabel(t) {
  if (!t) return '0:00';
  const sec = t.mode === 'running' ? (t.endAt - Date.now()) / 1000 : t.remaining;
  return (sec < 0 ? '-' : '') + fmtClock(Math.abs(sec));
}

function appearanceLabel() { return { system: 'automática (sistema)', dark: 'oscura', light: 'clara' }[S.settings.appearance || 'system']; }
async function cycleAppearance() {
  const order = ['system', 'dark', 'light'];
  const next = order[(order.indexOf(S.settings.appearance || 'system') + 1) % 3];
  S.settings = await call('settings.set', { appearance: next });
  applyAppearance();
  renderTopbar();
  toast('Apariencia: ' + appearanceLabel(), 'info', 1500);
}
export function applyAppearance() {
  const pref = S.settings.appearance || 'system';
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyAppearance);

// ---------- Alerta y temporizador ----------
export function openAlert() {
  const templates = S.settings.alertTemplates || [];
  const text = h('textarea.input', { rows: 3, placeholder: 'Escribí el aviso…' });
  const params = h('div');
  const style = h('select.input', h('option', { value: 'bar' }, 'Barra fija inferior'), h('option', { value: 'ticker' }, 'Texto en movimiento (marquesina)'), h('option', { value: 'full' }, 'Pantalla completa (mensaje)'));
  const target = h('select.input', h('option', { value: 'all' }, 'Proyección y escenario'), h('option', { value: 'stage' }, 'Sólo monitor de escenario'));
  const secs = h('select.input', ...[[0, 'Hasta que lo quite'], [15, '15 segundos'], [30, '30 segundos'], [60, '1 minuto'], [120, '2 minutos']].map(([v, l]) => h('option', { value: v }, l)));
  secs.value = '30';
  let tpl = null;
  // Plantillas con campos: "Auto mal estacionado, placas {placas}" pide el dato "placas"
  const useTemplate = t => {
    tpl = t; params.innerHTML = '';
    const names = [...new Set([...t.matchAll(/\{([^}]+)\}/g)].map(m => m[1]))];
    const inputs = names.map(n => h('input.input', { placeholder: n, oninput: fill }));
    names.forEach((n, i) => params.appendChild(h('label.field', h('span', n[0].toUpperCase() + n.slice(1)), inputs[i])));
    function fill() { let out = t; names.forEach((n, i) => { out = out.split(`{${n}}`).join(inputs[i].value || `{${n}}`); }); text.value = out; }
    fill(); (inputs[0] || text).focus();
  };
  modal('Aviso rápido en pantalla', h('div',
    h('div.chips', { style: { marginBottom: '10px' } }, templates.map(p => h('button.chip', { onclick: () => useTemplate(p) }, p.replace(/\{[^}]+\}/g, '…')))),
    params,
    h('label.field', h('span', 'Texto del aviso'), text),
    h('div.grid3', h('label.field', h('span', 'Estilo'), style), h('label.field', h('span', 'Dónde'), target), h('label.field', h('span', 'Duración'), secs)),
    h('p.hint', 'Las plantillas se editan en Configuración → Avisos. Usá {campo} para que el programa te pida el dato.')
  ), { actions: [{ label: 'Cancelar' }, { label: 'Mostrar aviso', kind: 'live', icon: 'bell', onClick: () => {
    const t = text.value.trim(); if (!t || /\{[^}]+\}/.test(t)) { toast('Completá el aviso', 'info'); return false; }
    if (style.value === 'full') { call('live.cmd', { action: 'show', spec: { kind: 'text', text: t, title: 'Aviso' } }); if (Number(secs.value)) setTimeout(() => S.live?.item?.title === 'Aviso' && L({ action: 'clearAll' }), Number(secs.value) * 1000); return; }
    L({ action: 'alert', alert: { text: t, style: style.value, target: target.value, seconds: Number(secs.value) } });
  } }] });
}

export function openTimer() {
  const t = S.live?.timer || {};
  const min = h('input.input', { type: 'number', min: 0, max: 600, value: Math.round((t.duration || 300) / 60) });
  const until = h('input.input', { type: 'time', value: '' });
  const label = h('input.input', { value: t.label || '', placeholder: 'Ej.: Inicio del servicio' });
  const show = h('input', { type: 'checkbox', checked: !!t.showOnOutput });
  const full = h('input', { type: 'checkbox', checked: !!t.fullscreen });
  const clock = h('input', { type: 'checkbox', checked: !!S.live?.clockOnOutput, onchange: e => L({ action: 'clock', value: e.target.checked }) });
  const quick = [1, 3, 5, 10, 15, 30, 45].map(m => h('button.chip', { onclick: () => { min.value = m; } }, m + ' min'));
  modal('Temporizador / cuenta regresiva', h('div',
    h('div.chips', { style: { marginBottom: '12px' } }, quick),
    h('div.grid2', h('label.field', h('span', 'Minutos'), min), h('label.field', h('span', 'o contar hasta la hora'), until)),
    h('label.field', h('span', 'Etiqueta (opcional)'), label),
    h('label.check', show, 'Mostrar también en la proyección principal (esquina superior)'),
    h('label.check', full, 'Cuenta regresiva a pantalla completa en la proyección (antes del culto)'),
    h('label.check', clock, 'Mostrar el reloj (hora actual) en la proyección'),
    h('p.hint', 'El temporizador siempre se ve en el monitor de escenario y en la barra superior.')
  ), { actions: [
    { label: 'Reiniciar', icon: 'stop', onClick: () => timerCmd('reset') },
    { label: 'Iniciar', kind: 'primary', icon: 'play', onClick: async () => {
      if (until.value) await timerCmd('until', { time: until.value, label: label.value, showOnOutput: show.checked, fullscreen: full.checked });
      else { await timerCmd('set', { seconds: Number(min.value) * 60, label: label.value, showOnOutput: show.checked, fullscreen: full.checked }); await timerCmd('start'); }
    } }
  ] });
}

// ---------- Barra de estado ----------
let metrics = { memMB: 0, cpu: 0 };
function renderStatus() {
  const s = S.live || {};
  const sb = document.getElementById('statusbar');
  sb.innerHTML = '';
  sb.append(
    h('span', h('span.dot', { style: { background: s.blackout ? 'var(--live)' : 'var(--ok)' } }), s.blackout ? 'Pantalla negra' : 'Listo para proyectar'),
    h('span', 'En vivo: ', h('b', s.item?.title || '—')),
    s.item ? h('span', `Diapositiva ${s.index + 1} de ${s.total}`) : null,
    h('span.sp'),
    h('span', 'Proyección: ', h('b', { style: { color: S.windows.output ? 'var(--ok)' : 'var(--muted)' } }, S.windows.output ? 'Activa' : 'Cerrada')),
    h('span', 'Escenario: ', h('b', { style: { color: S.windows.stage ? 'var(--ok)' : 'var(--muted)' } }, S.windows.stage ? 'Activo' : 'Cerrado')),
    h('span', `Memoria: ${metrics.memMB} MB`),
    h('span', `CPU: ${metrics.cpu}%`)
  );
}
setInterval(async () => { try { metrics = await call('app.metrics'); renderStatus(); } catch {} }, 6000);
setInterval(() => { const c = document.getElementById('tb-clock'); if (c && S.live?.timer?.mode === 'running') c.textContent = timerLabel(S.live.timer); }, 500);

// ---------- Atajos de teclado ----------
document.addEventListener('keydown', e => {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
  if (e.ctrlKey && e.key.toLowerCase() === 'f') { e.preventDefault(); if (S.view !== 'home') go('home'); setTimeout(() => document.querySelector('#lib-search')?.focus(), 50); return; }
  if (typing || document.querySelector('.modal-wrap')) return;
  const k = e.key;
  if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(k)) { e.preventDefault(); L({ action: 'next' }); }
  else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(k)) { e.preventDefault(); L({ action: 'prev' }); }
  else if (k === 'Home') L({ action: 'go', index: 0 });
  else if (k === 'End') L({ action: 'go', index: 999 });
  else if (k.toLowerCase() === 'b') L({ action: 'black' });
  else if (k.toLowerCase() === 'l') L({ action: 'logo' });
  else if (k.toLowerCase() === 'c') L({ action: 'clearText' });
  else if (k.toLowerCase() === 'a') openAlert();
  else if (k.toLowerCase() === 't') openTimer();
  else if (k === 'Escape') L({ action: 'clearAll' });
  else if (k === 'Enter') emit('send-preview');
  else if (/^[1-9]$/.test(k)) L({ action: 'go', index: Number(k) - 1 });
  else if (k.toLowerCase() === 'p' && S.live?.player?.mediaId) L({ action: 'player', op: 'toggle' });
  else if (k.toLowerCase() === 'm') L({ action: 'auto', op: 'toggle' });
  else if (k === 'F5') { e.preventDefault(); call('windows.toggle', 'output', true).then(w => { S.windows = w; renderTopbar(); }); }
});

// ---------- Arrastrar archivos para importar fondos ----------
let dragDepth = 0, dropEl = null;
window.addEventListener('dragenter', e => { if (![...e.dataTransfer.types].includes('Files')) return; dragDepth++; if (!dropEl) dropEl = document.body.appendChild(h('div.drop-overlay', 'Soltá para agregar a Fondos y medios')); });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dropEl?.remove(); dropEl = null; } });
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', async e => {
  e.preventDefault(); dragDepth = 0; dropEl?.remove(); dropEl = null;
  if (e.defaultPrevented && e._handled) return;
  const paths = [...e.dataTransfer.files].map(f => api.pathForFile(f)).filter(Boolean);
  if (!paths.length) return;
  const added = await call('media.importPaths', paths, 'background');
  if (added.length) { toast(`${added.length} archivo(s) agregados a Fondos`, 'ok'); await reloadData('media'); }
});

// ---------- Letra capturada desde el navegador integrado ----------
api.on('web:lyrics', async data => {
  const mod = await loadView('songs');
  await go('songs');
  mod.openImported?.(data);
});

// ---------- Eventos del proceso principal ----------
api.on('live', snap => { S.live = snap; renderTopbar(); renderStatus(); syncAudio(snap); emit('live', snap); });
api.on('player', p => { S.playerProgress = p; emit('player', p); });

// ---------- Audio del reproductor: suena en esta PC (el video suena en la proyección) ----------
let audioEl = null, audioKey = null;
function syncAudio(snap) {
  const p = snap.player || {};
  const m = snap.playerMedia;
  if (p.kind !== 'audio' || !m || p.status === 'stopped') {
    if (audioEl) { audioEl.pause(); audioEl.removeAttribute('src'); audioEl.load(); audioKey = null; }
    return;
  }
  if (!audioEl) {
    audioEl = new Audio(); let last = 0;
    audioEl.ontimeupdate = () => { if (Date.now() - last > 400) { last = Date.now(); const pr = { position: audioEl.currentTime, duration: audioEl.duration || 0, status: audioEl.paused ? 'paused' : 'playing', mediaId: audioKey?.split(':')[0] }; S.playerProgress = pr; emit('player', pr); } };
    audioEl.onended = () => api.send('player:ended', S.live?.player?.nonce);
  }
  const key = m.id + ':' + p.nonce;
  if (!audioKey || audioKey.split(':')[0] !== m.id) audioEl.src = `media://file/${encodeURIComponent(m.file)}`;
  if (audioKey !== key) { if (p.seek != null) { try { audioEl.currentTime = p.seek; } catch {} } audioKey = key; }
  audioEl.volume = p.volume ?? 1;
  if (p.status === 'playing' && audioEl.paused) audioEl.play().catch(e => toast('No se pudo reproducir: ' + e.message, 'error'));
  if (p.status === 'paused' && !audioEl.paused) audioEl.pause();
}
api.on('store', name => reloadData(name === 'all' ? 'all' : name));
api.on('toast', t => toast(t.text, t.type));
api.on('windows', w => { S.windows = w; renderTopbar(); renderStatus(); emit('windows', w); });
api.on('appearance', () => applyAppearance());
on('data', () => { renderTopbar(); });

// ---------- Inicio ----------
(async () => {
  await reloadData('all');
  applyAppearance();
  S.live = await call('live.state');
  S.windows = await call('windows.state');
  S.playlistId = S.data.playlists[0]?.id || null;
  renderTopbar(); renderStatus();
  go('home');
  // Miniaturas de videos que el sistema no pudo generar (se hacen en segundo plano)
  setTimeout(() => import('./views/media.js').then(m => m.ensureVideoThumbs()).then(() => reloadData('media')).catch(() => {}), 15000);
})();
