// Módulo bíblico: carga perezosa de versiones (sólo se cargan en memoria las que se usan),
// búsqueda por referencia ("Juan 3:16-18", "1 co 13", "sal 23") y por palabra clave,
// e importación de paquetes (JSON, Zefania XML, OpenSong XML).
const fs = require('fs');
const path = require('path');

const BOOKS = [
  ['Génesis', 'gn gen ge genesis'], ['Éxodo', 'ex exo exodo'], ['Levítico', 'lv lev levitico'], ['Números', 'nm num numeros nu'],
  ['Deuteronomio', 'dt deu deut'], ['Josué', 'jos josue'], ['Jueces', 'jue jc jueces'], ['Rut', 'rt rut'],
  ['1 Samuel', '1s 1sa 1sam 1samuel'], ['2 Samuel', '2s 2sa 2sam 2samuel'], ['1 Reyes', '1r 1re 1rey 1reyes'], ['2 Reyes', '2r 2re 2rey 2reyes'],
  ['1 Crónicas', '1cr 1cro 1cronicas'], ['2 Crónicas', '2cr 2cro 2cronicas'], ['Esdras', 'esd esdras'], ['Nehemías', 'neh nehemias ne'],
  ['Ester', 'est ester'], ['Job', 'job jb'], ['Salmos', 'sal sl salmo salmos ps'], ['Proverbios', 'pr pro prov proverbios'],
  ['Eclesiastés', 'ec ecl eclesiastes'], ['Cantares', 'cnt cant cantares cantar'], ['Isaías', 'is isa isaias'], ['Jeremías', 'jr jer jeremias'],
  ['Lamentaciones', 'lm lam lamentaciones'], ['Ezequiel', 'ez eze ezequiel'], ['Daniel', 'dn dan daniel'], ['Oseas', 'os oseas'],
  ['Joel', 'jl joel'], ['Amós', 'am amos'], ['Abdías', 'abd abdias'], ['Jonás', 'jon jonas'], ['Miqueas', 'mi miq miqueas'],
  ['Nahúm', 'nah nahum'], ['Habacuc', 'hab habacuc'], ['Sofonías', 'sof sofonias'], ['Hageo', 'hag hageo'], ['Zacarías', 'zac zacarias'],
  ['Malaquías', 'mal malaquias'], ['Mateo', 'mt mat mateo'], ['Marcos', 'mr mc mar marcos'], ['Lucas', 'lc luc lucas'], ['Juan', 'jn jua juan'],
  ['Hechos', 'hch hec hechos'], ['Romanos', 'ro rom romanos'], ['1 Corintios', '1co 1cor 1corintios'], ['2 Corintios', '2co 2cor 2corintios'],
  ['Gálatas', 'ga gal galatas'], ['Efesios', 'ef efe efesios'], ['Filipenses', 'fil flp filipenses'], ['Colosenses', 'col colosenses'],
  ['1 Tesalonicenses', '1ts 1tes 1tesalonicenses'], ['2 Tesalonicenses', '2ts 2tes 2tesalonicenses'], ['1 Timoteo', '1ti 1tim 1timoteo'],
  ['2 Timoteo', '2ti 2tim 2timoteo'], ['Tito', 'tit tito'], ['Filemón', 'flm filemon'], ['Hebreos', 'he heb hebreos'], ['Santiago', 'stg sant santiago'],
  ['1 Pedro', '1p 1pe 1ped 1pedro'], ['2 Pedro', '2p 2pe 2ped 2pedro'], ['1 Juan', '1jn 1jua 1juan'], ['2 Juan', '2jn 2jua 2juan'],
  ['3 Juan', '3jn 3jua 3juan'], ['Judas', 'jud judas'], ['Apocalipsis', 'ap apo apoc apocalipsis']
];
const EN_NAMES = ['genesis','exodus','leviticus','numbers','deuteronomy','joshua','judges','ruth','1 samuel','2 samuel','1 kings','2 kings','1 chronicles','2 chronicles','ezra','nehemiah','esther','job','psalms','proverbs','ecclesiastes','song of solomon','isaiah','jeremiah','lamentations','ezekiel','daniel','hosea','joel','amos','obadiah','jonah','micah','nahum','habakkuk','zephaniah','haggai','zechariah','malachi','matthew','mark','luke','john','acts','romans','1 corinthians','2 corinthians','galatians','ephesians','philippians','colossians','1 thessalonians','2 thessalonians','1 timothy','2 timothy','titus','philemon','hebrews','james','1 peter','2 peter','1 john','2 john','3 john','jude','revelation'];

