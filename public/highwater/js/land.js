// The living land: tired soil, flocks, hillsides that slip when they are bare and soaked, and sickness from fouled water.
// Nothing here draws anything. The first three also run for settlements left to a steward.
import { clamp, smooth } from './util.js';
import { N, KIND, idx, inside } from './terrain.js';
import { SEASON, YEAR } from './weather.js';
import { frail } from './people.js';

// ---------------------------------------------------------------- soil
export const TIRED = 0.55,
  RESTED = 0.95;
const WEAR = 0.1;
/** What a harvest takes out of the ground. */
export const reaped = (b, muck) => {
  b.fert = Math.max(0.4, b.fert - WEAR * (muck ? 0.5 : 1));
};
/** Ground mends slowly by itself in winter, and well under clover when it is rested. Says when it is ready to sow again. */
export function mendSoil(b, dt, winter, muck) {
  if (b.rest) {
    b.fert += (muck ? 0.19 : 0.13) * dt * smooth(1.25, 0.6, b.fert);
    if (b.fert >= RESTED) {
      sow(b);
      return true;
    }
  } else if (winter && b.fert < 0.8) b.fert += 0.012 * dt;
  return false;
}
export const lieFallow = b => {
  b.rest = true;
  b.kept = b.want;
  b.want = 0;
  b.grow = 0;
  b.reap = 0;
  b.health = 1;
};
export const sow = b => {
  b.rest = false;
  b.want = b.kept || 2;
  b.grow = 0;
};

