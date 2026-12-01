// Vista "Reportes": canciones más proyectadas (por período, día de la semana y grupo),
// canciones programadas en las listas de la agenda y cuántas veces sirvió cada miembro.
import { S, call, h, icon, btn, toast } from '../core.js';
import { loadTeam, agenda } from './team.js';

const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function render(root) {
  const history = await call('reports.history');
  const T = await loadTeam();
  const from0 = new Date(); from0.setMonth(from0.getMonth() - 3);
  const st = { tab: 'played', from: iso(from0), to: iso(new Date()), days: new Set([0, 1, 2, 3, 4, 5, 6]), group: '' };
  const body = h('div.panel-body');
  const tabs = h('div.tabs');
  let current = { head: [], rows: [] };

  function renderTabs() {
    tabs.innerHTML = '';
    for (const [id, l] of [['played', 'Canciones más proyectadas'], ['scheduled', 'Canciones programadas'], ['members', 'Escala de miembros']])
      tabs.appendChild(h('button.tab', { class: st.tab === id ? 'active' : '', onclick: () => { st.tab = id; renderTabs(); renderBody(); } }, l));
  }

  function table(head, rows, barCol) {
    current = { head, rows };
    if (!rows.length) return h('div.empty', 'Sin datos en este período.');
    const max = Math.max(...rows.map(r => Number(r[barCol]) || 0), 1);
    return h('table.report', h('thead', h('tr', head.map(x => h('th', x)))),
      h('tbody', rows.map(r => h('tr', r.map((c, i) => h('td', i === barCol ? h('div.bar-cell', h('div.bar', { style: { width: (100 * c / max) + '%' } }), h('b', c)) : c))))));
  }

  function renderBody() {
    body.innerHTML = '';
    const groups = [...new Set(S.data.songs.map(s => s.group).filter(Boolean))].sort();
    const filters = h('div.row.wrap', { style: { marginBottom: '12px' } },
      h('label.row', h('span.small.muted', 'Desde'), h('input.input', { type: 'date', value: st.from, style: { width: '150px' }, onchange: e => { st.from = e.target.value; renderBody(); } })),
      h('label.row', h('span.small.muted', 'Hasta'), h('input.input', { type: 'date', value: st.to, style: { width: '150px' }, onchange: e => { st.to = e.target.value; renderBody(); } })),
      st.tab === 'played' ? h('div.chips', DAYS.map((d, i) => h('button.chip', { class: st.days.has(i) ? 'on' : '', title: 'Filtrar por día de la semana', onclick: () => { st.days.has(i) ? st.days.delete(i) : st.days.add(i); renderBody(); } }, d))) : null,
      st.tab !== 'members' ? h('select.input', { style: { width: '180px' }, onchange: e => { st.group = e.target.value; renderBody(); } }, h('option', { value: '' }, 'Todos los grupos'), groups.map(g => h('option', { value: g, selected: st.group === g }, g))) : null,
      h('div.grow'),
      btn('Exportar CSV', { icon: 'download', kind: 'sm', onClick: exportCsv }));
    body.appendChild(filters);
    const fromT = new Date(st.from + 'T00:00:00').getTime(), toT = new Date(st.to + 'T23:59:59').getTime();
    const songOf = id => S.data.songs.find(s => s.id === id);

    if (st.tab === 'played') {
      const counts = new Map();
      for (const x of history) {
        if (x.at < fromT || x.at > toT || !st.days.has(new Date(x.at).getDay())) continue;
        const s = songOf(x.songId);
        if (st.group && s?.group !== st.group) continue;
        const c = counts.get(x.songId) || { title: s?.title || x.title, group: s?.group || '', n: 0, last: 0, dates: new Set() };
        c.n++; c.last = Math.max(c.last, x.at); c.dates.add(new Date(x.at).toDateString());
        counts.set(x.songId, c);
      }
      const rows = [...counts.values()].sort((a, b) => b.n - a.n).map((c, i) => [i + 1, c.title, c.group || '—', c.n, c.dates.size, new Date(c.last).toLocaleDateString('es')]);
      body.append(h('p.small.muted', `${rows.length} canciones distintas • ${rows.reduce((a, r) => a + r[3], 0)} proyecciones en el período`),
        table(['#', 'Canción', 'Grupo', 'Veces proyectada', 'Días distintos', 'Última vez'], rows, 3));
    } else if (st.tab === 'scheduled') {
      const occ = agenda(T, st.from, st.to).filter(o => o.playlistId);
      const counts = new Map();
      for (const o of occ) {
        const pl = S.data.playlists.find(p => p.id === o.playlistId);
        for (const it of pl?.items || []) if (it.type === 'song') {
          const s = songOf(it.refId); if (!s || (st.group && s.group !== st.group)) continue;
          const c = counts.get(s.id) || { title: s.title, group: s.group || '', n: 0, last: '' };
          c.n++; c.last = o.date > c.last ? o.date : c.last; counts.set(s.id, c);
        }
      }
      const rows = [...counts.values()].sort((a, b) => b.n - a.n).map((c, i) => [i + 1, c.title, c.group || '—', c.n, c.last]);
      body.append(h('p.small.muted', `${occ.length} fechas de la agenda con lista del servicio en el período`), table(['#', 'Canción', 'Grupo', 'Veces programada', 'Última fecha'], rows, 3));
    } else {
      const occ = agenda(T, st.from, st.to);
      const counts = new Map();
      for (const o of occ) for (const a of o.assignments || []) {
        const m = T.members.find(x => x.id === a.memberId); if (!m) continue;
        const c = counts.get(m.id) || { name: m.name, n: 0, roles: new Map() };
        c.n++; c.roles.set(a.role, (c.roles.get(a.role) || 0) + 1); counts.set(m.id, c);
      }
      const rows = [...counts.values()].sort((a, b) => b.n - a.n).map((c, i) => [i + 1, c.name, c.n, [...c.roles].map(([r, n]) => `${r} (${n})`).join(', ')]);
      body.append(h('p.small.muted', `${occ.length} fechas en el período`), table(['#', 'Miembro', 'Veces escalado', 'Funciones'], rows, 2));
    }
  }

  function exportCsv() {
    if (!current.rows.length) return toast('No hay datos para exportar', 'info');
    const esc = v => `"${String(v).replace(/"/g, '""')}"`;
    const csv = '﻿' + [current.head, ...current.rows].map(r => r.map(esc).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `reporte-${st.tab}-${st.from}-a-${st.to}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  root.appendChild(h('div.page', h('section.panel', h('div.panel-head', h('h2', icon('chart', 17), 'Reportes')), tabs, body)));
  renderTabs(); renderBody();
}
