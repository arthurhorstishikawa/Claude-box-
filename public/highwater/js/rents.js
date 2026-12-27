// What a home costs to live in. You price the ground; people weigh the price against what the place is worth to them.
// Rent passes from purses back to the village store, so no coin is made or lost here.
import { BUILD, rooms } from './defs.js';
import { above } from './shelter.js';
import { N, KIND, idx, inside } from './terrain.js';
import { grown, remember } from './people.js';
import { clamp } from './util.js';

/** Cheap, fair and dear: what each is called, and coins a day for every grown person who lives there. */
export const TIER = ['Cheap', 'Fair', 'Dear'],
  RENT = [1, 2, 5];
/** What painted ground keeps for each price. Untouched land, 0, is fair too, but nobody has marked it so. */
const CODE = [1, 3, 2],
  READ = [1, 0, 2, 1],
  BRUSH = 2;
const FOUL = ['kiln', 'furnace', 'claypit', 'mine', 'colliery', 'engine', 'plant', 'smithy', 'dynamo'],
  NICE = {
    market: 'the market',
    well: 'a well',
    bath: 'the baths',
    tavern: 'the tavern',
    school: 'the school',
    healer: 'the healer',
    nursery: "the children's house",
  };

const tierAt = (g, x, z) => READ[g.price?.[idx(clamp(x | 0, 0, N - 1), clamp(z | 0, 0, N - 1))] || 0];
export const tierOf = (g, b) => tierAt(g, b.x + b.w / 2, b.z + b.d / 2);
export const rentOf = (g, b) => (g.rents ? RENT[tierOf(g, b)] : 0);

/** What a piece of ground is worth to live on, about -1.5 to 1.2, and the reasons, weightiest first. */
export function worthOf(g, f) {
  const why = [],
    add = (v, text) => {
      why.push([v, text]);
    },
    cx = f.x + f.w / 2,
    cz = f.z + f.d / 2,
    known = g.floodRisk(f),
    T = g.terrain;
  const r = known ?? (T.base[idx(clamp(cx | 0, 0, N - 1), clamp(cz | 0, 0, N - 1))] - T.plain(cz) < 0.6 ? 0.7 : 0.1),
    k = f.kind && above(f) ? 0.3 : 1;
  if (r > 0.9) add(-1.1 * k, 'it floods in most wet years');
  else if (r > 0.6) add(-0.75 * k, 'a big flood reaches it');
  else if (r > 0.3) add(-0.2 * k, 'a great flood could reach it');
  else add(0.12, 'it is high and dry');
  if (g.slideRisk(f) > 0.45) add(-0.5, 'the slope above could slip');
  let foul = 99,
    heart = 99,
    spot = 'the hearth';
  const near = {};
  for (const b of g.buildings) {
    if (b.prog < 1) continue;
    const d = Math.hypot(b.x + b.w / 2 - cx, b.z + b.d / 2 - cz);
    if (FOUL.includes(b.kind)) foul = Math.min(foul, d);
    if (NICE[b.kind]) near[b.kind] = Math.min(near[b.kind] ?? 99, d);
    if ((b.kind === 'market' || b === g.hearth) && d < heart) {
      heart = d;
      spot = b.kind === 'market' ? 'the market' : 'the hearth';
    }
  }
  if (foul < 9) add(-0.4, 'smoke and noise are close by');
  if (heart < 14) add(0.35, `it is close to ${spot}`);
  else if (heart > 34) add(-0.3, 'it is a long walk from everything');
  let n = 0;
  for (const q in near)
    if (q !== 'market' && near[q] < 14 && n < 3) {
      n++;
      add(0.12, `${NICE[q]} is near`);
    }
  let road = false;
  for (let z = f.z - 2; z < f.z + f.d + 2 && !road; z++)
    for (let x = f.x - 2; x < f.x + f.w + 2; x++)
      if (inside(x, z) && (g.road[idx(x, z)] === 1 || g.road[idx(x, z)] === 2)) {
        road = true;
        break;
      }
  if (road) add(0.12, 'a road runs by');
  if (g.shelterAt(cx, cz) > 0.12) add(0.12, 'trees shelter it');
  why.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
  return { v: why.reduce((s, q) => s + q[0], 0), why };
}
/** The price people would call right for ground worth this much. */
export const right = v => (v < -0.3 ? 0 : v > 0.6 ? 2 : 1);
/** A hint in words for a piece of ground. */
export function hint(g, f) {
  const w = worthOf(g, f),
    t = right(w.v),
    L = w.why
      .filter(q => (t === 0 ? q[0] < 0 : t === 2 ? q[0] > 0 : true))
      .slice(0, 2)
      .map(q => q[1]);
  let s = L[0] || '';
  if (L[1]) s += t === 1 && Math.sign(w.why[0][0]) !== Math.sign(w.why[1][0]) ? `, but ${L[1]}` : ` and ${L[1]}`;
  return { tier: t, text: `<b>${['Best kept cheap', 'A fair price suits it', 'It could be dear'][t]}:</b> ${s}.` };
}
/** Paint the ground about a point. True if anything changed. */
export function priceAt(g, x, z, tier, r = BRUSH) {
  return lay(g, x - r, z - r, x + r, z + r, tier);
}
export const priceUnder = (g, b, tier) => lay(g, b.x, b.z, b.x + b.w - 1, b.z + b.d - 1, tier);
function lay(g, x0, z0, x1, z1, tier) {
  if (!g.known.coin) return false;
  g.price ||= new Uint8Array(N * N);
  let hit = !g.rents;
  g.rents = true;
  for (let z = z0; z <= z1; z++)
    for (let x = x0; x <= x1; x++)
      if (inside(x, z)) {
        const i = idx(x, z);
        if (g.terrain.kind[i] !== KIND.BED && g.price[i] !== CODE[tier]) {
          g.price[i] = CODE[tier];
          hit = true;
        }
      }
  if (hit) g.priceV = (g.priceV || 0) + 1;
  return hit;
}
/** Price all the ground around the village at what it is worth. */
export function priceAll(g) {
  if (!g.known.coin) return false;
  const S = 4,
    near = (x, z) => g.buildings.some(b => Math.abs(b.x + b.w / 2 - x) < 10 && Math.abs(b.z + b.d / 2 - z) < 10);
  g.price = new Uint8Array(N * N);
  for (let z = 0; z < N; z += S)
    for (let x = 0; x < N; x += S)
      if (near(x + 2, z + 2)) lay(g, x, z, x + S - 1, z + S - 1, right(worthOf(g, { x, z, w: S, d: S }).v));
  for (const b of g.buildings) if (BUILD[b.kind].house) lay(g, b.x, b.z, b.x + b.w - 1, b.z + b.d - 1, right(worthOf(g, b).v)); // a home gets one price, not two halves
  g.rents = true;
  g.priceV = (g.priceV || 0) + 1;
  return true;
}
export function free(g) {
  g.rents = false;
  g.rentMood = 0;
  for (const p of g.people) p.owe = 0;
}

