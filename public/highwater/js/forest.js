// What trees suffer, how they mend, and folk carrying water to the ones worth saving.
import { has } from './laws.js';
import { clamp, hash2, smooth } from './util.js';
import { N, KIND, idx, inside, makeTree } from './terrain.js';

export const THIRSTY = 0.25; // when a saved tree is brought water
const POUR = 0.45,
  REACH = 1.6; // what one bucket does, and how far it spreads
const FILL = 0.007,
  TIP = 0.004; // days it takes to fill a bucket and to empty it
const STUMPS = 160;

const crown = t => t.crown ?? 1;
/** Leaves a tree has to give shade and break the wind, 0 to 1 and a little over for the biggest. */
export const canopy = t => (t.dead ? 0 : t.size * crown(t) * (1 - 0.6 * clamp(t.dry || 0)));
/** How thin it looks: 0 in full leaf, 1 bare. */
export const thinned = t => clamp(1 - crown(t) * (1 - 0.45 * clamp(((t.dry || 0) - 0.5) * 2)));
export const ailing = t => !t.dead && ((t.dry || 0) > THIRSTY || (t.char || 0) > 0.1 || t.hp < 0.9 || crown(t) < 0.75);
/** Broadleaves sprout again from the stump. Pines and palms do not. */
const sprouts = t => t.type === 0;
/** A cactus hardly drinks, and what grows in dry country is used to waiting. */
const thirst = (g, t) =>
  (g.terrain.site === 3 ? (t.type === 1 && Math.abs(g.weather.lat) < 24 ? 0.05 : 0.35) : 1) *
  (g.terrain.lip[idx(t.x, t.z)] < 4 ? 0.5 : 1) *
  (t.size < 0.5 ? 1.5 : 1) *
  (0.45 + 1.1 * hash2(t.x, t.z, 83)); // some roots go deeper than others

/** Wind, ice and hail take branches long before they take the tree. */
export function snap(g, dt) {
  const { gust, now } = g.weather,
    r = g.rng;
  const p = 1.6 * smooth(58, 105, gust) + 0.9 * smooth(0.35, 0.9, g.ice || 0),
    strip = 0.5 * smooth(2.5, 6, now.hail || 0);
  if (p + strip < 0.01) return;
  for (const t of g.trees)
    if (t.alive && !t.fall && !t.dead && t.size > 0.4 && r.next() < (p + strip) * dt * 0.8) {
      t.crown = Math.max(0.2, crown(t) - r.range(0.12, 0.45));
      g.treesDirty = true;
      if (t.crown < 0.75 && r.chance(0.3)) g.emit('limb', { t });
    }
}
/** A fire that went out, or did not. */
export function scorch(g, t, left) {
  if (!t.alive) return;
  g.treesDirty = true;
  if (t.dead) {
    if (left <= 0) {
      t.fall = 0.001;
      t.dir = g.weather.now.dir;
    }
    return;
  }
  if (left <= 0) return kill(g, t, 'fire');
  t.char = clamp(Math.max(t.char || 0, 1 - left));
  t.crown = Math.min(crown(t), clamp(1 - t.char * 0.9, 0.1));
  t.hp = Math.min(t.hp, 1 - 0.75 * t.char);
}
function kill(g, t, how) {
  t.dead = how;
  t.hp = 0;
  t.crown = 0;
  t.dry = 0;
  if (how === 'fire') t.char = 1;
  const s = g.stats;
  s.treesLost = (s.treesLost || 0) + 1;
  if (t.keep) {
    t.keep = false;
    g.emit('treelost', { t });
  }
  g.treesDirty = true;
}
/** Remember where a tree stood once it is down. */
export function leaveStump(g, t) {
  const L = (g.stumps ||= []);
  if (t.dead && t.dead !== 'cut') return;
  L.push({ i: idx(t.x, t.z), type: t.type, t: g.t });
  if (L.length > STUMPS) L.shift();
  g.treesDirty = true;
}

