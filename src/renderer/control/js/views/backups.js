// Vista "Respaldos": copia de seguridad con un clic antes de cada reunión, restaurar y exportar a USB.
import { call, h, icon, btn, toast, confirmDialog, fmtDate, reloadData } from '../core.js';

export async function render(root) {
  const listEl = h('div.list');
  const withMedia = h('input', { type: 'checkbox' });
  async function refresh() {
    const list = await call('backup.list');
    listEl.innerHTML = '';
    if (!list.length) listEl.appendChild(h('div.empty', 'Aún no hay respaldos.'));
    for (const b of list) listEl.appendChild(h('div.li', icon('database', 15),
      h('div.t', h('b', b.name), h('small', `${fmtDate(b.date)} · ${(b.size / 1048576).toFixed(1)} MB`)),
      btn('Restaurar', { kind: 'sm', onClick: async () => { if (await confirmDialog('¿Restaurar este respaldo?', 'Se reemplazarán canciones, listas, temas y configuración actuales. Antes se guardará un respaldo automático del estado actual.')) { await call('backup.restore', b.name); await reloadData('all'); toast('Respaldo restaurado', 'ok'); refresh(); } } }),
      h('button.icon-btn', { title: 'Eliminar', onclick: async () => { if (await confirmDialog('¿Eliminar este respaldo?')) { await call('backup.remove', b.name); refresh(); } } }, icon('trash', 15))));
  }
  root.appendChild(h('div.settings-wrap',
    h('div.card', h('h3', icon('database', 18), 'Respaldo rápido'),
      h('p.muted', 'Hacé un respaldo antes de cada reunión: si se va la luz o se cierra el programa no perdés nada. Además, Proyecta guarda cada cambio al instante y hace un respaldo automático diario.'),
      h('label.check', withMedia, 'Incluir fondos, videos y logos (el archivo será más grande)'),
      h('div.row.wrap', { style: { marginTop: '10px' } },
        btn('Respaldar ahora', { icon: 'save', kind: 'primary', onClick: async () => { const n = await call('backup.create', { includeMedia: withMedia.checked, label: 'manual' }); toast('Respaldo creado: ' + n, 'ok'); refresh(); } }),
        btn('Guardar respaldo en USB / otra carpeta…', { icon: 'download', onClick: async () => { const f = await call('backup.export', { includeMedia: withMedia.checked }); if (f) toast('Guardado en ' + f, 'ok'); } }),
        btn('Restaurar desde archivo…', { icon: 'upload', onClick: async () => { if (await call('backup.restore')) { await reloadData('all'); toast('Respaldo restaurado', 'ok'); refresh(); } } }),
        btn('Abrir carpeta', { icon: 'folder', onClick: () => call('backup.openFolder') }))),
    h('div.card', h('h3', icon('history', 18), 'Respaldos guardados'), listEl)));
  refresh();
}
