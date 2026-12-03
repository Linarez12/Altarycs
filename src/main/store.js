// Almacenamiento local en archivos JSON (sin bases de datos nativas => instalación
// liviana y sin compilar nada). Cada colección es un archivo en <userData>/data.
// Escritura atómica (archivo temporal + rename) y copia .bak para no perder datos
// si se va la luz a media escritura.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const COLLECTIONS = ['songs', 'playlists', 'themes', 'media', 'presentations', 'history', 'members', 'services', 'events'];

const DEFAULT_SETTINGS = {
  appearance: 'dark',              // 'system' | 'dark' | 'light' (oscuro por defecto: mejor en auditorios con poca luz)
  accent: '#2f80ff',
  outputDisplayId: null,
  stageDisplayId: null,
  transition: 'fade',              // 'fade' | 'cut'
  autoOpenOutput: true,            // proyectar algo abre la ventana de proyección si está cerrada
  slidesView: 'list',              // diapositivas en Inicio: 'list' (estilo Holyrics) o 'grid'
  transitionMs: 400,
  linesPerSlide: 0,                // 0 = una estrofa por diapositiva
  defaultThemeId: 'theme-default',
  logoId: null,
  stageShowBackground: false,      // ahorra GPU en PCs modestas
  // Monitor de escenario (retorno)
  stage: { uppercase: false, scale: 1, showNext: true, showClock: true, showCounter: true, showChords: true, showNotes: true, showSongInfo: true, light: false },
  // Pie de la proyección
  footer: { titleOnFirst: true, showAuthor: true, showCopyright: false, counter: false },
  favorites: [],                   // [{ type, refId|ref|text, title }]
  roles: ['Dirección de alabanza', 'Voz', 'Coros', 'Guitarra', 'Bajo', 'Batería', 'Teclado', 'Proyección', 'Sonido', 'Predicación', 'Ujier', 'Niños'],
  alertTemplates: ['Auto mal estacionado, placas {placas}', 'Padres de {niño}, favor pasar a Escuela Dominical', 'Se solicita la presencia de {persona}', 'Favor silenciar sus teléfonos', 'Se necesita un médico en el salón principal'],
  stream: { themeId: 'theme-lower', background: '#00b140' }, // salida para transmisión (OBS)
  exportFormat: 'png', exportSize: '1920x1080',
  videoMuted: true,
  videoVolume: 0.6,
  bible: { primary: 'rv1909', secondary: null, versesPerSlide: 1, showReference: true },
  ai: {
    provider: 'cloudflare',        // 'cloudflare' | 'worker'
    accountId: '',
    textModel: '@cf/meta/llama-3.1-8b-instruct-fast',
    imageModel: '@cf/black-forest-labs/flux-2-klein-4b',
    variants: 4,
    quality: 'alta',               // 'normal' (1360×768, más imágenes por día) | 'alta' (1920×1088)
    workerUrl: ''
  },
  lyricSources: [
    { id: 'g', name: 'Google (letra)', url: 'https://www.google.com/search?q=letra+{q}', enabled: true },
    { id: 'letras', name: 'Letras.com', url: 'https://www.letras.com/?q={q}', enabled: true },
    { id: 'musica', name: 'Musica.com', url: 'https://www.musica.com/letras.asp?q={q}', enabled: true },
    { id: 'cifra', name: 'Cifra Club', url: 'https://www.cifraclub.com/?q={q}', enabled: false }
  ],
  backgroundSources: [
    { id: 'pexels', name: 'Pexels (fotos y videos gratis)', url: 'https://www.pexels.com/es-es/buscar/{q}/', enabled: true },
    { id: 'pixabay', name: 'Pixabay', url: 'https://pixabay.com/es/images/search/{q}/', enabled: true },
    { id: 'pixabayv', name: 'Pixabay Videos', url: 'https://pixabay.com/es/videos/search/{q}/', enabled: true },
    { id: 'unsplash', name: 'Unsplash', url: 'https://unsplash.com/es/s/fotos/{q}', enabled: true }
  ],
  remote: { enabled: false, port: 7070, pin: '' },
  autoBackupDaily: true,
  maxBackups: 15
};

