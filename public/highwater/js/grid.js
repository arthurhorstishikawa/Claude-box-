// Electricity. Power houses on a shaft, river turbines and coal-fired stations feed lines that join up by themselves wherever they reach each
// other; batteries carry the surplus into the dark. What it is used for is served in order of need, so in a shortage the
// lamps go out before the pumps do. Rules only: the lines are drawn in fixtures.js.
import { BUILD } from './defs.js';
import { clamp, lerp, smooth } from './util.js';

/** Coal goes as far as three times its weight in wood. Takes fuel out of store, coal first; true if there was enough. */
export const COAL = 3;
export function stoke(res, coal) {
  if (res.coal >= coal) {
    res.coal -= coal;
    return true;
  }
  if (res.wood > 20 + coal * COAL) {
    res.wood -= coal * COAL;
    return true;
  }
  return false;
}

/** How far each of these carries power to buildings, and how far apart two poles can stand and still be joined. */
export const REACH = { dynamo: 24, pylon: 24, plant: 30, hydro: 14, cell: 14 },
  SPAN = 36;
export const isNode = b => REACH[b.kind] !== undefined;
/** What each gives at its best, what each machine takes, and in which order they are served. */
export const GIVE = { dynamo: 8, hydro: 5, plant: 24 },
  TAKES = { watertower: 1.5, coldstore: 2, radio: 1 },
  ORDER = ['watertower', 'coldstore', 'radio'];
/** A lamp and a fan, for each building joined; what a battery holds in a day's worth of power, and how fast it can give it back. */
export const LAMP = 0.1,
  FAN = 0.16,
  CELL = 2.5,
  FLOW = 5,
  HOT = 29;
const up = b => b.prog >= 1,
  mid = b => [b.x + b.w / 2, b.z + b.d / 2],
  apart = (a, b) => {
    const [x, z] = mid(a),
      [u, v] = mid(b);
    return Math.hypot(x - u, z - v);
  };
export const dusk = d => d > 0.7 || d < 0.24;

/** What the river makes of a turbine: little when it runs low, all it can in a good stream, and nothing in hard frost or a great flood. */
export const riverRun = (q, temp, flooded) => (flooded ? 0 : smooth(3.4, 13, q) * smooth(66, 48, q) * smooth(-13, -5, temp));
/** Why it stands still, or nearly. */
export const riverStuck = (q, temp, flooded) => (flooded || q > 58 ? 'flood' : temp < -9 ? 'frost' : q < 5.5 ? 'low' : '');
/** Coal a power station burns in a day, with its fires banked and at full load, and how well the river cools it. */
export const COALS = [0.3, 2.6],
  cooling = (q, temp) => smooth(2.2, 5.4, q) * (1 - 0.3 * smooth(30, 40, temp));

/** A step for a source, a pole or a battery. */
export function source(g, b, dt) {
  const wet = b.flood > 0.3;
  if (b.kind === 'dynamo' || b.kind === 'pylon') {
    lineFail(g, b, dt);
    b.make = b.kind === 'dynamo' && !b.down && !(b.flood > 0.1) ? GIVE.dynamo * (b.drive || 0) : 0;
  } else if (b.kind === 'hydro') {
    const q = g.weather.discharge,
      T = g.weather.now.temp;
    b.stuck = b.race === 0 ? 'dry' : riverStuck(q, T, wet);
    b.power = lerp(b.power || 0, b.race === 0 ? 0 : riverRun(q, T, wet), Math.min(1, dt * 12));
    b.make = GIVE.hydro * b.power * smooth(0.2, 0.7, b.hp);
  } else if (b.kind === 'plant') {
    // steam takes a while to raise, so the fires follow the lines a little behind
    lineFail(g, b, dt);
    const crew = g.assigned(b),
      ask = b.down ? 0 : b.ask || 0,
      lit = crew > 0 && !(b.flood > 0.1) && stoke(g.res, (COALS[0] + (COALS[1] - COALS[0]) * ask) * dt);
    b.lack = crew > 0 && !(b.flood > 0.1) && !lit;
    b.cold = !lit;
    b.cool = cooling(g.weather.discharge, g.weather.now.temp);
    b.power = clamp(lerp(b.power || 0, lit ? Math.min(ask, b.cool) * Math.min(1, 0.6 + 0.2 * crew) : 0, Math.min(1, dt * 10)));
    b.lit = lit ? 0.3 + 0.7 * b.power : Math.max(0, (b.lit || 0) - 3 * dt);
    b.make = b.down ? 0 : GIVE.plant * b.power * smooth(0.2, 0.7, b.hp);
  } else if (b.kind === 'cell') {
    b.make = 0;
    if (wet && b.charge > 0.02) {
      b.charge = 0;
      g.say('Floodwater has drained the batteries', 'bad', g.center(b));
    }
  }
}
/** Ice and gales bring down the lines hung from power houses and poles. Free hands put them up again in fair weather. */
function lineFail(g, b, dt) {
  const gust = g.weather.gust,
    c = g.center(b),
    risk =
      (g.ice > 0.4 ? (g.ice - 0.4) * 9 : 0) +
      (gust > 82 ? (gust - 82) * 0.07 : 0) +
      (g.weather.twister && g.weather.twistAt(c.x, c.z) > 40 ? 40 : 0);
  if (!b.down && g.known.spark && risk > 0 && g.rng.chance(risk * dt)) {
    b.down = 1;
    if (!(g.t - (g.warned.lines ?? -9) < 0.1)) {
      g.warned.lines = g.t;
      g.say(`${g.ice > 0.4 ? 'Ice' : 'The wind'} has brought down power lines`, 'bad', c);
    }
    g.emit('changed', { b });
  }
  if (b.down && gust < 58 && !(g.ice > 0.4) && !g.bell && !g.isNight) {
    b.down -= dt * 1.3 * Math.min(4, g.freeFolk().length);
    if (b.down <= 0) {
      b.down = 0;
      g.say('The power lines are up again', 'good', c);
      g.emit('changed', { b });
    }
  }
}

