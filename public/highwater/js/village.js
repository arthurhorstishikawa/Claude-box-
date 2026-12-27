// The tribe: people, buildings, crops, trade, and what the weather does to all of them.
// No rendering here, so the whole game can be run and balanced headless.
import { GREAT } from './extremes.js';
import { newBook, note } from './almanac.js';
import { halfDay } from './climate.js';
import { Rng, clamp, hash2, lerp, packBytes, smooth, unpackBytes } from './util.js';
import { CORE, N, Terrain, idx, inside, KIND, makeTree, resize } from './terrain.js';
import { Globe } from './globe.js';
import { PLOT, WIDE, off as offLand, widen } from './plots.js';
import { Water } from './water.js';
import { battle, foeNear, isPost, landed, orders, stepRaid, warClock, whither } from './war.js';
import { catchIn, plume, pool, stacks, taint } from './smoke.js';
import { BELL, BIG, Weather, YEAR, runs, severity, called } from './weather.js';
import {
  PACE,
  TRADE,
  TRADES,
  ageOf,
  appetite,
  best,
  frail,
  grown,
  learn,
  lives,
  mourn,
  nameFor,
  old,
  remember,
  settle,
  worth,
  yearLine,
} from './people.js';
import { feltAt, hasWater, noonRest, restSpot, shadeOn, swelter, toil, watered } from './heat.js';
import {
  canopy,
  carry,
  errand,
  keepAt,
  keepBest,
  kept,
  leaveStump,
  packTrees,
  replant,
  scorch,
  snap,
  sowing,
  tendTrees,
  unpackTrees,
  wanting,
} from './forest.js';
import {
  BEASTS,
  healScars,
  lieFallow,
  mendSoil,
  muck,
  reaped,
  sicken,
  slideRisk,
  slopes,
  sow,
  tend,
  TIRED,
  watchHills,
} from './land.js';
import {
  banked,
  coded,
  costOf,
  curfew,
  decree,
  effort,
  feast,
  has,
  holiday,
  mending,
  militia,
  mood as temper,
  mouthful,
  spread,
} from './laws.js';
import { COAL, darkSoon, gate, gateSpot, hoses, lateShift, litAt, rowers, setGate } from './engines.js';
import { EASE, FAIR, FIRST_COINS, fair, inherit, standAt } from './market.js';
import {
  warmOf,
  DEEP,
  LOW,
  WALLS,
  WHEELS,
  BUILD,
  faces,
  FOLK,
  GOODS,
  LORE,
  RATE,
  RECIPE,
  RES,
  TALL,
  craftCost,
  crew,
  eraName,
  eraPop,
  floorCost,
  hailproof,
  resist,
  rooms,
  shutters,
  unlearned,
  PARTS,
  retire,
} from './defs.js';
import { joins, rowOf, tieRows } from './rows.js';
import { nearest, passing } from './fronts.js';
import { choose, pull, rents } from './rents.js';
import { above, coverFor, perch, shun } from './shelter.js';
import { SPADE, crowd, delve, layer, order, plenty, ready, short } from './level.js';
import { IDLE, allot, cutEarly, ration, standing, weigh, whyEmpty } from './work.js';
import { clear, damFault, damSpan, damStone, deckAt, shape, sluiceway, stored } from './dams.js';
import { fleet, salt, sea, seaside, wallUp } from './coast.js';
import { boarding, stroll } from './trips.js';
import { FROM, trudge } from './moves.js';
import { linksOf, tieLinks } from './spans.js';
import { HEED, heeded } from './press.js';
import { read as readPost } from './gauge.js';
import { berth, railTo, reroute, fire as stokeTrain, depart, office, HASTE, HAUL } from './rails.js';
import { atWedding, care, childsPlay, cradles, kin, onCall, promise, send as sendMidwife } from './kin.js';
import { chronicle, comfort, fest, festival, nicknames, party } from './tales.js';
import { DRAW, GIVES, drive, nets, threshed } from './power.js';
import { onAir, piped, share } from './grid.js';
import { bathed, bees, breadOf, cheer, crafts, spoil, wheelRun, wheelStuck } from './crafts.js';

export const LESSONS = 10; // the first goals are the tutorial, up to the first winter
export const DAY = 80; // real seconds in a day at normal speed
/** How much faster things dry in a wind: 1 in an ordinary breeze of 16, half that in still air, twice it in a gale. */
export const drying = wind => clamp(0.5 + wind / 32, 0.5, 2.2);
const WATER_RATE = 440 / DAY; // hydraulic seconds per real second: the same water moves in a day however long the day is
const STEP = 1.05; // tallest ledge people climb
const WADE = 0.5; // deepest water people wade

const none = () => Object.fromEntries(GOODS.map(k => [k, 0]));
const DX = [1, -1, 0, 0, 1, 1, -1, -1],
  DZ = [0, 0, 1, -1, 1, -1, 1, -1];

const WORN = 6; // passes, fading over days, that turn grass into a trail
const OPEN = 0.8; // pace over dry, open ground
const WOUND = {
  flood: 'Nearly drowned in a flood',
  cold: 'Nearly froze',
  hunger: 'Went hungry',
  raid: 'Wounded by raiders',
  hail: 'Cut down by hail, but lived',
  bolt: 'Struck by lightning, and lived',
  wind: 'Hurt in a storm',
  fire: 'Burned in a fire',
  heat: 'Laid low by the heat',
  sick: 'Nearly died of fever',
  slide: 'Dug out of a landslide alive',
  sea: 'Nearly lost at sea',
};
const bornIn = g => {
  const n = g.weather.now,
    w = g.weather;
  return w.discharge > 34
    ? ' while the river flooded'
    : n.snow > 0.3 || g.snow > 0.4
      ? ' in the snow'
      : n.bolt > 0.2
        ? ' in a thunderstorm'
        : w.gust > 58
          ? ' in a gale'
          : n.temp > 32
            ? ' in a heat wave'
            : n.rain > 0.3
              ? ' in the rain'
              : '';
};
const HAULS = [
  'lumber',
  'quarry',
  'fisher',
  'weaver',
  'claypit',
  'kiln',
  'mine',
  'furnace',
  'smithy',
  'sawmill',
  'armoury',
  'field',
]; // work whose goods must be carried

export class Game {
  /** opt: how a daughter settlement begins (its clock, climate, settlers and what they carried). */
  constructor(seed, opt = {}) {
    this.seed = seed;
    this.rng = new Rng(seed * 7 + 3);
    this.listeners = [];
    this.setup();
    this.t = this.began = opt.t ?? 1.28;
    this.weather = new Weather(seed, opt.t ? { clim: opt.clim, at: opt.t } : {});
    this.book = newBook(this.t);
    this.book.flip = this.weather.flip;
    this.res = { food: 55, wood: 62, stone: 16, cloth: 10, ...none(), ...opt.res };
    this.earth = 24;
    this.lore = 0;
    this.known = { ...opt.known };
    this.era = 0;
    this.spirit = 0.7;
    this.goal = 0;
    this.guide = true; // whether this town is given goals, the first of which teach the game
    this.stats = { storms: 0, trades: 0, lost: 0, crest: 0, levee: 0, ...(opt.t ? { founded: 1 } : {}) };
    this.nextId = 1;
    this.buildings = [];
    this.people = [];
    this.fires = [];
    this.debris = [];
    this.arms = 0;
    this.raid = null;
    this.works = [];
    this.bell = false;
    this.autoBell = false;
    this.log = [];
    this.folk = FOLK.map((f, i) => ({ id: f.id, rel: 0.3, mood: 'fine', moodT: 0, offers: [], offerT: 0, met: i < 2 }));
    if (opt.folk)
      this.folk.forEach((f, i) => {
        f.rel = opt.folk[i].rel;
        f.met = opt.folk[i].met;
      });
    this.caravans = [];
    this.report = null;
    this.arriveT = this.t + 1.3;
    this.over = false;
    this.request = null;
    this.requestT = this.t + 7.7;
    const h = this.terrain.home;
    const put = (k, x, z) => {
      const b = this.place(k, x, z, 0, true);
      b.prog = 1;
      b.hp = 1;
      return b;
    };
    this.hearth = put('hearth', h.x - 1, h.z - 1);
    this.clearAround(h.x, h.z, 7);
    put('tent', h.x - 5, h.z - 2);
    put('tent', h.x + 3, h.z - 4);
    put('store', h.x - 1, h.z - 6);
    for (let i = 0; i < (opt.people?.length ?? 8); i++) {
      const p = this.addPerson(h.x + this.rng.range(-2, 2), h.z + 2 + this.rng.range(0, 2), 'first');
      if (opt.people) Object.assign(p, opt.people[i]);
      else p.born = this.t - (18 + ((i * 7) % 8) * 2.6) / PACE;
    }
    if (opt.people) for (const p of this.people) remember(p, this.t, 'Settled a new valley');
    else
      for (const [a, b] of [
        [0, 1],
        [2, 3],
      ]) {
        const p = this.people[a],
          q = this.people[b];
        p.mate = q.name;
        q.mate = p.name;
      }
    if (opt.t && this.pop > 6) put('tent', h.x + 3, h.z + 3);
    this.settleRiver();
    this.weather.update(this.t, 0.001, 0);
  }

  /** Make this the village whose land the whole game measures by. */
  measure() {
    resize(this.land ? WIDE : CORE);
  }
  setup(globe) {
    this.measure();
    const L = this.land;
    if (L && !globe) (globe = new Globe(L.clim, L.home)).fix(...L.cell, this.seed);
    this.terrain = L ? widen(this.seed, L.open, globe, L.cell) : new Terrain(this.seed);
    this.untouched = this.terrain.base.slice(); // kept so a save need not carve the valley again
    this.trees = this.terrain.trees;
    this.water = new Water(N, this.terrain.bed);
    this.water.inCells = this.terrain.inflowCells();
    this.water.leveeCells = [];
    if (L) {
      this.water.outs = this.terrain.outs;
      this.water.shut = this.terrain.shut;
      this.water.shore = PLOT + CORE - 1;
    }
    this.occ = new Int32Array(N * N); // building id per cell
    this.shaft = new Set();
    this.nets = [];
    this.shaftV = 0; // squares with a power shaft over them, and what each line joins
    this.road = new Uint8Array(N * N);
    this.roads = 0;
    this.laid = 0; // 0 open ground, 1 laid path, 2 paved, 3 a trail worn by feet
    this.tread = new Float32Array(N * N); // how often feet have passed lately
    this.treeAt = new Map();
    this.trees.forEach(t => this.treeAt.set(idx(t.x, t.z), t));
    this.real = 0;
    this.acc = { rain: 0, evap: 0, econ: 0, tree: 0 };
    this.warned = {};
    this.pathBudget = 0;
    this.terrainDirty = new Set();
    this.treesDirty = true;
    this.refreshGround();
  }

  on(fn) {
    this.listeners.push(fn);
  }
  emit(type, data = {}) {
    for (const f of this.listeners) f(type, data);
  }
  say(text, tone = 'info', at = null) {
    this.log.unshift({ t: this.t, text, tone });
    this.log.length = Math.min(this.log.length, 40);
    this.emit('say', { text, tone, at });
  }

  settleRiver() {
    const w = this.water,
      T = this.terrain;
    w.inflow = 7;
    for (let i = 0; i < N * N; i++)
      if (T.kind[i] === KIND.BED) {
        w.h[i] = Math.max(0, T.plain((i / N) | 0) - 1.12 - T.bed[i]);
        w.soil[i] = 1;
      }
    w.touch();
    w.infiltrate = false;
    w.advance(70, 900);
    w.infiltrate = true;
    w.peak.fill(0);
    w.silt.fill(0);
  }

  /** Roughness and soil storage follow what stands on the ground. */
  refreshGround(only) {
    const { rough, cap } = this.water,
      k = this.terrain.kind,
      T = this.terrain,
      leak = (this.leak ||= new Float32Array(N * N)); // how freely each spot drains: the river's own water stands under low ground
    const set = (i, plain) => {
        rough[i] = k[i] === KIND.BED ? 0.062 : k[i] === KIND.ROCK ? 0.08 : 0.12;
        cap[i] = k[i] === KIND.BED ? 0.01 : k[i] === KIND.ROCK ? 0.03 : 0.13;
        if (this.road[i] === 2) {
          rough[i] = 0.05;
          cap[i] = 0.02;
        } else if (this.road[i]) cap[i] = 0.08; // rain runs off a paved road
        if (this.occ[i]) rough[i] = Math.max(rough[i], 0.22);
        leak[i] = k[i] === KIND.BED ? 0 : clamp((T.bed[i] - plain + 1.1) / 0.9, 0.08, 1);
      },
      tree = i => {
        rough[i] = this.occ[i] ? 0.22 : 0.2;
        cap[i] = 0.3;
      };
    if (only) {
      for (const i of only) {
        set(i, T.plain((i / N) | 0));
        if (this.treeAt.get(i)?.alive) tree(i);
      }
      return;
    } // a new trail touches a few squares, not the valley
    for (let z = 0, i = 0; z < N; z++) {
      const plain = T.plain(z);
      for (let x = 0; x < N; x++, i++) set(i, plain);
    }
    for (const [i, t] of this.treeAt) if (t.alive) tree(i);
  }

  // ---------------------------------------------------------------- queries
  ground(x, z) {
    const i = idx(clamp(Math.floor(x), 0, N - 1), clamp(Math.floor(z), 0, N - 1)),
      T = this.terrain;
    return T.kind[i] === KIND.OFF ? T.base[i] : T.bed[i];
  }
  depth(x, z) {
    return this.water.h[idx(clamp(Math.floor(x), 0, N - 1), clamp(Math.floor(z), 0, N - 1))];
  }
  byId(id) {
    return this.buildings.find(b => b.id === id);
  }
  count(kind) {
    return this.buildings.filter(b => b.kind === kind && b.prog >= 1).length;
  }
  get housing() {
    let s = 0;
    for (const b of this.buildings) if (b.prog >= 1) s += rooms(b, 'house');
    return s;
  }
  get capacity() {
    let s = 90;
    for (const b of this.buildings) if (b.prog >= 1) s += rooms(b, 'cap');
    return s;
  }
  get pop() {
    return this.people.length;
  }
  get dayFrac() {
    return this.t - Math.floor(this.t);
  }
  /** How much the wells still give: they run low when drought sinks the water under the ground. */
  /** How well everyone works: lore, craft, and a smith with iron to keep the edges keen. */
  get tools() {
    return (
      (this.known.tools ? 1.25 : 1) *
      (1 + 0.08 * (this.known.craft || 0)) *
      (this.sharp > 0 ? 1.2 + 0.1 * (this.keen || 0) : 1) *
      (1 + (this.paid || 0)) *
      effort(this)
    );
  }
  /** Share of the food that sits high and dry in granaries. */
  get kept() {
    let s = 0;
    for (const b of this.buildings)
      if (b.kind === 'granary' && b.prog >= 1 && b.roof > 0.25) s += BUILD.granary.keeps * (1 + (b.lv || 0));
      else if (b.kind === 'dryer') s += b.dried || 0;
    return clamp(s / Math.max(1, this.res.food));
  }
  /** Firewood saved by thick walls, and by living close to a furnace. */
  get warmth() {
    let s = 0,
      n = 0;
    const hot = this.buildings.filter(b => b.kind === 'furnace' && b.lit > 0.3);
    for (const b of this.buildings) {
      const d = BUILD[b.kind];
      if (!d.house || b.prog < 1) continue;
      const r = rooms(b, 'house');
      n += r;
      s += r * Math.max(b.wall * warmOf(b), hot.some(f => Math.hypot(f.x - b.x, f.z - b.z) < 9) ? 0.55 : 0);
    }
    return n ? s / Math.max(n, this.pop) : 0;
  }
  /** Extra wood from the river-driven saws, shared among the woodcutters. */
  get sawing() {
    let s = 0,
      c = 0;
    for (const b of this.buildings) {
      if (b.kind === 'sawmill') s += b.power || 0;
      if (b.kind === 'lumber') c += this.assigned(b);
    }
    return Math.min(0.6, (0.6 * s * 4) / Math.max(1, c));
  }
  get wells() {
    const w = 1 - 0.8 * smooth(0.8, 1.2, this.weather.dryness),
      L = this.lakeful || 0;
    return Math.max(w, Math.min(1, L * 2));
  } // a lake keeps the ground water up
  get season() {
    return this.weather.season(this.t);
  }
  get isNight() {
    const d = this.dayFrac;
    return d > 0.9 || d < 0.17;
  }
  get skill() {
    const s = this.buildings.find(b => b.kind === 'sky' && b.prog >= 1);
    if (!s) return 0;
    return (
      1 +
      (this.workersAt(s) > 0 ? 1 : 0) +
      (this.known.river ? 1 : 0) +
      (this.buildings.some(b => b.kind === 'balloon' && this.t - (b.flown ?? -9) < 1.3) ? 1 : 0)
    );
  }
  center(b) {
    return { x: b.x + b.w / 2, z: b.z + b.d / 2 };
  }
  floor(b) {
    return b.y + (b.stilts ? 1.25 : 0.12);
  }
  /** Water above the floor of a building. */
  floodIn(b) {
    if (BUILD[b.kind].floats || b.kind === 'dam' || b.kind === 'seawall') return 0;
    let s = 0;
    for (let z = b.z; z < b.z + b.d; z++)
      for (let x = b.x; x < b.x + b.w; x++) {
        const i = idx(x, z);
        s = Math.max(s, this.terrain.bed[i] + this.water.h[i] - (this.water.h[i] > 0.03 ? 0 : 99));
      }
    return Math.max(0, s - this.floor(b));
  }
  workersAt(b) {
    let n = 0;
    for (const p of this.people) if (p.job === b.id && p.at === 'work') n++;
    return n;
  }
  assigned(b) {
    let n = 0;
    for (const p of this.people) if (p.job === b.id) n++;
    return n;
  }
  freeFolk() {
    return this.people.filter(p => !p.job && !p.trip && grown(p, this.t));
  }
  /** The crew at work, counted by what each is worth: a gifted master does half as much again as a beginner. */
  craftAt(b) {
    let n = 0;
    for (const p of this.people)
      if (p.job === b.id && p.at === 'work') n += worth(p, b.kind, this.t) * (p.glad > this.t ? 1 + EASE : 1);
    return n;
  }
  get mouths() {
    return appetite(this.people, this.t);
  }
  /** Pass a law or lift it. */
  decree(k) {
    return decree(this, k);
  }
  costOf(kind) {
    return costOf(this, kind);
  }
  afford(cost) {
    return Object.keys(cost).every(k => this.res[k] >= cost[k]);
  }
  pay(cost) {
    for (const k in cost) this.res[k] -= cost[k];
  }
  gain(k, n) {
    if (k === 'coin') {
      this.res.coin += n;
      return;
    }
    this.res[k] = Math.min(Math.max(this.capacity, this.res[k]), this.res[k] + n);
  }

  // ---------------------------------------------------------------- building
  footprint(kind, x, z, rot) {
    const d = BUILD[kind];
    if (kind === 'dam') return damSpan(this.terrain, x, z) || { x: Math.round(x) - 5, z: Math.round(z), w: 11, d: 2, bad: true };
    if (kind === 'bridge') {
      const span = this.bridgeSpan(x, z);
      return span || { x, z, w: 6, d: 2, bad: true };
    }
    const w = rot % 2 ? d.d : d.w,
      dd = rot % 2 ? d.w : d.d;
    return { x: Math.round(x - w / 2), z: Math.round(z - dd / 2), w, d: dd };
  }

  bridgeSpan(x, z) {
    z = clamp(Math.round(z), 2, N - 4);
    const T = this.terrain,
      F = T.plain(z),
      c = Math.round(T.riverX(z));
    if (Math.abs(x - c) > 11) return null;
    let a = c,
      b = c;
    const low = q => T.base[idx(q, z)] < F - 0.35 || T.base[idx(q, z + 1)] < F - 0.35;
    while (a > 1 && (low(a) || c - a < 2)) a--;
    while (b < N - 2 && (low(b) || b - c < 2)) b++;
    return { x: a - 1, z, w: b - a + 3, d: 2 };
  }

  /** Why nothing can stand at the edge of the land. */
  edge() {
    return this.land?.open.length >= 20 ? 'Too close to the edge' : 'Too close to the edge. Unlock more land in Ground';
  }
  canPlace(kind, x, z, rot = 0) {
    const def = BUILD[kind],
      f = this.footprint(kind, x, z, rot),
      T = this.terrain;
    const r = { ok: false, ...f, why: '' };
    const l = unlearned(this.known, kind);
    if (l) {
      r.why = `Learn ${LORE[l].name} in Lore first`;
      return r;
    }
    if (def.coast && !seaside(this)) {
      r.why = 'Only a village by the sea can use one';
      return r;
    }
    if (kind === 'dam') return this.canDam(f, r);
    if (f.bad) {
      r.why = 'Place it on the river';
      return r;
    }
    if (def.near === 'ditch') {
      const i = idx(clamp(f.x, 0, N - 1), clamp(f.z, 0, N - 1));
      r.why = offLand(T, f.x, f.z, 2)
        ? this.edge()
        : this.occ[i]
          ? 'Something stands here'
          : T.kind[i] === KIND.BED
            ? 'That is the river bed'
            : T.bed[i] > T.base[i] - 0.45
              ? 'Set it in a ditch. Dig one in Ground first'
              : '';
      r.ok = !r.why;
      r.y = T.bed[i];
      return r;
    }
    if (
      offLand(T, f.x, f.z, 2) ||
      offLand(T, f.x + f.w - 1, f.z + f.d - 1, 2) ||
      offLand(T, f.x + f.w - 1, f.z, 2) ||
      offLand(T, f.x, f.z + f.d - 1, 2)
    ) {
      r.why = this.edge();
      return r;
    }
    if (T.mark && Math.hypot(f.x + f.w / 2 - T.mark.x, f.z + f.d / 2 - T.mark.z) < 9 + Math.max(f.w, f.d) / 2) {
      r.why = 'Too close to the landmark';
      return r;
    }
    const rails = new Set(
      kind === 'bridge'
        ? []
        : this.buildings.filter(b => b.kind === 'station' && this.occ[idx(b.x, b.z)] === b.id).flatMap(berth),
    );
    if (kind !== 'bridge')
      for (const l of this.lines || []) if (l.kind === 'rail' && kind !== 'station') for (const i of l.cells) rails.add(i);
    if (kind === 'station' && berth({ ...f, rot }).some(i => this.occ[i])) {
      r.why = 'The rails need room in front of the platform';
      return r;
    }
    let lo = 99,
      hi = -99,
      wet = 0,
      bed = 0;
    for (let b = f.z; b < f.z + f.d; b++)
      for (let a = f.x; a < f.x + f.w; a++) {
        const i = idx(a, b);
        if (this.occ[i]) {
          r.why = 'Something stands here';
          return r;
        }
        if (this.under?.has(i) && kind !== 'bridge') {
          r.why = 'A bridge room hangs over this';
          return r;
        }
        if (rails.has(i)) {
          r.why = 'The railway runs here';
          return r;
        }
        if (this.shaft.has(i) && kind !== 'bridge') {
          r.why = 'A power shaft is in the way';
          return r;
        }
        if (this.water.levee[i] > 0 && kind !== 'bridge') {
          r.why = 'A levee is in the way';
          return r;
        }
        lo = Math.min(lo, T.bed[i]);
        hi = Math.max(hi, T.bed[i]);
        if (this.water.h[i] > 0.12) wet++;
        if (T.kind[i] === KIND.BED) bed++;
      }
    if (kind !== 'bridge') {
      if (bed) {
        r.why = 'That is the river bed';
        return r;
      }
      if (wet) {
        r.why = 'Under water';
        return r;
      }
      if (hi - lo > (def.flat ? 0.6 : 1.1)) {
        r.why = 'Ground is too steep';
        return r;
      }
    }
    if (def.near === 'water') {
      const dry = WHEELS.includes(kind) ? !this.race(f, this.riverSide(f, 0)) : !this.nearKind(f, KIND.BED, def.reach || 5);
      if (dry && !(kind === 'sawmill' && this.known.gears)) {
        r.why = WHEELS.includes(kind)
          ? kind === 'wheel'
            ? 'Place it at the edge of the river, where the bank is low, so the wheel reaches the water'
            : 'Place it right at the bank, so its wheel hangs in the stream'
          : 'Needs the river close by';
        return r;
      }
    }
    if (def.near === 'low' && T.bed[idx(f.x, f.z)] - T.plain(f.z) > 1.3) {
      r.why = kind === 'seawall' ? 'The sea never comes up this high' : 'Clay lies in the low ground by the river';
      return r;
    }
    if (def.near === 'soil') {
      let n = 0;
      for (let z = f.z; z < f.z + f.d; z++) for (let x = f.x; x < f.x + f.w; x++) if (T.kind[idx(x, z)] === KIND.ROCK) n++;
      if (n > 2) {
        r.why = 'Bare rock here. Diggers need soil';
        return r;
      }
    }
    if (def.near === 'rock' && !this.nearKind(f, KIND.ROCK, 3)) {
      r.why = 'Needs bare rock beside it';
      return r;
    }
    r.ok = true;
    r.y = hi;
    return r;
  }
  /** A dam wants the whole width of the valley, and room for its lake. */
  canDam(f, r) {
    const T = this.terrain;
    r.why = f.bad ? 'Place it on the river' : damFault(f);
    if (r.why) return r;
    if (f.z - (T.top || 0) < 22) {
      r.why = 'Too near the head of the valley. There is no room for a lake';
      return r;
    }
    for (let z = f.z - 1; z < f.z + 4; z++)
      for (let x = f.x; x < f.x + f.w; x++) {
        const i = idx(x, z),
          b = this.occ[i] && this.byId(this.occ[i]);
        if (T.kind[i] === KIND.OFF) {
          r.why = this.edge();
          return r;
        }
        if (b && ((z >= f.z && z < f.z + 2) || b.kind === 'dam')) {
          r.why = `${BUILD[b.kind].name} is in the way`;
          return r;
        }
        if (this.water.levee[i] > 0 && z >= f.z && z < f.z + 2) {
          r.why = 'A levee is in the way';
          return r;
        }
        if (this.shaft.has(i) && z >= f.z && z < f.z + 2) {
          r.why = 'A power shaft is in the way';
          return r;
        }
      }
    const more = damStone(f.w),
      need = (this.costOf('dam').stone || 0) + more;
    r.more = more;
    if (this.res.stone < need) {
      r.why = `The valley is ${f.w} paces wide here, so it takes ${need} stone`;
      return r;
    }
    r.ok = true;
    r.y = f.crest;
    void T;
    return r;
  }
  nearKind(f, k, r) {
    for (let z = f.z - r; z < f.z + f.d + r; z++)
      for (let x = f.x - r; x < f.x + f.w + r; x++) if (inside(x, z) && this.terrain.kind[idx(x, z)] === k) return true;
    return false;
  }

