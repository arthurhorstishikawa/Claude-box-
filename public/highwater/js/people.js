// Who lives here: ages, natures, trades, families and the story each one leaves.
// Works on plain person records, so the played village and the ones under stewards live by the same rules.
import { Rng } from './util.js';
import { NAMES } from './defs.js';
import { YEAR } from './weather.js';

export const PACE = 10 / YEAR; // years a person ages in a day: ten to each year of the valley
export const GROWN = 14,
  OLD = 62;
export const ageOf = (p, t) => Math.max(0, (t - p.born) * PACE);
export const grown = (p, t) => !(p.born > t - GROWN / PACE);
export const old = (p, t) => p.born < t - OLD / PACE;
export const stage = (p, t) => {
  const a = ageOf(p, t);
  return a < 3 ? 'baby' : a < GROWN ? 'child' : a < OLD ? 'adult' : 'elder';
};
export const frail = (p, t) => {
  const a = ageOf(p, t);
  return a < 5 ? 1.5 : a > 66 ? 1.6 : 1;
};

/** Natures. Each helps somewhere and hurts nowhere. */
export const TRAITS = {
  strong: { name: 'Strong', text: 'Cuts, digs and quarries a fifth faster', trades: ['wood', 'stone'] },
  green: { name: 'Green-fingered', text: 'Works fields and nets a fifth better', trades: ['food'] },
  deft: { name: 'Deft', text: 'Works loom, kiln and anvil a fifth better', trades: ['craft', 'fire'] },
  keen: { name: 'Weatherwise', text: 'Learns a fifth more from the sky', trades: ['sky'] },
  kind: { name: 'Kind', text: 'Heals a fifth better, and lifts spirits', trades: ['care'] },
  brave: { name: 'Brave', text: 'Fights a fifth harder', trades: ['guard'] },
  quick: { name: 'Quick', text: 'Walks a fifth faster', trades: [] },
  hardy: { name: 'Hardy', text: 'Weather hurts them a third less', trades: [] },
};
const TKEYS = Object.keys(TRAITS);
export const TRADE = {
  harbour: 'food',
  lighthouse: 'sky',
  telegraph: 'sky',
  dam: 'craft',
  station: 'craft',
  orchard: 'food',
  watermill: 'craft',
  school: 'sky',
  field: 'food',
  fold: 'food',
  fisher: 'food',
  glass: 'food',
  lumber: 'wood',
  sawmill: 'wood',
  quarry: 'stone',
  claypit: 'stone',
  earthpit: 'stone',
  mine: 'stone',
  kiln: 'fire',
  furnace: 'fire',
  smithy: 'fire',
  armoury: 'fire',
  weaver: 'craft',
  mill: 'craft',
  market: 'craft',
  healer: 'care',
  midwife: 'care',
  nursery: 'care',
  sky: 'sky',
  guard: 'guard',
  tower: 'guard',
  ballista: 'guard',
};
export const TRADES = {
  food: 'Growing and fishing',
  wood: 'Timber',
  stone: 'Digging and stone',
  fire: 'Fire and metal',
  craft: 'Craft and trade',
  care: 'Healing',
  sky: 'Weather lore',
  guard: 'Guarding',
};
const CARRY = ['name', 'tint', 'skin', 'face', 'hp', 'born', 'trait', 'skill', 'par', 'mate', 'log', 'drill', 'up', 'nick']; // what a person takes along to another valley
export const pack = p => Object.fromEntries(CARRY.filter(k => p[k] !== undefined).map(k => [k, p[k]]));

/** How much one person is worth at a trade: 1 for a plain beginner, up to about 1.55 for a gifted master. */
export const worth = (p, kind, t) => {
  const k = TRADE[kind];
  return (1 + 0.35 * (p.skill?.[k] || 0)) * (TRAITS[p.trait]?.trades.includes(k) ? 1.2 : 1) * (old(p, t) ? 0.8 : 1);
};
export const best = p => Object.entries(p.skill || {}).sort((a, b) => b[1] - a[1])[0];
export const skillWord = v => (v > 0.85 ? 'Master' : v > 0.55 ? 'Skilled' : v > 0.25 ? 'Able' : 'Learning');