const strip = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
  .replace(/^(i{1,3})[\s.]+/, m => String(m.replace(/[\s.]/g, '').length))
  .replace(/^(primera|primero|primer)\s+(de\s+)?/, '1').replace(/^(segunda|segundo)\s+(de\s+)?/, '2').replace(/^(tercera|tercero|tercer)\s+(de\s+)?/, '3')
  .replace(/[.\s]+/g, '');

const ALIAS = new Map();
BOOKS.forEach(([name, abbrs], i) => {
  for (const a of [name, ...abbrs.split(' ')]) ALIAS.set(strip(a), i);
  ALIAS.set(strip(EN_NAMES[i]), i);
});
ALIAS.set('song of songs', 21); ALIAS.set(strip('Revelation of John'), 65); ALIAS.set(strip('Cantar de los cantares'), 21);

function bookIndex(name) {
  const k = strip(name);
  if (ALIAS.has(k)) return ALIAS.get(k);
  // prefijo único: "apocal" -> Apocalipsis
  let found = -1;
  for (const [a, i] of ALIAS) if (a.startsWith(k) && k.length >= 2) { if (found >= 0 && found !== i) return -1; found = i; }
  return found;
}

// "Juan 3:16-18" | "jn 3 16" | "1 co 13" | "sal 23:1,3-5"
function parseReference(q) {
  const m = String(q).trim().match(/^((?:[1-3]|i{1,3})?\s*[a-záéíóúñü.\s]+?)\s*(\d+)?(?:\s*[:.\s]\s*([\d,\-\s]+))?\s*$/i);
  if (!m) return null;
  const b = bookIndex(m[1]);
  if (b < 0) return null;
  const chapter = m[2] ? Number(m[2]) : 1;
  let verses = null;
  if (m[3] && m[3].trim()) {
    verses = [];
    for (const part of m[3].split(',')) {
      const [a, z] = part.split('-').map(x => Number(x.trim()));
      if (!a) continue;
      for (let v = a; v <= (z || a); v++) verses.push(v);
    }
  }
  return { book: b, chapter, verses };
}

class Bibles {
  constructor(store, bundledDir) {
    this.store = store;
    this.bundledDir = bundledDir;
    this.loaded = new Map();
  }

