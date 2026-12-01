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
      timer: { mode: 'stopped', duration: 300, endAt: 0, remaining: 300, showOnOutput: false, label: '' },
      announce: null
    };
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
        showReference: this.store.settings.bible.showReference
      },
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
    this.state.clearText = false;
    this.emit();
  }
  next() { this.go(this.state.index + 1); }
  prev() { this.go(this.state.index - 1); }
  toggle(key, value) {
    this.state[key] = typeof value === 'boolean' ? value : !this.state[key];
    if (key === 'blackout' && this.state.blackout) this.state.logo = false;
    if (key === 'logo' && this.state.logo) this.state.blackout = false;
    this.emit();
  }
  clearAll() {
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
    if ('label' in cmd && cmd.op !== 'set') t.label = cmd.label;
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