// ---------------------------------------------------------------- flocks
/** Per head: food a day in milk, cloth at the spring shearing, what it eats and drops against a sheep, and meat at the end. */
export const BEASTS = {
  sheep: {
    name: 'Sheep',
    many: 'sheep',
    max: 12,
    milk: 0.09,
    wool: 1.6,
    eat: 1,
    dung: 1,
    meat: 7,
    cold: -20,
    start: 4,
    note: 'Wool every spring, a little milk, and they stand the cold.',
  },
  goat: {
    name: 'Goats',
    many: 'goats',
    max: 12,
    milk: 0.17,
    wool: 0.3,
    eat: 0.7,
    dung: 0.8,
    meat: 6,
    cold: -12,
    start: 4,
    note: 'More milk, hardly any wool, and content with poor dry grazing.',
  },
  cattle: {
    name: 'Cattle',
    many: 'cattle',
    max: 5,
    milk: 0.55,
    wool: 0,
    eat: 2.4,
    dung: 2.8,
    meat: 24,
    cold: -14,
    start: 2,
    note: 'The most milk, meat and manure, and they eat the most hay.',
  },
};
export const HAY = 7; // days a full fold can live on what its loft holds
/** One step in the life of a fold. `e` is the weather there; `feed(n)` takes grain from the stores and says how much there was. */
export function tend(b, e, dt, feed) {
  const B = BEASTS[(b.beast ||= 'sheep')],
    out = { food: 0, wool: 0, dung: 0, lost: 0, why: '', born: 0, meat: 0 };
  b.herd ??= B.start;
  b.grass ??= 0.8;
  b.hay ??= 1;
  b.thin ??= 0;
  b.toll ??= 0;
  b.young ??= 0;
  const hands = Math.min(1.3, e.hands),
    units = (b.herd * B.eat) / 12,
    goat = b.beast === 'goat';
  b.grass = clamp(
    b.grass + (0.34 * smooth(3, 14, e.temp) * smooth(0.03, 0.3, e.wet) * (1.05 - b.grass) - (e.flood > 0.2 ? 0.5 : 0)) * dt,
  );
  b.penned = hands > 0 && (e.bell || e.gust > 62 || e.hail > 1 || e.flood > 0.05);
  if (!b.herd) return out;
  const grazing = !b.penned && e.snow < 0.25 && e.flood < 0.1 && b.grass > (goat ? 0.04 : 0.12);
  let fed = 1;
  if (grazing) b.grass = clamp(b.grass - units * 0.17 * dt);
  else if (b.hay > 0) b.hay = Math.max(0, b.hay - units * dt);
  else {
    const want = units * 1.1 * dt;
    fed = want > 0 ? feed(want) / want : 1;
  }
  if (hands && b.grass > 0.45 && e.temp > 8 && e.rain < 0.2) {
    const cut = Math.min(HAY - b.hay, hands * 1.1 * dt);
    b.hay += cut;
    b.grass -= cut * 0.1;
  }
  b.how = grazing ? 'grass' : fed < 0.5 ? 'hunger' : b.hay > 0 ? 'hay' : 'grain';
  b.thin = clamp(b.thin + (fed < 0.5 ? 0.45 : -0.6) * dt, 0, 1.5);
  // in the heat they drink three times as much, and thirst is quicker than hunger
  const felt = e.temp - 6 * (e.shade || 0),
    water = e.water ?? 1;
  b.dry = clamp(
    (b.dry || 0) +
      (water < 0.95 && e.rain < 0.1 ? (Math.max(0, felt - 20) / 14) * (1 - water) : 0) * dt -
      (0.35 + 2.5 * water + 3 * e.rain) * dt * (water < 0.95 && felt > 26 && e.rain < 0.1 ? 0.12 : 1),
    0,
    1.6,
  );
  if (hands && b.thin < 0.4 && b.dry < 0.5 && b.herd > 1 && felt < 34)
    out.food = b.herd * B.milk * (0.35 + 0.65 * hands) * (e.season === 3 ? 0.35 : 1) * dt;
  if (e.season === 0 && b.shorn !== e.year && hands && B.wool) {
    b.shorn = e.year;
    out.wool = Math.round(b.herd * B.wool);
  }
  if (e.season === 0 && b.herd > 1 && b.thin < 0.4) {
    b.young += ((b.herd * 0.75) / SEASON) * dt;
    const n = Math.floor(b.young);
    if (n) {
      b.young -= n;
      b.herd += n;
      out.born = n;
    }
  }
  if (b.herd > B.max && hands) {
    const n = b.herd - B.max;
    b.herd = B.max;
    out.meat = n * B.meat;
  }
  out.dung = (b.herd * B.dung) / 12;
  // what kills them: water first, then hunger, then cold and hail in the open
  const die = (rate, why) => {
    if (rate > 0) {
      b.toll += rate * dt;
      out.why = why;
    }
  };
  die(b.herd * Math.max(0, e.flood - 0.3) * 5 * (hands ? 0.3 : 1), 'drowned');
  if (b.dry > 1) die(b.herd * 0.5, 'died of thirst');
  die(b.herd * Math.max(0, felt - 41) * 0.03, 'died of the heat');
  if (b.thin > 1) die(b.herd * 0.35, 'starved');
  if (!b.penned) {
    die(b.herd * Math.max(0, e.hail - 2.5) * 0.7, 'killed by hail');
    die(b.herd * Math.max(0, B.cold - e.temp + (e.gust > 50 ? 6 : 0)) * 0.02 * (hands ? 0.5 : 1), 'lost in the cold');
  }
  if (b.toll >= 1) {
    const n = Math.min(b.herd, Math.floor(b.toll));
    b.toll -= n;
    b.herd -= n;
    out.lost = n;
  } else if (!out.why) b.toll = Math.max(0, b.toll - 0.3 * dt);
  return out;
}
/** Manure for the fields within a short cart ride. */
export function muck(b, fields, dung, dt) {
  for (const f of fields) if (f.prog >= 1 && Math.hypot(f.x - b.x, f.z - b.z) < 13 && f.fert < 1.15) f.fert += 0.032 * dung * dt;
}

// ---------------------------------------------------------------- sickness
/**
 * Dirty water carries fever, and the sick pass it on. `o` holds `people` and `bug`, how foul the water is.
 * `e.foul` is how fast it is being fouled, `e.clean` how much of what folk drink is safe, `e.heal` the healers at work.
 */
export function sicken(o, e, dt, r, hurt) {
  const P = o.people,
    was = o.bug || 0,
    fresh = [];
  let sick = 0;
  for (const p of P) if (p.sick > 0) sick++;
  o.bug = clamp(was + (e.foul - was * (0.32 + 0.2 * e.clean + 0.2 * Math.min(1, e.heal))) * dt);
  if (o.bug < 0.004) o.bug = 0;
  const risk =
    (o.bug > 0.04 ? o.bug * 0.42 : 0) * (1 - e.clean) +
    (sick / Math.max(8, P.length)) * 0.3 * (e.pass ?? 1) * (1 - 0.5 * Math.min(1, e.heal)) * (1 - 0.4 * e.clean);
  for (const p of P) {
    if (p.sick > 0) {
      p.sick -= dt * (0.42 + 0.35 * Math.min(1.5, e.heal));
      hurt(p, 0.17 * dt);
      if (p.sick <= 0) {
        p.sick = 0;
        p.safe = e.t + YEAR * 0.7;
      }
    } else if (risk > 0 && !p.trip && !p.away && e.t > (p.safe || 0) && r.next() < risk * frail(p, e.t) * dt) {
      p.sick = 1;
      fresh.push(p);
    }
  }
  return { fresh, sick: sick + fresh.length };
}

