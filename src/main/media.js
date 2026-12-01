// Biblioteca de medios: fondos (imagen/video/color), logos y generados por IA.
// Las miniaturas se guardan como JPEG pequeños para que las galerías no carguen
// imágenes de 4K en memoria (clave para PCs con 8 GB de RAM).
const fs = require('fs');
const path = require('path');
const { nativeImage } = require('electron');
const { uid } = require('./store');

const THUMB_W = 640;          // miniaturas nítidas para las vistas previas (antes 320)
const THUMB_VERSION = 2;
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];
const VIDEO_EXT = ['.mp4', '.webm', '.m4v', '.mov', '.ogv'];
const AUDIO_EXT = ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.opus'];
// Formatos que existen en respaldos de Holyrics pero que el motor de video no reproduce
const UNSUPPORTED_MEDIA_EXT = ['.avi', '.wmv', '.mkv', '.flv', '.mpg', '.mpeg', '.wma', '.tif', '.tiff', '.ppt', '.pptx', '.pdf'];

function kindOf(file) {
  const ext = path.extname(file).toLowerCase();
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (VIDEO_EXT.includes(ext)) return 'video';
  if (AUDIO_EXT.includes(ext)) return 'audio';
  return null;
}

function safeName(name) {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 60) || 'archivo';
}

class MediaLibrary {
  constructor(store) { this.store = store; }

  pathOf(m) { return m?.file ? path.join(this.store.mediaDir, m.file) : null; }
  thumbPathOf(m) { return m?.thumb ? path.join(this.store.thumbDir, m.thumb) : null; }

  async importFile(srcPath, opts = {}) {
    const type = kindOf(srcPath);
    if (!type) throw new Error('Formato no soportado: ' + path.basename(srcPath));
    const id = uid('m-');
    const ext = path.extname(srcPath).toLowerCase();
    const base = safeName(path.basename(srcPath, ext));
    const file = `${base}-${id.slice(-6)}${ext}`;
    fs.copyFileSync(srcPath, path.join(this.store.mediaDir, file));
    return this._register({ id, type, file, name: opts.name || path.basename(srcPath, ext), ...opts });
  }

  // Copia desde un flujo (p. ej. un video dentro de un .hbac) sin cargarlo entero en memoria
  async importStream(readable, filename, opts = {}) {
    const type = kindOf(filename);
    if (!type) throw new Error('Formato no soportado: ' + filename);
    const id = uid('m-');
    const ext = path.extname(filename).toLowerCase();
    const file = `${safeName(path.basename(filename, ext))}-${id.slice(-6)}${ext}`;
    const dest = path.join(this.store.mediaDir, file);
    await require('stream/promises').pipeline(readable, fs.createWriteStream(dest));
    return this._register({ id, type, file, name: opts.name || path.basename(filename, ext), ...opts });
  }

  async importBuffer(buf, filename, opts = {}) {
    const type = kindOf(filename);
    if (!type) throw new Error('Formato no soportado: ' + filename);
    const id = uid('m-');
    const ext = path.extname(filename).toLowerCase();
    const file = `${safeName(path.basename(filename, ext))}-${id.slice(-6)}${ext}`;
    fs.writeFileSync(path.join(this.store.mediaDir, file), buf);
    return this._register({ id, type, file, name: opts.name || path.basename(filename, ext), ...opts });
  }

  async _register(item) {
    const role = item.role || (item.type === 'audio' ? 'audio' : 'background'); // 'background' | 'logo' | 'audio'
    const rec = { source: 'local', ...item, role, createdAt: Date.now() };
    rec.thumbV = THUMB_VERSION;
    if (rec.type === 'image') rec.thumb = this._imageThumb(rec);
    else if (rec.type === 'video') rec.thumb = await this._videoThumb(rec); // puede quedar null: el renderer la genera
    this.store.upsert('media', rec);
    return rec;
  }

  _imageThumb(rec) {
    try {
      const img = nativeImage.createFromPath(this.pathOf(rec));
      if (img.isEmpty()) return null; // p.ej. WEBP/GIF en algunas plataformas: la UI usa el original
      const size = img.getSize();
      rec.width = size.width; rec.height = size.height;
      // Miniatura sólo para las vistas previas del control: la proyección SIEMPRE usa el archivo original
      const t = img.resize({ width: THUMB_W, quality: 'best' });
      const name = rec.id + '.jpg';
      fs.writeFileSync(path.join(this.store.thumbDir, name), t.toJPEG(88));
      return name;
    } catch { return null; }
  }

  async _videoThumb(rec) {
    try {
      const t = await nativeImage.createThumbnailFromPath(this.pathOf(rec), { width: THUMB_W, height: THUMB_W * 9 / 16 });
      if (t.isEmpty()) return null;
      const name = rec.id + '.jpg';
      fs.writeFileSync(path.join(this.store.thumbDir, name), t.toJPEG(88));
      return name;
    } catch { return null; } // Linux no soporta miniaturas del sistema: lo hace el renderer
  }

  // Regenera en segundo plano las miniaturas viejas (320 px) a 640 px, sin tocar los originales
  async upgradeThumbs() {
    for (const m of this.store.all('media')) {
      if (m.builtin || m.thumbV === THUMB_VERSION || !m.file) continue;
      if (m.type === 'image') { const t = this._imageThumb(m); this.store.upsert('media', { id: m.id, thumb: t || m.thumb, thumbV: THUMB_VERSION, width: m.width, height: m.height }); }
      else if (m.type === 'video') { const t = await this._videoThumb(m); this.store.upsert('media', { id: m.id, thumb: t || null, thumbV: THUMB_VERSION }); }
      await new Promise(r => setTimeout(r, 30)); // no saturar el disco al arrancar
    }
  }

  saveThumbFromDataURL(id, dataURL) {
    const rec = this.store.get('media', id);
    if (!rec) return null;
    const buf = Buffer.from(dataURL.split(',')[1], 'base64');
    const name = rec.id + '.jpg';
    fs.writeFileSync(path.join(this.store.thumbDir, name), buf);
    return this.store.upsert('media', { id, thumb: name });
  }

  remove(id) {
    const rec = this.store.get('media', id);
    if (!rec || rec.builtin) return false;
    for (const p of [this.pathOf(rec), this.thumbPathOf(rec)]) { try { if (p) fs.unlinkSync(p); } catch {} }
    this.store.remove('media', id);
    return true;
  }
}

module.exports = { MediaLibrary, kindOf, IMAGE_EXT, VIDEO_EXT, AUDIO_EXT, UNSUPPORTED_MEDIA_EXT, safeName };
