// Barra flotante del navegador integrado: importar letras o fondos sin salir del programa.
const { ipcRenderer } = require('electron');
let mode = 'lyrics';

// Que el clic derecho SIEMPRE muestre el menú de Altarycs: muchas páginas lo bloquean o ponen
// su propio menú. Este escuchador se registra antes que los de la página (fase de captura en
// window) y corta el evento para que la página no lo vea; el menú nativo de Altarycs sí aparece.
const stopPage = e => { if (e.button === 2 || e.type === 'contextmenu') e.stopImmediatePropagation(); };
for (const type of ['contextmenu', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick'])
  window.addEventListener(type, stopPage, true);
// Algunas páginas desactivan la selección de texto (útil para copiar letras): la reactivamos
const unlockCss = () => { if (!document.head || document.getElementById('altarycs-unlock')) return; const st = document.createElement('style'); st.id = 'altarycs-unlock'; st.textContent = '*{-webkit-user-select:text !important;user-select:text !important;-webkit-user-drag:auto !important}'; document.head.appendChild(st); };
document.addEventListener('readystatechange', unlockCss);

// Avisos dentro del navegador (el control puede estar detrás de esta ventana)
ipcRenderer.on('web:toast', (_e, t) => {
  if (!document.body) return;
  const d = document.createElement('div');
  d.textContent = t.text;
  d.style.cssText = `position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:2147483647;padding:10px 16px;border-radius:10px;font:600 14px Segoe UI,Arial,sans-serif;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.35);background:${t.type === 'error' ? '#b91c1c' : t.type === 'ok' ? '#15803d' : '#1e3a8a'}`;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), t.type === 'info' ? 2500 : 4500);
});
ipcRenderer.on('web:mode', (_e, m) => { mode = m || 'lyrics'; render(); });

function findLyrics() {
  const sel = String(window.getSelection() || '').trim();
  if (sel.length > 20) return sel;
  const cands = [...document.querySelectorAll('[class*="lyric" i],[id*="lyric" i],[class*="letra" i],[id*="letra" i],.cnt-letra,pre,article,div,p')];
  let best = null, score = 0;
  for (const el of cands) {
    if (el.closest('#altarycs-bar')) continue;
    const brs = el.querySelectorAll(':scope > br, :scope > p, :scope > span > br').length;
    const hint = /lyric|letra/i.test((el.className || '') + ' ' + (el.id || '')) ? 15 : 0;
    const txt = el.innerText || '';
    if (txt.length < 40 || txt.length > 8000) continue;
    const s = brs + hint + (el.tagName === 'PRE' ? 10 : 0);
    if (s > score) { score = s; best = el; }
  }
  return best ? best.innerText.trim() : '';
}

function render() {
  if (!document.body) return;
  document.getElementById('altarycs-bar')?.remove();
  const bar = document.createElement('div');
  bar.id = 'altarycs-bar';
  bar.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;display:flex;gap:8px;font:600 14px Segoe UI,Arial,sans-serif;';
  const btn = (label, bg, fn) => { const b = document.createElement('button'); b.textContent = label; b.style.cssText = `border:0;border-radius:10px;padding:10px 14px;color:#fff;background:${bg};cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.35)`; b.onclick = fn; bar.appendChild(b); };
  btn('←', '#334155', () => history.back());
  if (mode === 'lyrics') btn('🎵 Importar esta letra a Altarycs', '#2f80ff', () => {
    const text = findLyrics();
    if (!text) { alert('No encontré la letra. Seleccioná el texto con el mouse y volvé a presionar.'); return; }
    ipcRenderer.send('web:lyrics', { title: document.title, text, url: location.href });
  });
  else { const tip = document.createElement('div'); tip.textContent = 'Clic derecho sobre cualquier imagen o video → "Agregar a mis fondos" (máxima calidad), o usá el botón Descargar del sitio.'; tip.style.cssText = 'background:#0f172a;color:#e2e8f0;padding:10px 14px;border-radius:10px;max-width:420px;box-shadow:0 6px 20px rgba(0,0,0,.35)'; bar.appendChild(tip); }
  document.body.appendChild(bar);
}
window.addEventListener('DOMContentLoaded', render);
