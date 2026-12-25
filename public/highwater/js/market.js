// Market days. People bring what they make, stand behind a stall or go round them, and go home with what they lacked.
// Without coin two people must each want what the other has. With coin one is enough. Nothing here conjures coin:
// it passes between purses and the village store, and only a mint or a caravan brings in more.
import { share } from './laws.js';
import { RATE } from './defs.js';
import { grown } from './people.js';
import { clamp } from './util.js';

/** Stalls in the market's own space: where the counter stands, and which way its seller looks (1 down the square, -1 up it). */
export const STALLS = [
  [-2, -1.35, 1],
  [0, -1.35, 1],
  [2, -1.35, 1],
  [-2, 1.35, -1],
  [2, 1.35, -1],
];
/** What each trade has to sell, in what lots, and what people call it. */
const WARE = {
  field: 'food',
  orchard: 'food',
  fold: 'food',
  fisher: 'food',
  glass: 'food',
  mill: 'food',
  watermill: 'food',
  lumber: 'wood',
  sawmill: 'wood',
  weaver: 'cloth',
  claypit: 'clay',
  kiln: 'clay',
  mine: 'iron',
  furnace: 'iron',
  smithy: 'iron',
  armoury: 'iron',
  quarry: 'wood',
};
export const LOT = { food: 4, wood: 3, cloth: 1, clay: 3, iron: 0.4 },
  WARES = Object.keys(LOT);
export const WARE_NAME = { food: 'food', wood: 'firewood', cloth: 'cloth', clay: 'pots', iron: 'tools' };
/** Coins struck from old rings when a tribe first learns of them, coins the store never pays out, and a day's pay. */
export const FIRST_COINS = 200,
  KEEP = 60,
  WAGES = [
    ['No pay', 0],
    ['Small', 3],
    ['Fair', 6],
    ['High', 10],
  ],
  FAIR = 6;
/** How much sooner work is done by someone who lately found what they needed, and by someone well paid. */
export const EASE = 0.1,
  PAY = 0.1;

export const wareOf = (p, kind) => WARE[kind] || ['food', 'cloth', 'wood'][p.id % 3];
/** Why nobody is trading at a market now, or ''. */
export function shut(g, b) {
  const n = g.weather.now,
    d = g.dayFrac,
    u = g.weather.gust;
  return b.prog < 1
    ? 'It is still being built.'
    : !g.assigned(b)
      ? 'Nobody keeps the market, so no stall opens.'
      : g.bell || g.raid
        ? 'The stalls are shut while there is danger.'
        : b.flood > 0.05
          ? 'The square is under water.'
          : b.roof < 0.3
            ? 'The awnings are torn. They must be mended first.'
            : d < 0.24 || d > 0.8
              ? 'Shut for the night.'
              : u > 46
                ? 'Too windy: the awnings would fly.'
                : n.rain > 0.22
                  ? 'Rained off.'
                  : n.snow > 0.25
                    ? 'Snowed off.'
                    : n.dust > 0.3
                      ? 'Too much dust in the air.'
                      : n.temp < -9
                        ? 'Too cold to stand about.'
                        : n.temp > 36
                          ? 'Too hot to stand about.'
                          : g.res.food < g.pop * 2
                            ? 'Food is short. Nobody has anything to spare.'
                            : '';
}
/** How dear things are: the more coin in people's purses, the less each one buys. */
export const level = g => {
  let n = 0,
    s = 0;
  for (const p of g.people) {
    n++;
    s += p.purse || 0;
  }
  return clamp(s / Math.max(1, n) / 20, 0.25, 9);
};
const scarce = (g, k) =>
  clamp(
    k === 'food'
      ? 8 / Math.max(1, g.foodDays)
      : k === 'wood'
        ? (10 + g.pop * 1.4) / Math.max(1, g.res.wood)
        : 14 / Math.max(1, g.res[k]),
    0.6,
    2.5,
  );
/** Coins for one lot. */
export const priceOf = (g, k) => Math.max(1, Math.round((RATE[k] / RATE.coin) * LOT[k] * scarce(g, k) * level(g)));
/** The keeper sells from the village store, but never what the village needs itself. */
const spare = (g, k) => (k === 'food' ? g.foodDays > 7 : g.res[k] > { wood: 14 + g.pop * 1.3, cloth: 8, clay: 8, iron: 4 }[k]);

