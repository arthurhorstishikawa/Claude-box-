// Electricity. Power houses, wind turbines and sun panels feed lines that join up by themselves wherever they reach each
// other; batteries carry the surplus into the dark. What it is used for is served in order of need, so in a shortage the
// lamps go out before the pumps do. Rules only: the lines are drawn in fixtures.js.
import { BUILD } from './defs.js';
import { halfDay } from './climate.js';
import { clamp, lerp, smooth } from './util.js';

/** How far each of these carries power to buildings, and how far apart two poles can stand and still be joined. */
export const REACH = { dynamo: 24, pylon: 24, turbine: 14, solar: 14, cell: 14 }, SPAN = 36;
export const isNode = b => REACH[b.kind] !== undefined;
/** What each gives at its best, what each machine takes, and in which order they are served. */
export const GIVE = { dynamo: 8, turbine: 5, solar: 4 }, TAKES = { watertower: 1.5, coldstore: 2, radio: 1, radar: 2 }, ORDER = ['watertower', 'coldstore', 'radio', 'radar'];
/** A lamp and a fan, for each building joined; what a battery holds in a day's worth of power, and how fast it can give it back. */
export const LAMP = 0.1, FAN = 0.16, CELL = 2.5, FLOW = 5, HOT = 29;
const up = b => b.prog >= 1, mid = b => [b.x + b.w / 2, b.z + b.d / 2], apart = (a, b) => { const [x, z] = mid(a), [u, v] = mid(b); return Math.hypot(x - u, z - v); };
export const dusk = d => d > 0.7 || d < 0.24;

/** Strength of the sun on a panel, 0 to 1: the time of day, the season, cloud, dust, and snow lying on the glass. */
export function sunOn(t, lat, now, snow = 0) {
  const half = halfDay(t, lat), up = Math.cos(clamp((t % 1 - 0.53) / half * Math.PI / 2, -2.4, 2.4));
  return Math.max(0, up) * lerp(0.45, 1, smooth(0.17, 0.27, half)) * (1 - 0.82 * now.cloud) * (1 - 0.6 * Math.min(1, now.dust || 0)) * (1 - 0.7 * (now.fog || 0)) * (1 - 0.95 * smooth(0.06, 0.3, snow));
}
/** What a turbine makes of a wind: nothing in a breeze, all it can from 45 km/h, and nothing at all once it has to brake. */
export const bladeRun = (wind, furled, ice) => (furled ? 0 : Math.pow(smooth(10, 45, wind), 1.4) * (1 - smooth(0.2, 0.5, ice || 0)));
export const BRAKE = 88;

/** A step for a source, a pole or a battery. */
export function source(g, b, dt) {
  const wet = b.flood > 0.3;
  if (b.kind === 'dynamo' || b.kind === 'pylon') { lineFail(g, b, dt); b.make = b.kind === 'dynamo' && !b.down && !(b.flood > 0.1) ? GIVE.dynamo * (b.drive || 0) : 0; }
  else if (b.kind === 'turbine') { b.furl = g.weather.gust > BRAKE || (b.furl && g.weather.gust > BRAKE - 26); b.make = GIVE.turbine * bladeRun(g.millWind(b), b.furl, g.ice) * smooth(0.2, 0.7, b.hp); }
  else if (b.kind === 'solar') b.make = wet ? 0 : GIVE.solar * sunOn(g.t, g.weather.lat, g.weather.now, g.snow) * (0.15 + 0.85 * b.roof);
  else if (b.kind === 'cell') { b.make = 0; if (wet && b.charge > 0.02) { b.charge = 0; g.say('Floodwater has drained the batteries', 'bad', g.center(b)); } }
}
/** Ice and gales bring down the lines hung from power houses and poles. Free hands put them up again in fair weather. */
function lineFail(g, b, dt) {
  const gust = g.weather.gust, c = g.center(b), risk = (g.ice > 0.4 ? (g.ice - 0.4) * 9 : 0) + (gust > 82 ? (gust - 82) * 0.07 : 0) + (g.weather.twister && g.weather.twistAt(c.x, c.z) > 40 ? 40 : 0);
  if (!b.down && g.known.spark && risk > 0 && g.rng.chance(risk * dt)) { b.down = 1; if (!(g.t - (g.warned.lines ?? -9) < 0.1)) { g.warned.lines = g.t; g.say(`${g.ice > 0.4 ? 'Ice' : 'The wind'} has brought down power lines`, 'bad', c); } g.emit('changed', { b }); }
  if (b.down && gust < 58 && !(g.ice > 0.4) && !g.bell && !g.isNight) { b.down -= dt * 1.3 * Math.min(4, g.freeFolk().length); if (b.down <= 0) { b.down = 0; g.say('The power lines are up again', 'good', c); g.emit('changed', { b }); } }
}

