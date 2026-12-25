// Lands by the sea. The river runs into it a little way south, so twice a day the tide comes up the river, and a gale from
// the south-west with low pressure piles the sea up in front of it: a storm surge. Fishing boats go out past the bar.
// Rules only: the boats are drawn in fixtures.js.
import { N, coastOf, idx } from './terrain.js';
import { SYS } from './weather.js';
import { clamp, smooth } from './util.js';
import { remember, worth } from './people.js';

/** Half the sea's height at the river mouth between high and low water, in paces above the bottom of the map. */
export const MEAN = 4.7;
const TIDE = 0.5175,
  MOON = 14.77,
  OUT = 0.42; // days between high waters, between spring tides, and that a boat stays out
export const seaside = g => (g.shore ??= coastOf(g.seed));
/** The moon's part: twice a day, and more of it at new and full moon. */
export const tide = t => (0.42 + 0.15 * Math.cos((t / MOON) * 6.2832)) * Math.cos((t / TIDE) * 6.2832);
/** Whether the tides are great or small just now, 0 to 1. */
export const spring = t => 0.5 + 0.5 * Math.cos((t / MOON) * 6.2832);
/** How far this weather lifts the sea: low air pressure lets it rise, and wind from the south and west drives it ashore. */
export const push = s =>
  Math.max(-0.15, (1013 - s.pressure) * 0.011) +
  clamp(0.5 - Math.sin(s.dir) * 0.9) * Math.pow(Math.max(0, s.wind) / 100, 2) * 2.3;
/** Height over the bank at the river mouth, which is where trouble starts. */
export const BANK = 6;

/** One step of the sea. It takes a storm an hour or two to raise it, and as long again to let it go. */
export function sea(g, dd) {
  const W = g.water;
  if (!seaside(g)) {
    W.sea = undefined;
    return;
  }
  const now = g.weather.now,
    S = (g.tide ||= { surge: Math.max(0, push(now)), level: MEAN });
  S.surge += (push(now) - S.surge) * Math.min(1, dd / 0.05);
  const was = S.level;
  S.level = MEAN + tide(g.t) + S.surge;
  S.up = S.level > was;
  W.sea = S.level;
  if (S.level > BANK + 0.1 && !(g.t - (g.warned.surge ?? -9) < 0.7)) {
    g.warned.surge = g.t;
    g.stats.surges = (g.stats.surges || 0) + 1;
    g.say('The sea is coming over the banks!', 'bad', { x: g.terrain.riverX(118), z: 118 });
    g.emit('surge', { level: S.level });
  }
  if (g.report) g.report.surge = Math.max(g.report.surge || 0, S.level - BANK);
}
/** Fields the sea has reached lose heart: salt stays when the water has gone. */
export function salt(g, dt) {
  if (!seaside(g) || !((g.tide?.level ?? 0) > BANK)) return;
  for (const f of g.fields)
    if (f.wet > 0.05 && f.y < g.tide.level + 0.05) {
      f.fert = Math.max(0.4, f.fert - 2.2 * dt);
      f.salt = g.t;
      if (!(g.t - (g.warned.salt ?? -9) < 2)) {
        g.warned.salt = g.t;
        g.say('Salt water stands on the fields. The soil will be poorer for it.', 'bad', { x: f.x + 2, z: f.z + 2 });
      }
    }
}
/** The highest the sea is likely to come in the next day, by the watchers' forecast: when, and how high. */
export function ahead(g, days = 1.2) {
  if (!seaside(g)) return null;
  const F = g.weather.forecast(g.t, g.skill, days, 12);
  let best = null,
    next = null,
    last = -9,
    rising = false;
  for (let k = 0; k <= days * 48; k++) {
    const u = k / 4,
      a = F[Math.min(F.length - 1, u | 0)],
      b = F[Math.min(F.length - 1, (u | 0) + 1)],
      f = u - (u | 0),
      t = g.t + k / 48,
      m = tide(t),
      v = MEAN + m + push(a) * (1 - f) + push(b) * f;
    if (!best || v > best.v) best = { v, t };
    if (!next && rising && m < last) next = { t: t - 1 / 48 };
    rising = m > last;
    last = m;
  }
  return { ...best, high: next?.t ?? g.t, over: best.v - BANK };
}

