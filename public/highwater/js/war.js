// Raiders, guards and the weather between them. A raid is people on the same ground as yours: they
// wade, bog down, drown and lose their nerve in hail, and they cannot cross a river in flood.
import { deckAt } from './dams.js';
import { clamp } from './util.js';
import { KIND, N, inside, idx } from './terrain.js';
import { BUILD, FOLK, WALLS } from './defs.js';

const BANDS = ['Crow band', 'Ash riders', 'Bent Spears', 'Hollow men', 'Red Hoods', 'Fen wolves', 'Broken Ford', 'Night herders'];
const POSTS = ['guard', 'tower', 'ballista'];
export const isPost = k => POSTS.includes(k);
const near = (list, x, z, ok = () => true) => {
  let best = null,
    bd = 1e9;
  for (const u of list) {
    if (!ok(u)) continue;
    const d = Math.hypot(u.x - x, u.z - z);
    if (d < bd) {
      bd = d;
      best = u;
    }
  }
  return [best, bd];
};

/** How straight a bow shoots in this air: wind, rain, fog and dark each take their share. */
export const aim = (now, night) =>
  (1 - 0.85 * clamp(now.wind / 80)) *
  (1 - 0.7 * clamp(now.rain * 1.4)) *
  (1 - 0.7 * clamp(now.fog)) *
  (1 - 0.6 * clamp(now.snow)) *
  (night ? 0.6 : 1);
export const soldiers = g => g.people.filter(p => p.job && (g.bmap?.get(p.job) || g.byId(p.job))?.kind === 'guard');
export const strength = (p, armed) =>
  (1 + 0.8 * (p.drill || 0)) * (armed ? 1.5 : 1) * (0.5 + 0.5 * p.hp) * (p.trait === 'brave' ? 1.2 : 1);
export const force = g =>
  soldiers(g)
    .filter(p => !p.trip)
    .sort((a, b) => a.id - b.id)
    .reduce((s, p, i) => s + strength(p, i < g.arms), 0);
/** How large a band the wealth of a village draws. */
export const bandSize = (pop, era) => Math.min(60, 3 + pop * 0.13 + era);
export const whither = (g, id) =>
  id === 'camp'
    ? { id, name: `the ${g.foe.name}`, days: 1.1, side: g.foe.side }
    : { ...FOLK.find(f => f.id === id), ...where(g.folk?.find(f => f.id === id)) };
const where = f => (f?.live ? { days: f.days, side: f.side } : null); // as the land really lies from here
export const landed = g => !!g.raid?.units;

const newBand = (g, n) => ({
  name: g.rng.pick(BANDS.filter(b => b !== g.foe?.name)),
  side: g.rng.pick(['west', 'south', 'east']),
  n,
  seen: false,
});

/** Slow time: bands gather, set out, are held up by storms, and are spotted from the towers. */
export function warClock(g, dt) {
  const r = g.rng,
    now = g.weather.now,
    size = bandSize(g.pop, g.era);
  g.arms ??= 0;
  if (g.raidT === undefined) g.raidT = g.t + r.range(5, 9);
  if (!g.foe) g.foe = newBand(g, 4);
  g.foe.n = Math.min(Math.max(size, g.foe.n), g.foe.n + 0.35 * dt);
  for (const b of g.buildings)
    if (b.kind === 'guard' && b.prog >= 1)
      for (const p of g.people)
        if (p.job === b.id && p.at === 'work') p.drill = Math.min(1, (p.drill || 0) + 0.2 * dt * (0.5 + 0.5 * b.hp));
  const R = g.raid;
  if (R) {
    if (R.units) return;
    if (g.weather.gust > 60 || now.snow > 0.5 || now.rain > 0.7 || now.dust > 0.4) R.at += dt * 1.6; // nobody marches through that
    // a sky watch or a manned tower sees them a good way off, unless there is fog
    const eyes = g.buildings.some(b => b.kind === 'tower' && b.prog >= 1 && g.assigned(b))
      ? 0.8
      : g.buildings.some(b => b.kind === 'sky' && b.prog >= 1 && g.assigned(b))
        ? 0.4
        : 0.16;
    if (!R.seen && R.at - g.t < eyes * (now.fog > 0.3 ? 0.4 : 1)) {
      R.seen = g.foe.seen = true;
      R.lead = R.at - g.t;
      g.emit('raidseen', R);
    }
    if (g.t >= R.at) land(g);
    return;
  }
  if (g.weather.dryness > 0.8 || now.temp < -4) g.raidT -= dt * 0.7; // hungry seasons make raiders
  if (g.t < g.raidT || g.pop < 22 || g.danger()) return;
  if (!g.exitTo(g.foe.side) && !(g.weather.discharge > 20 && r.chance(0.5))) {
    const way = ['west', 'south', 'east'].filter(s => g.exitTo(s));
    if (!way.length) return;
    if (!g.foe.from) g.foe.side = r.pick(way);
  } // no ford, no bridge: they come round by another road
  const n = Math.max(3, Math.round(Math.min(g.foe.n, size) * r.range(0.6, 0.95) * (g.stats.raids ? 1 : 0.7)));
  g.raid = {
    id: g.nextId++,
    by: g.foe.from || 'camp',
    name: `the ${g.foe.name}`,
    side: g.foe.side,
    n,
    at: g.t + 0.9,
    ask: { res: 'food', n: 8 + n * 6 },
    taken: {},
    slain: 0,
    drowned: 0,
    burned: 0,
  };
}

