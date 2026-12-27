// Moving house. Word gets about: a big village where life is good draws families from the neighbours, who lose them, and from
// lands far off, each with a reason to leave. And where life is bad, your own people go. Rules only; the walkers are drawn
// with everyone else in render.js.
import { FOLK } from './defs.js';
import { homesOf } from './folk.js';
import { has } from './laws.js';
import { PACE, grown, mourn, remember } from './people.js';
import { HASTE, depart, fire as stokeTrain, office, platform, railTo } from './rails.js';
import { pull } from './rents.js';
import { N } from './terrain.js';
import { clamp } from './util.js';
import { landed, whither } from './war.js';

export const FROM = 2, // the age (Village) at which people begin to come for the place itself
  WAIT = 0.9; // days they will stand at the edge of the village for an answer
const TRADES = { hollin: 'stone', saltmere: 'food', reedwick: 'craft' },
  LEARNT = { range: 'stone', valley: 'food', dry: 'fire', forest: 'wood', high: 'stone' },
  SIGHTS = ['market', 'tavern', 'healer', 'school', 'bath', 'station', 'press', 'radio', 'well'];
const up = b => b.prog >= 1;

/** What people elsewhere hear about life here, and how strongly it draws them, 0 to 1. */
export function fame(g) {
  const food = g.res.food / Math.max(1, g.pop * 0.78),
    room = g.housing - g.pop,
    seen = SIGHTS.filter(k => g.buildings.some(b => b.kind === k && up(b))).length,
    good = [],
    bad = [];
  (food > 8 ? good : food < 4 ? bad : []).push(food > 8 ? 'full stores' : 'thin stores');
  (g.spirit > 0.65 ? good : g.spirit < 0.48 ? bad : []).push(g.spirit > 0.65 ? 'high spirits' : 'low spirits');
  (room > 1 ? good : room < 1 ? bad : []).push(room > 1 ? 'empty homes' : 'no empty homes');
  if (seen > 2) good.push('plenty to do');
  if (g.pop >= 60) good.push('its size');
  if (g.sickly) bad.push('fever');
  if (g.raid) bad.push('raiders');
  const v =
    0.35 * g.spirit + 0.25 * clamp(food / 12) + 0.15 * clamp(room / 6) + 0.12 * clamp(seen / 6) + 0.13 * clamp(g.pop / 150);
  return { v: clamp(v - (g.sickly ? 0.1 : 0)), good, bad };
}
const comfortable = g => {
  const s = g.season;
  return g.spirit > (has(g, 'open') ? 0.38 : 0.48) && g.res.food > g.pop * (s === 3 ? 5 : s === 2 ? 4 : 2.2);
};

// ---------------------------------------------------------------- where they come from
const WHY = {
  flood: 'The flood took their homes',
  storm: 'Storms broke their homes',
  drought: 'Their wells and fields dried up',
  hunger: 'Their stores are empty',
  better: 'They have heard life is better here',
  asked: 'Your envoy asked them to come',
};
function neighbour(g, realm) {
  const L = [];
  for (const f of FOLK) {
    const V = realm.villages?.[f.id];
    if (!V || V.pop < 18 || g.folk.find(q => q.id === f.id)?.gone) continue;
    const why = V.mood === 'fine' ? (V.plenty < 0.3 ? 'hunger' : g.pop > V.pop * 1.2 ? 'better' : '') : V.mood;
    if (why)
      L.push([
        why === 'better' ? 1 : 3,
        { from: f.id, name: f.name, why: WHY[why] || WHY.better, flee: why !== 'better', most: V.pop - 14, skill: TRADES[f.id] },
      ]);
  }
  let r = g.rng.next() * L.reduce((s, q) => s + q[0], 0);
  return L.find(q => (r -= q[0]) <= 0)?.[1] || null;
}
function faraway(g, realm) {
  const [cx, cz] = realm.home.cell;
  for (let k = 0; k < 10; k++) {
    const x = cx + g.rng.int(-5, 5),
      z = cz + g.rng.int(-4, 4);
    if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) < 2) continue;
    const L = realm.globe.land(x, z);
    if (L.kind === 'sea' || L.kind === 'ice' || L.folk || realm.towns.some(T => T.cell.join() === x + ',' + z)) continue;
    const cold = Math.abs(L.lat) > 58,
      high = L.site === 1,
      why =
        L.kind === 'range'
          ? 'A landslide closed their valley'
          : L.site === 3
            ? 'Their last well ran dry'
            : cold
              ? 'The winters there grew too long'
              : L.coast && g.rng.chance(0.6)
                ? 'The sea came over their fields'
                : g.rng.pick(['The harvest failed twice', 'Their river burst its banks', 'They have heard life is better here']);
    return {
      name: L.name,
      why,
      far: Math.round(Math.hypot(x - cx, z - cz)),
      side: Math.abs(x - cx) >= Math.abs(z - cz) || z < cz ? (x < cx ? 'west' : 'east') : 'south',
      skill: LEARNT[L.kind === 'range' ? 'range' : L.site === 3 ? 'dry' : L.site === 4 ? 'forest' : high ? 'high' : 'valley'],
      most: 99,
    };
  }
  return null;
}

