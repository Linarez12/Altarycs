// Importador de respaldos de Holyrics.
// Holyrics guarda/exporta datos en varios formatos según la versión; este módulo es
// tolerante y reconoce lo que puede, reportando lo que NO pudo leer (nunca descarta en silencio):
//   • "Holyrics File JSON" (Canciones > Exportar): lista de { title, artist, author, key, bpm, lyrics:{ paragraphs:[{description,text}] } }
//   • .mufl (lista de canciones serializada con Java)
//   • .hpls / .hpl (listas de reproducción serializadas con Java) — mejor esfuerzo
//   • .txt (exportación masiva de canciones en texto: "Título: …\nArtista: …\n\nestrofas")
//   • Respaldos .zip y carpetas extraídas (se recorren recursivamente, incluidos zips anidados)
//   • Imágenes y videos del respaldo (fondos) -> biblioteca de medios
// Flujo: analyze() => reporte previo (sin tocar nada)  •  commit() => importa y devuelve reporte final.
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { parseLyrics, norm } = require('../songs');
const { kindOf } = require('../media');

let javaDeser = null;
try { javaDeser = require('java-deserialization'); } catch {}

const MAX_ENTRY = 600 * 1024 * 1024; // ignora archivos gigantes dentro del zip

const HEADER_LINE = /^\s*(t[ií]tulo|title|artista|artist|autor|author|compositor|tom|tono|key|bpm|tempo|ordem|orden|anota[çc][ãa]o|nota|copyright)\s*:\s*(.*)$/i;

function readHeader(text) {
  const lines = String(text || '').split('\n').filter(l => l.trim());
  if (!lines.length || !lines.every(l => HEADER_LINE.test(l))) return null;
  const out = {};
  for (const l of lines) {
    const [, label, value] = HEADER_LINE.exec(l);
    const k = label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const key = { titulo: 'title', title: 'title', artista: 'artist', artist: 'artist', autor: 'author', author: 'author', compositor: 'author', tom: 'key', tono: 'key', key: 'key' }[k] || k;
    out[key] = value.trim();
  }
  return out;
}

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// ---- Holyrics File JSON ----
function isHolyricsJson(data) {
  return (Array.isArray(data) ? data : [data]).some(s => s && typeof s.title === 'string' && (Array.isArray(s.lyrics?.paragraphs) || typeof s.lyrics === 'string'));
}

function songFromHolyrics(s) {
  let sections = [];
  let head = null;
  if (Array.isArray(s.lyrics?.paragraphs)) {
    const paras = s.lyrics.paragraphs.map(p => ({ text: String(p?.text ?? '').replace(/\r/g, '').trim(), desc: clean(p?.description) }));
    head = readHeader(paras[0]?.text);
    if (head) paras.shift();
    let verse = 0;
    const byLabel = new Map();
    for (const p of paras) {
      if (!p.text) continue;
      // El párrafo puede traer su propia etiqueta en la primera línea: "[Coro]"
      const parsed = parseLyrics(p.text);
      for (const sec of parsed) {
        let label = p.desc || (/^Verso \d+$/.test(sec.label) ? '' : sec.label);
        if (!label) label = `Verso ${++verse}`;
        if (byLabel.has(label.toLowerCase()) && byLabel.get(label.toLowerCase()) !== sec.text && !p.desc) label = `Verso ${++verse}`;
        byLabel.set(label.toLowerCase(), sec.text);
        sections.push({ label, text: sec.text });
      }
    }
  } else if (typeof s.lyrics === 'string') {
    const blocks = s.lyrics.replace(/\r/g, '').split(/\n\s*\n/);
    head = readHeader(blocks[0]);
    sections = parseLyrics(head ? blocks.slice(1).join('\n\n') : s.lyrics);
  }
  const title = clean(head?.title) || clean(s.title) || clean(s.name);
  if (!title || !sections.length) return null;
  return {
    title,
    artist: clean(s.artist) || clean(head?.artist) || clean(s.author) || clean(head?.author),
    author: clean(s.author) || clean(head?.author),
    key: clean(s.key) || clean(head?.key),
    bpm: Number(s.bpm) > 0 ? Number(s.bpm) : undefined,
    copyright: clean(s.copyright) || undefined,
    notes: clean(s.note) || undefined,
    sections,
    holyricsId: s.id ? String(s.id) : undefined
  };
}

// ---- .txt ----
function songFromTxt(text, filename) {
  const t = String(text).replace(/^﻿/, '').replace(/\r/g, '');
  const blocks = t.split(/\n\s*\n/);
  const head = readHeader(blocks[0]);
  const body = head ? blocks.slice(1).join('\n\n') : t;
  const sections = parseLyrics(body);
  let title = head?.title;
  let artist = head?.artist || '';
  if (!title) { // "Título (Artista).txt"
    const base = path.basename(filename).replace(/\.txt$/i, '');
    const m = base.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
    title = m ? m[1] : base; artist = artist || (m ? m[2] : '');
  }
  if (!sections.length) return null;
  return { title: clean(title), artist: clean(artist), key: head?.key || '', sections };
}

