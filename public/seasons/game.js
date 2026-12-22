import { TYPES, STAGES, simulate, sample, shape, feel, stageAt, clamp, lerp, smooth } from './storms.js';
import { MATS, PLANS, newBuilding, newSite, needs, stress, cover, integrity, worst, repairCost, holds, newMine, creep, block, at, DOOR, HARD, MW, MD, MH, OPEN, DIRT, STONE, COAL, IRON, ROCK } from './structure.js';
import { NODES, EDGES, LOADS, FUEL, TANK, newPower, bareLine, solve, stepPower, snap, spansNear, poleHolds } from './power.js';
import { Sky, light } from './sky.js';
import { THREE, World, MineView, TS, HOUSE, SHED, FENCE, MINE, PLOTS, BOUNDS, GENSET, MILL, PowerView, height, hash, palette, posePlayer, wind as sway } from './world.js';
import * as snd from './audio.js';

const $ = id => document.getElementById(id);
const { sfx } = snd, PI = Math.PI;
const DAY = 80, SEASON = DAY * 3, YEAR = SEASON * 4;
const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
const FOOD = { cooked: ['Cooked meat', 32], corn: ['Corn', 18], turnip: ['Turnip', 14], raw: ['Raw meat', 12], berry: ['Berries', 6] };
const NAMES = { wood: 'Wood', stone: 'Stone', coal: 'Coal', iron: 'Iron', hide: 'Hide', arrows: 'Arrows', berry: 'Berries', turnip: 'Turnip', corn: 'Corn', raw: 'Raw meat', cooked: 'Cooked' };
const CROPS = { turnip: { days: 1.25, min: 1, name: 'turnip', give: 3 }, corn: { days: 1.9, min: 11, name: 'corn', give: 4 } };

let S = null, mode = 'title', sim = null, simKey = '', forecast = null, last = 0, T = 0, hudT = 0, rot = false;
const held = {}, joy = { x: 0, y: 0 }, WNW = 1.2, cam = { yaw: WNW, pitch: .07, dist: 7.5, in: 0, aim: 0, shake: 0, turn: null };
let actT = 0, actKey = '', draw = 0, aim = .12, drawing = null, flash = 0, flashAt = [0, 6, 0], arrows = [], strike = null, thunder = [], lab = { type: 'supercell', t: 42, play: true, yaw: .25, pitch: .1, dist: 42 };
const wx = { rain: 0, hail: 0, wind: 2, torn: 0, cool: 0, over: 0, overL: 0, overR: 0, bolt: 0, driz: 0 };
let labSim = simulate('supercell', { seed: 3 }), labFor = 'supercell';
const rnd = Math.random, pick = a => a[rnd() * a.length | 0], dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
/** Storms are drawn further out than they are felt, so the whole cloud can be seen coming. */
const skyX = x => x * (1 + .5 * (1 - Math.exp(-Math.abs(x) / 14))), SKYZ = -1.2;

