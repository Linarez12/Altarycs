// Estado "En vivo": vive en el proceso principal y se transmite a todas las salidas
// (proyección, monitor de escenario, control y control remoto por Wi-Fi).
// Las salidas sólo dibujan lo que reciben: si una ventana se recarga, se resincroniza sola.

class Live {
  constructor(store) {
    this.store = store;
    this.subs = new Set();
    this.state = {
      rev: 0,
      // Contenido que está al aire
      item: null,          // { kind:'song'|'bible'|'presentation'|'media'|'text', id, title, slides:[{label,text,sub,ref,bgId}], themeId, bgId }
      index: 0,
      // Capas
      blackout: false,     // pantalla negra
      clearText: false,    // ocultar texto pero dejar fondo
      logo: false,         // mostrar logo
      bgOverrideId: null,  // fondo elegido manualmente (sobrescribe tema)
      alert: null,         // { text, style:'bar'|'ticker', target:'all'|'stage', until }
      stageMessage: '',    // mensaje sólo para el monitor de escenario
      timer: { mode: 'stopped', duration: 300, endAt: 0, remaining: 300, showOnOutput: false, fullscreen: false, label: '' },
      clockOnOutput: false,  // reloj en la esquina de la proyección
      attention: 0,          // "llamar la atención" en el escenario (marca de tiempo)
      auto: { running: false, seconds: 8, loop: true }, // presentación automática
      // Reproductor de audio/video (el video se ve en la proyección; el audio suena en el control)
      player: { mediaId: null, kind: null, title: '', status: 'stopped', loop: false, volume: 1, seek: null, nonce: 0 }
    };
    this._autoTimer = null;
  }

  subscribe(fn) { this.subs.add(fn); fn(this.snapshot()); return () => this.subs.delete(fn); }

  snapshot() {
    const s = this.state;
    const slides = s.item?.slides || [];
    return {
      ...s,
      current: s.item ? slides[s.index] || null : null,
      next: s.item ? slides[s.index + 1] || null : null,
      total: slides.length,
      theme: this.resolveTheme(),
      background: this.resolveBackground(),
      logoMedia: this.store.settings.logoId ? this.store.get('media', this.store.settings.logoId) : null,
      settings: {
        transition: this.store.settings.transition,
        transitionMs: this.store.settings.transitionMs,
        stageShowBackground: this.store.settings.stageShowBackground,
        videoMuted: this.store.settings.videoMuted,
        videoVolume: this.store.settings.videoVolume,
        showReference: this.store.settings.bible.showReference,
        stage: this.store.settings.stage,
        footer: this.store.settings.footer
      },
      playerMedia: s.player.mediaId ? this.store.get('media', s.player.mediaId) : null,
      now: Date.now()
    };
  }

  resolveTheme() {
    const id = this.state.item?.themeId || this.store.settings.defaultThemeId;
    return this.store.get('themes', id) || this.store.all('themes')[0] || null;
  }

  resolveBackground() {
    const s = this.state;
    const cur = s.item?.slides?.[s.index];
    const id = s.bgOverrideId || cur?.bgId || s.item?.bgId || this.resolveTheme()?.bgId || 'bg-black';
    return this.store.get('media', id) || this.store.get('media', 'bg-black');
  }

  emit() {
    this.state.rev++;
    const snap = this.snapshot();
    for (const fn of this.subs) { try { fn(snap); } catch (e) { console.error(e); } }
  }