  /** How exposed a spot is to the river: height above the bank line, and the modelled risk. */
  floodRisk(f) {
    if (!this.risk) return null;
    let r = 0;
    for (let z = f.z; z < f.z + f.d; z++)
      for (let x = f.x; x < f.x + f.w; x++) if (inside(x, z)) r = Math.max(r, this.risk[idx(x, z)]);
    return r;
  }

  /** Who a house set down here would be joined to. */
  rowAt(kind, f, rot) {
    if (!joins(kind) || !f.ok) return null;
    let y = -99;
    for (let b = f.z; b < f.z + f.d; b++) for (let a = f.x; a < f.x + f.w; a++) y = Math.max(y, this.terrain.base[idx(a, b)]);
    return rowOf({ kind, rot, x: f.x, z: f.z, w: f.w, d: f.d, y }, this.occ, id => (id ? this.byId(id) : null), N);
  }
  place(kind, x, z, rot = 0, free = false) {
    const def = BUILD[kind];
    const f = free
      ? kind === 'dam'
        ? damSpan(this.terrain, x, z)
        : { x, z, w: def.w, d: def.d }
      : this.canPlace(kind, x, z, rot);
    if (!free && !f.ok) return null;
    if (!free) {
      const c = this.costOf(kind);
      if (!this.afford(c)) return null;
      this.pay(c);
      if (f.more) this.res.stone -= f.more;
    }
    let y = -99;
    for (let b = f.z; b < f.z + f.d; b++) for (let a = f.x; a < f.x + f.w; a++) y = Math.max(y, this.terrain.base[idx(a, b)]);
    const T = this.terrain;
    const b = {
      id: this.nextId++,
      kind,
      x: f.x,
      z: f.z,
      w: f.w,
      d: f.d,
      rot,
      y,
      prog: 0,
      hp: 1,
      roof: 1,
      wall: 1,
      base: 1,
      stilts: !!def.raised,
      brace: false,
      want: def.slots || 0,
      fire: 0,
    };
    if (!free && coded(this, kind)) b.code = true;
    if (WHEELS.includes(kind)) this.hang(b);
    this.shaftV++;
    if (kind === 'sluice') {
      Object.assign(b, gateSpot(T, f.x, f.z));
      y = b.y = b.low;
      const lie = (p, q) => Math.min(T.bed[idx(f.x + p, f.z + q)], T.bed[idx(f.x - p, f.z - q)]);
      if (lie(1, 0) < lie(0, 1) - 0.3) b.rot = 1;
      else if (lie(0, 1) < lie(1, 0) - 0.3) b.rot = 0;
    } // the leaf stands across the ditch
    if (kind === 'field') Object.assign(b, { grow: 0, health: 1, mats: false, fert: 0 });
    if (kind === 'bridge') {
      b.y = Math.max(T.base[idx(f.x, f.z)], T.base[idx(f.x + f.w - 1, f.z)], T.plain(f.z)) + 0.25;
    }
    if (kind === 'dam') {
      Object.assign(b, { crest: f.crest, g0: f.g0, g1: f.g1, land: f.land, mode: '', rot: 0, y: f.crest + 0.05 });
    }
    for (let q = f.z; q < f.z + f.d; q++)
      for (let a = f.x; a < f.x + f.w; a++) {
        const i = idx(a, q);
        this.occ[i] = b.id;
        this.road[i] = 0;
        this.tread[i] = 0;
        const t = this.treeAt.get(i);
        if (t) {
          t.alive = false;
          this.treeAt.delete(i);
          this.res && (this.res.wood += 1);
          this.treesDirty = true;
        }
        if (kind === 'field') b.fert += T.fert[i] / (f.w * f.d);
        else if (kind !== 'bridge' && kind !== 'dam' && kind !== 'sluice' && T.bed[i] !== y) {
          T.base[i] = T.bed[i] = y;
          this.terrainDirty.add(i);
        }
      }
    if (kind === 'field')
      for (let q = f.z; q < f.z + f.d; q++)
        for (let a = f.x; a < f.x + f.w; a++) {
          const i = idx(a, q);
          if (T.bed[i] !== y) {
            T.base[i] = T.bed[i] = y;
            this.terrainDirty.add(i);
          }
        }
    this.buildings.push(b);
    this.refreshGround();
    this.emit('built', { b, start: true });
    return b;
  }

  /** Work a floodgate at once, by hand or by its float. */
  workGate(b) {
    gate(this, b);
  }
  /** Turn a standing building a quarter round, or right about if a long one has no room for that. Returns why not, or ''. */
  /** How far out from the middle of a mill its wheel hangs to be in the stream on the side it faces, or 0 if the stream is not there. */
  race(f, rot) {
    const [dx, dz] = [
        [1, 0],
        [0, -1],
        [-1, 0],
        [0, 1],
      ][rot],
      cx = f.x + (f.w >> 1),
      cz = f.z + (f.d >> 1),
      T = this.terrain,
      at = (k, e) => (inside(cx + dx * k + dz * e, cz + dz * k + dx * e) ? idx(cx + dx * k + dz * e, cz + dz * k + dx * e) : -1);
    const near = (f.w >> 1) + 1;
    let k = near;
    while (k < near + 2 && !(at(k, 0) >= 0 && T.kind[at(k, 0)] === KIND.BED)) k++;
    if (k > near + 1) return 0; // the mill stands at the bank, or one pace back
    const high = n =>
        Math.max(
          ...[-1, 0, 1].map(e => {
            const i = at(n, e);
            return i < 0 ? 99 : T.bed[i];
          }),
        ),
      L = [k, k + 1, k + 2].map(n => (this.runs(at(n, 0)) ? high(n) : 99)),
      best = Math.min(...L);
    if (f.w === 1 && T.base[idx(f.x, f.z)] - best > 2) return 0; // a bare wheel on a high bank would hang clear of the water
    return best > 90 ? 0 : k + L.findIndex(v => v <= best + (f.w === 1 ? 0.05 : 0.3));
  }
  /** Whether a square lies in the running river, not on a shelf beside it that is wet only in high water. */
  runs(i) {
    const T = this.terrain,
      x = i % N;
    if (i < 0 || T.kind[i] !== KIND.BED) return false;
    let low = 99;
    for (let a = Math.max(0, x - 14); a < Math.min(N, x + 15); a++) {
      const j = i - x + a;
      if (T.kind[j] === KIND.BED) low = Math.min(low, T.base[j]);
    }
    return T.base[i] - low < 0.62;
  }
  /** Hang the wheel where it dips into the river as it usually runs. */
  hang(b) {
    b.race = this.race(b, b.rot);
    if (!b.race) return;
    const [dx, dz] = [
        [1, 0],
        [0, -1],
        [-1, 0],
        [0, 1],
      ][b.rot],
      i = idx(b.x + (b.w >> 1) + dx * b.race, b.z + (b.d >> 1) + dz * b.race);
    b.big = clamp(b.y - this.terrain.bed[i] - 0.8 + 0.32 + 0.3, 1, 1.9);
  }
  riverSide(f, rot) {
    let best = rot,
      bd = 99;
    for (let r = 0; r < 4; r++) {
      const k = this.race(f, r);
      if (k && k < bd) {
        bd = k;
        best = r;
      }
    }
    return best;
  }
  turn(b) {
    if (b.w !== b.d && linksOf(this, b).length) return 'A bridge room holds it in place';
    if (b.w !== b.d) {
      const w = b.d,
        d = b.w,
        x = b.x + Math.trunc((b.w - b.d) / 2),
        z = b.z + Math.trunc((b.d - b.w) / 2),
        set = v => {
          for (let j = b.z; j < b.z + b.d; j++) for (let i = b.x; i < b.x + b.w; i++) this.occ[idx(i, j)] = v;
        };
      set(0);
      const f = this.canPlace(b.kind, x + w / 2, z + d / 2, (b.rot + 1) % 4),
        T = this.terrain;
      if (f.ok) {
        Object.assign(b, { x: f.x, z: f.z, w, d });
      }
      set(b.id);
      if (!f.ok) {
        if (!faces(b.kind)) return f.why;
        b.rot = (b.rot + 2) % 4;
        if (b.kind === 'station') reroute(this);
        this.emit('changed', { b });
        return '';
      }
      for (let j = b.z; j < b.z + b.d; j++)
        for (let i = b.x; i < b.x + b.w; i++) {
          const k = idx(i, j),
            t = this.treeAt.get(k);
          this.road[k] = 0;
          this.tread[k] = 0;
          if (t) {
            t.alive = false;
            this.treeAt.delete(k);
            this.treesDirty = true;
          }
          if (T.bed[k] !== b.y && b.kind !== 'bridge') {
            T.base[k] = T.bed[k] = b.y;
            this.terrainDirty.add(k);
          }
        }
      this.countRoads();
      this.refreshGround();
      for (const p of this.people) p.path = null;
    }
    b.rot = (b.rot + 1) % 4;
    if (WHEELS.includes(b.kind)) this.hang(b);
    this.shaftV++;
    this.bmap = new Map(this.buildings.map(q => [q.id, q]));
    if (b.kind === 'station') reroute(this);
    tieRows(this, N);
    this.emit('changed', { b });
    return '';
  }

  clearAround(x, z, r) {
    for (const t of this.trees)
      if (Math.hypot(t.x - x, t.z - z) < r) {
        t.alive = false;
        this.treeAt.delete(idx(t.x, t.z));
      }
  }

  remove(b, how = 'taken down') {
    if (b.kind === 'sluice') setGate(this, b, false);
    if (b.kind === 'dam') clear(this, b);
    if (b.kind === 'seawall') wallUp(this, b, false);
    this.buildings.splice(this.buildings.indexOf(b), 1);
    this.shaftV++;
    for (let z = b.z; z < b.z + b.d; z++)
      for (let x = b.x; x < b.x + b.w; x++) if (this.occ[idx(x, z)] === b.id) this.occ[idx(x, z)] = 0;
    for (const p of this.people) {
      if (p.job === b.id) {
        p.job = 0;
        p.at = '';
        p.path = null;
      }
      if (p.home === b.id) p.home = 0;
    }
    if (how === 'taken down') {
      const c = BUILD[b.kind].cost;
      for (const k in c) this.gain(k, Math.floor(c[k] * (b.prog < 1 ? 1 : 0.5 * b.hp)));
      if (b.mats) this.gain('cloth', 4);
    }
    this.refreshGround();
    this.emit('removed', { b, how });
  }

  upgrade(b, what) {
    if (what === 'stilts' && !b.stilts && this.res.wood >= 14) {
      this.res.wood -= 14;
      b.stilts = true;
    } else if (what === 'brace' && !b.brace && this.res.wood >= 8 && this.res.stone >= 2) {
      this.res.wood -= 8;
      this.res.stone -= 2;
      b.brace = true;
    } else if (what === 'strap' && !b.strap && this.res.iron >= 5 && this.count('smithy')) {
      this.res.iron -= 5;
      b.strap = true;
    } else if (what === 'foot' && !b.foot && this.res.stone >= 12) {
      this.res.stone -= 12;
      b.foot = true;
    } else if (what === 'mats' && !b.mats && this.res.cloth >= 4) {
      this.res.cloth -= 4;
      b.mats = true;
    } else if (what === 'unmat' && b.mats) {
      b.mats = false;
      this.gain('cloth', 4);
    } // rolled up again, none the worse
    else if (what === 'apron' && b.kind === 'dam' && !b.apron && this.res.stone >= 40) {
      this.res.stone -= 40;
      b.apron = true;
    } else if (what === 'replant' && b.kind === 'lumber') {
      b.replant = b.replant === false;
      if (!b.replant) this.works = this.works.filter(w => w.by !== b.id);
    } else if (what === 'floor' && this.canRise(b)) {
      const c = floorCost(b);
      if (!this.afford(c)) return false;
      for (const k in c) this.res[k] -= c[k];
      b.lv = (b.lv || 0) + 1;
      if (BUILD[b.kind].slots) b.want++;
      this.stats.floors = (this.stats.floors || 0) + 1;
      this.assignJobs();
    } else return false;
    this.emit('changed', { b });
    return true;
  }

  /** Fields lying under hail mats. */
  get matted() {
    return this.buildings.filter(b => b.kind === 'field' && b.mats);
  }
  /** Fields that could still be covered, the ripest first. */
  get bare() {
    return this.known.mats
      ? this.buildings.filter(b => b.kind === 'field' && b.prog >= 1 && !b.mats).sort((a, b) => (b.grow || 0) - (a.grow || 0))
      : [];
  }
  /** Cover every field, or as many as there is cloth for. */
  matAll() {
    let n = 0;
    for (const b of this.bare) if (this.upgrade(b, 'mats')) n++;
    return n;
  }
  unmatAll() {
    const L = this.matted;
    for (const b of L) this.upgrade(b, 'unmat');
    return L.length;
  }
  /** Every roof that can still be roped, and what doing them all costs. */
  unroped() {
    return this.known.brace
      ? this.buildings.filter(
          b =>
            b.prog >= 1 &&
            !b.brace &&
            b.kind !== 'hearth' &&
            b.kind !== 'bridge' &&
            b.kind !== 'link' &&
            b.kind !== 'market' &&
            ![
              'dome',
              'pylon',
              'wheel',
              'hydro',
              'plant',
              'cell',
              'radio',
              'watertower',
              'engine',
              'dynamo',
              'balloon',
              'boathouse',
              'harbour',
              'lighthouse',
              'station',
              'telegraph',
              'gauge',
            ].includes(b.kind) &&
            ![...LOW, ...WALLS, ...DEEP].includes(b.kind) &&
            !['rod', 'glass', 'hive', 'windpump', 'ballista', 'tower'].includes(b.kind),
        )
      : [];
  }
  ropeAll() {
    let n = 0;
    for (const b of this.unroped()) if (this.upgrade(b, 'brace')) n++;
    return n;
  }
  /** What needs a decision, worst first. Each says where to look. */
  needs() {
    const out = [],
      add = (text, bad, b, act) => out.push({ text, bad, b, act }),
      W = this.weather,
      name = b => BUILD[b.kind].name.toLowerCase(),
      left = this.foodDays;
    if (this.starving) add('Folk are starving', true, null, 'food');
    else if (left < 4) add(`Food for only ${Math.max(1, Math.floor(left))} days`, true, null, 'food');
    else {
      const w = this.winterFood;
      if (w > this.res.food)
        add(
          `Winter needs ${w} food in store${this.capacity < w ? `, and there is room for ${this.capacity}` : ''}`,
          this.season === 3,
          null,
          'food',
        );
    }
    if (this.cold || (W.now.temp < 7 && this.res.wood < this.pop * 0.6)) add('Firewood is running out', true, null, 'wood');
    const out0 = this.people.filter(p => !p.home).length;
    if (out0) add(`${out0} without a home`, out0 > 3, null, 'homes');
    for (const b of this.buildings) {
      if (b.prog < 1 || b.kind === 'field') continue;
      if (b.hp < 0.6) add(`${BUILD[b.kind].name} is badly damaged`, b.hp < 0.35, b);
      else if (b.lack && this.assigned(b)) add(`${BUILD[b.kind].name} waits for ${b.lack}`, false, b);
      else if (b.kind === 'lumber' && b.idle) add('Woodcutters have no trees left', false, b);
    }
    if (this.sickly)
      add(
        `${this.sickly} sick with fever`,
        this.sickly > this.pop * 0.12,
        this.buildings.find(b => b.kind === 'healer' && b.prog >= 1) || null,
        'health',
      );
    for (const b of this.buildings)
      if (b.kind === 'dam' && b.prog >= 1) {
        if (b.gap) add('The dam has burst. Rebuild it', false, b);
        else if (!this.assigned(b)) add('Nobody minds the dam gates', b.lake > 0.8, b);
        else if (b.over > 0) add('The lake is running over the dam', true, b);
        else if (b.mode === 'shut' && b.lake > 0.85) add('The lake is nearly full and the gates are shut', true, b);
        else if (b.mode !== 'open' && b.lake > 0.6 && W.warnings(this.t, this.skill).some(u => u.as === 'deluge' && u.eta < 0.9))
          add('Great rain is coming. Open the dam gates now to make room', true, b);
      } else if (b.kind === 'harbour' && b.idle && this.assigned(b)) add(b.idle, false, b);
    for (const l of this.lines || [])
      if (l.why && l.why !== 'being built')
        add(
          l.kind === 'rail' ? `The railway to ${l.name} is blocked: ${l.why}` : `The wire to ${l.name} is down`,
          false,
          null,
          'lines',
        );
    for (const b of this.buildings)
      if (b.kind === 'fold' && b.dry > 0.5 && b.herd) add(`The ${BEASTS[b.beast].many} have no water`, true, b);
    if (W.now.temp > 32 && !hasWater(this)) add('No well or cistern has water in this heat', true, null, 'water');
    const dryer = this.browned || 0,
      want = this.wanting;
    if (want && (this.noWater || -9) > this.t - 0.3) add('No water within reach of the saved trees', true, null, 'grove');
    else if (want > 3 && !this.freeFolk().length) add('Nobody is free to water the saved trees', true, null, 'grove');
    else if (dryer > 25 && !this.grove.length) add(`${dryer} trees are drying out. Save some`, false, null, 'grove');
    const tired = this.tiredFields();
    if (tired.length)
      add(tired.length > 1 ? `${tired.length} fields are worn out. Rest some` : 'A field is worn out. Rest it', false, tired[0]);
    for (const b of this.buildings)
      if (b.kind === 'fold' && b.how === 'hunger' && b.herd) add(`The ${BEASTS[b.beast].many} are starving`, true, b);
    if (this.soak > 0.42) {
      const b = this.buildings
        .filter(q => q.prog >= 1 && q.kind !== 'bridge' && q.kind !== 'field')
        .map(q => [slideRisk(this, q), q])
        .sort((a, c) => c[0] - a[0])[0];
      if (b && b[0] > 0.45) add(`The wet hill above the ${name(b[1])} may slip`, true, b[1]);
    }
    if (this.works.some(w => w.mode === 'level') && this.works.every(w => !ready(this, w)))
      add(`Levelling waits for ${this.earthShort} more earth. Dig a ditch, or level higher ground`);
    const S = this.standing(),
      empty = this.buildings.filter(
        b => b.prog >= 1 && BUILD[b.kind].slots && b.want > 0 && !this.assigned(b) && weigh(b, 0, S) >= IDLE,
      );
    if (empty.length)
      add(
        empty.length > 1 ? `Too few hands: ${empty.length} workplaces stand empty` : `Nobody works the ${name(empty[0])}`,
        false,
        empty[0],
      );
    const ropes = this.unroped().length;
    if (
      ropes &&
      this.res.wood >= 8 &&
      this.res.stone >= 2 &&
      (this.season === 1 || W.warnings(this.t, this.skill).some(u => ['gale', 'squall', 'blizzard'].includes(u.as)))
    )
      add(`${ropes} roofs are not roped`, false, null, 'ropes');
    if (this.movers?.phase === 'wait')
      add(`${this.movers.who.length} newcomers wait to hear if they may stay`, false, null, 'movers');
    const open = this.bare.length;
    if (
      open &&
      this.res.cloth >= 4 &&
      W.warnings(this.t, this.skill).some(u => ['hail', 'dust'].includes(u.as) && u.eta < 1.2 && u.chance > 0.35)
    )
      add(open > 1 ? `${open} fields have no hail mats` : 'A field has no hail mats', false, null, 'mats');
    const full = RES.filter(k => this.res[k] >= this.capacity - 1);
    if (full.length) add(`Stores are full of ${full.join(' and ')}`, false, null, 'store');
    return out.sort((a, b) => (b.bad ? 1 : 0) - (a.bad ? 1 : 0));
  }
  get foodDays() {
    const bread = breadOf(this.buildings);
    return this.res.food / Math.max(0.1, (this.mouths - Math.min(this.mouths, bread) / 3) * 0.78);
  }
  /** Goods are carried to the nearest store. Roads shorten the carry, so the same crew gets more done; open ground is the plain rate. */
  haul(b) {
    if (b.haul && this.t < b.haul.till) return b.haul.ease;
    if (!this.roads || this._hauled === this.real) return b.haul?.ease && this.roads ? b.haul.ease : 1; // one search a step at most
    this._hauled = this.real;
    const c = this.center(b);
    let to = this.hearth,
      bd = 1e9;
    for (const q of this.buildings)
      if ((q === this.hearth || q.kind === 'granary' || q.kind === 'pile' || q.kind === 'market') && q.prog >= 1) {
        const e = this.center(q),
          d = Math.hypot(e.x - c.x, e.z - c.z);
        if (d < bd) {
          bd = d;
          to = q;
        }
      }
    const e = this.center(to),
      path = this.findPath(c.x, c.z, e.x, e.z, to.id, 1500);
    let len = 0,
      time = 0,
      x0 = c.x,
      z0 = c.z;
    for (const i of path || []) {
      const x = (i % N) + 0.5,
        z = ((i / N) | 0) + 0.5,
        d = Math.hypot(x - x0, z - z0);
      len += d;
      time += d / (this.occ[i] ? 1 : this.pace(i) / OPEN);
      x0 = x;
      z0 = z;
    }
    b.haul = { till: this.t + 0.6 + (b.id % 7) * 0.05, ease: path ? (18 + bd) / (18 + Math.min(bd, time)) : 1, len, to: to.kind };
    return b.haul.ease;
  }
  /** The walk from bed to work for a crew: paces, and how much of the time a road saves. Null if nobody walks it. */
  commute(b) {
    let len = 0,
      time = 0,
      n = 0;
    const c = this.center(b);
    for (const p of this.people)
      if (p.job === b.id && n < 4) {
        const home = p.home && this.byId(p.home),
          h = this.center(home || this.hearth),
          path = this.findPath(h.x, h.z, c.x, c.z, b.id);
        if (!path) continue;
        let x0 = h.x,
          z0 = h.z;
        n++;
        for (const i of path) {
          const x = (i % N) + 0.5,
            z = ((i / N) | 0) + 0.5,
            d = Math.hypot(x - x0, z - z0);
          len += d;
          time += d / (this.occ[i] ? 1 : this.pace(i) / OPEN);
          x0 = x;
          z0 = z;
        }
      }
    return n ? { paces: len / n, saved: len ? 1 - time / len : 0 } : null;
  }
  canRise(b) {
    return this.era >= 1 && b.prog >= 1 && b.hp > 0.6 && TALL.includes(b.kind);
  }

