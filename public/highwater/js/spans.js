// Bridge rooms: a room of its own that hangs in the air between two houses, from one's upper floor to the other's.
// The ground beneath stays open: people, paths and water pass under it. It stands only as long as both houses hold it up.
import { BUILD } from './defs.js';
import { N, idx, inside } from './terrain.js';

/** Height of the first upper floor above the ground floor, for each home that has a wall to open. */
const RISE = { hut: 1.36, longhouse: 1.7, brickhouse: 1.46, town: 1.1, cob: 1.46, pile: 1.3, round: 1.5, court: 1.5 };
export const FAR = 5, // widest gap, in paces
  REACHIN = 0.95; // how far its ends run on into the houses
const HEAD = 1.2; // headroom for those who walk beneath
export const holds = k => k in RISE;
export const floors = b => 1 + (b.lv || 0) + (b.kind === 'town' ? 1 : 0);
const levels = b => {
  const y = b.y + (b.stilts || BUILD[b.kind].raised ? 1.25 : 0.12) + RISE[b.kind];
  return Array.from({ length: floors(b) - 1 }, (_, k) => y + k * (b.kind === 'town' ? 1 : 1.1));
};
/** Where a room between two houses would hang: {x, z, w, d, y, rot}, or {why}, or null if they do not face each other at all. */
export function spanAt(g, A, B, own = 0) {
  if (A === B || !holds(A.kind) || !holds(B.kind)) return null;
  const across = A.z < B.z + B.d && B.z < A.z + A.d; // side by side along x
  if (!across && !(A.x < B.x + B.w && B.x < A.x + A.w)) return null;
  const [p, q, n, m] = across ? ['x', 'z', 'w', 'd'] : ['z', 'x', 'd', 'w'],
    [L, R] = A[p] < B[p] ? [A, B] : [B, A],
    from = L[p] + L[n],
    gap = R[p] - from;
  if (gap < 1 || gap > FAR) return null;
  const range = b => {
      const s = b.kind === 'round' ? 0 : Math.max(0, b[m] / 2 - 1.1),
        c = b[q] + b[m] / 2;
      return [c - s, c + s];
    },
    [a0, a1] = range(L),
    [b0, b1] = range(R),
    lo = Math.ceil(Math.max(a0, b0) * 2 - 1e-6) / 2,
    hi = Math.floor(Math.min(a1, b1) * 2 + 1e-6) / 2;
  if (lo > hi) return { gap, why: 'they do not stand square to each other' };
  if (A.prog < 1 || B.prog < 1) return { gap, why: 'both must be finished' };
  if (floors(A) < 2 || floors(B) < 2) return { gap, why: 'both need two floors' };
  const mid = Math.min(hi, Math.max(lo, Math.round((a0 + a1 + b0 + b1) / 2) / 2)),
    wide = mid % 1 ? 3 : 2,
    f = { [p]: from, [q]: mid - wide / 2, [n]: gap, [m]: wide, rot: across ? 0 : 1, gap };
  let best = null;
  for (const u of levels(A))
    for (const v of levels(B)) if (!best || Math.abs(u - v) < best[0] - 0.01) best = [Math.abs(u - v), Math.max(u, v)];
  if (best[0] > 0.5) return { gap, why: 'their floors are not level. Add a floor to the lower house' };
  f.y = Math.round(best[1] * 100) / 100;
  for (const i of beneath(f)) {
    if (g.occ[i]) return { gap, why: 'something stands between them' };
    if (f.y - g.terrain.bed[i] < HEAD) return { gap, why: 'the ground between them is too high' };
  }
  const hits = g.buildings.some(
    b => b.kind === 'link' && b.id !== own && b.x < f.x + f.w && f.x < b.x + b.w && b.z < f.z + f.d && f.z < b.z + b.d,
  );
  return hits ? { gap, why: 'a room hangs there already' } : f;
}
/** The squares of ground under it. */
export function beneath(f) {
  const L = [];
  for (let z = f.z; z < f.z + f.d; z++) for (let x = f.x; x < f.x + f.w; x++) if (inside(x, z)) L.push(idx(x, z));
  return L;
}
/** Every home close enough to be joined to this one, nearest first, with the reason where it cannot be. */
export const near = (g, b) =>
  holds(b.kind)
    ? g.buildings
        .filter(q => holds(q.kind) && !linkOf(g, b, q))
        .map(q => ({ b: q, f: spanAt(g, b, q) }))
        .filter(e => e.f)
        .sort((p, q) => (p.f.why ? 1 : 0) - (q.f.why ? 1 : 0) || p.f.gap - q.f.gap)
    : [];
export const linkOf = (g, a, b) =>
  g.buildings.find(q => q.kind === 'link' && ((q.a === a.id && q.b === b.id) || (q.a === b.id && q.b === a.id)));
