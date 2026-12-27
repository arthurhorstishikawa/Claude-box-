import { describe, expect, it } from 'vitest';
// The game is plain JavaScript served straight from public/, so it carries no type declarations.
// @ts-expect-error untyped module
import { Water } from '../public/highwater/js/water.js';
// @ts-expect-error untyped module
import { mean, newBook, note, outlook, whole } from '../public/highwater/js/almanac.js';
// @ts-expect-error untyped module
import { Weather, YEAR, seasonOf } from '../public/highwater/js/weather.js';
// @ts-expect-error untyped module
import { Game } from '../public/highwater/js/village.js';
// @ts-expect-error untyped module
import { N, idx } from '../public/highwater/js/terrain.js';

const flat = (n: number, f: (x: number, z: number) => number) => {
  const b = new Float32Array(n * n);
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) b[z * n + x] = f(x, z);
  return b;
};

describe('Highwater flood solver', () => {
  it('conserves water exactly while a dam break sloshes round a closed basin', () => {
    const n = 32, w = new Water(n, flat(n, (_x, z) => (z === n - 1 ? 50 : 0)));
    w.infiltrate = false;
    for (let z = 0; z < 16; z++) for (let x = 0; x < 10; x++) w.h[z * n + x] = 2;
    const v0 = w.volume();
    w.advance(60, 5000);
    expect(w.volume()).toBeCloseTo(v0, 1);
    expect(Math.min(...w.h)).toBeGreaterThanOrEqual(0);
  });

  it('leaves a still lake over uneven ground perfectly still', () => {
    const n = 32, bed = flat(n, (x, z) => (z === n - 1 ? 50 : Math.sin(x * 0.7) * 0.6 + Math.cos(z * 0.5) * 0.5));
    const w = new Water(n, bed); w.infiltrate = false;
    for (let i = 0; i < n * n; i++) w.h[i] = Math.max(0, 2 - bed[i]);
    w.advance(40, 5000);
    let v = 0; for (let i = 0; i < n * n; i++) v = Math.max(v, w.speed(i));
    expect(v).toBeLessThan(1e-3);
  });

  it('a sound levee keeps the far side dry, an overtopped one erodes and breaches', () => {
    // A river held at a fixed stage against a 1.5-high bank, with low ground behind it.
    const run = (stage: number) => {
      const n = 32, w = new Water(n, flat(n, (x, z) => (z === n - 1 ? 50 : x > 16 ? -6 : 0))); w.infiltrate = false;
      const cells: number[] = [];
      for (let z = 0; z < n - 1; z++) { const i = z * n + 16; w.levee[i] = 1.5; w.leveeHp[i] = 1; w.bed[i] += 1.5; cells.push(i); }
      w.leveeCells = cells;
      for (let t = 0; t < 120; t++) {
        for (let z = 0; z < n - 1; z++) for (let x = 0; x < 16; x++) w.h[z * n + x] = stage;
        w.touch?.(); w.advance(1, 500);
      }
      return { dry: w.h[10 * n + 25] as number, breaches: w.breaches.length as number };
    };
    const low = run(1.0), high = run(2.0);
    expect(low.dry).toBe(0); expect(low.breaches).toBe(0);
    expect(high.dry).toBeGreaterThan(0.2); expect(high.breaches).toBeGreaterThan(0);
  });

  it('rough woodland holds the flood front back', () => {
    const front = (rough: number) => {
      const n = 48, w = new Water(n, flat(n, x => (47 - x) * 0.02)); w.infiltrate = false; w.rough.fill(rough);
      for (let z = 0; z < n; z++) for (let x = 0; x < 8; x++) w.h[z * n + x] = 1.5;
      w.advance(10, 5000);
      let f = 0; for (let x = 0; x < n; x++) if (w.h[20 * n + x] > 0.05) f = x;
      return f;
    };
    expect(front(0.2)).toBeLessThan(front(0.05));
  });
});

