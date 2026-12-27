// Every settlement of the tribe. One is played in full; the rest live on under a steward, by the
// same rules in daily sums: their own weather breaks their roofs, fills their stores and sends word.
import { note } from './almanac.js';
import { Rng, clamp, lerp, smooth } from './util.js';
import { N, SITES, siteOf } from './terrain.js';
import { joins, parcels, priceOf, unlock } from './plots.js';
import { BIG, SYS, Weather, YEAR, called } from './weather.js';
import { Globe } from './globe.js';
import { SEATS, bearings, layOut, live, newVillage } from './folk.js';
import { warmOf, BUILD, LOW, RECIPE, crew, hailproof, resist, rooms, shutters, retire } from './defs.js';
import { bandSize, isPost, landed, ledgerRaid } from './war.js';
import { catchIn, taint } from './smoke.js';
import { DAY, Game } from './village.js';
import { mendAway } from './forest.js';
import { EASE } from './market.js';
import { effort, has, mood, mouthful, spread } from './laws.js';
import { COAL, burns, stoke } from './engines.js';
import { toil } from './heat.js';
import { drive, threshed } from './power.js';
import { allot, cutEarly, ration, standing } from './work.js';
import { SPADE, crowd, delve, plenty } from './level.js';
import { bathed, beeing, bees, breadOf, cheer, freeze, lessons, orchard, orchardLook, spoil, wheelRun } from './crafts.js';
import { REBUILD, refill } from './dams.js';
import { HASTE, LOAD, depart, fire, freight, mirror, railTo, reroute, tendLines, wireNews } from './rails.js';
import { recall } from './coast.js';
import { callIn, trips } from './trips.js';
import { answer, moves } from './moves.js';
import { countLinks } from './spans.js';
import { printing } from './press.js';
import { below } from './reaches.js';
import { COALS, away, cooling, piped } from './grid.js';
import { BEASTS, TIRED, lieFallow, mendSoil, muck, reaped, sicken, tend } from './land.js';
import { care, cradles } from './kin.js';
import { appetite, frail, grown, learn, lives, mourn, pack, remember, settle, worth, yearLine } from './people.js';

const STEP = 0.04,
  DUTY = 0.5; // idle settlements move in hour-long steps; about half of a day is work
export const SETTLE = { need: 16, leave: 8, parties: [6, 9] };
export const settleCost = n => ({ food: 20 + 6 * n, wood: 40, cloth: 6 });

export const VALLEYS = [
  { good: 'Kind, open ground and good soil.', bad: 'The river floods most years.' },
  { good: 'Rock everywhere and rich ore. Few floods.', bad: 'Thin soil, hard gales and cooler air.' },
  { good: 'Wide, deep, dark soil and plenty of clay.', bad: 'Great floods, heavy rain and little stone.' },
  { good: 'Warm winters and few great rains.', bad: 'Dust storms, drought and hardly a tree.' },
  { good: 'Timber without end, and sheltered from the wind.', bad: 'Little open ground, wet, and fires run far in a dry year.' },
];

/** River flow at which water first reaches a building. */
function reach(b, T, risk, banks) {
  let r = -1;
  if (risk) {
    r = 0;
    for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) r = Math.max(r, risk[z * N + x] || 0);
  }
  const up = b.y - T.plain(b.z),
    q =
      r >= 0
        ? r > 0.9
          ? 30
          : r > 0.6
            ? 46
            : r > 0.3
              ? 66
              : up < 3
                ? 95
                : 999
        : up < 0.5
          ? 30
          : up < 1.2
            ? 46
            : up < 2.2
              ? 70
              : up < 3
                ? 95
                : 999;
  return Math.round(q * (banks ? 1.25 : 1));
}

const H0 = R => R.home?.cell[0] || R.home?.cell[1]; // away from the first valley, the river does not run to Saltmere
export class Realm {
  constructor(seed) {
    this.reset(seed);
    this.game = new Game(seed);
    this.towns = [{ id: 1, name: 'Highwater', seed, days: 1, cell: [0, 0] }];
    this.lay();
    this.tie();
  }
  /** Set the settlements down in the world. Those from saves without a globe find the nearest land that suits them. */
  lay() {
    const first = this.towns.find(T => T.id === 1) || this.towns[0];
    this.origin ??= first.id === 1 || !first.cell ? first.seed : this.clim;
    this.globe = new Globe(this.clim, this.origin);
    const G = this.globe,
      held = new Set(['0,0']);
    if (!first.cell) first.cell = [0, 0];
    for (const p of [...this.towns, ...this.parties]) if (p.cell) held.add(p.cell.join());
    this.charted.add('0,0');
    for (const p of [...this.towns, ...this.parties]) {
      if (!p.cell) {
        let best = null,
          bd = 1e9;
        for (let z = -4; z <= 4; z++)
          for (let x = -5; x <= 5; x++) {
            const L = G.land(x, z),
              d = Math.hypot(x, z) + (L.site === siteOf(p.seed) ? 0 : 1.5);
            if (L.kind === 'valley' && !L.folk && !held.has(x + ',' + z) && d < bd) {
              bd = d;
              best = [x, z];
            }
          }
        for (let k = 6; !best; k++) if (!held.has(k + ',0')) best = [k, 0];
        p.cell = best;
        held.add(best.join());
      }
      G.fix(...p.cell, p.seed);
      const [x, z] = p.cell;
      for (let k = 0; k <= 12; k++) this.charted.add(Math.round((x * k) / 12) + ',' + Math.round((z * k) / 12));
    }
  }
  reset(clim) {
    this.clim = clim;
    this.here = 1;
    this.nextId = 2;
    this.tries = 0;
    this.parties = [];
    this.loads = [];
    this.scouts = [];
    this.charted = new Set();
    this.origin = undefined;
    this.found = null;
    this.villages = {};
    this.listeners = [];
    this.dirty = new Set();
  }
  on(fn) {
    this.listeners.push(fn);
  }
  emit(t, d) {
    for (const f of this.listeners) f(t, d);
  }
  /** The neighbours, in the lands where they really live. The village being played hears of them by the same names as before. */
  village(id) {
    const L = this.globe.land(...SEATS[id]);
    if (L.folk !== id) return null;
    const V = (this.villages[id] ||= newVillage(id, this.clim, this.game.t, L));
    return V;
  }
  homestead(id) {
    const T = this.globe.terrain(this.globe.land(...SEATS[id]));
    return (T.homestead ||= layOut(T, id));
  }
  neighbours() {
    const g = this.game,
      H = this.home;
    if (!H) return;
    for (const f of g.folk) {
      const V = this.village(f.id);
      if (!V) {
        f.gone = true;
        continue;
      }
      Object.assign(
        f,
        bearings(f.id, H.cell, (a, b) => this.trek(a, b)),
        { live: true, pop: V.pop, down: V.down || 0 },
      );
      f.plenty ??= V.plenty;
      const d = f.plenty - (f.had ?? f.plenty);
      V.plenty = clamp(V.plenty + d);
      f.had = f.plenty = V.plenty;
      if (f.mood !== V.mood) g.hear(f, V.mood);
    }
  }
  /** The sky over a settlement, played or not. */
  sky(T) {
    return T.id === this.here ? this.game.weather : T.W;
  }
  /** One sky over them all: the oldest settlement has the weather, and the rest get what reaches them of it. */
  tie(fresh) {
    const A = this.towns.reduce((a, b) => (b.id < a.id ? b : a), this.towns[0]);
    if (!A) return;
    for (const T of this.towns) {
      const W = this.sky(T);
      if (!W) continue;
      if (T === A) W.untie();
      else
        W.tie(
          () => this.sky(this.towns.find(q => q.id === A.id)),
          A.id,
          T.cell[0] - A.cell[0],
          T.cell[1] - A.cell[1],
          fresh === T ? T.t : 0,
        );
    }
    for (const id in SEATS) {
      const V = this.village(id);
      if (V) {
        V.W.tie(
          () => this.sky(this.towns.find(q => q.id === A.id)),
          A.id,
          SEATS[id][0] - A.cell[0],
          SEATS[id][1] - A.cell[1],
          V.fresh ? V.t : 0,
        );
        V.fresh = false;
      }
    }
    this.neighbours();
  }
  /** Fires on the hills: a settlement in a storm warns the one it will reach next. */
  signals(t) {
    const W = this.game.weather,
      H = this.home,
      id = (w, s) => (w.met ? s.kin : s.id);
    if (!H || this.towns.length < 2) return;
    for (const s of W.systems) {
      if (s.told || s.ghost || !BIG.includes(s.type) || s.t0 - t < 0.03 || s.t0 - t > 0.9) continue;
      const kin = id(W, s);
      if (kin === undefined) continue;
      for (const T of this.towns) {
        if (T === H || !T.W) continue;
        const o = T.W.systems.find(q => !q.ghost && id(T.W, q) === kin && q.t0 <= t && q.t0 + q.dur > t - 0.1);
        if (!o) continue;
        W.assure(s);
        const h = Math.max(1, Math.round((s.t0 - t) * 24));
        this.game.say(
          `Signal fires from ${T.name}: ${called(o.type, o.great).toLowerCase()} there now. ${s.type === o.type ? 'It' : `Expect ${SYS[s.type].name.toLowerCase()} here. It`} should reach us in about ${h} hour${h > 1 ? 's' : ''}.`,
          'warn',
        );
        break;
      }
    }
  }
  get home() {
    return this.towns.find(T => T.id === this.here);
  }
  town(id) {
    return this.towns.find(T => T.id === +id);
  }
  get pop() {
    let n =
      [...this.parties, ...this.scouts].reduce((s, p) => s + p.people.length, 0) +
      this.loads.reduce((s, l) => s + (l.people?.length || 0), 0);
    for (const T of this.towns) n += T.id === this.here ? this.game.pop : T.snap.people.length;
    return n;
  }
  /** What any settlement holds right now, played or not. */
  view(T) {
    if (T.id === this.here) {
      const g = this.game;
      return {
        pop: g.pop,
        housing: g.housing,
        res: g.res,
        cap: g.capacity,
        now: g.weather.now,
        gust: g.weather.gust,
        hurt: g.buildings.filter(b => b.prog >= 1 && b.hp < 0.8).length,
        buildings: g.buildings,
        era: g.era,
      };
    }
    const d = T.snap;
    return {
      pop: d.people.length,
      housing: this.sum(d, 'house'),
      res: d.res,
      cap: 90 + this.sum(d, 'cap'),
      now: T.W.now,
      gust: T.W.gust,
      hurt: d.buildings.filter(b => b.prog >= 1 && b.hp < 0.8).length,
      buildings: d.buildings,
      era: d.era,
    };
  }
  sum(d, k) {
    let s = 0;
    for (const b of d.buildings) if (b.prog >= 1) s += rooms(b, k);
    return s;
  }

