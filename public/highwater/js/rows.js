// Buildings that stand wall to wall become a row: walls and roofs run on from one to the next, and the wall between is shared.
import { BUILD } from './defs.js';

/** Height of the wall top above the floor, for every kind that can join a row, before floors are added. Round, open and dug works have no end wall to share. */
const WALL = {
  hut: 1.36,
  longhouse: 1.7,
  brickhouse: 1.46,
  town: 3.16,
  cob: 1.46,
  pile: 1.3,
  lumber: 1.34,
  fisher: 1.1,
  weaver: 1.2,
  smithy: 1.25,
  armoury: 1.35,
  mint: 1.35,
  tavern: 1.41,
  firehall: 1.5,
  guard: 1.42,
  school: 1.41,
  warehouse: 1.8,
  store: 1.6,
  granary: 1.45,
  healer: 1.36,
  midwife: 1.36,
  nursery: 1.36,
  bath: 1.35,
  hall: 1.5,
  thresher: 1.76,
  sawmill: 1.56,
  watermill: 1.7,
};
/** A water mill's wheel hangs at its right end, so only the left can join. */
const LEFT = ['sawmill', 'watermill'];
export const joins = k => k in WALL;
const wallTop = b =>
  b.y + (b.stilts || BUILD[b.kind].raised ? 1.25 : 0.12) + WALL[b.kind] + (b.lv || 0) * (b.kind === 'town' ? 1 : 1.1);
/** Which way a building's own right-hand side points once it is turned. */
const RIGHT = [
  [1, 0],
  [0, -1],
  [-1, 0],
  [0, 1],
];
const within = (a, n, b, m) => (a >= b && a + n <= b + m) || (b >= a && b + m <= a + n);

/** Who stands against a building's left and right ends: null, or the neighbour's id, its wall top and the height it hides, both above this one's ground.
 *  They must face along the same street and stand level, and the end of the shallower one must lie wholly against the other. */
export function rowOf(b, occ, by, N) {
  if (!joins(b.kind)) return null;
  const [rx, rz] = RIGHT[(b.rot || 0) % 4],
    high = !!(b.stilts || BUILD[b.kind].raised),
    out = [-1, 1].map(s => {
      if (s > 0 && LEFT.includes(b.kind)) return null;
      const dx = rx * s,
        dz = rz * s;
      let best = null,
        last = 0;
      for (let k = 0; k < (dx ? b.d : b.w); k++) {
        const x = dx > 0 ? b.x + b.w : dx < 0 ? b.x - 1 : b.x + k,
          z = dz > 0 ? b.z + b.d : dz < 0 ? b.z - 1 : b.z + k;
        if (x < 0 || z < 0 || x >= N || z >= N) continue;
        const id = occ[z * N + x];
        if (!id || id === last) continue;
        last = id;
        const n = by(id);
        if (!n || n.prog < 1 || !joins(n.kind) || (n.rot - b.rot) % 2) continue;
        if (
          !(dx ? within(n.z, n.d, b.z, b.d) : within(n.x, n.w, b.x, b.w)) ||
          (LEFT.includes(n.kind) && (n.rot === b.rot ? s < 0 : s > 0))
        )
          continue;
        if (Math.abs(n.y - b.y) > 0.75 || !!(n.stilts || BUILD[n.kind].raised) !== high) continue;
        const top = Math.round((wallTop(n) - b.y) * 50) / 50;
        if (!best || top > best[1])
          best = [
            n.id,
            top,
            Math.round((top + (n.kind === 'cob' ? 0.35 : 0.34 * Math.min(BUILD[n.kind].d, BUILD[b.kind].d))) * 50) / 50,
          ];
      }
      return best;
    });
  return out[0] || out[1] ? out : null;
}
/** Bring every row up to date, and say which buildings now look different. */
export function tieRows(g, N) {
  const by = id => (id ? g.bmap.get(id) : null);
  for (const b of g.buildings) {
    if (!joins(b.kind)) continue;
    const r = rowOf(b, g.occ, by, N),
      was = b.row;
    if (!r && !was) continue;
    if (r && was && String(r) === String(was)) continue;
    b.row = r;
    g.emit('changed', { b });
  }
}