describe('Highwater weather', () => {
  it('rain upstream raises the river, with a lag', () => {
    const w = new Weather(5);
    let peakRain = 0, tRain = 0, peakQ = 0, tQ = 0;
    for (let t = 4.6; t < 7; t += 0.01) { const s = w.update(t, 0.01, t * 55); if (s.up > peakRain) { peakRain = s.up; tRain = t; } if (w.discharge > peakQ) { peakQ = w.discharge; tQ = t; } }
    expect(peakQ).toBeGreaterThan(28); expect(tQ).toBeGreaterThan(tRain);
  });
  it('better watchers see further and miss by less', () => {
    const w = new Weather(9);
    expect(w.warnings(2.6, 3).length).toBeGreaterThan(w.warnings(2.6, 0).length);
    const s = { t0: 3, eT: 1, eP: 1 };
    expect(w.warp(2.5, 3)(s).shift).toBeLessThan(w.warp(2.5, 0)(s).shift);
  });
  it('forecasts go wrong: some storms never come, some change kind, and the stated odds are fair', () => {
    let ghosts = 0, swapped = 0, said = 0, right = 0, n = 0; const kinds = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const w = new Weather(seed); const seen = new Set<number>();
      for (let t = 7; t < 70; t += 0.25) {
        w.ensure(t);
        for (const s of w.systems) if (!s.ghost) kinds.add(s.type);
        for (const u of w.warnings(t, 1)) {
          if (u.on || u.eta < 0.7 || seen.has(u.s.id)) continue;
          seen.add(u.s.id); n++; said += u.chance; if (u.s.ghost) ghosts++; else if (u.as !== u.s.type) swapped++; else right++;
        }
      }
    }
    expect(ghosts / n).toBeGreaterThan(0.06); expect(swapped / n).toBeGreaterThan(0.1);
    expect(Math.abs(right / n - said / n)).toBeLessThan(0.12);
    for (const k of ['squall', 'icestorm', 'dust', 'icejam']) expect(kinds.has(k), k).toBe(true);
  });
  it('storms have causes: dust needs parched ground, ice storms need near-freezing air, twisters are rare', () => {
    let years = 0, twisters = 0, dusty = 0, desertDust = 0, plainDust = 0, desert = 0, plain = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const w = new Weather(seed), seen = new Set<number>(); if (w.arid) desert += 10; else plain += 10;
      for (let t = 0; t < YEAR * 10; t += 0.05) {
        const now = w.update(t, 0.05, t * 55);
        if (now.dust > 0.2) { dusty++; if (w.dryness < 0.25) throw new Error(`dust over damp ground, seed ${seed} day ${t}`); }
        for (const s of w.systems) {
          if (s.ghost || seen.has(s.id) || s.t0 > t) continue;
          seen.add(s.id);
          if (s.type === 'twister') { twisters++; expect(s.t0).toBeGreaterThan(YEAR); expect(seasonOf(s.t0)).not.toBe(3); }
          const warm = { squall: 16, thunder: 13, hail: 16, twister: 18 }[s.type as string];
          if (warm && s.t0 > 7) { // the first days are scripted
            expect(w.airTemp(s.t0), `${s.type} on day ${s.t0}`).toBeGreaterThanOrEqual(warm);
            const hour = (s.t0 + s.dur / 2) % 1; expect(hour).toBeGreaterThan(0.5); expect(hour).toBeLessThan(0.82);
          }
          if (s.t0 > 7) { expect(w.plausible(s.type, s.t0), `${s.type} at ${w.airTemp(s.t0)}C`).toBe(true); expect(w.plausible(s.alt, s.t0), `guess of ${s.alt} for ${s.type}`).toBe(true); }
          if (['blizzard', 'snow', 'icestorm'].includes(s.type)) expect(w.airTemp(s.t0)).toBeLessThan(3.01);
          if (s.type === 'icestorm') expect(Math.abs(w.baseTemp(s.t0))).toBeLessThan(6);
          if (s.type === 'dust' || s.front > 0.2) { if (w.arid) desertDust++; else plainDust++; }
        }
      }
      years += 10;
    }
    expect(dusty).toBeGreaterThan(0); expect(twisters).toBeGreaterThan(0);
    expect(twisters / years).toBeLessThan(0.2);
    expect(desertDust / desert).toBeGreaterThan(2 * plainDust / plain);
  });
  it('summer heat builds past 30C and breaks in a violent storm that sends the temperature crashing', () => {
    let n = 0, hot = 0, squalls35 = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const w = new Weather(seed), seen = new Set<number>();
      for (let t = 7; t < YEAR * 6; t += 0.25) {
        w.ensure(t);
        for (const s of w.systems) if (s.breaks && !seen.has(s.id)) {
          seen.add(s.id); n++; expect(seasonOf(s.t0) === 1 || seasonOf(s.t0) === 2).toBe(true);
          const before = w.sample(s.t0).temp, during = Math.min(w.sample(s.t0 + s.dur * 0.5).temp, w.sample(s.t0 + s.dur).temp);
          if (before > 30) hot++; if (before >= 35 && s.type === 'squall') squalls35++;
          expect(before - during).toBeGreaterThan(6);
        }
      }
    }
    expect(n).toBeGreaterThan(40); expect(hot / n).toBeGreaterThan(0.6); expect(squalls35).toBeGreaterThan(5);
  });
  it('some years run hotter than others, without sudden jumps, and hot summers bring more heat', () => {
    const cool: number[] = [], hot: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const w = new Weather(seed); let hi = -99, year = 1;
      for (let t = 0; t < YEAR * 9; t += 0.05) {
        expect(Math.abs(w.baseTemp(t + 0.05) - w.baseTemp(t))).toBeLessThan(0.35);
        const v = w.update(t, 0.05, t * 55).temp;
        if (Math.floor(t / YEAR) !== year) { const a = w.yearHeat(year); if (a > 2) hot.push(hi); if (a < -2) cool.push(hi); hi = -99; year = Math.floor(t / YEAR); }
        hi = Math.max(hi, v); expect(v).toBeLessThan(w.extremeNow(t) ? 51 : 45);
      }
    }
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    expect(hot.length).toBeGreaterThan(15); expect(cool.length).toBeGreaterThan(15);
    expect(avg(hot) - avg(cool)).toBeGreaterThan(5);
  });
  it('the weather book keeps true highs, lows and records, and its outlook gets better with years', () => {
    const w = new Weather(3), b = newBook(1.28); let hi = -99, lo = 99, gust = 0, told = 0;
    for (let t = 1.28; t < YEAR * 5; t += 0.02) {
      const n = w.update(t, 0.02, t * 55); for (const e of note(b, t, 0.02, n, w.gust, w.discharge)) { expect(e.text).not.toMatch(/NaN|undefined/); if (e.kind === 'record') { told++; expect(t).toBeGreaterThan(YEAR); } }
      hi = Math.max(hi, n.temp); lo = Math.min(lo, n.temp); gust = Math.max(gust, w.gust);
    }
    expect(b.rec.hot.v).toBeCloseTo(hi, 0); expect(-b.rec.cold.v).toBeCloseTo(lo, 0); expect(b.rec.gust.v).toBeCloseTo(gust, 0);
    expect(told).toBeGreaterThan(0); expect(b.days.length).toBe(24); expect(whole(b).length).toBeGreaterThanOrEqual(4);
    expect(mean(b.years[1].summer)).toBeGreaterThan(mean(b.years[1].winter) + 10);
    expect(outlook(newBook(0), w, 5)).toBeNull();
    const right = (n: number) => { let ok = 0, all = 0; for (let seed = 1; seed <= 1500; seed++) { const v = new Weather(seed), a = v.yearHeat(n), y = { summer: [9, 6], winter: [0, 6] }; if (Math.abs(a) < 0.8) continue; const o = outlook({ years: Array(n).fill(y) }, v, n * YEAR + 3)!; all++; if (Math.sign(o.est) === Math.sign(a)) ok++; } return ok / all; };
    const early = right(2), late = right(9); expect(early).toBeGreaterThan(0.6); expect(early).toBeLessThan(0.9); expect(late).toBeGreaterThan(early + 0.05);
  });
  it('a squall over dry ground drives its dust ahead of the rain', () => {
    const w = new Weather(3); w.systems.length = 0; w.head = 99; w.add('squall', 34, 0.25, 0.7).front = 0.9;
    const at = (k: 'dust' | 'rain') => { let best = 0, when = 0; for (let t = 33.7; t < 34.3; t += 0.002) { const v = w.sample(t)[k]; if (v > best) { best = v; when = t; } } return { best, when }; };
    expect(at('dust').best).toBeGreaterThan(0.6); expect(at('dust').when).toBeLessThan(at('rain').when);
  });
  it('a storm that breaks up brings no rain, and an ice jam holds the river back then lets it go', () => {
    const w = new Weather(3); w.systems.length = 0; w.head = 99;
    Object.assign(w.add('deluge', 30, 1, 0.9), { ghost: true });
    for (let t = 30; t < 31; t += 0.05) expect(w.sample(t).rain).toBe(0);
    w.systems.length = 0; w.quick = 2; w.wet = 0.3; w.pack = 0; w.add('icejam', 40, 0.9, 0.7);
    let low = 99, high = 0, tLow = 0, tHigh = 0;
    for (let t = 39.5; t < 41.6; t += 0.01) { w.head = 99; w.update(t, 0.01, t * 55); if (w.discharge < low) { low = w.discharge; tLow = t; } if (w.discharge > high) { high = w.discharge; tHigh = t; } }
    expect(low).toBeLessThan(3); expect(high).toBeGreaterThan(35); expect(tHigh).toBeGreaterThan(tLow);
  });
});

