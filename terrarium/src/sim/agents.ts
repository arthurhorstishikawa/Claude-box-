/**
 * Animals. Each one carries its own reserves, water, tiredness, genes and plan. Every second or so it
 * looks around and weighs its needs (think); in between it carries the plan out (act). Nothing here is
 * scripted: a hunt happens because a hungry predator saw something, and fails when the prey is quicker.
 */
import { confine, perimeter, wallDistance, wallFrame, wallU, WallFrame } from './container';
import { WU } from './env';
import { ANIMALS, ANIMAL_NC, AnimalDef, AnimalId, an, isBird, lower } from './species';
import { startle, stepBird } from './birds';
import { PLANTS, Plant, leafC, leafPose } from './plants';
import { clamp, lerp, smooth, wrapAngle } from './rng';
import type { Item, World } from './world';

export type Act = 'explore' | 'forage' | 'eat' | 'hunt' | 'stalk' | 'pounce' | 'chase' | 'flee' | 'hide' | 'sleep' | 'rest' | 'seekWater' | 'drink' | 'court' | 'lay' | 'curl' | 'leap' | 'dormant' | 'burrow' | 'watch' | 'climb' | 'fly' | 'sing' | 'preen' | 'bathe' | 'scratch' | 'gather' | 'build' | 'brood' | 'feed' | 'nestling' | 'follow';
export const ACT_TEXT: Record<Act, string> = {
  explore: 'Exploring', forage: 'Looking for food', eat: 'Feeding', hunt: 'Hunting', stalk: 'Stalking prey', pounce: 'Pouncing', chase: 'Chasing prey', flee: 'Fleeing', hide: 'Hiding',
  sleep: 'Sleeping', rest: 'Resting', seekWater: 'Seeking moisture', drink: 'Drinking', court: 'Courting', lay: 'Laying eggs', curl: 'Rolled up', leap: 'Leaping', dormant: 'Sealed up, waiting for rain', burrow: 'Burrowing', watch: 'Watching', climb: 'Climbing', fly: 'Flying', sing: 'Singing', preen: 'Preening', bathe: 'Bathing', scratch: 'Scratching in the litter', gather: 'Gathering nest material', build: 'Weaving its nest', brood: 'Keeping the eggs warm', feed: 'Feeding its chicks', nestling: 'Begging in the nest', follow: 'Keeping close to its mother',
};
/** Where the animal is: on the ground, on the glass, in the soil, in the air, on a plant. */
export const enum On { Ground, Wall, Soil, Air, Plant, Perch }
export interface Genes { size: number; speed: number; bold: number; tint: number }
export interface Brood { c: number; n: number; k: number; t: number; genes: Genes }

export interface Agent {
  id: number; sp: AnimalId; x: number; y: number; z: number; px: number; py: number; pz: number;
  hd: number; on: On; u: number; /** 0 open ground, 1 beneath decor, 2 on top of it */ under: number;
  body: number; res: number; rn: number; gutC: number; gutN: number; health: number; hyd: number; tired: number; age: number; female: boolean; genes: Genes;
  act: Act; tx: number; ty: number; tz: number; tid: number; until: number; next: number; v: number; vx: number; vy: number; vz: number;
  alarm: number; curl: number; cool: number; brood: Brood | null; holding: number; walked: number; phys: number; path: number[] | null; ps: number; food: string; why: string; kills: number; young: number;
  /** Birds: the nest it belongs to, its mother, and whether its bill is full. */ nest?: number; mum?: number; carry?: number;
}
export const resMax = (a: Agent) => a.body * 0.5;
export const gutCap = (a: Agent) => a.body * ANIMALS[a.sp].gut;
export const fullness = (a: Agent) => clamp(a.gutC / gutCap(a));
export const hunger = (a: Agent) => clamp(0.72 * (1 - a.res / resMax(a)) + 0.34 * (1 - fullness(a)));
export const scaleOf = (a: { body: number; sp: AnimalId }) => Math.cbrt(a.body / ANIMALS[a.sp].mass);
export const lengthOf = (a: Agent) => ANIMALS[a.sp].len * scaleOf(a);
export const isAdult = (a: Agent) => a.body >= ANIMALS[a.sp].mass * ANIMALS[a.sp].mature * a.genes.size ** 3;
const PREDATORS: AnimalId[] = ['spider', 'centipede'];
const G = 95; // cm/s²: a tenth of real gravity, so that a leap can be seen
const wf: WallFrame = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, tx: 0, tz: 0 };

export function newAgent(w: World, sp: AnimalId, x: number, z: number, share: number, genes?: Genes): Agent {
  const d = ANIMALS[sp], r = w.rng, g = genes ?? { size: clamp(1 + r.gauss() * 0.05, 0.85, 1.18), speed: clamp(1 + r.gauss() * 0.08, 0.75, 1.3), bold: clamp(0.5 + r.gauss() * 0.16), tint: r.f() };
  const body = d.mass * share * g.size ** 3;
  const a: Agent = {
    id: w.nextId++, sp, x, y: 0, z, px: x, py: 0, pz: z, hd: r.range(-3.14, 3.14), on: On.Ground, u: 0, under: 0, body, res: body * 0.3, rn: body * 0.02, gutC: 0, gutN: 0, health: 1, hyd: 0.9, tired: r.range(0, 0.4),
    age: share >= 0.5 ? d.life * r.range(0.1, 0.3) : 0, female: r.chance(0.5), genes: g, act: 'explore', tx: x, ty: 0, tz: z, tid: 0, until: 0, next: w.time + r.f(), v: 0, vx: 0, vy: 0, vz: 0, alarm: 0, curl: 0, cool: d.rest * r.range(0.1, 0.5),
    brood: null, holding: 0, walked: 0, phys: r.f() * 0.5, path: null, ps: 0, food: '', why: '', kills: 0, young: 0,
  };
  a.y = a.py = w.ter.top(x, z);
  if (sp === 'worm') { a.on = On.Soil; a.y = a.py = w.ter.ground(x, z) - r.range(0.5, 1.5); }
  return a;
}
const inherit = (w: World, a: Genes, b: Genes): Genes => {
  const m = (p: number, q: number, s: number, lo: number, hi: number) => clamp((w.rng.chance(0.5) ? p : q) * 0.5 + (p + q) * 0.25 + w.rng.gauss() * s, lo, hi);
  return { size: m(a.size, b.size, 0.035, 0.8, 1.25), speed: m(a.speed, b.speed, 0.05, 0.65, 1.45), bold: m(a.bold, b.bold, 0.08, 0, 1), tint: m(a.tint, b.tint, 0.1, 0, 1) };
};

/** Surface height for an animal, given whether it is walking beneath or over decor. */
export function footing(w: World, a: { under: number; on: On; sp?: AnimalId }, x: number, z: number) {
  if (a.under === 1) return w.ter.ground(x, z);
  let y = w.ter.top(x, z); const c = w.ter.at(x, z);
  if (w.ter.mask[c]) { if (w.env.surf[c] > 0.05 && !(a.sp && isBird(a.sp))) y = Math.max(y, w.ter.ground(x, z) + w.env.surf[c]); y += Math.min(0.32, w.env.moss[c] * 0.34); }
  return y;
}
/** How awake the species' clock says it should be, 0..1. */
export function wakefulness(w: World, d: AnimalDef) { const s = w.env.sun; return clamp(0.5 + 0.5 * d.diel * (s * 2 - 1) + (1 - Math.abs(d.diel)) * 0.35); }