  // ---------------------------------------------------------------- finding and founding
  /** Is this land known? Nobody may look at, or go to, a land that is not. */
  knows(cx, cz) {
    if (this.charted.has(cx + ',' + cz)) return true;
    const f = this.globe.land(cx, cz).folk;
    return !!f && !!this.game.folk.find(q => q.id === f)?.met;
  }
  /** On the edge of the known world, so scouts can set out for it. */
  edge(cx, cz) {
    if (this.knows(cx, cz)) return false;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if ((a || b) && this.knows(cx + a, cz + b)) return true;
    return false;
  }
  at(cx, cz) {
    return this.towns.find(T => T.cell[0] === cx && T.cell[1] === cz);
  }
  /** Days on the road between two lands. Long journeys find their stride. */
  trek(a, b) {
    return Math.round((0.5 + 0.85 * Math.pow(Math.max(0.6, Math.hypot(a[0] - b[0], a[1] - b[1])), 0.8)) * 10) / 10;
  }
  /** Lands that settlers could make a home in, nearest first. */
  scout() {
    const k = `${this.charted.size},${this.towns.length},${this.parties.length},${this.here},${this.game.folk.filter(f => f.met).length}`;
    if (this.found?.key === k) return this.found.list;
    const list = [];
    for (const c of this.charted) {
      const [x, z] = c.split(',').map(Number),
        s = this.site(x, z);
      if (s) list.push(s);
    }
    list.sort((a, b) => a.days - b.days);
    this.found = { key: k, list };
    return list;
  }
  /** A land as a place to settle, or null if it cannot be one. */
  site(cx, cz) {
    const L = this.globe.land(cx, cz);
    if (
      !this.knows(cx, cz) ||
      L.kind !== 'valley' ||
      L.folk ||
      this.at(cx, cz) ||
      this.parties.some(p => p.cell && p.cell[0] === cx && p.cell[1] === cz)
    )
      return null;
    const globe = this.globe;
    return {
      seed: L.seed,
      site: L.site,
      name: L.name,
      lat: L.lat,
      cell: [cx, cz],
      days: this.trek(this.home.cell, [cx, cz]),
      get terrain() {
        return globe.terrain(L);
      },
    };
  }

