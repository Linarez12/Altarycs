// Vista "Inicio": consola del operador.
// Biblioteca → Lista del servicio → Vista previa → En vivo (+ diapositivas, temas y fondos).
import { S, call, h, icon, btn, toast, on, emit, norm, mediaById, reloadData, debounce } from '../core.js';
import { createStage, thumbURL } from 'app://ui/shared/render.js';
import { openAlert } from '../app.js';
import { attachBibleSuggest } from '../bible-suggest.js';
import { bookGrid, numGrid, liveVerse, chapterSpec, indexOfVerse } from '../bible-nav.js';

const L = cmd => call('live.cmd', cmd);

// ---- helpers compartidos con otras vistas ----
export function themeFor(item) {
  return S.data.themes.find(t => t.id === item?.themeId) || S.data.themes.find(t => t.id === S.settings.defaultThemeId) || S.data.themes[0];
}
export function bgFor(item, slide) {
  const th = themeFor(item);
  return mediaById(slide?.bgId || item?.bgId || th?.bgId) || mediaById('bg-black');
}
export function snapFor(item, index = 0) {
  const cur = item?.slides?.[index] || null;
  return { item, index, current: cur, theme: themeFor(item), background: bgFor(item, cur), settings: { transition: 'cut', showReference: S.settings.bible?.showReference !== false }, timer: { mode: 'stopped' } };
}
export function bgStyle(m) {
  if (!m) return { background: '#000' };
  if (m.type === 'color') return { background: m.css };
  const u = thumbURL(m);
  return u ? { backgroundImage: `url("${u}")`, backgroundColor: '#000' } : { background: '#111' };
}
export function playlist() { return S.data.playlists.find(p => p.id === S.playlistId) || S.data.playlists[0]; }

export async function addToPlaylist(entry) {
  const pl = playlist();
  if (!pl) return;
  pl.items = [...(pl.items || []), { id: 'it' + Math.random().toString(36).slice(2, 9), ...entry }];
  await call('playlists.save', pl);
  toast(`Agregado a "${pl.name}"`, 'ok', 1600);
  emit('playlist-changed');
}

export function itemTitle(it) {
  if (it.type === 'song') return S.data.songs.find(s => s.id === it.refId)?.title || '(canción eliminada)';
  if (it.type === 'presentation') return S.data.presentations.find(s => s.id === it.refId)?.title || '(presentación eliminada)';
  if (it.type === 'media') return mediaById(it.refId)?.name || '(medio eliminado)';
  return it.title || 'Elemento';
}
const TYPE_LABEL = { song: 'Canción', bible: 'Biblia', presentation: 'Presentación', media: 'Medio', text: 'Texto', title: '' };
export function sectionColor(label) {
  const l = norm(label || '');
  if (/^(coro|chorus|estribillo)/.test(l)) return '#8b5cf6';
  if (/^(puente|bridge)/.test(l)) return '#f59e0b';
  if (/^(pre|pre-coro|precoro)/.test(l)) return '#14b8a6';
  if (/^(final|outro|coda|tag|intro)/.test(l)) return '#ec4899';
  if (/^(v\.|verso|estrofa|verse)/.test(l)) return 'var(--accent)';
  return 'var(--muted)';
}
export function specOf(it) {
  if (it.type === 'bible') return { kind: 'bible', ...it.ref };
  if (it.type === 'text') return { kind: 'text', text: it.text, title: it.title };
  if (it.type === 'title') return { kind: 'title' };
  return { kind: it.type, id: it.refId };
}

// ---- Favoritos (barra de acceso rápido, como en Holyrics) ----
const favKey = f => JSON.stringify([f.type, f.refId || null, f.ref || null, f.text || null]);
export function isFavorite(entry) { return (S.settings.favorites || []).some(f => favKey(f) === favKey(entry)); }
export async function toggleFavorite(entry) {
  const favs = [...(S.settings.favorites || [])];
  const i = favs.findIndex(f => favKey(f) === favKey(entry));
  if (i >= 0) favs.splice(i, 1); else favs.push({ ...entry, title: entry.title || itemTitle(entry) });
  S.settings = await call('settings.set', { favorites: favs });
  toast(i >= 0 ? 'Quitado de favoritos' : 'Agregado a favoritos ★', 'ok', 1300);
  emit('favorites');
}
export const fmtTime = sec => { sec = Math.max(0, Math.floor(sec || 0)); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };

export async function setPreview(spec, index = 0) {
  const item = await call('item.build', spec);
  if (!item) return toast('No se pudo cargar el elemento', 'error');
  S.preview = { spec, item, index };
  emit('preview', S.preview);
}
export async function sendLive(spec, index = 0) {
  await L({ action: 'show', spec, index });
}

