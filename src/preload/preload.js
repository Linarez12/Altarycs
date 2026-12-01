// Puente seguro entre las ventanas y el proceso principal (sin acceso directo a Node).
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const listeners = {};
for (const ch of ['live', 'store', 'toast', 'windows', 'displays', 'appearance', 'ai:progress', 'web:lyrics']) {
  ipcRenderer.on(ch, (_e, payload) => (listeners[ch] || []).forEach(fn => fn(payload)));
}

contextBridge.exposeInMainWorld('altarycs', {
  call: (method, ...args) => ipcRenderer.invoke('api', method, ...args),
  on: (channel, fn) => { (listeners[channel] = listeners[channel] || []).push(fn); return () => { listeners[channel] = listeners[channel].filter(f => f !== fn); }; },
  // Ruta real de un archivo arrastrado (para importar fondos con arrastrar y soltar)
  pathForFile: file => { try { return webUtils.getPathForFile(file); } catch { return null; } }
});