/** Buy them off. It works, and they remember that it did. */
export function payOff(g) {
  const R = g.raid;
  if (!R || R.units) return 'Too late for that';
  if (g.res[R.ask.res] < R.ask.n) return `Not enough ${R.ask.res}`;
  g.res[R.ask.res] -= R.ask.n;
  g.raid = null;
  g.raidT = g.t + g.rng.range(7, 11);
  g.foe.n *= 1.12;
  g.say(`${cap(R.name)} take the ${R.ask.res} and turn back`, 'info');
  return '';
}
const cap = s => s.replace(/^./, c => c.toUpperCase());

const unit = (g, side, x, z, hue) => ({
  id: g.nextId++,
  side,
  x,
  z,
  y: g.ground(x, z),
  hp: 1,
  face: 0,
  mode: 'in',
  hue,
  tint: 0,
  skin: g.rng.int(0, 3),
  wait: 0,
  stun: 0,
  path: null,
  pi: 0,
  at: '',
  moving: false,
});
function open(g, side) {
  // the road first, then any dry ground near it on the same edge
  const e = g.terrain.exits[side];
  for (let k = 0; k < 40; k++) {
    const s = (k % 2 ? 1 : -1) * Math.ceil(k / 2),
      x = side === 'south' ? e[0] + s : e[0],
      z = side === 'south' ? e[1] : e[1] + s;
    if (
      inside(x | 0, z | 0) &&
      g.terrain.kind[idx(x | 0, z | 0)] !== KIND.OFF &&
      g.depth(x, z) < 0.3 &&
      !g.occ[idx(x | 0, z | 0)]
    )
      return [x, z];
  }
  return e;
}
function land(g) {
  const R = g.raid,
    e = open(g, R.side),
    early = R.lead > 0.3;
  R.units = [];
  R.ex = e[0];
  R.ez = e[1];
  R.t0 = g.real;
  g.stats.raids = (g.stats.raids || 0) + 1;
  for (let k = 0; k < R.n; k++)
    R.units.push(
      Object.assign(
        unit(g, 'foe', clamp(e[0] + g.rng.range(-1.2, 1.2), 1, N - 2), clamp(e[1] + g.rng.range(-1.2, 1.2), 1, N - 2)),
        { delay: k * 0.35 },
      ),
    );
  R.cap = {};
  for (const k of ['food', 'cloth', 'iron', 'wood']) R.cap[k] = g.res[k] * (g.stats.raids > 2 ? 0.32 : 0.2);
  if (!R.seen) {
    R.seen = g.foe.seen = true;
    g.say('Raiders! They came on us unseen.', 'bad', { x: R.ex, z: R.ez });
  } else g.say('The raiders are here', 'bad', { x: R.ex, z: R.ez });
  for (const f of g.folk)
    if (f.rel >= 0.55 && f.mood === 'fine' && f.id !== R.by) {
      // friends come when they can
      const d = whither(g, f.id),
        a = open(g, d.side),
        n = 2 + Math.min(6, g.era),
        h = g.center(g.hearth);
      if (!g.findPath(a[0], a[1], h.x, h.z, g.hearth.id)) continue;
      // warned in time they already stand at the hearth; otherwise they come running up the road
      for (let k = 0; k < n; k++) {
        let x = a[0] + k * 0.5,
          z = a[1];
        if (early)
          for (let j = 0; j < 30; j++) {
            const q = k * 0.8 + j * 0.9 + f.id.length,
              rr = 2.6 + j * 0.15;
            x = h.x + Math.cos(q) * rr;
            z = h.z + Math.sin(q) * rr;
            if (!g.occ[idx(x | 0, z | 0)] && g.depth(x, z) < 0.2) break;
          }
        R.units.push(
          Object.assign(unit(g, 'ally', clamp(x, 1, N - 2), clamp(z, 1, N - 2), d.hue), { delay: early ? 0 : 4 + k * 0.4 }),
        );
      }
      g.say(
        early ? `${n} spears from ${d.name} stand with you` : `${d.name} heard late, but sends ${n} spears`,
        'good',
        early ? h : { x: a[0], z: a[1] },
      );
    }
  for (const p of g.people) p.think = 0;
  g.emit('raidin', R);
}