/** Every tree's day: drink, wilt, drown, die, mend and sprout. */
export function tendTrees(g, dt) {
  const { soil, h } = g.water,
    W = g.weather,
    T = W.now.temp,
    r = g.rng,
    se = g.season,
    warm = se !== 3 && T > 3;
  const drought = smooth(0.7, 1.15, W.dryness) * clamp((T - 6) / 20, 0, 1.6);
  let brown = 0,
    live = 0,
    drowned = 0;
  for (const t of g.trees) {
    if (!t.alive || t.fall) continue;
    const i = idx(t.x, t.z);
    if (t.dead) {
      // bare and grey, until it sprouts from the root in spring, or rots and comes down
      t.rot = (t.rot || 0) + dt;
      if (se === 0 && sprouts(t) && t.dead !== 'flood' && t.rot > 2 && soil[i] > 0.25 && !t.tried) {
        t.tried = !r.chance(0.55);
        if (!t.tried) {
          Object.assign(t, { dead: '', size: 0.3, hp: 1, crown: 1, char: 0, dry: 0, bog: 0, rot: 0 });
          g.stats.sprouted = (g.stats.sprouted || 0) + 1;
          g.treesDirty = true;
        }
      } else if (t.rot > 12 && r.next() < 0.06 * dt) {
        t.fall = 0.001;
        t.dir = r.range(0, 6);
        g.emit('treefall', { t });
      }
      continue;
    }
    live++;
    const was = t.dry || 0,
      need = drought ? drought * smooth(0.55, 0.12, soil[i]) * thirst(g, t) : 0;
    t.dry = clamp(was + (need > 0.02 ? need * 0.3 : -(0.12 + 0.6 * smooth(0.25, 0.7, soil[i]))) * dt, 0, 1.2);
    t.bog = Math.max(0, (t.bog || 0) + (h[i] > 0.12 ? 1 : -0.6) * dt); // roots under water cannot breathe
    const harm = (t.dry > 0.95 ? 0.35 : 0) + (t.bog > 2 ? 0.22 * (t.size < 0.5 ? 2 : 1) : 0) + ((t.char || 0) > 0.6 ? 0.16 : 0);
    if (harm) {
      t.hp -= harm * dt;
      if (t.bog > 2) drowned++;
      if (t.hp <= 0) {
        kill(g, t, t.bog > 2 ? 'flood' : t.dry > 0.95 ? 'drought' : 'fire');
        continue;
      }
    } else if (warm && t.hp < 1) t.hp = Math.min(1, t.hp + 0.07 * dt);
    if (warm && t.dry < 0.5) {
      if (t.crown < 1) t.crown = Math.min(1, t.crown + (se === 0 ? 0.09 : 0.045) * dt);
      if (t.char > 0) t.char = Math.max(0, t.char - 0.07 * dt);
      if (t.size < 0.95 && t.bog < 1) t.size = Math.min(1, t.size + 0.07 * dt * (1 - t.dry));
    }
    if (t.dry > 0.5) brown++;
    if ((was > 0.02 || t.dry > 0.02 || t.crown < 1 || t.char > 0 || t.size < 0.95) && warm) g.treesDirty = true;
  }
  sproutStumps(g, dt, warm);
  g.browned = brown;
  if (brown > 25 && brown > live * 0.12 && !g.warned.brown) {
    g.warned.brown = true;
    g.say('Leaves are turning brown in the drought. Save trees under Ground and folk will carry water to them.', 'bad');
  } else if (g.warned.brown && brown < 5) {
    g.warned.brown = false;
    g.say('The woods are green again', 'good');
  }
  if (drowned > 6 && !g.warned.bog) {
    g.warned.bog = true;
    g.say('Trees are dying where the flood still stands. A ditch would drain it.', 'bad');
  } else if (!drowned) g.warned.bog = false;
}
function sproutStumps(g, dt, warm) {
  const L = (g.stumps ||= []);
  for (let k = L.length - 1; k >= 0; k--) {
    const s = L[k],
      x = s.i % N,
      z = (s.i / N) | 0,
      age = g.t - s.t,
      over = g.treeAt.get(s.i); // the felled trunk itself lies here for a while
    if (age > 24 || g.occ[s.i] || g.road[s.i] || (over && !over.fall) || g.terrain.kind[s.i] === KIND.BED) {
      L.splice(k, 1);
      g.treesDirty = true;
      continue;
    }
    if (
      warm &&
      !over &&
      sprouts(s) &&
      age > 1.5 &&
      g.water.h[s.i] < 0.05 &&
      g.water.soil[s.i] > 0.2 &&
      g.rng.next() < 0.07 * dt
    ) {
      const t = makeTree(x, z, s.type, 0.3);
      g.trees.push(t);
      g.treeAt.set(s.i, t);
      L.splice(k, 1);
      g.treesDirty = true;
      g.stats.sprouted = (g.stats.sprouted || 0) + 1;
    }
  }
}