/** Which sources, poles and batteries hang together. */
export function groups(list) {
  const L = list.filter(b => isNode(b) && up(b) && !b.down), left = new Set(L), out = [];
  for (const s of L) { if (!left.delete(s)) continue; const G = [s]; for (let k = 0; k < G.length; k++) for (const o of [...left]) if (apart(G[k], o) <= joinAt(G[k], o)) { left.delete(o); G.push(o); } out.push(G); }
  return out;
}
const POLE = k => k === 'dynamo' || k === 'pylon';
export const joinAt = (a, b) => (POLE(a.kind) && POLE(b.kind) ? SPAN : Math.max(REACH[a.kind], REACH[b.kind]));
const LIT = b => up(b) && !isNode(b) && BUILD[b.kind].resist < 400 && !['bridge', 'hive', 'sluice'].includes(b.kind) && !BUILD[b.kind].flat;

/** Share it out for one step. */
export function share(g, dt) {
  const night = dusk(g.dayFrac), hot = g.known.cool && g.weather.now.temp > HOT, done = new Set(); g.grids = [];
  for (const b of g.buildings) if (isNode(b)) b.on = false; else if (TAKES[b.kind]) b.volt = 0;
  let homes = 0, cooled = 0;
  for (const nodes of groups(g.buildings)) {
    const G = { ids: nodes.map(b => b.id), have: 0, need: 0, store: 0, room: 0, lamps: 0, lamp: 0, homes: 0, fan: 0, short: '' }, use = new Map(), cells = nodes.filter(b => b.kind === 'cell'); let feed = null;
    for (const b of nodes) { if (b.kind === 'dynamo') feed ||= b; G.have += b.make || 0; }
    for (const b of g.buildings) { if (done.has(b.id) || !LIT(b) || !nodes.some(n => apart(n, b) < REACH[n.kind])) continue; done.add(b.id); G.lamps++; if (BUILD[b.kind].house) G.homes++; if (TAKES[b.kind] && !(b.flood > 0.1) && (b.kind !== 'watertower' || wantsPump(g, b))) use.set(b, TAKES[b.kind]); }
    const cells0 = cells.reduce((s, b) => s + (b.charge || 0) * CELL, 0); let left = G.have + (dt > 0 ? Math.min(FLOW * cells.length, cells0 / Math.max(dt, 0.004)) : 0); const pay = n => { const a = Math.min(n, left); left -= a; G.need += n; return n > 0 ? a / n : 1; }, start = left;
    for (const k of ORDER) for (const [b, n] of use) if (b.kind === k) { const f = pay(n); b.volt = f; if (f < 0.6) G.short ||= BUILD[k].name.toLowerCase(); }
    if (night) { G.lamp = pay(LAMP * G.lamps); if (G.lamp < 0.5) G.short ||= 'lamps'; } if (hot) { G.fan = pay(FAN * G.homes); if (G.fan < 0.5) G.short ||= 'fans'; }
    const used = start - left, spare = G.have - used; // more made than used goes into the batteries, less comes out of them
    if (cells.length) { const to = clamp((cells0 + spare * dt * (spare > 0 ? 0.85 : 1)) / (CELL * cells.length)); for (const b of cells) b.charge = to; G.store = to; G.room = CELL * cells.length; }
    // a power house is asked for what the wind, the sun and the batteries do not cover
    const free = nodes.reduce((s, b) => s + (b.kind === 'dynamo' ? 0 : b.make || 0), 0) + (G.store > 0.15 ? FLOW * cells.length : 0), hubs = nodes.filter(b => b.kind === 'dynamo'); for (const b of hubs) b.ask = clamp(((G.need - free) + 0.3) / (GIVE.dynamo * hubs.length) * 1.15) * (G.need > free ? 1 : 0);
    const live = G.have > 0.05 || G.store > 0.01; G.live = live; if (hot) { homes += G.homes; cooled += G.homes * G.fan; }
    for (const b of nodes) { b.on = night && live && (G.lamps ? G.lamp > 0.5 : true); }
    g.grids.push(G);
  }
  for (const b of g.buildings) if (b.kind === 'dynamo' && b.down) b.ask = 0;
  const all = hot ? g.buildings.filter(b => up(b) && BUILD[b.kind].house).length : 0; g.fans = all ? cooled / all : 0;
  const cut = g.grids.find(G => G.short && G.live !== undefined && (G.have > 0 || G.room)); g.cutT = cut ? (g.cutT || 0) + dt : 0;
  if (g.cutT > 0.04 && !(g.t - (g.warned.cut ?? -9) < 1.5)) { g.warned.cut = g.t; g.stats.cuts = (g.stats.cuts || 0) + 1; const b = g.byId(cut.ids[0]); g.say(`Not enough electricity: the ${cut.short} ${cut.short === 'lamps' || cut.short === 'fans' ? 'are' : 'is'} off. ${why(g)}`, 'warn', b && g.center(b)); }
}
/** Why there is little of it just now. */
export function why(g) {
  const now = g.weather.now, W = g.buildings.filter(b => b.kind === 'turbine' && up(b)), S = g.buildings.some(b => b.kind === 'solar' && up(b));
  if (W.some(b => b.furl)) return 'The turbines are braked in this wind.'; if (W.length && g.ice > 0.3) return 'The blades are iced up.'; if (W.length && now.wind < 16) return S && now.cloud > 0.6 ? 'No wind, and no sun.' : 'There is no wind.'; if (S && g.snow > 0.15) return 'Snow lies on the panels.'; if (S && !g.isNight && now.cloud > 0.6) return 'The panels want sun.'; return '';
}
export const gridOf = (g, b) => (g.grids || []).find(G => G.ids.includes(b.id));
export const volted = b => (b.volt || 0) > 0.6;

