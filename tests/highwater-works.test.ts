import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { Realm } from '../public/highwater/js/region.js';
// @ts-expect-error untyped module
import { codeSeed } from '../public/highwater/js/terrain.js';
// @ts-expect-error untyped module
import { SEATS, homesOf } from '../public/highwater/js/folk.js';
// @ts-expect-error untyped module
import { BUILD } from '../public/highwater/js/defs.js';
// @ts-expect-error untyped module
import { burst, lakeOf, rebuild, wants } from '../public/highwater/js/dams.js';
// @ts-expect-error untyped module
import { BANK, ahead, push, sea, seaside, skipper, wallUp } from '../public/highwater/js/coast.js';
// @ts-expect-error untyped module
import { ends, layLine, mirror, railTo, tendLines } from '../public/highwater/js/rails.js';
// @ts-expect-error untyped module
import { book, called, chronicle, festival, nicknames } from '../public/highwater/js/tales.js';
// @ts-expect-error untyped module
import { BOXES, RATE, below, depthFor, flowAt, height } from '../public/highwater/js/reaches.js';

const CALM = { wind: 12, rain: 0, cloud: 0.2, temp: 18, hail: 0, bolt: 0, snow: 0, dust: 0, glaze: 0, jam: 0, up: 0, fog: 0 };
const LORE = ['dam', 'rail', 'wire', 'steam', 'gears', 'gate'];
const rich = (g: any) => { g.era = 3; for (const k in g.res) g.res[k] = 900; for (const k of LORE) g.known[k] = true; };
const settle = (g: any, b: any) => { b.prog = 1; g.bmap = new Map(g.buildings.map((q: any) => [q.id, q])); return b; };
const put = (g: any, kind: string, x0 = g.terrain.home.x, z0 = g.terrain.home.z) => {
  rich(g); for (let r = 0; r < 60; r++) for (let a = 0; a < 32; a++) { const x = x0 + Math.cos(a / 32 * 6.283) * r, z = z0 + Math.sin(a / 32 * 6.283) * r; if (g.canPlace(kind, x, z).ok) return settle(g, g.place(kind, x, z)); } throw new Error('no room for ' + kind);
};
const run = (r: any, days: number, each?: (g: any) => void) => { for (let k = 0; k < days * DAY * 10; k++) { r.game.update(0.1); r.tick(0.1 / DAY); each?.(r.game); } };
const SHORE = codeSeed(77, 2, 45, true, 'meadow');

describe('Highwater: the villages next door', () => {
  it('really stand there, with houses for their people, whatever the seed', () => {
    for (const seed of [5, 21, 90]) { const r = new Realm(seed); let n = 0; for (const id in SEATS) { const V = r.village(id); if (!V) continue; n++; const L = r.homestead(id); expect(L.filter((b: any) => BUILD[b.kind].house).length, id).toBeGreaterThan(3); expect(homesOf(V, L)).toBeGreaterThan(V.pop * 0.6); expect(L.some((b: any) => b.kind === 'hearth')).toBe(true); } expect(n).toBeGreaterThan(1); }
  });
  it('live through weather of their own, and it shows in what they say of themselves', () => {
    const r = new Realm(5), t0 = r.village('hollin').t; run(r, 1); expect(r.village('hollin').t).toBeGreaterThan(t0 + 0.8); for (const f of r.game.folk) expect(['fine', 'flood', 'drought', 'storm']).toContain(f.mood);
  });
});

