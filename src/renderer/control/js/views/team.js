// Vista "Equipo y agenda": miembros con funciones, cultos fijos (las fechas se calculan solas),
// eventos especiales y la escala de cada fecha con su lista del servicio.
import { S, call, h, icon, btn, toast, modal, confirmDialog, reloadData } from '../core.js';

const DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtDay = s => { const d = new Date(s + 'T12:00:00'); return `${DAYS[d.getDay()]} ${d.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })}`; };

export async function loadTeam() {
  const [members, services, events] = await Promise.all(['members', 'services', 'events'].map(n => call('collection.all', n)));
  return { members, services, events };
}

// Fechas de la agenda: cultos fijos calculados + eventos guardados
export function agenda(T, fromISO, toISO) {
  const out = [];
  const from = new Date(fromISO + 'T00:00:00'), to = new Date(toISO + 'T23:59:59');
  for (const sv of T.services.filter(x => x.active !== false)) {
    const d = new Date(from); d.setDate(d.getDate() + ((Number(sv.weekday) - d.getDay() + 7) % 7));
    for (; d <= to; d.setDate(d.getDate() + 7)) {
      const date = iso(d);
      const ev = T.events.find(e => e.serviceId === sv.id && e.date === date);
      out.push(ev ? { ...ev, service: sv } : { id: null, kind: 'service', serviceId: sv.id, service: sv, name: sv.name, date, time: sv.time, assignments: [], playlistId: null });
    }
  }
  for (const e of T.events.filter(e => !e.serviceId && e.date >= fromISO && e.date <= toISO)) out.push(e);
  return out.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
}

