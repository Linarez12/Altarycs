// Vista "IA Asistente": crea fondos con Cloudflare Workers AI (FLUX).
// 1) Describís el fondo  2) la IA mejora la descripción  3) FLUX genera 4 propuestas
// 4) elegís una  5) recortás a 16:9 y ajustás contraste/brillo  6) se guarda en la biblioteca
// 7) se puede aplicar al instante en vivo, a una canción o al tema predeterminado.
import { S, call, h, icon, btn, toast, reloadData, api, on } from '../core.js';

const STYLES = [
  ['Adoración', 'worship atmosphere, soft heavenly light rays'], ['Montañas', 'majestic mountains at sunrise'], ['Abstracto', 'abstract flowing shapes, smooth gradients'],
  ['Partículas', 'floating glowing particles, bokeh'], ['Naturaleza', 'serene nature landscape'], ['Minimalista', 'minimalist, clean, lots of negative space'],
  ['Cruz', 'subtle silhouette of a cross on a hill, distant'], ['Cielo', 'dramatic clouds and sky, golden hour'], ['Agua', 'calm lake reflection'], ['Navidad', 'warm christmas lights bokeh, soft snow']
];

export async function render(root) {
  let status = await call('ai.status');
  const st = { styles: new Set(), results: [], selected: -1, busy: false, prompt: '' };

  const desc = h('textarea.input', { rows: 4, value: S.aiPrompt || '', placeholder: 'Ej.: Genera un fondo de adoración con montañas, cielo morado y luz dorada' });
  S.aiPrompt = '';
  const enhanced = h('textarea.input', { rows: 4, placeholder: 'Aquí aparecerá la descripción mejorada (en inglés, que es como mejor entiende FLUX). Podés editarla.' });
  const improve = h('input', { type: 'checkbox', checked: true });
  const count = h('select.input', { style: { width: '160px' } }, [1, 2, 3, 4].map(n => h('option', { value: n, selected: n === (S.settings.ai.variants || 4) }, `${n} propuesta${n > 1 ? 's' : ''}`)));
  const model = h('select.input', status.imageModels.map(m => h('option', { value: m.id, selected: m.id === S.settings.ai.imageModel }, m.name)));
  model.onchange = async () => { S.settings = await call('settings.set', { ai: { imageModel: model.value } }); };
  const chips = h('div.chips');
  const results = h('div.ai-results');
  const progress = h('div.small.muted');
  const editorBox = h('div');

  function renderChips() {
    chips.innerHTML = '';
    for (const [l, en] of STYLES) chips.appendChild(h('button.chip', { class: st.styles.has(en) ? 'on' : '', onclick: () => { st.styles.has(en) ? st.styles.delete(en) : st.styles.add(en); renderChips(); } }, l));
  }

  async function doEnhance() {
    const text = [desc.value.trim(), ...st.styles].filter(Boolean).join('. ');
    if (!text) { toast('Describí el fondo que necesitás', 'info'); return null; }
    progress.textContent = 'Mejorando la descripción con IA…';
    try { const p = await call('ai.enhance', text); enhanced.value = p; progress.textContent = 'Descripción lista.'; return p; }
    catch (e) { progress.textContent = ''; toast(e.message, 'error', 6000); return null; }
  }

  async function generate() {
    if (st.busy) return;
    if (!ready()) { toast('Primero configurá tu cuenta de Cloudflare (abajo)', 'info'); return; }
    let prompt = enhanced.value.trim();
    if (!prompt) {
      if (improve.checked) prompt = await doEnhance();
      else prompt = [desc.value.trim(), ...st.styles, 'no text, no letters, 16:9 background for song lyrics, calm center'].filter(Boolean).join(', ');
    }
    if (!prompt) return;
    st.busy = true; st.selected = -1; st.prompt = prompt; editorBox.innerHTML = '';
    const n = Number(count.value);
    st.results = new Array(n).fill(null);
    renderResults();
    progress.textContent = `Generando ${n} propuesta(s) con ${model.selectedOptions[0].textContent.split('—')[0].trim()}… (0/${n})`;
    const off = api.on('ai:progress', p => { progress.textContent = `Generando… (${p.done}/${p.total})`; });
    try {
      st.results = await call('ai.generate', prompt, { count: n, model: model.value });
      const fails = st.results.filter(r => !r.ok);
      progress.textContent = fails.length ? `${st.results.length - fails.length} listas, ${fails.length} fallaron: ${fails[0].error}` : 'Listo. Elegí tu favorita.';
    } catch (e) { st.results = []; progress.textContent = ''; toast(e.message, 'error', 7000); }
    finally { off(); st.busy = false; renderResults(); }
  }

  function renderResults() {
    results.innerHTML = '';
    st.results.forEach((r, i) => {
      results.appendChild(h('div.ai-result', { class: st.selected === i ? 'sel' : '', onclick: () => { if (r?.ok) { st.selected = i; renderResults(); openEditor(r.dataURL); } } },
        !r ? h('div.spinner') : r.ok ? h('img', { src: r.dataURL }) : h('div.small', { style: { padding: '10px', textAlign: 'center' } }, '⚠ ' + r.error)));
    });
  }

  // ---------- Editor: recorte 16:9 + ajustes ----------
  function openEditor(dataURL) {
    editorBox.innerHTML = '';
    const img = new Image();
    img.onload = () => {
      const canvas = h('canvas'); const box = h('div.crop-box', canvas); const rect = h('div.crop-rect'); box.appendChild(rect);
      const W = 640, H = Math.round(W * img.height / img.width);
      canvas.width = W; canvas.height = H;
      const adj = { brightness: 100, contrast: 100, saturate: 100, blur: 0, darken: 20 };
      // rectángulo de recorte inicial: el 16:9 más grande centrado
      let cw = W, ch = W * 9 / 16; if (ch > H) { ch = H; cw = H * 16 / 9; }
      const crop = { x: (W - cw) / 2, y: (H - ch) / 2, w: cw, h: ch };
      const filter = () => `brightness(${adj.brightness}%) contrast(${adj.contrast}%) saturate(${adj.saturate}%) blur(${adj.blur * W / 1920}px)`;
      const draw = () => {
        const g = canvas.getContext('2d'); g.filter = filter(); g.drawImage(img, 0, 0, W, H); g.filter = 'none';
        g.fillStyle = `rgba(0,0,0,${adj.darken / 100})`; g.fillRect(0, 0, W, H);
        g.fillStyle = '#fff'; g.font = `700 ${Math.round(crop.h / 9)}px Segoe UI`; g.textAlign = 'center'; g.shadowColor = '#000'; g.shadowBlur = 8;
        g.fillText('Hay libertad', crop.x + crop.w / 2, crop.y + crop.h / 2); g.shadowBlur = 0;
        const sx = box.clientWidth / W || 1;
        Object.assign(rect.style, { left: crop.x * sx + 'px', top: crop.y * sx + 'px', width: crop.w * sx + 'px', height: crop.h * sx + 'px' });
      };
      // arrastrar / redimensionar (proporción fija 16:9)
      rect.onmousedown = e => {
        const sx = box.clientWidth / W; const start = { x: e.clientX, y: e.clientY, ...crop };
        const r = rect.getBoundingClientRect(); const resizing = e.clientX > r.right - 14 && e.clientY > r.bottom - 14;
        const move = ev => {
          const dx = (ev.clientX - start.x) / sx, dy = (ev.clientY - start.y) / sx;
          if (resizing) { let w = Math.max(80, Math.min(start.w + dx, W - start.x)); let hh = w * 9 / 16; if (start.y + hh > H) { hh = H - start.y; w = hh * 16 / 9; } crop.w = w; crop.h = hh; }
          else { crop.x = Math.max(0, Math.min(start.x + dx, W - crop.w)); crop.y = Math.max(0, Math.min(start.y + dy, H - crop.h)); }
          draw();
        };
        const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); };
        addEventListener('mousemove', move); addEventListener('mouseup', up);
      };
      const slider = (k, label, min, max) => h('label.field', h('span', label), h('input', { type: 'range', min, max, value: adj[k], oninput: e => { adj[k] = Number(e.target.value); draw(); } }));
      const name = h('input.input', { value: (desc.value.trim() || 'Fondo IA').slice(0, 40) });

      const exportImage = () => {
        const out = document.createElement('canvas'); out.width = 1920; out.height = 1080;
        const g = out.getContext('2d'); const k = img.width / W;
        g.filter = `brightness(${adj.brightness}%) contrast(${adj.contrast}%) saturate(${adj.saturate}%) blur(${adj.blur}px)`;
        g.drawImage(img, crop.x * k, crop.y * k, crop.w * k, crop.h * k, 0, 0, 1920, 1080);
        g.filter = 'none'; g.fillStyle = `rgba(0,0,0,${adj.darken / 100})`; g.fillRect(0, 0, 1920, 1080);
        return out.toDataURL('image/jpeg', 0.95);
      };
      const save = async () => {
        const rec = await call('media.saveDataURL', exportImage(), name.value || 'Fondo IA', { source: 'ai', prompt: st.prompt });
        await reloadData('media'); toast('Fondo guardado en la biblioteca', 'ok'); return rec;
      };
      editorBox.append(h('div.card', { style: { marginTop: '12px' } },
        h('h3', icon('crop', 17), 'Recortar a 16:9 y ajustar'),
        h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 280px', gap: '14px' } },
          h('div', box, h('p.hint', 'Arrastrá el recuadro para elegir el encuadre; la esquina inferior derecha cambia el tamaño. El texto de ejemplo muestra la legibilidad.')),
          h('div',
            slider('brightness', 'Brillo', 40, 150), slider('contrast', 'Contraste', 50, 160), slider('saturate', 'Saturación', 0, 200),
            slider('darken', 'Oscurecer (mejora la lectura)', 0, 70), slider('blur', 'Desenfoque', 0, 20),
            h('label.field', h('span', 'Nombre'), name),
            h('div.col',
              btn('Guardar en la biblioteca', { icon: 'save', kind: 'primary', onClick: save }),
              btn('Guardar y aplicar en vivo', { icon: 'send', kind: 'go', onClick: async () => { const r = await save(); call('live.cmd', { action: 'background', id: r.id }); } }),
              btn('Guardar y animar (video en bucle)', { icon: 'film', kind: 'ai', onClick: async () => { const r = await save(); const a = await import('../animate.js'); a.openAnimator(r, { onSaved: v => call('live.cmd', { action: 'background', id: v.id }) }); } }),
              S.live?.item?.kind === 'song' ? btn('Guardar como fondo de la canción en vivo', { icon: 'music', onClick: async () => { const r = await save(); const s = S.data.songs.find(x => x.id === S.live.item.id); if (s) { await call('songs.save', { ...s, bgId: r.id }); toast('Asignado a ' + s.title, 'ok'); } } }) : null,
              btn('Usar en el tema predeterminado', { icon: 'palette', onClick: async () => { const r = await save(); const t = S.data.themes.find(x => x.id === S.settings.defaultThemeId); if (t) { await call('themes.save', { ...t, bgId: r.id }); reloadData('themes'); toast('Tema actualizado', 'ok'); } } }))))));
      requestAnimationFrame(draw);
      new ResizeObserver(draw).observe(box);
    };
    img.src = dataURL;
  }

  // ---------- Configuración rápida de Cloudflare ----------
  const ready = () => S.settings.ai.provider === 'worker' ? !!(S.settings.ai.workerUrl && status.hasWorkerKey) : !!(S.settings.ai.accountId && status.hasToken);
  function setupCard() {
    if (ready()) return h('div.row', { style: { marginTop: '10px' } }, h('span.pill.ok', icon('check', 13), S.settings.ai.provider === 'worker' ? 'Conectado a tu Worker' : `Cloudflare conectado (token ${status.masked})`), h('div.grow'), btn('Cambiar', { kind: 'sm', onClick: () => window.__go('settings', { settingsSection: 'ai' }) }));
    const acc = h('input.input', { placeholder: 'Account ID (32 caracteres)', value: S.settings.ai.accountId || '' });
    const tok = h('input.input', { type: 'password', placeholder: 'API Token de Workers AI' });
    return h('div.card', { style: { marginTop: '12px', borderColor: 'var(--warn)' } },
      h('h3', icon('settings', 17), 'Conectar Cloudflare Workers AI (gratis)'),
      h('ol.small', { style: { margin: '0 0 10px', paddingLeft: '18px', lineHeight: 1.7 } },
        h('li', 'Entrá a dash.cloudflare.com → AI → Workers AI → "Use REST API".'),
        h('li', 'Copiá tu Account ID y creá un API Token con permiso "Workers AI".'),
        h('li', 'Pegalos aquí. El token se guarda cifrado en esta PC (nunca en el código).')),
      h('div.grid2', acc, tok),
      h('div.row', { style: { marginTop: '10px' } }, btn('Guardar y probar', { icon: 'check', kind: 'primary', onClick: async () => {
        S.settings = await call('settings.set', { ai: { accountId: acc.value.trim(), provider: 'cloudflare' } });
        if (tok.value.trim()) status = { ...status, ...(await call('ai.setToken', tok.value.trim())) };
        try { const r = await call('ai.test'); toast(r.message, 'ok', 5000); } catch (e) { toast(e.message, 'error', 7000); }
        rerenderSetup();
      } }), btn('Abrir Cloudflare', { icon: 'globe', onClick: () => call('shell.open', 'https://dash.cloudflare.com/?to=/:account/ai/workers-ai') })),
      h('p.hint', 'Plan gratuito: 10,000 neuronas por día (≈ 60–150 fondos diarios según el modelo).'));
  }
  const setupBox = h('div');
  const rerenderSetup = () => { setupBox.innerHTML = ''; setupBox.appendChild(setupCard()); };

  const gallery = h('div.bg-grid', { style: { gridTemplateColumns: 'repeat(2,1fr)' } });
  function renderGallery() {
    gallery.innerHTML = '';
    const items = S.data.media.filter(m => m.source === 'ai').slice(-12).reverse();
    if (!items.length) gallery.appendChild(h('div.empty', { style: { gridColumn: '1/-1' } }, 'Tus fondos creados con IA aparecerán aquí.'));
    for (const m of items) gallery.appendChild(h('div.bg-tile', { title: (m.prompt || m.name) + '\n\nClic: aplicar en vivo', style: { backgroundImage: `url("media://thumb/${encodeURIComponent(m.thumb || '')}")` }, onclick: () => call('live.cmd', { action: 'background', id: m.id }) }, h('div.name', m.name)));
  }

  root.appendChild(h('div.page', { style: { gridTemplateColumns: '1fr 330px' } },
    h('section.panel', h('div.panel-head', h('h2', icon('sparkles', 17), 'Asistente de fondos con IA'), h('div.grow'), h('span.small.muted', 'Cloudflare Workers AI · FLUX')),
      h('div.panel-body',
        h('div.card.ai-hero',
          h('label.field', h('span', '1. Describí el fondo que necesitás'), desc),
          h('div.field', h('span', 'Estilo (opcional, podés elegir varios)'), chips),
          h('div.row.wrap', h('label.check', improve, 'Mejorar la descripción automáticamente con IA'), h('div.grow'), count, model),
          h('label.field', { style: { marginTop: '8px' } }, h('span', '2. Descripción mejorada (editable)'), enhanced),
          h('div.row', btn('Mejorar descripción', { icon: 'wand', onClick: doEnhance }), btn('Generar fondos', { icon: 'sparkles', kind: 'ai', onClick: generate }), progress)),
        setupBox,
        h('div', { style: { marginTop: '14px' } }, h('div.small.muted', { style: { marginBottom: '6px' } }, '3. Elegí tu favorita'), results),
        editorBox)),
    h('section.panel', h('div.panel-head', h('h2', icon('image', 16), 'Creados con IA')), h('div.panel-body', gallery,
      h('div.card', { style: { marginTop: '12px', padding: '12px' } }, h('h3', 'Consejos'),
        h('ul.small.muted', { style: { paddingLeft: '18px', margin: 0, lineHeight: 1.6 } },
          h('li', 'Pedí "sin texto" y "centro limpio": el programa ya lo agrega por vos.'),
          h('li', 'Usá "Oscurecer" 20–35% para que la letra blanca se lea perfecto.'),
          h('li', 'FLUX.2 klein genera directo en 16:9; FLUX.1 schnell sale cuadrado y lo recortás.'),
          h('li', 'Si se acaba la cuota diaria gratis, se reinicia a las 6:00 p.m. (hora de Guatemala).')))))));
  renderChips(); rerenderSetup(); renderGallery();
  if (desc.value) desc.focus();
  return on('data', w => { if (w === 'media' || w === 'all') renderGallery(); });
}