  // ---- Comandos ----
  show(item, index = 0) {
    // Si lo que se proyecta trae su propio fondo o tema (p. ej. la canción tiene fondo predeterminado),
    // ese fondo manda: se quita el fondo elegido a mano.
    if (item && (item.bgId || item.themeId || item.slides?.some(sl => sl.bgId))) this.state.bgOverrideId = null;
    this.state.item = item;
    this.state.index = Math.max(0, Math.min(index, (item?.slides?.length || 1) - 1));
    this.state.clearText = false;
    this.state.blackout = false;
    this.state.logo = false;
    this.emit();
  }
  go(index) {
    if (!this.state.item) return;
    const n = this.state.item.slides.length;
    this.state.index = Math.max(0, Math.min(index, n - 1));
    // "Solo fondo" se mantiene al cambiar de diapositiva (p. ej. mientras se ministra):
    // el operador puede moverse por la letra sin que aparezca en la pantalla.
    this.emit();
  }
  next() {
    const s = this.state;
    if (s.item && s.index >= s.item.slides.length - 1 && s.auto.running && s.auto.loop) return this.go(0);
    this.go(s.index + 1);
  }
  prev() { this.go(this.state.index - 1); }
  toggle(key, value) {
    this.state[key] = typeof value === 'boolean' ? value : !this.state[key];
    if (key === 'blackout' && this.state.blackout) this.state.logo = false;
    if (key === 'logo' && this.state.logo) this.state.blackout = false;
    this.emit();
  }
  clearAll() {
    this.autoStop(false);
    this.state.item = null; this.state.index = 0; this.state.clearText = false;
    this.state.blackout = false; this.state.logo = false; this.state.bgOverrideId = null; this.state.alert = null;
    this.emit();
  }
  setBackground(id) { this.state.bgOverrideId = id; this.emit(); }
  setTheme(themeId) { if (this.state.item) { this.state.item = { ...this.state.item, themeId }; this.emit(); } }
  alert(a) { this.state.alert = a && a.text ? { style: 'bar', target: 'all', ...a, until: a.seconds ? Date.now() + a.seconds * 1000 : 0 } : null; this.emit(); }
  stageMessage(text) { this.state.stageMessage = text || ''; this.emit(); }
  timer(cmd) {
    const t = this.state.timer;
    if (cmd.op === 'set') { t.duration = cmd.seconds; t.remaining = cmd.seconds; t.mode = 'stopped'; t.label = cmd.label ?? t.label; }
    if (cmd.op === 'start') { t.endAt = Date.now() + t.remaining * 1000; t.mode = 'running'; }
    if (cmd.op === 'pause' && t.mode === 'running') { t.remaining = Math.max(0, Math.round((t.endAt - Date.now()) / 1000)); t.mode = 'paused'; }
    if (cmd.op === 'reset') { t.remaining = t.duration; t.mode = 'stopped'; }
    if (cmd.op === 'until') { // cuenta regresiva hasta una hora (HH:MM)
      const [h, m] = cmd.time.split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0);
      if (d < new Date()) d.setDate(d.getDate() + 1);
      t.endAt = d.getTime(); t.duration = Math.round((t.endAt - Date.now()) / 1000); t.remaining = t.duration; t.mode = 'running';
    }
    if ('showOnOutput' in cmd) t.showOnOutput = !!cmd.showOnOutput;
    if ('fullscreen' in cmd) t.fullscreen = !!cmd.fullscreen;
    if ('label' in cmd && cmd.op !== 'set') t.label = cmd.label;
    this.emit();
  }

  // ---- Presentación automática: avanza sola cada N segundos ----
  auto(cmd = {}) {
    const a = this.state.auto;
    if ('seconds' in cmd) a.seconds = Math.max(1, Math.min(600, Number(cmd.seconds) || 8));
    if ('loop' in cmd) a.loop = !!cmd.loop;
    if (cmd.op === 'start' || (cmd.op === 'toggle' && !a.running)) a.running = !!this.state.item;
    else if (cmd.op === 'stop' || cmd.op === 'toggle') a.running = false;
    clearInterval(this._autoTimer);
    if (a.running) this._autoTimer = setInterval(() => {
      const s = this.state;
      if (!s.item) return this.autoStop();
      if (s.index >= s.item.slides.length - 1 && !s.auto.loop) return this.autoStop();
      this.next();
    }, a.seconds * 1000);
    this.emit();
  }
  autoStop(emit = true) { clearInterval(this._autoTimer); this.state.auto.running = false; if (emit) this.emit(); }

  callAttention() { this.state.attention = Date.now(); this.emit(); }

  // ---- Reproductor ----
  player(cmd, media) {
    const p = this.state.player;
    if (cmd.op === 'play' && media) Object.assign(p, { mediaId: media.id, kind: media.type, title: media.name, status: 'playing', seek: 0, nonce: p.nonce + 1, loop: !!cmd.loop });
    else if (cmd.op === 'pause') p.status = 'paused';
    else if (cmd.op === 'resume' && p.mediaId) p.status = 'playing';
    else if (cmd.op === 'toggle' && p.mediaId) p.status = p.status === 'playing' ? 'paused' : 'playing';
    else if (cmd.op === 'stop' || cmd.op === 'ended') Object.assign(p, { status: 'stopped', mediaId: cmd.op === 'ended' && p.loop ? p.mediaId : null, kind: null, title: '' });
    if ('seek' in cmd) { p.seek = Number(cmd.seek) || 0; p.nonce++; }
    if ('volume' in cmd) p.volume = Math.max(0, Math.min(1, Number(cmd.volume)));
    if ('loop' in cmd && cmd.op !== 'play') p.loop = !!cmd.loop;
    this.emit();
  }

  // Si se edita una canción/tema que está al aire, refrescarla sin cortar.
  refreshIfShowing(kind, id, buildItem) {
    if (this.state.item && this.state.item.kind === kind && this.state.item.id === id) {
      const item = buildItem();
      if (item) { this.state.item = item; this.state.index = Math.min(this.state.index, item.slides.length - 1); }
      this.emit();
    } else if (kind === 'theme' || kind === 'media' || kind === 'settings') this.emit();
  }
}

module.exports = { Live };
