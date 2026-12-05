import { describe, expect, it } from 'vitest';
import { KPC, MYR, YEAR } from '../src/core/constants';
import { V3 } from '../src/core/vec3';
import { circularSpeed, haloMass, GALAXY_PRESETS } from '../src/physics/galaxy';
import { circularVelocity, imfMass, makeGalaxyCore, starCluster } from '../src/sim/galaxyBuilder';
import { findScenario } from '../src/sim/scenarios';
import { Simulation } from '../src/sim/simulation';
import { loadSim, serializeSim } from '../src/sim/save';
import { Rng } from '../src/core/rng';

function galaxy() {
  const sim = new Simulation();
  sim.settings.civilizations = false;
  sim.loadScenario(findScenario('galaxy'));
  return sim;
}

describe('galaxies', () => {
  it('has a flat rotation curve like the Milky Way', () => {
    const core = makeGalaxyCore('milkyway', 1);
    const v8 = circularSpeed(core, 8 * KPC);
    expect(v8 / 1e3).toBeGreaterThan(200);
    expect(v8 / 1e3).toBeLessThan(230);
    expect(Math.abs(circularSpeed(core, 20 * KPC) / v8 - 1)).toBeLessThan(0.05);
    // Total mass of order 10^11–10^12 suns.
    const M = haloMass(core.galaxy!, GALAXY_PRESETS.milkyway.halo.rt) / 1.989e30;
    expect(M).toBeGreaterThan(1e11);
    expect(M).toBeLessThan(2e12);
  });

  it('keeps a star on its galactic orbit, with its planet in tow, in N-body and Kepler modes', () => {
    for (const physics of ['nbody', 'kepler'] as const) {
      const sim = galaxy();
      sim.settings.physics = physics;
      const core = sim.bodies.find((b) => b.name === 'Galactic core')!;
      const sol = sim.bodies.find((b) => b.name === 'Sol')!;
      const terra = sim.bodies.find((b) => b.name === 'Terra')!;
      expect(sim.primaryOf(sol)).toBe(core);
      expect(sim.primaryOf(terra)).toBe(sol);
      const r0 = sol.pos.distTo(core.pos);
      // A quarter of a galactic year in Kepler mode; a few years of full N-body.
      const span = physics === 'kepler' ? 60 * MYR : 3 * YEAR;
      sim.speed = span / 6; // update() advances at most 0.1 s of real time per call
      for (let i = 0; i < 60; i++) sim.update(1);
      expect(Math.abs(sim.time - span) / span).toBeLessThan(0.02);
      expect(Math.abs(sol.pos.distTo(core.pos) / r0 - 1)).toBeLessThan(0.03);
      const au = terra.pos.distTo(sol.pos) / 1.496e11;
      expect(au).toBeGreaterThan(0.95);
      expect(au).toBeLessThan(1.05);
      expect(sim.primaryOf(terra)).toBe(sol);
    }
  });

  it('places clusters on circular orbits and survives save/load', () => {
    const sim = new Simulation();
    sim.settings.civilizations = false;
    sim.loadScenario(findScenario('galaxybuild'));
    const core = sim.bodies[0];
    const stars = starCluster(sim.bodies, new V3(5 * KPC, 0, 0.5 * KPC), 0.2 * KPC, 12, new V3(0, 0, 1), 5);
    for (const s of stars) sim.addBody(s);
    for (const s of stars) {
      const r = V3.sub(s.pos, core.pos);
      const v = V3.sub(s.vel, core.vel);
      // Mostly tangential, near the circular speed.
      expect(Math.abs(r.clone().normalize().dot(v.clone().normalize()))).toBeLessThan(0.2);
      expect(Math.abs(v.len() / circularSpeed(core, r.len()) - 1)).toBeLessThan(0.15);
      expect(sim.primaryOf(s)).toBe(core);
    }
    const copy = new Simulation();
    loadSim(copy, serializeSim(sim));
    expect(copy.bodies[0].galaxy?.v0).toBe(core.galaxy!.v0);
  });

  it('draws mostly small stars', () => {
    const rng = new Rng(3);
    const m = Array.from({ length: 4000 }, () => imfMass(rng));
    const small = m.filter((x) => x < 0.5).length / m.length;
    expect(small).toBeGreaterThan(0.55);
    expect(Math.max(...m)).toBeLessThanOrEqual(30);
    expect(m.filter((x) => x > 8).length).toBeGreaterThan(0);
  });

  it('tilts an orbit out of the plane on request', () => {
    const core = makeGalaxyCore('milkyway', 1);
    const p = new V3(8 * KPC, 0, 0);
    const v = circularVelocity(core, p, 0, new V3(0, 0, 1), Math.PI / 4);
    expect(Math.abs(v.clone().normalize().z)).toBeCloseTo(Math.SQRT1_2, 3);
  });
});
