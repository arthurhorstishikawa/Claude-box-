import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { BUILD } from '../public/highwater/js/defs.js';
// @ts-expect-error untyped module
import { ROOF } from '../public/highwater/js/shelter.js';

const N = 128, WORK = ['field', 'lumber', 'quarry', 'fisher', 'store'];
/** A village of 22 with these buildings, everyone at their day's work. */
const town = (kinds: string[]) => {
  const g = new Game(5), h = g.terrain.home; g.known.stilts = g.known.moor = 1;
  for (const k of [...kinds, ...WORK]) { for (const r in g.res) g.res[r] = 400; let b: any; for (let q = 4; q < 45 && !b; q++) for (let a = 0; a < 60 && !b; a++) { const x = h.x + Math.cos(a / 9.5) * q, z = h.z + Math.sin(a / 9.5) * q; if (g.canPlace(k, x, z).ok) b = g.place(k, x, z); } b.prog = 1; }
  while (g.pop < 22) g.addPerson(g.hearth.x + 1, g.hearth.z + 4); g.assignJobs(); return g;
};
const run = (g: any, s: number, each = () => {}) => { for (let k = 0; k < s * 10; k++) { each(); g.res.food = 300; g.weather.systems.length = 0; g.update(0.1); } };
const about = (g: any, b: any, under: number, round: number) => { for (let z = b.z - 1; z <= b.z + b.d; z++) for (let x = b.x - 1; x <= b.x + b.w; x++) { const i = z * N + x, own = x >= b.x && z >= b.z && x < b.x + b.w && z < b.z + b.d; g.water.h[i] = Math.max(g.water.h[i], own ? under : round); } };
const out = (g: any) => g.people.filter((p: any) => !p.inside && !p.away);
const of = (g: any, k: string) => g.buildings.filter((b: any) => b.kind === k);

describe('Highwater: taking cover', () => {
  it('folk get into houses on stilts and on moorings with deep water beneath, and are not swept from their own floor', () => {
    const g = town(['pile', 'pile', 'raft']), rise = () => { for (const k of ['pile', 'raft']) for (const b of of(g, k)) about(g, b, 0.9, 0.3); };
    run(g, 20); g.ring(); run(g, 20, rise); expect(out(g)).toEqual([]); expect(g.people.filter((p: any) => ['pile', 'raft'].includes(g.byId(p.goal.target).kind)).length).toBeGreaterThan(8);
    g.ring(); run(g, 6, () => { for (const k of ['pile', 'raft']) for (const b of of(g, k)) about(g, b, 0.9, 1.3); }); expect(g.people.some((p: any) => p.swept)).toBe(false);
  });
  it('whoever cannot reach home finds another roof, and it is a real one', () => {
    const g = town(['hut', 'hut', 'hut']), cut = of(g, 'hut').slice(0, 2); run(g, 20); g.ring(); run(g, 24, () => { for (const b of cut) if (!g.people.some((p: any) => p.inside && p.goal.target === b.id)) about(g, b, 0, 1.3); });
    expect(out(g)).toEqual([]); for (const p of g.people) { const k = g.byId(p.goal.target).kind; expect(BUILD[k].house || BUILD[k].refuge || ROOF[k], k).toBeTruthy(); }
  });
  it('nobody turns back from a cellar halfway, and a drowned one is left for a dry roof', () => {
    const g = town(['hut', 'hut', 'hut', 'cellar']), c = of(g, 'cellar')[0]; run(g, 20); g.ring(); const first = new Map(); let turns = 0; run(g, 18, () => { for (const p of g.people) { if (!p.cover) continue; if (first.has(p.id) && first.get(p.id) !== p.cover.id) turns++; first.set(p.id, p.cover.id); } }); expect(turns).toBe(0); expect(out(g)).toEqual([]); expect([...first.values()].filter(k => k === c.id).length).toBeGreaterThan(12);
    run(g, 14, () => about(g, c, 0.3, 0)); expect(out(g)).toEqual([]); expect(g.people.some((p: any) => p.goal.target === c.id)).toBe(false);
  });
  it('with every roof cut off they climb to dry ground, and go in once the way is open', () => {
    const g = town(['hut']), roofs = g.buildings.filter((b: any) => BUILD[b.kind].house || ROOF[b.kind]); run(g, 20); for (const p of g.people) { p.inside = false; p.x = g.hearth.x + 1; p.z = g.hearth.z + 4; p.goalKey = ''; } g.ring(); let dry = true; const shut = () => { for (const b of roofs) about(g, b, 1.3, 1.3); };
    shut(); run(g, 4, shut); const lost = out(g).filter((p: any) => !p.swept); for (const p of lost) if (p.goal.act !== 'perch' || g.depth(p.goal.x, p.goal.z) > 0.05) dry = false; expect(lost.length).toBeGreaterThan(0); expect(dry).toBe(true);
    run(g, 40, () => g.water.h.fill(0)); expect(out(g)).toEqual([]);
  });
});