describe('Highwater: dams', () => {
  const T0 = new Game(5).terrain; let site = 0; for (let z = 70; z > 24 && !site; z--) { const g = new Game(5); rich(g); if (g.canPlace('dam', T0.riverX(z), z).ok) site = z; }
  const dammed = () => { const r = new Realm(5), g = r.game; rich(g); g.weather.demo = CALM; const f = g.canPlace('dam', g.terrain.riverX(site), site), b = settle(g, g.place('dam', g.terrain.riverX(site), site)); return { r, g, b, f }; };
  it('a lake fills behind the wall and nothing much passes until it is full; then what comes in goes out', () => {
    const { r, g, b, f } = dammed(); expect(lakeOf(g.terrain, f).n).toBeGreaterThan(300); b.want = 1; run(r, 2, q => { for (const k in q.res) q.res[k] = 400; }); expect(b.lake).toBeGreaterThan(0.6); expect(b.vol).toBeGreaterThan(300); expect(b.power).toBeGreaterThan(0.3); expect(b.over).toBe(0);
    const s = JSON.parse(JSON.stringify(g.save())), q = Game.load(s), c = q.buildings.find((x: any) => x.kind === 'dam'); expect(c.crest).toBe(b.crest);
    let was = 0, now = 0; for (let i = 0; i < g.water.h.length; i++) { was += g.water.h[i]; now += q.water.h[i]; } expect(now / was).toBeGreaterThan(0.93); expect(now / was).toBeLessThan(1.07);
    burst(g, b); expect(b.gap).toBeTruthy(); let q0 = 0, q1 = 0; run(r, 0.4, x => { q0 = Math.max(q0, x.low.q); q1 = Math.max(q1, x.low.last); }); expect(q0).toBeGreaterThan(40); expect(q1).toBeGreaterThan(15); expect(q1).toBeLessThan(q0); rich(g); expect(rebuild(g, b)).toBe(true); expect(b.gap).toBeNull();
  }, 30000);
  it('open gates let far more by than a keeper would with a low lake, and shut ones nothing', () => { expect(wants('shut', 1)).toBe(0); expect(wants('', -1)).toBeLessThan(wants('open', -1)); expect(wants('', 0.6)).toBeGreaterThan(100); });
});

describe('Highwater: the sea', () => {
  it('low air and an onshore gale pile it up; a village inland has none', () => {
    expect(push({ pressure: 975, wind: 110, dir: -Math.PI / 2 })).toBeGreaterThan(push({ pressure: 1013, wind: 10, dir: 0 }) + 1.2); const g = new Game(SHORE), i = new Game(5); expect(seaside(g)).toBe(true); expect(ahead(g).high).toBeGreaterThan(g.t - 0.1);
    sea(i, 0.01); expect(i.water.sea).toBeUndefined(); expect(i.canPlace('harbour', 60, 60).why).toMatch(/sea/);
  });
  it('the tide comes and goes, and a surge stands over the banks', () => {
    const g = new Game(SHORE); g.weather.now = { ...g.weather.now, pressure: 1013, wind: 8, dir: 0 }; let lo = 9, hi = 0; for (let k = 0; k < 200; k++) { g.t += 0.01; sea(g, 0.01); lo = Math.min(lo, g.tide.level); hi = Math.max(hi, g.tide.level); } expect(hi - lo).toBeGreaterThan(0.4); expect(hi).toBeLessThan(BANK);
    Object.assign(g.weather.now, { pressure: 965, wind: 130, dir: -Math.PI / 2 }); hi = 0; for (let k = 0; k < 100; k++) { g.t += 0.01; sea(g, 0.01); hi = Math.max(hi, g.tide.level); } expect(hi).toBeGreaterThan(BANK);
  });
  it('boats stay in when it blows, and a sea wall raises the bank', () => {
    const g = new Game(SHORE), h = put(g, 'harbour', g.terrain.riverX(100), 100); g.weather.gust = 70; expect(skipper(g, h)).toMatch(/wind/); const w = put(g, 'seawall', g.terrain.riverX(110) - 14, 110), i = w.z * 128 + w.x; wallUp(g, w); expect(g.terrain.bed[i] - g.terrain.base[i]).toBeGreaterThan(1.8); wallUp(g, w, false); expect(g.terrain.bed[i]).toBe(g.terrain.base[i]);
  });
});

describe('Highwater: railways and the telegraph', () => {
  it('a line runs to a friend, stops for deep snow, and opens again', () => {
    const r = new Realm(5), g = r.game, s = put(g, 'station'); g.weather.demo = CALM; g.people[0].job = s.id; for (const f of g.folk) f.rel = 0.8; expect(ends(g, r, 'rail').length).toBeGreaterThan(1);
    expect(layLine(g, r, 'rail', 'hollin')).toBe(''); expect(layLine(g, r, 'rail', 'hollin')).toMatch(/already/); g.t = Math.floor(g.t) + 0.5; g.weather.gust = 10; for (let k = 0; k < 400; k++) tendLines(g, 0.02, r); expect(g.lines[0].prog).toBe(1); expect(railTo(g, 'hollin')).toBeTruthy();
    g.snow = 0.9; tendLines(g, 0.01, r); expect(railTo(g, 'hollin')).toBeNull(); expect(g.lines[0].why).toMatch(/snow/); g.snow = 0; tendLines(g, 0.01, r); expect(railTo(g, 'hollin')).toBeTruthy(); mirror(g, r); expect(g.lines.length).toBe(1);
  });
});

