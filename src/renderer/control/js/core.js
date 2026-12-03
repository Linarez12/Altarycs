// Utilidades de la interfaz de control: creación de elementos, íconos, estado global,
// avisos (toasts), ventanas modales y llamadas al proceso principal.
// Las vistas usan .append() con elementos opcionales (cond ? h(...) : null): nunca mostrar "null"
const _append = Element.prototype.append;
Element.prototype.append = function (...kids) { return _append.apply(this, kids.filter(k => k != null && k !== false)); };
export const api = window.altarycs;
export const call = (m, ...a) => api.call(m, ...a);

// Estado compartido por todas las vistas
export const S = {
  data: { songs: [], playlists: [], themes: [], media: [], presentations: [] },
  settings: {},
  live: null,
  windows: { output: false, stage: false },
  view: 'home',
  preview: null,        // { spec, item }
  playlistId: null,
  librarySearch: '',
  libraryTab: 'songs',
  songId: null,
  bus: new EventTarget()
};
export const emit = (name, detail) => S.bus.dispatchEvent(new CustomEvent(name, { detail }));
export const on = (name, fn) => { const h = e => fn(e.detail); S.bus.addEventListener(name, h); return () => S.bus.removeEventListener(name, h); };

// h('div.clase#id', {props}, ...hijos)
export function h(sel, props, ...kids) {
  if (props == null || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) { kids.unshift(props); props = {}; }
  const [tag, ...rest] = sel.split(/(?=[.#])/);
  const e = document.createElement(tag || 'div');
  for (const r of rest) { if (r[0] === '.') e.classList.add(r.slice(1)); else e.id = r.slice(1); }
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className += ' ' + v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) e.style.setProperty(sk, sv); else e.style[sk] = sv; } }
    else if (k.startsWith('on')) e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') e.innerHTML = v;
    else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v;
    else if (k === 'value' || k === 'checked' || k === 'selected') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  append(e, kids);
  return e;
}
function append(e, kids) { for (const k of kids.flat(Infinity)) { if (k == null || k === false) continue; e.appendChild(k instanceof Node ? k : document.createTextNode(String(k))); } }

// Íconos SVG (trazos simples, 24x24)
const P = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  music: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5',
  slides: 'M3 4h18v12H3zM8 20h8M12 16v4',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  palette: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.6 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4-4-7.4-9-7.4zM7.5 11.5h.01M9.5 7.5h.01M14.5 7.5h.01M17 11h.01',
  image: 'M3 5h18v14H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 19',
  sparkles: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8zM5 2l.6 1.4L7 4l-1.4.6L5 6l-.6-1.4L3 4l1.4-.6z',
  import: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  database: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  play: 'M7 4l13 8-13 8z', pause: 'M7 4h4v16H7zM13 4h4v16h-4z', stop: 'M6 6h12v12H6z',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4', stage: 'M2 6h20v10H2zM6 20h12M9 12h6',
  cross: 'M12 2v20M6 8h12', square: 'M4 4h16v16H4z', eraser: 'M20 20H8l-5-5 10-10 8 8-5 5M6 12l7 7',
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0',
  timer: 'M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 10v4l2 2M9 2h6',
  plus: 'M12 5v14M5 12h14', trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  up: 'M12 19V5M5 12l7-7 7 7', down: 'M12 5v14M19 12l-7 7-7-7', search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  x: 'M18 6L6 18M6 6l12 12', check: 'M20 6L9 17l-5-5', globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z', auto: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18',
  eye: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  upload: 'M12 21V9M7 14l5-5 5 5M5 3h14', download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  wifi: 'M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0M12 20h.01',
  left: 'M15 18l-6-6 6-6', right: 'M9 18l6-6-6-6', send: 'M22 2L11 13M22 2l-7 20-4-9-9-4z', live: 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2',
  folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', save: 'M5 3h11l5 5v13H3V3zM7 3v6h8M7 21v-7h10v7',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 3', link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  crop: 'M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2', wand: 'M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8l1.4 1.4M17.8 6.2l1.4-1.4M3 21l9-9M12.2 6.2l-1.4-1.4',
  fullscreen: 'M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3', grid: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
  star: 'M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
  chart: 'M3 3v18h18M7 16v-5M12 16V8M17 16v-9', calendar: 'M3 5h18v16H3zM16 3v4M8 3v4M3 10h18',
  volume: 'M11 5L6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14', repeat: 'M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3',
  help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01',
  heading: 'M6 4v16M18 4v16M6 12h12', film: 'M3 3h18v18H3zM7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4',
  dice: 'M4 4h16v16H4zM8.5 8.5h.01M15.5 15.5h.01M15.5 8.5h.01M8.5 15.5h.01M12 12h.01', flash: 'M13 2L3 14h9l-1 8 10-12h-9z', mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3'
};
export function icon(name, size = 18) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.classList.add('ic');
  const p = document.createElementNS(ns, 'path'); p.setAttribute('d', P[name] || P.square); s.appendChild(p);
  return s;
}

