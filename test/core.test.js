// Pruebas de la lógica principal (sin Electron): node --test test/
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { parseLyrics, songSlides } = require('../src/main/songs');
const { parseReference, Bibles } = require('../src/main/bible');
const { HolyricsImporter, songFromHolyrics } = require('../src/main/importers/holyrics');
const { AIService } = require('../src/main/ai');

test('separa la letra en secciones con etiquetas', () => {
  const s = parseLyrics('[Verso 1]\nA\nB\n\nCoro:\nC\nD\n\nE\nF\n\n[Coro]');
  assert.deepStrictEqual(s.map(x => x.label), ['Verso 1', 'Coro', 'Verso 2', 'Coro']);
  assert.strictEqual(s[3].text, 'C\nD');
});

test('líneas por diapositiva', () => {
  const slides = songSlides({ sections: [{ label: 'Verso 1', text: '1\n2\n3\n4\n5' }] }, 2);
  assert.strictEqual(slides.length, 3);
});

test('orden de presentación', () => {
  const slides = songSlides({ sections: [{ label: 'Verso 1', text: 'a' }, { label: 'Coro', text: 'c' }], order: ['Coro', 'Verso 1', 'Coro'] });
  assert.deepStrictEqual(slides.map(s => s.text), ['c', 'a', 'c']);
});

test('referencias bíblicas', () => {
  assert.deepStrictEqual(parseReference('Juan 3:16-18'), { book: 42, chapter: 3, verses: [16, 17, 18] });
  assert.strictEqual(parseReference('1 co 13').book, 45);
  assert.strictEqual(parseReference('Primera de Juan 4:8').book, 61);
  assert.strictEqual(parseReference('Isaías 53').book, 22);
  assert.strictEqual(parseReference('xyz 1'), null);
});

test('Biblia incluida: búsqueda y bilingüe', () => {
  const b = new Bibles({ biblesDir: '/nonexistent' }, path.join(__dirname, '..', 'resources', 'bibles'));
  assert.ok(b.list().some(v => v.id === 'rv1909'));
  const r = b.lookup('rv1909', 'Juan 3:16');
  assert.match(r.verses[0].text, /de tal manera amó Dios/);
  const item = b.buildItem({ primary: 'rv1909', secondary: 'kjv', book: 42, chapter: 3, verses: [16, 17], versesPerSlide: 1 });
  assert.strictEqual(item.slides.length, 2);
  assert.match(item.slides[0].sub, /For God so loved/);
  assert.ok(b.search('rv1909', 'caridad sufrida').length >= 1);
});

test('Holyrics: JSON exportado', () => {
  const s = songFromHolyrics({ title: 'X', artist: 'Y', lyrics: { paragraphs: [{ text: 'Título: X\nArtista: Y' }, { text: 'uno\ndos', description: '' }, { text: 'Cristo vive\nen mí', description: 'Coro' }] } });
  assert.strictEqual(s.title, 'X');
  assert.deepStrictEqual(s.sections.map(x => x.label), ['Verso 1', 'Coro']);
});

test('Holyrics: respaldo .zip con .mufl, JSON, TXT e imágenes', async () => {
  const imp = new HolyricsImporter();
  await imp.analyze([path.join(__dirname, 'fixtures', 'respaldo-holyrics.zip')]);
  const sum = imp.summary([]);
  assert.ok(sum.songs >= 3, 'detecta canciones');
  assert.strictEqual(sum.mediaImages, 1);
  assert.strictEqual(sum.unknownCount, 1);
  assert.ok(sum.sample.some(x => x.title === 'Hay Libertad'));
});

function mockFetch(handler) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init }); return handler(url, init); };
  fn.calls = calls; return fn;
}
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');

test('IA Cloudflare: mejora el prompt y genera 4 imágenes (multipart FLUX.2)', async () => {
  const f = mockFetch((url, init) => {
    if (url.includes('llama')) return json({ success: true, result: { response: 'mountains at sunrise, purple sky, no text' } });
    return json({ success: true, result: { image: PNG } });
  });
  const settings = { ai: { provider: 'cloudflare', accountId: 'abc123', textModel: '@cf/meta/llama-3.1-8b-instruct-fast', imageModel: '@cf/black-forest-labs/flux-2-klein-4b', variants: 4 } };
  const ai = new AIService({ getSettings: () => settings, getToken: () => 'TOKEN', fetchImpl: f });
  const p = await ai.enhance('montañas con cielo morado');
  assert.match(p, /mountains/);
  assert.match(f.calls[0].url, /accounts\/abc123\/ai\/run\/@cf\/meta/);
  assert.strictEqual(f.calls[0].init.headers.Authorization, 'Bearer TOKEN');
  const res = await ai.generate(p, { count: 4 });
  assert.strictEqual(res.length, 4);
  assert.ok(res.every(r => r.ok && r.dataURL.startsWith('data:image/png;base64,')));
  const imgCall = f.calls.find(c => c.url.includes('flux-2-klein-4b'));
  assert.match(imgCall.init.headers['Content-Type'], /^multipart\/form-data; boundary=/);
  const body = imgCall.init.body.toString();
  assert.match(body, /name="prompt"/); assert.match(body, /name="width"\r\n\r\n1360/); assert.match(body, /name="height"\r\n\r\n768/);
});

