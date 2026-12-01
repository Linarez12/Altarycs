// Utilidades de canciones: convertir texto plano en secciones, y secciones en diapositivas.

// Etiquetas reconocidas al inicio de una estrofa: "[Coro]", "Coro:", "CORO 2", "(Puente)", "Verse 1"...
const LABEL_WORDS = '(verso|estrofa|coro|pre-?coro|precoro|puente|intro|introducci[oó]n|final|outro|interludio|tag|refr[aá]n|refr[aã]o|ponte|chorus|verse|bridge|pre-?chorus|ending)';
const LABEL_RE = new RegExp(`^\\s*[\\[(]?\\s*${LABEL_WORDS}\\s*(\\d*)\\s*[\\])]?\\s*:?\\s*(?:\\(?\\s*(\\d+)\\s*x\\s*\\)?)?\\s*$`, 'i');

const CANON = {
  verso: 'Verso', estrofa: 'Verso', verse: 'Verso', coro: 'Coro', chorus: 'Coro', refran: 'Coro', 'refrán': 'Coro', refrao: 'Coro', 'refrão': 'Coro',
  precoro: 'Pre-coro', 'pre-coro': 'Pre-coro', prechorus: 'Pre-coro', 'pre-chorus': 'Pre-coro', puente: 'Puente', bridge: 'Puente', ponte: 'Puente',
  intro: 'Intro', introduccion: 'Intro', 'introducción': 'Intro', final: 'Final', outro: 'Final', ending: 'Final', interludio: 'Interludio', tag: 'Tag'
};

function canonLabel(word, num) {
  const w = word.toLowerCase();
  const base = CANON[w] || CANON[w.normalize('NFD').replace(/[̀-ͯ]/g, '')] || (word[0].toUpperCase() + word.slice(1).toLowerCase());
  return num ? `${base} ${num}` : base;
}

function normalizeNewlines(t) { return String(t || '').replace(/\r\n?/g, '\n').replace(/ /g, ' '); }

// Acordes en línea: "Hay li[D]bertad" (sólo se ven en el monitor de escenario)
const CHORD_RE = /\[([A-G](?:#|b)?(?:maj|min|m|M|sus|dim|aug|add|°|ø)?\d*(?:sus\d|add\d|b\d|#\d)*(?:\/[A-G](?:#|b)?)?)\]/g;
// Comentarios: líneas que empiezan con // (sólo escenario: "// repetir 2 veces", "// sube tono")
const COMMENT_RE = /^\s*\/\/\s?(.*)$/;
// Separador de traducción dentro de una estrofa: una línea con "==" (debajo va el otro idioma)
const TRANSLATION_SEP = /^\s*(==+|--+)\s*$/;

const stripChords = t => String(t || '').replace(CHORD_RE, '').replace(/[ \t]{2,}/g, ' ');
const hasChords = t => CHORD_RE.test(String(t || '')) && !(CHORD_RE.lastIndex = 0);

// Texto plano -> [{label, text, translation?}]
function parseLyrics(raw) {
  const text = normalizeNewlines(raw).replace(/[ \t]+$/gm, '').trim();
  if (!text) return [];
  const blocks = text.split(/\n\s*\n+/);
  const sections = [];
  const seen = new Map();
  let verseN = 0;
  for (let block of blocks) {
    let lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    let label = '';
    const m = lines.length ? LABEL_RE.exec(lines[0]) : null;
    if (m) { label = canonLabel(m[1], m[2]); lines = lines.slice(1); }
    if (!lines.length) { // etiqueta sola => repetir sección ya vista (p. ej. "Coro")
      const prev = label && seen.get(label.toLowerCase());
      if (prev) sections.push({ label, ...prev });
      continue;
    }
    let translation = '';
    const sep = lines.findIndex(l => TRANSLATION_SEP.test(l));
    if (sep > 0) { translation = lines.slice(sep + 1).join('\n'); lines = lines.slice(0, sep); }
    const body = lines.join('\n');
    if (!label) label = `Verso ${++verseN}`;
    else if (/^Verso/.test(label)) verseN = Number(label.split(' ')[1]) || verseN + 1;
    const sec = translation ? { text: body, translation } : { text: body };
    seen.set(label.toLowerCase(), sec);
    sections.push({ label, ...sec });
  }
  return sections;
}

function sectionsToText(sections) {
  return (sections || []).map(s => `[${s.label}]\n${s.text}${s.translation ? '\n==\n' + s.translation : ''}`).join('\n\n');
}

// Una estrofa -> lo que ve el público (sin acordes ni comentarios) + lo que ve el escenario
function splitStage(text) {
  const lines = String(text || '').split('\n');
  const notes = [], publicLines = [];
  for (const l of lines) { const c = COMMENT_RE.exec(l); if (c) notes.push(c[1]); else publicLines.push(l); }
  const stage = publicLines.join('\n');
  return { text: stripChords(stage).split('\n').map(l => l.trim()).filter((l, i, a) => l || (i > 0 && i < a.length - 1)).join('\n'), stageText: hasChords(stage) ? stage : undefined, notes: notes.length ? notes.join(' • ') : undefined };
}

// Secciones -> diapositivas, respetando "líneas por diapositiva" (0 = estrofa completa)
function songSlides(song, linesPerSlide = 0) {
  const slides = [];
  let sections = song.sections || [];
  if (Array.isArray(song.order) && song.order.length) {
    const byLabel = new Map(sections.map(s => [s.label.toLowerCase(), s]));
    const ordered = song.order.map(l => byLabel.get(String(l).toLowerCase())).filter(Boolean);
    if (ordered.length) sections = ordered;
  }
  const push = (label, raw, translation) => {
    const st = splitStage(raw);
    const slide = { label, text: st.text, section: label };
    if (translation) slide.sub = stripChords(translation);
    if (st.stageText) slide.stageText = st.stageText;
    if (st.notes) slide.notes = st.notes;
    slides.push(slide);
  };
  for (const s of sections) {
    const lines = String(s.text || '').split('\n');
    const tlines = String(s.translation || '').split('\n');
    if (!linesPerSlide || lines.length <= linesPerSlide) { push(s.label, s.text, s.translation); continue; }
    for (let i = 0; i < lines.length; i += linesPerSlide)
      push(s.label + (i ? ' (cont.)' : ''), lines.slice(i, i + linesPerSlide).join('\n'), s.translation ? tlines.slice(i, i + linesPerSlide).join('\n') : '');
  }
  return slides;
}

function buildSongItem(song, settings) {
  return {
    kind: 'song', id: song.id, title: song.title, subtitle: song.artist || '',
    author: song.author || '', copyright: song.copyright || '', key: song.key || '', bpm: song.bpm || null, songNotes: song.notes || '',
    themeId: song.themeId || null, bgId: song.bgId || null,
    slides: songSlides(song, settings.linesPerSlide)
  };
}

function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim(); }

module.exports = { parseLyrics, sectionsToText, songSlides, buildSongItem, norm, LABEL_RE, stripChords, splitStage };