// ---- Serialización Java (.mufl / .hpls) ----
function walkJava(root, visit, seen = new Set(), depth = 0) {
  if (!root || typeof root !== 'object' || seen.has(root) || depth > 40) return;
  seen.add(root);
  visit(root);
  const kids = [];
  if (Array.isArray(root)) kids.push(...root);
  else {
    for (const k of Object.keys(root)) kids.push(root[k]);
    for (const k of ['list', 'obj', '@']) if (root[k]) kids.push(root[k]);
    if (root.map instanceof Map) kids.push(...root.map.values());
    if (root.set instanceof Set) kids.push(...root.set);
    if (root.extends) for (const v of Object.values(root.extends)) kids.push(v);
  }
  for (const k of kids) walkJava(k, visit, seen, depth + 1);
}

function fromJava(buf) {
  if (!javaDeser) throw new Error('Lector de archivos Java no disponible');
  const objs = javaDeser.parse(buf);
  const songs = []; const titles = [];
  walkJava(objs, o => {
    if (Array.isArray(o)) return;
    const title = typeof o.title === 'string' ? o.title : (typeof o.name === 'string' && typeof o.lyrics === 'string' ? o.name : null);
    if (!title) return;
    if (typeof o.lyrics === 'string' && o.lyrics.trim()) {
      const sections = parseLyrics(o.lyrics);
      if (sections.length) songs.push({ title: clean(title), artist: clean(o.artist) || clean(o.author), key: clean(o.key), sections });
    } else titles.push(clean(title));
  });
  return { songs, titles };
}

// ---- Analizador principal ----
class HolyricsImporter {
  constructor() { this.reset(); }
  reset() {
    this.result = { songs: [], playlists: [], media: [], bibles: [], unknown: [], warnings: [], files: 0 };
  }

  async analyze(paths) {
    this.reset();
    for (const p of paths) await this._visitPath(p);
    // Duplicados dentro del propio respaldo
    const seen = new Map();
    this.result.songs = this.result.songs.filter(s => {
      const k = norm(s.title) + '|' + norm(s.artist);
      if (seen.has(k)) return false; seen.set(k, true); return true;
    });
    return this.summary();
  }

  summary(existingSongs = []) {
    const r = this.result;
    const have = new Set(existingSongs.map(s => norm(s.title) + '|' + norm(s.artist)));
    return {
      files: r.files,
      songs: r.songs.length,
      duplicates: r.songs.filter(s => have.has(norm(s.title) + '|' + norm(s.artist))).length,
      playlists: r.playlists.length,
      media: r.media.length,
      mediaImages: r.media.filter(m => m.kind === 'image').length,
      mediaVideos: r.media.filter(m => m.kind === 'video').length,
      unknown: r.unknown.slice(0, 200),
      unknownCount: r.unknown.length,
      warnings: r.warnings.slice(0, 200),
      sample: r.songs.slice(0, 12).map(s => ({ title: s.title, artist: s.artist, sections: s.sections.length }))
    };
  }