const DEFAULT_THEMES = [
  { id: 'theme-default', name: 'Adoración (Oscuro)', font: 'Segoe UI', weight: 700, size: 72, autoFit: true, color: '#ffffff',
    outline: true, outlineColor: '#000000', outlineWidth: 3, shadow: true, shadowColor: '#000000', shadowBlur: 12,
    align: 'center', valign: 'middle', uppercase: false, lineHeight: 1.15, margin: 6, overlay: 0.25, bgId: 'bg-grad-1' },
  { id: 'theme-clean', name: 'Limpio (sin fondo)', font: 'Segoe UI', weight: 600, size: 64, autoFit: true, color: '#ffffff',
    outline: false, outlineColor: '#000000', outlineWidth: 0, shadow: true, shadowColor: '#000000', shadowBlur: 8,
    align: 'center', valign: 'middle', uppercase: false, lineHeight: 1.2, margin: 8, overlay: 0, bgId: 'bg-black' },
  { id: 'theme-lower', name: 'Tercio inferior (transmisión)', font: 'Segoe UI', weight: 700, size: 48, autoFit: true, color: '#ffffff',
    outline: false, outlineColor: '#000000', outlineWidth: 0, shadow: true, shadowColor: '#000000', shadowBlur: 6,
    align: 'center', valign: 'bottom', uppercase: false, lineHeight: 1.15, margin: 5, overlay: 0, bgId: 'bg-green', band: true },
  { id: 'theme-bold', name: 'Mayúsculas impacto', font: 'Arial Black', weight: 900, size: 80, autoFit: true, color: '#ffffff',
    outline: true, outlineColor: '#000000', outlineWidth: 4, shadow: true, shadowColor: '#000000', shadowBlur: 16,
    align: 'center', valign: 'middle', uppercase: true, lineHeight: 1.05, margin: 7, overlay: 0.35, bgId: 'bg-grad-2' }
];

// Fondos integrados (degradados CSS: no ocupan disco ni memoria).
const BUILTIN_MEDIA = [
  { id: 'bg-black', type: 'color', name: 'Negro', css: '#000000', builtin: true },
  { id: 'bg-green', type: 'color', name: 'Verde croma', css: '#00b140', builtin: true },
  { id: 'bg-grad-1', type: 'color', name: 'Amanecer morado', css: 'linear-gradient(180deg,#1d1446 0%,#5b2a86 45%,#e0767b 80%,#f6b26b 100%)', builtin: true },
  { id: 'bg-grad-2', type: 'color', name: 'Azul profundo', css: 'radial-gradient(ellipse at 50% 30%,#1f6feb 0%,#0b2a5b 50%,#030a18 100%)', builtin: true },
  { id: 'bg-grad-3', type: 'color', name: 'Aqua', css: 'linear-gradient(135deg,#032b36 0%,#0e7c86 50%,#33c3c7 100%)', builtin: true },
  { id: 'bg-grad-4', type: 'color', name: 'Dorado', css: 'radial-gradient(circle at 50% 80%,#f7c46c 0%,#a45d1a 40%,#2a1205 100%)', builtin: true },
  { id: 'bg-grad-5', type: 'color', name: 'Bosque', css: 'linear-gradient(160deg,#0b2512 0%,#1e5a2a 55%,#8bbf5a 100%)', builtin: true },
  { id: 'bg-grad-6', type: 'color', name: 'Noche estrellada', css: 'radial-gradient(1px 1px at 20% 30%,#fff,transparent),radial-gradient(1px 1px at 70% 60%,#fff,transparent),radial-gradient(1.5px 1.5px at 40% 80%,#fff,transparent),radial-gradient(1px 1px at 85% 20%,#fff,transparent),radial-gradient(ellipse at bottom,#1b2735 0%,#090a0f 100%)', builtin: true }
];

