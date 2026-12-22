// Storm life-cycle model.
//
// A storm is not a set of animations. Each one is a small system of differential equations
// (updraft, cloud, rain, downdraft, cold pool, anvil, rotation) driven by its environment. A
// pulse storm dies young because its rain falls back through its own updraft; a squall line
// lives because its cold pool keeps lifting fresh air; a supercell lives because strong shear
// keeps rain and updraft apart. Everything drawn or felt is a continuous function of the
// state, so birth, maturity and decay blend into each other without scene changes.
//
// Units: km, m/s, and "storm seconds" (one second of play, roughly 40 s of a real storm).

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// W: updraft the instability can support. EL: height where rising air stops. shear: wind change
// with height. srh: low-level spin available (0..1). fresh: how well the storm finds new air.
// line: how linear its forcing is. V: travel speed. wide: tower half width.
const ENV = {
  pulse:     { W: 26, EL: 11,   shear: 4,  srh: 0,   fresh: 0,  line: 0, V: .05, wide: 3.1 },
  squall:    { W: 30, EL: 11.5, shear: 15, srh: .05, fresh: 1,  line: 1, V: .27, wide: 3 },
  strong:    { W: 39, EL: 13.2, shear: 21, srh: .15, fresh: 1,  line: 1, V: .36, wide: 3.5 },
  supercell: { W: 47, EL: 14.6, shear: 32, srh: 1,   fresh: 1,  line: 0, V: .23, wide: 4.6 },
};
const dead = e => ({ ...e, W: 4, fresh: 0, srh: 0 });
const youth = (e, W = .8) => ({ ...e, W: e.W * W, V: .1, line: 0 });

export const TYPES = {
  pulse: {
    name: 'Summer pulse', keys: [[0, ENV.pulse], [34, ENV.pulse], [48, dead(ENV.pulse)]], len: 95,
    why: 'Weak wind shear. Rain falls straight back through the updraft and smothers it.',
  },
  squall: {
    name: 'Squall line', keys: [[0, youth(ENV.squall)], [28, ENV.squall], [80, ENV.squall], [98, dead(ENV.squall)]], len: 165,
    why: 'Cells merge along their shared cold pool, which keeps lifting fresh air at the front.',
  },
  strong: {
    name: 'Strong squall', keys: [[0, youth(ENV.strong)], [26, ENV.strong], [88, ENV.strong], [106, dead(ENV.strong)]], len: 175,
    why: 'More fuel and shear. A deep cold pool drives a bowing shelf cloud and ruinous gusts.',
  },
  supercell: {
    name: 'Supercell', keys: [[0, youth(ENV.supercell)], [24, ENV.supercell], [96, ENV.supercell], [114, dead(ENV.supercell)]], len: 180,
    why: 'Strong shear tilts the storm, so rain never chokes the updraft, and the updraft spins.',
  },
  upscale: {
    name: 'Growing complex', keys: [[0, { ...ENV.pulse, fresh: .7, V: .1 }], [30, ENV.squall], [55, ENV.squall], [75, ENV.strong], [105, ENV.strong], [122, dead(ENV.strong)]], len: 190,
    why: 'One pulse storm organises into a squall line, then a strong one, as the wind shear rises.',
  },
};

/** Environment at time t: smooth interpolation between keyframes. */
export function envAt(type, t, cold = 0) {
  const k = TYPES[type].keys;
  let i = 0;
  while (i < k.length - 1 && t > k[i + 1][0]) i++;
  const a = k[i], b = k[Math.min(i + 1, k.length - 1)];
  const u = a === b ? 0 : smooth(a[0], b[0], t);
  const e = {};
  for (const n in a[1]) e[n] = lerp(a[1][n], b[1][n], u);
  e.W *= 1 - .4 * cold; e.EL *= 1 - .28 * cold; e.srh *= 1 - cold;
  return e;
}

const VARS = ['w', 'fuel', 'H', 'body', 'wide', 'q', 'rain', 'reach', 'down', 'pool', 'front', 'anvil', 'av', 'ice', 'line', 'meso', 'funnel', 'hail', 'volt', 'erode', 'rise', 'spin', 'x'];
const DT = .05, REC = 5; // integrate at 20 Hz, record at 4 Hz
export const BASE = 2.7;  // cloud base; heights below it are drawn stretched so rain shafts read

