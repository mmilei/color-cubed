// All sound is synthesized with the Web Audio API: no audio files.

const semi = (n) => 110 * Math.pow(2, n / 12); // semitones above A2

// Am - F - C - G, one bar each.
const PROGRESSION = [
  { root: 0, third: 3 },
  { root: -4, third: 4 },
  { root: 3, third: 4 },
  { root: -2, third: 4 },
];
const BASS_STEPS = { 0: 0, 3: 0, 6: 12, 8: 0, 11: 0, 14: 12 };
const ARP_ORDER = [0, 2, 1, 2, 3, 2, 1, 2];

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.layer = 0; // 0..4, how many things are alive
    this.intensity = 0; // 0..1, drives the tempo
    this.timer = null;
    this.step = 0;
    this.nextTime = 0;
  }

  // Must be called from a user gesture.
  start() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      const limiter = ctx.createDynamicsCompressor();
      limiter.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(limiter);
      this.music = ctx.createGain();
      this.music.gain.value = 0;
      this.music.connect(this.master);
      this.sfx = ctx.createGain();
      this.sfx.connect(this.master);
      const len = ctx.sampleRate;
      this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    this.ctx.resume();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  suspend() { this.ctx?.suspend(); }
  resume() { this.ctx?.resume(); }

  tone(dest, type, freq, t, dur, vol, slideTo) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noise(dest, t, dur, vol, filterType, freq, sweepTo) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(dest);
    src.start(t, Math.random());
    src.stop(t + dur + 0.02);
  }

  // ---- effects ----

  eat(combo) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 520 * Math.pow(2, (Math.min(combo - 1, 9) * 2) / 12);
    this.tone(this.sfx, 'square', f, t, 0.11, 0.3, f * 1.6);
    this.tone(this.sfx, 'triangle', f * 2, t + 0.03, 0.12, 0.2, f * 3);
    this.noise(this.sfx, t, 0.07, 0.25, 'highpass', 3000);
  }

  thump(strength) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const v = Math.min(1, strength);
    this.tone(this.sfx, 'sine', 170, t, 0.12, 0.7 * v, 55);
    this.noise(this.sfx, t, 0.06, 0.3 * v, 'lowpass', 900);
  }

  spawn() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(this.sfx, 'triangle', 990, t, 0.14, 0.3, 330);
  }

  bomb() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.noise(this.sfx, t, 0.7, 0.9, 'lowpass', 4000, 120);
    this.tone(this.sfx, 'sine', 220, t, 0.6, 0.9, 32);
    this.tone(this.sfx, 'sawtooth', 880, t, 0.25, 0.2, 110);
  }

  appear() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(this.sfx, 'sine', semi(24), t, 0.18, 0.25);
    this.tone(this.sfx, 'sine', semi(31), t + 0.09, 0.25, 0.25);
  }

  power() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [12, 16, 19, 24, 28].forEach((n, i) => this.tone(this.sfx, 'square', semi(n + 12), t + i * 0.045, 0.14, 0.2));
  }

  begin() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [0, 7, 12, 19].forEach((n, i) => this.tone(this.sfx, 'square', semi(n + 12), t + i * 0.06, 0.12, 0.22));
  }

  lose() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [12, 8, 3, 0, -5].forEach((n, i) => this.tone(this.sfx, 'square', semi(n), t + i * 0.13, 0.2, 0.3));
    this.tone(this.sfx, 'sawtooth', semi(-12), t + 0.65, 0.9, 0.35, semi(-24));
    this.noise(this.sfx, t, 0.5, 0.6, 'lowpass', 2500, 150);
  }

  // ---- music ----

  musicOn() {
    if (!this.ctx) return;
    this.music.gain.setTargetAtTime(0.6, this.ctx.currentTime, 0.05);
    if (this.timer) return;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  musicOff() {
    if (!this.ctx) return;
    this.music.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    clearInterval(this.timer);
    this.timer = null;
  }

  schedule() {
    const ctx = this.ctx;
    if (this.nextTime < ctx.currentTime) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextTime);
      const bpm = (104 + this.intensity * 50) * (this.slow ? 0.6 : 1);
      this.nextTime += 60 / bpm / 4;
      this.step = (this.step + 1) % 64;
    }
  }

  playStep(step, t) {
    const s = step % 16;
    const chord = PROGRESSION[(step / 16) | 0];
    const layer = this.layer;
    const out = this.music;

    if (s in BASS_STEPS) this.tone(out, 'sawtooth', semi(chord.root + BASS_STEPS[s]), t, 0.16, 0.26);
    if (s % 8 === 0 || (layer >= 1 && s % 4 === 0)) {
      this.tone(out, 'sine', 160, t, 0.13, 0.9, 45);
      this.noise(out, t, 0.02, 0.2, 'lowpass', 1500);
    }
    if (layer >= 2) {
      if (s % 4 === 2) this.noise(out, t, 0.04, 0.16, 'highpass', 7000);
      if (s % 8 === 4) this.noise(out, t, 0.11, 0.3, 'bandpass', 1800);
    }
    if (layer >= 3 && (layer >= 4 || s % 2 === 0)) {
      const tones = [chord.root + 12, chord.root + chord.third + 12, chord.root + 19, chord.root + 24];
      const idx = ARP_ORDER[(layer >= 4 ? s : s / 2) % 8];
      this.tone(out, 'square', semi(tones[idx] + (layer >= 4 ? 12 : 0)), t, 0.1, 0.12);
    }
    if (layer >= 4 && s % 2 === 1) this.noise(out, t, 0.025, 0.1, 'highpass', 9000);
  }
}