// ---------------------------------------------------------------- hillsides
const D8 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];
/** Where a slip starting at `i` would run: always to the lowest neighbour, and a little way out over the flat. */
export function runout(T, i) {
  const out = [i],
    seen = new Set(out);
  let flat = 0;
  for (let k = 0; k < 20; k++) {
    const x = i % N,
      z = (i / N) | 0;
    let j = -1,
      low = T.base[i] + 0.05;
    for (const [a, b] of D8)
      if (inside(x + a, z + b)) {
        const q = idx(x + a, z + b);
        if (!seen.has(q) && T.base[q] < low) {
          low = T.base[q];
          j = q;
        }
      }
    if (j < 0 || T.kind[j] === KIND.BED || T.kind[j] === KIND.OFF) break;
    flat = T.base[i] - T.base[j] < 0.3 ? flat + 1 : 0;
    if (flat > 4) break;
    out.push(j);
    seen.add(j);
    i = j;
  }
  return out;
}
/** Steep soil and what holds it. Kept for half a day, since hills change slowly. */
export function slopes(g) {
  if (g._hill && Math.abs(g.t - g._hill.t) < 0.5 && !g._hill.stale) return g._hill;
  const T = g.terrain,
    root = new Float32Array(N * N),
    score = new Float32Array(N * N),
    threat = new Float32Array(N * N),
    list = [];
  for (const t of g.trees)
    if (t.alive && !t.fall)
      for (let b = -2; b <= 2; b++)
        for (let a = -2; a <= 2; a++)
          if (inside(t.x + a, t.z + b))
            root[idx(t.x + a, t.z + b)] += (0.35 + 0.65 * t.size) * (t.dead ? 0.4 : 1) * (a * a + b * b > 5 ? 0.5 : 1);
  for (let z = 5; z < N - 5; z++)
    for (let x = 5; x < N - 5; x++) {
      const i = idx(x, z);
      if (T.kind[i] === KIND.BED || T.kind[i] === KIND.ROCK || T.kind[i] === KIND.OFF || T.lip[i] < 4 || g.occ[i]) continue;
      const h = T.base[i],
        drop = h - Math.min(T.base[i + 5], T.base[i - 5], T.base[i + 5 * N], T.base[i - 5 * N]);
      if (drop < 2) continue;
      const s = smooth(1.8, 3.6, drop) * (1 - 0.92 * Math.min(1, root[i] / 2.2));
      if (s < 0.12) continue;
      score[i] = s;
      list.push(i);
    }
  for (const i of list)
    if (score[i] > 0.3)
      for (const j of runout(T, i)) {
        const x = j % N,
          z = (j / N) | 0;
        for (let b = -1; b <= 1; b++)
          for (let a = -1; a <= 1; a++)
            if (inside(x + a, z + b)) {
              const q = idx(x + a, z + b);
              if (threat[q] < score[i]) threat[q] = score[i];
            }
      }
  return (g._hill = { t: g.t, score, threat, list });
}
/** How likely a footprint is to be buried, 0 to 1. */
export function slideRisk(g, f) {
  const S = slopes(g).threat;
  let r = 0;
  for (let z = f.z; z < f.z + f.d; z++) for (let x = f.x; x < f.x + f.w; x++) r = Math.max(r, S[idx(x, z)]);
  return r;
}

/** Days of rain sink in and make the hills heavy. Then the barest, steepest slope lets go. */
export function watchHills(g, dt, rain, melt) {
  const was = g.soak || 0;
  g.soak = clamp(was + (rain * 0.85 + melt * 0.25 - was * 0.4) * dt, 0, 1.3);
  if (was < 0.42 && g.soak >= 0.42 && rain > 0.05) {
    const S = slopes(g),
      at = g.buildings
        .filter(b => b.prog >= 1 && !['bridge', 'field'].includes(b.kind))
        .map(b => [slideRisk(g, b), b])
        .sort((a, b) => b[0] - a[0])[0];
    if (at && at[0] > 0.45) g.emit('creak', { b: at[1] });
    else if (!S.list.length) return;
  }
  if (g.soak < 0.47 || g.t < (g.slipT || 0)) return;
  const S = slopes(g),
    r = g.rng;
  if (!S.list.length || r.next() > (g.soak - 0.42) * 8 * Math.min(1, S.list.length / 250) * dt) return;
  let i = -1;
  for (let k = 0; k < 7; k++) {
    const j = S.list[r.int(0, S.list.length - 1)];
    if (i < 0 || S.score[j] > S.score[i]) i = j;
  }
  if (S.score[i] * g.soak < 0.26) return;
  g.slipT = g.t + 0.35;
  slip(g, i, clamp(S.score[i] * g.soak, 0.35, 1));
}

