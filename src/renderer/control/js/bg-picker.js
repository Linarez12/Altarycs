// Selector visual de fondos (miniaturas + filtro + búsqueda). Se usa en Canciones, Temas y Presentaciones.
import { S, h, icon, btn, modal, mediaById } from './core.js';
import { thumbURL } from 'app://ui/shared/render.js';

export function bgStyle(m) {
  if (!m) return { background: '#000' };
  if (m.type === 'color') return { background: m.css };
  const u = thumbURL(m);
  return u ? { backgroundImage: `url("${u}")`, backgroundColor: '#000' } : { background: '#111' };
}

const state = { type: 'all', q: '' };

// Cuadrícula de fondos que se puede incrustar en cualquier panel
export function bgGrid({ selected, onPick, noneLabel = 'Sin fondo', columns = 4, maxHeight = '330px' }) {
  const wrap = h('div.bgp');
  const chips = h('div.chips');
  const q = h('input.input', { placeholder: 'Buscar fondo por nombre…', value: state.q, oninput: e => { state.q = e.target.value; fill(); } });
  const grid = h('div.bg-grid.bgp-grid', { style: { gridTemplateColumns: `repeat(${columns}, 1fr)`, maxHeight } });
  const count = h('span.small.muted');
  let sel = selected;
  function fill() {
    chips.innerHTML = '';
    for (const [f, l] of [['all', 'Todos'], ['image', 'Imágenes'], ['video', 'Videos'], ['color', 'Colores'], ['ai', 'IA']]) chips.appendChild(h('button.chip', { class: state.type === f ? 'on' : '', onclick: () => { state.type = f; fill(); } }, l));
    const qq = state.q.trim().toLowerCase();
    const list = S.data.media.filter(m => m.role !== 'logo' && m.type !== 'audio' && (state.type === 'all' || m.type === state.type || (state.type === 'ai' && m.source === 'ai')) && (!qq || (m.name || '').toLowerCase().includes(qq))).slice().reverse();
    count.textContent = `${list.length} fondos`;
    grid.innerHTML = '';
    if (noneLabel) grid.appendChild(h('div.bg-tile', { class: !sel ? 'sel' : '', title: noneLabel, style: { background: 'repeating-linear-gradient(45deg,#111 0 8px,#1b1b1b 8px 16px)', display: 'grid', placeItems: 'center', color: '#aaa', fontSize: '11px', textAlign: 'center' }, onclick: () => { sel = null; onPick(null); fill(); } }, noneLabel));
    for (const m of list) grid.appendChild(h('div.bg-tile', { class: sel === m.id ? 'sel' : '', title: m.name, style: bgStyle(m), onclick: () => { sel = m.id; onPick(m.id); fill(); } },
      sel === m.id ? h('div.check-mark', icon('check', 13)) : null, m.type === 'video' ? h('span.badge', '▶') : null, h('div.name', m.name)));
    if (!list.length) grid.appendChild(h('div.empty', { style: { gridColumn: '1 / -1' } }, 'No hay fondos con ese filtro.'));
  }
  wrap.append(h('div.row', { style: { gap: '8px', marginBottom: '6px' } }, h('div.search', { style: { flex: 1 } }, icon('search', 15), q), count), chips, grid);
  fill();
  return wrap;
}

// Botón con miniatura que abre el selector en una ventana
export function bgButton({ value, onChange, noneLabel = 'Fondo del tema' }) {
  const thumb = h('span.bgp-thumb');
  const label = h('span.bgp-label');
  const paint = () => {
    const m = mediaById(value);
    Object.assign(thumb.style, { background: '', backgroundImage: '' }, bgStyle(m || null));
    if (!m) thumb.style.background = 'repeating-linear-gradient(45deg,#111 0 6px,#1b1b1b 6px 12px)';
    label.textContent = m ? m.name : noneLabel;
  };
  paint();
  return h('button.btn.bgp-btn', { type: 'button', title: 'Elegir fondo', onclick: () => {
    let pick = value;
    modal('Elegir fondo', bgGrid({ selected: value, noneLabel, onPick: id => { pick = id; } , columns: 5, maxHeight: '52vh' }), { wide: true, actions: [
      { label: 'Cancelar' },
      { label: 'Usar este fondo', kind: 'primary', icon: 'check', onClick: () => { value = pick; paint(); onChange(pick); } }] });
  } }, thumb, label, icon('down', 14));
}