// ---------------------------------------------------------------- arriving
/** Let `n` of the party in, as families, from where they stand. */
function admit(g, realm, M, n) {
  const all = [];
  n = Math.min(n, M.who.length);
  for (let i = 0; i < n; i++) {
    const w = M.who[i],
      p = g.addPerson(w.x, w.z, w.child ? 'child' : '');
    Object.assign(p, { y: g.ground(w.x, w.z), tint: w.tint, skin: w.skin, face: w.face, load: !w.child });
    p.log = [];
    remember(p, g.t, `Came from ${M.name}. ${M.why}`);
    if (!w.child) p.skill[M.skill] = Math.max(p.skill[M.skill] || 0, g.rng.range(0.2, 0.55));
    const fam = all.slice(i - (i % 4)); // households of four: a couple and their children
    if (i % 4 === 1 && !w.child) {
      p.mate = fam[0].name;
      fam[0].mate = p.name;
    } else if (w.child) p.par = fam.slice(0, 2).map(q => q.name);
    all.push(p);
  }
  M.who.splice(0, n);
  if (!n) return 0;
  const V = M.from && realm?.villages?.[M.from];
  if (V) V.pop = Math.max(12, V.pop - n);
  if (M.flee && M.from) {
    const f = g.folk.find(q => q.id === M.from);
    if (f) f.rel = clamp(f.rel + 0.03);
  }
  g.stats.movedIn = (g.stats.movedIn || 0) + n;
  g.tally('came', n);
  g.movings = [{ t: Math.round(g.t * 10) / 10, n, name: M.name, why: M.why }, ...(g.movings || [])].slice(0, 5);
  g.say(`${n > 1 ? `${n} people have` : `${all[0].name} has`} moved here from ${M.name}. ${M.why}`, 'good', all[0]);
  g.emit('joined', { n });
  g.assignJobs();
  return n;
}
/** They stand near the road, or on the platform, and look about them. */
function gather(g, M, n, x, z) {
  M.who = Array.from({ length: n }, (_, i) => {
    const a = i * 2.4,
      r = 0.55 * Math.sqrt(i),
      X = clamp(x + Math.cos(a) * r, 1, N - 2),
      Z = clamp(z + Math.sin(a) * r, 1, N - 2);
    return {
      id: 800000 + g.nextId++,
      x: X,
      z: Z,
      y: g.ground(X, Z),
      face: g.rng.range(0, 6),
      tint: g.rng.int(0, 7),
      skin: g.rng.int(0, 3),
      load: i % 4 < 2,
      child: i % 4 > 1,
      born: i % 4 > 1 ? g.t - g.rng.range(4, 12) / PACE : undefined,
      moving: false,
      inside: false,
      at: '',
    };
  });
}
/** They are here. With homes enough they simply move in; otherwise the choice is yours. */
function arrive(g, realm, M) {
  const room = g.housing - g.pop;
  if (M.who.length <= room) {
    admit(g, realm, M, M.who.length);
    g.movers = null;
    return;
  }
  M.phase = 'wait';
  M.till = g.t + WAIT;
  M.n = M.who.length;
  g.emit('movers', M);
}
/** Your answer: 'all', 'room' for as many as there are homes, or 'none'. */
export function answer(g, realm, how) {
  const M = g.movers;
  if (M?.phase !== 'wait') return;
  admit(g, realm, M, how === 'all' ? M.who.length : how === 'room' ? Math.max(0, g.housing - g.pop) : 0);
  if (!M.who.length) {
    g.movers = null;
    return;
  }
  if (how === 'none' && M.flee && M.from) {
    const f = g.folk.find(q => q.id === M.from);
    if (f) f.rel = clamp(f.rel - 0.05);
  }
  M.phase = 'off';
  M.till = g.t + 0.4;
  const e = g.terrain.exits[M.side],
    a = M.who[0];
  M.path = e ? g.findPath(a.x, a.z, e[0], e[1], 0, 9000) : null;
}
/** Those who were not let in walk back the way they came. `dt` is seconds. */
export function trudge(g, dt) {
  const M = g.movers;
  if (M?.phase !== 'off') return;
  if (!M.path) M.path = [];
  M.who.forEach((w, k) => {
    w.pi ??= -Math.floor(k / 2);
    const c = M.path[Math.max(0, w.pi)];
    if (c === undefined) {
      w.inside = true;
      return;
    }
    const dx = (c % N) + 0.5 - w.x,
      dz = ((c / N) | 0) + 0.5 - w.z,
      l = Math.hypot(dx, dz) || 1,
      m = Math.min(l, 2.2 * dt);
    w.x += (dx / l) * m;
    w.z += (dz / l) * m;
    w.y = g.ground(w.x, w.z);
    w.face = Math.atan2(dx, dz);
    w.moving = true;
    if (l - m < 0.15) w.pi++;
  });
}