/** Which sources, poles and batteries hang together. */
export function groups(list) {
  const L = list.filter(b => isNode(b) && up(b) && !b.down),
    left = new Set(L),
    out = [];
  for (const s of L) {
    if (!left.delete(s)) continue;
    const G = [s];
    for (let k = 0; k < G.length; k++)
      for (const o of [...left])
        if (apart(G[k], o) <= joinAt(G[k], o)) {
          left.delete(o);
          G.push(o);
        }
    out.push(G);
  }
  return out;
}
const POLE = k => k === 'dynamo' || k === 'pylon' || k === 'plant',
  FED = k => k === 'dynamo' || k === 'plant';
export const joinAt = (a, b) => (POLE(a.kind) && POLE(b.kind) ? SPAN : Math.max(REACH[a.kind], REACH[b.kind]));
const LIT = b =>
  up(b) && !isNode(b) && BUILD[b.kind].resist < 400 && !['bridge', 'hive', 'sluice'].includes(b.kind) && !BUILD[b.kind].flat;

/** Share it out for one step. */
export function share(g, dt) {
  const night = dusk(g.dayFrac),
    hot = g.known.cool && g.weather.now.temp > HOT,
    done = new Set();
  g.grids = [];
  for (const b of g.buildings)
    if (isNode(b)) b.on = false;
    else if (TAKES[b.kind]) b.volt = 0;
  let homes = 0,
    cooled = 0;
  for (const nodes of groups(g.buildings)) {
    const G = { ids: nodes.map(b => b.id), have: 0, need: 0, store: 0, room: 0, lamps: 0, lamp: 0, homes: 0, fan: 0, short: '' },
      use = new Map(),
      cells = nodes.filter(b => b.kind === 'cell');
    for (const b of nodes) {
      G.have += b.make || 0;
    }
    for (const b of g.buildings) {
      if (done.has(b.id) || !LIT(b) || !nodes.some(n => apart(n, b) < REACH[n.kind])) continue;
      done.add(b.id);
      G.lamps++;
      if (BUILD[b.kind].house) G.homes++;
      if (TAKES[b.kind] && !(b.flood > 0.1) && (b.kind !== 'watertower' || wantsPump(g, b))) use.set(b, TAKES[b.kind]);
    }
    const cells0 = cells.reduce((s, b) => s + (b.charge || 0) * CELL, 0);
    let left = G.have + (dt > 0 ? Math.min(FLOW * cells.length, cells0 / Math.max(dt, 0.004)) : 0);
    const pay = n => {
        const a = Math.min(n, left);
        left -= a;
        G.need += n;
        return n > 0 ? a / n : 1;
      },
      start = left;
    for (const k of ORDER)
      for (const [b, n] of use)
        if (b.kind === k) {
          const f = pay(n);
          b.volt = f;
          if (f < 0.6) G.short ||= BUILD[k].name.toLowerCase();
        }
    if (night) {
      G.lamp = pay(LAMP * G.lamps);
      if (G.lamp < 0.5) G.short ||= 'lamps';
    }
    if (hot) {
      G.fan = pay(FAN * G.homes);
      if (G.fan < 0.5) G.short ||= 'fans';
    }
    const used = start - left,
      spare = G.have - used; // more made than used goes into the batteries, less comes out of them
    if (cells.length) {
      const to = clamp((cells0 + spare * dt * (spare > 0 ? 0.85 : 1)) / (CELL * cells.length));
      for (const b of cells) b.charge = to;
      G.store = to;
      G.room = CELL * cells.length;
    }
    // power houses and stations are asked for what the river and the batteries do not cover
    const free = nodes.reduce((s, b) => s + (FED(b.kind) ? 0 : b.make || 0), 0) + (G.store > 0.15 ? FLOW * cells.length : 0),
      hubs = nodes.filter(b => FED(b.kind) && !b.cold);
    for (const b of nodes) if (FED(b.kind)) b.ask = 0;
    for (const b of hubs)
      b.ask = clamp(((G.need - free + 0.3) / hubs.reduce((s, b) => s + GIVE[b.kind], 0)) * 1.15) * (G.need > free ? 1 : 0);
    const live = G.have > 0.05 || G.store > 0.01;
    G.live = live;
    if (hot) {
      homes += G.homes;
      cooled += G.homes * G.fan;
    }
    for (const b of nodes) {
      b.on = night && live && (G.lamps ? G.lamp > 0.5 : true);
    }
    g.grids.push(G);
  }
  for (const b of g.buildings) if (FED(b.kind) && b.down) b.ask = 0;
  const all = hot ? g.buildings.filter(b => up(b) && BUILD[b.kind].house).length : 0;
  g.fans = all ? cooled / all : 0;
  const cut = g.grids.find(G => G.short && G.live !== undefined && (G.have > 0 || G.room));
  g.cutT = cut ? (g.cutT || 0) + dt : 0;
  if (g.cutT > 0.04 && !(g.t - (g.warned.cut ?? -9) < 1.5)) {
    g.warned.cut = g.t;
    g.stats.cuts = (g.stats.cuts || 0) + 1;
    const b = g.byId(cut.ids[0]);
    g.say(
      `Not enough electricity: the ${cut.short} ${cut.short === 'lamps' || cut.short === 'fans' ? 'are' : 'is'} off. ${why(g)}`,
      'warn',
      b && g.center(b),
    );
  }
}
/** Why there is little of it just now. */
export function why(g) {
  const L = g.buildings.filter(up),
    H = L.find(b => b.kind === 'hydro' && b.stuck),
    S = L.find(b => b.kind === 'plant');
  if (S?.down || L.some(b => b.kind === 'dynamo' && b.down)) return 'The lines are down.';
  if (S?.lack) return 'The power station has no coal.';
  if (S && S.cool < 0.6) return 'The river is too low to cool the power station.';
  return H
    ? {
        flood: 'The flood has stopped the river turbines.',
        frost: 'The river turbines are iced up.',
        low: 'The river runs too low for the turbines.',
        dry: 'A river turbine has no stream under its wheel.',
      }[H.stuck]
    : '';
}
export const gridOf = (g, b) => (g.grids || []).find(G => G.ids.includes(b.id));
export const volted = b => (b.volt || 0) > 0.6;

