// Synthesised sound: wind, rain, fire and thunder from filtered noise.
let ac, master, wind, rain, noise, on = true;
const loop = (type, f, q) => { const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; s.connect(b).connect(g).connect(master); s.start(); return { b, g }; };
export function start() {
  if (ac) { ac.resume?.(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    noise = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    master = ac.createGain(); master.gain.value = on ? .7 : 0; master.connect(ac.destination);
    wind = loop('bandpass', 300, .8); rain = loop('highpass', 1800, .3);
  } catch { ac = null; }
}
export const mute = v => { on = !v; if (master) master.gain.value = on ? .7 : 0; };
export const pause = () => ac?.suspend?.().catch?.(() => {});
export function weather(w, r, t, muffle) {
  if (!ac) return; const n = ac.currentTime, k = 1 - muffle * .75;
  wind.g.gain.setTargetAtTime(Math.min(.9, w / 38) * k, n, .3); wind.b.frequency.setTargetAtTime((200 + w * 14 + Math.sin(t * .9) * 60) * (1 - muffle * .4), n, .3);
  rain.g.gain.setTargetAtTime(Math.min(.3, r * .22) * k, n, .3); rain.b.frequency.setTargetAtTime(1800 - muffle * 1200, n, .3);
}
function hit(f0, f1, dur, vol, delay = 0) { if (!ac) return; const t = ac.currentTime + delay, s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; s.loop = true; b.type = 'lowpass'; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); s.connect(b).connect(g).connect(master); s.start(t); s.stop(t + dur); }
function tone(f0, f1, dur, vol, type = 'triangle') { if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur); }
export const sfx = {
  thunder: km => hit(km < 1 ? 3500 : 420, 45, 1.6 + km * .25, Math.max(.12, 1 - km * .09), km * .3),
  zap: () => { hit(5200, 900, .35, .5); tone(120, 60, .4, .3, 'sawtooth'); }, chop: () => hit(1500, 180, .12, .5), pick: () => { tone(1100, 500, .08, .2, 'square'); hit(2600, 300, .1, .35); }, got: () => tone(520, 880, .14, .18), eat: () => hit(900, 300, .15, .3),
  bow: () => tone(260, 90, .16, .3), hurt: () => tone(210, 80, .25, .35, 'sawtooth'), crack: () => hit(1800, 120, .4, .7), crash: () => hit(900, 50, 1.1, 1), warn: () => tone(660, 660, .3, .14), dig: () => hit(700, 200, .12, .3),
};