/** Said while choosing a place: whether power lines would reach it, and what they would reach from there. */
export function joinNote(g, kind, f) {
  if (!REACH[kind] && !TAKES[kind]) return ''; const at = { kind, x: f.x, z: f.z, w: f.w, d: f.d }, S = g.buildings.filter(b => isNode(b) && up(b)), from = S.some(b => apart(b, at) <= (REACH[kind] ? joinAt(b, at) : REACH[b.kind])), n = REACH[kind] ? g.buildings.filter(b => LIT(b) && apart(b, at) < REACH[kind]).length : 0;
  const wind = kind === 'turbine' ? (s => (s > 0.12 ? ' <b>Trees would steal its wind.</b>' : ' Open to the wind.'))(g.shelterAt(f.x + 1, f.z + 1)) : '';
  return `${from ? '<b>Joins the power lines.</b>' : S.length ? 'Too far from the power lines to join them.' : REACH[kind] ? 'The first of your power lines.' : 'No power lines yet.'}${REACH[kind] ? ` Reaches ${n} building${n === 1 ? '' : 's'}.` : ''}${wind}`;
}

// ---------------------------------------------------------------- what it is for
/** Pipes freeze below this. */
export const PIPES = -9;
const wantsPump = (g, b) => (b.water || 0) < 0.97 && g.weather.now.temp > PIPES;
/** Clean water in the pipes. */
export const piped = list => list.some(b => b.kind === 'watertower' && up(b) && b.water > 0.05 && !b.iced);
export const COLD = 0.35; // a store is cold enough above this
export const chilled = list => list.some(b => b.kind === 'coldstore' && up(b) && b.cool > COLD && !(b.flood > 0.1));
export const onAir = g => g.buildings.some(b => b.kind === 'radio' && up(b) && volted(b) && g.assigned(b) > 0);
export const scope = g => g.buildings.find(b => b.kind === 'radar' && up(b) && volted(b));

/** How a tank fills and empties: pumped by a shaft or by electricity, drawn on by everyone. */
export const tank = (water, pump, mouths, temp, dt) => (temp < PIPES ? water : clamp((water || 0) + (pump * 2.6 - 0.006 * mouths) * dt));
/** How a cold store cools while it has power, and warms when it has not. */
export const chill = (cool, volt, temp, dt) => clamp((cool || 0) + (volt > 0.6 ? 3.5 : -Math.max(0.25, (temp - 2) / 16)) * dt);
/** Racks dry on a breezy, dry day, warm or freezing, and a shower undoes the day's work. */
export const airing = now => (now.rain > 0.04 || now.snow > 0.05 || now.fog > 0.4 ? 0 : (0.25 + 0.75 * smooth(4, 26, now.wind)) * (1 - 0.6 * now.cloud) * (now.temp < 1 ? 0.7 : smooth(0, 18, now.temp) * 0.6 + 0.4));
export const RACK = 90;
export function rack(b, now, food, snug, dt) {
  const v = airing(now); b.hung ||= 0; b.dried = Math.min(b.dried || 0, RACK); let got = 0; if (v > 0) { if (b.dried < RACK && food > b.dried + 15) b.hung += v * 1.5 * dt; } else if ((now.rain > 0.04 || now.snow > 0.05) && !snug) b.hung = Math.max(0, b.hung - 9 * dt);
  if (b.hung >= 1) { b.hung = 0; b.dried = Math.min(RACK, b.dried + 30); got = 1; } b.dried = Math.max(0, b.dried * (1 - 0.02 * dt)); return got;
}