// ---------- Renderer ----------
let R = null;
try { R = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' }); } catch { $('nogl').hidden = false; }
if (R) { R.autoClear = false; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; }
const sky = R && new Sky(R), world = new World(), under = new MineView(), eye = new THREE.PerspectiveCamera(50, 2, .1, 1400), v3 = new THREE.Vector3(), eul = new THREE.Euler();

// ---------- State ----------
function homestead() {
  const trees = [], bad = (x, z) => Math.hypot(x, z) < 11 || (x > 9 && x < 40 && z > -5 && z < 17) || (x > 44 && z < 6 && z > -34) || NODES.some(n => Math.hypot(n.x - x, n.z - z) < 2.4) || Math.hypot(MILL.x - x, MILL.z - z) < 5 || trees.some(t => Math.hypot(t.x - x, t.z - z) < 3);
  for (let i = 0; trees.length < 104 && i < 900; i++) { const w = hash(i + .5) < .82, x = w ? -13 - hash(i) * 52 : -10 + hash(i) * 74, z = w ? -54 + hash(i + 77) * 104 : hash(i + 77) < .5 ? -56 + hash(i + 7) * 30 : 24 + hash(i + 7) * 32; if (!bad(x, z)) trees.push({ x, z, s: .85 + hash(i + 5) * .5, pine: hash(i + 2) > .5, st: 0, hp: 3, t: 0 }); }
  return {
    v: 2, id0: rnd() * 1e6 | 0, time: 0, hp: 100, food: 78, warm: 90, wet: 0, x: 1.5, z: 7, yaw: WNW, scene: 'land', mx: 1.7, my: 0, mz: DOOR.d + .5, power: newPower(), cellar: false,
    inv: { wood: 6, stone: 2, coal: 0, iron: 0, hide: 0, arrows: 12, berry: 4, turnip: 0, corn: 0, raw: 0, cooked: 1 }, up: { axe: true, hunt: true, spick: true, hearth: true }, seed: 'turnip',
    fire: 60, house: newBuilding('house'), shed: newBuilding('shed'), fence: newBuilding('fence'),
    plots: PLOTS.map(([x, z]) => ({ k: null, g: 0, hp: 1, wet: .5, cov: false, x, z })), trees,
    bushes: [[-12, 8], [-18, -9], [-31, 6], [-44, -18], [-9, -16], [8, 22], [27, 26], [42, 21], [-24, 26], [12, -20]].map(([x, z]) => ({ x, z, n: 3, t: 0 })), animals: [], mine: newMine(rnd), storm: null, sched: 0, nextAt: PLAN1[0][0],
    rocks: Array.from({ length: 20 }, (_, i) => { const a = i * 2.4, r = 9 + hash(i + 31) * 24; return { x: Math.cos(a) * r * .8 - 5, z: Math.sin(a) * r * .8 + 6, n: 1 }; }).filter(r => !(r.x > 21 && r.z > 2 && r.z < 16) && !(Math.abs(r.x) < 5.5 && Math.abs(r.z) < 4.5)),
    snow: 0, soak: .3, id: 1, won: false, seen: {}, stats: { storms: 0, hunted: 0, grown: 0, mined: 0 },
  };
}
/** A new game starts with nothing: open land, empty hands and the county line at the gate. */
function fresh() {
  const s = homestead(); for (const k in s.inv) s.inv[k] = 0;
  return Object.assign(s, { bare: true, up: {}, fire: 0, power: bareLine(), house: newSite('house'), shed: newSite('shed'), fence: newSite('fence'), plots: s.plots.map(p => ({ ...p, raw: true })) });
}
const TOOLS = ['axe', 'hunt', 'spick', 'hearth'];
/** Bring a save from the flat version into the 3D world: everything but positions carries over. */
function upgrade(o) {
  if (o && !o.bare) { o.up ||= {}; for (const k of TOOLS) o.up[k] = true; o.rocks ||= []; }
  if (o?.v === 2) { o.power ||= newPower(); if (o.mine?.t?.length !== MW * MD * MH) { o.mine = newMine(rnd); o.scene = 'land'; } return o; } if (o?.v !== 1) return null; const s = homestead(); s.rocks = [];
  for (const k of ['time', 'hp', 'food', 'warm', 'inv', 'up', 'seed', 'fire', 'shed', 'fence', 'storm', 'sched', 'nextAt', 'snow', 'soak', 'won', 'seen', 'stats', 'day']) if (o[k] !== undefined) s[k] = o[k];
  Object.assign(s.house.parts, o.house.parts); s.plots.forEach((p, i) => { const { k, g, hp, wet, cov } = o.plots[i]; Object.assign(p, { k, g, hp, wet, cov }); }); delete s.seen.a; delete s.seen.b; return s;
}
// Storms peak in the afternoon, when the day's heat has built them and there is light to see them.
const PLAN1 = [[73, 'pulse'], [198, 'squall'], [361, 'supercell'], [592, 'strong'], [838, 'squall']];
const PEAK = { pulse: 32, squall: 67, strong: 73, supercell: 64, upscale: 85 }, afternoon = type => { const h = (hour() + PEAK[type] / DAY * 24) % 24; return h > 11.5 && h < 16.5; };
const POOL = [['pulse', 'squall', 'squall', 'supercell'], ['pulse', 'pulse', 'strong', 'supercell'], ['squall', 'strong', 'upscale'], ['squall', 'squall', 'strong']];
const yearF = () => (S.time / YEAR) % 1, seasonI = () => Math.floor(yearF() * 4), hour = () => (S.time / DAY * 24 + 7) % 24;
const mean = y => { const k = [12, 24, 10, -6], f = (y * 4 - .15 + 4) % 4, i = Math.floor(f); return lerp(k[i], k[(i + 1) % 4], smooth(.5, 1.05, f - i)); };
const temp = () => mean(yearF()) + 5 * Math.sin((hour() - 9) / 24 * 2 * Math.PI) - wx.cool;
const hasHouse = () => Object.values(S.house.parts).some(p => p.hp > 0), hasRoof = () => S.house.parts.roofL.hp > 0 || S.house.parts.roofR.hp > 0;
const HB = { x: HOUSE.x, z: HOUSE.z }, near = (o, r) => Math.hypot(o.x - S.x, o.z - S.z) < r;
const inHouse = () => S.scene === 'land' && Math.abs(S.x) < HOUSE.w / 2 && Math.abs(S.z) < HOUSE.d / 2, inShed = () => S.scene === 'land' && Math.abs(S.x - SHED.x) < SHED.w / 2 && Math.abs(S.z - SHED.z) < SHED.d / 2;
const shedAt = () => S.scene === 'land' && Math.abs(S.x - SHED.x) < 2.6 && Math.abs(S.z - SHED.z) < 3.1;

function ensureSim() {
  if (!S?.storm) { sim = null; simKey = ''; return; }
  const k = JSON.stringify([S.storm.type, S.storm.seed]);
  if (k !== simKey) {
    simKey = k; sim = simulate(S.storm.type, S.storm);
    forecast = { wind: 0, hail: 0, torn: 0 };
    for (let t = 0; t < sim.len; t += .5) { const s = sample(sim, t), f = feel(s, -s.x); forecast.wind = Math.max(forecast.wind, Math.abs(f.wind)); forecast.hail = Math.max(forecast.hail, f.hail); forecast.torn = Math.max(forecast.torn, s.funnel); }
  }
}
function birth(type, first) {
  const cold = 1 - smooth(1, 9, mean(yearF()));
  S.storm = { type, seed: 1 + (rnd() * 999 | 0), cold, miss: (rnd() - .5) * (first ? 1 : 5), t: 0 };
  ensureSim();
}

// ---------- Feedback ----------
const said = {};
function say(msg, bad, key = msg, every = 12) {
  if (said[key] > T) return; said[key] = T + every;
  const p = document.createElement('p'); p.textContent = msg; if (bad) p.className = 'bad';
  $('toast').append(p); while ($('toast').children.length > 2) $('toast').firstChild.remove(); setTimeout(() => p.remove(), 3600);
}
const once = (k, m) => { if (S.seen[k]) return; S.seen[k] = 1; say(m, false, k); };
let cause = '';
function hurt(n, why) { S.hp -= n; if (n > .012) cause = why; if (n > 3) { S.hurtT = .5; sfx.hurt(); cam.shake = Math.max(cam.shake, .35); } }
function give(k, n) { S.inv[k] += n; const p = document.createElement('p'); p.textContent = `+${n} ${NAMES[k].toLowerCase()}`; $('gain').append(p); setTimeout(() => p.remove(), 1300); }
const can = c => Object.entries(c).every(([k, n]) => S.inv[k] >= n), pay = c => { for (const k in c) S.inv[k] -= c[k]; };
const cost = c => Object.entries(c).map(([k, n]) => `${n} ${NAMES[k].toLowerCase()}`).join(', ');
function chips(x, y, z, c, n = 6) { if (S.scene === 'land') for (let i = 0; i < n; i++) world.spawn({ x, y, z, vx: (rnd() - .5) * 4, vy: 1 + rnd() * 3, vz: (rnd() - .5) * 4, c, l: .9, s: [.1, .05, .16] }); }

// ---------- What the action button does here ----------
function context() {
  const i = S.inv;
  if (S.cellar) return { id: 'up', t: 'Leave cellar', d: 0, f: () => { S.cellar = false; } };
  if (S.scene === 'mine') {
    if (S.mx < 1.95 && S.my < .1 && Math.sin(cam.yaw) > .5) return { id: 'out', t: 'Walk out', d: 0, f: () => { S.scene = 'land'; S.x = MINE.x - 3; S.z = MINE.z; S.yaw = cam.yaw = PI / 2; cam.pitch = .07; } };
    const up = cam.pitch > .35 && ledge(); if (up) return { id: 'climb', t: 'Climb up', d: .3, f: () => { const [c, d, q] = up; S.mine.t[q] = OPEN; S.go = { x: c + .5, z: d + .5, r: Math.round(S.my) - 1 }; } };
    const g = target; if (!g) return null; if (g.t === ROCK) return { id: 'rock', t: 'Bed-rock', no: 'Too hard to dig', d: 1 };
    const bare = !S.up.pick && !S.up.spick;
    return { id: 'dig' + g.i, t: ['', 'Dig soil', 'Dig stone', 'Dig coal', 'Dig iron'][g.t], no: bare && g.t > DIRT && 'Rock needs a pick. Tap Build to make one', d: HARD[g.t] * (S.up.pick ? .55 : bare ? 2.5 : 1) * (net.on.mine > .5 ? .7 : 1), tool: 'pick', f: () => {
      const m = S.mine; m.t[g.i] = OPEN; m.str[g.i] = 0; S.stats.mined++; under.spark((g.c + .5) * TS, -(g.r + .5) * TS, (g.d + .5) * TS, ['', '#8a6244', '#a19d98', '#2a2a30', '#d9763a'][g.t], 14);
      if (g.t === STONE) give('stone', 1); if (g.t === COAL) give('coal', 1); if (g.t === IRON) { give('iron', 1); once('iron', 'Iron! It runs in steep veins, richer with depth.'); } } };
  }
  if (Math.abs(S.z - MINE.z) < 2.2 && S.x > MINE.x - 2.4) return { id: 'mine', t: 'Enter mine', d: 0, f: () => { S.scene = 'mine'; S.mx = 2.2; S.my = 0; S.mz = DOOR.d + .5; S.go = null; cam.yaw = -PI / 2; cam.pitch = -.05; cam.turn = null; once('mine', 'Look at rock and hold the button to dig. Dig down for iron; look up to climb. Wide rooms need props.'); } };
  const line = lineJob(); if (line) return line;
  if (Math.hypot(S.x - GENSET.x, S.z - GENSET.z) < 2.6) return S.power.gen.none ? { id: 'genb', t: 'Build gen-erator', d: 2.2, tool: 'axe', no: !can(GENC) && `A generator takes ${cost(GENC)}`, f: () => { pay(GENC); S.power.gen.none = false; sfx.got(); } } : { id: 'gen', t: 'Gen-erator', d: 0, f: () => openPanel('power') };
  const an = S.animals.find(a => a.dead && near(a, 2.2));
  if (an) return { id: 'an' + an.id, t: 'Butcher', d: .9, f: () => { S.animals.splice(S.animals.indexOf(an), 1); S.stats.hunted++; give('raw', an.k === 'deer' ? 3 : 1); if (an.k === 'deer') give('hide', 1); sfx.got(); } };
  if (inHouse()) return { id: 'bench', t: hasHouse() ? 'Work-bench' : 'Build home', d: 0, f: () => openPanel(hasHouse() || !S.up.hearth ? 'craft' : 'house') };
  const p = S.plots.filter(p => near(p, 2.6)).sort((a, b) => dist(a, S) - dist(b, S))[0];
  if (p) {
    const id = 'p' + p.x + p.z, coming = S.storm && sim && S.storm.t < sim.peak + 12 && S.storm.t > sim.marks[1];
    if (p.raw) return { id: id + 't', t: 'Till soil', d: 1.6, f: () => { p.raw = false; sfx.dig(); once('till', 'Wild seed is yours to sow. The Seed button swaps the crop.'); } };
    if (p.k && p.hp <= 0) return { id: id + 'x', t: 'Clear', d: .5, f: () => { p.k = null; p.cov = false; } };
    if (p.k && p.g >= 1) return { id: id + 'h', t: 'Harvest', d: .6, f: () => { const c = CROPS[p.k]; give(p.k, Math.max(1, Math.round(c.give * p.hp))); S.stats.grown++; p.k = null; p.cov = false; sfx.got(); } };
    if (!p.k) return { id: id + 'n', t: 'Plant ' + S.seed, d: .8, f: () => { Object.assign(p, { k: S.seed, g: 0, hp: 1, cov: false }); if (mean(yearF()) < CROPS[S.seed].min + 1) say(`Too cold for ${S.seed} to grow well`, true); sfx.dig(); } };
    if (p.cov && !coming) return { id: id + 'u', t: 'Uncover', d: .4, f: () => { p.cov = false; } };
    if (!p.cov && !coming && p.wet < .4) return { id: id + 'w', t: 'Water', d: .6, f: () => { p.wet = 1; sfx.dig(); } };
    if (!p.cov) return { id: id + 'c', t: 'Cover', d: .5, f: () => { p.cov = true; once('cov', 'Covered crops are safe from hail, but grow slowly.'); } };
    return null;
  }
  if (shedAt()) return { id: 'shed', t: integrity(S.shed) ? 'Inspect shed' : 'Build shed', d: 0, f: () => openPanel('shed') };
  if (Math.abs(S.x - FENCE.x) < 2 && Math.abs(S.z - FENCE.z) < 6) return { id: 'fence', t: integrity(S.fence) ? 'Inspect fence' : 'Build fence', d: 0, f: () => openPanel('fence') };
  const rk = S.rocks.find(r => r.n && near(r, 1.7));
  if (rk) return { id: 'r' + rk.x, t: 'Pick up stone', d: .35, f: () => { rk.n = 0; give('stone', 1); sfx.dig(); } };
  const b = S.bushes.find(b => b.n > 0 && near(b, 2.1));
  if (b) return { id: 'b' + b.x + b.n, t: 'Pick berries', d: .5, f: () => { b.n--; give('berry', 2); sfx.got(); } };
  const t = S.trees.filter(t => t.st !== 1 && near(t.st === 2 ? { x: t.x + 2, z: t.z } : t, t.st === 2 ? 3.2 : 2)).sort((a, c) => dist(a, S) - dist(c, S))[0];
  if (t && !S.up.axe) return { id: 's' + t.x, t: 'Break branches', d: .8, at: t, f: () => { give('wood', 1); sfx.crack(); } };
  if (t) return { id: 't' + t.x + t.hp, t: 'Chop', d: t.st === 2 ? .7 : 1.1, tool: 'axe', at: t, f: () => { give('wood', 2); chips(t.x, height(t.x, t.z) + 1, t.z, '#d2a872', 9); if (--t.hp <= 0) { t.st = 1; t.t = DAY * 4; sfx.crack(); } } };
  return null;
}

/** Repairs that can only be done standing at the line. */
function lineJob() {
  const p = S.power, i = S.inv, k = NODES.findIndex((n, j) => near(n, 2.3) && (j < 12 || p.turb > 0));
  if (Math.hypot(S.x - MILL.x, S.z - MILL.z) < 3) {
    if (!p.turb) return { id: 'mill', t: 'Build turbine', d: 2.2, tool: 'axe', no: !can(MILLC) && `A wind turbine takes ${cost(MILLC)}`, f: () => { pay(MILLC); p.turb = 1; sfx.got(); once('mill2', 'It makes most in a fresh wind and shuts itself off in a gale.'); } };
    if (p.turb < .6) return { id: 'millfix', t: 'Fix blades', d: 1.6, tool: 'axe', no: !can(BLADE) && `New blades take ${cost(BLADE)}`, f: () => { pay(BLADE); p.turb = 1; sfx.got(); } };
  }
  if (k >= 0 && p.pole[k].hp < .5) return { id: 'pole' + k, t: p.pole[k].no ? 'Set pole' : p.pole[k].hp <= 0 ? 'Raise pole' : 'Repair pole', d: 1.6, tool: 'axe', no: i.wood < 2 && 'A pole takes 2 wood', f: () => { i.wood -= 2; p.pole[k].hp = 1; p.pole[k].no = false; sfx.crack(); } };
  // The nearest broken span: reach it from a standing pole at either end or from under the gap
  const e = EDGES.findIndex(([a, b], j) => !p.wire[j].ok && (b < 12 || p.turb > 0) && (near(NODES[a], 2.6) || near(NODES[b], 2.6) || spansNear(S.x, S.z, 1.6).includes(j)));
  if (e < 0 || (p.wire[e].no && EDGES[e].some(n => p.pole[n].no))) return null; const bad = EDGES[e].find(n => p.pole[n].hp <= 0);
  return { id: 'wire' + e, t: p.wire[e].no ? 'String wire' : 'Splice wire', d: 1.4, tool: 'axe', no: bad !== undefined && `Raise the ${NODES[bad].name.toLowerCase()} first`, f: () => {
    if (p.wire[e].arc > 0) { hurt(38, 'electrocuted by a live wire'); flash = .6; say('Still live! Wait for the sparks to stop', true, 'live', 2); return; }
    p.wire[e] = { ok: true, arc: 0 }; sfx.got(); once('splice', 'Spliced. Pole lamps glow where the power reaches.'); } };
}
const MILLC = { wood: 6, stone: 4, iron: 4 }, BLADE = { wood: 3, iron: 1 }, GENC = { wood: 4, stone: 6, iron: 3 };

// ---------- Solid things ----------
function solids() {
  const o = [], P = S.house.parts, w = HOUSE.w / 2, d = HOUSE.d / 2; const add = (part, x, z, a, b) => part.hp > 0 && o.push([x, z, a, b]);
  add(P.wallL, -w, 0, .15, d); add(P.wallR, w, 0, .15, d); add(P.back, 0, -d, w, .15); add(P.front, -w / 2 - .5, d, w / 2 - .5, .15); add(P.front, w / 2 + .5, d, w / 2 - .5, .15); if (hasHouse()) o.push([2.5, -2.4, .8, .5], [-3, -1.4, .6, 1.1]);
  const Q = S.shed.parts, a = SHED.w / 2, b = SHED.d / 2; add(Q.wallL, SHED.x - a, SHED.z, .12, b); add(Q.wallR, SHED.x + a, SHED.z, .12, b); add(Q.back, SHED.x, SHED.z - b, a, .12);
  for (let i = 0; i < 4; i++) add(S.fence.parts['p' + i], FENCE.x, FENCE.z - 4.2 + i * 2.8, .15, 1.35); o.push([MINE.x + 18, MINE.z, 17.4, 26], [MINE.x + 6, MINE.z - 6, 5.6, 4.4], [MINE.x + 6, MINE.z + 6, 5.6, 4.4], ...(S.power.gen.none ? [] : [[GENSET.x, GENSET.z, 1.2, .8]])); return o;
}
function collide(p, r = .38) {
  for (const [x, z, a, b] of solids()) { const dx = p.x - x, dz = p.z - z, ox = a + r - Math.abs(dx), oz = b + r - Math.abs(dz); if (ox > 0 && oz > 0) { if (ox < oz) p.x += (Math.sign(dx) || 1) * ox; else p.z += (Math.sign(dz) || 1) * oz; } }
  for (const t of S.trees) if (t.st === 0) { const dx = p.x - t.x, dz = p.z - t.z, q = Math.hypot(dx, dz), m = r + .3; if (q < m && q > .001) { p.x += dx / q * (m - q); p.z += dz / q * (m - q); } }
  NODES.forEach((n, i) => { if (S.power.pole[i].hp <= 0 || (i === 12 && !S.power.turb)) return; const dx = p.x - n.x, dz = p.z - n.z, q = Math.hypot(dx, dz), m = r + .2; if (q < m && q > .001) { p.x += dx / q * (m - q); p.z += dz / q * (m - q); } });
  p.x = clamp(p.x, BOUNDS[0], BOUNDS[1]); p.z = clamp(p.z, BOUNDS[2], BOUNDS[3]);
}

// ---------- Simulation step ----------
let warmL = light(7);
function step(dt) {
  S.time += dt; const y = yearF(), si = seasonI();
  // Storm schedule: the first year is a planned introduction, later years are drawn at random.
  if (S.storm) {
    S.storm.t += dt; ensureSim();
    if (S.storm.t >= sim.len) { S.storm = null; ensureSim(); S.stats.storms++; S.nextAt = Math.max(S.time + 14, S.sched < PLAN1.length ? PLAN1[S.sched][0] : S.time + 18 + rnd() * 50 / (1 + S.time / YEAR * .5)); }
  } else if (S.time >= S.nextAt) { const p = PLAN1[S.sched], ty = p ? p[1] : S.nx ||= pick(POOL[si]); if (p || afternoon(ty)) { S.sched++; S.nx = null; birth(ty, !!p); } }

  // Felt weather: the storm's field at this spot plus a light background breeze and drizzle.
  const st = S.storm && sample(sim, S.storm.t), f = st ? feel(st, -st.x) : null;
  const breeze = 2.5 + 2 * Math.sin(S.time * .07) + 1.4 * Math.sin(S.time * .23 + 1), dn = Math.sin(S.time * .031 + 2) + .6 * Math.sin(S.time * .083);
  const drizzle = smooth(.85, 1.35, dn) * [.26, .05, .26, .34][si] * (st ? 1 - smooth(5, 20, S.storm.t) * smooth(sim.len, sim.len - 20, S.storm.t) : 1);
  const gustN = 1 + (.16 * Math.sin(T * 2.7) + .1 * Math.sin(T * 6.1 + 1)) * smooth(6, 20, Math.abs(f?.wind || 0));
  const k = 1 - Math.exp(-dt * 2.5), to = { rain: (f?.rain || 0) + drizzle, hail: f?.hail || 0, wind: (f?.wind || 0) * gustN + breeze, torn: f?.torn || 0, cool: f?.cool || 0, over: Math.max(f?.over || 0, drizzle * 2.4), bolt: f?.bolt || 0, driz: drizzle };
  for (const n in to) wx[n] += (to[n] - wx[n]) * k;
  const tp = temp(), snowing = smooth(2.5, -.5, tp), aw = Math.abs(wx.wind); warmL = light(hour(), 0);
  S.snow = clamp(S.snow + dt * (wx.rain * snowing * .035 - Math.max(0, tp - 1) * .0035 - wx.rain * (1 - snowing) * .01));
  S.soak = clamp(S.soak + dt * (wx.rain * (1 - snowing) * .05 - .004));

  // Lightning
  if (rnd() < wx.bolt * dt * .85) {
    flash = 1; flashAt = [skyX(st.x) + (rnd() - .4) * 8, 4 + rnd() * 5, SKYZ + (rnd() - .5) * 8]; const d = Math.abs(st.x);
    if (d < 6 && rnd() < .42 && !strike && S.time > 60) {
      const up = S.trees.filter(t => t.st === 0 && dist(t, S) < 40), r = rnd(), a = rnd() * 6.3, q = 2 + rnd() * 14, tr = r < .4 && up.length ? pick(up) : null, pn = 1 + (rnd() * 11 | 0), po = r > .84 && S.power.pole[pn].hp > 0 ? pn : 0;
      strike = { ...(tr ? { x: tr.x, z: tr.z, tr } : po ? { x: NODES[po].x, z: NODES[po].z, pole: po } : r < .52 && hasRoof() ? { x: 2.5, z: -1.6, roof: true } : { x: S.x + Math.cos(a) * q, z: S.z + Math.sin(a) * q }), t: 1.25 };
      if (S.scene === 'land' && dist(strike, S) < 5 && !inHouse()) { say('Your hair stands on end. Move!', true, 'hair', 3); sfx.warn(); }
    } else thunder.push(d);
  }
  while (thunder.length) sfx.thunder(thunder.pop());
  if (strike && (strike.t -= dt) <= 0) {
    world.strike(strike.x, strike.z); flash = 1.6; flashAt = [strike.x / 1000, 3, strike.z / 1000]; sfx.thunder(.2); cam.shake = .5;
    if (S.scene === 'land' && !S.cellar && dist(strike, S) < 2.9 && !inHouse()) hurt(42, 'struck by lightning');
    if (strike.pole) { const p = S.power; p.pole[strike.pole].hp *= .45; EDGES.forEach((e, i) => { if (e.includes(strike.pole) && rnd() < .5 && snap(p, i, net.node[strike.pole])) sfx.zap(); }); if (p.gen.on && net.node[strike.pole] > 0) { p.gen.on = false; say('Lightning hit the line. The generator tripped', true, 'trip', 4); } }
    if (strike.tr) { strike.tr.st = 2; strike.tr.hp = 2; }
    if (strike.roof) { const h = S.house.parts; h.chimney.hp = Math.max(0, h.chimney.hp - .3); h.roofR.hp = Math.max(0, h.roofR.hp - .15); }
    chips(strike.x, height(strike.x, strike.z) + .5, strike.z, '#3a3028', 16); strike = null;
  }

  // Buildings: boards fly off as pieces weaken, and whole pieces go when they fail.
  for (const [n, at] of [['house', HOUSE], ['shed', SHED], ['fence', FENCE]]) {
    for (const p of stress(S[n], wx, dt)) {
      sfx.crash(); cam.shake = Math.max(cam.shake, .45); say(`${PLANS[n].name}: the ${p.name.toLowerCase()} is gone`, true, n + p.id, 1);
      if (S.scene === 'land' && !S.cellar && ((n === 'house' && inHouse()) || (n === 'shed' && inShed())) && p.kind !== 'chimney') hurt(14, 'crushed by falling timber');
    }
    const lost = world.b[n].sync(S[n], S.snow); if (lost.length) { sfx.crack(); for (const [x, yy, z, c] of lost.slice(0, 36)) world.spawn({ x, y: yy, z, c, vx: wx.wind * (.25 + rnd() * .3), vy: 1 + rnd() * 5, vz: (rnd() - .5) * 5, s: [1.1, .1, .3], l: 3.2, w: (rnd() - .5) * 9 }); }
  }
  // Power: wind, ice, falling trees and lightning bring lines down; fuses blow a few seconds later.
  const pw = S.power;
  for (const e of stepPower(pw, wx, tp, dt)) {
    if (e.wire !== undefined) { sfx.zap(); say(`Power line down: ${NODES[EDGES[e.wire][0]].name.toLowerCase()} to ${NODES[EDGES[e.wire][1]].name.toLowerCase()}`, true, 'w' + e.wire, 2); once('live', 'Fallen wires stay live while they spark. Keep clear, then splice them.'); }
    if (e.pole !== undefined) sfx.crash(); if (e.turbine) say('The turbine lost its blades', true); if (e.fuel) say('The generator ran dry', true); if (e.county && !pw.pole[5].no) say('The county grid is down. Start your generator', true, 'cty', 5); if (e.back && !pw.pole[5].no) say('County power is back');
  }
  net = solve(pw, wx.wind);
  if (S.scene === 'land' && !S.cellar) for (const [i, w] of pw.wire.entries()) if (w.arc > 0) for (const [a, b] of [EDGES[i], [EDGES[i][1], EDGES[i][0]]]) { const A = NODES[a], B = NODES[b]; if (Math.hypot(lerp(A.x, B.x, .42) - S.x, lerp(A.z, B.z, .42) - S.z) < 2.6) { hurt(24 * dt, 'electrocuted by a live wire'); say('Live wire! Back away', true, 'shock', 2); } }
  const hc = cover(S.house), sc = cover(S.shed), lee = integrity(S.fence);

  // Fields
  for (const p of S.plots) {
    if (net.on.pump > .4 && !p.cov && p.wet < .75) p.wet += dt * .04 * net.on.pump;
    p.wet = clamp(p.wet + dt * ((p.cov ? 0 : wx.rain * (1 - snowing) * .07) - .009));
    if (!p.k || p.hp <= 0) continue;
    const c = CROPS[p.k], w = aw * (1 - lee * .4);
    p.g = Math.min(1, p.g + dt / (c.days * DAY) * smooth(c.min - 1, c.min + 6, mean(y) + 3) * (p.wet > .08 ? 1.15 : .3) * (p.cov ? .35 : 1) * (.65 + .5 * warmL.day));
    let d = tp < -1 ? (p.k === 'corn' ? .02 : .003) * (p.cov ? .4 : 1) : 0;
    if (!p.cov) d += wx.hail * .055 + Math.max(0, w - 17) * (p.k === 'corn' ? .0075 : .0016) * (.3 + p.g);
    else if (w > 33 && rnd() < dt * .12) { p.cov = false; say('The wind tore a crop cover away', true, 'cover', 4); }
    p.hp = clamp(p.hp - d * dt);
  }
  // Woods
  for (const t of S.trees) {
    if (t.st === 0 && aw > 31 && rnd() < dt * (aw - 30) * .0011) { t.st = 2; t.hp = 2; sfx.crack(); for (const e of spansNear(t.x + 3.5 * Math.sign(wx.wind), t.z, 3.4)) if (snap(pw, e, net.node[EDGES[e][0]])) { sfx.zap(); say('A falling tree took a power line down', true, 'treeline', 4); } }
    if (t.st === 1 && (t.t -= dt) < 0 && dist(t, S) > 3) { t.st = 0; t.hp = 3; }
  }
  for (const b of S.bushes) if (b.n < 3 && si < 3 && (b.t += dt) > (si === 0 ? 55 : 32)) { b.t = 0; b.n++; }
  if (si === 3) for (const b of S.bushes) if (b.n && rnd() < dt * .02) b.n--;
  // Mine: storms overhead soak and shake the rock, and the workings flood.
  const m = S.mine; m.water = clamp(m.water + dt * (wx.rain * (1 - snowing) * .035 - .008 - (net.on.mine > .4 ? .05 * net.on.mine : 0)), 0, 4);
  for (const i of creep(m, dt, wx.rain + (flash > .5 ? .6 : 0))) {
    const c = i % MW, d = (i / MW | 0) % MD, r = i / (MW * MD) | 0; if (S.scene !== 'mine') continue; cam.shake = .5; sfx.crash(); under.spark((c + .5) * TS, -(r + .2) * TS, (d + .5) * TS, '#8a6244', 20);
    if (Math.floor(S.mx) === c && Math.round(S.my) === r && Math.floor(S.mz) === d) { hurt(32, 'caught in a cave-in'); m.t[i] = OPEN; } else say('Cave-in!', true, 'cave', 3);
  }

  // Animals
  const wild = S.animals.filter(a => !a.dead), menace = st && st.rain > .3 && st.x < 1 && st.x > -11;
  if (menace && wild.length) once('flee' + S.sched, 'The animals are leaving. Something is coming.');
  if (!menace && wild.length < [4, 6, 6, 3][si] && rnd() < dt * .12) {
    const w = rnd() < .6, x = w ? -12 - rnd() * 48 : -5 + rnd() * 55, z = w ? -45 + rnd() * 90 : 20 + rnd() * 32;
    if (Math.hypot(x - S.x, z - S.z) > 24) { const deer = rnd() < .42; S.animals.push({ id: S.id++, k: deer ? 'deer' : 'rabbit', stag: rnd() < .5, x, z, yaw: rnd() * 6.3, hp: deer ? 2 : 1, v: 0, ph: 0, t: 0 }); }
  }
  for (const a of S.animals) {
    if (a.dead) continue;
    const d = dist(a, S), far = a.k === 'deer' ? 14 : 9, scared = S.scene === 'land' && !inHouse() && d < far * (S.speed > 3.4 ? 1 : .55), max = a.k === 'deer' ? 7.8 : 6;
    let want = a.yaw;
    if (menace) { want = PI / 2 * -1; a.v = max; a.gone = (a.gone || 0) + dt; }
    else if (scared || a.flee > 0) { if (scared && !(a.flee > 0)) a.flee = 1.8; a.flee -= dt; want = Math.atan2(-(a.x - S.x), -(a.z - S.z)) + Math.sin(a.id + T * .8) * .5; a.v = max; }
    else if ((a.t -= dt) < 0) { a.t = 1 + rnd() * 3.5; a.v = rnd() < .45 ? .8 + rnd() : 0; a.want = a.yaw + (rnd() - .5) * 2.4; } else want = a.want ?? a.yaw;
    a.yaw += Math.atan2(Math.sin(want - a.yaw), Math.cos(want - a.yaw)) * Math.min(1, dt * 6);
    a.x -= Math.sin(a.yaw) * a.v * dt; a.z -= Math.cos(a.yaw) * a.v * dt; a.ph += dt * a.v * (a.k === 'deer' ? 1.7 : 2.4);
    if (!menace && (a.x < BOUNDS[0] || a.x > 50 || a.z < BOUNDS[2] || a.z > BOUNDS[3])) { a.want = Math.atan2(a.x, a.z); a.yaw = a.want; a.flee = 0; a.t = 2; }
    if (!menace) collide(a, .5);
  }
  S.animals = S.animals.filter(a => a.dead ? (a.rot = (a.rot || 0) + dt) < 70 : !(a.gone > 5));
  for (const a of arrows) {
    if (a.stuck) { if (S.scene === 'land' && near(a, 1.4)) { a.dead = true; S.inv.arrows++; } continue; }
    for (let i = 0; i < 2; i++) {
      const h = dt / 2; a.vy -= 9.8 * h; a.vx += wx.wind * .16 * h; a.x += a.vx * h; a.y += a.vy * h; a.z += a.vz * h;
      for (const n of S.animals) { const big = n.k === 'deer', gy = height(n.x, n.z); if (!n.dead && !a.dead && Math.hypot(n.x - a.x, n.z - a.z) < (big ? 1.05 : .6) && a.y > gy - .2 && a.y < gy + (big ? 2.1 : .9)) { n.hp -= S.up.bow ? 2 : 1; n.flee = 3; a.dead = true; sfx.dig(); if (n.hp <= 0) { n.dead = true; n.v = 0; } } }
      if (a.y < height(a.x, a.z) + .1) { a.stuck = true; a.y = height(a.x, a.z) + .15; break; }
    }
  }
  arrows = arrows.filter(a => !a.dead && Math.abs(a.x) < 120 && Math.abs(a.z) < 120).slice(-24);

  // The player
  const kx = (held.right ? 1 : 0) - (held.left ? 1 : 0) + joy.x, ky = (held.down ? 1 : 0) - (held.up ? 1 : 0) + joy.y, busy = held.act && actT > 0; S.tool = null;
  if (S.scene === 'mine') moveMine(kx, ky, dt);
  else if (!S.cellar) {
    const l = Math.hypot(kx, ky), n = busy || drawing || l < .12 ? 0 : Math.min(1, l), sp = 6 * n * (1 - S.snow * .28) * (S.food < 1 ? .7 : 1), s = Math.sin(cam.yaw), c = Math.cos(cam.yaw);
    const dx = l ? (kx * c + ky * s) / l : 0, dz = l ? (-kx * s + ky * c) / l : 0, out = inHouse() ? 1 - hc.wind : inShed() ? 1 - sc.wind : 1, push = Math.sign(wx.wind) * Math.max(0, aw - 15) * .07 * out, q = Math.min(1, dt * 11);
    S.vx = (S.vx || 0) + (dx * sp + push - (S.vx || 0)) * q; S.vz = (S.vz || 0) + (dz * sp - (S.vz || 0)) * q; S.speed = Math.hypot(dx * sp, dz * sp); S.x += S.vx * dt; S.z += S.vz * dt; collide(S); S.walk = (S.walk || 0) + S.speed * dt * 1.75;
    let face = S.yaw; if (drawing) face = cam.yaw; else if (n > 0) face = Math.atan2(-dx, -dz); else if (busy && ctx?.at) face = Math.atan2(-(ctx.at.x - S.x), -(ctx.at.z - S.z)); S.yaw += Math.atan2(Math.sin(face - S.yaw), Math.cos(face - S.yaw)) * Math.min(1, dt * 13);
  }
  // Action button
  const c = context(); ctx = c;
  if (held.act && c && !c.no && !(c.id === doneKey)) {
    if (c.id !== actKey) { actKey = c.id; actT = 0; }
    const o = actT; actT += dt; if (c.tool) S.tool = c.tool; if (c.d && Math.floor(actT / .35) > Math.floor(o / .35)) { (c.tool === 'axe' ? sfx.chop : c.tool === 'pick' ? sfx.pick : sfx.dig)(); if (target && c.tool === 'pick') { const [x, y, z] = fwd(cam.yaw, cam.pitch); under.spark(S.mx * TS + x * 1.5, -(S.my + .32) * TS + y * 1.5, S.mz * TS + z * 1.5, '#b5a796', 3); } }
    if (actT >= c.d) { actT = 0; doneKey = c.d ? '' : c.id; c.f(); }
  } else { if (held.act && c?.no) say(c.no, true); actT = 0; actKey = ''; if (!held.act) doneKey = ''; }
  if (drawing) draw = Math.min(1, draw + dt * 1.15);

  // Body
  const inside = S.scene === 'mine' ? 'mine' : S.cellar ? 'cellar' : inHouse() ? 'house' : inShed() ? 'shed' : '';
  const dry = inside === 'mine' || inside === 'cellar' ? 1 : inside === 'house' ? hc.rain : inside === 'shed' ? sc.rain : 0, calmA = inside === 'mine' || inside === 'cellar' ? 1 : inside === 'house' ? hc.wind : inside === 'shed' ? sc.wind : 0;
  const flooded = S.scene === 'mine' && MH - m.water < S.my + .42;
  S.fire = Math.max(0, S.fire - dt * (1 + (1 - hc.rain) * wx.rain * 9));
  const cold = S.scene === 'mine' ? 3 : tp;
  const heat = inside === 'house' || inside === 'cellar' ? 5 * calmA + (S.fire > 0 ? 24 * (.35 + .65 * calmA) : 0) + (net.on.house > .4 ? 13 * net.on.house * (.35 + .65 * calmA) : 0) : 0;
  S.wet = clamp(S.wet + dt * (flooded ? .8 : wx.rain * (1 - dry) * .16 * (snowing > .5 ? .5 : 1) - (heat > 10 ? .12 : .02)));
  const felt = (inside === 'cellar' ? Math.max(cold, 8) : cold) - aw * .22 * (1 - calmA) - S.wet * 10 + (S.up.coat ? 8 : 0) + heat;
  S.warm = clamp(S.warm + dt * clamp((felt - 6) * .07, -2.3, 2.6), 0, 100);
  S.food = clamp(S.food - dt * (felt < 0 ? .42 : .33), 0, 100);
  if (S.food <= 0) hurt(1.5 * dt, 'starved'); if (S.warm <= 0) hurt(2.4 * dt, 'froze'); if (flooded) { hurt(2.5 * dt, 'drowned in the flooded mine'); say('The mine is flooding. Climb!', true, 'flood', 6); }
  if (S.food > 25 && S.warm > 25) S.hp = Math.min(100, S.hp + dt * (inside === 'house' ? 1.1 : .45));
  if (S.scene === 'land') {
    hurt(wx.hail * 5.5 * (1 - dry) * dt, 'battered by hail'); hurt(wx.torn * 17 * (inside === 'house' ? 1 - calmA * .85 : inside === 'cellar' ? 0 : 1) * dt, 'taken by the tornado');
    if (aw > 27 && !calmA) { hurt((aw - 27) * .16 * dt, 'hit by flying debris'); say('Get out of the wind!', true, 'wind', 9); }
    if (wx.hail > .15 && !dry) say('Hail! Find a roof', true, 'hail', 14);
  }
  S.hurtT = Math.max(0, (S.hurtT || 0) - dt);
  if (S.food < 18) say('You are starving. Eat something', true, 'food', 25); if (S.warm < 20) say('You are freezing. Get to a fire', true, 'cold', 20);
  if (inside === 'house' && S.up.hearth && S.fire <= 0 && net.on.house < .4 && tp < 6) say('The fire is out. Feed it at the workbench', false, 'fire', 30);

  // Day turns: food spoils, faster if the shed cannot keep the rain out. Progress saves.
  const day = Math.floor(S.time / DAY);
  if (day !== S.day) {
    if (S.day != null) { const q = net.on.freezer > .4 ? .05 : S.up.cellar ? .1 : .16 + (1 - sc.rain) * .4; let lost = 0; for (const [n, r] of [['raw', 2.2], ['berry', 1.4], ['cooked', .7], ['corn', .5], ['turnip', .4]]) { const l = Math.floor(S.inv[n] * Math.min(.9, q * r) * (si === 3 ? .4 : 1) + rnd() * .5); S.inv[n] = Math.max(0, S.inv[n] - l); lost += Math.min(l, 99); } if (lost > 1) say(sc.rain < .7 ? integrity(S.shed) ? 'Food spoiled: the shed roof leaks' : 'Food spoiled. A shed would keep it' : 'Some food spoiled overnight'); }
    if (day % 3 === 0) say(`${SEASONS[si]} begins`, false, 's' + day);
    S.day = day; save();
  }
  hints(st);
  if (S.time >= YEAR && !S.won) { S.won = true; openPanel('won'); }
  if (S.hp <= 0) { try { localStorage.removeItem(KEY); } catch {} openPanel('dead'); }
}
let ctx = null, doneKey = '', target = null, net = solve(newPower(), 3);
function hints(st) {
  if (S.bare) {
    const i = S.inv, u = S.up; if (S.time > 1) once('n1', 'You have nothing. Hold the yellow button at trees and loose stones to gather.');
    if (i.wood >= 2 && i.stone >= 2 && !u.axe) once('n2', 'Tap Build and make an axe.');
    if (u.axe && !u.hearth) once('n3', 'Next, light a campfire between the red stakes. Then raise walls, a post and a roof.');
    if (u.hearth && S.time > 60 && !hasRoof()) once('n4', 'A storm needs a roof. Walls first: a roof must rest on something.');
    if (hasRoof() && S.power.pole[5].no) once('n5', 'The county line ends at the gate, west of the house. Set poles at the yellow pegs to bring power home.');
  } else if (S.time > 28) once('pw', 'The county power line crosses the west woods. If it falls, raise poles and splice wire, or run the generator.');
  if (S.time > 190 && !S.up.cellar) once('cel', 'Summer brings a tornado. Gather 8 stone and 6 wood for a storm cellar.');
  if (S.time > 14) once('b', 'Woods lie west: timber, berries and game. Your field and the mine are east.');
  if (S.storm && S.storm.t > 9) once('c', 'A cloud is building. Tap its card at top right to face it.');
  if (sim && S.storm.type !== 'pulse' && S.storm.t > sim.marks[1]) once('d' + S.storm.type, { squall: 'Squall line forming. Cover your crops and check the roof.', strong: `Strong squall. Timber fails near ${holds(0).toFixed(0)} m/s: use stone.`, supercell: 'Supercell. Hail first, then the tornado. A cellar or the mine is safest.', upscale: 'These cells are merging into something bigger.' }[S.storm.type]);
}
/** The block you are looking at, within reach. */
function aimRock() {
  const [x, y, z] = fwd(cam.yaw, cam.pitch), ex = S.mx, ey = S.my + .32, ez = S.mz; target = null;
  for (let k = 0; k < 1.55; k += .03) { const c = Math.floor(ex + x * k), r = Math.floor(ey - y * k), d = Math.floor(ez + z * k), t = block(S.mine, c, r, d); if (t !== OPEN) { if (r >= 0 && r < MH) target = { c, r, d, t, i: at(c, r, d) }; return; } }
}
/** Somewhere to stand one level up, beside the shaft overhead. */
function ledge() {
  const c = Math.floor(S.mx), d = Math.floor(S.mz), r = Math.round(S.my) - 1, m = S.mine; if (r < 0 || block(m, c, r, d) !== OPEN) return null; let best = null;
  for (const [x, z] of [[-1, 0], [0, -1], [0, 1], [1, 0]]) { const t = block(m, c + x, r, d + z), f = block(m, c + x, r + 1, d + z); if (f !== OPEN && (t === OPEN || (t === DIRT && !best))) { const o = [c + x, d + z, at(c + x, r, d + z)]; if (t === OPEN) return o; best = o; } } return best;
}
function moveMine(kx, ky, dt) {
  const m = S.mine; S.speed = 0;
  if (S.go) { // climbing: up the shaft first, then onto the ledge
    const g = S.go; S.walk = (S.walk || 0) + dt * 9; if (S.my > g.r) S.my = Math.max(g.r, S.my - dt * 1.3); else { const dx = g.x - S.mx, dz = g.z - S.mz, l = Math.hypot(dx, dz), v = dt * 1.8; if (l <= v) { S.mx = g.x; S.mz = g.z; S.go = null; cam.pitch = 0; } else { S.mx += dx / l * v; S.mz += dz / l * v; } } return;
  }
  const l = Math.hypot(kx, ky), n = l < .12 || (held.act && actT > 0) ? 0 : Math.min(1, l) * 1.5, s = Math.sin(cam.yaw), c = Math.cos(cam.yaw), R = Math.round(S.my), e = .24;
  if (n) { const vx = (kx * c + ky * s) / l * n * dt, vz = (-kx * s + ky * c) / l * n * dt, hit = (x, z) => [[-e, -e], [e, -e], [-e, e], [e, e]].some(([a, b]) => block(m, Math.floor(x + a), R, Math.floor(z + b)) !== OPEN); if (!hit(S.mx + vx, S.mz)) S.mx += vx; if (!hit(S.mx, S.mz + vz)) S.mz += vz; S.speed = 4 * n / 1.5; S.walk = (S.walk || 0) + dt * 6 * n; }
  // Slide down the ladder where the floor has been dug away
  const C = Math.floor(S.mx), D = Math.floor(S.mz), to = S.my < R - .001 ? R : block(m, C, R + 1, D) === OPEN ? R + 1 : R; if (S.my < to) { S.my = Math.min(to, S.my + dt * 2.2); if (to > R || S.my < to) { S.mx += (C + .5 - S.mx) * Math.min(1, dt * 6); S.mz += (D + .5 - S.mz) * Math.min(1, dt * 6); } }
  S.swing = held.act && actT > 0 ? (S.swing || 0) + dt : 0; aimRock();
}
function eat() {
  const need = 100 - S.food, have = Object.keys(FOOD).filter(k => S.inv[k] > 0); if (!have.length) return say('Nothing to eat', true, 'noeat', 2); if (need < 5) return say('You are full', false, 'full', 2);
  const k = have.find(k => FOOD[k][1] <= need + 4 && k !== 'raw') || have[have.length - 1]; S.inv[k]--; S.food = Math.min(100, S.food + FOOD[k][1]); sfx.eat(); if (k === 'raw') hurt(5, 'poisoned by raw meat');
}
const nextFood = () => { const need = 100 - S.food, h = Object.keys(FOOD).filter(k => S.inv[k] > 0); return h.find(k => FOOD[k][1] <= need + 4 && k !== 'raw') || h[h.length - 1]; };
const fwd = (yaw, p) => [-Math.sin(yaw) * Math.cos(p), Math.sin(p), -Math.cos(yaw) * Math.cos(p)];
const shot = () => { const v = 13 + 24 * draw, [x, y, z] = fwd(cam.yaw, aim); return { x: S.x + x * .7, y: height(S.x, S.z) + 1.45, z: S.z + z * .7, vx: x * v, vy: y * v, vz: z * v }; };
function loose() { if (drawing && draw > .15 && S.inv.arrows > 0) { S.inv.arrows--; arrows.push(shot()); sfx.bow(); } drawing = null; draw = 0; $('bow').classList.remove('on'); }

// ---------- Drawing ----------
const DEMO = homestead(); DEMO.x = -500; DEMO.time = SEASON * 1.35; DEMO.plots.forEach((p, i) => { p.k = i % 2 ? 'corn' : 'turnip'; p.g = 1; });
let cssW = 800, cssH = 400, fallT = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const turnTo = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
function render(dt) {
  if (!R || R.getContext().isContextLost()) return;
  if (flash > 0) flash = Math.max(0, flash - dt * (flash > .5 ? 3.2 : 1.6)); cam.shake *= Math.exp(-dt * 5); const j = calm ? 0 : cam.shake;
  R.clear(); if (mode === 'lab') return drawLab(dt); const title = mode === 'title', G = title ? DEMO : S;
  if (G.scene === 'mine') return drawMine(dt, j);
  const yr = (G.time / YEAR) % 1, h = title ? 16.2 : hour(), winter = title ? 0 : smooth(12, -4, mean(yr)), L = light(h, winter), pal = palette(yr), snow = G.snow;
  let st = null, x = 0, wnd = 4, over = 0, tp = 20;
  if (title) { lab.t += dt; if (lab.t > labSim.len) lab.t = 0; st = sample(labSim, lab.t); x = -21; wnd = 5; if (rnd() < st.volt * dt * .8) { flash = 1; flashAt = [x + (rnd() - .3) * 7, 6, SKYZ]; } }
  else { if (S.storm) { ensureSim(); st = sample(sim, S.storm.t); x = skyX(st.x); } wnd = wx.wind; over = wx.over; tp = temp(); }
  const snowing = title ? 0 : smooth(2.5, -.5, tp), dim = 1 - over * .62, night = 1 - L.day;

  // Camera: low behind the shoulder so the sky fills the view; closer and higher indoors
  const inn = !title && ((inHouse() && hasHouse()) || S.cellar), ease = (k, a, b, r) => { cam[k] = a + (b - a) * (1 - Math.exp(-dt * r)); }; ease('in', cam.in, inn ? 1 : 0, 5); ease('aim', cam.aim, drawing ? 1 : 0, 8);
  if (cam.turn !== null) { cam.yaw = turnTo(cam.yaw, cam.turn, 1 - Math.exp(-dt * 6)); if (Math.abs(Math.sin((cam.yaw - cam.turn) / 2)) < .01) cam.turn = null; }
  let ex, ey, ez, yaw = cam.yaw, pitch = lerp(lerp(cam.pitch, Math.min(cam.pitch, -.62), cam.in), aim - .06, cam.aim);
  if (title) { yaw = 1.08 + Math.sin(T * .07) * .05; pitch = .1; ex = 14.5; ez = 11; ey = height(ex, ez) + 1.7; }
  else { const d = lerp(lerp(cam.dist, 7.2, cam.in), 3.1, cam.aim), [fx, fy, fz] = fwd(yaw, pitch), sx = Math.cos(yaw) * .75 * cam.aim, sz = -Math.sin(yaw) * .75 * cam.aim; ex = S.x - fx * d + sx; ez = S.z - fz * d + sz; ey = Math.max(height(S.x, S.z) + 1.95 - fy * d, height(ex, ez) + .45); }
  eye.position.set(ex + (rnd() - .5) * j, ey + (rnd() - .5) * j, ez + (rnd() - .5) * j); eye.rotation.copy(eul.set(pitch, yaw, 0, 'YXZ'));
  sky.draw(cssW, cssH, eye, [ex / 1000, .03 + ey / 1000, ez / 1000], L, st, { x, z: SKYZ, t: T, fair: title ? .3 : clamp(.34 - winter * .08 + wx.driz * 5), snow: snowing, wind: wnd, flash: calm ? flash * .3 : flash, flashAt });

  // Light and air follow the sky
  const w = world, fl = flash * (calm ? .4 : 1.6), pr = clamp(wx.rain) * (title ? 0 : 1), md = L.night > .5, sd = md ? [-.5, .7, -.5] : L.dir;
  w.sun.position.set(ex + sd[0] * 60, 6 + Math.max(sd[1], .12) * 60, ez + sd[2] * 60); w.sun.target.position.set(ex + fwd(yaw, 0)[0] * 9, 0, ez + fwd(yaw, 0)[2] * 9);
  w.sun.color.setRGB(...L.sunC, THREE.SRGBColorSpace); w.sun.intensity = 3 * (1 - over * .88) * (md ? 1.6 : 1); w.hemi.color.setRGB(...L.amb.map(v => clamp(v * 1.15 + fl * .25)), THREE.SRGBColorSpace); w.hemi.groundColor.copy(pal.grass).multiplyScalar(.45 * (L.day + .2)); w.hemi.intensity = 2.5 * dim + fl * 1.4 + night * .7;
  w.scene.fog.color.setRGB(...L.hor.map(v => clamp(v * lerp(1, .55, over))), THREE.SRGBColorSpace); w.scene.fog.density = .0024 + pr * lerp(.011, .02, snowing);
  sway.uW.value = clamp(wnd / 30, -1.6, 1.6); sway.uT.value = T; w.sync(G, pal, snow);
  if (title || mode !== 'play') for (const n of ['house', 'shed', 'fence']) w.b[n].sync(G[n], snow); w.b.house.open(cam.in * (title ? 0 : 1));
  const fire = G.fire > 0 ? clamp(G.fire / 40, .35, 1) : 0; w.fire.intensity = fire * (22 + Math.sin(T * 17) * 3 + Math.sin(T * 7.3) * 3) * (.45 + night); w.flames.forEach((f, i) => { f.visible = fire > 0; f.scale.y = fire * (.8 + .5 * Math.abs(Math.sin(T * 8 + i * 2))); f.position.y = .25 + f.scale.y * .28; });
  w.smoke.forEach((s, i) => { const a = (T * .22 + i / 7) % 1; s.visible = fire > 0 && G.house.parts.chimney.hp > 0; s.position.set(2.5 + wnd * a * a * .8, 6.7 + a * 6 * (1 - Math.min(.7, Math.abs(wnd) * .025)), -1.6 + Math.sin(a * 6 + i) * .3); s.scale.setScalar(.5 + a * 2.2); s.material.opacity = .5 * (1 - a); }); w.hatch.visible = !!G.up.cellar;
  const fd = Object.keys(FOOD).reduce((a, k) => a + G.inv[k], 0); if (fd !== w.fd) { w.fd = fd; for (let i = 0; i < 10; i++) { v3.set(SHED.x - 1.6 + (i % 5) * .8, height(SHED.x, SHED.z) + .22 + (i / 5 | 0) * .36, SHED.z - 1.1); w.food.setMatrixAt(i, new THREE.Matrix4().makeTranslation(v3.x, v3.y, v3.z).scale(v3.setScalar(i < fd / 2 ? 1 : 0))); } w.food.instanceMatrix.needsUpdate = true; }

  // Player, arrows, aim
  w.me.g.visible = !title && !S.cellar;
  if (!title) { w.me.g.position.set(S.x, height(S.x, S.z) + (inHouse() ? .08 : 0), S.z); w.me.g.rotation.y = S.yaw; posePlayer(w.me, { speed: S.speed || 0, walk: S.walk || 0, coat: S.up.coat, hurt: S.hurtT, draw: drawing ? .05 + draw * .95 : 0, aim, act: held.act && actT > 0 && ctx?.d ? actT : 0, tool: S.tool }, T); if (S.cellar) w.me.g.visible = false; }
  const m4 = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < 24; i++) { const a = title ? null : arrows[i]; if (a) { v3.set(a.x - a.vx, a.y - a.vy, a.z - a.vz); m4.lookAt(v3, new THREE.Vector3(a.x, a.y, a.z), new THREE.Vector3(0, 1, 0)).setPosition(a.x, a.y, a.z); } w.arrows.setMatrixAt(i, a ? m4 : zero); } w.arrows.instanceMatrix.needsUpdate = true;
  let end = !drawing; const a = drawing && shot(); for (let i = 0; i < 16; i++) { const t = (i + 1) * .085; if (!end) { v3.set(a.x + a.vx * t + wx.wind * .08 * t * t, a.y + a.vy * t - 4.9 * t * t, a.z + a.vz * t); if (v3.y < height(v3.x, v3.z)) end = true; } w.dots.setMatrixAt(i, end ? zero : m4.makeTranslation(v3.x, v3.y, v3.z).scale(v3.setScalar(.6 + i * .06))); } w.dots.instanceMatrix.needsUpdate = true;

  // Rain, snow, hail, leaves and dust
  const U = w.ru, rain = pr * (1 - snowing); U.cam.value.copy(eye.position); U.amt.value = clamp(rain * 1.1); U.a.value = .2 + .22 * clamp(rain); U.vel.value.set(wnd * .75, -17, 0); U.roof.value.set(Math.min(G.house.parts.roofL.hp, G.house.parts.roofR.hp) > .05 ? 1 : 0, G.shed.parts.roof.hp > .05 ? 1 : 0); w.rain.visible = rain > .02;
  const wrap = (o, vx, vy, vz) => { o.x = (o.x + vx * dt) % 340; o.y = (o.y + vy * dt) % 180; o.z = (o.z + vz * dt) % 340; }; wrap(U.off.value, wnd * .75, -17, 0);
  for (const [m, amt, vy, k] of [[w.snow, pr * snowing * 1.6, -1.6, .45], [w.hail, title ? 0 : wx.hail, -20, .4]]) { const u = m.material.uniforms; m.visible = amt > .02; u.amt.value = clamp(amt); u.px.value = R.domElement.height; wrap(u.off.value, wnd * k, vy, Math.sin(T) * .3); }
  if (!title && Math.abs(wnd) > 8 && rnd() < dt * Math.abs(wnd) * .7) w.spawn({ x: S.x - Math.sign(wnd) * 16, y: ey + rnd() * 5, z: S.z + (rnd() - .5) * 26, vx: wnd * (.6 + rnd() * .5), vy: rnd() * 2, vz: (rnd() - .5) * 3, g: 1.2, c: pick(['#8aa14a', '#b98a3c', '#6c5a3c']), s: [.16, .02, .1], l: 3.5 });
  if (!title && wx.torn > .05) for (let i = 0; i < 3; i++) { const q = T * 4 + i * 2.1, r = 6 + rnd() * 14; w.spawn({ x: S.x + Math.cos(q) * r, y: .5 + rnd() * 9, z: S.z + Math.sin(q) * r, vx: -Math.sin(q) * 26, vy: 3 + rnd() * 6, vz: Math.cos(q) * 26, g: 2, c: pick(['#6b5a46', '#8a7355', '#54483a']), s: [.5 * rnd() + .1, .08, .2], l: 1.6 }); }
  w.stepBits(dt); w.boltL = Math.max(0, w.boltL - dt); w.bolt.visible = w.boltL > 0; w.boltM.opacity = clamp(w.boltL * 5);
  w.ring.visible = !title && !!strike; if (strike) { w.ring.position.set(strike.x, height(strike.x, strike.z) + (strike.roof ? 6 : .15), strike.z); w.ring.scale.setScalar(.9 + .12 * Math.sin(T * 28)); }
  w.power.update(G.power, title ? net0 : net, T, dt, wnd, night, o => w.spawn(o), title || hasHouse());
  R.clearDepth(); R.render(w.scene, eye);
}
const net0 = solve(newPower(), 3);
function drawMine(dt, j) {
  const bob = Math.sin((S.walk || 0) * 2) * .035 * clamp((S.speed || 0) / 3); eye.position.set(S.mx * TS + (rnd() - .5) * j * .3, -(S.my + .32) * TS + bob + (rnd() - .5) * j * .3, S.mz * TS + (rnd() - .5) * j * .3); eye.rotation.copy(eul.set(cam.pitch, cam.yaw, 0, 'YXZ')); eye.updateMatrixWorld();
  under.update(S.mine, T, dt, eye, target, { power: net.on.mine, daylight: light(hour()).day * (1 - wx.over * .6), swing: S.swing || 0, walk: S.walk || 0 }); R.render(under.scene, eye); R.clearDepth(); under.hand.children[0].intensity = 1.5 + net.on.mine * .7; R.render(under.hand, handEye);
}
const handEye = new THREE.PerspectiveCamera(50, 2, .05, 10);
function drawLab(dt) {
  if (labFor !== lab.type) { labSim = simulate(lab.type, { seed: 3 }); labFor = lab.type; }
  if (lab.play) { lab.t += dt * 3.2; if (lab.t > labSim.len) lab.t = 0; }
  const s = sample(labSim, lab.t), L = light(15.6), c = Math.cos(lab.pitch); if (rnd() < s.volt * dt * .9) { flash = 1; flashAt = [(rnd() - .3) * 7, 5 + rnd() * 4, -1]; }
  if (!lab.touch && lab.play && !calm) lab.yaw += dt * .025; const far = lab.dist / 42 * { pulse: 24, squall: 40, strong: 41, supercell: 43, upscale: 40 }[lab.type], fy = 1 + far * .085; eye.position.set(1.5 + Math.sin(lab.yaw) * c * far, Math.max(.25, 1 + Math.sin(lab.pitch) * far), -1 + Math.cos(lab.yaw) * c * far); eye.lookAt(1.5, fy, -1);
  sky.draw(cssW, cssH, eye, eye.position.toArray(), L, s, { x: 0, z: -1, t: T, fair: .12, ground: true, grass: [.44, .56, .27], wind: 4 + s.gust * .4, flash: calm ? flash * .3 : flash, flashAt });
}
// Markers point to home, the mine and fresh kills, and slide along the screen edge when behind you.
const MK = [['Home', () => HB, 9], ['Field', () => ({ x: 29.4, z: 8.8 }), 9], ['Mine', () => MINE, 7], ['Line down', () => downAt(), 5], ['Prey', () => S.animals.find(a => a.dead), 3]].map(([n, at, r]) => { const e = document.createElement('span'); e.textContent = n; $('marks').append(e); return { e, at, r }; });
const downAt = () => { const p = S.power, k = p.pole.findIndex((o, i) => o.hp <= 0 && !o.no && (i < 12 || p.turb)); if (k >= 0) return NODES[k]; const e = p.wire.findIndex((w, i) => !w.ok && !w.no && (i < 11 || p.turb)); return e >= 0 ? NODES[EDGES[e][0] || 1] : null; };
function marks() { for (const { e, at, r } of MK) { const p = S.scene === 'land' && !inHouse() && !drawing ? at() : null; e.hidden = !p || near(p, r); if (e.hidden) continue; v3.set(p.x, height(p.x, p.z) + 4, p.z).applyMatrix4(eye.matrixWorldInverse); const back = v3.z > 0; if (back) v3.x = Math.sign(v3.x || 1) * 1e4; const z = Math.max(.1, Math.abs(v3.z)), t = Math.tan(eye.fov * PI / 360); const sx = clamp(.5 + v3.x / z / t / eye.aspect / 2, .06, .94), sy = back ? .5 : clamp(.5 - v3.y / z / t / 2, .43, .58); e.style.left = sx * 100 + '%'; e.style.top = sy * 100 + '%'; } }

