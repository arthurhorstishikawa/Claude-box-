// Runs the same flood solver ahead of time, off the main thread.
import { Water } from './water.js';
import { N, Terrain, KIND, idx } from './terrain.js';

/** Risk map: how deep does the untouched valley get at three sizes of flood, and the river's stage table. */
export function risk(seed) {
  const T = new Terrain(seed),
    w = new Water(N, T.bed);
  w.inCells = T.inflowCells();
  w.infiltrate = false;
  for (let i = 0; i < N * N; i++) w.rough[i] = T.kind[i] === KIND.BED ? 0.062 : 0.12;
  const map = new Float32Array(N * N),
    stage = [],
    gz = T.home.z,
    gx = Math.round(T.riverX(gz));
  const steps = [
    [7, 90, 0],
    [20, 90, 0],
    [36, 130, 0.95],
    [52, 120, 0.7],
    [75, 120, 0.4],
  ];
  for (const [q, time, level] of steps) {
    w.inflow = q;
    w.advance(time, 5000);
    const g = idx(gx, gz);
    stage.push([q, T.bed[g] + w.h[g] - T.plain(gz)]);
    if (level) for (let i = 0; i < N * N; i++) if (w.h[i] > 0.08) map[i] = Math.max(map[i], level);
  }
  return { map, stage };
}

/** Flood forecast from the present state: today's banks, tomorrow's river. */
export function* forecast(d) {
  const w = new Water(N, d.bed);
  for (const k of ['h', 'qx', 'qz', 'rough', 'soil', 'cap', 'levee', 'leveeHp', 'sed']) w[k].set(d[k]);
  w.inCells = d.inCells;
  w.leveeCells = d.leveeCells;
  w.touch();
  w.dtMax = 0.2;
  if (d.sea) w.sea = d.sea;
  const span = d.q.length - 1,
    each = d.secs / span;
  const frames = [];
  let breaks = 0;
  for (let k = 0; k < span; k++) {
    const part = 4;
    for (let p = 0; p < part; p++) {
      w.inflow = d.q[k] + (d.q[k + 1] - d.q[k]) * (p / part);
      if (d.rain[k] > 0.02) w.rain(() => d.rain[k] * 0.00085, each / part);
      w.advance(each / part, 400);
      breaks += w.breaches.length;
      w.breaches.length = 0;
      yield k / span;
    }
    frames.push(w.h.slice());
  }
  return { frames, breaks };
}

if (typeof self !== 'undefined' && typeof document === 'undefined' && typeof WorkerGlobalScope !== 'undefined') {
  self.onmessage = e => {
    const m = e.data;
    if (m.type === 'risk') {
      const r = risk(m.seed);
      self.postMessage({ type: 'risk', seed: m.seed, ...r }, [r.map.buffer]);
    }
    if (m.type === 'forecast') {
      const it = forecast(m.data);
      let s;
      while (!(s = it.next()).done);
      self.postMessage({ type: 'forecast', id: m.id, ...s.value });
    }
  };
}
