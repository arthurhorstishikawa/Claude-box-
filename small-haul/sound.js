// All sound is synthesised, so there is nothing to download.
{
  let ctx, out, engineA, engineB, engineGain, engineTone, rain, wind, tyre, muted = false;
  const noiseLoop = (freq, type, q = 0.7) => {
    const src = ctx.createBufferSource(); src.buffer = noiseLoop.buf; src.loop = true; src.loopStart = Math.random();
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0; src.connect(f).connect(g).connect(out); src.start();
    return { f, g };
  };
  const to = (p, v, t = 0.08) => p.setTargetAtTime(v, ctx.currentTime, t);
  const burst = (freq, len, vol, type = 'lowpass', drop = 0.4, delay = 0) => {
    if (!ctx || muted) return;
    const t = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseLoop.buf; s.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(freq * drop, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + len * 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + len); s.connect(f).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + len);
  };
  const note = (freq, at, len = 0.16, vol = 0.12) => {
    if (!ctx || muted) return;
    const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len); o.connect(g).connect(out); o.start(t); o.stop(t + len);
  };
  globalThis.HaulSound = {
    start() {
      if (ctx) { ctx.resume(); return; }
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC) return;
      ctx = new AC(); out = ctx.createGain(); out.gain.value = muted ? 0 : 0.8; out.connect(ctx.destination);
      const b = (noiseLoop.buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      engineTone = ctx.createBiquadFilter(); engineTone.type = 'lowpass'; engineTone.frequency.value = 500; engineGain = ctx.createGain(); engineGain.gain.value = 0;
      [engineA, engineB] = ['sawtooth', 'square'].map(t => { const o = ctx.createOscillator(); o.type = t; o.frequency.value = 60; o.connect(engineTone); o.start(); return o; }); engineTone.connect(engineGain).connect(out);
      rain = noiseLoop(2600, 'highpass'); wind = noiseLoop(420, 'bandpass', 1.6); tyre = noiseLoop(900, 'bandpass', 0.8);
    },
    mute(m) { muted = m; if (ctx) to(out.gain, m ? 0 : 0.8); },
    pause(p) { if (ctx) p ? ctx.suspend() : ctx.resume(); },
    frame({ speed, throttle, level, rain: r, wind: w, kind, contact, slip = 0, diesel = 0, pipes = 0, breath = 0, quiet }) {
      if (!ctx) return;
      const v = Math.abs(speed), hz = (46 + level * 6 + v * 9 + throttle * 16) * (diesel ? 0.62 : 1), clatter = diesel ? 1 + 0.35 * Math.sin(ctx.currentTime * 47) : 1;
      to(engineA.frequency, hz); to(engineB.frequency, hz * 0.502); to(engineTone.frequency, (260 + throttle * (520 + breath * 130) + v * 40) * (diesel ? 0.8 : 1)); to(engineGain.gain, quiet ? 0 : (0.045 + throttle * 0.05) * (1 + pipes * 0.14) * clatter, diesel ? 0.02 : 0.08);
      to(rain.g.gain, r * 0.055, 0.4); to(wind.g.gain, Math.min(0.22, w * 0.035), 0.3); to(wind.f.frequency, 260 + w * 70, 0.3);
      to(tyre.f.frequency, [700, 1500, 480, 1900][kind] * (1 + Math.min(1, slip) * 0.5)); to(tyre.g.gain, quiet ? 0 : contact * (Math.min(1, v / 8) * [0.04, 0.06, 0.06, 0.13][kind] + Math.min(1, slip) * 0.09));
    },
    splash(v) { burst(1800, 0.35, Math.min(0.35, v), 'bandpass', 0.35); }, thud(v) { burst(180, 0.16, Math.min(0.6, v)); }, thunder(d) { burst(260, 2.8, 0.75, 'lowpass', 0.2, d); burst(90, 3.6, 0.8, 'lowpass', 0.5, d + 0.15); },
    pick() { note(520, 0); note(780, 0.08); }, drop() { note(330, 0); note(220, 0.1); }, coin(i) { note(880 + i * 90, 0, 0.12); note(1320 + i * 90, 0.06, 0.2); }, buy() { [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.08, 0.22)); },
  };
}