/** Mouthfuls: the small eat less. */
export const appetite = (people, t) => {
  let n = 0;
  for (const p of people)
    if (!p.away) {
      const a = ageOf(p, t);
      n += a < 3 ? 0.25 : a < GROWN ? 0.6 : 1;
    }
  return n;
};

export const remember = (p, t, text) => {
  (p.log ||= []).push([Math.round(t * 10) / 10, text]);
  if (p.log.length > 7) p.log.splice(1, 1);
}; // the first line, how they came, is kept

const A = 'Ba Ce Di Fa Go Ha Ila Ka Lu Me No Ori Pa Re Sa Ti Ula Va Wi Ye'.split(' '),
  B = 'bin dan fer gan las lin mar nor ra reth ric sa ska tha tor va wen yn'.split(' ');
export function nameFor(people, r) {
  const used = new Set(people.map(p => p.name)),
    pool = NAMES.filter(n => !used.has(n));
  if (pool.length) return r.pick(pool);
  for (let k = 0; k < 40; k++) {
    const n = r.pick(A) + r.pick(B);
    if (!used.has(n)) return n;
  }
  for (let k = 2; ; k++) {
    const n = `${r.pick(NAMES)} ${k}`;
    if (!used.has(n)) return n;
  }
}

/** Fill in whatever a record lacks: newcomers, and people from before anyone kept count of the years. */
export function settle(p, seed, t, how) {
  const r = new Rng((seed || 1) * 131 + p.id * 977 + 5);
  if (p.born === undefined) p.born = t - (how === 'child' ? r.range(3, 13) : 17 + 26 * Math.pow(r.next(), 1.3)) / PACE;
  if (p.up === undefined) p.up = grown(p, t);
  p.trait ||= TKEYS[r.int(0, TKEYS.length - 1)];
  p.skill ||= {};
  if (!p.log)
    remember(
      p,
      t,
      how === 'first' ? 'Came with the first fires' : how === 'child' ? 'Came in with the wanderers' : 'Came in off the road',
    );
  return p;
}

/** Practice. Returns true at the moment someone becomes a master. */
export function learn(p, kind, dt) {
  const k = TRADE[kind];
  if (!k) return false;
  const s = (p.skill ||= {}),
    was = s[k] || 0;
  s[k] = Math.min(1, was + 0.34 * dt * (1.02 - was));
  return was <= 0.85 && s[k] > 0.85;
}

const kin = (a, b) =>
  (a.par && (a.par.includes(b.name) || (b.par && a.par.some(n => b.par.includes(n))))) || (b.par && b.par.includes(a.name));
export const childrenOf = (p, people) => people.filter(q => q.par?.includes(p.name));

const FERTILE = 0.13, // chance of a child in a day, for a couple with nothing in the way
  NURSE = 1.6, // the age a child reaches before the next can come
  CHEER = 0.42; // spirits below this, and nobody dares
