// Who works where. Every place at every workplace is weighed by what the village needs today, and hands go to the weightiest first.
// The same scales are used for the village on screen and for those under a steward.
import { BUILD, RECIPE } from './defs.js';
import { grown, worth } from './people.js';
import { clamp, smooth } from './util.js';

export const FOOD = ['field', 'fold', 'fisher', 'harbour', 'glass', 'orchard'],
  POSTS = ['guard', 'tower', 'ballista'];
const MAKES = {
  quarry: 'stone',
  claypit: 'clay',
  mine: 'ore',
  weaver: 'cloth',
  kiln: 'brick',
  furnace: 'iron',
  mint: 'coin',
  colliery: 'coal',
};
/** Below this nobody is sent: there is no use for them there now. */
export const IDLE = 0.3;

/** How the village stands. `days` is food in store, `season` 0 spring to 3 winter. */
export function standing(o) {
  const goal = [5, 6, 11, 8][o.season] ?? 6,
    cap = Math.max(1, o.cap),
    full = k => smooth(0.88, 1, (o.res[k] || 0) / cap);
  return {
    ...o,
    full,
    hunger: clamp((goal - o.days) / (goal - 1)),
    cold: 1 - smooth(3, 8, o.mild),
    woodless: clamp(1 - o.res.wood / (20 + o.pop * (o.season > 1 ? 1.8 : 0.9))),
    short: k => clamp(1 - (o.res[k] || 0) / 18),
  };
}
/** Grain that will not ripen before the frost is better cut half grown than lost. */
export const cutEarly = (b, season, mild) => season >= 2 && mild < 5.5 && b.grow > 0.4;
/** How much of a full meal everyone eats, by how many days of food are left. */
export const ration = days => 0.75 + 0.25 * smooth(2, 7, days);
/** What the next pair of hands is worth at a building where `n` already work. */
export function weigh(b, n, s) {
  if (b.rest) return 0;
  const H = s.hunger,
    k = b.kind,
    more = n === 0 ? 1 : n === 1 ? 0.5 : 0.35,
    glut = s.full('food') * (1 - H);
  let v;
  switch (k) {
    case 'field': {
      const ripe = b.grow >= 1 || cutEarly(b, s.season, s.mild);
      v = ripe ? 3.6 - 0.4 * n + 3 * H : s.cold > 0.6 ? 0.1 : ((2.7 - 0.6 * n) * (1 - 0.6 * s.cold) + 4 * H) * (1 - 0.75 * glut);
      break;
    }
    case 'orchard':
      v = b.grow >= 1 ? 3.2 + 3 * H : s.cold > 0.6 ? 0.1 : (1.7 + 1.5 * H) * (1 - 0.7 * glut);
      break;
    case 'fold':
      v = 2.7 + 2 * H;
      break;
    case 'fisher':
      v = (2.3 - 0.7 * n + 4 * H) * (1 - 0.8 * glut);
      break;
    case 'harbour':
      v = (2.5 - 0.45 * n + 4 * H) * (1 - 0.8 * glut);
      break;
    case 'dam':
      v = b.gap ? 0 : 2.6;
      break;
    case 'lighthouse':
      v = 1.9;
      break;
    case 'radio':
      v = (b.volt || 0) > 0.6 ? 1.8 : 0.1;
      break;
    case 'press':
      v = b.lack ? 0.2 : 1.7;
      break;
    case 'photo':
      v = 1.5;
      break;
    case 'station':
    case 'telegraph':
      v = b.dull ? 0.1 : 1.9;
      break;
    case 'glass':
      v = (2.2 + 3 * H) * (1 - 0.8 * glut);
      break;
    case 'lumber':
      v = (1.8 * more + 5 * s.woodless) * (1 - 0.95 * s.full('wood'));
      break;
    case 'mill':
    case 'watermill':
      v = 1.8 + 2 * H;
      break;
    case 'healer':
      v = 1.5 + 4 * clamp(s.hurt / Math.max(4, s.pop * 0.15));
      break;
    case 'sky':
      v = 2.1;
      break;
    case 'market':
      v = 1.6;
      break;
    case 'smithy':
      v = s.res.iron >= 1 ? 1.9 : 0.1;
      break;
    case 'sawmill':
      v = s.felling ? 1.7 * (1 - 0.95 * s.full('wood')) : 0.1;
      break;
    case 'armoury':
      v = b.full || b.lack ? 0.1 : 1.5;
      break;
    case 'guard':
    case 'tower':
    case 'ballista':
      v = (s.raid ? 5 : 1.5) * (n ? 0.7 : 1);
      break;
    case 'school':
    case 'midwife':
    case 'nursery':
    case 'tavern':
      v = 1.5;
      break;
    case 'balloon':
    case 'boathouse':
      v = 1.7 * more;
      break;
    case 'firehall':
      v = 1.6 * more;
      break;
    case 'earthpit':
      v = b.full || b.stuck ? 0.1 : (s.lacks > 0 ? 2.5 : 1.8 * (1 - 0.6 * smooth(30, 60, s.earth ?? 0))) * more;
      break;
    case 'plant':
      v = s.res.coal >= 1 || s.res.wood > 60 ? 2.5 - 0.6 * n : 0.1;
      break;
    case 'engine':
      v = s.res.coal >= 1 || s.res.wood > 40 ? 2.4 : 0.1;
      break;
    default: {
      // whatever is dug, fired or woven
      const out = MAKES[k];
      v = (out ? 1.95 + 0.6 * s.short(out) : 1.5) * more * (out ? 1 - 0.95 * s.full(out) : 1);
      const R = RECIPE[k];
      if (R && Object.keys(R.from).some(q => (s.res[q] || 0) < (q === 'wood' ? 12 : 1))) v *= 0.1;
    }
  }
  if (
    H > 0.7 &&
    !FOOD.includes(k) &&
    k !== 'lumber' &&
    k !== 'sky' &&
    !k.endsWith('mill') &&
    k !== 'healer' &&
    !(s.raid && POSTS.includes(k))
  )
    v *= Math.max(0, 1 - (H - 0.7) * 4); // on short rations the rest can wait
  return v + (b.top && v > 0 ? 6 : 0);
}
/** Hands kept free to build, mend and gather: more when something needs building, and more still when the food is nearly gone. */
export const spare = (hands, s) =>
  Math.max(s.building ? Math.min(2, Math.ceil(hands / 4)) : 1, Math.floor(hands * (s.hunger > 0.85 ? 0.3 : 0.15)));

