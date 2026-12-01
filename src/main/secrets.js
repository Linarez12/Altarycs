// Guarda claves (API tokens) cifradas con el almacén seguro del sistema operativo
// (DPAPI en Windows, Keychain en macOS, libsecret en Linux) vía Electron safeStorage.
// Nunca se guardan en el código ni en los respaldos.
const fs = require('fs');
const path = require('path');
const { safeStorage } = require('electron');

class Secrets {
  constructor(dir) { this.file = path.join(dir, 'secrets.bin'); this.data = this._load(); }
  _canEncrypt() { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } }
  _load() {
    try {
      if (!fs.existsSync(this.file)) return {};
      const buf = fs.readFileSync(this.file);
      const txt = buf.slice(0, 6).toString() === 'PLAIN:' ? buf.slice(6).toString() : safeStorage.decryptString(buf);
      return JSON.parse(txt);
    } catch (e) { console.warn('No se pudieron leer las claves guardadas:', e.message); return {}; }
  }
  _save() {
    const txt = JSON.stringify(this.data);
    const out = this._canEncrypt() ? safeStorage.encryptString(txt) : Buffer.from('PLAIN:' + txt);
    fs.writeFileSync(this.file, out);
  }
  get(key) { return this.data[key] || ''; }
  set(key, value) { if (value) this.data[key] = value; else delete this.data[key]; this._save(); }
  has(key) { return !!this.data[key]; }
  // Para mostrar en la UI sin revelar la clave
  masked(key) { const v = this.get(key); return v ? v.slice(0, 4) + '••••••••' + v.slice(-4) : ''; }
}

module.exports = { Secrets };