// ---------------------------------------------------------------- planting again
/** Stumps with room for a sapling, nearest to a spot first. The ground close to homes and roads is left clear. */
export function plots(g, x, z, reach = 1e9) {
  const h = g.hearth,
    busy = new Set(g.works.map(w => w.i)),
    L = [];
  for (const s of g.stumps || []) {
    const a = s.i % N,
      b = (s.i / N) | 0,
      d = Math.hypot(a - x, b - z);
    if (d > reach || busy.has(s.i) || Math.hypot(a - h.x, b - h.z) < 8 || !g.canPlant(a, b)) continue;
    let clear = true;
    for (let q = -1; q <= 1 && clear; q++)
      for (let p = -1; p <= 1; p++)
        if (inside(a + p, b + q)) {
          const i = idx(a + p, b + q);
          if (g.occ[i] || g.road[i] === 1 || g.road[i] === 2) {
            clear = false;
            break;
          }
        }
    if (clear) L.push([d, s]);
  }
  return L.sort((a, b) => a[0] - b[0]).map(q => q[1]);
}
const bed = (s, more) => ({ i: s.i, x: s.i % N, z: (s.i / N) | 0, mode: 'plant', steps: 1, left: 0.014, type: s.type, ...more });
/** Mark stumps all over the valley for planting. Says how many. */
export function replant(g, most = 40) {
  const h = g.hearth,
    L = plots(g, h.x, h.z).slice(0, most);
  for (const s of L) g.works.push(bed(s));
  return L.length;
}
/** What a woodcutter plants next: a sapling or two for each tree felled, and any gap at all when nothing is left to fell. */
export function sowing(g, b, p, idle) {
  const mine = g.works.find(w => w.who === p.id);
  if (mine) return mine;
  if ((b.replant === false && !has(g, 'woods')) || g.weather.now.temp < 0 || !(p.sow > 0 || idle)) return null;
  const s = plots(g, b.x, b.z, 26)[0];
  if (!s) {
    p.sow = 0;
    return null;
  }
  p.sow = Math.max(0, (p.sow || 0) - 1);
  const w = bed(s, { by: b.id, who: p.id });
  g.works.push(w);
  return w;
}

// ---------------------------------------------------------------- saving a grove
/** Mark or unmark the trees around a spot. Says how many changed. */
export function keepAt(g, x, z, on) {
  let n = 0;
  for (let b = -1; b <= 1; b++)
    for (let a = -1; a <= 1; a++) {
      const t = inside(x + a, z + b) && g.treeAt.get(idx(x + a, z + b));
      if (t && t.alive && !t.fall && !t.dead && !!t.keep !== on) {
        t.keep = on;
        n++;
      }
    }
  if (n) {
    g.treesDirty = true;
    g._need = null;
  }
  return n;
}
export const kept = g => g.trees.filter(t => t.keep && t.alive && !t.fall && !t.dead);
/** The trees near home that need it most, or simply the nearest when none do. */
export function keepBest(g, n) {
  const h = g.center(g.hearth),
    L = g.trees
      .filter(t => t.alive && !t.fall && !t.dead && !t.keep)
      .map(t => [(t.dry || 0) * 60 - Math.hypot(t.x - h.x, t.z - h.z), t])
      .sort((a, b) => b[0] - a[0])
      .slice(0, n);
  for (const [, t] of L) t.keep = true;
  if (L.length) {
    g.treesDirty = true;
    g._need = null;
  }
  return L.length;
}
/** Saved trees that want water now, fires first. Looked at again every quarter of an hour. */
export function wanting(g) {
  if (g._need && g.t - g._need.t < 0.01 && g.t >= g._need.t) return g._need;
  const K = kept(g),
    L = [];
  let fire = false;
  if (K.length) {
    for (const f of g.fires)
      if (f.t && f.t.alive && K.some(t => Math.hypot(t.x - f.t.x, t.z - f.t.z) < 4.5)) {
        L.push([9 - f.life, f.t]);
        fire = true;
      }
    for (const t of K) if ((t.dry || 0) > THIRSTY) L.push([t.dry, t]);
    L.sort((a, b) => b[0] - a[0]);
  }
  return (g._need = { t: g.t, L: L.map(q => q[1]), fire });
}