  // ---------------------------------------------------------------- scouts
  /** What the edge of a land looks like from next door: enough to know what to pack. */
  scoutCost(cx, cz) {
    const L = this.globe.land(cx, cz),
      d = Math.hypot(cx - this.home.cell[0], cz - this.home.cell[1]),
      c = { food: 6 + Math.round(4 * Math.pow(d, 0.8)) };
    if (L.kind === 'sea') {
      c.wood = 30;
      c.cloth = 4;
    }
    if (L.kind === 'range') c.cloth = 3;
    if (L.kind === 'ice') {
      c.cloth = 6;
      c.wood = 12;
    }
    return c;
  }
  scoutDays(cx, cz) {
    const k = this.globe.land(cx, cz).kind;
    return (
      Math.round(this.trek(this.home.cell, [cx, cz]) * (k === 'range' ? 2 : k === 'ice' ? 2.2 : k === 'sea' ? 1.5 : 1.6) * 10) /
      10
    );
  }
  get bands() {
    return 1 + Math.min(3, Math.floor(this.game.pop / 20));
  }
  cannotScout(cx, cz) {
    const g = this.game,
      c = this.scoutCost(cx, cz);
    if (this.knows(cx, cz)) return 'Already known';
    if (!this.edge(cx, cz)) return 'Too far beyond what is known';
    if (this.scouts.some(s => s.cell[0] === cx && s.cell[1] === cz)) return 'Scouts are on their way there';
    if (this.scouts.length >= this.bands) return 'Your scouts are all out';
    const k = Object.keys(c).find(q => g.res[q] < c[q]);
    if (k) return `Needs ${c[k]} ${k}`;
    if (g.pop < 6) return 'Too few people';
    if (g.danger() || g.bell || g.raid) return 'Wait for the danger to pass';
    return this.fit(g).length < 2 ? 'Too many are hurt or away' : '';
  }
  fit(g) {
    return g.people.filter(p => !p.trip && p.hp > 0.5 && grown(p, g.t)).sort((a, b) => (a.job ? 1 : 0) - (b.job ? 1 : 0));
  }
  explore(cx, cz) {
    const why = this.cannotScout(cx, cz);
    if (why) return why;
    const g = this.game,
      go = this.fit(g).slice(0, 2);
    g.pay(this.scoutCost(cx, cz));
    g.people = g.people.filter(p => !go.includes(p));
    g.assignJobs();
    this.scouts.push({
      id: this.nextId++,
      cell: [cx, cz],
      from: this.here,
      at: g.t + this.scoutDays(cx, cz),
      people: go.map(pack),
    });
    g.say(`${go.map(p => p.name).join(' and ')} set out to see what lies ${this.toward(cx, cz)}`, 'info');
    return '';
  }
  toward(cx, cz) {
    const [x, z] = this.home.cell,
      a = cx - x,
      b = cz - z;
    return `${b < 0 ? 'north' : b > 0 ? 'south' : ''}${a < 0 ? 'west' : a > 0 ? 'east' : ''}` || 'here';
  }
  /** Scouts come home with a story, a new land on the map, and now and then a wound. */
  chart(s) {
    const T = this.town(s.from) || this.home,
      here = T.id === this.here,
      g = this.game,
      L = this.globe.land(...s.cell),
      r = new Rng(this.clim + s.id * 977),
      hard = L.kind === 'ice' ? 0.4 : L.kind === 'range' ? 0.3 : L.kind === 'sea' ? 0.28 : 0.1,
      hurt = r.chance(hard);
    this.charted.add(s.cell.join());
    const gift =
        L.kind === 'sea'
          ? ['food', 14]
          : L.kind === 'range'
            ? ['ore', 6]
            : L.kind === 'ice'
              ? null
              : L.site === 4
                ? ['wood', 14]
                : L.site === 1
                  ? ['stone', 10]
                  : ['food', 8],
      d = here ? g : T.snap;
    for (const p of s.people) {
      const q = here ? this.join(g, p) : this.join(T.snap, p, T);
      remember(q, g.t, `Was first to see ${L.name}`);
    }
    if (hurt) {
      const q = d.people[d.people.length - 1];
      q.hp = Math.min(q.hp ?? 1, 0.45);
    }
    if (gift) {
      if (here) g.gain(...gift);
      else d.res[gift[0]] = Math.min(Math.max(d.res[gift[0]] || 0, 90 + this.sum(d, 'cap')), (d.res[gift[0]] || 0) + gift[1]);
    }
    if (here) g.assignJobs();
    else {
      this.jobs(d);
      this.dirty.add(T.id);
    }
    g.lore += 2;
    const S = g.stats;
    S.charted = (S.charted || 0) + 1;
    if (L.kind === 'sea') S.seas = (S.seas || 0) + 1;
    if (L.kind === 'ice') S.ices = (S.ices || 0) + 1;
    g.say(`Scouts are home from ${L.name}${gift ? `, with ${gift[1]} ${gift[0]}` : ''}${hurt ? '. One is hurt' : ''}`, 'good');
    this.emit('charted', { L, hurt, gift });
  }
  /** Why settlers cannot leave yet, or nothing at all. */
  cannot(n) {
    const g = this.game,
      c = settleCost(n);
    if (g.pop < Math.max(SETTLE.need, n + SETTLE.leave)) return `Needs ${Math.max(SETTLE.need, n + SETTLE.leave)} people here`;
    const k = Object.keys(c).find(q => g.res[q] < c[q]);
    if (k) return `Needs ${c[k]} ${k}`;
    if (g.danger() || g.bell || g.raid) return 'Wait for the danger to pass';
    return g.people.filter(p => !p.trip && p.hp > 0.5 && grown(p, g.t)).length < n ? 'Too many are hurt or away' : '';
  }
  settle(c, n, name) {
    const why = this.cannot(n);
    if (why) return why;
    const g = this.game,
      cost = settleCost(n);
    g.pay(cost);
    const go = g.people
      .filter(p => !p.trip && p.hp > 0.5 && grown(p, g.t))
      .sort((a, b) => (a.job ? 1 : 0) - (b.job ? 1 : 0))
      .slice(0, n);
    g.people = g.people.filter(p => !go.includes(p));
    g.assignJobs();
    this.parties.push({
      id: this.nextId++,
      seed: c.seed,
      name:
        String(name || c.name)
          .trim()
          .slice(0, 18) || c.name,
      days: c.days,
      cell: c.cell,
      at: g.t + c.days,
      res: { ...cost, stone: 12 },
      people: go.map(pack),
    });
    this.tries++;
    g.stats.founded = (g.stats.founded || 0) + 1;
    g.say(`${n} settlers set out for a new valley`, 'info');
    return '';
  }
  arrive(p) {
    if (!p.cell) {
      this.parties.push(p);
      this.lay();
      this.parties.pop();
    }
    this.globe.fix(...p.cell, p.seed);
    this.charted.add(p.cell.join());
    const g = new Game(p.seed, {
      t: this.game.t,
      clim: this.clim,
      people: p.people,
      res: p.res,
      known: this.game.known,
      folk: this.game.folk,
    });
    g.guide = false; // you know how it goes by now
    for (const k of ['field', 'lumber']) {
      // they break ground at once
      const h = g.terrain.home;
      let best = null,
        bd = 1e9;
      for (let z = h.z - 22; z < h.z + 22; z++)
        for (let x = h.x - 20; x < h.x + 26; x++) {
          const d =
            Math.hypot(x - h.x, z - h.z) +
            (k === 'field'
              ? 6 * Math.max(0, g.terrain.base[Math.min(N * N - 1, Math.max(0, z * N + x))] - g.terrain.plain(z) - 1)
              : 0);
          if (d < bd && d > 6 && g.canPlace(k, x, z).ok) {
            bd = d;
            best = [x, z];
          }
        }
      if (best) {
        const b = g.place(k, best[0] - Math.floor(BUILD[k].w / 2), best[1] - Math.floor(BUILD[k].d / 2), 0, true);
        b.prog = b.hp = 1;
      }
    }
    g.bmap = new Map(g.buildings.map(b => [b.id, b]));
    g.assignJobs();
    const T = { id: this.nextId++, name: p.name, seed: p.seed, days: p.days, cell: p.cell };
    this.store(T, g);
    this.game.measure();
    this.towns.push(T);
    this.tie(T);
    this.emit('settled', { T, n: p.people.length });
  }

  // ---------------------------------------------------------------- goods and folk between settlements
  gap(a, b) {
    return this.trek(a.cell, b.cell);
  }
  /** Send goods or people from one settlement to another. Either may be the one being played. */
  send(from, to, k, n) {
    if (this.loads.length >= 2 + this.towns.length * 2) return 'All your carriers are on the road';
    const A = this.town(from),
      B = this.town(to),
      here = A.id === this.here,
      src = here ? this.game : A.snap,
      line = (here || B.id === this.here) && railTo(this.game, here ? B.id : A.id),
      rail = !!line && (k !== 'people' ? n <= LOAD : true),
      load = {
        id: this.nextId++,
        from: A.id,
        to: B.id,
        at: this.game.t + this.gap(A, B) * (rail ? HASTE : 1),
        gone: this.game.t,
      };
    if (k === 'people') {
      if (src.people.length - n < 4) return 'Too few would be left';
      const go = src.people
        .filter(p => !p.trip && p.hp > 0.5 && grown(p, src.t))
        .sort((a, b) => (a.job ? 1 : 0) - (b.job ? 1 : 0))
        .slice(0, n);
      if (go.length < n) return 'Nobody can be spared';
      src.people = src.people.filter(p => !go.includes(p));
      if (here) src.assignJobs();
      load.people = go.map(pack);
    } else {
      if (Math.floor(src.res[k]) < n) return `Not enough ${k}`;
      src.res[k] -= n;
      load.res = { [k]: n };
    }
    if (rail && fire(this.game)) {
      load.rail = true;
      if (here) depart(this.game, line);
    } else load.at = this.game.t + this.gap(A, B);
    this.loads.push(load);
    return '';
  }
  deliver(l) {
    if (l.rail && l.to === this.here) {
      const q = railTo(this.game, l.from);
      if (q) depart(this.game, q, true);
    }
    const T = this.town(l.to) || this.home,
      A = this.town(l.from),
      here = T.id === this.here,
      what = l.people
        ? `${l.people.length} people`
        : Object.entries(l.res)
            .map(([k, n]) => `${n} ${k}`)
            .join(', ');
    if (l.people) for (const p of l.people) here ? this.join(this.game, p) : this.join(T.snap, p, T);
    else
      for (const k in l.res)
        if (here) this.game.gain(k, l.res[k]);
        else if (k === 'coin') T.snap.res.coin = (T.snap.res.coin || 0) + l.res.coin;
        else T.snap.res[k] = Math.max(T.snap.res[k], Math.min(90 + this.sum(T.snap, 'cap'), T.snap.res[k] + l.res[k]));
    if (here) {
      this.game.assignJobs();
      this.game.say(`${what} came from ${A?.name || 'the road'}`, 'good');
    } else {
      this.jobs(T.snap);
      this.dirty.add(T.id);
      this.game.say(`${what} reached ${T.name}`, 'good');
    }
  }
  join(d, p, T, how = '') {
    const h = d.hearth || d.buildings.find(b => b.kind === 'hearth'),
      r = d.rng || (T.rng ||= new Rng(T.seed + 5)),
      box = { people: d.people, nextId: d.nextId, rng: r, seed: T?.seed ?? d.seed, t: T?.t ?? d.t };
    const q = Game.prototype.addPerson.call(box, h.x + 1.5 + r.range(-2, 2), h.z + 4, how);
    d.nextId = box.nextId;
    if (p) Object.assign(q, p);
    return q;
  }

