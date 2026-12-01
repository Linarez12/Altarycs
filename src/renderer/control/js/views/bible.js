// Vista "Biblia": búsqueda por referencia o palabra, selector de libro/capítulo, selección
// de rangos (clic y Shift+clic), dos versiones simultáneas e importación de versiones.
import { S, call, h, icon, btn, toast, modal, confirmDialog } from '../core.js';
import { addToPlaylist, sendLive, setPreview, snapFor, toggleFavorite } from './home.js';
import { createStage } from 'app://ui/shared/render.js';
import { attachBibleSuggest } from '../bible-suggest.js';

export async function render(root) {
  let versions = await call('bible.versions');
  const st = { book: 42, chapter: 3, selected: new Set(), anchor: null, verses: [], results: null };
  const set = patch => S.settings = Object.assign(S.settings, patch);

  const primarySel = h('select.input');
  const secondarySel = h('select.input');
  const perSlide = h('select.input', { onchange: async e => set(await call('settings.set', { bible: { versesPerSlide: Number(e.target.value) } })) },
    [1, 2, 3, 4].map(n => h('option', { value: n, selected: S.settings.bible.versesPerSlide === n }, n === 1 ? '1 versículo por diapositiva' : `${n} versículos por diapositiva`)));
  const showRef = h('input', { type: 'checkbox', checked: S.settings.bible.showReference !== false, onchange: async e => set(await call('settings.set', { bible: { showReference: e.target.checked } })) });

  function fillVersions() {
    primarySel.innerHTML = ''; secondarySel.innerHTML = '';
    for (const v of versions) primarySel.appendChild(h('option', { value: v.id, selected: v.id === S.settings.bible.primary }, `${v.abbr} — ${v.name}`));
    secondarySel.appendChild(h('option', { value: '' }, 'Ninguna (una sola versión)'));
    for (const v of versions) secondarySel.appendChild(h('option', { value: v.id, selected: v.id === S.settings.bible.secondary }, `${v.abbr} — ${v.name}`));
  }
  primarySel.onchange = async () => { set(await call('settings.set', { bible: { primary: primarySel.value } })); loadChapter(); };
  secondarySel.onchange = async () => { set(await call('settings.set', { bible: { secondary: secondarySel.value || null } })); updatePreview(); };

  const refInput = h('input.input', { placeholder: 'Referencia (Juan 3:16-18) o palabras (amor paciente)', style: { fontSize: '15px', height: '40px' },
  });
  attachBibleSuggest(refInput, { onPick: it => go(it.value, false), onEnter: e => go(refInput.value, e.ctrlKey) });
  const booksEl = h('div.book-grid');
  const chaptersEl = h('div.ch-grid');
  const versesEl = h('div');
  const titleEl = h('h2');
  const stageEl = h('div', { style: { borderRadius: '8px', overflow: 'hidden' } });
  const stage = createStage(stageEl, { lite: true });
  const selInfo = h('div.small.muted');

  async function go(q, live = false) {
    q = q.trim(); if (!q) return;
    const r = await call('bible.lookup', S.settings.bible.primary, q);
    if (r && r.verses.length) {
      st.book = r.book; st.chapter = r.chapter; st.results = null;
      await loadChapter();
      st.selected = new Set(r.verses.map(v => v.verse));
      renderVerses(); updatePreview();
      versesEl.querySelector('.verse.sel')?.scrollIntoView({ block: 'center' });
      if (live) project();
      return;
    }
    const res = await call('bible.search', S.settings.bible.primary, q);
    st.results = res; renderResults(q);
  }

  async function renderBooks() {
    const books = await call('bible.books', S.settings.bible.primary);
    booksEl.innerHTML = '';
    books.forEach(b => booksEl.appendChild(h('button', { class: b.index === st.book ? 'sel' : '', onclick: () => { st.book = b.index; st.chapter = 1; st.results = null; renderBooks(); loadChapter(); } }, b.name)));
    chaptersEl.innerHTML = '';
    for (let c = 1; c <= (books[st.book]?.chapters || 0); c++) chaptersEl.appendChild(h('button', { class: c === st.chapter ? 'sel' : '', onclick: () => { st.chapter = c; st.results = null; loadChapter(); } }, c));
  }

  async function loadChapter() {
    st.verses = await call('bible.chapter', S.settings.bible.primary, st.book, st.chapter);
    st.selected = new Set(); st.anchor = null;
    await renderBooks(); renderVerses(); updatePreview();
  }

  function renderVerses() {
    versesEl.innerHTML = '';
    const books = booksEl.querySelectorAll('button');
    titleEl.textContent = `${books[st.book]?.textContent || ''} ${st.chapter}`;
    if (!st.verses.length) { versesEl.appendChild(h('div.empty', 'Este libro no está en la versión seleccionada.')); return; }
    for (const v of st.verses) versesEl.appendChild(h('div.verse', { class: st.selected.has(v.verse) ? 'sel' : '',
      onclick: e => {
        if (e.shiftKey && st.anchor) { const [a, b] = [Math.min(st.anchor, v.verse), Math.max(st.anchor, v.verse)]; for (let i = a; i <= b; i++) st.selected.add(i); }
        else if (e.ctrlKey) { st.selected.has(v.verse) ? st.selected.delete(v.verse) : st.selected.add(v.verse); st.anchor = v.verse; }
        else { st.selected = new Set([v.verse]); st.anchor = v.verse; }
        renderVerses(); updatePreview();
      },
      ondblclick: () => { st.selected = new Set([v.verse]); project(); } }, h('b', v.verse), h('span', v.text)));
    selInfo.textContent = st.selected.size ? `${st.selected.size} versículo(s) seleccionados — Shift+clic para un rango, Ctrl+clic para sueltos` : 'Clic para seleccionar • Shift+clic rango • doble clic altarycs';
  }

  function renderResults(q) {
    versesEl.innerHTML = '';
    titleEl.textContent = `Resultados para "${q}" (${st.results.length}${st.results.length >= 150 ? '+' : ''})`;
    if (!st.results.length) { versesEl.appendChild(h('div.empty', 'Sin resultados. Revisá la ortografía o probá una referencia como "Sal 23".')); return; }
    for (const r of st.results) versesEl.appendChild(h('div.verse', { onclick: async () => { st.book = r.book; st.chapter = r.chapter; st.results = null; await loadChapter(); st.selected = new Set([r.verse]); renderVerses(); updatePreview(); versesEl.querySelector('.verse.sel')?.scrollIntoView({ block: 'center' }); } },
      h('b', { style: { minWidth: '110px', textAlign: 'left' } }, `${r.bookName} ${r.chapter}:${r.verse}`), h('span', r.text)));
  }

  const spec = () => ({ kind: 'bible', book: st.book, chapter: st.chapter, verses: [...st.selected].sort((a, b) => a - b) });
  async function updatePreview() {
    if (!st.selected.size) { stage.update(snapFor(null)); return; }
    const item = await call('item.build', spec());
    stage.update(snapFor(item, 0));
  }
  function project() { if (!st.selected.size) return toast('Seleccioná al menos un versículo', 'info'); sendLive(spec()); }
  async function toList() {
    if (!st.selected.size) return toast('Seleccioná al menos un versículo', 'info');
    const s = spec(); const item = await call('item.build', s);
    addToPlaylist({ type: 'bible', title: item.title, ref: s });
  }

  async function importBible() {
    const name = h('input.input', { placeholder: 'Ej.: Reina Valera 1960' });
    const abbr = h('input.input', { placeholder: 'RVR1960', style: { textTransform: 'uppercase' } });
    const lang = h('select.input', h('option', { value: 'es' }, 'Español'), h('option', { value: 'en' }, 'Inglés'), h('option', { value: 'pt' }, 'Portugués'), h('option', { value: 'other' }, 'Otro'));
    modal('Importar versión de la Biblia', h('div',
      h('p.hint', 'Formatos aceptados: JSON (varios formatos comunes), Zefania XML y OpenSong XML. Por derechos de autor, versiones como RVR1960, NVI, NTV o LBLA no vienen incluidas: importalas desde archivos que tengas con licencia.'),
      h('div.grid3', h('label.field', h('span', 'Nombre'), name), h('label.field', h('span', 'Abreviatura'), abbr), h('label.field', h('span', 'Idioma'), lang))), {
      actions: [{ label: 'Cancelar' }, { label: 'Elegir archivo…', kind: 'primary', icon: 'upload', onClick: async () => {
        try { const r = await call('bible.import', { name: name.value || undefined, abbr: abbr.value.toUpperCase() || undefined, lang: lang.value }); if (r) { toast(`Importada: ${r.name} (${r.books} libros)`, 'ok'); versions = await call('bible.versions'); fillVersions(); manageList(); } }
        catch (e) { toast(e.message, 'error'); return false; }
      } }]
    });
  }
  const manageEl = h('div.col');
  function manageList() {
    manageEl.innerHTML = '';
    for (const v of versions) manageEl.appendChild(h('div.li', h('div.t', h('b', `${v.abbr}`), h('small', v.name + (v.bundled ? ' · incluida' : ''))),
      v.bundled ? null : h('button.icon-btn', { title: 'Eliminar', onclick: async () => { if (await confirmDialog(`¿Eliminar ${v.name}?`)) { await call('bible.remove', v.id); versions = await call('bible.versions'); fillVersions(); manageList(); } } }, icon('trash', 15))));
  }

  root.appendChild(h('div.page.three',
    h('section.panel', h('div.panel-head', h('h2', icon('book', 17), 'Libros')),
      h('div.panel-body', booksEl)),
    h('section.panel',
      h('div.panel-head', { style: { gap: '10px' } }, h('div.search', { style: { flex: 1 } }, icon('search', 15), refInput), btn('Buscar', { kind: 'primary', onClick: () => go(refInput.value) })),
      h('div', { style: { padding: '8px 12px 0', maxHeight: '96px', overflow: 'auto' } }, chaptersEl),
      h('div.row', { style: { padding: '8px 12px' } }, titleEl, h('div.grow'), selInfo),
      h('div.panel-body', versesEl),
      h('div.row', { style: { padding: '10px 12px', borderTop: '1px solid var(--border)' } },
        btn('Proyectar', { icon: 'send', kind: 'go', onClick: project }),
        btn('Vista previa', { icon: 'eye', onClick: () => st.selected.size && setPreview(spec()) }),
        btn('Agregar a la lista', { icon: 'plus', onClick: toList }),
        btn('Favorito', { icon: 'star', title: 'Guardar en la barra de favoritos', onClick: async () => { if (!st.selected.size) return toast('Seleccioná al menos un versículo', 'info'); const s = spec(); const item = await call('item.build', s); toggleFavorite({ type: 'bible', ref: s, title: item.title }); } }),
        btn('Automático', { icon: 'repeat', title: 'Proyectar y avanzar solo cada 10 s (lectura continua)', onClick: () => { if (!st.selected.size) return toast('Seleccioná los versículos', 'info'); call('live.cmd', { action: 'show', spec: spec(), auto: { seconds: 10, loop: false } }); } }))),
    h('section.panel', h('div.panel-head', h('h2', icon('settings', 16), 'Versiones y vista')),
      h('div.panel-body',
        stageEl,
        h('label.field', { style: { marginTop: '12px' } }, h('span', 'Versión principal'), primarySel),
        h('label.field', h('span', 'Segunda versión (bilingüe / comparativa)'), secondarySel),
        h('label.field', h('span', 'Diapositivas'), perSlide),
        h('label.check', showRef, 'Mostrar la referencia (Juan 3:16) en pantalla'),
        h('div.hint', { style: { marginTop: '14px' } }, h('b', 'Versiones instaladas')), manageEl,
        h('div', { style: { marginTop: '10px' } }, btn('Importar versión…', { icon: 'upload', onClick: importBible }))))
  ));
  fillVersions(); manageList();
  await loadChapter();
  refInput.focus();
}
