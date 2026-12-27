// The whole world. It has no edge: every land is worked out from the world's own number when somebody looks at it.
// Lands are squares LAND cells across; a settlement is the 128 by 128 valley in the middle of one. Walking north or
// south changes the latitude, over the pole and down the other side, and the climate goes with it.
import { CORE, KIND, SITES, Shape, Terrain, coastOf, codeSeed, latOf, level, siteOf, wildIn } from './terrain.js';
import { clamp, fbm, hash2, lerp, noise2, smooth } from './util.js';
import { leanOf } from './climate.js';
import { MARKS, WILDS, wildOf } from './wilds.js';

export const LAND = 320,
  SEA = 3,
  STEP_LAT = 5,
  C0 = CORE / 2;
const FIRST = [
  ['Otter', 'Ash', 'Bram', 'Wel', 'Marl', 'Sorrel', 'Linden', 'Hart'],
  ['Raven', 'Stone', 'Fell', 'Crag', 'Iron', 'Frost', 'High', 'Kestrel'],
  ['Heron', 'Reed', 'Eel', 'Mallow', 'Silt', 'Wide', 'Sedge', 'Low'],
  ['Sun', 'Ember', 'Tawny', 'Salt', 'Dun', 'Amber', 'Lark', 'Bright'],
  ['Alder', 'Moss', 'Oaken', 'Fern', 'Birch', 'Green', 'Owl', 'Elder'],
];
const LAST = [
  ['ford', 'mere', 'holm', 'stead'],
  ['gate', 'combe', 'garth', 'rigg'],
  ['wick', 'mere', 'fleet', 'ey'],
  ['well', 'field', 'ham', 'barrow'],
  ['shaw', 'ley', 'hurst', 'den'],
];
const WILD = {
  sea: [
    ['Grey', 'Whale', 'Long', 'Gull', 'Salt', 'Silver', 'Bell', 'Drowned', 'Cold', 'Quiet'],
    ['Sea', 'Sound', 'Deep', 'Water', 'Strait'],
  ],
  range: [
    ['Broken', 'Eagle', 'Thunder', 'Iron', 'Wolf', 'Cloud', 'Giant', 'Red', 'Hollow', 'White'],
    ['Mountains', 'Peaks', 'Teeth', 'Range', 'Crowns'],
  ],
  ice: [
    ['Blue', 'Silent', 'Creaking', 'Pale', 'Endless', 'Blind', 'Star', 'Bitter'],
    ['Glacier', 'Ice', 'Icefield', 'Shelf'],
  ],
};
const pickOf = (a, h) => a[Math.floor(h * a.length) % a.length];

/** Latitude in degrees at any distance north or south: positive is north of the equator. */
export const latitude = raw => {
  const d = (((raw + 90) % 360) + 360) % 360;
  return d <= 180 ? d - 90 : 270 - d;
};
export const latText = l => (Math.abs(l) < 0.5 ? 'The equator' : `${Math.round(Math.abs(l))}° ${l > 0 ? 'north' : 'south'}`);
const key = (x, z) => x + ',' + z;

/**
 * A first valley somewhere in the world: any kind of land, from the tropics to the edge of the cold, where eight people
 * could make a start, and of another kind than `not`. High ground is left out of the far north, and dry country lies mostly where deserts do.
 */