/** The closest place to fill a bucket: a well, a cistern, or dry ground beside open water. */
export function source(g, x, z) {
  const near = g._src,
    X = x | 0,
    Z = z | 0,
    key = ((Z >> 2) << 6) | (X >> 2);
  if (near && Math.abs(g.t - near.t) < 0.06 && near.at.has(key)) return near.at.get(key);
  const S = near && Math.abs(g.t - near.t) < 0.06 ? near : (g._src = { t: g.t, at: new Map() });
  let best = null,
    bd = 60;
  for (const b of g.buildings)
    if (b.prog >= 1 && ((b.kind === 'well' && g.wells > 0.15) || (b.kind === 'cistern' && b.water > 0.04))) {
      const c = g.center(b),
        d = Math.hypot(c.x - x, c.z - z);
      if (d < bd) {
        bd = d;
        best = { x: c.x, z: c.z, b, near: 1.9 };
      }
    }
  const { h } = g.water;
  for (let q = 1; q < bd && q < 60; q++)
    for (let k = -q; k < q; k++)
      for (const [a, b] of [
        [k, -q],
        [q, k],
        [-k, q],
        [-q, -k],
      ]) {
        // rings outward, until nothing nearer can be left
        const u = X + a,
          v = Z + b,
          d = Math.hypot(a, b);
        if (d >= bd || u < 1 || v < 1 || u > N - 2 || v > N - 2) continue;
        const i = idx(u, v);
        if (h[i] > 0.05 || g.occ[i]) continue;
        if (h[i + 1] > 0.12 || h[i - 1] > 0.12 || h[i + N] > 0.12 || h[i - N] > 0.12) {
          bd = d;
          best = { x: u + 0.5, z: v + 0.5, near: 0.8 };
        }
      }
  S.at.set(key, best);
  return best;
}
/** What somebody with free hands should do for the saved trees, or nothing. */
export function errand(g, p) {
  const w = wanting(g);
  if (!w.L.length) {
    p.pail = 0;
    p.tree = null;
    return null;
  }
  if (!w.L.includes(p.tree)) {
    // each takes a tree of their own, the worst first
    const taken = new Set(g.people.filter(q => q !== p && !q.dead && q.tree).map(q => q.tree));
    p.tree = w.L.find(t => !taken.has(t)) || (w.fire ? w.L[p.id % Math.min(3, w.L.length)] : null);
    if (!p.tree) return null;
  }
  const t = p.tree;
  if (p.pail) return { key: 'pour' + t.x + ',' + t.z, x: t.x + 0.5, z: t.z + 0.5, act: 'pour', near: 1.5, tree: t };
  const s = source(g, t.x, t.z);
  if (!s) {
    g.noWater = g.t;
    p.tree = null;
    return null;
  }
  g.noWater = -9;
  return {
    key: 'fill' + (s.x | 0) + ',' + (s.z | 0),
    x: s.x,
    z: s.z,
    act: 'fill',
    near: s.near,
    target: s.b?.id || 0,
    src: s.b || null,
  };
}
/** One step of the errand for somebody who has arrived. */
export function carry(g, p, dt) {
  if (p.at === 'fill') {
    const b = p.goal.src,
      slow = b?.kind === 'well' ? Math.max(0.2, g.wells) : 1;
    p.dip = (p.dip || 0) + dt * slow;
    if (p.dip < FILL) return;
    if (b?.kind === 'cistern') b.water = Math.max(0, b.water - 0.008);
    p.dip = 0;
    p.pail = 1;
    p.think = 0;
    g.emit('water', { x: p.x, z: p.z });
  } else if (p.at === 'pour') {
    p.dip = (p.dip || 0) + dt;
    if (p.dip < TIP) return;
    p.dip = 0;
    p.pail = 0;
    p.think = 0;
    pour(g, p.goal.tree);
    p.tree = null;
    g._need = null;
  }
}
/** A bucket over the roots: the soil drinks, the trees around it too, and a fire there dies down. */
export function pour(g, t) {
  const { soil } = g.water;
  for (let b = -1; b <= 1; b++)
    for (let a = -1; a <= 1; a++)
      if (inside(t.x + a, t.z + b)) {
        const i = idx(t.x + a, t.z + b);
        soil[i] = Math.min(1, soil[i] + (a || b ? 0.2 : 0.4));
      }
  for (let b = -1; b <= 1; b++)
    for (let a = -1; a <= 1; a++) {
      const q = inside(t.x + a, t.z + b) && g.treeAt.get(idx(t.x + a, t.z + b));
      if (q && q.alive && !q.dead && Math.hypot(a, b) < REACH) q.dry = Math.max(0, (q.dry || 0) - POUR * (a || b ? 0.55 : 1));
    }
  for (const f of g.fires) if (f.t && Math.hypot(f.t.x - t.x, f.t.z - t.z) < REACH) f.heat -= f.t === t ? 0.6 : 0.3;
  g.stats.poured = (g.stats.poured || 0) + 1;
  g.treesDirty = true;
  g.emit('water', { x: t.x + 0.5, z: t.z + 0.5, tree: true });
}

