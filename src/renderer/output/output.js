// Ventana de salida.
//   role=output  -> proyección principal (con reproductor de video)
//   role=stage   -> monitor de escenario / retorno (acordes, comentarios, siguiente, reloj, mensajes)
//   role=stream  -> salida para transmisión (OBS): tercio inferior sobre croma
//   role=export  -> ventana oculta para "Guardar presentación como imágenes"
import { createStage, fmtClock } from 'app://ui/shared/render.js';

const role = new URLSearchParams(location.search).get('role') || 'output';
const api = window.altarycs;
let snap = null;
let handle = () => {};

if (role === 'output' || role === 'export') {
  const stage = createStage(document.getElementById('out'), {
    player: role === 'output',
    onPlayer: p => { if (p.ended) api.send('player:ended', p.nonce); else api.send('player:progress', p); }
  });
  handle = s => { snap = s; stage.update(role === 'export' ? s : s); };
} else if (role === 'stream') {
  // Transmisión: sólo la letra, con el tema de transmisión, sobre color croma (sin videos ni logo)
  const stage = createStage(document.getElementById('out'), { lite: true });
  let streamTheme = null;
  api.call('store.all').then(d => { streamTheme = d.themes.find(t => t.id === d.settings.stream?.themeId) || null; if (snap) handle(snap); });
  handle = s => {
    snap = s;
    const bg = s.settings?.stream?.background || '#00b140';
    stage.update({ ...s, theme: streamTheme || s.theme, background: { id: 'stream', type: 'color', css: bg }, logo: false, player: { status: 'stopped' }, settings: { ...s.settings, footer: {} } });
  };
  api.on('store', name => { if (name === 'themes' || name === 'all') api.call('store.all').then(d => { streamTheme = d.themes.find(t => t.id === d.settings.stream?.themeId) || null; if (snap) handle(snap); }); });
} else {
  document.getElementById('out').remove();
  const root = document.getElementById('stage');
  root.hidden = false;
  const $ = id => document.getElementById(id);
  let mini = null, lastAttention = 0;
  const timerText = t => {
    if (!t || t.mode === 'stopped' && t.remaining === t.duration && !t.label) return '';
    const sec = t.mode === 'running' ? (t.endAt - Date.now()) / 1000 : t.remaining;
    return (t.label ? t.label + '  ' : '') + (sec < 0 ? '-' : '') + fmtClock(Math.abs(sec));
  };
  const tick = () => {
    const st = snap?.settings?.stage || {};
    $('st-clock').textContent = st.showClock === false ? '' : new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
    if (snap) {
      const t = snap.timer; const txt = timerText(t);
      $('st-timer').textContent = txt;
      $('st-timer').classList.toggle('over', t.mode === 'running' && Date.now() > t.endAt);
    }
  };
  setInterval(tick, 500); tick();
  const esc = t => String(t ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  // Muestra acordes en línea como superíndices: "li[D]bertad" -> li<sup>D</sup>bertad
  const withChords = (t, show) => esc(t).replace(/\[([A-G][^\]\s]{0,8})\]/g, show ? '<sup class="ch">$1</sup>' : '');
  const slideHTML = (sl, st) => {
    if (!sl) return '—';
    const raw = st.showChords && sl.stageText ? sl.stageText : sl.text;
    let html = (sl.title ? `<b>${esc(sl.title)}</b>\n` : '') + withChords(raw, st.showChords);
    if (sl.sub) html += `\n<span class="tr">${esc(sl.sub)}</span>`;
    if (st.showNotes && sl.notes) html += `\n<span class="note">✎ ${esc(sl.notes)}</span>`;
    return html;
  };
  handle = s => {
    snap = s;
    const st = s.settings?.stage || {};
    root.classList.toggle('upper', !!st.uppercase);
    root.classList.toggle('light', !!st.light);
    root.style.setProperty('--scale', st.scale || 1);
    const info = s.item?.kind === 'song' && st.showSongInfo !== false ? [s.item.key && `Tono ${s.item.key}`, s.item.bpm && `${s.item.bpm} BPM`].filter(Boolean).join(' · ') : '';
    $('st-title').textContent = s.item ? s.item.title + (info ? '   ' + info : '') : 'Sin contenido en vivo';
    $('st-pos').textContent = s.item ? `· ${s.current?.label || ''}${st.showCounter !== false ? ` (${s.index + 1}/${s.total})` : ''}` : '';
    $('st-cur').innerHTML = s.player?.status !== 'stopped' && s.player?.title ? `▶ ${esc(s.player.title)}` : s.blackout ? '■ PANTALLA NEGRA' : s.logo ? '✝ LOGO' : slideHTML(s.current, st);
    $('st-next').innerHTML = s.next ? (s.next.label ? `<span class="lb">[${esc(s.next.label)}]</span>\n` : '') + slideHTML(s.next, { ...st, showNotes: false }) : '—';
    root.querySelector('.nxt').style.display = st.showNext === false ? 'none' : '';
    $('st-msg').textContent = s.stageMessage || '';
    const notes = s.item?.songNotes && st.showNotes ? s.item.songNotes : '';
    $('st-songnote').textContent = notes ? '✎ ' + notes : '';
    let al = root.querySelector('.st-alert');
    if (s.alert?.text) { if (!al) { al = document.createElement('div'); al.className = 'st-alert'; root.appendChild(al); } al.textContent = s.alert.text; } else al?.remove();
    // "Llamar la atención": parpadeo de 4 segundos
    if (s.attention && s.attention !== lastAttention) {
      lastAttention = s.attention;
      if (Date.now() - s.attention < 5000) { root.classList.remove('attn'); void root.offsetWidth; root.classList.add('attn'); setTimeout(() => root.classList.remove('attn'), 4000); }
    }
    const m = $('st-mini');
    m.classList.toggle('on', !!s.settings?.stageShowBackground);
    if (s.settings?.stageShowBackground) { if (!mini) mini = createStage(m, { lite: true }); mini.update(s); }
    tick();
  };
}
api.on('live', s => handle(s));
if (role !== 'export') api.call('live.state').then(s => { if (!snap) handle(s); });
