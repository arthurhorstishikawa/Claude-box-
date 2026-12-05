import { YEAR } from '../core/constants';
import { Rng } from '../core/rng';
import { V3 } from '../core/vec3';
import { Body } from '../physics/body';
import { circularSpeed, GALAXY_PRESETS, gravMass } from '../physics/galaxy';
import { msLifetime } from '../stars/stellar';
import { makeStar } from './factory';

export type GalaxyPreset = keyof typeof GALAXY_PRESETS;

/** A galactic core: the central black hole carrying the galaxy's smooth mass. */
export function makeGalaxyCore(preset: GalaxyPreset, seed: number, name?: string): Body {
  const p = GALAXY_PRESETS[preset];
  const b = makeStar({ name: name ?? p.label.replace(' core', ''), mass: p.bh, age: 1e10, remnant: 'BH' });
  b.galaxy = { ...p.halo, seed };
  b.description = p.text;
  b.color = preset === 'elliptical' ? '#ffd9a8' : preset === 'dwarf' ? '#bcd3ff' : '#e8ddff';
  return b;
}

/**
 * Draw a star mass (M☉) from a Kroupa-like initial mass function, 0.1–30 M☉: mostly red
 * dwarfs, a few Sun-like stars, rare massive blue ones.
 */
export function imfMass(rng: Rng): number {
  // Broken power law dN/dm ∝ m^-1.3 (m < 0.5), m^-2.3 above: sample each segment by inversion.
  const lo = 0.1,
    mid = 0.5,
    hi = 30;
  const w1 = (Math.pow(mid, -0.3) - Math.pow(lo, -0.3)) / -0.3;
  const w2 = (mid * (Math.pow(hi, -1.3) - Math.pow(mid, -1.3))) / -1.3;
  const u = rng.next();
  if (u < w1 / (w1 + w2)) {
    const v = rng.next();
    return Math.pow(Math.pow(lo, -0.3) + v * (Math.pow(mid, -0.3) - Math.pow(lo, -0.3)), 1 / -0.3);
  }
  const v = rng.next();
  return Math.pow(Math.pow(mid, -1.3) + v * (Math.pow(hi, -1.3) - Math.pow(mid, -1.3)), 1 / -1.3);
}

let starCounter = 0;
/** A field star with a random mass and an age it can still have (no instant remnants). */
export function randomStar(rng: Rng, opts: { minMass?: number; young?: boolean } = {}): Body {
  let m = imfMass(rng);
  if (opts.minMass) m = Math.max(m, opts.minMass * (1 + rng.next()));
  const life = msLifetime(m);
  const age = opts.young ? rng.range(0.02, 0.3) * Math.min(life, 1e9) : rng.range(0.05, 0.85) * Math.min(life, 1.2e10);
  const b = makeStar({ name: `Star ${1000 + ++starCounter}`, mass: m, age });
  return b;
}

/** The body whose gravity dominates at p (including galactic halos), heavier than m. */
export function dominantAttractor(bodies: Body[], p: V3, m: number): Body | null {
  let best: Body | null = null,
    bestA = 0;
  for (const o of bodies) {
    if (o.mass <= m) continue;
    const d = Math.max(o.pos.distTo(p), 1);
    const a = gravMass(o, d) / (d * d);
    if (a > bestA) {
      bestA = a;
      best = o;
    }
  }
  return best;
}

/**
 * Velocity for a circular orbit at p around `about`, in the plane through the attractor that
 * contains p and is closest to `axis` (tilted by `tilt` radians about the radius vector).
 */
export function circularVelocity(about: Body, p: V3, m: number, axis: V3, tilt = 0): V3 {
  const r = V3.sub(p, about.pos);
  const d = r.len();
  const rh = r.clone().scale(1 / Math.max(d, 1));
  let n = axis.clone().addScaled(rh, -axis.dot(rh));
  if (n.len() < 1e-6) n = V3.perpendicular(rh);
  n.normalize();
  if (tilt) n = V3.rotate(n, rh, tilt);
  return about.vel.clone().addScaled(n.cross(rh).normalize(), circularSpeed(about, d, m));
}

