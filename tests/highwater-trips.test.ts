import { describe, expect, it } from 'vitest';
// @ts-ignore plain modules
import { DAY, Game } from '../public/highwater/js/village.js';
// @ts-ignore
import { Realm } from '../public/highwater/js/region.js';
// @ts-ignore
import { BUILD, LORE, unlearned } from '../public/highwater/js/defs.js';
// @ts-ignore
import { layLine, platform, railTo, siding } from '../public/highwater/js/rails.js';
// @ts-ignore
import { calm, frailOnes, sendAway } from '../public/highwater/js/trips.js';
// @ts-ignore
import { ALBUM, HEED, compose, news, paste, printing, subject } from '../public/highwater/js/press.js';
// @ts-ignore
import { hoursLeft, level, read } from '../public/highwater/js/gauge.js';

const quiet = (g: any) => { const w = g.weather; w.systems.length = 0; w.head = 9999; w.nextFront = 9999; };
const build = (seed = 5) => {
  const r = new Realm(seed), g = r.game; g.era = 6; for (const k in LORE) g.known[k] = true; quiet(g);
  const fill = () => { for (const k in g.res) g.res[k] = 400; }; fill();
  while (g.pop < 16) g.addPerson(g.hearth.x + 1, g.hearth.z + 4);
  const put = (k: string) => { const h = g.terrain.home; for (let q = 2; q < 60; q++) for (let a = 0; a < 40; a++) { fill(); const x = h.x + Math.cos((a / 40) * 6.283) * q, z = h.z + Math.sin((a / 40) * 6.283) * q; if (!g.canPlace(k, x, z).ok) continue; const b = g.place(k, x, z); b.prog = 1; return b; } throw new Error(k); };
  const run = (days: number, stop = () => false) => { for (let q = 0; q < days * DAY * 10 && !stop(); q++) { quiet(g); g.res.food = 300; g.update(0.1); r.tick(0.1 / DAY); } };
  return { r, g, put, run };
};
const railway = () => {
  const o = build(), { r, g, put } = o, st = put('station'); put('market'); put('tavern'); g.bmap = new Map(g.buildings.map((b: any) => [b.id, b]));
  for (const f of g.folk) f.rel = 0.8; let why = 'none'; for (const f of g.folk) { for (const k in g.res) g.res[k] = 900; why = layLine(g, r, 'rail', f.id); if (!why) break; }
  expect(why).toBe(''); g.lines[0].prog = 0.999; return { ...o, st, to: g.lines[0].to };
};

