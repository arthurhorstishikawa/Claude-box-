// The newer trades: orchards, hives, water mills, wind pumps, ice houses, bathhouses, schools and moored homes.
// The rules stand apart from the village, so that settlements under a steward keep to the same ones.
import { KIND, idx, inside } from './terrain.js';
import { clamp, lerp, smooth } from './util.js';
import { grown } from './people.js';
import { engines, merry } from './engines.js';

const up = b => b.prog >= 1;
/** How well a river wheel turns: not in low water, hard frost or flood. */
export const wheelRun = (q, temp, flooded) => (flooded || temp < -5 ? 0 : smooth(4.2, 7, q) * smooth(46, 34, q));
export const wheelStuck = (q, temp, flooded) => (flooded || q > 40 ? 'flood' : temp < -5 ? 'frost' : q < 5 ? 'low' : '');
/** Mouths fed on a third less by every stone that turns, of wind or water. */
export const breadOf = list =>
  list.reduce((s, b) => s + (b.kind === 'mill' ? 30 : b.kind === 'watermill' ? 45 : 0) * (b.ungeared ? 0 : b.power || 0), 0);
/** How gladly bees fly. */
export const beeing = now =>
  smooth(9, 18, now.temp) * (1 - smooth(20, 45, now.wind)) * (1 - smooth(0, 0.15, now.rain + now.snow)) * (1 - 0.5 * now.cloud);
/** A fifth more from whatever flowers within 12 paces of a hive. */
export const bees = (list, b) =>
  list.some(h => h.kind === 'hive' && up(h) && !(h.flood > 0.1) && Math.hypot(h.x - b.x - 1, h.z - b.z - 1.5) < 12) ? 1.2 : 1;
/** Ice gathers in hard frost and drips away the rest of the year. */
export const freeze = (ice, temp, dt, flooded) =>
  clamp((ice || 0) + (0.42 * smooth(-0.5, -7, temp) - 0.0026 * Math.max(0, temp - 3) - (flooded ? 4 : 0)) * dt);
/** How fast food spoils in this heat; ice in store takes the edge off summer. */
export const spoil = (temp, list) =>
  list.some(b => b.kind === 'icehouse' && up(b) && b.ice > 0.02)
    ? temp > 26
      ? 0.8
      : temp < 2
        ? 0.3
        : 0.6
    : temp > 26
      ? 2
      : temp < 2
        ? 0.3
        : 1;
export const bathed = list => list.some(b => b.kind === 'bath' && up(b) && b.lit > 0.3);
/** What gathering places do for the spirit. A hot bath is worth most in the cold. */
export const cheer = (list, temp) =>
  (bathed(list) ? 0.04 + 0.05 * smooth(8, -2, temp) : 0) + (list.some(b => b.kind === 'hall' && up(b)) ? 0.07 : 0) + merry(list);
/** Lore a teacher passes on, more with children to teach, in shares of a day's work. */
export const lessons = kids => 0.35 + 0.1 * Math.min(12, kids);

/** One tree year: saplings, then blossom that fears frost, then fruit that fears wind and hail. Returns food picked. */
export function orchard(b, dt, n, e) {
  b.age = Math.min(1, (b.age || 0) + (dt / 5) * smooth(3, 12, e.temp));
  b.health ??= 1;
  b.grow ||= 0;
  const warm = smooth(6, 15, e.temp);
  if (b.age < 1) return 0;
  const flower = b.grow > 0.03 && b.grow < 0.35,
    fruit = b.grow > 0.55,
    was = b.health;
  if (b.grow < 1)
    b.grow = Math.min(1, b.grow + 0.13 * warm * (0.45 + 0.55 * Math.min(1, n)) * (e.soil < 0.08 ? 0.4 : 1) * e.bees * dt);
  if (flower && e.temp < -0.5) {
    b.health -= 1.1 * smooth(-0.5, -5, e.temp) * dt;
    b.bit = 'frost';
  }
  if (fruit && e.gust > 58) {
    b.health -= (e.gust - 58) * 0.022 * dt;
    b.bit = 'wind';
  }
  if (b.grow > 0.03 && e.hail > 0.8) {
    b.health -= (e.hail - 0.6) * 1.6 * dt;
    b.bit = 'hail';
  }
  b.health = clamp(b.health);
  if (was > 0.3 && b.health <= 0.3) b.spoilt = b.bit;
  if (b.health <= 0.02) {
    b.grow = 0;
    b.health = 1;
    return 0;
  }
  if (b.grow >= 1 && n > 0) {
    b.reap = (b.reap || 0) + dt * n * 2.4;
    if (b.reap >= 1) {
      const food = Math.round(150 * b.health * (e.craft || 1));
      b.reap = b.grow = 0;
      b.health = 1;
      b.bit = '';
      return food;
    }
  }
  return 0;
}
/** What an orchard looks like: bare, leaf, blossom or fruit, and how big the trees are. */
export const orchardLook = (b, temp) => {
  const a = Math.floor((b.age || 0) * 3);
  return (
    a +
    (b.grow > 0.03 && b.grow < 0.35 && a > 2 ? 'b' : b.grow > 0.55 && a > 2 ? (b.health > 0.5 ? 'f' : 'g') : temp < 3 ? 'n' : 'l')
  );
};