/**
 * Scatter n stars in a cluster of radius `radius` around `center`, each on a near-circular
 * orbit around whatever dominates there (a galactic core, usually) with a little random motion.
 */
export function starCluster(bodies: Body[], center: V3, radius: number, n: number, axis: V3, seed: number): Body[] {
  const rng = new Rng(seed);
  const out: Body[] = [];
  for (let i = 0; i < n; i++) {
    const b = randomStar(rng, { young: true });
    const p = center.clone().add(new V3(rng.gauss(), rng.gauss(), rng.gauss() * 0.4).scale(radius * 0.5));
    const about = dominantAttractor(bodies, p, b.mass);
    b.pos.copy(p);
    if (about) {
      b.vel.copy(circularVelocity(about, p, b.mass, axis));
      const vc = circularSpeed(about, p.distTo(about.pos));
      b.vel.add(new V3(rng.gauss(), rng.gauss(), rng.gauss()).scale(0.03 * vc));
    }
    out.push(b);
  }
  return out;
}

/**
 * Fill a galaxy with n stars where its light is: logarithmic spiral arms in an exponential disc
 * for spirals, a puffy random swarm for ellipticals and dwarfs. Orbits are circular in the
 * galaxy's own potential, with a few percent of random motion.
 */
export function populateGalaxy(core: Body, n: number, seed: number): Body[] {
  const g = core.galaxy;
  if (!g) return [];
  const rng = new Rng(seed);
  const axis = core.spinAxis.clone().normalize();
  const ex = V3.perpendicular(axis).normalize();
  const ey = axis.cross(ex).normalize();
  const Rd = g.rt / 9; // disc scale length
  const out: Body[] = [];
  for (let i = 0; i < n; i++) {
    const b = randomStar(rng, { minMass: 0.6, young: g.type === 'spiral' && rng.chance(0.6) });
    let p: V3;
    let normal = axis;
    if (g.type === 'spiral') {
      // Radius from an exponential disc (gamma(2) distribution), angle along an arm.
      const r = Math.max(0.15 * g.rc, -Rd * Math.log(Math.max(1e-9, rng.next() * rng.next())));
      const arm = rng.int(0, Math.max(g.arms, 1) - 1);
      const phi = Math.log(r / g.rc) / Math.tan(g.pitch) + (2 * Math.PI * arm) / Math.max(g.arms, 1) + rng.gauss() * 0.28;
      const z = rng.gauss() * 0.012 * g.rt;
      p = core.pos.clone().addScaled(ex, r * Math.cos(phi)).addScaled(ey, r * Math.sin(phi)).addScaled(axis, z);
    } else {
      // Ellipticals and dwarfs: a centrally concentrated swarm on randomly tilted orbits.
      const r = Math.max(0.1 * g.rc, g.rc * Math.pow(rng.next(), 1.6) * (g.type === 'dwarf' ? 4 : 8));
      const u = new V3(rng.gauss(), rng.gauss(), rng.gauss() * (g.type === 'dwarf' ? 0.6 : 0.8)).normalize();
      p = core.pos.clone().addScaled(u, r);
      normal = new V3(rng.gauss(), rng.gauss(), rng.gauss()).normalize();
    }
    b.pos.copy(p);
    b.vel.copy(circularVelocity(core, p, b.mass, normal));
    const vc = circularSpeed(core, p.distTo(core.pos));
    b.vel.add(new V3(rng.gauss(), rng.gauss(), rng.gauss()).scale(0.04 * vc));
    out.push(b);
  }
  return out;
}

/** Orbital period (years) of a circular orbit at distance r from p. */
export function galacticYear(p: Body, r: number): number {
  return (2 * Math.PI * r) / circularSpeed(p, r) / YEAR;
}

