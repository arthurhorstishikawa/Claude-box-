// The age of steam and what comes with it: engines, electric light, floodgates, weather balloons, fire hands, rowers and taverns.
// Rules only: the drawing is in fixtures.js.
import { has } from './laws.js';
import { idx, inside } from './terrain.js';
import { clamp, lerp, smooth } from './util.js';
import { dam } from './dams.js';
import { coast, seawall } from './coast.js';
import { carve } from './tales.js';
import { remember } from './people.js';
import { PIPES, REACH, stoke, works } from './grid.js';
export { COAL, stoke } from './grid.js';

export const LIGHT = 24,
  HOSE = 22,
  ROW = 80,
  LATE = [0.985, 0.12];
/** Coal an engine burns in a day, idling and at full load. A load of coal goes as far as three of wood. */
export const FUEL = [0.4, 2.2];
export const burns = load => FUEL[0] + (FUEL[1] - FUEL[0]) * clamp(load);
const up = b => b.prog >= 1,
  near = (b, x, z, r) => Math.hypot(b.x + b.w / 2 - x, b.z + b.d / 2 - z) < r;

/** A step for one of these buildings. True if it was one. */
export function engines(g, b, dt, eff) {
  const now = g.weather.now,
    wet = b.flood > 0.1,
    crew = g.assigned(b),
    c = g.center(b);
  switch (b.kind) {
    case 'engine': {
      // the stokers take turns, so it runs day and night
      const net = g.nets.find(n => n.src.includes(b.id)),
        load = net && net.have > 0 ? clamp(net.need / net.have) : 0,
        go = crew > 0 && !wet && stoke(g.res, burns(load) * dt);
      b.load = load;
      b.lack = crew && !wet && !go ? 'coal or wood' : '';
      b.power = clamp(lerp(b.power || 0, go ? eff : 0, Math.min(1, dt * 9)));
      b.lit = go ? 0.35 + 0.65 * load : Math.max(0, (b.lit || 0) - 3 * dt);
      return true;
    }
    case 'sluice':
      gate(g, b);
      return true;
    case 'dam':
      return dam(g, b, dt);
    case 'harbour':
    case 'lighthouse':
      return coast(g, b, dt);
    case 'seawall':
      return seawall(g, b, dt);
    case 'memorial':
      carve(g, b);
      return true;
    case 'balloon': {
      const ready = crew > 0 && !wet && g.weather.gust < 42 && now.rain < 0.35 && now.snow < 0.4 && now.bolt < 0.05 && !g.bell;
      b.idle = !crew ? 'Nobody to fly it.' : ready ? '' : 'Too rough to let one up. The watchers must do without.';
      if (ready && g.dayFrac > 0.22 && g.dayFrac < 0.8 && !(g.t - (b.flown ?? -9) < 0.75)) {
        b.flown = g.t;
        g.stats.balloons = (g.stats.balloons || 0) + 1;
        g.emit('balloon', { b });
        if (g.stats.balloons === 1) g.say('The first weather balloon is up. The watchers can read the high winds.', 'good', c);
      }
      return true;
    }
    case 'tavern': {
      // ale from the grain store, and with coinage people pay for it
      const foul = clamp(Math.max(now.rain * 1.5, now.snow * 1.5, smooth(4, -6, now.temp) * 0.7)),
        open = crew > 0 && !wet && g.res.food > g.pop * 2;
      b.open = open ? 1 + foul : 0;
      if (!open) return true;
      g.res.food -= 0.012 * g.pop * dt;
      if (g.known.coin)
        for (const p of g.people)
          if (p.purse > 4) {
            const n = Math.min(p.purse * 0.15, 4) * dt;
            p.purse -= n;
            g.res.coin += n;
          }
      return true;
    }
  }
  if (works(g, b, dt, eff)) return true;
  return b.kind === 'station' || b.kind === 'telegraph' || b.kind === 'firehall' || b.kind === 'boathouse' || b.kind === 'dome';
}
/** What a tavern does for the spirit, most of all in long rain, snow and cold. */
export const merry = list => list.reduce((m, b) => (b.kind === 'tavern' && up(b) ? Math.max(m, 0.045 * (b.open || 0)) : m), 0);

/** Whether electric light reaches a place. */
export const litAt = (g, x, z) => g.buildings.some(b => b.on && REACH[b.kind] && up(b) && near(b, x, z, REACH[b.kind]));
export const darkSoon = d => d > 0.7 || d < 0.24;
/** Whether someone can work on after dark, or start before dawn, because their workplace is lit. */
export function lateShift(g, p) {
  const d = g.dayFrac;
  if (p.job && has(g, 'long') && (d > 0.5 ? d < 0.945 : d > 0.13)) return true;
  if (!p.job || (d > 0.5 ? d > LATE[0] : d < LATE[1])) return false;
  const b = g.bmap.get(p.job);
  return !!b && !['field', 'orchard', 'lumber', 'market'].includes(b.kind) && litAt(g, b.x + b.w / 2, b.z + b.d / 2);
}