test('IA Cloudflare: JSON para FLUX.1 schnell y errores claros', async () => {
  const f = mockFetch(() => json({ success: false, errors: [{ code: 4006, message: 'you have used up your daily free allocation of 10,000 neurons' }] }, 429));
  const settings = { ai: { provider: 'cloudflare', accountId: 'a', imageModel: '@cf/black-forest-labs/flux-1-schnell' } };
  const ai = new AIService({ getSettings: () => settings, getToken: () => 't', fetchImpl: f });
  await assert.rejects(ai.generate('x', { count: 1 }), /cuota gratuita/);
  assert.strictEqual(JSON.parse(f.calls[0].init.body).steps, 6);
});

test('IA: sin token avisa qué falta', async () => {
  const ai = new AIService({ getSettings: () => ({ ai: { provider: 'cloudflare', accountId: 'a' } }), getToken: () => '', fetchImpl: async () => { throw new Error('no debería llamar'); } });
  await assert.rejects(ai.enhance('x'), /API Token/);
});

test('Holyrics .hbac (ZIP): SQLite con JSON, SQLite por columnas, Biblia MyBible, .mufl, medios y formatos no compatibles', async () => {
  const imp = new HolyricsImporter();
  const s = await imp.analyze([path.join(__dirname, 'fixtures', 'respaldo-completo.hbac')]);
  assert.strictEqual(s.songs, 5);
  assert.strictEqual(s.bibles.length, 1);
  assert.strictEqual(s.mediaVideos + s.mediaImages + s.mediaAudios, 3);
  assert.ok(s.warnings.some(w => /viejo\.avi/.test(w)));
  const g = imp.result.songs.find(x => /fidelidad/.test(x.title));
  assert.deepStrictEqual(g.order, ['Verso 1', 'Coro', 'Verso 2', 'Coro']);
  assert.strictEqual(g.sections[1].translation, 'Great is thy faithfulness');
  assert.strictEqual(g.bpm, 72); assert.strictEqual(g.timeSig, '4/4'); assert.strictEqual(g.group, 'Himnos');
  assert.match(imp.result.bibles[0].books[42][0][0], /Texto 500 1:1/); // 500 = Juan en MyBible
  assert.match(imp.diagnostic(), /data\.db/);
});

test('Holyrics .hbac (GZIP + TAR)', async () => {
  const imp = new HolyricsImporter();
  const s = await imp.analyze([path.join(__dirname, 'fixtures', 'respaldo-gz.hbac')]);
  assert.strictEqual(s.songs, 2);
  assert.strictEqual(s.mediaImages, 1);
});

test('Acordes, comentarios y traducción: el público ve texto limpio, el escenario ve todo', () => {
  const { songSlides } = require('../src/main/songs');
  const sec = parseLyrics('[Coro]\nHay li[D]bertad\n// repetir\n==\nThere is freedom');
  const [sl] = songSlides({ sections: sec });
  assert.strictEqual(sl.text, 'Hay libertad');
  assert.strictEqual(sl.stageText, 'Hay li[D]bertad');
  assert.strictEqual(sl.notes, 'repetir');
  assert.strictEqual(sl.sub, 'There is freedom');
});

test('Importar PowerPoint (.pptx)', async () => {
  const { importPptx } = require('../src/main/importers/pptx');
  const p = await importPptx(path.join(__dirname, 'fixtures', 'anuncios.pptx'), null);
  assert.strictEqual(p.slides.length, 2);
  assert.strictEqual(p.slides[0].title, 'Bienvenidos');
  assert.match(p.slides[1].body, /Miércoles/);
});

