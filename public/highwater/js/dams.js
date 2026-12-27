// Dams. A wall from one side of the valley to the other, with gates over the old river bed. The lake behind it is not
// drawn in: the wall raises the ground, and the same water that floods fields fills it. Rules only.
import { N, KIND, idx } from './terrain.js';
import { clamp, smooth } from './util.js';

/** Height of the crest over the plain, how far below it the lake is kept, and the longest wall anyone can raise. */
export const CREST = 1.9,
  SPARE = 0.8,
  LONGEST = 64;
/** River let through while the lake fills, and the most let go on purpose without flooding those below (as the river gauge has it). */
export const TRICKLE = 3,
  SAFE = 17;
/** What the turbine drinks at full load, by the same gauge. */
const DRINK = 2.4;
const GATES = 4,
  STEPUP = 0.5; // gates, and how far their stone sill stands over the old river bed
const reach = 40;

/** The wall that would close the valley at this place: from ground as high as its crest to ground as high again. */
export function damSpan(T, x, z) {
  z = clamp(Math.round(z), 8, N - 8);
  const c = Math.round(T.riverX(z));
  if (Math.abs(x - c) > 16) return null;
  const y = Math.round((T.plain(z) + CREST) * 4) / 4,
    low = q => Math.min(T.base[idx(q, z)], T.base[idx(q, z + 1)]) < y - 0.3;
  let a = c,
    b = c;
  while (a > 2 && low(a)) a--;
  while (b < N - 3 && low(b)) b++;
  let g0 = c,
    g1 = c;
  const bed = q => T.kind[idx(q, z)] === KIND.BED;
  while (g0 > a && !bed(g0) && c - g0 < 4) g0--;
  while (g1 < b && !bed(g1) && g1 - c < 4) g1++;
  while (g0 > a + 1 && bed(g0 - 1)) g0--;
  while (g1 < b - 1 && bed(g1 + 1)) g1++;
  while (g1 - g0 > GATES - 1) {
    if (T.base[idx(g0, z)] > T.base[idx(g1, z)]) g0++;
    else g1--;
  }
  const land = [];
  for (let q = a; q <= b; q++) land.push(Math.min(T.base[idx(q, z)], T.base[idx(q, z + 1)]));
  return { x: a, z, w: b - a + 1, d: 2, crest: y, g0, g1, land, open: a <= 2 || b >= N - 3 };
}
/** What stands in the way of a wall here, or ''. */
export const damFault = f =>
  !f
    ? 'Place it on the river'
    : f.open
      ? 'The valley never closes here'
      : f.w > LONGEST
        ? `The valley is ${f.w} paces wide here. Find a narrower place, under ${LONGEST}`
        : '';
/** Longer walls take more stone. */
export const damStone = w => Math.max(0, w - 30) * 2;

const lowOf = (T, b) => {
  let s = 0;
  for (let x = b.g0; x <= b.g1; x++) s += T.base[idx(x, b.z)];
  return s / (b.g1 - b.g0 + 1);
};
const fullOf = b => b.crest - SPARE;
const isGate = (b, x, z) => z === b.z && x >= b.g0 && x <= b.g1;
const gone = (b, x) => b.gap && x >= b.gap[0] && x <= b.gap[1];

/** Raise or lower the ground under one square. Water that stood there is pushed upstream, never lost. */
function lay(g, i, to, down = false) {
  const T = g.terrain,
    W = g.water,
    was = T.bed[i];
  if (Math.abs(was - to) < 1e-4) return;
  T.bed[i] = to;
  if (to > was && W.h[i] > 0) {
    const out = Math.min(W.h[i], to - was);
    W.h[i] -= out;
    const j = i + (down ? N : -N);
    if (j >= 0 && j < N * N) W.h[j] += out;
  }
}
/** Set the ground under a dam to what stands of it. */
export function shape(g, b) {
  const T = g.terrain,
    up = b.prog >= 1;
  b.sill = clamp(b.sill ?? -99, sillOf(T, b), b.crest - 0.3);
  for (let z = b.z; z < b.z + 2; z++)
    for (let x = b.x; x < b.x + b.w; x++) {
      const i = idx(x, z),
        n = T.base[i],
        to =
          !up || gone(b, x) || (z > b.z && x >= b.g0 && x <= b.g1)
            ? n
            : isGate(b, x, z)
              ? Math.max(n, b.sill)
              : Math.max(n, b.crest);
      if (T.bed[i] !== to) {
        lay(g, i, to, z > b.z);
        g.terrainDirty.add(i);
      }
    }
  g.water.touch();
}
/** Give the valley back its river bed. */
export function clear(g, b) {
  const T = g.terrain;
  for (let z = b.z; z < b.z + 2; z++)
    for (let x = b.x; x < b.x + b.w; x++) {
      const i = idx(x, z);
      T.bed[i] = T.base[i];
      g.terrainDirty.add(i);
    }
  g.water.touch();
}
function setSill(g, b, y) {
  b.sill = y;
  if (b.gap) return;
  const T = g.terrain;
  for (let x = b.g0; x <= b.g1; x++) {
    const i = idx(x, b.z);
    lay(g, i, Math.max(T.base[i], y));
  }
}

