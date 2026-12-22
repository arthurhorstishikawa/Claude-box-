import { TYPES, STAGES, simulate, sample, shape, feel, stageAt, clamp, lerp, smooth } from './storms.js';
import { MATS, PLANS, newBuilding, stress, cover, integrity, worst, repairCost, holds, newMine, creep, HARD, MW, MH, OPEN, DIRT, STONE, COAL, IRON, ROCK } from './structure.js';
import { Sky, light } from './sky.js';
import * as A from './art.js';
import * as snd from './audio.js';

const $ = id => document.getElementById(id);
const { sfx } = snd, { H, groundY, TS } = A;
const DAY = 80, SEASON = DAY * 3, YEAR = SEASON * 4;
const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
const W = 3900, HX = 1850, SX = 2060, FX = 2190, PX = 2290, MX = 3560;
const LIFT = 84; // the lab raises the ground above its controls
const HY = .29; // horizon, as a fraction of the screen from the bottom
const FOOD = { cooked: ['Cooked meat', 32], corn: ['Corn', 18], turnip: ['Turnip', 14], raw: ['Raw meat', 12], berry: ['Berries', 6] };
const NAMES = { wood: 'Wood', stone: 'Stone', coal: 'Coal', iron: 'Iron', hide: 'Hide', arrows: 'Arrows', berry: 'Berries', turnip: 'Turnip', corn: 'Corn', raw: 'Raw meat', cooked: 'Cooked' };
const CROPS = { turnip: { days: 1.25, min: 1, name: 'turnip', give: 3 }, corn: { days: 1.9, min: 11, name: 'corn', give: 4 } };

let S = null, mode = 'title', sim = null, simKey = '', forecast = null;
let vw = 800, view = null, rot = false, last = 0, T = 0, hudT = 0;
const sky = new Sky($('sky')), fg = $('fg'), g = fg.getContext('2d');
const held = {}, cam = { x: 0, y: 0, shake: 0 };
let actT = 0, actKey = '', draw = 0, aim = .14, drawing = null, flash = 0, flashX = 0, bolts = [], bits = [], arrows = [], strike = null, thunder = [], lab = { type: 'supercell', t: 42, play: true };
const wx = { rain: 0, hail: 0, wind: 2, torn: 0, cool: 0, over: 0, overL: 0, overR: 0, bolt: 0 };
let labSim = simulate('supercell', { seed: 3 }), labFor = 'supercell';
const rnd = Math.random, pick = a => a[rnd() * a.length | 0];
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

// ---------- State ----------
function fresh() {
  const trees = [];
  for (let i = 0, x = 130; x < 1560; i++, x += 42 + A.hash(i) * 34) trees.push({ x, s: .82 + A.hash(i + 5) * .45, pine: A.hash(i + 2) > .52, st: 0, hp: 3, t: 0 });
  for (const x of [2790, 3010, 3290]) trees.push({ x, s: 1.05, pine: false, st: 0, hp: 3, t: 0 });
  return {
    v: 1, time: 0, hp: 100, food: 78, warm: 90, wet: 0, x: HX + 130, scene: 'land', mx: 1.5, my: 1.5, cellar: false,
    inv: { wood: 6, stone: 2, coal: 0, iron: 0, hide: 0, arrows: 12, berry: 4, turnip: 0, corn: 0, raw: 0, cooked: 1 }, up: {}, seed: 'turnip',
    fire: 60, house: newBuilding('house'), shed: newBuilding('shed'), fence: newBuilding('fence'),
    plots: [0, 1, 2, 3, 4, 5].map(i => ({ k: null, g: 0, hp: 1, wet: .5, cov: false, x: PX + i * 64 })), trees,
    bushes: [230, 520, 900, 1330, 1620, 2730, 2920, 3180].map(x => ({ x, n: 3, t: 0 })), animals: [], mine: newMine(rnd), storm: null, sched: 0, nextAt: 45,
    snow: 0, soak: .3, id: 1, won: false, seen: {}, stats: { storms: 0, hunted: 0, grown: 0, mined: 0 },
  };
}
const PLAN1 = [[45, 'pulse'], [140, 'squall'], [290, 'pulse'], [372, 'supercell'], [560, 'strong'], [690, 'upscale'], [868, 'squall']];
const POOL = [['pulse', 'squall', 'squall', 'supercell'], ['pulse', 'pulse', 'strong', 'supercell'], ['squall', 'strong', 'upscale'], ['squall', 'squall', 'strong']];
const yearF = () => (S.time / YEAR) % 1, seasonI = () => Math.floor(yearF() * 4), hour = () => (S.time / DAY * 24 + 7) % 24;
const mean = y => { const k = [12, 24, 10, -6], f = (y * 4 - .15 + 4) % 4, i = Math.floor(f); return lerp(k[i], k[(i + 1) % 4], smooth(0, 1, f - i)); };
const temp = () => mean(yearF()) + 5 * Math.sin((hour() - 9) / 24 * 2 * Math.PI) - wx.cool;
const inHouse = () => S.scene === 'land' && Math.abs(S.x - HX) < 74, inShed = () => S.scene === 'land' && Math.abs(S.x - SX) < 36;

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
function hurt(n, why) { S.hp -= n; if (n > .012) cause = why; if (n > 3) { S.hurtT = .5; sfx.hurt(); cam.shake = Math.max(cam.shake, 5); } }
function give(k, n) { S.inv[k] += n; bits.push({ k: 'txt', s: `+${n} ${NAMES[k].toLowerCase()}`, x: S.scene === 'mine' ? S.mx * TS : S.x, y: S.scene === 'mine' ? S.my * TS - 26 : groundY(S.x) - 78, vx: 0, vy: -26, l: 1.3, m: S.scene === 'mine' }); }
const can = c => Object.entries(c).every(([k, n]) => S.inv[k] >= n), pay = c => { for (const k in c) S.inv[k] -= c[k]; };
const cost = c => Object.entries(c).map(([k, n]) => `${n} ${NAMES[k].toLowerCase()}`).join(', ');
function chips(x, y, c, n = 6, m = false) { for (let i = 0; i < n; i++) bits.push({ k: 'chip', c, x, y, vx: (rnd() - .5) * 150, vy: -rnd() * 160, l: .7, m }); }