/** What a guard or an archer does while raiders are on the ground. */
export function orders(g, p, b) {
  if (p.hp < 0.35) return null;
  const c = b && g.center(b);
  if (b && b.kind !== 'guard') return { key: 'w' + b.id, x: c.x, z: b.z + b.d - 0.5, target: b.id, act: 'work', tool: 'stand' };
  const [u] = near(g.raid.units, p.x, p.z, q => q.side === 'foe' && !q.swept);
  if (!u) return null;
  return { key: `foe${u.id},${u.x >> 1},${u.z >> 1}`, x: u.x, z: u.z, act: 'fight', near: 1.5, tool: 'spear', foe: u };
}
export const foeNear = (g, p, r) => landed(g) && near(g.raid.units, p.x, p.z, q => q.side === 'foe')[1] < r;

/** One moment of a raid, in real seconds. */
export function stepRaid(g, dt) {
  const R = g.raid;
  if (!R?.units) return;
  const W = g.weather,
    now = W.now,
    w = g.water,
    r = g.rng,
    dead = new Set(),
    foes = R.units.filter(u => u.side === 'foe');
  const guards = soldiers(g).sort((a, b) => a.id - b.id),
    armed = new Set(guards.slice(0, Math.floor(g.arms)).map(p => p.id)),
    v0 = 2.7 * (1 - 0.3 * clamp(now.rain)) * (g.snow > 0.3 ? 0.7 : 1) * (g.ice > 0.3 ? 0.75 : 1);
  const levy = g.people.filter(p => p.at === 'fight' && !guards.includes(p)),
    posted = new Set([...guards, ...levy].map(p => p.id));
  let budget = 2;
  const vel = g._v || (g._v = { x: 0, z: 0 });
  if (!R.rout) {
    const gone = R.slain + R.drowned;
    if (gone >= Math.max(2, R.n * 0.5)) rout(g, 'Half of them are down. The raiders run!');
    else if (W.gust > 72 || now.hail > 1.2 || W.twister)
      rout(g, `The ${W.twister ? 'twister' : now.hail > 1.2 ? 'hail' : 'wind'} has broken the raid. They run for cover!`);
    else if (g.real - R.t0 > 130) rout(g, 'The raiders have had enough');
  }
  for (const u of R.units) {
    if (u.delay > 0) {
      u.delay -= dt;
      continue;
    }
    const i = idx(clamp(u.x | 0, 0, N - 1), clamp(u.z | 0, 0, N - 1)),
      o = g.occ[i] && g.bmap.get(g.occ[i]),
      deck = o && deckAt(o, u.x | 0),
      gy = deck ? o.y : g.ground(u.x, u.z),
      d = deck ? Math.max(0, g.terrain.bed[i] + w.h[i] - o.y) : w.h[i],
      sp = d > 0.25 ? w.speed(i) : 0;
    u.swept = d > 0.72 || (d > 0.42 && sp > 1.5);
    if (u.swept) {
      w.velocity(i, vel);
      u.x += vel.x * 1.6 * dt;
      u.z += vel.z * 1.6 * dt;
      u.y = gy + d - 0.55;
      u.hp -= dt * 0.09;
      u.path = null;
      u.at = '';
      if (u.hp <= 0 || u.x < 1 || u.z < 1 || u.x > N - 2 || u.z > N - 2) {
        dead.add(u);
        if (u.side === 'foe') R.drowned++;
      }
      continue;
    }
    u.y += (gy - u.y) * Math.min(1, dt * 12);
    const hail = W.hailAt(u.x, u.z, now, W.cells || []);
    if (hail > 0.8) u.hp -= (hail - 0.5) * 0.02 * dt;
    if (W.twister && W.twistAt(u.x, u.z) > 90) u.hp -= 0.4 * dt;
    if (u.side === 'foe') foe(g, R, u, dt);
    else ally(g, R, u, foes, dt);
    if (u.hp <= 0) dead.add(u);
    if (u.done) dead.add(u);
  }
  // spears
  const strike = (u, s) => {
    u.hp -= s * 0.15 * dt;
    u.stun = 0.4;
    if (r.chance(dt * 1.6)) g.emit('clash', { x: u.x, y: u.y + 0.8, z: u.z });
  };
  for (const p of guards)
    if (p.at === 'fight') {
      const [u, q] = near(foes, p.x, p.z, k => k.hp > 0);
      if (u && q < 2) {
        p.face = Math.atan2(u.x - p.x, u.z - p.z);
        strike(u, strength(p, armed.has(p.id)));
      }
    }
  for (const p of levy) {
    const [u, q] = near(foes, p.x, p.z, k => k.hp > 0);
    if (u && q < 2) {
      p.face = Math.atan2(u.x - p.x, u.z - p.z);
      strike(u, 0.55 * strength(p, false));
    }
  } // everyone drills: spears in unsure hands
  for (const a of R.units)
    if (a.side === 'ally' && !(a.delay > 0) && a.at === 'fight') {
      const [u, q] = near(foes, a.x, a.z, k => k.hp > 0);
      if (u && q < 2) strike(u, 1.4);
    }
  for (const u of foes)
    if (u.hp > 0 && !u.swept && !(u.delay > 0)) {
      const [a, q] = near(
        [
          ...g.people.filter(p => !p.inside && !p.away && !p.swept && (posted.has(p.id) || p.hp > 0.45)), // they came to rob: unarmed folk are knocked down, not hunted
          ...R.units.filter(k => k.side === 'ally' && !(k.delay > 0)),
        ],
        u.x,
        u.z,
      );
      u.fight = !!a && q < 1.8;
      if (u.fight) {
        u.face = Math.atan2(a.x - u.x, a.z - u.z);
        const hit = 0.085 * dt * (R.rout ? 0.4 : 1);
        if (a.side) a.hp -= hit;
        else g.hurt(a, hit * (armed.has(a.id) ? 0.6 : 1) * (a.hp < 0.35 ? 0.4 : 1), 'raid');
      }
    }
  // bows
  for (const b of g.buildings)
    if ((b.kind === 'tower' || b.kind === 'ballista') && b.prog >= 1 && b.hp > 0.3 && g.workersAt(b)) {
      const big = b.kind === 'ballista',
        still = big && (now.wind > 60 || now.rain > 0.6);
      b.slack = still;
      b.load = (b.load ?? 1) - dt * (big ? 0.24 : 0.55) * (1 + 0.5 * (b.lv || 0));
      if (b.load > 0 || still) {
        b.load = Math.max(0, b.load);
        continue;
      }
      const c = g.center(b),
        [u, q] = near(foes, c.x, c.z, k => k.hp > 0 && !k.swept && !(k.delay > 0));
      if (!u || q > (big ? 26 : 15)) continue;
      b.load = 1;
      const hit = r.chance(0.85 * aim(now, g.isNight) * (1 - (0.3 * q) / 26));
      g.emit('arrow', {
        x: c.x,
        y: b.y + (big ? 1.1 : 3.4 + Math.min(8, b.lv || 0)),
        z: c.z,
        tx: u.x + (hit ? 0 : r.range(-2, 2)),
        ty: u.y + (hit ? 0.7 : 0),
        tz: u.z + (hit ? 0 : r.range(-2, 2)),
        big,
      });
      if (hit) {
        u.hp -= big ? 1.1 : 0.34;
        u.stun = 0.5;
      }
    }
  for (const u of R.units) if (u.hp <= 0 && !dead.has(u)) dead.add(u);
  for (const u of dead) {
    if (!u.done && u.side === 'foe') {
      if (!u.swept) {
        R.slain++;
        g.emit('fell', { x: u.x, y: u.y, z: u.z });
      }
      if (u.load) {
        for (const k in u.load) {
          g.gain(k, u.load[k]);
          R.taken[k] -= u.load[k];
        }
        u.load = null;
      }
    }
  }
  if (dead.size) R.units = R.units.filter(u => !dead.has(u));
  if (!R.units.some(u => u.side === 'foe')) finish(g);

  function move(u, tx, tz, target) {
    u.wait -= dt;
    u.stun = Math.max(0, u.stun - dt);
    if (!u.path && u.wait <= 0 && budget > 0) {
      budget--;
      g._foe = u.side === 'foe';
      u.path = g.findPath(u.x, u.z, tx, tz, target);
      g._foe = false;
      u.pi = 0;
      if (!u.path) {
        u.wait = 1.5;
        u.lost = (u.lost || 0) + 1;
      } else u.lost = 0;
    }
    u.moving = false;
    if (!u.path || u.pi >= u.path.length) {
      u.path = null;
      return;
    }
    const c = u.path[u.pi],
      b = g.occ[c] && g.bmap.get(g.occ[c]);
    if (u.side === 'foe' && b && WALLS.includes(b.kind) && b.prog > 0) {
      // a wall in the way has to come down first
      u.at = 'fight';
      u.face = Math.atan2((c % N) + 0.5 - u.x, ((c / N) | 0) + 0.5 - u.z);
      if (b.prog < 1) {
        g.remove(b, 'wrecked');
        return;
      }
      const was = b.hp;
      g.batter(b, 'wall', (dt * 0.045) / BUILD[b.kind].tough, 'raid');
      if (Math.floor(was * 8) !== Math.floor(b.hp * 8)) g.emit('changed', { b });
      g.settle(b, 'raid');
      return;
    }
    g._foe = u.side === 'foe';
    const k = g.passCost(c, null, target);
    g._foe = false;
    if (k < 0) {
      u.path = null;
      u.wait = 0.5;
      return;
    }
    const dx = (c % N) + 0.5 - u.x,
      dz = ((c / N) | 0) + 0.5 - u.z,
      l = Math.hypot(dx, dz) || 1,
      on = idx(clamp(u.x | 0, 0, N - 1), clamp(u.z | 0, 0, N - 1)),
      v =
        v0 *
        (g.occ[on] ? 1 : 0.5 + 0.625 * g.pace(on)) *
        (g.depth(u.x, u.z) > 0.1 ? 0.55 : 1) *
        (u.stun > 0 ? 0.45 : 1) *
        (u.load ? 0.85 : 1) *
        (u.mode === 'out' ? 1.2 : 1),
      m = Math.min(l, v * dt);
    u.x += (dx / l) * m;
    u.z += (dz / l) * m;
    u.face = Math.atan2(dx, dz);
    u.moving = true;
    u.at = '';
    if (l - m < 0.12) u.pi++;
  }
  function foe(g, R, u, dt) {
    if (u.fight && u.mode === 'in') {
      u.moving = false;
      u.at = 'fight';
      u.stun = Math.max(0, u.stun - dt);
      return;
    }
    u.at = '';
    if (u.mode === 'out') {
      if (Math.hypot(u.x - R.ex, u.z - R.ez) < 3 || u.lost > 5) {
        u.done = true;
        if (u.load && Object.keys(u.load).length) R.got = true;
        return;
      }
      move(u, R.ex, R.ez, 0);
      return;
    }
    let b = u.goal && g.bmap.get(u.goal);
    if (!b || !g.buildings.includes(b)) {
      const list = g.buildings
        .filter(q => q.prog >= 1 && ['store', 'warehouse', 'granary', 'market', 'hearth'].includes(q.kind))
        .map(q => ({ ...g.center(q), b: q }));
      b = near(list, u.x, u.z, q => q.b.kind !== 'hearth' || list.length === 1)[0]?.b || g.hearth;
      u.goal = b.id;
      u.path = null;
    }
    const c = g.center(b);
    if (g.occ[idx(u.x | 0, u.z | 0)] !== b.id && Math.hypot(u.x - c.x, u.z - c.z) > 1.4) {
      move(u, c.x, c.z, b.id);
      if (u.lost > 4) {
        if (!R.rout)
          rout(
            g,
            g.weather.discharge > 14
              ? 'The river is too high to cross. The raiders turn back.'
              : 'The raiders can find no way in',
          );
      }
      return;
    }
    u.moving = false;
    u.at = 'loot';
    u.grab = (u.grab || 0) + dt;
    if (u.grab < 2.6) return;
    const k = ['iron', 'food', 'cloth', 'wood']
      .filter(q => R.cap[q] > (R.taken[q] || 0) + 1)
      .sort((a, c) => R.cap[c] - (R.taken[c] || 0) - (R.cap[a] - (R.taken[a] || 0)))[0];
    if (k) {
      const n = Math.floor(Math.min(g.res[k], R.cap[k] - (R.taken[k] || 0), k === 'iron' ? 4 : k === 'cloth' ? 6 : 12));
      if (n > 0) {
        g.res[k] -= n;
        R.taken[k] = (R.taken[k] || 0) + n;
        u.load = { [k]: n };
      }
    }
    if (g.res.coin >= 12) {
      const n = Math.min(30, Math.ceil(g.res.coin * 0.12));
      g.res.coin -= n;
      R.taken.coin = (R.taken.coin || 0) + n;
      u.load = { ...u.load, coin: n };
    } // and coins into a pocket
    // a torch only takes in dry weather
    if (R.burned < R.n / 10 && g.stats.raids > 1 && g.weather.now.rain < 0.05 && g.rng.chance(0.04 + 0.3 * g.weather.dryness)) {
      const t = near(
        g.buildings.filter(q => q.prog >= 1 && BUILD[q.kind].house && !q.fire).map(q => ({ ...g.center(q), b: q })),
        u.x,
        u.z,
      )[0];
      if (t) {
        g.ignite({ b: t.b, x: t.x, z: t.z });
        R.burned++;
      }
    }
    u.mode = 'out';
    u.path = null;
  }
  function ally(g, R, u, foes, dt) {
    const [t, q] = near(foes, u.x, u.z, k => k.hp > 0 && !k.swept);
    if (!t) return;
    if (q < 1.7) {
      u.moving = false;
      u.at = 'fight';
      u.face = Math.atan2(t.x - u.x, t.z - u.z);
      u.path = null;
      return;
    }
    u.re = (u.re || 0) - dt;
    if (u.re <= 0) {
      u.re = 1.2;
      u.path = null;
    }
    move(u, t.x, t.z, g.occ[idx(clamp(t.x | 0, 0, N - 1), clamp(t.z | 0, 0, N - 1))] || 0);
  }
}
function rout(g, why) {
  const R = g.raid;
  R.rout = true;
  for (const u of R.units)
    if (u.side === 'foe') {
      u.mode = 'out';
      u.path = null;
      u.lost = 0;
      u.delay = 0;
    }
  g.say(why, 'good');
}

