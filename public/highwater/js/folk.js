// The neighbouring villages. They stand in their own valleys, under their own share of the same sky: storms break their
// roofs, floods reach their low houses, drought empties their stores, and they mend and grow again. Rules only.
import { BUILD, FOLK, hailproof, resist } from './defs.js';
import { CORE, KIND } from './terrain.js';
import { Weather } from './weather.js';
import { clamp, hash2 } from './util.js';

/** Which land each of them lives in, counted from where the tribe began. */
export const SEATS = { hollin: [-1, 0], saltmere: [0, 1], reedwick: [1, 0] };
const PLAN = {
  hollin: [
    'longhouse',
    'turf',
    'round',
    'turf',
    'store',
    'quarry',
    'round',
    'field',
    'turf',
    'hall',
    'round',
    'fold',
    'turf',
    'mine',
    'well',
    'round',
    'store',
    'field',
    'turf',
    'tower',
    'round',
    'turf',
  ],
  saltmere: [
    'longhouse',
    'pile',
    'hut',
    'fisher',
    'store',
    'pile',
    'market',
    'fisher',
    'pile',
    'hut',
    'field',
    'boathouse',
    'pile',
    'tavern',
    'well',
    'hut',
    'fisher',
    'pile',
    'store',
    'field',
    'hut',
    'pile',
  ],
  reedwick: [
    'longhouse',
    'round',
    'weaver',
    'hut',
    'field',
    'weaver',
    'store',
    'round',
    'mill',
    'field',
    'hut',
    'market',
    'round',
    'fold',
    'weaver',
    'well',
    'hut',
    'field',
    'round',
    'granary',
    'hut',
    'field',
  ],
};
/** Places about the fire, nearest first, with the least that one there can score. */
const sq = (x, z) => z * CORE + x,
  within = (x, z) => x >= 0 && z >= 0 && x < CORE && z < CORE; // neighbours' valleys are all of one size
const RINGS = [];
for (let j = -26; j < 26; j++)
  for (let i = -26; i < 26; i++) {
    const e = Math.hypot(i, j);
    if (e < 25) RINGS.push([(e - 3.6) * 0.6, i, j]);
  }
RINGS.sort((a, b) => a[0] - b[0]);
const HOMES = ['longhouse', 'turf', 'round', 'pile', 'hut'];

