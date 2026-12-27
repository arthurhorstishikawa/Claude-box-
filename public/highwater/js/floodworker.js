// Runs the same flood solver ahead of time, off the main thread.
import { Water } from './water.js';
import { Terrain, KIND } from './terrain.js';

/** What the sum below needs to know of a valley, in a shape that can be posted to another thread. `bed` is the ground before anybody dug it. */
export const lay = (T, bed = T.bed) => ({
  bed,
  kind: T.kind,
  inCells: T.inflowCells(),
  outs: T.outs,
  shut: T.shut,
  at: T.home.z * Math.sqrt(bed.length) + Math.round(T.riverX(T.home.z)),
  plain: T.plain(T.home.z),
});
/** Risk map: how deep does the untouched valley get at three sizes of flood, and the river's stage table. */
export function risk(T) {
  if (typeof T !== 'object') T = lay(new Terrain(T));
  const N = Math.sqrt(T.bed.length),
    w = new Water(N, T.bed);
  for (const k of ['inCells', 'outs', 'shut']) w[k] = T[k];
  w.infiltrate = false;
  for (let i = 0; i < N * N; i++) w.rough[i] = T.kind[i] === KIND.BED ? 0.062 : 0.12;
  const map = new Float32Array(N * N),
    stage = [],
    { at, plain } = T;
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
    stage.push([q, T.bed[at] + w.h[at] - plain]);
    if (level) for (let i = 0; i < N * N; i++) if (w.h[i] > 0.08) map[i] = Math.max(map[i], level);
  }
  return { map, stage };
}

/** Flood forecast from the present state: today's banks, tomorrow's river. */
export function* forecast(d) {
  const w = new Water(Math.sqrt(d.bed.length), d.bed);
  for (const k of ['outs', 'shut', 'shore']) if (d[k]) w[k] = d[k];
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
      const r = risk(m.T);
      self.postMessage({ type: 'risk', seed: m.seed, n: r.map.length, ...r }, [r.map.buffer]);
    }
    if (m.type === 'forecast') {
      const it = forecast(m.data);
      let s;
      while (!(s = it.next()).done);
      self.postMessage({ type: 'forecast', id: m.id, ...s.value });
    }
  };
}
