// Motor de dibujo compartido: lo usan la ventana de Proyección y las mini-vistas del control.
// En modo "lite" (mini-vistas) los videos se reemplazan por su miniatura para no
// decodificar el mismo video varias veces (gran ahorro de CPU/GPU en PCs modestas).

export const mediaURL = m => (m?.file ? `media://file/${encodeURIComponent(m.file)}` : '');
export const thumbURL = m => (m?.thumb ? `media://thumb/${encodeURIComponent(m.thumb)}` : (m?.type === 'image' ? mediaURL(m) : ''));

const DESIGN_W = 1920;

function el(tag, cls, parent) { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; }

export function createStage(root, { lite = false, interactive = false, player = false, onPlayer } = {}) {
  root.classList.add('pj-stage');
  const bgA = el('div', 'pj-bg', root);
  const bgB = el('div', 'pj-bg', root);
  const overlay = el('div', 'pj-overlay', root);
  const textA = el('div', 'pj-text', root);
  const textB = el('div', 'pj-text', root);
  const playerEl = el('div', 'pj-player', root);   // video del reproductor (pantalla completa, con sonido)
  const footer = el('div', 'pj-footer', root);
  const footL = el('span', null, footer), footR = el('span', null, footer);
  const countEl = el('div', 'pj-count', root);     // cuenta regresiva a pantalla completa
  const clockEl = el('div', 'pj-clock', root);
  const logo = el('div', 'pj-logo', root);
  const black = el('div', 'pj-black', root);
  const alertEl = el('div', 'pj-alert', root);
  const timerEl = el('div', 'pj-timer', root);
  let bgFront = bgA, bgKey = null, textFront = textA, lastTextKey = null, lastSnap = null, timerInt = null, playerKey = null;

  const scale = () => (root.clientWidth || DESIGN_W) / DESIGN_W;

  function setBackground(m, settings) {
    const key = m ? `${m.id}|${m.file || m.css}|${lite}` : 'none';
    if (key === bgKey) return;
    bgKey = key;
    const back = bgFront === bgA ? bgB : bgA;
    back.innerHTML = '';
    back.style.background = '#000';
    if (m?.type === 'color') back.style.background = m.css;
    else if (m?.type === 'image') { const img = el('img', null, back); img.decoding = 'async'; img.src = lite ? thumbURL(m) : mediaURL(m); img.draggable = false; }
    else if (m?.type === 'video') {
      if (lite) { if (m.thumb) { const img = el('img', null, back); img.src = thumbURL(m); } back.appendChild(Object.assign(document.createElement('span'), { className: 'pj-video-badge', textContent: '▶ video' })); }
      else {
        const v = el('video', null, back);
        v.src = mediaURL(m); v.loop = true; v.autoplay = true; v.playsInline = true; v.preload = 'auto';
        v.muted = settings?.videoMuted !== false; v.volume = settings?.videoVolume ?? 0.6;
        v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
      }
    }
    const old = bgFront;
    back.style.opacity = '1'; back.style.zIndex = '2'; old.style.zIndex = '1';
    back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: lite ? 0 : 500, easing: 'ease' }).finished.then(() => {
      if (bgFront !== old) { old.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); }); old.innerHTML = ''; old.style.opacity = '0'; }
    }).catch(() => {});
    bgFront = back;
  }

  function styleText(t, theme, layout) {
    const s = scale();
    const th = theme || {};
    t.style.fontFamily = `"${th.font || 'Segoe UI'}", "Segoe UI", Arial, sans-serif`;
    t.style.fontWeight = th.weight || 700;
    t.style.color = th.color || '#fff';
    t.style.textAlign = th.align || 'center';
    t.style.lineHeight = th.lineHeight || 1.15;
    t.style.textTransform = th.uppercase ? 'uppercase' : 'none';
    const m = (th.margin ?? 6) / 100;
    t.style.padding = `${(root.clientHeight || 1080) * m}px ${(root.clientWidth || 1920) * m}px`;
    t.style.justifyContent = { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[th.valign || 'middle'];
    const shadow = [];
    if (th.shadow) shadow.push(`0 ${2 * s}px ${(th.shadowBlur ?? 10) * s}px ${th.shadowColor || '#000'}`);
    t.style.textShadow = shadow.join(',') || 'none';
    t.style.webkitTextStroke = th.outline ? `${(th.outlineWidth ?? 2) * s}px ${th.outlineColor || '#000'}` : '0';
    t.style.paintOrder = 'stroke fill';
    t.classList.toggle('band', !!th.band);
    t.dataset.layout = layout || '';
  }

  function fit(t, base) {
    // Auto-ajuste: reduce el tamaño hasta que el texto quepa (búsqueda binaria, máx. 9 pasos)
    const box = t.querySelector('.pj-fit') || t;
    let lo = 10, hi = base, best = lo;
    const fits = size => { box.style.fontSize = size + 'px'; return t.scrollHeight <= t.clientHeight + 1 && t.scrollWidth <= t.clientWidth + 1; };
    if (fits(hi)) return;
    for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (fits(mid)) { best = mid; lo = mid; } else hi = mid; }
    box.style.fontSize = best + 'px';
  }

  function fillText(t, snap) {
    const cur = snap.current;
    const theme = snap.theme || {};
    t.innerHTML = '';
    if (!cur) return;
    const s = scale();
    const base = (theme.size || 72) * s;
    styleText(t, theme, cur.layout);
    const wrap = el('div', 'pj-fit', t);
    wrap.style.fontSize = base + 'px';
    if (cur.layout === 'announcement') {
      if (cur.title) { const h = el('div', 'pj-ann-title', wrap); h.textContent = cur.title; }
      if (cur.text) { const b = el('div', 'pj-ann-body', wrap); b.textContent = cur.text; }
    } else {
      const main = el('div', 'pj-main', wrap); main.textContent = cur.text || '';
      if (cur.sub) { const sub = el('div', 'pj-sub', wrap); sub.textContent = cur.sub; }
      if (cur.ref && snap.settings?.showReference !== false) { const r = el('div', 'pj-ref', wrap); r.textContent = cur.ref; }
    }
    if (theme.autoFit !== false) fit(t, base);
  }

  function setText(snap) {
    const cur = snap.current;
    const hidden = !cur || snap.clearText || snap.blackout || !String(cur.text || cur.title || '').trim();
    const key = hidden ? 'hidden' : JSON.stringify([cur.text, cur.sub, cur.ref, cur.title, snap.theme, root.clientWidth, snap.settings?.showReference]);
    if (key === lastTextKey) return;
    lastTextKey = key;
    const back = textFront === textA ? textB : textA;
    if (hidden) back.innerHTML = ''; else fillText(back, snap);
    const ms = lite || snap.settings?.transition === 'cut' ? 0 : (snap.settings?.transitionMs ?? 400);
    back.style.zIndex = '6'; textFront.style.zIndex = '5';
    if (ms) {
      back.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, fill: 'forwards', easing: 'ease' });
      textFront.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, fill: 'forwards', easing: 'ease' });
    } else { back.getAnimations().forEach(a => a.cancel()); textFront.getAnimations().forEach(a => a.cancel()); back.style.opacity = '1'; textFront.style.opacity = '0'; }
    textFront = back;
  }

  function fmt(sec) { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; }

  function timerText(t) {
    if (!t) return '';
    if (t.mode === 'running') return fmt((t.endAt - Date.now()) / 1000);
    return fmt(t.remaining);
  }

  function updateTimer() {
    const t = lastSnap?.timer;
    const full = t && t.fullscreen && t.mode !== 'stopped';
    const show = t && t.showOnOutput && t.mode !== 'stopped' && !lite && !full;
    timerEl.style.display = show ? 'block' : 'none';
    if (show) timerEl.textContent = (t.label ? t.label + ' ' : '') + timerText(t);
    countEl.classList.toggle('on', !!full);
    if (full) { countEl.innerHTML = ''; if (t.label) el('div', 'lbl', countEl).textContent = t.label; el('div', 'num', countEl).textContent = timerText(t); }
    const clk = lastSnap?.clockOnOutput && !lite;
    clockEl.style.display = clk ? 'block' : 'none';
    if (clk) clockEl.textContent = new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  }

  // Pie: título y artista en la primera diapositiva, contador "2/5"
  function updateFooter(snap) {
    const f = snap.settings?.footer || {};
    const it = snap.item;
    const visible = it && snap.current && !snap.clearText && !snap.blackout && !snap.logo;
    let left = '';
    if (visible && f.titleOnFirst && snap.index === 0 && it.kind === 'song') {
      left = it.title + (f.showAuthor && (it.subtitle || it.author) ? ' — ' + (it.subtitle || it.author) : '') + (f.showCopyright && it.copyright ? '  © ' + it.copyright : '');
    }
    footL.textContent = left;
    footR.textContent = visible && f.counter && snap.total > 1 ? `${snap.index + 1}/${snap.total}` : '';
    footer.style.fontSize = 26 * scale() + 'px';
  }

  // Reproductor de video a pantalla completa (sólo en la ventana de proyección)
  function updatePlayer(snap) {
    const p = snap.player || {};
    const m = snap.playerMedia;
    const isVideo = p.kind === 'video' && m && p.status !== 'stopped';
    playerEl.classList.toggle('on', !!isVideo);
    // Con letra o versículos al aire, el video sigue sonando pero pasa a ser el fondo (el texto va encima)
    const textOn = !!(snap.current && String(snap.current.text || snap.current.title || '').trim() && snap.item?.kind !== 'media');
    playerEl.classList.toggle('as-bg', !!isVideo && textOn);
    if (!isVideo) { if (playerKey) { playerEl.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); }); playerEl.innerHTML = ''; playerKey = null; } return; }
    if (lite || !player) { // miniatura en las vistas previas
      const k = 'thumb' + m.id;
      if (playerKey !== k) { playerEl.innerHTML = ''; if (m.thumb) el('img', null, playerEl).src = thumbURL(m); el('span', 'pj-video-badge', playerEl).textContent = '▶ ' + (p.status === 'paused' ? 'en pausa' : 'reproduciendo'); playerKey = k; }
      return;
    }
    let v = playerEl.querySelector('video');
    const key = m.id + ':' + p.nonce;
    if (!v || playerKey.split(':')[0] !== m.id) {
      playerEl.innerHTML = ''; v = el('video', null, playerEl); v.src = mediaURL(m); v.playsInline = true; v.preload = 'auto';
      let last = 0;
      v.ontimeupdate = () => { if (Date.now() - last > 400) { last = Date.now(); onPlayer?.({ position: v.currentTime, duration: v.duration || 0, status: v.paused ? 'paused' : 'playing', mediaId: m.id }); } };
      v.onended = () => onPlayer?.({ ended: true, nonce: lastSnap?.player?.nonce });
    }
    if (playerKey !== key) { if (p.seek != null) { try { v.currentTime = p.seek; } catch {} } playerKey = key; }
    v.volume = p.volume ?? 1; v.muted = false;
    if (p.status === 'playing' && v.paused) v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    if (p.status === 'paused' && !v.paused) v.pause();
  }

  function update(snap) {
    lastSnap = snap;
    const theme = snap.theme || {};
    setBackground(snap.blackout ? null : snap.background, snap.settings);
    overlay.style.opacity = snap.current && !snap.clearText ? (theme.overlay ?? 0) : 0;
    setText(snap);
    // Logo
    const showLogo = snap.logo && !snap.blackout;
    logo.classList.toggle('on', !!showLogo);
    if (showLogo) {
      const m = snap.logoMedia;
      const key = m?.id || 'default';
      if (logo.dataset.key !== key) {
        logo.dataset.key = key; logo.innerHTML = '';
        if (m && m.type === 'image') { const img = el('img', null, logo); img.src = lite ? thumbURL(m) : mediaURL(m); }
        else if (m && m.type === 'video' && !lite) { const v = el('video', null, logo); v.src = mediaURL(m); v.loop = v.autoplay = v.muted = true; v.play().catch(() => {}); }
        else { const d = el('div', 'pj-logo-default', logo); d.textContent = '✝'; }
      }
    }
    black.classList.toggle('on', !!snap.blackout);
    // Alerta
    const a = snap.alert;
    const showAlert = a && a.text && a.target !== 'stage';
    alertEl.classList.toggle('on', !!showAlert);
    alertEl.classList.toggle('ticker', !!(showAlert && a.style === 'ticker'));
    if (showAlert && alertEl.dataset.text !== a.text + a.style) {
      alertEl.dataset.text = a.text + a.style;
      alertEl.innerHTML = '';
      const span = el('span', null, alertEl); span.textContent = a.text;
      alertEl.style.fontSize = 44 * scale() + 'px';
    }
    clearInterval(timerInt);
    if (!lite && ((snap.timer?.mode === 'running' && (snap.timer.showOnOutput || snap.timer.fullscreen)) || snap.clockOnOutput)) timerInt = setInterval(updateTimer, 250);
    timerEl.style.fontSize = 54 * scale() + 'px';
    countEl.style.fontSize = 180 * scale() + 'px';
    clockEl.style.fontSize = 40 * scale() + 'px';
    updateTimer();
    updateFooter(snap);
    updatePlayer(snap);
  }

  // Re-ajustar al cambiar el tamaño de la ventana
  let rz;
  new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => { if (lastSnap) { lastTextKey = null; update(lastSnap); } }, 120); }).observe(root);

  return { update, root };
}

export function fmtClock(sec) { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); }