/** Integrate one storm from first cumulus to last wisp. Returns a sampled trajectory. */
export function simulate(type, { seed = 1, cold = 0, miss = 0 } = {}) {
  const T = TYPES[type], n = Math.ceil(T.len / DT);
  const s = { w: 1, fuel: 1, H: BASE + .6, body: 0, wide: .7, q: 0, rain: 0, reach: 0, down: 0, pool: 0, front: 0, anvil: 0, av: 0, ice: 0, line: 0, meso: 0, funnel: 0, hail: 0, volt: 0, erode: 0, rise: 0, spin: 0, x: 0 };
  const frames = [];
  for (let i = 0; i <= n; i++) {
    const t = i * DT, e = envAt(type, t, cold);
    if (i % REC === 0) frames.push(VARS.map(v => s[v]));
    const v = clamp(s.w / 40);
    // Share of the rain that lands in the updraft: near 1 without shear, near 0 with a lot.
    const choke = Math.exp(-((e.shear / 13) ** 2)) * clamp(s.down * 1.7);
    const lift = smooth(0, 9, t);
    s.fuel += DT * (-.034 * v * 2.2 * (1 - e.fresh * .75) * s.fuel + e.fresh * .12 * (1 - s.fuel));
    const target = e.W * lift * smooth(0, .75, s.fuel) * (1 - choke);
    s.w += DT * (target - s.w) / (target > s.w ? 5 : 7);
    s.rise += DT * s.w * .011;

    const up = clamp(s.w / 24);
    const Heq = BASE + (e.EL - BASE) * Math.min(1.12, up * .55 + clamp(s.w / 38) * .57);
    if (Heq > s.H) s.H += DT * (Heq - s.H) * .17;
    else s.H += DT * (Heq - s.H) * .012;
    const alive = smooth(1.5, 9, s.w);
    s.body += DT * (alive - s.body) / (alive > s.body ? 5 : 16);
    s.erode += DT * ((1 - alive) * smooth(18, 34, t) - s.erode) / 12;
    s.wide += DT * (e.wide * lerp(.45, 1, up) - s.wide) / 9;
    s.ice += DT * (smooth(BASE + 3.5, BASE + 7, s.H) - s.ice) / 10;

    // Water: condensed by the updraft, held up by it, then falling.
    s.q += DT * (v * 1.5 * smooth(5, 8, s.H + cold * 2.5) - s.q * .16) * .8;
    const held = 1 - .45 * clamp((s.w - 15) / 30);
    s.rain += DT * (clamp(s.q * .21 * held, 0, 1.4) - s.rain) / 5;
    s.reach += DT * (smooth(.04, .25, s.rain) - s.reach) / 5;
    s.hail += DT * (clamp((s.w - 27) / 17) * clamp(s.q * .3) * (1 - cold) - s.hail) / 5;
    s.down += DT * (s.rain * .85 - s.down) / 5;
    s.pool += DT * (s.down * (2 + e.line * 1.7 + e.shear * .045) - s.pool * .11);
    s.front += DT * (s.pool * .11 - s.front) / 20;

    // Outflow at the storm top spreads the anvil; ice sublimates slowly.
    const top = smooth(BASE + 4, e.EL * .95, s.H);
    s.anvil += DT * (top * up * (.13 + e.shear * .006) * (1 - s.anvil / 15) - s.anvil * .004);
    s.av += DT * (top * up - s.av) / (top * up > s.av ? 9 : 30);

    s.line += DT * (e.line * smooth(5, 14, s.pool) - s.line) / 11;
    // Rotation is stretched by the updraft, then choked once the cold pool wraps around it.
    s.meso += DT * (e.srh * v * (1 - s.meso) * .075 - s.meso * .03);
    const touch = smooth(.48, .62, s.meso) * smooth(.3, .55, s.down) * smooth(8, 16, s.pool) * (1 - smooth(2.2, 2.75, s.front));
    s.funnel += DT * (touch - s.funnel) / 5;
    s.spin += DT * s.meso * .3;
    s.volt += DT * (clamp((s.H - 5.5) / 9) ** 2 * up * clamp(s.q * .5) * (1 - .8 * cold) - s.volt) / 4;
    s.x += DT * e.V * (.25 + .75 * smooth(0, 22, t));
  }
  const out = { type, seed, cold, len: T.len, frames, x0: 0, marks: null };

  // Life-cycle boundaries are read off the solution, never scripted.
  const col = k => { const j = VARS.indexOf(k); return frames.map(f => f[j]); };
  const w = col('w'), r = col('rain'), b = col('body');
  const wm = Math.max(...w), rm = Math.max(...r), iw = w.indexOf(wm);
  const tGrow = w.findIndex(v => v > wm * .38), tMat = r.findIndex(v => v > rm * .5);
  let tWeak = frames.length - 1; while (tWeak > iw && w[tWeak] < wm * .5) tWeak--;
  let tRem = frames.length - 1; while (tRem > tWeak && b[tRem] < .3) tRem--;
  out.marks = [0, tGrow, tMat, Math.max(tMat + 4, tWeak), tRem, frames.length - 1].map(i => i * DT * REC);

  // Aim: put the worst part of the storm over the homestead (plus a miss distance).
  const key = type === 'supercell' && !cold ? col('funnel') : r;
  let peak = key.indexOf(Math.max(...key));
  if (key === r && TYPES[type].keys.length > 3) peak = Math.round(lerp(tMat, tWeak, .62));
  out.x0 = -frames[peak][VARS.indexOf('x')] + (type === 'supercell' ? 1.6 : 0) + miss;
  out.peak = peak * DT * REC;
  return out;
}