  // ---------------------------------------------------------------- moving the eye from one to another
  /** Put a settlement in a steward's hands. */
  store(T, g) {
    recall(g);
    callIn(g);
    answer(g, this, 'room');
    if (g.movers?.phase !== 'train') g.movers = null;
    let raid = null;
    if (landed(g)) raid = g.raid.units.filter(u => u.side === 'foe').length;
    g.raid = null;
    g.bell = false;
    g.request = null;
    const d = (T.snap = JSON.parse(JSON.stringify(g.save())));
    T.t = g.t;
    T.W = Weather.load(JSON.parse(JSON.stringify(d.weather)));
    T.W.update(T.t, 1e-6, T.t * DAY);
    const banks = g.water.leveeCells.length > 10;
    for (const b of d.buildings) b.fq = reach(b, g.terrain, g.risk, banks);
    T.away = g.t;
    T.news = T.news || [];
    if (raid) this.raided(T, d, T.W.now, raid);
    this.dirty.add(T.id);
  }
  /** Step into another settlement and play it. */
  visit(id) {
    const T = this.town(id),
      was = this.home,
      old = this.game;
    if (!T || T === was) return this.game;
    if (was && !old.over) this.store(was, old);
    const d = T.snap;
    d.weather = T.W.save();
    d.t = T.t;
    d.known = { ...old.known };
    d.lore = old.lore;
    d.bell = false;
    d.request = null;
    d.folk.forEach((f, i) => {
      f.rel = old.folk[i].rel;
      f.met = old.folk[i].met;
    });
    const g = Game.load(JSON.parse(JSON.stringify(d)), this.globe);
    if (T.t - (T.away ?? 0) > 0.25) this.resettle(g);
    g.guide ??= T.id === 1; // towns founded before this was kept
    g.stats.founded = Math.max(1, g.stats.founded || 0);
    g.requestT = Math.max(g.requestT || 0, g.t + 2);
    delete T.snap;
    delete T.W;
    delete T.gone;
    this.here = T.id;
    this.dirty.add(T.id);
    this.game = g;
    this.tie();
    mirror(g, this);
    g.assignJobs();
    return g;
  }
  /** What can be unlocked round the village being played: each parcel of plots, whether it lies next to the village's land, and its price. */
  parcels() {
    const open = this.game.land?.open || [];
    return parcels(this.globe, this.home.cell)
      .filter(p => !open.includes(p[0]))
      .map(p => ({ plots: p, near: joins(p, open), cost: priceOf(p, open) }));
  }
  /** Why this parcel cannot be unlocked now, or ''. */
  cannotUnlock(q) {
    const g = this.game;
    if (!q.near) return 'Unlock the land in between first';
    if (g.raid?.units) return 'Not while raiders are in the valley';
    if (g.fires.length) return 'Put the fires out first';
    return g.afford(q.cost) ? '' : 'Not enough wood';
  }
  /** Add a parcel to the village's land. The village is written down and taken up again on the wider map; time does not pass. */
  unlock(q) {
    const old = this.game,
      why = this.cannotUnlock(q);
    if (why) return why;
    old.pay(q.cost);
    const d = JSON.parse(JSON.stringify(old.save()));
    unlock(d, q.plots, { clim: this.clim, home: this.origin, cell: this.home.cell });
    const g = Game.load(d, this.globe);
    g.log = old.log;
    g.report = old.report;
    this.game = g;
    this.tie();
    reroute(g, true);
    g.assignJobs();
    return '';
  }
  /** Days have passed: the old flood is long gone and the river stands where the weather has put it. */
  resettle(g) {
    const w = g.water;
    w.h.fill(0);
    w.qx?.fill(0);
    w.qz?.fill(0);
    g.settleRiver();
    w.inflow = g.weather.discharge;
    if (g.weather.discharge > 12) w.advance(40, 700);
    for (const b of g.buildings) if (b.kind === 'dam' && b.up && !b.gap) refill(g, b);
    const s = clamp(0.62 - 0.55 * g.weather.dryness, 0.06, 0.9);
    for (let i = 0; i < w.soil.length; i++) if (w.h[i] < 0.05) w.soil[i] = s;
  }
  /** The settlement being played has died out. True if there is another to carry on from. */
  fall() {
    const T = this.home;
    this.towns = this.towns.filter(q => q !== T);
    this.gone = T;
    this.tie();
    return this.towns.length > 0;
  }

  // ---------------------------------------------------------------- time
  tick(dt) {
    const g = this.game,
      t = g.t,
      now = g.weather.now;
    if (
      (this.parties.length || this.loads.length || this.scouts.length) &&
      (g.weather.gust > 72 || now.snow > 0.55 || now.dust > 0.5)
    )
      for (const p of [...this.parties, ...this.loads, ...this.scouts]) p.at += dt * 0.7; // holed up by the weather
    for (const p of this.parties.filter(p => t >= p.at)) {
      this.parties.splice(this.parties.indexOf(p), 1);
      this.arrive(p);
    }
    for (const s of this.scouts.filter(s => t >= s.at)) {
      this.scouts.splice(this.scouts.indexOf(s), 1);
      this.chart(s);
    }
    for (const l of this.loads.filter(l => t >= l.at)) {
      this.loads.splice(this.loads.indexOf(l), 1);
      this.deliver(l);
    }
    for (const T of [...this.towns]) if (T.snap) for (let k = 0; k < 600 && T.t + STEP <= t && T.snap; k++) this.step(T, STEP);
    for (const id in SEATS) {
      const V = this.village(id);
      if (V) for (let k = 0; k < 200 && V.t + STEP <= t; k++) live(V, this.homestead(id), STEP, DAY);
    }
    this.neighbours();
    {
      const L = below(g),
        f = g.folk.find(q => q.id === 'saltmere'),
        V = this.villages.saltmere,
        gap = g.buildings.find(b => b.kind === 'dam' && b.gap && !b.told);
      if (gap && V && f && !f.gone && !H0(this) && L.last > 28 && g.t - (gap.burstT ?? -9) < 0.8) {
        gap.told = true;
        V.wet = Math.max(V.wet, 7);
        f.rel = clamp(f.rel - 0.2);
        g.say('The lake from your dam has gone through Saltmere. They will not soon forget it.', 'bad');
      }
    }
    this.signals(t);
    this.railT ??= t;
    if (t - this.railT > 0.01 || t < this.railT) {
      const e = clamp(t - this.railT, 0, 0.1);
      this.railT = t;
      tendLines(g, e, this);
      wireNews(g, this);
      freight(g, this);
      trips(g, this);
      moves(g, this);
      printing(g, this.home.name, this.album);
    }
  }
  tell(T, text, tone) {
    T.news.unshift({ t: T.t, text, tone });
    T.news.length = Math.min(T.news.length, 8);
    this.game.say(`${T.name}: ${text}`, tone);
  }