/** Said while choosing a place: whether power lines would reach it, and what they would reach from there. */
export function joinNote(g, kind, f) {
  if (!REACH[kind] && !TAKES[kind]) return '';
  const at = { kind, x: f.x, z: f.z, w: f.w, d: f.d },
    S = g.buildings.filter(b => isNode(b) && up(b)),
    from = S.some(b => apart(b, at) <= (REACH[kind] ? joinAt(b, at) : REACH[b.kind])),
    n = REACH[kind] ? g.buildings.filter(b => LIT(b) && apart(b, at) < REACH[kind]).length : 0;
  return `${from ? '<b>Joins the power lines.</b>' : S.length ? 'Too far from the power lines to join them.' : REACH[kind] ? 'The first of your power lines.' : 'No power lines yet.'}${REACH[kind] ? ` Reaches ${n} building${n === 1 ? '' : 's'}.` : ''}`;
}

// ---------------------------------------------------------------- what it is for
/** Pipes freeze below this. */
export const PIPES = -9;
const wantsPump = (g, b) => (b.water || 0) < 0.97 && g.weather.now.temp > PIPES;
/** Clean water in the pipes. */
export const piped = list => list.some(b => b.kind === 'watertower' && up(b) && b.water > 0.05 && !b.iced);
export const COLD = 0.35; // a store is cold enough above this
export const chilled = list => list.some(b => b.kind === 'coldstore' && up(b) && b.cool > COLD && !(b.flood > 0.1));
export const onAir = g => g.buildings.some(b => b.kind === 'radio' && up(b) && volted(b) && g.assigned(b) > 0);

/** How a tank fills and empties: pumped by a shaft or by electricity, drawn on by everyone. */
export const tank = (water, pump, mouths, temp, dt) =>
  temp < PIPES ? water : clamp((water || 0) + (pump * 2.6 - 0.006 * mouths) * dt);
