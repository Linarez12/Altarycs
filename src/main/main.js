// Altarycs — proceso principal (Electron).
// Ventanas: Control (operador) • Proyección (salida principal) • Escenario (monitor de retorno)
//           • Navegador integrado (letras y galerías de fondos).
// Todo el estado "en vivo" vive aquí y se transmite a las ventanas por IPC.
const { app, BrowserWindow, ipcMain, protocol, net, screen, dialog, shell, Menu, nativeTheme, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');

// ---------- Optimización para PCs modestas (8 GB RAM, gráficos integrados) ----------
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=512');
// Evita que Windows "congele" la ventana de proyección cuando queda tapada por otra ventana.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,SpareRendererForSitePerProcess');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.argv.includes('--no-gpu')) app.disableHardwareAcceleration(); // por si la tarjeta de video falla

const ROOT = path.join(__dirname, '..', '..');
const RENDERER = path.join(ROOT, 'src', 'renderer');
const RESOURCES = app.isPackaged ? path.join(process.resourcesPath, 'app.asar.unpacked', 'resources') : path.join(ROOT, 'resources');

if (process.env.ALTARYCS_USERDATA) app.setPath('userData', process.env.ALTARYCS_USERDATA); // pruebas / modo portable
if (!app.requestSingleInstanceLock()) { app.quit(); }

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true } }
]);

const { Store } = require('./store');
const { Live } = require('./live');
const { Secrets } = require('./secrets');
const { MediaLibrary } = require('./media');
const { Bibles } = require('./bible');
const { buildSongItem, parseLyrics } = require('./songs');
const { HolyricsImporter } = require('./importers/holyrics');
const { AIService, IMAGE_MODELS, TEXT_MODELS } = require('./ai');
const { RemoteServer } = require('./remote');
const { Backups } = require('./backup');

let store, live, secrets, media, bibles, holyrics, ai, remote, backups;
const win = { control: null, output: null, stage: null, stream: null, web: null, exporter: null };
const isDev = process.argv.includes('--dev');

// ---------- Protocolos ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.json': 'application/json', '.woff2': 'font/woff2' };

function serveFile(file, request) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return new Response('No encontrado', { status: 404 });
  const size = fs.statSync(file).size;
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = request.headers.get('range');
  // Soporte de "Range" para que los videos en bucle no se descarguen enteros a la memoria.
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? Number(m[1]) : 0;
    let end = m && m[2] ? Number(m[2]) : size - 1;
    end = Math.min(end, size - 1, start + 4 * 1024 * 1024 - 1);
    const stream = fs.createReadStream(file, { start, end });
    return new Response(require('stream').Readable.toWeb(stream), {
      status: 206, headers: { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Access-Control-Allow-Origin': '*' }
    });
  }
  const stream = fs.createReadStream(file);
  return new Response(require('stream').Readable.toWeb(stream), { headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' } });
}

function registerProtocols() {
  protocol.handle('app', req => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(RENDERER, rel));
    if (!file.startsWith(RENDERER)) return new Response('Prohibido', { status: 403 });
    return serveFile(file, req);
  });
  protocol.handle('media', req => {
    const u = new URL(req.url);
    const base = u.hostname === 'thumb' ? store.thumbDir : store.mediaDir;
    const file = path.normalize(path.join(base, decodeURIComponent(u.pathname).replace(/^\/+/, '')));
    if (!file.startsWith(base)) return new Response('Prohibido', { status: 403 });
    return serveFile(file, req);
  });
}

// ---------- Ventanas ----------
const commonPrefs = (extra = {}) => ({
  preload: path.join(__dirname, '..', 'preload', 'preload.js'),
  contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, ...extra
});

function bgColor() { return nativeTheme.shouldUseDarkColors ? '#0f141c' : '#f4f6fa'; }

function createControl() {
  win.control = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 680, show: false, title: 'Altarycs',
    backgroundColor: bgColor(), icon: path.join(RENDERER, 'assets', 'icon.png'),
    webPreferences: commonPrefs()
  });
  win.control.removeMenu();
  win.control.loadURL('app://ui/control/index.html');
  win.control.once('ready-to-show', () => { win.control.maximize(); win.control.show(); });
  win.control.on('close', e => {
    if (win.output || win.stage || win.stream) {
      const r = dialog.showMessageBoxSync(win.control, { type: 'question', buttons: ['Cerrar todo', 'Cancelar'], defaultId: 1, cancelId: 1, title: 'Altarycs', message: '¿Cerrar Altarycs? La proyección está abierta.' });
      if (r === 1) { e.preventDefault(); return; }
    }
  });
  win.control.on('closed', () => { win.control = null; for (const k of ['output', 'stage', 'stream', 'web', 'exporter']) win[k]?.destroy(); app.quit(); });
  if (isDev) win.control.webContents.openDevTools({ mode: 'detach' });
}