// ---------- What the action button does here ----------
function context() {
  const i = S.inv;
  if (S.cellar) return { id: 'up', t: 'Leave cellar', d: 0, f: () => { S.cellar = false; } };
  if (S.scene === 'mine') {
    const c = Math.floor(S.mx), r = Math.floor(S.my), k = r * MW + c;
    if (r === 1 && c === 1) return { id: 'out', t: 'Climb out', d: 0, f: () => { S.scene = 'land'; S.x = MX - 50; } };
    if (!S.mine.prop[k]) return { id: 'prop' + k, t: 'Set prop', d: .6, tool: 'axe', no: i.wood < 1 && 'A prop takes 1 wood', f: () => { i.wood--; S.mine.prop[k] = 1; sfx.chop(); } };
    return null;
  }
  if (Math.abs(S.x - MX) < 36) return { id: 'mine', t: 'Enter mine', d: 0, f: () => { S.scene = 'mine'; S.mx = 1.5; S.my = 1.5; S.dig = null; once('mine', 'Push into rock to dig. Gaps wider than three tiles crack and fall: set props.'); } };
  const an = S.animals.find(a => a.dead && Math.abs(a.x - S.x) < 36);
  if (an) return { id: 'an' + an.id, t: 'Butcher', d: .9, f: () => { S.animals.splice(S.animals.indexOf(an), 1); S.stats.hunted++; give('raw', an.k === 'deer' ? 3 : 1); if (an.k === 'deer') give('hide', 1); sfx.got(); } };
  if (inHouse()) return { id: 'bench', t: 'Work-bench', d: 0, f: () => openPanel('craft') };
  const p = S.plots.find(p => Math.abs(p.x - S.x) < 30);
  if (p) {
    const id = 'p' + p.x, coming = S.storm && sim && S.storm.t < sim.peak + 12 && S.storm.t > sim.marks[1];
    if (p.k && p.hp <= 0) return { id: id + 'x', t: 'Clear', d: .5, f: () => { p.k = null; p.cov = false; } };
    if (p.k && p.g >= 1) return { id: id + 'h', t: 'Harvest', d: .6, f: () => { const c = CROPS[p.k]; give(p.k, Math.max(1, Math.round(c.give * p.hp))); S.stats.grown++; p.k = null; p.cov = false; sfx.got(); } };
    if (!p.k) return { id: id + 'n', t: 'Plant ' + S.seed, d: .8, f: () => { Object.assign(p, { k: S.seed, g: 0, hp: 1, cov: false }); if (mean(yearF()) < CROPS[S.seed].min + 1) say(`Too cold for ${S.seed} to grow well`, true); sfx.dig(); } };
    if (p.cov && !coming) return { id: id + 'u', t: 'Uncover', d: .4, f: () => { p.cov = false; } };
    if (!p.cov && !coming && p.wet < .4) return { id: id + 'w', t: 'Water', d: .6, f: () => { p.wet = 1; sfx.dig(); } };
    if (!p.cov) return { id: id + 'c', t: 'Cover', d: .5, f: () => { p.cov = true; once('cov', 'Covered crops are safe from hail, but grow slowly.'); } };
    return null;
  }
  if (inShed()) return { id: 'shed', t: 'Inspect shed', d: 0, f: () => openPanel('shed') };
  if (Math.abs(S.x - FX) < 40) return { id: 'fence', t: 'Inspect fence', d: 0, f: () => openPanel('fence') };
  const b = S.bushes.filter(b => b.n > 0 && Math.abs(b.x - S.x) < 30)[0];
  if (b) return { id: 'b' + b.x + b.n, t: 'Pick berries', d: .5, f: () => { b.n--; give('berry', 2); sfx.got(); } };
  const t = S.trees.filter(t => t.st !== 1 && Math.abs(t.x + (t.st === 2 ? 25 : 0) - S.x) < (t.st === 2 ? 46 : 28)).sort((a, c) => Math.abs(a.x - S.x) - Math.abs(c.x - S.x))[0];
  if (t) return { id: 't' + t.x + t.hp, t: 'Chop', d: t.st === 2 ? .7 : 1.1, tool: 'axe', f: () => { give('wood', 2); chips(t.x, groundY(t.x) - 20, '#c69a66'); if (--t.hp <= 0) { t.st = 1; t.t = DAY * 4; sfx.crack(); } } };
  return null;
}