  /** One hour under the steward. */
  step(T, dt) {
    const d = T.snap,
      W = T.W,
      R = d.res,
      r = (T.rng ||= new Rng(T.seed + 5));
    T.t += dt;
    d.t = T.t;
    const now = W.update(T.t, dt, T.t * DAY),
      gust = W.gust,
      q = W.discharge,
      C = W.cells || [];
    note(d.book, T.t, dt, now, gust, q);
    d.snow = clamp((d.snow || 0) + (now.snow * 2.6 - Math.max(0, now.temp) * 0.16 - now.rain * 1.5) * dt);
    d.ice = clamp((d.ice || 0) + (now.glaze * 2.1 - Math.max(0, now.temp) * 0.45 - 0.1) * dt, 0, 1.5);
    this.weather(T, d, W, now, gust, q, C, dt);
    mendAway(d, dt);
    if (d.hitDam) {
      d.hitDam = false;
      this.tell(T, 'the dam has burst, and the lake went down the valley', 'bad');
    }
    // hands and what they make
    const at = new Map(),
      kind = new Map(d.buildings.map(b => [b.id, b.kind]));
    let free = 0;
    for (const p of d.people)
      if (p.job) at.set(p.job, (at.get(p.job) || 0) + worth(p, kind.get(p.job), T.t));
      else if (grown(p, T.t)) free++;
    const pop = d.people.length,
      mouths = appetite(d.people, T.t),
      lean = R.food < pop * 4;
    if (lean)
      for (const b of d.buildings)
        if (at.has(b.id) && !['field', 'fold', 'fisher', 'harbour', 'glass', 'orchard'].includes(b.kind)) {
          free += at.get(b.id);
          at.delete(b.id);
        } // hungry villages drop everything and forage
    const cap = 90 + this.sum(d, 'cap'),
      gain = (k, n) => {
        R[k] = k === 'coin' ? R[k] + n : Math.min(Math.max(cap, R[k]), R[k] + n);
      };
    d.sharp = Math.max(0, (d.sharp || 0) - dt);
    const tools =
        (d.known.tools ? 1.25 : 1) *
        (1 + 0.08 * (d.known.craft || 0)) *
        (d.sharp > 0 ? 1.2 : 1) *
        (1 + (d.paid || 0)) *
        (1 + 0.08 * (d.lit || 0)) *
        (1 + EASE * (d.bustle || 0)),
      bad = clamp(1 - Math.max(0, gust - 40) / 80 - now.rain * 0.3 - now.snow * 0.35 - now.dust * 0.45, 0.15, 1),
      work =
        DUTY *
        (d.ease || 1) *
        effort(d) *
        (has(d, 'rest') ? 5 / 6 : has(d, 'long') ? 1.1 : 1) *
        tools *
        (0.65 + d.spirit * 0.5) *
        dt *
        toil(now.temp - 3);
    if (d.nets) {
      const by = new Map(d.buildings.map(b => [b.id, b]));
      drive(
        d.nets,
        k => by.get(k),
        b =>
          b.prog < 1 || (q > (b.fq ?? 999) && !b.stilts)
            ? 0
            : BUILD[b.kind].slots
              ? Math.min(1, at.get(b.id) || 0)
              : b.kind === 'thresher'
                ? 1
                : b.kind === 'dynamo' || b.kind === 'watertower'
                  ? 0.5
                  : 0,
        1,
      );
    }
    away(d, now, W, T.t, dt);
    const wet = d.buildings.some(
      b => (b.kind === 'well' || (b.kind === 'cistern' && b.water > 0.1) || (b.kind === 'dam' && b.lake > 0.12)) && b.prog >= 1,
    );
    let saw = 0,
      bread = 0,
      heal = 0,
      keep = 0,
      warm = 0,
      beds = 0;
    for (const b of d.buildings) {
      const D = BUILD[b.kind],
        n = at.get(b.id) || 0,
        eff = (q > b.fq && !D.floats ? 0 : 1) * (0.4 + 0.6 * b.hp),
        k = n * work * eff;
      if (b.prog < 1) {
        b.prog = Math.min(1, b.prog + (dt * 2.6 * Math.min(3, free) * DUTY * bad) / D.work);
        continue;
      }
      if (D.house) {
        const m = rooms(b, 'house');
        beds += m;
        warm += m * b.wall * warmOf(b);
      }
      if (b.kind === 'field') this.crop(b, d, now, W, C, q, n, wet, dt, gain);
      else if (b.kind === 'fold') this.flock(T, b, d, now, W, C, q, n * DUTY * 1.6, dt, gain);
      else if (b.kind === 'lumber') {
        const cut = k * 17 * bad;
        b.cut = (b.cut || 0) + cut;
        if (d.trees.length > 90) gain('wood', cut * (1 + Math.min(0.6, saw)));
        if (b.cut > 8) {
          b.cut -= 8;
          if (d.trees.length > 90 && r.chance(0.7)) {
            const i = r.int(0, d.trees.length / 3 - 1) * 3;
            if (b.replant === false) d.trees.splice(i, 3);
            else d.trees[i + 2] = 30;
          }
        }
      } else if (b.kind === 'quarry') gain('stone', k * 8 * bad * (1 + 0.5 * (b.drive || 0)));
      else if (b.kind === 'weaver') gain('cloth', k * 2.6 * (1 + 0.8 * (b.drive || 0)));
      else if (b.kind === 'earthpit') {
        b.full = plenty(d.earth || 0, 1);
        if (now.temp > -4 && !b.full) d.earth = (d.earth || 0) + delve(b, k * SPADE * bad * crowd(n));
      } else if (b.kind === 'claypit') {
        if (now.temp > -2) gain('clay', k * 10 * bad * (1 + 0.5 * (b.drive || 0)));
      } else if (b.kind === 'fisher')
        gain(
          'food',
          k *
            4.6 *
            bad *
            (1 - 0.8 * clamp((q - 16) / 22)) *
            (now.temp < -3 ? 0.45 : 1) *
            catchIn(taint(b, d.buildings, o => at.get(o.id) || 0, q)),
        );
      else if (b.kind === 'glass') gain('food', Math.min(1, n) * eff * b.roof * (1 - 0.6 * now.cloud) * tools * 7.5 * dt * DUTY);
      else if (b.kind === 'sky') this.game.lore += k * 0.75;
      else if (b.kind === 'mill') {
        b.power = gust > 52 ? 0 : Math.min(1, n) * smooth(5, 24, now.wind) * eff;
        bread += breadOf([b]);
      } else if (b.kind === 'healer') heal = n;
      else if (b.kind === 'sawmill')
        saw += Math.min(1, n) * eff * Math.max(b.race === 0 ? 0 : wheelRun(q, now.temp, false), b.drive || 0) * 0.6;
      else if (this.crafts(b, d, now, W, C, q, n, dt, k, eff, gain)) bread += breadOf([b]);
      else if (b.kind === 'granary') keep += D.keeps * (1 + (b.lv || 0));
      else if (b.kind === 'dryer') keep += b.dried || 0;
      else if (b.kind === 'cistern') b.water = clamp((b.water || 0) + (now.rain * 1.9 - 0.03) * dt);
      else if (b.kind === 'mine' || b.kind === 'colliery') {
        b.water = clamp((b.water || 0) + (now.rain * 0.75 - 0.1 - 0.12 * n - 0.9 * (b.drive || 0)) * dt);
        gain(
          b.kind === 'mine' ? 'ore' : 'coal',
          k *
            (b.kind === 'mine' ? 6 : 7.8) *
            (1 + 0.3 * (b.drive || 0)) *
            smooth(0.6, 0.35, b.water) *
            (siteOf(T.seed) === 1 ? 1.4 : 1),
        );
      } else if (b.kind === 'smithy') {
        const use = 0.7 * dt;
        if (n && R.iron >= use) {
          R.iron -= use;
          d.sharp = 0.3;
        }
      } else if (RECIPE[b.kind]) {
        const P = RECIPE[b.kind],
          make = k * P.rate * (1 + 0.6 * (b.drive || 0)) * (b.kind === 'kiln' ? 1 - 0.75 * now.rain : 1);
        if (make > 0 && R[P.to] < cap && Object.keys(P.from).every(m => R[m] >= P.from[m] * make + (m === 'wood' ? 12 : 0))) {
          for (const m in P.from) R[m] -= P.from[m] * make;
          gain(P.to, make);
        }
      }
    }
    if (free > 2 && gust < 50 && T.gone?.length && !lean) {
      const b = T.gone[0],
        c = BUILD[b.kind].cost;
      if (Object.keys(c).every(k => R[k] >= c[k] + (k === 'wood' ? 10 : 0))) {
        for (const k in c) R[k] -= c[k];
        T.gone.shift();
        d.buildings.push(
          Object.assign(b, {
            prog: 0.01,
            hp: 1,
            roof: 1,
            wall: 1,
            base: 1,
            lv: 0,
            brace: false,
            strap: false,
            fire: 0,
            want: BUILD[b.kind].slots || 0,
          }),
        );
      }
    }
    gain('food', free * (lean ? 1.6 : 1.15) * DUTY * bad * (now.temp > 8 ? 1 : now.temp > 1 ? 0.65 : 0.3) * dt);
    gain('wood', free * 0.22 * dt);
    d.raidT ??= T.t + r.range(5, 9);
    if (now.temp < -4 || W.dryness > 0.8) d.raidT -= dt * 0.7;
    if (T.t > d.raidT && pop >= 22 && gust < 55 && q < 34 && now.rain < 0.5)
      this.raided(T, d, now, Math.max(3, Math.round(bandSize(pop, d.era) * r.range(0.5, 0.85))));
    for (const p of d.people)
      if (p.job && isPost(d.buildings.find(b => b.id === p.job)?.kind)) p.drill = Math.min(1, (p.drill || 0) + 0.1 * dt);
    // stomachs and hearths
    R.food -= (mouths - Math.min(mouths, bread) / 3) * 0.78 * dt * mouthful(d) * ration(R.food / Math.max(0.1, mouths * 0.78));
    const kept = clamp(keep / Math.max(1, R.food));
    R.food -= Math.max(0, R.food) * (1 - 0.7 * kept) * dt * (d.known.smoke ? 0.006 : 0.018) * spoil(now.temp, d.buildings);
    let burn = pop * Math.max(0, 7 - now.temp) * 0.017 * dt * (1 - (beds ? warm / Math.max(beds, pop) : 0)),
      fuel = R.coal > 5 ? burn * 0.75 : 0;
    R.coal = Math.max(0, (R.coal || 0) - fuel / COAL);
    burn -= fuel;
    const cold = burn > 0 && R.wood < burn;
    R.wood = Math.max(0, R.wood - burn);
    const starving = R.food <= 0;
    if (starving) R.food = 0;
    d.spirit = clamp(
      d.spirit +
        (Math.min(
          1,
          0.62 +
            (R.food > pop * 4 ? 0.12 : R.food < pop ? -0.3 : 0) -
            (Math.max(0, pop - beds) / Math.max(1, pop)) * 0.4 -
            (cold ? 0.2 : 0) +
            cheer(d.buildings, now.temp) +
            0.08 * (d.bustle || 0),
        ) +
          mood(d) -
          d.spirit) *
          dt *
          0.5,
    );
    T.want = starving || cold ? (T.want || 0) + dt : 0;
    if (starving && !T.cried) {
      T.cried = true;
      this.tell(T, 'we have no food left', 'bad');
    } else if (R.food > pop * 2) T.cried = false;
    if (T.want > 0.8 && pop > 4 && r.chance(dt * 1.6)) {
      /* but a stubborn few always hold on */ this.lose(T, d, r, 'left, cold and hungry');
      if (!T.snap) return;
    }
    {
      // fever after a flood, on the same rules as here
      const H = d.buildings.filter(b => BUILD[b.kind].house && b.prog >= 1),
        S = sicken(
          d,
          {
            foul: Math.min(
              1.3,
              (H.filter(b => q > (b.fq ?? 999) && !b.stilts && !BUILD[b.kind].floats).length / Math.max(3, H.length)) * 2.4,
            ),
            clean:
              1 -
              (piped(d.buildings) ? 0.3 : d.buildings.some(b => b.kind === 'cistern' && b.water > 0.15) ? 0.5 : 1) *
                (d.known.boil ? 0.35 : 1) *
                (bathed(d.buildings) ? 0.65 : 1) *
                (d.buildings.some(b => b.kind === 'well') ? 0.8 : 1),
            heal,
            t: T.t,
            pass: (d.known.med ? 0.3 : 1) * (has(d, 'apart') ? 0.5 : 1) * spread(d),
          },
          dt,
          r,
          (p, n) => {
            p.hp = Math.max(0.02, p.hp - n * frail(p, T.t));
          },
        );
      if (S.fresh.length && !d.fever) {
        d.fever = true;
        this.tell(T, 'fever has come after the flood', 'bad');
      } else if (!S.sick && d.fever) d.fever = false;
      const gone = d.people.find(p => p.sick > 0 && p.hp <= 0.03);
      if (gone && d.people.length > 4) {
        d.people.splice(d.people.indexOf(gone), 1);
        mourn(d.people, gone, T.t, 'to fever');
        this.tell(T, `${gone.name} died of fever`, 'bad');
      }
    }
    const taught = d.buildings.some(b => b.kind === 'school' && b.prog >= 1 && at.get(b.id));
    for (const p of d.people) {
      if (p.hp < 1 && !(p.sick > 0)) p.hp = Math.min(1, p.hp + (heal ? 0.8 : 0.35) * dt);
      if (p.job) learn(p, kind.get(p.job), dt * 0.2 * (taught ? 1.25 : 1));
    }
    if (!(T.t < d.jobsT)) {
      d.jobsT = T.t + 0.25;
      this.jobs(d);
    }
    const manned = k => d.buildings.reduce((s, b) => s + (b.kind === k && b.prog >= 1 && !!at.get(b.id)), 0);
    this.families(T, d, dt, r, { room: cradles(beds, pop), ...care(manned, d.people, T.t) });
    if (T.t > (d.arriveT || 0)) {
      d.arriveT = T.t + r.range(0.8, 1.6) * (has(d, 'open') ? 0.5 : 1);
      const room = beds - pop,
        se = T.W.season(T.t);
      if (room > 0 && !has(d, 'closed') && d.spirit > 0.48 && R.food > pop * (se === 3 ? 5 : se === 2 ? 4 : 2.5) && gust < 60) {
        const n = Math.min(room, r.int(1, 2) + Math.floor(pop * 0.04));
        for (let i = 0; i < n; i++) this.join(d, null, T);
      }
      this.jobs(d);
    }
  }

