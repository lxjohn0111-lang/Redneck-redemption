// Fully procedural WebAudio: gunshots with valley echo, reloads, footsteps, animal calls,
// cartoon boings, UI jingles, ambience beds and a Karplus-Strong campfire guitar.
const A4 = 440;
const midi = (n) => A4 * Math.pow(2, (n - 69) / 12);

export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.adMuted = false;
    this.vol = { master: 0.9, sfx: 1, music: 0.55, amb: 0.8 };
    this.listener = { x: 0, y: 0, z: 0, yaw: 0 };
    this.plucks = new Map();
    this.loops = {};
    this.musicTimer = 8;
    this.birdTimer = 2;
    this.nightT = 0;
    this.envWind = 0.3;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.music = ctx.createGain(); this.music.connect(this.master);
    this.amb = ctx.createGain(); this.amb.connect(this.master);
    // reverb for echoes
    this.verb = ctx.createConvolver();
    this.verb.buffer = this._impulse(2.6, 2.2);
    this.verbIn = ctx.createGain(); this.verbIn.gain.value = 0.7;
    this.verbIn.connect(this.verb).connect(this.sfx);
    // slap-back valley echo
    this.echo = ctx.createDelay(1.5); this.echo.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    this.echoIn = ctx.createGain(); this.echoIn.gain.value = 0.5;
    this.echoIn.connect(this.echo); this.echo.connect(lp).connect(fb).connect(this.echo);
    lp.connect(this.sfx);
    this.noiseBuf = this._noise(2, 'white');
    this.brownBuf = this._noise(4, 'brown');
    this.pinkBuf = this._noise(3, 'pink');
    this._applyGain();
    this._startAmbience();
  }

  _impulse(sec, decay) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * (i < 400 ? i / 400 : 1);
    }
    return b;
  }

  _noise(sec, kind) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0, b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else if (kind === 'pink') { b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
      else d[i] = w;
    }
    return b;
  }

  _applyGain() {
    if (!this.ctx) return;
    const g = this.master.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    // muted (CrazyGames setting) or an ad is playing: silence immediately, no fade tail
    if (this.muted || this.adMuted) g.setValueAtTime(0, t);
    else { g.setValueAtTime(g.value, t); g.setTargetAtTime(this.vol.master, t, 0.05); }
    this.music.gain.value = this.vol.music;
    this.amb.gain.value = this.vol.amb;
    this.sfx.gain.value = this.vol.sfx;
  }
  setMuted(m) { this.muted = m; this._applyGain(); }
  setAdMuted(m) { this.adMuted = m; this._applyGain(); }
  setVolumes(v) { Object.assign(this.vol, v); this._applyGain(); }

  setListener(x, y, z, yaw) { const l = this.listener; l.x = x; l.y = y; l.z = z; l.yaw = yaw; }

  /** gain + pan for a world position */
  _spatial(pos, ref = 12) {
    if (!pos) return { g: 1, pan: 0, d: 0 };
    const l = this.listener;
    const dx = pos.x - l.x, dz = pos.z - l.z, dy = (pos.y ?? l.y) - l.y;
    const d = Math.hypot(dx, dy, dz);
    // listener right vector for yaw (forward = (-sin, -cos))
    const rx = Math.cos(l.yaw), rz = -Math.sin(l.yaw);
    const pan = d > 0.01 ? Math.max(-1, Math.min(1, (dx * rx + dz * rz) / d)) : 0;
    const g = ref / (ref + Math.max(0, d - 2));
    return { g, pan: pan * 0.8, d };
  }

  _out(pos, vol = 1, ref = 12, wet = 0) {
    const ctx = this.ctx;
    const s = this._spatial(pos, ref);
    const g = ctx.createGain();
    g.gain.value = vol * s.g;
    const p = ctx.createStereoPanner();
    p.pan.value = s.pan;
    g.connect(p).connect(this.sfx);
    if (wet > 0) { const w = ctx.createGain(); w.gain.value = wet * Math.min(1, s.g * 2.5); g.connect(w).connect(this.verbIn); }
    // distance muffling
    if (s.d > 30) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(700, 9000 - s.d * 30);
      f.connect(g);
      return f;
    }
    return g;
  }

  _env(node, t, a, peak, d, end = 0.0001) {
    const g = node.gain;
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(peak, t + a);
    g.exponentialRampToValueAtTime(Math.max(end, 0.0001), t + a + d);
  }

  _noiseSrc(buf = this.noiseBuf, loop = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf; s.loop = loop;
    if (!loop) s.loopStart = 0;
    return s;
  }

  _osc(type, f) { const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; return o; }

  get ok() { return !!this.ctx && this.ctx.state !== 'closed'; }

  // ------------------------------------------------------------------- weapons
  shot(kind, pos = null) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const cfg = {
      rifle: { vol: 1.0, f: 900, body: 70, len: 0.5, echo: 0.9 },
      sniper: { vol: 1.15, f: 800, body: 55, len: 0.65, echo: 1.0 },
      lever: { vol: 0.9, f: 1100, body: 80, len: 0.45, echo: 0.8 },
      revolver: { vol: 0.85, f: 1500, body: 95, len: 0.35, echo: 0.7 },
      shotgun: { vol: 1.15, f: 600, body: 55, len: 0.55, echo: 0.9 },
      lmg: { vol: 0.62, f: 1300, body: 85, len: 0.18, echo: 0.35 },
    }[kind] || { vol: 1, f: 1000, body: 70, len: 0.4, echo: 0.8 };
    const out = this._out(pos, cfg.vol, 25, 0.4);
    // crack
    const n = this._noiseSrc();
    const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.setValueAtTime(cfg.f * 6, t); bp.frequency.exponentialRampToValueAtTime(cfg.f * 0.5, t + cfg.len);
    const ng = ctx.createGain(); this._env(ng, t, 0.002, 1.0, cfg.len);
    n.connect(bp).connect(ng).connect(out);
    n.start(t, Math.random()); n.stop(t + cfg.len + 0.1);
    // body thump
    const o = this._osc('sine', cfg.body * 2.2);
    o.frequency.exponentialRampToValueAtTime(cfg.body * 0.6, t + 0.18);
    const og = ctx.createGain(); this._env(og, t, 0.002, 0.9, 0.22);
    o.connect(og).connect(out);
    o.start(t); o.stop(t + 0.3);
    // echo send
    const es = ctx.createGain(); es.gain.value = cfg.echo * 0.6;
    ng.connect(es).connect(this.echoIn);
    // distant rolling thunder tail
    if (kind !== 'lmg') {
      const r = this._noiseSrc(this.brownBuf);
      const rg = ctx.createGain();
      rg.gain.setValueAtTime(0.0001, t + 0.15); rg.gain.exponentialRampToValueAtTime(0.35 * cfg.vol, t + 0.35); rg.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      r.connect(rg).connect(this.verbIn);
      r.start(t, Math.random() * 2); r.stop(t + 2.4);
    }
  }

  bowRelease() {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = this._out(null, 0.6);
    const o = this._osc('triangle', 180);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.25);
    const g = ctx.createGain(); this._env(g, t, 0.003, 0.7, 0.3);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.35);
    const n = this._noiseSrc(); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.8;
    const ng = ctx.createGain(); this._env(ng, t, 0.01, 0.35, 0.4);
    n.connect(f).connect(ng).connect(out); n.start(t); n.stop(t + 0.5);
  }

  bowDraw() {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = this._out(null, 0.25);
    const n = this._noiseSrc(); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(600, t); f.frequency.linearRampToValueAtTime(1500, t + 0.5); f.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.5, t + 0.2); g.gain.linearRampToValueAtTime(0.0001, t + 0.55);
    n.connect(f).connect(g).connect(out); n.start(t, Math.random()); n.stop(t + 0.6);
  }

  arrowHit(pos, soft) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = this._out(pos, soft ? 0.6 : 0.8, 10);
    const o = this._osc('square', soft ? 120 : 340);
    o.frequency.exponentialRampToValueAtTime(60, t + 0.08);
    const g = ctx.createGain(); this._env(g, t, 0.002, 0.4, 0.1);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1200;
    o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + 0.15);
  }

  click(f = 2200, vol = 0.35, dur = 0.03, pos = null) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = this._out(pos, vol);
    const n = this._noiseSrc(); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = 6;
    const g = ctx.createGain(); this._env(g, t, 0.001, 1, dur);
    n.connect(bp).connect(g).connect(out); n.start(t, Math.random()); n.stop(t + dur + 0.05);
    const o = this._osc('square', f * 0.5); const og = ctx.createGain(); this._env(og, t, 0.001, 0.15, dur * 0.6);
    o.connect(og).connect(out); o.start(t); o.stop(t + dur + 0.02);
  }
  boltUp() { this.click(1800, 0.35, 0.04); }
  boltBack() { this.click(1200, 0.4, 0.07); setTimeout(() => this.click(2600, 0.25, 0.03), 40); }
  boltFwd() { this.click(1500, 0.4, 0.06); }
  leverAction() { this.click(1300, 0.45, 0.05); setTimeout(() => this.click(2000, 0.35, 0.05), 110); }
  insertRound() { this.click(3000, 0.3, 0.03); setTimeout(() => this.click(1400, 0.2, 0.04), 30); }
  dryFire() { this.click(3500, 0.3, 0.02); }
  hammer() { this.click(2800, 0.3, 0.025); }
  breakOpen() { this.click(900, 0.5, 0.08); }
  cylinderSpin() { for (let i = 0; i < 6; i++) setTimeout(() => this.click(3200, 0.12, 0.015), i * 35); }
  magOut() { this.click(800, 0.4, 0.08); }
  magIn() { this.click(1100, 0.5, 0.06); setTimeout(() => this.click(2400, 0.3, 0.03), 70); }
  shellTink(pos) {
    if (!this.ok) return;
    const ctx = this.ctx;
    for (let i = 0; i < 3; i++) {
      const t = ctx.currentTime + 0.25 + i * 0.09 + Math.random() * 0.03;
      const o = this._osc('sine', 4200 + Math.random() * 1500);
      const g = ctx.createGain(); this._env(g, t, 0.001, 0.08 / (i + 1), 0.08);
      o.connect(g).connect(this._out(pos, 1)); o.start(t); o.stop(t + 0.1);
    }
  }
  swap() { this.click(900, 0.3, 0.08); setTimeout(() => this.click(1900, 0.25, 0.04), 120); }

  // ------------------------------------------------------------------- player
  footstep(surface = 'grass', run = false) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = this._out(null, run ? 0.22 : 0.14);
    const n = this._noiseSrc();
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = surface === 'wood' ? 450 : surface === 'water' ? 900 : surface === 'dirt' ? 700 : 2200;
    f.Q.value = surface === 'wood' ? 3 : 0.9;
    const g = ctx.createGain(); this._env(g, t, 0.008, 1, surface === 'water' ? 0.25 : 0.11);
    n.connect(f).connect(g).connect(out);
    n.start(t, Math.random() * 1.5); n.stop(t + 0.3);
    if (surface === 'wood') {
      const o = this._osc('sine', 140); const og = ctx.createGain(); this._env(og, t, 0.003, 0.5, 0.1);
      o.connect(og).connect(out); o.start(t); o.stop(t + 0.15);
    }
  }

  jumpLand() { this.footstep('dirt', true); }

  hurt() {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = this._out(null, 0.6);
    const o = this._osc('sawtooth', 220); o.frequency.exponentialRampToValueAtTime(110, t + 0.25);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = ctx.createGain(); this._env(g, t, 0.01, 0.6, 0.3);
    o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + 0.35);
    const n = this._noiseSrc(this.brownBuf); const ng = ctx.createGain(); this._env(ng, t, 0.005, 0.8, 0.2);
    n.connect(ng).connect(out); n.start(t); n.stop(t + 0.3);
  }

  heartbeat() {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const dt of [0, 0.22]) {
      const o = this._osc('sine', 55); const g = ctx.createGain(); this._env(g, t + dt, 0.01, 0.5, 0.15);
      o.connect(g).connect(this.sfx); o.start(t + dt); o.stop(t + dt + 0.2);
    }
  }

  // ------------------------------------------------------------------- feedback
  hitmarker(head = false) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = this._osc('triangle', head ? 1700 : 1150);
    const g = ctx.createGain(); this._env(g, t, 0.001, head ? 0.32 : 0.22, head ? 0.25 : 0.08);
    o.connect(g).connect(this.sfx); o.start(t); o.stop(t + 0.3);
    if (head) {
      const o2 = this._osc('sine', 2550); const g2 = ctx.createGain(); this._env(g2, t + 0.05, 0.001, 0.2, 0.35);
      o2.connect(g2).connect(this.sfx); o2.start(t + 0.05); o2.stop(t + 0.45);
    }
  }

  boing(pos, pitch = 1) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const out = this._out(pos, 0.55, 18);
    const o = this._osc('sine', 300 * pitch);
    o.frequency.setValueAtTime(140 * pitch, t);
    o.frequency.exponentialRampToValueAtTime(520 * pitch, t + 0.12);
    o.frequency.exponentialRampToValueAtTime(90 * pitch, t + 0.7);
    const lfo = this._osc('sine', 22); const lg = ctx.createGain(); lg.gain.value = 40 * pitch;
    lfo.connect(lg).connect(o.frequency);
    const g = ctx.createGain(); this._env(g, t, 0.01, 0.6, 0.75);
    o.connect(g).connect(out); o.start(t); lfo.start(t); o.stop(t + 0.85); lfo.stop(t + 0.85);
  }

  coins(n = 1) {
    if (!this.ok) return;
    const ctx = this.ctx;
    const count = Math.min(6, 1 + Math.floor(n));
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * 0.07;
      for (const f of [1975, 2637]) {
        const o = this._osc('square', f); const g = ctx.createGain(); this._env(g, t, 0.002, 0.06, 0.18);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5000;
        o.connect(lp).connect(g).connect(this.sfx); o.start(t); o.stop(t + 0.22);
      }
    }
  }

  kaching() {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noiseSrc(); const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 5000;
    const g = ctx.createGain(); this._env(g, t, 0.002, 0.3, 0.12);
    n.connect(f).connect(g).connect(this.sfx); n.start(t); n.stop(t + 0.2);
    [1568, 2093, 2637].forEach((fr, i) => {
      const o = this._osc('triangle', fr); const og = ctx.createGain(); this._env(og, t + 0.08 + i * 0.05, 0.002, 0.2, 0.5);
      o.connect(og).connect(this.sfx); o.start(t + 0.08 + i * 0.05); o.stop(t + 0.7 + i * 0.05);
    });
  }

  fanfare(big = false) {
    if (!this.ok) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const notes = big ? [60, 64, 67, 72, 67, 72, 76] : [67, 72, 76, 79];
    const durs = big ? [0.12, 0.12, 0.12, 0.3, 0.12, 0.14, 0.7] : [0.1, 0.1, 0.1, 0.55];
    let t = t0;
    notes.forEach((n, i) => {
      for (const [type, mul, v] of [['square', 1, 0.09], ['triangle', 0.5, 0.18]]) {
        const o = this._osc(type, midi(n) * mul); const g = ctx.createGain(); this._env(g, t, 0.01, v, durs[i] + 0.1);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3500;
        o.connect(lp).connect(g).connect(this.sfx); o.start(t); o.stop(t + durs[i] + 0.15);
      }
      t += durs[i];
    });
  }

  ui(kind = 'click') {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const f = kind === 'hover' ? 1400 : kind === 'error' ? 180 : kind === 'open' ? 660 : 990;
    const o = this._osc(kind === 'error' ? 'sawtooth' : 'triangle', f);
    if (kind === 'open') o.frequency.exponentialRampToValueAtTime(1320, t + 0.1);
    const g = ctx.createGain(); this._env(g, t, 0.002, kind === 'hover' ? 0.04 : 0.15, kind === 'error' ? 0.25 : 0.09);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3000;
    o.connect(lp).connect(g).connect(this.sfx); o.start(t); o.stop(t + 0.3);
  }

  whoosh(up = true) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noiseSrc(); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.5;
    f.frequency.setValueAtTime(up ? 300 : 2000, t); f.frequency.exponentialRampToValueAtTime(up ? 2400 : 250, t + 0.5);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.35, t + 0.2); g.gain.linearRampToValueAtTime(0.0001, t + 0.55);
    n.connect(f).connect(g).connect(this.sfx); n.start(t, Math.random()); n.stop(t + 0.6);
  }

  focusOn() {
    if (!this.ok) return;
    this.whoosh(false);
    const ctx = this.ctx, t = ctx.currentTime;
    const o = this._osc('sine', 80); o.frequency.exponentialRampToValueAtTime(40, t + 0.8);
    const g = ctx.createGain(); this._env(g, t, 0.05, 0.5, 0.9);
    o.connect(g).connect(this.sfx); o.start(t); o.stop(t + 1);
  }

  // ------------------------------------------------------------------- animals
  call(species, pos, opts = {}) {
    if (!this.ok) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const p = opts.pitch || 1;
    const out = this._out(pos, opts.vol ?? 0.7, opts.ref ?? 16, 0.15);
    const voice = (type, f0, f1, dur, vol, vib = 0, vibRate = 6, filt = 2400, q = 1) => {
      const o = this._osc(type, f0 * p);
      o.frequency.setValueAtTime(f0 * p, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * p), t + dur);
      let l;
      if (vib) { l = this._osc('sine', vibRate); const lg = ctx.createGain(); lg.gain.value = vib * p; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur + 0.1); }
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filt; f.Q.value = q;
      const g = ctx.createGain(); this._env(g, t, Math.min(0.05, dur * 0.2), vol, dur);
      o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + dur + 0.1);
    };
    const noiseB = (f, q, dur, vol, buf = this.noiseBuf) => {
      const n = this._noiseSrc(buf); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * p; bp.Q.value = q;
      const g = ctx.createGain(); this._env(g, t, 0.02, vol, dur);
      n.connect(bp).connect(g).connect(out); n.start(t, Math.random()); n.stop(t + dur + 0.1);
    };
    switch (species) {
      case 'deer': voice('sawtooth', 820, 520, 0.35, 0.35, 30, 18, 1800, 4); break;
      case 'deerSnort': noiseB(900, 1.5, 0.25, 0.6); break;
      case 'turkey': {
        for (let i = 0; i < 7; i++) {
          const tt = t + i * 0.06;
          const o = this._osc('square', (520 + (i % 2) * 220) * p);
          const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1200 * p; f.Q.value = 3;
          const g = ctx.createGain(); this._env(g, tt, 0.005, 0.28, 0.05);
          o.connect(f).connect(g).connect(out); o.start(tt); o.stop(tt + 0.07);
        }
        break;
      }
      case 'duck': {
        for (let i = 0; i < 3; i++) {
          const tt = t + i * 0.22;
          const o = this._osc('sawtooth', 300 * p); o.frequency.setValueAtTime(330 * p, tt); o.frequency.exponentialRampToValueAtTime(240 * p, tt + 0.15);
          const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100 * p; f.Q.value = 5;
          const g = ctx.createGain(); this._env(g, tt, 0.01, 0.4, 0.15);
          o.connect(f).connect(g).connect(out); o.start(tt); o.stop(tt + 0.2);
        }
        break;
      }
      case 'wolf': voice('sine', 420, 680, 2.2, 0.38, 12, 5, 3000); voice('triangle', 420, 650, 2.1, 0.12, 10, 5, 2000); break;
      case 'wolfGrowl': voice('sawtooth', 90, 80, 0.8, 0.35, 15, 30, 600, 2); noiseB(300, 1.5, 0.8, 0.3, this.brownBuf); break;
      case 'bear': voice('sawtooth', 120, 70, 1.3, 0.55, 18, 22, 700, 3); noiseB(400, 0.8, 1.3, 0.55, this.brownBuf); break;
      case 'boar': for (let i = 0; i < 3; i++) setTimeout(() => this.call('boarGrunt', pos, opts), i * 160); break;
      case 'boarGrunt': voice('sawtooth', 160, 110, 0.13, 0.4, 25, 40, 900, 3); noiseB(500, 2, 0.12, 0.25); break;
      case 'fox': voice('square', 950, 1300, 0.12, 0.25, 0, 0, 2600, 2); setTimeout(() => voice('square', 1000, 1350, 0.12, 0.25, 0, 0, 2600, 2), 180); break;
      case 'rabbit': voice('sine', 1800, 2400, 0.08, 0.15); break;
      case 'moose': voice('sawtooth', 150, 95, 1.5, 0.5, 8, 4, 800, 6); break;
      case 'bees': noiseB(240, 8, 0.6, 0.15); voice('sawtooth', 230, 250, 0.6, 0.06, 20, 30, 900); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------- ambience
  _loop(buf, filterType, freq, q, vol) {
    const ctx = this.ctx;
    const s = this._noiseSrc(buf, true);
    const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = vol;
    s.connect(f).connect(g).connect(this.amb);
    s.start();
    return { s, f, g };
  }

  _startAmbience() {
    this.loops.wind = this._loop(this.brownBuf, 'bandpass', 420, 0.6, 0.0);
    this.loops.leaves = this._loop(this.pinkBuf, 'highpass', 3500, 0.5, 0.0);
    this.loops.water = this._loop(this.pinkBuf, 'bandpass', 900, 0.7, 0.0);
    this.loops.fire = this._loop(this.brownBuf, 'lowpass', 500, 0.7, 0.0);
    // crickets: pulsed high sine
    const ctx = this.ctx;
    const o = this._osc('sine', 4300);
    const am = ctx.createGain(); am.gain.value = 0;
    const lfo = this._osc('square', 24); const lg = ctx.createGain(); lg.gain.value = 0.5;
    const lfo2 = this._osc('sine', 0.7); const lg2 = ctx.createGain(); lg2.gain.value = 0.5;
    lfo.connect(lg).connect(am.gain); lfo2.connect(lg2).connect(am.gain);
    const cg = ctx.createGain(); cg.gain.value = 0;
    o.connect(am).connect(cg).connect(this.amb);
    o.start(); lfo.start(); lfo2.start();
    this.loops.crickets = { g: cg };
  }

  chirp(night) {
    if (!this.ok) return;
    const ctx = this.ctx;
    const pan = Math.random() * 2 - 1;
    const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(this.amb);
    const vol = 0.05 + Math.random() * 0.06;
    if (night) {
      // owl hoot
      const t = ctx.currentTime;
      for (const [dt, f] of [[0, 420], [0.35, 400], [0.55, 380]]) {
        const o = this._osc('sine', f); const g = ctx.createGain(); this._env(g, t + dt, 0.04, vol * 1.6, 0.25);
        o.connect(g).connect(p); o.start(t + dt); o.stop(t + dt + 0.35);
      }
      return;
    }
    const base = 2500 + Math.random() * 2500;
    const n = 2 + Math.floor(Math.random() * 5);
    const kind = Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const t = ctx.currentTime + i * (kind === 0 ? 0.09 : 0.16);
      const o = this._osc('sine', base);
      if (kind === 0) { o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * 1.5, t + 0.06); }
      else if (kind === 1) { o.frequency.setValueAtTime(base * 1.3, t); o.frequency.exponentialRampToValueAtTime(base * 0.8, t + 0.12); }
      else { o.frequency.setValueAtTime(base, t); o.frequency.linearRampToValueAtTime(base * (i % 2 ? 1.2 : 0.9), t + 0.1); }
      const g = ctx.createGain(); this._env(g, t, 0.01, vol, 0.1);
      o.connect(g).connect(p); o.start(t); o.stop(t + 0.15);
    }
  }

  /** per-frame ambience mixing; env: {night, wind, water, fire, forest, indoor} */
  update(dt, env) {
    if (!this.ok) return;
    const L = this.loops, t = this.ctx.currentTime;
    const set = (l, v) => l && l.g.gain.setTargetAtTime(v, t, 0.4);
    set(L.wind, 0.08 + env.wind * 0.14);
    if (L.wind) L.wind.f.frequency.setTargetAtTime(300 + env.wind * 400 + Math.sin(t * 0.3) * 120, t, 0.5);
    set(L.leaves, env.forest * 0.035 * (0.5 + env.wind));
    set(L.water, env.water * 0.12);
    set(L.fire, env.fire * 0.3);
    set(L.crickets, env.night * 0.012);
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = env.night > 0.5 ? 6 + Math.random() * 10 : 0.8 + Math.random() * 3.5;
      if (env.night < 0.5 || Math.random() < 0.4) this.chirp(env.night > 0.5);
    }
    // campfire guitar / roaming music
    this.musicTimer -= dt;
    if (this.musicTimer <= 0 && !env.combat) {
      this.musicTimer = 70 + Math.random() * 50;
      this.playTune(env.fire > 0.2 ? 1 : 0.55);
    }
    if (env.fire > 0.1 && Math.random() < dt * 6 * env.fire) this._crackle(env.fire);
  }

  _crackle(v) {
    const ctx = this.ctx, t = ctx.currentTime;
    const n = this._noiseSrc(); const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1500 + Math.random() * 3000;
    const g = ctx.createGain(); this._env(g, t, 0.001, 0.12 * v, 0.02 + Math.random() * 0.03);
    n.connect(f).connect(g).connect(this.amb); n.start(t, Math.random()); n.stop(t + 0.08);
  }

  // ------------------------------------------------------------------- music
  _pluck(freq) {
    const key = Math.round(freq);
    if (this.plucks.has(key)) return this.plucks.get(key);
    const ctx = this.ctx, sr = ctx.sampleRate;
    const len = Math.floor(sr * 2.2);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const N = Math.max(2, Math.floor(sr / freq));
    const ring = new Float32Array(N);
    for (let i = 0; i < N; i++) ring[i] = (Math.random() * 2 - 1) * 0.8;
    let idx = 0, prev = 0;
    for (let i = 0; i < len; i++) {
      const cur = ring[idx];
      const next = ring[(idx + 1) % N];
      const v = 0.4985 * (cur + next);
      ring[idx] = v;
      d[i] = cur * 0.7 + prev * 0.3;
      prev = cur;
      idx = (idx + 1) % N;
    }
    this.plucks.set(key, buf);
    return buf;
  }

  note(n, t, vol = 0.3, pan = 0) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this._pluck(midi(n));
    const g = ctx.createGain(); g.gain.value = vol;
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
    s.connect(lp).connect(g).connect(p).connect(this.music);
    const w = ctx.createGain(); w.gain.value = 0.25; g.connect(w).connect(this.verbIn);
    s.start(t); s.stop(t + 2.2);
  }

  /** a gentle western fingerpicked progression */
  playTune(level = 1) {
    if (!this.ok) return;
    const t0 = this.ctx.currentTime + 0.1;
    const prog = [
      [45, [57, 60, 64]], // Am
      [48, [55, 60, 64]], // C
      [43, [55, 59, 62]], // G
      [40, [56, 59, 64]], // E
      [45, [57, 60, 64]],
      [41, [57, 60, 65]], // F
      [40, [56, 59, 64]],
      [45, [57, 60, 64]],
    ];
    const beat = 0.34;
    let t = t0;
    const pattern = [0, 2, 1, 2, 0, 2, 1, 3];
    for (const [bass, ch] of prog) {
      for (let i = 0; i < 8; i++) {
        const p = pattern[i];
        if (p === 0) this.note(bass, t, 0.34 * level, -0.2);
        else if (p === 3) this.note(ch[2] + 12 * (Math.random() < 0.3 ? 1 : 0), t, 0.16 * level, 0.25);
        else this.note(ch[p - 1 + (i % 3 === 0 ? 1 : 0)] ?? ch[0], t, 0.18 * level, 0.15);
        if (i === 4 && Math.random() < 0.5) this.note(bass + 7, t + beat * 0.5, 0.12 * level, -0.1);
        t += beat * (i % 2 ? 0.92 : 1.08); // swing
      }
    }
    // melody snippet over the last four bars (harmonica-ish)
    const mel = [[69, 1], [72, 1], [74, 2], [72, 1], [69, 1], [67, 2], [64, 4], [69, 1], [72, 1], [76, 2], [74, 1], [72, 1], [69, 4]];
    let mt = t0 + beat * 8 * 2;
    for (const [n, len] of mel) {
      this.note(n, mt, 0.13 * level, 0.35);
      mt += beat * len;
    }
  }

  stinger(kind) {
    if (!this.ok) return;
    const t = this.ctx.currentTime + 0.05;
    if (kind === 'legendary') {
      [57, 60, 64, 69, 72].forEach((n, i) => this.note(n, t + i * 0.12, 0.35));
      this.note(45, t, 0.5);
    } else if (kind === 'danger') {
      [52, 51, 50].forEach((n, i) => this.note(n, t + i * 0.25, 0.35));
    }
  }
}

export const audio = new Audio();