function displaysInfo() {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().map((d, i) => ({ id: d.id, label: `Pantalla ${i + 1}${d.id === primary.id ? ' (principal)' : ''} — ${d.size.width}×${d.size.height}`, primary: d.id === primary.id, bounds: d.bounds, size: d.size }));
}

function pickDisplay(preferredId, fallbackSecondary = true) {
  const all = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  return all.find(d => d.id === preferredId) || (fallbackSecondary ? all.find(d => d.id !== primary.id) : null) || null;
}

const OUT_KEYS = { output: 'output', stage: 'stage', stream: 'stream' };
const OUT_TITLES = { output: 'Altarycs — Proyección', stage: 'Altarycs — Escenario', stream: 'Altarycs — Transmisión (capturar con OBS)' };
function createOutput(role) {
  const key = OUT_KEYS[role] || 'output';
  if (win[key]) return win[key];
  const display = role === 'stream' ? null : pickDisplay(role === 'stage' ? store.settings.stageDisplayId : store.settings.outputDisplayId, role === 'output');
  const primary = screen.getPrimaryDisplay();
  const fullscreen = !!display && display.id !== primary.id;
  const b = display ? display.bounds : { x: primary.bounds.x + 80, y: primary.bounds.y + 80, width: 960, height: 540 };
  const w = new BrowserWindow({
    x: b.x, y: b.y, width: fullscreen ? b.width : 960, height: fullscreen ? b.height : 540,
    frame: !fullscreen, fullscreen, show: false, backgroundColor: '#000000', autoHideMenuBar: true,
    title: OUT_TITLES[role] || OUT_TITLES.output, skipTaskbar: fullscreen, icon: path.join(RENDERER, 'assets', 'icon.png'),
    webPreferences: commonPrefs({ backgroundThrottling: false })
  });
  w.removeMenu();
  w.loadURL(`app://ui/output/output.html?role=${role}`);
  w.once('ready-to-show', () => { w.showInactive(); if (fullscreen) w.setFullScreen(true); });
  w.on('closed', () => { win[key] = null; notify('windows', windowsState()); });
  win[key] = w;
  notify('windows', windowsState());
  return w;
}

function toggleOutput(role, on) {
  const key = OUT_KEYS[role] || 'output';
  const open = !!win[key];
  const want = typeof on === 'boolean' ? on : !open;
  if (want && !open) createOutput(role);
  if (!want && open) win[key].close();
  return windowsState();
}

function windowsState() { return { output: !!win.output, stage: !!win.stage, stream: !!win.stream }; }

function notify(channel, payload) {
  for (const w of [win.control, win.output, win.stage, win.stream]) if (w && !w.isDestroyed()) w.webContents.send(channel, payload);
}