export function firstLand(rnd = Math.random, not = -1) {
  const lat = 6 + Math.floor(rnd() * 48),
    odds = [2.2, lat > 47 ? 0 : 2, 2.4, lat > 14 && lat < 38 ? 3 : lat < 47 ? 0.8 : 0, lat < 14 || lat > 40 ? 2.4 : 1.4];
  if (not >= 0) odds[not] = 0;
  let q = rnd() * odds.reduce((a, b) => a + b, 0),
    site = 0;
  while (q > odds[site]) q -= odds[site++];
  return codeSeed(1 + Math.floor(rnd() * 99998), site, lat, rnd() < 0.36, wildOf({ kind: 'valley', site, lat }, rnd()));
}
export class Globe {
  /** home: the seed of the first valley, which everything else is laid out around. */
  constructor(clim, home = clim) {
    this.clim = clim;
    this.lands = new Map();
    this.fixed = new Map();
    this.grounds = new Map();
    this.shift = 0;
    this.fixed.set('0,0', home);
    this.mid = latOf(home);
    // a world worth walking: open sea, mountains and good valleys all within a few days of the first fire
    for (let k = 0; k < 60; k++) {
      this.shift = k * 37;
      let sea = 0,
        high = 0,
        green = 0;
      for (let z = -4; z <= 4; z++)
        for (let x = -4; x <= 4; x++) {
          const t = this.lay(x, z).kind;
          if (t === 'sea') sea++;
          else if (t === 'range') high++;
          else if (t === 'valley' && Math.abs(x) + Math.abs(z) < 5) green++;
        }
      if (sea > 12 && sea < 34 && high > 7 && green > 12) break;
    }
  }
  lat(cz) {
    return latitude(this.mid - cz * STEP_LAT);
  }
  /** What lies in a land, before anybody has settled it. */
  lay(cx, cz) {
    const s = (this.clim * 7 + this.shift) & 0xffff,
      lat = this.lat(cz),
      h = k => hash2(cx * 7 + k, cz * 5 - k, s + 9);
    if (!cx && !cz) return { kind: 'valley', site: siteOf(this.fixed.get('0,0')), lat };
    if (cx === -1 && !cz) return { kind: 'valley', site: 1, lat, folk: 'hollin' };
    if (!cx && cz === 1) return { kind: 'valley', site: 2, lat, folk: 'saltmere', coast: true };
    if (cx === 1 && !cz) return { kind: 'valley', site: 2, lat, folk: 'reedwick' };
    if (Math.abs(lat) >= 70) return { kind: 'ice', site: 1, lat };
    if (Math.abs(cx) === 1 && cz === 1 && coastOf(this.fixed.get('0,0'))) return { kind: 'sea', site: 0, lat }; // the first valley lies on an estuary
    if (!cx && cz === 2) return { kind: 'sea', site: 0, lat };
    if (cx === -2 && !cz) return { kind: 'range', site: 1, lat };
    const e = noise2(cx * 0.37 + 0.31, cz * 0.37 + 0.17, s) * 0.72 + noise2(cx * 0.93, cz * 0.93, s + 5) * 0.28,
      near = Math.max(Math.abs(cx), Math.abs(cz)) < 2;
    if (e < 0.4 && !near) return { kind: 'sea', site: 0, lat };
    const ridge = 1 - Math.abs(noise2(cx * 0.41 + 5.2, cz * 0.33 + 1.9, s + 31) * 2 - 1);
    if (ridge > 0.84 && !near) return { kind: 'range', site: 1, lat };
    const wet = noise2(cx * 0.45, cz * 0.45, s + 53),
      A = Math.abs(lat),
      belt = A > 12 && A < 36 ? 0.62 : A < 12 ? 0.05 : 0.22;
    const site = wet < belt ? 3 : ridge > 0.7 ? 1 : wet > 0.66 || (A < 12 && wet > 0.4) ? 4 : h(1) < 0.42 ? 2 : 0;
    return { kind: 'valley', site, lat };
  }
  land(cx, cz) {
    const k = key(cx, cz);
    let L = this.lands.get(k);
    if (L) return L;
    L = { cx, cz, ...this.lay(cx, cz) };
    const h = q => hash2(cx * 13 + q, cz * 11 + q * 3, this.clim + 71),
      was = this.fixed.get(k);
    if (L.kind === 'valley' && !L.coast)
      L.coast = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([a, b]) => this.lay(cx + a, cz + b).kind === 'sea');
    if (was !== undefined) {
      L.kind = 'valley';
      L.site = siteOf(was);
      L.seed = was;
      L.folk = undefined;
    }
    L.name =
      L.kind === 'valley'
        ? pickOf(FIRST[L.site], h(2)) + pickOf(LAST[L.site], h(3))
        : `The ${pickOf(WILD[L.kind][0], h(2))} ${pickOf(WILD[L.kind][1], h(3))}`;
    const f = cx * 0.618 + cz * 0.414 + h(5) * 0.24;
    L.wild = was !== undefined ? wildIn(was) : wildOf(L, f - Math.floor(f));
    L.seed ??= codeSeed(1 + Math.floor(h(1) * 99998), L.site, L.lat, L.coast, L.wild);
    this.lands.set(k, L); // stepped along, so that neighbours differ
    // its landmark stands well away from the valley floor and from the river
    let a = h(6) * 6.283,
      x = 0,
      z = 0;
    for (let q = 0; q < 12; q++, a += 0.9) {
      const R = L.kind === 'valley' ? 104 : 52;
      x = cx * LAND + C0 + Math.cos(a) * R;
      z = cz * LAND + C0 + Math.sin(a) * R;
      if (L.kind === 'sea' || L.kind === 'ice' || this.riverDist(cx, x, z) > 24) break;
    }
    L.mark = WILDS[L.wild].mark;
    L.mx = x;
    L.mz = z;
    return L;
  }
  /** A settlement stands here with its own seed (old saves have valleys that this world did not choose). */
  fix(cx, cz, seed) {
    const k = key(cx, cz);
    if (this.fixed.get(k) === seed) return;
    this.fixed.set(k, seed);
    this.lands.clear();
    this.grounds.delete(k);
    this.ways = null;
  }
  shape(L) {
    return (L.shape ||= new Shape(L.seed));
  }
  /** The real ground of a settled valley, stone for stone. */
  terrain(L) {
    const k = key(L.cx, L.cz);
    let T = this.grounds.get(k);
    if (!T || T.seed !== L.seed) {
      this.grounds.set(k, (T = new Terrain(L.seed)));
      if (this.grounds.size > 14) this.grounds.delete(this.grounds.keys().next().value);
    }
    return T;
  }
  /** The trodden roads from the first valley to its neighbours: [from, to, bend], in squares of the world. */
  roads() {
    if (this.ways) return this.ways;
    const T = [
      [0, 0],
      [-1, 0],
      [1, 0],
      [0, 1],
    ].map(([a, b]) => {
      const t = this.terrain(this.land(a, b)).exits;
      return Object.fromEntries(Object.entries(t).map(([k, [x, z]]) => [k, [x + a * LAND, z + b * LAND]]));
    });
    return (this.ways = [
      [T[0].west, T[1].east, 9],
      [T[0].east, T[2].west, -8],
      [T[0].south, [this.terrain(this.land(0, 1)).home.x, LAND + 1], 10],
    ]);
  }
  /** A point `u` of the way along a road, 0 to 1. */
  along([a, b, bend], u) {
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      l = Math.hypot(dx, dz),
      o = Math.sin(u * Math.PI) * bend + Math.sin(u * 14) * 2.2 * Math.sin(u * Math.PI);
    return [a[0] + dx * u - (dz / l) * o, a[1] + dz * u + (dx / l) * o];
  }
  /** Which land a point belongs to. */
  cell(X, Z) {
    return [Math.floor((X - C0) / LAND + 0.5), Math.floor((Z - C0) / LAND + 0.5)];
  }

  /** The river of a column of lands: its middle at any z. One river runs the whole way, from range to sea. */
  riverX(cx, Z) {
    const cz = Math.floor((Z - C0) / LAND + 0.5),
      b = Z - C0 - cz * LAND,
      w = 1 - 0.5 * smooth(88, 160, Math.abs(b)),
      L = this.land(cx, cz),
      x = this.shape(L).riverX(Z - cz * LAND);
    if (w >= 1) return cx * LAND + x;
    const o = cz + (b > 0 ? 1 : -1),
      roam = (fbm(Z * 0.009, cx * 7.7, (this.clim & 1023) + 3, 2) - 0.5) * 210 * smooth(88, 142, Math.abs(b)); // between valleys it goes where it likes
    return cx * LAND + lerp(this.shape(this.land(cx, o)).riverX(Z - o * LAND), x, w) + roam;
  }
  /** The same at whole and half steps, remembered: the river is asked for all day long. */
  bend(cx, Z) {
    const k = Math.round(Z * 2),
      T = (this.bends ||= new Map()),
      key = cx * 4e6 + k;
    if (k !== Z * 2) return this.riverX(cx, Z);
    let v = T.get(key);
    if (v === undefined) {
      if (T.size > 40000) T.clear();
      T.set(key, (v = this.riverX(cx, Z)));
    }
    return v;
  }
  riverDist(cx, X, Z) {
    let best = 1e9;
    for (let k = -14; k <= 14; k += 2) {
      const dx = this.bend(cx, Z + k) - X,
        d = dx * dx + k * k;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
  /** Ground of one land as it would run on for ever, before its neighbours have their say. Valleys tell their own (terrain.js). */
  ground(L, X, Z, d, west, o, w) {
    const x = X - L.cx * LAND,
      z = Z - L.cz * LAND,
      W = WILDS[L.wild];
    o.md = Math.hypot(X - L.mx, Z - L.mz);
    o.lake = -99;
    o.free = 1;
    o.far = 999;
    let h;
    if (L.kind === 'valley') {
      const S = this.shape(L);
      h = S.ground(x, z, d, west, S.plain(clamp(z, -96, 224)), o);
    } else {
      h = this.bare(L, X, Z, d);
      const k = !W.ground ? 0 : L.kind === 'range' ? smooth(9, 32, d) : 1;
      if (k > 0) h = lerp(h, W.ground(x, z, 7.4, d, (L.seed & 1023) + 11, o), k);
      if (k < 0.97 && o.lake > -50) {
        h = Math.max(h, o.lake + 0.6);
        o.lake = -99;
      }
    }
    if (w < 0.72 && o.lake > -50) {
      h = Math.max(h, o.lake + 0.6);
      o.lake = -99;
    }
    return h;
  }
  /** Seas, ice and mountains, without the character of the one land. */
  bare(L, X, Z, d) {
    const z = Z - L.cz * LAND,
      F = this.shape(L).plain(clamp(z, -96, 224)),
      s = L.seed & 1023;
    if (L.kind === 'sea') {
      const e = fbm(X * 0.011, Z * 0.011, s + 13, 3);
      return -5 + fbm(X * 0.04, Z * 0.04, s, 2) * 4 + smooth(0.6, 0.74, e) * 17;
    }
    if (L.kind === 'ice') {
      const v = noise2(X * 0.05, Z * 0.05, s + 6);
      return (
        17 + fbm(X * 0.012, Z * 0.012, s, 3) * 20 - (Math.abs(noise2(X * 0.09 + v * 2, Z * 0.022, s + 2) - 0.5) < 0.028 ? 6 : 0)
      );
    }
    const r = 1 - Math.abs(noise2(X * 0.0125, Z * 0.0125, s) * 2 - 1),
      q = 1 - Math.abs(noise2(X * 0.034, Z * 0.034, s + 7) * 2 - 1),
      up = 7 + Math.pow(r, 1.7) * 48 + q * q * 17 * (0.35 + r) + fbm(X * 0.1, Z * 0.1, s + 3, 2) * 5;
    return d < 5.2 ? F - 1.75 : F + 0.4 + up * smooth(5, 60, d);
  }
  /** Everything about one point of the world. The answer is shared: read it before asking again. */
  at(X, Z, o = (this._o ||= {})) {
    let cx = Math.floor((X - C0) / LAND + 0.5),
      cz = Math.floor((Z - C0) / LAND + 0.5),
      a = X - C0 - cx * LAND,
      b = Z - C0 - cz * LAND;
    const m = Math.max(Math.abs(a), Math.abs(b));
    if (m > 86) {
      const q = 74 * smooth(86, 126, m);
      a += (fbm(X * 0.017, Z * 0.017, 91, 3) - 0.5) * q * 1.5 + (noise2(X * 0.0061, Z * 0.0061, 93) - 0.5) * q * 1.7;
      b += (fbm(X * 0.017, Z * 0.017, 191, 3) - 0.5) * q * 1.5 + (noise2(X * 0.0061, Z * 0.0061, 193) - 0.5) * q * 1.7;
      if (a > 160) {
        a -= LAND;
        cx++;
      } else if (a < -160) {
        a += LAND;
        cx--;
      }
      if (b > 160) {
        b -= LAND;
        cz++;
      } else if (b < -160) {
        b += LAND;
        cz--;
      }
    } // coasts and foothills wander
    const wx = 1 - 0.5 * smooth(88, 160, Math.abs(a)),
      wz = 1 - 0.5 * smooth(88, 160, Math.abs(b)),
      ox = cx + (a > 0 ? 1 : -1),
      oz = cz + (b > 0 ? 1 : -1);
    o.land = this.land(cx, cz);
    const aux = (o.aux ||= [{}, {}, {}, {}]),
      r = noise2((X + Z * 0.7) * 0.045, (Z - X * 0.7) * 0.045, 77) * 0.42 + hash2(X | 0, Z | 0, 77) * 0.08;
    let h = 0,
      turn = 0,
      near = 1e9,
      flow = 0,
      F = 0;
    for (let i = 0; i < 2; i++) {
      const u = i ? 1 - wx : wx;
      if (u <= 0) continue;
      const c = i ? ox : cx,
        d = this.riverDist(c, X, Z),
        west = X < this.riverX(c, Z);
      if (d < near) near = d;
      for (let j = 0; j < 2; j++) {
        const v = u * (j ? 1 - wz : wz);
        if (v <= 0) continue;
        const q = this.land(c, j ? oz : cz);
        h += v * this.ground(q, X, Z, d, west, aux[i * 2 + j], v);
        aux[i * 2 + j].land = q;
        if (!i && j && 1 - wz > 0.27 + r * 0.46) turn = 1;
        if (i && !j && 1 - wx > 0.27 + r * 0.46) turn = 2;
        F += v * this.shape(q).plain(clamp(Z - q.cz * LAND, -96, 224));
        if (q.kind === 'valley' || q.kind === 'range') flow += v;
      }
    }
    o.look = aux[turn];
    o.lake = aux[0].lake;
    o.h = h;
    o.d = near;
    o.flow = flow;
    o.plain = F;
    o.a = a;
    o.b = b;
    o.cx = cx;
    o.cz = cz;
    o.lat = latitude(45 - ((Z - C0) / LAND) * STEP_LAT);
    return o;
  }
  /** What a valley's square is made of here, or -1 where the land is no valley. A settled valley may know better. */
  sort(o, X, Z) {
    const L = o.look.land;
    return L.kind === 'valley' && o.flow > 0.5
      ? this.shape(L).sort(X - L.cx * LAND, Z - L.cz * LAND, level(o.h, o.d), o.d, o.plain, o.look.far)
      : -1;
  }
  /**
   * Colour of the ground: [red, green, blue, 1 if grass]. `o` is what at() said, `kind` what the square is made of.
   * The valley being played, the ones round it and the open country all take their colour from here.
   */
  paint(o, X, Z, kind = this.sort(o, X, Z)) {
    const L = o.look.land,
      W = WILDS[L.wild],
      h = o.h,
      x = X - L.cx * LAND,
      z = Z - L.cz * LAND,
      r = hash2(X | 0, Z | 0, 5),
      T = 11 + leanOf(o.lat) - Math.max(0, h - 10) * 0.3,
      n = noise2(X * 0.035, Z * 0.035, 4),
      up = h - o.plain,
      c = (this._c ||= [0, 0, 0, 0]);
    let s = 0.94 + r * 0.12;
    const put = (r, g, b, m = 0) => {
      c[0] = r * s;
      c[1] = g * s;
      c[2] = b * s;
      c[3] = m;
      return c;
    };
    const own = () => (W.paint && W.paint(x, z, h, (L.seed & 1023) + 11, o.look)) || null;
    if (kind === KIND.BED) {
      s = 0.8 + hash2(X | 0, Z | 0, 13) * 0.4;
      return r > 0.72 ? put(0.36, 0.36, 0.35) : r > 0.4 ? put(0.4, 0.335, 0.24) : put(0.31, 0.275, 0.21);
    }
    if (kind === KIND.DIRT) return put(0.47, 0.35, 0.22);
    if (L.kind === 'sea' || L.kind === 'ice') {
      const q = own();
      if (q) return put(q[0], q[1], q[2], q[3] || 0);
    }
    if (h < o.lake - 0.3) return put(0.36, 0.36, 0.28);
    if (h < SEA - 0.4) return h < SEA - 3 ? put(0.2, 0.22, 0.2) : put(0.42, 0.38, 0.28);
    if (L.kind === 'ice' || (T < -9 && up > 6)) return h > 26 || n > 0.42 ? put(0.84, 0.9, 0.97) : put(0.5, 0.71, 0.84); // old ice shows blue where the wind has swept it
    if (T < -3 + (n - 0.5) * 7 && up > 1) return put(0.86, 0.9, 0.96);
    if (h < SEA + 1.1 && o.flow < 0.92) return put(0.66, 0.57, 0.39);
    if (up < -0.7 && o.flow > 0.5) return put(0.33, 0.29, 0.22);
    if (kind === KIND.ROCK) return put(0.42, 0.42, 0.42);
    if (kind === KIND.SAND && o.d < 8) return put(0.66, 0.56, 0.38);
    const dry = L.kind === 'valley' && L.site === 3,
      g = dry ? [1.04, 0.94, 0.88] : T < 2.5 ? [0.98, 0.9, 0.72] : T > 20 ? [0.78, 1.02, 0.7] : [1, 1, 1],
      q = own(),
      k = L.kind === 'valley' ? smooth(0.12, 0.72, o.look.free) : 1; // the land's own colours come up out of the floodplain
    if (q && q[3]) {
      if (kind === KIND.SAND && k < 0.5) return put(0.68, 0.54, 0.34);
      return put(lerp(g[0], q[0], k), lerp(g[1], q[1], k), lerp(g[2], q[2], k), 1);
    }
    if (q && (kind === KIND.SAND || k > noise2(X * 0.16, Z * 0.16, 6) * 0.75 + r * 0.25)) return put(q[0], q[1], q[2]);
    if (kind === KIND.SAND) return put(0.68, 0.54, 0.34);
    if (L.kind !== 'valley' && up > 17 + n * 10) return put(0.42, 0.42, 0.43);
    return put(g[0], g[1], g[2], 1);
  }
  /** Name of the ground for the map and the scouts' report. */
  climate(L) {
    const T = Math.round(11 + leanOf(L.lat) + (L.kind === 'valley' ? SITES[L.site].lean : 0));
    return {
      mean: T,
      word:
        T > 22
          ? 'Hot all year'
          : T > 16
            ? 'Warm'
            : T > 8
              ? 'Four fair seasons'
              : T > 3
                ? 'Cool, with a long winter'
                : T > -3
                  ? 'Cold, with a short summer'
                  : 'Frozen',
    };
  }
}
export { latOf, MARKS, WILDS };