export function btn(label, opts = {}) {
  const { icon: ic, kind = '', onClick, title, disabled, size } = opts;
  return h('button.btn', { class: kind, title: title || (typeof label === 'string' ? label : ''), onclick: onClick, disabled }, ic ? icon(ic, size || 17) : null, label ? h('span', label) : null);
}

export function toast(text, type = 'info', ms = 3500) {
  let box = document.getElementById('toasts');
  if (!box) box = document.body.appendChild(h('div#toasts'));
  const t = h('div.toast', { class: type }, text);
  box.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

export function modal(title, body, { actions = [], wide = false, onClose } = {}) {
  const close = () => { wrap.remove(); document.removeEventListener('keydown', esc, true); onClose?.(); };
  const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const wrap = h('div.modal-wrap', { onmousedown: e => { if (e.target === wrap) close(); } },
    h('div.modal', { class: wide ? 'wide' : '' },
      h('div.modal-head', h('h3', title), h('button.icon-btn', { onclick: close, title: 'Cerrar' }, icon('x'))),
      h('div.modal-body', body),
      actions.length ? h('div.modal-foot', actions.map(a => btn(a.label, { kind: a.kind || '', icon: a.icon, onClick: async () => { const r = await a.onClick?.(); if (r !== false) close(); } }))) : null));
  document.body.appendChild(wrap);
  document.addEventListener('keydown', esc, true);
  setTimeout(() => wrap.querySelector('input,textarea,select')?.focus(), 30);
  return { close, el: wrap };
}

export function prompt(title, label, value = '') {
  return new Promise(res => {
    const input = h('input.input', { value });
    const m = modal(title, h('label.field', h('span', label), input), {
      actions: [{ label: 'Cancelar', onClick: () => res(null) }, { label: 'Aceptar', kind: 'primary', onClick: () => res(input.value.trim()) }],
      onClose: () => res(null)
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { res(input.value.trim()); m.close(); } });
  });
}

export function confirmDialog(message, detail) { return call('dialog.confirm', message, detail || ''); }

export function debounce(fn, ms = 200) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
export const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const mediaById = id => S.data.media.find(m => m.id === id);
export const fmtDate = ts => new Date(ts).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });

export async function reloadData(which = 'all') {
  const all = await call('store.all');
  if (which === 'all') { S.data = all; S.settings = all.settings; }
  else { S.data[which] = all[which]; S.settings = all.settings; }
  emit('data', which);
}

// Escenario estándar de un tema para las vistas previas de temas/fondos
export function previewSnapshot({ theme, background, text = 'Hay libertad\nen la casa de Dios', sub, ref }) {
  return { current: { text, sub, ref }, theme, background, settings: { transition: 'cut', showReference: true }, timer: { mode: 'stopped' } };
}

// Extrae la letra de una página HTML (para "Importar desde URL")
export function extractLyricsFromHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,nav,header,footer,aside,form,iframe').forEach(e => e.remove());
  doc.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  doc.querySelectorAll('p,div').forEach(p => p.append('\n'));
  const cands = [...doc.querySelectorAll('[class*="lyric" i],[id*="lyric" i],[class*="letra" i],[id*="letra" i],pre,article,section,div')];
  let best = null, score = -1;
  for (const el of cands) {
    const txt = el.textContent || '';
    if (txt.length < 60 || txt.length > 9000) continue;
    const lines = txt.split('\n').filter(l => l.trim()).length;
    const avg = txt.length / Math.max(lines, 1);
    const hint = /lyric|letra/i.test((el.className || '') + ' ' + (el.id || '')) ? 40 : 0;
    const s = hint + (avg < 60 ? lines : lines / 3) - el.querySelectorAll('a').length * 2;
    if (s > score) { score = s; best = el; }
  }
  const title = (doc.querySelector('h1')?.textContent || doc.title || '').trim();
  return { title, text: cleanLyrics(best ? best.textContent : doc.body?.textContent || '') };
}

export function cleanLyrics(t) {
  return String(t).replace(/\r/g, '').replace(/[ \t]+/g, ' ').split('\n').map(l => l.trim())
    .filter(l => !/^(compartir|share|imprimir|print|ver video|cifra|acordes|comentarios?)$/i.test(l))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