function finish(g) {
  const R = g.raid,
    lost = Object.entries(R.taken).filter(([, n]) => n >= 1),
    won = !lost.length,
    fought = won && R.slain + R.drowned > 0;
  g.raid = null;
  g.raidT = g.t + g.rng.range(9, 15);
  g.foe.n = Math.max(0, g.foe.n - R.slain - R.drowned);
  if (g.foe.from) {
    g.foe = newBand(g, g.foe.n);
    g.foe.seen = true;
  }
  g.lore += fought ? 4 : 2;
  if (fought) g.stats.repelled = (g.stats.repelled || 0) + 1;
  g.spirit = clamp(g.spirit + (won ? 0.08 : -0.06));
  if (g.foe.n < 2.5) scatter(g);
  g.emit('raidover', { ...R, units: null, lost, won });
}
function scatter(g) {
  const was = g.foe.name;
  g.foe = newBand(g, 3);
  g.raidT = g.t + g.rng.range(20, 28);
  g.say(`The ${was} are no more. The roads will be quiet for a while.`, 'good');
}

// ---------------------------------------------------------------- marching out
export const marchers = g => soldiers(g).filter(p => !p.trip && p.hp > 0.6);
export const defence = (g, id) => (id === 'camp' ? g.foe.n * 1.15 : 9 + 5 * g.era + 0.05 * g.pop);
export const chance = (P, S) => clamp(P ** 1.8 / (P ** 1.8 + S ** 1.8), 0.02, 0.98);
export function marchOut(g, id, n) {
  if (g.raid) return 'Raiders are on the way. The guard stays.';
  if (g.caravans.some(c => c.war)) return 'Your guard is already on the march';
  const go = marchers(g)
    .sort((a, b) => (b.drill || 0) - (a.drill || 0))
    .slice(0, n);
  if (go.length < 3) return 'At least three fit guards must go';
  const to = whither(g, id),
    e = g.exitTo(to.side);
  if (!e) return to.side === 'east' ? 'No way across the river. Build a bridge.' : 'The road is cut off';
  const c = { id: g.nextId++, to: id, phase: 'out', ex: e[0], ez: e[1], back: 0, load: null, war: true, held: 0 };
  g.caravans.push(c);
  for (const p of go) {
    p.trip = c.id;
    p.at = '';
    p.path = null;
    p.goalKey = '';
  }
  g.say(`${go.length} guards march on ${to.name}`, 'info');
  return '';
}
/** The fight happens out of sight. Weather on the road tires them before it starts. */
export function battle(g, c, crew) {
  const r = g.rng,
    S = defence(g, c.to),
    arms = Math.min(g.arms, crew.length),
    P = crew.reduce((s, p, i) => s + strength(p, i < arms), 0) * (1 - 0.35 * clamp(c.held)),
    win = r.chance(chance(P, S)),
    rough = clamp(S / Math.max(1, P), 0.25, 2.2);
  let dead = 0;
  for (const p of crew) {
    p.hp -= r.range(0, 0.5) * rough * (win ? 0.7 : 1.15);
    if (p.hp <= 0) {
      p.dead = true;
      dead++;
      g.stats.lost++;
    }
    p.drill = Math.min(1, (p.drill || 0) + 0.25);
  }
  g.arms = Math.max(0, g.arms - Math.min(dead, arms));
  const to = whither(g, c.to),
    back = crew.length - dead;
  c.won = win;
  c.dead = dead;
  if (win) {
    const k = back * (c.to === 'camp' ? 1 : 1.5);
    c.spoils = {
      food: Math.round(9 * k),
      cloth: Math.round(2 * k),
      [c.to === 'camp' ? 'iron' : 'stone']: Math.round((c.to === 'camp' ? 1 : 5) * k),
    };
  }
  if (c.to === 'camp') {
    if (win) {
      g.foe.n *= 0.35;
      g.raidT = Math.max(g.raidT, g.t + 8);
      g.lore += 4;
      if (g.foe.n < 3.5) scatter(g);
    } else {
      g.foe.n *= 0.8;
      g.raidT = Math.min(g.raidT, g.t + 5);
    }
    g.stats.camps = (g.stats.camps || 0) + (win ? 1 : 0);
  } else {
    // neighbours do not forget, and neither do their friends
    for (const f of g.folk) f.rel = f.id === c.to ? 0 : clamp(f.rel - 0.25);
    g.foe = { name: `${to.name} levy`, side: to.side, n: Math.max(6, S * 0.8), from: c.to, seen: true };
    g.raidT = g.t + r.range(3, 5);
    g.spirit = clamp(g.spirit - 0.08);
  }
  if (!back) g.say(`Nobody came back from ${to.name}`, 'bad');
  else
    g.say(
      win
        ? `Victory at ${to.name}${dead ? `, but ${dead} fell` : ''}. The guard is coming home.`
        : `Beaten at ${to.name}${dead ? `, ${dead} fell` : ''}. The rest are coming home.`,
      win ? 'good' : 'bad',
    );
}

