// What makes one land unlike the next. Each has a character: a shape of ground, a palette, things that grow and
// graze there, and one landmark. Everything is a sum over the land's own number, so it is the same every time.
import { clamp, fbm, hash2, lerp, noise2, smooth } from './util.js';

/** Nearest of a scatter of points: distance to it, how far in from its border, and its own number. */
const C = { d: 0, e: 0, id: 0, x: 0, z: 0 };
export function cells(X, Z, size, s) {
  const u = X / size,
    v = Z / size,
    a = Math.floor(u),
    b = Math.floor(v);
  let d1 = 9,
    d2 = 9;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const h = hash2(a + i, b + j, s),
        x = a + i + 0.2 + h * 0.6,
        z = b + j + 0.2 + hash2(a + i, b + j, s + 7) * 0.6,
        d = Math.hypot(x - u, z - v);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        C.id = hash2(a + i, b + j, s + 3);
        C.x = x * size;
        C.z = z * size;
      } else if (d < d2) d2 = d;
    }
  C.d = d1 * size;
  C.e = (d2 - d1) * size;
  return C;
}
/** Patches with ragged edges, laid askew so that none runs along the grid. */
const mottle = (X, Z, f, s) =>
  fbm((X * 0.81 + Z * 0.59 + 311) * f, (Z * 0.81 - X * 0.59 + 173) * f, s, 3) + (hash2(X | 0, Z | 0, 31) - 0.5) * 0.05;
const ridge = (x, z, s) => 1 - Math.abs(noise2(x, z, s) * 2 - 1);
const hollow = (h, m, bank, lake, deep) => {
  const low = Math.max(bank, Math.min(h, bank + 1.5));
  return m > 0 ? lerp(low, lake - deep, smooth(0, 1, m)) : lerp(h, low, smooth(-1.6, 0, m));
}; // the shore comes down gently

/**
 * ground: height (F is the level of the plain, o.lake may be set to a water level) · paint: colour, or nothing to keep the usual
 * tree: how thick the woods are (0.5 usual, higher is thinner) and which trees · props: [kind, chance] · herd: who grazes · mark: its landmark
 */