/** Is a lamp burning over the harbour? It matters in the dark, in fog and in a storm. */
export const beacon = g => g.buildings.some(b => b.kind === 'lighthouse' && b.lit > 0.5);
const DREAD = ['gale', 'squall', 'thunder', 'hail', 'blizzard', 'twister', 'deluge', 'icestorm', 'dust', 'fog'];
/** What the skipper makes of the sky: a reason to stay in, or ''. */
export function skipper(g, b) {
  const now = g.weather.now;
  if (g.weather.gust > 46) return 'Too much wind to put out.';
  if (now.fog > 0.4) return 'Too thick a fog to put out.';
  if (now.temp < -9) return 'The boats are iced in.';
  if (now.hail > 0.3 || now.bolt > 0.1 || now.snow > 0.4) return 'They will not put out in this.';
  if ((g.tide?.surge || 0) > 0.7) return 'The bar is breaking white. Nobody could cross it.';
  if (!b.bold) {
    const w = g.weather
      .warnings(g.t, g.skill)
      .find(u => !u.on && u.eta < OUT + 0.08 && DREAD.includes(u.as) && (g.skill > 0 ? u.chance > 0.4 : u.eta < 0.12));
    if (w) return `The watchers expect ${SYS[w.as].name.toLowerCase()} before the boats could be back.`;
  }
  return '';
}

/** Harbours and lighthouses. True if this was one. */
export function coast(g, b) {
  if (b.kind === 'lighthouse') {
    const now = g.weather.now,
      need = g.isNight || g.dayFrac > 0.8 || now.fog > 0.25 || now.rain > 0.4 || now.snow > 0.3 || g.weather.gust > 55;
    b.lit = g.assigned(b) && b.hp > 0.3 && need ? 1 : 0;
    return true;
  }
  if (b.kind !== 'harbour') return false;
  if (g.fleet?.some(f => f.b === b.id)) {
    b.idle = '';
    return true;
  }
  const d = g.dayFrac,
    crew = g.people.filter(p => p.job === b.id && !p.trip && !p.away && p.hp > 0.45 && !(p.sick > 0) && !p.swept);
  b.idle = !crew.length ? '' : skipper(g, b);
  if (
    crew.length &&
    !b.idle &&
    !(b.flood > 0.1) &&
    !g.bell &&
    b.hp > 0.35 &&
    d > 0.2 &&
    d < 0.42 &&
    !(g.t - (b.sailed ?? -9) < 0.7)
  )
    sail(g, b, crew);
  return true;
}
function sail(g, b, crew) {
  b.sailed = g.t;
  b.atsea = true;
  for (const p of crew) {
    p.away = true;
    p.inside = true;
    p.sea = b.id;
    p.path = null;
    p.at = '';
  }
  (g.fleet ||= []).push({ id: g.nextId++, b: b.id, out: g.t, back: g.t + OUT, who: crew.map(p => p.id), haul: 0 });
  g.emit('sail', { b });
}
/** Boats at sea: their catch, the weather that finds them there, and coming home. */
export function fleet(g, dt) {
  for (const f of [...(g.fleet || [])]) {
    const crew = g.people.filter(p => f.who.includes(p.id) && !p.dead),
      b = g.byId(f.b),
      now = g.weather.now;
    if (!crew.length) {
      g.fleet.splice(g.fleet.indexOf(f), 1);
      if (b) b.atsea = false;
      continue;
    }
    const rough =
        Math.max(0, g.weather.gust - 50) / 34 +
        Math.max(0, now.fog - 0.3) * 0.7 +
        (now.hail > 0.8 ? 0.5 : 0) +
        now.bolt * 0.4 +
        (g.weather.twister ? 1.5 : 0),
      lamp = beacon(g),
      blind = g.dayFrac > 0.82 || g.dayFrac < 0.2 || now.fog > 0.3 || now.rain > 0.5;
    if (!f.run)
      f.haul +=
        ((crew.reduce((s, p) => s + worth(p, 'harbour', g.t), 0) * 9.5) / OUT) *
        dt *
        g.tools *
        (0.7 + 0.3 * smooth(-6, 8, now.temp)) *
        (1 - 0.5 * clamp(rough));
    if (!f.run && !f.called && g.siren && rough <= 0.12) {
      const w = g.weather
        .warnings(g.t, g.skill)
        .find(u => !u.on && u.eta < f.back - g.t + 0.03 && DREAD.includes(u.as) && u.chance > 0.5);
      if (w) {
        f.called = true;
        const n = Math.max(0.05, Math.min(g.t - f.out, f.back - g.t));
        f.back = g.t + n;
        g.stats.called = (g.stats.called || 0) + 1;
        g.say(`Radio: ${SYS[w.as].name.toLowerCase()} is coming. The boats are heading home`, 'good', b && g.center(b));
      }
    }
    if (rough > 0.12 && !f.run) {
      f.run = g.t;
      f.back = g.t + Math.max(0.1, (Math.min(g.t - f.out, OUT - (g.t - f.out)) + 0.04) * (blind && !lamp ? 1.5 : 1));
      g.say(
        lamp ? 'The boats are caught out, and running for the light' : 'The boats are caught out by the weather!',
        'bad',
        b && g.center(b),
      );
    }
    if (
      rough > 0.12 &&
      g.rng.chance((rough * dt * (g.siren ? 0.6 : 1) * (lamp ? (blind ? 0.9 : 1.1) : blind ? 5 : 2.4) * crew.length) / 2)
    ) {
      wreck(g, f, crew, b, lamp);
      continue;
    }
    if (g.t >= f.back) home(g, f, crew, b);
  }
}
/** Set people down on the quay again. */
function ashore(g, p, b) {
  p.away = false;
  p.inside = false;
  p.sea = 0;
  p.goalKey = '';
  p.path = null;
  const h = b ? { x: b.x + (p.id % b.w) + 0.5, z: b.z + b.d - 0.5 } : g.center(g.hearth);
  p.x = h.x;
  p.z = h.z;
  p.y = g.ground(p.x, p.z);
}
function wreck(g, f, crew, b, lamp) {
  const p = g.rng.pick(crew),
    row = g.buildings.some(q => q.kind === 'boathouse' && q.prog >= 1 && g.assigned(q) > 0),
    live = g.rng.chance((lamp ? 0.45 : 0.25) + (row ? 0.35 : 0));
  f.who = f.who.filter(i => i !== p.id);
  f.haul *= 0.5;
  g.stats.wrecks = (g.stats.wrecks || 0) + 1;
  ashore(g, p, b);
  g.emit('wreck', { b, p });
  if (live) {
    p.hp = Math.min(p.hp, 0.25);
    remember(p, g.t, 'Shipwrecked in a storm, and lived');
    g.say(`A boat has gone down. ${p.name} was ${row ? 'pulled out by the rowers' : 'washed up alive'}`, 'warn', p);
  } else g.hurt(p, 9, 'sea');
}
function home(g, f, crew, b) {
  g.fleet.splice(g.fleet.indexOf(f), 1);
  if (b) b.atsea = false;
  for (const p of crew) {
    ashore(g, p, b);
    if (f.run) remember(p, g.t, 'Brought a boat home through a storm');
  }
  const n = Math.round(f.haul);
  if (n) {
    g.gain('food', n);
    g.stats.seafish = (g.stats.seafish || 0) + n;
    const c = b ? g.center(b) : crew[0];
    g.emit('gain', { res: 'food', n, x: c.x, z: c.z });
  }
  if (f.run) g.say('The boats are safely home', 'good', b && g.center(b));
}
/** Call everyone in from the sea, as when the eye moves to another settlement. */
export function recall(g) {
  for (const f of g.fleet || []) for (const p of g.people) if (f.who.includes(p.id)) ashore(g, p, g.byId(f.b));
  for (const b of g.buildings) b.atsea = false;
  g.fleet = [];
}