// ---------------------------------------------------------------- leaving
function leave(g, realm) {
  const homeless = g.people.filter(p => !p.home).length / Math.max(1, g.pop),
    sour = g.spirit < 0.25 || (g.starving && g.pop > 6);
  if (g.pop < 9 || !(sour || (homeless > 0.25 && g.spirit < 0.5)) || !g.rng.chance(0.5)) return;
  const go = g.people.filter(
    p =>
      !p.dead &&
      !p.aboard &&
      !p.trip &&
      !p.away &&
      !p.swept &&
      grown(p, g.t) &&
      !g.people.some(q => q.par?.includes(p.name) && !grown(q, g.t)),
  );
  go.sort((a, b) => (a.home ? 1 : 0) - (b.home ? 1 : 0));
  const one = go[0];
  if (!one) return;
  const L = [one],
    m = go.find(p => p.name === one.mate);
  if (m) L.push(m);
  const V = Object.values(realm.villages || {})
      .filter(V => V.plenty > 0.45 && V.mood === 'fine' && !g.folk.find(q => q.id === V.id)?.gone)
      .sort((a, b) => b.plenty - a.plenty)[0],
    name = V && FOLK.find(f => f.id === V.id).name;
  if (V) V.pop += L.length;
  for (const p of L) {
    p.dead = true;
    mourn(g.people, p, g.t, 'who left');
  }
  g.tally('left', L.length);
  g.stats.movedOut = (g.stats.movedOut || 0) + L.length;
  g.say(
    `${L.map(p => p.name).join(' and ')} left ${name ? `to live in ${name}` : 'for good'}. ${g.starving ? 'There was nothing to eat here' : homeless > 0.25 ? 'There was no home for them here' : 'They had lost hope here'}`,
    'bad',
  );
}
/** Between your own settlements: those without a roof go to where a house stands empty. */
function resettle(g, realm) {
  const here = realm.home,
    space = T => (T === here ? g.housing - g.pop : realm.sum(T.snap, 'house') - T.snap.people.length),
    L = realm.towns.filter(T => T === here || T.snap);
  if (L.length < 2 || realm.loads.some(l => l.moving)) return;
  const by = L.map(T => [space(T), T]).sort((a, b) => a[0] - b[0]),
    [need, A] = by[0],
    [room, B] = by.at(-1),
    src = A === here ? g : A.snap;
  if (need > -2 || room < 2 || (B === here ? has(g, 'closed') : has(B.snap, 'closed')) || src.people.length < 10) return;
  const n = Math.min(3, -need, room);
  if (!realm.send(A.id, B.id, 'people', n)) {
    realm.loads.at(-1).moving = true;
    g.say(`${n} people without a home in ${A.name} set out for ${B.name}`, 'info');
  }
}

