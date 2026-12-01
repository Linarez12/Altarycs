// Importador de respaldos de Holyrics.
//
// Holyrics guarda su respaldo completo como .hbac (Herramientas > Copia de seguridad > Archivo > Guardar).
// Su estructura interna no está documentada públicamente y cambia entre versiones, así que este
// lector NO depende de nombres de carpeta: abre el contenedor y reconoce cada archivo por su
// contenido ("bytes mágicos"), sin importar la extensión:
//   • ZIP (incl. .hbac/.zip/.bkp y zips anidados)  • GZIP  • TAR
//   • SQLite (busca tablas con canciones, letras o versículos; también JSON guardado en columnas)
//   • Serialización Java (.mufl, .hpls y objetos internos de Holyrics)
//   • JSON: "Holyrics File JSON" (lyrics.paragraphs) y el modelo actual de Holyrics (slides, order,
//     translations, key, bpm, time_sig, groups, tags…), listas, Biblias en JSON
//   • XML: OpenLyrics, Biblias Zefania/OpenSong   • TXT de canciones
//   • Imágenes, videos y audios -> biblioteca de medios (copiados por flujo, sin llenar la RAM)
// Todo lo que no se reconoce queda en el reporte, y se puede exportar un diagnóstico.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { parseLyrics, norm } = require('../songs');
const { kindOf, UNSUPPORTED_MEDIA_EXT } = require('../media');

let javaDeser = null; try { javaDeser = require('java-deserialization'); } catch {}
let yauzl = null; try { yauzl = require('yauzl'); } catch {}
let sqlJsPromise = null;
const sqlJs = () => (sqlJsPromise = sqlJsPromise || require('sql.js')());

// Numeración de libros de los módulos MyBible (.SQLite3), muy usados como Biblias en Holyrics
const MYBIBLE = new Map([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 190, 220, 230, 240, 250, 260, 290, 300, 310, 330, 340, 350, 360, 370, 380, 390, 400, 410, 420, 430, 440, 450, 460,
  470, 480, 490, 500, 510, 520, 530, 540, 550, 560, 570, 580, 590, 600, 610, 620, 630, 640, 650, 660, 670, 680, 690, 700, 710, 720, 730].map((n, i) => [n, i]));
const MAX_TEXT_ENTRY = 300 * 1024 * 1024;   // archivos de datos que se leen a memoria
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const cleanMulti = s => String(s ?? '').replace(/\r/g, '').replace(/ /g, ' ').replace(/[ \t]+$/gm, '').trim();

