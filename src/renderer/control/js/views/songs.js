// Vista "Canciones": biblioteca completa, editor por secciones, búsqueda de letras en la web,
// importación desde URL / texto pegado e historial de canciones proyectadas.
import { S, call, h, icon, btn, toast, modal, on, norm, reloadData, confirmDialog, extractLyricsFromHtml, cleanLyrics, fmtDate, debounce } from '../core.js';
import { addToPlaylist, sendLive, setPreview, bgStyle, snapFor } from './home.js';
import { createStage } from 'app://ui/shared/render.js';

let pendingImport = null;
export function openImported(data) {
  pendingImport = data;
  if (S.view === 'songs' && window.__songsOpenImport) window.__songsOpenImport();
}

const toText = sections => (sections || []).map(s => `[${s.label}]\n${s.text}`).join('\n\n');

export async function render(root) {
  const offs = [];
  let mode = 'list'; // 'list' | 'history'
  let q = '';
  let current = null; // canción en edición
  let dirty = false;

  const listEl = h('div.list');
  const editorEl = h('div.panel', { style: { minHeight: 0 } });
  const searchInput = h('input.input', { placeholder: 'Buscar…', oninput: debounce(e => { q = norm(e.target.value); renderList(); }, 120) });

  function renderList() {
    listEl.innerHTML = '';
    if (mode === 'history') return renderHistory();
    const list = S.data.songs.filter(s => !q || norm(`${s.title} ${s.artist} ${s.group} ${(s.sections || []).map(x => x.text).join(' ')}`).includes(q)).sort((a, b) => a.title.localeCompare(b.title, 'es'));
    countEl.textContent = `${list.length} de ${S.data.songs.length}`;
    for (const s of list.slice(0, 1500)) listEl.appendChild(h('div.li', { class: current?.id === s.id ? 'sel' : '', onclick: () => open(s.id) },
      icon('music', 15), h('div.t', h('b', s.title), h('small', [s.artist, s.group].filter(Boolean).join(' · ') || '—'))));
  }
  async function renderHistory() {
    const hist = await call('songs.history');
    if (!hist.length) { listEl.appendChild(h('div.empty', 'Todavía no se ha proyectado ninguna canción.')); return; }
    countEl.textContent = `${hist.length} registros`;
    for (const x of hist) listEl.appendChild(h('div.li', { onclick: () => S.data.songs.find(s => s.id === x.songId) && open(x.songId) }, icon('history', 15), h('div.t', h('b', x.title), h('small', fmtDate(x.at)))));
  }
  const countEl = h('span.small.muted');

  async function open(id) {
    if (dirty && !(await confirmDialog('Hay cambios sin guardar. ¿Descartarlos?'))) return;
    if (id === 'new') current = { title: '', artist: '', group: '', tags: [], key: '', sections: [], themeId: null, bgId: null };
    else current = structuredClone(S.data.songs.find(s => s.id === id));
    dirty = false;
    renderEditor(); renderList();
  }

  function renderEditor(prefill) {
    editorEl.innerHTML = '';
    if (!current) {
      editorEl.append(h('div.panel-body', h('div.empty', { style: { paddingTop: '80px' } },
        h('div', { style: { fontSize: '16px', fontWeight: 600, marginBottom: '8px' } }, 'Seleccioná una canción o creá una nueva'),
        h('div.row', { style: { justifyContent: 'center', marginTop: '12px' } },
          btn('Nueva canción', { icon: 'plus', kind: 'primary', onClick: () => open('new') }),
          btn('Buscar letra en la web', { icon: 'globe', onClick: webSearch }),
          btn('Importar desde URL', { icon: 'link', onClick: fromUrl })))));
      return;
    }
    const f = (k, label, attrs = {}) => h('label.field', h('span', label), h('input.input', { value: current[k] || '', oninput: e => { current[k] = e.target.value; dirty = true; }, ...attrs }));
    const lyrics = h('textarea.input.lyrics-editor', { value: prefill ?? toText(current.sections), spellcheck: false,
      placeholder: '[Verso 1]\nPrimera línea\nSegunda línea\n\n[Coro]\nTexto del coro\n\nDeja una línea en blanco entre estrofas. Las etiquetas [Coro], [Puente], etc. son opcionales.',
      oninput: debounce(() => { dirty = true; reparse(); }, 250) });
    const sectionsPreview = h('div.slides-grid', { style: { gridTemplateColumns: 'repeat(auto-fill,minmax(160px,1fr))' } });
    const stageEl = h('div', { style: { borderRadius: '8px', overflow: 'hidden' } });
    const stage = createStage(stageEl, { lite: true });
    const themeSel = h('select.input', { onchange: e => { current.themeId = e.target.value || null; dirty = true; reparse(); } },
      h('option', { value: '' }, 'Tema predeterminado'), S.data.themes.map(t => h('option', { value: t.id, selected: current.themeId === t.id }, t.name)));
    const bgSel = h('select.input', { onchange: e => { current.bgId = e.target.value || null; dirty = true; reparse(); } },
      h('option', { value: '' }, 'Fondo del tema'), S.data.media.filter(m => m.role !== 'logo').map(m => h('option', { value: m.id, selected: current.bgId === m.id }, (m.type === 'video' ? '▶ ' : '') + m.name)));
    const order = h('input.input', { value: (current.order || []).join(', '), placeholder: 'Opcional: Verso 1, Coro, Verso 2, Coro, Puente, Coro', oninput: e => { current.order = e.target.value.split(',').map(x => x.trim()).filter(Boolean); dirty = true; reparse(); } });

    async function reparse() {
      current.sections = await call('songs.parse', lyrics.value);
      sectionsPreview.innerHTML = '';
      const item = { kind: 'song', title: current.title, themeId: current.themeId, bgId: current.bgId, slides: [] };
      const byLabel = new Map(current.sections.map(s => [s.label.toLowerCase(), s]));
      const seq = current.order?.length ? current.order.map(l => byLabel.get(l.toLowerCase())).filter(Boolean) : current.sections;
      item.slides = seq.map(s => ({ label: s.label, text: s.text }));
      item.slides.forEach((sl, i) => sectionsPreview.appendChild(h('div.slide-card', { onclick: () => stage.update(snapFor(item, i)) },
        h('div.sc-label', h('span', sl.label), h('span', i + 1)), h('div.sc-text', { style: bgStyle(snapFor(item, i).background) }, sl.text))));
      stage.update(snapFor(item, 0));
    }

    async function save() {
      if (!current.title.trim()) { toast('Poné un título a la canción', 'error'); return null; }
      current.sections = await call('songs.parse', lyrics.value);
      if (!current.sections.length) { toast('La letra está vacía', 'error'); return null; }
      current.tags = typeof current.tags === 'string' ? current.tags.split(',').map(t => t.trim()).filter(Boolean) : current.tags;
      const saved = await call('songs.save', current);
      current = structuredClone(saved); dirty = false;
      await reloadData('songs');
      toast('Canción guardada', 'ok', 1500);
      return saved;
    }

    editorEl.append(
      h('div.panel-head', h('h2', icon('edit', 16), current.id ? 'Editar canción' : 'Nueva canción'), h('div.grow'),
        btn('Buscar letra en la web', { icon: 'globe', kind: 'sm', onClick: webSearch }),
        btn('Desde URL', { icon: 'link', kind: 'sm', onClick: fromUrl }),
        btn('Limpiar texto pegado', { icon: 'wand', kind: 'sm', title: 'Quita espacios, líneas basura y separa estrofas', onClick: () => { lyrics.value = autoStanzas(cleanLyrics(lyrics.value)); reparse(); dirty = true; } })),
      h('div.panel-body', h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(360px,1fr) 400px', gap: '14px', height: '100%' } },
        h('div.col', { style: { minHeight: 0 } },
          h('div.grid2', f('title', 'Título *'), f('artist', 'Artista / autor')),
          h('div.grid3', f('group', 'Grupo / carpeta', { list: 'groups' }), f('key', 'Tono'), h('label.field', h('span', 'Etiquetas (separadas por coma)'), h('input.input', { value: (current.tags || []).join?.(', ') ?? current.tags, oninput: e => { current.tags = e.target.value; dirty = true; } }))),
          h('datalist#groups', [...new Set(S.data.songs.map(s => s.group).filter(Boolean))].map(g => h('option', { value: g }))),
          h('label.field', { style: { flex: 1, minHeight: 0 } }, h('span', 'Letra (por secciones)'), lyrics),
          h('label.field', h('span', 'Orden de presentación (si el coro se repite)'), order)),
        h('div.col', { style: { minHeight: 0 } },
          stageEl,
          h('div.grid2', h('label.field', h('span', 'Tema'), themeSel), h('label.field', h('span', 'Fondo'), bgSel)),
          h('div.small.muted', 'Diapositivas (clic para ver):'),
          h('div.scroll', { style: { flex: 1 } }, sectionsPreview)))),
      h('div.row', { style: { padding: '10px 12px', borderTop: '1px solid var(--border)' } },
        btn('Guardar', { icon: 'save', kind: 'primary', onClick: save }),
        btn('Proyectar', { icon: 'send', kind: 'go', onClick: async () => { const s = await save(); if (s) sendLive({ kind: 'song', id: s.id }); } }),
        btn('Agregar a la lista', { icon: 'plus', onClick: async () => { const s = await save(); if (s) addToPlaylist({ type: 'song', refId: s.id }); } }),
        btn('Duplicar', { icon: 'copy', onClick: () => { current = { ...structuredClone(current), id: undefined, title: current.title + ' (copia)' }; dirty = true; renderEditor(lyrics.value); } }),
        h('div.grow'),
        current.id ? btn('Eliminar', { icon: 'trash', kind: 'danger', onClick: async () => { if (await confirmDialog(`¿Eliminar "${current.title}"?`)) { await call('songs.delete', current.id); current = null; dirty = false; await reloadData('songs'); renderEditor(); renderList(); } } }) : null)
    );
    reparse();
  }

  // Separa en estrofas un texto sin líneas en blanco (cada 4 líneas)
  function autoStanzas(t) {
    if (/\n\s*\n/.test(t)) return t;
    const lines = t.split('\n').filter(Boolean); const out = [];
    for (let i = 0; i < lines.length; i += 4) out.push(lines.slice(i, i + 4).join('\n'));
    return out.join('\n\n');
  }

  function webSearch() {
    const input = h('input.input', { placeholder: 'Título o parte de la letra', value: current?.title || '' });
    const sources = S.settings.lyricSources.filter(s => s.enabled);
    modal('Buscar letra en internet', h('div',
      h('label.field', h('span', '¿Qué canción buscás?'), input),
      h('div.hint', 'Se abrirá el navegador integrado. Cuando veas la letra, presioná el botón azul "Importar esta letra a Proyecta" (o seleccioná el texto y clic derecho).'),
      h('div.col', sources.map(s => btn(s.name, { icon: 'globe', onClick: () => { if (!input.value.trim()) return; call('web.open', s.url.replace('{q}', encodeURIComponent(input.value.trim())), 'lyrics'); } }))),
      h('div.hint', 'Podés agregar o editar estos sitios en Configuración → Fuentes web.')));
  }

  function fromUrl() {
    const url = h('input.input', { placeholder: 'https://…' });
    modal('Importar letra desde una página web', h('div', h('label.field', h('span', 'Dirección (URL) de la página con la letra'), url), h('div.hint', 'Proyecta descarga la página, detecta la letra y la separa en estrofas. Revisala antes de guardar.')), {
      actions: [{ label: 'Cancelar' }, { label: 'Importar', kind: 'primary', icon: 'download', onClick: async () => {
        try { const html = await call('web.fetch', url.value.trim()); const r = extractLyricsFromHtml(html); openImported({ title: r.title, text: r.text, url: url.value }); }
        catch (e) { toast('No se pudo leer la página: ' + e.message, 'error'); return false; }
      } }]
    });
  }

  window.__songsOpenImport = () => {
    if (!pendingImport) return;
    const d = pendingImport; pendingImport = null;
    const title = String(d.title || '').replace(/\s*[-|–]\s*(letra|lyrics|letras\.com|musica\.com|cifra club).*$/i, '').replace(/^letra( de)?\s*/i, '').trim();
    current = { title, artist: '', group: '', tags: ['web'], key: '', sections: [], sourceUrl: d.url };
    dirty = true;
    renderEditor(autoStanzas(cleanLyrics(d.text)));
    toast('Letra importada: revisá y guardá', 'ok');
  };

  root.appendChild(h('div.page.two',
    h('section.panel',
      h('div.panel-head', h('h2', icon('music', 17), 'Canciones'), h('div.grow'), countEl),
      h('div.tabs', h('button.tab', { class: 'active', onclick: e => { mode = 'list'; e.target.parentNode.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === e.target)); renderList(); } }, 'Biblioteca'),
        h('button.tab', { onclick: e => { mode = 'history'; e.target.parentNode.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === e.target)); renderList(); } }, 'Historial')),
      h('div.col', { style: { padding: '10px' } }, h('div.search', icon('search', 15), searchInput),
        h('div.row', btn('Nueva', { icon: 'plus', kind: 'primary sm', onClick: () => open('new') }), btn('Exportar', { icon: 'download', kind: 'sm', onClick: async () => { const f = await call('songs.exportJson'); if (f) toast('Exportado: ' + f, 'ok'); } }))),
      h('div.panel-body', { style: { paddingTop: 0 } }, listEl)),
    editorEl));

  if (S.songId === 'new') { S.songId = null; open('new'); }
  else if (S.songId) { const id = S.songId; S.songId = null; open(id); }
  else renderEditor();
  renderList();
  if (pendingImport) window.__songsOpenImport();
  offs.push(on('data', w => { if (w === 'songs' || w === 'all') renderList(); }));
  return () => { offs.forEach(f => f()); window.__songsOpenImport = null; };
}
