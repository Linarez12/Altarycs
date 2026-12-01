// Respaldos: un clic antes de cada reunión, más un respaldo automático diario al abrir.
// Se guardan como .zip en <userData>/backups (y se pueden exportar a una USB).
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

class Backups {
  constructor(store) { this.store = store; }

  list() {
    return fs.readdirSync(this.store.backupDir).filter(f => f.endsWith('.zip')).map(f => {
      const st = fs.statSync(path.join(this.store.backupDir, f));
      return { name: f, file: path.join(this.store.backupDir, f), size: st.size, date: st.mtimeMs };
    }).sort((a, b) => b.date - a.date);
  }

  create({ includeMedia = false, label = 'manual', dest = null } = {}) {
    this.store.flushAll();
    const zip = new AdmZip();
    zip.addLocalFolder(this.store.dataDir, 'data', f => !/\.(tmp|bak)$/.test(f));
    if (fs.existsSync(this.store.biblesDir)) zip.addLocalFolder(this.store.biblesDir, 'bibles');
    if (includeMedia) zip.addLocalFolder(this.store.mediaDir, 'media');
    zip.addFile('altarycs-backup.json', Buffer.from(JSON.stringify({ app: 'Altarycs', version: 1, date: new Date().toISOString(), includeMedia })));
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const file = dest || path.join(this.store.backupDir, `altarycs-${label}-${stamp}.zip`);
    zip.writeZip(file);
    this.prune();
    return file;
  }

  prune() {
    const max = this.store.settings.maxBackups || 15;
    const auto = this.list().filter(b => b.name.includes('-auto-'));
    for (const b of auto.slice(max)) { try { fs.unlinkSync(b.file); } catch {} }
  }

  autoDaily() {
    if (!this.store.settings.autoBackupDaily) return null;
    const today = new Date().toISOString().slice(0, 10);
    if (this.list().some(b => b.name.includes('-auto-' + today))) return null;
    return this.create({ label: 'auto' });
  }

  restore(file) {
    const zip = new AdmZip(file);
    if (!zip.getEntry('altarycs-backup.json')) throw new Error('Este archivo no es un respaldo de Altarycs.');
    // Antes de restaurar, guardamos el estado actual por si acaso
    this.create({ label: 'antes-de-restaurar' });
    for (const e of zip.getEntries()) {
      if (e.isDirectory) continue;
      const [top, ...rest] = e.entryName.split('/');
      const target = { data: this.store.dataDir, bibles: this.store.biblesDir, media: this.store.mediaDir }[top];
      if (!target || !rest.length) continue;
      const out = path.join(target, ...rest);
      if (!out.startsWith(target)) continue; // protección contra rutas maliciosas
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, e.getData());
    }
    this.store.reloadFromDisk();
    return true;
  }

  remove(name) { const f = path.join(this.store.backupDir, path.basename(name)); if (fs.existsSync(f)) fs.unlinkSync(f); }
}

module.exports = { Backups };
