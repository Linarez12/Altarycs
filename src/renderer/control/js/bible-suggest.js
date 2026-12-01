// Sugerencias mientras se escribe en los buscadores de la Biblia (Inicio y vista Biblia).
// • "jua" -> Juan, 1 Juan…   • "juan 3" -> capítulos y versículos   • "juan 3:1" -> 3:1, 3:10…
// • palabras ("amor de dios") -> versículos que las contienen (primero la frase exacta)
// Teclado: ↑/↓ elegir, Enter usa la sugerencia marcada (si no hay ninguna marcada, Enter busca
// igual que siempre), Tab completa, Esc cierra.
import { S, call, h, debounce } from './core.js';

export function attachBibleSuggest(input, { onPick, onEnter, version } = {}) {
  const box = h('div.bsug', { hidden: true });
  document.body.appendChild(box);
  let items = [], active = -1, seq = 0, open = false;

  const place = () => {
    const r = input.getBoundingClientRect();
    Object.assign(box.style, { left: r.left + 'px', top: r.bottom + 4 + 'px', width: Math.max(r.width, 360) + 'px' });
  };
  const close = () => { box.hidden = true; open = false; active = -1; };
  const render = () => {
    box.innerHTML = '';
    if (!items.length) return close();
    items.forEach((it, i) => box.appendChild(h('div.bsug-item', { class: i === active ? 'on' : '',
      onmousedown: e => { e.preventDefault(); pick(it); }, onmousemove: () => { if (active !== i) { active = i; render(); } } },
      h('b', it.label), it.detail ? h('span', it.detail) : null, it.final ? null : h('i', 'Tab ↹'))));
    box.appendChild(h('div.bsug-foot', items.some(i => i.words) ? 'Resultados por palabras' : '↑↓ elegir • Enter usar • Esc cerrar'));
    place(); box.hidden = false; open = true;
  };
  const refresh = debounce(async () => {
    const q = input.value;
    const my = ++seq;
    if (!q.trim()) { items = []; return close(); }
    try {
      const res = await call('bible.suggest', version?.() || S.settings.bible.primary, q);
      if (my !== seq) return; // llegó una respuesta vieja
      items = res; active = -1; render();
    } catch { close(); }
  }, 110);

  function pick(it) {
    input.value = it.value;
    if (it.final) { close(); onPick?.(it); }
    else { input.focus(); refresh(); }
  }

  input.setAttribute('autocomplete', 'off');
  input.addEventListener('input', refresh);
  input.addEventListener('focus', () => { if (input.value.trim()) refresh(); });
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', e => {
    if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      return render();
    }
    if (open && e.key === 'Tab' && items.length) { e.preventDefault(); pick(items[Math.max(active, 0)]); return; }
    if (e.key === 'Escape' && open) { e.stopPropagation(); return close(); }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && active >= 0) { const it = items[active]; pick({ ...it, final: true }); return; }
      close(); seq++; // cancelar sugerencias pendientes
      onEnter?.(e);
    }
  });
  window.addEventListener('resize', () => { if (open) place(); });
  // Si la vista se cierra, quitar la lista
  const mo = new MutationObserver(() => { if (!input.isConnected) { box.remove(); mo.disconnect(); } });
  mo.observe(document.body, { childList: true, subtree: true });
  return { close };
}