  /** The trades of crafts.js, away from your eyes. True if this was one of them. */
  crafts(b, d, now, W, C, q, n, dt, k, eff, gain) {
    const wet = q > (b.fq ?? 999);
    switch (b.kind) {
      case 'orchard':
        gain(
          'food',
          orchard(b, dt, n, {
            temp: now.temp,
            gust: W.gust * 0.85,
            hail: W.hailAt(b.x + 2, b.z + 2, now, C),
            soil: 0.5 - 0.45 * Math.min(1, W.dryness),
            bees: bees(d.buildings, b),
            craft: 1 + 0.08 * (d.known.craft || 0),
          }),
        );
        b.spoilt = '';
        b.look = orchardLook(b, now.temp);
        return true;
      case 'hive':
        gain('food', wet ? 0 : 4.5 * 0.55 * beeing(now) * dt);
        return true; // bees sleep at night: a little over half the day is left
      case 'wheel':
        b.power = (b.race === 0 ? 0 : wheelRun(q, now.temp, wet)) * (0.4 + 0.6 * b.hp);
        return true;
      case 'watermill':
        b.power = (b.race === 0 ? 0 : wheelRun(q, now.temp, wet)) * Math.min(1, n) * eff;
        return true;
      case 'icehouse':
        b.ice = freeze(b.ice, now.temp, dt, wet);
        return true;
      case 'bath': {
        const ok = !wet && d.res.wood > 10;
        if (ok) d.res.wood -= (0.5 + 0.02 * d.people.length) * dt;
        b.lit = ok ? 1 : 0;
        return true;
      }
      case 'school':
        this.game.lore += k * lessons(d.people.filter(p => !grown(p, d.t)).length);
        return true;
      case 'engine': {
        const net = d.nets?.find(q => q.src.includes(b.id)),
          go = n > 0 && !wet && stoke(d.res, burns(net?.have ? net.need / net.have : 0) * dt);
        b.power = go ? eff : 0;
        b.lit = go ? 0.7 : 0;
        return true;
      }
      case 'plant': {
        const go = n > 0 && !wet && stoke(d.res, (COALS[0] + (COALS[1] - COALS[0]) * 0.4) * dt);
        b.power = go ? cooling(q, now.temp) : 0;
        b.lit = go ? 0.6 : 0;
        return true;
      }
      case 'tavern':
        b.open = n && !wet && d.res.food > d.people.length * 2 ? 1 + clamp(Math.max(now.rain, now.snow) * 1.5) : 0;
        if (b.open) d.res.food -= 0.012 * d.people.length * dt;
        return true;
      case 'harbour':
        if (W.gust < 46 && !(now.fog > 0.4) && now.temp > -9) gain('food', k * 8.5);
        return true;
      case 'dam': {
        // the steward opens the gates in good time, but there are floods no gate can pass
        if (b.gap) {
          b.power = b.lake = 0;
          if (n && q < 30 && Object.keys(REBUILD).every(m => d.res[m] >= REBUILD[m] + 10)) {
            for (const m in REBUILD) d.res[m] -= REBUILD[m];
            b.gap = null;
            b.up = false;
            b.base = b.hp = 1;
          }
          return true;
        }
        b.lake = clamp((b.lake || 0) + (q > 5 ? 0.9 : -0.04) * dt);
        b.power = n ? eff * smooth(0.12, 0.35, b.lake) : 0;
        b.load ??= 1;
        b.sill ??= b.crest - 1;
        if (q > 78) {
          b.base -= (q - 78) * (n ? 0.06 : 0.2) * dt;
          if (b.base <= 0) {
            b.gap = [Math.max(b.x, b.g0 - 4), Math.min(b.x + b.w - 1, b.g1 + 4)];
            b.base = 0.05;
            d.hitDam = true;
          }
        }
        return true;
      }
    }
    return [
      'pylon',
      'hydro',
      'cell',
      'watertower',
      'radio',
      'lighthouse',
      'seawall',
      'station',
      'telegraph',
      'press',
      'photo',
      'gauge',
      'memorial',
      'dynamo',
      'sluice',
      'balloon',
      'firehall',
      'boathouse',
      'dome',
      'windpump',
      'hall',
      'warehouse',
      'raft',
      'cob',
      'thresher',
    ].includes(b.kind);
  }

