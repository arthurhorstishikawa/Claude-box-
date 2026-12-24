// The whole world. It has no edge: every land is worked out from the world's own number when somebody looks at it.
// Lands are squares LAND cells across; a settlement is the 128 by 128 valley in the middle of one. Walking north or
// south changes the latitude, over the pole and down the other side, and the climate goes with it.
import { N, SITES, Shape, Terrain, codeSeed, latOf, siteOf } from './terrain.js';
import { clamp, fbm, hash2, lerp, noise2, smooth } from './util.js';
import { leanOf } from './climate.js';
import { MARKS, WILDS, wildOf } from './wilds.js';

export const LAND = 320, SEA = 3, STEP_LAT = 5, C0 = N / 2;
const FIRST = [['Otter', 'Ash', 'Bram', 'Wel', 'Marl', 'Sorrel', 'Linden', 'Hart'], ['Raven', 'Stone', 'Fell', 'Crag', 'Iron', 'Frost', 'High', 'Kestrel'], ['Heron', 'Reed', 'Eel', 'Mallow', 'Silt', 'Wide', 'Sedge', 'Low'], ['Sun', 'Ember', 'Tawny', 'Salt', 'Dun', 'Amber', 'Lark', 'Bright'], ['Alder', 'Moss', 'Oaken', 'Fern', 'Birch', 'Green', 'Owl', 'Elder']];
const LAST = [['ford', 'mere', 'holm', 'stead'], ['gate', 'combe', 'garth', 'rigg'], ['wick', 'mere', 'fleet', 'ey'], ['well', 'field', 'ham', 'barrow'], ['shaw', 'ley', 'hurst', 'den']];
const WILD = { sea: [['Grey', 'Whale', 'Long', 'Gull', 'Salt', 'Silver', 'Bell', 'Drowned', 'Cold', 'Quiet'], ['Sea', 'Sound', 'Deep', 'Water', 'Strait']], range: [['Broken', 'Eagle', 'Thunder', 'Iron', 'Wolf', 'Cloud', 'Giant', 'Red', 'Hollow', 'White'], ['Mountains', 'Peaks', 'Teeth', 'Range', 'Crowns']], ice: [['Blue', 'Silent', 'Creaking', 'Pale', 'Endless', 'Blind', 'Star', 'Bitter'], ['Glacier', 'Ice', 'Icefield', 'Shelf']] };
const pickOf = (a, h) => a[Math.floor(h * a.length) % a.length];

/** Latitude in degrees at any distance north or south: positive is north of the equator. */
export const latitude = raw => { const d = (((raw + 90) % 360) + 360) % 360; return d <= 180 ? d - 90 : 270 - d; };
export const latText = l => (Math.abs(l) < 0.5 ? 'The equator' : `${Math.round(Math.abs(l))}° ${l > 0 ? 'north' : 'south'}`);
const key = (x, z) => x + ',' + z;

/**
 * A first valley somewhere in the world: any kind of land, from the tropics to the edge of the cold, where eight people
 * could make a start, and of another kind than `not`. High ground is left out of the far north, and dry country lies mostly where deserts do.
 */