export const linksOf = (g, b) => g.buildings.filter(q => q.kind === 'link' && (q.a === b.id || q.b === b.id));

const lookFor = (A, B) =>
  [A, B].some(b => ['brickhouse', 'town', 'court'].includes(b.kind)) ? 'brick' : A.kind === 'cob' ? 'cob' : 'log';
/** Every two homes that could be joined as they stand now: {a, b, f}. */
export function pairs(g) {
  const L = g.buildings.filter(b => holds(b.kind) && b.prog >= 1 && floors(b) > 1),
    out = [];
  L.forEach((a, i) => {
    for (const b of L.slice(i + 1)) {
      const f = spanAt(g, a, b);
      if (f && !f.why && !linkOf(g, a, b)) out.push({ a, b, f: { ...f, look: lookFor(a, b) } });
    }
  });
  return out;
}
/** What stands in the way of joining this home to another, in words for the player. */
export function hitch(g, b) {
  if (!holds(b.kind)) return 'Only homes with upright walls can be joined';
  if (b.prog < 1) return 'This home is still being built';
  if (floors(b) < 2) return 'This home has only one floor. Tap it later and choose Add a floor';
  const e = near(g, b)[0];
  return !e
    ? `No other home faces it squarely, 1 to ${FAR} paces away`
    : `It cannot join the ${BUILD[e.b.kind].name.toLowerCase()}: ${e.f.why}`;
}
/** Why no two homes in the whole village can be joined. */
export function noPair(g) {
  const H = g.buildings.filter(b => holds(b.kind) && b.prog >= 1);
  if (H.filter(b => floors(b) > 1).length < 2) return 'You need two homes with 2 floors each. Tap a home and choose Add a floor';
  const why = H.filter(b => floors(b) > 1).flatMap(b => near(g, b))[0]?.f.why;
  return why
    ? `The closest two cannot be joined: ${why}`
    : `Homes must face each other squarely, 1 to ${FAR} paces apart, and not be joined already`;
}

/** Order one. Returns why not, or ''. */
export function join(g, A, B) {
  const f = spanAt(g, A, B);
  if (!f) return 'They stand too far apart';
  if (f.why) return f.why.replace(/^./, c => c.toUpperCase());
  const c = g.costOf('link');
  if (!g.afford(c)) return 'Not enough in store';
  g.pay(c);
  const { x, z, w, d, y, rot } = f,
    b = { id: g.nextId++, kind: 'link', x, z, w, d, y, rot, a: A.id, b: B.id, look: lookFor(A, B) };
  Object.assign(b, { prog: 0, hp: 1, roof: 1, wall: 1, base: 1, stilts: false, brace: false, want: 0, fire: 0 });
  g.buildings.push(b);
  g.shaftV++;
  g.emit('built', { b, start: true });
  return '';
}
/** How many more can sleep in each of the two houses. */
const beds = l => (Math.max(l.w * (l.rot ? 0 : 1), l.d * (l.rot ? 1 : 0)) > 2 ? 2 : 1);
/** Count the links of every house. Works on a village being played and on one in a steward's hands. Returns those that have lost a house. */
export function countLinks(buildings) {
  const by = new Map(buildings.map(b => [b.id, b])),
    lost = [];
  for (const b of buildings) if (b.tied) b.tied = b.extra = 0;
  for (const l of buildings) {
    if (l.kind !== 'link') continue;
    const E = [by.get(l.a), by.get(l.b)];
    // both must still reach up to it
    if (E.some(b => !b || !holds(b.kind) || floors(b) < 2 || !levels(b).some(y => Math.abs(y - l.y) < 0.55))) lost.push(l);
    else if (l.prog >= 1)
      for (const b of E) {
        b.tied = (b.tied || 0) + 1;
        b.extra = (b.extra || 0) + beds(l);
      }
  }
  return lost;
}
export function tieLinks(g) {
  g.under = new Set();
  if (!g.buildings.some(b => b.kind === 'link')) {
    if (g.spanned) countLinks(g.buildings);
    g.spanned = false;
    return;
  }
  g.spanned = true;
  for (const l of countLinks(g.buildings)) {
    g.gain('wood', 8);
    g.say('A bridge room came down, with no house to hold it up', 'bad', g.center(l));
    g.remove(l, 'wrecked');
  }
  for (const l of g.buildings)
    if (l.kind === 'link')
      for (const i of beneath(l)) {
        g.under.add(i);
        const t = g.treeAt.get(i);
        if (t && !t.fall) {
          t.alive = false;
          g.treeAt.delete(i);
          g.gain('wood', 1);
          g.treesDirty = true;
        }
      }
}
