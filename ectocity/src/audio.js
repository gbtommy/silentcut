// Everything here is synthesised at runtime — no audio files to ship.
export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(ctx.destination);

    // Shared noise buffer for the stream and impacts.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this._buildStream();
    this._buildEngine();
    this._buildDrone();
    this.ready = true;
  }

  _gain(v, dest = this.master) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    g.connect(dest);
    return g;
  }

  _buildStream() {
    const ctx = this.ctx;
    const out = this._gain(0);
    this.streamGain = out;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    bp.Q.value = 1.6;
    noise.connect(bp).connect(out);
    noise.start();
    this.streamFilter = bp;

    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = 62;
    const sawG = this._gain(0.25, out);
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 17;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 22;
    lfo.connect(lfoG).connect(saw.frequency);
    saw.connect(sawG);
    saw.start();
    lfo.start();
  }

  _buildEngine() {
    const ctx = this.ctx;
    const out = this._gain(0);
    this.engineGain = out;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 42;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    osc.connect(lp).connect(out);
    osc.start();
    this.engineOsc = osc;

    const sub = ctx.createOscillator();
    sub.type = 'square';
    sub.frequency.value = 21;
    const subG = this._gain(0.35, out);
    sub.connect(subG);
    sub.start();
    this.engineSub = sub;
  }

  _buildDrone() {
    const ctx = this.ctx;
    const out = this._gain(0.055);
    [55, 82.4, 110].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sine';
      o.frequency.value = f;
      const g = this._gain(0.3 / (i + 1), out);
      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.05 + i * 0.031;
      const lg = ctx.createGain();
      lg.gain.value = 0.18;
      lfo.connect(lg).connect(g.gain);
      o.connect(g);
      o.start();
      lfo.start();
    });
  }

  setStream(on, intensity = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.streamGain.gain.setTargetAtTime(on ? 0.16 * intensity : 0, t, 0.04);
    this.streamFilter.frequency.setTargetAtTime(on ? 900 + intensity * 1800 : 900, t, 0.08);
  }

  setEngine(on, speedFrac) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(on ? 0.1 : 0, t, 0.15);
    if (on) {
      this.engineOsc.frequency.setTargetAtTime(40 + speedFrac * 150, t, 0.12);
      this.engineSub.frequency.setTargetAtTime(20 + speedFrac * 46, t, 0.12);
    }
  }

  blip(freq, dur, type = 'square', vol = 0.18) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  sweep(from, to, dur, vol = 0.2) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    o.connect(lp).connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  noiseBurst(dur = 0.3, freq = 900, vol = 0.25) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(bp).connect(g).connect(this.master);
    s.start(t);
    s.stop(t + dur + 0.05);
  }

  // Named cues used by the game.
  radio() { this.blip(880, 0.07, 'square', 0.1); setTimeout(() => this.blip(1320, 0.09, 'square', 0.1), 90); }
  capture() { this.sweep(1400, 90, 0.75, 0.26); this.noiseBurst(0.5, 400, 0.2); }
  weaken() { this.sweep(240, 720, 0.28, 0.16); }
  hurt() { this.noiseBurst(0.28, 260, 0.3); this.blip(120, 0.2, 'sawtooth', 0.16); }
  cash() { [880, 1180, 1560].forEach((f, i) => setTimeout(() => this.blip(f, 0.12, 'triangle', 0.16), i * 80)); }
  buy() { this.blip(660, 0.09, 'square', 0.14); setTimeout(() => this.blip(990, 0.12, 'square', 0.14), 80); }
  deny() { this.blip(150, 0.16, 'square', 0.14); }
  vent() { this.noiseBurst(0.6, 2200, 0.22); }
  trapDrop() { this.blip(200, 0.09, 'square', 0.14); }
  siren(on) {
    if (!this.ready) return;
    if (on && !this._sirenTimer) {
      let up = true;
      this._sirenTimer = setInterval(() => {
        this.blip(up ? 720 : 520, 0.32, 'sawtooth', 0.08);
        up = !up;
      }, 340);
    } else if (!on && this._sirenTimer) {
      clearInterval(this._sirenTimer);
      this._sirenTimer = null;
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  }
}