/** Settle everyone's work. `drop(p)` and `take(p, b)` do the moving; `hold(b)` freezes a building's crew as it is. Returns the crew each building should have. */
export function allot(people, buildings, s, t, { drop, take, hold = () => false, near = () => 0 }) {
  const list = buildings.filter(b => BUILD[b.kind].slots && b.prog >= 1),
    crew = new Map(list.map(b => [b.id, []])),
    hands = [];
  for (const p of people) {
    if (p.job && (!grown(p, t) || !crew.has(p.job))) drop(p);
    if (p.job) crew.get(p.job).push(p);
    if ((!p.trip || p.job) && !p.rest && !p.dead && grown(p, t)) hands.push(p);
  }
  s.felling = list.some(b => b.kind === 'lumber' && crew.get(b.id).length);
  let left = hands.length - spare(hands.length, s);
  const goal = new Map(),
    places = [];
  for (const b of list) {
    const C = crew.get(b.id);
    if (hold(b)) {
      goal.set(b.id, C.length);
      left -= C.length;
      continue;
    }
    const set = Math.min(b.want, C.filter(p => p.set).length);
    goal.set(b.id, set);
    left -= set; // people you put there yourself stay
    for (let n = set; n < b.want; n++) {
      const v = weigh(b, n, s);
      places.push([v + (n < C.length && v > 0.2 ? 0.3 : 0), b]);
    } // a little loyalty, so nobody runs to and fro, but none to useless work
  }
  places.sort((a, b) => b[0] - a[0]);
  const order = [];
  for (const [v, b] of places) {
    if (left <= 0 || v < IDLE) break;
    goal.set(b.id, goal.get(b.id) + 1);
    left--;
    order.push(b);
  }
  for (const b of list) {
    const C = crew.get(b.id),
      over = C.length - goal.get(b.id);
    if (over > 0)
      for (const p of [...C]
        .sort((p, q) => (p.set ? 1 : 0) - (q.set ? 1 : 0) || worth(p, b.kind, t) - worth(q, b.kind, t))
        .slice(0, over)) {
        drop(p);
        C.splice(C.indexOf(p), 1);
      }
  }
  const free = hands.filter(p => !p.job);
  for (const b of order) {
    const C = crew.get(b.id);
    if (C.length >= goal.get(b.id) || !free.length) continue;
    let at = 0,
      bv = -1e9;
    for (let k = 0; k < free.length; k++) {
      const v = worth(free[k], b.kind, t) * 40 - near(free[k], b);
      if (v > bv) {
        bv = v;
        at = k;
      }
    }
    const p = free.splice(at, 1)[0];
    take(p, b);
    C.push(p);
  }
  return goal;
}
/** Why a workplace has fewer hands than it could use, in plain words. */
export function whyEmpty(b, n, s) {
  if (n >= b.want) return '';
  if (b.rest) return 'The field is resting.';
  const out = b.kind === 'lumber' || b.kind === 'sawmill' ? 'wood' : MAKES[b.kind];
  if (weigh(b, n, s) < IDLE) {
    if (out && s.full(out) > 0.8) return `Stores are full of ${out}, so they work elsewhere.`;
    if (RECIPE[b.kind]) {
      const q = Object.keys(RECIPE[b.kind].from).find(q => (s.res[q] || 0) < (q === 'wood' ? 12 : 1));
      if (q) return `No ${q} to work with.`;
    }
    if (b.kind === 'field' || b.kind === 'orchard') return 'Nothing grows in this cold, so they work elsewhere.';
    if (b.kind === 'smithy') return 'No iron to work with.';
    if (b.kind === 'sawmill') return 'No woodcutters bring it logs.';
    if (s.hunger > 0.7) return 'Food is short, so they are finding food.';
    return 'No use for more hands here now.';
  }
  return s.hunger > 0.6
    ? 'Food is short, so most hands go to that.'
    : s.woodless > 0.6
      ? 'Firewood is short, so hands go to that.'
      : 'Too few hands to go round.';
}
