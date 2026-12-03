// Vista "Fondos y medios": PNG, JPG, JPEG, WEBP, GIF y MP4; logos de la iglesia/ministerios;
// y galerías web integradas para descargar fondos sin salir del programa.
import { S, call, h, icon, btn, toast, prompt, reloadData, confirmDialog, on, api } from '../core.js';
import { bgStyle, addToPlaylist, sendLive } from './home.js';
import { mediaURL } from 'app://ui/shared/render.js';

// Genera la miniatura de un video (cuando el sistema operativo no la provee)
export async function ensureVideoThumbs() {
  for (const m of S.data.media.filter(m => m.type === 'video' && !m.thumb)) {
    try {
      const v = document.createElement('video');
      v.muted = true; v.preload = 'metadata'; v.crossOrigin = 'anonymous'; v.src = mediaURL(m);
      await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = rej; setTimeout(rej, 8000); });
      v.currentTime = Math.min(1, (v.duration || 2) / 3);
      await new Promise(res => { v.onseeked = res; setTimeout(res, 3000); });
      const c = document.createElement('canvas'); c.width = 640; c.height = 360;
      c.getContext('2d').drawImage(v, 0, 0, 640, 360);
      await call('media.saveThumb', m.id, c.toDataURL('image/jpeg', 0.86));
      v.removeAttribute('src'); v.load();
    } catch {}
  }
}