// ---------------------------------------------------------------- asking people to come
export const REST = 7; // days before the same place will hear you out again
/** What an envoy carries: food to live on, and more for those who walk back. */
export const callCost = n => ({ food: 6 + 3 * n });
/** The most you can ask for: homes stand empty for them, and one voice only reaches so far. */
export const mostCalled = g => clamp(g.housing - g.pop, 0, 4 + 4 * g.era);
/** How likely each of them is to say yes, 0 to 1: how life is here, how it is there, and what they think of you. */
export function appeal(g, realm, to) {
  const f = g.folk.find(q => q.id === to),
    V = realm.villages?.[to],
    hard = V && (V.mood !== 'fine' || V.plenty < 0.3);
  return clamp(0.05 + 0.75 * fame(g).v + (f ? (f.rel - 0.4) * 0.35 + (hard ? 0.25 : -0.12) : 0), 0.03, 0.95);
}
/** Why no envoy can go there now, or ''. */
export function cannotCall(g, to, n) {
  if (has(g, 'closed')) return 'Your gates are closed by law';
  if (g.caravans.some(c => c.call)) return 'Your envoy is still on the road';
  if (mostCalled(g) < 1) return 'No home stands empty for them';
  const wait = (g.calls?.[to] ?? -99) + REST - g.t;
  if (wait > 0) return `Asked lately. Ask again in ${Math.ceil(wait)} day${wait > 1 ? 's' : ''}`;
  if (g.res.food < callCost(n).food) return 'Not enough food for the road';
  return '';
}
/** Send one of your own to ask up to `n` people to come and live here. `to` is a neighbour, or 'far'. Returns why not, or ''. */
export function call(g, realm, to, n) {
  n = clamp(n, 1, Math.max(1, mostCalled(g)));
  const no = cannotCall(g, to, n);
  if (no) return no;
  const V = realm.villages?.[to] || (to !== 'far' && realm.village(to));
  if (V && V.pop < 18) return 'Too few live there to spare anyone';
  const free = g.people
    .filter(p => !p.trip && !p.away && !p.sea && !p.dead && p.hp > 0.6 && grown(p, g.t))
    .sort(
      (a, b) =>
        (a.job ? 1 : 0) - (b.job ? 1 : 0) ||
        (b.trait === 'kind') - (a.trait === 'kind') ||
        (b.trait === 'quick') - (a.trait === 'quick'),
    );
  if (free.length < 3) return 'Nobody can be spared';
  const P = V ? null : faraway(g, realm);
  if (!V && !P) return 'Your people know of nobody out there';
  const way = P ? [P.side, 'west', 'south', 'east'].find(s => g.terrain.exits[s] && g.exitTo(s)) : whither(g, to).side,
    st = V && railTo(g, to) && stokeTrain(g) && office(g, 'rail'),
    e = st ? [st.x + 2.5, st.z + st.d - 0.5] : way && g.exitTo(way);
  if (!e) return way === 'east' ? 'No way across the river. Build a bridge.' : 'The road is cut off';
  g.res.food -= callCost(n).food;
  (g.calls ||= {})[to] = g.t;
  const p = free[0],
    c = {
      id: g.nextId++,
      to: V ? to : '',
      phase: 'out',
      ex: e[0],
      ez: e[1],
      back: 0,
      rail: st ? st.id : 0,
      load: null,
      held: 0,
      call: { n, who: p.name, P },
    };
  if (P) c.far = { name: P.name, side: way, days: 1.6 + 0.4 * P.far };
  g.caravans.push(c);
  Object.assign(p, { trip: c.id, job: 0, at: '', path: null, goalKey: '' });
  g.say(`${p.name} sets out for ${P ? P.name : whither(g, to).name}, to ask people to come and live here`, 'info', p);
  return '';
}
/** The envoy is back, with whoever said yes. */
function bring(g, realm, c) {
  const { n, who, P, at } = c.call,
    V = c.to && realm.village(c.to),
    name = P?.name || whither(g, c.to).name,
    f = V && g.folk.find(q => q.id === c.to),
    a = appeal(g, realm, c.to || 'far'),
    said = Math.min(V ? Math.max(0, V.pop - 14) : 99, Math.round(n * clamp(a + g.rng.range(-0.25, 0.2))));
  delete c.call.at;
  c.call.done = said;
  if (has(g, 'closed') || said < 1) {
    const bad = fame(g).bad[0];
    g.say(
      `${who} is back from ${name} alone. ${bad ? `People there have heard of ${bad} here` : 'Nobody there wished to leave'}`,
      'warn',
    );
    return;
  }
  const flee = V && V.mood !== 'fine';
  if (f && !flee) f.rel = clamp(f.rel - 0.01 * said); // no village likes to be emptied
  const M = {
    from: c.to || undefined,
    name,
    why: flee ? WHY[V.mood] : P ? P.why : WHY.asked,
    flee,
    skill: P?.skill || TRADES[c.to],
    side: P ? c.far.side : whither(g, c.to).side,
  };
  g.stats.invited = (g.stats.invited || 0) + said;
  gather(g, M, said, at[0], at[1]);
  g.movers = M;
  g.say(`${who} is back from ${name} with ${said} of the ${n} hoped for`, 'good');
  arrive(g, realm, M);
}

