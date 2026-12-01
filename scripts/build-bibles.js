// Convierte Biblias de dominio público (formato scrollmapper/bible_databases) al
// formato compacto de Altarycs. Uso: node scripts/build-bibles.js <SpaRV.json> <KJV.json>
const fs = require('fs');
const path = require('path');
const { parseJsonBible, normalizeBooks, serializeBible } = require('../src/main/bible');

const out = path.join(__dirname, '..', 'resources', 'bibles');
const defs = [
  { id: 'rv1909', name: 'Reina-Valera 1909 (dominio público)', abbr: 'RV1909', lang: 'es' },
  { id: 'kjv', name: 'King James Version (public domain)', abbr: 'KJV', lang: 'en' }
];
process.argv.slice(2).forEach((file, i) => {
  const d = defs[i];
  const books = normalizeBooks(parseJsonBible(JSON.parse(fs.readFileSync(file, 'utf8'))));
  fs.writeFileSync(path.join(out, d.id + '.json'), serializeBible({ ...d, books }));
  console.log(d.abbr, books.filter(b => b.length).length, 'libros');
});
