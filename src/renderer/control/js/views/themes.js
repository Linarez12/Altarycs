// Vista "Temas": tipografía, tamaño, contorno, sombra, alineación, margen, oscurecer fondo.
// Separar contenido (letra) de diseño (tema) permite cambiar el estilo en vivo sin reescribir nada.
import { S, call, h, icon, btn, toast, reloadData, confirmDialog, mediaById, previewSnapshot, on } from '../core.js';
import { createStage } from 'app://ui/shared/render.js';
import { bgStyle } from './home.js';

const FONTS = ['Segoe UI', 'Arial', 'Arial Black', 'Calibri', 'Cambria', 'Georgia', 'Tahoma', 'Trebuchet MS', 'Verdana', 'Impact', 'Times New Roman', 'Montserrat', 'Roboto', 'Open Sans', 'Bahnschrift'];

export async function render(root) {
  let current = structuredClone(S.data.themes.find(t => t.id === S.settings.defaultThemeId) || S.data.themes[0]);
  const listEl = h('div.list');
  const form = h('div');
  const stageEl = h('div', { style: { borderRadius: '10px', overflow: 'hidden' } });
  const stage = createStage(stageEl, { lite: true });
  let sample = 'song';

  function refresh() {
    const snap = sample === 'bible'
      ? previewSnapshot({ theme: current, background: mediaById(current.bgId), text: 'Porque de tal manera amó Dios al mundo, que ha dado á su Hijo unigénito, para que todo aquel que en él cree, no se pierda, mas tenga vida eterna.', ref: 'Juan 3:16 (RV1909)' })
      : previewSnapshot({ theme: current, background: mediaById(current.bgId) });
    stage.update(snap);
  }
  function renderList() {
    listEl.innerHTML = '';
    for (const t of S.data.themes) listEl.appendChild(h('div.li', { class: t.id === current?.id ? 'sel' : '', onclick: () => { current = structuredClone(t); renderList(); renderForm(); } },
      icon('palette', 15), h('div.t', h('b', t.name), h('small', t.id === S.settings.defaultThemeId ? 'Predeterminado' : `${t.font} · ${t.size}px`))));
  }
  function renderForm() {
    form.innerHTML = '';
    if (!current) return;
    const set = (k, v) => { current[k] = v; refresh(); };
    const num = (k, label, min, max, step = 1) => h('label.field', h('span', `${label}: `, h('b', { id: 'v-' + k }, current[k])),
      h('input', { type: 'range', min, max, step, value: current[k] ?? 0, oninput: e => { set(k, Number(e.target.value)); document.getElementById('v-' + k).textContent = e.target.value; } }));
    const color = (k, label) => h('label.row', { style: { gap: '8px', marginBottom: '10px' } }, h('input', { type: 'color', value: current[k] || '#000000', oninput: e => set(k, e.target.value) }), h('span.small', label));
    const chk = (k, label) => h('label.check', h('input', { type: 'checkbox', checked: !!current[k], onchange: e => set(k, e.target.checked) }), label);
    const sel = (k, label, opts) => h('label.field', h('span', label), h('select.input', { onchange: e => set(k, e.target.value) }, opts.map(([v, l]) => h('option', { value: v, selected: current[k] === v }, l))));
    const bgs = h('div.bg-grid', { style: { gridTemplateColumns: 'repeat(4,1fr)' } });
    for (const m of S.data.media.filter(m => m.role !== 'logo').slice(-40).reverse()) bgs.appendChild(h('div.bg-tile', { class: current.bgId === m.id ? 'sel' : '', title: m.name, style: bgStyle(m), onclick: () => { set('bgId', m.id); renderForm(); } }, m.type === 'video' ? h('span.badge', '▶') : null));

    form.append(
      h('label.field', h('span', 'Nombre del tema'), h('input.input', { value: current.name, oninput: e => current.name = e.target.value })),
      h('div.grid2',
        h('label.field', h('span', 'Fuente'), h('select.input', { onchange: e => set('font', e.target.value) }, FONTS.map(f => h('option', { value: f, selected: current.font === f, style: { fontFamily: f } }, f)))),
        h('label.field', h('span', 'Grosor'), h('select.input', { onchange: e => set('weight', Number(e.target.value)) }, [[400, 'Normal'], [600, 'Semi-negrita'], [700, 'Negrita'], [800, 'Extra negrita'], [900, 'Black']].map(([v, l]) => h('option', { value: v, selected: Number(current.weight) === v }, l))))),
      num('size', 'Tamaño máximo (px a 1080p)', 28, 140),
      chk('autoFit', 'Ajustar automáticamente para que quepa'),
      h('div.grid2',
        sel('align', 'Alineación horizontal', [['left', 'Izquierda'], ['center', 'Centro'], ['right', 'Derecha']]),
        sel('valign', 'Alineación vertical', [['top', 'Arriba'], ['middle', 'Centro'], ['bottom', 'Abajo']])),
      num('lineHeight', 'Interlineado', 0.9, 1.8, 0.05),
      num('margin', 'Margen (%)', 0, 20),
      h('div.grid3', color('color', 'Texto'), color('outlineColor', 'Contorno'), color('shadowColor', 'Sombra')),
      h('div.grid2', h('div', chk('outline', 'Contorno'), num('outlineWidth', 'Grosor del contorno', 0, 10)), h('div', chk('shadow', 'Sombra'), num('shadowBlur', 'Difuminado de sombra', 0, 40))),
      chk('uppercase', 'TODO EN MAYÚSCULAS'),
      chk('band', 'Franja oscura detrás del texto (ideal para transmisión / tercio inferior)'),
      num('overlay', 'Oscurecer el fondo (legibilidad)', 0, 0.85, 0.05),
      h('div.field', h('span', 'Fondo del tema'), bgs));
    refresh();
  }

  async function save() {
    current = structuredClone(await call('themes.save', current));
    await reloadData('themes'); renderList(); toast('Tema guardado', 'ok', 1400);
  }

  root.appendChild(h('div.page', { style: { gridTemplateColumns: '260px 1fr 400px' } },
    h('section.panel', h('div.panel-head', h('h2', icon('palette', 17), 'Temas'), h('div.grow'),
      btn('Nuevo', { icon: 'plus', kind: 'primary sm', onClick: () => { current = { ...structuredClone(current), id: undefined, name: 'Nuevo tema' }; renderForm(); } })), h('div.panel-body', listEl)),
    h('section.panel', h('div.panel-head', h('h2', icon('eye', 16), 'Vista previa'), h('div.grow'),
      h('div.chips', h('button.chip.on', { onclick: e => { sample = 'song'; e.target.parentNode.childNodes.forEach(c => c.classList.toggle('on', c === e.target)); refresh(); } }, 'Canción'), h('button.chip', { onclick: e => { sample = 'bible'; e.target.parentNode.childNodes.forEach(c => c.classList.toggle('on', c === e.target)); refresh(); } }, 'Biblia'))),
      h('div.panel-body', stageEl, h('p.hint', 'Los cambios se ven aquí al instante. Guardá para aplicarlos a todo lo que use este tema (también lo que está en vivo).'))),
    h('section.panel', h('div.panel-head', h('h2', icon('settings', 16), 'Propiedades')), h('div.panel-body', form),
      h('div.row.wrap', { style: { padding: '10px 12px', borderTop: '1px solid var(--border)' } },
        btn('Guardar', { icon: 'save', kind: 'primary', onClick: save }),
        btn('Predeterminado', { icon: 'star', title: 'Usar como tema predeterminado', onClick: async () => { if (!current.id) await save(); S.settings = await call('settings.set', { defaultThemeId: current.id }); renderList(); toast('Tema predeterminado actualizado', 'ok'); } }),
        btn('Aplicar en vivo', { icon: 'send', onClick: async () => { if (!current.id) await save(); call('live.cmd', { action: 'theme', id: current.id }); } }),
        h('div.grow'),
        btn('', { icon: 'trash', kind: 'danger', title: 'Eliminar tema', onClick: async () => { if (S.data.themes.length < 2 || !current.id) return; if (await confirmDialog(`¿Eliminar el tema "${current.name}"?`)) { await call('themes.delete', current.id); await reloadData('themes'); current = structuredClone(S.data.themes[0]); renderList(); renderForm(); } } })))));
  renderList(); renderForm();
  return on('data', w => { if (w === 'media') renderForm(); });
}