  learn(k) {
    if (k === 'craft') {
      // the one lore with no last page
      const n = this.known.craft || 0,
        c = craftCost(n);
      if (this.lore < c) return false;
      this.lore -= c;
      this.known.craft = n + 1;
      this.say(`Craft improves: all work ${(n + 1) * 8}% better`, 'good');
      this.emit('learned', { k });
      return true;
    }
    if (this.known[k] || this.lore < LORE[k].cost || (LORE[k].after && !this.known[LORE[k].after])) return false;
    this.lore -= LORE[k].cost;
    this.known[k] = true;
    if (k === 'coin') {
      this.res.coin += FIRST_COINS;
      this.wage = FAIR;
      for (const f of this.folk) this.refreshOffers(f);
    }
    this.say(`The tribe has learned: ${LORE[k].name}`, 'good');
    this.emit('learned', { k });
    return true;
  }

  /** Paint a bank, a ditch, or level the ground again. Idle folk do the digging. */
  earthwork(x, z, mode) {
    if (offLand(this.terrain, x, z, 1)) return 'edge';
    const i = idx(x, z);
    if (this.occ[i]) return 'blocked';
    const had = this.works.find(w => w.i === i);
    if (had) {
      if (mode !== 'clear' || had.mode === 'clear') return 'queued';
      this.unplan(had);
      return 'dropped';
    }
    const T = this.terrain,
      W = this.water,
      delta = T.bed[i] - T.base[i];
    if (mode === 'shaft') {
      if (!this.known.gears) return 'lore';
      if (this.shaft.has(i)) return 'full';
      if (T.kind[i] === KIND.BED || W.h[i] > 0.4) return 'deep';
      if (this.res.wood < 1) return 'wood';
      this.res.wood -= 1;
      this.works.push({ i, x, z, mode, steps: 1, left: 0.02 });
    } else if (mode === 'plant') {
      if ((x + z) % 2 || !this.canPlant(x, z)) return 'full';
      this.works.push({ i, x, z, mode, steps: 1, left: 0.014 });
      return 'ok';
    } else if (mode === 'path' || mode === 'pave') {
      const k = mode === 'pave' ? 2 : 1;
      if (T.kind[i] === KIND.BED || W.h[i] > 0.05) return 'deep';
      if (this.road[i] === k || (k === 1 && this.road[i] === 2)) return 'full';
      if (k === 2) {
        if (this.res.stone < 1) return 'stone';
        this.res.stone -= 1;
      }
      this.works.push({ i, x, z, mode, steps: 1, left: k === 2 ? 0.022 : 0.009 });
    } else if (mode === 'levee') {
      if (T.kind[i] === KIND.BED && W.h[i] > 0.4) return 'deep';
      if (W.levee[i] >= 1.99) return 'full';
      const steps = W.levee[i] <= 0 ? 2 : 1;
      if (this.earth < steps) return 'earth';
      this.earth -= steps;
      this.works.push({ i, x, z, mode, steps, left: 0.022 * steps });
    } else if (mode === 'ditch') {
      if (T.kind[i] === KIND.BED || T.kind[i] === KIND.ROCK) return 'blocked';
      if (delta <= -1.49) return 'full';
      this.works.push({ i, x, z, mode, steps: delta <= -0.49 || W.levee[i] > 0 ? 1 : 2, left: 0.03 });
    } else {
      if (Math.abs(delta) < 0.1 && !this.road[i] && !this.shaft.has(i)) return 'full';
      this.works.push({ i, x, z, mode, steps: 1, left: 0.015 });
    }
    const t = this.treeAt.get(i);
    if (t) {
      t.alive = false;
      this.treeAt.delete(i);
      this.gain('wood', 1);
      this.treesDirty = true;
      this.refreshGround();
    }
    return 'ok';
  }

  /** Call off work nobody has finished, and hand back what was set aside for it. */
  unplan(w) {
    const k = this.works.indexOf(w);
    if (k < 0) return;
    this.works.splice(k, 1);
    if (w.mode === 'levee') this.earth += w.steps;
    if (w.mode === 'pave') this.res.stone += 1;
    if (w.mode === 'shaft' && !w.owed) this.res.wood += 1;
  }

  canPlant(x, z) {
    const i = idx(x, z),
      T = this.terrain;
    return (
      !this.occ[i] &&
      !this.treeAt.has(i) &&
      !this.road[i] &&
      !this.shaft.has(i) &&
      T.lip[i] >= 3 &&
      (T.kind[i] === KIND.GRASS || T.kind[i] === KIND.DIRT) &&
      this.water.h[i] < 0.05 &&
      !(this.water.levee[i] > 0)
    );
  }
  /** Mark every stump with room for planting. */
  replant(n) {
    return replant(this, n);
  }
  /** Trees a woodcutter could reach: ready to fell, and still growing. */
  stand(b) {
    let grown = 0,
      young = 0;
    for (const t of this.trees)
      if (t.alive && !t.fall && !t.keep && Math.hypot(t.x - b.x, t.z - b.z) < 26) {
        if (t.size > 0.6) grown++;
        else young++;
      }
    return { grown, young };
  }
  /** Saplings are cut from whatever grows nearest. */
  treeKind(x, z) {
    let best = 0,
      bd = 1e9;
    for (const t of this.trees)
      if (t.alive) {
        const d = (t.x - x) ** 2 + (t.z - z) ** 2;
        if (d < bd) {
          bd = d;
          best = t.type;
        }
      }
    return best;
  }
  /** Bring a box of ground to one height. Returns how many squares were marked. */
  levelOff(box, to) {
    return order(this, box, to);
  }
  get earthShort() {
    return short(this);
  }
  /** One stint of ground work is done. False if the same square still wants more. */
  finishWork(w) {
    const T = this.terrain,
      W = this.water,
      i = w.i;
    if (w.mode === 'level') return layer(this, w);
    if (w.mode === 'plant') {
      if (this.canPlant(w.x, w.z)) {
        const t = makeTree(w.x, w.z, w.type ?? this.treeKind(w.x, w.z), 0.2);
        this.trees.push(t);
        this.treeAt.set(i, t);
        this.treesDirty = true;
        this.stats.planted = (this.stats.planted || 0) + 1;
        this.refreshGround();
      }
      return;
    }
    if (w.mode === 'shaft') {
      if (w.owed) this.res.wood = Math.max(0, this.res.wood - 1);
      this.shaft.add(i);
      this.shaftV++;
      this.stats.shaft = Math.max(this.stats.shaft || 0, this.shaft.size);
      return;
    }
    if (w.mode === 'clear' && this.shaft.delete(i)) {
      this.shaftV++;
      this.gain('wood', 1);
      return;
    }
    if (w.mode === 'path' || w.mode === 'pave') {
      this.road[i] = w.mode === 'pave' ? 2 : 1;
      this.countRoads();
      this.stats.road = Math.max(this.stats.road || 0, this.laid);
      this.refreshGround();
      this.terrainDirty.add(i);
      return;
    }
    if (this.road[i]) {
      if (this.road[i] === 2) this.gain('stone', 1);
      this.road[i] = 0;
      this.countRoads();
    }
    if (w.mode === 'levee') {
      const add = 0.5 * w.steps;
      if (T.bed[i] < T.base[i] - 0.1) T.bed[i] = Math.min(T.base[i], T.bed[i] + add);
      else {
        W.levee[i] += add;
        T.bed[i] = T.base[i] + W.levee[i];
      }
      W.leveeHp[i] = this.known.stone ? 3 : 1;
      this.stats.levee++;
    } else if (w.mode === 'ditch') {
      if (W.levee[i] > 0) {
        W.levee[i] = Math.max(0, W.levee[i] - 0.5);
        T.bed[i] = T.base[i] + W.levee[i];
        this.earth += 1;
      } else {
        T.bed[i] = Math.max(T.base[i] - 1.5, T.bed[i] - 0.5 * w.steps);
        this.earth += 2 * w.steps;
      }
    } else {
      this.earth += Math.round(W.levee[i] / 0.5);
      W.levee[i] = 0;
      T.bed[i] = T.base[i];
    }
    this.syncLevees();
    this.terrainDirty.add(i);
  }
  syncLevees() {
    const L = this.water.levee,
      c = [];
    for (let i = 0; i < N * N; i++) if (L[i] > 0) c.push(i);
    this.water.leveeCells = c;
  }

  // ---------------------------------------------------------------- people
  addPerson(x, z, how) {
    const p = {
      id: this.nextId++,
      name: nameFor(this.people, this.rng),
      x,
      z,
      y: 0,
      hp: 1,
      job: 0,
      home: 0,
      at: '',
      path: null,
      wait: 0,
      tint: this.rng.int(0, 7),
      skin: this.rng.int(0, 3),
      face: this.rng.range(0, 6),
      inside: false,
      swept: false,
      moving: false,
      trip: 0,
      goalKey: '',
    };
    if (how !== 'born') settle(p, this.seed, this.t, how);
    this.people.push(p);
    return p;
  }

  /** Put someone to a trade by hand, or keep them free. If it is full, the least able steps aside. */
  setJob(p, kind) {
    if (!grown(p, this.t) || p.trip) return false;
    const drop = q => {
      q.job = 0;
      q.set = false;
      q.at = '';
      q.path = null;
      q.goalKey = '';
    };
    if (!kind) {
      drop(p);
      p.rest = true;
      this.assignJobs();
      return true;
    }
    const L = this.buildings.filter(b => b.kind === kind && b.prog >= 1);
    if (!L.length) return false;
    if (L.some(b => b.id === p.job)) return true;
    const b = L.find(q => this.assigned(q) < q.want) || L.find(q => q.want < crew(q)) || L[0];
    if (b.want <= this.assigned(b) && b.want < crew(b)) b.want++;
    if (this.assigned(b) >= b.want) {
      const out = this.people.filter(q => q.job === b.id).sort((x, y) => worth(x, kind, this.t) - worth(y, kind, this.t))[0];
      if (!out) return false;
      drop(out);
    }
    drop(p);
    p.rest = false;
    p.job = b.id;
    p.set = true;
    this.assignJobs();
    return true;
  }
  /** Yearly count of who came and went. */
  tally(k, n = 1) {
    const e = yearLine(this.stats, this.t);
    e[k] = (e[k] || 0) + n;
  }
  /** Small news: said aloud in a village, only written down in a town. */
  murmur(text, tone, at) {
    if (this.pop < 60) this.say(text, tone, at);
    else {
      this.log.unshift({ t: this.t, text, tone });
      this.log.length = Math.min(this.log.length, 40);
    }
  }
  /** How life is here, for those who might have children. */
  get lot() {
    const manned = k => this.buildings.reduce((n, b) => n + (b.kind === k && b.prog >= 1 && !!this.assigned(b)), 0);
    return {
      t: this.t,
      room: cradles(this.housing, this.pop),
      fed: this.res.food > this.pop * 2.5,
      spirit: this.spirit,
      ...care(manned, this.people, this.t),
    };
  }
  /** Families, birthdays and practice. */
  live(dt) {
    const t = this.t,
      L = lives(this.people, dt, this.rng, this.lot);
    this.tally('pd', this.pop * dt);
    for (const e of L) {
      const p = e.p;
      if (e.type === 'born') {
        const q = this.addPerson(p.x, p.z, 'born');
        (this.babies ||= []).unshift({ t, id: q.id, name: q.name, par: [p.name, e.o.name] });
        this.babies.length = Math.min(this.babies.length, 8);
        Object.assign(q, {
          born: t,
          up: false,
          par: [p.name, e.o.name],
          skin: this.rng.chance(0.5) ? p.skin : e.o.skin,
          home: p.home,
          trait: undefined,
        });
        settle(q, this.seed, t);
        q.log = [];
        remember(q, t, `Born to ${p.name} and ${e.o.name}${bornIn(this)}`);
        for (const o of [p, e.o]) remember(o, t, `Had a child, ${q.name}`);
        this.tally('born');
        this.stats.born = (this.stats.born || 0) + 1;
        this.spirit = clamp(this.spirit + 0.6 / Math.max(12, this.pop));
        this.murmur(`${p.name} and ${e.o.name} have a child, ${q.name}`, 'good', p);
        sendMidwife(this, q, q.home);
        this.emit('born', { p: q });
      } else if (e.type === 'grown') {
        this.stats.grown = (this.stats.grown || 0) + 1;
        this.murmur(`${p.name} has come of age`, 'good', p);
      } else if (e.type === 'old') {
        p.dead = true;
        this.tally('died');
        mourn(this.people, p, t, 'of old age');
        this.stats.aged = (this.stats.aged || 0) + 1;
        const b = best(p);
        this.murmur(
          `${p.name} has died at ${e.age}${b && b[1] > 0.85 ? `, a master of ${TRADES[b[0]].toLowerCase()}` : ''}`,
          'info',
          p,
        );
      } else if (e.type === 'pair') {
        promise(this, p, e.o);
        this.murmur(`${p.name} and ${e.o.name} ${this.era < 1 ? 'now share a hearth' : 'are to marry'}`, 'good', p);
      }
    }
    const taught = this.buildings.some(b => b.kind === 'school' && b.prog >= 1 && this.workersAt(b)) ? 1.25 : 1;
    let elders = 0;
    for (const p of this.people) {
      if (p.dead) continue;
      if (old(p, t)) elders++;
      if (p.job && p.at === 'work') {
        const b = this.bmap?.get(p.job);
        if (b && learn(p, b.kind, dt * taught)) {
          remember(p, t, `Became a master of ${TRADES[TRADE[b.kind]].toLowerCase()}`);
          this.murmur(`${p.name} is now a master of ${TRADES[TRADE[b.kind]].toLowerCase()}`, 'good', p);
          this.stats.masters = (this.stats.masters || 0) + 1;
        }
      }
    }
    this.lore += Math.min(1.2, elders * 0.12) * dt; // the old remember
    swelter(this, dt, (p, n) => this.hurt(p, n, 'heat'));
  }

  /** Why nobody is mending a building, if nobody is. */
  stalled(b) {
    return !this.freeFolk().length
      ? 'nobody is free. Take someone off a job in Tribe'
      : this.res.wood < 1
        ? 'there is no wood'
        : this.floodIn(b) >= 0.1 && !b.first
          ? 'it stands in water'
          : this.bell
            ? 'everyone is sheltering'
            : this.buildings.some(q => q !== b && q.prog < 1) && !b.first
              ? 'new buildings come first. Press Mend this first'
              : '';
  }

  hurt(p, n, cause) {
    if (heeded(this) && ['hail', 'wind', 'flood', 'cold', 'heat'].includes(cause)) n *= HEED;
    n *= frail(p, this.t) * (p.trait === 'hardy' && ['cold', 'hail', 'wind', 'heat', 'flood'].includes(cause) ? 0.67 : 1);
    if (p.hp > 0.35 && p.hp - n <= 0.35 && p.hp - n > 0 && WOUND[cause]) remember(p, this.t, WOUND[cause]);
    p.hp -= n;
    p.cause = cause;
    if (p.hp <= 0 && !p.dead) {
      p.dead = true;
      this.stats.lost++;
      {
        const D = (this.stats.deaths ||= {});
        D[cause] = (D[cause] || 0) + 1;
      }
      this.tally('died');
      mourn(
        this.people,
        p,
        this.t,
        {
          flood: 'to the flood',
          cold: 'to the cold',
          hunger: 'to hunger',
          raid: 'to raiders',
          heat: 'to the heat',
          wind: 'to a storm',
          hail: 'to hail',
          bolt: 'to lightning',
          fire: 'to fire',
          sick: 'to fever',
          slide: 'under a landslide',
          sea: 'to the sea',
        }[cause],
      );
      if (this.report) {
        this.report.dead++;
        (this.report.names ||= []).push(p.name);
      }
      this.spirit = Math.max(0, this.spirit - 0.09);
      this.say(
        `${p.name} ${{ flood: 'was taken by the flood', hail: 'was killed by hail', cold: 'froze', heat: 'died of the heat', hunger: 'starved', bolt: 'was struck by lightning', raid: 'fell to the raiders', fire: 'died in the fire', wind: 'was killed by the storm', sick: 'died of fever', slide: 'was buried by the landslide', sea: 'was lost at sea' }[cause] || 'has died'}`,
        'bad',
        p,
      );
    }
  }

  /** What the village is short of, for sharing out the work. */
  standing() {
    return standing({
      earth: this.earth,
      lacks: this.earthShort,
      days: this.foodDays,
      season: this.season,
      mild: this.mild ?? this.weather.now.temp,
      res: this.res,
      cap: this.capacity,
      pop: this.pop,
      hurt: this.people.reduce((n, p) => n + (p.hp < 0.7 || p.sick > 0 ? 1 : 0), 0),
      raid: !!this.raid,
      building: this.works.some(w => !w.by) || this.buildings.some(b => b.prog < 1 || b.hp < 0.9),
    });
  }
  whyEmpty(b) {
    return whyEmpty(b, this.assigned(b), this.standing());
  }
  /** Food that has to be in store to see out the cold. */
  get winterFood() {
    const f = this.t % YEAR,
      left = f >= 12 && f < 18 ? 6 : f >= 18 ? 24 - f : 0;
    return left && this.weather.now.temp < 24 ? Math.round(this.mouths * 0.78 * (left + 1.5)) : 0;
  }
  assignJobs() {
    const drop = p => {
        p.job = 0;
        p.at = '';
        p.path = null;
        p.goalKey = '';
        p.set = false;
      },
      war = landed(this);
    allot(this.people, this.buildings, this.standing(), this.t, {
      drop,
      take: (p, b) => {
        drop(p);
        p.job = b.id;
      },
      hold: b => war && isPost(b.kind),
      near: (p, b) => Math.hypot(p.x - b.x - b.w / 2, p.z - b.z - b.d / 2),
    }); // nobody is pressed into the guard, or sent home from it, mid-raid
    // homes
    const room = new Map();
    for (const b of this.buildings) if (b.prog >= 1 && BUILD[b.kind].house) room.set(b.id, rooms(b, 'house'));
    for (const p of this.people)
      if (p.home) {
        if (!room.has(p.home) || room.get(p.home) <= 0) p.home = 0;
        else room.set(p.home, room.get(p.home) - 1);
      }
    if (this.people.some(p => !p.home)) {
      const by = new Map(this.people.map(p => [p.name, p]));
      for (const p of this.people)
        if (!p.home)
          for (const n of [p.mate, ...(grown(p, this.t) ? [] : p.par || [])]) {
            const q = n && by.get(n);
            if (q?.home && room.get(q.home) > 0) {
              p.home = q.home;
              room.set(q.home, room.get(q.home) - 1);
              break;
            }
          }
      // where every bed is taken, a son or daughter squeezes in with the parents
      if (![...room.values()].some(r => r > 0))
        for (const p of this.people)
          if (!p.home) p.home = (p.par || []).map(n => by.get(n)?.home).find(id => id && room.has(id)) || 0;
    } // families keep one roof where they can
    for (const p of this.people)
      if (!p.home)
        for (const [id, r] of this.rents ? choose(this, p, room) : room)
          if (r > 0) {
            p.home = id;
            room.set(id, r - 1);
            break;
          }
  }

  passCost(i, from, target) {
    if (this.terrain.kind[i] === KIND.OFF) return -1;
    const T = this.terrain.bed,
      W = this.water,
      o = this.occ[i];
    let y = T[i],
      d = W.h[i],
      tight = 0;
    if (o) {
      const b = this.bmap.get(o);
      if (b && (b.kind === 'bridge' || b.kind === 'dam') && deckAt(b, i % N)) {
        y = b.y;
        d = Math.max(0, T[i] + W.h[i] - b.y);
      } else if (b && (b.kind === 'field' || b.kind === 'dam')) d += 0;
      else if (b && b.kind === 'seawall') {
        y = this.terrain.base[i];
        d += 0.05;
      } // over it by the steps
      else if (b && WALLS.includes(b.kind)) d += this._foe ? 0 : 0.02;
      else if (b && (o === target || o === this.startOcc) && above(b)) d = 0;
      else if (b && b.kind !== 'bridge' && o !== target && o !== this.startOcc) {
        if (!this._squeeze) return -1;
        tight = 7;
      }
    }
    this._y = y;
    if (d > WADE || (d > 0.33 && !(o && y > T[i]) && W.speed(i) > 1.3)) return -1; // nobody fords fast water that is over the knee
    if (from !== null && Math.abs(y - from) > STEP) return -1;
    const pace = o ? 1 : this.pace(i); // worth a detour, not a day trip
    return (
      tight +
      OPEN / pace +
      (this._foe && o && WALLS.includes(this.bmap.get(o)?.kind) ? 9 * BUILD[this.bmap.get(o).kind].tough : 0) +
      d * 7 +
      (this.treeAt.has(i) ? 0.8 : 0) +
      (from !== null ? Math.abs(y - from) * 0.8 : 0)
    );
  }

  /** How fast the ground carries a walker. Open ground is slow and wet ground slower; rain spoils a path too, never paving. */
  pace(i) {
    if (this.known.plough && this.road[i] && this.snow > 0.05) return this.road[i] === 2 ? 1.8 : 1.3;
    const k = this.road[i] || (this.terrain.kind[i] === KIND.DIRT && this.terrain.bed[i] === this.terrain.base[i] ? 1 : 0);
    if (!k) return OPEN - 0.14 * this.mud;
    return k === 2 ? 1.8 : k === 3 ? 1.08 - 0.36 * this.mud : 1.3 - 0.45 * this.mud;
  }
  get mud() {
    return this.snow > 0.3 ? (this.known.shoes ? 0.2 : 0.9) : clamp(this.muddy || 0);
  }
  /** Water running hard over a road carries it off: a path soon, paving only in a great flood. */
  wearRoads(dt) {
    const now = this.weather.now;
    this.muddy = clamp((this.muddy || 0) + (now.rain * 3.2 - (now.rain < 0.05 ? 0.9 + Math.max(0, now.temp) * 0.05 : 0)) * dt);
    // the same feet every day wear a trail; grass takes back what nobody walks
    const T = this.terrain,
      fade = Math.exp(-dt / 4),
      turned = [];
    for (let i = 0; i < N * N; i++)
      if (this.tread[i] > 0) {
        const k = this.road[i],
          v = (this.tread[i] *= fade);
        if (v < 0.05) this.tread[i] = 0;
        if (
          !k &&
          v > WORN &&
          T.lip[i] > 1 &&
          this.water.h[i] < 0.03 &&
          (T.kind[i] === KIND.GRASS || T.kind[i] === KIND.SAND) &&
          this.water.levee[i] <= 0 &&
          T.bed[i] >= T.base[i] - 0.1
        )
          this.road[i] = 3;
        else if (k === 3 && v < WORN * 0.35) this.road[i] = 0;
        else continue;
        this.terrainDirty.add(i);
        turned.push(i);
      } else if (this.road[i] === 3) {
        this.road[i] = 0;
        this.terrainDirty.add(i);
        turned.push(i);
      }
    if (turned.length) {
      this.countRoads();
      this.refreshGround(turned);
      if (!this.warned.trail && this.roads - this.laid > 8) {
        this.warned.trail = true;
        this.say('Feet have worn a trail in the grass', 'info');
      }
    }
    if (!this.roads) return;
    let lost = 0;
    for (let i = 0; i < N * N; i++)
      if (this.road[i] && this.water.h[i] > 0.2) {
        const v = this.water.speed(i),
          need = this.road[i] === 2 ? 1.9 : 0.55;
        if (v > need && this.rng.chance((v - need) * 6 * dt)) {
          if (this.road[i] !== 3) lost++;
          this.road[i] = 0;
          this.tread[i] = 0;
          this.terrainDirty.add(i);
        }
      }
    if (lost) {
      this.countRoads();
      if (!this.warned.road || this.t - this.warned.road > 1) {
        this.warned.road = this.t;
        this.say('The flood is tearing up the roads', 'warn');
      }
    }
  }
  /** Work out the lines afresh when anything on them changes, and pass the turning along. */
  turnShafts(dt) {
    if (this.netV !== this.shaftV) {
      this.netV = this.shaftV;
      for (const b of this.buildings)
        if (DRAW[b.kind]) {
          b.drive = 0;
          b.net = false;
        }
      this.nets =
        this.shaft.size || this.buildings.some(b => b.kind === 'wheel') ? nets(this.shaft, this.occ, this.buildings) : [];
      for (const n of this.nets)
        for (const k of [...n.src, ...n.use]) {
          const b = this.byId(k);
          if (b) b.net = true;
        }
      for (const b of this.buildings) if (GIVES[b.kind] && !this.nets.some(n => n.src.includes(b.id))) b.net = false;
    }
    if (!this.nets.length) return;
    drive(
      this.nets,
      k => this.bmap?.get(k) || this.byId(k),
      b => this.wantsPower(b),
      dt,
    );
    // gales, floods and twisters bring parts of a line down; idle hands put them up again
    const gust = this.weather.gust,
      tw = this.weather.twister;
    let lost = 0;
    for (const i of this.shaft) {
      const x = (i % N) + 0.5,
        z = ((i / N) | 0) + 0.5,
        h = this.water.h[i],
        v = h > 0.5 ? this.water.speed(i) : 0;
      let p = v > 1.2 ? (v - 1.2) * 4 : 0;
      if (gust > 78) p += Math.max(0, gust * (1 - this.shelterAt(x, z)) - 78) * 0.012;
      if (tw) p += Math.max(0, this.weather.twistAt(x, z) - 60) * 0.5;
      if (p > 0 && this.rng.chance(p * dt)) {
        this.shaft.delete(i);
        this.shaftV++;
        lost++;
        if (!this.works.some(w => w.i === i))
          this.works.push({ i, x: i % N, z: (i / N) | 0, mode: 'shaft', steps: 1, left: 0.02, owed: true });
      }
    }
    if (lost && !(this.t - (this.warned.shaft || -9) < 1)) {
      this.warned.shaft = this.t;
      this.say('Part of a power shaft has come down', 'bad');
    }
  }
  /** How much use a machine has for power just now, 0 to 1. */
  wantsPower(b) {
    if (b.flood > 0.1) return 0;
    const n = Math.min(1, BUILD[b.kind].slots ? this.workersAt(b) : 1),
      T = this.weather.now.temp;
    if (b.kind === 'well')
      return T > 1 &&
        this.fields.some(f => f.prog >= 1 && !f.rest && f.soil < 0.42 && Math.hypot(f.x + 1.5 - b.x, f.z + 1.5 - b.z) < 18)
        ? 1
        : 0;
    if (b.kind === 'dynamo')
      return b.down
        ? 0
        : Math.max(
            darkSoon(this.dayFrac) && !(this.grids || []).some(q => q.ids.length > 1 && q.ids.includes(b.id)) ? 1 : 0,
            b.ask || 0,
          );
    if (b.kind === 'watertower') return (b.water || 0) < 0.97 && T > -9 ? 1 : 0;
    if (b.kind === 'windpump') return b.drains && T > -3 ? 1 : 0;
    if (b.kind === 'thresher') return this.fields.some(f => f.grow >= 1) ? 1 : 0;
    if (RECIPE[b.kind] && (b.lack || b.full)) return 0;
    if (b.kind === 'armoury' && (b.lack || b.full)) return 0;
    if (b.kind === 'smithy' && b.lack) return 0;
    return n;
  }
  countRoads() {
    let n = 0,
      m = 0;
    for (let i = 0; i < N * N; i++)
      if (this.road[i]) {
        n++;
        if (this.road[i] !== 3) m++;
      }
    this.roads = n;
    this.laid = m;
  }

