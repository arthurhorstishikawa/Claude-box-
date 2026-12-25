// Houses that stand wall to wall become a row: walls and roofs run on from one to the next, and the wall between is shared.
import { BUILD } from './defs.js';

/** Height of the wall top above the ground, for every kind that can join a row, before floors are added. */
const WALL = { hut: 1.36, longhouse: 1.7, brickhouse: 1.46, town: 3.16, cob: 1.46, pile: 1.3 };
export const joins = k => k in WALL;
const wallTop = b => b.y + (b.stilts || BUILD[b.kind].raised ? 1.25 : 0.12) + WALL[b.kind] + (b.lv || 0) * (b.kind === 'town' ? 1 : 1.1);
/** Which way a building's own right-hand side points once it is turned. */
const RIGHT = [[1, 0], [0, -1], [-1, 0], [0, 1]];

/** Who stands against a house's left and right ends: null, or the neighbour's id, its wall top and the height it hides, both above this house's ground.
 *  They must face along the same street, stand level, and line up front to back. */
export function rowOf(b, occ, by, N) {
  if (!joins(b.kind)) return null; const [rx, rz] = RIGHT[(b.rot || 0) % 4], out = [-1, 1].map(s => {
    const dx = rx * s, dz = rz * s, x = dx > 0 ? b.x + b.w : dx < 0 ? b.x - 1 : b.x + (b.w >> 1), z = dz > 0 ? b.z + b.d : dz < 0 ? b.z - 1 : b.z + (b.d >> 1); if (x < 0 || z < 0 || x >= N || z >= N) return null;
    const n = by(occ[z * N + x]); if (!n || n.prog < 1 || !joins(n.kind) || (n.rot - b.rot) % 2 || !(dx ? n.z === b.z && n.d === b.d : n.x === b.x && n.w === b.w)) return null;
    if (Math.abs(n.y - b.y) > 0.75 || !!(n.stilts || BUILD[n.kind].raised) !== !!(b.stilts || BUILD[b.kind].raised)) return null;
    const top = Math.round((wallTop(n) - b.y) * 50) / 50; return [n.id, top, top + (n.kind === 'cob' ? 0.35 : 1)];
  });
  return out[0] || out[1] ? out : null;
}
/** Bring every row up to date, and say which houses now look different. */
export function tieRows(g, N) {
  const by = id => (id ? g.bmap.get(id) : null); for (const b of g.buildings) { if (!joins(b.kind)) continue; const r = rowOf(b, g.occ, by, N), was = b.row; if (!r && !was) continue; if (r && was && String(r) === String(was)) continue; b.row = r; g.emit('changed', { b }); }
}