/** As low as the gates go. */
export const sillOf = (T, b) => lowOf(T, b) + STEPUP;
/** Height of the water standing against the gates, and of the river below them. */
export function level(g, b, k = -1) {
  const T = g.terrain,
    W = g.water;
  let s = 0,
    n = 0;
  for (let x = b.g0; x <= b.g1; x++) {
    const i = idx(x, k < 0 ? b.z - 1 : b.z + 2);
    if (W.h[i] > 0.02) {
      s += T.bed[i] + W.h[i];
      n++;
    }
  }
  return n ? s / n : lowOf(T, b);
}
/** How much river the keeper wants to let by, with the water this far over the full mark. */
export function wants(mode, high) {
  if (mode === 'shut') return 0;
  if (mode === 'open') return high < -0.6 ? SAFE : SAFE + 160 * smooth(-0.6, 0.15, high);
  return high < 0.12 ? TRICKLE + (SAFE - TRICKLE) * clamp((high + 0.3) / 0.42) : SAFE + 160 * smooth(0.12, 0.6, high); // the lake fills slowly, and once full what comes in goes out
}

/** Follow the lake from the wall upstream: its squares, its water, and how long it is. */
export function survey(g, b) {
  const T = g.terrain,
    W = g.water,
    lev = b.level,
    seen = new Uint8Array(N * N),
    L = [],
    todo = [];
  for (let x = b.g0; x <= b.g1; x++) {
    const i = idx(x, b.z - 1);
    if (W.h[i] > 0.05) {
      seen[i] = 1;
      todo.push(i);
    }
  }
  let vol = 0,
    top = b.z;
  while (todo.length) {
    const i = todo.pop();
    L.push(i);
    vol += W.h[i];
    const x = i % N,
      z = (i / N) | 0;
    if (z < top) top = z;
    for (const [a, c] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const p = x + a,
        q = z + c;
      if (p < 0 || p >= N || q < 0 || q >= b.z) continue;
      const j = q * N + p;
      if (!seen[j] && W.h[j] > 0.05 && Math.abs(T.bed[j] + W.h[j] - lev) < 0.3) {
        seen[j] = 1;
        todo.push(j);
      }
    }
  }
  b.wide = L.length;
  b.vol = vol;
  b.long = b.z - top;
  return L;
}
/** Squares a full lake would cover if a wall stood here, for looking before you build. */
export function lakeOf(T, f) {
  const o = new Float32Array(N * N),
    full = f.crest - SPARE,
    todo = [];
  for (let x = f.g0; x <= f.g1; x++) todo.push(idx(x, f.z - 1));
  let n = 0;
  while (todo.length) {
    const i = todo.pop();
    if (o[i] || T.bed[i] >= full) continue; // (land not unlocked stands far above any lake)
    o[i] = clamp(0.3 + (full - T.bed[i]) * 0.3);
    n++;
    const x = i % N,
      z = (i / N) | 0;
    if (x) todo.push(i - 1);
    if (x < N - 1) todo.push(i + 1);
    if (z) todo.push(i - N);
    if (z < f.z - 1) todo.push(i + N);
  }
  return { o, n };
}

