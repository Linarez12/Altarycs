// Vista "Configuración": apariencia, pantallas, proyección, Biblia, IA, fuentes web,
// control remoto por Wi-Fi y respaldos.
import { S, call, h, icon, btn, toast } from '../core.js';
import { applyAppearance } from '../app.js';

export async function render(root) {
  const set = async patch => { S.settings = await call('settings.set', patch); return S.settings; };
  const displays = await call('displays.list');
  const ai = await call('ai.status');
  const info = await call('app.info');
  const s = S.settings;

  const select = (value, opts, onchange) => h('select.input', { onchange: e => onchange(e.target.value) }, opts.map(([v, l]) => h('option', { value: v, selected: String(value) === String(v) }, l)));
  const check = (checked, label, onchange) => h('label.check', h('input', { type: 'checkbox', checked, onchange: e => onchange(e.target.checked) }), label);
  const field = (label, control, hint) => h('label.field', h('span', label), control, hint ? h('div.hint', hint) : null);
  const card = (id, ic, title, ...body) => h('div.card', { id: 'sec-' + id }, h('h3', icon(ic, 18), title), ...body);

  // ----- Apariencia -----
  const appearance = h('div.chips', [['system', 'Automático (sistema)', 'auto'], ['dark', 'Oscuro', 'moon'], ['light', 'Claro', 'sun']].map(([v, l, ic]) =>
    h('button.chip', { class: s.appearance === v ? 'on' : '', onclick: async e => { await set({ appearance: v }); applyAppearance(); e.target.closest('.chips').querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === e.target.closest('.chip'))); } }, icon(ic, 14), ' ', l)));

  // ----- Pantallas -----
  const dispOpts = [['', 'Automático (pantalla secundaria)'], ...displays.map(d => [d.id, d.label])];
  const stageOpts = [['', 'Ventana (sin pantalla dedicada)'], ...displays.map(d => [d.id, d.label])];

  // ----- IA -----
  const tokenInput = h('input.input', { type: 'password', placeholder: ai.hasToken ? `Guardado: ${ai.masked} (dejá vacío para conservarlo)` : 'Pegá tu API Token' });
  const workerKey = h('input.input', { type: 'password', placeholder: ai.hasWorkerKey ? 'Guardada (dejá vacío para conservarla)' : 'APP_KEY de tu Worker' });
  const providerBox = h('div');
  function renderProvider() {
    providerBox.innerHTML = '';
    if (S.settings.ai.provider === 'worker') providerBox.append(
      field('URL de tu Worker', h('input.input', { value: S.settings.ai.workerUrl || '', placeholder: 'https://altarycs-ia.tu-usuario.workers.dev', onchange: e => set({ ai: { workerUrl: e.target.value.trim() } }) })),
      field('Clave de la app (APP_KEY)', workerKey, 'El token de Cloudflare queda guardado en Cloudflare, no en esta PC. Instrucciones en la carpeta /worker del proyecto.'));
    else providerBox.append(
      field('Account ID', h('input.input', { value: S.settings.ai.accountId || '', placeholder: '32 caracteres hexadecimales', onchange: e => set({ ai: { accountId: e.target.value.trim() } }) })),
      field('API Token (Workers AI)', tokenInput, 'Se guarda cifrado con el sistema operativo (DPAPI en Windows). Nunca se escribe en el código ni en los respaldos.'));
  }

  // ----- Fuentes web -----
  function sourcesEditor(key, title) {
    const box = h('div');
    const draw = () => {
      box.innerHTML = '';
      const list = S.settings[key];
      list.forEach((src, i) => box.appendChild(h('div.row', { style: { marginBottom: '6px' } },
        h('input', { type: 'checkbox', checked: src.enabled, onchange: e => { list[i].enabled = e.target.checked; set({ [key]: list }); } }),
        h('input.input', { value: src.name, style: { width: '200px' }, onchange: e => { list[i].name = e.target.value; set({ [key]: list }); } }),
        h('input.input', { value: src.url, onchange: e => { list[i].url = e.target.value; set({ [key]: list }); } }),
        h('button.icon-btn', { title: 'Quitar', onclick: () => { list.splice(i, 1); set({ [key]: list }).then(draw); } }, icon('trash', 15)))));
      box.appendChild(btn('Agregar sitio', { icon: 'plus', kind: 'sm', onClick: () => { list.push({ id: 's' + Date.now(), name: 'Nuevo sitio', url: 'https://www.ejemplo.com/buscar?q={q}', enabled: true }); set({ [key]: list }).then(draw); } }));
    };
    draw();
    return h('div', h('div.small.muted', { style: { margin: '10px 0 6px', fontWeight: 600 } }, title), box);
  }

  // ----- Remoto -----
  const remoteBox = h('div');
  async function renderRemote() {
    const r = await call('remote.status');
    remoteBox.innerHTML = '';
    remoteBox.append(
      check(S.settings.remote.enabled, 'Activar control remoto desde celular o tablet (misma red Wi-Fi)', async v => { await set({ remote: { enabled: v } }); setTimeout(renderRemote, 300); }),
      h('div.grid2',
        field('Puerto', h('input.input', { type: 'number', value: S.settings.remote.port, onchange: async e => { await set({ remote: { port: Number(e.target.value) || 7070 } }); setTimeout(renderRemote, 300); } })),
        field('PIN de acceso', h('input.input', { value: S.settings.remote.pin || '', maxlength: 6, onchange: async e => { await set({ remote: { pin: e.target.value.replace(/\D/g, '') } }); renderRemote(); } }))),
      r.running ? h('div', h('span.pill.ok', '● Activo'), h('p.small', 'Abrí en el navegador del celular:'), ...r.urls.map(u => h('div', h('code', { style: { fontSize: '15px', fontWeight: 700 } }, u))), h('p.hint', `PIN: ${r.pin || '(sin PIN)'} • Si no conecta, permití "Altarycs" en el Firewall de Windows (redes privadas).`)) : h('p.hint', 'Desactivado.'));
  }

  root.appendChild(h('div.scroll', { style: { height: '100%' } }, h('div.settings-wrap',
    h('h1.page-title', 'Configuración'),
    card('look', 'sun', 'Apariencia', appearance, h('p.hint', 'Automático sigue el modo claro/oscuro de Windows.')),
    card('screens', 'monitor', 'Pantallas',
      h('div.grid2',
        field('Proyección principal', select(s.outputDisplayId ?? '', dispOpts, v => set({ outputDisplayId: v ? Number(v) : null }))),
        field('Monitor de escenario (retorno)', select(s.stageDisplayId ?? '', stageOpts, v => set({ stageDisplayId: v ? Number(v) : null })))),
      h('div.row', btn('Identificar pantallas', { icon: 'monitor', kind: 'sm', onClick: () => call('windows.identify') }), h('span.small.muted', `${displays.length} pantalla(s) detectada(s). Cerrá y abrí la proyección para aplicar cambios.`))),
    card('proj', 'slides', 'Proyección',
      h('div.grid3',
        field('Transición', select(s.transition, [['fade', 'Desvanecer'], ['cut', 'Corte directo']], v => set({ transition: v }))),
        field('Duración', select(s.transitionMs, [[200, '0.2 s'], [400, '0.4 s'], [700, '0.7 s'], [1000, '1 s'], [1500, '1.5 s']], v => set({ transitionMs: Number(v) }))),
        field('Líneas por diapositiva', select(s.linesPerSlide, [[0, 'Estrofa completa'], [2, '2 líneas'], [3, '3 líneas'], [4, '4 líneas'], [6, '6 líneas']], v => set({ linesPerSlide: Number(v) })))),
      h('div.grid2',
        h('div', check(s.autoOpenOutput !== false, 'Abrir la ventana de proyección automáticamente al proyectar algo', v => set({ autoOpenOutput: v }))),
        h('div', check(s.videoMuted, 'Videos de fondo sin sonido', v => set({ videoMuted: v })),
          field('Volumen de videos', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: s.videoVolume, onchange: e => set({ videoVolume: Number(e.target.value) }) }))),
        h('div', check(s.stageShowBackground, 'Mostrar miniatura del fondo en el monitor de escenario', v => set({ stageShowBackground: v })),
          h('p.hint', 'Desactivado ahorra recursos en PCs con gráficos integrados.')))),
    card('ai', 'sparkles', 'Inteligencia artificial (fondos)',
      field('Proveedor', select(s.ai.provider, [['cloudflare', 'Cloudflare Workers AI (token en esta PC, cifrado)'], ['worker', 'Mi Worker de Cloudflare (token en la nube)']], async v => { await set({ ai: { provider: v } }); renderProvider(); })),
      providerBox,
      h('div.grid2',
        field('Modelo de imagen', select(s.ai.imageModel, ai.imageModels.map(m => [m.id, m.name]), v => set({ ai: { imageModel: v } }))),
        field('Modelo de texto (mejorar descripciones)', select(s.ai.textModel, ai.textModels.map(m => [m.id, m.name]), v => set({ ai: { textModel: v } })))),
      field('Calidad de las imágenes', select(s.ai.quality || 'alta', [['alta', 'Alta — 1920×1088 Full HD (recomendada)'], ['normal', 'Normal — 1360×768 (rinde más la cuota diaria)']], v => set({ ai: { quality: v } }))),
      h('div.row',
        btn('Guardar y probar conexión', { icon: 'check', kind: 'primary', onClick: async () => {
          if (tokenInput.value.trim()) { await call('ai.setToken', tokenInput.value.trim()); tokenInput.value = ''; }
          if (workerKey.value.trim()) { await call('ai.setWorkerKey', workerKey.value.trim()); workerKey.value = ''; }
          try { const r = await call('ai.test'); toast(r.message, 'ok', 5000); } catch (e) { toast(e.message, 'error', 8000); }
        } }),
        ai.hasToken ? btn('Borrar token guardado', { icon: 'trash', kind: 'danger sm', onClick: async () => { await call('ai.setToken', ''); toast('Token eliminado', 'ok'); } }) : null,
        btn('Abrir panel de Cloudflare', { icon: 'globe', kind: 'sm', onClick: () => call('shell.open', 'https://dash.cloudflare.com/profile/api-tokens') }))),
    card('web', 'globe', 'Fuentes web',
      h('p.hint', 'Sitios que se abren en el navegador integrado. Usá {q} donde va el texto buscado.'),
      sourcesEditor('lyricSources', 'Letras de canciones'),
      sourcesEditor('backgroundSources', 'Galerías de fondos')),
    card('stage', 'stage', 'Monitor de escenario (retorno)',
      h('div.grid3',
        check(s.stage?.showNext !== false, 'Mostrar la siguiente diapositiva', v => set({ stage: { showNext: v } })),
        check(s.stage?.showChords !== false, 'Mostrar acordes', v => set({ stage: { showChords: v } })),
        check(s.stage?.showNotes !== false, 'Mostrar comentarios y notas', v => set({ stage: { showNotes: v } })),
        check(s.stage?.showCounter !== false, 'Contador de diapositivas (2/5)', v => set({ stage: { showCounter: v } })),
        check(s.stage?.showClock !== false, 'Reloj', v => set({ stage: { showClock: v } })),
        check(s.stage?.showSongInfo !== false, 'Tono y BPM de la canción', v => set({ stage: { showSongInfo: v } })),
        check(!!s.stage?.uppercase, 'Texto en MAYÚSCULAS', v => set({ stage: { uppercase: v } })),
        check(!!s.stage?.light, 'Fondo claro (para lugares con mucha luz)', v => set({ stage: { light: v } }))),
      field('Tamaño del texto', select(s.stage?.scale || 1, [[0.8, 'Pequeño'], [1, 'Normal'], [1.2, 'Grande'], [1.4, 'Muy grande']], v => set({ stage: { scale: Number(v) } })))),
    card('footer', 'slides', 'Pie de la proyección',
      check(s.footer?.titleOnFirst !== false, 'Mostrar el título de la canción en la primera diapositiva', v => set({ footer: { titleOnFirst: v } })),
      check(s.footer?.showAuthor !== false, 'Incluir artista / autor', v => set({ footer: { showAuthor: v } })),
      check(!!s.footer?.showCopyright, 'Incluir copyright / CCLI', v => set({ footer: { showCopyright: v } })),
      check(!!s.footer?.counter, 'Contador de diapositivas en la esquina (2/5)', v => set({ footer: { counter: v } }))),
    card('alerts', 'bell', 'Plantillas de avisos',
      h('p.hint', 'Una por línea. Usá {campo} para que el programa pida el dato al usarla (ej.: placas, nombre del niño).'),
      h('textarea.input', { rows: 6, value: (s.alertTemplates || []).join('\n'), onchange: e => set({ alertTemplates: e.target.value.split('\n').map(x => x.trim()).filter(Boolean) }) })),
    card('stream', 'live', 'Salida para transmisión (OBS / Facebook / YouTube)',
      h('p.hint', 'El botón "Transmisión" abre una ventana con la letra sobre color croma. En OBS agregá "Captura de ventana" + filtro "Clave de croma".'),
      h('div.grid2',
        field('Tema de la transmisión', select(s.stream?.themeId || '', S.data.themes.map(t => [t.id, t.name]), v => set({ stream: { themeId: v } }))),
        field('Color de fondo (croma)', h('input', { type: 'color', value: s.stream?.background || '#00b140', onchange: e => set({ stream: { background: e.target.value } }) })))),
    card('remote', 'wifi', 'Control remoto por Wi-Fi', remoteBox),
    card('backup', 'database', 'Respaldos automáticos',
      check(s.autoBackupDaily, 'Crear un respaldo automático cada día al abrir el programa', v => set({ autoBackupDaily: v })),
      field('Cantidad de respaldos automáticos a conservar', select(s.maxBackups, [[5, '5'], [10, '10'], [15, '15'], [30, '30']], v => set({ maxBackups: Number(v) })))),
    card('about', 'live', 'Acerca de Altarycs',
      h('img.about-logo', { src: 'app://ui/assets/logo-altarycs.png', alt: 'Altarycs — Proyección y Letras en Vivo' }),
      h('p.small', `Versión ${info.version} · Electron ${info.electron} · ${info.platform}`),
      h('p.small.muted', 'Datos guardados en: ', h('code', info.userData)),
      h('p.small.muted', 'Optimizado para PCs con 8 GB de RAM: miniaturas livianas, un solo video decodificado a la vez, sin procesos en segundo plano innecesarios. Si la proyección se ve negra o con parpadeos, ejecutá Altarycs con el parámetro --no-gpu.'),
      h('p.small.muted', 'Biblias incluidas: Reina-Valera 1909 y King James Version (dominio público).')))));

  renderProvider(); renderRemote();
  if (S.settingsSection) { const el = document.getElementById('sec-' + S.settingsSection); S.settingsSection = null; el?.scrollIntoView({ behavior: 'smooth' }); }
}