const worthNow = (g, b) => {
  const c = b.value;
  return c && c.till > g.t ? c.v : (b.value = { till: g.t + 0.4, v: worthOf(g, b).v }).v;
};
/** How well a home suits someone: what it is worth, less what the rent means to a purse like theirs. */
export function suits(g, p, b) {
  const now = p.home && g.byId(p.home),
    rent = rentOf(g, b),
    has = p.purse || 0,
    tight = clamp(1.6 - has / (24 * Math.max(0.6, g.level || 0.6)), 0.55, 1.6);
  return (
    worthNow(g, b) -
    rent * 0.2 * tight -
    ((p.owe > 0.3 && now && rent >= rentOf(g, now) && rent > RENT[0]) || (rent > (g.wage ?? 6) && has < rent * 4) ? 1.2 : 0)
  );
}
/** Homes with room, the best for this person first. */
export const choose = (g, p, room) =>
  [...room].filter(q => q[1] > 0).sort((a, b) => suits(g, p, g.byId(b[0])) - suits(g, p, g.byId(a[0])));

/** One step: rent falls due, tempers follow, and once a day a few families move. */
export function rents(g, dt) {
  if (!g.known.coin || !g.rents) {
    g.rentMood = 0;
    return;
  }
  const T = g.t,
    day = Math.floor(T),
    D =
      g.rentBook?.day === day
        ? g.rentBook
        : (g.rentBook = { day, got: 0, was: g.rentBook?.day === day - 1 ? g.rentBook.got : 0 });
  let mood = 0,
    n = 0,
    behind = 0;
  for (const p of g.people) {
    const b = p.home && g.byId(p.home);
    if (!b || !grown(p, T)) continue;
    const t = tierOf(g, b),
      due = RENT[t] * dt,
      pay = Math.min(p.purse || 0, due);
    p.purse = (p.purse || 0) - pay;
    g.res.coin += pay;
    D.got += pay;
    p.owe = clamp((p.owe || 0) + (pay < due * 0.99 ? dt : -dt * 2));
    const broke = p.owe > 0.3;
    if (broke) behind++;
    n++;
    mood += clamp((right(worthNow(g, b)) - t) * 0.5, -1, 1) - (broke ? 0.8 : 0);
  }
  g.behind = behind;
  const m = n ? mood / n : 0;
  g.rentMood = m < 0 ? m * 0.14 : m * 0.05;
  if (g.moved !== day && g.dayFrac > 0.35 && !g.bell && !g.raid) {
    g.moved = day;
    move(g);
  }
}
/** Somebody, whoever they live with as a couple, and their young. */
const kin = (g, p) =>
  g.people.filter(
    q =>
      q === p ||
      (q.home === p.home &&
        ((p.mate && q.name === p.mate) || (!grown(q, g.t) && q.par?.some(n => n === p.name || n === p.mate)))),
  );
