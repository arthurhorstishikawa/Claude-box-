import { describe, expect, it } from 'vitest';
import { YEAR } from '../src/core/constants';
import { Biosphere, BIN_N, BIN_T0, BIN_W, type EvoEnv, type Habitat } from '../src/climate/evolution';
import { flowIceSheets, RHO_ICE } from '../src/climate/iceSheets';
import { EARTH, spinUp } from './helpers';

/** Habitat histograms for a world whose oceans and land sit around temperature T. */
function env(T: number, O2: number, over: Partial<EvoEnv> = {}): EvoEnv {
  const h = (t: number, w: number) => {
    const a = new Float64Array(BIN_N);
    for (let d = -12; d <= 12; d += 4) a[Math.max(0, Math.min(BIN_N - 1, Math.floor((t + d - BIN_T0) / BIN_W)))] += w * Math.exp(-(d * d) / 72);
    return a;
  };
  const hist: Record<Habitat, Float64Array> = { ocean: h(T, 0.7), land: h(T - 3, 0.25), ice: h(268, 0.03), vent: h(355, 0.01) };
  return { T, hist, O2, wet: true, ocean: true, iceFrac: 0.05, landFrac: 0.3, teff: 5772, ...over };
}

describe('evolution', () => {
  it('climbs from first cells to animals on land, in order, with a growing tree of lineages', () => {
    const b = new Biosphere(12345);
    const seen: string[] = [];
    b.onEvent = (m) => seen.push(m);
    let O2 = 0;
    for (let t = 0; t < 6e9 && b.stage < 4; t += 1e6) {
      // Oxygen follows photosynthesis (as the climate model makes it do).
      if (b.has('photosynthesis')) O2 = Math.min(2.1e4, O2 + 40);
      b.step(1e6, env(288, O2));
    }
    expect(b.stage).toBe(4);
    const order = ['cells', 'photosynthesis', 'oxidation', 'eukaryotes', 'multicellular', 'animals', 'landPlants', 'landAnimals'] as const;
    for (let i = 1; i < order.length; i++) expect(b.achieved[order[i]]!).toBeGreaterThanOrEqual(b.achieved[order[i - 1]]!);
    // Earth took ~4 Gyr; anything from one to six is plausible for another world.
    expect(b.clock).toBeGreaterThan(1e9);
    expect(b.living().length).toBeGreaterThan(8);
    expect(new Set(b.living().map((c) => c.group)).size).toBeGreaterThanOrEqual(5);
    expect(b.diversity).toBeGreaterThan(0.3);
    expect(seen.length).toBeGreaterThanOrEqual(8);
  });

  it('adapts lineages to a cooling climate and suffers a mass extinction when change is abrupt', () => {
    const b = new Biosphere(7);
    b.setStage(4);
    for (let t = 0; t < 3e8; t += 1e6) b.step(1e6, env(290, 2.1e4));
    const before = b.living().length;
    const div0 = b.diversity;
    const warn: string[] = [];
    b.onEvent = (m, k) => k === 'danger' && warn.push(m);
    // A 15 K cooling within ten thousand years.
    for (let t = 0; t < 1e4; t += 1e3) b.step(1e3, env(275, 2.1e4));
    for (let t = 0; t < 4e6; t += 2e5) b.step(2e5, env(275, 2.1e4));
    expect(warn.some((m) => /Mass extinction/.test(m))).toBe(true);
    expect(b.diversity).toBeLessThan(div0 * 0.8);
    // Recovery: new lineages radiate into the colder niches.
    for (let t = 0; t < 2e8; t += 1e6) b.step(1e6, env(275, 2.1e4));
    const opt = b.living().filter((c) => c.habitat === 'ocean').map((c) => c.Topt);
    const mean = opt.reduce((a, x) => a + x, 0) / opt.length;
    expect(mean).toBeLessThan(286);
    expect(b.living().length).toBeGreaterThan(before * 0.5);
  });

  it('survives a save and load', () => {
    const b = new Biosphere(99);
    b.setStage(3);
    for (let t = 0; t < 1e8; t += 1e6) b.step(1e6, env(285, 1.5e4));
    const c = new Biosphere(1);
    c.restore(JSON.parse(JSON.stringify(b.serialize())));
    expect(c.stage).toBe(b.stage);
    expect(c.living().map((x) => x.name)).toEqual(b.living().map((x) => x.name));
    expect(c.diversity).toBeCloseTo(b.diversity, 10);
  });

  it('puts plankton in Earth\'s seas, most where coasts and cold waters bring nutrients', () => {
    const c = spinUp(EARTH, 2);
    expect(c.stats.oceanLife).toBeGreaterThan(0.5);
    expect(c.stats.oceanLife).toBeLessThan(1.6);
    const { grid } = c;
    let polar = 0,
      np = 0,
      tropic = 0,
      nt = 0;
    for (let k = 0; k < grid.N; k++) {
      if (c.ocean[k] < 0.9) continue;
      const lat = Math.abs(grid.lat[Math.floor(k / grid.nLon)]) * 57.3;
      if (lat > 40 && lat < 60) (polar += c.microbes[k]), np++;
      if (lat > 15 && lat < 30) (tropic += c.microbes[k]), nt++;
    }
    // Subtropical gyres are blue deserts; mid-latitude seas bloom.
    expect(polar / np).toBeGreaterThan(tropic / nt);
  });
});

describe('ice sheets', () => {
  it('flows from a dome toward its margins, calves into the sea, and conserves water', () => {
    const c = spinUp(EARTH, 1);
    const { grid } = c;
    const A = 4 * Math.PI * 6.371e6 * 6.371e6;
    // A 3 km ice dome on the most inland cold land cell.
    let k0 = -1;
    for (let k = 0; k < grid.N; k++) if (c.ocean[k] === 0 && c.tAnnual[k] < 265 && (k0 < 0 || c.elev[k] > c.elev[k0])) k0 = k;
    expect(k0).toBeGreaterThanOrEqual(0);
    const snow = new Float64Array(grid.N);
    snow[k0] = 3000 * RHO_ICE;
    const mass = (s: Float64Array) => {
      let m = 0;
      for (let k = 0; k < grid.N; k++) m += s[k] * grid.cellArea[Math.floor(k / grid.nLon)] * A * (1 - c.ocean[k]);
      return m;
    };
    const m0 = mass(snow);
    const f = { grid, snow, ocean: c.ocean, elev: c.elev, seaIce: new Float64Array(grid.N), Ts: c.tAnnual, seaLevel: c.seaLevel };
    let calved = 0;
    for (let n = 0; n < 20; n++) calved += flowIceSheets(f, 6.371e6, 9.81, 2000 * YEAR, new Float64Array(grid.N));
    // The dome has spread: it is lower, and its neighbours carry ice.
    expect(snow[k0]).toBeLessThan(3000 * RHO_ICE * 0.9);
    let spread = 0;
    for (let k = 0; k < grid.N; k++) if (k !== k0 && snow[k] > 10 * RHO_ICE) spread++;
    expect(spread).toBeGreaterThan(0);
    // Water is conserved: what is not on land was calved into the sea.
    expect(Math.abs(mass(snow) + calved - m0) / m0).toBeLessThan(1e-9);
  });

  it("reports Earth's land ice and its sea-level equivalent", () => {
    const c = spinUp(EARTH, 1);
    expect(c.stats.iceVolume).toBeGreaterThan(0);
    expect(c.stats.iceSLE).toBeGreaterThan(0);
    expect(c.stats.iceSLE).toBeLessThan(400);
  });
});