  list() {
    const out = [];
    for (const dir of [this.bundledDir, this.store.biblesDir]) {
      if (!fs.existsSync(dir)) continue;
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.json')) continue;
        try {
          // Sólo leemos la cabecera (primeros bytes) para no cargar toda la Biblia
          const fd = fs.openSync(path.join(dir, f), 'r'); const buf = Buffer.alloc(400); fs.readSync(fd, buf, 0, 400, 0); fs.closeSync(fd);
          const head = buf.toString().match(/"id":"([^"]+)","name":"([^"]+)","abbr":"([^"]*)","lang":"([^"]*)"/);
          if (head) out.push({ id: head[1], name: head[2], abbr: head[3], lang: head[4], bundled: dir === this.bundledDir, file: path.join(dir, f) });
        } catch {}
      }
    }
    return out;
  }

  load(id) {
    if (this.loaded.has(id)) return this.loaded.get(id);
    const meta = this.list().find(b => b.id === id);
    if (!meta) return null;
    const data = JSON.parse(fs.readFileSync(meta.file, 'utf8'));
    // Mantener en memoria como máximo 3 versiones (ahorro de RAM)
    if (this.loaded.size >= 3) this.loaded.delete(this.loaded.keys().next().value);
    this.loaded.set(id, data);
    return data;
  }

  books(id) {
    const b = this.load(id);
    return b ? b.books.map((chs, i) => ({ index: i, name: b.names?.[i] || BOOKS[i]?.[0] || `Libro ${i + 1}`, chapters: chs.length })) : [];
  }

  chapter(id, book, chapter) {
    const b = this.load(id);
    const ch = b?.books?.[book]?.[chapter - 1];
    return ch ? ch.map((t, i) => ({ verse: i + 1, text: t })) : [];
  }

  bookName(i) { return BOOKS[i]?.[0] || ''; }

  lookup(id, q) {
    const ref = parseReference(q);
    if (!ref) return null;
    const verses = this.chapter(id, ref.book, ref.chapter);
    return { ...ref, bookName: this.bookName(ref.book), verses: ref.verses ? verses.filter(v => ref.verses.includes(v.verse)) : verses };
  }

  search(id, words, limit = 150) {
    const b = this.load(id);
    if (!b) return [];
    const terms = String(words).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(t => t.length > 1);
    if (!terms.length) return [];
    const out = [];
    for (let bi = 0; bi < b.books.length; bi++) {
      const chs = b.books[bi];
      for (let ci = 0; ci < chs.length; ci++) {
        for (let vi = 0; vi < chs[ci].length; vi++) {
          const t = chs[ci][vi];
          const n = t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
          if (terms.every(x => n.includes(x))) {
            out.push({ book: bi, bookName: this.bookName(bi), chapter: ci + 1, verse: vi + 1, text: t });
            if (out.length >= limit) return out;
          }
        }
      }
    }
    return out;
  }

  // Construye el elemento para proyectar: una diapositiva por N versículos, con versión secundaria opcional.
  buildItem({ primary, secondary, book, chapter, verses, versesPerSlide = 1 }) {
    const p = this.chapter(primary, book, chapter);
    const s = secondary ? this.chapter(secondary, book, chapter) : null;
    const pMeta = this.list().find(x => x.id === primary);
    const sMeta = secondary ? this.list().find(x => x.id === secondary) : null;
    const sel = verses && verses.length ? verses : p.map(v => v.verse);
    const slides = [];
    for (let i = 0; i < sel.length; i += versesPerSlide) {
      const group = sel.slice(i, i + versesPerSlide);
      const text = group.map(v => (versesPerSlide > 1 ? `${v} ` : '') + (p[v - 1]?.text || '')).join(' ');
      const sub = s ? group.map(v => (versesPerSlide > 1 ? `${v} ` : '') + (s[v - 1]?.text || '')).join(' ') : '';
      const range = group.length > 1 ? `${group[0]}-${group[group.length - 1]}` : `${group[0]}`;
      const ref = `${this.bookName(book)} ${chapter}:${range}`;
      slides.push({ label: `v. ${range}`, text, sub, ref: ref + ` (${pMeta?.abbr || ''}${sMeta ? ' / ' + sMeta.abbr : ''})` });
    }
    const all = sel.length > 1 ? `${sel[0]}-${sel[sel.length - 1]}` : `${sel[0]}`;
    return { kind: 'bible', id: `${primary}:${book}:${chapter}:${all}`, title: `${this.bookName(book)} ${chapter}:${all}`, subtitle: pMeta?.name || '', slides, isBible: true };
  }

  // ---------- Importación ----------
  importFile(file, meta = {}) {
    const raw = fs.readFileSync(file, 'utf8');
    let books;
    if (/^\s*[{[]/.test(raw)) books = parseJsonBible(JSON.parse(raw));
    else if (/<XMLBIBLE|<BIBLEBOOK/i.test(raw)) books = parseZefania(raw);
    else if (/<bible[\s>]/i.test(raw) && /<b\s+n=/i.test(raw)) books = parseOpenSong(raw);
    else throw new Error('Formato de Biblia no reconocido (se aceptan JSON, Zefania XML y OpenSong XML).');
    const count = books.filter(Boolean).length;
    if (count < 1) throw new Error('No se encontraron libros en el archivo.');
    const name = meta.name || path.basename(file).replace(/\.[^.]+$/, '');
    const id = (meta.abbr || name).toLowerCase().replace(/[^a-z0-9]+/g, '') + '-' + Date.now().toString(36).slice(-4);
    const out = { id, name, abbr: meta.abbr || name.slice(0, 8).toUpperCase(), lang: meta.lang || 'es', books: normalizeBooks(books) };
    fs.writeFileSync(path.join(this.store.biblesDir, id + '.json'), serializeBible(out));
    return { id, name: out.name, abbr: out.abbr, books: count };
  }

  // Guarda una Biblia ya interpretada (p. ej. la que viene dentro de un respaldo .hbac)
  importParsed(books, meta = {}) {
    const count = books.filter(b => b && b.length).length;
    if (!count) throw new Error('Biblia vacía');
    const name = meta.name || 'Biblia importada';
    const id = (meta.abbr || name).toLowerCase().replace(/[^a-z0-9]+/g, '') + '-' + Date.now().toString(36).slice(-4);
    fs.writeFileSync(path.join(this.store.biblesDir, id + '.json'), serializeBible({ id, name, abbr: meta.abbr || name.slice(0, 8).toUpperCase(), lang: meta.lang || 'es', books: normalizeBooks(books) }));
    return { id, name, books: count };
  }

  remove(id) {
    const meta = this.list().find(b => b.id === id);
    if (!meta || meta.bundled) return false;
    fs.unlinkSync(meta.file); this.loaded.delete(id); return true;
  }
}

// Asegura 66 libros en orden; libros faltantes quedan vacíos.
function normalizeBooks(books) {
  const out = [];
  for (let i = 0; i < 66; i++) out.push((books[i] || []).map(ch => (ch || []).map(v => String(v || '').trim())));
  return out;
}

function serializeBible(b) {
  // Cabecera en orden fijo para poder leerla sin cargar el archivo entero
  return `{"id":${JSON.stringify(b.id)},"name":${JSON.stringify(b.name)},"abbr":${JSON.stringify(b.abbr)},"lang":${JSON.stringify(b.lang)},"books":${JSON.stringify(b.books)}}`;
}

function parseJsonBible(d) {
  const books = [];
  // Formato propio / compacto
  if (Array.isArray(d.books) && Array.isArray(d.books[0]) ) return d.books;
  // scrollmapper: {books:[{name, chapters:[{chapter, verses:[{verse,text}]}]}]}
  if (Array.isArray(d.books) && d.books[0]?.chapters) {
    d.books.forEach((bk, i) => {
      const idx = bookIndex(bk.name); const at = idx >= 0 ? idx : i;
      books[at] = bk.chapters.map(c => { const arr = []; for (const v of c.verses || []) arr[(v.verse || arr.length + 1) - 1] = v.text; return arr; });
    });
    return books;
  }
  // [{abbrev, chapters:[[...]]}] (thiagobodruk)
  if (Array.isArray(d) && d[0]?.chapters) { d.forEach((bk, i) => { books[i] = bk.chapters; }); return books; }
  // Lista plana: [{book, chapter, verse, text}]
  const flat = Array.isArray(d) ? d : d.verses;
  if (Array.isArray(flat)) {
    for (const v of flat) {
      const bi = typeof v.book === 'number' ? v.book - 1 : bookIndex(v.book_name || v.book);
      if (bi < 0) continue;
      books[bi] = books[bi] || [];
      const c = (books[bi][v.chapter - 1] = books[bi][v.chapter - 1] || []);
      c[v.verse - 1] = v.text;
    }
    return books;
  }
  throw new Error('JSON de Biblia no reconocido.');
}

function xmlText(s) { return s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(); }

function parseZefania(xml) {
  const books = [];
  const bookRe = /<BIBLEBOOK\b([^>]*)>([\s\S]*?)<\/BIBLEBOOK>/gi;
  let b, order = 0;
  while ((b = bookRe.exec(xml))) {
    const num = Number((b[1].match(/bnumber="(\d+)"/i) || [])[1]) || ++order;
    const chs = [];
    const chRe = /<CHAPTER\b([^>]*)>([\s\S]*?)<\/CHAPTER>/gi; let c;
    while ((c = chRe.exec(b[2]))) {
      const cn = Number((c[1].match(/cnumber="(\d+)"/i) || [])[1]) || chs.length + 1;
      const vs = []; const vRe = /<VERS\b([^>]*)>([\s\S]*?)<\/VERS>/gi; let v;
      while ((v = vRe.exec(c[2]))) { const vn = Number((v[1].match(/vnumber="(\d+)"/i) || [])[1]) || vs.length + 1; vs[vn - 1] = xmlText(v[2]); }
      chs[cn - 1] = vs;
    }
    if (num >= 1 && num <= 66) books[num - 1] = chs;
  }
  return books;
}

function parseOpenSong(xml) {
  const books = [];
  const bookRe = /<b\s+n="([^"]*)"[^>]*>([\s\S]*?)<\/b>/gi; let b, i = 0;
  while ((b = bookRe.exec(xml))) {
    const idx = bookIndex(b[1]); const at = idx >= 0 ? idx : i; i++;
    const chs = []; const cRe = /<c\s+n="(\d+)"[^>]*>([\s\S]*?)<\/c>/gi; let c;
    while ((c = cRe.exec(b[2]))) {
      const vs = []; const vRe = /<v\s+n="(\d+)[^"]*"[^>]*>([\s\S]*?)<\/v>/gi; let v;
      while ((v = vRe.exec(c[2]))) vs[Number(v[1]) - 1] = xmlText(v[2]);
      chs[Number(c[1]) - 1] = vs;
    }
    books[at] = chs;
  }
  return books;
}

module.exports = { Bibles, parseReference, bookIndex, BOOKS, serializeBible, parseJsonBible, normalizeBooks, parseZefaniaPublic: parseZefania, parseOpenSongPublic: parseOpenSong };