/** The slope lets go at `i`: soil leaves the head and comes to rest at the foot, over whatever stood there. */
export function slip(g, i, power) {
  const T = g.terrain,
    W = g.water,
    P = runout(T, i),
    wide = 1.3 + power * 1.3,
    move = new Map(),
    hit = new Map();
  if (P.length < 4) return null;
  const head = Math.max(2, Math.round(P.length * 0.4));
  P.forEach((c, k) => {
    const x = c % N,
      z = (c / N) | 0,
      R = Math.ceil(wide);
    for (let b = -R; b <= R; b++)
      for (let a = -R; a <= R; a++)
        if (a * a + b * b <= wide * wide && inside(x + a, z + b)) {
          const q = idx(x + a, z + b),
            m = k < head ? -1 : 1;
          if (T.kind[q] !== KIND.BED && !move.has(q)) move.set(q, m * (a * a + b * b < 1.5 ? 1 : 0.5));
        }
  });
  const scars = (g.scars ||= []);
  let trees = 0,
    road = 0;
  for (const [q, m] of move) {
    const t = g.treeAt.get(q);
    if (t) {
      t.alive = false;
      g.treeAt.delete(q);
      g.treesDirty = true;
      trees++;
      g.emit('float', { t });
    }
    if (g.occ[q]) {
      const b = g.byId(g.occ[q]);
      if (b && b.kind !== 'bridge') hit.set(b, (hit.get(b) || 0) + 1);
      continue;
    }
    if (g.road[q]) {
      g.road[q] = 0;
      road++;
    }
    g.tread[q] = 0;
    if (W.levee[q] > 0) continue;
    T.base[q] += m * (m < 0 ? 0.8 : 0.5);
    T.bed[q] = T.base[q];
    if (T.kind[q] !== KIND.DIRT) {
      scars.push([q, Math.round(g.t * 10) / 10, T.kind[q]]);
      T.kind[q] = KIND.DIRT;
    }
    g.terrainDirty.add(q);
  }
  if (road) g.countRoads();
  g.refreshGround();
  if (g._hill) g._hill.stale = true;
  const end = P[P.length - 1],
    at = { x: end % N, z: (end / N) | 0 },
    lost = [];
  g.emit('slide', { path: P, x: at.x, z: at.z, power, lost: hit.size });
  for (const p of g.people)
    if (!p.inside && !p.away && move.has(idx(clamp(p.x | 0, 0, N - 1), clamp(p.z | 0, 0, N - 1))))
      g.hurt(p, 0.35 + g.rng.next() * 0.5, 'slide');
  for (const [b, n] of hit) {
    if (b.kind === 'field') {
      b.health = Math.max(0.1, b.health - 0.12 * n);
      continue;
    }
    if (b.kind === 'fold') {
      b.toll = (b.toll || 0) + n * 0.3;
      continue;
    }
    const k = power * Math.min(1, 0.25 + n * 0.14) * (b.foot ? 0.6 : 1);
    lost.push(b);
    g.batter(b, 'wall', k * 0.75, 'slide');
    g.batter(b, 'base', k * 0.35, 'slide');
    g.emit('damaged', { b, cause: 'slide' });
    g.settle(b, 'slide');
  }
  return { at, trees, road, lost, fields: [...hit.keys()].filter(b => b.kind === 'field').length };
}
/** Grass creeps back over a scar in a year or so. */
export function healScars(g) {
  const S = g.scars;
  if (!S?.length) return;
  const keep = S.filter(([q, t, k]) => {
    if (g.t - t < YEAR * 0.9 + (q % 7)) return true;
    if (g.terrain.kind[q] === KIND.DIRT) {
      g.terrain.kind[q] = k;
      g.terrainDirty.add(q);
    }
    return false;
  });
  if (keep.length !== S.length) {
    g.scars = keep;
    g.refreshGround();
  }
}