/** A step for one of these buildings. True if it was one. */
export function works(g, b, dt, eff) {
  const now = g.weather.now, c = g.center(b);
  if (isNode(b)) { source(g, b, dt); return true; }
  switch (b.kind) {
    case 'dryer': if (rack(b, now, g.res.food, g.bell, dt) && (g.stats.dried = (g.stats.dried || 0) + 1) === 1) g.say('The first batch of dried food is put by', 'good', c); if (b.flood > 0.3) b.hung = 0; return true;
    case 'watertower': {
      const ice = now.temp < PIPES, dry = g.weather.discharge < 4.6 && g.wells < 0.25; if (ice && !b.iced) { b.iced = true; g.say('The water pipes have frozen', 'warn', c); } else if (b.iced && now.temp > -2) { b.iced = false; g.say('The water pipes have thawed', 'good', c); }
      b.pump = dry ? 0 : Math.max(b.drive || 0, b.volt || 0); b.dry = dry; const was = b.water || 0; b.water = tank(b.water, b.pump * eff, g.pop, now.temp, dt); if (was < 0.9 && b.water >= 0.9 && !b.told) { b.told = true; g.say('The water tower is full. Clean water runs to every door.', 'good', c); } return true;
    }
    case 'coldstore': { const was = b.cool || 0; b.cool = b.flood > 0.1 ? 0 : chill(b.cool, b.volt, now.temp, dt); if (was > COLD && b.cool <= COLD) g.say('The cold store has warmed up. Food is spoiling faster.', 'bad', c); return true; }
    case 'radio': return true;
    case 'radar': { // it sees what is there, not what might be, so nothing within its range can surprise anyone
      const live = volted(b); if (live && !b.seen) { b.seen = true; g.say('The radar is turning. Storms cannot hide from it.', 'good', c); }
      if (live) for (const s of g.weather.systems) if (!s.ghost && !s.swept && s.t0 - g.t < 0.4 && s.t0 + s.dur > g.t) { s.swept = true; g.weather.assure(s); } return true;
    }
  }
  return false;
}

/** The same trades in a settlement under a steward, where distances are left to its people. */
export function away(d, now, W, t, dt, warmth = 0) {
  const L = d.buildings.filter(up); if (!L.some(isNode) && !L.some(b => TAKES[b.kind] || b.kind === 'dryer')) return; let have = 0, need = 0; const S = sunOn(t, W.lat, now, d.snow || 0), night = dusk(t % 1), cells = L.filter(b => b.kind === 'cell');
  for (const b of L) { if (b.kind === 'dynamo') have += GIVE.dynamo * (b.drive || 0); else if (b.kind === 'turbine') have += GIVE.turbine * bladeRun(now.wind * 0.9, W.gust > BRAKE, 0); else if (b.kind === 'solar') have += GIVE.solar * S; if (TAKES[b.kind]) need += TAKES[b.kind]; if (night && LIT(b)) need += LAMP; }
  const c0 = cells.reduce((s, b) => s + (b.charge || 0) * CELL, 0), f = need ? clamp((have + Math.min(FLOW * cells.length, c0 / dt)) / need) : 0; if (cells.length) { const to = clamp((c0 + (have - need * f) * dt * 0.95) / (CELL * cells.length)); for (const b of cells) b.charge = to; }
  for (const b of L) if (TAKES[b.kind]) { b.volt = f; if (b.kind === 'watertower') b.water = tank(b.water, Math.max(f, b.drive || 0), d.people.length, now.temp, dt); if (b.kind === 'coldstore') b.cool = chill(b.cool, f, now.temp, dt); } else if (b.kind === 'dryer') rack(b, now, d.res.food, false, dt);
}