  /** A* over the valley floor. Water, cliffs and walls are obstacles, so floods cut roads. */
  /** Which cells can be walked between, as one number per walkable patch. Kept for a second or so. */
  patches() {
    const w = (this._patch ||= { at: -9, id: new Int32Array(N * N), y: new Float32Array(N * N) });
    if (this.real - w.at < 1.2 && this.real >= w.at) return w.id;
    w.at = this.real;
    const id = w.id,
      Y = w.y,
      root = i => {
        while (id[i] !== i) {
          id[i] = id[id[i]];
          i = id[i];
        }
        return i;
      },
      so = this.startOcc;
    this.startOcc = 0;
    const O = this.occ,
      T = this.terrain.bed,
      W = this.water,
      H = W.h;
    for (let i = 0; i < N * N; i++) {
      if (O[i]) {
        id[i] = this.passCost(i, null, 0) < 0 ? -1 : i;
        Y[i] = this._y;
      } else {
        const d = H[i];
        id[i] = d > WADE || (d > 0.33 && W.speed(i) > 1.3) ? -1 : i;
        Y[i] = T[i];
      }
    }
    this.startOcc = so;
    for (let z = 0; z < N; z++)
      for (let x = 0; x < N; x++) {
        const i = z * N + x;
        if (id[i] < 0) continue;
        for (let k = 0; k < 2; k++) {
          if (k ? z === N - 1 : x === N - 1) continue;
          const j = k ? i + N : i + 1;
          if (id[j] < 0 || Math.abs(Y[i] - Y[j]) > STEP) continue;
          const p = root(i),
            q = root(j);
          if (p !== q) id[p] = q;
        }
      }
    for (let i = 0; i < N * N; i++) if (id[i] >= 0) id[i] = root(i);
    return id;
  }
  /** False when there is surely no way between two cells: far cheaper to know than to search for. */
  linked(s, g) {
    const id = this.patches(),
      O = this.occ,
      T = this.terrain.bed,
      Y = this._patch.y,
      og = O[g];
    if (O[s] && O[s] === og) return true;
    // Ways out of a cell, or out of the building it lies in: straight through a side, never round a corner, and no higher than a step.
    const ways = i => {
      const out = new Set(),
        o = O[i],
        b = o && this.bmap.get(o);
      if (id[i] >= 0) {
        out.add(id[i]);
        return out;
      }
      const x0 = b ? b.x : i % N,
        z0 = b ? b.z : (i / N) | 0,
        w = b ? b.w : 1,
        d = b ? b.d : 1;
      const look = (x, z, from) => {
        if (!inside(x, z)) return;
        const j = z * N + x;
        if (og && O[j] === og && i !== g) out.add(-7);
        else if (id[j] >= 0 && Math.abs(Y[j] - T[from]) <= STEP) out.add(id[j]);
      };
      for (let x = x0; x < x0 + w; x++) {
        look(x, z0 - 1, z0 * N + x);
        look(x, z0 + d, (z0 + d - 1) * N + x);
      }
      for (let z = z0; z < z0 + d; z++) {
        look(x0 - 1, z, z * N + x0);
        look(x0 + w, z, z * N + x0 + w - 1);
      }
      return out;
    };
    const a = ways(s);
    if (a.has(-7)) return true;
    for (const k of ways(g)) if (a.has(k)) return true;
    return false;
  }
  findPath(sx, sz, tx, tz, target = 0, most = 12000) {
    const s = idx(clamp(sx | 0, 0, N - 1), clamp(sz | 0, 0, N - 1)),
      g = idx(clamp(tx | 0, 0, N - 1), clamp(tz | 0, 0, N - 1));
    if (s === g) return [];
    if (!this.pf)
      this.pf = {
        done: new Int32Array(N * N),
        cost: new Float32Array(N * N),
        from: new Int32Array(N * N),
        y: new Float32Array(N * N),
        stamp: new Int32Array(N * N),
        n: 0,
      };
    const pf = this.pf,
      tag = ++pf.n,
      heap = [],
      pr = [];
    const push = (i, p) => {
      let k = heap.length;
      heap.push(i);
      pr.push(p);
      while (k > 0) {
        const q = (k - 1) >> 1;
        if (pr[q] <= pr[k]) break;
        [pr[q], pr[k]] = [pr[k], pr[q]];
        [heap[q], heap[k]] = [heap[k], heap[q]];
        k = q;
      }
    };
    const pop = () => {
      const r = heap[0],
        li = heap.pop(),
        lp = pr.pop();
      if (heap.length) {
        heap[0] = li;
        pr[0] = lp;
        let k = 0;
        for (;;) {
          let c = k * 2 + 1;
          if (c >= heap.length) break;
          if (c + 1 < heap.length && pr[c + 1] < pr[c]) c++;
          if (pr[k] <= pr[c]) break;
          [pr[c], pr[k]] = [pr[k], pr[c]];
          [heap[c], heap[k]] = [heap[k], heap[c]];
          k = c;
        }
      }
      return r;
    };
    this.startOcc = this.occ[s];
    if (this.passCost(g, null, target) < 0) return null;
    if (!this._foe && !this._squeeze && !this.linked(s, g)) return null;
    this.passCost(s, null, target);
    pf.cost[s] = 0;
    pf.stamp[s] = tag;
    pf.from[s] = -1;
    pf.y[s] = this._y;
    push(s, 0);
    const gx = g % N,
      gz = (g / N) | 0;
    let guard = 0;
    while (heap.length && guard++ < most) {
      const i = pop();
      if (i === g) {
        const path = [];
        for (let k = g; k !== s && k >= 0; k = pf.from[k]) path.push(k);
        return path.reverse();
      }
      if (pf.done[i] === tag) continue;
      pf.done[i] = tag;
      const x = i % N,
        z = (i / N) | 0,
        c0 = pf.cost[i],
        y0 = pf.y[i];
      for (let k = 0; k < 8; k++) {
        const dx = DX[k],
          dz = DZ[k];
        const a = x + dx,
          b = z + dz;
        if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const j = b * N + a,
          c = this.passCost(j, y0, target);
        if (c < 0) continue;
        const y = this._y;
        if (k > 3 && (this.passCost(z * N + a, y0, target) < 0 || this.passCost(b * N + x, y0, target) < 0)) continue;
        const nc = c0 + c * (k > 3 ? 1.41 : 1);
        if (pf.stamp[j] === tag && pf.cost[j] <= nc) continue;
        pf.stamp[j] = tag;
        pf.cost[j] = nc;
        pf.from[j] = i;
        pf.y[j] = y;
        push(j, nc + (this.roads ? 0.9 : 1.25) * Math.hypot(a - gx, b - gz));
      }
    }
    return null;
  }