export const STAGES = ['Birth', 'Growth', 'Mature', 'Weakening', 'Remnant'];
export const stageAt = (sim, t) => { let i = 0; while (i < 4 && t >= sim.marks[i + 1]) i++; return i; };

/** State at any time, interpolated between recorded frames. */
export function sample(sim, t) {
  const f = clamp(t / (DT * REC), 0, sim.frames.length - 1), i = Math.floor(f), u = f - i;
  const a = sim.frames[i], b = sim.frames[Math.min(i + 1, sim.frames.length - 1)], s = {};
  VARS.forEach((v, j) => { s[v] = lerp(a[j], b[j], u); });
  // Ease the first and last moments so a storm enters and leaves at exactly nothing.
  const k = smooth(0, 4, t) * (1 - smooth(sim.len - 10, sim.len, t));
  for (const v of ['body', 'av', 'rain', 'pool', 'funnel', 'hail', 'volt']) s[v] *= k;
  s.x += sim.x0; s.t = t; s.cold = sim.cold; s.seed = sim.seed;
  s.gust = s.pool * (.62 + .22 * s.line) + s.w * .1 * s.body;
  return s;
}

/** Geometry shared by the sky shader and the felt weather. Positions are km from the storm. */
export function shape(s) {
  const L = s.line, m = smooth(.15, .6, s.meso);
  return {
    tilt: lerp(.25, .6, Math.max(L * .5, m)) * (.4 + .6 * smooth(4, 14, s.H)),
    fwd: .8 + s.anvil * lerp(.75, 1.15, m), back: .8 + s.anvil * lerp(.75, L > m ? 1.25 : .45, Math.max(L, m)),
    rainX: lerp(lerp(0, 1.2, L), 4.6, m), rainW: lerp(lerp(1.7, 2.6, L), 3.3, m),
    trail: L * smooth(.2, .8, s.reach) * 12,
    lead: lerp(1.5, 3.4, L) + s.front * (1 - m * .6),
    shelf: L * smooth(9, 22, s.pool) * smooth(.15, .7, s.body), wall: smooth(.35, .62, s.meso) * s.body,
    twist: m, wallX: -1.3, tornX: -1.6,
  };
}

const g = (x, w) => Math.exp(-((x / w) ** 2));

/** Weather felt u km from the storm centre (positive: the storm is still coming). */
export function feel(s, u) {
  const p = shape(s), one = Math.max(s.line, p.twist);
  const strat = p.trail > .1 ? smooth(-p.trail - 2, -p.trail + 3, u) * smooth(p.rainX + 1, p.rainX - 3, u) * .33 : 0;
  const rain = s.rain * s.reach * clamp(g(u - p.rainX, p.rainW) + strat);
  const hail = s.hail * g(u - lerp(p.rainX, 1.7, p.twist), 1.5);
  // The gust front: calm inflow toward the storm ahead of it, cold outflow behind it.
  const behind = smooth(p.lead + .5, p.lead - .7, u) * lerp(smooth(-p.lead - .5, -p.lead + .7, u), Math.exp(Math.min(0, u) / 7), one);
  const dir = lerp(Math.tanh(u / .8), 1, one);
  const inflow = -Math.sign(u) * s.w * .16 * g(Math.abs(u) - p.lead - 2.5, 3) * s.body * (1 - behind);
  const torn = s.funnel * g(u - p.tornX, .75);
  const wind = s.gust * behind * dir + inflow + torn * 72 * Math.tanh((u - p.tornX) * 4 + .3);
  const near = Math.max(p.rainW + p.lead * .7, s.wide * 1.25);
  const over = at => clamp(Math.max(s.body, s.rain) * smooth(near + 3.5, near - 1, at) * Math.max(smooth(-near - 3.5, -near + 1, at), s.line * smooth(-p.trail - 4, -p.trail + 2, at) * s.av));
  return { rain, hail, wind, torn, cool: s.pool * .2 * behind, over: over(u), overL: over(u - 4), overR: over(u + 4), bolt: s.volt * g(u - p.rainX * .5, 6 + p.trail * .3) };
}