describe('Highwater: people on trains', () => {
  it('a station has rails at its platform, on the side it faces', () => {
    const { g, put } = build(), st = put('station'); g.bmap = new Map(g.buildings.map((b: any) => [b.id, b])); const R = siding(g, st); expect(R.length).toBe(11); expect(R.filter(Boolean).length).toBeGreaterThan(4);
    for (let rot = 0; rot < 4; rot++) { const b = { ...st, rot, w: rot % 2 ? 3 : 5, d: rot % 2 ? 5 : 3 }, p = platform(b); const inside = p.x > b.x && p.x < b.x + b.w && p.z > b.z && p.z < b.z + b.d; expect(inside).toBe(false); expect(Math.hypot(p.x - b.x - b.w / 2, p.z - b.z - b.d / 2)).toBeCloseTo(2.1, 1); }
  });
  it('a line comes in along the platform, keeps it clear, and moves when the station is turned', () => {
    const { g, st } = railway(), l = g.lines[0], near = () => { const p = platform(st, 0.62); return Math.min(...l.cells.slice(0, 4).map((i: number) => Math.hypot((i % 128) + 0.5 - p.x, ((i / 128) | 0) + 0.5 - p.z))); };
    expect(near()).toBeLessThan(1.6); const c = l.cells[1]; expect(g.occ[c]).toBeFalsy(); expect(g.canPlace('hut', (c % 128) + 0.5, ((c / 128) | 0) + 0.5).ok).toBe(false); for (const i of l.cells.slice(0, 20)) expect(g.occ[i]).toBeFalsy();
    const rot = st.rot; expect(g.turn(st)).toBe(''); expect(st.rot).not.toBe(rot); expect(near()).toBeLessThan(2.3);
  });
  it('visitors come, spend, and go home, and nobody is added to the village by them', () => {
    const { g, run } = railway(), was = g.pop; let most = 0, coin = 0; g.rng.chance = (o => (n: number) => (n === 0.14 ? false : o.call(g.rng, n)))(g.rng.chance);
    run(4, () => { most = Math.max(most, g.guests?.length || 0); coin = g.fares?.coin || 0; return (g.stats.visitors || 0) > 0 && !g.guests?.length && !g.coming; });
    expect(most).toBeGreaterThan(0); expect(coin).toBeGreaterThan(0); expect(g.stats.visitors).toBe(most); expect(g.pop).toBeLessThanOrEqual(was + 2);
  });
  it('the frail are taken away before a storm and all come home after', () => {
    const { r, g, run, to } = railway(); run(0.1); expect(railTo(g, to)).toBeTruthy(); g.people.slice(0, 5).forEach((p: any) => { p.hp = 0.45; }); g.guestT = 999; const n = frailOnes(g).length; expect(n).toBeGreaterThanOrEqual(5);
    expect(sendAway(g, r)).toBe(''); expect(sendAway(g, r)).toBeTruthy(); const ids = g.people.filter((p: any) => p.trip === g.refuge.id).map((p: any) => p.id); expect(ids.length).toBeGreaterThan(n);
    run(0.4, () => g.refuge?.phase === 'away'); expect(g.refuge.phase).toBe('away'); const gone = g.people.filter((p: any) => p.away).length; expect(gone).toBeGreaterThan(0); expect(gone).toBe(g.refuge.n);
    const back = Realm.load(JSON.parse(JSON.stringify(r.save()))); expect(back.game.refuge.n).toBe(gone); expect(back.game.people.filter((p: any) => p.away).length).toBe(gone);
    g.bell = true; run(0.5); expect(g.refuge?.phase).toBe('away'); g.bell = false; expect(calm(g)).toBe(true); run(2, () => !g.refuge); expect(g.refuge).toBeNull(); for (const id of ids) { const p = g.people.find((q: any) => q.id === id); if (p) { expect(p.away).toBe(false); expect(p.trip).toBe(0); } }
  });
  it('riding off to another settlement strands nobody', () => {
    const { r, g, run } = railway(); run(0.1); g.people.slice(0, 5).forEach((p: any) => { p.hp = 0.45; }); sendAway(g, r); run(0.4, () => g.refuge?.phase === 'away'); r.store(r.home, g); expect(g.people.some((p: any) => p.away || p.trip)).toBe(false); expect(r.home.snap.refuge).toBeNull();
  });
});