// ---------- Simulation step ----------
function step(dt) {
  S.time += dt; const y = yearF(), si = seasonI(), h = hour();
  // Storm schedule: the first year is a planned introduction, later years are drawn at random.
  if (S.storm) {
    S.storm.t += dt; ensureSim();
    if (S.storm.t >= sim.len) { S.storm = null; ensureSim(); S.stats.storms++; S.nextAt = Math.max(S.time + 14, S.sched < PLAN1.length ? PLAN1[S.sched][0] : S.time + 18 + rnd() * 50 / (1 + S.time / YEAR * .5)); }
  } else if (S.time >= S.nextAt) { const p = PLAN1[S.sched++]; birth(p ? p[1] : pick(POOL[si]), !!p); }

  // Felt weather: the storm's field at this spot plus a light background breeze and drizzle.
  const st = S.storm && sample(sim, S.storm.t), f = st ? feel(st, -st.x) : null;
  const breeze = 2.5 + 2 * Math.sin(S.time * .07) + 1.4 * Math.sin(S.time * .23 + 1), dn = Math.sin(S.time * .031 + 2) + .6 * Math.sin(S.time * .083);
  const drizzle = smooth(.85, 1.35, dn) * [.26, .05, .26, .34][si] * (st ? 1 - smooth(5, 20, S.storm.t) * smooth(sim.len, sim.len - 20, S.storm.t) : 1);
  const gustN = 1 + (.16 * Math.sin(T * 2.7) + .1 * Math.sin(T * 6.1 + 1)) * smooth(6, 20, Math.abs(f?.wind || 0));
  const k = 1 - Math.exp(-dt * 2.5), to = { rain: (f?.rain || 0) + drizzle, hail: f?.hail || 0, wind: (f?.wind || 0) * gustN + breeze, torn: f?.torn || 0, cool: f?.cool || 0, over: Math.max(f?.over || 0, drizzle * 2.4), overL: Math.max(f?.overL || 0, drizzle * 2.4), overR: Math.max(f?.overR || 0, drizzle * 2.4), bolt: f?.bolt || 0 };
  for (const n in to) wx[n] += (to[n] - wx[n]) * k;
  const tp = temp(), snowing = smooth(2.5, -.5, tp), aw = Math.abs(wx.wind);
  S.snow = clamp(S.snow + dt * (wx.rain * snowing * .035 - Math.max(0, tp - 1) * .0035 - wx.rain * (1 - snowing) * .01));
  S.soak = clamp(S.soak + dt * (wx.rain * (1 - snowing) * .05 - .004));

  // Lightning
  if (rnd() < wx.bolt * dt * .85) {
    flash = 1; flashX = st.x + (rnd() - .4) * 8; const d = Math.abs(st.x);
    if (d < 6 && rnd() < .42 && !strike && S.time > 60) {
      const up = S.trees.filter(t => t.st === 0 && Math.abs(t.x - S.x) < 500), r = rnd();
      strike = { x: r < .45 && up.length ? pick(up).x : r < .52 ? HX + 52 : clamp(S.x + (rnd() - .5) * 420, 60, W - 60), t: 1.25 };
      if (S.scene === 'land' && Math.abs(strike.x - S.x) < 75 && !inHouse()) { say('Your hair stands on end. Move!', true, 'hair', 3); sfx.warn(); }
    } else thunder.push(d);
  }
  while (thunder.length) sfx.thunder(thunder.pop());
  if (strike && (strike.t -= dt) <= 0) {
    const x = strike.x; bolts.push({ x, s: rnd() * 99, l: .35 }); flash = 1.6; flashX = st?.x ?? 0; sfx.thunder(.2); cam.shake = 9;
    if (S.scene === 'land' && !S.cellar && Math.abs(x - S.x) < 58 && !inHouse()) hurt(42, 'struck by lightning');
    for (const t of S.trees) if (t.x === x) { t.st = 2; t.burn = true; t.hp = 2; }
    if (Math.abs(x - HX) < 90) { S.house.parts.chimney.hp = Math.max(0, S.house.parts.chimney.hp - .3); S.house.parts.roofR.hp = Math.max(0, S.house.parts.roofR.hp - .15); }
    strike = null;
  }

  // Buildings
  for (const [n, bx] of [['house', HX], ['shed', SX], ['fence', FX]]) for (const p of stress(S[n], wx, dt)) {
    sfx.crash(); cam.shake = Math.max(cam.shake, 8);
    const c = ['#9a6d42', '#8d9095', '#7d838c'][S[n].parts[p.id].mat], cx = bx + (p.poly[0][0] + p.poly[2][0]) / 2, cy = groundY(bx) + (p.poly[0][1] + p.poly[2][1]) / 2;
    for (let i = 0; i < 12; i++) bits.push({ k: 'plank', c, x: cx + (rnd() - .5) * 50, y: cy + (rnd() - .5) * 24, vx: wx.wind * (4 + rnd() * 9), vy: -60 - rnd() * 200, r: rnd() * 6, w: (rnd() - .5) * 14, l: 2.6 });
    say(`${PLANS[n].name}: the ${p.name.toLowerCase()} is gone`, true, n + p.id, 1);
    if (S.scene === 'land' && !S.cellar && ((n === 'house' && inHouse()) || (n === 'shed' && inShed())) && p.kind !== 'chimney') hurt(14, 'crushed by falling timber');
  }
  const hc = cover(S.house), sc = cover(S.shed), lee = integrity(S.fence);

  // Fields
  for (const p of S.plots) {
    p.wet = clamp(p.wet + dt * ((p.cov ? 0 : wx.rain * (1 - snowing) * .07) - .009));
    if (!p.k || p.hp <= 0) continue;
    const c = CROPS[p.k], w = aw * (1 - lee * .4);
    p.g = Math.min(1, p.g + dt / (c.days * DAY) * smooth(c.min - 1, c.min + 6, mean(y) + 3) * (p.wet > .08 ? 1.15 : .3) * (p.cov ? .35 : 1) * (.65 + .5 * L.day));
    let d = tp < -1 ? (p.k === 'corn' ? .02 : .003) * (p.cov ? .4 : 1) : 0;
    if (!p.cov) d += wx.hail * .055 + Math.max(0, w - 17) * (p.k === 'corn' ? .0075 : .0016) * (.3 + p.g);
    else if (w > 33 && rnd() < dt * .12) { p.cov = false; say('The wind tore a crop cover away', true, 'cover', 4); }
    p.hp = clamp(p.hp - d * dt);
  }
  // Woods
  for (const t of S.trees) {
    if (t.st === 0 && aw > 31 && rnd() < dt * (aw - 30) * .0011) { t.st = 2; t.hp = 2; sfx.crack(); }
    if (t.st === 1 && (t.t -= dt) < 0) { t.st = 0; t.hp = 3; t.burn = false; }
  }
  for (const b of S.bushes) if (b.n < 3 && si < 3 && (b.t += dt) > (si === 0 ? 55 : 32)) { b.t = 0; b.n++; }
  if (si === 3) for (const b of S.bushes) if (b.n && rnd() < dt * .02) b.n--;
  // Mine: storms overhead soak and shake the rock, and the workings flood.
  const m = S.mine; m.water = clamp(m.water + dt * (wx.rain * (1 - snowing) * .05 - .012), 0, 7);
  for (const i of creep(m, dt, wx.rain + (flash > .5 ? .6 : 0))) {
    const c = i % MW, r = i / MW | 0; if (S.scene !== 'mine') continue;
    chips((c + .5) * TS, (r + .5) * TS, '#8d7d6b', 14, true); cam.shake = 9; sfx.crash();
    if (Math.floor(S.mx) === c && Math.floor(S.my) === r) { hurt(32, 'caught in a cave-in'); m.t[i] = OPEN; } else say('Cave-in!', true, 'cave', 3);
  }

  // Animals
  const wild = S.animals.filter(a => !a.dead), menace = st && st.rain > .3 && st.x < 1 && st.x > -11;
  if (menace && wild.length) once('flee' + S.sched, 'The animals are leaving. Something is coming.');
  if (!menace && wild.length < [3, 5, 5, 2][si] && rnd() < dt * .09) {
    let x = rnd() < .5 ? 200 + rnd() * 1250 : 2720 + rnd() * 620; if (Math.abs(x - S.x) > 420) { const deer = rnd() < .42; S.animals.push({ id: S.id++, k: deer ? 'deer' : 'rabbit', stag: rnd() < .5, x, dir: rnd() < .5 ? 1 : -1, hp: deer ? 2 : 1, v: 0, ph: 0, t: 0 }); }
  }
  for (const a of S.animals) {
    if (a.dead) continue;
    const d = a.x - S.x, far = a.k === 'deer' ? 170 : 105, scared = S.scene === 'land' && !inHouse() && Math.abs(d) < far * (Math.abs(S.vx || 0) > 90 ? 1 : .6);
    if (menace) { a.v = -(a.k === 'deer' ? 190 : 140); a.gone = (a.gone || 0) + dt; }
    else if (scared || a.flee > 0) { if (scared && !(a.flee > 0)) a.flee = 1.6; a.flee -= dt; a.v = (Math.sign(d) || 1) * (a.k === 'deer' ? 215 : 165); }
    else if ((a.t -= dt) < 0) { a.t = 1 + rnd() * 3; a.v = rnd() < .45 ? (rnd() - .5) * 60 : 0; }
    a.x += a.v * dt; if (Math.abs(a.v) > 4) { a.dir = Math.sign(a.v); a.ph += dt * Math.abs(a.v) * .09; }
    if (a.x < 40 || a.x > 3420) { a.x = clamp(a.x, 40, 3420); a.v *= -1; a.flee = 0; }
  }
  S.animals = S.animals.filter(a => a.dead ? (a.rot = (a.rot || 0) + dt) < 70 : !(a.gone > 5));
  for (const a of arrows) {
    if (a.stuck) { if (S.scene === 'land' && Math.abs(a.x - S.x) < 22) { a.dead = true; S.inv.arrows++; } continue; }
    a.vy += 430 * dt; a.vx += (wx.wind * 9 - a.vx * .02) * dt; a.x += a.vx * dt; a.y += a.vy * dt;
    for (const n of S.animals) if (!n.dead && Math.abs(n.x - a.x) < (n.k === 'deer' ? 27 : 13) && a.y > groundY(n.x) - (n.k === 'deer' ? 58 : 26)) { n.hp -= S.up.bow ? 2 : 1; n.flee = 3; a.dead = true; sfx.dig(); chips(a.x, a.y, '#b24a3a', 4); if (n.hp <= 0) { n.dead = true; n.v = 0; } break; }
    if (a.y > groundY(a.x) - 2) { a.stuck = true; a.y = groundY(a.x) - 2; a.a = Math.atan2(a.vy, a.vx); }
  }
  arrows = arrows.filter(a => !a.dead && a.x > 0 && a.x < W);

  // The player
  const dx = (held.right ? 1 : 0) - (held.left ? 1 : 0), dy = (held.down ? 1 : 0) - (held.up ? 1 : 0), busy = held.act && actT > 0;
  S.tool = null;
  if (S.scene === 'mine') moveMine(dx, dy, dt);
  else if (!S.cellar) {
    const out = inHouse() ? 1 - hc.wind : inShed() ? 1 - sc.wind : 1, push = Math.sign(wx.wind) * Math.max(0, aw - 15) * 1.9 * out;
    const sp = busy || drawing ? 0 : dx * 165 * (1 - S.snow * .28) * (S.food < 1 ? .7 : 1); if (dx) S.dir = dx;
    S.vx = (S.vx || 0) + (sp + push - (S.vx || 0)) * Math.min(1, dt * 11); S.x = clamp(S.x + S.vx * dt, 50, MX + 30); S.walk = (S.walk || 0) + S.vx * dt * .075;
  }
  // Action button
  const c = context(); ctx = c;
  if (held.act && c && !c.no && !(c.id === doneKey)) {
    if (c.id !== actKey) { actKey = c.id; actT = 0; }
    const o = actT; actT += dt; if (c.tool) S.tool = c.tool; if (c.d && Math.floor(actT / .35) > Math.floor(o / .35)) (c.tool === 'axe' ? sfx.chop : sfx.dig)();
    if (actT >= c.d) { actT = 0; doneKey = c.d ? '' : c.id; c.f(); }
  } else { if (held.act && c?.no) say(c.no, true); actT = 0; actKey = ''; if (!held.act) doneKey = ''; }
  if (drawing) draw = Math.min(1, draw + dt * 1.15);

  // Body
  const inside = S.scene === 'mine' ? 'mine' : S.cellar ? 'cellar' : inHouse() ? 'house' : inShed() ? 'shed' : '';
  const dry = inside === 'mine' || inside === 'cellar' ? 1 : inside === 'house' ? hc.rain : inside === 'shed' ? sc.rain : 0, calmA = inside === 'mine' || inside === 'cellar' ? 1 : inside === 'house' ? hc.wind : inside === 'shed' ? sc.wind : 0;
  const under = S.scene === 'mine' && S.my > MH - 1 - m.water + .35;
  S.fire = Math.max(0, S.fire - dt * (1 + (1 - hc.rain) * wx.rain * 9));
  const cold = S.scene === 'mine' ? 3 : tp;
  const heat = inside === 'house' || inside === 'cellar' ? 5 * calmA + (S.fire > 0 ? 24 * (.35 + .65 * calmA) : 0) : 0;
  S.wet = clamp(S.wet + dt * (under ? .8 : wx.rain * (1 - dry) * .16 * (snowing > .5 ? .5 : 1) - (heat > 10 ? .12 : .02)));
  const felt = (inside === 'cellar' ? Math.max(cold, 8) : cold) - aw * .22 * (1 - calmA) - S.wet * 10 + (S.up.coat ? 8 : 0) + heat;
  S.warm = clamp(S.warm + dt * clamp((felt - 6) * .07, -2.3, 2.6), 0, 100);
  S.food = clamp(S.food - dt * (felt < 0 ? .42 : .33), 0, 100);
  if (S.food <= 0) hurt(1.5 * dt, 'starved'); if (S.warm <= 0) hurt(2.4 * dt, 'froze'); if (under) { hurt(2.5 * dt, 'drowned in the flooded mine'); say('The mine is flooding. Climb!', true, 'flood', 6); }
  if (S.food > 25 && S.warm > 25) S.hp = Math.min(100, S.hp + dt * (inside === 'house' ? 1.1 : .45));
  if (S.scene === 'land') {
    hurt(wx.hail * 5.5 * (1 - dry) * dt, 'battered by hail'); hurt(wx.torn * 17 * (inside === 'house' ? 1 - calmA * .85 : inside === 'cellar' ? 0 : 1) * dt, 'taken by the tornado');
    if (aw > 27 && !calmA) { hurt((aw - 27) * .16 * dt, 'hit by flying debris'); say('Get out of the wind!', true, 'wind', 9); }
    if (wx.hail > .15 && !dry) say('Hail! Find a roof', true, 'hail', 14);
  }
  S.hurtT = Math.max(0, (S.hurtT || 0) - dt);
  if (S.food < 18) say('You are starving. Eat something', true, 'food', 25); if (S.warm < 20) say('You are freezing. Get to a fire', true, 'cold', 20);
  if (inside === 'house' && S.fire <= 0 && tp < 6) say('The fire is out. Feed it at the workbench', false, 'fire', 30);

  // Day turns: food spoils, faster if the shed cannot keep the rain out. Progress saves.
  const day = Math.floor(S.time / DAY);
  if (day !== S.day) {
    if (S.day != null) { const q = S.up.cellar ? .1 : .16 + (1 - sc.rain) * .4; let lost = 0; for (const [n, r] of [['raw', 2.2], ['berry', 1.4], ['cooked', .7], ['corn', .5], ['turnip', .4]]) { const l = Math.floor(S.inv[n] * Math.min(.9, q * r) * (si === 3 ? .4 : 1) + rnd() * .5); S.inv[n] = Math.max(0, S.inv[n] - l); lost += Math.min(l, 99); } if (lost > 1) say(sc.rain < .7 ? 'Food spoiled: the shed roof leaks' : 'Some food spoiled overnight'); }
    if (day % 3 === 0) say(`${SEASONS[si]} begins`, false, 's' + day);
    S.day = day; save();
  }
  hints(st);
  if (S.time >= YEAR && !S.won) { S.won = true; openPanel('won'); }
  if (S.hp <= 0) { try { localStorage.removeItem(KEY); } catch {} openPanel('dead'); }
}
let ctx = null, doneKey = '', L = light(7);
function hints(st) {
  if (S.time > 1) once('a', 'Your field is east of the house. Plant turnips first.');
  if (S.time > 16) once('b', 'Woods lie west: timber, berries, rabbits and deer. The mine is far east.');
  if (S.storm && S.storm.t > 9) once('c', 'A cloud is building. Its life cycle shows at top right.');
  if (sim && S.storm.type !== 'pulse' && S.storm.t > sim.marks[1]) once('d' + S.storm.type, { squall: 'Squall line forming. Cover your crops and check the roof.', strong: `Strong squall. Timber fails near ${holds(0).toFixed(0)} m/s: use stone.`, supercell: 'Supercell. Hail first, then the tornado. A cellar or the mine is safest.', upscale: 'These cells are merging into something bigger.' }[S.storm.type]);
}
function moveMine(dx, dy, dt) {
  const m = S.mine; if (dx) S.dir = dx; if (!S.go) {
    const c = Math.floor(S.mx), r = Math.floor(S.my); let nc = c, nr = r; if (dy) nr += dy; else if (dx) nc += dx; const i = nr * MW + nc, t = m.t[i];
    if (nc === c && nr === r) S.dig = null;
    else if (t === OPEN) { S.go = [nc + .5, nr + .5]; S.dig = null; }
    else if (t === ROCK) { S.dig = null; }
    else {
      if (!S.dig || S.dig.i !== i) S.dig = { i, c: nc, r: nr, p: 0 };
      const o = S.dig.p; S.dig.p += dt / HARD[t] * (S.up.pick ? 1.9 : 1); S.tool = 'pick'; S.swing = (S.swing || 0) + dt;
      if (Math.floor(S.dig.p * 3) > Math.floor(o * 3)) { sfx.pick(); chips((nc + .5) * TS, (nr + .5) * TS, '#b5a796', 3, true); }
      if (S.dig.p >= 1) { m.t[i] = OPEN; m.str[i] = 0; S.dig = null; S.stats.mined++; if (t === STONE) give('stone', 1); if (t === COAL) give('coal', 1); if (t === IRON) { give('iron', 1); give('stone', 1); } }
    }
  }
  if (S.go) { const [gx, gy] = S.go, v = 4.6 * dt, ex = gx - S.mx, ey = gy - S.my, d = Math.hypot(ex, ey); S.walk = (S.walk || 0) + dt * 13; S.vx = 60; if (d <= v) { S.mx = gx; S.my = gy; S.go = null; } else { S.mx += ex / d * v; S.my += ey / d * v; } } else S.vx = 0;
}
function eat() {
  const need = 100 - S.food, have = Object.keys(FOOD).filter(k => S.inv[k] > 0); if (!have.length) return say('Nothing to eat', true, 'noeat', 2); if (need < 5) return say('You are full', false, 'full', 2);
  const k = have.find(k => FOOD[k][1] <= need + 4 && k !== 'raw') || have[have.length - 1]; S.inv[k]--; S.food = Math.min(100, S.food + FOOD[k][1]); sfx.eat(); if (k === 'raw') hurt(5, 'poisoned by raw meat');
}
const nextFood = () => { const need = 100 - S.food, h = Object.keys(FOOD).filter(k => S.inv[k] > 0); return h.find(k => FOOD[k][1] <= need + 4 && k !== 'raw') || h[h.length - 1]; };
function loose() { if (drawing && draw > .15 && S.inv.arrows > 0) { const v = 250 + 380 * draw, d = S.dir || 1; S.inv.arrows--; arrows.push({ x: S.x + d * 16, y: groundY(S.x) - 40, vx: Math.cos(aim) * v * d, vy: -Math.sin(aim) * v }); sfx.bow(); } drawing = null; draw = 0; $('bow').classList.remove('on'); }

