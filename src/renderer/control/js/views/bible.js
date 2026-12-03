// Vista "Biblia" al estilo Holyrics, modernizada:
// izquierda = buscador + versículos del capítulo; derecha = libros por colores, capítulos y versículos
// en números grandes, monitor de lo que está al aire y controles rápidos.
// Tocar un versículo lo proyecta (el capítulo entero queda cargado, así ←/→ pasan de versículo en versículo).
import { S, call, h, icon, btn, toast, modal, confirmDialog, on } from '../core.js';
import { addToPlaylist, setPreview, toggleFavorite } from './home.js';
import { createStage } from 'app://ui/shared/render.js';
import { attachBibleSuggest } from '../bible-suggest.js';
import { bookGrid, numGrid, liveVerse, chapterSpec, indexOfVerse, BOOK_ABBR } from '../bible-nav.js';

const L = cmd => call('live.cmd', cmd);

export async function render(root) {
  let versions = await call('bible.versions');
  let books = [];
  const lv0 = liveVerse(S.live);
  const st = { book: lv0?.book ?? S.bibleBook ?? 42, chapter: lv0?.chapter ?? S.bibleChapter ?? 3, verse: lv0?.verse ?? null, selected: new Set(), anchor: null, verses: [], results: null };
  const tapProjects = () => S.settings.bible?.tapProjects !== false;
  const perSlide = () => S.settings.bible?.versesPerSlide || 1;
  const setBible = async patch => { S.settings = await call('settings.set', { bible: patch }); };

  // ---------- elementos ----------
  const verChips = h('div.ver-chips');
  const refInput = h('input.input', { placeholder: 'Juan 3:16, sal 23, 1 co 13… o palabras del versículo' });
  attachBibleSuggest(refInput, { onPick: it => go(it.value, false), onEnter: e => go(refInput.value, e.ctrlKey) });
  const titleEl = h('h2.bv-title');
  const versesEl = h('div.bv-verses');
  const selBar = h('div.bv-selbar');
  const booksEl = h('div');
  const chEl = h('div');
  const vnEl = h('div');
  const chHead = h('div.bv-sub');
  const vnHead = h('div.bv-sub');
  const monEl = h('div');
  const mon = createStage(monEl, { lite: true });
  const monTag = h('span.tag');
  const ctlEl = h('div.bv-ctl');

  // ---------- versiones ----------
  function renderVersions() {
    verChips.innerHTML = '';
    const b = S.settings.bible;
    for (const v of versions) {
      const isP = v.id === b.primary, isS = v.id === b.secondary;
      verChips.appendChild(h('button.ver-chip', { class: (isP ? 'on ' : '') + (isS ? 'second' : ''), title: `${v.name}\nClic: versión principal • Clic derecho: comparar (2ª versión)`,
        onclick: async () => { await setBible({ primary: v.id, ...(isS ? { secondary: null } : {}) }); renderVersions(); await loadChapter(true); },
        oncontextmenu: async e => { e.preventDefault(); if (isP) return; await setBible({ secondary: isS ? null : v.id }); renderVersions(); refreshLive(); toast(isS ? 'Una sola versión' : `Comparando con ${v.abbr}`, 'ok', 1400); } },
        isS ? h('small', '2ª') : null, v.abbr));
    }
    verChips.appendChild(h('button.ver-chip.add', { title: 'Versiones y opciones', onclick: openOptions }, icon('settings', 14)));
  }

  // ---------- navegación ----------
  async function go(q, live = false) {
    q = q.trim(); if (!q) return;
    const r = await call('bible.lookup', S.settings.bible.primary, q);
    if (r && r.verses.length) {
      st.book = r.book; st.chapter = r.chapter; st.results = null;
      await loadChapter();
      const vs = r.verses.map(v => v.verse);
      if (vs.length > 1) { st.selected = new Set(vs); st.anchor = vs[0]; st.verse = vs[0]; renderAll(); if (live) projectSelection(); }
      else { focusVerse(vs[0], live || tapProjects()); }
      refInput.select();
      return;
    }
    st.results = await call('bible.search', S.settings.bible.primary, q);
    renderResults(q);
  }

  async function pickBook(i) {
    st.book = i; st.chapter = 1; st.verse = null; st.results = null;
    await loadChapter();
  }
  async function pickChapter(c) {
    st.chapter = c; st.verse = null; st.results = null;
    await loadChapter();
  }
  async function loadChapter(keepVerse = false) {
    books = await call('bible.books', S.settings.bible.primary);
    if (!books[st.book]) st.book = Math.min(st.book, Math.max(0, books.length - 1));
    const max = books[st.book]?.chapters || 1;
    st.chapter = Math.max(1, Math.min(st.chapter, max));
    st.verses = await call('bible.chapter', S.settings.bible.primary, st.book, st.chapter);
    st.selected = new Set(); st.anchor = null;
    if (!keepVerse) st.verse = null;
    S.bibleBook = st.book; S.bibleChapter = st.chapter;
    renderAll();
    versesEl.scrollTop = 0;
  }
  function stepChapter(d) {
    const max = books[st.book]?.chapters || 1;
    if (st.chapter + d >= 1 && st.chapter + d <= max) return pickChapter(st.chapter + d);
    const nb = st.book + d;
    if (nb < 0 || nb >= books.length) return;
    st.book = nb; st.chapter = d > 0 ? 1 : books[nb].chapters; st.verse = null; st.results = null;
    loadChapter();
  }

  // Ubicar un versículo y (si corresponde) proyectarlo
  function focusVerse(v, project) {
    if (!st.verses.some(x => x.verse === v)) return toast(`${books[st.book]?.name} ${st.chapter} no tiene versículo ${v}`, 'info', 1600);
    st.verse = v; st.selected = new Set([v]); st.anchor = v;
    if (project) projectVerse(v); else setPreview(chapterSpec(st.book, st.chapter), indexOfVerse(v, perSlide()));
    renderAll();
    versesEl.querySelector(`[data-v="${v}"]`)?.scrollIntoView({ block: 'center' });
  }
  function projectVerse(v) {
    L({ action: 'show', spec: chapterSpec(st.book, st.chapter), index: indexOfVerse(v, perSlide()) });
  }
  const selSpec = () => ({ kind: 'bible', book: st.book, chapter: st.chapter, verses: [...st.selected].sort((a, b) => a - b) });
  function projectSelection() {
    if (!st.selected.size) return toast('Seleccioná al menos un versículo', 'info');
    if (st.selected.size === 1) return projectVerse([...st.selected][0]);
    L({ action: 'show', spec: selSpec() });
  }
  async function toList() {
    if (!st.selected.size) return toast('Seleccioná al menos un versículo', 'info');
    const s = selSpec(); const item = await call('item.build', s);
    addToPlaylist({ type: 'bible', title: item.title, ref: s });
  }

  // ---------- render ----------
  function renderAll() { renderVerses(); renderGrids(); renderSelBar(); }

  function renderVerses() {
    versesEl.innerHTML = '';
    const lv = liveVerse(S.live);
    const liveHere = lv && lv.book === st.book && lv.chapter === st.chapter ? lv.verse : null;
    titleEl.textContent = `${books[st.book]?.name || ''} ${st.chapter}`;
    if (!st.verses.length) { versesEl.appendChild(h('div.empty', 'Este libro no está en la versión seleccionada.')); return; }
    for (const v of st.verses) versesEl.appendChild(h('div.bv-verse', { 'data-v': v.verse,
      class: (st.selected.has(v.verse) ? 'sel ' : '') + (v.verse === liveHere ? 'live' : ''),
      title: tapProjects() ? 'Clic: proyectar • Shift/Ctrl+clic: seleccionar varios' : 'Clic: seleccionar • Doble clic: proyectar',
      onclick: e => {
        if (e.shiftKey && st.anchor) { const [a, b] = [Math.min(st.anchor, v.verse), Math.max(st.anchor, v.verse)]; for (let i = a; i <= b; i++) st.selected.add(i); renderAll(); return; }
        if (e.ctrlKey) { st.selected.has(v.verse) ? st.selected.delete(v.verse) : st.selected.add(v.verse); st.anchor = v.verse; renderAll(); return; }
        focusVerse(v.verse, tapProjects());
      },
      ondblclick: () => { if (!tapProjects()) focusVerse(v.verse, true); } },
      h('b', v.verse), h('span', v.text)));
  }

  function renderResults(q) {
    versesEl.innerHTML = '';
    titleEl.textContent = `"${q}" — ${st.results.length}${st.results.length >= 150 ? '+' : ''} resultados`;
    versesEl.appendChild(h('div.row', { style: { padding: '0 4px 8px' } }, btn('Volver al capítulo', { icon: 'left', kind: 'sm', onClick: () => { st.results = null; renderAll(); } })));
    if (!st.results.length) { versesEl.appendChild(h('div.empty', 'Sin resultados. Revisá la ortografía o probá una referencia como "Sal 23".')); return; }
    for (const r of st.results) versesEl.appendChild(h('div.bv-verse', {
      onclick: async () => { st.book = r.book; st.chapter = r.chapter; st.results = null; await loadChapter(); focusVerse(r.verse, false); } },
      h('b', { style: { minWidth: '92px', textAlign: 'left' } }, `${BOOK_ABBR[r.book] || r.bookName} ${r.chapter}:${r.verse}`), h('span', r.text)));
  }

  function renderGrids() {
    const lv = liveVerse(S.live);
    booksEl.innerHTML = '';
    booksEl.appendChild(bookGrid(books, { current: st.book, onPick: pickBook }));
    chHead.textContent = `Capítulo · ${books[st.book]?.name || ''}`;
    chEl.innerHTML = '';
    chEl.appendChild(numGrid(books[st.book]?.chapters || 0, { current: st.chapter, live: lv && lv.book === st.book ? lv.chapter : null, onPick: pickChapter }));
    vnHead.textContent = `Versículo · ${books[st.book]?.name || ''} ${st.chapter}`;
    vnEl.innerHTML = '';
    vnEl.appendChild(numGrid(st.verses.length, { kind: 'vs', current: st.verse, live: lv && lv.book === st.book && lv.chapter === st.chapter ? lv.verse : null,
      onPick: n => focusVerse(n, tapProjects()), onDbl: n => { if (!tapProjects()) focusVerse(n, true); } }));
  }

  function renderSelBar() {
    selBar.innerHTML = '';
    const n = st.selected.size;
    selBar.append(
      h('span.small.muted', n > 1 ? `${n} versículos seleccionados` : 'Shift+clic = rango • Ctrl+clic = sueltos'),
      h('div.grow'),
      n > 1 ? btn('Proyectar selección', { icon: 'send', kind: 'go sm', onClick: projectSelection }) : null,
      btn('', { icon: 'plus', kind: 'sm', title: 'Agregar a la lista del servicio', onClick: toList }),
      btn('', { icon: 'star', kind: 'sm', title: 'Favorito', onClick: async () => { if (!n) return toast('Seleccioná un versículo', 'info'); const s = selSpec(); const item = await call('item.build', s); toggleFavorite({ type: 'bible', ref: s, title: item.title }); } }),
      btn('', { icon: 'repeat', kind: 'sm', title: 'Lectura automática: proyecta y avanza sola cada 10 s', onClick: () => { const s = n > 1 ? selSpec() : chapterSpec(st.book, st.chapter); L({ action: 'show', spec: s, index: n > 1 ? 0 : indexOfVerse(st.verse || 1, perSlide()), auto: { seconds: 10, loop: false } }); } }));
  }

  function refreshLive() {
    const s = S.live || {};
    mon.update(s);
    monTag.textContent = s.item ? `${s.item.kind === 'bible' ? (s.item.slides?.[s.index]?.ref || s.item.title) : s.item.title}` : 'Nada al aire';
    ctlEl.innerHTML = '';
    ctlEl.append(
      btn('', { icon: 'left', title: 'Versículo anterior (←)', onClick: () => L({ action: 'prev' }) }),
      btn('', { icon: 'right', title: 'Versículo siguiente (→)', onClick: () => L({ action: 'next' }) }),
      btn('Solo fondo', { icon: 'image', kind: s.clearText ? 'warn-on sm' : 'sm', title: 'Ocultar el texto y dejar solo el fondo (C)', onClick: () => L({ action: 'clearText' }) }),
      btn('Negro', { icon: 'square', kind: s.blackout ? 'live sm' : 'sm', title: 'Pantalla negra (B)', onClick: () => L({ action: 'black' }) }),
      btn('', { icon: 'x', kind: 'sm', title: 'Limpiar pantalla (Esc)', onClick: () => L({ action: 'clearAll' }) }));
  }

  // ---------- opciones ----------
  function openOptions() {
    const b = S.settings.bible;
    const ps = h('select.input', [1, 2, 3, 4].map(n => h('option', { value: n, selected: (b.versesPerSlide || 1) === n }, n === 1 ? '1 versículo por diapositiva' : `${n} versículos por diapositiva`)));
    const sec = h('select.input', h('option', { value: '' }, 'Ninguna (una sola versión)'), versions.map(v => h('option', { value: v.id, selected: v.id === b.secondary }, `${v.abbr} — ${v.name}`)));
    const ref = h('input', { type: 'checkbox', checked: b.showReference !== false });
    const tap = h('input', { type: 'checkbox', checked: b.tapProjects !== false });
    const manage = h('div.col');
    const fillManage = () => { manage.innerHTML = ''; for (const v of versions) manage.appendChild(h('div.li', h('div.t', h('b', v.abbr), h('small', v.name + (v.bundled ? ' · incluida' : ''))),
      v.bundled ? null : h('button.icon-btn', { title: 'Eliminar', onclick: async () => { if (await confirmDialog(`¿Eliminar ${v.name}?`)) { await call('bible.remove', v.id); versions = await call('bible.versions'); fillManage(); renderVersions(); } } }, icon('trash', 15)))); };
    fillManage();
    modal('Biblia — opciones', h('div',
      h('label.check', tap, 'Tocar un versículo lo proyecta al instante (como Holyrics)'),
      h('label.field', h('span', 'Diapositivas'), ps),
      h('label.field', h('span', 'Segunda versión (bilingüe / comparativa)'), sec),
      h('label.check', ref, 'Mostrar la referencia (Juan 3:16) en pantalla'),
      h('div.hint', { style: { marginTop: '12px' } }, h('b', 'Versiones instaladas')), h('div', { style: { maxHeight: '200px', overflow: 'auto' } }, manage),
      h('div', { style: { marginTop: '8px' } }, btn('Importar versión…', { icon: 'upload', kind: 'sm', onClick: importBible }))), {
      actions: [{ label: 'Cerrar' }, { label: 'Guardar', kind: 'primary', icon: 'check', onClick: async () => {
        await setBible({ versesPerSlide: Number(ps.value), secondary: sec.value || null, showReference: ref.checked, tapProjects: tap.checked });
        renderVersions(); renderAll();
      } }] });
  }
  async function importBible() {
    const name = h('input.input', { placeholder: 'Ej.: Reina Valera 1960' });
    const abbr = h('input.input', { placeholder: 'RVR1960', style: { textTransform: 'uppercase' } });
    const lang = h('select.input', h('option', { value: 'es' }, 'Español'), h('option', { value: 'en' }, 'Inglés'), h('option', { value: 'pt' }, 'Portugués'), h('option', { value: 'other' }, 'Otro'));
    modal('Importar versión de la Biblia', h('div',
      h('p.hint', 'Formatos: JSON, Zefania XML y OpenSong XML. Las Biblias de Holyrics (.bib) se importan desde Importar / Migrar con tu respaldo .hbac.'),
      h('div.grid3', h('label.field', h('span', 'Nombre'), name), h('label.field', h('span', 'Abreviatura'), abbr), h('label.field', h('span', 'Idioma'), lang))), {
      actions: [{ label: 'Cancelar' }, { label: 'Elegir archivo…', kind: 'primary', icon: 'upload', onClick: async () => {
        try { const r = await call('bible.import', { name: name.value || undefined, abbr: abbr.value.toUpperCase() || undefined, lang: lang.value }); if (r) { toast(`Importada: ${r.name} (${r.books} libros)`, 'ok'); versions = await call('bible.versions'); renderVersions(); } }
        catch (e) { toast(e.message, 'error'); return false; }
      } }]
    });
  }

  // ---------- teclado: escribir el número del versículo para ubicarlo ----------
  let numBuf = '', numTimer = null;
  const onKey = e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.querySelector('.modal-wrap')) return;
    if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.altKey) {
      e.preventDefault(); e.stopImmediatePropagation();
      numBuf += e.key; clearTimeout(numTimer);
      hintEl.textContent = `Versículo ${numBuf}…`;
      numTimer = setTimeout(() => { const v = Number(numBuf); numBuf = ''; hintEl.textContent = HINT; if (v) focusVerse(v, tapProjects()); }, 650);
    } else if (e.key === 'Enter' && st.selected.size) { e.preventDefault(); e.stopImmediatePropagation(); projectSelection(); }
    else if (e.key === 'PageDown' && e.ctrlKey) { e.preventDefault(); e.stopImmediatePropagation(); stepChapter(1); }
    else if (e.key === 'PageUp' && e.ctrlKey) { e.preventDefault(); e.stopImmediatePropagation(); stepChapter(-1); }
  };
  document.addEventListener('keydown', onKey, true);
  const HINT = 'Escribí el número para ubicar el versículo • ←/→ anterior/siguiente • Ctrl+RePág/AvPág capítulo';
  const hintEl = h('div.bv-hint', HINT);

  // ---------- estructura ----------
  root.appendChild(h('div.bible-view',
    h('section.panel.bv-left',
      h('div.bv-top', verChips, h('div.search', icon('search', 15), refInput)),
      h('div.bv-nav',
        h('button.icon-btn', { title: 'Capítulo anterior', onclick: () => stepChapter(-1) }, icon('left', 18)), titleEl,
        h('button.icon-btn', { title: 'Capítulo siguiente', onclick: () => stepChapter(1) }, icon('right', 18))),
      h('div.panel-body', versesEl), selBar),
    h('section.panel.bv-right',
      h('div.bv-books', booksEl),
      h('div.bv-bottom',
        h('div.bv-col', chHead, h('div.bv-scroll', chEl)),
        h('div.bv-col', vnHead, h('div.bv-scroll', vnEl)),
        h('div.bv-live', h('div.pv-title', h('span.rec'), 'En vivo', monTag), monEl, ctlEl)),
      hintEl)));

  renderVersions();
  await loadChapter(true);
  if (st.verse) versesEl.querySelector(`[data-v="${st.verse}"]`)?.scrollIntoView({ block: 'center' });
  refreshLive();
  // Al avanzar con ←/→ se marca el versículo al aire sin redibujar (no se pierde el scroll)
  function updateLiveMarks() {
    const lv = liveVerse(S.live);
    const here = lv && lv.book === st.book && lv.chapter === st.chapter ? lv.verse : null;
    if (here && st.selected.size <= 1 && !st.results) { st.verse = here; st.selected = new Set([here]); st.anchor = here; }
    versesEl.querySelectorAll('.bv-verse[data-v]').forEach(el => { const v = Number(el.dataset.v); el.classList.toggle('live', v === here); if (here) el.classList.toggle('sel', st.selected.has(v)); });
    vnEl.querySelectorAll('button').forEach(el => { const v = Number(el.textContent); el.classList.toggle('live', v === here); if (here) el.classList.toggle('sel', v === st.verse); });
    chEl.querySelectorAll('button').forEach(el => el.classList.toggle('live', !!lv && lv.book === st.book && Number(el.textContent) === lv.chapter));
    if (here) { versesEl.querySelector('.bv-verse.live')?.scrollIntoView({ block: 'nearest' }); vnEl.querySelector('button.live')?.scrollIntoView({ block: 'nearest' }); }
  }
  const offs = [on('live', () => { refreshLive(); updateLiveMarks(); })];
  setTimeout(() => refInput.focus(), 30);
  return () => { offs.forEach(f => f()); document.removeEventListener('keydown', onKey, true); clearTimeout(numTimer); };
}