// ---------- Navegador integrado (letras y fondos) ----------
function openWeb(url, mode) {
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  if (!win.web) {
    win.web = new BrowserWindow({
      width: 1200, height: 820, title: 'Altarycs — Navegador', autoHideMenuBar: true, backgroundColor: '#ffffff',
      webPreferences: { preload: path.join(__dirname, '..', 'preload', 'web-preload.js'), partition: 'persist:web', contextIsolation: true, sandbox: true, spellcheck: false }
    });
    win.web.removeMenu();
    win.web.on('closed', () => { win.web = null; });
    const wc = win.web.webContents;
    wc.setWindowOpenHandler(({ url }) => { wc.loadURL(url); return { action: 'deny' }; });
    const webToast = (text, type = 'info') => { notify('toast', { type, text }); if (win.web && !win.web.isDestroyed()) win.web.webContents.send('web:toast', { text, type }); };
    wc.on('context-menu', async (_e, p) => {
      const items = [];
      let target = (p.mediaType === 'image' || p.mediaType === 'video') && p.srcURL ? { mediaType: p.mediaType, srcURL: p.srcURL } : null;
      const { bestMediaURL, findMediaAt } = require('./web-quality');
      if (!target) target = await findMediaAt(wc, p.x, p.y); // imagen tapada por una capa de la página
      if (target) items.push({ label: `➕ Agregar ${target.mediaType === 'video' ? 'video' : 'imagen'} a mis fondos de Altarycs (máxima calidad)`, click: async () => {
        webToast('Buscando la versión de mayor calidad…');
        const best = await bestMediaURL({ wc, ses: session.fromPartition('persist:web'), params: { ...p, ...target } }).catch(() => ({ url: target.srcURL }));
        webToast('Descargando…');
        wc.downloadURL(best.url, { headers: { Referer: wc.getURL() } });
      } });
      if (p.selectionText) items.push({ label: '🎵 Importar texto seleccionado como canción', click: () => sendLyrics({ title: wc.getTitle(), text: p.selectionText, url: wc.getURL() }) });
      if (p.linkURL && /\.(jpe?g|png|webp|gif|mp4|webm)(\?|$)/i.test(p.linkURL)) items.push({ label: '➕ Agregar el archivo del enlace a mis fondos', click: () => wc.downloadURL(p.linkURL) });
      if (items.length) items.push({ type: 'separator' });
      items.push({ label: '← Atrás', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() });
      items.push({ label: 'Adelante →', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() });
      items.push({ label: 'Recargar', click: () => wc.reload() });
      Menu.buildFromTemplate(items).popup({ window: win.web });
    });
    session.fromPartition('persist:web').on('will-download', (_e, item) => {
      const tmp = path.join(os.tmpdir(), 'altarycs-' + Date.now() + '-' + item.getFilename().replace(/[^\w.-]/g, '_'));
      item.setSavePath(tmp);
      item.once('done', async (_ev, state) => {
        if (state !== 'completed') return;
        try {
          const rec = await media.importFile(tmp, { source: 'web', name: item.getFilename().replace(/\.[^.]+$/, '') });
          const low = rec.type === 'image' && rec.width && rec.width < 1280;
          const msg = low ? { type: 'error', text: `Fondo agregado, pero es de baja resolución (${rec.width}×${rec.height}). Probá con el botón "Descargar" del sitio.` }
            : { type: 'ok', text: `✓ Fondo agregado: ${rec.name}${rec.width ? ` (${rec.width}×${rec.height})` : ''}` };
          notify('toast', msg); if (win.web && !win.web.isDestroyed()) win.web.webContents.send('web:toast', msg);
          notify('store', 'media');
        } catch (e) { notify('toast', { type: 'error', text: e.message }); }
        finally { try { fs.unlinkSync(tmp); } catch {} }
      });
    });
  }
  win.web.webContents.loadURL(url);
  win.web.webContents.once('did-finish-load', () => win.web?.webContents.send('web:mode', mode));
  win.web.show(); win.web.focus();
}

function sendLyrics(data) {
  win.control?.webContents.send('web:lyrics', data);
  win.control?.focus();
}

// ---------- Construcción de elementos para proyectar ----------
function buildItem(spec) {
  const s = store.settings;
  if (spec.kind === 'song') {
    const song = store.get('songs', spec.id);
    return song ? buildSongItem(song, s) : null;
  }
  if (spec.kind === 'bible') {
    return bibles.buildItem({ primary: spec.primary || s.bible.primary, secondary: spec.secondary === undefined ? s.bible.secondary : spec.secondary, versesPerSlide: spec.versesPerSlide || s.bible.versesPerSlide, book: spec.book, chapter: spec.chapter, verses: spec.verses });
  }
  if (spec.kind === 'presentation') {
    const p = store.get('presentations', spec.id);
    if (!p) return null;
    return { kind: 'presentation', id: p.id, title: p.title, themeId: p.themeId || null, bgId: p.bgId || null,
      slides: (p.slides || []).map((sl, i) => ({ label: sl.title || `Diapositiva ${i + 1}`, title: sl.title || '', text: sl.body || '', bgId: sl.bgId || null, layout: 'announcement' })) };
  }
  if (spec.kind === 'media') {
    const m = store.get('media', spec.id);
    return m ? { kind: 'media', id: m.id, title: m.name, bgId: m.id, slides: [{ label: m.name, text: '', bgId: m.id }] } : null;
  }
  if (spec.kind === 'text') {
    return { kind: 'text', id: 'text-' + Date.now(), title: spec.title || 'Texto rápido', slides: parseLyrics(spec.text).map(x => ({ label: x.label, text: x.text })) };
  }
  if (spec.kind === 'raw') return spec.item;
  return null;
}

function addHistory(item) {
  if (item?.kind !== 'song') return;
  const h = store.all('history');
  h.unshift({ songId: item.id, title: item.title, at: Date.now() });
  if (h.length > 3000) h.length = 3000;
  store.save('history');
}

