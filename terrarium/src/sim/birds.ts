/**
 * Birds. They share bodies, reserves and genes with every other animal, but move through the whole volume:
 * they fly between perches, come down to eat, drink and bathe, pair up, build, take turns on the eggs and
 * carry food to their chicks. A journey stores what it is for, and that task begins on arrival.
 */
import { Agent, On, alarm, conceive, fullness, gutCap, hidden, hunger, isAdult, lengthOf, nearest, physiology, resMax, walkTo } from './agents';
import { confine, wallDistance } from './container';
import { DISH_FULL, Decor, boxFloor } from './decor';
import { ANIMALS, ANIMAL_NC, AnimalId, an, isBird, lower } from './species';
import { clamp, smooth, wrapAngle } from './rng';
import type { Egg, World } from './world';

/** A nest under construction or in use. Its lining is real litter and moss, and rots when it falls apart. */
export interface Nest { id: number; sp: AnimalId; kind: 'box' | 'cup' | 'scrape'; x: number; y: number; z: number; hd: number; built: number; c: number; n: number; /** what it hangs from */ decor: number; idle: number }
type Task = 'rest' | 'sleep' | 'eat' | 'drink' | 'bathe' | 'peck' | 'gather' | 'build' | 'lay' | 'brood' | 'feed' | 'court' | 'scratch' | 'flee';

