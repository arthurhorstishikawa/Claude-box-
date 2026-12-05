import { clamp } from '../core/math';
import type { LatLonGrid } from './grid';

/** Density of glacier ice (kg/m³). */
export const RHO_ICE = 917;

export interface IceFields {
  grid: LatLonGrid;
  /** Snow and land ice (kg per m² of land). */
  snow: Float64Array;
  ocean: Float64Array;
  elev: Float64Array;
  seaIce: Float64Array;
  Ts: Float64Array;
  seaLevel: number;
}

/**
 * Ice-sheet flow: the shallow-ice approximation (Glen's flow law, n = 3) between neighbouring
 * cells. Ice spreads from high domes toward the margins at a rate that grows with the fifth
 * power of its thickness and the cube of the surface slope, faster for warmer ice. Where ice
 * reaches the sea it calves icebergs (returning the water to the ocean) or, in cold water,
 * spreads out as floating ice shelves.
 *
 * The update is flux-limited (no exchange can more than a quarter-level the two surfaces), so
 * it is stable for any step: long steps simply relax the sheet toward its flowing shape.
 * Returns the mass calved into the sea (kg).
 */
export function flowIceSheets(f: IceFields, R: number, g: number, dt: number, scratch: Float64Array): number {
  const { grid, snow, ocean, elev } = f;
  const { nLat, nLon, N } = grid;
  const A = 4 * Math.PI * R * R;
  let any = false;
  for (let k = 0; k < N; k++)
    if (snow[k] > 2e4 && ocean[k] < 0.999) {
      any = true;
      break;
    }
  if (!any) return 0;
  const yr = 3.156e7;
  // Sub-steps of at most 500 years (the limiter keeps longer ones stable regardless).
  const nSub = clamp(Math.ceil(dt / (500 * yr)), 1, 12);
  const h = dt / nSub;
  const dV = scratch; // ice volume change per cell (m³)
  const rg = RHO_ICE * g;
  let calved = 0;
  const landA = (k: number) => grid.cellArea[Math.floor(k / nLon)] * A * Math.max(1 - ocean[k], 0);
  const H = (k: number) => (ocean[k] < 0.999 ? snow[k] / RHO_ICE : 0);
  // Ice surface: bedrock (land part of the cell, never below the sea) plus ice.
  const surf = (k: number) => Math.max(elev[k], f.seaLevel) + H(k);
  // Rate factor of the flow law (Pa⁻³ s⁻¹): soft near the melting point, stiff when cold.
  const rate = (k: number) => 2.4e-24 * Math.exp(-clamp(273 - f.Ts[k], 0, 60) / 8);
  const edge = (a: number, b: number, dx: number, width: number) => {
    const sa = surf(a),
      sb = surf(b);
    const up = sa > sb ? a : b;
    const dn = up === a ? b : a;
    const Hu = H(up);
    if (Hu < 1) return;
    const ds = Math.abs(sa - sb);
    const grad = ds / dx;
    const D = ((2 * rate(up)) / 5) * rg * rg * rg * Math.pow(Hu, 5) * grad * grad; // m²/s
    let vol = D * grad * width * h; // m³ over the sub-step
    const Au = landA(up),
      Ad = Math.max(landA(dn), 1);
    // Flux limiter: at most a quarter of the way to level surfaces, and only ice that exists.
    vol = Math.min(vol, 0.25 * ds * Math.min(Au, Ad), 0.45 * Hu * Au);
    if (!(vol > 0)) return;
    dV[up] -= vol;
    dV[dn] += vol;
  };
  for (let s = 0; s < nSub; s++) {
    dV.fill(0);
    for (let j = 0; j < nLat; j++) {
      const dxEW = R * grid.cosLat[j] * grid.dLon;
      const dyNS = R * grid.dLat;
      for (let i = 0; i < nLon; i++) {
        const k = j * nLon + i;
        if (ocean[k] >= 0.999) continue;
        const e = j * nLon + ((i + 1) % nLon);
        if (ocean[e] < 0.999 && (snow[k] > 0 || snow[e] > 0)) edge(k, e, dxEW, dyNS);
        if (j + 1 < nLat) {
          const n = k + nLon;
          if (ocean[n] < 0.999 && (snow[k] > 0 || snow[n] > 0)) edge(k, n, dyNS, R * grid.cosFace[j] * grid.dLon);
        }
      }
    }
    for (let k = 0; k < N; k++) {
      if (dV[k] === 0) continue;
      const a = landA(k);
      if (a > 0) snow[k] = Math.max(0, snow[k] + (dV[k] * RHO_ICE) / a);
    }
    // Calving at the coast: thick ice that flows into the sea breaks off (~10 kyr for an ice
    // sheet's whole margin); in freezing water it first spreads out as a floating shelf.
    for (let j = 0; j < nLat; j++)
      for (let i = 0; i < nLon; i++) {
        const k = j * nLon + i;
        const Hk = H(k);
        if (Hk < 50) continue;
        let sea = ocean[k] > 0.3 ? ocean[k] : 0;
        let shelf = -1;
        const nb = [j * nLon + ((i + 1) % nLon), j * nLon + ((i + nLon - 1) % nLon), j > 0 ? k - nLon : -1, j + 1 < nLat ? k + nLon : -1];
        for (const n of nb) {
          if (n < 0 || ocean[n] < 0.5) continue;
          sea = Math.max(sea, 0.5);
          if (f.Ts[n] < 265 && (shelf < 0 || f.Ts[n] < f.Ts[shelf])) shelf = n;
        }
        if (sea <= 0) continue;
        const frac = 1 - Math.exp(-h / (1e4 * yr));
        const m = snow[k] * frac * sea * clamp((Hk - 50) / 500, 0, 1);
        snow[k] -= m;
        calved += m * landA(k);
        if (shelf >= 0) f.seaIce[shelf] = Math.max(f.seaIce[shelf], Math.min(Hk * 0.35, 600));
      }
  }
  return calved;
}

/** Ice thickness (m) at a body-fixed latitude/longitude, bilinear between grid cells. */
export function iceThicknessAt(grid: LatLonGrid, iceH: Float32Array | Float64Array, lat: number, lon: number): number {
  const { nLat, nLon } = grid;
  let x = ((lon + Math.PI) / (2 * Math.PI)) * nLon - 0.5;
  const y = clamp((0.5 - lat / Math.PI) * nLat - 0.5, 0, nLat - 1);
  x = ((x % nLon) + nLon) % nLon;
  const i0 = Math.floor(x),
    j0 = Math.floor(y);
  const i1 = (i0 + 1) % nLon,
    j1 = Math.min(nLat - 1, j0 + 1);
  const fx = x - i0,
    fy = y - j0;
  const a = iceH[j0 * nLon + i0] * (1 - fx) + iceH[j0 * nLon + i1] * fx;
  const b = iceH[j1 * nLon + i0] * (1 - fx) + iceH[j1 * nLon + i1] * fx;
  return a * (1 - fy) + b * fy;
}
