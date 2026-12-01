// Control remoto por Wi-Fi: un servidor HTTP mínimo (sin dependencias) que sirve una
// página ligera para celular/tablet. Usa Server-Sent Events para recibir el estado y
// POST para mandar comandos. Protegido con PIN de 4-6 dígitos.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

class RemoteServer {
  constructor({ live, getPin, onCommand, getPlaylist, htmlPath }) {
    this.live = live; this.getPin = getPin; this.onCommand = onCommand; this.getPlaylist = getPlaylist; this.htmlPath = htmlPath;
    this.server = null; this.clients = new Set(); this.unsub = null;
  }

  addresses(port) {
    const out = [];
    for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(`http://${i.address}:${port}`);
    return out;
  }

  start(port) {
    if (this.server) return;
    this.server = http.createServer((req, res) => this.handle(req, res));
    this.server.on('error', e => console.error('Servidor remoto:', e.message));
    this.server.listen(port, '0.0.0.0');
    this.port = port;
    this.unsub = this.live.subscribe(snap => this.broadcast(snap));
  }

  stop() {
    this.unsub?.(); this.unsub = null;
    for (const c of this.clients) { try { c.end(); } catch {} }
    this.clients.clear();
    this.server?.close(); this.server = null;
  }

  authed(req) {
    const pin = this.getPin();
    if (!pin) return true;
    const u = new URL(req.url, 'http://x');
    return (req.headers['x-pin'] || u.searchParams.get('pin')) === pin;
  }

  slim(s) {
    return {
      title: s.item?.title || '', kind: s.item?.kind || '', index: s.index, total: s.total,
      slides: (s.item?.slides || []).map(x => ({ label: x.label, text: x.text.slice(0, 160) })),
      blackout: s.blackout, clearText: s.clearText, logo: s.logo, alert: s.alert?.text || '', timer: s.timer, auto: s.auto?.running, player: s.player?.mediaId ? { title: s.player.title, status: s.player.status } : null, now: Date.now()
    };
  }

  broadcast(snap) {
    const data = `data: ${JSON.stringify(this.slim(snap))}\n\n`;
    for (const c of this.clients) { try { c.write(data); } catch {} }
  }

  handle(req, res) {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return fs.createReadStream(this.htmlPath).pipe(res);
    }
    if (!this.authed(req)) { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end('{"error":"PIN incorrecto"}'); }
    if (u.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify(this.slim(this.live.snapshot()))}\n\n`);
      this.clients.add(res);
      req.on('close', () => this.clients.delete(res));
      return;
    }
    if (u.pathname === '/api/playlist') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(this.getPlaylist()));
    }
    if (u.pathname === '/api/cmd' && req.method === 'POST') {
      let body = '';
      req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
      req.on('end', () => {
        try { const cmd = JSON.parse(body || '{}'); this.onCommand(cmd); res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); }
        catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: e.message })); }
      });
      return;
    }
    res.writeHead(404); res.end();
  }
}

module.exports = { RemoteServer };