/** One step of a dam's day: gates, wear, turbine and canals. True, so that crafts and engines know it for one of theirs. */
export function dam(g, b, dt) {
  const T = g.terrain,
    W = g.water,
    c = { x: (b.g0 + b.g1) / 2, z: b.z };
  if (!b.up) {
    b.up = true;
    b.sill = sillOf(T, b);
    shape(g, b);
    if (!b.gap) g.say('The dam is closed. The river starts to rise behind it.', 'good', c);
  }
  const low = lowOf(T, b),
    full = fullOf(b),
    lev = (b.level = level(g, b)),
    crew = g.assigned(b) > 0;
  b.lake = b.gap ? 0 : clamp((lev - low - STEPUP - 0.4) / (full - low - STEPUP - 0.6));
  if (b.gap) {
    b.power = 0;
    return true;
  }
  // the gates are wound up and down by hand: from one end to the other in some eight hours, longer when they are iced
  b.stuck = !crew;
  let out = 0;
  for (let x = b.g0; x <= b.g1; x++) out += Math.max(0, W.qz[idx(x, b.z + 1)]);
  b.out = (b.out ?? out) + (out - (b.out ?? out)) * 0.5;
  if (crew) {
    const m = 8 * dt * (g.weather.now.temp < -8 ? 0.5 : 1),
      y = clamp(
        b.sill + m * (b.mode === 'shut' ? 1 : clamp((b.out - wants(b.mode, lev - full)) / 5, -1, 1)),
        sillOf(T, b),
        b.crest - 0.3,
      );
    if (Math.abs(y - b.sill) > 0.002) setSill(g, b, y);
  }
  const step = Math.round((b.sill - low) * 3);
  if (step !== b.step) {
    b.step = step;
    g.emit('changed', { b });
  }
  // water running over the wall itself eats it from the far side
  let top = 0,
    n = 0;
  for (let x = b.x; x < b.x + b.w; x++)
    if (x < b.g0 || x > b.g1) {
      const d = W.h[idx(x, b.z)];
      if (d > 0.04) {
        top += d;
        n++;
      }
    }
  b.over = n ? top / n : 0;
  if (n) {
    const wear = Math.pow(b.over, 1.2) * Math.min(1, n / 10) * (b.apron ? 7 : 22) * dt;
    b.base = clamp(b.base - wear);
    g.sum(b);
    if (g.report) g.report.dmg += wear;
    if (!(g.t - (g.warned.dam ?? -9) < 0.6)) {
      g.warned.dam = g.t;
      g.say(
        b.mode === 'shut' ? 'The lake is running over the dam! Open the gates!' : 'The lake is running over the dam!',
        'bad',
        c,
      );
    }
    if (b.base <= 0) return burst(g, b);
  } else if (lev > full + 0.3 && b.mode === 'shut' && !(g.t - (g.warned.damhigh ?? -9) < 0.6)) {
    g.warned.damhigh = g.t;
    g.say('The lake is near the top of the dam, and its gates are shut', 'bad', c);
  }
  if (b.lake > 0.98 && !b.toldFull) {
    b.toldFull = true;
    g.stats.lakes = (g.stats.lakes || 0) + 1;
    g.say('The lake behind the dam is full', 'good', c);
  }
  // the turbine
  const net = g.nets.find(q => q.src.includes(b.id)),
    load = net ? (net.have > 0 ? clamp(net.need / net.have) : net.need > 0 ? 1 : 0) : 0,
    head = lev - level(g, b, 1);
  b.head = head;
  b.load = load;
  b.power = clamp((head - 0.6) / 1.8) * smooth(0.12, 0.35, b.lake) * (0.4 + 0.6 * b.hp);
  // canals: dry fields drink from the lake
  if (b.lake > 0.12 && g.weather.now.temp > 2)
    for (const f of g.fields)
      if (f.prog >= 1 && f.soil < 0.36 && Math.hypot(f.x + 2 - c.x, f.z + 2 - c.z) < reach + 14) {
        let use = 0;
        for (let z = f.z; z < f.z + f.d; z++)
          for (let x = f.x; x < f.x + f.w; x++) {
            const i = idx(x, z),
              s = Math.min(0.5, W.soil[i] + dt * 0.8) - W.soil[i];
            W.soil[i] += s;
            use += s * W.cap[i];
          }
        take(W, b, use);
      }
  if ((b.seen = (b.seen || 0) - dt) <= 0) {
    b.seen = 0.1;
    for (const i of survey(g, b)) {
      const t = g.treeAt.get(i);
      if (t && t.alive && !t.dead && W.h[i] > 0.45 && (t.soak = (t.soak || 0) + 0.1) > 2) {
        t.dead = true;
        g.treesDirty = true;
      }
    }
  } // roots under water for two days are dead
  return true;
}
/** Draw water off the lake at the gates. Says how much came. */
function take(W, b, n) {
  const m = b.g1 - b.g0 + 1;
  let got = 0;
  for (let x = b.g0; x <= b.g1; x++) {
    const i = idx(x, b.z - 1),
      q = Math.min(W.h[i] * 0.3, n / m);
    W.h[i] -= q;
    got += q;
  }
  return got;
}
/** The turbine's own water, every frame, so that it comes out below as a stream and not in lumps. `s` is hydraulic seconds. */
export function sluiceway(g, s) {
  for (const b of g.buildings)
    if (b.kind === 'dam' && b.up && !b.gap && b.power > 0.02 && b.load > 0.02) {
      const W = g.water,
        got = take(W, b, DRINK * b.load * s),
        m = b.g1 - b.g0 + 1;
      for (let x = b.g0; x <= b.g1; x++) W.h[idx(x, b.z + 2)] += got / m;
    }
}