/** Set a village down on its own ground, house by house, the way its people would: level, dry, and close to the fire. */
export function layOut(T, id) {
  const h = T.home,
    occ = new Uint8Array(CORE * CORE),
    out = [],
    put = b => {
      for (let z = b.z - 1; z <= b.z + b.d; z++)
        for (let x = b.x - 1; x <= b.x + b.w; x++)
          if (within(x, z))
            occ[sq(x, z)] = z < b.z || x < b.x || z === b.z + b.d || x === b.x + b.w ? Math.max(1, occ[sq(x, z)]) : 2;
      out.push(b);
    };
  const near = (x, z, k, r) => {
    for (let b = -r; b <= r; b++)
      for (let a = -r; a <= r; a++) if (within(x + a, z + b) && T.kind[sq(x + a, z + b)] === k) return true;
    return false;
  };
  put({ kind: 'hearth', x: h.x - 1, z: h.z - 1, w: 3, d: 3, y: T.base[sq(h.x, h.z)], lo: T.base[sq(h.x, h.z)], rot: 0 });
  for (let z = h.z - 3; z <= h.z + 3; z++) for (let x = h.x - 3; x <= h.x + 3; x++) if (within(x, z)) occ[sq(x, z)] ||= 1;
  for (const kind of PLAN[id]) {
    const D = BUILD[kind],
      flat = kind === 'field' || kind === 'fold';
    let best = null,
      bs = 1e9;
    for (const [e, i, j] of RINGS) {
      if (e > bs) break;
      const x = h.x + i,
        z = h.z + j;
      for (let r = 0; r < (D.w === D.d ? 1 : 2); r++) {
        const w = r ? D.d : D.w,
          d = r ? D.w : D.d,
          cx = x + w / 2,
          cz = z + d / 2,
          far = Math.hypot(cx - h.x, cz - h.z);
        if (far < 5 || x < 2 || z < 2 || x + w > CORE - 2 || z + d > CORE - 2) continue;
        let lo = 99,
          hi = -99,
          no = false;
        for (let b = z; b < z + d && !no; b++)
          for (let a = x; a < x + w; a++) {
            const i = sq(a, b);
            if (occ[i] || T.kind[i] === KIND.BED || T.kind[i] === KIND.DIRT) {
              no = true;
              break;
            }
            lo = Math.min(lo, T.base[i]);
            hi = Math.max(hi, T.base[i]);
          }
        if (no || hi - lo > (flat ? 0.8 : 1.6)) continue;
        const up = lo - T.plain(z),
          s =
            far * 0.6 +
            (hi - lo) * 4 +
            (flat
              ? Math.max(0, up - 1) * 2.5 + (far < 9 ? 6 : 0)
              : up < 0.6 && kind !== 'fisher' && kind !== 'boathouse'
                ? 5
                : 0) +
            ((kind === 'fisher' || kind === 'boathouse') && !near(Math.round(cx), Math.round(cz), KIND.BED, 6) ? 9 : 0) +
            ((kind === 'quarry' || kind === 'mine') && !near(Math.round(cx), Math.round(cz), KIND.ROCK, 4) ? 8 : 0) +
            hash2(x, z, 77) * 1.6;
        if (s < bs) {
          bs = s;
          best = { kind, x, z, w, d, y: hi, lo, turned: r };
        }
      }
    }
    if (!best) continue;
    const dx = h.x + 0.5 - best.x - best.w / 2,
      dz = h.z + 0.5 - best.z - best.d / 2;
    best.rot =
      best.w === best.d
        ? Math.abs(dx) > Math.abs(dz)
          ? dx > 0
            ? 1
            : 3
          : dz > 0
            ? 0
            : 2
        : best.turned
          ? dx > 0
            ? 1
            : 3
          : dz > 0
            ? 0
            : 2;
    put(best); // doors look to the fire
  }
  const side = { hollin: 1, reedwick: -1 }[id],
    over = side && (h.x - T.riverX(h.z)) * side < 0; // their road home may have to cross the river
  if (over) {
    let best = null;
    for (let z = h.z - 14; z <= h.z + 14; z++) {
      if (z < 4 || z > CORE - 5) continue;
      const c = Math.round(T.riverX(z)),
        F = T.plain(z),
        low = x => Math.min(T.base[sq(x, z)], T.base[sq(x, z + 1)]) < F - 0.35;
      let a = c,
        b = c;
      while (a > 1 && (low(a) || c - a < 2)) a--;
      while (b < CORE - 2 && (low(b) || b - c < 2)) b++;
      let no = false;
      for (let x = a - 1; x <= b + 1; x++) if (occ[sq(x, z)] === 2 || occ[sq(x, z + 1)] === 2) no = true;
      const s = b - a + Math.abs(z - h.z) * 0.6;
      if (!no && (!best || s < best.s)) best = { s, a, b, z, F };
    }
    if (best)
      out.push({
        kind: 'bridge',
        x: best.a - 1,
        z: best.z,
        w: best.b - best.a + 3,
        d: 2,
        rot: 0,
        lo: 99,
        y: Math.max(T.base[sq(best.a - 1, best.z)], T.base[sq(best.b + 1, best.z)], best.F) + 0.25,
      });
  }
  out.forEach((b, k) => {
    const up = b.y - T.plain(b.z);
    b.id = 40 + k;
    b.stilts = !!BUILD[b.kind].raised;
    b.fq = up < 0.5 ? 30 : up < 1.2 ? 46 : up < 2.2 ? 70 : up < 3 ? 95 : 999;
  });
  return out;
}
/** Dry places to stand beside the houses, and which can be reached from which in a straight line: for the people one sees there. */
export function walks(T, list) {
  const occ = new Uint8Array(CORE * CORE);
  for (const b of list)
    if (b.kind !== 'field') for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) occ[sq(x, z)] = 1;
  const P = [];
  for (const b of list)
    for (const [x, z] of b.kind === 'hearth'
      ? [
          [b.x - 1.5, b.z],
          [b.x + 4.5, b.z + 1],
          [b.x + 1, b.z + 4.5],
          [b.x + 2, b.z - 1.5],
        ]
      : b.kind === 'field'
        ? [
            [b.x + 1, b.z + 1],
            [b.x + 3, b.z + 3],
          ]
        : [
            [
              [b.x + b.w / 2, b.z + b.d + 0.8],
              [b.x + b.w + 0.8, b.z + b.d / 2],
              [b.x + b.w / 2, b.z - 0.8],
              [b.x - 0.8, b.z + b.d / 2],
            ][b.rot || 0],
          ])
      if (within(x | 0, z | 0)) {
        const i = sq(x | 0, z | 0);
        if (!occ[i] && T.kind[i] !== KIND.BED) P.push({ x, z, to: [] });
      }
  const clear = (a, b) => {
    const l = Math.hypot(b.x - a.x, b.z - a.z),
      n = Math.ceil(l * 1.5);
    let y = T.base[sq(a.x | 0, a.z | 0)];
    for (let k = 1; k <= n; k++) {
      const i = sq((a.x + ((b.x - a.x) * k) / n) | 0, (a.z + ((b.z - a.z) * k) / n) | 0),
        v = T.base[i];
      if (occ[i] || T.kind[i] === KIND.BED || Math.abs(v - y) > 1.3) return false;
      y = v;
    }
    return true;
  };
  P.forEach((a, i) =>
    P.forEach((b, j) => {
      if (i !== j && Math.hypot(a.x - b.x, a.z - b.z) < 22 && clear(a, b)) a.to.push(j);
    }),
  );
  return P.filter(p => p.to.length).length ? P : [];
}