const nurse = at => NURSE * (1 - 0.5 * (at.ease || 0)); // sooner where others help to mind the small ones
/** Pairs, births, growing up and old age. `at` says how life is; returns what happened, for the caller to carry out and tell. */
export function lives(people, dt, r, at) {
  const t = at.t,
    out = [],
    by = new Map(people.map(p => [p.name, p]));
  let room = at.room;
  if (people.length && !people.some(p => grown(p, t))) people.reduce((a, b) => (a.born < b.born ? a : b)).born = t - GROWN / PACE; // the eldest child takes up the tools
  for (const p of people) {
    if (p.away || p.trip || p.dead) continue;
    const a = ageOf(p, t);
    if (a >= GROWN && !p.up) {
      p.up = true;
      if (p.par) {
        const from = p.par
          .map(n => by.get(n))
          .filter(Boolean)
          .map(best)
          .filter(Boolean)
          .sort((x, y) => y[1] - x[1])[0];
        if (from) p.skill[from[0]] = Math.max(p.skill[from[0]] || 0, Math.min(0.45, from[1] * 0.5));
        remember(p, t, from ? `Came of age, taught ${TRADES[from[0]].toLowerCase()} at home` : 'Came of age');
        out.push({ type: 'grown', p });
      }
    }
    if (a > 58 && r.chance(0.02 * Math.exp((a - 60) * 0.11) * PACE * dt)) {
      out.push({ type: 'old', p, age: Math.floor(a) });
      continue;
    }
    if (a < 17) continue;
    const m = p.mate && by.get(p.mate);
    if (!p.mate && a < 58 && r.chance(dt * 0.22)) {
      const q = people.filter(
        o =>
          o !== p &&
          !o.mate &&
          !o.away &&
          !o.trip &&
          !o.dead &&
          ageOf(o, t) >= 17 &&
          Math.abs(ageOf(o, t) - a) < 13 &&
          !kin(p, o),
      );
      if (!q.length) continue;
      const o = r.pick(q);
      p.mate = o.name;
      o.mate = p.name;
      remember(p, t, `Shares a hearth with ${o.name}`);
      remember(o, t, `Shares a hearth with ${p.name}`);
      out.push({ type: 'pair', p, o });
    } else if (
      m &&
      m.mate === p.name &&
      p.id < m.id &&
      room > 0 &&
      at.fed &&
      at.spirit > CHEER &&
      a < 44 &&
      ageOf(m, t) < 44 &&
      Math.min(p.hp, m.hp) > 0.6 &&
      !m.away &&
      !m.trip
    ) {
      const young = people.filter(q => q.par?.includes(p.name) && !grown(q, t));
      if (young.length > 3 || young.some(q => ageOf(q, t) < nurse(at))) continue;
      if (r.chance(dt * FERTILE * (at.care || 1))) {
        room--;
        out.push({ type: 'born', p, o: m });
      }
    }
  }
  return out;
}
// ---------------------------------------------------------------- the count of births
/** This year's line in the count: births, deaths, comings and goings, and how many days people have lived in it. */
export function yearLine(stats, t) {
  const y = Math.floor(t / YEAR),
    c = (stats.census ||= []);
  let e = c.at(-1);
  if (!e || e.y !== y) {
    c.push((e = { y, born: 0, died: 0, came: 0, left: 0, pd: 0 }));
    if (c.length > 30) c.shift();
  }
  return e;
}
/** Births in a year for each hundred people, or null where too little has been counted to say. */
export const birthRate = e => (e?.pd > 60 ? (e.born * YEAR * 100) / e.pd : null);
/** Who could have children now, what stands in the way, and about how many births to expect in a year. */
export function cradle(people, at) {
  const by = new Map(people.map(p => [p.name, p])),
    kids = new Map();
  for (const q of people) if (q.par && !grown(q, at.t)) for (const n of q.par) kids.set(n, [...(kids.get(n) || []), q]);
  const c = { pairs: 0, able: 0, nursing: 0, full: 0, away: 0, unwell: 0, old: 0, single: 0 };
  for (const p of people) {
    const a = ageOf(p, at.t),
      m = p.mate && by.get(p.mate);
    if (!p.mate && a >= 17 && a < 44) c.single++;
    if (!m || m.mate !== p.name || p.id > m.id) continue;
    c.pairs++;
    const young = kids.get(p.name) || [];
    if (a >= 44 || ageOf(m, at.t) >= 44) c.old++;
    else if (young.length > 3) c.full++;
    else if (young.some(q => ageOf(q, at.t) < nurse(at))) c.nursing++;
    else if (p.away || p.trip || m.away || m.trip) c.away++;
    else if (Math.min(p.hp, m.hp) <= 0.6) c.unwell++;
    else c.able++;
  }
  const stop = [];
  if (at.room <= 0) stop.push('room');
  if (!at.fed) stop.push('food');
  if (at.spirit <= CHEER) stop.push('spirit');
  const gap = 1 / (FERTILE * (at.care || 1)) + nurse(at) / PACE, // days from one child to the next
    hope = ((c.able + c.nursing + c.away) * YEAR) / gap;
  return { ...c, stop, hope: stop.length ? 0 : Math.min(at.room, hope) };
}
/** Those left behind. */
export function mourn(people, p, t, how) {
  for (const q of people)
    if (q !== p) {
      if (q.mate === p.name) {
        q.mate = undefined;
        remember(q, t, `Lost ${p.name}${how ? `, ${how}` : ''}`);
      }
    }
}