// ---------- Cifrado de Holyrics 2.x ----------
// Holyrics cifra sus datos con AES-128-CBC (IV fijo "AAAA…"); la clave son los primeros 16 caracteres
// del SHA-256 (hex en mayúsculas) de una frase fija según el tipo de archivo:
//   • canciones de files/database.db (texto base64) -> objeto Java "Music"
//   • Biblias .bib                                   -> JSON comprimido con zlib
//   • configuraciones .hly (equipo, historial…)      -> objetos Java
const crypto = require('crypto');
const HL_KEYS = { obj: '$%#@keyOBJ*&¨123', bib: '$%#@keyOBJ*&¨bib', file: '&p4ssS3sp' };
const HL_IV = Buffer.from('AAAAAAAAAAAAAAAA');
const hlKeyCache = new Map();
function hlKey(name) {
  if (!hlKeyCache.has(name)) hlKeyCache.set(name, Buffer.from(crypto.createHash('sha256').update(HL_KEYS[name], 'utf8').digest('hex').toUpperCase().slice(0, 16), 'utf8'));
  return hlKeyCache.get(name);
}
function hlDecrypt(buf, name, { partial = false } = {}) {
  const d = crypto.createDecipheriv('aes-128-cbc', hlKey(name), HL_IV);
  if (partial) { d.setAutoPadding(false); return d.update(buf.subarray(0, buf.length - (buf.length % 16))); }
  return Buffer.concat([d.update(buf), d.final()]);
}
// Prueba las claves conocidas; devuelve { buf, key, type } si el resultado tiene sentido
function hlTryDecrypt(buf, keys = ['obj', 'file', 'bib']) {
  if (!buf || buf.length < 16 || buf.length % 16) return null;
  for (const k of keys) {
    try {
      const head = hlDecrypt(buf.subarray(0, 32), k, { partial: true });
      const isJava = head[0] === 0xac && head[1] === 0xed;
      const isZlib = head[0] === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(head[1]);
      if (!isJava && !isZlib) continue;
      const out = hlDecrypt(buf, k);
      return { buf: isZlib ? zlib.inflateSync(out) : out, key: k, type: isJava ? 'java' : 'zlib' };
    } catch {}
  }
  return null;
}
// Valor de texto en base64 (columna "music" de database.db)
function hlDecodeB64(v) {
  if (typeof v !== 'string' || v.length < 24 || !/^[A-Za-z0-9+/=\r\n]+$/.test(v)) return null;
  return hlTryDecrypt(Buffer.from(v, 'base64'), ['obj', 'file']);
}
// Sólo la cabecera de una Biblia .bib: nombre, idioma y abreviatura (sin descomprimir todo)
function hlBibMeta(head) {
  try {
    const dec = hlDecrypt(head, 'bib', { partial: true });
    if (dec[0] !== 0x78) return null;
    const txt = zlib.inflateSync(dec, { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('utf8').slice(0, 4000);
    const pick = k => { const m = new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(txt); if (!m) return ''; try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; } };
    return { version: pick('version'), language: pick('language'), abbrev: pick('abbrev') };
  } catch { return null; }
}
const LANGS = { 'español': 'es', espanol: 'es', spanish: 'es', english: 'en', 'inglés': 'en', 'português': 'pt', portugues: 'pt', portuguese: 'pt', 'українська': 'uk', ukrainian: 'uk' };
function langOf(language, abbrev) {
  const l = LANGS[String(language || '').toLowerCase().trim()];
  if (l) return l;
  const m = /^([a-z]{2})[_-]/i.exec(abbrev || '');
  return m ? m[1].toLowerCase() : 'es';
}
// Biblia .bib completa -> { name, abbr, lang, books[66][cap][vers] }
function bibleFromHolyricsBib(buf, fallbackName = '') {
  const dec = hlTryDecrypt(buf, ['bib']);
  if (!dec) throw new Error('no se pudo descifrar');
  const j = JSON.parse(dec.buf.toString('utf8').replace(/^﻿/, ''));
  const verses = Array.isArray(j.verses) ? j.verses : [];
  if (!verses.length) throw new Error('Biblia sin versículos');
  const books = [];
  for (const v of verses) {
    const b = Number(v.book) - 1, c = Number(v.chapter) - 1, n = Number(v.verse) - 1;
    if (!(b >= 0 && b < 66 && c >= 0 && n >= 0)) continue;
    const ch = ((books[b] = books[b] || [])[c] = books[b][c] || []);
    ch[n] = stripStyled(v.content ?? v.text ?? '');
  }
  const abbrev = String(j.abbrev || fallbackName || '');
  const short = (abbrev.split(/[_-]/).pop() || abbrev).toUpperCase().slice(0, 10);
  return { name: clean(j.version) || short || 'Biblia de Holyrics', abbr: short, lang: langOf(j.language, abbrev), books };
}
// Long de Java ({low, high}) -> texto
function javaLong(v) {
  if (v == null) return undefined;
  if (typeof v === 'object' && 'low' in v && 'high' in v) return ((BigInt(v.high) << 32n) | BigInt(v.low >>> 0)).toString();
  if (typeof v === 'object' && 'value' in v) return javaLong(v.value);
  return String(v);
}
const javaNum = v => (v && typeof v === 'object' && 'value' in v ? Number(v.value) : Number(v));

// Letra en texto plano donde Holyrics repite estrofas completas: agrupa las repetidas
// (la más repetida se vuelve "Coro") y arma el orden de presentación.
function collapseRepeats(secs) {
  const keyOf = s => String(s.text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const AUTO = /^Verso \d+$/;
  const groups = new Map(); const seq = [];
  for (const s of secs) {
    const k = keyOf(s) + '|' + (s.translation || '');
    if (!groups.has(k)) groups.set(k, { sec: { ...s }, count: 0, auto: AUTO.test(s.label) });
    const g = groups.get(k);
    g.count++;
    if (g.auto && !AUTO.test(s.label)) { g.sec.label = s.label; g.auto = false; }
    seq.push(g);
  }
  const list = [...groups.values()];
  if (list.length === secs.length) return { sections: secs, order: null, seq: secs.map(s => s.label) };
  if (!list.some(g => !g.auto && /^coro/i.test(g.sec.label))) {
    const max = Math.max(0, ...list.filter(g => g.auto).map(g => g.count));
    if (max >= 2) { const g = list.find(x => x.auto && x.count === max); g.sec.label = 'Coro'; g.auto = false; }
  }
  let v = 0;
  for (const g of list) if (g.auto) g.sec.label = `Verso ${++v}`;
  const used = new Set();
  for (const g of list) { const base = g.sec.label; let l = base, n = 2; while (used.has(l.toLowerCase())) l = `${base} ${n++}`; g.sec.label = l; used.add(l.toLowerCase()); }
  const labels = seq.map(g => g.sec.label);
  return { sections: list.map(g => g.sec), order: labels, seq: labels };
}

// ---------- Detección por contenido ----------
function sniff(buf, name = '') {
  if (!buf || buf.length < 2) return 'empty';
  if (buf[0] === 0x50 && buf[1] === 0x4b) return 'zip';
  if (buf[0] === 0x1f && buf[1] === 0x8b) return 'gzip';
  if (buf[0] === 0xac && buf[1] === 0xed) return 'java';
  if (buf.length > 16 && buf.slice(0, 15).toString() === 'SQLite format 3') return 'sqlite';
  if (buf.length > 262 && buf.slice(257, 262).toString() === 'ustar') return 'tar';
  const head = buf.slice(0, 400).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (head[0] === '{' || head[0] === '[') return 'json';
  if (head.startsWith('<')) return 'xml';
  const ext = path.extname(name).toLowerCase();
  if (ext === '.txt' || ext === '.lyrics') return 'txt';
  if (kindOf(name)) return kindOf(name);
  if (UNSUPPORTED_MEDIA_EXT.includes(ext)) return 'unsupported-media';
  // ¿texto plano?
  const sample = buf.slice(0, 2000);
  const bin = [...sample].filter(b => b === 0 || (b < 9)).length;
  return bin ? 'binary' : 'text';
}

// Medios reconocidos por su contenido (Holyrics guarda imágenes como ".arquivo" sin extensión real)
function mediaMagic(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { kind: 'image', ext: '.jpg' };
  if (buf[0] === 0x89 && buf.slice(1, 4).toString() === 'PNG') return { kind: 'image', ext: '.png' };
  if (buf.slice(0, 3).toString() === 'GIF') return { kind: 'image', ext: '.gif' };
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return { kind: 'image', ext: '.webp' };
  if (buf.slice(4, 8).toString() === 'ftyp') return { kind: 'video', ext: '.mp4' };
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return { kind: 'video', ext: '.webm' };
  if (buf.slice(0, 3).toString() === 'ID3') return { kind: 'audio', ext: '.mp3' };
  return null;
}

// Archivos internos de Holyrics que no hay que importar (cachés, copias de recuperación, el
// propio programa, plugins…). Se cuentan aparte para que el reporte no se llene de "no reconocidos".
const INTERNAL = [
  /(^|\/)cache-theme-bg\//i, /(^|\/)my-videos-img\//i, /(^|\/)recovery-files\//i, /(^|\/)set_hly_bkps\//i,
  /\.class$/i, /(^|\/)META-INF\//i, /\/com\/limagiran\//i, /\.tmp(\/|$)/i, /(^|\/)ffmpeg(\.exe)?$/i, /\.(exe|dll|jar|so|dylib)$/i,
  /(^|\/)thumbs?(_bkp)?\.db$/i, /thumbCache\d*\.hly$/i, /_hash\.dat$/i, /\.update$/i, /(^|\/)updates\.dat$/i, /(^|\/)backup_bib\//i,
  /\.properties$/i, /(^|\/)hotkeyProfile\.hly$/i
];
const isInternal = name => INTERNAL.some(re => re.test(name));

// Holyrics guarda varios archivos .hly en formatos propios: probamos las codificaciones más comunes
function tryDecodeVariants(buf) {
  const out = [];
  const push = (label, b) => { if (b && b.length) out.push({ label, buf: b }); };
  try { push('gzip', zlib.gunzipSync(buf)); } catch {}
  try { push('zlib', zlib.inflateSync(buf)); } catch {}
  try { push('deflate', zlib.inflateRawSync(buf)); } catch {}
  if (buf.length > 4 && buf[1] === 0 && buf[3] === 0) push('utf16le', Buffer.from(buf.toString('utf16le'), 'utf8'));
  if (buf.length > 4 && buf[0] === 0 && buf[2] === 0) { const sw = Buffer.from(buf); sw.swap16(); push('utf16be', Buffer.from(sw.toString('utf16le'), 'utf8')); }
  const txt = buf.toString('latin1').trim();
  if (/^[A-Za-z0-9+/=\r\n]{40,}$/.test(txt)) { try { push('base64', Buffer.from(txt, 'base64')); } catch {} }
  return out;
}

const hex = (buf, n = 16) => [...buf.slice(0, n)].map(b => b.toString(16).padStart(2, '0')).join(' ');

// ---------- Cabecera "Título: …" de Holyrics ----------
const HEADER_LINE = /^\s*(t[ií]tulo|title|artista|artist|autor|author|compositor|tom|tono|key|bpm|tempo|ordem|orden|anota[çc][ãa]o|nota|copyright)\s*:\s*(.*)$/i;
function readHeader(text) {
  const lines = String(text || '').split('\n').filter(l => l.trim());
  if (!lines.length || !lines.every(l => HEADER_LINE.test(l))) return null;
  const out = {};
  for (const l of lines) {
    const [, label, value] = HEADER_LINE.exec(l);
    const k = label.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    out[{ titulo: 'title', title: 'title', artista: 'artist', artist: 'artist', autor: 'author', author: 'author', compositor: 'author', tom: 'key', tono: 'key', key: 'key' }[k] || k] = value.trim();
  }
  return out;
}

// Quita formato enriquecido de Holyrics (<b>, <i>, <color>…) y deja texto plano
function stripStyled(t) {
  return cleanMulti(String(t ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
}

// ---------- Canción desde cualquier objeto con "forma de canción" ----------
function songFromAny(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const title0 = o.title ?? o.titulo ?? o.name ?? o.nome ?? o.music_title;
  if (typeof title0 !== 'string' || !title0.trim()) return null;
  let sections = [];
  let head = null;
  let order = null;
  const slides = Array.isArray(o.slides) ? o.slides : Array.isArray(o.paragraphs) ? o.paragraphs : Array.isArray(o.lyrics?.paragraphs) ? o.lyrics.paragraphs : null;

  if (slides && slides.some(s => s && (typeof s === 'string' || s.text || s.styled_text || s.content))) {
    const raw = slides.map(s => typeof s === 'string' ? { text: stripStyled(s), desc: '' } : {
      text: stripStyled(s.text ?? s.content ?? s.styled_text ?? ''),
      desc: clean(s.slide_description ?? s.description ?? s.label ?? ''),
      tr: s.translations && typeof s.translations === 'object' ? Object.values(s.translations).find(v => typeof v === 'string' && v.trim()) : null
    });
    head = readHeader(raw[0]?.text);
    if (head) raw.shift();
    let verse = 0;
    const indexLabel = [];
    const used = new Map();
    raw.forEach((p, i) => {
      if (!p.text) { indexLabel[i] = null; return; }
      let label = p.desc;
      let text = p.text;
      const parsed = parseLyrics(p.text);
      if (parsed.length === 1 && !/^Verso \d+$/.test(parsed[0].label)) { label = label || parsed[0].label; text = parsed[0].text; }
      const vm = /^(verso|verse|estrofa|stanza)\s*(\d+)$/i.exec(label);
      if (vm) verse = Math.max(verse, Number(vm[2]));
      if (!label) label = `Verso ${++verse}`;
      if (used.has(label.toLowerCase()) && used.get(label.toLowerCase()) !== text) { let n = 2; while (used.has(`${label} ${n}`.toLowerCase())) n++; label = `${label} ${n}`; }
      if (!used.has(label.toLowerCase())) { used.set(label.toLowerCase(), text); sections.push({ label, text, ...(p.tr ? { translation: stripStyled(p.tr) } : {}) }); }
      indexLabel[i] = label;
    });
    // "order": "1,2,1,3" (índices desde 1) -> etiquetas
    if (typeof o.order === 'string' && /\d/.test(o.order)) {
      const off = head ? 1 : 0;
      order = o.order.split(',').map(x => indexLabel[Number(x.trim()) - 1 - off]).filter(Boolean);
      if (order.length < 2) order = null;
    }
  } else {
    const txt = typeof o.lyrics === 'string' ? o.lyrics : typeof o.letra === 'string' ? o.letra : typeof o.text === 'string' ? o.text : typeof o.content === 'string' ? o.content : '';
    if (!txt.trim()) return null;
    const blocks = stripStyled(txt).split(/\n\s*\n/);
    head = readHeader(blocks[0]);
    const collapsed = collapseRepeats(parseLyrics(head ? blocks.slice(1).join('\n\n') : blocks.join('\n\n')));
    sections = collapsed.sections;
    order = collapsed.order;
    // Orden propio de Holyrics (lista de números de estrofa), si la canción lo trae
    const ordList = Array.isArray(o.order) ? o.order : Array.isArray(o.order?.list) ? o.order.list : null;
    if (ordList && ordList.length) {
      const nums = ordList.map(javaNum).filter(n => Number.isFinite(n));
      const base = nums.length && Math.min(...nums) === 0 ? 0 : 1;
      const mapped = nums.map(n => collapsed.seq[n - base]).filter(Boolean);
      if (mapped.length >= 2) order = mapped;
    }
    if (order && order.length < 2) order = null;
  }
  const title = clean(head?.title) || clean(title0);
  if (!title || !sections.length) return null;
  const groups = Array.isArray(o.groups) ? o.groups.map(g => clean(g?.name ?? g)).filter(Boolean) : [];
  const tags = Array.isArray(o.tags) ? o.tags.map(clean).filter(Boolean) : [];
  return {
    title,
    artist: clean(o.artist) || clean(head?.artist) || clean(o.author) || clean(head?.author),
    author: clean(o.author) || clean(head?.author) || undefined,
    key: clean(o.key) || clean(head?.key) || '',
    bpm: Number(o.bpm) > 0 ? Number(o.bpm) : undefined,
    timeSig: clean(o.time_sig) || undefined,
    copyright: clean(o.copyright) || undefined,
    notes: stripStyled(o.note ?? o.notes ?? '') || undefined,
    group: groups[0] || undefined,
    tags: ['holyrics', ...tags],
    order: order || undefined,
    sections,
    holyricsId: o.id != null ? javaLong(o.id) : undefined
  };
}

const songFromHolyrics = songFromAny; // compatibilidad

function looksLikeSong(o) {
  return o && typeof o === 'object' && !Array.isArray(o) && typeof (o.title ?? o.titulo ?? o.name ?? o.nome) === 'string' &&
    (Array.isArray(o.slides) || Array.isArray(o.paragraphs) || Array.isArray(o.lyrics?.paragraphs) || typeof o.lyrics === 'string' || typeof o.letra === 'string');
}
function isHolyricsJson(data) { return (Array.isArray(data) ? data : [data]).some(looksLikeSong); }

// ---------- .txt ----------
function songFromTxt(text, filename) {
  const t = String(text).replace(/^\uFEFF/, '').replace(/\r/g, '');
  const blocks = t.split(/\n\s*\n/);
  const head = readHeader(blocks[0]);
  const sections = parseLyrics(head ? blocks.slice(1).join('\n\n') : t);
  let title = head?.title, artist = head?.artist || '';
  if (!title) {
    const base = path.basename(filename).replace(/\.[^.]+$/, '');
    const m = base.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
    title = m ? m[1] : base; artist = artist || (m ? m[2] : '');
  }
  if (!sections.length) return null;
  return { title: clean(title), artist: clean(artist), key: head?.key || '', sections, tags: ['holyrics'] };
}

// ---------- Recorrido genérico de objetos (Java y JSON) ----------
function walk(root, visit, seen = new Set(), depth = 0) {
  if (!root || typeof root !== 'object' || seen.has(root) || depth > 60) return;
  seen.add(root);
  if (visit(root) === false) return; // false = no bajar más (ya se reconoció)
  const kids = [];
  if (Array.isArray(root)) kids.push(...root);
  else {
    for (const k of Object.keys(root)) kids.push(root[k]);
    if (root.map instanceof Map) kids.push(...root.map.keys(), ...root.map.values());
    if (root.set instanceof Set) kids.push(...root.set);
    if (root.list) kids.push(root.list);
    if (root.extends) for (const v of Object.values(root.extends)) kids.push(v);
  }
  for (const k of kids) walk(k, visit, seen, depth + 1);
}

// Java: los objetos de Holyrics tienen campos como title/artist/lyrics/slides/paragraphs
function fromJava(buf) {
  if (!javaDeser) throw new Error('Lector de archivos Java no disponible');
  const objs = javaDeser.parse(buf);
  const songs = []; const titles = [];
  walk(objs, o => {
    if (Array.isArray(o)) return;
    const norm1 = javaToPlain(o);
    if (looksLikeSong(norm1)) { const s = songFromAny(norm1); if (s) { songs.push(s); return false; } }
    if (typeof o.title === 'string' && o.title.trim()) titles.push(clean(o.title));
  });
  return { songs, titles };
}
// Convierte listas/mapas Java a JS simple (sólo un nivel, suficiente para reconocer canciones)
function javaToPlain(o) {
  const out = { ...o };
  for (const [k, v] of Object.entries(o)) {
    if (v && typeof v === 'object') {
      if (Array.isArray(v.list)) out[k] = v.list.map(x => (x && typeof x === 'object' ? javaToPlain(x) : x));
      else if (Array.isArray(v)) out[k] = v.map(x => (x && typeof x === 'object' && !Array.isArray(x) ? { ...x } : x));
    }
  }
  return out;
}

// ---------- TAR (lectura simple en memoria) ----------
function* tarEntries(buf) {
  let off = 0;
  while (off + 512 <= buf.length) {
    const name = buf.slice(off, off + 100).toString().replace(/\0.*$/s, '');
    if (!name) break;
    const size = parseInt(buf.slice(off + 124, off + 136).toString().replace(/\0.*$/s, '').trim() || '0', 8);
    const type = String.fromCharCode(buf[off + 156] || 48);
    const prefix = buf.slice(off + 345, off + 500).toString().replace(/\0.*$/s, '');
    const data = buf.slice(off + 512, off + 512 + size);
    if (type === '0' || type === '\0') yield { name: prefix ? prefix + '/' + name : name, data };
    off += 512 + Math.ceil(size / 512) * 512;
  }
}

// ---------- Importador ----------
class HolyricsImporter {
  constructor() { this.reset(); }
  reset() {
    this.result = { songs: [], playlists: [], media: [], bibles: [], unknown: [], warnings: [], files: 0, entries: [], containers: [],
      internal: 0, internalBytes: 0, holyricsBibles: [], dupMedia: 0, schemas: [], samples: [] };
    this._mediaKeys = new Set();
    this._zipFiles = new Set();
  }

  log(name, size, kind, note = '') { if (this.result.entries.length < 20000) this.result.entries.push({ name, size, kind, note }); }

  async analyze(paths) {
    this.reset();
    for (const p of paths) await this._visitPath(p);
    const seen = new Set();
    this.result.songs = this.result.songs.filter(s => { const k = s.holyricsId ? 'id:' + s.holyricsId : norm(s.title) + '|' + norm(s.artist); if (seen.has(k)) return false; seen.add(k); return true; });
    return this.summary();
  }

  summary(existingSongs = []) {
    const r = this.result;
    const have = new Set(existingSongs.map(s => norm(s.title) + '|' + norm(s.artist)));
    return {
      files: r.files, containers: r.containers,
      songs: r.songs.length,
      duplicates: r.songs.filter(s => have.has(norm(s.title) + '|' + norm(s.artist))).length,
      playlists: r.playlists.length,
      bibles: r.bibles.map(b => ({ name: b.name, books: b.books.filter(x => x && x.length).length })),
      media: r.media.length,
      mediaImages: r.media.filter(m => m.kind === 'image').length,
      mediaVideos: r.media.filter(m => m.kind === 'video').length,
      mediaAudios: r.media.filter(m => m.kind === 'audio').length,
      videoBytes: r.media.filter(m => m.kind === 'video').reduce((a, m) => a + (m.size || 0), 0),
      internal: r.internal, dupMedia: r.dupMedia,
      holyricsBibles: [...r.holyricsBibles].sort((a, b) => (a.lang === 'es' ? 0 : 1) - (b.lang === 'es' ? 0 : 1) || String(a.lang).localeCompare(b.lang) || String(a.name).localeCompare(b.name, 'es')).map(b => ({ key: b.key, name: b.name, lang: b.lang, abbr: (String(b.abbrev || b.file).split(/[_-]/).pop() || '').toUpperCase(), size: b.size })),
      canSample: r.samples.length > 0,
      unknown: r.unknown.slice(0, 200), unknownCount: r.unknown.length,
      warnings: r.warnings.slice(0, 200),
      sample: r.songs.slice(0, 12).map(s => ({ title: s.title, artist: s.artist, sections: s.sections.length }))
    };
  }

  // Texto con todo lo que se encontró, para soporte técnico
  diagnostic() {
    const r = this.result;
    const lines = [`Altarycs — diagnóstico de respaldo de Holyrics (${new Date().toISOString()})`, `Contenedores: ${r.containers.join(', ') || '—'}`,
      `Canciones: ${r.songs.length} • Listas: ${r.playlists.length} • Biblias: ${r.bibles.length} • Medios: ${r.media.length} • No reconocidos: ${r.unknown.length}`, '', 'ARCHIVOS:'];
    lines.splice(3, 0, `Internos de Holyrics omitidos: ${r.internal} • Medios duplicados omitidos: ${r.dupMedia} • Biblias propias de Holyrics (.bib): ${r.holyricsBibles.length}`);
    if (r.schemas.length) { lines.push('ESTRUCTURA DE BASES SQLITE:'); for (const sc of r.schemas) lines.push(`  ${sc}`); lines.push(''); lines.push('ARCHIVOS:'); }
    for (const e of r.entries) lines.push(`${e.kind.padEnd(16)} ${String(e.size).padStart(11)}  ${e.name}${e.note ? '  — ' + e.note : ''}`);
    if (r.warnings.length) lines.push('', 'AVISOS:', ...r.warnings);
    return lines.join('\n');
  }

  // Agrega un medio evitando duplicados (Holyrics guarda la misma imagen en varias carpetas)
  _addMedia(m, key) {
    if (key && this._mediaKeys.has(key)) { this.result.dupMedia++; return; }
    if (key) this._mediaKeys.add(key);
    this.result.media.push(m);
  }

  // Una entrada por versión (abbrev): si hay copias, se queda la más grande (más completa)
  _addHolyricsBible(b) {
    const key = (b.abbrev || b.file || b.version).toLowerCase();
    const list = this.result.holyricsBibles;
    const i = list.findIndex(x => x.key === key);
    const item = { ...b, key, name: b.version || b.file, lang: langOf(b.language, b.abbrev || b.file) };
    if (i < 0) list.push(item); else if ((b.size || 0) > (list[i].size || 0)) list[i] = item;
  }

  async _visitPath(p) {
    const st = fs.statSync(p);
    if (st.isDirectory()) { for (const f of fs.readdirSync(p)) await this._visitPath(path.join(p, f)); return; }
    const kind = kindOf(p);
    if (kind) { this.result.files++; this.log(p, st.size, kind); this.result.media.push({ kind, name: path.basename(p), path: p }); return; }
    // Leer sólo la cabecera para decidir
    const fd = fs.openSync(p, 'r'); const head = Buffer.alloc(600); fs.readSync(fd, head, 0, 600, 0); fs.closeSync(fd);
    const type = sniff(head, p);
    if (type === 'zip' && yauzl) { this.result.containers.push(`${path.basename(p)} (ZIP${/\.hbac$/i.test(p) ? ' — respaldo .hbac' : ''})`); return this._visitZipFile(p); }
    if (st.size > MAX_TEXT_ENTRY) { this.result.warnings.push(`Archivo demasiado grande para analizar: ${path.basename(p)}`); return; }
    await this._visitBuffer(fs.readFileSync(p), p, 0);
  }

  // ZIP desde disco por flujo: los medios NO se cargan en memoria (sólo se anotan)
  _visitZipFile(file) {
    return new Promise((resolve, reject) => {
      yauzl.open(file, { lazyEntries: true, autoClose: true, decodeStrings: true }, (err, zip) => {
        if (err) return reject(err);
        this._zipFiles.add(file);
        zip.on('entry', async entry => {
          try {
            if (/\/$/.test(entry.fileName)) return zip.readEntry();
            const k = kindOf(entry.fileName);
            this.result.files++;
            const fname = entry.fileName;
            // Archivos útiles para soporte técnico (se pueden exportar como muestra)
            if (/(^|\/)files\/(database\.db|[^/]+\.hly|default\/[^/]+|dictionary\/settings\.sc)$/i.test(fname) && entry.uncompressedSize < 40 * 1024 * 1024 && !/thumbCache/i.test(fname))
              this.result.samples.push({ zipFile: file, entry: fname, size: entry.uncompressedSize });
            if (isInternal(fname)) { this.result.internal++; this.result.internalBytes += entry.uncompressedSize; return zip.readEntry(); }
            // Biblias en el formato propio de Holyrics (.bib, cifradas): sólo se lee la cabecera ahora;
            // el texto completo se descifra al importar, una por una (poca RAM)
            if (/\.bib2?$/i.test(fname)) {
              const head = await new Promise((res, rej) => zip.openReadStream(entry, (e, s) => { if (e) return rej(e); let got = Buffer.alloc(0); s.on('data', c => { got = Buffer.concat([got, c]); if (got.length >= 8192) { s.destroy(); res(got); } }); s.on('end', () => res(got)); s.on('error', () => res(got)); }));
              const meta = hlBibMeta(head);
              const fileBase = path.basename(fname).replace(/\.bib2?$/i, '');
              if (meta) this._addHolyricsBible({ ...meta, file: fileBase, zipFile: file, entry: fname, size: entry.uncompressedSize });
              this.log(fname, entry.uncompressedSize, meta ? 'biblia-holyrics' : 'biblia-holyrics?', meta ? `${meta.version} (${meta.language})` : 'no se pudo leer');
              if (!meta) this.result.unknown.push(`${fname} (Biblia de Holyrics ilegible)`);
              return zip.readEntry();
            }
            if (k) { this.log(fname, entry.uncompressedSize, k); this._addMedia({ kind: k, name: path.basename(fname), zipFile: file, zipEntry: fname, size: entry.uncompressedSize }, `${entry.crc32}:${entry.uncompressedSize}`); return zip.readEntry(); }
            // Medios sin extensión conocida (p. ej. my-images/123.arquivo): mirar los primeros bytes
            if (entry.uncompressedSize > 1024) {
              const head = await new Promise((res, rej) => zip.openReadStream(entry, (e, s) => { if (e) return rej(e); let got = Buffer.alloc(0); s.on('data', c => { got = Buffer.concat([got, c]); if (got.length >= 32) { s.destroy(); res(got); } }); s.on('end', () => res(got)); s.on('error', () => res(got)); }));
              const mm = mediaMagic(head);
              if (mm) { const nm = path.basename(fname).replace(/\.[^.]+$/, '') + mm.ext; this.log(fname, entry.uncompressedSize, mm.kind, 'detectado por contenido'); this._addMedia({ kind: mm.kind, name: nm, zipFile: file, zipEntry: fname, size: entry.uncompressedSize }, `${entry.crc32}:${entry.uncompressedSize}`); return zip.readEntry(); }
            }
            const ext = path.extname(entry.fileName).toLowerCase();
            if (UNSUPPORTED_MEDIA_EXT.includes(ext)) { this.log(entry.fileName, entry.uncompressedSize, 'media-no-soport.'); this.result.warnings.push(`Formato no compatible (convertilo a MP4/JPG/MP3): ${entry.fileName}`); return zip.readEntry(); }
            if (entry.uncompressedSize > MAX_TEXT_ENTRY) { this.log(entry.fileName, entry.uncompressedSize, 'omitido', 'muy grande'); return zip.readEntry(); }
            const buf = await new Promise((res, rej) => zip.openReadStream(entry, (e, s) => { if (e) return rej(e); const chunks = []; s.on('data', c => chunks.push(c)); s.on('end', () => res(Buffer.concat(chunks))); s.on('error', rej); }));
            await this._visitBuffer(buf, entry.fileName, 1, true);
          } catch (e) { this.result.warnings.push(`No se pudo leer ${entry.fileName}: ${e.message}`); }
          zip.readEntry();
        });
        zip.on('end', resolve);
        zip.on('error', reject);
        zip.readEntry();
      });
    });
  }

  async _visitBuffer(buf, name, depth = 0, counted = false) {
    const base = path.basename(name);
    if (!counted) this.result.files++;
    if (depth > 6) { this.log(name, buf.length, 'omitido', 'anidado demasiado profundo'); return; }
    const type = sniff(buf, name);
    try {
      switch (type) {
        case 'zip': {
          this.log(name, buf.length, 'zip');
          if (depth === 0) this.result.containers.push(`${base} (ZIP)`);
          const AdmZip = require('adm-zip');
          const zip = new AdmZip(buf);
          for (const e of zip.getEntries()) {
            if (e.isDirectory) continue;
            const k = kindOf(e.entryName);
            if (k) { this.result.files++; this.log(e.entryName, e.header.size, k); this.result.media.push({ kind: k, name: path.basename(e.entryName), buffer: e.getData() }); continue; }
            await this._visitBuffer(e.getData(), `${name}/${e.entryName}`, depth + 1);
          }
          return;
        }
        case 'gzip': this.log(name, buf.length, 'gzip'); if (depth === 0) this.result.containers.push(`${base} (GZIP)`); return this._visitBuffer(zlib.gunzipSync(buf), name.replace(/\.gz$/i, '') + '#', depth + 1, true);
        case 'tar': {
          this.log(name, buf.length, 'tar'); if (depth === 0) this.result.containers.push(`${base} (TAR)`);
          for (const e of tarEntries(buf)) {
            const k = kindOf(e.name);
            this.result.files++;
            if (k) { this.log(e.name, e.data.length, k); this.result.media.push({ kind: k, name: path.basename(e.name), buffer: Buffer.from(e.data) }); }
            else await this._visitBuffer(e.data, `${name}/${e.name}`, depth + 1, true);
          }
          return;
        }
        case 'sqlite': return this._visitSqlite(buf, name);
        case 'java': {
          const { songs, titles } = fromJava(buf);
          this.result.songs.push(...songs);
          const isPl = /\.(hpls|hpl)$/i.test(name) || (!songs.length && titles.length);
          if (isPl && titles.length) this.result.playlists.push({ name: base.replace(/\.[^.]+$/, ''), titles: [...new Set(titles)] });
          this.log(name, buf.length, 'java', `${songs.length} canciones${isPl ? `, lista de ${titles.length}` : ''}`);
          if (!songs.length && !titles.length) this.result.unknown.push(`${name} (objeto Java sin canciones)`);
          return;
        }
        case 'json': {
          let data;
          try { data = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, '')); }
          catch { return this._tryDecoded(buf, name, depth); }
          return this._visitJson(data, name, buf.length);
        }
        case 'xml': return this._visitXml(buf.toString('utf8'), name, buf.length);
        case 'txt': case 'text': {
          const song = songFromTxt(buf.toString('utf8'), name);
          if (song && type === 'txt') { this.result.songs.push(song); this.log(name, buf.length, 'canción (txt)'); }
          else { this.log(name, buf.length, 'texto'); this.result.unknown.push(name); }
          return;
        }
        case 'unsupported-media': this.log(name, buf.length, 'media-no-soport.'); this.result.warnings.push(`Formato no compatible (convertilo a MP4/JPG/MP3): ${base}`); return;
        case 'binary': return this._tryDecoded(buf, name, depth);
        default: this.log(name, buf.length, type); this.result.unknown.push(name);
      }
    } catch (e) {
      this.log(name, buf.length, type, 'error: ' + e.message);
      this.result.warnings.push(`No se pudo leer ${base}: ${e.message}`);
    }
  }

  // Archivos con formato propio: probar descomprimir / otras codificaciones antes de rendirse
  async _tryDecoded(buf, name, depth) {
    const hd = hlTryDecrypt(buf);
    if (hd) {
      if (hd.type === 'zlib') {
        const txt = hd.buf.subarray(0, 4000).toString('utf8');
        if (/"verses"\s*:|"books"\s*:/.test(txt) || /\.bib2?$/i.test(name)) {
          const meta = hlBibMeta(buf.subarray(0, 8192)) || {};
          this._addHolyricsBible({ ...meta, file: path.basename(name).replace(/\.[^.]+$/, ''), buffer: buf, size: buf.length });
          this.log(name, buf.length, 'biblia-holyrics', meta.version || ''); return;
        }
        return this._visitBuffer(hd.buf, name + '#holyrics', depth + 1, true);
      }
      // Java: canciones sueltas o configuraciones de Holyrics (equipo, historial, temas…)
      try {
        const { songs } = fromJava(hd.buf);
        if (songs.length) { this.result.songs.push(...songs); this.log(name, buf.length, 'java (holyrics)', `${songs.length} canciones`); return; }
      } catch {}
      this.log(name, buf.length, 'config-holyrics', 'configuración interna (no hace falta)'); this.result.internal++; return;
    }
    for (const v of tryDecodeVariants(buf)) {
      const t = sniff(v.buf, name);
      if (['json', 'java', 'sqlite', 'zip', 'xml', 'tar'].includes(t)) {
        if (t === 'json') { try { JSON.parse(v.buf.toString('utf8').replace(/^\uFEFF/, '')); } catch { continue; } }
        this.log(name, buf.length, 'decodificado', v.label + ' → ' + t);
        return this._visitBuffer(v.buf, name + `#${v.label}`, depth + 1, true);
      }
    }
    const mm = mediaMagic(buf);
    if (mm) { this.log(name, buf.length, mm.kind, 'detectado por contenido'); this._addMedia({ kind: mm.kind, name: path.basename(name).replace(/\.[^.]+$/, '') + mm.ext, buffer: buf, size: buf.length }); return; }
    this.log(name, buf.length, /\.hly$/i.test(name) ? 'holyrics-propio' : 'binary', 'inicio: ' + hex(buf));
    this.result.unknown.push(name);
  }

  _visitJson(data, name, size) {
    let songs = 0, bible = null;
    // ¿Biblia en JSON?
    try { const { parseJsonBible } = require('../bible'); if (!looksLikeSong(Array.isArray(data) ? data[0] : data)) { const b = parseJsonBible(data); if (b && b.filter(x => x && x.length).length >= 5) bible = b; } } catch {}
    if (bible) { this.result.bibles.push({ name: path.basename(name).replace(/\.[^.]+$/, ''), books: bible }); this.log(name, size, 'biblia (json)'); return; }
    walk(data, o => {
      if (looksLikeSong(o)) { const s = songFromAny(o); if (s) { this.result.songs.push(s); songs++; return false; } }
      // Listas de reproducción: { name|title, items|musics|lyrics_playlist: [...] }
      const items = !Array.isArray(o) && (o.items || o.musics || o.lyrics_playlist || o.songs);
      if (Array.isArray(items) && items.length && items.every(i => i && typeof i === 'object') && !items.some(looksLikeSong)) {
        const titles = items.map(i => clean(i.title || i.name || i.song?.title || i.lyrics?.title)).filter(Boolean);
        if (titles.length) { this.result.playlists.push({ name: clean(o.name || o.title) || path.basename(name), titles }); }
      }
    });
    this.log(name, size, 'json', songs ? `${songs} canciones` : '');
    if (!songs) this.result.unknown.push(`${name} (JSON sin canciones)`);
  }

  _visitXml(xml, name, size) {
    // OpenLyrics
    if (/<song[\s>][\s\S]*<lyrics>/i.test(xml)) {
      const title = (xml.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1];
      const author = (xml.match(/<author[^>]*>([\s\S]*?)<\/author>/i) || [])[1];
      const sections = [];
      const vre = /<verse\b([^>]*)>([\s\S]*?)<\/verse>/gi; let m;
      while ((m = vre.exec(xml))) {
        const nm = (m[1].match(/name="([^"]*)"/) || [])[1] || '';
        const lab = { v: 'Verso', c: 'Coro', b: 'Puente', p: 'Pre-coro', e: 'Final', i: 'Intro' }[nm[0]?.toLowerCase()] || 'Verso';
        const num = nm.replace(/\D/g, '');
        sections.push({ label: `${lab}${num ? ' ' + num : ''}`, text: stripStyled(m[2].replace(/<lines[^>]*>/gi, '').replace(/<\/lines>/gi, '\n')) });
      }
      if (title && sections.length) { this.result.songs.push({ title: stripStyled(title), artist: stripStyled(author || ''), sections, tags: ['holyrics'] }); this.log(name, size, 'canción (OpenLyrics)'); return; }
    }
    // Biblias XML
    try {
      const { parseZefaniaPublic, parseOpenSongPublic } = require('../bible');
      let books = null;
      if (/<BIBLEBOOK/i.test(xml)) books = parseZefaniaPublic(xml);
      else if (/<b\s+n=/i.test(xml)) books = parseOpenSongPublic(xml);
      if (books && books.filter(x => x && x.length).length) {
        const title = (xml.match(/<title>([^<]+)<\/title>/i) || [])[1] || (xml.match(/biblename="([^"]+)"/i) || [])[1];
        this.result.bibles.push({ name: clean(title) || path.basename(name).replace(/\.[^.]+$/, ''), books });
        this.log(name, size, 'biblia (xml)'); return;
      }
    } catch {}
    this.log(name, size, 'xml'); this.result.unknown.push(`${name} (XML)`);
  }

  async _visitSqlite(buf, name) {
    const SQL = await sqlJs();
    const db = new SQL.Database(new Uint8Array(buf));
    const found = { songs: 0, bible: false };
    try {
      const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table'")[0]?.values.map(v => v[0]) || [];
      for (const t of tables) {
        if (/^archived_/i.test(t)) { const c = db.exec(`SELECT COUNT(*) FROM "${t}"`)[0]?.values[0][0] || 0; if (c) this.result.warnings.push(`${c} canciones archivadas en Holyrics no se importan (${t}).`); continue; }
        const colsRes = db.exec(`PRAGMA table_info("${t.replace(/"/g, '""')}")`)[0];
        const cols = colsRes ? colsRes.values.map(v => String(v[1])) : [];
        const count = db.exec(`SELECT COUNT(*) FROM "${t}"`)[0]?.values[0][0] ?? '?';
        const first = db.exec(`SELECT * FROM "${t}" LIMIT 1`)[0];
        const types = first ? first.values[0].map(v => v instanceof Uint8Array ? `blob(${v.length}b: ${hex(Buffer.from(v), 8)})` : typeof v === 'string' ? `texto(${v.length})` : typeof v) : [];
        this.result.schemas.push(`${path.basename(name)} › ${t} (${count} filas): ${cols.map((c, i) => `${c}:${types[i] || '?'}`).join(', ')}`);
        const lc = cols.map(c => c.toLowerCase());
        const pick = (...names) => cols[lc.findIndex(c => names.includes(c))];
        // Biblia: libro/capítulo/versículo/texto
        const cB = pick('book', 'book_number', 'book_id', 'b', 'livro', 'libro'), cC = pick('chapter', 'c', 'capitulo', 'capítulo'), cV = pick('verse', 'v', 'versiculo', 'versículo'), cT = pick('text', 'scripture', 't', 'texto', 'content');
        if (cB && cC && cV && cT) {
          const books = [];
          const res = db.exec(`SELECT "${cB}","${cC}","${cV}","${cT}" FROM "${t}"`)[0];
          const rows = res?.values || [];
          const nums = rows.map(r => Number(r[0])).filter(n => n > 0);
          const myBible = nums.some(n => n > 66); // MyBible numera los libros 10, 20, 30… (con huecos)
          const toIndex = n => myBible ? (MYBIBLE.has(n) ? MYBIBLE.get(n) : -1) : n - 1;
          for (const [b, c, v, tx] of rows) {
            const bi = toIndex(Number(b)); if (!(bi >= 0 && bi < 66)) continue;
            books[bi] = books[bi] || []; const ch = (books[bi][Number(c) - 1] = books[bi][Number(c) - 1] || []);
            ch[Number(v) - 1] = stripStyled(tx);
          }
          if (books.filter(Boolean).length >= 5) { this.result.bibles.push({ name: path.basename(name).replace(/\.[^.]+$/, ''), books }); found.bible = true; continue; }
        }
        // Canciones por columnas
        const cTitle = pick('title', 'titulo', 'título', 'name', 'nome');
        const cLyr = pick('lyrics', 'letra', 'text', 'texto', 'content', 'conteudo', 'paragraphs', 'slides');
        const res = db.exec(`SELECT * FROM "${t}" LIMIT 100000`)[0];
        if (!res) continue;
        for (const row of res.values) {
          const obj = {}; res.columns.forEach((c, i) => { obj[c] = row[i]; });
          let song = null;
          if (cTitle && cLyr && typeof obj[cLyr] === 'string') {
            let lyr = obj[cLyr];
            if (/^\s*[[{]/.test(lyr)) { try { const j = JSON.parse(lyr); song = songFromAny({ ...obj, [cLyr]: undefined, slides: Array.isArray(j) ? j : j.slides || j.paragraphs, lyrics: Array.isArray(j) ? undefined : j }); } catch {} }
            if (!song) song = songFromAny({ title: obj[cTitle], artist: obj[pick('artist', 'artista', 'author', 'autor')], key: obj[pick('key', 'tom', 'tono')], lyrics: lyr });
          }
          // JSON guardado en cualquier columna (almacenes clave/valor)
          if (!song) for (const v of row) {
            // Holyrics 2.x: objeto Java cifrado y en base64 (tabla music de files/database.db)
            const hd = typeof v === 'string' ? hlDecodeB64(v) : null;
            if (hd && hd.type === 'java') { try { const r = fromJava(hd.buf); if (r.songs[0]) { song = r.songs[0]; break; } } catch {} continue; }
            if (typeof v === 'string' && v.length > 20 && /^\s*\{/.test(v)) { try { const j = JSON.parse(v); if (looksLikeSong(j)) { song = songFromAny(j); break; } } catch {} }
            else if (v instanceof Uint8Array && v.length > 16) {
              // BLOB: puede ser Java, JSON comprimido, etc.
              const hb = hlTryDecrypt(Buffer.from(v), ['obj', 'file']);
              const cands = [...(hb ? [{ buf: hb.buf }] : []), { buf: Buffer.from(v) }, ...tryDecodeVariants(Buffer.from(v))];
              for (const c of cands) {
                const tt = sniff(c.buf);
                try {
                  if (tt === 'java') { const r = fromJava(c.buf); if (r.songs[0]) { song = r.songs[0]; break; } }
                  if (tt === 'json') { const j = JSON.parse(c.buf.toString('utf8').replace(/^\uFEFF/, '')); if (looksLikeSong(j)) { song = songFromAny(j); break; } }
                } catch {}
              }
              if (song) break;
            }
          }
          if (song) { this.result.songs.push(song); found.songs++; }
        }
      }
      this.log(name, buf.length, 'sqlite', `${tables.length} tablas, ${found.songs} canciones${found.bible ? ', biblia' : ''}`);
      if (!found.songs && !found.bible) this.result.unknown.push(`${name} (SQLite: ${tables.join(', ')})`);
    } finally { db.close(); }
  }

  // ---------- Importar ----------
  async commit({ store, media, bibles, mode = 'skip', importMedia = true, importVideos = true, importPlaylists = true, importBibles = true, holyricsBibles = null, group = 'Holyrics', onProgress } = {}) {
    const r = this.result;
    const report = { songsImported: 0, songsSkipped: 0, songsReplaced: 0, playlistsImported: 0, biblesImported: 0, mediaImported: 0, mediaFailed: 0, missingInPlaylists: 0, warnings: [...r.warnings] };
    const index = new Map(store.all('songs').map(s => [norm(s.title) + '|' + norm(s.artist), s]));
    const titleIndex = new Map();
    for (const s of r.songs) {
      const k = norm(s.title) + '|' + norm(s.artist);
      const exists = index.get(k);
      let saved;
      if (exists && mode === 'skip') { report.songsSkipped++; titleIndex.set(norm(s.title), exists.id); continue; }
      if (exists && mode === 'replace') { saved = store.upsert('songs', { ...exists, ...s, id: exists.id }); report.songsReplaced++; }
      else saved = store.upsert('songs', { ...s, title: exists ? `${s.title} (Holyrics)` : s.title, group: s.group || group });
      report.songsImported++;
      titleIndex.set(norm(s.title), saved.id);
    }
    for (const s of store.all('songs')) if (!titleIndex.has(norm(s.title))) titleIndex.set(norm(s.title), s.id);
    if (importPlaylists) for (const pl of r.playlists) {
      const items = [];
      for (const t of pl.titles) { const id = titleIndex.get(norm(t)); if (id) items.push({ id: 'it' + Math.random().toString(36).slice(2, 9), type: 'song', refId: id }); else report.missingInPlaylists++; }
      store.upsert('playlists', { name: pl.name + ' (Holyrics)', date: new Date().toISOString().slice(0, 10), items });
      report.playlistsImported++;
    }
    if (importBibles && bibles) for (const b of r.bibles) {
      try { bibles.importParsed(b.books, { name: b.name + ' (Holyrics)', abbr: b.name.slice(0, 8).toUpperCase() }); report.biblesImported++; }
      catch (e) { report.warnings.push(`Biblia no importada (${b.name}): ${e.message}`); }
    }
    // Biblias .bib de Holyrics: se descifran una por una al importar
    const wanted = holyricsBibles ? new Set(holyricsBibles) : null;
    const hbList = r.holyricsBibles.filter(b => wanted ? wanted.has(b.key) : b.lang === 'es');
    if (importBibles && bibles && hbList.length) {
      const zipsB = new Map();
      const existing = new Set(bibles.list().map(b => norm(b.name)));
      let n = 0;
      for (const b of hbList) {
        onProgress?.(++n, hbList.length, `Biblia ${b.name}`);
        try {
          let buf = b.buffer;
          if (!buf && b.path) buf = fs.readFileSync(b.path);
          if (!buf) { const st = await this._zipStream(zipsB, b.zipFile, b.entry); const chunks = []; for await (const c of st) chunks.push(c); buf = Buffer.concat(chunks); }
          const bib = bibleFromHolyricsBib(buf, b.file);
          if (existing.has(norm(bib.name))) { report.warnings.push(`Biblia ya existente, no se duplicó: ${bib.name}`); continue; }
          bibles.importParsed(bib.books, { name: bib.name, abbr: bib.abbr, lang: bib.lang });
          existing.add(norm(bib.name));
          report.biblesImported++;
        } catch (e) { report.warnings.push(`Biblia no importada (${b.name}): ${e.message}`); }
      }
      for (const z of zipsB.values()) z.close();
    }
    if (importMedia) {
      const zips = new Map();
      let n = 0;
      const list = r.media.filter(m => importVideos || m.kind !== 'video');
      for (const m of list) {
        onProgress?.(++n, list.length);
        try {
          const role = m.kind === 'audio' ? 'audio' : 'background';
          if (m.path) await media.importFile(m.path, { source: 'holyrics', role });
          else if (m.buffer) await media.importBuffer(m.buffer, m.name, { source: 'holyrics', role });
          else await media.importStream(await this._zipStream(zips, m.zipFile, m.zipEntry), m.name, { source: 'holyrics', role });
          report.mediaImported++;
        } catch (e) { report.mediaFailed++; report.warnings.push(`Medio no importado: ${m.name} (${e.message})`); }
      }
      for (const z of zips.values()) z.close();
    }
    report.unknown = r.unknown.slice(0, 200);
    report.unknownCount = r.unknown.length;
    this.reset();
    return report;
  }

  // Copia los archivos clave del respaldo (base de datos, configuraciones .hly, una Biblia .bib)
  // a un .zip pequeño, para poder analizar el formato interno de esta versión de Holyrics.
  async exportSamples(dest) {
    const AdmZip = require('adm-zip');
    const out = new AdmZip();
    const zips = new Map();
    let n = 0;
    for (const sm of this.result.samples.slice(0, 40)) {
      try {
        const st = await this._zipStream(zips, sm.zipFile, sm.entry);
        const chunks = []; for await (const c of st) chunks.push(c);
        out.addFile(sm.entry.replace(/^.*?files\//, 'files/'), Buffer.concat(chunks)); n++;
      } catch {}
    }
    for (const z of zips.values()) z.close();
    out.addFile('LEEME.txt', Buffer.from('Muestras del respaldo de Holyrics para que Altarycs aprenda a leer canciones y Biblias de esta versión.\n\n' + this.diagnostic()));
    out.writeZip(dest);
    return n;
  }

  // Abre (una vez por archivo) el zip y devuelve un flujo para la entrada pedida
  async _zipStream(cache, file, entryName) {
    let z = cache.get(file);
    if (!z) {
      z = await new Promise((res, rej) => yauzl.open(file, { lazyEntries: true, autoClose: false }, (e, zf) => e ? rej(e) : res(zf)));
      z.index = await new Promise((res, rej) => { const map = new Map(); z.on('entry', en => { map.set(en.fileName, en); z.readEntry(); }); z.on('end', () => res(map)); z.on('error', rej); z.readEntry(); });
      cache.set(file, z);
    }
    const entry = z.index.get(entryName);
    if (!entry) throw new Error('entrada no encontrada');
    return new Promise((res, rej) => z.openReadStream(entry, (e, s) => e ? rej(e) : res(s)));
  }
}

module.exports = { HolyricsImporter, songFromHolyrics, songFromAny, songFromTxt, fromJava, isHolyricsJson, sniff, stripStyled, hlTryDecrypt, hlDecodeB64, bibleFromHolyricsBib, collapseRepeats };
