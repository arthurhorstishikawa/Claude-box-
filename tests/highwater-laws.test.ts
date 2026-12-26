import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { BUILD, resist } from '../public/highwater/js/defs.js';
// @ts-expect-error untyped module
import { LAWS, barred, feast, has, holiday, militia, mood, restDay, vote } from '../public/highwater/js/laws.js';
// @ts-expect-error untyped module
import { lateShift } from '../public/highwater/js/engines.js';
// @ts-expect-error untyped module
import { N, idx } from '../public/highwater/js/terrain.js';

const town = (seed = 5, n = 24) => { const g = new Game(seed); g.era = 2; for (const k in g.res) g.res[k] = 300; while (g.pop < n) g.addPerson(g.hearth.x + 1, g.hearth.z + 4); g.bmap = new Map(g.buildings.map((b: any) => [b.id, b])); return g; };
const spot = (g: any, kind: string) => { const h = g.terrain.home; for (let r = 3; r < 45; r++) for (let a = 0; a < 32; a++) { const x = h.x + Math.cos(a / 32 * 6.283) * r, z = h.z + Math.sin(a / 32 * 6.283) * r; if (g.canPlace(kind, x, z).ok) return [x, z]; } throw new Error('no room for ' + kind); };
const put = (g: any, kind: string) => { const [x, z] = spot(g, kind), b = g.place(kind, x, z, 0, true); b.prog = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); return b; };
const noon = (g: any, day: number, f = 0.45) => { g.t = day + f; };