// ---------- Drawing ----------
const drops = Array.from({ length: 230 }, () => ({ x: rnd(), y: rnd(), s: .7 + rnd() * .6 }));
function render(dt) {
  const labby = mode !== 'play' && mode !== 'panel', yr = S && !labby ? yearF() : .36, h = labby ? 15.2 : hour(), winter = smooth(12, -4, mean(yr));
  L = light(h, winter);
  const sc = fg.height / H; g.setTransform(sc, 0, 0, sc, 0, 0); g.clearRect(0, 0, vw, H);
  if (flash > 0) flash = Math.max(0, flash - dt * (flash > .5 ? 3.2 : 1.6));
  if (!labby && S.scene === 'mine') return drawMine(dt);
  let st = null, x = 0, over = null, wind = 0, tp = 20;
  if (labby) {
    if (labFor !== lab.type) { labSim = simulate(lab.type, { seed: 3 }); labFor = lab.type; }
    if (lab.play) { lab.t += dt * (mode === 'title' ? 1 : 3.2); if (lab.t > labSim.len) lab.t = mode === 'title' ? 0 : 0; }
    st = sample(labSim, lab.t); const p = shape(st); x = (mode === 'title' ? 2.2 : 0) - p.twist * 2.2 - (p.trail > 1 ? -1 : 0); wind = 3 + st.gust * .4;
    if (rnd() < st.volt * dt * .9) { flash = 1; flashX = x + (rnd() - .3) * 7; }
  } else { if (S.storm) { ensureSim(); st = sample(sim, S.storm.t); x = st.x; } over = [wx.overL, wx.over, wx.overR]; wind = wx.wind; tp = temp(); }
  const snowing = labby ? 0 : smooth(2.5, -.5, tp), dark = clamp(.35 + wx.rain * .4 + (st?.H > 11 ? .25 : 0));
  sky.draw(cssW, cssH, L, st, { dt, x, t: T, hy: mode === 'lab' ? HY + LIFT / H : HY, cam: cam.x, fair: labby ? .3 : .42 - winter * .1, over, dark, snow: snowing, wind, flash: calm ? flash * .3 : flash, flashX, pad: mode === 'lab' ? 2.6 : 0, snap: mode === 'lab' && lab.snap }); lab.snap = false;
  const target = labby ? 1900 : S.x - vw / 2 + (S.dir || 1) * 34; cam.x += (clamp(target, 0, W - vw) - cam.x) * (labby ? 1 : Math.min(1, dt * 5)); cam.shake *= Math.exp(-dt * 5);
  const cx = cam.x, pal = A.palette(yr), snow = labby ? 0 : S.snow, bend = clamp(wind / 34, -1.5, 1.5) * (1 + .12 * Math.sin(T * 5)), haze = L.hor.map(v => clamp(v) * 255);
  g.save(); if (!calm) g.translate((rnd() - .5) * cam.shake, (rnd() - .5) * cam.shake); if (mode === 'lab') { g.fillStyle = '#4a3a2b'; g.fillRect(0, H - LIFT - 2, vw, LIFT + 4); g.translate(0, -LIFT); }
  A.hills(g, vw, cx, pal, snow, haze); if (!labby || mode === 'title') {
    A.ridge(g, MX - cx, groundY(MX), snow);
  }
  A.ground(g, vw, cx, pal, snow, labby ? 0 : S.soak, bend);
  if (S && !labby) {
    const vis = (x, m = 140) => x > cx - m && x < cx + vw + m, night = 1 - L.day;
    for (const t of S.trees) if (vis(t.x)) A.tree(g, t.x - cx, t, pal, snow, bend, T);
    for (const b of S.bushes) if (vis(b.x)) A.bush(g, b.x - cx, b, pal, snow, bend);
    const food = S.inv.corn + S.inv.turnip + S.inv.berry + S.inv.raw + S.inv.cooked, fire = clamp(S.fire / 60) * (S.fire > 0 ? 1 : 0), me = () => drawMe();
    const ph = inHouse(), ps = inShed();
    if (vis(HX, 180)) A.building(g, HX - cx, groundY(HX), S.house, { fire, glow: fire * .9, t: T, snow, wind: bend, cellar: S.up.cellar, inside: ph && !S.cellar ? () => { g.save(); g.translate(-(HX - cx), -groundY(HX)); me(); g.restore(); } : null });
    if (vis(SX)) A.building(g, SX - cx, groundY(SX), S.shed, { t: T, snow, wind: bend, food, inside: ps ? () => { g.save(); g.translate(-(SX - cx), -groundY(SX)); me(); g.restore(); } : null });
    if (vis(FX)) A.building(g, FX - cx, groundY(FX), S.fence, { t: T, snow, wind: bend });
    for (const p of S.plots) if (vis(p.x)) A.plot(g, p.x - cx, groundY(p.x) + 4, p, T, bend);
    for (const a of S.animals) if (vis(a.x)) A.animal(g, a.x - cx, groundY(a.x) + 2, a, T, winter);
    if (!ph && !ps) me();
    g.strokeStyle = '#e6d6ae'; g.lineWidth = 2; for (const a of arrows) { const r = a.stuck ? a.a : Math.atan2(a.vy, a.vx); g.beginPath(); g.moveTo(a.x - cx, a.y); g.lineTo(a.x - cx - Math.cos(r) * 24, a.y - Math.sin(r) * 24); g.stroke(); }
    // Light: darken what is drawn for night and for cloud overhead
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(12,20,44,${clamp(night * .56 + wx.over * .3 * L.day)})`; g.fillRect(-20, -20, vw + 40, H + 40); if (L.gold > .05) { g.fillStyle = `rgba(255,130,60,${L.gold * .14 * (1 - wx.over)})`; g.fillRect(-20, -20, vw + 40, H + 40); } if (flash > .05) { g.fillStyle = `rgba(215,225,255,${flash * (calm ? .08 : .3)})`; g.fillRect(-20, -20, vw + 40, H + 40); }
    g.globalCompositeOperation = 'source-over';
    if (fire > 0 && vis(HX, 260)) { const q = g.createRadialGradient(HX + 40 - cx, groundY(HX) - 24, 6, HX + 40 - cx, groundY(HX) - 24, 130); q.addColorStop(0, `rgba(255,170,80,${fire * (.18 + .35 * night)})`); q.addColorStop(1, 'rgba(255,140,50,0)'); g.fillStyle = q; g.fillRect(HX - cx - 100, groundY(HX) - 160, 290, 200); }
    weatherFx(dt, snowing, cx);
    if (drawing) { const v = 250 + 380 * draw, d = S.dir || 1; g.fillStyle = 'rgba(255,255,255,.85)'; for (let i = 1; i < 15; i++) { const t = i * .07, px = S.x + d * 16 + Math.cos(aim) * v * d * t + wx.wind * 4.5 * t * t, py = groundY(S.x) - 40 - Math.sin(aim) * v * t + 215 * t * t; if (py > groundY(px)) break; g.beginPath(); g.arc(px - cx, py, 2.6 - i * .1, 0, 7); g.fill(); } }
  } else {
    if (mode === 'title') for (const t of TITLE) A.tree(g, t.x - cx, t, pal, 0, bend, T), 0;
    if (mode === 'title') A.building(g, 1900 + vw * .83 - cx, groundY(1900 + vw * .83), TH, { fire: .8, glow: 1, t: T, snow: 0, wind: bend });
    g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(12,24,44,.22)'; g.fillRect(-20, -20, vw + 40, H + 40); g.globalCompositeOperation = 'source-over';
  }
  g.restore();
}
const TH = newBuilding('house'), TITLE = [1930, 1990, 2075].map((x, i) => ({ x, s: 1 + i * .12, pine: i !== 1, st: 0 }));
function drawMe() {
  const aiming = !!drawing;
  if (S.cellar) return; A.player(g, S.x - cam.x, groundY(S.x) + 2, { v: S.vx || 0, dir: S.dir || 1, walk: S.walk || 0, hurt: S.hurtT, coat: S.up.coat, draw: aiming ? .05 + draw * .95 : 0, aim, act: held.act && actT > 0 && ctx?.d ? actT : 0, tool: S.tool, pick: S.up.pick }, T);
}
function weatherFx(dt, snowing, cx) {
  const rain = wx.rain * (1 - snowing), sn = wx.rain * snowing, wk = wx.wind;
  const roof = (sx, y) => { const x = sx + cx; return (Math.abs(x - HX) < 96 && y > groundY(HX) - 100 && S.house.parts[x < HX ? 'roofL' : 'roofR'].hp > 0) || (Math.abs(x - SX) < 46 && y > groundY(SX) - 52 && S.shed.parts.roof.hp > 0); };
  if (rain > .02) {
    const n = Math.min(drops.length, rain * 210), dx = wk * 1.05; g.strokeStyle = `rgba(205,222,235,${.32 + .2 * Math.min(1, rain)})`; g.lineWidth = 1.2; g.beginPath();
    for (let i = 0; i < n; i++) { const d = drops[i]; d.y += dt * 2.3 * d.s; d.x += dt * (wk * .055 + (d.y > 1 ? rnd() : 0)); if (d.y > 1) { d.y -= 1.05; d.x = rnd(); } d.x = (d.x % 1 + 1) % 1; const x = d.x * (vw + 60) - 30, y = d.y * 330; if (!roof(x, y)) { g.moveTo(x, y); g.lineTo(x - dx * .5, y - 15 * d.s); } } g.stroke();
    g.fillStyle = `rgba(220,235,245,${Math.min(.5, rain * .5)})`; for (let i = 0; i < rain * 26; i++) { const x = rnd() * vw; if (!roof(x, 290)) g.fillRect(x, groundY(x + cx) - 1 - rnd() * 3, 2.5, 1.4); }
  }
  if (sn > .01) { g.fillStyle = 'rgba(250,252,255,.92)'; const n = Math.min(drops.length, 30 + sn * 260); for (let i = 0; i < n; i++) { const d = drops[i]; d.y += dt * .3 * d.s; d.x += dt * (wk * .035 + Math.sin(T + i) * .02); if (d.y > 1) d.y -= 1.05; d.x = (d.x % 1 + 1) % 1; const x = d.x * (vw + 40) - 20, y = d.y * 330; if (!roof(x, y)) { g.beginPath(); g.arc(x, y, 1.3 * d.s + .5, 0, 7); g.fill(); } } }
  if (wx.hail > .05) for (let i = 0; i < wx.hail * 60 * dt * 3; i++) bits.push({ k: 'hail', x: cx + rnd() * vw, y: -10, vx: wk * 4, vy: 420 + rnd() * 160, l: 1.6 });
  if (Math.abs(wk) > 9 && rnd() < dt * Math.abs(wk) * .7) bits.push({ k: 'leaf', c: pick(['#8aa14a', '#b98a3c', '#6c5a3c']), x: cx + (wk > 0 ? -10 : vw + 10), y: 120 + rnd() * 180, vx: wk * (9 + rnd() * 7), vy: (rnd() - .5) * 70, l: 3, r: 0, w: 9 });
  // Dust wall riding the gust front
  if (wx.torn > .04) { g.fillStyle = `rgba(92,76,60,${Math.min(.5, wx.torn * .55)})`; for (let i = 0; i < 26; i++) { const a = T * 5 + i * .9, r = 40 + (i * 37 % 260); g.beginPath(); g.ellipse(vw / 2 + Math.cos(a) * r * 1.5, 300 - (i * 23 % 190) + Math.sin(a) * 9, 22 + i, 6, .1, 0, 7); g.fill(); } }
  if (strike) { const x = strike.x - cx, y = groundY(strike.x); g.strokeStyle = `rgba(255,240,140,${.5 + .5 * Math.sin(T * 30)})`; g.lineWidth = 2.5; g.beginPath(); g.ellipse(x, y, 56, 9, 0, 0, 7); g.stroke(); for (let i = 0; i < 5; i++) { const q = x - 40 + i * 20; g.beginPath(); g.moveTo(q, y); g.lineTo(q + rnd() * 6 - 3, y - 12 - rnd() * 16); g.stroke(); } }
  for (const b of bolts) { b.l -= dt; if (b.l > 0) A.bolt(g, b.x - cx + 50, -5, b.x - cx, groundY(b.x), b.s, clamp(b.l * 4)); } bolts = bolts.filter(b => b.l > 0);
  drawBits(dt, false, cx, 0);
}
function drawBits(dt, inMine, cx, cy) {
  for (const b of bits) {
    b.l -= dt; b.x += b.vx * dt; b.y += b.vy * dt; if (b.k === 'chip' || b.k === 'plank') b.vy += 480 * dt; if (!!b.m !== inMine) continue; const x = b.x - cx, y = b.y - cy, gy = inMine ? 1e9 : groundY(b.x);
    if (b.k === 'txt') { g.globalAlpha = clamp(b.l * 2); g.font = '800 14px Figtree,sans-serif'; g.textAlign = 'center'; g.fillStyle = 'rgba(10,25,32,.7)'; g.fillText(b.s, x + 1, y + 1.5); g.fillStyle = '#fff'; g.fillText(b.s, x, y); g.globalAlpha = 1; continue; }
    if (b.k === 'hail') { g.fillStyle = '#f2f8fc'; g.beginPath(); g.arc(x, y, 2.6, 0, 7); g.fill(); if (b.y > gy && b.vy > 0) { b.vy *= -.28; b.vx = (rnd() - .5) * 60; b.l = Math.min(b.l, .3); } else if (b.y < gy) b.vy += 300 * dt; continue; }
    if (b.y > gy && b.vy > 0) { b.vy *= -.3; b.vx *= .5; b.w *= .5; }
    g.save(); g.translate(x, y); g.rotate(b.r = (b.r || 0) + (b.w || 0) * dt); g.fillStyle = b.c; if (b.k === 'plank') g.fillRect(-14, -3, 28, 6); else if (b.k === 'leaf') { g.beginPath(); g.ellipse(0, 0, 4.5, 2, 0, 0, 7); g.fill(); } else g.fillRect(-2, -2, 4, 4); g.restore();
  }
  bits = bits.filter(b => b.l > 0).slice(-260);
}
function drawMine(dt) {
  const px = S.mx * TS, py = S.my * TS; cam.mx = clamp(px - vw / 2, 0, Math.max(0, MW * TS - vw)); cam.my = clamp(py - H * .56, 0, MH * TS - H + 30); cam.shake *= Math.exp(-dt * 5); const j = calm ? 0 : cam.shake;
  A.mine(g, vw, S.mine, { x: px, y: py, dig: S.dig, paint: () => { g.save(); g.translate(px, py + 20); g.scale(.6, .6); A.player(g, 0, 0, { v: S.vx || 0, dir: S.dir || 1, walk: S.walk || 0, hurt: S.hurtT, coat: S.up.coat, act: S.dig ? S.swing : held.act && actT > 0 ? actT : 0, tool: S.dig ? 'pick' : 'axe', pick: S.up.pick, draw: 0 }, T); g.restore(); } }, T, { x: cam.mx + (rnd() - .5) * j, y: cam.my + (rnd() - .5) * j });
  drawBits(dt, true, cam.mx, cam.my);
}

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
  const inv = Object.entries(S.inv).filter(([, n]) => n > 0).map(([k, n]) => `<span>${NAMES[k]} <b>${n}</b></span>`).join(''); if ($('inv')._ !== inv) $('inv').innerHTML = $('inv')._ = inv;
  const c = ctx = context(); $('act').classList.toggle('off', !c); setT($('act').firstElementChild, c ? c.t : 'Nothing here'); $('act').querySelector('circle').setAttribute('stroke-dasharray', `${c?.d && actT ? actT / c.d * 100 : 0} 100`);
  const f = nextFood(), et = f ? `<small>Eat<br>${({ cooked: 'meat', raw: 'raw', berry: 'berries' })[f] || f}</small>` : '<small>No<br>food</small>'; if ($('eat')._ !== et) $('eat').innerHTML = $('eat')._ = et;
  const x = $('extra'), near = S.scene === 'land' && S.plots.some(p => !p.k && Math.abs(p.x - S.x) < 30), ce = inHouse() && S.up.cellar && !S.cellar; x.hidden = !near && !ce; const xt = ce ? '<small>Cellar</small>' : `<small>Seed<br>${S.seed}</small>`; if (x._ !== xt) x.innerHTML = x._ = xt;
  $('bow').hidden = S.scene !== 'land' || inHouse() || S.cellar; const bt = `<small>Bow<br>${S.inv.arrows}</small>`; if (bowTxt !== bt) $('bow').innerHTML = bowTxt = bt;
  $('ud').hidden = S.scene !== 'mine';
}

// ---------- Panels ----------
let pane = '', sel = 'roofL';
const RECIPES = [
  { t: 'Feed fire: wood', c: { wood: 1 }, d: () => `Burning for ${S.fire | 0} s`, f: () => { S.fire = Math.min(240, S.fire + 40); } },
  { t: 'Feed fire: coal', c: { coal: 1 }, d: () => 'Burns three times longer', f: () => { S.fire = Math.min(240, S.fire + 120); } },
  { t: 'Cook meat', c: { raw: 1 }, d: () => S.fire > 0 ? 'Filling and safe' : 'Needs a lit fire', no: () => S.fire <= 0, f: () => { S.inv.cooked++; } },
  { t: 'Make 4 arrows', c: { wood: 1, stone: 1 }, d: () => 'For the bow', f: () => { S.inv.arrows += 4; } },
  { t: 'Hide coat', c: { hide: 2 }, up: 'coat', d: () => 'Keeps winter out' },
  { t: 'Iron pick', c: { iron: 3, wood: 2 }, up: 'pick', d: () => 'Digs twice as fast' },
  { t: 'Iron broadheads', c: { iron: 3, stone: 1 }, up: 'bow', d: () => 'One arrow drops a deer' },
  { t: 'Storm cellar', c: { stone: 10, wood: 6 }, up: 'cellar', d: () => 'Safe from tornadoes, keeps food' },
];
function openPanel(p) { pane = p; mode = 'panel'; for (const k in held) held[k] = false; drawing = null; draw = 0; $('ov').hidden = false; drawPanel(); }
function closePanel() { $('ov').hidden = true; pane = ''; if (S && S.hp > 0) mode = 'play'; }
const tabs = () => `<div class="row sp"><div class="row">${[['craft', 'Workbench'], ['house', 'House'], ['shed', 'Shed'], ['fence', 'Windbreak']].map(([k, n]) => `<button class="btn" data-pane="${k}" aria-selected="${pane === k}">${n}${k !== 'craft' && integrity(S[k]) < .995 ? ` ${Math.round(integrity(S[k]) * 100)}%` : ''}</button>`).join('')}</div><button class="btn go" data-x>Done</button></div>`;
const hue = v => v <= 0 ? '#33434b' : `hsl(${v * 125} 55% ${38 + v * 10}%)`;
function drawPanel() {
  const P = $('panel'), i = S?.inv, have = S ? `<p class="dim">You have ${cost({ wood: i.wood, stone: i.stone, coal: i.coal, iron: i.iron, hide: i.hide })}.</p>` : '';
  if (pane === 'craft') P.innerHTML = tabs() + have + `<div class="grid">${RECIPES.map((r, k) => `<button class="craft" data-r="${k}" ${(r.up && S.up[r.up]) || !can(r.c) || r.no?.() ? 'disabled' : ''}><b>${r.t}</b><small>${r.up && S.up[r.up] ? 'Done' : cost(r.c)}</small><small>${r.d()}</small></button>`).join('')}</div>`;
  else if (PLANS[pane]) {
    const pl = PLANS[pane], b = S[pane]; if (!b.parts[sel]) sel = worst(b); const pc = pl.pieces.find(p => p.id === sel), s = b.parts[sel], pts = pl.pieces.flatMap(p => p.poly), x0 = Math.min(...pts.map(p => p[0])) - 6, x1 = Math.max(...pts.map(p => p[0])) + 6, y0 = Math.min(...pts.map(p => p[1])) - 6;
    const rc = repairCost(s), next = MATS[s.mat + 1], up = next?.cost;
    P.innerHTML = tabs() + `<div class="two"><div id="plan"><svg viewBox="${x0} ${y0} ${x1 - x0} ${8 - y0}" role="group" aria-label="${pl.name} plan">${pl.pieces.map(p => `<polygon data-p="${p.id}" tabindex="0" role="button" aria-label="${p.name}, ${Math.round(b.parts[p.id].hp * 100)}%" class="${p.id === sel ? 'sel' : ''}" fill="${hue(b.parts[p.id].hp)}" points="${p.poly.map(q => q.join()).join(' ')}"/>`).join('')}</svg></div>
<div><h2>${pc.name}</h2><p>${MATS[s.mat].name}, ${s.hp <= 0 ? 'destroyed' : Math.round(s.hp * 100) + '% sound'}. ${s.hp <= 0 ? '' : `Starts to fail at ${(holds(s.mat) * Math.sqrt(.4 + .6 * s.hp)).toFixed(0)} m/s.`}${pc.on.length ? ` Rests on the ${pc.on.map(o => pl.pieces.find(p => p.id === o).name.toLowerCase()).join(' and ')}.` : ''}</p>
<div class="row"><button class="btn go" data-fix ${s.hp > .995 || !can(rc) ? 'disabled' : ''}>${s.hp <= 0 ? 'Rebuild' : 'Repair'}: ${cost(rc)}</button>${up ? `<button class="btn" data-up ${!can(up) || s.hp <= 0 ? 'disabled' : ''}>${next.name}: ${cost(up)}</button>` : ''}</div>${have}</div></div>`;
  } else if (pane === 'pause') P.innerHTML = `<div class="row sp"><h2>Paused</h2><button class="btn go" data-x>Resume</button></div><p class="dim">Progress saves each day and when you leave.</p><div class="row"><button class="btn" data-pane="howp">How to play</button><button class="btn" data-mute aria-pressed="${muted}">${muted ? 'Sound off' : 'Sound on'}</button>${document.fullscreenEnabled ? '<button class="btn" data-full>Full screen</button>' : ''}<button class="btn" data-quit>Save and quit</button></div>`;
  else if (pane === 'how' || pane === 'howp') P.innerHTML = `<div class="row sp"><h2>How to play</h2><button class="btn go" ${pane === 'howp' ? 'data-pane="pause"' : 'data-title'}>Back</button></div><div class="two" style="align-items:start"><div><p><b>Move</b> with the arrows. <b>Hold the yellow button</b> to do whatever is beside you: plant, chop, pick, butcher, cover crops.</p><p><b>Bow:</b> hold to draw, drag up or down to aim, let go to shoot. Walk up slowly in short steps. Wind bends arrows.</p><p><b>Mine:</b> push into rock to dig. Gaps over three tiles wide crack and fall unless you set props. Rain floods the bottom.</p></div><div><p><b>Storms</b> come from the west. The strip at top right shows birth, growth, maturity, weakening and remnant.</p><p><b>Buildings</b> break piece by piece. Lose a wall and its roof takes more load. Repair and upgrade at the workbench.</p><p><b>Winter:</b> bank food, coal and a hide coat before the snow.</p><p class="dim">Keyboard: arrows or WASD, Space to act, F for bow, E to eat, Esc to pause.</p></div></div>`;
  else if (pane === 'dead' || pane === 'won') { const d = Math.floor(S.time / DAY), s = S.stats, n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`; P.innerHTML = `<h2>${pane === 'won' ? 'You weathered the year' : `You were ${/^(starved|froze)$/.test(cause) ? 'lost: you ' + cause : cause}`}</h2><p>${n(d, 'day')}, ${n(s.storms, 'storm')} survived, ${n(s.hunted, 'animal')} hunted, ${n(s.grown, 'crop')} harvested, ${n(s.mined, 'tile')} mined. House ${Math.round(integrity(S.house) * 100)}% sound.</p><div class="row">${pane === 'won' ? '<button class="btn go" data-x>Start year two</button>' : '<button class="btn go" data-new>New homestead</button>'}<button class="btn" data-quit>Title</button></div>`; }
}
$('panel').addEventListener('click', e => {
  const q = e.target.closest('button,[data-p]'); if (!q || q.disabled) return; const d = q.dataset;
  if ('x' in d) return closePanel(); if ('new' in d) return begin(fresh()); if ('title' in d) { $('ov').hidden = true; mode = 'title'; return; }
  if ('quit' in d) { if (S.hp > 0) save(); return toTitle(); }
  if ('mute' in d) { muted = !muted; snd.mute(muted); } if ('full' in d) goFull();
  if (d.pane) pane = d.pane; if (d.p) sel = d.p;
  if (d.r) { const r = RECIPES[d.r]; if (can(r.c) && !r.no?.()) { pay(r.c); if (r.up) S.up[r.up] = true; r.f?.(); sfx.got(); } }
  const s = PLANS[pane] && S[pane].parts[sel];
  if ('fix' in d) { const c = repairCost(s); if (can(c)) { pay(c); s.hp = s.hp <= 0 ? .7 : Math.min(1, s.hp + .5); sfx.chop(); } }
  if ('up' in d) { const c = MATS[s.mat + 1].cost; if (can(c)) { pay(c); s.mat++; s.hp = 1; sfx.got(); } }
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
$('types').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { lab = { type: b.dataset.t, t: 0, play: true, snap: true }; } });
$('t').addEventListener('input', e => { lab.play = false; lab.t = e.target.value / 1000 * labSim.len; });
$('play').addEventListener('click', () => { lab.play = !lab.play; });
$('labx').addEventListener('click', toTitle);

