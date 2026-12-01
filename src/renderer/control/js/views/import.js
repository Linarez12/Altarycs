// Vista "Importar / Migrar": asistente de 4 pasos para traer el respaldo de Holyrics
// con reporte previo (nada se importa en silencio).
import { S, call, h, icon, btn, toast, reloadData, api } from '../core.js';

export async function render(root) {
  const st = { step: 1, paths: [], summary: null, report: null, mode: 'skip', importMedia: true, importVideos: true, importPlaylists: true, importBibles: true, hb: null, busy: false, progress: '' };
  const stepsEl = h('div.steps');
  const main = h('div.panel-body');

  const STEPS = ['Seleccionar archivo', 'Analizar respaldo', 'Importar datos', 'Reporte de migración'];
  function renderSteps() {
    stepsEl.innerHTML = '';
    STEPS.forEach((l, i) => stepsEl.appendChild(h('div.step', { class: i + 1 < st.step ? 'done' : i + 1 === st.step ? 'cur' : '' }, h('span.n', i + 1 < st.step ? '✓' : i + 1), l)));
  }

  async function pick(kind) {
    const p = await call('holyrics.pick', kind);
    if (!p.length) return;
    st.paths = p; st.step = 2; renderAll(); analyze();
  }

  async function analyze() {
    st.busy = true; renderAll();
    try { st.summary = await call('holyrics.analyze', st.paths); st.hb = new Set((st.summary.holyricsBibles || []).filter(b => b.lang === 'es').map(b => b.key)); }
    catch (e) { toast('Error al analizar: ' + e.message, 'error'); st.step = 1; }
    st.busy = false; renderAll();
  }

  async function commit() {
    st.busy = true; st.step = 3; renderAll();
    try {
      const off = api.on('import:progress', p => { st.progress = p.label ? `${p.label} (${p.done} de ${p.total})…` : `Copiando medios ${p.done} de ${p.total}…`; const el = document.getElementById('imp-prog'); if (el) el.textContent = st.progress; });
      try { st.report = await call('holyrics.commit', { mode: st.mode, importMedia: st.importMedia, importVideos: st.importVideos, importPlaylists: st.importPlaylists, importBibles: st.importBibles, holyricsBibles: [...(st.hb || [])] }); } finally { off(); }
      st.step = 4; await reloadData('all');
    } catch (e) { toast('Error al importar: ' + e.message, 'error'); st.step = 2; }
    st.busy = false; renderAll();
  }

  const row = (label, value, ic) => h('div.stat-row', h('span', ic ? icon(ic, 15) : null, ' ', label), h('b', value));

  // append nativo convierte null en texto "null": filtramos los vacíos
  const add = (...kids) => main.append(...kids.filter(k => k != null && k !== false));
  function renderMain() {
    main.innerHTML = '';
    if (st.step === 1) {
      add(
        h('h3', 'Traé tu biblioteca de Holyrics'),
        h('p.muted', 'Elegí el respaldo completo de Holyrics (.hbac), un .zip, una carpeta extraída o archivos exportados ("Holyrics File JSON", .mufl, .hpls, .txt, OpenLyrics .xml). Altarycs reconoce cada archivo por su contenido: canciones (con secciones, orden, tono, BPM y traducciones), listas, Biblias (MyBible, Zefania, OpenSong, JSON) e imágenes, videos y audios.'),
        h('div.row.wrap', { style: { margin: '16px 0' } },
          btn('Elegir archivos de respaldo…', { icon: 'upload', kind: 'primary', onClick: () => pick('file') }),
          btn('Elegir carpeta extraída…', { icon: 'folder', onClick: () => pick('folder') })),
        h('div.card', h('h3', icon('database', 16), '¿Dónde encuentro mis datos de Holyrics?'),
          h('ul.small', { style: { lineHeight: 1.7, paddingLeft: '18px', margin: 0 } },
            h('li', 'En Holyrics: Herramientas → Copia de seguridad → Archivo → Guardar. Se crea un archivo .hbac con letras, Biblias, temas y medios.'),
            h('li', 'O en Canciones → Exportar → "Holyrics File JSON" (el formato más completo para letras).'),
            h('li', 'La carpeta de datos suele estar donde instalaste Holyrics, dentro de "files".'),
            h('li', 'Antes de importar, Altarycs te muestra un reporte con todo lo que encontró.'))));
    } else if (st.step === 2) {
      if (st.busy || !st.summary) { add(h('div.row', h('div.spinner'), h('span', 'Analizando respaldo…'))); return; }
      const s = st.summary;
      const modeSel = h('select.input', { onchange: e => st.mode = e.target.value },
        h('option', { value: 'skip' }, 'Omitir (conservar la mía)'), h('option', { value: 'rename' }, 'Importar como copia'), h('option', { value: 'replace' }, 'Reemplazar con la de Holyrics'));
      modeSel.value = st.mode;
      add(
        h('h3', 'Reporte previo de migración'),
        h('p.small.muted', (s.containers?.length ? s.containers : st.paths.map(p => p.split(/[\\/]/).pop())).join(', ')),
        h('div.grid2',
          h('div.card', row('Archivos revisados', s.files, 'folder'), row('Canciones detectadas', s.songs, 'music'), row('Ya existen en Altarycs', s.duplicates, 'copy'),
            row('Listas de reproducción', s.playlists, 'list'), row('Biblias', (s.bibles.length + (s.holyricsBibles?.length || 0)) || 0, 'book'),
            row('Imágenes', s.mediaImages, 'image'), row('Videos', s.mediaVideos, 'play'), row('Audios', s.mediaAudios, 'music')),
          h('div.card',
            h('label.field', h('span', 'Si una canción ya existe'), modeSel),
            h('label.check', h('input', { type: 'checkbox', checked: st.importMedia, onchange: e => st.importMedia = e.target.checked }), 'Importar imágenes, videos y audios'),
            s.mediaVideos ? h('label.check', h('input', { type: 'checkbox', checked: st.importVideos, onchange: e => st.importVideos = e.target.checked }), `Incluir los ${s.mediaVideos} videos (${(s.videoBytes / 1073741824).toFixed(1)} GB — necesita ese espacio libre en disco)`) : null,
            (s.bibles.length || s.holyricsBibles?.length) ? h('label.check', h('input', { type: 'checkbox', checked: st.importBibles, onchange: e => { st.importBibles = e.target.checked; renderAll(); } }), 'Importar Biblias encontradas') : null,
            h('label.check', h('input', { type: 'checkbox', checked: st.importPlaylists, onchange: e => st.importPlaylists = e.target.checked }), 'Importar listas de reproducción'),
            h('p.hint', 'Se creará un respaldo automático de Altarycs antes de modificar algo.'))),
        s.internal ? h('p.small.muted', `Se omitieron ${s.internal} archivos internos de Holyrics (cachés, copias de recuperación, el propio programa y plugins)${s.dupMedia ? ` y ${s.dupMedia} imágenes/videos duplicados` : ''}. No hacen falta en Altarycs.`) : null,
        s.holyricsBibles?.length && st.importBibles ? h('div.card', { style: { marginTop: '12px' } },
          h('h3', icon('book', 16), `Biblias de Holyrics (${s.holyricsBibles.length})`),
          h('p.small.muted', 'Elegí cuáles traer. Cada una ocupa unos 4 MB. Las que ya tengas en Altarycs con el mismo nombre no se duplican.'),
          h('div.row', { style: { gap: '6px', flexWrap: 'wrap', marginBottom: '6px' } },
            btn('Solo español', { onClick: () => { st.hb = new Set(s.holyricsBibles.filter(b => b.lang === 'es').map(b => b.key)); renderAll(); } }),
            btn('Todas', { onClick: () => { st.hb = new Set(s.holyricsBibles.map(b => b.key)); renderAll(); } }),
            btn('Ninguna', { onClick: () => { st.hb = new Set(); renderAll(); } })),
          h('div.hb-grid', s.holyricsBibles.map(b => h('label.check', h('input', { type: 'checkbox', checked: st.hb?.has(b.key), onchange: e => { e.target.checked ? st.hb.add(b.key) : st.hb.delete(b.key); renderAll(); } }),
            h('span', h('b', b.abbr || b.key), ' ', b.name, h('small.muted', ` · ${b.lang.toUpperCase()}`)))))) : null,
        !s.songs ? h('div.card', { style: { marginTop: '12px', borderColor: 'var(--accent)' } },
          h('h3', icon('help', 16), 'Ayudanos a leer el resto de tu respaldo'),
          h('p.small', 'No se encontraron canciones en este respaldo. Si tu Holyrics es de otra versión, guardá un ZIP de muestra para revisarlo.'),
          h('p.small', 'Guardá un ZIP de muestra (unos pocos MB: la base de datos, las configuraciones y una Biblia; sin videos) y envialo para agregar la compatibilidad. Mientras tanto podés exportar tus canciones desde Holyrics con "Canciones → Exportar → Holyrics File JSON", que Altarycs ya lee completo.'),
          h('div.row', btn('Guardar ZIP de muestra…', { icon: 'download', kind: 'primary', disabled: !s.canSample, onClick: async () => { const r = await call('holyrics.samples'); if (r) toast(`Muestra guardada (${r.files} archivos, ${(r.size / 1048576).toFixed(1)} MB)`, 'ok', 6000); } }))) : null,
        s.sample.length ? h('div.card', { style: { marginTop: '12px' } }, h('h3', 'Muestra'), h('div.list', s.sample.map(x => h('div.li', icon('music', 14), h('div.t', h('b', x.title), h('small', `${x.artist || '—'} · ${x.sections} secciones`)))))) : null,
        s.unknownCount || s.warnings.length ? h('div.card', { style: { marginTop: '12px', borderColor: 'var(--warn)' } },
          h('h3', icon('bell', 16), `Avisos (${s.warnings.length}) y archivos no reconocidos (${s.unknownCount})`),
          h('div.small', { style: { maxHeight: '160px', overflow: 'auto' } }, [...s.warnings, ...s.unknown.map(u => 'No reconocido: ' + u)].map(t => h('div', '• ' + t))),
          h('p.hint', 'Los archivos no reconocidos (configuraciones internas, bases de datos propias de Holyrics, etc.) no se importan, pero no se pierde nada: tu respaldo original queda intacto.')) : null,
        h('div.row', { style: { marginTop: '14px' } },
          btn('Volver', { icon: 'left', onClick: () => { st.step = 1; renderAll(); } }),
          btn('Guardar diagnóstico…', { icon: 'download', title: 'Lista de todo lo que hay dentro del respaldo (útil si algo no se reconoce)', onClick: async () => { const f = await call('holyrics.diagnostic'); if (f) toast('Diagnóstico guardado: ' + f, 'ok'); } }),
          btn(`Importar ${s.songs} canciones${st.importBibles && st.hb?.size ? `, ${st.hb.size} Biblia${st.hb.size > 1 ? 's' : ''}` : ''}${st.importMedia && s.media ? ` y ${s.media} medios` : ''}`, { icon: 'import', kind: 'primary', disabled: !s.songs && !s.media && !s.playlists && !s.bibles.length && !st.hb?.size, onClick: async () => { await call('backup.create', { label: 'antes-de-importar' }); commit(); } })));
    } else if (st.step === 3) {
      add(h('div.row', h('div.spinner'), h('span', 'Importando… no cierres el programa.'), h('span.small.muted#imp-prog', st.progress)));
    } else {
      const r = st.report;
      const errors = r.mediaFailed;
      add(
        h('div.result-ok', icon('check', 20), errors ? 'Migración completada con avisos' : 'Migración completada con éxito'),
        h('div.grid2', { style: { marginTop: '12px' } },
          h('div.card', h('h3', 'Reporte de migración'),
            row('Canciones importadas', r.songsImported, 'music'), row('Canciones omitidas (ya existían)', r.songsSkipped, 'copy'), row('Canciones reemplazadas', r.songsReplaced, 'edit'),
            row('Listas del servicio', r.playlistsImported, 'list'), row('Biblias', r.biblesImported, 'book'), row('Fondos, videos y audios', r.mediaImported, 'image'),
            r.missingInPlaylists ? row('Elementos de listas sin canción', r.missingInPlaylists, 'x') : null),
          h('div.card', h('h3', 'Resultado'),
            h('div.col', h('span.pill.ok', '✓ Datos listos para usar'), errors ? h('span.pill.warn', `${errors} medio(s) no se pudieron copiar`) : h('span.pill.ok', '✓ Sin errores'),
              r.unknownCount ? h('span.pill', `${r.unknownCount} archivo(s) internos no aplicables`) : null),
            r.warnings.length ? h('details', { style: { marginTop: '10px' } }, h('summary', 'Ver detalles'), h('div.small', r.warnings.map(w => h('div', '• ' + w)))) : null)),
        h('div.row', { style: { marginTop: '14px' } },
          btn('Ir a Canciones', { icon: 'music', kind: 'primary', onClick: () => window.__go('songs') }),
          btn('Importar otro respaldo', { icon: 'import', onClick: () => { Object.assign(st, { step: 1, paths: [], summary: null, report: null }); renderAll(); } })));
    }
  }
  function renderAll() { renderSteps(); renderMain(); }

  root.appendChild(h('div.page', { style: { gridTemplateColumns: '260px 1fr' } },
    h('section.panel', h('div.panel-head', h('h2', icon('import', 17), 'Importar desde Holyrics')), h('div.panel-body', stepsEl,
      h('div.hint', { style: { marginTop: '18px' } }, 'Otras importaciones:'),
      h('div.col', btn('Versión de la Biblia', { icon: 'book', kind: 'sm', onClick: () => window.__go('bible') }), btn('Fondos e imágenes', { icon: 'image', kind: 'sm', onClick: () => window.__go('media') }), btn('Letra desde la web', { icon: 'globe', kind: 'sm', onClick: () => window.__go('songs') })))),
    h('section.panel', main)));
  renderAll();
  window.__importPaths = paths => { st.paths = paths; st.step = 2; renderAll(); analyze(); }; // usado por pruebas automáticas
}