describe('Highwater: laws', () => {
  it('every law says what it gives and what it costs, and rivals name each other', () => { for (const k in LAWS) { const L = LAWS[k]; expect(L.good.length).toBeGreaterThan(10); expect(L.bad.length).toBeGreaterThan(10); if (L.not) expect(LAWS[L.not].not).toBe(k); } });
  it('a camp has none, the council sits once a day, and a law that needs lore waits for it', () => {
    const g = town(); g.era = 0; expect(g.decree('curfew')).toBeNull(); g.era = 2; expect(barred(g, 'tax')).toBe('lore'); expect(g.decree('curfew').on).toBe(true); expect(has(g, 'curfew')).toBe(true); expect(g.decree('code')).toBeNull(); g.t += 1; expect(g.decree('code').on).toBe(true); g.t += 1; expect(g.decree('curfew').on).toBe(false); expect(g.laws).toEqual(['code']);
  });
  it('every grown person votes, hunger turns them to rationing, and going against them hurts', () => {
    const g = town(); g.assignJobs(); g.res.food = 900; const full = vote(g, 'ration'), grown = full.yes + full.no; expect(grown).toBeGreaterThan(10); expect(full.no).toBeGreaterThan(full.yes); const was = g.spirit; expect(g.decree('ration').sore).toBe(true); expect(g.spirit).toBeLessThan(was);
    g.laws = []; g.res.food = 20; expect(vote(g, 'ration').yes).toBeGreaterThan(grown / 2); g.t += 1; const now = g.spirit; expect(g.decree('ration').sore).toBe(false); expect(g.spirit).toBe(now);
  });
  it('an unwelcome law is felt even where life is good', () => { const feel = (laws: string[]) => { const g = town(); g.laws = laws; for (const k of ['hall', 'tavern', 'hut', 'hut', 'hut', 'longhouse', 'longhouse', 'longhouse']) put(g, k); for (let k = 0; k < 300; k++) { g.res.food = 900; g.economy(0.03); } return g.spirit; }; expect(feel(['ration'])).toBeLessThan(feel([]) - 0.04); });
  it('passing a law lifts the one it cannot stand beside', () => { const g = town(); g.laws = ['rest']; g.decree('long'); expect(g.laws).toEqual(['long']); });
  it('rationing saves food', () => { const eat = (laws: string[]) => { const g = town(); g.laws = laws; const was = g.res.food; for (let k = 0; k < 30; k++) g.economy(0.006); return was - g.res.food; }; const a = eat([]), b = eat(['ration']); expect(b).toBeLessThan(a * 0.9); });
  it('too many laws hem people in, a hall gives room for more', () => { const g = town(); g.laws = ['curfew', 'code', 'banked', 'apart', 'open']; expect(mood(g)).toBeCloseTo(0); g.laws.push('woods'); expect(mood(g)).toBeCloseTo(-0.02); put(g, 'hall'); expect(mood(g)).toBeCloseTo(0.01); });
  it('the building code costs more and makes stronger buildings, but leaves old ones as they were', () => { const g = town(), a = put(g, 'hut'); g.laws = ['code']; expect(g.costOf('hut').wood).toBe(Math.round(BUILD.hut.cost.wood * 1.25)); const [x, z] = spot(g, 'hut'), was = g.res.wood, b = g.place('hut', x, z); expect(was - g.res.wood).toBe(g.costOf('hut').wood); expect(resist({ ...b, row: null }) - resist({ ...a, row: null })).toBe(14); });
  it('under the curfew people go in when it turns dangerous, and come out after', () => {
    const g = town(); g.assignJobs(); noon(g, 3); g.weather.gust = 20; Object.assign(g.weather.now, { hail: 0, bolt: 0, snow: 0, dust: 0, rain: 0, wind: 10, temp: 15 }); const p = g.people.find((q: any) => !q.job) || g.people[0]; p.hp = 1; expect(g.think(p).act).not.toBe('home'); g.weather.gust = 70; expect(g.think(p).act).not.toBe('home'); g.laws = ['curfew']; expect(g.think(p).act).toBe('home'); g.weather.gust = 20; expect(g.think(p).act).not.toBe('home');
  });
  it('one day in six is free, though not for those who are needed', () => { const g = town(), w = put(g, 'weaver'), h = put(g, 'healer'); const [p, q] = g.people; p.job = w.id; q.job = h.id; g.laws = ['rest']; noon(g, 4); expect(restDay(g)).toBe(false); noon(g, 5); expect(restDay(g)).toBe(true); expect(holiday(g, p)).not.toBeNull(); expect(holiday(g, q)).toBeNull(); g.res.food = 0; expect(holiday(g, p)).toBeNull(); });
  it('long days start earlier and end later', () => { const g = town(), w = put(g, 'weaver'), p = g.people[0]; p.job = w.id; noon(g, 3, 0.92); expect(lateShift(g, p)).toBe(false); g.laws = ['long']; expect(lateShift(g, p)).toBe(true); noon(g, 3, 0.97); expect(lateShift(g, p)).toBe(false); noon(g, 3, 0.15); expect(lateShift(g, p)).toBe(true); });
  it('the feast is held once a year, when there is food for it', () => { const g = town(); g.laws = ['feast']; Object.assign(g.weather.now, { rain: 0, hail: 0, bolt: 0, snow: 0, dust: 0 }); g.weather.gust = 10; g.weather.discharge = 6; while (g.season !== 2) g.t += 1; noon(g, Math.floor(g.t)); g.res.food = 10; expect(feast(g)).toBe(false); g.res.food = 900; g.spirit = 0.5; expect(feast(g)).toBe(true); expect(g.spirit).toBeCloseTo(0.7); expect(feast(g)).toBe(false); });
  it('closed gates keep wanderers out', () => { const come = (law: string) => { const g = town(5, 8); g.laws = [law]; for (let k = 0; k < 5; k++) put(g, 'hut'); g.spirit = 0.9; let n = g.pop; g.addPerson = ((f: any) => (...a: any[]) => { if (a[2] !== 'born') n++; return f.apply(g, a); })(g.addPerson); for (let k = 0; k < 900; k++) { g.res.food = 300; g.spirit = 0.9; g.t = 3.5 + k * 0.004; g.weather.now.wind = 10; g.economy(0.004); } return n; }; expect(come('closed')).toBe(8); expect(come('open')).toBeGreaterThan(8); });
  it('when everyone drills, the unposted fight too', () => { const g = town(), p = g.people.find((q: any) => !q.job); p.hp = 1; p.born = g.t - 72; g.raid = { units: [{ id: 1, side: 'foe', x: p.x + 3, z: p.z, y: 0, hp: 1 }], taken: {} }; expect(militia(g, p)).toBe(false); g.laws = ['drill']; expect(militia(g, p)).toBe(true); expect(g.think(p).act).toBe('fight'); });
  it('laws are kept in a save', () => { const g = town(); g.laws = ['woods', 'rest']; g.council = 4; const d = Game.load(JSON.parse(JSON.stringify(g.save()))); expect(d.laws).toEqual(['woods', 'rest']); expect(d.council).toBe(4); });
  it('a building shut in on every side is known to be out of reach without a search', () => {
    const g = town(), T = g.terrain, h = T.home; let at: number[] | null = null; for (let z = h.z - 25; z < h.z + 25 && !at; z++) for (let x = h.x - 25; x < h.x + 25 && !at; x++) { let ok = x > 6 && z > 6 && x < N - 10 && z < N - 10; for (let b = -3; b < 7 && ok; b++) for (let a = -3; a < 7 && ok; a++) { const i = idx(x + a, z + b); ok = !g.occ[i] && g.water.h[i] < 0.01 && Math.abs(T.bed[i] - T.bed[idx(x, z)]) < 0.3; } if (ok) at = [x, z]; } expect(at).not.toBeNull(); const [x, z] = at!;
    const b = g.place('hut', x + 1, z + 1, 0, true); b.prog = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); const s = idx(x - 3, z - 3), t = idx(b.x + 1, b.z + 1); g._patch = null; expect(g.linked(s, t)).toBe(true); expect(g.findPath(x - 2.5, z - 2.5, b.x + 1, b.z + 1, b.id)).not.toBeNull();
    for (let c = b.z - 1; c <= b.z + b.d; c++) for (let a = b.x - 1; a <= b.x + b.w; a++) { const side = (a < b.x || a >= b.x + b.w) !== (c < b.z || c >= b.z + b.d); if (side) T.bed[idx(a, c)] += 4; } g._patch = null; expect(g.linked(s, t)).toBe(false); // the corners are open, but nobody can squeeze round a corner
  });
});