  /** Water standing anywhere on the hatch runs down the steps. */
  cellarWet(b) {
    if (b.water > 0.6 && (b.kind === 'mine' || b.kind === 'colliery')) return true;
    for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) if (this.water.h[idx(x, z)] > 0.06) return true;
    return false;
  }
  /** Wind that reaches a mill's sails, and how much of a full day's grinding it gives. */
  millWind(b) {
    const c = this.center(b);
    return this.weather.now.wind * (1 - this.shelterAt(c.x, c.z));
  }
  milling(b) {
    if (b.prog < 1 || b.furl || b.roof < 0.3) return 0;
    return smooth(5, 24, this.millWind(b)) * Math.min(1, this.workersAt(b)) * (0.4 + 0.6 * b.hp);
  }

  /** Under a roof, or on the highest ground there is when no roof can be reached. */
  hide(p, alarm) {
    if (!this.bmap) this.bmap = new Map(this.buildings.map(b => [b.id, b]));
    const b = coverFor(this, p, alarm);
    if (b) {
      const c = this.center(b);
      return { key: 'home' + b.id, x: c.x, z: c.z, target: b.id, act: 'home' };
    }
    const i = perch(this, p);
    return { key: 'perch' + i, x: (i % N) + 0.5, z: ((i / N) | 0) + 0.5, act: 'perch', near: 0.8 };
  }

  /** What should this person be doing right now? */
  think(p) {
    const now = this.weather.now;
    const night = this.isNight,
      storm = curfew(this),
      post = landed(this) && !p.trip && p.job ? this.bmap.get(p.job) : null,
      shelter = this.bell || storm || (night && !this.fires.length && !lateShift(this, p) && !fest(this)) || foeNear(this, p, 11);
    if (p.trip) {
      const b = boarding(this, p);
      if (b) return b;
      const c = this.caravans.find(q => q.id === p.trip);
      if (c && c.phase === 'home') {
        const h = this.center(this.hearth);
        c.ex = h.x;
        c.ez = h.z;
      }
      if (c) return { key: 'trip' + c.phase, x: c.ex, z: c.ez, act: 'trip', target: c.phase === 'home' ? this.hearth.id : 0 };
      p.trip = 0;
    }
    if (post && isPost(post.kind)) {
      const o = orders(this, p, post);
      if (o) return o;
    } else if (!p.trip && militia(this, p)) {
      const o = orders(this, p, null);
      if (o) return o;
    }
    if (shelter || p.hp < 0.35 || p.sick > (has(this, 'apart') ? 0 : 0.25)) {
      return this.hide(p, !!(this.bell || storm));
    }
    p.cover = null;
    p.perch = -1;
    const fire = this.fires.find(f => f.b);
    if (fire && !p.job && fire.b) {
      const c = this.center(fire.b);
      return { key: 'fire' + fire.b.id, x: c.x, z: c.z, target: fire.b.id, act: 'douse', near: 2.6 };
    }
    if (!grown(p, this.t)) {
      // the small stay in, the rest play near the fire until the weather turns
      const age = ageOf(p, this.t);
      if (age < 3 || now.rain > 0.35 || now.wind > 42 || now.temp < -6 || now.temp > 34) return this.hide(p, false);
      const s = atWedding(this, p) || childsPlay(this, p);
      if (s) return s;
      const k = Math.floor(this.t * 34 + p.id * 0.61),
        h = this.center(this.hearth),
        pal = Math.floor(p.id / 3),
        a = (pal * 2.1 + k * 1.9 + (p.id % 3) * 0.35) % 6.28,
        q = 3.2 + ((pal * 5 + k * 3) % 5),
        x = clamp(h.x + Math.cos(a) * q, 1, N - 2),
        z = clamp(h.z + Math.sin(a) * q, 1, N - 2);
      if (!this.occ[idx(x | 0, z | 0)] && this.depth(x, z) < 0.1) return { key: 'play' + k, x, z, act: 'play', near: 0.8 };
      return { key: 'play' + p.id, x: h.x + Math.cos(p.id) * 2.6, z: h.z + Math.sin(p.id) * 2.6, act: 'play', near: 1 };
    }
    const fete = !(p.sick > 0) && party(this, p);
    if (fete) return fete;
    const wed = onCall(this, p) || atWedding(this, p);
    if (wed) return wed;
    if (p.visit) {
      const s = standAt(this, p);
      if (s) return s;
    }
    const off = holiday(this, p);
    if (off) return off;
    if (this.noon && !this.starving && !p.goal?.b?.first) {
      // the worst of the day is spent under a tree, or under a roof
      const s = restSpot(this, p);
      if ((s && p.job !== 0) || (s && p.id % 2))
        return { key: 'rest' + s[1] + ',' + s[2], x: s[1] + 0.5, z: s[2] + 0.5, act: 'rest', near: 0.9 };
      const b = (p.home && this.byId(p.home)) || this.hearth,
        c = this.center(b);
      if (
        !p.job ||
        ![
          'mine',
          'colliery',
          'engine',
          'plant',
          'tavern',
          'mint',
          'weaver',
          'healer',
          'midwife',
          'nursery',
          'market',
          'armoury',
          'mill',
          'watermill',
          'school',
        ].includes(this.bmap.get(p.job)?.kind)
      )
        return { key: 'home' + b.id, x: c.x, z: c.z, target: b.id, act: 'home' };
    }
    const hungry = this.res.food < this.pop * 3,
      wants = !p.job && !this.starving && wanting(this);
    if (wants && (wants.fire || (!hungry && p.id % 2))) {
      const e = errand(this, p);
      if (e) return e;
    } // half of the free hands see to the saved trees first, all of them in a fire
    if (p.job) {
      const b = this.bmap.get(p.job) || this.byId(p.job);
      if (
        b &&
        this.res.food < this.pop * 0.7 &&
        !b.top &&
        [
          'quarry',
          'weaver',
          'market',
          'school',
          'lumber',
          'sawmill',
          'claypit',
          'earthpit',
          'kiln',
          'mine',
          'furnace',
          'smithy',
          'guard',
          'tower',
          'ballista',
          'armoury',
        ].includes(b.kind) &&
        !(b.kind === 'lumber' && this.res.wood < 15)
      ) {
        /* nobody cuts stone on an empty stomach */
      } else if (b) {
        if (b.kind === 'lumber') {
          if (!p.spot || !p.spot.alive) p.spot = this.nearestTree(b);
          const t = p.spot,
            w = sowing(this, b, p, !t);
          if (w) return { key: 'dig' + w.i, x: w.x + 0.5, z: w.z + 0.5, act: 'dig', near: 1.6, work: w, tool: 'hoe' };
          if (t) return { key: 'tree' + t.x + ',' + t.z, x: t.x + 0.5, z: t.z + 0.5, act: 'work', near: 1.5, tool: 'chop' };
        }
        if (b.kind === 'quarry') {
          const o = this.rockSpot(b, p);
          return { key: 'rock' + b.id, x: o.x, z: o.z, act: 'work', near: 1.6, tool: 'pick' };
        }
        if (b.kind === 'field') {
          const k = (p.id + Math.floor(this.t * 14)) % 16;
          return { key: 'f' + b.id + k, x: b.x + (k % 4) + 0.5, z: b.z + (k >> 2) + 0.5, target: b.id, act: 'work', tool: 'hoe' };
        }
        if (b.kind === 'guard') {
          const k = Math.floor(this.t * 6 + p.id * 0.7),
            h = this.center(b),
            a = (p.id * 1.9 + k * 1.3) % 6.28,
            x = clamp(h.x + Math.cos(a) * 7, 1, N - 2),
            z = clamp(h.z + Math.sin(a) * 7, 1, N - 2);
          if (k % 3 === 0 && !this.occ[idx(x | 0, z | 0)] && this.depth(x, z) < 0.2)
            return { key: 'walk' + k, x, z, act: 'work', near: 1.2, tool: 'stand' };
        }
        if (b.kind === 'dam') return { key: 'w' + b.id, x: b.g0 - 0.5, z: b.z + 0.5, act: 'work', near: 1, tool: 'stand' };
        return { key: 'w' + b.id, x: b.x + (p.id % b.w) + 0.5, z: b.z + b.d - 0.5, target: b.id, act: 'work', tool: 'stand' };
      } else p.job = 0;
    }
    const site =
      this.buildings.find(b => b.first && (b.prog < 1 || b.hp < 0.98) && !b.gap) ||
      this.buildings.find(b => b.prog < 1) ||
      this.buildings.find(b => b.hp < 0.92 && !b.gap && b.kind !== 'field' && this.res.wood >= 1 && this.floodIn(b) < 0.1);
    const jobs = this.works.filter(w => ready(this, w) && (!w.by || !this.people.some(q => q.id === w.who && q.job === w.by))),
      works = jobs.length ? jobs[p.id % Math.min(jobs.length, 6)] : null; // woodcutters see to their own saplings
    if (works && (!site || p.id % 2))
      return { key: 'dig' + works.i, x: works.x + 0.5, z: works.z + 0.5, act: 'dig', near: 1.6, work: works, tool: 'hoe' };
    if (site) {
      return {
        key: 'site' + site.id,
        x:
          site.x +
          (site.kind === 'dam' ? (p.x < (site.g0 + site.g1) / 2 ? 0 : site.w - 1) : site.kind === 'bridge' ? 0 : p.id % site.w) +
          0.5,
        z: site.z + site.d - 0.5,
        target: site.id,
        act: 'build',
        near: site.kind === 'bridge' || site.kind === 'dam' ? 3 : 0.7,
        b: site,
        tool: 'hammer',
      };
    }
    if (wants && !hungry) {
      const e = errand(this, p);
      if (e) return e;
    }
    // nothing pressing: forage near home, or gather at the hearth in poor weather
    const h = this.center(this.hearth);
    if ((now.temp > 2 || (hungry && now.temp > -14 && now.snow < 0.5)) && now.rain < 0.5 && now.wind < 60) {
      const k = Math.floor(this.t * 5 + p.id * 0.37),
        a = (p.id * 2.4 + k * 1.7) % 6.28,
        r = 8 + ((p.id * 7 + k * 5) % 9) + Math.min(14, this.pop * 0.05);
      const fx = clamp(Math.floor(h.x + Math.cos(a) * r), 1, N - 2),
        fz = clamp(Math.floor(h.z + Math.sin(a) * r), 1, N - 2);
      if (!this.occ[idx(fx, fz)] && this.water.h[idx(fx, fz)] < 0.2 && !offLand(this.terrain, fx, fz))
        return { key: 'forage' + k, x: h.x + Math.cos(a) * r, z: h.z + Math.sin(a) * r, act: 'forage', near: 1.5, tool: 'hoe' };
    }
    if (now.rain > 0.1 || now.snow > 0.1 || now.temp < 4) {
      const t = this.buildings.find(b => b.kind === 'tavern' && b.open);
      if (t) {
        const c = this.center(t);
        return { key: 'home' + t.id, x: c.x, z: c.z, target: t.id, act: 'home' };
      }
    }
    const a = p.id * 2.39;
    return { key: 'idle', x: h.x + Math.cos(a) * 2.7, z: h.z + Math.sin(a) * 2.7, act: 'idle', near: 1 };
  }

  nearestTree(b) {
    let best = null,
      bd = 26;
    const full = has(this, 'woods') ? 0.9 : 0.6;
    for (const t of this.trees)
      if (t.alive && t.size > full && !t.fall && !t.keep) {
        const d = Math.hypot(t.x - b.x, t.z - b.z) - (t.dead ? 8 : 0);
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
    return best;
  }
  rockSpot(b, p) {
    if (!b.rocks) {
      b.rocks = [];
      for (let z = b.z - 4; z < b.z + b.d + 4; z++)
        for (let x = b.x - 4; x < b.x + b.w + 4; x++)
          if (inside(x, z) && !this.occ[idx(x, z)] && this.terrain.kind[idx(x, z)] === KIND.ROCK)
            b.rocks.push({ x: x + 0.5, z: z + 0.5 });
      const c = this.center(b);
      b.rocks.sort((m, n) => Math.hypot(m.x - c.x, m.z - c.z) - Math.hypot(n.x - c.x, n.z - c.z));
      b.rocks.length = Math.min(8, b.rocks.length);
    }
    return b.rocks.length ? b.rocks[p.id % b.rocks.length] : this.center(b);
  }

  movePeople(dt) {
    const now = this.weather.now,
      vel = this._v || (this._v = { x: 0, z: 0 });
    this.pathBudget = 3;
    for (const p of this.people) {
      if (p.aboard || (p.away && p.trip && p.trip === this.refuge?.id)) {
        p.moving = false;
        p.inside = p.inside || !!p.away;
        continue;
      }
      const i = idx(clamp(p.x | 0, 0, N - 1), clamp(p.z | 0, 0, N - 1));
      const o = this.occ[i],
        b = o && this.bmap.get(o);
      const onDeck = b && deckAt(b, p.x | 0);
      let gy = onDeck ? b.y : this.terrain.bed[i];
      const d = onDeck ? Math.max(0, this.terrain.bed[i] + this.water.h[i] - b.y) : this.water.h[i];
      // swept away
      const sp = d > 0.25 ? this.water.speed(i) : 0;
      const upon = o && o === p.goal?.target && above(b); // on the ladder or the plank of a house that stands clear of the water
      if (!p.inside && !upon && (d > 0.72 || (d > 0.42 && sp > 1.5))) {
        if (!p.swept) {
          p.swept = true;
          p.path = null;
          this.emit('swept', { p });
          if (!(this.t - p.dunk < 0.3)) this.say(`${p.name} is swept off by the current!`, 'bad', p);
          p.dunk = this.t;
        }
      } else if (p.swept && (d < 0.32 || (d < 0.6 && sp < 1))) {
        p.swept = false;
        p.goalKey = '';
        p.wait = 0.4;
      }
      if (p.swept) {
        this.water.velocity(i, vel);
        p.x = clamp(p.x + (vel.x * 1.6 + Math.sin(this.real * 1.3 + p.id) * 0.8) * dt, 0.6, N - 0.6);
        p.z = clamp(p.z + (vel.z * 1.6 + Math.cos(this.real * 1.1 + p.id) * 0.8) * dt, 0.6, N - 0.6);
        // people swim for the nearest shallows
        let bx = 0,
          bz = 0;
        for (let r = 3; r < 13 && !bx && !bz; r += 3)
          for (let k = 0; k < 8; k++) {
            const a = k * 0.785,
              q = this.depth(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r);
            if (q < 0.45) {
              bx += Math.cos(a);
              bz += Math.sin(a);
            }
          }
        const bl = Math.max(1, Math.hypot(bx, bz) / 2.4);
        p.x += (bx / bl) * 0.6 * dt;
        p.z += (bz / bl) * 0.6 * dt;
        p.y = this.terrain.bed[i] + d - 0.55;
        p.moving = true;
        p.at = '';
        this.hurt(p, (dt * 1.54) / DAY, 'flood');
        continue;
      }
      p.think = (p.think || 0) - dt;
      if (p.think <= 0) {
        p.think = 0.5 + (p.id % 7) * 0.06;
        const g = this.think(p);
        if (g.key !== p.goalKey) {
          p.goal = g;
          p.goalKey = g.key;
          p.path = null;
          p.at = '';
          p.wait = 0;
        }
        if (p.inside && g.target !== o && (!b || this.floodIn(b) > 0.08)) p.inside = false; // else they stay in until there is a way out
      }
      const g = p.goal;
      if (!g) continue;
      p.wait -= dt;
      const near = Math.hypot(p.x - g.x, p.z - g.z);
      const arrived = near < (g.near || 0.7) || (g.target && o === g.target && !g.stand);
      if (arrived) {
        p.moving = false;
        p.path = null;
        p.inside = g.act === 'home';
        if (g.stand) {
          const k = Math.min(1, dt * 5);
          p.x += (g.x - p.x) * k;
          p.z += (g.z - p.z) * k;
          p.face = g.face;
        } else if (p.load) p.load = false;
        p.at = g.act;
        p.tool = g.tool || '';
        if (g.act === 'work' && g.near) p.face = Math.atan2(g.x - p.x, g.z - p.z);
        if (g.act === 'trip') this.caravanStep(p);
        if (g.act === 'board') p.away = true;
      } else {
        p.at = '';
        if (!p.path && p.wait <= 0 && this.pathBudget > 0) {
          this.pathBudget--;
          p.path = this.findPath(p.x, p.z, g.x, g.z, g.target || 0);
          p.pi = 0;
          p.squeeze = false;
          if (!p.path && (p.stuck = (p.stuck || 0) + 1) > (g.act === 'home' ? 0 : 1)) {
            this._squeeze = p.squeeze = true;
            p.path = this.findPath(p.x, p.z, g.x, g.z, g.target || 0, 4000);
            this._squeeze = false;
          }
          if (p.path) p.stuck = 0; // walled in: edge through between the houses
          if (!p.path) {
            p.wait = (1.6 + (p.id % 5) * 0.3) * Math.min(6, p.stuck || 1);
            if (g.act === 'work') p.spot = null;
            if (g.act === 'home') {
              shun(this, p, g.target);
              p.wait = 0.2;
            }
          } else {
            p.out = this.startOcc;
            p.inside = false;
          }
        }
        if (p.path && p.pi < p.path.length) {
          const c = p.path[p.pi],
            tx = (c % N) + 0.5,
            tz = ((c / N) | 0) + 0.5;
          // the road may have flooded since we set out
          this._squeeze = p.squeeze;
          this.startOcc = p.out;
          const shut = this.passCost(c, null, g.target || 0) < 0;
          this._squeeze = false;
          if (shut) {
            p.path = null;
            p.wait = 0.5;
            p.moving = false;
          } else {
            const dx = tx - p.x,
              dz = tz - p.z,
              l = Math.hypot(dx, dz) || 1;
            const head = now.wind > 45 ? 1 - Math.min(0.45, (now.wind - 45) / 160) : 1;
            const v =
              (this.bell && this.siren ? 5.2 : this.bell || g.act === 'play' ? 4.2 : 3.1) *
              (p.trait === 'quick' ? 1.2 : 1) *
              (old(p, this.t) ? 0.8 : ageOf(p, this.t) < 8 ? 0.75 : 1) *
              (d > 0.1 ? 0.55 : 1) *
              (this.snow > 0.3 && !(this.known.plough && this.road[i]) ? (this.known.shoes ? 0.95 : 0.75) : 1) *
              (this.ice > 0.3 ? 0.7 : 1) *
              (o ? 1 : this.pace(i)) *
              head *
              (p.hp < 0.5 ? 0.75 : 1);
            const m = Math.min(l, v * dt);
            p.x += (dx / l) * m;
            p.z += (dz / l) * m;
            p.face = Math.atan2(dx, dz);
            p.moving = true;
            if (l - m < 0.12) {
              p.pi++;
              if (!this.occ[c] && g.act !== 'forage' && g.act !== 'idle' && g.act !== 'play' && this.snow < 0.2)
                this.tread[c] += 1 + 0.8 * this.mud;
            } // soft ground wears sooner
          }
        } else {
          p.moving = false;
          if (p.path && p.pi >= p.path.length) {
            p.path = null;
            p.wait = 0.4;
          }
        }
      }
      p.y += (gy - p.y) * Math.min(1, dt * 12);
      if (Math.abs(p.y - gy) > 3) p.y = gy;
    }
    if (this.people.some(p => p.dead)) {
      for (const p of this.people)
        if (p.dead) {
          inherit(this, p);
          this.emit('died', { p });
        }
      this.people = this.people.filter(p => !p.dead);
      if (!this.people.length && !this.over) {
        this.over = true;
        this.emit('over', {});
      }
    }
  }

  // ---------------------------------------------------------------- trade
  refreshOffers(f) {
    const def = FOLK.find(q => q.id === f.id),
      r = this.rng;
    f.offers = [];
    const swing = f.rel * 0.35 + 0.75;
    const scarce = { flood: 'food', drought: 'food', storm: 'wood', fine: null }[f.mood];
    const make = (give, get, size) => {
      const worth = size * RATE[get];
      let a = worth / RATE[give] / swing;
      if (give === scarce) a *= 0.62; // they need this badly: good price for you
      if (get === scarce) a *= 1.7;
      return { give, get, a: Math.max(2, Math.round(a)), b: size, used: false };
    };
    const big = 1 + this.era * 0.5;
    const pick = k =>
      Math.round(
        { food: 26, wood: 24, stone: 14, cloth: 9 }[k] *
          big *
          (f.live ? 0.55 + 0.65 * (f.plenty ?? 0.7) : 1) *
          r.range(0.8, 1.25),
      );
    f.offers.push(make(def.wants[0], def.gives[0], pick(def.gives[0])));
    f.offers.push(make(def.wants[1], def.gives[0], pick(def.gives[0])));
    f.offers.push(make(scarce && def.wants.includes(scarce) ? scarce : r.pick(def.wants), def.gives[1], pick(def.gives[1])));
    // once there are kilns and furnaces, everyone wants what comes out of them
    const made = ['brick', 'iron'].filter(k => this.res[k] >= 6 || this.count(k === 'iron' ? 'furnace' : 'kiln'));
    if (made.length) {
      const k = r.pick(made),
        get = r.pick(def.gives),
        n = k === 'iron' ? r.int(3, 6) : r.int(8, 14);
      f.offers.push({
        give: k,
        get,
        a: Math.round(n * big),
        b: Math.round((n * big * RATE[k] * swing) / RATE[get]),
        used: false,
      });
    }
    if (this.known.coin) {
      // coin buys and sells what no swap would
      const L = [...RES, ...GOODS].filter(k => k !== 'coin'),
        much = L.sort((a, b) => this.res[b] * RATE[b] - this.res[a] * RATE[a])[r.int(0, 1)],
        few = this.era > 0 && r.chance(0.5) ? r.pick(['brick', 'iron']) : r.pick(def.gives),
        n = Math.round(30 * big * r.range(0.8, 1.25));
      f.offers.push(make(much, 'coin', Math.round(n / RATE.coin)));
      f.offers.push({
        give: 'coin',
        get: few,
        a: Math.round(n / RATE.coin),
        b: Math.max(1, Math.round((n * swing) / RATE[few] / (def.gives.includes(few) ? 1 : 1.4))),
        used: false,
      });
    }
    f.offerT = this.t + 3;
  }

  exitFor(f) {
    return this.exitTo(whither(this, f.id).side);
  }
  exitTo(side) {
    const e = this.terrain.exits[side],
      h = this.center(this.hearth);
    return this.findPath(h.x, h.z, e[0], e[1]) ? e : null;
  }

  sendCaravan(f, offer, gift = null) {
    const market = this.buildings.find(b => b.kind === 'market' && b.prog >= 1);
    if (!market) return 'You need a market first';
    const k = gift ? gift.res : offer.give,
      n = gift ? gift.n : offer.a;
    if (this.res[k] < n) return `Not enough ${k}`;
    const free = this.people
      .filter(p => !p.trip && p.hp > 0.5 && grown(p, this.t))
      .sort((a, b) => (a.job ? 1 : 0) - (b.job ? 1 : 0));
    if (free.length < 3) return 'Nobody can be spared';
    if (this.caravans.filter(c => !c.war).length >= 1 + this.era) return 'All your carriers are on the road';
    const rail = railTo(this, f.id),
      st = rail && stokeTrain(this) && office(this, 'rail'),
      e = st ? [st.x + 2.5, st.z + st.d - 0.5] : this.exitFor(f); // by train where there is one, with coal for the journey
    if (!e) return whither(this, f.id).side === 'east' ? 'No way across the river. Build a bridge.' : 'The road is cut off';
    this.res[k] -= n;
    if (offer) offer.used = true;
    if (f.live) f.plenty = clamp((f.plenty ?? 0.7) + (gift ? 0.18 : -0.03)); // what they part with is gone from their stores, and what you give fills them
    const c = {
      id: this.nextId++,
      to: f.id,
      phase: 'out',
      ex: e[0],
      ez: e[1],
      back: 0,
      rail: st ? st.id : 0,
      load: gift ? null : { res: offer.get, n: Math.round(offer.b * (st ? HAUL : 1)) },
      gift: !!gift,
      held: 0,
      risk: 0,
    };
    this.caravans.push(c);
    for (const p of free.slice(0, 2)) {
      p.trip = c.id;
      p.job = 0;
      p.at = '';
      p.path = null;
      p.goalKey = '';
    }
    this.say(`${st ? 'Goods go by train to' : 'A caravan sets out for'} ${FOLK.find(q => q.id === f.id).name}`, 'info');
    return '';
  }

  caravanStep(p) {
    const c = this.caravans.find(q => q.id === p.trip);
    if (!c || p.goalKey !== 'trip' + c.phase) return; // still minding the last leg
    if (c.phase === 'out') {
      p.away = true;
      p.inside = true;
      const all = this.people.filter(q => q.trip === c.id);
      if (all.every(q => q.away)) {
        c.phase = 'away';
        c.back = this.t + (c.far || whither(this, c.to)).days * (c.rail ? HASTE : 1);
        c.gone = this.t;
        if (c.rail) {
          const l = railTo(this, c.to);
          if (l) depart(this, l);
        }
      }
    } else if (c.phase === 'home') {
      p.trip = 0;
      p.at = '';
      p.goalKey = '';
      if (!this.people.some(q => q.trip === c.id)) this.finishCaravan(c);
    }
  }

  updateCaravans(dt) {
    const now = this.weather.now;
    for (const c of [...this.caravans]) {
      const crew = this.people.filter(p => p.trip === c.id),
        def = c.far || whither(this, c.to),
        f = this.folk.find(q => q.id === c.to);
      if (!crew.length) {
        this.caravans.splice(this.caravans.indexOf(c), 1);
        if (!c.war) this.say(`${c.call ? 'The envoy' : 'The caravan'} to ${def.name} is lost`, 'bad');
        continue;
      }
      if (c.phase === 'away') {
        // Bad weather on the road holds them up and can cost part of the load.
        const line = c.rail && (this.lines || []).find(l => l.kind === 'rail' && l.to === c.to),
          rough = c.rail ? !!line?.why : now.wind > 70 || now.snow > 0.5 || now.rain > 0.7;
        if (rough) {
          c.back += dt * 0.7;
          c.held += dt;
          if (c.held > 0.15 && !c.told) {
            c.told = true;
            this.say(
              c.rail
                ? `The train to ${def.name} is held up: ${line?.why}`
                : `${c.war ? 'The march on' : c.call ? 'The envoy to' : 'Caravan to'} ${def.name} is holed up by the weather`,
              'warn',
            );
          }
        }
        if (this.t >= c.back && !(c.call && this.movers)) {
          if (c.war) {
            battle(this, c, crew);
            if (crew.every(p => p.dead)) continue;
          }
          c.phase = 'home';
          if (c.rail && line) depart(this, line, true);
          if (c.call) c.call.at = [c.ex, c.ez]; // whoever agreed is a few steps behind
          const h = this.center(this.hearth);
          for (const p of crew) {
            p.away = false;
            p.inside = false;
            p.x = c.ex;
            p.z = c.ez;
            p.goalKey = '';
            p.y = this.ground(p.x, p.z);
          }
          c.ex = h.x;
          c.ez = h.z;
          if (c.load && c.held > 0.2 && !this.siren) {
            const lost = Math.round(c.load.n * Math.min(0.4, c.held * 0.6));
            c.load.n -= lost;
            if (lost > 0) this.say(`The storm cost the caravan ${lost} ${c.load.res}`, 'warn');
          }
          if (!c.war && !c.call)
            (this.stats.trades++,
              (f.rel = clamp(f.rel + (c.gift ? 0.2 : 0.07))),
              (f.met = true),
              c.rail && (this.stats.trains = (this.stats.trains || 0) + 1));
        }
      }
    }
  }
  finishCaravan(c) {
    this.caravans.splice(this.caravans.indexOf(c), 1);
    if (c.war) {
      for (const k in c.spoils || {}) this.gain(k, c.spoils[k]);
      this.say(
        c.spoils
          ? `The guard is home with ${Object.entries(c.spoils)
              .map(([k, n]) => `${n} ${k}`)
              .join(', ')}`
          : 'The guard is home, with nothing to show',
        c.spoils ? 'good' : 'warn',
      );
      this.assignJobs();
      return;
    }
    if (c.call) return this.assignJobs();
    const def = FOLK.find(f => f.id === c.to);
    if (c.load) {
      this.gain(c.load.res, c.load.n);
      this.say(`The caravan is home from ${def.name} with ${c.load.n} ${c.load.res}`, 'good');
    } else {
      this.lore += 3;
      this.spirit = clamp(this.spirit + 0.08);
      this.say(`${def.name} will not forget your help. They shared their lore.`, 'good');
    }
    this.emit('trade', { c });
  }

  /** Word reaches you of how things stand with a neighbour. */
  hear(f, mood) {
    const was = f.mood;
    f.mood = mood;
    f.offerT = 0;
    if (mood !== was && f.met && this.count('market'))
      this.say(
        `Word from ${FOLK.find(q => q.id === f.id).name}: ${{ drought: 'their wells are dry', flood: 'floodwater stands in their fields', storm: 'a storm has torn their roofs', fine: 'they have mended what was broken' }[mood]}`,
        'info',
      );
  }
  updateFolk() {
    const r = this.rng,
      se = this.season;
    for (const f of this.folk) {
      if (f.gone) continue;
      if (this.t > f.moodT && !f.live) {
        f.moodT = this.t + r.range(3, 6);
        const mood = r.chance(0.42)
          ? r.pick(se === 1 ? ['drought', 'storm'] : se === 3 ? ['storm'] : ['flood', 'storm', 'flood'])
          : 'fine';
        this.hear(f, mood);
      }
      if (this.t > f.offerT) this.refreshOffers(f);
    }
    if (this.count('market') && !this.request && this.t > this.requestT && !this.danger()) {
      const met = this.folk.filter(q => q.met && !q.gone),
        need = met.filter(q => q.mood !== 'fine'),
        f = r.pick(need.length ? need : met.length ? met : this.folk);
      const res = r.pick(['food', 'wood']),
        n = Math.round(r.range(12, 22) * (1 + this.era * 0.4));
      const why = {
        flood: 'The river took our stores.',
        drought: 'Nothing grows here this season.',
        storm: 'The wind took our roofs.',
        fine: 'A hard month behind us.',
      }[f.mood];
      this.request = { id: f.id, res, n, until: this.t + 1.5, why };
      this.requestT = this.t + r.range(5, 9);
      this.emit('request', this.request);
    }
    if (this.request && this.t > this.request.until) {
      const f = this.folk.find(q => q.id === this.request.id);
      f.rel = clamp(f.rel - 0.04);
      this.request = null;
    }
  }

  // ---------------------------------------------------------------- weather damage
  shelterAt(x, z) {
    // Trees upwind break the wind.
    const dir = this.weather.now.dir,
      ux = -Math.cos(dir),
      uz = -Math.sin(dir);
    let n = 0;
    for (let k = 2; k <= 9; k++)
      for (let s = -2; s <= 2; s++) {
        const a = Math.round(x + ux * k - uz * s),
          b = Math.round(z + uz * k + ux * s);
        if (inside(a, b)) {
          const t = this.treeAt.get(idx(a, b));
          if (t && t.alive) n += canopy(t) + (t.dead ? 0.15 : 0);
        }
      }
    return Math.min(0.32, n * 0.035);
  }

  // ---------------------------------------------------------------- structure
  // Every building stands on three things. The roof goes first in wind, hail and ice; water rots
  // walls; a current scours footings. Lose the walls or the footings and it comes down.
  batter(b, part, n, cause) {
    if (b.kind === 'hearth') n *= 0.12;
    if (part === 'roof' && b.kind !== 'bridge') {
      const had = b.roof;
      b.roof -= n;
      if (b.roof < 0) {
        b.wall += b.roof * 0.5;
        b.roof = 0;
      }
      if (had > 0.08 && b.roof <= 0.08 && b.kind !== 'hearth') {
        this.emit('roofoff', { b, cause });
        if (!this.warned.roof || this.t - this.warned.roof > 0.25) {
          this.warned.roof = this.t;
          const P = PARTS[b.kind];
          this.say(
            `${P ? P[0] : 'Roof'} gone: ${BUILD[b.kind].name.toLowerCase()}. ${P ? '' : 'The walls are next.'}`.trim(),
            'bad',
            this.center(b),
          );
        }
      }
    } else b[part] -= n;
    this.sum(b);
  }
  sum(b) {
    if (b.kind === 'dam') {
      b.base = clamp(b.base);
      b.hp = b.base;
      return;
    }
    b.roof = clamp(b.roof);
    b.wall = clamp(b.wall);
    b.base = clamp(b.base);
    b.hp = b.kind === 'bridge' ? b.base : Math.min(0.3 * b.roof + 0.4 * b.wall + 0.3 * b.base, 0.15 + b.wall, 0.15 + b.base);
  }
  mendParts(b, n) {
    for (const k of ['base', 'wall', 'roof']) {
      const m = Math.min(1 - b[k], n * 2.4);
      b[k] += m;
      n -= m / 2.4;
    }
    this.sum(b);
    if (b.hp > 0.995) b.roof = b.wall = b.base = b.hp = 1;
  }
  /** Bring down whatever can no longer stand. */
  settle(b, cause) {
    if (!this.buildings.includes(b) || (b.wall > 0 && b.base > 0)) return;
    const def = BUILD[b.kind],
      c = this.center(b),
      rep = this.report;
    if (b.kind === 'hearth') {
      b.wall = Math.max(b.wall, 0.1);
      b.base = Math.max(b.base, 0.1);
      this.sum(b);
      return;
    }
    if (b.lv > 0 && b.base > 0) {
      b.lv--;
      b.wall = 0.55;
      b.roof = 0.15;
      this.sum(b);
      b.want = Math.min(b.want, crew(b));
      if (rep) rep.lost.push('a floor of a ' + def.name.toLowerCase());
      this.say(`The top floor of a ${def.name.toLowerCase()} is gone`, 'bad', c);
      this.emit('damaged', { b, cause });
      this.assignJobs();
      return;
    }
    if (rep) rep.lost.push(def.name);
    const how =
      {
        flood: b.base <= 0 ? 'undermined by the current and lost' : 'washed away',
        hail: 'beaten down by hail',
        ice: 'crushed under the ice',
        twister: 'torn apart by the twister',
        fire: 'burned down',
        raid: 'broken down by raiders',
        slide: 'buried by a landslide',
      }[cause] || 'torn down by the wind';
    this.say(`${def.name} ${how}`, 'bad', c);
    for (const p of this.people)
      if (p.inside && Math.hypot(p.x - c.x, p.z - c.z) < 3) {
        p.inside = false;
        p.goalKey = '';
        this.hurt(p, 0.2 + this.rng.range(0, 0.35), cause === 'flood' ? 'flood' : cause === 'fire' ? 'fire' : 'wind');
      }
    if (cause !== 'fire' && cause !== 'flood' && cause !== 'raid' && cause !== 'slide')
      for (const k of ['wood', 'stone']) this.gain(k, Math.floor((def.cost[k] || 0) * 0.4)); // salvage
    this.emit('wrecked', { b, cause });
    this.remove(b, 'wrecked');
  }

  weatherDamage(dt) {
    const now = this.weather.now,
      gust = this.weather.gust,
      r = this.rng,
      rep = this.report;
    const cells = this.weather.cells || [];
    for (const b of [...this.buildings]) {
      const def = BUILD[b.kind],
        c = this.center(b);
      const before = b.hp,
        solid = b.prog >= 1;
      let cause = '';
      const hit = (part, n, why) => {
        if (n > 0 && solid) {
          cause = why;
          this.batter(b, part, n, why);
        }
      };
      b.barred = this.bell && !!this.known.shutter && shutters(b.kind);
      if (!LOW.includes(b.kind)) {
        const tw = this.weather.twistAt(c.x, c.z),
          g = gust * (1 - this.shelterAt(c.x, c.z)) * (1 + 0.012 * Math.max(0, b.y - 9)) + tw;
        const over = g - resist(b);
        if (b.kind !== 'bridge') {
          if (over > 0) hit('roof', Math.pow(over / 28, 1.3) * 3.4 * dt * (tw > 40 ? 3 : 1), tw > 40 ? 'twister' : 'wind');
          // with the roof gone the wind gets inside and works on the walls
          if (b.roof < 0.2)
            hit('wall', (Math.max(0, g - resist(b) * 0.6) / 28) * 2.2 * dt * (tw > 40 ? 3 : 1), tw > 40 ? 'twister' : 'wind');
          const hail = this.weather.hailAt(c.x, c.z, now, cells),
            proof = hailproof(b);
          if (hail > proof) hit('roof', (hail - proof) * 2.6 * dt, 'hail');
          if (this.ice > 0.5) hit('roof', (this.ice - 0.5) * 2.4 * dt * (b.brace ? 0.5 : 1), 'ice');
        } else if (tw > 60) hit('base', (tw / 60) * 2 * dt, 'twister');
      } else if (b.kind === 'field') {
        const tw = this.weather.twistAt(c.x, c.z);
        if (tw > 60) b.health = Math.max(0, b.health - (tw / 60) * 6 * dt);
      }
      const wet = this.floodIn(b);
      b.flood = wet;
      if (b.kind === 'bridge') {
        if (wet > 0) hit('base', (0.25 + this.water.speed(idx((b.x + b.w / 2) | 0, b.z)) * 0.35) * wet * 3 * dt, 'flood');
      } else if (!LOW.includes(b.kind) && b.kind !== 'link') {
        // still water rots the walls; a current digs the footings out from under them
        let v = 0,
          deep = 0;
        for (const [x, z] of [
          [b.x - 1, b.z - 1],
          [b.x + b.w, b.z - 1],
          [b.x - 1, b.z + b.d],
          [b.x + b.w, b.z + b.d],
        ])
          if (inside(x, z)) {
            const i = idx(x, z);
            if (this.water.h[i] > 0.12) {
              v = Math.max(v, this.water.speed(i));
              deep = Math.max(deep, this.water.h[i]);
            }
          }
        if (deep)
          hit(
            'base',
            Math.max(0, v - 0.35) * Math.min(1.2, deep) * 2.6 * dt * (b.foot ? 0.3 : 1) * (b.stilts ? 0.5 : def.floats ? 0.3 : 1),
            'flood',
          );
        if (wet > 0.04) {
          hit(
            'wall',
            wet * (0.6 + v) * 2.4 * dt * (b.foot ? 0.6 : 1) * (def.rot ?? 1) * (b.kind === 'furnace' && b.lit > 0.3 ? 3 : 1),
            'flood',
          );
          if (b.kind === 'furnace' && b.lit > 0.3) {
            b.lit = 0;
            this.say('Floodwater hit the hot furnace and cracked it', 'bad', c);
          }
          if (def.cap && wet > 0.1) {
            const lose = this.res.food * (1 - this.kept) * Math.min(0.9, wet * 2.2) * dt * 1.6;
            this.res.food -= lose;
            if (rep) rep.food += lose;
            if (!b.toldWet) {
              b.toldWet = true;
              this.say('Floodwater is in the storehouse. Food is spoiling!', 'bad', c);
            }
          }
          if (!b.toldFlood) {
            b.toldFlood = true;
            this.emit('flooded', { b });
          }
        } else if (wet <= 0) b.toldWet = b.toldFlood = false;
        // rain through an open roof ruins what is stored
        if (def.cap && b.roof < 0.3 && now.rain > 0.1) this.res.food -= this.res.food * now.rain * 0.25 * dt;
      }
      if (cause) {
        if (rep) rep.dmg += Math.max(0, before - b.hp) * 1.6;
        if (Math.floor(before * 12) !== Math.floor(b.hp * 12)) this.emit('damaged', { b, cause });
        this.settle(b, cause);
      }
    }
    // days of deep cold on end get into walls and bones
    this.bitter = clamp((this.bitter || 0) + (now.temp < -7 ? 1 : -0.8) * dt, 0, 5);
    // people caught outside
    for (const p of this.people) {
      if (p.inside || p.away) continue;
      const hail = this.weather.hailAt(p.x, p.z, now, cells);
      if (hail > 1.4) this.hurt(p, (hail - 1.2) * 0.55 * dt * 1.4, 'hail');
      if (gust > 98) this.hurt(p, (gust - 98) * 0.02 * dt, 'wind');
      const tw = this.weather.twistAt(p.x, p.z);
      if (tw > 70) this.hurt(p, (tw / 100) * 6 * dt, 'wind');
      if (now.temp < -4) this.hurt(p, (-4 - now.temp) * 0.012 * dt * (1 + gust / 60) * (1 + 0.7 * this.bitter), 'cold');
    }
    snap(this, dt);
    // ice brings limbs and whole trees down; a twister cuts a lane through them
    const T = this.weather.twister;
    if (this.ice > 0.6 || T)
      for (const t of this.trees)
        if (t.alive && !t.fall && t.size > 0.4) {
          if (
            (T && this.weather.twistAt(t.x, t.z) > 85 && r.next() < 40 * dt) ||
            (this.ice > 0.6 && r.next() < (this.ice - 0.6) * 0.35 * dt)
          ) {
            t.fall = 0.001;
            t.dir = T ? Math.atan2(t.z - T.z, t.x - T.x) + 1.4 : r.range(0, 6);
            if (rep) rep.trees++;
            this.emit('treefall', { t });
          }
        }
    // trees go over
    if (gust > 82) {
      const p = Math.pow((gust - 78) / 40, 2) * 0.16 * dt;
      for (const t of this.trees)
        if (t.alive && !t.fall && t.size > 0.5 && r.next() < p * (t.dead ? 3 : 1)) {
          t.fall = 0.001;
          t.dir = now.dir;
          if (rep) rep.trees++;
          this.emit('treefall', { t });
        }
    }
    // lightning
    if (now.bolt > 0.05 && r.next() < now.bolt * dt * 46) this.strike();
  }

  strike(at = null) {
    const r = this.rng,
      cells = this.weather.cells || [];
    let best = null,
      bh = -1;
    for (let k = 0; k < 7; k++) {
      let x = r.range(2, N - 2),
        z = r.range(2, N - 2);
      if (cells.length && r.chance(0.8)) {
        const c = r.pick(cells);
        x = clamp(c.x + r.range(-40, 40), 2, N - 3);
        z = clamp(c.z + r.range(-40, 40), 2, N - 3);
      }
      const i = idx(x | 0, z | 0),
        t = this.treeAt.get(i),
        b = this.occ[i] ? this.bmap.get(this.occ[i]) : null;
      const h = this.ground(x, z) + (t && t.alive ? 4 * t.size : 0) + (b ? 3 : 0) + r.range(0, 5);
      if (h > bh) {
        bh = h;
        best = { x: (x | 0) + 0.5, z: (z | 0) + 0.5, t, b, y: this.terrain.bed[i] };
      }
    }
    if (at) best = at;
    // an iron rod takes the strike and leads it into the ground
    const rod = this.buildings.find(
      b => b.kind === 'rod' && b.prog >= 1 && Math.hypot(b.x + 0.5 - best.x, b.z + 0.5 - best.z) < 18,
    );
    if (rod) {
      this.stats.rod = (this.stats.rod || 0) + 1;
      this.emit('bolt', { x: rod.x + 0.5, z: rod.z + 0.5, y: rod.y + 4.6, rod: true });
      if (this.warned.rod !== Math.floor(this.t)) {
        this.warned.rod = Math.floor(this.t);
        this.say('The rod took a lightning strike', 'good', { x: rod.x, z: rod.z });
      }
      return;
    }
    this.emit('bolt', best);
    const dry = 1 - this.water.soil[idx(best.x | 0, best.z | 0)];
    if (best.t && best.t.alive) {
      if (r.chance(0.25 + dry * 0.5)) this.ignite({ t: best.t, x: best.x, z: best.z });
      else if (r.chance(0.5)) {
        best.t.fall = 0.001;
        best.t.dir = r.range(0, 6);
      }
    }
    if (best.b && !LOW.includes(best.b.kind) && best.b.prog >= 1) {
      this.batter(best.b, 'roof', 0.4, 'fire');
      this.emit('damaged', { b: best.b, cause: 'fire' });
      if (r.chance(0.55)) {
        this.ignite({ b: best.b, x: best.x, z: best.z });
        this.say(`Lightning set the ${BUILD[best.b.kind].name.toLowerCase()} alight!`, 'bad', best);
      }
    }
    for (const p of this.people) if (!p.inside && Math.hypot(p.x - best.x, p.z - best.z) < 1.8) this.hurt(p, 0.75, 'bolt');
  }

  ignite(f) {
    if (this.fires.length > 28) return;
    if (f.b && BUILD[f.b.kind].fire !== undefined && !this.rng.chance(BUILD[f.b.kind].fire)) return; // brick, turf and iron seldom catch
    if (this.fires.some(q => (f.b && q.b === f.b) || (f.t && q.t === f.t))) return;
    this.fires.push({ ...f, life: 0.22, heat: 0.3 });
    this.emit('fire', f);
  }

  updateFires(dt) {
    const now = this.weather.now,
      r = this.rng;
    for (const f of [...this.fires]) {
      const i = idx(clamp(f.x | 0, 0, N - 1), clamp(f.z | 0, 0, N - 1));
      const wet = now.rain * 9 + now.snow * 5 + (this.water.h[i] > 0.2 ? 20 : 0);
      let crew = 0;
      if (f.b) for (const p of this.people) if (p.at === 'douse' && Math.hypot(p.x - f.x, p.z - f.z) < 5) crew++;
      const tank = this.buildings.find(
        b => b.kind === 'cistern' && b.water > 0.02 && Math.hypot(b.x + 1 - f.x, b.z + 1 - f.z) < 14,
      ); // buckets from the cistern
      if (tank) tank.water = Math.max(0, tank.water - 0.5 * dt);
      f.heat = clamp(f.heat + (2.6 - wet - crew * (tank ? 4.4 : 2.2) - (tank ? 1 : 0) - hoses(this, f)) * dt * 2, 0, 1);
      if (f.b) {
        f.life = 1;
        if (!this.buildings.includes(f.b)) f.heat = 0;
        else {
          this.batter(f.b, 'roof', f.heat * 3 * dt, 'fire');
          this.batter(f.b, 'wall', f.heat * 1.7 * dt, 'fire');
          this.settle(f.b, 'fire');
          if (!this.buildings.includes(f.b)) f.heat = 0;
          else if (f.b.row && f.heat > 0.5 && r.chance(1.6 * f.heat * dt)) {
            const n = f.b.row.map(q => q && this.bmap.get(q[0])).filter(q => q && this.buildings.includes(q));
            if (n.length) {
              const q = n[r.int(0, n.length - 1)],
                c = this.center(q);
              this.ignite({ b: q, x: c.x, z: c.z });
            }
          }
        } // through the shared wall
      } else f.life -= dt * f.heat;
      if (f.t && f.life <= 0) f.heat = 0;
      if (f.heat <= 0) {
        this.fires.splice(this.fires.indexOf(f), 1);
        if (f.b) this.emit('changed', { b: f.b });
        else if (f.t) scorch(this, f.t, f.life);
        continue;
      }
      // sparks jump downwind when the land is dry
      const dry = 1 - this.water.soil[i];
      if (r.next() < f.heat * dt * dry * dry * (3 + this.weather.gust * 0.12)) {
        const a = now.dir + r.range(-0.8, 0.8),
          d = r.range(1, 3.5 + this.weather.gust * 0.03);
        const x = Math.floor(f.x + Math.cos(a) * d),
          z = Math.floor(f.z + Math.sin(a) * d);
        if (inside(x, z)) {
          const t = this.treeAt.get(idx(x, z)),
            b = this.occ[idx(x, z)] && this.bmap.get(this.occ[idx(x, z)]);
          if (t && t.alive && !(t.char > 0.6)) this.ignite({ t, x: x + 0.5, z: z + 0.5 });
          else if (b && !LOW.includes(b.kind) && b.kind !== 'hearth' && r.chance(0.4)) this.ignite({ b, x: x + 0.5, z: z + 0.5 });
        }
      }
    }
  }

  // ---------------------------------------------------------------- economy
  economy(dt) {
    const now = this.weather.now,
      tools = this.tools,
      r = this.rng;
    const cells = this.weather.cells || [];
    const mood = 0.65 + this.spirit * 0.5;
    const bad = clamp(
      1 -
        Math.max(0, this.weather.gust - 40) / 80 -
        now.rain * 0.3 -
        now.snow * 0.35 -
        now.dust * 0.45 -
        Math.min(0.3, (this.ice || 0) * 0.3),
      0.15,
      1,
    );
    const worst = this.weather.extremeNow(this.t);
    if (worst && this.warned.great !== worst.id && this.t > (worst.fr ? passing(worst) + 0.12 : worst.t0 + 0.35)) {
      this.warned.great = this.warned.dome = worst.id;
      this.stats.extremes = (this.stats.extremes || 0) + 1;
      this.say(GREAT[worst.type].say, 'bad', { sky: worst.fr ? 'front' : 'storm' });
    }
    const spell = this.weather.heatSpell(this.t);
    if (spell && this.warned.dome !== spell.id && this.t > spell.t0 + 0.35) {
      this.warned.dome = spell.id;
      this.say('The air stands still. The old folk say this heat will sit here for days.', 'bad');
      this.emit('swelter', {});
    }
    const F = nearest(this.weather.systems, this.t);
    if (F && this.t > passing(F) + 0.09 && this.t > this.began + 0.5 && this.warned.front !== F.id) {
      // tell it once the change can be felt
      this.warned.front = F.id;
      const was = Math.round(F.was ?? now.temp),
        is = Math.round(now.temp),
        cold = F.fr.kind === 'cold';
      if (cold ? was - is > 2 : true)
        this.say(
          cold ? `A cold front has gone over: ${was}° to ${is}° in a few hours` : 'A warm front has gone over. Milder days ahead',
          'info',
          { sky: 'front' },
        );
    } else {
      const ring = now.sky;
      if (ring?.veil > 0.75 && now.cloud < 0.62 && !this.isNight && this.warned.ring !== ring.id) {
        this.warned.ring = ring.id;
        this.say('There is a ring around the sun. Long rain is on its way', 'info', { sky: 'sun' });
      }
      const n = nearest(this.weather.systems, this.t, 0, 0.12);
      if (n) n.was = now.temp;
    }
    this.noon = noonRest(this);
    const open = bad * toil(now.temp); // in the open, with no tree near
    let season = now.temp > 8 ? 1 : now.temp > 1 ? 0.65 : 0.42;
    // builders, diggers, menders
    for (const p of this.people) {
      if (p.at === 'build' && p.goal.b) {
        const b = p.goal.b;
        if (b.prog < 1) {
          b.prog += (dt * 2.6 * tools * mood * open) / BUILD[b.kind].work;
          if (b.prog >= 1) {
            b.prog = 1;
            this.shaftV++;
            this.emit('built', { b });
            this.say(`${BUILD[b.kind].name} finished`, 'good', this.center(b));
            this.assignJobs();
            if (BUILD[b.kind].slots && !this.assigned(b))
              this.say(
                `Nobody works the ${BUILD[b.kind].name.toLowerCase()}. ${this.whyEmpty(b)} Tap it to fill it first`,
                'warn',
                this.center(b),
              );
          }
        } else if (b.hp < 1 && this.res.wood > 0) {
          const fix = Math.min(1 - b.hp, (dt * 0.9 * tools * open) / BUILD[b.kind].work);
          const was = b.hp;
          this.mendParts(b, fix);
          this.res.wood = Math.max(0, this.res.wood - fix * (BUILD[b.kind].cost.wood || 6) * 0.45);
          if (Math.floor(was * 12) !== Math.floor(b.hp * 12) || b.hp >= 1) this.emit('changed', { b });
        }
      } else if (p.at === 'dig' && p.goal.work) {
        const w = p.goal.work;
        if (this.works.includes(w)) {
          w.left -= dt * tools * mood * toil(now.temp) * (this.bell ? 0 : 1);
          if (w.left <= 0 && this.finishWork(w) !== false) {
            this.works.splice(this.works.indexOf(w), 1);
            this.emit('dug', w);
          }
        }
      } else if (p.at === 'forage') {
        this.gain('food', 1.15 * season * open * dt);
        if (r.chance(dt * 0.5)) this.gain('wood', 1);
      } else if (p.at === 'fill' || p.at === 'pour') carry(this, p, dt);
      else if (p.at === 'douse') {
        /* counted in updateFires */
      }
    }
    // workplaces
    for (const b of this.buildings) {
      if (b.prog < 1) continue;
      const n = this.craftAt(b),
        ease = (n && HAULS.includes(b.kind) ? this.haul(b) : 1) * (n && now.temp > 27 ? toil(feltAt(this, b, now.temp)) : 1),
        k = n * tools * mood * dt * ease,
        eff = (b.flood > 0.1 ? 0 : 1) * (0.4 + 0.6 * b.hp);
      if (b.kind === 'lumber') {
        b.idle = !this.nearestTree(b);
        if (!b.idle && k) {
          b.cut = (b.cut || 0) + k * (has(this, 'woods') ? 27 : 32) * bad * eff;
          if (b.cut >= 8) {
            b.cut -= 8;
            const log = 8 + Math.round(8 * this.sawing);
            const p = this.people.find(q => q.job === b.id && q.at === 'work' && q.spot && q.spot.alive);
            if (p) {
              const t = p.spot;
              t.fall = 0.001;
              t.dir = p.face;
              t.cut = true;
              leaveStump(this, t);
              p.sow = Math.min(4, (p.sow || 0) + 2);
              p.spot = null;
              p.goalKey = '';
              this.gain('wood', log);
              this.emit('treefall', { t, cut: true });
              this.emit('gain', { res: 'wood', n: log, x: t.x, z: t.z });
            }
          }
        }
      } else if (b.kind === 'quarry') {
        b.cut = (b.cut || 0) + k * 8 * bad * eff * (1 + 0.5 * (b.drive || 0));
        if (b.cut >= 2) {
          b.cut -= 2;
          this.gain('stone', 2);
          const c = this.center(b);
          this.emit('gain', { res: 'stone', n: 2, x: c.x, z: c.z });
        }
      } else if (b.kind === 'fisher') {
        const high = clamp((this.weather.discharge - 16) / 22),
          ice = now.temp < -3 ? 0.45 : 1;
        b.eff = eff * bad * (1 - 0.8 * high) * ice;
        b.foul = taint(b, this.buildings, q => this.assigned(q), this.weather.discharge);
        this.gain('food', k * 4.6 * b.eff * catchIn(b.foul));
      } else if (b.kind === 'weaver') this.gain('cloth', k * 2.6 * eff * (1 + 0.8 * (b.drive || 0)));
      else if (b.kind === 'sky') this.lore += k * 0.75;
      else if (b.kind === 'armoury') {
        b.lack = this.res.iron < 2 ? 'iron' : this.res.wood < 6 ? 'wood' : '';
        b.full = this.arms >= this.buildings.reduce((s, q) => s + (q.kind === 'guard' ? crew(q) : 0), 0);
        if (n && !b.lack && !b.full) {
          const m = k * 3 * eff * (1 + 0.6 * (b.drive || 0));
          this.res.iron -= 2 * m;
          this.res.wood -= m;
          this.arms += m;
        }
      } else if (crafts(this, b, dt, n, k, eff, cells)) {
        /* crafts.js */
      } else if (this.industry(b, dt, n, k, eff, bad)) {
        /* fires, pits and shafts look after themselves */
      } else if (b.kind === 'fold') this.herd(b, dt, n * tools * ease, cells);
      else if (b.kind === 'field') this.growField(b, dt, n * tools * ease, cells);
    }
    this.lakeful = stored(this.buildings);
    salt(this, dt);
    if (this.fleet?.length) fleet(this, dt);
    festival(this);
    kin(this, dt);
    nicknames(this);
    this.sharp = Math.max(0, (this.sharp || 0) - dt);
    fair(this, dt);
    rents(this, dt);
    {
      const H = this.buildings.filter(b => BUILD[b.kind].house && b.prog >= 1);
      this.lit =
        H.length && this.buildings.some(b => b.on) ? H.filter(b => litAt(this, b.x + 1.5, b.z + 1.5)).length / H.length : 0;
    }
    this.minds(dt);
    this.turnShafts(dt);
    share(this, dt);
    this.siren = onAir(this);
    this.breathe(dt);
    this.livingLand(dt);
    // stomachs, hearth fires and spoilage
    const bread = breadOf(this.buildings);
    this.lean = ration(this.foodDays);
    const mouths = this.mouths,
      eat = (mouths - Math.min(mouths, bread) / 3) * dt * 0.78 * this.lean * mouthful(this);
    feast(this);
    if (this.lean < 0.85 && !this.warned.lean) {
      this.warned.lean = true;
      this.say('Food is low. Everyone eats less to make it last', 'warn');
    } else if (this.lean >= 1) this.warned.lean = false;
    this.res.food -= eat;
    this.starving = this.res.food <= 0;
    if (this.starving) this.res.food = 0;
    this.res.food -=
      this.res.food * (1 - 0.7 * this.kept) * dt * (this.known.smoke ? 0.006 : 0.018) * spoil(now.temp, this.buildings);
    const chill = Math.max(0, 7 - now.temp);
    let burn =
      this.pop * chill * 0.017 * dt * (1 + 0.3 * (this.bitter || 0)) * (1 - this.warmth) +
      (this.known.boil ? this.pop * 0.012 * dt : 0);
    if (this.res.coal > 5) {
      const c = burn * 0.75;
      this.res.coal -= c / COAL;
      burn -= c;
    } // coal in the hearths, with a little wood to light it
    this.cold = burn > 0 && this.res.wood < burn;
    this.res.wood = Math.max(0, this.res.wood - burn);
    const healers = this.buildings.reduce((m, b) => (b.kind === 'healer' && b.prog >= 1 ? Math.max(m, this.craftAt(b)) : m), 0),
      kindly = Math.min(0.05, (this.people.reduce((n, p) => n + (p.trait === 'kind'), 0) / Math.max(1, this.pop)) * 0.25);
    for (const p of this.people) {
      if (this.starving) this.hurt(p, (0.06 + (p.id % 7) * 0.03) * dt, 'hunger');
      if (this.cold && now.temp < 2) this.hurt(p, (0.2 + 0.03 * Math.max(0, -8 - now.temp)) * dt, 'cold');
      if ((!p.home || (this.bmap.get(p.home)?.roof ?? 1) < 0.25) && this.isNight && (now.temp < 4 || now.rain > 0.3))
        this.hurt(p, 0.35 * dt, 'cold');
      if (!this.starving && p.hp < 1 && !p.swept && !(p.sick > 0))
        p.hp = Math.min(
          1,
          p.hp +
            (0.35 + 0.45 * Math.min(2, healers)) *
              mending(this) *
              dt *
              (p.inside ? 1.5 : 1) *
              (1 - 0.6 * smooth(0.3, 0.9, this.bmap.get(p.home)?.smoke || this.haze || 0)),
        );
    }
    // spirit drifts toward how life feels
    const homeless = this.people.filter(p => !p.home).length / Math.max(1, this.pop);
    let want =
      0.62 +
      (this.res.food > this.pop * 4 ? 0.12 : this.res.food < this.pop ? -0.3 : 0) -
      homeless * 0.4 -
      0.25 * (1 - (this.lean ?? 1)) -
      (this.cold ? 0.2 : 0) +
      (healers ? 0.06 : 0) +
      cheer(this.buildings, now.temp) +
      0.08 * (this.bustle || 0) +
      0.05 * (this.lit || 0) +
      kindly +
      Math.min(5, this.era) * 0.03 -
      0.16 * (this.sooty || 0);
    if (this.bell && !this.danger()) want -= 0.25; // a bell with no storm frays nerves
    want = Math.min(1, want + comfort(this) + (this.siren ? 0.04 : 0)) + temper(this) + (this.rentMood || 0); // laws are felt even where life is good
    this.spirit = clamp(this.spirit + (want - this.spirit) * dt * 0.5);
    // a word of warning while there is still time to act
    const se = this.season,
      yr = Math.floor(this.t / YEAR),
      left = YEAR * 0.75 - ((this.t + this.weather.flip) % YEAR);
    if (se === 2 && left < 4.5 && this.warned.winter !== yr) {
      this.warned.winter = yr;
      const days = Math.floor(this.res.food / (this.mouths * 0.78));
      this.say(
        days < 8
          ? `Winter in ${Math.ceil(left)} days, and food for only ${days}. Fish, trade and store more.`
          : `Winter in ${Math.ceil(left)} days. The stores look good.`,
        days < 8 ? 'bad' : 'good',
      );
    }
    // newcomers follow good fires
    if (this.t > this.arriveT && !(this.drawn && this.era >= FROM)) {
      const calm = now.wind < 60 && !this.bell && !this.isNight;
      const open = has(this, 'open');
      this.arriveT = this.t + (calm ? r.range(0.7, 1.25) * (open ? 0.5 : 1) * pull(this) : 0.12);
      const room = this.housing - this.pop;
      if (
        room > 0 &&
        !has(this, 'closed') &&
        this.spirit > (open ? 0.38 : 0.48) &&
        this.res.food > this.pop * (se === 3 ? 5 : se === 2 ? 4 : 2.2) &&
        calm
      ) {
        const n = Math.min(room, r.int(1, 3 + this.era) + Math.floor(this.pop * 0.05)),
          e = this.exitFor(this.folk[0]);
        if (e) {
          for (let i = 0; i < n; i++) {
            const p = this.addPerson(e[0] + i * 0.4, e[1], n > 2 && i % 4 === 2 ? 'child' : '');
            p.y = this.ground(e[0], e[1]);
          }
          this.say(
            n > 1 ? `${n} wanderers join the tribe` : `${this.people[this.people.length - 1].name} joins the tribe`,
            'good',
          );
          this.tally('came', n);
          this.emit('joined', { n });
        }
      } else if (calm && (this.spirit < 0.2 || (this.starving && this.pop > 6)) && this.pop > 4 && r.chance(0.5)) {
        const p = this.people.find(q => !q.trip && grown(q, this.t));
        if (p) {
          p.dead = true;
          mourn(this.people, p, this.t, 'who left');
          this.tally('left');
          this.say(`${p.name} has lost hope and left`, 'bad');
        }
      }
      this.assignJobs();
    }
  }

  /** Pits, kilns, mines, furnaces and what the weather does to each. True if this building is one of them. */
  industry(b, dt, n, k, eff, bad) {
    const now = this.weather.now,
      c = this.center(b),
      i = idx(c.x | 0, c.z | 0);
    const out = (res, n) => {
      b.cut = (b.cut || 0) + n;
      if (b.cut >= 2) {
        const q = Math.floor(b.cut);
        b.cut -= q;
        this.gain(res, q);
        this.stats[res] = (this.stats[res] || 0) + q;
        this.emit('gain', { res, n: q, x: c.x, z: c.z });
      }
    };
    if (RECIPE[b.kind]) {
      if ((b.banked = banked(this, b))) {
        b.lack = '';
        b.lit = clamp((b.lit || 0) - 3 * dt);
        return true;
      }
      const R = RECIPE[b.kind],
        rain = b.kind === 'kiln' ? 1 - 0.75 * now.rain - 0.3 * now.snow : 1,
        make = k * R.rate * eff * rain * (1 + 0.6 * (b.drive || 0));
      let share = make > 0 ? 1 : 0;
      b.lack = '';
      for (const q in R.from)
        if (this.res[q] < R.from[q] * Math.max(make, 0.01) || (q === 'wood' && this.res.wood < 12)) {
          share = 0;
          b.lack = q;
        }
      const full = this.res[R.to] >= this.capacity;
      if (full) share = 0;
      b.full = full;
      if (share) {
        for (const q in R.from) this.res[q] -= R.from[q] * make;
        out(R.to, make);
      }
      b.lit = clamp((b.lit || 0) + (share ? 6 : -3) * dt);
      // a hot fire, a dry wind: sparks
      const dry = this.weather.dryness;
      if (
        BUILD[b.kind].hot &&
        b.lit > 0.5 &&
        dry > 0.6 &&
        this.weather.gust > 38 &&
        this.rng.next() < (dry - 0.5) * (this.weather.gust - 34) * 0.012 * dt
      ) {
        const near = this.buildings.filter(
          q =>
            q !== b &&
            !LOW.includes(q.kind) &&
            q.kind !== 'hearth' &&
            q.kind !== 'bridge' &&
            q.prog >= 1 &&
            Math.hypot(q.x - b.x, q.z - b.z) < 9,
        );
        if (near.length) {
          const q = this.rng.pick(near),
            m = this.center(q),
            was = this.fires.length;
          this.ignite({ b: q, x: m.x, z: m.z });
          if (this.fires.length > was)
            this.say(
              `Sparks from the ${BUILD[b.kind].name.toLowerCase()} set a ${BUILD[q.kind].name.toLowerCase()} alight!`,
              'bad',
              m,
            );
        }
      }
      return true;
    }
    if (b.kind === 'earthpit') {
      const wet = this.water.h[i] > 0.12;
      b.stuck = wet ? 'flood' : now.temp < -4 ? 'frost' : '';
      b.full = plenty(
        this.earth,
        this.buildings.reduce((s, q) => s + (q.kind === 'earthpit' && q.prog >= 1 ? 1 : 0), 0),
        this.earthShort,
      );
      if (!b.stuck && !b.full && k > 0) {
        const e = delve(b, k * SPADE * bad * eff * crowd(this.assigned(b)));
        this.earth += e;
        if (e) this.stats.delved = (this.stats.delved || 0) + e;
      }
      b.pile = Math.min(4, Math.ceil(this.earth / 15));
      return true;
    }
    if (b.kind === 'claypit') {
      const wet = this.water.h[i] > 0.12;
      b.mud = clamp((b.mud || 0) + (wet ? 1.6 : -0.12) * dt);
      b.stuck = wet ? 'flood' : now.temp < -2 ? 'frost' : '';
      if (!b.stuck) out('clay', k * 10 * bad * (1 + 0.6 * b.mud) * (1 + 0.5 * (b.drive || 0)));
      return true;
    }
    if (b.kind === 'mine' || b.kind === 'colliery') {
      const was = b.water || 0,
        seep =
          this.weather.rainAt(c.x, c.z, now, this.weather.cells || []) * 0.75 +
          (this.water.h[i] > 0.1 ? 6 : 0) +
          (now.temp > 1 && this.snow > 0.1 ? 0.12 : 0);
      b.water = clamp(was + (seep - 0.1 - 0.2 * n * (this.sharp > 0 ? 1.6 : 1) - 0.9 * (b.drive || 0)) * dt);
      if (was < 0.6 && b.water >= 0.6)
        this.say(`The ${b.kind === 'mine' ? 'mine' : 'coal pit'} is flooding. Nobody can dig until it is bailed out.`, 'bad', c);
      const dig = k * 6 * eff * (1 + 0.3 * (b.drive || 0)) * smooth(0.6, 0.35, b.water) * (this.terrain.site === 1 ? 1.4 : 1);
      if (dig > 0) out(b.kind === 'mine' ? 'ore' : 'coal', dig * (b.kind === 'mine' ? 1 : 1.3));
      return true;
    }
    if (b.kind === 'smithy') {
      const use = 0.7 * dt;
      if (n && eff > 0.3 && this.res.iron >= use) {
        this.res.iron -= use;
        this.sharp = 0.3;
        this.keen = b.drive || 0;
        b.lack = '';
        b.lit = 1;
      } else {
        b.lack = n ? 'iron' : '';
        b.lit = 0;
      }
      return true;
    }
    if (b.kind === 'sawmill') {
      const q = this.weather.discharge,
        wet = b.flood > 0.1,
        run = Math.max(b.race === 0 ? 0 : wheelRun(q, now.temp, wet), wet ? 0 : b.drive || 0);
      b.stuck = b.drive > 0.1 ? '' : b.race === 0 ? 'dry' : wheelStuck(q, now.temp, wet);
      b.power = lerp(b.power || 0, run * Math.min(1, n) * eff, Math.min(1, dt * 20));
      return true;
    }
    if (b.kind === 'glass') {
      b.power =
        Math.min(1, n) * eff * (0.25 + 0.75 * smooth(0.15, 0.8, b.roof)) * (1 - 0.6 * now.cloud) * (now.temp < -12 ? 0.5 : 1);
      this.gain('food', b.power * this.tools * 7.5 * dt);
      return true;
    }
    return b.kind === 'rod' || b.kind === 'granary';
  }

  /** Smoke over the roofs and fields. It never reaches the weather: this valley is far too small for that. */
  breathe(dt) {
    const now = this.weather.now,
      fires = stacks(this.buildings);
    this.haze = pool(this.haze, fires, this.pop, now, dt);
    let sum = 0,
      n = 0;
    for (const b of this.buildings)
      if (BUILD[b.kind].house || b.kind === 'field') {
        const c = this.center(b),
          v = this.haze + (fires.length ? plume(c.x, c.z, fires, now) : 0);
        b.smoke = lerp(b.smoke || 0, v, Math.min(1, dt * 8));
        if (b.kind !== 'field') {
          const r = rooms(b, 'house');
          n += r;
          sum += r * smooth(0.3, 0.9, b.smoke);
        }
      }
    this.sooty = n ? sum / n : 0;
    if (this.haze > 0.42 && !this.warned.haze) {
      this.warned.haze = true;
      this.say('Smoke hangs over the village. There is no wind to move it', 'warn');
    } else if (this.haze < 0.15 && this.warned.haze) {
      this.warned.haze = false;
      this.say('The air has cleared', 'good');
    }
  }

  /** Mills, cisterns and the lights in the sky. */
  minds(dt) {
    const now = this.weather.now,
      W = this.water;
    for (const b of this.buildings) {
      if (b.prog < 1) continue;
      if (b.kind === 'mill') {
        // a miller furls the sails before a storm; with nobody to do it they are left to tear
        const rough = this.weather.gust > 52 || this.bell;
        if (this.assigned(b) && rough) {
          b.furl = true;
          b.calm = 0;
        } else if (!rough) {
          b.calm = (b.calm || 0) + dt;
          if (b.calm > 0.05) b.furl = false;
        }
        b.power = lerp(b.power || 0, this.milling(b), Math.min(1, dt * 20));
      } else if (b.kind === 'cistern') {
        const c = this.center(b),
          was = b.water || 0;
        b.water = clamp(
          was +
            (this.weather.rainAt(c.x, c.z, now, this.weather.cells || []) * 1.9 +
              (this.snow > 0 && now.temp > 1 ? 0.3 : 0) -
              (0.02 * Math.max(0, now.temp - 15)) / 10) *
              dt,
        );
        if (was < 0.98 && b.water >= 0.98 && !b.told) {
          b.told = true;
          this.say('A cistern is full', 'good', c);
        }
        if (b.water < 0.5) b.told = false;
        if (b.water > 0.01)
          for (const f of this.fields)
            if (Math.hypot(f.x + 2 - c.x, f.z + 2 - c.z) < 14 && f.prog >= 1 && f.soil < 0.34 && now.temp > 3) {
              const use = Math.min(b.water, dt * 0.16);
              b.water -= use;
              for (let z = f.z; z < f.z + f.d; z++)
                for (let x = f.x; x < f.x + f.w; x++) W.soil[idx(x, z)] = Math.min(0.5, W.soil[idx(x, z)] + use * 5);
            }
      }
    }
    this.lookUp(dt);
  }
  get fields() {
    return this.buildings.filter(b => b.kind === 'field');
  }

  /** Rainbows need rain just past, a gap in the cloud and a low sun; northern lights need a long, clear, dark night. */
  lookUp(dt) {
    const now = this.weather.now,
      t = this.t,
      day = this.dayFrac,
      half = halfDay(t, this.weather.lat),
      up = Math.cos(clamp((((day - 0.53) / half) * Math.PI) / 2, -2.4, 2.4));
    this.rained = Math.max((this.rained || 0) - dt / 0.09, now.rain > 0.25 ? 1 : 0);
    const bow =
      clamp(this.rained * 1.6) *
      smooth(0.3, 0.12, now.rain) *
      smooth(0.8, 0.55, now.cloud) *
      smooth(0.06, 0.2, up) *
      smooth(0.88, 0.7, up) *
      (now.temp > 1 ? 1 : 0);
    const night = Math.floor(t + 0.5),
      yr = t % YEAR,
      dark = smooth(-0.12, -0.35, up),
      lights =
        hash2(this.seed, night, 88) < 0.34 && Math.abs(this.weather.lat) > 40 && (yr > 14 || yr < 4)
          ? dark * smooth(0.5, 0.28, now.cloud) * smooth(0.05, 0, now.rain + now.snow)
          : 0;
    this.sky = { bow, lights };
    const see = (k, v, id, text) => {
      if (v > 0.45 && this.warned[k] !== id && !this.danger()) {
        this.warned[k] = id;
        this.spirit = clamp(this.spirit + 0.05);
        const S = this.book.sights || (this.book.sights = {});
        S[k] = (S[k] || 0) + 1;
        this.say(text, 'good', { sky: k });
      }
    };
    see('bow', bow, Math.floor(t * 2), 'A rainbow over the valley. Tap to look.');
    see('lights', lights, night, 'Northern lights tonight. Tap to look.');
    // a great storm is worth a look while it is still a way off
    const h = this.terrain.home,
      W = this.weather,
      L = W.line,
      c = !L && (W.cells || []).find(q => q.form === 'super' && Math.hypot(q.x - h.x, q.z - h.z) < 190),
      id = L ? (L.a > -210 && L.a < -40 ? L.sys.id : 0) : c ? c.sys.id : 0;
    if (id && this.warned.sight !== id && up > -0.1) {
      this.warned.sight = id;
      const o = W.over(h.x, h.z);
      if (o && o.part !== 'past') {
        const S = (this.book.sights ||= {}),
          k = L ? 'shelf' : 'super';
        S[k] = (S[k] || 0) + 1;
        this.say(L ? 'A shelf cloud is rolling in. Tap to look.' : 'A great turning storm is near. Tap to look.', 'warn', {
          sky: 'storm',
        });
      }
    }
  }

  growField(b, dt, workers, cells) {
    const now = this.weather.now,
      W = this.water;
    let soil = 0,
      wet = 0,
      silt = 0;
    for (let z = b.z; z < b.z + b.d; z++)
      for (let x = b.x; x < b.x + b.w; x++) {
        const i = idx(x, z);
        soil += W.soil[i];
        wet = Math.max(wet, W.h[i]);
        silt += W.silt[i];
        if (W.silt[i] > 0.02) W.silt[i] *= 1 - dt * 0.6;
      }
    const n = b.w * b.d;
    soil /= n;
    silt /= n;
    if (mendSoil(b, dt, this.season === 3, this.known.muck)) {
      this.say('A rested field is ready to sow', 'good', { x: b.x + 2, z: b.z + 2 });
      this.assignJobs();
    }
    if (silt > 0.02) b.fert = Math.min(1.45, b.fert + silt * dt * 0.8); // river mud feeds the field
    let well = 0;
    for (const q of this.buildings)
      if (q.kind === 'well' && q.prog >= 1) {
        const r = Math.hypot(q.x - b.x - 2, q.z - b.z - 2);
        if (r < 11.5) well = Math.max(well, this.wells);
        if (r < 18) well = Math.max(well, 0.9 * (q.drive || 0));
      }
    if (well > 0.02 && soil < 0.4) {
      for (let z = b.z; z < b.z + b.d; z++)
        for (let x = b.x; x < b.x + b.w; x++) W.soil[idx(x, z)] = Math.min(0.5, W.soil[idx(x, z)] + dt * 0.5 * well);
    }
    b.soil = soil;
    b.wet = wet;
    if (b.rest) return;
    const hardy = this.known.seed;
    const fT = now.temp < 4 ? 0 : smooth(4, 14, now.temp) * (1 - 0.6 * smooth(30, 38, now.temp));
    const fM = smooth(0.03, 0.28, soil) * (soil > 0.93 ? 0.75 : 1);
    const tend = 0.35 + 0.65 * Math.min(1, workers / 2);
    const light = 1 - 0.45 * now.cloud;
    const before = b.health;
    b.rate =
      0.6 *
      fT *
      fM *
      tend *
      light *
      Math.min(1.25, b.fert) *
      bees(this.buildings, b) *
      (1 - 0.25 * smooth(0.35, 1.1, b.smoke || 0));
    if (b.grow < 1 && b.health > 0.05) b.grow = Math.min(1, b.grow + b.rate * dt);
    if (wet > 0.1) b.health -= (wet > 0.35 ? 2.4 : 0.7) * dt;
    if (soil < 0.08) b.health -= (hardy ? 0.12 : 0.4) * dt;
    if (now.temp < -1.5 && b.grow > 0.08) b.health -= (hardy ? 0.12 : 0.45) * dt;
    const hail = this.weather.hailAt(b.x + 2, b.z + 2, now, cells);
    if (hail > 0.6) b.health -= (hail - 0.4) * (b.mats ? 0.35 : 2.6) * dt * 1.5;
    if (now.dust > 0.2) b.health -= now.dust * (b.mats ? 0.15 : 0.55) * dt;
    if (this.weather.gust > 85) b.health -= (this.weather.gust - 85) * 0.012 * dt;
    if (wet < 0.05 && soil > 0.12 && now.temp > 5 && b.health < 1 && b.health > 0) b.health += 0.1 * dt * (0.5 + workers / 2);
    b.health = clamp(b.health);
    if (this.report) this.report.crop += Math.max(0, before - b.health) * b.grow;
    if (b.health <= 0.05 && b.grow > 0.05) {
      b.grow = 0;
      b.health = 1;
      this.say('A field is ruined. It will be sown again.', 'bad', { x: b.x + 2, z: b.z + 2 });
    }
    const early = b.grow < 1 && cutEarly(b, this.season, this.mild ?? now.temp);
    if ((b.grow >= 1 || early) && workers > 0) {
      b.reap = (b.reap || 0) + dt * workers * 3.4;
      if (b.reap >= 1) {
        const y = Math.round(
          58 *
            (1 + 0.25 * threshed(this.buildings)) *
            (1 + 0.08 * (this.known.craft || 0)) *
            b.health *
            clamp(b.fert, 0.5, 1.4) *
            (early ? b.grow * 0.8 : 1),
        );
        if (early && !(this.t - (this.warned.early || -9) < 3)) {
          this.warned.early = this.t;
          this.say('The cold is here. They cut the grain early to save it', 'warn', { x: b.x + 2, z: b.z + 2 });
        }
        this.gain('food', y);
        b.reap = 0;
        b.grow = 0;
        b.health = 1;
        reaped(b, this.known.muck);
        this.stats.reaped = (this.stats.reaped || 0) + 1;
        this.emit('gain', { res: 'food', n: y, x: b.x + 2, z: b.z + 2 });
        this.emit('harvest', { b, y });
      }
    }
  }

  /** The flock's day: grazing, hay, milk, lambs, and what the weather takes. */
  herd(b, dt, hands, cells) {
    const now = this.weather.now,
      W = this.water,
      c = this.center(b),
      was = b.how;
    let wet = 0;
    for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) wet += W.soil[idx(x, z)] / (b.w * b.d);
    const R = tend(
      b,
      {
        temp: now.temp,
        rain: now.rain,
        wet,
        snow: this.snow || 0,
        hands,
        bell: this.bell,
        gust: this.weather.gust,
        hail: this.weather.hailAt(c.x, c.z, now, cells),
        flood: b.flood || 0,
        water: watered(this, b, hands > 0),
        shade: shadeOn(this, b),
        season: this.season,
        year: Math.floor((this.t + this.weather.flip) / YEAR),
      },
      dt,
      n => {
        const k = this.res.food > this.pop ? Math.min(n, this.res.food) : 0;
        this.res.food -= k;
        return k;
      },
    );
    const B = BEASTS[b.beast],
      at = { x: c.x, z: c.z };
    this.gain('food', R.food);
    muck(b, this.fields, R.dung, dt);
    if (R.wool) {
      this.gain('cloth', R.wool);
      this.emit('gain', { res: 'cloth', n: R.wool, ...at });
      this.say(`Shearing is done: ${R.wool} cloth`, 'good', at);
    }
    if (R.meat) {
      this.gain('food', R.meat);
      this.emit('gain', { res: 'food', n: R.meat, ...at });
    }
    if (R.born) this.stats.lambs = (this.stats.lambs || 0) + R.born;
    if (R.lost) {
      this.say(`${R.lost} ${B.many} ${R.why || 'lost'}`, 'bad', at);
      if (R.why === 'drowned') this.bug = Math.min(1, (this.bug || 0) + 0.03 * R.lost);
    }
    if (b.how === 'hunger' && was !== 'hunger') this.say(`The ${B.many} have no hay and no grass`, 'bad', at);
  }
  /** Change what a fold holds, trading at about even worth. */
  swapHerd(b, kind) {
    if (b.kind !== 'fold' || !BEASTS[kind] || kind === b.beast || this.res.food < 12) return false;
    const n = ((b.herd ?? 4) * BEASTS[b.beast || 'sheep'].meat) / BEASTS[kind].meat;
    this.res.food -= 12;
    b.beast = kind;
    b.herd = clamp(Math.round(n), b.herd ? 1 : 0, BEASTS[kind].max);
    b.thin = b.toll = b.young = 0;
    return true;
  }
  /** Two more from the neighbours, or two for the pot. */
  buyHerd(b) {
    const B = BEASTS[b.beast || 'sheep'],
      n = b.beast === 'cattle' ? 1 : 2,
      c = Math.round(B.meat * n * 1.5);
    if (b.herd >= B.max || this.res.food < c) return false;
    this.res.food -= c;
    b.herd = Math.min(B.max, b.herd + n);
    return true;
  }
  cull(b) {
    const B = BEASTS[b.beast || 'sheep'],
      n = Math.min(b.herd, b.beast === 'cattle' ? 1 : 2);
    if (!n) return false;
    b.herd -= n;
    this.gain('food', n * B.meat);
    return true;
  }
  restField(b, on) {
    if (b.kind !== 'field' || !!b.rest === on) return;
    if (on) lieFallow(b);
    else sow(b);
    this.assignJobs();
  }
  tiredFields() {
    return this.fields.filter(b => b.prog >= 1 && !b.rest && b.fert < TIRED);
  }
  keepAt(x, z, on) {
    return keepAt(this, x, z, on);
  }
  keepBest(n) {
    return keepBest(this, n);
  }
  get grove() {
    return kept(this);
  }
  get wanting() {
    return wanting(this).L.length;
  }
  shadeOn(b) {
    return shadeOn(this, b);
  }
  slideRisk(f) {
    return slideRisk(this, f);
  }
  get slopes() {
    return slopes(this);
  }

  /** Fever and hillsides. */
  livingLand(dt) {
    const now = this.weather.now,
      up = this.buildings.filter(b => b.prog >= 1),
      homes = up.filter(b => BUILD[b.kind].house || b.kind === 'fold' || b.kind === 'hearth'),
      under = homes.filter(b => b.flood > 0.1).length,
      wells = up.filter(b => b.kind === 'well'),
      bad = wells.filter(b => b.flood > 0.05).length;
    const healers = up.reduce((m, b) => (b.kind === 'healer' ? Math.max(m, this.craftAt(b)) : m), 0),
      safe = up.some(b => b.kind === 'cistern' && b.water > 0.15 && !(b.flood > 0.1)),
      pipe = piped(up);
    const foul =
      Math.min(1.3, (under / Math.max(3, homes.length)) * 2.4) +
      (wells.length ? (bad / wells.length) * 0.5 : 0) +
      (now.temp > 28 && this.wells < 0.5 ? 0.05 : 0);
    const R = sicken(
      this,
      {
        foul,
        clean:
          1 -
          (pipe ? 0.3 : safe ? 0.5 : 1) *
            (this.known.boil ? 0.35 : 1) *
            (bathed(up) ? 0.65 : 1) *
            (wells.length && bad < wells.length ? 0.8 : 1),
        heal: healers,
        t: this.t,
        pass: (this.known.med ? 0.3 : 1) * (has(this, 'apart') ? 0.5 : 1) * spread(this),
      },
      dt,
      this.rng,
      (p, n) => this.hurt(p, n * (this.known.med ? 0.5 : 1), 'sick'),
    );
    this.sickly = R.sick;
    if (R.fresh.length && !this.fever) {
      this.fever = true;
      this.say(this.bug > 0.1 ? 'Fever: the flood fouled the water folk drink' : 'Fever is in the village', 'bad', R.fresh[0]);
    }
    if (!R.sick && this.fever) {
      this.fever = false;
      this.say('The fever has passed', 'good');
    }
    if (this.bug > 0.12 && (this.bugT || -9) < this.t - 3 && !R.sick) {
      this.bugT = this.t;
      this.say('Floodwater is in the drinking water. A cistern or a healer would help.', 'warn');
    }
    const melt = this.snow > 0 && now.temp > 1 ? 1 : 0;
    watchHills(this, dt, now.rain, melt);
    healScars(this);
  }
  growTrees(dt) {
    const r = this.rng,
      se = this.season;
    tendTrees(this, dt);
    if (se === 3) return;
    const tries = 3;
    for (let k = 0; k < tries; k++)
      if (r.chance(dt * 4) && this.treeAt.size < 1150 * (1 + (this.land?.open.length || 0) / 16)) {
        const t = this.trees[r.int(0, this.trees.length - 1)];
        if (!t || !t.alive || t.dead || t.dry > 0.4) continue;
        const x = t.x + r.int(-3, 3),
          z = t.z + r.int(-3, 3);
        if (offLand(this.terrain, x, z, 1)) continue;
        const i = idx(x, z);
        if (
          this.occ[i] ||
          this.treeAt.has(i) ||
          this.road[i] ||
          this.shaft.has(i) ||
          this.terrain.lip[i] < 3 ||
          this.terrain.kind[i] !== KIND.GRASS ||
          this.water.h[i] > 0.05 ||
          this.water.levee[i] > 0 ||
          Math.hypot(x - this.hearth.x, z - this.hearth.z) < 10
        )
          continue;
        const n = makeTree(x, z, t.type, 0.25);
        this.trees.push(n);
        this.treeAt.set(i, n);
        this.treesDirty = true;
      }
    if (this.trees.length > this.treeAt.size + 200) this.trees = this.trees.filter(t => t.alive);
  }

  // ---------------------------------------------------------------- goals and storm reports
  danger() {
    const s = this.weather.now;
    return (
      this.weather.gust > 58 ||
      s.hail > 0.8 ||
      s.bolt > 0.25 ||
      s.snow > 0.65 ||
      s.dust > 0.55 ||
      !!this.weather.twister ||
      this.weather.discharge > 34 ||
      landed(this)
    );
  }

  get goals() {
    const g = this;
    return [
      {
        text: 'Sow a field near the river',
        hint: 'Dark soil grows more, but it floods first.',
        done: () => g.count('field') > 0,
      },
      {
        text: 'Send out woodcutters',
        hint: 'Everything is made of wood. Build beside the trees.',
        done: () => g.count('lumber') > 0,
      },
      {
        text: 'Ring the bell when the storm breaks',
        hint: 'Folk caught in hail and lightning get hurt. Ring it again when it passes.',
        done: () => g.stats.rang,
      },
      {
        text: 'Raise a levee, 8 paces long',
        hint: 'Open Ground and drag along the river. Ditches give you earth.',
        done: () => g.stats.levee >= 8,
      },
      { text: 'Build a sky watch', hint: 'It turns guesses into forecasts.', done: () => g.count('sky') > 0 },
      {
        text: 'Give 14 people a home',
        hint: 'Huts beat tents when the wind gets up.',
        done: () => g.pop >= 14 && g.housing >= 14,
      },
      {
        text: 'Learn two pieces of lore',
        hint: 'Every storm you live through teaches something.',
        done: () => Object.keys(g.known).length >= 2,
      },
      { text: 'Open a market and finish a trade', hint: 'Time your caravan between storms.', done: () => g.stats.trades > 0 },
      { text: 'Store 150 food before winter', hint: 'Nothing grows in the cold.', done: () => g.res.food >= 150 || g.t > YEAR },
      { text: 'Live through a winter', hint: 'Keep wood for the hearths.', done: () => g.t > YEAR },
      { text: 'Bridge the river', hint: 'Reedwick waits on the far side.', done: () => g.count('bridge') > 0 },
      { text: 'Grow to 28 people', hint: 'Homes, food and good spirit draw wanderers.', done: () => g.pop >= 28 },
      {
        text: 'Befriend all three villages',
        hint: 'Trade often, and answer when they ask for help.',
        done: () => g.folk.every(f => f.rel >= 0.55),
      },
      {
        text: 'Come through a great flood',
        hint: 'When the river tops 70, only your banks stand between.',
        done: () => g.stats.crestSurvived >= 70,
      },
      {
        text: 'Become a river town of 45',
        hint: 'Longhouses hold twelve. Add floors when land runs short.',
        done: () => g.pop >= 45,
      },
      { text: 'Fire your first brick', hint: 'Dig clay by the river, then build a kiln.', done: () => g.stats.brick > 0 },
      {
        text: 'Found a second settlement',
        hint: 'Open Towns and send settlers to a new valley.',
        done: () => g.stats.founded > 0,
      },
      { text: 'Smelt iron', hint: 'A mine beside bare rock, and a furnace built of brick.', done: () => g.stats.iron > 0 },
      {
        text: 'Raise a guard hall and a watchtower',
        hint: 'In Build, under Guard. Raiders come for full stores.',
        done: () => g.count('guard') > 0 && g.count('tower') > 0,
      },
      {
        text: 'Send raiders home with nothing',
        hint: 'Walls slow them, bows thin them, spears finish it. So does a river in flood.',
        done: () => g.stats.repelled > 0,
      },
      {
        text: 'See a child come of age',
        hint: 'Pairs with a home, food and good spirit have children. They grow up in under two years.',
        done: () => (g.stats.grown || 0) > 0,
      },
      {
        text: 'Raise a master',
        hint: 'People get better at a trade the longer they keep to it.',
        done: () => (g.stats.masters || 0) > 0,
      },
      {
        text: 'Send scouts beyond the valley',
        hint: 'Open Towns and tap a clouded land on the map.',
        done: () => (g.stats.charted || 0) > 0,
      },
      { text: 'Find the sea', hint: 'Rivers run south to it. Scouts need a boat to cross.', done: () => (g.stats.seas || 0) > 0 },
      {
        text: 'Keep a flock through a winter',
        hint: 'Build a fold on dry ground. A herder cuts hay in summer.',
        done: () => (g.stats.lambs || 0) > 0,
      },
      {
        text: 'Plant 30 trees',
        hint: 'Open Ground and choose Plant. Roots hold steep hillsides in long rain.',
        done: () => (g.stats.planted || 0) >= 30,
      },
      {
        text: 'See 20 trades struck at your market',
        hint: 'People trade on dry, calm days while somebody keeps the market. Coinage helps.',
        done: () => (g.stats.deals || 0) >= 20,
      },
      {
        text: 'Strike your own coins',
        hint: 'Learn coinage, then build a mint and bring it iron.',
        done: () => (g.stats.coin || 0) > 0,
      },
      {
        text: 'Pass a law',
        hint: 'Open Laws from the Tribe sheet. People vote, and spirit suffers if you pass one against them.',
        done: () => (g.stats.laws || 0) > 0,
      },
      {
        text: 'Raise steam',
        hint: 'Learn gears, then steam. An engine house turns shafts in any weather.',
        done: () => g.buildings.some(b => b.kind === 'engine' && b.lit > 0.3),
      },
      {
        text: 'Fill a lake behind a dam',
        hint: 'Learn floodgates, then dams. Pick a narrow place in the valley, upstream of home.',
        done: () => (g.stats.lakes || 0) > 0,
      },
      {
        text: 'Hear of a storm by telegraph',
        hint: 'Learn it after steam. Run a wire to a neighbour who likes you.',
        done: () => (g.stats.wired || 0) > 0,
      },
      {
        text: 'Open a railway',
        hint: 'Build a station, then lay a line to a neighbour or another of your towns.',
        done: () => (g.stats.rails || 0) > 0,
      },
      {
        text: 'Welcome 10 visitors',
        hint: 'They come by train on fair mornings, once a railway is open. A market or a tavern draws more.',
        done: () => (g.stats.visitors || 0) >= 10,
      },
      {
        text: 'Read your own newspaper',
        hint: 'Learn printing, build a printing house, and put somebody to work there.',
        done: () => (g.stats.papers || 0) > 0,
      },
      {
        text: 'Keep a picture of a storm',
        hint: 'Photography comes after printing. The photographer goes out when the weather is at its worst.',
        done: () => (g.stats.plates || 0) > 0,
      },
      {
        text: 'Keep three festivals',
        hint: 'They come by themselves when there is food and fair weather. See Tribe.',
        done: () => (g.stats.fests || 0) >= 3,
      },
      {
        text: 'Light the village after dark',
        hint: 'A power house on a turning shaft. Ice storms will bring its lines down.',
        done: () => (g.lit || 0) > 0.3,
      },
      {
        text: 'Run the lamps on the river',
        hint: 'Learn river turbines, and set one at the bank near your homes. Batteries carry it through low water.',
        done: () =>
          (g.grids || []).some(
            q => q.lamps > 2 && q.lamp > 0.9 && g.buildings.some(b => q.ids.includes(b.id) && b.kind === 'hydro' && b.make > 0.2),
          ),
      },
      {
        text: 'Go on the air',
        hint: 'Learn radio, then give the mast electricity and somebody to speak.',
        done: () => !!g.siren,
      },
      {
        text: 'Stand on the great ice',
        hint: 'Keep going north, or south, until nothing melts.',
        done: () => (g.stats.ices || 0) > 0,
      },
    ];
  }
  /** After the first goals, new ones keep coming, each round larger than the last. */
  goalAt(i) {
    const list = this.goals,
      j = i - list.length;
    if (j < 0) return list[i];
    const c = Math.floor(j / 5),
      s = this.stats,
      pop = eraPop(4 + c);
    return [
      {
        text: `Grow to ${pop} people`,
        hint: `That makes you a ${eraName(4 + c).toLowerCase()}. Add floors to homes when land runs short.`,
        done: () => this.pop >= pop,
      },
      {
        text: `Build ${3 + c * 5} floors upward`,
        hint: 'Tap a home or workshop and add a floor. Tall roofs catch more wind.',
        done: () => (s.floors || 0) >= 3 + c * 5,
      },
      { text: `Live through ${14 + c * 12} storms`, hint: 'Every storm teaches something.', done: () => s.storms >= 14 + c * 12 },
      {
        text: `Finish ${10 + c * 12} trades`,
        hint: 'More carriers can travel as you grow.',
        done: () => s.trades >= 10 + c * 12,
      },
      {
        text: `Refine your craft ${1 + c * 2} times`,
        hint: 'In Lore. There is no last lesson.',
        done: () => (this.known.craft || 0) >= 1 + c * 2,
      },
    ][j % 5];
  }
  /** Turn the goals on or off. Whatever was done in the meantime is passed over without a word. */
  setGuide(on) {
    this.guide = on;
    if (on) while (this.goalAt(this.goal).done()) this.goal++;
  }
  /** Whether the goal in hand is still one of those that teach the game. */
  get learning() {
    return this.guide !== false && this.goal < LESSONS;
  }
  checkGoals() {
    for (let g; this.guide !== false && (g = this.goalAt(this.goal)).done();) {
      this.goal++;
      this.lore += 2;
      this.emit('goal', { g });
    }
    while (this.pop >= eraPop(this.era + 1) && this.housing >= eraPop(this.era + 1)) {
      this.era++;
      this.emit('era', { era: this.era, name: eraName(this.era) });
    }
  }

  trackStorms() {
    const now = this.weather.now,
      W = this.weather;
    const s = now.storm;
    if (
      !this.report &&
      s &&
      now.stormK > 0.12 &&
      (s.great || !['fog', 'heat', 'frost', 'rain', 'snow', 'cold', 'warm'].includes(s.type))
    ) {
      this.report = {
        type: s.type,
        p: s.power,
        wind: 0,
        hail: 0,
        crest: 0,
        dead: 0,
        dmg: 0,
        crop: 0,
        food: 0,
        trees: 0,
        lost: [],
        great: !!s.great,
        until: s.great && s.fr ? s.t0 + s.fr.at + s.fr.rec * 0.8 : s.t0 + s.dur + (s.type === 'icejam' ? 0.45 : 0),
        t0: this.t,
      };
      this.emit('storm', { s });
    }
    const r = this.report;
    if (r) {
      if (s && s.type !== r.type && now.stormK > 0.4) {
        r.until = Math.max(r.until, s.t0 + s.dur);
        if (!r.great && (s.great || severity(s.type, s.power).wind > severity(r.type, r.p).wind)) {
          r.great = !!s.great;
          r.type = s.type;
          r.p = s.power;
        }
      }
      r.wind = Math.max(r.wind, W.gust);
      r.hail = Math.max(r.hail, now.hail);
      r.hi = Math.max(r.hi ?? -99, now.temp);
      r.lo = Math.min(r.lo ?? 99, now.temp);
      r.crest = Math.max(r.crest, W.discharge);
      if (this.t > r.until && (W.discharge < 24 || W.discharge < r.crest * 0.55)) {
        const hurt = r.dead * 3 + r.lost.length * 1.5 + r.dmg + r.crop * 1.5;
        r.name = called(r.type, r.great);
        const base = 1.5 + 4 * r.p + (r.great ? 4 : 0);
        r.lore = Math.max(1, Math.round(base * (hurt < 0.4 ? 1.4 : hurt < 3 ? 1 : 0.6)));
        r.verdict = r.dead ? 'A bitter day' : hurt < 0.4 ? 'Hardly a scratch' : hurt < 3 ? 'The tribe holds' : 'Hard-won ground';
        this.lore += r.lore;
        this.stats.storms++;
        this.stats.crest = Math.max(this.stats.crest, r.crest);
        if (r.crest >= 70) this.stats.crestSurvived = Math.max(this.stats.crestSurvived || 0, r.crest);
        this.spirit = clamp(this.spirit + (hurt < 0.4 ? 0.1 : hurt < 3 ? 0.02 : -0.08));
        const tale = chronicle(this, r);
        if (tale) r.tale = tale.name;
        this.report = null;
        this.emit('report', r);
      }
    }
  }

  ring() {
    this.bell = !this.bell;
    if (this.bell && (this.danger() || this.weather.now.stormK > 0.08 || this.nearStorm())) this.stats.rang = true;
    for (const p of this.people) p.think = 0;
    this.emit('bell', { on: this.bell });
  }
  nearStorm() {
    return this.weather.warnings(this.t, 1).some(w => w.eta < 0.15 && BIG.includes(w.as));
  }

  // ---------------------------------------------------------------- the clock
  /** dt: real seconds times game speed. */
  update(dt) {
    if (this.over) return;
    const dd = dt / DAY,
      W = this.weather,
      w = this.water;
    this.real += dt;
    this.t += dd;
    this.bmap = new Map(this.buildings.map(b => [b.id, b]));
    if (this.rowV !== this.shaftV || --this.rowN < 0) {
      this.rowV = this.shaftV;
      this.rowN = 12;
      tieRows(this, N);
      tieLinks(this);
    }
    const now = W.update(this.t, dd, this.real);
    for (const e of note(this.book, this.t, dd, now, W.gust, W.discharge)) {
      if (e.kind === 'record') this.lore++;
      this.say(e.text, 'info');
    }
    // snow lying on the ground, and hail for a while
    this.snow = clamp((this.snow || 0) + (now.snow * 2.6 - Math.max(0, now.temp) * 0.16 - now.rain * 1.5) * dd);
    this.hailLie = clamp(
      (this.hailLie || 0) + (now.hail > 0.4 ? now.hail * 3.2 * dd : -dd * (1.5 + Math.max(0, now.temp) * 0.3)),
    );
    // freezing rain glazes everything it lands on
    this.ice = clamp((this.ice || 0) + (now.glaze * 2.1 - Math.max(0, now.temp) * 0.45 - 0.1) * dd, 0, 1.5);
    if (now.glaze > 0.3 && this.ice > 0.45 && this.warned.ice !== now.storm?.id) {
      this.warned.ice = now.storm?.id;
      this.say('Ice is loading the roofs and trees', 'bad');
    }
    if (now.jam > 0.4 && this.warned.jam !== now.storm?.id) {
      this.warned.jam = now.storm?.id;
      this.say('The river has gone strangely quiet. Ice must be jammed upstream.', 'bad');
    }
    if (W.twister && this.warned.twist !== W.twister.sys.id) {
      this.warned.twist = W.twister.sys.id;
      this.say('Twister on the ground!', 'bad', { x: clamp(W.twister.x, 4, N - 4), z: clamp(W.twister.z, 4, N - 4) });
      this.emit('twister', {});
    }
    // rain, river and flood
    this.acc.rain += dt;
    if (this.acc.rain > 0.2) {
      for (const b of this.buildings) if (b.kind === 'gauge' && b.prog >= 1) readPost(this, b, this.acc.rain / DAY);
      const st = this.acc.rain * WATER_RATE;
      this.acc.rain = 0;
      const melt = this.snow > 0 && now.temp > 1 ? now.temp * 0.000012 : 0;
      const wet = now.rain > 0.01 ? runs(now) / now.rain : 0;
      if (wet > 0.01) w.rain((x, z) => W.rainAt(x, z, now, W.cells) * 0.00085 * wet, st);
      if (melt) w.sink(melt * st);
    }
    w.inflow = W.discharge;
    sea(this, dd);
    w.advance(dt * WATER_RATE, 24);
    sluiceway(this, dt * WATER_RATE);
    if (w.breaches.length) {
      for (const i of w.breaches) this.terrainDirty.add(i);
      if (!this.warned.breach || this.t - this.warned.breach > 0.3) {
        this.warned.breach = this.t;
        const i = w.breaches[0];
        this.say('The levee is giving way!', 'bad', { x: i % N, z: (i / N) | 0 });
        this.emit('breach', { i });
      }
      w.breaches.length = 0;
      this.syncLevees();
    }
    this.acc.evap += dd;
    if (this.acc.evap > 0.02) {
      w.evaporate(
        this.acc.evap *
          0.028 *
          Math.max(0.15, (now.temp + 2) / 16) *
          (1 - now.cloud * 0.5) *
          (1 + now.dust * 2.5) *
          drying(now.wind) *
          (now.rain > 0.05 ? 0.1 : 1),
      );
      w.drain(this.acc.evap, this.leak, (1 - 0.85 * smooth(12, 30, W.discharge)) * (now.temp < 0 ? 0.15 : 1));
      if (now.temp < 0.5) {
        const T = this.terrain;
        w.freeze(
          this.acc.evap * (0.25 + 0.12 * Math.min(8, 0.5 - now.temp) + now.snow),
          i => T.lip[i] < 2 || T.bed[i] < T.base[i] - 0.1,
        );
      }
      this.acc.evap = 0;
    }

    this.movePeople(dt);
    stroll(this, dt);
    trudge(this, dt);
    rowers(this, dt);
    if (this.raid) stepRaid(this, dt);
    for (const t of this.trees)
      if (t.fall && t.alive) {
        t.fall = Math.min(1, t.fall + dt * (0.25 + t.fall * 2.4));
        this.treesDirty = true;
        if (t.fall >= 1) {
          t.lie = (t.lie || 0) + dt;
          if (t.lie > (t.cut ? 1.2 : 9)) {
            t.alive = false;
            this.treeAt.delete(idx(t.x, t.z));
            this.refreshGround();
          }
        }
        if (t.fall >= 1 && !t.cut && !t.lie2 && this.depth(t.x, t.z) > 0.35) {
          t.lie2 = true;
          t.alive = false;
          this.treeAt.delete(idx(t.x, t.z));
          this.emit('float', { t });
        }
      }
    this.acc.econ += dd;
    if (this.acc.econ > 0.006) {
      const e = this.acc.econ;
      this.acc.econ = 0;
      this.weatherDamage(e);
      this.updateFires(e);
      this.economy(e);
      this.updateCaravans(e);
      warClock(this, e);
      this.trackStorms();
      this.checkGoals();
      this.acc.tree += e;
      if (this.acc.tree > 0.05) {
        this.live(this.acc.tree);
        this.growTrees(this.acc.tree);
        this.wearRoads(this.acc.tree);
        this.mild = lerp(this.mild ?? this.weather.now.temp, this.weather.now.temp, Math.min(1, this.acc.tree * 2));
        this.acc.tree = 0;
        this.updateFolk();
        this.assignJobs();
      }
    }
    if (this.autoBell) {
      const want =
        this.danger() || (this.skill > 0 && W.warnings(this.t, this.skill).some(q => q.eta < 0.04 && BELL.includes(q.as)));
      if (want) this.calm = 0;
      else this.calm = (this.calm || 0) + dd;
      if (want && !this.bell) {
        this.ring();
        this.autoRang = true;
      } else if (!want && this.bell && this.autoRang && this.calm > 0.04) {
        this.ring();
        this.autoRang = false;
      }
    }
    this.snowMelt = 0;
  }

  // ---------------------------------------------------------------- save and load
  save() {
    const T = this.terrain,
      W = this.water,
      n = N * N;
    const q = (src, k, off = 0) => {
      const a = new Uint8Array(n);
      for (let i = 0; i < n; i++) a[i] = clamp(Math.round((src[i] + off) * k), 0, 255);
      return packBytes(a);
    };
    const db = new Float32Array(n),
      orig = this.untouched;
    for (let i = 0; i < n; i++) db[i] = T.base[i] - orig[i];
    const cut = new Float32Array(n);
    for (let i = 0; i < n; i++) cut[i] = T.kind[i] === KIND.OFF ? 0 : T.bed[i] - T.base[i];
    const pick = (o, ks) => Object.fromEntries(ks.map(k => [k, o[k]]));
    return {
      v: 1,
      seed: this.seed,
      t: this.t,
      real: this.real,
      rs: this.rng.s,
      land: this.land,
      weather: this.weather.save(),
      ...pick(this, [
        'res',
        'earth',
        'lore',
        'known',
        'era',
        'spirit',
        'goal',
        'stats',
        'nextId',
        'bell',
        'autoBell',
        'folk',
        'caravans',
        'arriveT',
        'request',
        'requestT',
        'snow',
        'ice',
        'hailLie',
        'book',
        'sharp',
        'haze',
        'arms',
        'raidT',
        'foe',
        'bug',
        'soak',
        'scars',
        'swelt',
        'bitter',
        'siesta',
        'wage',
        'paid',
        'bustle',
        'deals',
        'fairs',
        'lit',
        'laws',
        'council',
        'feasted',
        'feastTill',
        'tales',
        'fest',
        'nofest',
        'began',
        'fleet',
        'tide',
        'lines',
        'trains',
        'refuge',
        'guests',
        'movers',
        'movings',
        'banns',
        'wedding',
        'snowmen',
        'calls',
        'babies',
        'moveT',
        'askT',
        'coming',
        'guestT',
        'fleeing',
        'guide',
        'fares',
        'paper',
        'freightT',
        'rents',
        'rentMood',
        'rentBook',
        'moved',
        'behind',
      ]),
      price: this.price?.some(v => v) ? packBytes(this.price) : undefined,
      ease: this.roads
        ? (L => (L.length ? L.reduce((s, b) => s + b.haul.ease, 0) / L.length : 1))(this.buildings.filter(b => b.haul))
        : undefined,
      shaft: this.shaft.size ? [...this.shaft] : undefined,
      nets: this.nets.length ? this.nets.map(n => ({ src: n.src, use: n.use, n: n.cells.length })) : undefined,
      road: this.roads ? Array.from(this.road).flatMap((v, i) => (v ? [i * 4 + v] : [])) : undefined,
      tread: Array.from(this.tread).flatMap((v, i) => (v > 1.5 ? [i, Math.round(v)] : [])),
      muddy: this.muddy,
      raid: this.raid ? { ...this.raid, units: this.raid.units?.map(u => ({ ...u, path: null })) } : null,
      buildings: this.buildings.map(b => ({ ...b, rocks: undefined })),
      people: this.people.map(p =>
        pick(p, [
          'id',
          'name',
          'x',
          'z',
          'hp',
          'job',
          'home',
          'tint',
          'skin',
          'face',
          'inside',
          'trip',
          'away',
          'drill',
          'born',
          'trait',
          'skill',
          'par',
          'mate',
          'log',
          'up',
          'rest',
          'set',
          'sick',
          'safe',
          'purse',
          'due',
          'glad',
          'nick',
          'sea',
          'owe',
        ]),
      ),
      ...packTrees(this),
      trees: this.trees
        .filter(t => t.alive && !t.fall)
        .map(t => [idx(t.x, t.z), t.type, Math.round(t.size * 100)])
        .flat(),
      works: this.works,
      base: q(db, 4, 20),
      cut: q(cut, 8, 10),
      h: q(W.h, 50),
      soil: q(W.soil, 100),
      silt: q(W.silt, 100),
      hp: q(W.leveeHp, 60),
      levee: q(W.levee, 8),
    };
  }

  static load(d, globe) {
    retire(d);
    const g = Object.create(Game.prototype);
    g.seed = d.seed;
    g.listeners = [];
    g.rng = new Rng(1);
    g.rng.s = d.rs;
    g.land = d.land;
    g.setup(globe);
    const wild = g.trees,
      T = g.terrain,
      W = g.water,
      n = N * N;
    const u = (s, k, off, fn) => {
      const a = unpackBytes(s, n);
      for (let i = 0; i < n; i++) fn(i, a[i] / k - off);
    };
    u(d.base, 4, 20, (i, v) => {
      T.base[i] += v;
    });
    u(d.cut, 8, 10, (i, v) => {
      if (T.kind[i] !== KIND.OFF) T.bed[i] = T.base[i] + v; // (land still locked keeps the wall that holds water off it)
    });
    u(d.h, 50, 0, (i, v) => {
      W.h[i] = v;
    });
    u(d.soil, 100, 0, (i, v) => {
      W.soil[i] = v;
    });
    u(d.silt, 100, 0, (i, v) => {
      W.silt[i] = v;
    });
    u(d.hp, 60, 0, (i, v) => {
      W.leveeHp[i] = v;
    });
    u(d.levee, 8, 0, (i, v) => {
      W.levee[i] = v;
    });
    g.weather = Weather.load(d.weather);
    for (const k of [
      't',
      'real',
      'res',
      'earth',
      'lore',
      'known',
      'era',
      'spirit',
      'goal',
      'stats',
      'nextId',
      'bell',
      'autoBell',
      'folk',
      'caravans',
      'arriveT',
      'request',
      'requestT',
      'snow',
      'ice',
      'hailLie',
      'sharp',
      'haze',
      'arms',
      'raidT',
      'foe',
      'raid',
      'buildings',
      'works',
      'wage',
      'paid',
      'rents',
      'rentMood',
      'rentBook',
      'moved',
      'behind',
      'bustle',
      'deals',
      'fairs',
      'lit',
      'laws',
      'council',
      'feasted',
      'feastTill',
      'tales',
      'fest',
      'nofest',
      'began',
      'fleet',
      'tide',
      'lines',
      'trains',
      'refuge',
      'guests',
      'movers',
      'movings',
      'banns',
      'wedding',
      'snowmen',
      'calls',
      'babies',
      'moveT',
      'askT',
      'coming',
      'guestT',
      'fleeing',
      'guide',
      'fares',
      'paper',
      'freightT',
    ])
      g[k] = d[k];
    for (const i of d.shaft || []) g.shaft.add(i);
    g.shaftV++;
    for (const v of d.road || []) g.road[v >> 2] = v & 3;
    for (let k = 0; k < (d.tread || []).length; k += 2) g.tread[d.tread[k]] = d.tread[k + 1];
    g.muddy = d.muddy || 0;
    g.countRoads();
    g.bug = d.bug || 0;
    g.soak = d.soak || 0;
    g.scars = d.scars || [];
    g.swelt = d.swelt || 0;
    g.bitter = d.bitter || 0;
    g.siesta = d.siesta ?? true;
    for (const [q] of g.scars) T.kind[q] = KIND.DIRT;
    g.res = { ...none(), ...g.res }; // villages from before the kilns
    g.book = d.book || newBook(g.t); // villages from before the weather book start writing now
    g.fires = [];
    g.debris = [];
    g.log = [];
    g.report = null;
    g.over = false;
    g.trees = T.trees = [];
    g.treeAt.clear();
    for (let i = 0; i < d.trees.length; i += 3) {
      const c = d.trees[i];
      if (g.terrain.lip[c] < 3) continue;
      const t = makeTree(c % N, (c / N) | 0, d.trees[i + 1], d.trees[i + 2] / 100);
      g.trees.push(t);
      g.treeAt.set(c, t);
    }
    const fresh = d.land?.fresh;
    if (fresh) {
      // land unlocked a moment ago: its own trees stand on it, and the river runs through it
      const isNew = (x, z) => fresh.includes(((z / PLOT) | 0) * (N / PLOT) + ((x / PLOT) | 0));
      for (const t of wild)
        if (isNew(t.x, t.z) && !g.treeAt.has(idx(t.x, t.z))) {
          g.trees.push(t);
          g.treeAt.set(idx(t.x, t.z), t);
        }
      for (let i = 0; i < n; i++)
        if (T.kind[i] === KIND.BED && isNew(i % N, (i / N) | 0)) {
          W.h[i] = Math.max(0, T.plain((i / N) | 0) - 1.12 - T.bed[i]);
          W.soil[i] = 1;
        }
      delete g.land.fresh;
    }
    unpackTrees(g, d);
    for (const b of g.buildings)
      for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) g.occ[idx(x, z)] = b.id;
    for (const b of g.buildings)
      if (WHEELS.includes(b.kind)) g.hang(b);
      else if (b.kind === 'dam' && b.up) shape(g, b);
      else if (b.kind === 'seawall' && b.up) wallUp(g, b);
    if (seaside(g)) W.sea = g.tide?.level;
    g.hearth = g.buildings.find(b => b.kind === 'hearth');
    g.people = d.people.map(p => ({
      ...p,
      y: g.ground(p.x, p.z),
      at: '',
      path: null,
      wait: 0,
      goalKey: '',
      swept: false,
      moving: false,
    }));
    for (const p of g.people) settle(p, g.seed, g.t); // villages from before anyone counted the years
    if (d.price) g.price = unpackBytes(d.price, N * N);
    W.touch();
    g.syncLevees();
    g.refreshGround();
    g.weather.update(g.t, 0.0001, g.real);
    g.bmap = new Map(g.buildings.map(b => [b.id, b]));
    return g;
  }
}
