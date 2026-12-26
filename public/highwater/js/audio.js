// Weather you can hear, all synthesised: rain, wind, river, hail, thunder, birds and the bell.
import { clamp, smooth } from './util.js';

export class Sound {
  constructor() {
    this.on = true;
    this.ctx = null;
  }
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    try {
      this.ctx = new A();
    } catch {
      return;
    }
    const c = this.ctx,
      len = c.sampleRate * 3,
      white = (this.white = c.createBuffer(1, len, c.sampleRate)),
      brown = (this.brown = c.createBuffer(1, len, c.sampleRate));
    const w = white.getChannelData(0),
      b = brown.getChannelData(0);
    let l = 0;
    for (let i = 0; i < len; i++) {
      w[i] = Math.random() * 2 - 1;
      l = (l + 0.02 * w[i]) / 1.02;
      b[i] = l * 3.4;
    }
    for (let i = 0; i < 2000; i++) {
      const u = i / 2000;
      b[i] = b[i] * u + b[len - 2000 + i] * (1 - u);
    }
    this.out = c.createGain();
    this.out.gain.value = this.on ? 0.8 : 0;
    const comp = c.createDynamicsCompressor();
    this.out.connect(comp);
    comp.connect(c.destination);
    const loop = (buf, type, f, q) => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      const fl = c.createBiquadFilter();
      fl.type = type;
      fl.frequency.value = f;
      fl.Q.value = q;
      const g = c.createGain();
      g.gain.value = 0;
      s.connect(fl);
      fl.connect(g);
      g.connect(this.out);
      s.start(0, Math.random() * 2);
      return { fl, g };
    };
    this.rain = loop(white, 'highpass', 2400, 0.3);
    this.pour = loop(white, 'bandpass', 700, 0.4);
    this.wind = loop(brown, 'bandpass', 340, 1.4);
    this.howl = loop(white, 'bandpass', 620, 14);
    this.river = loop(brown, 'lowpass', 520, 0.3);
    this.birdT = 2;
    this.tickT = 0;
  }
  toggle() {
    this.on = !this.on;
    if (this.out) this.out.gain.setTargetAtTime(this.on ? 0.8 : 0, this.ctx.currentTime, 0.1);
    return this.on;
  }

  update(dt, s) {
    if (!this.ctx || !this.on) return;
    const c = this.ctx,
      t = c.currentTime,
      set = (p, v, k = 0.25) => p.setTargetAtTime(v, t, k);
    set(this.rain.g.gain, s.rain * 0.17);
    set(this.pour.g.gain, s.rain * s.rain * 0.13);
    const w = clamp((s.gust - 12) / 95);
    set(this.wind.g.gain, w * 0.85 + 0.03);
    set(this.wind.fl.frequency, 200 + s.gust * 5, 0.2);
    set(this.howl.g.gain, smooth(0.35, 1, w) * 0.16);
    set(this.howl.fl.frequency, 380 + s.gust * 5.5, 0.3);
    set(this.river.g.gain, (0.03 + clamp((s.q - 10) / 55) * 0.5) * s.nearRiver);
    this.tickT -= dt;
    if (s.hail > 0.25 && this.tickT < 0) {
      this.tickT = 0.015 + (0.09 / s.hail) * Math.random();
      this.tick(0.04 + Math.min(0.12, s.hail * 0.03));
    }
    this.birdT -= dt;
    if (this.birdT < 0) {
      this.birdT = 1.5 + Math.random() * 6;
      if (!s.night && s.rain < 0.05 && s.gust < 35 && s.temp > 5) this.bird();
    }
  }
  tone(type, f0, f1, dur, vol, when = 0) {
    const c = this.ctx,
      o = c.createOscillator(),
      g = c.createGain(),
      t = c.currentTime + when;
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0004, t + dur);
    o.connect(g);
    g.connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  burst(buf, type, f, dur, vol, when = 0, sweep = 0) {
    const c = this.ctx,
      s = c.createBufferSource(),
      fl = c.createBiquadFilter(),
      g = c.createGain(),
      t = c.currentTime + when;
    s.buffer = buf;
    s.loop = true;
    fl.type = type;
    fl.frequency.setValueAtTime(f, t);
    if (sweep) fl.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.05, dur * 0.1));
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    s.connect(fl);
    fl.connect(g);
    g.connect(this.out);
    s.start(t, Math.random() * 2);
    s.stop(t + dur + 0.1);
  }
  tick(v) {
    this.burst(this.white, 'bandpass', 1800 + Math.random() * 2600, 0.035, v);
  }
  bird() {
    const f = 2100 + Math.random() * 1700,
      n = 2 + ((Math.random() * 4) | 0);
    for (let i = 0; i < n; i++)
      this.tone('sine', f * (1 + Math.random() * 0.25), f * (0.8 + Math.random() * 0.4), 0.09, 0.022, i * 0.13);
  }
  thunder(dist) {
    if (!this.ctx || !this.on) return;
    const d = Math.min(3.2, dist / 55),
      v = clamp(1.15 - dist / 210, 0.14, 1);
    if (dist < 60) {
      this.burst(this.white, 'highpass', 900, 0.22, 0.5 * v, d);
      this.burst(this.white, 'bandpass', 420, 0.5, 0.6 * v, d + 0.03);
    }
    this.burst(this.brown, 'lowpass', 420, 2.6 + Math.random(), 1.5 * v, d + 0.05, 60);
    this.burst(this.brown, 'lowpass', 160, 3.8, 1.2 * v, d + 0.6 + Math.random() * 0.4, 45);
  }
  bell() {
    if (!this.ctx || !this.on) return;
    for (let k = 0; k < 3; k++)
      for (const [m, v] of [
        [1, 0.2],
        [2.01, 0.12],
        [2.76, 0.09],
        [5.4, 0.04],
      ])
        this.tone('sine', 392 * m, 390 * m, 1.6 / Math.sqrt(m), v, k * 0.42);
  }
  play(k) {
    if (!this.ctx || !this.on) return;
    if (k === 'tap') this.tone('triangle', 520, 380, 0.06, 0.08);
    if (k === 'place') {
      this.burst(this.white, 'lowpass', 700, 0.12, 0.35);
      this.tone('triangle', 170, 90, 0.14, 0.25);
    }
    if (k === 'no') this.tone('square', 170, 120, 0.16, 0.05);
    if (k === 'good') {
      this.tone('triangle', 523, 523, 0.18, 0.12);
      this.tone('triangle', 784, 784, 0.32, 0.12, 0.11);
    }
    if (k === 'bad') {
      this.tone('sawtooth', 210, 130, 0.35, 0.06);
    }
    if (k === 'clash') {
      this.burst(this.white, 'bandpass', 2600, 0.05, 0.12);
      this.tone('square', 1900, 1400, 0.05, 0.02);
    }
    if (k === 'crash') {
      this.burst(this.white, 'lowpass', 1400, 0.5, 0.45, 0, 200);
    }
    if (k === 'slide') {
      this.burst(this.white, 'lowpass', 260, 2.4, 0.7, 0, 60);
      this.burst(this.white, 'lowpass', 900, 0.9, 0.3, 0.25, 160);
    }
    if (k === 'era') [392, 523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, 0.5, 0.13, i * 0.13));
  }
}