  /** Pairs, births, birthdays and old age, away from your eyes. */
  families(T, d, dt, r, lot) {
    const c = { born: 0, died: 0 },
      line = yearLine(d.stats, T.t);
    line.pd = (line.pd || 0) + d.people.length * dt;
    for (const e of lives(d.people, dt, r, { ...lot, t: T.t, fed: d.res.food > d.people.length * 2.5, spirit: d.spirit })) {
      if (e.type === 'born') {
        const q = this.join(d, null, T, 'born');
        Object.assign(q, {
          born: T.t,
          up: false,
          par: [e.p.name, e.o.name],
          skin: r.chance(0.5) ? e.p.skin : e.o.skin,
          home: e.p.home,
          trait: undefined,
        });
        settle(q, T.seed, T.t);
        q.log = [];
        remember(q, T.t, `Born to ${e.p.name} and ${e.o.name} in ${T.name}`);
        for (const o of [e.p, e.o]) remember(o, T.t, `Had a child, ${q.name}`);
        c.born++;
      }
      if (e.type === 'old' && d.people.length > 1) {
        d.people.splice(d.people.indexOf(e.p), 1);
        mourn(d.people, e.p, T.t, 'of old age');
        c.died++;
        if (this.pop < 80) this.tell(T, `${e.p.name} died at ${e.age}`);
      }
    }
    if (c.born || c.died) {
      const s = d.stats,
        q = yearLine(s, T.t);
      q.born += c.born;
      q.died += c.died;
      s.born = (s.born || 0) + c.born;
    }
  }