// ---------- Input ----------
for (const b of document.querySelectorAll('[data-k]')) hold(b, () => { held[b.dataset.k] = true; }, () => { held[b.dataset.k] = false; });
hold($('act'), () => { held.act = true; }, () => { held.act = false; });
function hold(b, down, up, move) {
  let id = null; b.addEventListener('pointerdown', e => { e.preventDefault(); if (id !== null) return; id = e.pointerId; try { b.setPointerCapture(id); } catch {} b.classList.add('on'); down(e); });
  const end = e => { if (e.pointerId !== id) return; id = null; b.classList.remove('on'); up(e); }; b.addEventListener('pointerup', end); b.addEventListener('pointercancel', end); b.addEventListener('lostpointercapture', end); if (move) b.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); });
}
const pos = e => rot ? -e.clientX : e.clientY;
function startBow(y) { if (mode !== 'play' || S.scene !== 'land' || inHouse() || S.cellar) return; if (S.inv.arrows < 1) return say('No arrows. Make some at the workbench', true, 'noarr', 3); drawing = { y }; draw = 0; aim = .14; $('bow').classList.add('on'); }
hold($('bow'), e => startBow(pos(e)), loose, e => { if (drawing) aim = clamp(.14 + (drawing.y - pos(e)) / 130, -.35, 1.25); });
$('eat').addEventListener('pointerdown', e => { e.preventDefault(); if (mode === 'play') eat(); });
$('extra').addEventListener('pointerdown', e => { e.preventDefault(); if (inHouse() && S.up.cellar) { S.cellar = true; S.vx = 0; } else S.seed = S.seed === 'corn' ? 'turnip' : 'corn'; hud(); });
$('menuB').addEventListener('click', () => { if (mode === 'play') openPanel('pause'); });
const KEYS = { ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down', ' ': 'act' };
addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (mode === 'play') openPanel('pause'); else if (mode === 'panel' && !['dead', 'won'].includes(pane)) closePanel(); return; }
  if (mode !== 'play') return; const k = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (k) { e.preventDefault(); if (drawing && (k === 'up' || k === 'down')) aim = clamp(aim + (k === 'up' ? .07 : -.07), -.35, 1.25); else held[k] = true; }
  if (e.repeat) return; if (e.key === 'f') startBow(0); if (e.key === 'e') eat(); if (e.key === 'c' && !$('extra').hidden) $('extra').dispatchEvent(new PointerEvent('pointerdown', { cancelable: true }));
});
addEventListener('keyup', e => { const k = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (k) held[k] = false; if (e.key === 'f') loose(); });
addEventListener('contextmenu', e => e.preventDefault()); addEventListener('blur', () => { for (const k in held) held[k] = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden) { save(); snd.pause(); if (mode === 'play') openPanel('pause'); } }); addEventListener('pagehide', save); addEventListener('pointerdown', () => snd.start(), true);