export function firstLand(rnd = Math.random, not = -1) {
  const lat = 6 + Math.floor(rnd() * 48), odds = [2.2, lat > 47 ? 0 : 2, 2.4, lat > 14 && lat < 38 ? 3 : lat < 47 ? 0.8 : 0, lat < 14 || lat > 40 ? 2.4 : 1.4]; if (not >= 0) odds[not] = 0; let q = rnd() * odds.reduce((a, b) => a + b, 0), site = 0;
  while (q > odds[site]) q -= odds[site++]; return codeSeed(1 + Math.floor(rnd() * 99998), site, lat, false);
}
export class Globe {
  /** home: the seed of the first valley, which everything else is laid out around. */
  constructor(clim, home = clim) {
    this.clim = clim; this.lands = new Map(); this.fixed = new Map(); this.grounds = new Map(); this.shift = 0;
    this.fixed.set('0,0', home); this.mid = latOf(home);
    // a world worth walking: open sea, mountains and good valleys all within a few days of the first fire
    for (let k = 0; k < 60; k++) {
      this.shift = k * 37; let sea = 0, high = 0, green = 0; for (let z = -4; z <= 4; z++) for (let x = -4; x <= 4; x++) { const t = this.lay(x, z).kind; if (t === 'sea') sea++; else if (t === 'range') high++; else if (t === 'valley' && Math.abs(x) + Math.abs(z) < 5) green++; }
      if (sea > 12 && sea < 34 && high > 7 && green > 12) break;
    }
  }
  lat(cz) { return latitude(this.mid - cz * STEP_LAT); }
  /** What lies in a land, before anybody has settled it. */
  lay(cx, cz) {
    const s = (this.clim * 7 + this.shift) & 0xffff, lat = this.lat(cz), h = k => hash2(cx * 7 + k, cz * 5 - k, s + 9);
    if (!cx && !cz) return { kind: 'valley', site: siteOf(this.fixed.get('0,0')), lat };
    if (cx === -1 && !cz) return { kind: 'valley', site: 1, lat, folk: 'hollin' }; if (!cx && cz === 1) return { kind: 'valley', site: 2, lat, folk: 'saltmere', coast: true }; if (cx === 1 && !cz) return { kind: 'valley', site: 2, lat, folk: 'reedwick' };
    if (Math.abs(lat) >= 70) return { kind: 'ice', site: 1, lat };
    if (!cx && cz === 2) return { kind: 'sea', site: 0, lat }; if (cx === -2 && !cz) return { kind: 'range', site: 1, lat };
    const e = noise2(cx * 0.37 + 0.31, cz * 0.37 + 0.17, s) * 0.72 + noise2(cx * 0.93, cz * 0.93, s + 5) * 0.28, near = Math.max(Math.abs(cx), Math.abs(cz)) < 2;
    if (e < 0.4 && !near) return { kind: 'sea', site: 0, lat };
    const ridge = 1 - Math.abs(noise2(cx * 0.41 + 5.2, cz * 0.33 + 1.9, s + 31) * 2 - 1); if (ridge > 0.84 && !near) return { kind: 'range', site: 1, lat };
    const wet = noise2(cx * 0.45, cz * 0.45, s + 53), A = Math.abs(lat), belt = A > 12 && A < 36 ? 0.62 : A < 12 ? 0.05 : 0.22;
    const site = wet < belt ? 3 : ridge > 0.7 ? 1 : wet > 0.66 || (A < 12 && wet > 0.4) ? 4 : h(1) < 0.42 ? 2 : 0; return { kind: 'valley', site, lat };
  }
  land(cx, cz) {
    const k = key(cx, cz); let L = this.lands.get(k); if (L) return L; L = { cx, cz, ...this.lay(cx, cz) }; const h = q => hash2(cx * 13 + q, cz * 11 + q * 3, this.clim + 71), was = this.fixed.get(k);
    if (L.kind === 'valley' && !L.coast) L.coast = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => this.lay(cx + a, cz + b).kind === 'sea');
    if (was !== undefined) { L.kind = 'valley'; L.site = siteOf(was); L.seed = was; L.folk = undefined; } else L.seed = codeSeed(1 + Math.floor(h(1) * 99998), L.site, L.lat, L.coast);
    L.name = L.kind === 'valley' ? pickOf(FIRST[L.site], h(2)) + pickOf(LAST[L.site], h(3)) : `The ${pickOf(WILD[L.kind][0], h(2))} ${pickOf(WILD[L.kind][1], h(3))}`;
    const f = cx * 0.618 + cz * 0.414 + h(5) * 0.24; L.wild = wildOf(L, f - Math.floor(f)); this.lands.set(k, L); // stepped along, so that neighbours differ
    // its landmark stands well away from the valley floor and from the river
    let a = h(6) * 6.283, x = 0, z = 0; for (let q = 0; q < 12; q++, a += 0.9) { const R = L.kind === 'valley' ? 104 : 52; x = cx * LAND + C0 + Math.cos(a) * R; z = cz * LAND + C0 + Math.sin(a) * R; if (L.kind === 'sea' || L.kind === 'ice' || this.riverDist(cx, x, z) > 24) break; }
    L.mark = WILDS[L.wild].mark; L.mx = x; L.mz = z; return L;
  }
  /** A settlement stands here with its own seed (old saves have valleys that this world did not choose). */
  fix(cx, cz, seed) { const k = key(cx, cz); if (this.fixed.get(k) === seed) return; this.fixed.set(k, seed); this.lands.clear(); this.grounds.delete(k); }
  shape(L) { return (L.shape ||= new Shape(L.seed)); }
  /** The real ground of a settled valley, stone for stone. */
  terrain(L) { const k = key(L.cx, L.cz); let T = this.grounds.get(k); if (!T || T.seed !== L.seed) { this.grounds.set(k, T = new Terrain(L.seed)); if (this.grounds.size > 14) this.grounds.delete(this.grounds.keys().next().value); } return T; }
  /** Which land a point belongs to. */
  cell(X, Z) { return [Math.floor((X - C0) / LAND + 0.5), Math.floor((Z - C0) / LAND + 0.5)]; }

  /** The river of a column of lands: its middle at any z. One river runs the whole way, from range to sea. */
  riverX(cx, Z) {
    const cz = Math.floor((Z - C0) / LAND + 0.5), b = Z - C0 - cz * LAND, w = 1 - 0.5 * smooth(88, 160, Math.abs(b)), L = this.land(cx, cz), x = this.shape(L).riverX(Z - cz * LAND); if (w >= 1) return cx * LAND + x;
    const o = cz + (b > 0 ? 1 : -1), roam = (fbm(Z * 0.009, cx * 7.7, (this.clim & 1023) + 3, 2) - 0.5) * 210 * smooth(88, 142, Math.abs(b)); // between valleys it goes where it likes
    return cx * LAND + lerp(this.shape(this.land(cx, o)).riverX(Z - o * LAND), x, w) + roam;
  }
  riverDist(cx, X, Z) {
    const x = X - this.riverX(cx, Z); if (Math.abs(x) > 46) { const g = this.riverX(cx, Z + 3) - this.riverX(cx, Z - 3); return Math.abs(x) / Math.sqrt(1 + g * g / 36) + 1.5; }
    let best = x * x; for (let k = -14; k <= 14; k += 2) { const dx = this.riverX(cx, Z + k) - X, d = dx * dx + k * k; if (d < best) best = d; } return Math.sqrt(best);
  }
  /** Ground of one land as it would run on for ever, before its neighbours have their say. */
  ground(L, X, Z, d, west, o, w) {
    o.lake = -99; const W = WILDS[L.wild], v = this.bare(L, X, Z, d, west); if (!W.ground) return v; const x = Math.max(Math.abs(X - L.cx * LAND - C0), Math.abs(Z - L.cz * LAND - C0)), k = (L.kind === 'valley' ? smooth(70, 98, x) : 1) * (L.kind === 'valley' || L.kind === 'range' ? smooth(9, 32, d) : 1); if (k <= 0) return v;
    o.md = Math.hypot(X - L.mx, Z - L.mz); let h = lerp(v, W.ground(X, Z, 7.4, d, (L.seed & 1023) + 11, o), k); if (k < 0.97 || w < 0.72) { if (h < o.lake + 0.6) h = o.lake + 0.6; o.lake = -99; } return h;
  }
  /** The same without the land's own character: what a valley, a range or a sea is like at bottom. */
  bare(L, X, Z, d, west) {
    const S = this.shape(L), x = X - L.cx * LAND, z = Z - L.cz * LAND, F = S.plain(clamp(z, -96, 224)), s = L.seed & 1023;
    if (L.kind === 'sea') { const e = fbm(X * 0.011, Z * 0.011, s + 13, 3); return -5 + fbm(X * 0.04, Z * 0.04, s, 2) * 4 + smooth(0.6, 0.74, e) * 17; }
    if (L.kind === 'ice') { const v = noise2(X * 0.05, Z * 0.05, s + 6); return 17 + fbm(X * 0.012, Z * 0.012, s, 3) * 20 - (Math.abs(noise2(X * 0.09 + v * 2, Z * 0.022, s + 2) - 0.5) < 0.028 ? 6 : 0); }
    if (L.kind === 'range') { const r = 1 - Math.abs(noise2(X * 0.0125, Z * 0.0125, s) * 2 - 1), q = 1 - Math.abs(noise2(X * 0.034, Z * 0.034, s + 7) * 2 - 1), up = 7 + Math.pow(r, 1.7) * 48 + q * q * 17 * (0.35 + r) + fbm(X * 0.1, Z * 0.1, s + 3, 2) * 5; return d < 5.2 ? F - 1.75 : F + 0.4 + up * smooth(5, 60, d); }
    const v = S.height(x, z, d < 96 ? d : 96 + (1 - Math.exp((96 - d) / 40)) * 34, west, F); return d < 84 ? v : F + 2 + (v - F - 2) * (1 - [0.55, 0.2, 0.82, 0.66, 0.55][L.site] * smooth(84, 140, d)); // beyond the valley's shoulders the land falls away again to open country
  }
  /** Everything about one point of the world. The answer is shared: read it before asking again. */
  at(X, Z, o = (this._o ||= {})) {
    let cx = Math.floor((X - C0) / LAND + 0.5), cz = Math.floor((Z - C0) / LAND + 0.5), a = X - C0 - cx * LAND, b = Z - C0 - cz * LAND; const m = Math.max(Math.abs(a), Math.abs(b));
    if (m > 86) { const q = 74 * smooth(86, 126, m); a += (fbm(X * 0.017, Z * 0.017, 91, 3) - 0.5) * q * 1.5 + (noise2(X * 0.0061, Z * 0.0061, 93) - 0.5) * q * 1.7; b += (fbm(X * 0.017, Z * 0.017, 191, 3) - 0.5) * q * 1.5 + (noise2(X * 0.0061, Z * 0.0061, 193) - 0.5) * q * 1.7; if (a > 160) { a -= LAND; cx++; } else if (a < -160) { a += LAND; cx--; } if (b > 160) { b -= LAND; cz++; } else if (b < -160) { b += LAND; cz--; } } // coasts and foothills wander
    const wx = 1 - 0.5 * smooth(88, 160, Math.abs(a)), wz = 1 - 0.5 * smooth(88, 160, Math.abs(b)), ox = cx + (a > 0 ? 1 : -1), oz = cz + (b > 0 ? 1 : -1);
    o.land = this.land(cx, cz); const aux = o.aux ||= [{}, {}, {}, {}], r = noise2((X + Z * 0.7) * 0.045, (Z - X * 0.7) * 0.045, 77) * 0.42 + hash2(X | 0, Z | 0, 77) * 0.08; let h = 0, turn = 0, near = 1e9, flow = 0, F = 0;
    for (let i = 0; i < 2; i++) {
      const u = i ? 1 - wx : wx; if (u <= 0) continue; const c = i ? ox : cx, d = this.riverDist(c, X, Z), west = X < this.riverX(c, Z); if (d < near) near = d;
      for (let j = 0; j < 2; j++) { const v = u * (j ? 1 - wz : wz); if (v <= 0) continue; const q = this.land(c, j ? oz : cz); h += v * this.ground(q, X, Z, d, west, aux[i * 2 + j], v); aux[i * 2 + j].land = q; if (!i && j && 1 - wz > 0.27 + r * 0.46) turn = 1; if (i && !j && 1 - wx > 0.27 + r * 0.46) turn = 2; F += v * this.shape(q).plain(clamp(Z - q.cz * LAND, -96, 224)); if (q.kind === 'valley' || q.kind === 'range') flow += v; }
    }
    o.look = aux[turn]; o.lake = aux[0].lake; o.h = h; o.d = near; o.flow = flow; o.plain = F; o.a = a; o.b = b; o.cx = cx; o.cz = cz; o.lat = latitude(45 - (Z - C0) / LAND * STEP_LAT); return o;
  }
  /** Colour of the ground: [red, green, blue, 1 if grass]. `o` is what at() said. */
  paint(o, X, Z, steep = 0) {
    const L = o.look.land, W = WILDS[L.wild], h = o.h, A = Math.abs(o.lat), T = 11 + leanOf(o.lat) - Math.max(0, h - 10) * 0.3, s = 0.94 + hash2(X | 0, Z | 0, 5) * 0.12, n = noise2(X * 0.035, Z * 0.035, 4), up = h - o.plain, c = this._c ||= [0, 0, 0, 0];
    const put = (r, g, b, m = 0) => { c[0] = r * s; c[1] = g * s; c[2] = b * s; c[3] = m; return c; };
    let q = null; const own = () => ((q = W.paint && W.paint(X, Z, h, (L.seed & 1023) + 11, o.look)) ? put(q[0], q[1], q[2], q[3] || 0) : null);
    if ((L.kind === 'sea' || L.kind === 'ice') && own()) return c; if (h < o.lake - 0.3) return put(0.36, 0.36, 0.28);
    if (h < SEA - 0.4) return h < SEA - 3 ? put(0.2, 0.22, 0.2) : put(0.42, 0.38, 0.28);
    if (L.kind === 'ice' || (T < -9 && up > 6)) return h > 26 || n > 0.42 ? put(0.84, 0.9, 0.97) : put(0.5, 0.71, 0.84); // old ice shows blue where the wind has swept it
    if (T < -3 + (n - 0.5) * 7 && up > 1) return put(0.86, 0.9, 0.96);
    if (h < SEA + 1.1 && o.flow < 0.92) return put(0.66, 0.57, 0.39);
    if (up < -0.7 && o.flow > 0.5) return put(0.33, 0.29, 0.22);
    if (own()) return c; const dry = L.kind === 'valley' && L.site === 3; if (up > (L.kind === 'range' ? 17 : dry ? 12 : 17) + n * 10 || steep > 3.4) return dry ? put(0.55, 0.38, 0.25) : put(0.42, 0.42, 0.43);
    if (dry && (A < 38 ? n > 0.22 : n > 0.6) && up > 0.8) return put(0.68, 0.54, 0.34);
    if (dry) return put(1.24, 1, 0.66, 1); if (T < 2.5) return put(0.98, 0.9, 0.72, 1); return T > 20 ? put(0.78, 1.02, 0.7, 1) : put(1, 1, 1, 1);
  }
  /** Name of the ground for the map and the scouts' report. */
  climate(L) { const T = Math.round(11 + leanOf(L.lat) + (L.kind === 'valley' ? SITES[L.site].lean : 0)); return { mean: T, word: T > 22 ? 'Hot all year' : T > 16 ? 'Warm' : T > 8 ? 'Four fair seasons' : T > 3 ? 'Cool, with a long winter' : T > -3 ? 'Cold, with a short summer' : 'Frozen' }; }
}
export { latOf, MARKS, WILDS };
