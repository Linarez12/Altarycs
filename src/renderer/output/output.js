// Ventana de salida. role=output -> proyección principal ; role=stage -> monitor de escenario.
import { createStage, fmtClock } from 'app://ui/shared/render.js';

const role = new URLSearchParams(location.search).get('role') || 'output';
const api = window.proyecta;
let snap = null;
let handle = () => {};

if (role === 'output') {
  const stage = createStage(document.getElementById('out'));
  handle = s => { snap = s; stage.update(s); };
} else {
  document.getElementById('out').remove();
  const root = document.getElementById('stage');
  root.hidden = false;
  const $ = id => document.getElementById(id);
  let mini = null;
  const timerText = t => {
    if (!t || t.mode === 'stopped' && t.remaining === t.duration && !t.label) return '';
    const sec = t.mode === 'running' ? (t.endAt - Date.now()) / 1000 : t.remaining;
    return (t.label ? t.label + '  ' : '') + (sec < 0 ? '-' : '') + fmtClock(Math.abs(sec));
  };
  const tick = () => {
    const d = new Date();
    $('st-clock').textContent = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
    if (snap) {
      const t = snap.timer; const txt = timerText(t);
      $('st-timer').textContent = txt;
      $('st-timer').classList.toggle('over', t.mode === 'running' && Date.now() > t.endAt);
    }
  };
  setInterval(tick, 500); tick();
  handle = s => {
    snap = s;
    $('st-title').textContent = s.item ? s.item.title : 'Sin contenido en vivo';
    $('st-pos').textContent = s.item ? `· ${s.current?.label || ''} (${s.index + 1}/${s.total})` : '';
    $('st-cur').textContent = s.blackout ? '■ PANTALLA NEGRA' : s.logo ? '✝ LOGO' : (s.current?.title ? s.current.title + '\n' : '') + (s.current?.text || '');
    $('st-next').textContent = s.next ? (s.next.label ? `[${s.next.label}]\n` : '') + s.next.text : '—';
    $('st-msg').textContent = s.stageMessage || '';
    let al = root.querySelector('.st-alert');
    if (s.alert?.text) { if (!al) { al = document.createElement('div'); al.className = 'st-alert'; root.appendChild(al); } al.textContent = s.alert.text; } else al?.remove();
    // Fondo en miniatura sólo si el usuario lo activó (ahorra GPU)
    const m = $('st-mini');
    m.classList.toggle('on', !!s.settings?.stageShowBackground);
    if (s.settings?.stageShowBackground) { if (!mini) mini = createStage(m, { lite: true }); mini.update(s); }
    tick();
  };
}
api.on('live', s => handle(s));
api.call('live.state').then(s => { if (!snap) handle(s); });