// ---------------------------------------------------------------- save and load
const pc = v => Math.round(v * 100),
  WHY = ['', 'fire', 'drought', 'flood'];
export const packTrees = g => ({
  hurt: g.trees
    .filter(
      t =>
        t.alive &&
        !t.fall &&
        (t.keep || t.dead || t.hp < 0.995 || crown(t) < 0.995 || t.dry > 0.01 || t.char > 0.01 || t.bog > 0.1),
    )
    .flatMap(t => [
      idx(t.x, t.z),
      pc(Math.max(0, t.hp)),
      pc(crown(t)),
      pc(t.dry || 0),
      pc(t.char || 0),
      pc(t.bog || 0),
      (t.keep ? 1 : 0) + 2 * Math.max(0, WHY.indexOf(t.dead || '')) + (t.tried ? 8 : 0),
      Math.round((t.rot || 0) * 10),
    ]),
  stumps: (g.stumps || []).flatMap(s => [s.i, s.type, Math.round(s.t * 10)]),
});
export function unpackTrees(g, d) {
  const H = d.hurt || [],
    S = d.stumps || [];
  g.stumps = [];
  for (let k = 0; k + 7 < H.length; k += 8) {
    const t = g.treeAt.get(H[k]);
    if (!t) continue;
    Object.assign(t, {
      hp: H[k + 1] / 100,
      crown: H[k + 2] / 100,
      dry: H[k + 3] / 100,
      char: H[k + 4] / 100,
      bog: H[k + 5] / 100,
      keep: !!(H[k + 6] & 1),
      dead: WHY[(H[k + 6] >> 1) & 3],
      tried: !!(H[k + 6] & 8),
      rot: H[k + 7] / 10,
    });
  }
  for (let k = 0; k + 2 < S.length; k += 3) g.stumps.push({ i: S[k], type: S[k + 1], t: S[k + 2] / 10 });
}
/** The woods of a town nobody is looking at mend by themselves. */
export function mendAway(d, dt) {
  const H = d.hurt;
  if (H)
    for (let k = 0; k + 7 < H.length; k += 8)
      if (!(H[k + 6] & 6)) {
        H[k + 1] = Math.min(100, H[k + 1] + 6 * dt);
        H[k + 2] = Math.min(100, H[k + 2] + 5 * dt);
        H[k + 3] = Math.max(0, H[k + 3] - 12 * dt);
        H[k + 4] = Math.max(0, H[k + 4] - 6 * dt);
        H[k + 5] = 0;
      }
}