// ---------- Render ----------
export async function render(root) {
  const offs = [];
  const libList = h('div.list');
  const plList = h('div.list');
  const slidesGrid = h('div.slides-grid');
  const pvStageEl = h('div');
  const lvStageEl = h('div');
  const pvStage = createStage(pvStageEl, { lite: true });
  const lvStage = createStage(lvStageEl, { lite: true });
  const pvTag = h('span.tag');
  const lvTag = h('span.tag');
  const rightBody = h('div.panel-body');

  // ===== Biblioteca =====
  const search = h('input.input#lib-search', { placeholder: 'Buscar canción, artista o letra…  (Ctrl+F)', value: S.librarySearch,
    oninput: debounce(e => { S.librarySearch = e.target.value; renderLibrary(); }, 120),
    onkeydown: e => { if (e.key === 'Enter') { const first = libList.querySelector('.li'); first?.dispatchEvent(new MouseEvent('dblclick')); } if (e.key === 'ArrowDown') { e.preventDefault(); libList.querySelector('.li')?.focus(); } } });
  const groupSel = h('select.input', { style: { width: '50%' }, onchange: renderLibrary });
  const libTabs = h('div.tabs');
  const libTools = h('div.col', { style: { padding: '10px 10px 6px' } });

  function renderLibTabs() {
    libTabs.innerHTML = '';
    for (const [id, label] of [['songs', 'Canciones'], ['bible', 'Biblia'], ['presentations', 'Presentaciones']])
      libTabs.appendChild(h('button.tab', { class: S.libraryTab === id ? 'active' : '', onclick: () => { S.libraryTab = id; S._focusBibleSearch = id === 'bible'; renderLibTabs(); renderLibrary(); } }, label));
  }

  // Puntaje de búsqueda: título > artista/etiquetas > letra (en la letra sólo cuenta el inicio de palabra,
  // así "niña" no encuentra "camina"). Devuelve 0 si no coincide.
  function songScore(s, q) {
    if (!q) return 1;
    if (s._t === undefined) {
      s._t = norm(s.title); s._a = norm((s.artist || '') + ' ' + (s.tags || []).join(' '));
      s._l = ' ' + norm((s.sections || []).map(x => x.text).join(' ')).replace(/[^a-z0-9ñ]+/g, ' ') + ' ';
    }
    const words = q.split(' ').filter(Boolean);
    let score = 0;
    if (s._t.startsWith(q)) score += 100; else if (s._t.includes(q)) score += 60;
    for (const w of words) {
      if (s._t.includes(w)) score += 10;
      else if (s._a.includes(w)) score += 6;
      else if (s._l.includes(' ' + w)) score += 2;
      else return 0;
    }
    return score;
  }
  function lyricSnippet(s, q) {
    const w = q.split(' ')[0];
    for (const sec of s.sections || []) for (const line of String(sec.text || '').split('\n')) if ((' ' + norm(line).replace(/[^a-z0-9ñ]+/g, ' ')).includes(' ' + w)) return '“' + line.trim().slice(0, 60) + '”';
    return '';
  }

  function liRow({ title, sub, active, onclick, ondblclick, onadd, draggable, ondragstart, thumb, fav }) {
    return h('div.li', { tabindex: 0, class: active ? 'sel' : '', onclick, ondblclick, draggable, ondragstart,
      onkeydown: e => { if (e.key === 'Enter') { e.stopPropagation(); ondblclick?.(); } if (e.key === 'ArrowDown') { e.preventDefault(); e.currentTarget.nextElementSibling?.focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); (e.currentTarget.previousElementSibling || search).focus(); } } },
      thumb || icon('music', 15),
      h('div.t', h('b', title), sub ? h('small', sub) : null),
      onadd || fav ? h('div.acts',
        fav ? h('button.icon-btn', { class: isFavorite(fav) ? 'on' : '', title: 'Favorito', onclick: e => { e.stopPropagation(); toggleFavorite(fav); } }, icon('star', 15)) : null,
        onadd ? h('button.icon-btn', { title: 'Agregar a la lista del servicio', onclick: e => { e.stopPropagation(); onadd(); } }, icon('plus', 16)) : null) : null);
  }

  async function renderLibrary() {
    // Al redibujar se conserva el foco y el cursor del buscador (si no, se "deselecciona" al escribir)
    const keepFocus = document.activeElement === search ? [search.selectionStart, search.selectionEnd] : null;
    try { await renderLibraryInner(); } finally { if (keepFocus && search.isConnected) { search.focus(); try { search.setSelectionRange(...keepFocus); } catch {} } }
  }
  async function renderLibraryInner() {
    libList.innerHTML = '';
    libTools.innerHTML = '';
    const q = norm(S.librarySearch).trim();
    if (S.libraryTab === 'songs') {
      const groups = [...new Set(S.data.songs.map(s => s.group).filter(Boolean))].sort();
      const g = groupSel.value;
      groupSel.innerHTML = '';
      groupSel.append(h('option', { value: '' }, 'Todos los grupos'), ...groups.map(x => h('option', { value: x }, x)));
      groupSel.value = groups.includes(g) ? g : '';
      libTools.append(h('div.search', icon('search', 15), search), h('div.row', groupSel, btn('Nueva', { icon: 'plus', kind: 'sm', onClick: () => window.__go('songs', { songId: 'new' }) })));
      const scored = S.data.songs.filter(s => !groupSel.value || s.group === groupSel.value).map(s => [s, songScore(s, q)]).filter(x => x[1] > 0);
      scored.sort((a, b) => b[1] - a[1] || a[0].title.localeCompare(b[0].title, 'es'));
      const list = scored.map(x => x[0]);
      if (!list.length) libList.appendChild(h('div.empty', S.data.songs.length ? 'Sin resultados' : 'Aún no hay canciones. Creá una o importá tu respaldo de Holyrics.'));
      for (const s of list.slice(0, 400)) {
        libList.appendChild(liRow({
          title: s.title, sub: q && !norm(s.title + ' ' + (s.artist || '')).includes(q.split(' ')[0]) ? lyricSnippet(s, q) || s.artist : s.artist, active: S.preview?.spec?.kind === 'song' && S.preview.spec.id === s.id,
          onclick: () => setPreview({ kind: 'song', id: s.id }), ondblclick: () => sendLive({ kind: 'song', id: s.id }),
          onadd: () => addToPlaylist({ type: 'song', refId: s.id }), fav: { type: 'song', refId: s.id, title: s.title },
          draggable: true, ondragstart: e => e.dataTransfer.setData('text/altarycs', JSON.stringify({ type: 'song', refId: s.id }))
        }));
      }
    } else if (S.libraryTab === 'bible') {
      const versions = await call('bible.versions');
      const vsel = h('select.input', { onchange: async e => { S.settings = await call('settings.set', { bible: { primary: e.target.value } }); renderLibrary(); } }, versions.map(v => h('option', { value: v.id, selected: v.id === S.settings.bible.primary }, v.abbr + ' — ' + v.name)));
      const ref = h('input.input', { placeholder: 'Juan 3:16, sal 23 o palabras' });
      attachBibleSuggest(ref, { onPick: it => lookup(it.value, false), onEnter: e => lookup(ref.value, e.ctrlKey) });
      libTools.append(h('div.row', vsel, btn('', { icon: 'book', kind: 'sm', title: 'Abrir la Biblia en grande (navegador completo)', onClick: () => window.__go('bible') })),
        h('div.search', icon('book', 15), ref), h('div.hint', 'Clic = vista previa • doble clic = proyectar • ←/→ versículo'));
      const nav = S.homeBible || (S.homeBible = { step: 'books', book: null, chapter: null, verse: null });
      const books = await call('bible.books', S.settings.bible.primary);
      const crumbs = () => h('div.bnav-crumbs',
        h('button', { onclick: () => { nav.step = 'books'; renderLibrary(); } }, 'Libros'),
        nav.book != null ? [h('span.sep', '›'), h('button', { onclick: () => { nav.step = 'chapters'; renderLibrary(); } }, books[nav.book]?.name || '')] : null,
        nav.step === 'verses' ? [h('span.sep', '›'), h('b', `Cap. ${nav.chapter}`)] : null);
      async function showVerses(focus) {
        nav.step = 'verses';
        const vs = await call('bible.chapter', S.settings.bible.primary, nav.book, nav.chapter);
        libList.innerHTML = '';
        const per = S.settings.bible?.versesPerSlide || 1;
        const spec = chapterSpec(nav.book, nav.chapter);
        libList.append(crumbs(), h('div.row', { style: { padding: '0 2px 6px' } }, h('b', `${books[nav.book]?.name} ${nav.chapter}`), h('div.grow'),
          btn('', { icon: 'left', kind: 'sm', title: 'Capítulo anterior', onClick: () => { if (nav.chapter > 1) { nav.chapter--; showVerses(); } } }),
          btn('', { icon: 'right', kind: 'sm', title: 'Capítulo siguiente', onClick: () => { if (nav.chapter < (books[nav.book]?.chapters || 1)) { nav.chapter++; showVerses(); } } }),
          btn('', { icon: 'plus', kind: 'sm', title: 'Agregar el capítulo a la lista', onClick: () => addToPlaylist({ type: 'bible', title: `${books[nav.book]?.name} ${nav.chapter}`, ref: spec }) })));
        const lv = liveVerse(S.live);
        for (const v of vs) libList.appendChild(h('div.verse', { 'data-v': v.verse, class: (v.verse === nav.verse ? 'sel ' : '') + (lv && lv.book === nav.book && lv.chapter === nav.chapter && lv.verse === v.verse ? 'live' : ''),
          onclick: e => { nav.verse = v.verse; libList.querySelectorAll('.verse.sel').forEach(x => x.classList.remove('sel')); e.currentTarget.classList.add('sel'); setPreview(spec, indexOfVerse(v.verse, per)); },
          ondblclick: () => { nav.verse = v.verse; sendLive(spec, indexOfVerse(v.verse, per)); } }, h('b', v.verse), h('span', v.text)));
        if (focus) libList.querySelector(`[data-v="${focus}"]`)?.scrollIntoView({ block: 'center' });
      }
      async function lookup(q, live) {
        const r = await call('bible.lookup', S.settings.bible.primary, q);
        if (!r || !r.verses.length) {
          // No es una referencia: buscar por palabras
          libList.innerHTML = '';
          const res = q.trim().length >= 3 ? await call('bible.search', S.settings.bible.primary, q) : [];
          libList.appendChild(crumbs());
          if (!res.length) { libList.appendChild(h('div.empty', 'Sin resultados. Probá "Juan 3:16" o unas palabras del versículo.')); return; }
          libList.appendChild(h('div.hint', `${res.length}${res.length >= 150 ? '+' : ''} versículos con "${q}"`));
          for (const v of res.slice(0, 150)) { const sp = chapterSpec(v.book, v.chapter); const ix = indexOfVerse(v.verse, S.settings.bible?.versesPerSlide || 1);
            libList.appendChild(h('div.verse', { onclick: () => setPreview(sp, ix), ondblclick: () => sendLive(sp, ix) }, h('b', { style: { minWidth: '78px', textAlign: 'left' } }, `${v.bookName} ${v.chapter}:${v.verse}`), h('span', v.text))); }
          return;
        }
        nav.book = r.book; nav.chapter = r.chapter; nav.verse = r.verses[0].verse;
        const per = S.settings.bible?.versesPerSlide || 1;
        if (r.verses.length > 1) { const sp = { kind: 'bible', book: r.book, chapter: r.chapter, verses: r.verses.map(v => v.verse) }; live ? sendLive(sp) : setPreview(sp); }
        else { const sp = chapterSpec(r.book, r.chapter); const ix = indexOfVerse(nav.verse, per); live ? sendLive(sp, ix) : setPreview(sp, ix); }
        await showVerses(nav.verse);
      }
      if (nav.step === 'verses' && nav.book != null) await showVerses(nav.verse);
      else if (nav.step === 'chapters' && nav.book != null) {
        libList.append(crumbs(), h('div.small.muted', { style: { padding: '0 2px 6px' } }, `${books[nav.book]?.name} — elegí el capítulo`),
          numGrid(books[nav.book]?.chapters || 0, { current: nav.chapter, onPick: c => { nav.chapter = c; nav.verse = null; showVerses(); } }));
      } else {
        libList.append(bookGrid(books, { compact: true, current: nav.book, onPick: b => { nav.book = b; nav.step = 'chapters'; renderLibrary(); } }));
        const hist = S.data.playlists.flatMap(p => p.items).filter(i => i.type === 'bible').slice(-6).reverse();
        if (hist.length) { libList.appendChild(h('div.hint', { style: { marginTop: '10px' } }, 'Lecturas en listas:')); for (const it of hist) libList.appendChild(liRow({ title: it.title, thumb: icon('book', 15), onclick: () => setPreview(specOf(it)), ondblclick: () => sendLive(specOf(it)) })); }
      }
      if (S._focusBibleSearch) { S._focusBibleSearch = false; setTimeout(() => ref.focus(), 30); }
    } else {
      libTools.append(h('div.search', icon('search', 15), search), btn('Nueva presentación', { icon: 'plus', kind: 'sm', onClick: () => window.__go('presentations', { presentationId: 'new' }) }));
      const list = S.data.presentations.filter(p => !q || norm(p.title).includes(q));
      if (!list.length) libList.appendChild(h('div.empty', 'Sin presentaciones. Creá anuncios, bienvenida u ofrenda.'));
      for (const p of list) libList.appendChild(liRow({
        title: p.title, sub: `${p.slides?.length || 0} diapositivas`, thumb: icon('slides', 15), active: S.preview?.spec?.id === p.id,
        onclick: () => setPreview({ kind: 'presentation', id: p.id }), ondblclick: () => sendLive({ kind: 'presentation', id: p.id }),
        onadd: () => addToPlaylist({ type: 'presentation', refId: p.id }), fav: { type: 'presentation', refId: p.id, title: p.title },
        draggable: true, ondragstart: e => e.dataTransfer.setData('text/altarycs', JSON.stringify({ type: 'presentation', refId: p.id }))
      }));
    }
  }

  // ===== Lista del servicio =====
  const plSel = h('select.input', { onchange: e => { S.playlistId = e.target.value; renderPlaylist(); } });
  function renderPlaylist() {
    plSel.innerHTML = '';
    for (const p of S.data.playlists) plSel.appendChild(h('option', { value: p.id, selected: p.id === playlist()?.id }, p.name + (p.date ? ` (${p.date})` : '')));
    plList.innerHTML = '';
    const pl = playlist();
    if (!pl) return;
    if (!pl.items?.length) plList.appendChild(h('div.empty', 'Arrastrá canciones aquí o usá el botón + de la biblioteca.'));
    const live = S.live;
    pl.items.forEach((it, i) => {
      if (it.type === 'title') { // separador / título de sección dentro de la lista
        const row = h('div.li.pl-title', { draggable: true,
          ondragstart: e => e.dataTransfer.setData('text/altarycs-idx', String(i)),
          ondragover: e => { e.preventDefault(); row.classList.add('drag-over'); }, ondragleave: () => row.classList.remove('drag-over'),
          ondrop: e => { e.preventDefault(); e.stopPropagation(); row.classList.remove('drag-over'); dropOn(e, i); } },
          icon('heading', 14), h('div.t', h('b', it.title || 'Sección')),
          h('div.acts', h('button.icon-btn', { title: 'Quitar', onclick: e => { e.stopPropagation(); removeAt(i); } }, icon('trash', 15))));
        plList.appendChild(row); return;
      }
      const spec = specOf(it);
      const onAir = live?.item && ((it.type === 'song' || it.type === 'presentation' || it.type === 'media') ? live.item.id === it.refId : it.type === 'bible' && live.item.kind === 'bible' && live.item.title === it.title);
      const isPrev = S.preview && JSON.stringify(S.preview.spec) === JSON.stringify(spec);
      const song = it.type === 'song' ? S.data.songs.find(s => s.id === it.refId) : null;
      const thumbMedia = it.type === 'media' ? mediaById(it.refId) : bgFor(song || S.data.presentations.find(p => p.id === it.refId) || {});
      const row = h('div.li', { class: (onAir ? 'on-air ' : '') + (isPrev ? 'sel' : ''), draggable: true, tabindex: 0,
        onclick: () => setPreview(spec), ondblclick: () => sendLive(spec),
        ondragstart: e => e.dataTransfer.setData('text/altarycs-idx', String(i)),
        ondragover: e => { e.preventDefault(); row.classList.add('drag-over'); }, ondragleave: () => row.classList.remove('drag-over'),
        ondrop: e => { e.preventDefault(); e.stopPropagation(); row.classList.remove('drag-over'); dropOn(e, i); } },
        h('span.num', i + 1), h('div.thumb', { style: bgStyle(thumbMedia) }),
        h('div.t', h('b', itemTitle(it)), h('small', (it.type === 'media' ? ({ audio: 'Audio', video: 'Video', image: 'Imagen' }[mediaById(it.refId)?.type] || 'Medio') : TYPE_LABEL[it.type]) + (song ? ` (${(song.sections || []).length} secciones)` : ''))),
        onAir ? h('span.rec', { title: 'En vivo' }) : null,
        h('div.acts',
          h('button.icon-btn', { title: 'Favorito', class: isFavorite(it) ? 'on' : '', onclick: e => { e.stopPropagation(); toggleFavorite({ type: it.type, refId: it.refId, ref: it.ref, text: it.text, title: itemTitle(it) }); } }, icon('star', 15)),
          it.type === 'media' && ['video', 'image'].includes(mediaById(it.refId)?.type) ? h('button.icon-btn', { title: 'Usar como fondo (la letra y los versículos se ven encima)', onclick: e => { e.stopPropagation(); L({ action: 'background', id: it.refId }); toast('Fondo aplicado', 'ok', 1200); } }, icon('image', 15)) : null,
          h('button.icon-btn', { title: 'Subir', onclick: e => { e.stopPropagation(); move(i, -1); } }, icon('up', 15)),
          h('button.icon-btn', { title: 'Quitar', onclick: e => { e.stopPropagation(); removeAt(i); } }, icon('trash', 15))));
      plList.appendChild(row);
    });
  }
  async function savePl(pl) { await call('playlists.save', pl); renderPlaylist(); }
  function move(i, d) { const pl = playlist(); const j = i + d; if (j < 0 || j >= pl.items.length) return; [pl.items[i], pl.items[j]] = [pl.items[j], pl.items[i]]; savePl(pl); }
  function removeAt(i) { const pl = playlist(); pl.items.splice(i, 1); savePl(pl); }
  function dropOn(e, index) {
    const pl = playlist();
    const from = e.dataTransfer.getData('text/altarycs-idx');
    const data = e.dataTransfer.getData('text/altarycs');
    if (from !== '') { const [it] = pl.items.splice(Number(from), 1); pl.items.splice(index > Number(from) ? index - 1 : index, 0, it); }
    else if (data) pl.items.splice(index, 0, { id: 'it' + Math.random().toString(36).slice(2, 9), ...JSON.parse(data) });
    else return;
    savePl(pl);
  }
  plList.addEventListener('dragover', e => e.preventDefault());
  plList.addEventListener('drop', e => { e.preventDefault(); dropOn(e, playlist().items.length); });

  function addMenu(ev) {
    const items = [
      ['Canción en vista previa', () => S.preview ? addToPlaylist(S.preview.spec.kind === 'bible' ? { type: 'bible', title: S.preview.item.title, ref: S.preview.spec } : { type: S.preview.spec.kind, refId: S.preview.spec.id, text: S.preview.spec.text, title: S.preview.spec.title }) : toast('Primero seleccioná algo en la biblioteca', 'info')],
      ['Texto rápido…', quickText],
      ['Lectura bíblica…', () => window.__go('bible')],
      ['Presentación / anuncios…', () => window.__go('presentations')],
      ['Imagen, video o audio…', () => window.__go('media')],
      ['Título / separador…', async () => { const { prompt } = await import('../core.js'); const t = await prompt('Título en la lista', 'Ej.: Alabanza, Ofrenda, Palabra', 'Alabanza'); if (t) addToPlaylist({ type: 'title', title: t }); }]
    ];
    const menu = h('div.panel', { style: { position: 'fixed', left: ev.clientX + 'px', top: ev.clientY + 'px', zIndex: 50, padding: '6px', boxShadow: 'var(--shadow)', width: '220px' } },
      items.map(([l, fn]) => h('div.li', { onclick: () => { menu.remove(); fn(); } }, l)));
    document.body.appendChild(menu);
    setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('mousedown', off); } }), 10);
  }
  async function quickText() {
    const { modal } = await import('../core.js');
    const title = h('input.input', { placeholder: 'Título (ej. Bienvenida)' });
    const text = h('textarea.input', { rows: 7, placeholder: 'Escribí el texto. Dejá una línea en blanco para separar diapositivas.' });
    modal('Texto rápido', h('div', h('label.field', h('span', 'Título'), title), h('label.field', h('span', 'Texto'), text)), { actions: [
      { label: 'Proyectar ahora', icon: 'send', onClick: () => sendLive({ kind: 'text', text: text.value, title: title.value || 'Texto rápido' }) },
      { label: 'Agregar a la lista', kind: 'primary', icon: 'plus', onClick: () => addToPlaylist({ type: 'text', title: title.value || 'Texto rápido', text: text.value }) }] });
  }

  // ===== Vista previa / En vivo / Diapositivas =====
  const transSel = h('select.input', { style: { width: '130px' }, onchange: async e => { S.settings = await call('settings.set', { transition: e.target.value }); } },
    h('option', { value: 'fade', selected: S.settings.transition === 'fade' }, 'Desvanecer'), h('option', { value: 'cut', selected: S.settings.transition === 'cut' }, 'Corte'));
  const durSel = h('select.input', { style: { width: '84px' }, onchange: async e => { S.settings = await call('settings.set', { transitionMs: Number(e.target.value) }); } },
    [200, 400, 700, 1000, 1500].map(v => h('option', { value: v, selected: S.settings.transitionMs === v }, (v / 1000) + ' s')));

  function renderPreview() {
    const p = S.preview;
    pvTag.textContent = p ? p.item.title : 'Seleccioná un elemento';
    pvStage.update(snapFor(p?.item, p?.index || 0));
    renderSlides();
  }
  const liveCtl = h('div.row');
  const lvBadge = h('div.lv-badge');
  function renderLiveCtl() {
    const st = S.live || {};
    lvBadge.textContent = st.blackout ? 'NEGRO' : st.clearText ? 'SOLO FONDO' : st.logo ? 'LOGO' : '';
    lvBadge.style.display = lvBadge.textContent ? '' : 'none';
    liveCtl.innerHTML = '';
    liveCtl.append(
      btn('', { icon: 'left', title: 'Anterior (←)', onClick: () => L({ action: 'prev' }) }),
      btn('', { icon: 'right', title: 'Siguiente (→ o Espacio)', onClick: () => L({ action: 'next' }) }),
      btn('Solo fondo', { icon: 'image', kind: st.clearText ? 'warn-on' : '', title: 'Ocultar la letra y dejar solo el fondo (C). Ideal cuando se ponen a ministrar.', onClick: () => L({ action: 'clearText' }) }),
      autoBox,
      btn('', { icon: 'edit', title: 'Editar la diapositiva en vivo', onClick: editLive }),
      h('div.grow'),
      S.windows.output ? h('span.pill.ok', '● Proyectando') : btn('Abrir proyección', { icon: 'monitor', kind: 'primary', title: 'Abrir la ventana de proyección (F5)', onClick: () => call('windows.toggle', 'output', true).then(w => { S.windows = w; renderLiveCtl(); }) }));
  }
  function renderLive() {
    const s = S.live;
    renderLiveCtl();
    lvTag.textContent = s?.item ? `${s.item.title} · ${s.index + 1}/${s.total}` : 'Nada al aire';
    lvStage.update(s || {});
    renderSlides();
    renderPlaylist();
  }
  function renderSlides() {
    slidesGrid.innerHTML = '';
    slidesGrid.className = slidesMode === 'grid' ? 'slides-grid' : 'slides-list';
    modeBtn.innerHTML = ''; modeBtn.appendChild(icon(slidesMode === 'grid' ? 'list' : 'grid', 16));
    modeBtn.title = slidesMode === 'grid' ? 'Ver como lista (texto grande, estilo Holyrics)' : 'Ver como miniaturas';
    renderSoloBanner();
    const s = S.live;
    const p = S.preview;
    const item = p?.item || s?.item;
    const sameAsLive = s?.item && item && s.item.id === item.id && s.item.kind === item.kind;
    slidesTitle.textContent = item ? `${item.title} · ${item.slides.length}` : 'Diapositivas';
    slidesTitle.title = item ? `Diapositivas de ${item.title}` : '';
    if (!item) { slidesGrid.appendChild(h('div.empty', 'Hacé clic en una canción, versículo o presentación para ver sus diapositivas aquí. Clic en una diapositiva = enviarla en vivo.')); return; }
    const spec = p?.item === item ? p.spec : null;
    if (slidesMode !== 'grid') {
      const pvIdx = p && p.item === item ? (p.index || 0) : -1;
      item.slides.forEach((sl, i) => {
        const on = sameAsLive && s.index === i;
        const label = sl.label || (item.kind === 'bible' ? '' : `Diapositiva ${i + 1}`);
        const text = (sl.title && sl.title !== sl.text ? sl.title + '\n' : '') + (sl.text || '');
        slidesGrid.appendChild(h('div.slide-row', { class: (on ? 'on ' : '') + (on && s.clearText ? 'hidden-text ' : '') + (!on && i === pvIdx && !sameAsLive ? 'pv' : ''), tabindex: 0,
          title: on ? 'Al aire' : 'Clic: proyectar esta diapositiva',
          onclick: () => { if (sameAsLive) L({ action: 'go', index: i }); else if (spec) sendLive(spec, i); } },
          h('div.sr-side', h('span.sr-num', i + 1), label ? h('span.sr-label', { style: { '--c': sectionColor(label) } }, label) : null),
          h('div.sr-body', h('div.sr-text', text || '—'), sl.sub ? h('div.sr-sub', sl.sub) : null)));
      });
      (slidesGrid.querySelector('.slide-row.on') || slidesGrid.querySelector('.slide-row.pv'))?.scrollIntoView({ block: 'nearest' });
      return;
    }
    item.slides.forEach((sl, i) => {
      const bg = bgFor(item, sl);
      const card = h('div.slide-card', { class: sameAsLive && s.index === i ? 'on' : '', title: 'Clic: enviar en vivo',
        onclick: () => { if (sameAsLive) L({ action: 'go', index: i }); else if (spec) sendLive(spec, i); } },
        h('div.sc-label', h('span', sl.label || `Diapositiva ${i + 1}`), h('span', i + 1)),
        h('div.sc-text', { style: bgStyle(bg) }, (sl.title ? sl.title + '\n' : '') + (sl.text || '').slice(0, 220)));
      slidesGrid.appendChild(card);
    });
    slidesGrid.querySelector('.slide-card.on')?.scrollIntoView({ block: 'nearest' });
  }
  const slidesTitle = h('h2');
  let slidesMode = S.settings.slidesView || 'list';
  const modeBtn = h('button.icon-btn', { onclick: async () => { slidesMode = slidesMode === 'grid' ? 'list' : 'grid'; S.settings = await call('settings.set', { slidesView: slidesMode }); renderSlides(); } });
  const soloBanner = h('div.solo-banner');
  function renderSoloBanner() {
    const st = S.live || {};
    soloBanner.innerHTML = '';
    soloBanner.style.display = st.clearText || st.blackout ? '' : 'none';
    if (st.blackout) soloBanner.append(icon('square', 15), h('span', h('b', 'Pantalla negra.'), ' No se ve nada en la proyección.'), btn('Quitar negro', { kind: 'sm', onClick: () => L({ action: 'black', value: false }) }));
    else if (st.clearText) soloBanner.append(icon('image', 15), h('span', h('b', 'Solo fondo.'), ' La letra no se ve; podés moverte por las diapositivas sin que aparezca.'), btn('Mostrar letra', { kind: 'sm primary', onClick: () => L({ action: 'clearText', value: false }) }));
  }

  // ===== Temas y fondos (derecha) =====
  let rightTab = 'bg', bgFilter = 'all';
  const rightTabs = h('div.tabs');
  function renderRight() {
    rightTabs.innerHTML = '';
    for (const [id, label] of [['bg', 'Fondos'], ['themes', 'Temas'], ['tools', 'Herramientas']]) rightTabs.appendChild(h('button.tab', { class: rightTab === id ? 'active' : '', onclick: () => { rightTab = id; renderRight(); } }, label));
    rightBody.innerHTML = '';
    const liveBg = S.live?.background?.id;
    if (rightTab === 'bg') {
      const filters = h('div.chips', { style: { marginBottom: '8px' } }, [['all', 'Todos'], ['image', 'Imágenes'], ['video', 'Videos'], ['color', 'Colores']].map(([f, l]) => h('button.chip', { class: bgFilter === f ? 'on' : '', onclick: () => { bgFilter = f; renderRight(); } }, l)));
      const grid = h('div.bg-grid');
      for (const m of S.data.media.filter(m => m.role !== 'logo' && (bgFilter === 'all' || m.type === bgFilter)).slice().reverse()) {
        grid.appendChild(h('div.bg-tile', { class: liveBg === m.id ? 'sel' : '', style: bgStyle(m), title: m.name + ' — clic: aplicar en vivo', onclick: () => L({ action: 'background', id: m.id }) },
          liveBg === m.id ? h('div.check-mark', icon('check', 13)) : null,
          m.type === 'video' ? h('span.badge', '▶') : null, h('div.name', m.name)));
      }
      rightBody.append(filters, grid, h('div.row.wrap', { style: { marginTop: '10px' } },
        btn('Importar', { icon: 'upload', kind: 'sm', onClick: async () => { const r = await call('media.import'); if (r.length) reloadData('media'); } }),
        btn('Quitar fondo manual', { kind: 'sm', onClick: () => L({ action: 'background', id: null }) }),
        S.preview && ['song', 'presentation'].includes(S.preview.spec.kind) && S.live?.background?.id ? btn('Guardar fondo en la canción', { kind: 'sm', onClick: saveBgToItem }) : null),
        aiBox());
    } else if (rightTab === 'themes') {
      const curTheme = S.live?.theme?.id;
      for (const t of S.data.themes) {
        rightBody.appendChild(h('div.li', { class: curTheme === t.id ? 'sel' : '', onclick: () => L({ action: 'theme', id: t.id }) },
          h('div.thumb', { style: { ...bgStyle(mediaById(t.bgId)), display: 'grid', placeItems: 'center', color: t.color, fontWeight: 800, fontSize: '11px', textShadow: '0 1px 2px #000' } }, 'Aa'),
          h('div.t', h('b', t.name), h('small', `${t.font} ${t.size}px${t.id === S.settings.defaultThemeId ? ' · predeterminado' : ''}`))));
      }
      rightBody.append(h('div.row.wrap', { style: { marginTop: '10px' } },
        btn('Editar temas', { icon: 'edit', kind: 'sm', onClick: () => window.__go('themes') }),
        S.preview && ['song', 'presentation'].includes(S.preview.spec.kind) ? btn('Usar tema en vivo para este elemento', { kind: 'sm', onClick: saveThemeToItem }) : null));
    } else {
      rightBody.append(
        h('div.col',
          btn('Aviso rápido en pantalla', { icon: 'bell', onClick: openAlert }),
          btn('Mensaje al escenario', { icon: 'mic', onClick: stageMsg }),
          btn('Llamar la atención (escenario)', { icon: 'flash', onClick: () => L({ action: 'attention' }) }),
          btn(S.live?.clockOnOutput ? 'Ocultar reloj de la proyección' : 'Mostrar reloj en la proyección', { icon: 'timer', onClick: () => L({ action: 'clock' }) }),
          btn('Sorteo', { icon: 'dice', onClick: drawLots }),
          btn('Mostrar texto rápido', { icon: 'edit', onClick: quickText }),
          btn('Identificar pantallas', { icon: 'monitor', onClick: () => call('windows.identify') }),
          h('div.hint', h('b', 'Atajos: '), '→/Espacio siguiente • ← anterior • 1-9 ir a diapositiva • B negro • L logo • C sin texto • A aviso • T temporizador • M presentación automática • P reproducir/pausar • Esc limpiar • Enter enviar vista previa • F5 abrir proyección')));
    }
  }
  function aiBox() {
    const ta = h('textarea.input', { rows: 3, placeholder: 'Un fondo de adoración con montañas y amanecer, tonos morados y dorados.' });
    return h('div.card.ai-hero', { style: { marginTop: '12px', padding: '12px' } },
      h('h3', icon('sparkles', 17), 'Asistente de fondos con IA'),
      h('div.hint', 'Describí el fondo y generaré opciones.'), ta,
      h('div', { style: { marginTop: '8px' } }, btn('Generar fondos', { icon: 'sparkles', kind: 'ai', onClick: () => window.__go('ai', { aiPrompt: ta.value }) })));
  }
  async function saveBgToItem() {
    const { spec } = S.preview; const id = S.live.background.id;
    if (spec.kind === 'song') { const s = S.data.songs.find(x => x.id === spec.id); await call('songs.save', { ...s, bgId: id }); }
    else { const p = S.data.presentations.find(x => x.id === spec.id); await call('presentations.save', { ...p, bgId: id }); }
    await L({ action: 'background', id: null });
    toast('Fondo guardado', 'ok');
  }
  async function saveThemeToItem() {
    const { spec } = S.preview; const id = S.live?.theme?.id;
    if (spec.kind === 'song') { const s = S.data.songs.find(x => x.id === spec.id); await call('songs.save', { ...s, themeId: id }); }
    else { const p = S.data.presentations.find(x => x.id === spec.id); await call('presentations.save', { ...p, themeId: id }); }
    toast('Tema guardado', 'ok');
  }
  async function drawLots() {
    const { modal } = await import('../core.js');
    const ta = h('textarea.input', { rows: 7, placeholder: 'Un nombre por línea' });
    const res = h('div', { style: { fontSize: '26px', fontWeight: 800, textAlign: 'center', minHeight: '40px', marginTop: '8px' } });
    let winner = '';
    modal('Sorteo', h('div', h('label.field', h('span', 'Participantes'), ta), res), { actions: [
      { label: 'Sortear', icon: 'dice', onClick: () => { const names = ta.value.split('\n').map(x => x.trim()).filter(Boolean); if (!names.length) return false; winner = names[Math.floor(Math.random() * names.length)]; res.textContent = '🎉 ' + winner; return false; } },
      { label: 'Mostrar en pantalla', kind: 'live', icon: 'send', onClick: () => { if (!winner) return false; sendLive({ kind: 'text', title: 'Sorteo', text: '¡Felicidades!\n' + winner }); } }] });
  }
  async function editLive() {
    const cur = S.live?.current; if (!cur) return toast('No hay nada en vivo', 'info');
    const { modal } = await import('../core.js');
    const ta = h('textarea.input', { rows: 8, value: S.live.item.kind === 'song' ? (cur.stageText || cur.text) : cur.text });
    modal('Editar la diapositiva en vivo', h('div', ta, h('p.hint', S.live.item.kind === 'song' ? 'Se guarda en la canción y se actualiza al instante en todas las pantallas.' : 'El cambio es temporal (sólo mientras está en vivo).')),
      { actions: [{ label: 'Cancelar' }, { label: 'Aplicar', kind: 'primary', icon: 'check', onClick: () => L({ action: 'editSlide', text: ta.value }) }] });
  }
  async function exportImages() {
    const item = S.preview?.item || S.live?.item;
    if (!item) return toast('Seleccioná algo primero', 'info');
    const { modal } = await import('../core.js');
    const size = h('select.input', [['1920x1080', 'Full HD 1920×1080'], ['1280x720', 'HD 1280×720'], ['3840x2160', '4K 3840×2160']].map(([v, l]) => h('option', { value: v, selected: S.settings.exportSize === v }, l)));
    const fmt = h('select.input', [['png', 'PNG (mejor calidad)'], ['jpg', 'JPG (más liviano)']].map(([v, l]) => h('option', { value: v, selected: S.settings.exportFormat === v }, l)));
    modal(`Guardar "${item.title}" como imágenes`, h('div.grid2', h('label.field', h('span', 'Resolución'), size), h('label.field', h('span', 'Formato'), fmt)), { actions: [{ label: 'Cancelar' }, { label: 'Elegir carpeta y guardar', kind: 'primary', icon: 'download', onClick: async () => {
      call('settings.set', { exportSize: size.value, exportFormat: fmt.value });
      const off = (await import('../core.js')).api.on('export:progress', p => toast(`Imagen ${p.done} de ${p.total}`, 'info', 900));
      try { const dir = await call('export.images', { spec: S.preview?.item === item ? S.preview.spec : null, size: size.value, format: fmt.value }); if (dir) toast('Imágenes guardadas en ' + dir, 'ok', 5000); }
      catch (e) { toast(e.message, 'error'); } finally { off(); }
    } }] });
  }
  async function stageMsg() {
    const { prompt } = await import('../core.js');
    const t = await prompt('Mensaje para el escenario', 'Sólo lo verán músicos / predicador (vacío = quitar)', S.live?.stageMessage || '');
    if (t !== null) L({ action: 'stageMessage', text: t });
  }

  // ===== Barra de favoritos =====
  const favBar = h('div.fav-bar');
  function renderFavs() {
    favBar.innerHTML = '';
    const favs = S.settings.favorites || [];
    favBar.style.display = favs.length ? '' : 'none';
    favBar.appendChild(h('span.fav-lbl', icon('star', 14), 'Favoritos'));
    for (const f of favs) favBar.appendChild(h('button.chip', { title: 'Clic: proyectar • clic derecho: quitar', onclick: () => sendLive(specOf(f)), oncontextmenu: e => { e.preventDefault(); toggleFavorite(f); } }, f.title || itemTitle(f)));
  }

  // ===== Presentación automática =====
  const autoBox = h('div.row', { style: { gap: '4px' } });
  function renderAuto() {
    const a = S.live?.auto || {};
    autoBox.innerHTML = '';
    autoBox.append(
      btn(a.running ? 'Auto' : 'Auto', { icon: a.running ? 'pause' : 'repeat', kind: a.running ? 'live sm' : 'sm', title: 'Presentación automática: avanza sola (M)', onClick: () => L({ action: 'auto', op: 'toggle' }) }),
      h('select.input', { style: { width: '72px', height: '28px' }, title: 'Segundos por diapositiva', onchange: e => L({ action: 'auto', seconds: Number(e.target.value), op: a.running ? 'start' : undefined }) },
        [3, 5, 8, 10, 15, 20, 30, 60].map(n => h('option', { value: n, selected: a.seconds === n }, n + ' s'))),
      h('button.icon-btn', { class: a.loop ? 'on' : '', title: a.loop ? 'Repetir: sí' : 'Repetir: no', onclick: () => L({ action: 'auto', loop: !a.loop, op: a.running ? 'start' : undefined }) }, icon('repeat', 15)));
  }

  // ===== Reproductor de audio y video =====
  const playerBar = h('section.panel.player-bar');
  let seeking = false;
  function renderPlayer() {
    const p = S.live?.player || {};
    const m = S.live?.playerMedia;
    playerBar.style.display = p.mediaId ? '' : 'none';
    if (!p.mediaId) return;
    const pr = S.playerProgress && S.playerProgress.mediaId === p.mediaId ? S.playerProgress : { position: 0, duration: 0 };
    if (playerBar.dataset.id === p.mediaId + p.status + p.loop) { updateProgress(pr); return; }
    playerBar.dataset.id = p.mediaId + p.status + p.loop;
    playerBar.innerHTML = '';
    const seek = h('input.pl-seek', { type: 'range', min: 0, max: 1000, value: 0, oninput: () => { seeking = true; }, onchange: e => { seeking = false; const d = S.playerProgress?.duration || 0; if (d) L({ action: 'player', seek: d * e.target.value / 1000 }); } });
    playerBar.append(
      icon(p.kind === 'audio' ? 'music' : 'film', 18),
      h('div.t', h('b', m?.name || p.title), h('small.pl-time', '0:00 / 0:00')),
      btn('', { icon: p.status === 'playing' ? 'pause' : 'play', kind: 'primary sm', title: 'Reproducir / pausar (P)', onClick: () => L({ action: 'player', op: 'toggle' }) }),
      btn('', { icon: 'stop', kind: 'sm', title: 'Detener', onClick: () => L({ action: 'player', op: 'stop' }) }),
      seek,
      h('button.icon-btn', { class: p.loop ? 'on' : '', title: 'Repetir', onclick: () => L({ action: 'player', loop: !p.loop }) }, icon('repeat', 15)),
      icon('volume', 16),
      h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: p.volume ?? 1, style: { width: '80px' }, oninput: e => L({ action: 'player', volume: Number(e.target.value) }) }));
    updateProgress(pr);
  }
  function updateProgress(pr) {
    const t = playerBar.querySelector('.pl-time'); const sk = playerBar.querySelector('.pl-seek');
    if (!t) return;
    const left = Math.max(0, (pr.duration || 0) - (pr.position || 0));
    t.textContent = `${fmtTime(pr.position)} / ${fmtTime(pr.duration)}  ·  faltan ${fmtTime(left)}`;
    if (!seeking && pr.duration) sk.value = Math.round(1000 * pr.position / pr.duration);
  }

  // ===== Estructura =====
  root.appendChild(h('div.home',
    h('section.panel',
      h('div.panel-head', h('h2', icon('music', 17), 'Biblioteca')), libTabs, libTools, h('div.panel-body', { style: { paddingTop: 0 } }, libList)),
    h('section.panel',
      h('div.panel-head', h('h2', icon('list', 17), 'Lista del servicio'), h('div.grow'),
        h('button.icon-btn', { title: 'Agregar…', onclick: addMenu }, icon('plus', 17)),
        h('button.icon-btn', { title: 'Administrar listas', onclick: () => window.__go('playlists') }, icon('settings', 16))),
      h('div', { style: { padding: '10px 12px 4px' } }, plSel),
      h('div.panel-body', plList)),
    h('div.home-center',
      favBar,
      h('div.pv-row',
        h('section.panel.pv', h('div.pv-title', icon('eye', 16), 'Vista previa', pvTag), pvStageEl,
          h('div.row', btn('Proyectar', { icon: 'send', kind: 'go', title: 'Pasa lo que ves en la vista previa a la pantalla (Enter). Si la proyección está cerrada, se abre sola.', onClick: () => emit('send-preview') }),
            h('div.grow'), h('span.small.muted', 'Vista previa = lo que vas a proyectar'))),
        h('section.panel.pv.is-live', h('div.pv-title', h('span.rec'), 'En vivo', lvTag), h('div.lv-wrap', lvStageEl, lvBadge), liveCtl)),
      playerBar,
      h('section.panel', h('div.panel-head', slidesTitle, h('div.grow'), modeBtn, h('span.small.muted', 'Transición'), transSel, durSel,
        h('button.icon-btn', { title: 'Guardar como imágenes (PNG/JPG)', onclick: exportImages }, icon('download', 16))), soloBanner, h('div.panel-body', slidesGrid))),
    h('section.panel', h('div.panel-head', h('h2', icon('palette', 17), 'Temas y fondos')), rightTabs, rightBody)
  ));

  renderLibTabs(); renderLibrary(); renderPlaylist(); renderPreview(); renderLive(); renderRight(); renderFavs(); renderAuto(); renderPlayer();

  offs.push(on('live', () => { renderLive(); renderAuto(); renderPlayer(); if (rightTab !== 'tools') renderRight(); }));
  offs.push(on('player', pr => updateProgress(pr)));
  offs.push(on('windows', renderLiveCtl));
  offs.push(on('favorites', () => { renderFavs(); renderLibrary(); renderPlaylist(); }));
  offs.push(on('preview', () => { renderPreview(); if (S.libraryTab !== 'bible') renderLibrary(); renderPlaylist(); }));
  offs.push(on('playlist-changed', renderPlaylist));
  offs.push(on('data', which => {
    if (which === 'all' || which === 'songs' || which === 'presentations') { S.data.songs.forEach(s => { delete s._t; }); renderLibrary(); }
    if (which === 'all' || which === 'playlists' || which === 'songs') renderPlaylist();
    if (which === 'all' || which === 'media' || which === 'themes') { renderRight(); renderPreview(); }
  }));
  offs.push(on('send-preview', () => { if (S.preview) sendLive(S.preview.spec, S.preview.index || 0); }));
  return () => offs.forEach(f => f());
}
