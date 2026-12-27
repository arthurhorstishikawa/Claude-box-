/** Ready-made starting points. They only place things; what happens next is up to the simulation. */
import { ContainerId } from './container';
import { PlantId } from './plants';
import { World } from './world';

export interface Preset { id: string; name: string; container: ContainerId; blurb: string; build(seed: number): World }

function spread(w: World, plan: [PlantId, number, number][]) {
  const E = w.extent(), R = Math.min(E.x, w.ter.groundRadius() * (w.con.shape === 'box' ? 9 : 1)), Z = w.con.shape === 'box' ? E.z : R, F = w.con.flora ?? 1, put: { x: number; z: number; r: number }[] = w.decor.map((d) => ({ x: d.x, z: d.z, r: d.kind === 'branch' || d.kind === 'nestbox' ? 0.8 : d.kind === 'tree' ? 1.5 : d.kind === 'dish' ? 4.6 : (d.size * 0.9) / F }));
  for (const [sp, n, grown] of plan) for (let i = 0; i < n; i++) {
    let best = -1e9, bx = 0, bz = 0; const tall = sp === 'fern' || sp === 'grass' || sp === 'peperomia';
    for (let k = 0; k < 40; k++) { // tall plants toward the back, low ones in front, none on top of each other
      const a = w.rng.range(0, 6.283), q = Math.sqrt(w.rng.f()) * 0.84, x = Math.cos(a) * q * R, z = Math.sin(a) * q * Z; let s = w.rng.f() * 0.6 + (tall ? -z / Z : z / Z * 0.25) * 0.9; for (const p of put) s -= Math.max(0, p.r + 1.5 - Math.hypot(p.x - x, p.z - z) / F) * 1.6; if (s > best) { best = s; bx = x; bz = z; }
    }
    put.push({ x: bx, z: bz, r: 0.7 }); w.addPlant(sp, bx, bz, grown * w.rng.range(0.75, 1.2));
  }
}
const zoo = (w: World, sp: Parameters<World['addAnimal']>[0], n: number) => { const E = w.extent(), r = w.con.shape === 'box' ? 0.75 : 0.6; for (let i = 0; i < n; i++) w.addAnimal(sp, w.rng.range(-1, 1) * E.x * r, w.rng.range(-1, 1) * E.z * r, 1)[0].female = i % 2 === 0; };

