// Vista "Presentaciones": placas de anuncios, bienvenida, ofrenda, eventos (título + texto + fondo).
import { S, call, h, icon, btn, toast, on, reloadData, confirmDialog, mediaById } from '../core.js';
import { addToPlaylist, sendLive, snapFor, bgStyle } from './home.js';
import { createStage } from 'app://ui/shared/render.js';

export async function render(root) {
  let current = null, slideIdx = 0;
  const listEl = h('div.list');
  const editor = h('section.panel');
  const offs = [];

  function renderList() {
    listEl.innerHTML = '';
    if (!S.data.presentations.length) listEl.appendChild(h('div.empty', 'Sin presentaciones todavía.'));
    for (const p of S.data.presentations) listEl.appendChild(h('div.li', { class: current?.id === p.id ? 'sel' : '', onclick: () => open(p.id) },
      icon('slides', 15), h('div.t', h('b', p.title), h('small', `${p.slides?.length || 0} diapositivas`))));
  }
  function open(id) {
    current = id === 'new' ? { title: 'Anuncios', slides: [{ title: 'Bienvenidos', body: 'Nos alegra tenerte hoy con nosotros', bgId: null }], themeId: null, bgId: null } : structuredClone(S.data.presentations.find(p => p.id === id));
    slideIdx = 0; renderEditor(); renderList();
  }

  function renderEditor() {
    editor.innerHTML = '';
    if (!current) { editor.append(h('div.panel-body', h('div.empty', { style: { paddingTop: '80px' } }, 'Creá placas de anuncios, horarios, eventos, redes sociales u ofrenda.', h('div', { style: { marginTop: '12px' } }, btn('Nueva presentación', { icon: 'plus', kind: 'primary', onClick: () => open('new') }))))); return; }
    const stageEl = h('div', { style: { borderRadius: '10px', overflow: 'hidden' } });
    const stage = createStage(stageEl, { lite: true });
    const item = () => ({ kind: 'presentation', title: current.title, themeId: current.themeId, bgId: current.bgId, slides: current.slides.map(s => ({ ...s, text: s.body, layout: 'announcement' })) });
    const strip = h('div.slides-grid', { style: { gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))' } });
    const sl = () => current.slides[slideIdx];
    const tIn = h('input.input', { oninput: e => { sl().title = e.target.value; refresh(); } });
    const bIn = h('textarea.input', { rows: 5, oninput: e => { sl().body = e.target.value; refresh(); } });
    const bgSel = h('select.input', { onchange: e => { sl().bgId = e.target.value || null; refresh(); } });
    function fields() {
      tIn.value = sl()?.title || ''; bIn.value = sl()?.body || '';
      bgSel.innerHTML = ''; bgSel.append(h('option', { value: '' }, 'Fondo de la presentación / tema'), ...S.data.media.filter(m => m.role !== 'logo').map(m => h('option', { value: m.id, selected: sl()?.bgId === m.id }, m.name)));
    }
    function refresh() {
      stage.update(snapFor(item(), slideIdx));
      strip.innerHTML = '';
      current.slides.forEach((s, i) => strip.appendChild(h('div.slide-card', { class: i === slideIdx ? 'on' : '', onclick: () => { slideIdx = i; fields(); refresh(); } },
        h('div.sc-label', h('span', s.title || `Diapositiva ${i + 1}`), h('span', i + 1)), h('div.sc-text', { style: bgStyle(snapFor(item(), i).background) }, (s.title ? s.title + '\n' : '') + (s.body || '')))));
    }
    async function save() {
      if (!current.title.trim()) return toast('Poné un nombre', 'error');
      current = structuredClone(await call('presentations.save', current));
      await reloadData('presentations'); renderList(); toast('Guardado', 'ok', 1400); return current;
    }
    editor.append(
      h('div.panel-head', h('input.input', { value: current.title, style: { maxWidth: '320px', fontWeight: 700 }, oninput: e => current.title = e.target.value }), h('div.grow'),
        h('select.input', { style: { width: '220px' }, onchange: e => { current.themeId = e.target.value || null; refresh(); } }, h('option', { value: '' }, 'Tema predeterminado'), S.data.themes.map(t => h('option', { value: t.id, selected: current.themeId === t.id }, t.name)))),
      h('div.panel-body', h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 380px', gap: '14px' } },
        h('div.col', stageEl, strip),
        h('div.col',
          h('label.field', h('span', 'Título de la diapositiva'), tIn),
          h('label.field', h('span', 'Texto'), bIn),
          h('label.field', h('span', 'Fondo'), bgSel),
          h('div.row.wrap',
            btn('Nueva diapositiva', { icon: 'plus', kind: 'sm', onClick: () => { current.slides.splice(slideIdx + 1, 0, { title: '', body: '', bgId: null }); slideIdx++; fields(); refresh(); } }),
            btn('Duplicar', { icon: 'copy', kind: 'sm', onClick: () => { current.slides.splice(slideIdx + 1, 0, structuredClone(sl())); slideIdx++; fields(); refresh(); } }),
            btn('', { icon: 'up', kind: 'sm', title: 'Mover antes', onClick: () => { if (slideIdx > 0) { const s = current.slides; [s[slideIdx - 1], s[slideIdx]] = [s[slideIdx], s[slideIdx - 1]]; slideIdx--; refresh(); } } }),
            btn('', { icon: 'down', kind: 'sm', title: 'Mover después', onClick: () => { const s = current.slides; if (slideIdx < s.length - 1) { [s[slideIdx + 1], s[slideIdx]] = [s[slideIdx], s[slideIdx + 1]]; slideIdx++; refresh(); } } }),
            btn('Quitar', { icon: 'trash', kind: 'sm danger', onClick: () => { if (current.slides.length > 1) { current.slides.splice(slideIdx, 1); slideIdx = Math.max(0, slideIdx - 1); fields(); refresh(); } } }))))),
      h('div.row', { style: { padding: '10px 12px', borderTop: '1px solid var(--border)' } },
        btn('Guardar', { icon: 'save', kind: 'primary', onClick: save }),
        btn('Proyectar', { icon: 'send', kind: 'go', onClick: async () => { const p = await save(); if (p) sendLive({ kind: 'presentation', id: p.id }, slideIdx); } }),
        btn('Agregar a la lista', { icon: 'plus', onClick: async () => { const p = await save(); if (p) addToPlaylist({ type: 'presentation', refId: p.id }); } }),
        h('div.grow'),
        current.id ? btn('Eliminar', { icon: 'trash', kind: 'danger', onClick: async () => { if (await confirmDialog('¿Eliminar esta presentación?')) { await call('presentations.delete', current.id); current = null; await reloadData('presentations'); renderEditor(); renderList(); } } }) : null));
    fields(); refresh();
  }

  root.appendChild(h('div.page.two',
    h('section.panel', h('div.panel-head', h('h2', icon('slides', 17), 'Presentaciones'), h('div.grow'), btn('Nueva', { icon: 'plus', kind: 'primary sm', onClick: () => open('new') }), btn('PowerPoint', { icon: 'upload', kind: 'sm', title: 'Importar un .pptx (texto e imágenes)', onClick: async () => { try { const p = await call('presentations.importPptx'); if (p) { await reloadData('presentations'); open(p.id); toast(`Importada: ${p.title} (${p.slides.length} diapositivas)`, 'ok'); } } catch (e) { toast(e.message, 'error'); } } })), h('div.panel-body', listEl)),
    editor));
  if (S.presentationId === 'new') { S.presentationId = null; open('new'); } else renderEditor();
  renderList();
  offs.push(on('data', w => { if (w === 'presentations' || w === 'all') renderList(); }));
  return () => offs.forEach(f => f());
}