describe('Highwater: stories and festivals', () => {
  it('only a storm that cost something is remembered, by a name, and every name is used once', () => {
    const g = new Game(5), storm = (o: object) => chronicle(g, { type: 'gale', t0: g.t, wind: 120, crest: 10, hail: 0, lost: [], names: [], dmg: 0, crop: 0, surge: 0, ...o }); expect(storm({})).toBeNull(); expect(book(g).storms.length).toBe(0); for (let k = 0; k < 6; k++) { g.t += 3; storm({ lost: ['hut', 'hut', 'mill'], names: ['Tam'] }); } expect(book(g).storms.length).toBe(6); expect(new Set(g.tales.storms.map((s: any) => s.name)).size).toBe(6); expect(book(g).days.length).toBeLessThan(3);
  });
  it('a festival lifts spirit, takes food, and is held once a year', () => {
    const g = new Game(5); while (g.pop < 14) g.addPerson(g.hearth.x + 1, g.hearth.z + 4); g.res.food = 400; g.spirit = 0.5; g.weather.now = { ...g.weather.now, ...CALM }; g.t = 48 + 7 - g.weather.flip + 0.65; while (g.dayFrac < 0.61 || g.dayFrac > 0.7) g.t += 0.02; festival(g); expect(g.fest?.name).toBe('River Day'); expect(g.spirit).toBeGreaterThan(0.6); expect(g.res.food).toBeLessThan(400); g.fest = null; expect(festival(g)).toBeFalsy();
  });
  it('people are named for what happened to them, and not all of them', () => {
    const g = new Game(5); while (g.pop < 20) g.addPerson(g.hearth.x + 1, g.hearth.z + 4); for (const p of g.people) p.log = [[g.t, 'Struck by lightning, and lived']]; for (let k = 0; k < 30; k++) { g.t += 0.5; for (const p of g.people) p.log[0][0] = g.t; nicknames(g); } const N = g.people.filter((p: any) => p.nick); expect(N.length).toBeGreaterThan(0); expect(N.length).toBeLessThan(6); expect(called(N[0])).toContain(N[0].name);
  });
});

describe('Highwater: the river outside the valley', () => {
  it('depth and flow agree, and a flood travels down it, flattening as it goes', () => {
    for (const q of [3, 12, 40, 80]) expect(flowAt(depthFor(q))).toBeCloseTo(q, 1); const g: any = { water: { volOut: 0 }, weather: { discharge: 8 }, t: 0 }; below(g); const s = RATE * 0.1 / DAY; let near = 0, far = 0, tn = 0, tf = 0;
    for (let k = 0; k < 4000; k++) { g.water.volOut += (k < 200 ? 70 : 8) * s; g.t += s / RATE; below(g); const a = height(g, 1, 2), b = height(g, 1, BOXES - 2); if (a > near) { near = a; tn = k; } if (b > far) { far = b; tf = k; } } expect(near).toBeGreaterThan(0.3); expect(far).toBeLessThan(near); expect(tf).toBeGreaterThan(tn + 40); expect(height(g, 1, 40)).toBeCloseTo(depthFor(8) - 1.6, 1);
  });
  it('neither makes nor loses water', () => {
    const g: any = { water: { volOut: 0 }, weather: { discharge: 10 }, t: 0 }, L = below(g), hold = () => L.a.reduce((s: number, v: number) => s + v * 4, 0); const was = hold(); let left = 0; for (let k = 0; k < 600; k++) { g.water.volOut += 30 * 0.5; g.t += 0.5 / RATE; below(g); left += L.last * 0.5; } expect(was + 30 * 300 - left).toBeGreaterThan(hold() * 0.93); expect(was + 30 * 300 - left).toBeLessThan(hold() * 1.07);
  });
  it('run by the game itself, it carries what the valley lets go, and stays in its bed in fair weather', () => {
    const r = new Realm(11), g = r.game; let hi = -9, q = 0; run(r, 0.6, () => { hi = Math.max(hi, height(g, 1, 0), height(g, 1, 20)); q = Math.max(q, g.low?.q ?? 0); }); expect(g.weather.discharge).toBeLessThan(25); expect(hi).toBeLessThan(0.2); expect(q).toBeLessThan(40);
  });
});
