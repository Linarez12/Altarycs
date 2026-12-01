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

// Texto plano -> [{label, text}]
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
    let repeat = 1;
    const m = lines.length ? LABEL_RE.exec(lines[0]) : null;
    if (m) { label = canonLabel(m[1], m[2]); repeat = Number(m[3] || 1); lines = lines.slice(1); }
    if (!lines.length) { // etiqueta sola => repetir sección ya vista (p.ej. "Coro")
      const prev = label && seen.get(label.toLowerCase());
      if (prev) sections.push({ label, text: prev });
      continue;
    }
    const body = lines.join('\n');
    if (!label) label = `Verso ${++verseN}`;
    else if (/^Verso/.test(label)) verseN = Number(label.split(' ')[1]) || verseN + 1;
    seen.set(label.toLowerCase(), body);
    for (let i = 0; i < Math.min(repeat, 1); i++) sections.push({ label, text: body });
  }
  return sections;
}

function sectionsToText(sections) {
  return (sections || []).map(s => `[${s.label}]\n${s.text}`).join('\n\n');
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
  for (const s of sections) {
    const lines = String(s.text || '').split('\n');
    if (!linesPerSlide || lines.length <= linesPerSlide) { slides.push({ label: s.label, text: s.text }); continue; }
    for (let i = 0; i < lines.length; i += linesPerSlide) {
      slides.push({ label: s.label + (i ? ' (cont.)' : ''), text: lines.slice(i, i + linesPerSlide).join('\n') });
    }
  }
  return slides;
}

function buildSongItem(song, settings) {
  return {
    kind: 'song', id: song.id, title: song.title, subtitle: song.artist || '',
    themeId: song.themeId || null, bgId: song.bgId || null,
    slides: songSlides(song, settings.linesPerSlide)
  };
}

function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim(); }

module.exports = { parseLyrics, sectionsToText, songSlides, buildSongItem, norm, LABEL_RE };