// ---------------------------------------------------------------- settlements in a steward's hands
/** The same raid as sums: spears, walls and bows against numbers, on whatever ground the weather has left. */
export function ledgerRaid(d, r, now, n, W) {
  const kind = new Map(d.buildings.filter(b => b.prog >= 1).map(b => [b.id, b]));
  let P = 0,
    i = 0;
  for (const p of d.people) {
    const k = kind.get(p.job)?.kind;
    if (k === 'guard') P += strength(p, i++ < (d.arms || 0));
    else if (k === 'tower') P += 2 * aim(now, false);
    else if (k === 'ballista') P += 4 * aim(now, false);
  }
  let wall = 0;
  for (const b of kind.values()) if (WALLS.includes(b.kind)) wall += b.hp * BUILD[b.kind].tough;
  P = P * (1 + Math.min(0.6, wall * 0.04)) + (W.discharge > 30 ? n * 0.5 : 0);
  const won = r.chance(chance(P, n)),
    taken = {};
  if (!won)
    for (const k of ['food', 'cloth', 'iron']) {
      const t = Math.floor(Math.min(d.res[k] * 0.3, n * 8));
      if (t > 0) {
        d.res[k] -= t;
        taken[k] = t;
      }
    }
  for (const p of d.people) if (isPost(kind.get(p.job)?.kind)) p.hp = Math.max(0.15, p.hp - r.range(0, 0.4));
  return { won, taken };
}
