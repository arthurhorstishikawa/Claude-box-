import { G, KPC, M_SUN } from '../core/constants';
import type { Body } from './body';

/**
 * The smooth mass of a galaxy that hand-placed stars stand in for: bulge, disc and dark-matter
 * halo, carried by its central black hole. A cored logarithmic potential gives a rotation curve
 * that rises through the core and then stays flat, as observed:
 *   v_c(r)² = v0² r² / (r² + rc²)   (r < rt),   Keplerian outside the truncation radius rt.
 */
export interface GalaxyHalo {
  /** Flat rotation speed, m/s. */
  v0: number;
  /** Core radius (where the rotation curve turns over), m. */
  rc: number;
  /** Truncation radius (edge of the halo), m. */
  rt: number;
  /** Look of the unresolved starlight. */
  type: 'spiral' | 'elliptical' | 'dwarf';
  /** Spiral arms (spirals only). */
  arms: number;
  /** Pitch angle of the arms, radians. */
  pitch: number;
  seed: number;
}

/** Mass of the halo inside radius r (kg). */
export function haloMass(h: GalaxyHalo, r: number): number {
  const x = Math.min(r, h.rt);
  return (h.v0 * h.v0 * x * x * x) / (G * (x * x + h.rc * h.rc));
}

/** Total halo mass (kg). */
export function haloTotal(h: GalaxyHalo): number {
  return haloMass(h, h.rt);
}

/**
 * Inward acceleration per unit distance (s⁻²) at radius r: multiply by the offset vector
 * (toward the centre) to get the acceleration.
 */
export function haloPull(h: GalaxyHalo, r: number): number {
  if (r < h.rt) return (h.v0 * h.v0) / (r * r + h.rc * h.rc);
  return (G * haloTotal(h)) / (r * r * r);
}

/** Mass that attracts something at distance r from p: the body itself plus any halo inside r. */
export function gravMass(p: Body, r: number): number {
  return p.mass + (p.galaxy ? haloMass(p.galaxy, r) : 0);
}

/** Circular orbital speed at distance r around p (m/s). */
export function circularSpeed(p: Body, r: number, m = 0): number {
  return Math.sqrt((G * (gravMass(p, r) + m)) / Math.max(r, 1));
}

export const GALAXY_PRESETS: Record<'milkyway' | 'dwarf' | 'elliptical', { label: string; bh: number; halo: Omit<GalaxyHalo, 'seed'>; text: string }> = {
  milkyway: {
    label: 'Spiral galaxy core',
    bh: 4.3e6,
    halo: { v0: 2.2e5, rc: 1.5 * KPC, rt: 40 * KPC, type: 'spiral', arms: 2, pitch: 0.22 },
    text: 'A Milky Way–like spiral: a 4 million M☉ black hole and the gravity of a bulge, disc and dark halo (flat rotation at 220 km/s out to 40 kpc).',
  },
  dwarf: {
    label: 'Dwarf galaxy core',
    bh: 1e5,
    halo: { v0: 4.5e4, rc: 0.6 * KPC, rt: 6 * KPC, type: 'dwarf', arms: 0, pitch: 0 },
    text: 'A dwarf irregular: a 100 000 M☉ black hole in a small, dark-matter-dominated halo (45 km/s).',
  },
  elliptical: {
    label: 'Giant elliptical core',
    bh: 6.5e9,
    halo: { v0: 3.4e5, rc: 3 * KPC, rt: 80 * KPC, type: 'elliptical', arms: 0, pitch: 0 },
    text: 'An M87-like giant elliptical: a 6.5 billion M☉ black hole in a huge halo (340 km/s out to 80 kpc).',
  },
};

/** Black-hole mass of a preset, kg. */
export const presetBHMass = (k: keyof typeof GALAXY_PRESETS): number => GALAXY_PRESETS[k].bh * M_SUN;