// ---------- HUD ----------
const setT = (e, s) => { if (e.textContent !== s) e.textContent = s; };
let lifeKey = '', bowTxt = '';
function hud() {
  for (const [id, v] of [['mH', S.hp], ['mF', S.food], ['mW', S.warm]]) { $(id).style.setProperty('--v', clamp(v, 0, 100).toFixed(0)); $(id).classList.toggle('low', v < 25); }
  const y = Math.floor(S.time / YEAR), dd = Math.floor(S.time / DAY) % 3 + 1, h = hour(), [db, ds] = $('date').children;
  setT(db, `${SEASONS[seasonI()]}, day ${dd}${y ? `, year ${y + 1}` : ''}`); setT(ds, `${h < 5 || h > 20 ? 'Night' : h < 11 ? 'Morning' : h < 16 ? 'Midday' : 'Evening'}, ${Math.round(temp())}°C, wind ${Math.abs(wx.wind).toFixed(0)} m/s`);
  const [sb, , ss] = $('storm').children, life = $('life');
  if (S.storm && sim) {
    const t = S.storm.t, i = stageAt(sim, t), type = TYPES[S.storm.type], cold = S.storm.cold > .6;
    setT(sb, i === 0 ? 'Cloud building in the west' : `${cold ? 'Snow squall' : S.storm.type === 'upscale' && t < 40 ? 'Summer pulse' : type.name}: ${STAGES[i].toLowerCase()}`);
    if (lifeKey !== simKey) { lifeKey = simKey; life.innerHTML = STAGES.map((_, k) => `<i style="flex:${(sim.marks[k + 1] - sim.marks[k]).toFixed(1)}"></i>`).join('') + '<u></u>'; }
    [...life.children].forEach((e, k) => k < 5 ? e.classList.toggle('on', k <= i) : e.style.left = t / sim.len * 100 + '%');
    const eta = sim.peak - t; setT(ss, i === 0 ? 'Too early to tell' : eta > 0 ? `Worst in ${Math.ceil(eta)} s, gusts to ${(forecast.wind * 1.15 + 4).toFixed(0)} m/s` : i < 3 ? 'Overhead or moving east' : 'Raining itself out');
  } else { setT(sb, 'Clear horizon'); setT(ss, 'No storm in sight'); if (lifeKey) { lifeKey = ''; life.innerHTML = ''; } }
  const pl = net.on.house > .9 ? 'on' : net.on.house > .4 ? 'low' : S.power.off.house ? 'heater off' : 'out';
  $('dot').hidden = S.scene !== 'mine' || mode !== 'play';
  const inv = (S.power.pole[5].no ? '' : `<span class="${pl === 'out' ? 'bad' : ''}">Power <b>${pl}</b></span>`) + Object.entries(S.inv).filter(([, n]) => n > 0).map(([k, n]) => `<span>${NAMES[k]} <b>${n}</b></span>`).join(''); if ($('inv')._ !== inv) $('inv').innerHTML = $('inv')._ = inv;
  const c = ctx = context(); $('act').classList.toggle('off', !c); setT($('act').firstElementChild, c ? c.t : 'Nothing here'); $('act').querySelector('circle').setAttribute('stroke-dasharray', `${c?.d && actT ? actT / c.d * 100 : 0} 100`);
  const f = nextFood(), et = f ? `<small>Eat<br>${({ cooked: 'meat', raw: 'raw', berry: 'berries' })[f] || f}</small>` : '<small>No<br>food</small>'; if ($('eat')._ !== et) $('eat').innerHTML = $('eat')._ = et;
  const x = $('extra'), prop = S.scene === 'mine' && !S.go && propAt() >= 0, byPlot = S.scene === 'land' && S.plots.some(p => !p.k && !p.raw && near(p, 2.6)), ce = inHouse() && S.up.cellar && !S.cellar; x.hidden = !byPlot && !ce && !prop; const xt = prop ? '<small>Set<br>prop</small>' : ce ? '<small>Cellar</small>' : `<small>Seed<br>${S.seed}</small>`; if (x._ !== xt) x.innerHTML = x._ = xt;
  $('build').hidden = S.cellar || S.scene !== 'land'; $('bow').hidden = !S.up.hunt || S.scene !== 'land' || (inHouse() && hasHouse()) || S.cellar; const bt = `<small>Bow<br>${S.inv.arrows}</small>`; if (bowTxt !== bt) $('bow').innerHTML = bowTxt = bt;
  marks();
}