export const WILDS = {
  meadow: {
    say: 'flower meadows that run on for days',
    ground: (X, Z, F, d, s) => F + 2 + fbm(X * 0.016, Z * 0.016, s, 3) * 13,
    paint: (X, Z, h, s) => {
      const n = mottle(X, Z, 0.04, s + 4),
        q = hash2(X | 0, Z | 0, s);
      return n > 0.52 && q > 0.45
        ? [
            [0.86, 0.32, 0.36],
            [0.92, 0.78, 0.24],
            [0.62, 0.42, 0.82],
            [0.94, 0.92, 0.86],
          ][Math.floor(noise2(X * 0.018, Z * 0.018, s + 8) * 3.99)]
        : [1.02, 1.05, 0.86, 1];
    },
    tree: [0.6, 0, 2],
    props: [
      ['bush', 0.03],
      ['flower', 0.2],
    ],
    herd: 'deer',
    mark: 'ring',
  },
  lakes: {
    say: 'a hundred lakes, each stiller than the last',
    ground: (X, Z, F, d, s, o) => {
      const m = (fbm(X * 0.0155, Z * 0.0155, s + 2, 3) - 0.54) / 0.1;
      o.lake = F + 2;
      return hollow(F + 3 + fbm(X * 0.022, Z * 0.022, s, 3) * 13, m + 0.35, F + 2.6, F + 2, 3.6);
    },
    paint: (X, Z, h) => [0.86, 1.02, 0.86, 1],
    tree: [0.48, 1, 2, 3],
    props: [
      ['reed', 0.05],
      ['rock', 0.02],
    ],
    herd: 'geese',
    mark: 'tree',
  },
  downs: {
    say: 'bare chalk downs, white where the turf has slipped',
    ground: (X, Z, F, d, s) => F + 3 + Math.pow(fbm(X * 0.0125, Z * 0.0125, s, 2), 1.5) * 38,
    paint: (X, Z, h, s, o) => (o.md > 27 && mottle(X, Z, 0.05, s) > 0.6 ? [0.86, 0.85, 0.78] : [1.2, 1.12, 0.8, 1]),
    tree: [0.72, 0, 2],
    props: [
      ['rock', 0.008],
      ['flower', 0.05],
    ],
    herd: 'sheep',
    mark: 'horse',
  },
  autumn: {
    say: 'woods that burn red and gold all year',
    ground: (X, Z, F, d, s) => F + 2 + fbm(X * 0.024, Z * 0.024, s, 4) * 22,
    paint: (X, Z) => (hash2(X | 0, Z | 0, 6) > 0.6 ? [0.42, 0.17, 0.05] : [1.25, 0.86, 0.5, 1]),
    tree: [0.4, 6, 7, 6, 2],
    props: [
      ['rock', 0.02],
      ['bush', 0.03],
    ],
    herd: 'deer',
    mark: 'tower',
  },
  crags: {
    say: 'grey tors, piled up like giants\u2019 toys',
    ground: (X, Z, F, d, s) => {
      const c = cells(X, Z, 34, s);
      return F + 3 + fbm(X * 0.03, Z * 0.03, s, 3) * 9 + (c.id > 0.4 ? smooth(11, 5, c.d) * (8 + c.id * 22) : 0);
    },
    paint: (X, Z, h, s) => (cells(X, Z, 34, s).d < 11 && C.id > 0.4 ? [0.44, 0.45, 0.47] : [0.86, 0.84, 0.66, 1]),
    tree: [0.6, 1, 3],
    props: [['rock', 0.09]],
    herd: 'goat',
    mark: 'arch',
  },
  heather: {
    say: 'high moor, purple to the skyline',
    ground: (X, Z, F, d, s, o) => {
      const m = (noise2(X * 0.035, Z * 0.035, s + 5) - 0.82) / 0.08;
      o.lake = F + 7;
      return hollow(F + 8 + fbm(X * 0.015, Z * 0.015, s, 3) * 17, m, F + 7.6, F + 7, 1.6);
    },
    paint: (X, Z, h, s) => {
      const n = mottle(X, Z, 0.045, s);
      return n > 0.44 ? [0.17 + n * 0.07, 0.1, 0.17 + n * 0.05] : [0.96, 0.88, 0.55, 1];
    },
    tree: [0.8, 1],
    props: [
      ['rock', 0.035],
      ['bush', 0.05],
    ],
    herd: 'deer',
    mark: 'ring',
  },
  fen: {
    say: 'fen and black water, loud with birds',
    ground: (X, Z, F, d, s, o) => {
      const n = fbm(X * 0.04, Z * 0.04, s, 3);
      o.lake = F + 0.4;
      return F - 0.9 + n * 3.4 + smooth(0.62, 0.72, noise2(X * 0.02, Z * 0.02, s + 9)) * 4;
    },
    paint: (X, Z, h) => [0.72, 0.8, 0.5, 1],
    tree: [0.66, 0, 2],
    props: [
      ['reed', 0.3],
      ['snag', 0.02],
    ],
    herd: 'geese',
    mark: 'boat',
  },
  steppe: {
    say: 'a sea of golden grass with no end in sight',
    ground: (X, Z, F, d, s) => F + 2 + fbm(X * 0.009, Z * 0.009, s, 3) * 8,
    paint: (X, Z, h, s) => [1.42 + noise2(X * 0.03, Z * 0.03, s) * 0.26, 1.02, 0.56, 1],
    tree: [0.86, 0],
    props: [
      ['bush', 0.02],
      ['rock', 0.005],
    ],
    herd: 'bison',
    mark: 'barrow',
  },
  mesa: {
    say: 'red tablelands, banded like a cut cake',
    ground: (X, Z, F, d, s) => {
      const t = fbm(X * 0.0135, Z * 0.0135, s, 3),
        e = noise2(X * 0.13, Z * 0.13, s) * 0.025;
      return (
        F +
        2 +
        noise2(X * 0.05, Z * 0.05, s) * 2 +
        smooth(0.5, 0.53, t + e) * 13 +
        smooth(0.57, 0.6, t + e) * 11 +
        smooth(0.65, 0.68, t + e) * 9
      );
    },
    paint: (X, Z, h) =>
      [
        [0.5, 0.2, 0.09],
        [0.62, 0.32, 0.15],
        [0.42, 0.13, 0.06],
        [0.7, 0.48, 0.28],
        [0.5, 0.23, 0.12],
      ][((h * 0.55) | 0) % 5],
    tree: [0.9, 5],
    props: [
      ['cactus', 0.035],
      ['rock', 0.03],
      ['bush', 0.02],
    ],
    herd: 'camel',
    mark: 'arch',
  },
  dunes: {
    say: 'dunes that walk a little every night',
    ground: (X, Z, F, d, s) => {
      const w = noise2(X * 0.012, Z * 0.012, s) * 5;
      return (
        F + 2 + Math.pow(ridge(X * 0.026 + Z * 0.012 + w, Z * 0.02, s), 1.6) * 15 + ridge(X * 0.08 + w, Z * 0.05, s + 3) * 1.6
      );
    },
    paint: (X, Z, h, s) => {
      const v = 0.9 + noise2(X * 0.02, Z * 0.02, s) * 0.18;
      return [0.86 * v, 0.66 * v, 0.38 * v];
    },
    tree: [1, 5],
    props: [['bone', 0.003]],
    herd: 'camel',
    mark: 'head',
  },
  oasis: {
    say: 'springs in the sand, ringed with palms',
    ground: (X, Z, F, d, s, o) => {
      const c = cells(X, Z, 78, s);
      o.lake = F + 2;
      o.palm = c.d;
      return hollow(
        F + 4 + ridge(X * 0.03 + Z * 0.01, Z * 0.02, s) * 9 * smooth(18, 34, c.d),
        (17 - c.d) / 12,
        F + 2.6,
        F + 2,
        3,
      );
    },
    paint: (X, Z, h, s, o) => (o.palm < 27 ? [0.95, 1.2, 0.6, 1] : [0.84, 0.65, 0.4]),
    tree: [0.95, 4],
    props: [['palm', 0.035]],
    herd: 'camel',
    mark: 'head',
  },
  giants: {
    say: 'trees as tall as hills, and dusk beneath them at noon',
    ground: (X, Z, F, d, s) => F + 2 + fbm(X * 0.02, Z * 0.02, s, 3) * 15,
    paint: () => [0.66, 0.86, 0.6, 1],
    tree: [0.44, 1, 0, 3],
    props: [
      ['giant', 0.05],
      ['fern', 0.12],
    ],
    herd: 'deer',
    mark: 'tree',
  },
  blossom: {
    say: 'valleys white and pink with blossom',
    ground: (X, Z, F, d, s) => F + 2 + fbm(X * 0.018, Z * 0.018, s, 3) * 17,
    paint: (X, Z) => (hash2(X | 0, Z | 0, 12) > 0.78 ? [0.8, 0.4, 0.5] : [0.94, 1.1, 0.8, 1]),
    tree: [0.42, 8, 8, 9],
    props: [['flower', 0.08]],
    herd: 'deer',
    mark: 'gate',
  },
  karst: {
    say: 'green towers of stone standing in mist',
    ground: (X, Z, F, d, s, o) => {
      const c = cells(X, Z, 38, s);
      o.tower = c.d;
      o.lake = F + 0.6;
      return (
        F -
        0.2 +
        noise2(X * 0.05, Z * 0.05, s) * 3 +
        (c.id > 0.3 ? smooth(13.5, 9.5, c.d + noise2(X * 0.2, Z * 0.2, s) * 3) * (16 + c.id * 34) : 0)
      );
    },
    paint: (X, Z, h, s, o) =>
      o.tower > 8 && o.tower < 15 && cells(X, Z, 38, s).id > 0.3 ? [0.2, 0.2, 0.17] : [0.64, 1.08, 0.56, 1],
    tree: [0.46, 0, 4],
    props: [
      ['fern', 0.12],
      ['reed', 0.03],
    ],
    herd: 'geese',
    mark: 'gate',
  },
  jungle: {
    say: 'jungle, steaming and full of eyes',
    ground: (X, Z, F, d, s) => F + 1.5 + fbm(X * 0.022, Z * 0.022, s, 4) * 19,
    paint: () => [0.56, 0.98, 0.5, 1],
    tree: [0.33, 0, 4, 0, 4],
    props: [
      ['fern', 0.26],
      ['giant', 0.014],
      ['flower', 0.03],
    ],
    herd: 'elephant',
    mark: 'temple',
  },
  savanna: {
    say: 'dry gold plains under flat-topped trees',
    ground: (X, Z, F, d, s) => {
      const c = cells(X, Z, 96, s);
      return F + 2 + fbm(X * 0.011, Z * 0.011, s, 3) * 7 + (c.id > 0.55 ? smooth(15, 7, c.d) * 13 : 0);
    },
    paint: (X, Z, h, s) => (cells(X, Z, 96, s).d < 13 && C.id > 0.55 ? [0.4, 0.21, 0.12] : [1.4, 0.98, 0.52, 1]),
    tree: [0.7, 10],
    props: [
      ['acacia', 0.02],
      ['mound', 0.012],
      ['bush', 0.03],
    ],
    herd: 'elephant',
    mark: 'tree',
  },
  tundra: {
    say: 'open tundra, red with moss and dotted with tarns',
    ground: (X, Z, F, d, s, o) => {
      const m = (noise2(X * 0.045, Z * 0.045, s + 5) - 0.66) / 0.12;
      o.lake = F + 2;
      return hollow(F + 3 + fbm(X * 0.014, Z * 0.014, s, 3) * 10, m, F + 2.6, F + 2, 1.8);
    },
    paint: (X, Z, h, s) => {
      const n = mottle(X, Z, 0.06, s);
      return n > 0.55 ? [0.34, 0.09, 0.045] : n > 0.47 ? [0.4, 0.33, 0.15] : [0.95, 0.86, 0.6, 1];
    },
    tree: [0.8, 3],
    props: [['rock', 0.05]],
    herd: 'reindeer',
    mark: 'cairn',
  },
  // mountains
  alps: {
    say: 'snow peaks above dark forests',
    ground: null,
    tree: [0.44, 1, 3],
    props: [['rock', 0.03]],
    herd: 'goat',
    mark: 'gate',
  },
  spires: {
    say: 'needles of red rock, a thousand of them',
    ground: (X, Z, F, d, s) => {
      const c = cells(X, Z, 17, s);
      return (
        F +
        3 +
        fbm(X * 0.02, Z * 0.02, s, 3) * 14 +
        smooth(6.4, 3.2, c.d) * (10 + c.id * 34) * smooth(0.36, 0.5, fbm(X * 0.012, Z * 0.012, s + 6, 2))
      );
    },
    paint: (X, Z, h) =>
      [
        [0.46, 0.2, 0.12],
        [0.58, 0.32, 0.19],
        [0.36, 0.14, 0.085],
      ][((h * 0.6) | 0) % 3],
    tree: [0.62, 1, 2],
    props: [
      ['rock', 0.03],
      ['bush', 0.03],
    ],
    herd: 'goat',
    mark: 'arch',
  },
  // seas
  isles: {
    say: 'green islands, more than anyone could count',
    ground: (X, Z, F, d, s) => {
      const c = cells(X, Z, 74, s),
        r = 12 + c.id * 20,
        k = c.d + (noise2(X * 0.07, Z * 0.07, s) - 0.5) * 14;
      return -5 + smooth(r + 13, r - 4, k) * 9.4 + smooth(r - 3, 0, k) * (4 + c.id * 20);
    },
    paint: null,
    tree: [0.46, 0, 2],
    props: [['rock', 0.02]],
    herd: 'whale',
    mark: 'head',
  },
  open: { say: 'open water, and whales', ground: null, tree: [1, 0], props: [], herd: 'whale', mark: 'boat' },
  reef: {
    say: 'warm shallows over white sand and coral',
    ground: (X, Z, F, d, s) => {
      const n = fbm(X * 0.021, Z * 0.021, s, 3),
        c = cells(X, Z, 92, s);
      return lerp(-3.5, 2.2, smooth(0.4, 0.6, n)) + smooth(15, 5, c.d) * 5;
    },
    paint: (X, Z, h, s) => (h < 3 ? (noise2(X * 0.16, Z * 0.16, s) > 0.68 ? [0.86, 0.36, 0.42] : [0.92, 0.88, 0.7]) : null),
    tree: [0.5, 4],
    props: [['palm', 0.05]],
    herd: null,
    mark: 'boat',
  },
  stacks: {
    say: 'sea cliffs and pillars white with birds',
    ground: (X, Z, F, d, s) => {
      const c = cells(X, Z, 43, s);
      return -5 + noise2(X * 0.05, Z * 0.05, s) * 3 + (c.id > 0.35 ? smooth(10, 6.5, c.d) * (18 + c.id * 22) : 0);
    },
    paint: (X, Z, h, s) => (h > 3 ? (cells(X, Z, 43, s).d < 5 ? [0.8, 1, 0.7, 1] : [0.5, 0.49, 0.47]) : null),
    tree: [0.9, 1],
    props: [],
    herd: null,
    mark: 'arch',
  },
  bergs: {
    say: 'a cold sea crowded with icebergs',
    ground: (X, Z, F, d, s, o) => {
      const c = cells(X, Z, 46, s),
        r = 5 + c.id * 11;
      o.berg = c.d < r ? 1 : 0;
      return (
        -5 +
        (c.id > 0.25
          ? smooth(r + 1.5, r - 1.5, c.d + (noise2(X * 0.16, Z * 0.16, s) - 0.5) * 5) * (9 + c.id * 15 + (X - c.x) * 0.25)
          : 0)
      );
    },
    paint: (X, Z, h) => (h > 2 ? (hash2(X | 0, Z | 0, 2) > 0.7 ? [0.62, 0.82, 0.94] : [0.88, 0.94, 1]) : null),
    tree: [1, 3],
    props: [],
    herd: null,
    mark: 'boat',
  },
  // ice
  icefield: {
    say: 'blue ice, split by crevasses',
    ground: null,
    tree: [1, 3],
    props: [['shard', 0.012]],
    herd: 'penguin',
    mark: 'cairn',
  },
  nunatak: {
    say: 'black peaks standing out of the ice',
    ground: (X, Z, F, d, s) => {
      const c = cells(X, Z, 88, s);
      return 15 + fbm(X * 0.014, Z * 0.014, s, 3) * 13 + (c.id > 0.3 ? Math.pow(clamp(1 - c.d / 27), 1.3) * (26 + c.id * 34) : 0);
    },
    paint: (X, Z, h, s, o) => (cells(X, Z, 88, s).d < 22 && C.id > 0.3 && mottle(X, Z, 0.13, s) > 0.42 ? [0.2, 0.2, 0.23] : null),
    tree: [1, 3],
    props: [['shard', 0.01]],
    herd: 'penguin',
    mark: 'arch',
  },
  springs: {
    say: 'hot springs of every colour, steaming in the ice',
    ground: (X, Z, F, d, s, o) => {
      const c = cells(X, Z, 42, s);
      o.pool = c.d / (6 + c.id * 6);
      o.hue = c.id;
      o.lake = 17;
      return o.pool < 1
        ? 17 - 2.6 * smooth(1, 0.4, o.pool)
        : 17.6 + smooth(1.2, 2.6, o.pool) * (3 + fbm(X * 0.02, Z * 0.02, s, 3) * 15);
    },
    paint: (X, Z, h, s, o) =>
      o.pool < 0.75
        ? [0.1, 0.6, 0.72]
        : o.pool < 1.05
          ? [0.95, 0.72, 0.16]
          : o.pool < 1.3
            ? [0.84, 0.36, 0.12]
            : o.pool < 1.7
              ? [0.62, 0.5, 0.4]
              : null,
    tree: [1, 3],
    props: [['shard', 0.004]],
    herd: 'penguin',
    mark: 'smoke',
  },
};
/** Which character a land has. Neighbours of the same kind are kept from being twins. */
export function wildOf(L, r) {
  const A = Math.abs(L.lat),
    of = (...k) => k[Math.floor(r * k.length) % k.length];
  if (L.folk) return { hollin: 'crags', saltmere: 'fen', reedwick: 'lakes' }[L.folk];
  if (L.kind === 'ice') return of('icefield', 'nunatak', 'springs');
  if (L.kind === 'sea')
    return A > 57
      ? of('bergs', 'bergs', 'stacks')
      : A < 36
        ? of('reef', 'isles', 'reef', 'isles')
        : of('isles', 'stacks', 'open', 'isles');
  if (L.kind === 'range') return A < 42 ? of('spires', 'alps', 'spires') : of('alps', 'alps', 'spires');
  if (L.site === 3) return A < 36 ? of('mesa', 'dunes', 'oasis', 'mesa', 'savanna') : of('mesa', 'steppe', 'mesa');
  if (A > 58) return of('tundra', 'lakes', 'tundra', 'heather');
  if (A < 23) return of('karst', 'jungle', 'savanna', 'jungle', 'karst');
  return [
    of('meadow', 'downs', 'lakes', 'autumn', 'blossom'),
    of('crags', 'heather', 'lakes'),
    of('steppe', 'fen', 'meadow', 'lakes'),
    0,
    of('giants', 'autumn', 'blossom', 'giants'),
  ][L.site];
}
/** The characters by number, so that a seed can carry one. New ones go at the end. */
export const NAMES = [
  'meadow',
  'lakes',
  'downs',
  'autumn',
  'crags',
  'heather',
  'fen',
  'steppe',
  'mesa',
  'dunes',
  'oasis',
  'giants',
  'blossom',
  'karst',
  'jungle',
  'savanna',
  'tundra',
];
export const MARKS = {
  ring: ['The Counting Stones', 'A ring of standing stones. Nobody knows who raised them.'],
  tree: ['The Oldest Tree', 'One tree, broader than a longhouse.'],
  horse: ['The White Horse', 'A great horse cut into the chalk.'],
  tower: ['The Broken Tower', 'A tower with no door and no roof.'],
  arch: ['The Doorway', 'An arch of rock with the sky in it.'],
  barrow: ['The King\u2019s Barrow', 'A grave mound, ringed with spears of stone.'],
  boat: ['The Lost Ship', 'A ship\u2019s ribs, a very long way from any harbour.'],
  head: ['The Buried King', 'A stone face, asleep in the sand.'],
  gate: ['The Empty Gate', 'A red gate with nothing behind it but wind.'],
  temple: ['The Sunken Steps', 'A stepped temple, deep under the leaves.'],
  cairn: ['The Last Cairn', 'Stones piled by someone who came this far before you.'],
  smoke: ['The Breathing Ground', 'Steam and smoke come up out of the earth here.'],
};