// ------------------------------------------------------------------ perception
export function nearest(w: World, a: Agent, r: number, ok: (b: Agent) => boolean): Agent | null {
  let best: Agent | null = null, bd = r * r;
  const g = w.grid, look = (l: Agent[]) => { for (const b of l) { if (b === a || b.health <= 0) continue; const dx = b.x - a.x, dz = b.z - a.z; let d = dx * dx + dz * dz; if (d < bd) { const dy = b.y - a.y; d += dy * dy; if (d < bd && ok(b)) { bd = d; best = b; } } } };
  if (r > g.s * 3) look(w.agents); else { const x0 = g.at(a.x - r), x1 = g.at(a.x + r), z0 = g.at(a.z - r), z1 = g.at(a.z + r); for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) look(g.bins[i * g.k + j]); }
  return best;
}
const dist = (a: Agent, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** Animals under cover, in the soil or motionless in litter are hard to find. */
export const hidden = (w: World, b: Agent) => b.on === On.Soil || b.under === 1 || (b.v < 0.02 && w.shelter[w.ter.at(b.x, b.z)] > 0.55);

function preyFor(w: World, a: Agent, b: Agent) {
  if (b.on === On.Air || b.sp === a.sp) return false;
  const ratio = b.body / a.body;
  if (a.sp === 'spider') return !hidden(w, b) && ((b.sp === 'springtail') || (b.sp === 'woodlouse' && ratio < 0.6) || (b.sp === 'centipede' && ratio < 0.35)) && Math.abs(b.y - a.y) < 3.5;
  return (b.sp === 'springtail' && b.on === On.Ground) || (b.sp === 'woodlouse' && ratio < 1.5) || (b.sp === 'worm' && ratio < 1.6 && b.y > w.ter.ground(b.x, b.z) - 0.5) || (b.sp === 'spider' && ratio < 0.9 && b.on === On.Ground) || (b.sp === 'snail' && ratio < 0.35);
}

// ------------------------------------------------------------------ choosing what to do
function go(w: World, a: Agent, act: Act, x: number, z: number, secs: number, tid = 0) {
  if (a.act !== act && a.holding && act !== 'eat' && act !== 'flee') return;
  a.act = act; a.tx = x; a.tz = z; a.tid = tid; a.until = w.time + secs;
}
function wander(w: World, a: Agent, act: Act = 'explore') {
  const d = ANIMALS[a.sp], r = w.rng, reach = Math.max(2.5, d.len * 3);
  if (a.on === On.Wall) { a.tx = a.u + r.range(-0.16, 0.16); a.ty = clamp(a.y + r.range(-6, a.sp === 'snail' && w.env.rh < 0.7 ? 0 : 5), w.env.wallBase - 1, w.con.height - 1.2); a.act = act; a.until = w.time + r.range(6, 26); return; }
  // sample a few spots and take the one that suits: damp for those that dry out, near company for the sociable
  let best = -1e9, bx = a.x, bz = a.z; const pal = a.sp === 'springtail' || a.sp === 'woodlouse' ? nearest(w, a, 7, (b) => b.sp === a.sp) : null;
  for (let i = 0; i < 5; i++) {
    const h = a.hd + r.gauss() * 1.1, q = r.range(0.4, 1.3) * reach, p = { x: a.x + Math.cos(h) * q, z: a.z + Math.sin(h) * q }; confine(w.con, p, a.y, d.len * 0.3 + 0.1); const c = w.ter.cell(p.x, p.z);
    let s = r.f() * 0.7 + d.dry * 0.45 * w.env.wet(c) - (w.env.surf[c] > 0.1 && !d.floats ? 4 : 0); if (pal) s -= 0.07 * Math.hypot(p.x - pal.x, p.z - pal.z);
    if (act === 'hunt' && a.sp === 'spider') s += 0.25 * (w.ter.top(p.x, p.z) - w.ter.h[c]); // a vantage point
    if (act === 'hunt' && a.sp === 'centipede') s += w.shelter[c];
    if (s > best) { best = s; bx = p.x; bz = p.z; }
  }
  go(w, a, act, bx, bz, r.range(4, 11));
  if (d.walls && a.on === On.Ground && wallDistance(w.con, a.x, a.z, a.y) < 1.4 && r.chance(a.sp === 'snail' ? 0.5 : a.sp === 'spider' ? 0.16 : 0.05)) { a.act = 'climb'; a.until = w.time + 12; a.tx = wallU(w.con, a.x, a.z); }
}
function seekShelter(w: World, a: Agent, act: Act) {
  const d = ANIMALS[a.sp]; let best = w.shelter[w.ter.at(a.x, a.z)] + (a.under === 1 ? 0.5 : 0) + 0.12, bx = a.x, bz = a.z;
  for (let i = 0; i < 14; i++) {
    const p = i < 4 && w.spots.length ? w.rng.pick(w.spots) : { x: a.x + w.rng.gauss() * 4, z: a.z + w.rng.gauss() * 4 }, q = { x: p.x, z: p.z }; confine(w.con, q, a.y, d.len * 0.3 + 0.1);
    const c = w.ter.cell(q.x, q.z), s = w.shelter[c] + 0.35 * d.dry * w.env.wet(c) * 0.4 - Math.hypot(q.x - a.x, q.z - a.z) * 0.045 - (w.env.surf[c] > 0.05 ? 2 : 0) + (w.ter.gap(q.x, q.z) > 0.2 ? 0.5 : 0);
    if (s > best) { best = s; bx = q.x; bz = q.z; }
  }
  go(w, a, act, bx, bz, 14);
}
function wettest(w: World, a: Agent) {
  let b = -1, bx = a.x, bz = a.z; for (let i = 0; i < 12; i++) { const p = { x: a.x + w.rng.gauss() * 4.5, z: a.z + w.rng.gauss() * 4.5 }; confine(w.con, p, a.y, 0.4); const c = w.ter.cell(p.x, p.z), s = w.env.wet(c) - (w.env.surf[c] > 0.15 ? 0.5 : 0); if (s > b) { b = s; bx = p.x; bz = p.z; } }
  return { x: bx, z: bz, s: b };
}
function pickItem(w: World, a: Agent, r: number, val: (i: Item) => number): Item | null {
  let best: Item | null = null, bs = 0.02; for (const i of w.items) { if (i.holder) continue; const q = Math.hypot(i.x - a.x, i.z - a.z); if (q > r) continue; const s = val(i) / (1 + q * 0.5); if (s > bs) { bs = s; best = i; } } return best;
}

function think(w: World, a: Agent) {
  const d = ANIMALS[a.sp], r = w.rng, t = w.time; a.next = t + r.range(0.6, 1.3);
  if (a.on === On.Air || a.act === 'pounce') return;
  if (w.birds.length && a.on !== On.Soil && a.act !== 'curl') { let foe: Agent | null = null, q = d.sense * 1.2 + 7; for (const b of w.birds) if (b.on !== On.Perch && b.act !== 'sleep') { const l = dist(a, b); if (l < q) { q = l; foe = b; } } if (foe && r.chance((a.act === 'sleep' ? 0.1 : 0.4) * (1.5 - a.genes.bold) * (0.35 + Math.min(1, foe.v / 12)))) { alarm(w, a, foe.x, foe.z, Math.max(0.2, dist(a, foe) - 5)); return; } }
  const hun = hunger(a), awake = wakefulness(w, d), cell = w.ter.at(a.x, a.z);
  // 1. danger
  if (a.sp !== 'centipede' && a.act !== 'dormant') {
    const foe = nearest(w, a, d.sense * 1.25, (b) => PREDATORS.includes(b.sp) && b.sp !== a.sp && preyLike(a, b) && !hidden(w, b));
    if (foe) {
      const q = dist(a, foe), notice = (a.act === 'sleep' ? 0.12 : 0.55) * clamp(1.4 - q / d.sense) * (0.18 + 0.5 * Math.min(2, foe.v)) * (1.5 - a.genes.bold);
      if (r.chance(notice)) { alarm(w, a, foe.x, foe.z, q); return; }
    }
  }
  if (a.act === 'flee' || a.act === 'curl') { if (t < a.until) return; a.act = 'rest'; }
  if (a.holding) { a.act = 'eat'; return; }
  // 2. water
  if (a.sp === 'worm' && a.on === On.Ground && (w.env.sun > 0.25 || a.hyd < 0.6) && a.act !== 'burrow') { go(w, a, 'burrow', a.x + r.gauss() * 1.5, a.z + r.gauss() * 1.5, 14); a.ty = w.ter.ground(a.x, a.z) - r.range(0.8, 2.4); a.food = ''; return; }
  if (a.sp === 'snail' && a.hyd < 0.3 && w.env.rh < 0.78 && w.env.wet(cell) < 0.35) { a.act = 'dormant'; a.until = t + 30; return; }
  if (a.act === 'dormant') { if (w.env.rh > 0.86 || w.env.wet(cell) > 0.5 || (a.on === On.Wall && w.env.wallW[w.env.wallIndex(a.u, a.y)] > 0.002)) a.act = 'rest'; else return; }
  if (a.hyd < 0.42 && a.act !== 'drink') { if (a.on === On.Wall) { a.ty = w.env.wallBase - 1; a.act = 'seekWater'; a.until = t + 40; return; } const p = wettest(w, a); go(w, a, 'seekWater', p.x, p.z, 16); return; }
  if (a.act === 'drink' && a.hyd < 0.92) return;
  if (a.act === 'eat' && fullness(a) < 0.95 && t < a.until) return;
  if (a.on === On.Plant && a.act === 'climb') return;
  if ((a.act === 'forage' || a.act === 'climb' || a.act === 'burrow') && t < a.until) return;
  if ((a.act === 'stalk' || a.act === 'chase' || a.act === 'court' || a.act === 'lay') && t < a.until) return;
  // 3. sleep, when tired and the hour is wrong
  if (a.act === 'sleep') { if (a.tired > 0.04 && awake < 0.62) return; a.act = 'rest'; a.until = t + 1; }
  if (a.act === 'hide' && t < a.until && a.v > 0.01) return;
  if ((a.tired > 0.85 || (awake < 0.4 && a.tired > 0.16)) && hun < 0.86) { if (a.on === On.Wall || w.shelter[cell] > 0.5 || a.under === 1 || a.on === On.Soil || a.act === 'hide') { a.act = 'sleep'; a.until = t + 60; } else seekShelter(w, a, 'hide'); return; }
  // 4. young
  if (a.brood && a.brood.t <= 0) { const p = d.id === 'woodlouse' ? a : wettest(w, a); go(w, a, 'lay', p.x, p.z, 14); return; }
  if (!a.brood && a.cool <= 0 && isAdult(a) && a.res > resMax(a) * 0.5 && a.health > 0.7 && w.count[a.sp] < w.cap(a.sp)) {
    if (a.sp === 'springtail') { if (r.chance(1 - (w.count.springtail + w.eggs.length * 2) / w.cap('springtail'))) conceive(w, a, a); }
    else {
      const m = nearest(w, a, 9 + d.sense, (b) => b.sp === a.sp && !b.brood && b.cool <= 0 && isAdult(b) && b.res > resMax(b) * 0.35 && (!d.sexes || b.female !== a.female) && b.act !== 'dormant' && b.on !== On.Air);
      if (m && (!d.sexes || !a.female || r.chance(0.3))) { go(w, a, 'court', m.x, m.z, 28, m.id); return; }
    }
  }
  // 5. food
  if (hun > (a.sp === 'spider' || a.sp === 'centipede' ? 0.42 : 0.24) - (a.act === 'forage' ? 0.1 : 0)) { if (FEED[a.sp]!(w, a, hun)) return; }
  // 6. otherwise potter about, rest, keep to cover by day
  if (t < a.until && a.act !== 'eat') return;
  if (r.chance(0.35 + 0.25 * (1 - awake))) { a.act = a.sp === 'spider' ? 'watch' : 'rest'; a.until = t + r.range(2, 9); }
  else if (awake < 0.45 && r.chance(0.6)) seekShelter(w, a, 'hide'); else wander(w, a);
}
const preyLike = (a: Agent, foe: Agent) => a.sp !== 'snail' || a.body < foe.body * 0.4;

/** Something frightening at (x, z). Each kind answers in its own way. */
export function alarm(w: World, a: Agent, x: number, z: number, q: number) {
  if (isBird(a.sp)) { startle(w, a, x, z); return; }
  if (a.on === On.Air) return; const r = w.rng, t = w.time; a.alarm = 1; if (a.act === 'sleep') a.act = 'rest'; a.path = null; if (a.on === On.Plant) { a.on = On.Ground; a.under = 0; }
  const away = Math.atan2(a.z - z, a.x - x) + r.gauss() * 0.5; let hx = a.x + Math.cos(away) * 6, hz = a.z + Math.sin(away) * 6; const p = { x: hx, z: hz }; confine(w.con, p, a.y, 0.4); hx = p.x; hz = p.z;
  if (a.sp === 'springtail') { leap(w, a, away, r.range(3, 6.5)); return; }
  if (a.sp === 'woodlouse' && q < 1.3 && a.body > ANIMALS.woodlouse.mass * 0.12) { a.act = 'curl'; a.until = t + r.range(5, 13) * (1.4 - a.genes.bold * 0.6); return; }
  if (a.sp === 'snail') { a.act = 'curl'; a.until = t + r.range(5, 12); return; }
  if (a.sp === 'worm') { a.act = 'flee'; a.until = t + 6; a.ty = w.ter.ground(a.x, a.z) - 2; a.tx = hx; a.tz = hz; a.on = On.Soil; return; }
  a.act = 'flee'; a.until = t + r.range(2.5, 5); a.tx = hx; a.tz = hz;
}
function leap(w: World, a: Agent, dir: number, len: number) {
  const vy = Math.sqrt(G * len) * 0.72, T = (2 * vy) / G; if (a.on === On.Wall) { wallFrame(w.con, a.u, a.y, wf); dir = Math.atan2(wf.nz, wf.nx) + w.rng.gauss() * 0.4; }
  a.on = On.Air; a.act = 'leap'; a.vx = Math.cos(dir) * len / T; a.vz = Math.sin(dir) * len / T; a.vy = vy; a.hd = dir; a.under = 0; a.until = w.time + 2;
}
export function conceive(w: World, a: Agent, mate: Agent) {
  if (a.brood) return;
  const d = ANIMALS[a.sp], free = Math.max(0, 1 - w.count[a.sp] / w.cap(a.sp)), room = d.clutch * (0.4 + 0.6 * free) * a.body / d.mass; let k = Math.min(room, (a.res * 0.55) / d.egg, a.rn / (d.egg * ANIMAL_NC)); k = Math.floor(k + 0.3);
  if (k < 1) { a.cool = 0.6; return; }
  const c = Math.min(k * d.egg, a.res), n = Math.min(k * d.egg * ANIMAL_NC, a.rn); a.res -= c; a.rn -= n; a.cool = d.rest * w.rng.range(0.8, 1.25); if (mate !== a) mate.cool = d.rest * (d.sexes ? 0.35 : 0.8);
  a.brood = { c, n, k, t: a.sp === 'woodlouse' ? d.incub : 0.25, genes: inherit(w, a.genes, mate.genes) }; // woodlice carry their eggs in a pouch until they hatch
}

// ------------------------------------------------------------------ feeding strategies
type Feeder = (w: World, a: Agent, hun: number) => boolean;
const atCell = (w: World, a: Agent, score: (c: number) => number, act: Act = 'forage') => {
  let best = 0.02, bx = 0, bz = 0; for (let i = 0; i < 10; i++) { const s = i ? ANIMALS[a.sp].sense * 1.3 : 0, p = { x: a.x + w.rng.gauss() * s, z: a.z + w.rng.gauss() * s }; confine(w.con, p, a.y, 0.3); const c = w.ter.cell(p.x, p.z), v = score(c) / (1 + 0.25 * Math.hypot(p.x - a.x, p.z - a.z)); if (v > best) { best = v; bx = p.x; bz = p.z; } }
  if (best > 0.02) { go(w, a, act, bx, bz, a.sp === 'worm' ? 40 : a.sp === 'snail' ? 60 : 12); a.food = 'cell'; return true; } return false;
};
const FEED: Partial<Record<AnimalId, Feeder>> = {
  springtail(w, a) {
    if (a.on === On.Wall) { a.ty = w.env.wallBase - 1; a.act = 'forage'; a.food = ''; a.until = w.time + 30; return true; }
    const it = pickItem(w, a, 4, (i) => (i.kind === 'corpse' ? 3 : i.kind === 'cap' ? 2 : i.kind === 'leaf' && i.c < i.c0 * 0.7 ? 0.25 : 0)); if (it && w.rng.chance(0.6)) { go(w, a, 'forage', it.x + w.rng.gauss() * 0.3, it.z + w.rng.gauss() * 0.3, 14, it.id); a.food = 'item'; return true; }
    return atCell(w, a, (c) => (w.env.mic[c] + 0.04 * w.env.detC[c]) / w.env.A * (0.4 + w.env.wet(c)) * (1 - w.ter.cover[c] * 0.3));
  },
  woodlouse(w, a, hun) {
    const it = pickItem(w, a, 8, (i) => (i.kind === 'corpse' ? 1.6 : i.kind === 'cap' ? 1.5 : 1 + i.age * 0.06) * Math.min(1, i.c / 1.5) * (0.5 + w.env.wet(w.ter.at(i.x, i.z)))); // softened leaves are preferred
    if (it) { const q = Math.min(it.len * 0.35, 0.8); go(w, a, 'forage', it.x + w.rng.gauss() * q * 0.6, it.z + w.rng.gauss() * q * 0.6, 20, it.id); a.food = 'item'; return true; }
    if (hun > 0.8) { const p = pickPlant(w, a, 5, (p) => (p.leaves.length < 8 ? 0.5 : 0.1) * PLANTS[p.sp].taste); if (p) { go(w, a, 'forage', p.x, p.z, 16, p.id); a.food = 'plant'; return true; } }
    return atCell(w, a, (c) => (w.env.detC[c] * 0.25 + w.env.moss[c] * (hun > 0.75 ? 0.3 : 0)) / w.env.A);
  },
  worm(w, a) {
    const g = w.ter.ground(a.x, a.z);
    if (w.env.sun < 0.25 && w.env.wet(w.ter.cell(a.x, a.z)) > 0.45) { const it = pickItem(w, a, 3.5, (i) => (i.kind === 'leaf' && i.c < 14 ? 1 : 0)); if (it) { go(w, a, 'forage', it.x, it.z, 24, it.id); a.ty = g; a.food = 'item'; return true; } }
    if (!atCell(w, a, (c) => (w.env.detC[c] + w.env.mic[c] * 2 + 0.03 * w.env.humC[c]) / w.env.A * smooth(0.12, 0.5, w.env.wet(c)))) return false;
    a.ty = g - w.rng.range(0.35, 2.2); a.act = 'burrow'; return true;
  },
  snail(w, a) {
    const { env, rng } = w;
    if (a.on === On.Wall) { // graze along the greenest direction
      let b = 0.012, bu = 0, by = 0; for (let i = 0; i < 12; i++) { const u = a.u + rng.gauss() * 0.05, y = clamp(a.y + rng.gauss() * 2.4, env.wallBase + 0.4, w.con.height - 1.2), v = env.algae[env.wallIndex(u, y)]; if (v > b) { b = v; bu = u; by = y; } }
      if (b > 0.012) { a.act = 'forage'; a.tx = bu; a.ty = by; a.food = 'algae'; a.until = w.time + 40; return true; }
      a.ty = env.wallBase - 1; a.act = 'forage'; a.food = ''; a.until = w.time + 60; return true;
    }
    const it = pickItem(w, a, 6, (i) => (i.kind === 'cap' ? 2 : i.kind === 'leaf' ? 0.35 : 0)), p = pickPlant(w, a, 9, (q) => PLANTS[q.sp].taste * Math.min(1, q.leaves.length / 5)); let al = 0; for (let i = 0; i < WU; i += 4) al += env.algae[i + WU * 2];
    if (al / 14 > 0.035 && rng.chance(0.6)) { a.act = 'climb'; a.tx = wallU(w.con, a.x, a.z); a.until = w.time + 90; return true; }
    if (it && (!p || rng.chance(it.kind === 'cap' ? 0.8 : 0.4))) { go(w, a, 'forage', it.x, it.z, 80, it.id); a.food = 'item'; return true; }
    if (p) { go(w, a, 'forage', p.x, p.z, 110, p.id); a.food = 'plant'; return true; }
    return atCell(w, a, (c) => (env.moss[c] * 0.4 + env.detC[c] * 0.1) / env.A);
  },
  spider(w, a) {
    if (w.env.sun < 0.2) return false; // it hunts by eye
    const m = nearest(w, a, ANIMALS.spider.sense, (b) => preyFor(w, a, b)); if (m) { a.act = 'stalk'; a.tid = m.id; a.until = w.time + 16; return true; }
    if (w.time < a.until && a.act === 'watch') return true; if (w.rng.chance(0.4)) { a.act = 'watch'; a.until = w.time + w.rng.range(2, 6); a.tx = w.rng.gauss(); } else if (a.act !== 'hunt' || w.time > a.until) wander(w, a, 'hunt'); return true;
  },
  centipede(w, a) {
    const m = nearest(w, a, ANIMALS.centipede.sense, (b) => preyFor(w, a, b)); if (m) { a.act = 'chase'; a.tid = m.id; a.until = w.time + 5; return true; }
    if (wakefulness(w, ANIMALS.centipede) < 0.4 && hunger(a) < 0.8) return false;
    if (a.act !== 'hunt' || w.time > a.until) wander(w, a, 'hunt'); return true;
  },
};
function pickPlant(w: World, a: Agent, r: number, val: (p: Plant) => number): Plant | null {
  let best: Plant | null = null, bs = 0.03; for (const p of w.plants) { const q = Math.hypot(p.x - a.x, p.z - a.z); if (q > r || !p.leaves.length) continue; const s = (val(p) * (0.7 + 0.6 * w.rng.f())) / (1 + q * 0.3); if (s > bs) { bs = s; best = p; } } return best;
}

/** Takes one mouthful. Returns false when there is nothing left worth eating. */
function bite(w: World, a: Agent, dt: number): boolean {
  const d = ANIMALS[a.sp], env = w.env, cap = gutCap(a), room = cap - a.gutC; if (room <= cap * 0.02) return false;
  const want = Math.min(room, cap * dt * (a.holding ? 0.05 : 0.085)); let got = 0;
  const take = (c: number, n: number) => { a.gutC += c; a.gutN += n; got += c; };
  if (a.food === 'item' || a.holding) {
    const it = w.itemById(a.holding || a.tid); if (!it) return false; const q = Math.min(want, it.c), n = it.n * (q / (it.c + 1e-12)); it.c -= q; it.n -= n; take(q, n); if (it.c < 1e-4) { w.removeItem(it); a.holding = 0; }
  } else if (a.food === 'plant') {
    const p = w.plants.find((q) => q.id === a.tid); if (!p) return false; const pd = PLANTS[p.sp]; let l = p.leaves.find((q) => q.i === a.ps); if (!l || l.eat > 0.9 || l.g < 0.1) l = p.leaves.find((q) => q.eat < 0.85 && q.g > 0.2 && q.sen < 0.5); if (!l) return false;
    a.ps = l.i; const whole = leafC(pd, p, l) / (1 - l.eat), q = Math.min(want, whole * (1 - l.eat)); l.eat = Math.min(1, l.eat + q / (whole + 1e-9)); take(q, q * pd.nc);
  } else if (a.food === 'algae') {
    const k = env.wallIndex(a.u, a.y), have = env.algae[k] * env.wallCellA, q = Math.min(want, have * Math.min(1, dt * 0.9)); env.algae[k] -= q / env.wallCellA; take(q, q * 0.04); if (have < 0.012 * env.wallCellA) return false;
  } else {
    const c = w.ter.cell(a.x, a.z), g = Math.min(1, dt * 0.25); let left = want;
    const sip = (C: Float64Array, N: Float64Array | null, nc: number, share: number) => { let q = Math.min(left * share, C[c] * g); if (C === env.mic) q *= (C[c] / (C[c] + 0.22 * env.A)) ** 2; if (q <= 0) return; // sparse microbes hide in pores the grazers cannot reach
      const n = N ? N[c] * q / C[c] : q * nc; C[c] -= q; if (N) N[c] -= n; take(q, n); left -= q; };
    if (a.sp === 'springtail') { sip(env.mic, null, 0.13, 1); sip(env.detC, env.detN, 0, 0.35); }
    else if (a.sp === 'worm') { sip(env.detC, env.detN, 0, 0.8); sip(env.mic, null, 0.13, 0.5); sip(env.humC, env.humN, 0, 0.6); env.aer[c] = Math.min(1, env.aer[c] + 0.03 * dt); }
    else if (a.sp === 'snail') { sip(env.moss, null, 0.04, 0.8); sip(env.detC, env.detN, 0, 1); }
    else { sip(env.detC, env.detN, 0, 1); if (hunger(a) > 0.7) sip(env.moss, null, 0.04, 0.6); }
  }
  void d; return got > want * 0.06;
}

// ------------------------------------------------------------------ movement
/** Walks toward a heading. Returns false when something is in the way. */
export function walk(w: World, a: Agent, dir: number, speed: number, dt: number): boolean {
  const d = ANIMALS[a.sp], dh = wrapAngle(dir - a.hd), sz = lengthOf(a); a.hd = wrapAngle(a.hd + clamp(dh, -d.turn * dt, d.turn * dt));
  speed *= a.genes.speed * (0.55 + 0.45 * Math.cbrt(a.body / d.mass)) * lerp(0.45, 1, smooth(d.temp[0], d.temp[1], w.env.tAir)) * Math.max(0.12, Math.cos(dh)); a.v = speed;
  const c = Math.cos(a.hd), s = Math.sin(a.hd), y1 = footing(w, a, a.x + c * 0.1, a.z + s * 0.1), slope = clamp((y1 - a.y) / 0.1, -6, 6), step = (speed * dt) / Math.sqrt(1 + slope * slope), p = { x: a.x + c * step, z: a.z + s * step };
  const hit = confine(w.con, p, a.y, d.bird ? sz * 0.52 : Math.min(0.6, sz * 0.32) + 0.05), g = w.ter.gap(p.x, p.z), own = w.ter.ownerAt(p.x, p.z);
  if (own >= 0 && a.under === 0) { const fits = g > sz * d.high + 0.05; a.under = fits && (a.act === 'hide' || a.act === 'flee' || w.rng.chance(0.55)) ? 1 : 2; }
  else if (own < 0) a.under = 0; else if (a.under === 1 && g < sz * d.high * 0.7) { a.hd += (w.rng.f() - 0.5) * 2.5; return false; }
  const cell = w.ter.at(p.x, p.z);
  if (!d.floats && w.env.surf[cell] > 0.14 && a.under !== 2 && w.env.surf[w.ter.at(a.x, a.z)] <= 0.14) { a.hd = wrapAngle(a.hd + (w.rng.chance(0.5) ? 1 : -1) * 0.9); return false; }
  a.x = p.x; a.z = p.z; const y = footing(w, a, a.x, a.z); a.y += (y - a.y) * Math.min(1, dt * 24); a.walked += speed * dt; return !hit;
}
export function walkTo(w: World, a: Agent, x: number, z: number, speed: number, dt: number, near = 0.25): boolean {
  const dx = x - a.x, dz = z - a.z, q = Math.hypot(dx, dz); if (q < near) { a.v = 0; return true; }
  const wob = Math.sin(a.walked * 3.1 / ANIMALS[a.sp].len * 0.6 + a.id) * 0.25; if (!walk(w, a, Math.atan2(dz, dx) + wob * smooth(0.5, 2.5, q), speed, dt) && w.rng.chance(dt * 3)) return true; return false;
}
/** Moves on the glass toward (u, y); steps back on to the soil at the bottom. */
function crawlWall(w: World, a: Agent, u: number, y: number, speed: number, dt: number): boolean {
  const per = perimeter(w.con), du = (((u - a.u) % 1) + 1.5) % 1 - 0.5, dx = du * per, dy = y - a.y, q = Math.hypot(dx, dy), d = ANIMALS[a.sp]; if (q < 0.2) { a.v = 0; return true; }
  const dh = wrapAngle(Math.atan2(dy, dx) - a.hd); a.hd = wrapAngle(a.hd + clamp(dh, -d.turn * dt, d.turn * dt)); speed *= a.genes.speed * (0.55 + 0.45 * scaleOf(a)) * Math.max(0.1, Math.cos(dh)); a.v = speed; a.walked += speed * dt;
  a.u = (a.u + (Math.cos(a.hd) * speed * dt) / per + 1) % 1; a.y += Math.sin(a.hd) * speed * dt; a.y = Math.min(a.y, w.con.height - 0.9); wallFrame(w.con, a.u, a.y, wf); a.x = wf.x; a.z = wf.z;
  const inx = a.x + wf.nx * 0.5, inz = a.z + wf.nz * 0.5; if (a.y < w.ter.top(inx, inz) + 0.05) { a.on = On.Ground; a.x = inx; a.z = inz; a.under = 0; a.y = footing(w, a, inx, inz); a.hd = Math.atan2(wf.nz, wf.nx); return true; } return false;
}
function toWall(w: World, a: Agent) { a.on = On.Wall; a.u = wallU(w.con, a.x, a.z); a.y = Math.max(a.y, w.ter.top(a.x, a.z)) + 0.35; wallFrame(w.con, a.u, a.y, wf); a.x = wf.x; a.z = wf.z; a.hd = Math.PI / 2; a.under = 0; }
/** Worms push through soil in three dimensions. */
function tunnel(w: World, a: Agent, x: number, y: number, z: number, speed: number, dt: number): boolean {
  const dx = x - a.x, dz = z - a.z, q = Math.hypot(dx, dz), d = ANIMALS.worm; if (q > 0.12) a.hd = wrapAngle(a.hd + clamp(wrapAngle(Math.atan2(dz, dx) - a.hd), -d.turn * dt, d.turn * dt));
  speed *= a.genes.speed * (0.45 + 0.55 * scaleOf(a)); const p = { x: a.x + Math.cos(a.hd) * speed * dt, z: a.z + Math.sin(a.hd) * speed * dt }, hit = confine(w.con, p, a.y, 0.13); a.x = p.x; a.z = p.z; a.v = speed; a.walked += speed * dt;
  const g = w.ter.ground(a.x, a.z), ty = clamp(y, 0.9, g + 0.08); a.y += clamp(ty - a.y, -speed * dt * 0.7, speed * dt * 0.7); const c = w.ter.cell(a.x, a.z); a.on = ty > g - 0.02 && a.y > g - 0.06 ? On.Ground : On.Soil; if (a.on === On.Ground) a.y = Math.max(a.y, g); w.env.aer[c] = Math.min(1, w.env.aer[c] + 0.004 * dt);
  if (hit) a.hd = wrapAngle(a.hd + 0.8 * dt * (a.id % 2 ? 1 : -1) * 3); return q < 0.35 && Math.abs(ty - a.y) < 0.25;
}

// ------------------------------------------------------------------ carrying the plan out
export function stepAgent(w: World, a: Agent, dt: number) {
  if (isBird(a.sp)) { stepBird(w, a, dt); return; }
  const d = ANIMALS[a.sp], t = w.time; a.px = a.x; a.py = a.y; a.pz = a.z; a.alarm = Math.max(0, a.alarm - dt * 0.4);
  if (a.on === On.Air) { fly(w, a, dt); physiology(w, a, dt); return; }
  if (t >= a.next) think(w, a);
  const curlTo = a.act === 'curl' ? 1 : a.act === 'dormant' ? 1 : a.sp === 'snail' && a.act === 'sleep' ? 0.85 : 0; a.curl += clamp(curlTo - a.curl, -dt * 0.8, dt * (a.sp === 'snail' ? 1.2 : 5));
  a.v *= Math.max(0, 1 - dt * 12);
  if (a.curl < 0.3 || a.sp !== 'woodlouse') doAct(w, a, d, dt);
  physiology(w, a, dt);
}
function doAct(w: World, a: Agent, d: AnimalDef, dt: number) {
  const r = w.rng, arrive = (next: Act, secs: number) => { a.act = next; a.until = w.time + secs; };
  if (a.on === On.Plant) { onPlant(w, a, d, dt); return; }
  const move = (sp: number, near = 0.25) => a.on === On.Wall ? crawlWall(w, a, a.tx, a.ty, sp, dt) : a.sp === 'worm' ? tunnel(w, a, a.tx, a.ty, a.tz, sp, dt) : walkTo(w, a, a.tx, a.tz, sp, dt, near);
  switch (a.act) {
    case 'explore': case 'hunt':
      if (a.sp === 'worm' && r.chance(dt * 0.12)) { const g = w.ter.ground(a.x, a.z), wet = w.env.wet(w.ter.cell(a.x, a.z)); a.ty = w.env.sun < 0.2 && wet > 0.55 && r.chance(0.55) ? g + 0.05 : g - r.range(0.4, Math.max(0.5, g - 1.2)); if (r.chance(0.4)) { const f = wallFrame(w.con, wallU(w.con, a.x, a.z) + r.range(-0.12, 0.12), a.y, wf); a.tx = f.x; a.tz = f.z; } }
      if (move(d.speed * (a.act === 'hunt' ? 1.15 : 0.85)) || w.time > a.until) { arrive(a.sp === 'spider' ? 'watch' : 'rest', r.range(0.6, 4)); if (a.on === On.Wall) a.ty = a.y; } break;
    case 'climb': // walk to the glass and start up it
      if (a.on === On.Wall) { wander(w, a); a.ty = clamp(a.y + r.range(1, 7), 0, w.con.height - 1.2); break; }
      { wallFrame(w.con, a.tx, a.y, wf); if (walkTo(w, a, wf.x, wf.z, d.speed, dt, 0.2) || wallDistance(w.con, a.x, a.z, a.y) < Math.min(0.6, lengthOf(a) * 0.32) + 0.12) toWall(w, a); else if (w.time > a.until) arrive('rest', 1); } break;
    case 'watch': if (r.chance(dt * 0.5)) a.tx = a.hd + r.gauss() * 1.3; if (a.on === On.Ground) a.hd = wrapAngle(a.hd + clamp(wrapAngle(a.tx - a.hd), -2.2 * dt, 2.2 * dt) * (Math.abs(a.tx) < 7 ? 1 : 0)); break;
    case 'forage': case 'burrow': {
      const plant = a.food === 'plant'; if (move(d.speed, plant ? 0.3 : a.food === 'item' ? Math.min(0.5, 0.25 + lengthOf(a) * 0.2) : 0.25)) { if (!a.food) { arrive('rest', 0.5); break; } if (plant && a.sp === 'snail' && startClimb(w, a)) break; if (a.food === 'algae' && a.on !== On.Wall) { arrive('rest', 0.5); break; } arrive('eat', 30); } else if (w.time > a.until) arrive('rest', 0.6); break;
    }
    case 'eat': {
      if (a.holding) { const it = w.itemById(a.holding); if (it) { const q = lengthOf(a) * 0.5; it.x = a.x + Math.cos(a.hd) * q; it.z = a.z + Math.sin(a.hd) * q; it.y = a.y + lengthOf(a) * 0.12; } else a.holding = 0; }
      if (!bite(w, a, dt)) { if (a.holding) { const it = w.itemById(a.holding); if (it) it.holder = 0; a.holding = 0; } arrive('rest', r.range(1, 5)); }
      else if (a.sp === 'springtail' || a.food === 'cell') { if (r.chance(dt * 0.5)) walk(w, a, a.hd + r.gauss(), d.speed * 0.4, dt); }
      else if (a.food === 'algae') { a.y = clamp(a.y + Math.sin(a.hd) * 0.02 * dt, w.env.wallBase + 0.3, w.con.height - 1); crawlWall(w, a, a.u + Math.cos(a.hd) * 0.02, a.y + Math.sin(a.hd) * 0.6, d.speed * 0.3, dt); } break;
    }
    case 'stalk': stalk(w, a, d, dt); break;
    case 'chase': {
      const m = w.agentById(a.tid); if (!m || w.time > a.until || m.on === On.Air || m.on === On.Wall) { arrive('hunt', 0); break; }
      a.tx = m.x; a.tz = m.z; const reach = lengthOf(a) * 0.35 + lengthOf(m) * 0.3; if (dist(a, m) < reach + 0.12) strike(w, a, m, 0.6); else walkTo(w, a, m.x, m.z, d.run, dt, 0.05); break;
    }
    case 'flee': if (a.sp === 'worm') { tunnel(w, a, a.tx, a.ty, a.tz, d.run, dt); break; } if (a.on === On.Wall) { crawlWall(w, a, a.u, a.y - 3, d.run * 0.6, dt); break; } if (walkTo(w, a, a.tx, a.tz, d.run, dt)) { arrive('hide', 6); seekShelter(w, a, 'hide'); } break;
    case 'hide': if (a.sp === 'worm') { a.ty = w.ter.ground(a.x, a.z) - 1.6; } if (move(d.speed)) a.v = 0; break;
    case 'seekWater': if (move(d.speed)) { if (a.sp === 'worm') a.ty = w.ter.ground(a.x, a.z) - 2; if (w.env.wet(w.ter.cell(a.x, a.z)) > 0.22) arrive('drink', 12); else arrive('rest', 2); } break;
    case 'court': {
      const m = w.agentById(a.tid); if (!m || m.on === On.Air || w.time > a.until || (m.on === On.Wall) !== (a.on === On.Wall)) { arrive('rest', 1); a.cool = Math.max(a.cool, 0.15); break; }
      if (a.on === On.Wall) { a.tx = m.u; a.ty = m.y; } else { a.tx = m.x; a.tz = m.z; a.ty = m.y; }
      const q = dist(a, m), reach = (lengthOf(a) + lengthOf(m)) * 0.42 + 0.1;
      if (a.sp === 'spider' && q < 2.4 && q > reach && w.time < a.until - 14) { a.hd += Math.sin(w.time * 5) * dt * 3; walk(w, a, Math.atan2(m.z - a.z, m.x - a.x) + 1.4 * Math.sign(Math.sin(w.time * 2.2)), d.speed * 0.5, dt); break; } // the male's zigzag dance
      if (q < reach) { if (r.chance(dt * 0.4)) { const mum = d.sexes ? (a.female ? a : m) : a; conceive(w, mum, mum === a ? m : a); if (!d.sexes) conceive(w, m, a); arrive('rest', 3); m.act = 'rest'; m.until = w.time + 3; } } else { move(d.speed); if (m.act === 'explore') { m.act = 'rest'; m.until = w.time + 4; } } break;
    }
    case 'lay': if (move(d.speed)) { if (r.chance(dt * 0.35)) { layEggs(w, a); arrive('rest', 3); } } else if (w.time > a.until - 1) layEggs(w, a); break;
    default: break;
  }
}
function stalk(w: World, a: Agent, d: AnimalDef, dt: number) {
  const m = w.agentById(a.tid); if (!m || w.time > a.until || m.on === On.Soil || m.on === On.Air || m.under === 1) { a.act = 'watch'; a.until = w.time + 2; return; }
  const q = dist(a, m), reach = 1.5 + 1.2 * a.genes.bold;
  if (q < reach && q > 0.3) { // jump: solve the ballistic arc to where the prey stands now
    if (a.on === On.Wall && m.on === On.Wall) { crawlWall(w, a, m.u, m.y, d.run * 0.8, dt); if (dist(a, m) < 0.45) strike(w, a, m, 0.7); return; }
    if (a.on === On.Ground && Math.abs(wrapAngle(Math.atan2(m.z - a.z, m.x - a.x) - a.hd)) > 0.3) { a.hd = wrapAngle(a.hd + clamp(wrapAngle(Math.atan2(m.z - a.z, m.x - a.x) - a.hd), -d.turn * dt, d.turn * dt)); return; }
    const T = 0.16 + q * 0.06; a.vx = (m.x - a.x) / T; a.vz = (m.z - a.z) / T; a.vy = (m.y - a.y) / T + 0.5 * G * T; a.on = On.Air; a.under = 0; a.act = 'pounce'; a.until = w.time + T; a.hd = Math.atan2(m.z - a.z, m.x - a.x); return;
  }
  if (q <= 0.3) { strike(w, a, m, 0.7); return; }
  const creep = d.speed * (q > 4 ? 0.9 : 0.36); if (a.on === On.Wall) crawlWall(w, a, m.on === On.Wall ? m.u : wallU(w.con, m.x, m.z), m.on === On.Wall ? m.y : w.env.wallBase - 1, creep, dt); else walkTo(w, a, m.x, m.z, creep, dt, 0.1);
}
function strike(w: World, a: Agent, m: Agent, skill: number) {
  const ratio = m.body / a.body, armour = m.sp === 'woodlouse' ? 0.25 + 0.55 * m.curl : m.sp === 'snail' ? 0.3 : 0, p = clamp(skill + 0.25 - 0.32 * ratio - armour - (m.alarm > 0.5 ? 0.18 : 0), 0.03, 0.95);
  if (!w.rng.chance(p)) { m.health -= 0.12 * w.rng.f() / Math.max(0.5, ratio); alarm(w, m, a.x, a.z, 0.5); a.act = 'rest'; a.until = w.time + w.rng.range(1.2, 3); a.on = a.on === On.Air ? On.Ground : a.on; return; }
  a.kills++; const it = w.die(m, `caught by ${an(lower(a.sp))}`); it.holder = a.id; a.holding = it.id; a.act = 'eat'; a.food = 'item'; a.tid = it.id; a.until = w.time + 200; w.log('hunt', `${ANIMALS[a.sp].name} caught ${an(lower(m.sp))}`);
}
function fly(w: World, a: Agent, dt: number) {
  a.x += a.vx * dt; a.z += a.vz * dt; a.vy -= G * dt; a.y += a.vy * dt; a.v = Math.hypot(a.vx, a.vz);
  if (confine(w.con, a, a.y, 0.12)) { a.vx *= -0.2; a.vz *= -0.2; } if (a.y > w.con.height - 0.6) { a.y = w.con.height - 0.6; a.vy = Math.min(0, a.vy); }
  const m = a.act === 'pounce' ? w.agentById(a.tid) : null, g = footing(w, { under: 0, on: On.Ground }, a.x, a.z);
  if (m && w.time >= a.until - dt * 0.6 && dist(a, m) < 0.75) { a.on = On.Ground; a.y = Math.max(a.y, g); if (m.on === On.Wall && a.y > g + 0.5) { a.y = g; } strike(w, a, m, 0.86); return; }
  if (a.y <= g && a.vy <= 0) { a.y = g; a.on = On.Ground; a.under = w.ter.ownerAt(a.x, a.z) >= 0 ? 2 : 0; a.v = 0; a.act = a.act === 'pounce' ? 'watch' : 'rest'; a.until = w.time + w.rng.range(0.5, 2.5); }
}
/** Snails climb to the very leaf they are going to eat. */
function startClimb(w: World, a: Agent): boolean {
  const p = w.plants.find((q) => q.id === a.tid); if (!p) return false; const ok = p.leaves.filter((l) => l.eat < 0.75 && l.g > 0.35 && l.sen < 0.4); if (!ok.length) return false; const l = w.rng.pick(ok), o = leafPose(p, l, w.ter, w.con, 1 - w.env.sun);
  a.path = [a.x, a.y, a.z, p.x, Math.max(w.ter.top(p.x, p.z), a.y), p.z, o.ax, o.ay + 0.05, o.az, o.mx, o.my, o.mz, o.bx, o.by, o.bz, o.bx + o.dx * o.len * 0.45, o.by + o.dy * o.len * 0.45, o.bz + o.dz * o.len * 0.45]; a.vx = 0; a.ps = l.i; a.on = On.Plant; a.act = 'climb'; a.under = 0; return true;
}
function onPlant(w: World, a: Agent, d: AnimalDef, dt: number) {
  const P = a.path; if (!P || !w.plants.some((p) => p.id === a.tid)) { a.on = On.Ground; a.path = null; a.y = footing(w, a, a.x, a.z); a.act = 'rest'; return; }
  const n = P.length / 3 - 1, back = a.act !== 'climb' && a.act !== 'eat' && a.act !== 'curl' && a.act !== 'sleep' && a.act !== 'dormant'; // vx is progress along the path, in segments
  if (a.act === 'climb' || back) {
    const i = clamp(Math.floor(back ? a.vx - 1e-6 : a.vx), 0, n - 1), x = P[i * 3 + 3] - P[i * 3], y = P[i * 3 + 4] - P[i * 3 + 1], z = P[i * 3 + 5] - P[i * 3 + 2], L = Math.hypot(x, y, z) + 0.02, s = d.speed * a.genes.speed * 0.8; a.vx = clamp(a.vx + ((back ? -1 : 1) * s * dt) / L, 0, n); const f = clamp(a.vx - i); a.x = P[i * 3] + x * f; a.y = P[i * 3 + 1] + y * f; a.z = P[i * 3 + 2] + z * f; a.v = s; a.walked += s * dt;
    if (Math.hypot(x, z) > 0.02) a.hd = wrapAngle(a.hd + clamp(wrapAngle(Math.atan2(z, x) + (back ? Math.PI : 0) - a.hd), -2 * dt, 2 * dt));
    if (!back && a.vx >= n) { a.act = 'eat'; a.food = 'plant'; a.until = w.time + 60; } if (back && a.vx <= 0) { a.on = On.Ground; a.path = null; a.y = footing(w, a, a.x, a.z); a.under = 0; }
  } else if (a.act === 'eat') { const l = w.plants.find((p) => p.id === a.tid)!.leaves.find((q) => q.i === a.ps); if (!l || l.eat > 0.9 || !bite(w, a, dt)) { a.act = 'rest'; a.until = w.time + 3; } }
}
function layEggs(w: World, a: Agent) {
  const b = a.brood; if (!b) return; const d = ANIMALS[a.sp]; a.brood = null; a.young += b.k;
  if (a.sp === 'woodlouse') { for (let i = 0; i < b.k; i++) w.hatch(a.sp, a.x + w.rng.gauss() * 0.3, a.z + w.rng.gauss() * 0.3, b.c / b.k, b.n / b.k, b.genes); w.log('birth', `${b.k} young ${lower(a.sp)}s left their mother's pouch`); return; }
  const y = a.on === On.Soil ? a.y : a.sp === 'snail' ? w.ter.ground(a.x, a.z) - 0.06 : footing(w, a, a.x, a.z);
  w.eggs.push({ id: w.nextId++, sp: a.sp, x: a.x, y, z: a.z, k: b.k, c: b.c, n: b.n, t: d.incub * w.rng.range(0.85, 1.2), total: d.incub, genes: b.genes }); w.log('egg', `${d.name} laid ${b.k} egg${b.k > 1 ? 's' : ''}`);
}

// ------------------------------------------------------------------ the body
export function physiology(w: World, a: Agent, dts: number) {
  a.phys += dts; if (a.phys < 0.5) return; const dt = a.phys / w.dayS; a.phys = 0;
  const d = ANIMALS[a.sp], env = w.env, cell = w.ter.cell(a.x, a.z), T = a.on === On.Soil ? env.tSoil : env.tAir, asleep = a.act === 'sleep' || a.act === 'dormant'; a.age += dt; a.cool -= dt;
  // digestion: fuel to reserves, nitrogen to its own store, the rest out as droppings
  if (a.gutC > 0) {
    const q = Math.min(1, dt / (d.transit * Math.pow(clamp(a.body / d.mass, 0.02, 1), 0.3))), c = a.gutC * q, n = a.gutN * q; a.gutC -= c; a.gutN -= n; const cIn = Math.min(c * d.assim, resMax(a) - a.res + 1e-9), nIn = n * 0.8; a.res += Math.max(0, cIn); a.rn += nIn; w.soil(cell, c - Math.max(0, cIn), n - nIn);
  }
  const nCap = a.body * ANIMAL_NC * 0.45; if (a.rn > nCap) { env.minN[cell] += a.rn - nCap; a.rn = nCap; }
  // breathing
  const eff = a.act === 'dormant' ? 0.12 : asleep || a.act === 'curl' ? 0.55 : 0.8 + 0.7 * Math.min(1.6, a.v / d.speed), burn = d.resp * a.body * (d.bird ? 1 + 0.035 * Math.max(0, 27 - T) : Math.pow(2.1, (T - 20) / 10)) * eff * dt; // warm-blooded animals burn more in the cold, not less
  let b = Math.min(burn, a.res); a.res -= b; env.respire(b);
  if (b < burn) { const s = Math.min(burn - b, a.body * 0.05); a.body -= s; a.rn += s * ANIMAL_NC; env.respire(s); a.health -= dt * 0.42; a.why = 'starvation'; }
  // growth
  const target = d.mass * a.genes.size ** 3; if (a.body < target && a.res > resMax(a) * 0.3) { let g = Math.min(a.body * d.grow * dt * smooth(d.temp[0], d.temp[1], T) * (a.res / resMax(a)) * 1.6 * (1 - 0.6 * a.body / target), a.res * 0.3, target - a.body); g = Math.min(g, (a.rn * 0.6) / ANIMAL_NC); a.body += g; a.res -= g; a.rn -= g * ANIMAL_NC; }
  if (a.brood) a.brood.t -= dt * Math.pow(2, (T - 20) / 10);
  // water: lost to dry air, regained from damp ground, dew and food
  const wet = env.wet(cell), air = a.on === On.Soil ? 1 : lerp(env.rh, 1, a.under === 1 ? 0.6 : 0.25 * wet), dew = a.on === On.Wall ? env.wallW[env.wallIndex(a.u, a.y)] * 90 : 0; const loss = d.dry * (1 - air) * (a.act === 'dormant' ? 0.06 : a.act === 'curl' ? 0.35 : 1) + (a.on === On.Soil ? d.dry * smooth(0.22, 0.05, wet) : 0);
  a.hyd = clamp(a.hyd + dt * ((a.act === 'drink' ? 22 : 1.1) * (d.bird ? (a.act === 'drink' ? 3 : 0) : smooth(0.12, 0.5, Math.max(wet * (a.on === On.Wall ? 0 : 1), dew))) + (a.act === 'eat' ? 1.5 : 0) - loss * 2.2)); if (a.act === 'drink' && a.hyd > 0.95) { a.act = 'rest'; a.until = w.time + 1; }
  a.tired = clamp(a.tired + dt * (asleep ? -4.2 : 1.7));
  // health
  let hurt = 0; const hit = (h: number, why: string) => { if (h > 0) { hurt += h; a.why = why; } };
  hit(a.hyd < 0.08 ? 1.1 : 0, 'drying out'); hit(T > d.temp[2] ? 3 * smooth(d.temp[2], d.temp[3] + 1, T) : 0, 'heat'); hit(T < d.temp[1] ? 1.6 * smooth(d.temp[1], d.temp[0] - 1, T) ** 2 : 0, 'cold'); hit(2.6 * smooth(11, 3, env.o2pct), 'suffocation'); hit(1.6 * smooth(40000, 110000, env.co2ppm), 'stale air');
  if (a.sp === 'worm' && a.on === On.Soil && wet > 0.995 && env.surf[cell] > 0.2) hit(0.3, 'drowning'); if (!d.floats && a.on === On.Ground && a.under !== 2 && env.surf[cell] > 0.35) hit(2.5, 'drowning');
  const old = a.age / (d.life * (0.8 + 0.4 * ((a.id * 0.6180339) % 1))); hit(old > 1 ? 0.25 + (old - 1) * 2.5 : 0, 'old age'); a.health = clamp(a.health - dt * hurt + (hurt || a.res <= 0 ? 0 : dt * 0.55 * (hunger(a) < 0.8 ? 1 : 0)), 0, old > 0.9 ? 1.6 - old * 0.65 : 1);
  if (a.health <= 0) { w.die(a, a.why || 'unknown causes'); w.log('death', `${d.name} died: ${a.why}`); }
}