/** Where someone at the market should stand: a goal for `think`, or null if their visit is over. */
export function standAt(g, p) {
  const v = p.visit,
    b = g.bmap.get(v.m);
  if (!b || !g.mart?.open.includes(b.id) || g.bell) {
    p.visit = null;
    return null;
  }
  const [sx, sz, f] = STALLS[v.k],
    x = sx + (v.role === 'sell' ? 0 : v.side * 0.45),
    z = sz + f * (v.role === 'sell' ? -0.62 : 0.68),
    a = ((b.rot || 0) * Math.PI) / 2,
    c = Math.cos(a),
    s = Math.sin(a),
    m = g.center(b),
    look = v.role === 'sell' ? f : -f;
  return {
    key: `shop${v.m},${v.k},${v.role},${v.side}`,
    x: m.x + x * c + z * s,
    z: m.z - x * s + z * c,
    target: v.m,
    stand: true,
    near: 0.8,
    act: 'shop',
    tool: 'stand',
    face: Math.atan2(look * s, look * c),
  };
}
function wishFor(g, p, ware) {
  const cold = g.weather.now.temp < 8,
    L = [
      ['food', 1.2],
      ['cloth', cold ? 1.6 : 1],
      ['wood', cold ? 1.5 : 0.6],
    ];
  if (g.res.clay >= 1 || g.count('kiln')) L.push(['clay', 0.8]);
  if (g.res.iron >= 1 || g.count('furnace')) L.push(['iron', 0.9]);
  const M = L.filter(q => q[0] !== ware);
  let r = g.rng.next() * M.reduce((s, q) => s + q[1], 0);
  for (const [k, w] of M) if ((r -= w) <= 0) return k;
  return M[0][0];
}
/** One step of every market. */
export function fair(g, dt) {
  const T = g.t,
    day = Math.floor(T),
    M = (g.mart ||= { open: [] });
  if (g.fairs?.day !== day) g.fairs = { day, came: 0, done: 0, was: g.fairs ? g.fairs.done : 0 };
  let adults = 0,
    glad = 0;
  for (const p of g.people)
    if (grown(p, T)) {
      adults++;
      if (p.glad > T) glad++;
    }
  g.bustle = adults ? glad / adults : 0;
  M.open = [];
  for (const b of g.buildings)
    if (b.kind === 'market') {
      b.shut = shut(g, b);
      if (!b.shut) M.open.push(b.id);
    }
  payday(g, dt, adults);
  if (!M.open.length) {
    for (const p of g.people) p.visit &&= null;
    return;
  }
  const here = g.people.filter(p => p.visit),
    stalls = clamp(Math.ceil(g.pop / 12), 2, STALLS.length);
  for (const id of M.open) {
    const b = g.bmap.get(id),
      at = here.filter(p => p.visit.m === id),
      all = at.filter(p => p.visit.role === 'sell'),
      B = at.filter(p => p.visit.role === 'buy');
    for (const p of all) {
      const v = p.visit;
      if (p.at === 'shop') v.time += dt;
      if (v.time > 0.26 || v.left <= 0) {
        p.due = T + g.rng.range(2, 3);
        p.visit = null;
      }
    }
    const S = all.filter(p => p.visit);
    for (const p of B) if (p.at === 'shop' && (p.visit.time += dt) > 0.014) haggle(g, b, p, S);
    if (g.dayFrac > 0.68 || (S.length >= stalls && B.length >= stalls * 2)) continue;
    const c = g.center(b);
    const can = g.people.filter(
      p =>
        !p.visit &&
        !p.trip &&
        !p.swept &&
        !p.away &&
        p.job !== id &&
        p.hp > 0.5 &&
        !(p.sick > 0) &&
        !p.rest &&
        (p.due || 0) <= T &&
        grown(p, T) &&
        Math.hypot(p.x - c.x, p.z - c.z) < 60,
    );
    if (!can.length || g.fires.length) continue;
    const near = () => [g.rng.pick(can), g.rng.pick(can), g.rng.pick(can)].sort((p, q) => far(p) - far(q))[0],
      far = p => Math.hypot(p.x - c.x, p.z - c.z) + (p.job ? 12 : 0),
      kind = p => p.job && g.bmap.get(p.job)?.kind;
    if (S.length < stalls && S.length <= B.length + 1) {
      // somebody new sets out their wares, best of all something not yet on sale
      const have = new Set(S.map(q => q.visit.ware)),
        fresh = can.filter(q => !have.has(wareOf(q, kind(q)))),
        p = (fresh.length && fresh.reduce((a, q) => (far(q) < far(a) ? q : a))) || near(),
        ware = wareOf(p, kind(p)),
        used = new Set(S.map(q => q.visit.k));
      let k = 0;
      while (used.has(k)) k++;
      p.visit = { m: id, role: 'sell', k, side: 0, ware, wish: wishFor(g, p, ware), left: 6, time: 0 };
      p.load = true;
      g.fairs.came++;
    } else if (S.length && B.length < stalls * 2) {
      const p = near(),
        ware = wareOf(p, kind(p)),
        sale = S.map(q => q.visit.ware).filter(k => k !== ware),
        wish = sale.length && g.rng.chance(0.6) ? g.rng.pick(sale) : wishFor(g, p, ware),
        v = { m: id, role: 'buy', ware, wish, k: 0, side: 1, time: 0, seen: [] };
      if (next(v, S, B)) {
        p.visit = v;
        p.load = !g.known.coin;
        g.fairs.came++;
      }
    }
  }
}
/** Send a buyer to a stall they have not tried, first of all one that has what they want. */
function next(v, S, B) {
  const L = S.filter(s => !v.seen.includes(s.visit.k)).sort((a, b) => (b.visit.ware === v.wish) - (a.visit.ware === v.wish));
  for (const s of L)
    for (const side of [-1, 1])
      if (!B.some(q => q.visit && q.visit !== v && q.visit.k === s.visit.k && q.visit.side === side)) {
        v.k = s.visit.k;
        v.side = side;
        v.time = 0;
        return true;
      }
  return false;
}
function haggle(g, b, p, S) {
  const v = p.visit,
    T = g.t,
    s = S.find(q => q.visit && q.visit.k === v.k && q.at === 'shop'),
    w = s?.visit,
    coin = g.known.coin,
    has = p.purse || 0;
  if (!s && v.time < 0.08 && S.some(q => q.visit?.k === v.k)) return; // the seller is on the way
  const done = (from, price) => {
    p.glad = T + 3.2;
    p.due = T + g.rng.range(2, 3);
    p.visit = null;
    p.load = true;
    g.fairs.done++;
    g.stats.deals = (g.stats.deals || 0) + 1;
    if (s && from === s.name) s.glad = T + 3.2;
    (g.deals ||= []).unshift({ t: T, to: p.name, from, k: v.wish, ...(price ? { price } : { for: v.ware }) });
    g.deals.length = Math.min(5, g.deals.length);
    g.emit('deal', { x: p.x, y: p.y, z: p.z, coin: !!price });
  };
  if (w && w.ware === v.wish && w.left > 0) {
    const price = priceOf(g, v.wish);
    if (coin && has >= price) {
      p.purse = has - price;
      const due = price * share(g);
      s.purse = (s.purse || 0) + price - due;
      g.res.coin += due;
      w.left--;
      return done(s.name, price);
    }
    if (w.wish === v.ware || (v.ware === 'food' && w.ware !== 'food')) {
      w.left--;
      w.wish = wishFor(g, s, w.ware);
      return done(s.name);
    } // food is the one thing everybody takes
  }
  v.seen.push(v.k);
  if (
    next(
      v,
      S.filter(q => q.visit),
      S[0] ? g.people.filter(q => q.visit?.role === 'buy' && q.visit.m === b.id) : [],
    )
  )
    return;
  if (coin && spare(g, v.wish)) {
    const price = priceOf(g, v.wish);
    if (has >= price) {
      p.purse = has - price;
      g.res.coin += price;
      g.res[v.wish] -= LOT[v.wish];
      return done('', price);
    }
  }
  p.due = T + g.rng.range(1.1, 1.7);
  p.visit = null;
  p.load = false; // nobody had it, or nobody wanted what they brought
}
/** Pay for a day's work out of the village store, as far as the coins go. */
function payday(g, dt, adults) {
  g.level = level(g);
  if (!g.known.coin) {
    g.paid = 0;
    return;
  }
  const w = g.wage ?? FAIR,
    L = g.people.filter(p => grown(p, g.t) && !p.dead),
    bill = L.length * w * dt;
  let k = 0;
  if (bill > 0 && g.res.coin > KEEP) {
    k = Math.min(1, (g.res.coin - KEEP) / bill);
    g.res.coin -= bill * k;
    for (const p of L) p.purse = (p.purse || 0) + w * dt * k;
  }
  const goal = PAY * clamp((w * k) / (8 * g.level)) * (L.length ? 1 : 0);
  g.paid = (g.paid || 0) + (goal - (g.paid || 0)) * Math.min(1, dt * 4);
}
/** What the dead leave goes to their partner, or else to the village. */
export function inherit(g, p) {
  if (!p.purse) return;
  const m = g.people.find(q => q.name === p.mate && !q.dead);
  if (m) m.purse = (m.purse || 0) + p.purse;
  else g.res.coin += p.purse;
  p.purse = 0;
}
/** Every coin there is. */
export const money = g => g.res.coin + g.people.reduce((s, p) => s + (p.purse || 0), 0);
