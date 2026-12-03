// Navegador bíblico al estilo Holyrics: libros en cuadrícula por colores (según su sección),
// capítulos y versículos como números grandes. Lo usan la vista Biblia y la pestaña Biblia de Inicio.
import { h } from './core.js';

export const BOOK_ABBR = ['Gn', 'Ex', 'Lv', 'Nm', 'Dt', 'Jos', 'Jue', 'Rt', '1Sm', '2Sm', '1Re', '2Re', '1Cr', '2Cr', 'Esd', 'Ne', 'Est',
  'Job', 'Sal', 'Pr', 'Ecl', 'Cant', 'Is', 'Jr', 'Lam', 'Ez', 'Dn', 'Os', 'Jl', 'Am', 'Ab', 'Jon', 'Mi', 'Na', 'Ha', 'So', 'Hag', 'Za', 'Ml',
  'Mt', 'Mc', 'Lc', 'Jn', 'Hch', 'Rom', '1Co', '2Co', 'Gal', 'Ef', 'Fil', 'Col', '1Tes', '2Tes', '1Tim', '2Tim', 'Ti', 'Flm', 'Heb',
  'St', '1Pe', '2Pe', '1Jn', '2Jn', '3Jn', 'Jud', 'Ap'];

const GROUPS = [
  [0, 4, 'law', 'Ley'], [5, 16, 'hist', 'Históricos'], [17, 21, 'poet', 'Poéticos'], [22, 26, 'major', 'Profetas mayores'],
  [27, 38, 'minor', 'Profetas menores'], [39, 42, 'gosp', 'Evangelios'], [43, 43, 'acts', 'Hechos'],
  [44, 56, 'paul', 'Cartas de Pablo'], [57, 64, 'gen', 'Cartas generales'], [65, 65, 'rev', 'Apocalipsis']];
export const groupOf = i => GROUPS.find(([a, b]) => i >= a && i <= b) || [0, 0, 'other', ''];

// Cuadrícula de libros. compact = sólo abreviaturas (para paneles angostos).
export function bookGrid(books, { current, onPick, compact = false }) {
  return h('div.bk-grid', { class: compact ? 'compact' : '' }, books.map(b => {
    const [, , g, gname] = groupOf(b.index);
    return h('button.bk', { class: `g-${g}${b.index === current ? ' sel' : ''}`, title: `${b.name} · ${b.chapters} cap. · ${gname}`, onclick: () => onPick(b.index) },
      h('b', BOOK_ABBR[b.index] || String(b.index + 1)), compact ? null : h('small', b.name));
  }));
}

// Cuadrícula de números (capítulos o versículos). live = número que está al aire.
export function numGrid(count, { current, live, onPick, onDbl, kind = 'ch' }) {
  const grid = h('div.num-grid', { class: kind });
  for (let n = 1; n <= count; n++) {
    grid.appendChild(h('button', { class: (n === current ? 'sel ' : '') + (n === live ? 'live' : ''), onclick: e => onPick(n, e), ondblclick: onDbl ? e => onDbl(n, e) : null }, n));
  }
  return grid;
}

// Qué libro / capítulo / versículo está al aire (si lo que está en vivo es la Biblia)
export function liveVerse(live) {
  const it = live?.item;
  if (!it || it.kind !== 'bible' || !it.id) return null;
  const parts = String(it.id).split(':');
  const book = Number(parts[1]), chapter = Number(parts[2]);
  const m = /(\d+)/.exec(it.slides?.[live.index]?.label || '');
  return Number.isFinite(book) && Number.isFinite(chapter) ? { book, chapter, verse: m ? Number(m[1]) : null } : null;
}

// Proyectar el capítulo entero, parado en el versículo v: así ←/→ pasan de versículo en versículo
export function chapterSpec(book, chapter) { return { kind: 'bible', book, chapter }; }
export function indexOfVerse(v, perSlide = 1) { return Math.max(0, Math.floor((v - 1) / Math.max(1, perSlide))); }