const at = (a: Agent, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const flier = (a: Agent) => a.sp !== 'quail', def = (a: Agent) => ANIMALS[a.sp], B = (a: Agent) => ANIMALS[a.sp].bird!;
/** Birds stand on the bottom of shallow water, not on its surface. */
const standing = (w: World, x: number, z: number) => w.ter.top(x, z) + Math.min(0.32, w.env.moss[w.ter.at(x, z)] * 0.34 / w.env.A * 0.2);
export const grown = (a: Agent) => a.body / (def(a).mass * a.genes.size ** 3);

// ------------------------------------------------------------------ travelling
/** Sets off for a place. `perch` is an index into the perch list, or -1 for the ground. */
function go(w: World, a: Agent, task: Task, x: number, y: number, z: number, perch = -1, tid = 0) {
  a.food = task; a.tx = x; a.ty = y; a.tz = z; a.tid = tid; a.ps = perch; const flat = Math.hypot(x - a.x, z - a.z), low = a.on === On.Ground && perch < 0 && Math.abs(y - a.y) < 4;
  if (low && (!flier(a) || flat < 14)) { a.act = 'forage'; a.until = w.time + 6 + flat / def(a).speed * 2.5; } else takeOff(w, a);
}
function takeOff(w: World, a: Agent) { a.act = 'fly'; if (a.on !== On.Air) { const h = Math.atan2(a.tz - a.z, a.tx - a.x), s = B(a).fly * 0.3; a.vx = Math.cos(h) * s; a.vz = Math.sin(h) * s; a.vy = s * 1.1; } a.on = On.Air; a.under = 0; a.until = w.time + 9; }
function flight(w: World, a: Agent, dt: number) {
  const n = Math.max(1, Math.ceil(dt / 0.04)), h = dt / n, V = B(a).fly * a.genes.speed * (0.6 + 0.4 * Math.min(1, grown(a)));
  for (let i = 0; i < n; i++) {
    if (a.food === 'peck') { const m = w.agentById(a.tid); if (m && !hidden(w, m)) { a.tx = m.x; a.ty = m.y + 0.3; a.tz = m.z; } }
    const dx = a.tx - a.x, dy = a.ty - a.y, dz = a.tz - a.z, flat = Math.hypot(dx, dz), q = Math.hypot(flat, dy); if (q < 1.1) { land(w, a); return; }
    const up = dy + Math.min(flat * 0.24, 13), l = Math.hypot(dx, up, dz) || 1, s = Math.min(V, 13 + q * 4.6), k = 1 - Math.exp(-h * (6 + 45 / (q + 1)));
    a.vx += ((dx / l) * s - a.vx) * k; a.vy += ((up / l) * s - a.vy) * k; a.vz += ((dz / l) * s - a.vz) * k; a.x += a.vx * h; a.y += a.vy * h; a.z += a.vz * h;
    confine(w.con, a, a.y, flat < 6 ? 1.5 : 5); a.y = clamp(a.y, w.ter.top(a.x, a.z) + (flat < 9 ? 0 : 3), w.con.height - 5); if (flat > 0.6) a.hd = wrapAngle(a.hd + clamp(wrapAngle(Math.atan2(a.vz, a.vx) - a.hd), -9 * h, 9 * h));
  }
  a.v = Math.hypot(a.vx, a.vy, a.vz); if (w.time > a.until) { a.ps = -1; a.food = 'rest'; a.y = standing(w, a.x, a.z); a.on = On.Ground; a.act = 'rest'; a.next = w.time; }
}
function land(w: World, a: Agent) {
  a.v = a.vx = a.vy = a.vz = 0; a.x = a.tx; a.y = a.ty; a.z = a.tz;
  if (a.ps >= 0) { const p = w.perches[a.ps]; a.on = On.Perch; if (p) { a.x = p.x; a.y = p.y; a.z = p.z; a.hd = across(p, a.hd); } } // birds sit across a twig, not along it
  else if (a.food === 'brood' || a.food === 'feed' || a.food === 'build' || a.food === 'lay') a.on = On.Perch; else { a.on = On.Ground; confine(w.con, a, a.y, lengthOf(a) * 0.5); a.y = standing(w, a.x, a.z); } begin(w, a);
}
const across = (p: { tx: number; tz: number }, hd: number) => { const h = Math.atan2(p.tx, -p.tz); return Math.cos(h - hd) >= 0 ? h : wrapAngle(h + Math.PI); };

/** Finds a free perch: high ones to sleep, sociable ones by day, never in another bird's lap. */
function choosePerch(w: World, a: Agent, how: 'day' | 'night' | 'near', near?: { x: number; y: number; z: number }) {
  const P = w.perches; if (!P.length) return -1; let best = -1e9, bi = -1; const pals = w.agents.filter((b) => isBird(b.sp) && b !== a && (b.on === On.Perch || (b.on === On.Air && b.ps >= 0)));
  for (let i = 0; i < 26; i++) {
    const k = w.rng.int(P.length), p = P[k]; let s = w.rng.f() * 0.5 + (p.y / w.con.height) * (how === 'night' ? 1.5 : 0.35) - at(a, p) * 0.003; if (near) s -= Math.hypot(p.x - near.x, p.y - near.y, p.z - near.z) * 0.06;
    for (const b of pals) { const q = b.on === On.Air ? Math.hypot(b.tx - p.x, b.ty - p.y, b.tz - p.z) : at(b, p); if (q < (b.sp === a.sp ? 6 : 9)) s -= 3; else if (b.sp === a.sp && q < 24) s += a.sp === 'finch' ? 0.3 : 0.12; } if (s > best) { best = s; bi = k; }
  }
  return best > -1 ? bi : -1;
}
function toPerch(w: World, a: Agent, task: Task = 'rest', how: 'day' | 'night' | 'near' = 'day', near?: { x: number; y: number; z: number }, tid = 0) { const i = choosePerch(w, a, how, near); if (i < 0) return false; const p = w.perches[i]; go(w, a, task, p.x, p.y, p.z, i, tid); return true; }

/** Something frightened it. */
export function startle(w: World, a: Agent, x: number, z: number) {
  if (a.act === 'nestling' || a.on === On.Air) return; a.alarm = 1; a.carry = 0; const r = w.rng;
  if (flier(a)) { const p = { x: a.x * 2 - x, y: w.con.height, z: a.z * 2 - z }; if (toPerch(w, a, 'rest', 'near', p)) return; }
  const h = Math.atan2(a.z - z, a.x - x) + r.gauss() * 0.4, p = { x: a.x + Math.cos(h) * 34, z: a.z + Math.sin(h) * 34 }; confine(w.con, p, a.y, 8); a.food = 'flee'; a.tx = p.x; a.tz = p.z; a.ty = standing(w, p.x, p.z); a.ps = -1; a.tid = 0;
  if (grown(a) > 0.4 && r.chance(0.6)) takeOff(w, a); else { a.on = On.Ground; a.act = 'flee'; a.until = w.time + 3; } // quail burst off the ground, or sprint
}

// ------------------------------------------------------------------ needs
function dishes(w: World) { return w.decor.filter((d) => d.kind === 'dish' && (d.food?.c ?? 0) > 5); }
function toDish(w: World, a: Agent): boolean {
  let best: Decor | null = null, bq = 1e9; for (const d of dishes(w)) { const q = Math.hypot(d.x - a.x, d.z - a.z); if (q < bq) { bq = q; best = d; } } if (!best) return false;
  let bs = -1e9, bx = 0, bz = 0; for (let i = 0; i < 9; i++) { const h = w.rng.range(0, 6.28), R = best.size + lengthOf(a) * 0.3, p = { x: best.x + Math.cos(h) * R, z: best.z + Math.sin(h) * R }; if (confine(w.con, p, best.y, lengthOf(a) * 0.55)) continue; let s = w.rng.f() * 3 - Math.hypot(p.x - a.x, p.z - a.z) * 0.1; for (const b of w.agents) if (b !== a && isBird(b.sp) && (b.on === On.Ground || b.food === 'eat')) s += Math.min(0, Math.hypot(b.x - p.x, b.z - p.z) - 6); if (s > bs) { bs = s; bx = p.x; bz = p.z; } }
  if (bs < -100) return false; go(w, a, 'eat', bx, standing(w, bx, bz), bz, -1, best.id); return true;
}
function toWater(w: World, a: Agent, task: 'drink' | 'bathe'): boolean {
  let best = -1e9, bi = -1; const { ter, env } = w; for (const i of ter.cells) { const s = env.surf[i]; if (s < 0.12) continue; const x = ter.cx(i), z = ter.cz(i); if (wallDistance(w.con, x, z, 0) < lengthOf(a) * 0.5) continue; const v = w.rng.f() * 2 - Math.abs(s - (task === 'bathe' ? 1 : 0.35)) * 2 - Math.hypot(x - a.x, z - a.z) * 0.03; if (v > best) { best = v; bi = i; } }
  if (bi < 0) return false; const x = ter.cx(bi), z = ter.cz(bi); go(w, a, task, x, standing(w, x, z), z); return true;
}
/** How much it wants insects: short of nitrogen, or simply hungry with no seed about. */
const need = (a: Agent) => { const lean = clamp(1 - a.rn / (a.body * ANIMAL_NC * 0.3)); return clamp(lean * lean * 0.8 + smooth(0.55, 0.95, hunger(a))); };
/** Insects are the only rich source of nitrogen, so birds short of it, above all those about to lay, go looking. */
function edible(w: World, a: Agent, b: Agent) { return !isBird(b.sp) && b.on !== On.Soil && b.on !== On.Air && b.body < a.body * 0.05 && (a.sp !== 'finch' || b.sp === 'springtail') && (a.sp !== 'quail' || b.y < a.y + 5) && !(b.sp === 'snail' && a.sp === 'whiteeye' && b.body > 3) && !hidden(w, b); }
function toPrey(w: World, a: Agent): boolean { const m = nearest(w, a, def(a).sense, (b) => edible(w, a, b)); if (!m) return false; go(w, a, 'peck', m.x, m.y + 0.3, m.z, -1, m.id); return true; }
function swallow(w: World, a: Agent, m: Agent) {
  const it = w.die(m, `caught by ${an(lower(a.sp))}`), room = gutCap(a) * 1.15 - a.gutC, q = clamp(room / it.c), c = it.c * q, n = it.n * q; a.gutC += c; a.gutN += n; it.c -= c; it.n -= n; if (q >= 1) w.removeItem(it); a.kills++; w.log('hunt', `${def(a).name} caught ${an(lower(m.sp))}`);
}
function peck(w: World, a: Agent) { const m = w.agentById(a.tid); if (m && at(a, m) < lengthOf(a) * 0.6 && !hidden(w, m)) { a.hd = Math.atan2(m.z - a.z, m.x - a.x); if (w.rng.chance(m.curl > 0.6 && a.sp !== 'quail' ? 0.3 : 0.72)) swallow(w, a, m); else alarm(w, m, a.x, a.z, 1); } }

// ------------------------------------------------------------------ nesting
const nestOf = (w: World, a: Agent) => (a.nest ? w.nests.find((n) => n.id === a.nest) : undefined);
const eggsIn = (w: World, n: Nest): Egg | undefined => w.eggs.find((e) => e.nest === n.id);
const chicksIn = (w: World, n: Nest) => w.agents.filter((b) => b.nest === n.id && b.act === 'nestling');
function newNest(w: World, a: Agent): Nest | null {
  const kind = B(a).nest, base = { id: 0, sp: a.sp, kind, built: 0, c: 0, n: 0, idle: 0 }; let n: Nest | null = null;
  if (kind === 'box') { const d = w.decor.find((q) => q.kind === 'nestbox' && !w.nests.some((m) => m.decor === q.id)); if (d) n = { ...base, ...boxFloor(d), decor: d.id }; }
  else if (kind === 'cup') { let s = -1e9; w.perches.forEach((p) => { const d = w.decor.find((q) => q.id === p.decor); if (d?.kind !== 'tree' || p.r > 0.6 || p.y < w.con.height * 0.4 || p.y > w.con.height - 14 || wallDistance(w.con, p.x, p.z, p.y) < 8) return; const e = { x: p.x - p.tz * 2.3, y: p.y - 2.3, z: p.z + p.tx * 2.3 }, crowd = w.perches.reduce((q, o) => q + (o !== p && Math.hypot(o.x - e.x, o.y - e.y - 1.5, o.z - e.z) < 4.5 ? 1 : 0), 0), v = w.rng.f() - p.r - crowd * 0.8; if (v > s) { s = v; n = { ...base, ...e, hd: across(p, 0), decor: p.decor }; } }); }
  else { let s = -1e9; for (let i = 0; i < 40; i++) { const c = w.rng.pick(w.ter.cells), x = w.ter.cx(c), z = w.ter.cz(c); if (wallDistance(w.con, x, z, 0) < 8 || w.env.surf[c] > 0.02 || w.ter.clay[c] || w.ter.ownerAt(x, z) >= 0) continue; const v = w.shelter[c] + w.rng.f() * 0.3; if (v > s) { s = v; n = { ...base, x, y: w.ter.ground(x, z), z, hd: w.rng.range(-3, 3), decor: 0 }; } } }
  if (n) { n.id = w.nextId++; w.nests.push(n); } return n;
}
const toNest = (w: World, a: Agent, n: Nest, task: Task) => go(w, a, task, n.x, n.y + (n.kind === 'scrape' ? 0 : 0.8), n.z);
function toMaterial(w: World, a: Agent): boolean {
  const it = w.items.filter((i) => i.kind === 'leaf' && !i.holder && i.c > 2).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[w.rng.int(3)]; if (it) { go(w, a, 'gather', it.x, standing(w, it.x, it.z), it.z, -1, it.id); return true; }
  const c = w.rng.pick(w.ter.cells); let b = c; for (let i = 0; i < 60; i++) { const q = w.rng.pick(w.ter.cells); if (w.env.moss[q] + w.env.detC[q] * 0.1 > w.env.moss[b] + w.env.detC[b] * 0.1) b = q; } const x = w.ter.cx(b), z = w.ter.cz(b); go(w, a, 'gather', x, standing(w, x, z), z); return true;
}
/** What a parent does about its nest. Returns true if it decided on something. */
function parenting(w: World, a: Agent, n: Nest, hun: number): boolean {
  const r = w.rng, dark = w.env.sun < 0.15, eggs = eggsIn(w, n), chicks = chicksIn(w, n);
  if (n.built < 1) { if (dark || hun > 0.6) return false; if (a.carry) { toNest(w, a, n, 'build'); return true; } if (r.chance(n.kind === 'scrape' && !a.female ? 0.1 : 0.55)) return toMaterial(w, a); return false; }
  if (chicks.length) {
    const small = chicks.some((c) => grown(c) < 0.25), hungry = chicks.some((c) => fullness(c) < 0.6); if (hungry && a.gutC > gutCap(a) * 0.45 && !dark) { toNest(w, a, n, 'feed'); return true; }
    if (hungry && !dark && hun < 0.95 && fullness(a) < 0.5) return (r.chance(B(a).bugs * 0.4) && toPrey(w, a)) || toDish(w, a); if (small && a.female && dark) { toNest(w, a, n, 'brood'); return true; } return false;
  }
  if (eggs) { const sitting = w.agents.some((b) => b !== a && b.nest === n.id && (b.act === 'brood' || (b.food === 'brood' && b.act === 'fly'))); if (sitting || (a.sp === 'quail' && !a.female) || hun > 0.72 || a.hyd < 0.35) return false; toNest(w, a, n, 'brood'); return true; }
  if (!a.female) return false;
  if (!a.brood && a.res > resMax(a) * 0.45 && w.crowd(a.sp) + def(a).clutch * 0.5 <= w.cap(a.sp) && r.chance(0.3)) { const dad = w.agents.find((b) => b.nest === n.id && b !== a) ?? a; conceive(w, a, dad); } if (a.brood && a.brood.t <= 0) { toNest(w, a, n, 'lay'); return true; } return false;
}

// ------------------------------------------------------------------ deciding
const BUSY = new Set(['eat', 'drink', 'bathe', 'preen', 'sing', 'gather', 'build', 'brood', 'feed', 'scratch', 'forage', 'flee', 'court', 'lay', 'watch', 'rest', 'follow']);
function think(w: World, a: Agent) {
  const r = w.rng, t = w.time, d = def(a), sun = w.env.sun, dark = sun < 0.12, hun = hunger(a); a.next = t + r.range(0.45, 1);
  if (a.act === 'nestling') { if (grown(a) > B(a).fledge * r.range(0.95, 1.1) && !dark && a.health > 0.4) { a.nest = 0; w.log('birth', `A young ${lower(a.sp)} left the nest`); if (!toPerch(w, a, 'rest', 'near', a)) { a.act = 'rest'; a.on = On.Ground; a.y = standing(w, a.x, a.z); } } return; }
  if (a.on === On.Perch && a.ps >= 0) { const p = w.perches[a.ps]; if (!p || at(a, p) > 1.5) { a.ps = -1; if (!toPerch(w, a)) { go(w, a, 'rest', a.x, standing(w, a.x, a.z), a.z); } return; } }
  const night = a.act === 'sleep'; if (night) { if (dark || (a.tired > 0.3 && sun < 0.4)) return; a.act = 'preen'; a.until = t + r.range(2, 6); return; }
  if (BUSY.has(a.act) && t < a.until) return; if (a.act === 'brood' && a.until < t && w.env.sun < 0.15 && hun < 0.8) { a.until = t + 8; return; }
  // a chick on the ground stays with its mother
  const mum = a.mum ? w.agentById(a.mum) : undefined; if (mum && grown(a) < 0.45) { const q = at(a, mum); if (q > 16 || (dark && q > 5)) { a.act = 'follow'; a.tid = mum.id; a.until = t + 5; return; } }
  const nest = nestOf(w, a); if (a.nest && !nest) a.nest = 0;
  if (a.hyd < 0.3 && toWater(w, a, 'drink')) return;
  if (hun > 0.8 && toDish(w, a)) return;
  if (nest) { nest.idle = 0; if (parenting(w, a, nest, hun)) return; }
  if (dark) { if (flier(a)) { if (a.on === On.Perch && a.ps >= 0) { a.act = 'sleep'; a.until = t + 30; } else if (!toPerch(w, a, 'sleep', 'night')) { a.act = 'sleep'; a.until = t + 30; } } else { a.act = 'sleep'; a.until = t + 30; } return; }
  if (a.hyd < 0.6 && r.chance(0.5) && toWater(w, a, 'drink')) return;
  if (a.brood && a.brood.t <= 0 && !nest) { const n = newNest(w, a); if (n) { n.built = 1; a.nest = n.id; toNest(w, a, n, 'lay'); } else w.soilBrood(a); return; }
  if (fullness(a) < 0.9 && r.chance(B(a).bugs * (0.02 + 0.34 * need(a))) && toPrey(w, a)) return;
  if (hun > 0.34 && r.chance(0.25 + hun) && toDish(w, a)) return;
  // pairing
  if (isAdult(a) && !nest && a.cool <= 0 && !a.brood && a.res > resMax(a) * 0.45 && a.health > 0.7 && w.crowd(a.sp) < w.cap(a.sp) && !a.female) {
    const m = nearest(w, a, 200, (b) => b.sp === a.sp && b.female && isAdult(b) && !b.nest && !b.brood && b.cool <= 0 && b.act !== 'sleep' && b.on !== On.Air && b.res > resMax(b) * 0.35); if (m) { if (flier(a) && m.on === On.Perch ? toPerch(w, a, 'court', 'near', m, m.id) : (go(w, a, 'court', m.x + r.range(-1, 1) * 8, standing(w, m.x, m.z), m.z + r.range(-1, 1) * 8, -1, m.id), true)) return; }
  }
  // time to spare
  const u = r.f(); if (a.on === On.Perch) { if (u < 0.3) { a.act = 'preen'; a.until = t + r.range(2.5, 7); } else if (u < 0.5 && !a.female) { a.act = 'sing'; a.until = t + r.range(2, 5); } else if (u < 0.62 && sun > 0.6 && toWater(w, a, 'bathe')) return; else if (u < 0.82) { a.act = 'watch'; a.until = t + r.range(1, 5); } else toPerch(w, a); return; }
  if (flier(a)) { if (u < 0.75 && toPerch(w, a)) return; a.act = 'watch'; a.until = t + r.range(1, 2.5); return; }
  if (u < 0.42) { const h = a.hd + r.gauss(), p = { x: a.x + Math.cos(h) * r.range(8, 26), z: a.z + Math.sin(h) * r.range(8, 26) }; confine(w.con, p, a.y, 8); go(w, a, 'scratch', p.x, standing(w, p.x, p.z), p.z); } else if (u < 0.72) { a.act = 'scratch'; a.until = t + r.range(2, 5); } else if (u < 0.85) { a.act = 'preen'; a.until = t + r.range(2, 6); } else { a.act = 'watch'; a.until = t + r.range(1, 4); }
}
/** The journey is over: start whatever it was for. */
function begin(w: World, a: Agent) {
  const r = w.rng, t = w.time, set = (act: Agent['act'], s: number) => { a.act = act; a.until = t + s; }, n = nestOf(w, a);
  switch (a.food as Task) {
    case 'sleep': set('sleep', 30); break; case 'eat': set('eat', r.range(7, 14)); break; case 'drink': set('drink', 12); break; case 'bathe': set('bathe', r.range(4, 8)); break; case 'scratch': set('scratch', r.range(2, 5)); break;
    case 'peck': peck(w, a); set('watch', r.range(0.5, 1.4)); break; case 'gather': set('gather', r.range(1, 2)); break; case 'court': set('court', r.range(4, 7)); break;
    case 'build': set('build', r.range(2, 4)); break; case 'lay': set('lay', r.range(5, 9)); break; case 'brood': set('brood', r.range(22, 45)); break; case 'feed': set('feed', 4); break; default: set('watch', r.range(0.8, 3));
  }
  if (n && a.on === On.Perch && a.ps < 0) a.hd = n.kind === 'box' && a.food !== 'feed' ? n.hd : a.food === 'feed' && n.kind === 'box' ? n.hd + Math.PI : a.hd;
}
export function stepBird(w: World, a: Agent, dt: number) {
  const d = def(a), r = w.rng, t = w.time; a.px = a.x; a.py = a.y; a.pz = a.z; a.alarm = Math.max(0, a.alarm - dt * 0.3);
  if (a.act === 'fly') { flight(w, a, dt); physiology(w, a, dt); return; }
  if (a.on === On.Air) a.on = On.Ground; if (t >= a.next) think(w, a); a.v *= Math.max(0, 1 - dt * 10); const rest = () => { a.act = 'watch'; a.until = t + r.range(0.4, 1.6); a.next = t; };
  const walk = (x: number, z: number, s: number, near: number) => { const ok = walkTo(w, a, x, z, s, dt, near); a.y += (standing(w, a.x, a.z) - a.y) * Math.min(1, dt * 14); return ok; };
  switch (a.act) {
    case 'forage': { if (a.food === 'peck') { const m = w.agentById(a.tid); if (!m || hidden(w, m)) { rest(); break; } a.tx = m.x; a.tz = m.z; } if (walk(a.tx, a.tz, d.speed * (a.food === 'peck' ? 1.7 : 1), a.food === 'peck' ? lengthOf(a) * 0.42 : 0.8)) begin(w, a); else if (t > a.until) rest(); break; }
    case 'flee': if (walk(a.tx, a.tz, d.run, 1) || t > a.until) { a.act = 'watch'; a.until = t + r.range(2, 5); } break;
    case 'follow': { const m = w.agentById(a.tid); if (!m || t > a.until || walk(m.x, m.z, d.run * 0.7, lengthOf(m) * 0.55)) { a.act = w.env.sun < 0.12 ? 'sleep' : 'watch'; a.until = t + r.range(0.6, 2); } break; }
    case 'eat': {
      const f = w.decor.find((q) => q.id === a.tid), have = f?.food; if (!f || !have || have.c < 1) { rest(); break; } a.hd = wrapAngle(a.hd + clamp(wrapAngle(Math.atan2(f.z - a.z, f.x - a.x) - a.hd), -5 * dt, 5 * dt));
      const cap = gutCap(a), q = Math.min(cap * 0.09 * dt, cap - a.gutC, have.c), n = have.n * (q / have.c); if (q <= cap * 1e-4) { rest(); break; } have.c -= q; have.n -= n; a.gutC += q; a.gutN += n; break;
    }
    case 'drink': if (a.hyd > 0.97) rest(); break;
    case 'bathe': { const c = w.ter.cell(a.x, a.z), q = Math.min(w.env.surf[c], 0.02 * dt), o = w.ter.cell(a.x + r.gauss() * 4, a.z + r.gauss() * 4); w.env.surf[c] -= q; w.env.top[o] += q; break; } // splashes soak the ground round about
    case 'scratch': {
      if (r.chance(dt * 0.6)) walk(a.x + Math.cos(a.hd + r.gauss()) * 4, a.z + Math.sin(a.hd + r.gauss()) * 4, d.speed * 0.5, 0.5); const c = w.ter.cell(a.x, a.z); w.env.aer[c] = Math.min(1, w.env.aer[c] + 0.02 * dt);
      if (r.chance(dt * 0.4)) { for (const it of w.items) if (it.kind === 'leaf' && !it.holder && Math.hypot(it.x - a.x, it.z - a.z) < 6) { const p = { x: it.x - Math.cos(a.hd) * r.range(1, 4), z: it.z - Math.sin(a.hd) * r.range(1, 4) + r.gauss() }; confine(w.con, p, it.y, 2); it.x = p.x; it.z = p.z; it.y = w.ter.top(p.x, p.z); }
        // feet turn up what eyes cannot find
        const m = fullness(a) < 0.95 && r.chance(0.04 + 0.3 * need(a)) ? nearest(w, a, 7 * Math.max(0.5, grown(a)), (b) => !isBird(b.sp) && b.body < a.body * 0.08 && b.under !== 1 && b.on !== On.Air && b.y > w.ter.ground(b.x, b.z) - 1.2) : null; if (m) { a.hd = Math.atan2(m.z - a.z, m.x - a.x); swallow(w, a, m); } } break;
    }
    case 'gather': if (t > a.until - 0.1) { const n = nestOf(w, a); if (n) { const it = w.itemById(a.tid), take = 5 + r.f() * 5; if (it) { const q = Math.min(take, it.c), m = it.n * q / it.c; it.c -= q; it.n -= m; n.c += q; n.n += m; if (it.c < 0.3) w.removeItem(it); } else { const c = w.ter.cell(a.x, a.z), q = Math.min(take, w.env.moss[c] * 0.5); w.env.moss[c] -= q; n.c += q; n.n += q * 0.04; } a.carry = 1; } rest(); } break;
    case 'build': if (t > a.until - 0.1) { const n = nestOf(w, a); if (n) { n.built = Math.min(1, n.built + (n.kind === 'scrape' ? 0.34 : 0.13)); if (n.built >= 1) w.log('egg', `The ${lower(a.sp)}s finished their nest`); } a.carry = 0; leave(w, a); } break;
    case 'lay': if (t > a.until - 0.1) { const n = nestOf(w, a), b = a.brood; if (n && b) { a.brood = null; a.young += b.k; w.eggs.push({ id: w.nextId++, sp: a.sp, x: n.x, y: n.y + 0.35, z: n.z, k: b.k, c: b.c, n: b.n, t: d.incub * r.range(0.95, 1.08), total: d.incub, genes: b.genes, nest: n.id, sit: t, cold: 0, mum: a.id }); w.log('egg', `${d.name} laid ${b.k} egg${b.k > 1 ? 's' : ''}`); a.act = 'brood'; a.until = t + 30; } else leave(w, a); } break;
    case 'brood': { const n = nestOf(w, a), e = n && eggsIn(w, n); if (e) e.sit = t; else if (!n || !chicksIn(w, n).length) leave(w, a); else if (t > a.until) leave(w, a); if (e && t > a.until && w.env.sun > 0.15) leave(w, a); break; }
    case 'feed': { const n = nestOf(w, a), c = n && chicksIn(w, n).sort((p, q) => fullness(p) - fullness(q))[0]; if (!c || t > a.until || a.gutC < gutCap(a) * 0.08) { leave(w, a); break; } const q = Math.min(a.gutC, gutCap(a) * 0.3 * dt, gutCap(c) - c.gutC), k = q > 0 ? (a.gutN * q) / a.gutC : 0; a.gutC -= q; a.gutN -= k; c.gutC += q; c.gutN += k; c.hyd = Math.min(1, c.hyd + dt * 0.12); a.hyd = Math.max(0, a.hyd - dt * 0.004); break; }
    case 'court': if (t > a.until - 0.1) { const m = w.agentById(a.tid); if (m && !m.nest && !m.brood && at(a, m) < 26 && r.chance(0.7)) { const n = newNest(w, a); if (n) { a.nest = m.nest = n.id; w.log('egg', `A pair of ${lower(a.sp)}s chose a nest site`); } else a.cool = m.cool = 1.5; } else a.cool = 0.15; rest(); } break;
    default: break;
  }
  physiology(w, a, dt);
}
function leave(w: World, a: Agent) { if (a.on === On.Perch && a.ps < 0) { const n = nestOf(w, a); if (toPerch(w, a, 'rest', 'near', n)) return; const p = { x: a.x + w.rng.gauss() * 12, z: a.z + w.rng.gauss() * 12 }; confine(w.con, p, a.y, 8); if (a.sp === 'quail') { a.on = On.Ground; a.y = standing(w, a.x, a.z); a.act = 'watch'; a.until = w.time + 1; } else go(w, a, 'rest', p.x, standing(w, p.x, p.z), p.z); } else { a.act = 'watch'; a.until = w.time + 1; } }

/** Eggs only develop while somebody sits on them; a clutch left cold for too long dies. */
export function brood(w: World, e: Egg, d: number): boolean { if (w.time - (e.sit ?? -99) < 3) { e.t -= d; e.cold = Math.max(0, (e.cold ?? 0) - d * 2); } else { e.t -= d * 0.12; e.cold = (e.cold ?? 0) + d * smooth(30, 18, w.env.tAir); } return (e.cold ?? 0) < 0.6; }
/** Settles a hatchling: naked and helpless in the nest, or on its feet within the hour. */
export function settle(w: World, a: Agent, e: Egg) { const n = w.nests.find((q) => q.id === e.nest); a.mum = e.mum; if (a.sp === 'quail' || !n) { a.on = On.Ground; a.y = a.py = standing(w, a.x, a.z); a.act = 'follow'; a.tid = e.mum ?? 0; a.until = w.time + 4; return; } a.nest = n.id; a.on = On.Perch; a.ps = -1; a.act = 'nestling'; a.x = a.px = n.x + w.rng.gauss() * 0.9; a.z = a.pz = n.z + w.rng.gauss() * 0.9; a.y = a.py = n.y + 0.5; a.hd = n.hd + w.rng.gauss() * 0.5; }
/** Old nests come apart; a nest whose support has gone falls at once. */
export function tendNests(w: World, d: number) {
  for (const n of [...w.nests]) { const used = w.agents.some((a) => a.nest === n.id) || w.eggs.some((e) => e.nest === n.id); n.idle = used ? 0 : n.idle + d; if (n.kind === 'scrape') n.y = w.ter.ground(n.x, n.z);
    const parents = w.agents.filter((a) => a.nest === n.id && a.act !== 'nestling'); if (parents.length && n.built >= 1 && !eggsIn(w, n) && !chicksIn(w, n).length) { n.wait = (n.wait ?? 0) + d; if (n.wait > 5) for (const a of parents) if (!a.brood) { a.nest = 0; a.cool = def(a).rest * 0.4; } } else n.wait = 0; if (n.idle > 1.2) dropNest(w, n); }
}
export interface Nest { wait?: number }
export function dropNest(w: World, n: Nest) {
  w.nests.splice(w.nests.indexOf(n), 1); w.toSoil(n.x, n.z, n.c, n.n); for (let i = w.eggs.length - 1; i >= 0; i--) if (w.eggs[i].nest === n.id) { w.toSoil(n.x, n.z, w.eggs[i].c, w.eggs[i].n); w.eggs.splice(i, 1); }
  for (const a of w.agents) if (a.nest === n.id) { a.nest = 0; if (a.on === On.Perch && a.ps < 0) { a.on = On.Ground; a.act = 'rest'; a.y = standing(w, a.x, a.z); } }
}
export { DISH_FULL };