describe('Highwater village', () => {
  it('covers every field at once, the ripest first when cloth is short', () => {
    const g = new Game(5), h = g.terrain.home, L: any[] = []; for (let r = 5; r < 50 && L.length < 3; r++) for (let a = 0; a < 24 && L.length < 3; a++) { const b = g.place('field', h.x + Math.cos(a) * r, h.z + Math.sin(a) * r, 0, true); if (b) { b.prog = 1; b.grow = L.length * 0.3; L.push(b); } }
    expect(L).toHaveLength(3); g.res.cloth = 9; expect(g.matAll()).toBe(0); g.known.mats = true; expect(g.matAll()).toBe(2); expect(L.map(b => b.mats)).toEqual([false, true, true]); expect(g.res.cloth).toBe(1);
    g.res.cloth = 50; expect(g.matAll()).toBe(1); expect(g.bare).toHaveLength(0); expect(g.unmatAll()).toBe(3); expect(g.res.cloth).toBe(58);
  });
  it('takes hail mats off a field again and gives the cloth back', () => {
    const g = new Game(42), h = g.terrain.home; let f: any = null; for (let r = 6; r < 20 && !f; r++) for (let a = 0; a < 16 && !f; a++) f = g.place('field', h.x + Math.cos(a) * r, h.z + Math.sin(a) * r);
    f = g.buildings.find((b: any) => b.kind === 'field'); f.prog = 1; const had = g.res.cloth;
    expect(g.upgrade(f, 'unmat')).toBe(false); expect(g.upgrade(f, 'mats')).toBe(true); expect(g.res.cloth).toBe(had - 4);
    expect(g.unmatAll()).toBe(1); expect(f.mats).toBe(false); expect(g.res.cloth).toBe(had); expect(g.upgrade(f, 'unmat')).toBe(false); expect(g.res.cloth).toBe(had);
    g.upgrade(f, 'mats'); g.remove(f); expect(g.res.cloth).toBe(had);
  });
  it('starts dry, sows a field, and survives a save and load', () => {
    const g = new Game(42), h = g.terrain.home;
    expect(g.water.h[idx(h.x, h.z)]).toBe(0);
    let placed = false;
    for (let r = 6; r < 20 && !placed; r++) for (let a = 0; a < 16 && !placed; a++) placed = !!g.place('field', h.x + Math.cos(a) * r, h.z + Math.sin(a) * r);
    expect(placed).toBe(true);
    for (let i = 0; i < 300; i++) g.update(0.1);
    expect(g.count('field')).toBe(1); expect(g.pop).toBe(8);
    const g2 = Game.load(JSON.parse(JSON.stringify(g.save())));
    expect(g2.buildings.length).toBe(g.buildings.length);
    for (let i = 0; i < N * N; i++) if (Math.abs(g2.terrain.bed[i] - g.terrain.bed[i]) > 0.01) throw new Error(`ground differs at ${i}`);
    for (let i = 0; i < 40; i++) g2.update(0.1);
    expect(g2.pop).toBe(8);
  });
  it('every valley has roads out to the west and south', () => {
    for (const seed of [1, 7, 99, 2024]) {
      const g = new Game(seed); g.update(0.02); const c = g.center(g.hearth), e = g.terrain.exits;
      for (const k of ['west', 'south']) expect(g.findPath(c.x, c.z, e[k][0], e[k][1]), `${seed} ${k}`).toBeTruthy();
    }
  });
  it('buildings fail in order: roof, then walls, then collapse; a scoured footing brings the whole thing down', () => {
    const g = new Game(5); g.bmap = new Map(); const hut = g.buildings.find((b: any) => b.kind !== 'hearth');
    hut.prog = 1; let calls = 0; g.on((t: string) => { if (t === 'roofoff') calls++; });
    g.batter(hut, 'roof', 1.0, 'wind'); g.settle(hut, 'wind');
    expect(calls).toBe(1); expect(hut.roof).toBe(0); expect(hut.wall).toBe(1); expect(g.buildings).toContain(hut);
    g.mendParts(hut, 1); expect(hut.roof).toBe(1); expect(hut.hp).toBe(1);
    g.batter(hut, 'base', 1.1, 'flood'); g.settle(hut, 'flood'); expect(g.buildings).not.toContain(hut);
  });
  it('growth has no ceiling: homes rise, ages and goals keep coming', () => {
    const g = new Game(6); g.bmap = new Map(); const h = g.terrain.home; let hut: any = null;
    for (let r = 5; r < 24 && !hut; r++) for (let a = 0; a < 16 && !hut; a++) hut = g.place('hut', h.x + Math.cos(a) * r, h.z + Math.sin(a) * r, 0, true);
    hut.prog = 1; g.era = 1; const before = g.housing;
    for (let k = 0; k < 60; k++) { Object.assign(g.res, { wood: 1e6, stone: 1e6, cloth: 1e6 }); expect(g.upgrade(hut, 'floor')).toBe(true); }
    expect(g.housing - before).toBe(300);
    while (g.pop < 300) g.addPerson(h.x, h.z);
    g.checkGoals(); expect(g.era).toBeGreaterThan(5);
    for (let i = 0; i < 400; i++) expect(typeof g.goalAt(i).text).toBe('string');
  });
  it('a windmill grinds only when it blows, and furls for a storm if it has a miller', () => {
    const g = new Game(4), h = g.terrain.home; g.res = { food: 900, wood: 900, stone: 900, cloth: 90 };
    const m = g.place('mill', h.x + 1, h.z + 5, 0, true); m.prog = 1; for (const p of g.people) p.job = 0; g.assignJobs(); expect(g.assigned(m)).toBe(1);
    for (const t of g.trees) t.alive = false;
    const run = (wind: number, food = 80) => { g.t = Math.floor(g.t) + 0.4; g.weather.demo = { wind, rain: 0, snow: 0, hail: 0, temp: 16, cloud: 0.3, bolt: 0 }; for (let i = 0; i < 250; i++) g.update(0.1); g.res.food = food; const a = g.res.food; g.known.smoke = true; const saved = m.power; return { saved, a }; };
    expect(run(24).saved).toBeGreaterThan(0.4); expect(run(4).saved).toBeLessThan(0.1);
    run(80); expect(m.furl).toBe(true); expect(m.power).toBeLessThan(0.05);
    expect(m.roof).toBeGreaterThan(0.95);
  });
  it('a cistern fills in rain, then waters a dry field when the wells run low', () => {
    const g = new Game(6), h = g.terrain.home, c = g.place('cistern', h.x + 3, h.z + 4, 0, true), f = g.place('field', h.x + 6, h.z + 4, 0, true); c.prog = f.prog = 1; g.known.seed = true;
    g.weather.demo = { rain: 0.6, temp: 14, wind: 10, bolt: 0, hail: 0 }; for (let i = 0; i < 400; i++) g.minds(0.002);
    g.weather.now = { ...g.weather.now, rain: 0.6 }; for (let i = 0; i < 400; i++) g.minds(0.002); expect(c.water).toBeGreaterThan(0.6);
    g.weather.now = { ...g.weather.now, rain: 0, snow: 0, temp: 30, wind: 10 }; g.weather.cells = []; g.snow = 0; f.soil = 0.1;
    const at = (f.z + 1) * 128 + f.x + 1; g.water.soil[at] = 0.1; const was = c.water; for (let i = 0; i < 200; i++) g.minds(0.002); expect(g.water.soil[at]).toBeGreaterThan(0.3); expect(c.water).toBeLessThan(was);
    g.weather.dryness = 0.2; const full = g.wells; g.weather.dryness = 1.25; expect(g.wells).toBeLessThan(full * 0.3);
  });
  it('a storm cellar takes people in when the bell rings, stands any wind, and is useless when flooded', () => {
    const g = new Game(7), h = g.terrain.home, c = g.place('cellar', h.x + 2, h.z + 4, 0, true); c.prog = 1; g.bell = true;
    const p = g.people[0]; expect(g.think(p).target).toBe(c.id);
    g.weather.gust = 240; for (let i = 0; i < 50; i++) g.weatherDamage(0.01); expect(c.hp).toBe(1);
    g.water.h[c.z * 128 + c.x] = 0.4; expect(g.think(p).target).not.toBe(c.id);
  });
  it('rainbows follow rain under a low sun, northern lights keep to clear dark nights, and old villages still load', () => {
    const g = new Game(8), sky = (t: number, o: object) => { g.t = t; g.weather.now = { ...g.weather.now, rain: 0, snow: 0, temp: 12, cloud: 0.3, wind: 10, hail: 0, bolt: 0, dust: 0, ...o }; g.lookUp(0.001); return g.sky; };
    sky(8.34, { rain: 0.6, cloud: 0.9 }); expect(sky(8.36, {}).bow).toBeGreaterThan(0.4);          // a morning shower clears
    sky(9.5, { rain: 0.6, cloud: 0.9 }); expect(sky(9.53, {}).bow).toBe(0);                          // high noon: the sun is too high
    let lit = 0; for (let n = 0; n < 48; n++) { const l = sky(n + 0.02, {}).lights; if (l > 0.4) { lit++; expect(n % 24 > 13 || n % 24 < 5).toBe(true); } expect(sky(n + 0.5, {}).lights).toBe(0); expect(sky(n + 0.02, { cloud: 0.9 }).lights).toBe(0); }
    expect(lit).toBeGreaterThan(3); expect(lit).toBeLessThan(16);
    const d = JSON.parse(JSON.stringify(g.save())); delete d.book; const o = Game.load(d); for (let i = 0; i < 40; i++) o.update(0.1); expect(Number.isFinite(o.res.food)).toBe(true);
  });
});
