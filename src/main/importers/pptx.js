// Importa un PowerPoint (.pptx) como presentación de anuncios:
// texto de cada diapositiva (primer párrafo = título) y la imagen más grande como fondo.
const path = require('path');
const AdmZip = require('adm-zip');

const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

function slideText(xml) {
  const paras = [];
  for (const p of xml.split(/<a:p[ >]/).slice(1)) {
    const runs = [...p.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(m => decode(m[1]));
    const t = runs.join('').replace(/\s+/g, ' ').trim();
    if (t) paras.push(t);
  }
  return paras;
}

async function importPptx(file, media) {
  const zip = new AdmZip(file);
  const slideFiles = zip.getEntries().map(e => e.entryName).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/(\d+)\.xml/)[1]) - Number(b.match(/(\d+)\.xml/)[1]));
  if (!slideFiles.length) throw new Error('El archivo no tiene diapositivas');
  const slides = [];
  const imported = new Map();
  for (const sf of slideFiles) {
    const xml = zip.readAsText(sf);
    const paras = slideText(xml);
    let bgId = null;
    // Imagen más grande referenciada por la diapositiva -> fondo
    const relsName = sf.replace('slides/', 'slides/_rels/') + '.rels';
    const rels = zip.getEntry(relsName) ? zip.readAsText(relsName) : '';
    const imgs = [...rels.matchAll(/Target="\.\.\/media\/([^"]+\.(?:png|jpe?g|gif|webp|bmp))"/gi)].map(m => 'ppt/media/' + m[1]);
    const biggest = imgs.map(n => zip.getEntry(n)).filter(Boolean).sort((a, b) => b.header.size - a.header.size)[0];
    if (biggest && biggest.header.size > 30000 && media) {
      if (!imported.has(biggest.entryName)) {
        try { const rec = await media.importBuffer(biggest.getData(), path.basename(biggest.entryName), { source: 'pptx', name: `${path.basename(file, '.pptx')} — ${path.basename(biggest.entryName)}` }); imported.set(biggest.entryName, rec.id); } catch {}
      }
      bgId = imported.get(biggest.entryName) || null;
    }
    slides.push({ title: paras[0] || '', body: paras.slice(1).join('\n'), bgId });
  }
  return { title: path.basename(file).replace(/\.pptx$/i, ''), slides, source: 'pptx' };
}

module.exports = { importPptx, slideText };