  async _visitPath(p) {
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      for (const f of fs.readdirSync(p)) await this._visitPath(path.join(p, f));
      return;
    }
    if (st.size > MAX_ENTRY) { this.result.warnings.push(`Archivo demasiado grande, omitido: ${path.basename(p)}`); return; }
    const kind = kindOf(p);
    if (kind) { this.result.files++; this.result.media.push({ kind, name: path.basename(p), path: p }); return; }
    await this._visitBuffer(fs.readFileSync(p), p);
  }

  async _visitBuffer(buf, name, zipSource) {
    const ext = path.extname(name).toLowerCase();
    const base = path.basename(name);
    this.result.files++;
    try {
      if (ext === '.zip' || ext === '.hbac' || ext === '.bkp' || (buf[0] === 0x50 && buf[1] === 0x4b)) {
        const zip = new AdmZip(buf);
        for (const e of zip.getEntries()) {
          if (e.isDirectory) continue;
          if (e.header.size > MAX_ENTRY) { this.result.warnings.push(`Omitido (muy grande): ${e.entryName}`); continue; }
          const k = kindOf(e.entryName);
          if (k) { this.result.files++; this.result.media.push({ kind: k, name: path.basename(e.entryName), zipEntry: e.entryName, zipBuf: buf }); continue; }
          await this._visitBuffer(e.getData(), e.entryName, name);
        }
        return;
      }
      if (ext === '.json' || buf.slice(0, 1).toString() === '[' || buf.slice(0, 1).toString() === '{') {
        const data = JSON.parse(buf.toString('utf8').replace(/^﻿/, ''));
        if (isHolyricsJson(data)) {
          let bad = 0;
          for (const s of Array.isArray(data) ? data : [data]) { const song = songFromHolyrics(s); if (song) this.result.songs.push(song); else bad++; }
          if (bad) this.result.warnings.push(`${bad} canción(es) sin letra en ${base} (no se importan)`);
          return;
        }
        // Lista de reproducción en JSON: { title|name, items|musics: [...] }
        const items = data.items || data.musics || data.media_playlist;
        if (Array.isArray(items)) {
          this.result.playlists.push({ name: clean(data.name || data.title) || base, titles: items.map(i => clean(i.title || i.name)).filter(Boolean) });
          return;
        }
        this.result.unknown.push(`${name} (JSON con estructura desconocida)`);
        return;
      }
      if (ext === '.txt') {
        const song = songFromTxt(buf.toString('utf8'), name);
        if (song) this.result.songs.push(song); else this.result.unknown.push(`${name} (texto vacío)`);
        return;
      }
      if (ext === '.mufl' || ext === '.hpls' || ext === '.hpl' || ext === '.mus' || (buf[0] === 0xac && buf[1] === 0xed)) {
        const { songs, titles } = fromJava(buf);
        this.result.songs.push(...songs);
        if ((ext === '.hpls' || ext === '.hpl' || !songs.length) && titles.length)
          this.result.playlists.push({ name: base.replace(/\.[^.]+$/, ''), titles: [...new Set([...titles, ...songs.map(s => s.title)])] });
        if (!songs.length && !titles.length) this.result.unknown.push(`${name} (serializado Java sin canciones reconocibles)`);
        return;
      }
      this.result.unknown.push(name + (zipSource ? '' : ''));
    } catch (e) {
      this.result.warnings.push(`No se pudo leer ${base}: ${e.message}`);
    }
  }

  // Importa a la base de datos. mode: 'skip' | 'rename' | 'replace' para canciones duplicadas.
  async commit({ store, media, mode = 'skip', importMedia = true, importPlaylists = true, group = 'Holyrics' }) {
    const r = this.result;
    const report = { songsImported: 0, songsSkipped: 0, songsReplaced: 0, playlistsImported: 0, mediaImported: 0, mediaFailed: 0, missingInPlaylists: 0, warnings: [...r.warnings] };
    const index = new Map(store.all('songs').map(s => [norm(s.title) + '|' + norm(s.artist), s]));
    const titleIndex = new Map();
    for (const s of r.songs) {
      const k = norm(s.title) + '|' + norm(s.artist);
      const exists = index.get(k);
      let saved;
      if (exists && mode === 'skip') { report.songsSkipped++; titleIndex.set(norm(s.title), exists.id); continue; }
      if (exists && mode === 'replace') { saved = store.upsert('songs', { ...exists, ...s, id: exists.id }); report.songsReplaced++; }
      else saved = store.upsert('songs', { ...s, title: exists ? `${s.title} (Holyrics)` : s.title, group: s.group || group, tags: ['holyrics'] });
      report.songsImported++;
      titleIndex.set(norm(s.title), saved.id);
    }
    for (const s of store.all('songs')) if (!titleIndex.has(norm(s.title))) titleIndex.set(norm(s.title), s.id);
    if (importPlaylists) for (const pl of r.playlists) {
      const items = [];
      for (const t of pl.titles) {
        const id = titleIndex.get(norm(t));
        if (id) items.push({ id: 'it' + Math.random().toString(36).slice(2, 9), type: 'song', refId: id });
        else report.missingInPlaylists++;
      }
      store.upsert('playlists', { name: pl.name + ' (Holyrics)', date: new Date().toISOString().slice(0, 10), items });
      report.playlistsImported++;
    }
    if (importMedia) {
      const zipCache = new Map();
      for (const m of r.media) {
        try {
          if (m.path) await media.importFile(m.path, { source: 'holyrics' });
          else {
            let zip = zipCache.get(m.zipBuf);
            if (!zip) { zip = new AdmZip(m.zipBuf); zipCache.set(m.zipBuf, zip); }
            await media.importBuffer(zip.getEntry(m.zipEntry).getData(), m.name, { source: 'holyrics' });
          }
          report.mediaImported++;
        } catch (e) { report.mediaFailed++; report.warnings.push(`Medio no importado: ${m.name} (${e.message})`); }
      }
    }
    report.unknown = r.unknown.slice(0, 200);
    report.unknownCount = r.unknown.length;
    this.reset(); // libera memoria (buffers de zip)
    return report;
  }
}

module.exports = { HolyricsImporter, songFromHolyrics, songFromTxt, fromJava, isHolyricsJson };
