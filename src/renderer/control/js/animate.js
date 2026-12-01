// "Animar fondo": convierte una imagen (por ejemplo, una generada con IA) en un video corto
// en bucle, gratis y sin internet. Todo se dibuja en un <canvas> y se graba con MediaRecorder.
// Cada efecto es periódico respecto a la duración T, así el último cuadro empalma con el primero
// y el video se repite sin saltos.
import { S, call, h, icon, btn, toast, modal, reloadData } from './core.js';
import { mediaURL } from 'app://ui/shared/render.js';

const TAU = Math.PI * 2;

// Pseudoaleatorio con semilla (las partículas son las mismas en la vista previa y en el video)
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export const EFFECTS = {
  motion: { label: 'Zoom y paneo lento (cinematográfico)', on: true, amount: 50,
    styles: [['breathe', 'Respiración: acercar y alejar'], ['pan', 'Paneo suave de lado a lado'], ['drift', 'Deriva en diagonal']] },
  particles: { label: 'Partículas / polvo brillante', on: true, amount: 45 },
  rays: { label: 'Rayos de luz', on: false, amount: 45 },
  bokeh: { label: 'Bokeh (círculos de luz)', on: false, amount: 40 },
  color: { label: 'Cambio de color lento', on: false, amount: 35 },
  darken: { label: 'Oscurecer para que la letra se lea mejor', on: false, amount: 25 }
};

