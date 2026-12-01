// Vista "Lista del servicio": administrar listas por culto (crear, duplicar, fecha, eliminar).
import { S, call, h, icon, btn, toast, prompt, confirmDialog, reloadData, on } from '../core.js';
import { itemTitle, specOf, sendLive } from './home.js';

export async function render(root) {
  const listEl = h('div.list');
  const detail = h('section.panel');
  let selId = S.playlistId || S.data.playlists[0]?.id;

  function renderList() {
    listEl.innerHTML = '';
    for (const p of S.data.playlists.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))) listEl.appendChild(h('div.li', { class: p.id === selId ? 'sel' : '', onclick: () => { selId = p.id; renderList(); renderDetail(); } },
      icon('list', 15), h('div.t', h('b', p.name), h('small', `${p.date || 'sin fecha'} · ${p.items?.length || 0} elementos`)), p.id === S.playlistId ? h('span.pill.ok', 'actual') : null));
  }
  function renderDetail() {
    detail.innerHTML = '';
    const p = S.data.playlists.find(x => x.id === selId);
    if (!p) { detail.append(h('div.panel-body', h('div.empty', 'Creá una lista para tu próximo servicio.'))); return; }
    const name = h('input.input', { value: p.name });
    const date = h('input.input', { type: 'date', value: p.date || '' });
    const save = async () => { p.name = name.value.trim() || 'Servicio'; p.date = date.value; await call('playlists.save', p); await reloadData('playlists'); renderList(); toast('Lista guardada', 'ok', 1400); };
    detail.append(
      h('div.panel-head', h('h2', icon('list', 17), p.name), h('div.grow'),
        btn('Usar en Inicio', { icon: 'check', kind: 'primary sm', onClick: () => { S.playlistId = p.id; renderList(); toast('Lista activa: ' + p.name, 'ok', 1500); } })),
      h('div.panel-body',
        h('div.grid2', h('label.field', h('span', 'Nombre'), name), h('label.field', h('span', 'Fecha'), date)),
        h('div.list', p.items?.length ? p.items.map((it, i) => h('div.li', { ondblclick: () => sendLive(specOf(it)) }, h('span.num', i + 1), h('div.t', h('b', itemTitle(it)), h('small', it.type)))) : h('div.empty', 'Lista vacía: agregá elementos desde Inicio.'))),
      h('div.row', { style: { padding: '10px 12px', borderTop: '1px solid var(--border)' } },
        btn('Guardar', { icon: 'save', kind: 'primary', onClick: save }),
        btn('Duplicar', { icon: 'copy', onClick: async () => { const n = await call('playlists.save', { ...structuredClone(p), id: undefined, name: p.name + ' (copia)', date: new Date().toISOString().slice(0, 10) }); await reloadData('playlists'); selId = n.id; renderList(); renderDetail(); } }),
        h('div.grow'),
        btn('Eliminar', { icon: 'trash', kind: 'danger', onClick: async () => { if (S.data.playlists.length < 2) return toast('Debe quedar al menos una lista', 'info'); if (await confirmDialog(`¿Eliminar la lista "${p.name}"?`)) { await call('playlists.delete', p.id); await reloadData('playlists'); if (S.playlistId === p.id) S.playlistId = S.data.playlists[0]?.id; selId = S.data.playlists[0]?.id; renderList(); renderDetail(); } } })));
  }
  root.appendChild(h('div.page.two',
    h('section.panel', h('div.panel-head', h('h2', icon('list', 17), 'Listas del servicio'), h('div.grow'),
      btn('Nueva', { icon: 'plus', kind: 'primary sm', onClick: async () => { const n = await prompt('Nueva lista', 'Nombre del servicio', 'Servicio ' + new Date().toLocaleDateString('es')); if (!n) return; const p = await call('playlists.save', { name: n, date: new Date().toISOString().slice(0, 10), items: [] }); await reloadData('playlists'); selId = p.id; renderList(); renderDetail(); } })),
      h('div.panel-body', listEl)),
    detail));
  renderList(); renderDetail();
  return on('data', w => { if (w === 'playlists' || w === 'all') { renderList(); renderDetail(); } });
}