function liveCommand(cmd) {
  switch (cmd.action) {
    case 'show': {
      if (cmd.spec?.kind === 'media') { // audio y video se reproducen con el reproductor
        const m = store.get('media', cmd.spec.id);
        if (m && (m.type === 'audio' || (m.type === 'video' && cmd.spec.play !== false))) return liveCommand({ action: 'player', op: 'play', id: m.id, loop: cmd.spec.loop });
      }
      if (cmd.spec?.kind === 'title') return false;
      const item = buildItem(cmd.spec);
      // Proyectar algo abre la ventana de proyección si estaba cerrada (si no, "no pasa nada" en la pantalla)
      if (item && !win.output && store.settings.autoOpenOutput !== false) createOutput('output');
      if (item) { live.show(item, cmd.index || 0); addHistory(item); if (cmd.auto) live.auto({ op: 'start', ...cmd.auto }); } return !!item;
    }
    case 'auto': return live.auto(cmd);
    case 'attention': return live.callAttention();
    case 'clock': live.state.clockOnOutput = typeof cmd.value === 'boolean' ? cmd.value : !live.state.clockOnOutput; return live.emit();
    case 'player': {
      const m = cmd.id ? store.get('media', cmd.id) : null;
      if (cmd.op === 'play' && m?.type === 'video' && !win.output) createOutput('output');
      return live.player(cmd, m);
    }
    case 'editSlide': return editLiveSlide(cmd.text);
    case 'go': return live.go(cmd.index);
    case 'next': return bibleChapterStep(1) || live.next();
    case 'prev': return bibleChapterStep(-1) || live.prev();
    case 'black': return live.toggle('blackout', cmd.value);
    case 'clearText': return live.toggle('clearText', cmd.value);
    case 'logo': return live.toggle('logo', cmd.value);
    case 'clearAll': return live.clearAll();
    case 'background': return live.setBackground(cmd.id || null);
    case 'theme': return live.setTheme(cmd.id);
    case 'alert': return live.alert(cmd.alert);
    case 'stageMessage': return live.stageMessage(cmd.text);
    case 'timer': return live.timer(cmd);
    case 'playlistItem': { // desde el control remoto
      const pl = store.get('playlists', cmd.playlistId) || store.all('playlists')[0];
      const it = pl?.items?.[cmd.index];
      if (it) return liveCommand({ action: 'show', spec: specFromPlaylistItem(it) });
      return false;
    }
    default: throw new Error('Comando desconocido: ' + cmd.action);
  }
}

// Lectura bíblica continua: al pasar del último versículo se abre el capítulo siguiente (y al revés)
function bibleChapterStep(d) {
  const s = live.state, it = s.item;
  if (!it || it.kind !== 'bible' || !it.whole || s.auto?.running) return false;
  const last = it.slides.length - 1;
  if ((d > 0 && s.index < last) || (d < 0 && s.index > 0)) return false;
  const books = bibles.books(it.primary);
  let book = it.book, chapter = it.chapter + d;
  if (chapter < 1) { book--; if (book < 0) return false; chapter = books[book]?.chapters || 1; }
  else if (chapter > (books[book]?.chapters || 0)) { book++; if (book >= books.length) return false; chapter = 1; }
  const spec = { kind: 'bible', book, chapter, primary: it.primary, secondary: it.secondary };
  const next = buildItem(spec);
  if (!next) return false;
  const keepClear = s.clearText;
  live.show(next, d > 0 ? 0 : next.slides.length - 1);
  if (keepClear) live.toggle('clearText', true);
  addHistory(next);
  return true;
}