/** A step for the village being played. */
export function crafts(g, b, dt, n, k, eff, cells) {
  const now = g.weather.now,
    c = g.center(b),
    wet = b.flood > 0.1;
  switch (b.kind) {
    case 'orchard': {
      let soil = 0;
      for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) soil += g.water.soil[idx(x, z)];
      b.soil = soil / (b.w * b.d);
      const got = orchard(b, dt, n, {
        temp: now.temp,
        gust: g.weather.gust * (1 - g.shelterAt(c.x, c.z)),
        hail: g.weather.hailAt(c.x, c.z, now, cells),
        soil: b.soil,
        bees: bees(g.buildings, b),
        craft: 1 + 0.08 * (g.known.craft || 0),
      });
      if (got) {
        g.gain('food', got);
        g.emit('gain', { res: 'food', n: got, x: c.x, z: c.z });
        g.say(`${got} food picked in the orchard`, 'good', c);
      }
      if (b.spoilt) {
        g.say(
          {
            frost: 'Frost has nipped the orchard in blossom',
            wind: 'The wind has shaken down the fruit',
            hail: 'Hail has stripped the orchard',
          }[b.spoilt],
          'bad',
          c,
        );
        b.spoilt = '';
      }
      b.look = orchardLook(b, now.temp);
      return true;
    }
    case 'hive':
      b.power = wet ? 0 : beeing(now) * (g.isNight ? 0 : 1) * (0.4 + 0.6 * b.hp);
      g.gain('food', 4.5 * b.power * dt);
      return true;
    case 'wheel': {
      const q = g.weather.discharge;
      b.stuck = b.race === 0 ? 'dry' : wheelStuck(q, now.temp, wet);
      b.power = lerp(b.power || 0, (b.race === 0 ? 0 : wheelRun(q, now.temp, wet)) * (0.4 + 0.6 * b.hp), Math.min(1, dt * 20));
      return true;
    }
    case 'watermill': {
      const q = g.weather.discharge;
      b.stuck = b.race === 0 ? 'dry' : wheelStuck(q, now.temp, wet);
      b.power = lerp(b.power || 0, (b.race === 0 ? 0 : wheelRun(q, now.temp, wet)) * Math.min(1, n) * eff, Math.min(1, dt * 20));
      return true;
    }
    case 'windpump': {
      b.furl = g.weather.gust > 62;
      b.power = lerp(
        b.power || 0,
        now.temp < -3
          ? 0
          : Math.max(b.drive || 0, b.furl || b.roof < 0.3 ? 0 : smooth(5, 24, g.millWind(b))) * (0.4 + 0.6 * b.hp),
        Math.min(1, dt * 20),
      );
      b.drains = drain(g, c.x, c.z, b.power * dt);
      return true;
    }
    case 'icehouse': {
      const was = b.ice || 0,
        low = g.water.h[idx(c.x | 0, c.z | 0)] > 0.1;
      b.ice = freeze(b.ice, now.temp, dt, low);
      if (was < 0.95 && b.ice >= 0.95) g.say('The ice house is packed for the summer', 'good', c);
      if (was > 0.02 && b.ice <= 0.02) g.say(low ? 'Floodwater has melted the ice' : 'The last of the ice has melted', 'warn', c);
      return true;
    }
    case 'bath': {
      const use = (0.5 + 0.02 * g.pop) * dt,
        ok = !wet && g.res.wood > 10;
      if (ok) g.res.wood -= use;
      b.lit = clamp((b.lit || 0) + (ok ? 6 : -4) * dt);
      return true;
    }
    case 'school':
      g.lore += k * eff * lessons(g.people.filter(p => !grown(p, g.t)).length);
      return true;
    case 'raft': {
      let deep = 0;
      for (let z = b.z; z < b.z + b.d; z++)
        for (let x = b.x; x < b.x + b.w; x++) {
          const i = idx(x, z),
            h = g.water.h[i];
          if (h > 0.03) deep = Math.max(deep, g.terrain.bed[i] + h - b.y);
        }
      b.lift = lerp(b.lift || 0, Math.max(0, deep - 0.12), Math.min(1, dt * 60));
      return true;
    }
  }
  return engines(g, b, dt, eff) || b.kind === 'hall' || b.kind === 'warehouse' || b.kind === 'cob' || b.kind === 'thresher';
}

const PUMP = 14;
/** Lift standing water off the land round a pump. A river in flood pours back faster than any pump can turn. */
function drain(g, cx, cz, work) {
  const W = g.water,
    T = g.terrain,
    L = [];
  for (let z = Math.floor(cz - PUMP); z <= cz + PUMP; z++)
    for (let x = Math.floor(cx - PUMP); x <= cx + PUMP; x++) {
      if (!inside(x, z) || Math.hypot(x - cx, z - cz) > PUMP) continue;
      const i = idx(x, z);
      if (T.lip[i] < 3 || T.kind[i] === KIND.BED) continue;
      if (W.h[i] > 0.02) L.push(i);
      else if (W.soil[i] > 0.7) W.soil[i] -= 0.5 * work;
    }
  if (!L.length) return 0;
  const each = Math.min(2.2, 260 / L.length) * work;
  for (const i of L) W.h[i] = Math.max(0, W.h[i] - each);
  return L.length;
}