describe('Highwater: the paper and the album', () => {
  it('needs its lore, a printer and wood, and comes out once a day with the real news', () => {
    expect(unlearned(new Game(3).known, 'press')).toBeTruthy(); expect(unlearned(new Game(3).known, 'photo')).toBeTruthy(); expect(BUILD.press.lore).toBe('press');
    const { r, g, put, run } = build(), b = put('press'); g.assignJobs(); run(1.1); const none = g.paper?.n || 0; b.top = true; g.assigned = (q: any) => (q === b ? 1 : 0);
    run(3, () => (g.paper?.n || 0) >= none + 1); g.say('The dam is full. People came to look', 'good'); g.say('Ama was taken by the flood', 'bad'); const n = g.paper.n; run(1.05); expect(g.paper.n).toBe(n + 1); const e = g.paper.L.at(-1); expect(e.head).toContain('Ama was taken by the flood'); expect(e.news.join()).toContain('The dam is full'); expect(e.notes).toHaveLength(2); expect(e.notes[0]).not.toBe(e.notes[1]); expect(e.name).toContain(r.home.name);
    g.t = Math.floor(g.t) + 1.3; g.res.wood = 0; expect(printing(g, 'X')).toBeNull(); expect(b.lack).toBe('wood');
  });
  it('tells each thing once, and has something to say on a quiet day', () => {
    const { g } = build(); g.log.length = 0; expect(compose(g, 'Here', g.t - 1).head.length).toBeGreaterThan(5); for (let k = 0; k < 6; k++) g.say(`The caravan is home with ${k} wood`, 'good'); expect(news(g, g.t - 1)).toHaveLength(1);
  });
  it('people who read of a storm are hurt less by it', () => {
    const { g } = build(), p = g.people[0]; p.hp = 1; g.hurt(p, 0.1, 'hail'); const a = 1 - p.hp; p.hp = 1; g.paper = { heed: g.t + 1, L: [], n: 0 }; g.hurt(p, 0.1, 'hail'); expect((1 - p.hp) / a).toBeCloseTo(HEED, 3); p.hp = 1; g.hurt(p, 0.1, 'raid'); expect(1 - p.hp).toBeGreaterThanOrEqual(a * 0.99);
  });
  it('the photographer goes out once for each side of a storm, and the album keeps what you mark', () => {
    const { g, put } = build(), b = put('photo'); g.assigned = (q: any) => (q === b ? 1 : 0); g.t = 8.5; g.report = { type: 'gale', crest: 0, t0: 8.4 }; g.weather.now = { ...g.weather.now, stormK: 0.9, bolt: 0 }; expect(subject(g)?.why).toBeTruthy(); g.t += 0.2; expect(subject(g)).toBeNull();
    const R: any = {}; for (let k = 0; k < ALBUM + 5; k++) paste(R, { t: k, src: '', keep: k === 0 }); expect(R.album).toHaveLength(ALBUM); expect(R.album[0].t).toBe(0); expect(R.album.at(-1).t).toBe(ALBUM + 4); expect(new Set(R.album.map((q: any) => q.id)).size).toBe(ALBUM);
  });
});

describe('Highwater: the river post', () => {
  it('reads the water beside it, warns once as it rises, and marks the crest', () => {
    const { g, put } = build(), b = put('gauge'); expect(level(g, b)).toBeLessThan(0); expect(level(g, b)).toBeGreaterThan(-4); let v = -2, rang = 0; const W = { ...g.water, h: g.water.h }, T = g.terrain; void W;
    g.ring = () => { g.bell = !g.bell; rang++; }; g.danger = () => false; const said: string[] = []; g.say = (s: string) => said.push(s); const bed = T.bed, at = T.kind; let wet = -1; for (let z = b.z - 5; z <= b.z + 5; z++) for (let x = b.x - 5; x <= b.x + 5; x++) { const i = z * 128 + x; if (at[i] === 3 && (wet < 0 || bed[i] < bed[wet])) wet = i; }
    const set = (q: number) => { g.water.h.fill(0); g.water.h[wet] = Math.max(0.06, b.y + q - bed[wet]); }; delete b.v; b.rise = 0; for (; v < 0.6; v += 0.02) { set(v); g.t += 0.005; read(g, b, 0.005); if (v > -1.2 && v < -1.18) { expect(b.rise).toBeGreaterThan(2); expect(hoursLeft(b)).toBeGreaterThan(3); expect(hoursLeft(b)).toBeLessThan(14); } }
    expect(rang).toBe(1); expect(said).toHaveLength(1); for (; v > -1.5; v -= 0.02) { set(v); g.t += 0.005; read(g, b, 0.005); } expect(rang).toBe(2); expect(b.marks).toHaveLength(1); expect(b.marks[0].v).toBeGreaterThan(0.3); expect(b.rung).toBe(false);
  });
});