// Edición en tiempo real de la diapositiva que está al aire
function editLiveSlide(text) {
  const st = live.state; const it = st.item; if (!it) return false;
  const slide = it.slides[st.index]; if (!slide) return false;
  if (it.kind === 'song') {
    const song = store.get('songs', it.id);
    const sec = song?.sections.find(x => x.label === slide.section);
    if (song && sec && !/\(cont\.\)$/.test(slide.label)) {
      // conserva comentarios de escenario y la traducción
      const comments = String(sec.text).split('\n').filter(l => /^\s*\/\//.test(l));
      sec.text = [text.trim(), ...comments].join('\n');
      store.upsert('songs', song);
      live.refreshIfShowing('song', song.id, () => buildSongItem(song, store.settings));
      notify('store', 'songs');
      return true;
    }
  }
  if (it.kind === 'presentation') {
    const p = store.get('presentations', it.id);
    if (p?.slides?.[st.index]) { p.slides[st.index].body = text; store.upsert('presentations', p); live.refreshIfShowing('presentation', p.id, () => buildItem({ kind: 'presentation', id: p.id })); notify('store', 'presentations'); return true; }
  }
  // Biblia / texto rápido: cambio temporal sólo en vivo
  slide.text = text; live.emit(); return true;
}

function specFromPlaylistItem(it) {
  if (it.type === 'bible') return { kind: 'bible', ...it.ref };
  if (it.type === 'text') return { kind: 'text', text: it.text, title: it.title };
  if (it.type === 'title') return { kind: 'title' };
  return { kind: it.type, id: it.refId };
}

// ---------- API (IPC) ----------
const api = {
  'app.info': () => ({ version: app.getVersion(), platform: process.platform, userData: app.getPath('userData'), electron: process.versions.electron, memory: process.getSystemMemoryInfo?.() }),
  'app.metrics': () => {
    const m = app.getAppMetrics();
    return { memMB: Math.round(m.reduce((a, p) => a + (p.memory?.workingSetSize || 0), 0) / 1024), cpu: Math.round(m.reduce((a, p) => a + (p.cpu?.percentCPUUsage || 0), 0)) };
  },
  'settings.get': () => store.settings,
  'settings.set': patch => {
    const before = JSON.stringify(store.settings.remote);
    const s = store.setSettings(patch);
    if (patch.appearance) nativeTheme.themeSource = s.appearance;
    if (patch.remote && JSON.stringify(s.remote) !== before) applyRemote();
    live.emit();
    return s;
  },
  'store.all': () => ({ songs: store.all('songs'), playlists: store.all('playlists'), themes: store.all('themes'), media: store.all('media'), presentations: store.all('presentations'), settings: store.settings }),

  'songs.save': song => { const s = store.upsert('songs', song); live.refreshIfShowing('song', s.id, () => buildSongItem(s, store.settings)); return s; },
  'songs.delete': id => store.remove('songs', id),
  'songs.parse': text => parseLyrics(text),
  'songs.slides': song => require('./songs').songSlides(song, store.settings.linesPerSlide),
  'songs.history': () => store.all('history').slice(0, 500),
  'songs.exportJson': async () => {
    const r = await dialog.showSaveDialog(win.control, { defaultPath: 'canciones-altarycs.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled) return null;
    fs.writeFileSync(r.filePath, JSON.stringify(store.all('songs'), null, 1)); return r.filePath;
  },

  'playlists.save': pl => store.upsert('playlists', pl),
  'playlists.delete': id => store.remove('playlists', id),
  'themes.save': t => { const r = store.upsert('themes', t); live.emit(); return r; },
  'themes.delete': id => store.remove('themes', id),
  'presentations.save': p => { const r = store.upsert('presentations', p); live.refreshIfShowing('presentation', r.id, () => buildItem({ kind: 'presentation', id: r.id })); return r; },
  'presentations.delete': id => store.remove('presentations', id),

  'media.import': async (role = 'background') => {
    const r = await dialog.showOpenDialog(win.control, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Imágenes, videos y audios', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'mp4', 'webm', 'm4v', 'mov', 'ogv', 'mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus'] }] });
    if (r.canceled) return [];
    return api['media.importPaths'](r.filePaths, role);
  },
  'media.importPaths': async (paths, role = 'background') => {
    const out = [];
    for (const p of paths) { try { out.push(await media.importFile(p, { role })); } catch (e) { notify('toast', { type: 'error', text: e.message }); } }
    return out;
  },
  'media.saveDataURL': async (dataURL, name, opts = {}) => {
    const ext = dataURL.startsWith('data:image/png') ? '.png' : '.jpg';
    const buf = Buffer.from(dataURL.split(',')[1], 'base64');
    return media.importBuffer(buf, name.replace(/[^\w áéíóúñ-]/gi, '').slice(0, 40) + ext, opts);
  },
  // Guarda un archivo generado en el control (p. ej. un fondo animado grabado en video)
  'media.saveBuffer': async (data, filename, opts = {}) => media.importBuffer(Buffer.from(data), filename, opts),
  'media.update': patch => { const r = store.upsert('media', patch); live.emit(); return r; },
  'media.delete': id => { const ok = media.remove(id); if (ok && store.settings.logoId === id) store.setSettings({ logoId: null }); live.emit(); return ok; },
  'media.saveThumb': (id, dataURL) => media.saveThumbFromDataURL(id, dataURL),

  'bible.versions': () => bibles.list().map(({ file, ...b }) => b),
  'bible.books': id => bibles.books(id),
  'bible.chapter': (id, b, c) => bibles.chapter(id, b, c),
  'bible.lookup': (id, q) => bibles.lookup(id, q),
  'bible.search': (id, q) => bibles.search(id, q),
  'bible.suggest': (id, q) => bibles.suggest(id, q),
  'bible.import': async meta => {
    const r = await dialog.showOpenDialog(win.control, { properties: ['openFile'], filters: [{ name: 'Biblias (JSON, XML)', extensions: ['json', 'xml', 'xmm', 'zefania'] }] });
    if (r.canceled) return null;
    return bibles.importFile(r.filePaths[0], meta || {});
  },
  'bible.remove': id => bibles.remove(id),

  'item.build': spec => buildItem(spec),
  // Colecciones de equipo y agenda
  'collection.save': (name, item) => { if (!['members', 'services', 'events'].includes(name)) throw new Error('colección inválida'); return store.upsert(name, item); },
  'collection.delete': (name, id) => { if (!['members', 'services', 'events'].includes(name)) throw new Error('colección inválida'); return store.remove(name, id); },
  'collection.all': name => store.all(name),
  'reports.history': () => store.all('history'),
  'export.images': async opts => exportImages(opts),
  'presentations.importPptx': async () => {
    const r = await dialog.showOpenDialog(win.control, { properties: ['openFile'], filters: [{ name: 'PowerPoint', extensions: ['pptx'] }] });
    if (r.canceled) return null;
    const { importPptx } = require('./importers/pptx');
    const p = await importPptx(r.filePaths[0], media);
    return store.upsert('presentations', p);
  },
  'live.cmd': cmd => liveCommand(cmd),
  'live.state': () => live.snapshot(),
  'windows.toggle': (role, on) => toggleOutput(role, on),
  'windows.state': () => windowsState(),
  'windows.identify': () => { // muestra el número de cada pantalla durante 2 s
    for (const [i, d] of screen.getAllDisplays().entries()) {
      const w = new BrowserWindow({ x: d.bounds.x + 40, y: d.bounds.y + 40, width: 260, height: 180, frame: false, alwaysOnTop: true, transparent: true, focusable: false, skipTaskbar: true });
      w.loadURL(`data:text/html,<body style="margin:0;font:700 120px Segoe UI,sans-serif;color:white;background:rgba(47,128,255,.9);display:grid;place-items:center;border-radius:24px">${i + 1}</body>`);
      setTimeout(() => w.destroy(), 2200);
    }
  },
  'displays.list': () => displaysInfo(),

  'holyrics.pick': async kind => {
    const r = await dialog.showOpenDialog(win.control, kind === 'folder'
      ? { properties: ['openDirectory'] }
      : { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Respaldos y exportaciones de Holyrics', extensions: ['hbac', 'zip', 'json', 'mufl', 'hpls', 'hpl', 'txt', 'xml', 'db', 'bkp', 'gz'] }, { name: 'Todos', extensions: ['*'] }] });
    return r.canceled ? [] : r.filePaths;
  },
  'holyrics.analyze': async paths => { const r = await holyrics.analyze(paths); return holyrics.summary(store.all('songs')) || r; },
  'holyrics.commit': async opts => { const r = await holyrics.commit({ store, media, bibles, ...opts, onProgress: (d, n, label) => win.control?.webContents.send('import:progress', { done: d, total: n, label }) }); notify('store', 'all'); return r; },
  'holyrics.samples': async () => {
    const r = await dialog.showSaveDialog(win.control, { defaultPath: 'muestras-holyrics-para-altarycs.zip', filters: [{ name: 'ZIP', extensions: ['zip'] }] });
    if (r.canceled) return null;
    const n = await holyrics.exportSamples(r.filePath);
    shell.showItemInFolder(r.filePath);
    return { file: r.filePath, files: n, size: fs.statSync(r.filePath).size };
  },
  'holyrics.diagnostic': async () => {
    const r = await dialog.showSaveDialog(win.control, { defaultPath: 'diagnostico-respaldo-holyrics.txt', filters: [{ name: 'Texto', extensions: ['txt'] }] });
    if (r.canceled) return null;
    fs.writeFileSync(r.filePath, holyrics.diagnostic()); return r.filePath;
  },

  'ai.status': () => ({ hasToken: secrets.has('cfToken'), masked: secrets.masked('cfToken'), imageModels: IMAGE_MODELS, textModels: TEXT_MODELS }),
  'ai.setToken': token => { secrets.set('cfToken', String(token || '').trim()); return { hasToken: secrets.has('cfToken'), masked: secrets.masked('cfToken') }; },
  'ai.test': () => ai.test(),
  'ai.enhance': text => ai.enhance(text),
  'ai.generate': (prompt, opts = {}) => ai.generate(prompt, { ...opts, onProgress: (d, n) => win.control?.webContents.send('ai:progress', { done: d, total: n }) }),

  'web.open': (url, mode) => openWeb(url, mode),
  'web.fetch': async url => {
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    const res = await net.fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36' } });
    if (!res.ok) throw new Error(`La página respondió ${res.status}`);
    const txt = await res.text();
    return txt.slice(0, 3 * 1024 * 1024);
  },
  'web.downloadMedia': async url => {
    const res = await net.fetch(url);
    if (!res.ok) throw new Error('No se pudo descargar');
    const ct = res.headers.get('content-type') || '';
    const ext = ct.includes('png') ? '.png' : ct.includes('webp') ? '.webp' : ct.includes('gif') ? '.gif' : ct.includes('mp4') ? '.mp4' : '.jpg';
    return media.importBuffer(Buffer.from(await res.arrayBuffer()), 'web' + ext, { source: 'web' });
  },

  'backup.list': () => backups.list().map(({ file, ...b }) => b),
  'backup.create': opts => path.basename(backups.create(opts || {})),
  'backup.export': async opts => {
    const r = await dialog.showSaveDialog(win.control, { defaultPath: `altarycs-respaldo-${new Date().toISOString().slice(0, 10)}.zip`, filters: [{ name: 'Respaldo', extensions: ['zip'] }] });
    if (r.canceled) return null;
    return backups.create({ ...(opts || {}), dest: r.filePath });
  },
  'backup.restore': async name => {
    let file = name ? path.join(store.backupDir, path.basename(name)) : null;
    if (!file) { const r = await dialog.showOpenDialog(win.control, { properties: ['openFile'], filters: [{ name: 'Respaldo', extensions: ['zip'] }] }); if (r.canceled) return false; file = r.filePaths[0]; }
    backups.restore(file); live.emit(); notify('store', 'all'); return true;
  },
  'backup.remove': name => backups.remove(name),
  'backup.openFolder': () => shell.openPath(store.backupDir),

  'remote.status': () => ({ running: !!remote.server, urls: remote.server ? remote.addresses(store.settings.remote.port) : [], pin: store.settings.remote.pin }),
  'shell.open': url => { if (/^https?:\/\//.test(url)) shell.openExternal(url); },
  'dialog.confirm': (message, detail) => dialog.showMessageBoxSync(win.control, { type: 'question', buttons: ['Sí', 'No'], defaultId: 1, cancelId: 1, message, detail }) === 0
};

function applyRemote() {
  const r = store.settings.remote;
  remote.stop();
  if (r.enabled) {
    if (!r.pin) store.setSettings({ remote: { pin: String(Math.floor(1000 + Math.random() * 9000)) } });
    remote.start(r.port || 7070);
  }
}

ipcMain.handle('api', async (_e, method, ...args) => {
  const fn = api[method];
  if (!fn) throw new Error('Método desconocido: ' + method);
  return fn(...args);
});
ipcMain.on('web:lyrics', (_e, data) => sendLyrics(data));
// Progreso del reproductor (lo reporta la ventana que reproduce) -> control y control remoto
ipcMain.on('player:progress', (_e, p) => { win.control?.webContents.send('player', p); });
ipcMain.on('player:ended', (_e, nonce) => { if (live.state.player.nonce === nonce) { if (live.state.player.loop) live.player({ op: 'play', loop: true }, store.get('media', live.state.player.mediaId)); else live.player({ op: 'ended' }); } });

// ---------- Guardar presentación como imágenes ----------
async function exportImages({ spec, size = '1920x1080', format = 'png', dir: targetDir } = {}) {
  const item = spec ? buildItem(spec) : live.state.item;
  if (!item?.slides?.length) throw new Error('No hay diapositivas para exportar');
  const r = targetDir ? { canceled: false, filePaths: [targetDir] } : await dialog.showOpenDialog(win.control, { title: 'Carpeta donde guardar las imágenes', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled) return null;
  const [w, h] = size.split('x').map(Number);
  const ex = new BrowserWindow({ show: false, width: w, height: h, useContentSize: true, frame: false, webPreferences: commonPrefs({ offscreen: true, backgroundThrottling: false }) });
  win.exporter = ex;
  try {
    await ex.loadURL('app://ui/output/output.html?role=export');
    const safe = String(item.title || 'presentacion').replace(/[^\w áéíóúñ-]/gi, '').trim().slice(0, 50) || 'presentacion';
    const dir = path.join(r.filePaths[0], safe);
    fs.mkdirSync(dir, { recursive: true });
    const theme = live.resolveTheme.call({ state: { item }, store });
    for (let i = 0; i < item.slides.length; i++) {
      const snap = { ...live.snapshot(), item, index: i, current: item.slides[i], next: item.slides[i + 1] || null, total: item.slides.length, theme,
        background: live.resolveBackground.call({ state: { item, index: i, bgOverrideId: null }, store, resolveTheme: () => theme }),
        blackout: false, clearText: false, logo: false, alert: null, clockOnOutput: false, timer: { mode: 'stopped' }, player: { status: 'stopped' }, settings: { ...live.snapshot().settings, transition: 'cut' } };
      ex.webContents.send('live', snap);
      await new Promise(res => setTimeout(res, 450));
      const img = await ex.webContents.capturePage();
      const out = format === 'jpg' ? img.toJPEG(92) : img.toPNG();
      fs.writeFileSync(path.join(dir, `${String(i + 1).padStart(2, '0')}.${format}`), out);
      win.control?.webContents.send('export:progress', { done: i + 1, total: item.slides.length });
    }
    if (!targetDir) shell.openPath(dir);
    return dir;
  } finally { ex.destroy(); win.exporter = null; }
}

// ---------- Arranque ----------
app.whenReady().then(() => {
  store = new Store(app.getPath('userData'));
  nativeTheme.themeSource = store.settings.appearance || 'system';
  registerProtocols();
  live = new Live(store);
  secrets = new Secrets(app.getPath('userData'));
  media = new MediaLibrary(store);
  bibles = new Bibles(store, path.join(RESOURCES, 'bibles'));
  holyrics = new HolyricsImporter();
  ai = new AIService({ getSettings: () => store.settings, getToken: () => (store.settings.ai.provider === 'worker' ? secrets.get('workerKey') : secrets.get('cfToken')), fetchImpl: (...a) => net.fetch(...a) });
  api['ai.setWorkerKey'] = k => { secrets.set('workerKey', String(k || '').trim()); return { hasWorkerKey: secrets.has('workerKey') }; };
  api['ai.status'] = ((orig) => () => ({ ...orig(), hasWorkerKey: secrets.has('workerKey') }))(api['ai.status']);
  remote = new RemoteServer({
    live, getPin: () => store.settings.remote.pin, onCommand: cmd => liveCommand(cmd), htmlPath: path.join(RENDERER, 'remote', 'remote.html'),
    getPlaylist: () => { const pl = store.all('playlists')[0]; return pl ? { id: pl.id, name: pl.name, items: pl.items.map(it => ({ title: it.title || store.get('songs', it.refId)?.title || store.get('presentations', it.refId)?.title || it.type })) } : null; }
  });
  backups = new Backups(store);

  live.subscribe(snap => notify('live', snap));
  store.onChange(name => { if (['songs', 'playlists', 'themes', 'media', 'presentations'].includes(name)) notify('store', name); });
  screen.on('display-added', () => notify('displays', displaysInfo()));
  screen.on('display-removed', () => notify('displays', displaysInfo()));
  nativeTheme.on('updated', () => notify('appearance', nativeTheme.shouldUseDarkColors));

  createControl();
  applyRemote();
  if (process.env.ALTARYCS_SMOKE) require('./smoke').run({ win, api, live, store, createOutput, toggleOutput, dir: process.env.ALTARYCS_SMOKE });
  setTimeout(() => { try { backups.autoDaily(); } catch (e) { console.error('Respaldo automático:', e.message); } }, 8000);
  setTimeout(() => media.upgradeThumbs().then(() => notify('store', 'media')).catch(() => {}), 12000);
  // Vencimiento de alertas temporizadas (el temporizador lo dibuja cada ventana con su propio reloj).
  setInterval(() => {
    const s = live.state;
    if (s.alert?.until && Date.now() > s.alert.until) live.alert(null);
  }, 1000);
});

app.on('second-instance', () => { if (win.control) { if (win.control.isMinimized()) win.control.restore(); win.control.focus(); } });
app.on('before-quit', () => { try { store?.flushAll(); } catch {} remote?.stop(); });
app.on('window-all-closed', () => app.quit());
process.on('uncaughtException', e => { console.error(e); try { store?.flushAll(); } catch {} });