  /** The same roofs, walls and footings, tried by that valley's own storms. */
  weather(T, d, W, now, gust, q, C, dt) {
    const hit = (T.hit ||= { dmg: 0, lost: [], dead: 0 }),
      twist = !!W.twister,
      s = now.storm;
    if (s && now.stormK > 0.3) {
      if (hit.id !== s.id) {
        hit.id = s.id;
        d.stats.storms++;
        this.game.lore += 0.7;
      }
      hit.name = s.type;
    }
    let hands = 0;
    for (const p of d.people) if (!p.job) hands++;
    let mend = gust < 50 && now.rain < 0.4 ? Math.max(1, hands) * DUTY * 0.9 * dt : 0;
    for (const b of [...d.buildings]) {
      const D = BUILD[b.kind];
      if (b.prog < 1 || b.kind === 'hearth') continue;
      const was = b.hp,
        x = b.x + b.w / 2,
        z = b.z + b.d / 2,
        deep = (b.kind === 'link' ? 0 : D.floats ? 0.2 : 1) * Math.max(0, (q - (b.fq ?? 999)) / 30) - (b.stilts ? 1.15 : 0);
      if (b.kind === 'bridge') {
        if (q > 58) b.base -= (q - 58) * 0.012 * dt * 3;
      } else if (!LOW.includes(b.kind)) {
        b.barred = gust > 60 && !!d.known.shutter && shutters(b.kind);
        const tw = twist ? W.twistAt(x, z) : 0,
          over = gust * 0.9 + tw - resist(b),
          hail = W.hailAt(x, z, now, C),
          P = hailproof(b);
        if (over > 0) b.roof -= Math.pow(over / 28, 1.3) * 3.4 * dt * (tw > 40 ? 3 : 1);
        if (hail > P) b.roof -= (hail - P) * 2.6 * dt;
        if (d.ice > 0.5) b.roof -= (d.ice - 0.5) * 2.4 * dt * (b.brace ? 0.5 : 1);
        if (b.roof < 0) {
          b.wall += b.roof * 0.5;
          b.roof = 0;
        }
        if (b.roof < 0.2) b.wall -= (Math.max(0, gust * 0.9 + tw - resist(b) * 0.6) / 28) * 2.2 * dt;
        if (deep > 0) {
          b.wall -= Math.min(1.2, deep) * 1.8 * dt * (b.foot ? 0.6 : 1) * (D.rot ?? 1);
          b.base -= Math.min(1, deep) * 0.5 * dt * (b.foot ? 0.3 : 1);
          if (D.cap && !b.stilts) d.res.food *= 1 - Math.min(0.9, deep * 1.6) * dt;
        }
      }
      Game.prototype.sum.call(null, b);
      if (b.hp < was) hit.dmg += was - b.hp;
      if (b.kind !== 'field' && !LOW.includes(b.kind) && (b.wall <= 0 || b.base <= 0)) {
        if (b.lv > 0 && b.base > 0) {
          b.lv--;
          b.wall = 0.55;
          b.roof = 0.15;
          b.want = Math.min(b.want, crew(b));
          hit.lost.push('a floor of a ' + D.name.toLowerCase());
        } else {
          d.buildings.splice(d.buildings.indexOf(b), 1);
          if (b.kind !== 'link') (T.gone ||= []).push(b);
          hit.lost.push(D.name.toLowerCase());
          for (const p of d.people) {
            if (p.job === b.id) p.job = 0;
            if (p.home === b.id) p.home = 0;
          }
          if (twist && d.people.length > 4 && T.rng.chance(0.25)) {
            this.lose(T, d, T.rng, '');
            hit.dead++;
            if (!T.snap) return;
          }
        }
      } else if (mend > 0 && b.hp < 0.99 && d.res.wood > 1) {
        const n = Math.min(mend, 1 - b.hp) / Math.max(1, D.work * 0.6);
        mend -= n;
        Game.prototype.mendParts.call(Game.prototype, b, n);
        d.res.wood = Math.max(0, d.res.wood - n * (D.cost.wood || 6) * 0.45);
      }
    }
    for (const l of countLinks(d.buildings)) d.buildings.splice(d.buildings.indexOf(l), 1);
    // word comes once the sky has cleared
    if (now.stormK < 0.1 && gust < 45 && q < 30 && (hit.dmg > 0.35 || hit.lost.length)) {
      const what =
          {
            gale: 'the gale',
            squall: 'the squall',
            hail: 'hail',
            thunder: 'thunder',
            twister: 'a twister',
            icestorm: 'ice',
            blizzard: 'the blizzard',
            deluge: 'the flood',
            icejam: 'the flood',
          }[hit.name] || 'the storm',
        tally = {};
      for (const k of hit.lost) tally[k] = (tally[k] || 0) + 1;
      const list = Object.entries(tally).map(([k, n]) =>
        n > 1 ? `${n} ${k}s` : /^a /.test(k) ? k : /s$/.test(k) ? `the ${k}` : `a ${k}`,
      );
      this.tell(
        T,
        hit.lost.length
          ? `${what} took ${list.length > 2 ? hit.lost.length + ' buildings' : list.join(' and ')}${hit.dead ? `, and ${hit.dead} died` : ''}. We are rebuilding.`
          : `${what} damaged some roofs. We are mending them.`,
        hit.lost.length ? 'bad' : 'warn',
      );
      T.hit = { dmg: 0, lost: [], dead: 0, id: hit.id };
    } else if (now.stormK < 0.1) hit.dmg = Math.max(0, hit.dmg - dt * 0.2);
  }
  /** Raiders reach a village you are not watching. */
  raided(T, d, now, n) {
    const r = (T.rng ||= new Rng(T.seed + 5)),
      { won, taken } = ledgerRaid(d, r, now, n, T.W),
      got = Object.entries(taken)
        .map(([k, v]) => `${v} ${k}`)
        .join(' and ');
    d.raidT = T.t + r.range(9, 15);
    d.raid = null;
    this.tell(
      T,
      won
        ? `${n} raiders came, and our guard sent them home with nothing`
        : `${n} raiders came${got ? ` and carried off ${got}` : ''}`,
      won ? 'good' : 'bad',
    );
    if (!won) d.spirit = clamp(d.spirit - 0.08);
  }
  crop(b, d, now, W, C, q, n, wet, dt, gain) {
    const hardy = d.known.seed,
      damp = Math.max(1 - 0.85 * Math.min(1, W.dryness), wet ? 0.6 : 0),
      fT = now.temp < 4 ? 0 : smooth(4, 14, now.temp) * (1 - 0.6 * smooth(30, 38, now.temp));
    if (q > b.fq) b.fert = Math.min(1.45, b.fert + 0.06 * dt);
    if (mendSoil(b, dt, W.season(d.t) === 3, d.known.muck)) this.jobs(d);
    if (b.rest) return;
    if (b.health > 0.05)
      b.grow = Math.min(
        1,
        b.grow +
          0.6 *
            fT *
            smooth(0.1, 0.6, damp) *
            (0.35 + 0.65 * Math.min(1, n / 2) * 0.8) *
            (1 - 0.45 * now.cloud) *
            Math.min(1.25, b.fert) *
            dt,
      );
    if (q > b.fq) b.health -= 1.5 * dt;
    if (damp < 0.12) b.health -= (hardy ? 0.12 : 0.4) * dt;
    if (now.temp < -1.5 && b.grow > 0.08) b.health -= (hardy ? 0.12 : 0.45) * dt;
    const hail = W.hailAt(b.x + 2, b.z + 2, now, C);
    if (hail > 0.6) b.health -= (hail - 0.4) * (b.mats ? 0.35 : 2.6) * dt * 1.5;
    if (now.dust > 0.2) b.health -= now.dust * (b.mats ? 0.15 : 0.55) * dt;
    if (b.health < 1 && now.temp > 5) b.health += 0.1 * dt * (0.5 + n / 2) * DUTY;
    b.health = clamp(b.health);
    if (b.health <= 0.05 && b.grow > 0.05) {
      b.grow = 0;
      b.health = 1;
    }
    const early = b.grow < 1 && cutEarly(b, W.season(d.t), d.mild ?? now.temp);
    if ((b.grow >= 1 || early) && n) {
      b.reap = (b.reap || 0) + dt * n * 3.4 * DUTY;
      if (b.reap >= 1) {
        gain(
          'food',
          Math.round(
            58 *
              (1 + 0.25 * threshed(d.buildings)) *
              (1 + 0.08 * (d.known.craft || 0)) *
              b.health *
              clamp(b.fert, 0.5, 1.4) *
              (early ? b.grow * 0.8 : 1),
          ),
        );
        b.reap = b.grow = 0;
        b.health = 1;
        reaped(b, d.known.muck);
        if (b.fert < TIRED - 0.03 && d.res.food > d.people.length * 5 && d.buildings.filter(o => o.kind === 'field').length > 1) {
          lieFallow(b);
          for (const p of d.people) if (p.job === b.id) p.job = 0;
          this.jobs(d);
        }
      }
    }
  }
  /** Fill empty places, always leaving a few hands free. */
  /** A steward's fold, on the same rules as yours. */
  flock(T, b, d, now, W, C, q, hands, dt, gain) {
    const deep = q > (b.fq ?? 999) ? Math.min(1.2, (q - b.fq) / 30) : 0,
      R = tend(
        b,
        {
          temp: now.temp,
          rain: now.rain,
          wet: Math.max(0.05, 0.5 - 0.45 * Math.min(1, W.dryness)),
          snow: d.snow || 0,
          hands,
          bell: W.gust > 60,
          gust: W.gust,
          hail: W.hailAt(b.x + 2, b.z + 2, now, C),
          flood: deep,
          water:
            d.buildings.some(o => (o.kind === 'well' || (o.kind === 'cistern' && o.water > 0.1)) && o.prog >= 1) ||
            (b.fq ?? 999) < 45
              ? 1
              : 0.6,
          shade: 0.2,
          season: W.season(T.t),
          year: Math.floor((T.t + W.flip) / YEAR),
        },
        dt,
        n => {
          const k = d.res.food > d.people.length ? Math.min(n, d.res.food) : 0;
          d.res.food -= k;
          return k;
        },
      );
    gain('food', R.food + R.meat);
    if (R.wool) gain('cloth', R.wool);
    muck(
      b,
      d.buildings.filter(o => o.kind === 'field'),
      R.dung,
      dt,
    );
    if (R.lost > 1) this.tell(T, `${R.lost} ${BEASTS[b.beast].many} ${R.why || 'lost'}`, 'bad');
  }
  jobs(d) {
    const W = this.towns.find(T => T.snap === d)?.W,
      now = W?.now?.temp ?? 12;
    d.mild = lerp(d.mild ?? now, now, 0.3);
    const S = standing({
      earth: d.earth || 0,
      days: d.res.food / Math.max(0.1, appetite(d.people, d.t) * 0.78),
      season: W ? W.season(d.t) : 0,
      mild: d.mild,
      res: d.res,
      cap: 90 + this.sum(d, 'cap'),
      pop: d.people.length,
      hurt: d.people.filter(p => p.hp < 0.7 || p.sick > 0).length,
      raid: false,
      building: d.buildings.some(b => b.prog < 1 || b.hp < 0.9),
    });
    allot(d.people, d.buildings, S, d.t, {
      drop: p => {
        p.job = 0;
        p.set = false;
      },
      take: (p, b) => {
        p.job = b.id;
      },
    });
  }
  lose(T, d, r, how) {
    const p = d.people.splice(r.int(0, d.people.length - 1), 1)[0];
    if (p) mourn(d.people, p, T.t, how ? 'who left' : 'to a storm');
    if (how && p) this.tell(T, `${p.name} has ${how}`, 'bad');
    if (!d.people.length) {
      this.towns = this.towns.filter(q => q !== T);
      delete T.snap;
      this.tie();
      this.game.say(`${T.name} stands empty. The last of them are gone.`, 'bad');
      this.emit('lost', { T });
    }
  }

  // ---------------------------------------------------------------- save and load
  pack(T) {
    const { W, rng, ...o } = T;
    if (T.id === this.here) {
      o.snap = this.game.save();
      o.t = this.game.t;
    } else {
      T.snap.weather = W.save();
      o.snap = T.snap;
    }
    return o;
  }
  save() {
    return {
      v: 2,
      clim: this.clim,
      here: this.here,
      nextId: this.nextId,
      tries: this.tries,
      parties: this.parties,
      loads: this.loads,
      scouts: this.scouts,
      charted: [...this.charted],
      origin: this.origin,
      seed: this.game.seed,
      album: this.album,
      villages: Object.values(this.villages).map(({ W, ...v }) => ({ ...v, W: W.save() })),
      towns: this.towns.map(T => this.pack(T)),
    };
  }
  static load(d) {
    const R = Object.create(Realm.prototype);
    for (const q of d.towns || []) retire(q.snap);
    if (!d.towns) {
      R.reset(d.weather?.clim ?? d.seed);
      R.game = Game.load(d);
      R.towns = [{ id: 1, name: 'Highwater', seed: d.seed, days: 1, cell: [0, 0] }];
      R.lay();
      R.tie();
      return R;
    } // a village from before there were others
    R.reset(d.clim);
    Object.assign(R, {
      here: d.here,
      nextId: d.nextId,
      tries: d.tries,
      parties: d.parties,
      loads: d.loads,
      towns: d.towns,
      scouts: d.scouts || [],
      charted: new Set(d.charted || []),
      origin: d.origin,
      album: d.album,
    });
    R.lay();
    const T = R.home || R.towns[0];
    R.here = T.id;
    R.game = Game.load(T.snap, R.globe);
    R.game.guide ??= T.id === 1;
    delete T.snap;
    for (const q of R.towns)
      if (q.snap) {
        q.W = Weather.load(q.snap.weather);
        q.W.update(q.t, 1e-6, q.t * DAY);
        q.news = q.news || [];
      }
    for (const v of d.villages || []) {
      const W = Weather.load(v.W);
      if (!W.now) W.update(v.t, 1e-6, v.t * DAY);
      R.villages[v.id] = { ...v, W };
    }
    R.tie();
    return R;
  }
}
export { SITES };