/** The wall gives way over the old river bed, and the lake goes down the valley. */
export function burst(g, b) {
  const c = { x: (b.g0 + b.g1) / 2, z: b.z };
  b.gap = [Math.max(b.x, b.g0 - 4), Math.min(b.x + b.w - 1, b.g1 + 4)];
  b.base = 0.05;
  b.power = b.lake = 0;
  b.toldFull = false;
  b.burstT = g.t;
  g.sum(b);
  shape(g, b);
  g.stats.bursts = (g.stats.bursts || 0) + 1;
  if (g.report) {
    g.report.lost.push('the dam');
    g.report.burst = true;
  }
  g.say('The dam has burst!', 'bad', c);
  g.emit('burst', { b });
  g.emit('changed', { b });
  return true;
}
/** What it takes to close a burst dam again. */
export const REBUILD = { wood: 20, stone: 40, brick: 14 };
export function rebuild(g, b) {
  if (!b.gap || !g.afford(REBUILD)) return false;
  g.pay(REBUILD);
  b.gap = null;
  b.told = false;
  b.up = false;
  b.prog = 0.4;
  b.roof = b.wall = b.base = b.hp = 1;
  b.first = true;
  shape(g, b);
  g.emit('changed', { b });
  return true;
}
/** The best lake there is, for wells and thirsty trees. */
export const stored = list => list.reduce((m, b) => (b.kind === 'dam' && b.up && b.prog >= 1 ? Math.max(m, b.lake || 0) : m), 0);
/** People walk along the top of a dam as over a bridge, but not across the gap in a burst one. */
export const deckAt = (b, x) => b.prog >= 1 && (b.kind === 'bridge' || (b.kind === 'dam' && !gone(b, x)));

/** Put the lake back at the height it stood, for when the eye returns to a valley. */
export function refill(g, b) {
  const T = g.terrain,
    W = g.water;
  b.sill = sillOf(T, b);
  shape(g, b);
  const lo = lowOf(T, b) + STEPUP + 0.4,
    at = lo + (b.lake || 0) * (fullOf(b) - lo - 0.2),
    seen = new Uint8Array(N * N),
    todo = [];
  if (!(b.lake > 0.05)) return;
  for (let x = b.g0; x <= b.g1; x++) todo.push(idx(x, b.z - 1));
  b.sill = clamp(at - 0.15, b.sill, b.crest - 0.3);
  shape(g, b);
  while (todo.length) {
    const i = todo.pop();
    if (seen[i] || T.bed[i] >= at) continue;
    seen[i] = 1;
    W.h[i] = Math.max(W.h[i], at - T.bed[i]);
    const x = i % N,
      z = (i / N) | 0;
    if (x) todo.push(i - 1);
    if (x < N - 1) todo.push(i + 1);
    if (z) todo.push(i - N);
    if (z < b.z - 1) todo.push(i + N);
  }
  W.touch();
}
