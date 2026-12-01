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
    for (const [i, v] of ['songs', 'bible', 'presentations', 'playlists', 'themes', 'media', 'ai', 'import', 'backups', 'settings'].entries()) {
      await w.webContents.executeJavaScript(`window.__go('${v}')`);
      await wait(1300);
      await shot(w, path.join(dir, `${String(i + 5).padStart(2, '0')}-${v}.png`));
    }
    // Editor de canción abierto
    await w.webContents.executeJavaScript(`window.__go('songs', { songId: '${'${first.id}'}' })`.replace('${first.id}', first.id));
    await wait(1300); await shot(w, path.join(dir, '16-editor-cancion.png'));
    // Importador de Holyrics: análisis y reporte
    const fixture = path.join(__dirname, '..', '..', 'test', 'fixtures', 'respaldo-holyrics.zip');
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