export async function render(root) {
  let T = await loadTeam();
  let tab = 'agenda', range = 8;
  const body = h('div.panel-body');
  const tabs = h('div.tabs');
  const roles = () => S.settings.roles || [];
  const member = id => T.members.find(m => m.id === id);
  async function refresh() { T = await loadTeam(); renderBody(); }

  function renderTabs() {
    tabs.innerHTML = '';
    for (const [id, l] of [['agenda', 'Agenda y escala'], ['members', 'Miembros'], ['services', 'Cultos fijos'], ['roles', 'Funciones']])
      tabs.appendChild(h('button.tab', { class: tab === id ? 'active' : '', onclick: () => { tab = id; renderTabs(); renderBody(); } }, l));
  }

  // ---------- Editar una fecha (culto o evento) ----------
  function editOccurrence(oc) {
    const ev = structuredClone(oc); delete ev.service;
    ev.assignments = ev.assignments || [];
    const needed = [...new Set([...(oc.service?.roles || roles()), ...ev.assignments.map(a => a.role)])];
    const box = h('div');
    const draw = () => {
      box.innerHTML = '';
      for (const role of needed) {
        const assigned = ev.assignments.filter(a => a.role === role);
        const opts = T.members.filter(m => !m.roles?.length || m.roles.includes(role));
        box.appendChild(h('div.row', { style: { marginBottom: '6px', alignItems: 'flex-start' } },
          h('b', { style: { width: '170px', paddingTop: '6px', fontSize: '13px' } }, role),
          h('div.chips', { style: { flex: 1 } },
            assigned.map(a => h('span.arr-chip', member(a.memberId)?.name || '¿?', h('button', { onclick: () => { ev.assignments = ev.assignments.filter(x => x !== a); draw(); } }, '×'))),
            h('select.input', { style: { width: '170px', height: '28px' }, onchange: e => { if (e.target.value) { ev.assignments.push({ role, memberId: e.target.value }); draw(); } } },
              h('option', { value: '' }, '+ asignar…'), opts.filter(m => !assigned.some(a => a.memberId === m.id)).map(m => h('option', { value: m.id }, m.name))))));
      }
    };
    draw();
    const name = h('input.input', { value: ev.name || '' });
    const date = h('input.input', { type: 'date', value: ev.date });
    const time = h('input.input', { type: 'time', value: ev.time || '' });
    const notes = h('textarea.input', { rows: 2, value: ev.notes || '' });
    const plSel = h('select.input', h('option', { value: '' }, '— sin lista —'), S.data.playlists.map(p => h('option', { value: p.id, selected: p.id === ev.playlistId }, `${p.name}${p.date ? ' (' + p.date + ')' : ''}`)));
    const addRole = h('select.input', { style: { width: '220px' }, onchange: e => { if (e.target.value && !needed.includes(e.target.value)) { needed.push(e.target.value); draw(); } e.target.value = ''; } },
      h('option', { value: '' }, '+ agregar función…'), roles().map(r => h('option', { value: r }, r)));
    const save = async () => {
      Object.assign(ev, { name: name.value.trim() || 'Evento', date: date.value, time: time.value, notes: notes.value, playlistId: plSel.value || null });
      if (!ev.id) delete ev.id;
      await call('collection.save', 'events', ev); await refresh(); toast('Agenda guardada', 'ok', 1400);
    };
    modal(`${ev.kind === 'event' ? 'Evento' : 'Culto'}: ${fmtDay(ev.date)}`, h('div',
      h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 150px 110px', gap: '10px' } }, h('label.field', h('span', 'Nombre'), name), h('label.field', h('span', 'Fecha'), date), h('label.field', h('span', 'Hora'), time)),
      h('div.field', h('span', 'Escala del equipo'), box, addRole),
      h('div.grid2',
        h('label.field', h('span', 'Lista del servicio'), plSel),
        h('div.field', h('span', ' '), btn('Crear lista para esta fecha', { icon: 'plus', onClick: async () => { const p = await call('playlists.save', { name: name.value || ev.name, date: date.value, items: [] }); await reloadData('playlists'); plSel.appendChild(h('option', { value: p.id, selected: true }, `${p.name} (${p.date})`)); plSel.value = p.id; } }))),
      h('label.field', h('span', 'Notas'), notes)), { wide: true, actions: [
      ev.id ? { label: 'Eliminar', icon: 'trash', onClick: async () => { if (await confirmDialog('¿Eliminar esta fecha de la agenda?')) { await call('collection.delete', 'events', ev.id); refresh(); } else return false; } } : null,
      { label: 'Usar su lista en Inicio', icon: 'list', onClick: async () => { await save(); if (plSel.value) { S.playlistId = plSel.value; window.__go('home'); } } },
      { label: 'Guardar', kind: 'primary', icon: 'save', onClick: save }].filter(Boolean) });
  }

  function renderBody() {
    body.innerHTML = '';
    if (tab === 'agenda') {
      const start = new Date(); start.setDate(start.getDate() - 7);
      const end = new Date(); end.setDate(end.getDate() + range * 7);
      const list = agenda(T, iso(start), iso(end));
      const today = iso(new Date());
      body.append(
        h('div.row.wrap', { style: { marginBottom: '10px' } },
          btn('Nuevo evento', { icon: 'plus', kind: 'primary', onClick: () => editOccurrence({ kind: 'event', name: 'Evento especial', date: today, time: '18:00', assignments: [] }) }),
          h('select.input', { style: { width: '170px' }, onchange: e => { range = Number(e.target.value); renderBody(); } }, [4, 8, 13, 26, 52].map(n => h('option', { value: n, selected: n === range }, `Próximas ${n} semanas`))),
          h('div.grow'), !T.services.length ? h('span.small.muted', 'Tip: registrá tus cultos fijos y las fechas se calculan solas.') : null),
        list.length ? h('div.list', list.map(oc => {
          const team = (oc.assignments || []).map(a => `${a.role}: ${member(a.memberId)?.name || '¿?'}`);
          const pl = S.data.playlists.find(p => p.id === oc.playlistId);
          return h('div.li', { class: oc.date === today ? 'sel' : '', style: { opacity: oc.date < today ? 0.55 : 1 }, onclick: () => editOccurrence(oc) },
            h('div', { style: { width: '54px', textAlign: 'center', flex: 'none' } }, h('div', { style: { fontSize: '20px', fontWeight: 800, lineHeight: 1 } }, oc.date.slice(8)), h('small.muted', new Date(oc.date + 'T12:00').toLocaleDateString('es', { month: 'short' }))),
            icon(oc.kind === 'event' ? 'star' : 'calendar', 15),
            h('div.t', h('b', `${oc.name}${oc.time ? ' · ' + oc.time : ''}`), h('small', team.length ? team.join(' • ') : 'Sin escala todavía')),
            pl ? h('span.pill', icon('list', 12), pl.name) : null);
        })) : h('div.empty', 'No hay fechas. Agregá un culto fijo o un evento.'));
    } else if (tab === 'members') {
      body.append(h('div.row', { style: { marginBottom: '10px' } }, btn('Nuevo miembro', { icon: 'plus', kind: 'primary', onClick: () => editMember({ name: '', roles: [] }) })),
        T.members.length ? h('div.list', T.members.slice().sort((a, b) => a.name.localeCompare(b.name, 'es')).map(m => h('div.li', { onclick: () => editMember(m) }, icon('users', 15), h('div.t', h('b', m.name), h('small', (m.roles || []).join(', ') || 'Sin funciones')), m.phone ? h('span.small.muted', m.phone) : null))) : h('div.empty', 'Registrá a los integrantes de alabanza, multimedia, ujieres, etc.'));
    } else if (tab === 'services') {
      body.append(h('div.row', { style: { marginBottom: '10px' } }, btn('Nuevo culto fijo', { icon: 'plus', kind: 'primary', onClick: () => editService({ name: 'Culto dominical', weekday: 0, time: '10:00', roles: roles().slice(0, 7), active: true }) })),
        T.services.length ? h('div.list', T.services.map(sv => h('div.li', { onclick: () => editService(sv) }, icon('calendar', 15), h('div.t', h('b', sv.name), h('small', `Cada ${DAYS[sv.weekday].toLowerCase()} ${sv.time || ''} · ${(sv.roles || []).length} funciones${sv.active === false ? ' · inactivo' : ''}`))))) : h('div.empty', 'Ej.: Culto dominical (domingo 10:00), Oración (miércoles 19:00). Las fechas aparecen solas en la agenda.'));
    } else {
      const list = h('div.chips');
      const draw = () => { list.innerHTML = ''; roles().forEach((r, i) => list.appendChild(h('span.arr-chip', r, h('button', { onclick: async () => { const rs = roles().filter((_, j) => j !== i); S.settings = await call('settings.set', { roles: rs }); draw(); } }, '×')))); };
      draw();
      const inp = h('input.input', { placeholder: 'Nueva función (ej.: Danza)', style: { width: '260px' }, onkeydown: async e => { if (e.key === 'Enter' && inp.value.trim()) { S.settings = await call('settings.set', { roles: [...roles(), inp.value.trim()] }); inp.value = ''; draw(); } } });
      body.append(h('p.hint', 'Funciones que se asignan en la escala de cada culto.'), list, h('div.row', { style: { marginTop: '10px' } }, inp, btn('Agregar', { icon: 'plus', onClick: () => inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })) })));
    }
  }

  function roleChecks(selected) {
    const set = new Set(selected || []);
    const el = h('div.chips', roles().map(r => h('button.chip', { class: set.has(r) ? 'on' : '', onclick: e => { set.has(r) ? set.delete(r) : set.add(r); e.currentTarget.classList.toggle('on'); } }, r)));
    el.value = () => [...set];
    return el;
  }
  function editMember(m) {
    const name = h('input.input', { value: m.name || '' }); const phone = h('input.input', { value: m.phone || '' }); const email = h('input.input', { value: m.email || '' });
    const rc = roleChecks(m.roles);
    modal(m.id ? 'Editar miembro' : 'Nuevo miembro', h('div', h('label.field', h('span', 'Nombre'), name), h('div.grid2', h('label.field', h('span', 'Teléfono'), phone), h('label.field', h('span', 'Correo'), email)), h('div.field', h('span', 'Funciones'), rc)), { actions: [
      m.id ? { label: 'Eliminar', icon: 'trash', onClick: async () => { if (await confirmDialog(`¿Eliminar a ${m.name}?`)) { await call('collection.delete', 'members', m.id); refresh(); } else return false; } } : null,
      { label: 'Guardar', kind: 'primary', icon: 'save', onClick: async () => { if (!name.value.trim()) return false; await call('collection.save', 'members', { ...m, name: name.value.trim(), phone: phone.value, email: email.value, roles: rc.value() }); refresh(); } }].filter(Boolean) });
  }
  function editService(sv) {
    const name = h('input.input', { value: sv.name }); const time = h('input.input', { type: 'time', value: sv.time || '' });
    const wd = h('select.input', DAYS.map((d, i) => h('option', { value: i, selected: Number(sv.weekday) === i }, d)));
    const active = h('input', { type: 'checkbox', checked: sv.active !== false });
    const rc = roleChecks(sv.roles);
    modal(sv.id ? 'Editar culto fijo' : 'Nuevo culto fijo', h('div', h('label.field', h('span', 'Nombre'), name), h('div.grid2', h('label.field', h('span', 'Día'), wd), h('label.field', h('span', 'Hora'), time)), h('div.field', h('span', 'Funciones necesarias'), rc), h('label.check', active, 'Activo')), { actions: [
      sv.id ? { label: 'Eliminar', icon: 'trash', onClick: async () => { if (await confirmDialog(`¿Eliminar el culto "${sv.name}"? Las escalas ya guardadas se conservan.`)) { await call('collection.delete', 'services', sv.id); refresh(); } else return false; } } : null,
      { label: 'Guardar', kind: 'primary', icon: 'save', onClick: async () => { await call('collection.save', 'services', { ...sv, name: name.value.trim() || 'Culto', weekday: Number(wd.value), time: time.value, roles: rc.value(), active: active.checked }); refresh(); } }].filter(Boolean) });
  }

  root.appendChild(h('div.page', h('section.panel', h('div.panel-head', h('h2', icon('users', 17), 'Equipo y agenda')), tabs, body)));
  renderTabs(); renderBody();
}