export const PRESETS: Preset[] = [
  { id: 'woodland', name: 'Woodland jar', container: 'jar', blurb: 'Fern, moss and leaf litter over a working soil. Stays closed.', build(seed) {
    const w = new World('jar', seed); w.setup({ wet: 0.66 }); w.addDecor('rock', -2.8, -1.6, 2.1); w.addDecor('bark', 2.6, 1.9, 4.6, 0.6); w.addDecor('branch', 0.6, -2.6, 8.5, 2.6); w.addDecor('pebbles', -3.4, 3.4, 0.6);
    spread(w, [['fern', 3, 0.9], ['fittonia', 2, 0.7], ['oxalis', 3, 0.7], ['creeper', 2, 0.6]]); w.addMoss(-3.2, 1.2, 3.1); w.addMoss(1.2, -3.4, 2.6); w.addMoss(3.9, -1.4, 2.0); w.addLitter(0.4, 2.8, 5); w.addLitter(3, 0.5, 3); w.inoculate(0, 0, 5);
    zoo(w, 'springtail', 26); zoo(w, 'woodlouse', 7); zoo(w, 'worm', 3); zoo(w, 'snail', 2); zoo(w, 'spider', 1); return w; } },
  { id: 'glade', name: 'Forest-floor tank', container: 'tank', blurb: 'Room for everyone, with hunters by day and by night.', build(seed) {
    const w = new World('tank', seed); w.setup({ wet: 0.64, relief: 1.1 }); w.addDecor('rock', -8, -2.5, 3.1); w.addDecor('slate', 7.4, 2.4, 3); w.addDecor('bark', -1.4, 3.6, 5.6, 0.25); w.addDecor('branch', 2.6, -2.8, 11, 0.35); w.addDecor('pebbles', -4.4, 4.8, 0.8); w.addDecor('rock', 10.2, -4.2, 1.8); w.brush('pond', -8.6, 4.2, 2.6, 1.7); w.pour(-8.6, 4.2, 13, 1.5);
    spread(w, [['fern', 5, 0.95], ['grass', 3, 0.8], ['fittonia', 3, 0.75], ['peperomia', 2, 0.8], ['oxalis', 6, 0.7], ['creeper', 3, 0.7]]); w.addMoss(-9, -1, 4.2); w.addMoss(3, 0.4, 3.4); w.addMoss(9.5, -2, 3.4); w.addMoss(-3, -4, 3.2); w.addLitter(2, 4.4, 7); w.addLitter(-3, 2, 5); w.addLitter(8, 4, 5); w.inoculate(-4, 0, 7); w.inoculate(6, 0, 7);
    zoo(w, 'springtail', 46); zoo(w, 'woodlouse', 14); zoo(w, 'worm', 5); zoo(w, 'snail', 4); zoo(w, 'spider', 2); zoo(w, 'centipede', 2); return w; } },
  { id: 'globe', name: 'Snail globe', container: 'globe', blurb: 'An open bowl of sorrel and moss. Needs regular misting.', build(seed) {
    const w = new World('globe', seed); w.setup({ wet: 0.7, sandy: 0.15 }); w.addDecor('rock', 2.8, -2.2, 2); w.addDecor('slate', -3, 2.6, 2.1); spread(w, [['oxalis', 5, 0.8], ['creeper', 3, 0.8], ['fern', 2, 0.7], ['grass', 1, 0.6]]); w.addMoss(-1.5, -3, 3); w.addMoss(3.6, 2.2, 2.4); w.addLitter(0, 3, 4); w.inoculate(0, 0, 5); w.seedAlgae(0.05); zoo(w, 'springtail', 22); zoo(w, 'snail', 4); zoo(w, 'worm', 2); zoo(w, 'woodlouse', 4); return w; } },
  { id: 'cloche', name: 'Moss cloche', container: 'cloche', blurb: 'Rolling moss under a bell of glass.', build(seed) {
    const w = new World('cloche', seed); w.setup({ wet: 0.72, relief: 1.3 }); w.addDecor('rock', -2.2, -1, 2.5); w.addDecor('rock', 3.2, 0.8, 1.5); w.addDecor('branch', 1, -3, 9, 0.3); w.addMoss(0, 0, 8.4, 1.9); spread(w, [['fern', 3, 0.8], ['oxalis', 2, 0.6], ['creeper', 1, 0.6]]); w.addLitter(2, 3.6, 3); w.inoculate(0, 0, 6); zoo(w, 'springtail', 30); zoo(w, 'woodlouse', 5); zoo(w, 'worm', 2); zoo(w, 'spider', 1); return w; } },
  { id: 'aviary', name: 'Finch aviary', container: 'aviary', blurb: 'A metre of planted woodland with finches, white-eyes and quail.', build(seed) {
    const w = new World('aviary', seed); w.setup({ wet: 0.68, relief: 0.9 }); w.brush('pond', 20, 12, 10, 2.6); w.pour(20, 12, 190, 7); w.addDecor('tree', -22, -8, 58, 0.4); w.addDecor('tree', 27, -12, 48, 2.1); w.addDecor('nestbox', -43, -18, 36, -0.7); w.addDecor('nestbox', 45, -20, 32, -2.3); w.addDecor('dish', -8, 15); w.addDecor('rock', 40, 14, 8); w.addDecor('rock', 6, -20, 6.5); w.addDecor('slate', 31, 21, 6); w.addDecor('bark', -34, 16, 16, 0.5); w.addDecor('branch', 2, 2, 32, 0.25); w.addDecor('pebbles', 9, 20, 2.4);
    spread(w, [['fern', 8, 0.95], ['grass', 7, 0.85], ['fittonia', 4, 0.8], ['peperomia', 4, 0.8], ['oxalis', 8, 0.8], ['creeper', 4, 0.8]]); for (const [x, z, r] of [[-30, -4, 13], [8, -12, 11], [38, -6, 12], [-12, -20, 10], [28, 2, 8]]) w.addMoss(x, z, r); for (const [x, z] of [[-30, 6], [-4, -6], [14, -18], [38, 4], [-14, 10], [-42, 4]]) w.addLitter(x, z, 6); for (const [x, z] of [[-30, 0], [0, -8], [34, -4]]) w.inoculate(x, z, 16);
    zoo(w, 'springtail', 90); zoo(w, 'woodlouse', 34); zoo(w, 'worm', 12); zoo(w, 'snail', 6); zoo(w, 'spider', 3); zoo(w, 'finch', 6); zoo(w, 'whiteeye', 2); zoo(w, 'quail', 2); for (const a of w.agents) if (a.age < 0.1) a.age = 1; return w; } },
];
export function emptyWorld(id: ContainerId, seed: number): World { const w = new World(id.replace('!', '') as ContainerId, seed); w.setup({ wet: 0.6 }); w.seedAlgae(0.004); w.env.set.lid = 0.25; /* fresh soil breathes hard: leave it ajar until plants are in */ return w; }