function move(g) {
  const homes = g.buildings.filter(b => b.prog >= 1 && BUILD[b.kind].house && g.floodIn(b) < 0.05),
    room = new Map(homes.map(b => [b.id, rooms(b, 'house')]));
  if (homes.length < 2) return;
  for (const p of g.people) if (room.has(p.home)) room.set(p.home, room.get(p.home) - 1);
  const L = g.people.filter(p => p.home && room.has(p.home) && grown(p, g.t) && !p.trip && !p.away),
    seen = new Set(),
    K = [];
  for (const p of L)
    if (!seen.has(p)) {
      const k = kin(g, p);
      for (const q of k) seen.add(q);
      K.push(k);
    }
  for (let i = K.length - 1; i > 0; i--) {
    const j = g.rng.int(0, i);
    [K[i], K[j]] = [K[j], K[i]];
  }
  let left = Math.max(1, Math.min(4, Math.ceil(homes.length / 6)));
  const go = (k, b) => {
    const was = g.byId(k[0].home),
      cheaper = rentOf(g, b) < rentOf(g, was);
    room.set(was.id, room.get(was.id) + k.length);
    room.set(b.id, room.get(b.id) - k.length);
    for (const q of k) {
      q.home = b.id;
      q.owe = 0;
    }
    remember(k[0], g.t, cheaper ? 'Moved to a cheaper home' : 'Moved to a better home');
    g.stats.moves = (g.stats.moves || 0) + 1;
  };
  for (const k of K) {
    if (left <= 0) return;
    const p = k[0],
      here = suits(g, p, g.byId(p.home));
    let best = null,
      bv = here + 0.35;
    for (const b of homes)
      if (b.id !== p.home && room.get(b.id) >= k.length) {
        const v = suits(g, p, b);
        if (v > bv) {
          bv = v;
          best = b;
        }
      }
    if (best) {
      go(k, best);
      left--;
    }
  }
  for (let n = 0; n < 40 && left > 0 && K.length > 1; n++) {
    // no beds to spare: two families who would each rather have the other's home change places
    const a = g.rng.pick(K),
      b = g.rng.pick(K),
      A = g.byId(a[0].home),
      B = g.byId(b[0].home);
    if (A === B || room.get(A.id) + a.length < b.length || room.get(B.id) + b.length < a.length) continue;
    if (suits(g, a[0], B) > suits(g, a[0], A) + 0.12 && suits(g, b[0], A) > suits(g, b[0], B) + 0.12) {
      go(a, B);
      go(b, A);
      left--;
    }
  }
}
/** How soon newcomers come: a cheap bed draws them, and a village with only dear beds left puts them off. */
export function pull(g) {
  if (!g.rents || !g.known.coin) return 1;
  const full = new Map();
  for (const p of g.people) if (p.home) full.set(p.home, (full.get(p.home) || 0) + 1);
  let low = 9;
  for (const b of g.buildings)
    if (b.prog >= 1 && BUILD[b.kind].house && (full.get(b.id) || 0) < rooms(b, 'house')) low = Math.min(low, tierOf(g, b));
  return low === 0 ? 0.75 : low === 2 ? 1.5 : 1;
}