// ---------- Boot ----------
const KEY = 'weather-the-year'; let muted = false, cssW = 800, cssH = 400;
function save() { if (!S || S.hp <= 0) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY)); return s?.v === 1 ? s : null; } catch { return null; } };
function goFull() { try { document.documentElement.requestFullscreen?.()?.then(() => screen.orientation?.lock?.('landscape')).catch(() => {}); } catch {} }
function begin(s) { S = s; S.go = null; S.dig = null; for (const k in said) delete said[k]; arrows = []; bits = []; bolts = []; strike = null; simKey = ''; ensureSim(); for (const k in wx) wx[k] = 0; $('title').hidden = $('lab').hidden = $('ov').hidden = true; $('hud').hidden = false; $('toast').replaceChildren(); cam.x = clamp(S.x - vw / 2, 0, W - vw); cam.shake = 0; mode = 'play'; hud(); }
function toTitle() { mode = 'title'; lab = { type: 'supercell', t: 42, play: true }; $('hud').hidden = $('lab').hidden = $('ov').hidden = true; $('title').hidden = false; $('cont').hidden = !load(); snd.weather(0, 0, 0, 0); }
$('go').addEventListener('click', () => { if (matchMedia('(pointer:coarse)').matches) goFull(); begin(fresh()); }); $('cont').addEventListener('click', () => { const s = load(); if (s) begin(s); });
$('toLab').addEventListener('click', () => { mode = 'lab'; lab = { type: 'pulse', t: 0, play: true, snap: true }; $('title').hidden = true; $('lab').hidden = false; }); $('how').addEventListener('click', () => { pane = 'how'; mode = 'title'; $('ov').hidden = false; drawPanel(); });