/** A village as it stands: how many live there, what is broken, and how full its stores are, 0 to 1. */
const skyOver = (land, clim, t) => {
  const W = new Weather(land.seed, { clim, at: t });
  W.update(t, 1e-6, 0);
  return W;
};
export const newVillage = (id, clim, t, land) => ({
  id,
  pop: 34 + Math.round(hash2(land.seed, 5) * 22),
  hp: null,
  plenty: 0.7,
  wet: 0,
  t,
  W: skyOver(land, clim, t),
  mood: 'fine',
  fresh: true,
});
export const homesOf = (V, list) =>
  list.reduce((n, b, k) => n + (HOMES.includes(b.kind) && (V.hp?.[k] ?? 1) > 0.3 ? BUILD[b.kind].house : 0), 0);
/** An hour in a village next door. Says so if something happened that is worth carrying to you. */
export function live(V, list, dt, day) {
  V.t += dt;
  const W = V.W,
    now = W.update(V.t, dt, V.t * day),
    gust = W.gust,
    q = W.discharge,
    hp = (V.hp ||= list.map(() => 1));
  let wet = 0,
    down = 0,
    sum = 0,
    mend = gust < 50 && now.rain < 0.4 ? V.pop * 0.05 * dt : 0,
    news = '';
  list.forEach((b, k) => {
    if (b.kind === 'hearth' || b.kind === 'bridge') return;
    if (b.kind === 'field' || b.kind === 'fold') {
      if (q > b.fq) wet++;
      return;
    }
    const was = hp[k],
      over = gust * 0.9 - resist(b),
      deep = b.stilts ? 0 : (q - b.fq) / 30;
    if (over > 0) hp[k] -= Math.pow(over / 28, 1.3) * 1.7 * dt;
    if (deep > 0) {
      wet++;
      hp[k] -= Math.min(1.2, deep) * 0.9 * (BUILD[b.kind].rot ?? 1) * dt;
    }
    if (now.hail > hailproof(b)) hp[k] -= (now.hail - hailproof(b)) * 0.8 * dt;
    if (hp[k] <= 0) {
      hp[k] = 0;
      if (was > 0) {
        news = 'lost';
        V.lost = (V.lost || 0) + 1;
        if (HOMES.includes(b.kind) && V.pop > 14) V.pop -= hash2(Math.floor(V.t * 20), k, 3) < 0.35 ? 1 : 0;
      }
    } else if (hp[k] < 1 && mend > 0 && hp[k] >= was) {
      const n = Math.min(mend, 1 - hp[k]);
      hp[k] += n;
      mend -= n;
    }
    if (hp[k] < 0.5) down++;
    sum += hp[k];
  });
  const k = hp.findIndex(v => v <= 0);
  if (k > 0 && mend > 0) hp[k] = Math.min(0.05, mend); // they build again where a house fell
  V.wet = Math.max(wet, V.wet - dt * 5);
  V.down = down;
  const dry = W.dryness > 0.72,
    whole = sum / Math.max(1, list.filter(b => !['hearth', 'bridge', 'field', 'fold'].includes(b.kind)).length),
    good = (dry ? 0.25 : V.wet > 3 ? 0.3 : now.temp < 0 ? 0.55 : 0.85) * (0.5 + 0.5 * whole);
  V.plenty = clamp(V.plenty + (good - V.plenty) * dt * 0.25);
  const room = homesOf(V, list);
  if (V.pop < room && V.plenty > 0.45) V.grow = (V.grow || 0) + dt * 0.35;
  if (V.pop > room + 6 || V.plenty < 0.18) V.grow = (V.grow || 0) - dt * 0.4;
  if (Math.abs(V.grow || 0) >= 1) {
    V.pop = Math.max(12, V.pop + Math.sign(V.grow));
    V.grow = 0;
  }
  const mood = V.wet > 2 ? 'flood' : down > 1 || whole < 0.86 ? 'storm' : dry ? 'drought' : 'fine';
  if (mood !== V.mood) {
    V.mood = mood;
    news ||= mood;
  }
  V.news = news || V.news;
  return news;
}
/** How a neighbour lies from here: its own side at home, and by the map from anywhere else. */
export function bearings(id, from, trek) {
  const [a, b] = SEATS[id],
    x = a - from[0],
    z = b - from[1],
    D = FOLK.find(f => f.id === id);
  if (!from[0] && !from[1]) return { side: D.side, days: D.days };
  return { side: Math.abs(x) >= Math.abs(z) || z < 0 ? (x < 0 ? 'west' : 'east') : 'south', days: trek(from, SEATS[id]) };
}