export async function render(root) {
  let tab = S.mediaTab || 'bg', filter = 'all', q = '';
  const body = h('div.panel-body');
  const tabs = h('div.tabs');

  function renderTabs() {
    tabs.innerHTML = '';
    for (const [id, l] of [['bg', 'Fondos'], ['audio', 'Audios y videos'], ['logos', 'Logos'], ['web', 'Galerías web']]) tabs.appendChild(h('button.tab', { class: tab === id ? 'active' : '', onclick: () => { tab = id; renderTabs(); renderBody(); } }, l));
  }

  function tile(m) {
    const isLogo = S.settings.logoId === m.id;
    return h('div.bg-tile', { style: bgStyle(m), title: m.name, ondblclick: () => sendLive({ kind: 'media', id: m.id }) },
      m.type === 'video' ? h('span.badge', '▶ video') : m.type === 'color' ? h('span.badge', 'color') : null,
      isLogo ? h('div.check-mark', { title: 'Logo activo' }, icon('star', 12)) : null,
      h('div.name', m.name + (m.source === 'ai' ? ' · IA' : m.source === 'web' ? ' · web' : m.source === 'holyrics' ? ' · Holyrics' : '')),
      h('div.tile-acts',
        h('button', { title: 'Aplicar como fondo en vivo', onclick: e => { e.stopPropagation(); call('live.cmd', { action: 'background', id: m.id }); } }, icon('send', 14)),
        h('button', { title: m.type === 'video' ? 'Reproducir con sonido a pantalla completa' : 'Proyectar a pantalla completa (sin texto)', onclick: e => { e.stopPropagation(); sendLive({ kind: 'media', id: m.id }); } }, icon(m.type === 'video' ? 'play' : 'fullscreen', 14)),
        m.type === 'image' ? h('button', { title: 'Animar fondo (crear video en bucle)', onclick: e => { e.stopPropagation(); import('../animate.js').then(a => a.openAnimator(m)); } }, icon('film', 14)) : null,
        h('button', { title: 'Agregar a la lista', onclick: e => { e.stopPropagation(); addToPlaylist({ type: 'media', refId: m.id }); } }, icon('plus', 14)),
        m.builtin ? null : h('button', { title: 'Renombrar', onclick: async e => { e.stopPropagation(); const n = await prompt('Renombrar', 'Nombre', m.name); if (n) { await call('media.update', { id: m.id, name: n }); reloadData('media'); } } }, icon('edit', 14)),
        m.builtin ? null : h('button', { title: 'Eliminar', onclick: async e => { e.stopPropagation(); if (await confirmDialog(`¿Eliminar "${m.name}"?`)) { await call('media.delete', m.id); reloadData('media'); } } }, icon('trash', 14))));
  }

  function dropZone(role) {
    const z = h('div.drop-zone', icon('upload', 22), h('div', 'Arrastrá aquí imágenes (PNG, JPG, WEBP, GIF) o videos MP4, o ', h('a', { href: '#', onclick: async e => { e.preventDefault(); const r = await call('media.import', role); if (r.length) { toast(`${r.length} archivo(s) agregados`, 'ok'); reloadData('media'); } } }, 'elegí archivos')));
    z.addEventListener('dragover', e => { e.preventDefault(); z.classList.add('over'); });
    z.addEventListener('dragleave', () => z.classList.remove('over'));
    z.addEventListener('drop', async e => {
      e.preventDefault(); e.stopPropagation(); z.classList.remove('over');
      document.querySelector('.drop-overlay')?.remove();
      const paths = [...e.dataTransfer.files].map(f => api.pathForFile(f)).filter(Boolean);
      const r = await call('media.importPaths', paths, role);
      if (r.length) { toast(`${r.length} archivo(s) agregados`, 'ok'); reloadData('media'); }
    });
    return z;
  }

  function renderBody() {
    body.innerHTML = '';
    if (tab === 'bg') {
      const items = S.data.media.filter(m => m.role !== 'logo' && m.type !== 'audio' && (filter === 'all' || m.type === filter || (filter === 'ai' && m.source === 'ai') || (filter === 'animated' && m.source === 'animated')) && (!q || m.name.toLowerCase().includes(q))).slice().reverse();
      body.append(
        h('div.row.wrap', { style: { marginBottom: '10px' } },
          h('div.chips', [['all', 'Todos'], ['image', 'Imágenes'], ['video', 'Videos'], ['color', 'Colores y degradados'], ['ai', 'Creados con IA'], ['animated', 'Animados']].map(([f, l]) => h('button.chip', { class: filter === f ? 'on' : '', onclick: () => { filter = f; renderBody(); } }, l))),
          h('div.grow'), h('input.input#media-search', { placeholder: 'Buscar fondo…', style: { width: '220px' }, value: q, oninput: e => { const pos = e.target.selectionStart; q = e.target.value.toLowerCase(); renderBody(); const n = document.getElementById('media-search'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch {} } } }),
          btn('Nuevo color', { icon: 'palette', kind: 'sm', onClick: newColor }),
          btn('Crear con IA', { icon: 'sparkles', kind: 'ai sm', onClick: () => window.__go('ai') })),
        dropZone('background'),
        h('div.bg-grid.big', { style: { marginTop: '12px' } }, items.map(tile)),
        h('p.hint', 'Doble clic = proyectar a pantalla completa. Pasá el mouse sobre un fondo para más acciones. Los videos se reproducen en bucle y sin sonido (cambialo en Configuración).'));
    } else if (tab === 'audio') {
      const list = S.data.media.filter(m => m.type === 'audio' || m.type === 'video').slice().reverse();
      const p = S.live?.player || {};
      body.append(
        h('p.hint', 'Reproducí pistas, música de fondo, ofrendas o videos con sonido sin arrastrar ventanas. El audio suena en esta PC; el video se ve a pantalla completa en la proyección. Formatos: MP3, WAV, OGG, M4A, MP4, WEBM.'),
        dropZone('audio'),
        h('div.list', { style: { marginTop: '12px' } }, list.length ? list.map(m => h('div.li', { class: p.mediaId === m.id ? 'on-air' : '', ondblclick: () => call('live.cmd', { action: 'player', op: 'play', id: m.id }) },
          icon(m.type === 'audio' ? 'music' : 'film', 16), h('div.t', h('b', m.name), h('small', (m.type === 'audio' ? 'Audio' : 'Video') + (m.source === 'holyrics' ? ' · Holyrics' : ''))),
          btn(p.mediaId === m.id && p.status === 'playing' ? 'Pausa' : 'Reproducir', { icon: p.mediaId === m.id && p.status === 'playing' ? 'pause' : 'play', kind: 'sm primary', onClick: () => call('live.cmd', p.mediaId === m.id ? { action: 'player', op: 'toggle' } : { action: 'player', op: 'play', id: m.id }) }),
          h('button.icon-btn', { title: 'Agregar a la lista del servicio', onclick: () => addToPlaylist({ type: 'media', refId: m.id }) }, icon('plus', 15)),
          h('button.icon-btn', { title: 'Eliminar', onclick: async () => { if (await confirmDialog(`¿Eliminar "${m.name}"?`)) { await call('media.delete', m.id); reloadData('media'); } } }, icon('trash', 15)))) : h('div.empty', 'Sin audios ni videos todavía.')));
    } else if (tab === 'logos') {
      const logos = S.data.media.filter(m => m.role === 'logo');
      body.append(
        h('p.hint', 'Subí los logos de tu iglesia, evento o ministerios. El logo activo aparece con el botón "Logo" (tecla L) con transición suave.'),
        dropZone('logo'),
        h('div.bg-grid.big', { style: { marginTop: '12px' } }, logos.map(m => h('div', { style: { position: 'relative' } }, tile(m),
          h('div.row', { style: { marginTop: '6px' } }, S.settings.logoId === m.id ? h('span.pill.ok', '★ Logo activo') : btn('Usar como logo', { kind: 'sm', onClick: async () => { S.settings = await call('settings.set', { logoId: m.id }); renderBody(); toast('Logo activo actualizado', 'ok'); } }))))),
        logos.length ? null : h('div.empty', 'Sin logos todavía. Mientras tanto se muestra una cruz.'));
    } else {
      const query = h('input.input', { placeholder: 'Qué buscás: adoración, montañas, cruz, partículas…', value: 'worship background' });
      body.append(
        h('div.card', h('h3', icon('globe', 17), 'Buscar fondos gratis en internet'),
          h('p.hint', 'Se abre el navegador integrado. Para agregar: clic derecho sobre la imagen o video → "Agregar a mis fondos de Altarycs", o usá el botón de descarga del sitio (se agrega solo). Revisá la licencia de cada sitio.'),
          h('div.row', query),
          h('div.row.wrap', { style: { marginTop: '10px' } }, S.settings.backgroundSources.filter(s => s.enabled).map(s => btn(s.name, { icon: 'globe', onClick: () => call('web.open', s.url.replace('{q}', encodeURIComponent(query.value.trim() || 'background')), 'backgrounds') })))),
        h('div.card', { style: { marginTop: '12px' } }, h('h3', icon('link', 17), 'Agregar desde un enlace directo'),
          (() => { const u = h('input.input', { placeholder: 'https://…/imagen.jpg o video.mp4' }); return h('div.row', u, btn('Descargar', { icon: 'download', kind: 'primary', onClick: async () => { try { await call('web.downloadMedia', u.value.trim()); toast('Agregado', 'ok'); reloadData('media'); } catch (e) { toast(e.message, 'error'); } } })); })()),
        h('p.hint', 'Podés editar la lista de sitios en Configuración → Fuentes web.'));
    }
  }

  async function newColor() {
    const c1 = h('input', { type: 'color', value: '#1d1446' }); const c2 = h('input', { type: 'color', value: '#e0767b' });
    const name = await prompt('Nuevo fondo de color', 'Nombre', 'Degradado ' + (S.data.media.filter(m => m.type === 'color').length + 1));
    if (!name) return;
    const { modal } = await import('../core.js');
    const kind = h('select.input', h('option', { value: 'linear' }, 'Degradado vertical'), h('option', { value: 'radial' }, 'Degradado radial'), h('option', { value: 'solid' }, 'Color sólido'));
    modal('Colores', h('div', h('div.row', c1, c2, kind)), { actions: [{ label: 'Crear', kind: 'primary', onClick: async () => {
      const css = kind.value === 'solid' ? c1.value : kind.value === 'radial' ? `radial-gradient(circle at 50% 40%, ${c2.value} 0%, ${c1.value} 100%)` : `linear-gradient(180deg, ${c1.value} 0%, ${c2.value} 100%)`;
      await call('media.update', { type: 'color', name, css, role: 'background', source: 'local' }); reloadData('media');
    } }] });
  }

  root.appendChild(h('div.page', h('section.panel', h('div.panel-head', h('h2', icon('image', 17), 'Fondos y medios')), tabs, body)));
  renderTabs(); renderBody();
  ensureVideoThumbs().then(() => reloadData('media'));
  const offs = [on('data', w => { if (w === 'media' || w === 'all') renderBody(); }), on('live', () => { if (tab === 'audio') renderBody(); })];
  return () => offs.forEach(f => f());
}