/** Always landscape: a phone held upright gets the whole stage turned a quarter turn. */
function fit() {
  const w = innerWidth, h = innerHeight, st = $('stage'); rot = h > w && matchMedia('(pointer:coarse)').matches; let a = rot ? h : w, b = rot ? w : h, x = 0, y = 0;
  if (!rot && a / b < 1.5) { const n = a / 1.7; y = (b - n) / 2; b = n; } else if (a / b > 2.4) { const n = b * 2.4; if (rot) y = (a - n) / 2; else x = (a - n) / 2; a = n; }
  Object.assign(st.style, { width: a + 'px', height: b + 'px', left: x + 'px', top: y + 'px', transform: rot ? `translateX(${b}px) rotate(90deg)` : 'none', fontSize: clamp(b / 25, 13.5, 26) + 'px' });
  cssW = a; cssH = b; vw = a / b * H; const d = Math.min(devicePixelRatio || 1, 2); fg.width = a * d; fg.height = b * d;
}
addEventListener('resize', fit); fit();
function frame(t) {
  const raw = t - last, dt = Math.min(.05, raw / 1000 || 0); last = t; T += dt; if (raw < 200) sky.tune(raw);
  if (mode === 'play') step(dt); render(dt);
  if ((hudT += dt) > .08) { hudT = 0; if (mode === 'play') hud(); if (mode === 'lab') labUi(); }
  if (mode === 'play') snd.weather(Math.abs(wx.wind), wx.rain * (1 - smooth(2.5, -.5, temp()) * .9), T, S.scene === 'mine' ? 1 : S.cellar ? .9 : inHouse() ? .5 : 0); else if (mode === 'panel') snd.weather(0, 0, 0, 1);
  requestAnimationFrame(frame);
}
const hot = window.claude?.hot; hot?.snapshot?.(() => (S && S.hp > 0 && (mode === 'play' || mode === 'panel') ? { S } : {}));
const boot = d => { if (d?.S) { begin(d.S); openPanel('pause'); } else toTitle(); requestAnimationFrame(frame); };
if (hot?.ready) hot.ready(boot); else boot(hot?.data);
if (location.hostname === 'localhost') window.dbg = { get S() { return S; }, step, wx, get lab() { return lab; }, set lab(v) { lab = v; }, birth, openPanel, held, RECIPES, can, pay, eat, context, hour, get sim() { return sim; }, begin, fresh };