/** Called every hundredth of a day or so. */
export function moves(g, realm) {
  g.drawn = true;
  const M = g.movers,
    now = g.weather.now;
  if (M) {
    if (M.phase === 'train' && g.t >= M.due) {
      const st = office(g, 'rail') || g.buildings.find(b => b.kind === 'station' && up(b)),
        q = st ? platform(st) : g.center(g.hearth);
      gather(g, M, M.n, q.x, q.z);
      arrive(g, realm, M);
    } else if (M.phase === 'wait') {
      if (g.housing - g.pop >= M.who.length) answer(g, realm, 'all');
      else if (g.t > M.till) answer(g, realm, 'room');
    } else if (M.phase === 'off' && (g.t > M.till || M.who.every(w => w.inside))) g.movers = null;
    return;
  }
  const home = g.caravans.find(c => c.call?.at);
  if (home) return bring(g, realm, home);
  if (g.t < (g.moveT ??= g.t + 0.8)) return;
  const calm = now.wind < 60 && !g.bell && !g.isNight && !landed(g) && !g.refuge;
  if (!calm) {
    g.moveT = g.t + 0.12;
    return;
  }
  const f = fame(g),
    open = has(g, 'open');
  g.moveT = g.t + (g.rng.range(0.7, 1.25) * (open ? 0.5 : 1) * pull(g)) / (0.55 + 0.7 * f.v);
  resettle(g, realm);
  if (g.era < FROM) return;
  if (!comfortable(g)) return leave(g, realm);
  if (has(g, 'closed')) return;
  const room = g.housing - g.pop,
    asks = room <= 0 || g.rng.chance(0.25);
  if (room <= 0 && g.t < (g.askT ?? 0)) return;
  const P = (g.rng.chance(0.5) && neighbour(g, realm)) || faraway(g, realm) || neighbour(g, realm);
  if (!P) return;
  let n = Math.min(P.most, 24, g.rng.int(1, 3 + Math.min(4, g.era)) + Math.floor(g.pop * 0.07 * f.v * (P.flee ? 1.4 : 1)));
  if (n > room && !(asks && g.t >= (g.askT ?? 0))) n = room; // only now and then more than there are homes for
  if (n < 1) return;
  if (n > room) g.askT = g.t + 4;
  const Q = { ...P, n, phase: 'train' },
    l = P.from && railTo(g, P.from);
  Q.side = P.from ? whither(g, P.from).side : P.side;
  if (l) {
    Q.due = g.t + 0.16;
    g.movers = Q;
    depart(g, l, true, 1, { who: 1, due: Q.due });
    return;
  }
  const side = [Q.side, 'west', 'south', 'east'].find(s => g.terrain.exits[s] && g.exitTo(s));
  if (!side) return;
  Q.side = side;
  const e = g.terrain.exits[side],
    h = g.center(g.hearth),
    way = n > room ? g.findPath(e[0], e[1], h.x, h.z, g.hearth.id, 9000) : null, // those who must ask come as far as the first houses
    c = way?.[Math.max(0, way.length - 14)];
  gather(g, Q, n, c === undefined ? e[0] : (c % N) + 0.5, c === undefined ? e[1] : ((c / N) | 0) + 0.5);
  g.movers = Q;
  arrive(g, realm, Q);
}