// ---------- Panels ----------
let pane = '', sel = 'roofL';
const NOFIRE = () => !S.up.hearth || !(inHouse() || near(HB, 6)), byFire = t => !S.up.hearth ? 'Needs a campfire' : NOFIRE() ? 'Go to your fire' : t;
const RECIPES = [
  { t: 'Axe', c: { wood: 2, stone: 2 }, up: 'axe', d: () => 'Fells trees for more wood' },
  { t: 'Campfire', c: { wood: 3, stone: 3 }, up: 'hearth', d: () => near(HB, 9) ? 'Warmth and cooking' : 'Go to the red stakes', no: () => !near(HB, 9), f: () => { S.fire = 60; } },
  { t: 'Hunting bow', c: { wood: 4 }, up: 'hunt', d: () => 'Comes with 4 arrows', f: () => { S.inv.arrows += 4; } },
  { t: 'Stone pick', c: { wood: 2, stone: 3 }, up: 'spick', d: () => 'Breaks rock in the mine' },
  { t: 'Feed fire: wood', c: { wood: 1 }, d: () => byFire(`Burning for ${S.fire | 0} s`), no: NOFIRE, f: () => { S.fire = Math.min(240, S.fire + 40); } },
  { t: 'Feed fire: coal', c: { coal: 1 }, d: () => byFire('Burns three times longer'), no: NOFIRE, f: () => { S.fire = Math.min(240, S.fire + 120); } },
  { t: 'Cook meat', c: { raw: 1 }, d: () => byFire(S.fire > 0 ? 'Filling and safe' : 'Needs a lit fire'), no: () => S.fire <= 0 || NOFIRE(), f: () => { S.inv.cooked++; } },
  { t: 'Make 4 arrows', c: { wood: 1, stone: 1 }, d: () => 'For the bow', f: () => { S.inv.arrows += 4; } },
  { t: 'Hide coat', c: { hide: 2 }, up: 'coat', d: () => 'Keeps winter out' },
  { t: 'Iron pick', c: { iron: 3, wood: 2 }, up: 'pick', d: () => 'Digs twice as fast' },
  { t: 'Iron broadheads', c: { iron: 3, stone: 1 }, up: 'bow', d: () => 'One arrow drops a deer' },
  { t: 'Storm cellar', c: { stone: 8, wood: 6 }, up: 'cellar', d: () => 'Safe from tornadoes, keeps food' },
];
function openPanel(p) { pane = p; mode = 'panel'; for (const k in held) held[k] = false; drawing = null; draw = 0; $('ov').hidden = false; drawPanel(); }
function closePanel() { $('ov').hidden = true; pane = ''; if (S && S.hp > 0) mode = 'play'; }
const tabs = () => `<div class="row sp"><div class="row">${[['craft', 'Make'], ['house', 'House'], ['shed', 'Shed'], ['fence', 'Windbreak'], ['power', 'Power']].map(([k, n]) => `<button class="btn" data-pane="${k}" aria-selected="${pane === k}">${n}${S[k]?.parts && integrity(S[k]) < .995 && integrity(S[k]) > 0 ? ` ${Math.round(integrity(S[k]) * 100)}%` : ''}</button>`).join('')}</div><button class="btn go" data-x>Done</button></div>`;
const hue = v => v <= 0 ? '#33434b' : `hsl(${v * 125} 55% ${38 + v * 10}%)`;
let pick1 = 5;
function powerPane() {
  const p = S.power; net = solve(p, wx.wind); const n = net, X = i => 14 + (NODES[i].x + 66) * 3.1, Y = i => 62 + NODES[i].z * 2.1, lab = { 0: 'County', 5: 'House', 7: 'Generator', 10: 'Mine', 11: 'Field', 12: 'Turbine' }, q = p.pole[pick1], show = i => i < 12 || p.turb > 0;
  const lines = EDGES.map(([a, b], e) => show(b) ? `<line x1="${X(a)}" y1="${Y(a)}" x2="${X(b)}" y2="${Y(b)}" stroke="${p.wire[e].no ? '#6d8088' : !p.wire[e].ok ? '#ff6b57' : n.node[a] > .4 ? '#ffd23f' : '#6d8088'}" stroke-width="3" ${p.wire[e].ok ? '' : 'stroke-dasharray="3 6"'}/>` : '').join('');
  const dots = NODES.map((o, i) => show(i) ? `<g data-n="${i}" tabindex="0" role="button" aria-label="${o.name}"><circle cx="${X(i)}" cy="${Y(i)}" r="13" fill="transparent"/><circle cx="${X(i)}" cy="${Y(i)}" r="${i === pick1 ? 7.5 : 5.5}" fill="${hue(p.pole[i].hp)}" stroke="${i === pick1 ? '#ffd23f' : p.pole[i].mat ? '#dfe6e8' : '#0d1a20'}" stroke-width="2.5"/>${lab[i] ? `<text x="${X(i)}" y="${Y(i) + (i === 11 ? 22 : -13)}">${lab[i]}</text>` : ''}</g>` : '').join('');
  const bc = { wood: 1, iron: 1 };
  return `<svg id="grid" viewBox="0 -9 412 104" role="group" aria-label="Power line map">${lines}${dots}</svg><div class="two" style="align-items:start"><div><p><b>${n.have.toFixed(1)} kW</b> supplied, <b>${n.want.toFixed(1)} kW</b> wanted. ${p.out > 0 ? 'County grid is down.' : 'County grid is up.'}</p><div class="row">${Object.entries(LOADS).map(([k, l]) => `<button class="btn sw" data-load="${k}" aria-pressed="${!p.off[k]}">${l.name}<small>${p.off[k] ? 'Off' : n.on[k] > .9 ? 'Running' : n.on[k] > .4 ? 'Weak' : 'No power'}, ${l.kw} kW</small></button>`).join('')}</div></div>
<div>${p.gen.none ? `<p><b>Generator</b> not built. It takes ${cost(GENC)}, at the site beside the yard line.</p>` : `<p><b>Generator</b> ${p.gen.on ? 'running' : 'stopped'}, fuel for ${p.gen.fuel | 0} s</p><div class="row"><button class="btn ${p.gen.on ? '' : 'go'}" data-gen ${p.gen.fuel <= 0 ? 'disabled' : ''}>${p.gen.on ? 'Stop' : 'Start'}</button><button class="btn" data-fuel="coal" ${S.inv.coal < 1 || p.gen.fuel > TANK - 20 ? 'disabled' : ''}>Add coal</button><button class="btn" data-fuel="wood" ${S.inv.wood < 1 || p.gen.fuel > TANK - 10 ? 'disabled' : ''}>Add wood</button></div>`}
<p><b>${NODES[pick1].name}</b> ${q.no ? 'is not built. Go to its peg with 2 wood.' : q.hp <= 0 ? 'is down. Go there with 2 wood.' : `${Math.round(q.hp * 100)}% sound, starts to fail near ${poleHolds(q.mat).toFixed(0)} m/s.`}</p>${q.mat || q.hp <= 0 ? '' : `<button class="btn" data-brace ${can(bc) ? '' : 'disabled'}>Brace pole: ${cost(bc)}</button>`}</div></div>`;
}
function drawPanel() {
  const P = $('panel'), i = S?.inv, have = S ? `<p class="dim">You have ${cost({ wood: i.wood, stone: i.stone, coal: i.coal, iron: i.iron, hide: i.hide })}.</p>` : '';
  if (pane === 'craft') P.innerHTML = tabs() + have + `<div class="grid">${RECIPES.map((r, k) => `<button class="craft" data-r="${k}" ${(r.up && S.up[r.up]) || !can(r.c) || r.no?.() ? 'disabled' : ''}><b>${r.t}</b><small>${r.up && S.up[r.up] ? 'Done' : cost(r.c)}</small><small>${r.d()}</small></button>`).join('')}</div>`;
  else if (PLANS[pane]) {
    const pl = PLANS[pane], b = S[pane]; if (!b.parts[sel]) sel = worst(b); const pc = pl.pieces.find(p => p.id === sel), s = b.parts[sel], pts = pl.pieces.flatMap(p => p.poly), x0 = Math.min(...pts.map(p => p[0])) - 6, x1 = Math.max(...pts.map(p => p[0])) + 6, y0 = Math.min(...pts.map(p => p[1])) - 6;
    const lack = s.hp <= 0 && needs(b, sel), away = !near({ house: HOUSE, shed: SHED, fence: FENCE }[pane], 16);
    const rc = repairCost(s), next = MATS[s.mat + 1], up = next?.cost;
    P.innerHTML = tabs() + `<div class="two"><div id="plan"><svg viewBox="${x0} ${y0} ${x1 - x0} ${8 - y0}" role="group" aria-label="${pl.name} plan">${pl.pieces.map(p => `<polygon data-p="${p.id}" tabindex="0" role="button" aria-label="${p.name}, ${Math.round(b.parts[p.id].hp * 100)}%" class="${p.id === sel ? 'sel' : ''}" fill="${hue(b.parts[p.id].hp)}" points="${p.poly.map(q => q.join()).join(' ')}"/>`).join('')}</svg></div>
<div><h2>${pc.name}</h2><p>${MATS[s.mat].name}, ${s.hp <= 0 ? 'not standing' : Math.round(s.hp * 100) + '% sound'}. ${s.hp <= 0 ? '' : `Starts to fail at ${(holds(s.mat) * Math.sqrt(.4 + .6 * s.hp)).toFixed(0)} m/s.`}${pc.on.length ? ` Rests on the ${pc.on.map(o => pl.pieces.find(p => p.id === o).name.toLowerCase()).join(' and ')}.` : ''}</p>
<div class="row"><button class="btn go" data-fix ${s.hp > .995 || lack || away || !can(rc) ? 'disabled' : ''}>${s.hp <= 0 ? 'Build' : 'Repair'}: ${cost(rc)}</button>${up ? `<button class="btn" data-up ${!can(up) || s.hp <= 0 ? 'disabled' : ''}>${next.name}: ${cost(up)}</button>` : ''}</div>${lack ? `<p>First build the ${lack.join(' and ')}.</p>` : away ? '<p>Go to the site to build.</p>' : ''}${have}</div></div>`;
  } else if (pane === 'power') P.innerHTML = tabs() + powerPane() + have;
  else if (pane === 'pause') P.innerHTML = `<div class="row sp"><h2>Paused</h2><button class="btn go" data-x>Resume</button></div><p class="dim">Progress saves each day and when you leave.</p><div class="row"><button class="btn" data-pane="howp">How to play</button><button class="btn" data-mute aria-pressed="${muted}">${muted ? 'Sound off' : 'Sound on'}</button>${document.fullscreenEnabled ? '<button class="btn" data-full>Full screen</button>' : ''}<button class="btn" data-quit>Save and quit</button></div>`;
  else if (pane === 'how' || pane === 'howp') P.innerHTML = `<div class="row sp"><h2>How to play</h2><button class="btn go" ${pane === 'howp' ? 'data-pane="pause"' : 'data-title'}>Back</button></div><div class="two" style="align-items:start"><div><p><b>Move</b> with your left thumb. <b>Drag the right side</b> to look around. <b>Hold the yellow button</b> to do whatever is beside you: plant, chop, pick, butcher, cover crops.</p><p><b>Bow:</b> hold to draw, drag to aim along the dots, let go to shoot. Push the stick gently to creep up on animals.</p><p><b>Mine:</b> look at rock and hold the button to dig any way you like. Look up to climb a shaft. Wide rooms and soil roofs fall in unless you set props. Rain floods the bottom.</p></div><div><p><b>Storms</b> come from the west. The card at top right shows the life cycle; tap it to face the storm.</p><p><b>Build</b> makes tools, a fire and a house from what you gather. Storms break it piece by piece, so repair and upgrade.</p><p><b>Power</b> runs the heater, freezer, field pump and mine. Storms, ice and trees bring lines down: keep off sparking wires, then raise poles and splice. </p><p><b>Winter:</b> bank food, coal and a hide coat before the snow.</p>${matchMedia('(pointer:coarse)').matches ? '' : '<p class="dim">Keyboard: WASD to move, Q and R or mouse drag to turn, Space to act, F for bow, B to build, E to eat, Esc to pause.</p>'}</div></div>`;
  else if (pane === 'dead' || pane === 'won') { const d = Math.floor(S.time / DAY), s = S.stats, n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`; P.innerHTML = `<h2>${pane === 'won' ? 'You weathered the year' : `You were ${/^(starved|froze)$/.test(cause) ? 'lost: you ' + cause : cause}`}</h2><p>${n(d, 'day')}, ${n(s.storms, 'storm')} survived, ${n(s.hunted, 'animal')} hunted, ${n(s.grown, 'crop')} harvested, ${n(s.mined, 'tile')} mined. House ${Math.round(integrity(S.house) * 100)}% sound.</p><div class="row">${pane === 'won' ? '<button class="btn go" data-x>Start year two</button>' : '<button class="btn go" data-new>New homestead</button>'}<button class="btn" data-quit>Title</button></div>`; }
}
$('panel').addEventListener('click', e => {
  const q = e.target.closest('button,[data-p],[data-n]'); if (!q || q.disabled) return; const d = q.dataset;
  if ('x' in d) return closePanel(); if ('new' in d) return begin(fresh()); if ('title' in d) { $('ov').hidden = true; mode = 'title'; return; }
  if ('quit' in d) { if (S.hp > 0) save(); return toTitle(); }
  if ('mute' in d) { muted = !muted; snd.mute(muted); } if ('full' in d) goFull();
  if (d.pane) pane = d.pane; if (d.p) sel = d.p;
  if (d.r) { const r = RECIPES[d.r]; if (can(r.c) && !r.no?.()) { pay(r.c); if (r.up) S.up[r.up] = true; r.f?.(); sfx.got(); } }
  const s = PLANS[pane] && S[pane].parts[sel];
  if ('fix' in d) { const c = repairCost(s); if (can(c)) { pay(c); const was = s.hp; s.hp = was <= 0 ? 1 : Math.min(1, was + .5); sfx.chop(); if (was <= 0) { const n = PLANS[pane].pieces.find(p => S[pane].parts[p.id].hp <= 0 && !needs(S[pane], p.id)); if (n) sel = n.id; } } }
  if ('up' in d) { const c = MATS[s.mat + 1].cost; if (can(c)) { pay(c); s.mat++; s.hp = 1; sfx.got(); } }
  if (d.n) pick1 = +d.n; if (d.load) S.power.off[d.load] = !S.power.off[d.load];
  if ('gen' in d) { const g = S.power.gen; g.on = !g.on && g.fuel > 0; sfx.dig(); } if (d.fuel && S.inv[d.fuel] > 0) { S.inv[d.fuel]--; S.power.gen.fuel = Math.min(TANK, S.power.gen.fuel + FUEL[d.fuel]); sfx.chop(); }
  if ('brace' in d) { pay({ wood: 1, iron: 1 }); S.power.pole[pick1].mat = 1; S.power.pole[pick1].hp = 1; sfx.got(); }
  drawPanel();
});
$('panel').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset.p) { e.preventDefault(); const p = e.target.dataset.p; e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); $('panel').querySelector(`[data-p=${p}]`)?.focus(); } });

// ---------- Lab ----------
const LAB = { pulse: 'Summer pulse', squall: 'Squall', strong: 'Strong squall', supercell: 'Supercell', upscale: 'Pulse to strong squall' };
const NOTE = ['Warm air rises and condenses. No rain yet.', 'The updraft races up. Rain builds aloft.', 'Updraft and downdraft side by side: the most dangerous stage.', 'Cold air undercuts the inflow. The updraft fades.', 'The base evaporates. Rain thins and the icy anvil drifts apart.'];
function labUi() {
  if (labFor !== lab.type) { labSim = simulate(lab.type, { seed: 3 }); labFor = lab.type; }
  const s = sample(labSim, lab.t), i = stageAt(labSim, lab.t);
  if ($('seg')._ !== lab.type) { $('seg')._ = lab.type; $('seg').innerHTML = STAGES.map((n, k) => { const w = labSim.marks[k + 1] - labSim.marks[k]; return `<i style="flex:${w}">${w / labSim.len > .085 ? n : ''}</i>`; }).join(''); [...$('types').children].forEach(b => b.setAttribute('aria-selected', b.dataset.t === lab.type)); }
  [...$('seg').children].forEach((e, k) => e.classList.toggle('on', k === i));
  const tx = `<b>${STAGES[i]}.</b> ${i === 2 && s.funnel > .5 ? 'The spinning updraft has put a tornado on the ground.' : NOTE[i]} <span class="dim">${TYPES[lab.type].why}</span>`; if ($('labd')._ !== tx) $('labd').innerHTML = $('labd')._ = tx;
  const G = [['Updraft', s.w / 48, `${s.w.toFixed(0)} m/s`], ['Cloud top', s.H / 17 * clamp(s.body + s.av), `${(s.body + s.av > .02 ? s.H : 0).toFixed(1)} km`], ['Rain', s.rain * s.reach / 1.4, `${(s.rain * s.reach * 85).toFixed(0)} mm/h`], ['Gusts', s.gust / 45, `${s.gust.toFixed(0)} m/s`], ['Hail', s.hail, `${(s.hail * 5).toFixed(1)} cm`], ['Rotation', s.meso, `${(s.meso * 100).toFixed(0)}%`]];
  $('gauges').innerHTML = G.map(([n, v, t]) => `<div>${n} <b>${t}</b><i style="--v:${clamp(v).toFixed(3)}"></i></div>`).join('');
  if (lab.play) $('t').value = lab.t / labSim.len * 1000; setT($('play'), lab.play ? 'II' : '▶');
}
$('types').innerHTML = Object.entries(LAB).map(([k, n]) => `<button class="btn" role="tab" data-t="${k}">${n}</button>`).join('');
$('types').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { Object.assign(lab, { type: b.dataset.t, t: 0, play: true }); } });
$('t').addEventListener('input', e => { lab.play = false; lab.t = e.target.value / 1000 * labSim.len; });
$('play').addEventListener('click', () => { lab.play = !lab.play; });
$('labx').addEventListener('click', toTitle);

// ---------- Input ----------
const loc = e => { const r = $('stage').getBoundingClientRect(); return rot ? [e.clientY - r.top, r.right - e.clientX] : [e.clientX - r.left, e.clientY - r.top]; };
hold($('act'), () => { held.act = true; }, () => { held.act = false; });
function hold(b, down, up, move) {
  let id = null; b.addEventListener('pointerdown', e => { e.preventDefault(); if (id !== null) return; id = e.pointerId; try { b.setPointerCapture(id); } catch {} b.classList.add('on'); down(e); });
  const end = e => { if (e.pointerId !== id) return; id = null; b.classList.remove('on'); up(e); }; b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end); b.addEventListener('lostpointercapture', end); if (move) b.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); });
}
// Left thumb: a stick that appears where you touch. Anywhere else: turn the camera.
const stick = $('stick'), knob = stick.firstElementChild, touches = new Map(); let pinch = 0;
const setJoy = (x, y) => { const m = Math.max(1, Math.hypot(x, y)); joy.x = x / m; joy.y = y / m; knob.style.transform = `translate(${joy.x * 2.1}em,${joy.y * 2.1}em)`; };
const pad = $('touch');
pad.addEventListener('pointerdown', e => {
  e.preventDefault(); const [x, y] = loc(e); try { pad.setPointerCapture(e.pointerId); } catch {}
  const onStick = e.target === stick || e.target === knob, left = mode === 'play' && ((e.pointerType !== 'mouse' && x < cssW * .42) || onStick) && ![...touches.values()].some(t => t.joy), o = { x, y, joy: left };
  if (left && !onStick) { stick.style.left = x + 'px'; stick.style.top = y + 'px'; } if (left && onStick) { const r = parseFloat(getComputedStyle(stick).fontSize) * 3.6; o.x = r * 1.25; o.y = cssH - r * 1.2; stick.style.left = o.x + 'px'; stick.style.top = o.y + 'px'; setJoy((x - o.x) / 45, (y - o.y) / 45); }
  touches.set(e.pointerId, o); lab.touch = true; pinch = 0;
});
pad.addEventListener('pointermove', e => {
  const o = touches.get(e.pointerId); if (!o) return; const [x, y] = loc(e); if (o.joy) return setJoy((x - o.x) / 45, (y - o.y) / 45); const dx = x - o.x, dy = y - o.y; o.x = x; o.y = y;
  if (mode === 'lab') { const t = [...touches.values()]; if (t.length > 1) { const d = Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y); if (pinch) lab.dist = clamp(lab.dist * pinch / d, 14, 70); pinch = d; return; } lab.yaw -= dx * .006; lab.pitch = clamp(lab.pitch + dy * .005, -.12, 1.2); }
  else if (mode === 'play') { cam.turn = null; cam.yaw -= dx * .0062; const u = S.scene === 'mine'; cam.pitch = clamp(cam.pitch - dy * .0045, u ? -1.45 : -.7, u ? 1.4 : .75); }
});
const lift = e => { const o = touches.get(e.pointerId); if (!o) return; touches.delete(e.pointerId); if (o.joy) { setJoy(0, 0); stick.style.left = stick.style.top = ''; } lab.touch = touches.size > 0; pinch = 0; }; for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(n, lift);
$('stage').addEventListener('wheel', e => { if (mode === 'lab') lab.dist = clamp(lab.dist * Math.exp(e.deltaY * .001), 14, 70); else if (mode === 'play') cam.dist = clamp(cam.dist * Math.exp(e.deltaY * .001), 4, 14); }, { passive: true });
function startBow(p) {
  if (mode !== 'play' || S.scene !== 'land' || !S.up.hunt || (inHouse() && hasHouse()) || S.cellar) return; if (S.inv.arrows < 1) return say('No arrows. Tap Build to make some', true, 'noarr', 3); drawing = { p }; draw = 0; aim = .12; $('bow').classList.add('on');
  // Turn toward the nearest animal roughly ahead, so aiming with a thumb is fair
  let best = null, bd = 34; for (const a of S.animals) if (!a.dead) { const d = dist(a, S), w = Math.atan2(-(a.x - S.x), -(a.z - S.z)), off = Math.abs(Math.atan2(Math.sin(w - cam.yaw), Math.cos(w - cam.yaw))); if (d < bd && off < .8) { bd = d; best = w; } } cam.turn = best; if (best !== null) aim = clamp(bd * .0052, .03, .2) - (bd < 9 ? .05 : 0);
}
hold($('bow'), e => startBow(loc(e)), loose, e => { if (!drawing) return; const [x, y] = loc(e), [a, b] = drawing.p; drawing.p = [x, y]; if (Math.abs(x - a) > 1) cam.turn = null; cam.yaw -= (x - a) * .005; aim = clamp(aim - (y - b) * .004, -.35, .9); });
$('eat').addEventListener('pointerdown', e => { e.preventDefault(); if (mode === 'play') eat(); });
const propAt = () => { const i = at(Math.floor(S.mx), Math.round(S.my), Math.floor(S.mz)); return S.mine.t[i] === OPEN && !S.mine.prop[i] ? i : -1; };
$('extra').addEventListener('pointerdown', e => { e.preventDefault(); if (S.scene === 'mine') { const i = propAt(); if (i >= 0) { if (S.inv.wood < 1) say('A prop takes 1 wood', true); else { S.inv.wood--; S.mine.prop[i] = 1; sfx.chop(); } } } else if (inHouse() && S.up.cellar) { S.cellar = true; S.vx = S.vz = 0; } else S.seed = S.seed === 'corn' ? 'turnip' : 'corn'; hud(); });
$('storm').addEventListener('click', () => { if (S?.storm && S.scene === 'land') { const s = sample(sim, S.storm.t); cam.turn = Math.atan2(-skyX(s.x), -SKYZ); cam.pitch = clamp(.34 - Math.abs(s.x) * .014, .1, .5); } });
$('build').addEventListener('click', () => { if (mode === 'play') openPanel('craft'); });
$('menuB').addEventListener('click', () => { if (mode === 'play') openPanel('pause'); });
const KEYS = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down', ' ': 'act', q: 'tl', r: 'tr' };
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (mode === 'play') openPanel('pause'); else if (mode === 'panel' && !['dead', 'won'].includes(pane)) closePanel(); return; }
  if (mode !== 'play') return; const k = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (k) { e.preventDefault(); if (drawing && (k === 'up' || k === 'down')) aim = clamp(aim + (k === 'up' ? .03 : -.03), -.35, .9); else held[k] = true; }
  if (e.repeat) return; if (e.key === 'f') startBow([0, 0]); if (e.key === 'e') eat(); if (e.key === 'b' && !$('build').hidden) openPanel('craft'); if (e.key === 'c' && !$('extra').hidden) $('extra').dispatchEvent(new PointerEvent('pointerdown', { cancelable: true }));
});
addEventListener('keyup', e => { const k = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (k) held[k] = false; if (e.key === 'f') loose(); });
addEventListener('contextmenu', e => e.preventDefault()); addEventListener('blur', () => { for (const k in held) held[k] = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden) { save(); snd.pause(); if (mode === 'play') openPanel('pause'); } }); addEventListener('pagehide', save); addEventListener('pointerdown', () => snd.start(), true);

// ---------- Boot ----------
const KEY = 'weather-the-year'; let muted = false, dpr = Math.min(devicePixelRatio || 1, 2);
function save() { if (!S || S.hp <= 0) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
const load = () => { try { return upgrade(JSON.parse(localStorage.getItem(KEY))); } catch { return null; } };
function goFull() { try { document.documentElement.requestFullscreen?.()?.then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); } catch {} }
function begin(s) { S = s; S.go = null; S.my = Math.round(S.my); for (const k in said) delete said[k]; arrows = []; strike = null; simKey = ''; ensureSim(); target = null; net = solve(S.power, 3); for (const k in wx) wx[k] = 0; for (const n of ['house', 'shed', 'fence']) { world.b[n].ready = false; world.b[n].sync(S[n], S.snow); } world.bit.forEach(b => { b.l = 0; }); setJoy(0, 0); $('title').hidden = $('lab').hidden = $('ov').hidden = true; $('hud').hidden = false; $('toast').replaceChildren(); Object.assign(cam, { yaw: S.scene === 'mine' ? -PI / 2 : S.yaw || WNW, pitch: .07, shake: 0, turn: null, in: 0 }); mode = 'play'; hud(); }
function toTitle() { mode = 'title'; Object.assign(lab, { type: 'supercell', t: 42, play: true }); if (labFor !== 'supercell') { labSim = simulate('supercell', { seed: 3 }); labFor = 'supercell'; } for (const n of ['house', 'shed', 'fence']) world.b[n].ready = false; $('hud').hidden = $('lab').hidden = $('ov').hidden = true; $('title').hidden = false; $('cont').hidden = !load(); snd.weather(0, 0, 0, 0); }
$('go').addEventListener('click', () => { if (matchMedia('(pointer:coarse)').matches) goFull(); begin(fresh()); }); $('cont').addEventListener('click', () => { const s = load(); if (s) begin(s); });
$('toLab').addEventListener('click', () => { mode = 'lab'; Object.assign(lab, { type: 'pulse', t: 0, play: true, yaw: .25, pitch: .1, dist: 42 }); $('title').hidden = true; $('lab').hidden = false; }); $('how').addEventListener('click', () => { pane = 'how'; mode = 'title'; $('ov').hidden = false; drawPanel(); });

/** Always landscape: a phone held upright gets the whole stage turned a quarter turn. */
function fit() {
  const w = innerWidth, h = innerHeight, st = $('stage'); rot = h > w && matchMedia('(pointer:coarse)').matches; let a = rot ? h : w, b = rot ? w : h, x = 0, y = 0;
  if (!rot && a / b < 1.5) { const n = a / 1.7; y = (b - n) / 2; b = n; } else if (a / b > 2.4) { const n = b * 2.4; if (rot) y = (a - n) / 2; else x = (a - n) / 2; a = n; }
  Object.assign(st.style, { width: a + 'px', height: b + 'px', left: x + 'px', top: y + 'px', transform: rot ? `translateX(${b}px) rotate(90deg)` : 'none', fontSize: clamp(b / 25, 13.5, 26) + 'px' });
  cssW = a; cssH = b; eye.aspect = handEye.aspect = a / b; eye.updateProjectionMatrix(); handEye.updateProjectionMatrix(); if (R) { R.setPixelRatio(dpr); R.setSize(a, b, false); }
}
addEventListener('resize', fit); fit();
// Slow phone: give up shadows and picture density before cloud detail, which people notice most.
let slow = 16, settle = 0;
function tune(ms) {
  slow = slow * .95 + ms * .05; if ((settle += ms) < 1500 || slow < 27) return; settle = 0; slow = 18;
  if (dpr > 1.5) { dpr = 1.5; fit(); } else if (world.sun.castShadow) world.sun.castShadow = false; else if (sky.scale > .35) sky.scale *= .88; else if (dpr > 1.05) { dpr = Math.max(1, dpr * .8); fit(); } else if (sky.scale > .28) sky.scale *= .9;
}
function frame(t) {
  const raw = t - last, dt = Math.min(.05, raw / 1000 || 0); last = t; T += dt; if (raw < 250 && R && !window.dbg?.fixed) tune(raw);
  if (mode === 'play') { if (held.tl || held.tr) cam.yaw += dt * 2 * (held.tl ? 1 : -1); step(dt); } render(dt);
  if ((hudT += dt) > .08) { hudT = 0; if (mode === 'play') hud(); if (mode === 'lab') labUi(); }
  if (mode === 'play') snd.weather(Math.abs(wx.wind), wx.rain * (1 - smooth(2.5, -.5, temp()) * .9), T, S.scene === 'mine' ? 1 : S.cellar ? .9 : inHouse() ? .5 : 0); else if (mode === 'panel') snd.weather(0, 0, 0, 1);
  requestAnimationFrame(frame);
}
const hot = window.claude?.hot; hot?.snapshot?.(() => (S && S.hp > 0 && (mode === 'play' || mode === 'panel') ? { S } : {}));
const boot = d => { const s = d?.S && upgrade(d.S); if (s) { begin(s); openPanel('pause'); } else toTitle(); requestAnimationFrame(frame); };
if (hot?.ready) hot.ready(boot); else boot(hot?.data);
if (location.hostname === 'localhost') window.dbg = { NODES, EDGES, get net() { return net; }, get S() { return S; }, step, wx, lab, cam, sky, joy, birth, openPanel, held, RECIPES, can, pay, eat, context, get sim() { return sim; }, begin, fresh, homestead, upgrade, R, startBow, loose, get arrows() { return arrows; }, set draw(v) { draw = v; }, get draw() { return draw; }, get slow() { return slow; } };