/** How a cold store cools while it has power, and warms when it has not. */
export const chill = (cool, volt, temp, dt) => clamp((cool || 0) + (volt > 0.6 ? 3.5 : -Math.max(0.25, (temp - 2) / 16)) * dt);
/** Racks dry on a breezy, dry day, warm or freezing, and a shower undoes the day's work. */
export const airing = now =>
  now.rain > 0.04 || now.snow > 0.05 || now.fog > 0.4
    ? 0
    : (0.25 + 0.75 * smooth(4, 26, now.wind)) *
      (1 - 0.6 * now.cloud) *
      (now.temp < 1 ? 0.7 : smooth(0, 18, now.temp) * 0.6 + 0.4);
export const RACK = 90;
export function rack(b, now, food, snug, dt) {
  const v = airing(now);
  b.hung ||= 0;
  b.dried = Math.min(b.dried || 0, RACK);
  let got = 0;
  if (v > 0) {
    if (b.dried < RACK && food > b.dried + 15) b.hung += v * 1.5 * dt;
  } else if ((now.rain > 0.04 || now.snow > 0.05) && !snug) b.hung = Math.max(0, b.hung - 9 * dt);
  if (b.hung >= 1) {
    b.hung = 0;
    b.dried = Math.min(RACK, b.dried + 30);
    got = 1;
  }
  b.dried = Math.max(0, b.dried * (1 - 0.02 * dt));
  return got;
}

/** A step for one of these buildings. True if it was one. */
export function works(g, b, dt, eff) {
  const now = g.weather.now,
    c = g.center(b);
  if (isNode(b)) {
    source(g, b, dt);
    return true;
  }
  switch (b.kind) {
    case 'dryer':
      if (rack(b, now, g.res.food, g.bell, dt) && (g.stats.dried = (g.stats.dried || 0) + 1) === 1)
        g.say('The first batch of dried food is put by', 'good', c);
      if (b.flood > 0.3) b.hung = 0;
      return true;
    case 'watertower': {
      const ice = now.temp < PIPES,
        dry = g.weather.discharge < 4.6 && g.wells < 0.25;
      if (ice && !b.iced) {
        b.iced = true;
        g.say('The water pipes have frozen', 'warn', c);
      } else if (b.iced && now.temp > -2) {
        b.iced = false;
        g.say('The water pipes have thawed', 'good', c);
      }
      b.pump = dry ? 0 : Math.max(b.drive || 0, b.volt || 0);
      b.dry = dry;
      const was = b.water || 0;
      b.water = tank(b.water, b.pump * eff, g.pop, now.temp, dt);
      if (was < 0.9 && b.water >= 0.9 && !b.told) {
        b.told = true;
        g.say('The water tower is full. Clean water runs to every door.', 'good', c);
      }
      return true;
    }
    case 'coldstore': {
      const was = b.cool || 0;
      b.cool = b.flood > 0.1 ? 0 : chill(b.cool, b.volt, now.temp, dt);
      if (was > COLD && b.cool <= COLD) g.say('The cold store has warmed up. Food is spoiling faster.', 'bad', c);
      return true;
    }
    case 'radio':
      return true;
  }
  return false;
}

/** The same trades in a settlement under a steward, where distances are left to its people. */
export function away(d, now, W, t, dt, warmth = 0) {
  const L = d.buildings.filter(up);
  if (!L.some(isNode) && !L.some(b => TAKES[b.kind] || b.kind === 'dryer')) return;
  let have = 0,
    need = 0;
  const q = W.discharge,
    night = dusk(t % 1),
    cells = L.filter(b => b.kind === 'cell');
  for (const b of L) {
    if (b.kind === 'dynamo') have += GIVE.dynamo * (b.drive || 0);
    else if (b.kind === 'hydro') have += b.race === 0 ? 0 : GIVE.hydro * riverRun(q, now.temp, q > (b.fq ?? 999));
    else if (b.kind === 'plant') have += GIVE.plant * (b.power || 0);
    if (TAKES[b.kind]) need += TAKES[b.kind];
    if (night && LIT(b)) need += LAMP;
  }
  const c0 = cells.reduce((s, b) => s + (b.charge || 0) * CELL, 0),
    f = need ? clamp((have + Math.min(FLOW * cells.length, c0 / dt)) / need) : 0;
  if (cells.length) {
    const to = clamp((c0 + (have - need * f) * dt * 0.95) / (CELL * cells.length));
    for (const b of cells) b.charge = to;
  }
  for (const b of L)
    if (TAKES[b.kind]) {
      b.volt = f;
      if (b.kind === 'watertower') b.water = tank(b.water, Math.max(f, b.drive || 0), d.people.length, now.temp, dt);
      if (b.kind === 'coldstore') b.cool = chill(b.cool, f, now.temp, dt);
    } else if (b.kind === 'dryer') rack(b, now, d.res.food, false, dt);
}
