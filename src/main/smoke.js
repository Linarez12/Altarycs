// Prueba automática de humo (sólo para desarrollo): recorre las vistas y guarda capturas.
// Uso: ALTARYCS_SMOKE=carpeta ALTARYCS_USERDATA=/tmp/x electron . --no-sandbox
const fs = require('fs');
const path = require('path');
const wait = ms => new Promise(r => setTimeout(r, ms));

async function shot(w, file) { const img = await w.webContents.capturePage(); fs.writeFileSync(file, img.toPNG()); }

exports.run = async ({ win, api, store, live, toggleOutput, dir }) => {
  fs.mkdirSync(dir, { recursive: true });
  const log = [];
  const w = win.control;
  w.webContents.on('console-message', (e) => { const m = e.message ?? e; log.push(`[${e.level ?? ''}] ${m}`); });
  await new Promise(r => w.webContents.once('did-finish-load', r));
  w.setSize(1600, 940);
  await wait(1500);
  try {
    // Datos de ejemplo
    if (!store.all('songs').length) {
      const lyr = '[Verso 1]\nHay libertad\nen la casa de Dios,\nhay libertad,\nhay libertad.\n\n[Coro]\nDonde está el Espíritu de Dios\nhay libertad\n\n[Verso 2]\nHay sanidad\nen la casa de Dios';
      for (const t of ['Hay Libertad', 'Cuán Grande es Él', 'Vengo a Adorarte', 'Santo, Santo, Santo', 'Grande y Fiel', 'Tu Fidelidad'])
        api['songs.save']({ title: t, artist: 'Ejemplo', group: 'Adoración', sections: api['songs.parse'](lyr) });
      const pl = store.all('playlists')[0];
      pl.items = store.all('songs').slice(0, 4).map((s, i) => ({ id: 'x' + i, type: 'song', refId: s.id }));
      pl.items.push({ id: 'xb', type: 'bible', title: 'Juan 15:1-5', ref: { kind: 'bible', book: 42, chapter: 15, verses: [1, 2, 3, 4, 5] } });
      api['presentations.save']({ title: 'Anuncios', slides: [{ title: 'Bienvenidos', body: 'Domingo 10:00 a.m. — Culto general' }, { title: 'Ayuno congregacional', body: 'Miércoles 6:00 p.m.' }] });
      await wait(600);
      await w.webContents.executeJavaScript("location.reload()");
      await wait(2500);
    }
    const first = store.all('songs')[0];
    api['live.cmd']({ action: 'show', spec: { kind: 'song', id: first.id }, index: 0 });
    await w.webContents.executeJavaScript(`window.__go('home')`);
    await wait(800);
    await w.webContents.executeJavaScript(`document.querySelector('.list .li')?.click()`);
    await wait(1200);
    await shot(w, path.join(dir, '01-inicio.png'));
    toggleOutput('output', true); toggleOutput('stage', true);
    await wait(2500);
    if (win.output) await shot(win.output, path.join(dir, '02-proyeccion.png'));
    api['live.cmd']({ action: 'next' });
    api['live.cmd']({ action: 'timer', op: 'set', seconds: 300, label: 'Predicación' });
    api['live.cmd']({ action: 'timer', op: 'start' });
    await wait(1200);
    if (win.stage) await shot(win.stage, path.join(dir, '03-escenario.png'));
    api['live.cmd']({ action: 'show', spec: { kind: 'bible', book: 42, chapter: 3, verses: [16], secondary: 'kjv' } });
    api['live.cmd']({ action: 'alert', alert: { text: 'Auto mal estacionado placas P-123ABC', seconds: 60 } });
    await wait(1500);
    if (win.output) await shot(win.output, path.join(dir, '04-biblia-bilingue.png'));
    api['live.cmd']({ action: 'alert', alert: null });
    for (const [i, v] of ['songs', 'bible', 'presentations', 'playlists', 'themes', 'media', 'ai', 'import', 'backups', 'settings', 'team', 'reports'].entries()) {
      await w.webContents.executeJavaScript(`window.__go('${v}')`);
      await wait(1300);
      await shot(w, path.join(dir, `${String(i + 5).padStart(2, '0')}-${v}.png`));
    }
    // ---- Funciones nuevas: acordes/traducción en escenario, favoritos, auto, pie, agenda ----
    const chordSong = api['songs.save']({ title: 'Grande es tu fidelidad', artist: 'Himno', key: 'D', bpm: 72, notes: 'Entrar suave', group: 'Himnos',
      sections: api['songs.parse']('[Verso 1]\nOh [D]Dios e[G]terno, tu miseri[A]cordia\n// sólo piano\n==\nGreat is thy faithfulness\n\n[Coro]\nGrande es tu fideli[D]dad'), order: ['Verso 1', 'Coro', 'Verso 1'] });
    store.setSettings({ favorites: [{ type: 'song', refId: chordSong.id, title: chordSong.title }, { type: 'bible', ref: { kind: 'bible', book: 18, chapter: 23, verses: [1, 2] }, title: 'Salmos 23:1-2' }], footer: { counter: true } });
    const sv = api['collection.save']('services', { name: 'Culto dominical', weekday: 0, time: '10:00', roles: ['Dirección de alabanza', 'Voz', 'Guitarra', 'Proyección'], active: true });
    const mem = api['collection.save']('members', { name: 'Ana López', roles: ['Voz', 'Dirección de alabanza'] });
    const d = new Date(); d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    api['collection.save']('events', { kind: 'service', serviceId: sv.id, name: sv.name, date: iso, time: '10:00', assignments: [{ role: 'Voz', memberId: mem.id }], playlistId: store.all('playlists')[0].id });
    await w.webContents.executeJavaScript('location.reload()'); await wait(2500);
    api['live.cmd']({ action: 'show', spec: { kind: 'song', id: chordSong.id }, index: 0 });
    api['live.cmd']({ action: 'auto', op: 'start', seconds: 30 });
    await w.webContents.executeJavaScript(`window.__go('home')`); await wait(1500);
    await shot(w, path.join(dir, '20-inicio-favoritos-auto.png'));
    if (win.stage) await shot(win.stage, path.join(dir, '21-escenario-acordes.png'));
    if (win.output) await shot(win.output, path.join(dir, '22-proyeccion-pie-traduccion.png'));
    api['live.cmd']({ action: 'auto', op: 'stop' });
    api['live.cmd']({ action: 'timer', op: 'set', seconds: 600, label: 'El culto comienza en', fullscreen: true });
    api['live.cmd']({ action: 'timer', op: 'start' });
    await wait(1200); if (win.output) await shot(win.output, path.join(dir, '23-cuenta-regresiva.png'));
    api['live.cmd']({ action: 'timer', op: 'reset', fullscreen: false });
    // Reproductor de audio (WAV real de 4 s) y título en la lista
    const wav = path.join(require('os').tmpdir(), 'tono-prueba.wav');
    { const sr = 8000, n = sr * 4, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(3000 * Math.sin(i / 8)), 44 + i * 2); fs.writeFileSync(wav, b); }
    const [aud] = await api['media.importPaths']([wav], 'audio');
    const pl0 = store.all('playlists')[0]; pl0.items.unshift({ id: 'tt', type: 'title', title: 'Alabanza' }); pl0.items.push({ id: 'au', type: 'media', refId: aud.id }); store.save('playlists');
    await w.webContents.executeJavaScript('location.reload()'); await wait(2500);
    api['live.cmd']({ action: 'player', op: 'play', id: aud.id });
    await wait(2200);
    await shot(w, path.join(dir, '24-reproductor-audio.png'));
    log.push('Reproductor: ' + JSON.stringify(live.state.player));
    await w.webContents.executeJavaScript(`window.__go('team')`); await wait(1500);
    await shot(w, path.join(dir, '25-agenda.png'));
    api['live.cmd']({ action: 'player', op: 'stop' });
    try { const ed = await api['export.images']({ spec: { kind: 'song', id: chordSong.id }, size: '1280x720', format: 'jpg', dir: path.join(dir, 'export') }); log.push('Exportadas: ' + fs.readdirSync(ed).join(',')); } catch (e) { log.push('EXPORT ERROR ' + e.message); }
    // ---- v1.2: editor con letra larga, sugerencias de Biblia, animar fondo, clic derecho web ----
    const longLyrics = Array.from({ length: 13 }, (_, i) => `[Verso ${i + 1}]\nOh-oh-oh\nLevante sus manos\nMe viste a mí, cuando nadie me vio\nMe amaste a mí, cuando nadie me amó`).join('\n\n');
    const longSong = api['songs.save']({ title: 'La niña de tus ojos', tags: ['web'], sections: api['songs.parse'](longLyrics) });
    await wait(800); await w.webContents.executeJavaScript('location.reload()'); await wait(2500);
    await w.webContents.executeJavaScript(`window.__go('songs', { songId: '${'X'}' })`.replace('X', longSong.id)); await wait(1500);
    await shot(w, path.join(dir, '26-editor-letra-larga.png'));
    await w.webContents.executeJavaScript(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Arreglo')).click()`); await wait(700);
    await shot(w, path.join(dir, '27-arreglo-ventana.png'));
    await w.webContents.executeJavaScript(`document.querySelector('.modal-wrap .modal-foot button').click()`); await wait(300);
    await w.webContents.executeJavaScript(`window.__go('bible')`); await wait(1200);
    await w.webContents.executeJavaScript(`(() => { const i = document.querySelector('.search input'); i.focus(); i.value = 'juan 3:1'; i.dispatchEvent(new Event('input')); })()`); await wait(900);
    await shot(w, path.join(dir, '28-biblia-sugerencias.png'));
    await w.webContents.executeJavaScript(`(() => { const i = document.querySelector('.search input'); i.value = 'amor de dios'; i.dispatchEvent(new Event('input')); })()`); await wait(900);
    await shot(w, path.join(dir, '29-biblia-sugerencias-palabras.png'));
    // ---- v1.4: Biblia estilo Holyrics, lista de diapositivas y Solo fondo ----
    await w.webContents.executeJavaScript(`(() => { const i = document.querySelector('.search input'); i.value = ''; i.dispatchEvent(new Event('input')); i.blur(); document.querySelectorAll('.bsug').forEach(x => x.remove()); document.querySelectorAll('.bk')[18].click(); })()`); await wait(900);
    await w.webContents.executeJavaScript(`document.querySelectorAll('.num-grid.ch button')[22].click()`); await wait(900);
    await w.webContents.executeJavaScript(`document.querySelectorAll('.num-grid.vs button')[0].click()`); await wait(900);
    api['live.cmd']({ action: 'next' }); await wait(1000);
    await shot(w, path.join(dir, '31-biblia-navegador.png'));
    log.push('Biblia en vivo: ' + JSON.stringify(live.state.item?.slides?.[live.state.index]?.ref));
    api['live.cmd']({ action: 'show', spec: { kind: 'song', id: chordSong.id }, index: 1 });
    api['live.cmd']({ action: 'clearText', value: true }); api['live.cmd']({ action: 'next' });
    log.push('Solo fondo se mantiene al avanzar: ' + live.state.clearText);
    await w.webContents.executeJavaScript(`window.__go('home')`); await wait(900);
    await w.webContents.executeJavaScript(`import('./js/views/home.js').then(m => m.setPreview({ kind: 'song', id: '${chordSong.id}' }))`); await wait(1200);
    await shot(w, path.join(dir, '32-inicio-lista-solo-fondo.png'));
    api['live.cmd']({ action: 'clearText', value: false });
    await w.webContents.executeJavaScript(`document.querySelectorAll('.tabs .tab')[1].click()`); await wait(900);
    await shot(w, path.join(dir, '33-inicio-biblia-libros.png'));
    await w.webContents.executeJavaScript(`document.querySelectorAll('.bk')[42].click()`); await wait(700);
    await w.webContents.executeJavaScript(`document.querySelectorAll('.num-grid button')[2].click()`); await wait(900);
    await w.webContents.executeJavaScript(`document.querySelectorAll('.list .verse')[15].click()`); await wait(1200);
    await shot(w, path.join(dir, '34-inicio-biblia-capitulo.png'));
    // ---- QA v1.4.1: comprobaciones automáticas de errores reportados ----
    const qa = (name, ok, extra = '') => log.push(`QA ${ok ? 'OK ' : 'FALLA'} ${name}${extra ? ' — ' + extra : ''}`);
    {
      const bgs = store.all('media').filter(m => (m.type === 'image' || m.type === 'color') && m.id !== 'bg-black');
      const songBg = bgs[0], manual = bgs[1];
      const s2 = api['songs.save']({ ...store.all('songs')[0], bgId: songBg.id });
      api['live.cmd']({ action: 'background', id: manual.id });
      api['live.cmd']({ action: 'show', spec: { kind: 'song', id: s2.id } });
      qa('Fondo propio de la canción reemplaza al manual', live.snapshot().background?.id === songBg.id, `${live.snapshot().background?.id} vs ${songBg.id}`);
      api['live.cmd']({ action: 'show', spec: { kind: 'song', id: chordSong.id } });
      api['live.cmd']({ action: 'background', id: manual.id });
      qa('Fondo manual se aplica a canción sin fondo', live.snapshot().background?.id === manual.id);
      // Buscador de Inicio: escribir no debe quitar el foco
      await w.webContents.executeJavaScript(`window.__go('home')`); await wait(900);
      await w.webContents.executeJavaScript(`document.querySelectorAll('.tabs .tab')[0].click()`); await wait(500);
      const sr = await w.webContents.executeJavaScript(`(async () => { const i = document.querySelector('#lib-search'); i.focus(); for (const ch of 'niña') { i.value += ch; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 60)); } await new Promise(r => setTimeout(r, 600)); return { focus: document.activeElement === document.querySelector('#lib-search'), value: document.querySelector('#lib-search').value, items: document.querySelector('.home > section .list').querySelectorAll('.li').length, titles: [...document.querySelector('.home > section .list').querySelectorAll('.li b')].map(b => b.textContent) }; })()`);
      qa('Buscador de canciones conserva el foco y filtra', sr.focus && sr.value === 'niña' && sr.items === 1, JSON.stringify(sr));
      await w.webContents.executeJavaScript(`(() => { const i = document.querySelector('#lib-search'); i.value = ''; i.dispatchEvent(new Event('input')); })()`);
      // Video de la lista como fondo: la letra debe verse encima
      const mp4 = path.join(require('os').tmpdir(), 'video-prueba.mp4');
      try { require('child_process').execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-t', '4', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', mp4]); } catch {}
      if (fs.existsSync(mp4)) {
        const [vid] = await api['media.importPaths']([mp4], 'background');
        api['live.cmd']({ action: 'show', spec: { kind: 'media', id: vid.id } }); await wait(1500);
        api['live.cmd']({ action: 'show', spec: { kind: 'song', id: chordSong.id } }); await wait(1500);
        const asBg = win.output ? await win.output.webContents.executeJavaScript(`(() => { const p = document.querySelector('.pj-player'); return { on: p.classList.contains('on'), asBg: p.classList.contains('as-bg') }; })()`) : null;
        qa('Video en reproducción queda detrás de la letra', !!asBg?.on && !!asBg?.asBg, JSON.stringify(asBg));
        if (win.output) await shot(win.output, path.join(dir, '35-video-con-letra.png'));
        api['live.cmd']({ action: 'player', op: 'stop' });
      }
      // Biblia: del último versículo pasa al capítulo siguiente y vuelve
      api['live.cmd']({ action: 'show', spec: { kind: 'bible', book: 18, chapter: 23 }, index: 5 });
      api['live.cmd']({ action: 'next' });
      const r1 = live.state.item?.slides?.[live.state.index]?.ref || '';
      api['live.cmd']({ action: 'prev' });
      const r2 = live.state.item?.slides?.[live.state.index]?.ref || '';
      qa('Lectura continua entre capítulos', /Salmos 24:1 /.test(r1) && /Salmos 23:6 /.test(r2), `${r1} → ${r2}`);
      // Temas: se ofrecen todos los fondos
      await w.webContents.executeJavaScript(`window.__go('themes')`); await wait(1000);
      const nT = await w.webContents.executeJavaScript(`document.querySelectorAll('.bgp-grid .bg-tile').length`);
      const nM = store.all('media').filter(m => m.role !== 'logo' && m.type !== 'audio').length;
      qa('Temas muestra todos los fondos', nT === nM + 1, `${nT - 1} de ${nM}`);
      await shot(w, path.join(dir, '36-temas-fondos.png'));
    }
    // Animar fondo: abrir la ventana y grabar un bucle corto de prueba
    const aiImg = store.all('media').find(m => m.source === 'ai') || (await api['media.importPaths']([path.join(__dirname, '..', '..', 'docs', 'capturas', '02-proyeccion.png')], 'background'))[0];
    if (aiImg) {
      await w.webContents.executeJavaScript(`import('./js/animate.js').then(a => a.openAnimator(${JSON.stringify(aiImg)}))`); await wait(2000);
      await shot(w, path.join(dir, '30-animar-fondo.png'));
      const r = await w.webContents.executeJavaScript(`(async () => { const a = await import('./js/animate.js'); const im = new Image(); im.crossOrigin = 'anonymous'; im.src = 'media://file/' + encodeURIComponent(${JSON.stringify(aiImg.file)}); await im.decode();
        const opts = { seed: 3, effects: { motion: { on: true, amount: 60, style: 'breathe' }, particles: { on: true, amount: 60 }, rays: { on: true, amount: 50 }, bokeh: { on: true, amount: 50 }, color: { on: true, amount: 40 }, darken: { on: false, amount: 0 } } };
        const { blob, ext } = await a.recordLoop(im, opts, { W: 640, H: 360, T: 3 }); return { size: blob.size, ext, mp4: MediaRecorder.isTypeSupported('video/mp4;codecs=avc1') }; })()`);
      log.push('Video animado de prueba: ' + JSON.stringify(r));
      await w.webContents.executeJavaScript(`document.querySelector('.modal-wrap')?.querySelector('.modal-head button')?.click()`);
    }
    // Navegador integrado: página que bloquea el clic derecho y tapa la imagen con una capa
    const http = require('http');
    const page = `<html><body style="margin:0"><div style="position:relative;width:800px;height:450px"><img id="foto" src="/foto.jpg" srcset="/foto.jpg 600w, /foto-grande.jpg 1920w" style="width:800px;height:450px"><div style="position:absolute;inset:0"></div></div>
      <script>document.addEventListener('contextmenu', e => { e.preventDefault(); document.title = 'BLOQUEADO'; });</script></body></html>`;
    const jpg = fs.readFileSync(path.join(__dirname, '..', '..', 'build', 'icon.png'));
    const srv = http.createServer((q, s) => { if (q.url === '/') { s.writeHead(200, { 'Content-Type': 'text/html' }); s.end(page); } else { s.writeHead(200, { 'Content-Type': 'image/png' }); s.end(jpg); } }).listen(0);
    const port = srv.address().port;
    const { BrowserWindow: BW } = require('electron');
    const bw = new BW({ show: true, width: 900, height: 600, webPreferences: { preload: path.join(__dirname, '..', 'preload', 'web-preload.js'), sandbox: true, contextIsolation: true } });
    await bw.loadURL(`http://127.0.0.1:${port}/`); await wait(800);
    let menuSeen = null;
    bw.webContents.on('context-menu', async (_e, p) => { const { findMediaAt } = require('./web-quality'); menuSeen = { mediaType: p.mediaType, found: await findMediaAt(bw.webContents, p.x, p.y) }; });
    bw.webContents.sendInputEvent({ type: 'mouseDown', x: 300, y: 200, button: 'right', clickCount: 1 });
    bw.webContents.sendInputEvent({ type: 'mouseUp', x: 300, y: 200, button: 'right', clickCount: 1 });
    await wait(1200);
    log.push('Clic derecho en página que lo bloquea: título=' + bw.webContents.getTitle() + ' menú=' + JSON.stringify(menuSeen));
    bw.destroy(); srv.close();
    log.push('Slides canción acordes: ' + JSON.stringify(live.snapshot().item?.slides?.[0]));
    // Editor de canción abierto
    await w.webContents.executeJavaScript(`window.__go('songs', { songId: '${'${first.id}'}' })`.replace('${first.id}', first.id));
    await wait(1300); await shot(w, path.join(dir, '16-editor-cancion.png'));
    // Importador de Holyrics: análisis y reporte
    const fixture = path.join(__dirname, '..', '..', 'test', 'fixtures', process.env.ALTARYCS_FIXTURE || 'respaldo-holyrics.zip');
    await w.webContents.executeJavaScript(`window.__go('import')`); await wait(800);
    await w.webContents.executeJavaScript(`window.__importPaths(${JSON.stringify([fixture])})`); await wait(1500);
    await shot(w, path.join(dir, '17-import-reporte-previo.png'));
    await w.webContents.executeJavaScript(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Importar ') && b.textContent.includes('canciones')).click()`);
    await wait(2500); await shot(w, path.join(dir, '18-import-final.png'));
    log.push('Canciones tras importar: ' + store.all('songs').length);
    // Flujo de IA con respuestas simuladas (no hay red hacia Cloudflare en las pruebas)
    store.setSettings({ ai: { accountId: 'prueba' } });
    const fake = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', '..', 'build', 'icon.png')).toString('base64');
    const origStatus = api['ai.status'];
    api['ai.status'] = () => ({ ...origStatus(), hasToken: true, masked: 'cfut••••6cfe' });
    api['ai.enhance'] = async () => 'majestic mountains at sunrise, purple sky, golden light, no text, calm center';
    api['ai.generate'] = async () => [1, 2, 3, 4].map(() => ({ ok: true, dataURL: fake, mime: 'image/png' }));
    await w.webContents.executeJavaScript('location.reload()'); await wait(2500);
    await w.webContents.executeJavaScript(`window.__go('ai', { aiPrompt: 'Fondo de adoración con montañas, cielo morado y luz dorada' })`); await wait(1000);
    await w.webContents.executeJavaScript(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Generar fondos').click()`); await wait(1500);
    await w.webContents.executeJavaScript(`document.querySelector('.ai-result').click()`); await wait(1200);
    await w.webContents.executeJavaScript(`document.querySelector('.crop-box').scrollIntoView()`); await wait(400);
    await shot(w, path.join(dir, '19-ia-editor.png'));
    await w.webContents.executeJavaScript(`[...document.querySelectorAll('button')].find(b => b.textContent === 'Guardar y aplicar en vivo').click()`); await wait(1500);
    log.push('Fondos IA guardados: ' + store.all('media').filter(m => m.source === 'ai').length + ' / fondo en vivo: ' + live.snapshot().background?.name);
    await w.webContents.executeJavaScript(`document.documentElement.dataset.theme='light'; window.__go('home')`);
    await wait(1300);
    await shot(w, path.join(dir, '15-inicio-claro.png'));
  } catch (e) { log.push('SMOKE ERROR ' + e.stack); }
  fs.writeFileSync(path.join(dir, 'console.log'), log.join('\n'));
  setTimeout(() => process.exit(0), 300);
};
