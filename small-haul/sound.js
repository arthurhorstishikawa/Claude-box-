// All sound is synthesised, so there is nothing to download.
{
  let ctx, out, hum, whine, whineGain, whistle, mud, wasBrake = false, engineA, engineB, engineGain, engineTone, rain, wind, tyre, muted = false;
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
      rain = noiseLoop(2600, 'highpass'); wind = noiseLoop(420, 'bandpass', 1.6); tyre = noiseLoop(900, 'bandpass', 0.8); mud = noiseLoop(300, 'bandpass', 1.2); whistle = noiseLoop(3200, 'bandpass', 14);
      hum = ctx.createGain(); hum.gain.value = 1; const wob = ctx.createOscillator(), wg = ctx.createGain(); wob.type = 'triangle'; wob.frequency.value = 12; wg.gain.value = 0.35; wob.connect(wg).connect(hum.gain); wob.start(); hum.wob = wob; engineGain.disconnect(); engineGain.connect(hum).connect(out);
      whine = ctx.createOscillator(); whine.type = 'sawtooth'; whine.frequency.value = 190; whineGain = ctx.createGain(); whineGain.gain.value = 0; const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 700; whine.connect(wf).connect(whineGain).connect(out); whine.start();
    },
    mute(m) { muted = m; if (ctx) to(out.gain, m ? 0 : 0.8); },
    pause(p) { if (ctx) p ? ctx.suspend() : ctx.resume(); },
    frame({ speed, throttle, revs = 0.2, on = true, level, rain: r, wind: w, kind, contact, slip = 0, pipes = 0, breath = 0, mud: bog = 0, winch = 0, brake, muffled, quiet }) {
      if (!ctx) return;
      const v = Math.abs(speed), hz = 26 + revs * 58 + level * 1.5, near = muffled ? 0.72 : 1, loud = quiet || !on ? 0 : (0.075 + throttle * 0.075 + revs * 0.03) * (1 + pipes * 0.13) * near;
      to(engineA.frequency, hz, 0.05); to(engineB.frequency, hz * 0.501, 0.05); to(hum.wob.frequency, hz * 0.25); to(engineTone.frequency, (150 + revs * 260 + throttle * (260 + breath * 90)) * (muffled ? 0.7 : 1)); to(engineGain.gain, loud, 0.05);
      to(whistle.g.gain, loud * throttle * (0.1 + breath * 0.18) * (level > 1 || breath ? 1 : 0), 0.25); to(whistle.f.frequency, 1500 + revs * 3200, 0.2);
      to(rain.g.gain, r * (muffled ? 0.045 : 0.055), 0.4); to(rain.f.frequency, muffled ? 1500 : 2600); to(wind.g.gain, Math.min(0.2, w * 0.03 + v * 0.004), 0.3); to(wind.f.frequency, 220 + w * 70, 0.3);
      to(tyre.f.frequency, [420, 900, 300, 1100][kind] * (1 + Math.min(1, slip) * 0.4)); to(tyre.g.gain, quiet ? 0 : contact * (Math.min(1, v / 8) * [0.06, 0.06, 0.08, 0.13][kind] + Math.min(1, slip) * 0.06));
      to(mud.g.gain, quiet ? 0 : bog * Math.min(1, v * 0.4 + slip) * 0.3); to(whineGain.gain, winch * 0.09); to(whine.frequency, 230 - winch * 70, 0.15);
      if (wasBrake && !brake && v < 4 && !quiet) burst(3800, 0.4, 0.09, 'highpass', 0.6); wasBrake = brake; // air brakes sigh
    },
    clunk() { burst(420, 0.09, 0.4); burst(1700, 0.05, 0.14, 'bandpass', 0.6, 0.03); },
    splash(v) { burst(1800, 0.35, Math.min(0.35, v), 'bandpass', 0.35); }, thud(v) { burst(180, 0.16, Math.min(0.6, v)); }, thunder(d) { burst(260, 2.8, 0.75, 'lowpass', 0.2, d); burst(90, 3.6, 0.8, 'lowpass', 0.5, d + 0.15); },
    pick() { note(520, 0); note(780, 0.08); }, drop() { note(330, 0); note(220, 0.1); }, coin(i) { note(880 + i * 90, 0, 0.12); note(1320 + i * 90, 0.06, 0.2); }, buy() { [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.08, 0.22)); },
  };
}