test('Fondos web: se pide la versión de máxima calidad (Pexels, Unsplash, Pixabay, WordPress)', () => {
  const { siteCandidates } = require('../src/main/web-quality');
  assert.strictEqual(siteCandidates('https://images.pexels.com/photos/1/pexels-photo-1.jpeg?auto=compress&w=600', 'image')[0], 'https://images.pexels.com/photos/1/pexels-photo-1.jpeg');
  assert.match(siteCandidates('https://videos.pexels.com/video-files/9/9-sd_640_360_30fps.mp4', 'video')[0], /9-hd_1920_1080_30fps\.mp4$/);
  assert.match(siteCandidates('https://images.unsplash.com/photo-1?w=400&q=60', 'image')[0], /w=3840&q=90/);
  assert.match(siteCandidates('https://cdn.pixabay.com/photo/2016/11/29/ocean-1867285_640.jpg', 'image')[0], /_1920\.jpg$/);
  assert.match(siteCandidates('https://cdn.pixabay.com/video/2020/05/25/40130-424930032_tiny.mp4', 'video')[0], /_large\.mp4$/);
  assert.match(siteCandidates('https://x.org/wp-content/uploads/fondo-300x200.jpg', 'image')[0], /fondo\.jpg$/);
});

test('Sugerencias de la Biblia mientras se escribe', () => {
  const b = new Bibles({ biblesDir: '/nonexistent' }, path.join(__dirname, '..', 'resources', 'bibles'));
  assert.deepStrictEqual(b.suggest('rv1909', 'jua').map(x => x.label), ['Juan', '1 Juan', '2 Juan', '3 Juan']);
  assert.strictEqual(b.suggest('rv1909', 'juan 3:16')[0].label, 'Juan 3:16');
  assert.ok(b.suggest('rv1909', 'juan 3:1').every(x => /^Juan 3:1/.test(x.label)));
  assert.strictEqual(b.suggest('rv1909', 'amor de dios')[0].label, 'Juan 5:42'); // frase exacta primero
});

test('Holyrics .hbac real (v2.30): omite internos, detecta .arquivo, evita duplicados, anota .bib y prepara muestras', async () => {
  const imp = new HolyricsImporter();
  const s = await imp.analyze([path.join(__dirname, 'fixtures', 'respaldo-estructura-real.hbac')]);
  assert.strictEqual(s.mediaImages, 1, 'la misma imagen en dos carpetas cuenta una vez');
  assert.strictEqual(s.dupMedia, 1);
  assert.ok(s.internal >= 3);
  assert.ok(s.unknown.some(u => /es_rv1960\.bib .*ilegible/.test(u)), 'un .bib que no se puede descifrar se reporta');
  assert.ok(s.canSample);
  assert.match(imp.diagnostic(), /database\.db › music \(1 filas\): id:number, data:blob/);
  const out = path.join(require('os').tmpdir(), 'muestras-test.zip');
  assert.ok(await imp.exportSamples(out) >= 3);
});

test('Holyrics 2.x cifrado: canciones de database.db, Biblias .bib y configuraciones .hly', async () => {
  const os = require('os'), fs = require('fs');
  const imp = new HolyricsImporter();
  const s = await imp.analyze([path.join(__dirname, 'fixtures', 'respaldo-cifrado-v2.hbac')]);
  assert.strictEqual(s.songs, 2, 'la canción vacía se descarta y la archivada no entra');
  assert.ok(s.warnings.some(w => /archivadas/.test(w)));
  assert.strictEqual(s.unknownCount, 0, 'el .hly cifrado se reconoce como configuración interna');
  const a = imp.result.songs.find(x => x.title === 'Canción de prueba');
  assert.deepStrictEqual(a.sections.map(x => x.label), ['Verso 1', 'Coro', 'Verso 2']);
  assert.deepStrictEqual(a.order, ['Verso 1', 'Coro', 'Verso 2', 'Coro']);
  assert.strictEqual(a.artist, 'Grupo Altarycs');
  assert.strictEqual(a.holyricsId, '1700000000001');
  const b = imp.result.songs.find(x => x.title === 'Himno ordenado');
  assert.deepStrictEqual(b.order, ['Verso 2', 'Verso 1', 'Verso 2'], 'respeta el orden propio de Holyrics');
  assert.deepStrictEqual(s.holyricsBibles.map(x => [x.key, x.name, x.lang]), [['es_prueba', 'Versión de Prueba', 'es'], ['en_test', 'Test Version', 'en']]);
  // Importar: por defecto sólo las Biblias en español; de las copias se usa la más completa
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alt-bib-'));
  const songs = [];
  const store = { biblesDir: dir, all: k => (k === 'songs' ? songs : []), upsert: (k, o) => { o.id = o.id || 's' + songs.length; songs.push(o); return o; } };
  const bibles = new Bibles(store);
  const r = await imp.commit({ store, media: {}, bibles, importMedia: false });
  assert.strictEqual(r.songsImported, 2);
  assert.strictEqual(r.biblesImported, 1);
  const v = bibles.list().find(x => x.name === 'Versión de Prueba');
  assert.ok(v, 'Biblia importada');
  assert.strictEqual(bibles.lookup(v.id, 'Juan 3:16').verses[0].text, 'Versículo de prueba completo.');
});