/** A sea wall stands two paces over the ground, and the water sees it. */
export const SEAWALL = 2;
export function wallUp(g, b, up = true) {
  const T = g.terrain;
  for (let z = b.z; z < b.z + b.d; z++)
    for (let x = b.x; x < b.x + b.w; x++) {
      const i = idx(x, z),
        to = T.base[i] + (up ? SEAWALL * (0.35 + 0.65 * b.hp) : 0);
      if (Math.abs(T.bed[i] - to) > 0.02) {
        if (to > T.bed[i] && g.water.h[i] > 0) g.water.h[i] = Math.max(0, g.water.h[i] - (to - T.bed[i]));
        T.bed[i] = to;
        g.terrainDirty.add(i);
      }
    }
  g.water.touch();
  b.up = up;
}
/** Waves beat on it only when the sea or the river stands against it. */
export function seawall(g, b, dt) {
  if (!b.up) wallUp(g, b);
  let d = 0;
  for (const [x, z] of [
    [b.x - 1, b.z],
    [b.x + b.w, b.z],
    [b.x, b.z - 1],
    [b.x, b.z + b.d],
    [b.x + b.w - 1, b.z + b.d],
    [b.x + b.w - 1, b.z - 1],
  ])
    if (x >= 0 && z >= 0 && x < N && z < N) d = Math.max(d, g.water.h[idx(x, z)]);
  b.wash = d;
  if (d > 0.3 && g.weather.gust > 60) {
    const was = Math.floor(b.hp * 8);
    b.wall = Math.max(0.15, b.wall - d * (g.weather.gust - 60) * 0.004 * dt);
    g.sum(b);
    if (Math.floor(b.hp * 8) !== was) {
      wallUp(g, b);
      g.emit('changed', { b });
    }
  } else if (Math.abs(g.terrain.bed[idx(b.x, b.z)] - g.terrain.base[idx(b.x, b.z)] - SEAWALL * (0.35 + 0.65 * b.hp)) > 0.2)
    wallUp(g, b);
  return true;
}