// Dibuja el cuadro del instante t (segundos) de un bucle de T segundos
export function makeRenderer(img, opts) {
  const R = rng(opts.seed || 7);
  const parts = Array.from({ length: 140 }, () => ({ x: R(), y: R(), r: 0.6 + R() * 2.2, k: 1 + Math.floor(R() * 2), tw: 1 + Math.floor(R() * 3), ph: R() * TAU, sway: R() * 0.02 }));
  const bokeh = Array.from({ length: 22 }, () => ({ x: R(), y: R(), r: 0.03 + R() * 0.07, k: R() < 0.5 ? 1 : -1, ph: R() * TAU, hue: [45, 30, 200, 280, 330][Math.floor(R() * 5)] }));
  const rays = Array.from({ length: 7 }, (_, i) => ({ a: -0.9 + i * 0.3 + R() * 0.1, w: 0.05 + R() * 0.07, ph: R() * TAU }));

  return function draw(g, W, H, t, T) {
    const e = opts.effects;
    const p = t / T;                       // 0..1 a lo largo del bucle
    const amt = k => (e[k]?.on ? e[k].amount / 100 : 0);
    g.save();
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    // --- Imagen con zoom/paneo (cubre todo el cuadro) ---
    const m = amt('motion');
    let scale = 1, dx = 0, dy = 0;
    if (m) {
      const st = e.motion.style || 'breathe';
      if (st === 'breathe') scale = 1.04 + 0.08 * m * (0.5 - 0.5 * Math.cos(TAU * p));
      if (st === 'pan') { scale = 1.06 + 0.06 * m; dx = Math.sin(TAU * p) * 0.03 * m; }
      if (st === 'drift') { scale = 1.06 + 0.07 * m; dx = Math.sin(TAU * p) * 0.025 * m; dy = Math.sin(TAU * p + Math.PI / 2) * 0.02 * m; }
    }
    const ir = img.width / img.height, cr = W / H;
    let dw = W, dh = H;
    if (ir > cr) dw = H * ir; else dh = W / ir; // "cover"
    dw *= scale; dh *= scale;
    const c = amt('color');
    if (c) g.filter = `hue-rotate(${(Math.sin(TAU * p) * 40 * c).toFixed(2)}deg) saturate(${(1 + 0.15 * c * Math.sin(TAU * p * 2)).toFixed(3)})`;
    g.drawImage(img, (W - dw) / 2 + dx * W, (H - dh) / 2 + dy * H, dw, dh);
    g.filter = 'none';
    // --- Rayos de luz (desde arriba, se mecen suavemente) ---
    const ry = amt('rays');
    if (ry) {
      g.globalCompositeOperation = 'screen';
      const ox = W * 0.5, oy = -H * 0.15;
      for (const r of rays) {
        const ang = Math.PI / 2 + r.a + Math.sin(TAU * p + r.ph) * 0.06;
        const len = H * 1.6, half = r.w;
        const grd = g.createLinearGradient(ox, oy, ox + Math.cos(ang) * len, oy + Math.sin(ang) * len);
        const a = 0.18 * ry * (0.7 + 0.3 * Math.sin(TAU * p * 2 + r.ph));
        grd.addColorStop(0, `rgba(255,240,200,${a})`); grd.addColorStop(1, 'rgba(255,240,200,0)');
        g.fillStyle = grd; g.beginPath(); g.moveTo(ox, oy);
        g.lineTo(ox + Math.cos(ang - half) * len, oy + Math.sin(ang - half) * len);
        g.lineTo(ox + Math.cos(ang + half) * len, oy + Math.sin(ang + half) * len);
        g.closePath(); g.fill();
      }
      g.globalCompositeOperation = 'source-over';
    }
    // --- Bokeh: círculos suaves que flotan de lado (vuelven exactamente al inicio) ---
    const bk = amt('bokeh');
    if (bk) {
      g.globalCompositeOperation = 'screen';
      for (const b of bokeh) {
        const R0 = b.r * H; const span = W + 2 * R0;
        const x = ((b.x * span + b.k * p * span) % span + span) % span - R0;
        const y = b.y * H + Math.sin(TAU * p + b.ph) * H * 0.03;
        const a = 0.22 * bk * (0.6 + 0.4 * Math.sin(TAU * p + b.ph));
        const grd = g.createRadialGradient(x, y, 0, x, y, R0);
        grd.addColorStop(0, `hsla(${b.hue},90%,75%,${a})`); grd.addColorStop(0.7, `hsla(${b.hue},90%,70%,${a * 0.6})`); grd.addColorStop(1, `hsla(${b.hue},90%,70%,0)`);
        g.fillStyle = grd; g.beginPath(); g.arc(x, y, R0, 0, TAU); g.fill();
      }
      g.globalCompositeOperation = 'source-over';
    }
    // --- Partículas: suben y brillan; cada una da un número entero de vueltas por bucle ---
    const pa = amt('particles');
    if (pa) {
      const n = Math.round(40 + 100 * pa);
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < n; i++) {
        const q = parts[i];
        const y = ((q.y - q.k * p) % 1 + 1) % 1;
        const x = q.x + Math.sin(TAU * (p * q.k) + q.ph) * q.sway;
        const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(TAU * p * q.tw + q.ph));
        const r = q.r * (H / 1080) * 2.2;
        const grd = g.createRadialGradient(x * W, y * H, 0, x * W, y * H, r * 3);
        grd.addColorStop(0, `rgba(255,245,215,${0.9 * tw})`); grd.addColorStop(1, 'rgba(255,230,170,0)');
        g.fillStyle = grd; g.beginPath(); g.arc(x * W, y * H, r * 3, 0, TAU); g.fill();
      }
      g.globalCompositeOperation = 'source-over';
    }
    // --- Oscurecer (legibilidad) + viñeta ---
    const dk = amt('darken');
    if (dk) {
      g.fillStyle = `rgba(0,0,0,${0.55 * dk})`; g.fillRect(0, 0, W, H);
      const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.75);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, `rgba(0,0,0,${0.5 * dk})`);
      g.fillStyle = v; g.fillRect(0, 0, W, H);
    }
    g.restore();
  };
}

function pickMime() {
  for (const m of ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'])
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return null;
}

// Graba el bucle completo a un video. Devuelve { blob, ext }.
export async function recordLoop(img, opts, { W, H, T, fps = 30, onProgress } = {}) {
  const mime = pickMime();
  if (!mime) throw new Error('Este equipo no puede grabar video (MediaRecorder no disponible).');
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d', { alpha: false });
  const draw = makeRenderer(img, opts);
  draw(g, W, H, 0, T);
  const stream = canvas.captureStream(fps);
  const bps = W >= 1920 ? 14e6 : 8e6; // alta tasa de bits: sin pérdida visible de calidad
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bps });
  const chunks = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise(res => { rec.onstop = res; });
  rec.start(1000);
  const t0 = performance.now();
  await new Promise(resolve => {
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      if (t >= T) { draw(g, W, H, T, T); return resolve(); }
      draw(g, W, H, t, T);
      onProgress?.(t / T);
      // setTimeout además de rAF: sigue grabando aunque la ventana pierda el foco
      setTimeout(tick, 1000 / fps / 2);
    };
    tick();
  });
  rec.stop(); await done;
  stream.getTracks().forEach(tr => tr.stop());
  return { blob: new Blob(chunks, { type: mime }), ext: mime.includes('mp4') ? 'mp4' : 'webm' };
}

function loadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => rej(new Error('No se pudo abrir la imagen')); im.src = src; });
}

// Ventana "Animar fondo". media: registro de imagen de la biblioteca.
export async function openAnimator(media, { onSaved } = {}) {
  let img;
  try { img = await loadImage(mediaURL(media)); } catch (e) { return toast(e.message, 'error'); }
  const opts = { seed: Math.floor(Math.random() * 1e6), effects: structuredClone(Object.fromEntries(Object.entries(EFFECTS).map(([k, v]) => [k, { on: v.on, amount: v.amount, style: v.styles?.[0][0] }]))) };
  const canvas = h('canvas', { width: 640, height: 360, style: { width: '100%', borderRadius: '10px', background: '#000', display: 'block' } });
  const g = canvas.getContext('2d');
  let draw = makeRenderer(img, opts);
  const dur = h('select.input', [[10, '10 segundos'], [15, '15 segundos'], [20, '20 segundos'], [30, '30 segundos']].map(([v, l]) => h('option', { value: v, selected: v === 15 }, l)));
  const res = h('select.input', [['1920x1080', 'Full HD 1920×1080 (mejor calidad)'], ['1280x720', 'HD 1280×720 (más liviano)']].map(([v, l]) => h('option', { value: v }, l)));
  const name = h('input.input', { value: (media.name || 'Fondo').slice(0, 40) + ' (animado)' });
  const prog = h('div.anim-prog', h('div'));
  let running = true, busy = false;
  const t0 = performance.now();
  const loop = () => { if (!running) return; const T = Number(dur.value); const t = ((performance.now() - t0) / 1000) % T; draw(g, 640, 360, t, T); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);

  const controls = Object.entries(EFFECTS).map(([k, def]) => {
    const st = opts.effects[k];
    return h('div.anim-fx',
      h('label.check', h('input', { type: 'checkbox', checked: st.on, onchange: e => { st.on = e.target.checked; } }), def.label),
      def.styles ? h('select.input', { style: { height: '28px' }, onchange: e => { st.style = e.target.value; } }, def.styles.map(([v, l]) => h('option', { value: v }, l))) : null,
      h('input', { type: 'range', min: 5, max: 100, value: st.amount, title: 'Intensidad', oninput: e => { st.amount = Number(e.target.value); } }));
  });

  const m = modal('Animar fondo (gratis, se hace en esta PC)', h('div.anim-grid',
    h('div', canvas, h('p.hint', 'Vista previa en tiempo real. El video final se repite en bucle sin saltos.'), prog),
    h('div',
      controls,
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '6px' } }, btn('Otra variación', { icon: 'dice', kind: 'sm', title: 'Cambia la posición de partículas y bokeh', onClick: () => { opts.seed = Math.floor(Math.random() * 1e6); draw = makeRenderer(img, opts); } })),
      h('div.grid2', { style: { marginTop: '10px' } }, h('label.field', h('span', 'Duración del bucle'), dur), h('label.field', h('span', 'Resolución'), res)),
      h('label.field', h('span', 'Nombre'), name))), {
    wide: true,
    onClose: () => { running = false; },
    actions: [{ label: 'Cancelar' }, { label: 'Crear video', kind: 'ai', icon: 'film', onClick: async () => {
      if (busy) return false; busy = true;
      const [W, H] = res.value.split('x').map(Number); const T = Number(dur.value);
      const bar = prog.firstChild; prog.classList.add('on');
      toast(`Grabando ${T} s… no cierres esta ventana`, 'info', 2500);
      try {
        const { blob, ext } = await recordLoop(img, opts, { W, H, T, onProgress: p => { bar.style.width = Math.round(p * 100) + '%'; } });
        const buf = new Uint8Array(await blob.arrayBuffer());
        const rec = await call('media.saveBuffer', buf, `${name.value || 'Fondo animado'}.${ext}`, { source: 'animated', animatedFrom: media.id, role: 'background', name: name.value || 'Fondo animado' });
        await reloadData('media');
        import('./views/media.js').then(mm => mm.ensureVideoThumbs()).then(() => reloadData('media')).catch(() => {});
        toast(`Video creado: ${rec.name} (${(buf.length / 1048576).toFixed(1)} MB)`, 'ok', 4000);
        running = false; m.close();
        onSaved?.(rec);
      } catch (e) { toast('No se pudo crear el video: ' + e.message, 'error', 6000); busy = false; return false; }
      return false;
    } }]
  });
}