function uid(prefix = '') {
  return prefix + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

class Store {
  constructor(baseDir) {
    this.baseDir = baseDir;
    this.dataDir = path.join(baseDir, 'data');
    this.mediaDir = path.join(baseDir, 'media');
    this.thumbDir = path.join(baseDir, 'media', 'thumbs');
    this.biblesDir = path.join(baseDir, 'bibles');
    this.backupDir = path.join(baseDir, 'backups');
    for (const d of [this.dataDir, this.mediaDir, this.thumbDir, this.biblesDir, this.backupDir]) fs.mkdirSync(d, { recursive: true });
    this.cache = {};
    this.timers = {};
    this.listeners = new Set();
    for (const c of COLLECTIONS) this.cache[c] = this._read(c, []);
    this.cache.settings = deepMerge(structuredClone(DEFAULT_SETTINGS), this._read('settings', {}));
    this._seed();
  }

  _file(name) { return path.join(this.dataDir, name + '.json'); }

  _read(name, fallback) {
    for (const f of [this._file(name), this._file(name) + '.bak']) {
      try { if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { console.warn('Archivo dañado, probando respaldo:', f, e.message); }
    }
    return fallback;
  }

  _seed() {
    const themes = this.cache.themes;
    if (!themes.length) this.cache.themes = structuredClone(DEFAULT_THEMES), this.save('themes');
    const media = this.cache.media;
    for (const b of BUILTIN_MEDIA) if (!media.find(m => m.id === b.id)) media.push(b);
    this.save('media');
    if (!this.cache.playlists.length) {
      this.cache.playlists.push({ id: uid('pl-'), name: 'Servicio Dominical', date: new Date().toISOString().slice(0, 10), items: [] });
      this.save('playlists');
    }
  }

  // Escritura diferida (agrupa muchos cambios seguidos en una sola escritura a disco).
  save(name) {
    clearTimeout(this.timers[name]);
    this.timers[name] = setTimeout(() => this.flush(name), 400);
    for (const l of this.listeners) l(name);
  }

  flush(name) {
    clearTimeout(this.timers[name]);
    delete this.timers[name];
    const file = this._file(name);
    const tmp = file + '.tmp';
    const json = JSON.stringify(this.cache[name]);
    fs.writeFileSync(tmp, json);
    if (fs.existsSync(file)) { try { fs.copyFileSync(file, file + '.bak'); } catch {} }
    fs.renameSync(tmp, file);
  }

  flushAll() { for (const n of Object.keys(this.timers)) this.flush(n); }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  all(name) { return this.cache[name]; }
  get(name, id) { return this.cache[name].find(x => x.id === id) || null; }

  upsert(name, item) {
    const list = this.cache[name];
    if (!item.id) item.id = uid(name.slice(0, 2) + '-');
    item.updatedAt = Date.now();
    const i = list.findIndex(x => x.id === item.id);
    if (i >= 0) list[i] = { ...list[i], ...item }; else { item.createdAt = item.createdAt || Date.now(); list.push(item); }
    this.save(name);
    return i >= 0 ? list[i] : item;
  }

  remove(name, id) {
    const list = this.cache[name];
    const i = list.findIndex(x => x.id === id);
    if (i >= 0) { const [r] = list.splice(i, 1); this.save(name); return r; }
    return null;
  }

  replaceAll(name, list) { this.cache[name] = list; this.save(name); }

  get settings() { return this.cache.settings; }
  setSettings(patch) { this.cache.settings = deepMerge(this.cache.settings, patch); this.save('settings'); return this.cache.settings; }

  reloadFromDisk() {
    for (const c of COLLECTIONS) this.cache[c] = this._read(c, []);
    this.cache.settings = deepMerge(structuredClone(DEFAULT_SETTINGS), this._read('settings', {}));
    this._seed();
  }
}

function deepMerge(target, src) {
  if (!src || typeof src !== 'object') return target;
  for (const [k, v] of Object.entries(src)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) deepMerge(target[k], v);
    else target[k] = v;
  }
  return target;
}

module.exports = { Store, uid, DEFAULT_SETTINGS, DEFAULT_THEMES, BUILTIN_MEDIA, COLLECTIONS };