/** Open or close a floodgate. The bed under it rises to the top of the banks, and what stood there is pushed aside, never lost. */
export function setGate(g, b, shut) {
  if (!!b.shut === shut) return;
  const T = g.terrain,
    W = g.water,
    i = idx(b.x, b.z),
    was = T.bed[i],
    bed = shut ? b.top : b.low;
  b.shut = shut;
  T.bed[i] = bed;
  if (bed > was && W.h[i] > 0) {
    const left = Math.max(0, was + W.h[i] - bed),
      out = W.h[i] - left,
      L = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].map(([x, z]) => idx(b.x + x, b.z + z)),
      low = Math.min(...L.map(j => T.bed[j]));
    L.splice(0, 9, ...L.filter(j => T.bed[j] < low + 0.4));
    if (low < bed - 0.2) {
      W.h[i] = left;
      for (const j of L) W.h[j] += out / L.length;
    }
  }
  W.touch();
  g.terrainDirty.add(i);
  g.emit('changed', { b });
}
/** By itself a gate falls when the water on either side nears the top of the banks, and lifts once it is well down again. */
export function gate(g, b) {
  if (b.mode === 'open' || b.mode === 'shut') return setGate(g, b, b.mode === 'shut');
  let top = -99;
  for (const [x, z] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    if (inside(b.x + x, b.z + z)) {
      const j = idx(b.x + x, b.z + z);
      if (g.water.h[j] > 0.05) top = Math.max(top, g.terrain.bed[j] + g.water.h[j]);
    }
  if (!b.shut && top > b.land - 0.3) {
    setGate(g, b, true);
    if (!(g.t - (g.warned.gate ?? -9) < 1)) {
      g.warned.gate = g.t;
      g.say('A floodgate has dropped against the high water', 'good', { x: b.x, z: b.z });
    }
  } else if (b.shut && top < b.land - 0.75) setGate(g, b, false);
}
/** What a new gate needs to know of its place: the ditch floor, the land beside it, and how high its leaf must reach. */
export function gateSpot(T, x, z) {
  const i = idx(x, z);
  let hi = T.base[i];
  for (const [a, b] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ])
    hi = Math.max(hi, Math.min(T.bed[idx(x + a, z + b)], T.base[i] + 2));
  return { low: T.bed[i], land: T.base[i], top: Math.max(T.base[i] + 1, hi) };
}

/** The fire hands within reach of a fire, and how hard their pump throws. Water freezes in the hoses in hard frost. */
export function hoses(g, f) {
  let v = 0;
  f.hose = 0;
  for (const b of g.buildings)
    if (b.kind === 'firehall' && up(b) && !(b.flood > 0.1) && near(b, f.x, f.z, HOSE)) {
      const n = g.assigned(b);
      if (n) {
        v += 5 * Math.min(2, n);
        f.hose = b.id;
      }
    } else if (b.kind === 'watertower' && up(b) && b.water > 0.08 && g.weather.now.temp > PIPES && near(b, f.x, f.z, 26)) {
      v += 4;
      b.water = Math.max(0, b.water - 0.0015);
    }
  return v * (g.weather.now.temp < -8 ? 0.4 : 1);
}

/** Rowers put out for anyone in the water. */
export function rowers(g, dt) {
  const L = (g.boats ||= []);
  for (const p of g.people)
    if (p.swept && !p.boat && !p.dead) {
      const b = g.buildings.find(
        q =>
          q.kind === 'boathouse' &&
          up(q) &&
          q.hp > 0.35 &&
          g.assigned(q) > 0 &&
          !L.some(o => o.b === q.id) &&
          near(q, p.x, p.z, ROW),
      );
      if (!b || g.weather.gust > 95) continue;
      const c = g.center(b);
      p.boat = true;
      L.push({ b: b.id, p: p.id, x: c.x, z: c.z, a: 0, out: true });
    }
  for (const o of [...L]) {
    const b = g.bmap.get(o.b),
      p = g.people.find(q => q.id === o.p),
      c = b && g.center(b),
      done = () => {
        L.splice(L.indexOf(o), 1);
        if (p) {
          p.boat = p.aboard = false;
        }
      };
    if (!b || (o.out && (!p || !p.swept))) {
      if (o.out && b) {
        o.out = false;
        o.p = 0;
        if (p) p.boat = false;
        continue;
      }
      done();
      continue;
    }
    const tx = o.out ? p.x : c.x,
      tz = o.out ? p.z : c.z,
      dx = tx - o.x,
      dz = tz - o.z,
      l = Math.hypot(dx, dz) || 1,
      m = Math.min(l, 6 * dt);
    o.x += (dx / l) * m;
    o.z += (dz / l) * m;
    o.a = Math.atan2(dx, dz);
    if (o.p && !o.out && p) {
      p.x = o.x;
      p.z = o.z;
    }
    if (l - m > (o.out ? 0.8 : 1.6)) continue;
    if (o.out) {
      o.out = false;
      p.aboard = true;
      p.swept = false;
      p.path = null;
      p.at = '';
      continue;
    }
    if (o.p && p) {
      const s = landing(g, b);
      p.x = s[0];
      p.z = s[1];
      p.goalKey = '';
      g.stats.rescued = (g.stats.rescued || 0) + 1;
      g.say(`The rowers have pulled ${p.name} out of the water`, 'good', p);
      const hand = g.people.find(q => q.job === o.b);
      if (hand && g.report && !(g.report.heroes ||= []).includes(hand.name)) {
        g.report.heroes.push(hand.name);
        remember(hand, g.t, `Pulled ${p.name} out of the flood`);
      }
    }
    done();
  }
}
function landing(g, b) {
  let best = null,
    bd = 99;
  for (let z = b.z - 2; z < b.z + b.d + 2; z++)
    for (let x = b.x - 2; x < b.x + b.w + 2; x++) {
      if (!inside(x, z)) continue;
      const i = idx(x, z);
      if (g.occ[i]) continue;
      const h = g.water.h[i];
      if (h < bd) {
        bd = h;
        best = [x + 0.5, z + 0.5];
      }
    }
  const c = g.center(b);
  return best && bd < 0.3 ? best : [c.x, c.z];
}
