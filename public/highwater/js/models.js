// Voxel models, each a list of boxes merged into one geometry with baked vertex colours.
import { clamp, hash2, lerp } from './util.js';
import { BUILD, DEEP, WHEELS } from './defs.js';
import { STALLS } from './market.js';
import { balloonBoxes } from './balloon.js';
import { shape } from './works.js';
const THREE = window.THREE;

const col = new THREE.Color();
const FACES = [
  [
    1,
    0,
    0,
    [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
    0.86,
  ],
  [
    -1,
    0,
    0,
    [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
    0.82,
  ],
  [
    0,
    1,
    0,
    [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
    1,
  ],
  [
    0,
    -1,
    0,
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    0.55,
  ],
  [
    0,
    0,
    1,
    [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    0.92,
  ],
  [
    0,
    0,
    -1,
    [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    0.78,
  ],
];

/** Boxes: [x, y, z, w, h, d, colour, flags]. flags.glow marks lit windows; flags.bottom keeps the underside. */
export function mesh(boxes, seed = 1, jitter = 0.07) {
  // a face pressed flat against, or sunk into, another box can never be seen, so it is not drawn
  // boxes are filed by height, so each face is only held against those that reach its level
  const E = 0.004,
    S = 0.25,
    rows = new Map(),
    row = y => Math.floor(y / S);
  for (const b of boxes)
    for (let k = row(b[1] - E), e = row(b[1] + b[4] + E); k <= e; k++) {
      const L = rows.get(k);
      if (L) L.push(b);
      else rows.set(k, [b]);
    }
  const buried = (b, nx, ny, nz) => {
    const [x, y, z, w, h, d] = b,
      px = nx > 0 ? x + w : x,
      py = ny > 0 ? y + h : y,
      pz = nz > 0 ? z + d : z;
    for (const o of rows.get(row(ny ? py + ny * E : y + h / 2)) || []) {
      if (o === b) continue;
      if (nx ? !(o[0] < px + nx * E && o[0] + o[3] > px + nx * E) : o[0] > x + E || o[0] + o[3] < x + w - E) continue;
      if (ny ? !(o[1] < py + ny * E && o[1] + o[4] > py + ny * E) : o[1] > y + E || o[1] + o[4] < y + h - E) continue;
      if (nz ? !(o[2] < pz + nz * E && o[2] + o[5] > pz + nz * E) : o[2] > z + E || o[2] + o[5] < z + d - E) continue;
      return true;
    }
    return false;
  };
  const pos = [],
    nor = [],
    colr = [],
    glow = [],
    ind = [];
  boxes.forEach((b, n) => {
    const [x, y, z, w, h, d, c, f] = b;
    col.set(c);
    const j = 1 + (hash2(n, seed, 5) - 0.5) * 2 * jitter;
    for (const [nx, ny, nz, q, sh] of FACES) {
      if ((ny === -1 && !(f && f.bottom)) || (!(f && f.glow) && buried(b, nx, ny, nz))) continue;
      const o = pos.length / 3;
      for (const [a, e, g] of q) {
        pos.push(x + a * w, y + e * h, z + g * d);
        nor.push(nx, ny, nz);
        const ao = (ny === 0 && e === 0 ? 0.84 : 1) * sh * j;
        colr.push(col.r * ao, col.g * ao, col.b * ao);
        glow.push(f && f.glow ? f.glow : 0);
      }
      ind.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
  g.setIndex(ind);
  return g;
}

const C = {
  log: '#7a5233',
  log2: '#8d6240',
  plank: '#a87d4f',
  plank2: '#b98c5b',
  thatch: '#c9a455',
  thatch2: '#b78f43',
  stone: '#8b8d8c',
  stone2: '#75787a',
  hide: '#d8c4a0',
  hide2: '#c2a67c',
  red: '#b8432f',
  teal: '#2f7f7c',
  dark: '#3a2a20',
  rope: '#cbb58a',
  glow: '#ffc36b',
  soil: '#5a4030',
  soil2: '#6b4c37',
  white: '#efe9da',
  green: '#5f8a3a',
  brick: '#a8583c',
  brick2: '#96492f',
  tile: '#7c3a2a',
  tile2: '#8c4631',
  turf: '#6f8d43',
  turf2: '#5d7a38',
  sod: '#6a5237',
  sod2: '#5b452e',
  iron: '#4a5056',
  clay: '#a06c48',
  clay2: '#8a5a3b',
  ember: '#ff8a3a',
  pane: '#bfe0dc',
};

let shabby = 1,
  seed0 = 1,
  heavy = false,
  row = null,
  half = 0,
  top0 = 0; // `row`: who is joined on at the left and right end, `half`: from the middle to the edge of the plot // wall soundness of the building being modelled: weak walls show gaps

function frame(w, d, h, o, wall, wall2, B, gate = true) {
  if (heavy && gate) return courses(w, d, h, o, C.stone, C.stone2, B, 0.24);
  // planked walls made of horizontal logs
  const x0 = -w / 2,
    z0 = -d / 2,
    t = 0.18,
    n = Math.round(h / 0.3);
  for (let k = 0; k < n; k++) {
    const y = o + k * (h / n),
      c = k % 2 ? wall : wall2,
      e = k % 2 ? 0.1 : 0;
    if (shabby < 0.97) {
      // broken courses: short boards, with holes where the storm got in
      const m = Math.max(2, Math.round(w / 0.5)),
        keep = q => hash2(q + k * 17, seed0, 12) < 0.25 + shabby * 0.85;
      for (let q = 0; q < m; q++) {
        const x = x0 + (q * w) / m;
        if (keep(q)) B.push([x, y, z0, w / m, h / n, t, c]);
        if (keep(q + 40) && !(gate && y < o + 1.05 && Math.abs(x + w / m / 2) < 0.4))
          B.push([x, y, z0 + d - t, w / m, h / n, t, c]);
      }
      const v = Math.max(2, Math.round(d / 0.5));
      for (let q = 0; q < v; q++)
        for (const r of [0, 1]) if (keep(q + 80 + r * 30)) B.push([r ? x0 + w - t : x0, y, z0 + (q * d) / v, t, h / n, d / v, c]);
      continue;
    }
    B.push(
      [x0 - e, y, z0, w + 2 * e, h / n, t, c],
      [x0, y, z0 - e, t, h / n, d + 2 * e, c],
      [x0 + w - t, y, z0 - e, t, h / n, d + 2 * e, c],
    );
    if (gate && y < o + 1.05) {
      const s = (w - 0.62) / 2;
      B.push([x0 - e, y, z0 + d - t, s + e, h / n, t, c], [x0 + s + 0.62, y, z0 + d - t, s + e, h / n, t, c]);
    } else B.push([x0 - e, y, z0 + d - t, w + 2 * e, h / n, t, c]);
  }
  if (gate) door(B, 0, o, z0 + d - 0.02);
}

export const MILL_Y = 3.5,
  PUMP_Y = 3.2;
/** Four lattice sails around the shaft, in the mill's own space. Torn sails lose their cloth. */
function sails(hp, B, y = MILL_Y, z = 1.36, furl = false) {
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ]) {
    const box = (u, v, w, h, zz, dz, c) => {
      // u along the arm, v across it
      const x0 = dx ? (dx > 0 ? u : -u - w) : dy > 0 ? -v - h : v,
        y0 = dy ? (dy > 0 ? u : -u - w) : dx > 0 ? v : -v - h;
      B.push([x0, y + y0, z + zz, dx ? w : h, dx ? h : w, dz, c]);
    };
    box(0.1, -0.05, 2.25, 0.1, 0, 0.1, C.log);
    for (let k = 0; k < 5; k++) {
      box(0.55 + k * 0.4, 0.05, 0.05, 0.46, 0.02, 0.05, C.log2);
      if (hash2(k + dx * 5, dy + 3, 4) < hp * 1.1)
        box(0.55 + k * 0.4, furl ? 0.05 : 0.07, 0.36, furl ? 0.1 : 0.42, 0.04, furl ? 0.12 : 0.03, k % 2 ? '#e8dfc6' : C.white);
    }
  }
  B.push([-0.16, y - 0.16, z - 0.04, 0.32, 0.32, 0.2, C.dark]);
}
/** A river wheel of radius `R` about its own axle, `far` out from the wall it is joined to. */
function wheel(B, x = 0, y = 0, R = 1.05, far = 0, wall = 1) {
  const r = R - 0.14,
    W = far ? 0.5 : 0.32,
    n = Math.round(10 * R),
    m = n * 2;
  if (far) B.push([x - far + wall, y - 0.08, -0.08, far + 0.5 - wall, 0.16, 0.16, C.log, { bottom: 1 }]);
  for (let k = 0; k < m; k++) {
    const a = ((k + 0.5) / m) * 6.283,
      c = Math.cos(a) * r * 0.86,
      s = Math.sin(a) * r * 0.86;
    for (const e of [-W / 2, W / 2 - 0.06]) B.push([x + e, y + s - 0.14, c - 0.14, 0.06, 0.28, 0.28, k % 2 ? C.log : C.log2]);
  } // two rims hold the paddles
  for (let k = 0; k < n; k++) {
    const a = (k / n) * 6.283,
      c = Math.cos(a),
      s = Math.sin(a);
    if (k % 2 === 0 || n < 12)
      for (let j = 1; j < 4 * R; j++) B.push([x - 0.03, y + s * j * 0.24 - 0.05, c * j * 0.24 - 0.05, 0.08, 0.1, 0.1, C.log]);
    B.push([x - W / 2, y + s * r - 0.14, c * r - 0.14, W, 0.28, 0.28, k % 2 ? C.plank : C.log2]);
  }
}
/** The trestles in the river that hold up a wheel's axle on both sides. */
function trestle(B, far) {
  if (!far) return;
  for (const x of [far - 0.5, far + 0.36]) {
    for (const z of [-0.34, 0.22]) B.push([x, -3, z, 0.14, 3.42, 0.12, C.log]);
    B.push([x - 0.02, AXLE - 0.2, -0.42, 0.18, 0.12, 0.84, C.log2, { bottom: 1 }]);
  }
}
/** The same wheel cast in iron, for making electricity. */
const IRON = { [C.log]: '#4a5056', [C.log2]: '#59626a', [C.plank]: '#7c8890' },
  iron = (B, from = 0) => {
    for (let k = from; k < B.length; k++) B[k][6] = IRON[B[k][6]] || B[k][6];
  };
const AXLE = 0.32,
  hung = (B, b) => {
    trestle(B, b.race);
    if (b.sails && b.race !== 0)
      wheel(B, b.race || 1.32, b.race ? AXLE : 0.62, b.big || 1.05, b.race, b.kind === 'wheel' ? 0 : 1);
  };
/** Where the turning part of a building sits, and whether it is the kind that hangs in the river. */
export const wheelAt = b => [b.race || 1.32, b.race ? AXLE : 0.62, 0];
/** The turning part on its own, centred on the shaft. */
export function rotor(b) {
  if (WHEELS.includes(b.kind)) {
    const B = [];
    if (b.race !== 0) wheel(B, 0, 0, b.big || 1.05, b.race, b.kind === 'wheel' ? 0 : 1);
    if (b.kind === 'hydro') iron(B);
    return mesh(B, b.id);
  }
  const B = [];
  sails(b.roof ?? 1, B, 0, 0, b.furl);
  return mesh(B, b.id);
}

/** A stepped gable roof of overlapping shingles; `hp` drops shingles so damage can be seen. */
function gable(w, d, o, hp, c1, c2, B, seed, step = 0.24, over = 0.28) {
  const rows = Math.ceil((d / 2 + over) / 0.36),
    blocks = Math.ceil((w + over * 2) / 0.36),
    bw = (w + over * 2) / blocks,
    x0 = -w / 2 - over,
    tile = c1 === C.tile || c1 === '#5d6468' || hash2(1, 1, c1.length) < 0,
    mix = q => shade(q > 0.5 ? c1 : c2, 0.93 + ((q * 7.3) % 1) * 0.14);
  for (let r = 0; r < rows; r++)
    for (const s of [-1, 1])
      for (let k = 0; k <= blocks; k++) {
        const q = hash2(k + r * 13 + (s > 0 ? 71 : 0), seed, 9);
        if (q > hp * 1.12) continue;
        const half = r % 2 ? 0.5 : 0,
          a = Math.max(0, k - half),
          e = Math.min(blocks, k + 1 - half);
        if (e - a < 0.05) continue; // each course breaks joint with the one below
        const zz = d / 2 + over - r * 0.36,
          lip = tile ? 0.02 : q * 0.09;
        B.push([
          x0 + a * bw,
          o + r * step - q * 0.03,
          s > 0 ? zz - 0.38 : -zz - lip,
          (e - a) * bw,
          step + 0.06,
          0.38 + lip,
          mix(q),
        ]);
      }
  const top = o + rows * step,
    ridge = shade(c2, 0.86);
  for (let k = 0; k < blocks; k++)
    if (hash2(k, seed, 3) < hp * 1.2) B.push([x0 + k * bw, top - 0.05 + (k % 2) * 0.02, -0.17, bw, 0.17, 0.34, ridge]);
  if (!tile && hp > 0.6) for (const x of [-w * 0.3, w * 0.3]) B.push([x - 0.03, top + 0.02, -0.24, 0.07, 0.16, 0.48, C.log2]); // pegs that hold the thatch down
  for (let r = 0; r < rows - 1; r++) {
    const hw = d / 2 - r * 0.36 - 0.1;
    if (hw > 0.1)
      for (const s of [-1, 1])
        B.push([s > 0 ? w / 2 - 0.16 : -w / 2, o + r * step, -hw, 0.16, step, hw * 2, r % 2 ? C.plank2 : C.plank]);
  }
  // barge boards along the gable edge, rafter ends under the eaves
  if (hp > 0.35) {
    for (let r = 0; r < rows; r++)
      for (const s of [-1, 1])
        for (const e of [-1, 1]) {
          const zz = d / 2 + over - r * 0.36;
          B.push([
            e > 0 ? w / 2 + over - 0.03 : x0 - 0.04,
            o + r * step - 0.09,
            s > 0 ? zz - 0.37 : -zz - 0.01,
            0.07,
            step + 0.08,
            0.38,
            C.log,
          ]);
        }
    const n = Math.max(2, Math.round(w / 0.8));
    for (let k = 0; k <= n; k++)
      for (const s of [-1, 1])
        B.push([
          -w / 2 + 0.05 + (k * (w - 0.18)) / n,
          o - 0.1,
          s > 0 ? d / 2 : -d / 2 - over * 0.7,
          0.08,
          0.1,
          over * 0.7,
          C.log,
        ]);
  }
  return top;
}
const shades = new Map(),
  shade = (c, k) => {
    const q = Math.round(k * 25) / 25,
      id = c + q;
    let v = shades.get(id);
    if (!v) {
      v = '#' + new THREE.Color(c).multiplyScalar(q).getHexString();
      shades.set(id, v);
    }
    return v;
  };
const PAINT = ['#2f7f7c', '#b8432f', '#5f7d4c', '#3f6a94', '#8a5a3b', '#c9a455'];

/** A framed, lit window on a wall facing along z (or x), with shutters painted in the house's own colour. */
function pane(B, x, y, z, w = 0.36, h = 0.36, side = 0, shut = true) {
  const paint = PAINT[Math.floor(hash2(seed0, 3, 41) * PAINT.length)],
    put = side
      ? (u, v, l, k, q, t, c, f) => B.push([side > 0 ? x + q : x - q - t, v, z + u, t, k, l, c, f])
      : (u, v, l, k, q, t, c, f) => B.push([x + u, v, z + q, l, k, t, c, f]);
  put(0, y, w, h, 0, 0.05, C.glow, { glow: 1 });
  put(w / 2 - 0.02, y, 0.04, h, 0.05, 0.02, C.log);
  put(0, y + h / 2 - 0.02, w, 0.04, 0.05, 0.02, C.log);
  put(-0.05, y + h, w + 0.1, 0.06, 0, 0.09, C.log2);
  put(-0.07, y - 0.06, w + 0.14, 0.06, 0, 0.13, C.log2);
  if (shut && shabby > 0.5)
    for (const u of [-0.17, w + 0.03])
      if (hash2(u * 50, seed0, 8) < shabby * 1.3) {
        put(u, y - 0.01, 0.14, h + 0.02, 0, 0.05, paint);
        put(u + 0.02, y + h * 0.5 - 0.02, 0.1, 0.04, 0.05, 0.015, C.log);
      }
}
/** A boarded door with posts, lintel, latch and step. */
function door(B, x, o, z, w = 0.62, h = 1.0) {
  B.push([x - w / 2, o, z - 0.06, w, h, 0.05, C.dark]);
  for (let k = 0; k < 3; k++)
    B.push([
      x - w / 2 + 0.05 + (k * (w - 0.1)) / 3,
      o + 0.03,
      z - 0.02,
      (w - 0.1) / 3 - 0.02,
      h - 0.07,
      0.04,
      k % 2 ? '#6b452b' : '#7a5233',
    ]);
  for (const y of [0.2, 0.68]) B.push([x - w / 2 + 0.05, o + y, z + 0.02, w - 0.1, 0.06, 0.02, C.iron]);
  B.push([x + w / 2 - 0.16, o + 0.46, z + 0.02, 0.06, 0.08, 0.04, '#c98f3a']);
  for (const e of [-1, 1]) B.push([x + e * (w / 2 + 0.03) - 0.05, o, z - 0.05, 0.1, h + 0.02, 0.11, C.log]);
  B.push(
    [x - w / 2 - 0.12, o + h, z - 0.06, w + 0.24, 0.11, 0.14, C.log2],
    [x - w / 2 - 0.02, o - 0.12, z, w + 0.04, 0.12, 0.2, C.stone],
  );
}
function windows(w, d, o, B) {
  for (const s of [-1, 1]) pane(B, (s * w) / 2 - s * 0.01, o + 0.5, -0.22, 0.44, 0.38, s);
  pane(B, w * 0.24, o + 0.5, d / 2 - 0.02, 0.32, 0.34, 0, w > 2.35);
  if (w > 2) pane(B, -w * 0.24 - 0.34, o + 0.5, -d / 2 - 0.05, 0.34, 0.34, 0, false); // the back has one too
  clutter(w, d, o, B);
}
/** What gathers against a wall that people live behind: firewood, a barrel, a bench, pots, flowers. */
function clutter(w, d, o, B) {
  if (o > 0.6 || shabby < 0.6) return;
  const q = k => hash2(k, seed0, 57),
    side = q(1) > 0.5 ? 1 : -1,
    y = 0;
  if (q(2) > 0.35)
    for (let k = 0; k < 9; k++) {
      const r = (k / 3) | 0;
      B.push([
        side > 0 ? w / 2 + 0.02 : -w / 2 - 0.26,
        y + r * 0.13,
        0.32 + (k % 3) * 0.15 + (r % 2) * 0.03,
        0.24,
        0.12,
        0.13,
        k % 2 ? C.log2 : C.plank,
      ]);
    }
  if (q(3) > 0.4) {
    const x = -w / 2 + 0.08,
      z = d / 2 + 0.02;
    B.push(
      [x, y, z, 0.24, 0.32, 0.22, C.log2],
      [x - 0.015, y + 0.07, z - 0.015, 0.27, 0.04, 0.25, C.iron],
      [x - 0.015, y + 0.22, z - 0.015, 0.27, 0.04, 0.25, C.iron],
    );
  }
  if (q(4) > 0.5) {
    const x = w * 0.24 - 0.04;
    B.push([x, o + 0.36, d / 2 + 0.05, 0.4, 0.1, 0.12, C.clay]);
    for (let k = 0; k < 4; k++)
      B.push([
        x + 0.03 + k * 0.095,
        o + 0.46,
        d / 2 + 0.07,
        0.06,
        0.07 + (k % 2) * 0.04,
        0.06,
        k % 2 ? '#e98aa0' : k ? C.green : '#ffe27a',
      ]);
  } else if (w > 2.3)
    B.push(
      [w * 0.2, y + 0.2, d / 2 + 0.05, 0.55, 0.05, 0.18, C.plank],
      [w * 0.2 + 0.03, y, d / 2 + 0.07, 0.06, 0.2, 0.12, C.log],
      [w * 0.2 + 0.45, y, d / 2 + 0.07, 0.06, 0.2, 0.12, C.log],
    );
}

/** Flat courses of brick, stone or sod. Weak walls lose pieces, so storm damage shows. */
function courses(w, d, h, o, c1, c2, B, step = 0.22, gate = true) {
  const n = Math.max(1, Math.round(h / step)),
    s = h / n,
    t = 0.2;
  for (let k = 0; k < n; k++) {
    const y = o + k * s,
      e = k % 2 ? 0.02 : 0,
      c = k % 2 ? c1 : c2,
      low = gate && y < o + 0.98;
    const run = (x, z, len, dx, dz, id) => {
      const m = shabby < 0.97 ? Math.max(2, Math.round(len / 0.45)) : 1;
      for (let j = 0; j < m; j++)
        if (m === 1 || hash2(j + k * 17 + id, seed0, 12) < 0.25 + shabby * 0.85)
          B.push([x + (dx * j * len) / m, y, z + (dz * j * len) / m, dx ? len / m : t + e, s, dz ? len / m : t + e, c]);
    };
    run(-w / 2, -d / 2 - e, w, 1, 0, 0);
    run(-w / 2 - e, -d / 2, d, 0, 1, 90);
    run(w / 2 - t, -d / 2, d, 0, 1, 170);
    if (low) {
      const g = (w - 0.62) / 2;
      run(-w / 2, d / 2 - t, g, 1, 0, 250);
      run(w / 2 - g, d / 2 - t, g, 1, 0, 300);
    } else run(-w / 2, d / 2 - t, w, 1, 0, 250);
  }
  if (gate) door(B, 0, o, d / 2 - 0.02, 0.62, 0.92);
}
/** Where the ground floor stands: on its footing, or on stilts. */
function stilts(b, B) {
  if (b.foot) B.push([-b.w / 2 + 0.05, -0.3, -b.d / 2 + 0.05, b.w - 0.1, 0.4, b.d - 0.1, C.stone2]);
  return legs(b, B);
}
/** A plainer window for upper floors: lit pane, frame, bar and sill, some with shutters. `side` is the wall it is on: 0 for front or back, 1 or -1 for the ends. */
function lite(B, x, y, z, side = 0, shut = true, w = 0.32, h = 0.38) {
  const put = side
    ? (u, v, l, k, q, t, c, f) => B.push([side > 0 ? x + q : x - q - t, v, z + u, t, k, l, c, f])
    : (u, v, l, k, q, t, c, f) => B.push([x + u, v, z + q, l, k, t, c, f]);
  put(-0.045, y - 0.05, w + 0.09, h + 0.1, 0, 0.04, C.log2);
  put(0, y, w, h, 0.03, 0.025, C.glow, { glow: 1 });
  put(w / 2 - 0.02, y, 0.04, h, 0.05, 0.02, C.log);
  put(-0.07, y - 0.08, w + 0.14, 0.05, 0, 0.11, C.log2);
  if (shut && shabby > 0.5) {
    const paint = PAINT[Math.floor(hash2(seed0, 3, 41) * PAINT.length)];
    for (const u of [-0.18, w + 0.05]) put(u, y - 0.01, 0.13, h + 0.02, 0, 0.05, paint);
  }
}
/** Floors added above the ground storey, whose walls end at `y`. Each stands on a floor beam with its joist ends showing, in the walls of
 *  the house itself, windows in line. Timber floors lean out a little over the one below. Very tall timber houses have stone lower down.
 *  Returns where the roof goes: [height, width, depth]. */
function up(b, B, w, d, y, how, c1, c2, roof = C.thatch2) {
  const n = Math.min(b.lv || 0, 14);
  top0 = y + n * STOREY;
  if (!n) return [y, w, d];
  let W = w,
    D = d;
  const q = k => hash2(k, seed0, 63),
    out = !heavy && n < 5 && w > 2.25 && q(1) > 0.45;
  for (let k = 0; k < n; k++) {
    const st = heavy && k < n - 3 ? 'stone' : how,
      j = st === 'log' || st === 'plaster' ? 0.07 : 0,
      Y = y + k * STOREY,
      h = STOREY - 0.14,
      bot = Y + 0.14,
      last = W;
    W = w + 2 * j;
    D = d + 2 * j;
    if (st === 'brick' || st === 'stone')
      B.push([-W / 2 - 0.05, Y, -D / 2 - 0.05, W + 0.1, 0.14, D + 0.1, st === 'brick' ? '#d8cdb4' : C.stone2]);
    else {
      B.push([-W / 2 - 0.03, Y, -D / 2 - 0.03, W + 0.06, 0.14, D + 0.06, C.log]);
      const m = Math.max(3, Math.round(W / 0.55));
      if (k === 0 || W !== last || st === 'cob' || n < 5)
        for (let i = 0; i < m; i++)
          B.push([
            -W / 2 + 0.06 + (i * (W - 0.22)) / (m - 1),
            Y + 0.01,
            -D / 2 - 0.13,
            0.1,
            0.11,
            D + 0.26,
            C.log2,
            { bottom: 1 },
          ]);
    }
    if (st === 'log') frame(W, D, h, bot, c1, c2, B, false);
    else if (st === 'stone') courses(W, D, h, bot, C.stone, C.stone2, B, 0.24, false);
    else courses(W, D, h, bot, c1, c2, B, st === 'cob' ? 0.32 : 0.24, false);
    if (st === 'plaster' || st === 'brick')
      for (const e of [-1, 1])
        for (const f of [-1, 1])
          B.push([
            e > 0 ? W / 2 - 0.12 : -W / 2 - 0.03,
            bot,
            f > 0 ? D / 2 - 0.12 : -D / 2 - 0.03,
            0.15,
            h,
            0.15,
            st === 'brick' ? '#e6dcc6' : C.log,
          ]);
    const m = Math.max(1, Math.round(W / 1.2)),
      door2 = out && k === 0;
    for (let i = 0; i < m; i++) {
      const x = -W / 2 + ((i + 0.5) * W) / m - 0.16;
      if (door2 && Math.abs(x + 0.16) < 0.3) continue;
      lite(B, x, bot + 0.3, D / 2, 0, n < 6 && W / m > 0.95 && q(k + 4) > 0.25);
      if (n < 8)
        B.push(
          [x, bot + 0.3, -D / 2 - 0.03, 0.32, 0.38, 0.04, C.glow, { glow: 1 }],
          [x - 0.05, bot + 0.24, -D / 2 - 0.08, 0.42, 0.05, 0.09, C.log2],
        );
    }
    for (const e of [-1, 1]) lite(B, (e * W) / 2, bot + 0.3, -0.16, e, false);
    if (n < 5 && q(k + 9) > 0.55) {
      const x = -W / 2 + (0.5 * W) / m - 0.18;
      B.push([x, bot + 0.15, D / 2 + 0.03, 0.36, 0.09, 0.12, C.clay]);
      for (let i = 0; i < 3; i++)
        B.push([x + 0.04 + i * 0.11, bot + 0.23, D / 2 + 0.06, 0.07, 0.08, 0.07, i % 2 ? '#e98aa0' : '#ffe27a']);
    }
    if (door2) {
      // a balcony over the front door
      const z = D / 2,
        a = 0.36;
      B.push(
        [-0.72, Y + 0.02, z, 1.44, 0.1, a, C.plank, { bottom: 1 }],
        [-0.24, bot, z - 0.02, 0.48, 0.82, 0.05, C.dark],
        [-0.2, bot + 0.02, z + 0.02, 0.4, 0.76, 0.03, '#7a5233'],
        [-0.3, bot + 0.8, z - 0.02, 0.6, 0.08, 0.1, C.log2],
      );
      for (let i = 0; i < 6; i++) B.push([-0.72 + i * 0.276, Y + 0.12, z + a - 0.07, 0.06, 0.36, 0.06, C.log2]);
      B.push([-0.74, Y + 0.46, z + a - 0.09, 1.48, 0.07, 0.09, C.log]);
      for (const e of [-1, 1]) {
        B.push([e > 0 ? 0.65 : -0.73, Y + 0.46, z, 0.08, 0.07, a, C.log]);
        for (let i = 0; i < 3; i++) B.push([e * 0.6 - 0.05, Y - 0.1 - i * 0.12, z, 0.1, 0.13, 0.28 - i * 0.1, C.log]);
      }
    }
  }
  if (!out && roof) {
    for (let i = 0; i < 3; i++)
      B.push([-0.55, y - 0.06 - i * 0.08, d / 2 + i * 0.12, 1.1, 0.09, 0.15, shade(roof, 1 - (i % 2) * 0.1), { bottom: 1 }]);
    for (const e of [-1, 1])
      B.push(
        [e * 0.46 - 0.04, y - 0.46, d / 2, 0.08, 0.3, 0.08, C.log],
        [e * 0.46 - 0.04, y - 0.26, d / 2 + 0.06, 0.08, 0.1, 0.2, C.log],
      );
  } // a little roof over the front door
  return [y + n * STOREY, W, D];
}
/** A round drum of stone or brick: three crossed blocks read as a circle. */
function drum(B, x, z, r, y, h, c, f) {
  B.push(
    [x - r, y, z - r * 0.44, r * 2, h, r * 0.88, c, f],
    [x - r * 0.44, y, z - r, r * 0.88, h + 0.006, r * 2, c, f],
    [x - r * 0.78, y, z - r * 0.78, r * 1.56, h + 0.012, r * 1.56, c, f],
  );
}
const STOREY = 1.1;
/** A dam: a faced wall that follows the ground it stands on, buttressed on the dry side, with winched gates between piers and a small power house at its foot. */
function wallOf(b) {
  const B = [],
    s = b.id || 1,
    P = Math.min(1, b.prog),
    x0 = b.x ?? 0,
    land = b.land || Array.from({ length: b.w }, (_, k) => -3.4 * Math.sin(((k + 0.5) / b.w) * 3.1416)),
    g0 = b.land ? b.g0 - x0 : (b.w >> 1) - 1,
    g1 = b.land ? b.g1 - x0 : (b.w >> 1) + 1,
    top = b.land ? b.crest : 0,
    gap = b.gap && [b.gap[0] - x0, b.gap[1] - x0],
    hw = b.w / 2,
    S = ['#a3a094', '#9a978c', '#adaa9e', '#918e84'];
  const isG = k => k >= g0 && k <= g1,
    broke = k => gap && k >= gap[0] && k <= gap[1];
  for (let k = 0; k < b.w; k++) {
    const H = Math.max(0.4, top - land[k]) + 0.35,
      x = -hw + k;
    if (broke(k)) {
      const h = hash2(k, s, 5) * 0.5 + 0.15;
      B.push(
        [x + 0.1, -H, -0.8 + hash2(k, s, 6) * 0.8, 0.75, h, 0.7, S[k % 4]],
        [x + 0.2, -H, 0.5 + hash2(k, s, 7) * 1.6, 0.5, h * 0.7, 0.5, S[(k + 1) % 4]],
      );
      continue;
    }
    if (isG(k)) {
      if (P < 1) B.push([x + 0.05, -H, -1.1, 0.3, H * P + 0.1, 2.3, '#9a978c']);
      continue;
    }
    const up = H * P,
      y = -H,
      n = Math.max(1, Math.round(up / 0.62)),
      jag = gap && (broke(k - 1) || broke(k + 1)) ? 0.55 : 1;
    for (let j = 0; j < n * jag; j++) {
      const h = up / n,
        u = ((j + 0.5) * h) / H,
        thick = 1.0 + 1.15 * (1 - u);
      B.push([x, y + j * h, -0.95, 1, h, thick, S[(j * 2 + ((k + (j % 2)) >> 1)) % 4]]);
    }
    if (k % 5 === 2 && H > 1.4 && P >= 1)
      for (let j = 0; j < 4; j++) B.push([x + 0.2, y, 0.2, 0.6, H * (1 - j * 0.2) - 0.35, 0.95 + j * 0.3, '#86837a']);
  }
  if (P < 1) {
    for (let k = 1; k < b.w; k += 4)
      if (!isG(k)) {
        const H = Math.max(0.4, top - land[k]);
        if (H > 1)
          B.push([-hw + k, -H, 1.5, 0.1, H + 0.5, 0.1, C.log2], [-hw + k, -H * 0.4, 1.35, 4, 0.06, 0.4, C.plank, { bottom: 1 }]);
      }
    return B;
  }
  for (const [a, e] of gap
    ? [
        [0, gap[0]],
        [gap[1] + 1, b.w],
      ]
    : [[0, b.w]])
    if (e > a) {
      B.push([-hw + a, -0.12, -0.95, e - a, 0.14, 1.9, '#b9b6aa', { bottom: 1 }]);
      for (const z of [-0.95, 0.83]) {
        B.push([-hw + a, 0.34, z, e - a, 0.09, 0.12, '#8a877d']);
        for (let k = a; k < e; k += 2) B.push([-hw + k + 0.4, 0, z, 0.16, 0.36, 0.12, '#8a877d']);
      }
    }
  if (!gap) {
    const low = Math.min(...land.slice(g0, g1 + 1)),
      D = top - low,
      sill = b.land && b.sill !== undefined ? b.sill - top : -D * 0.55;
    for (let k = g0; k <= g1 + 1; k++) B.push([-hw + k - 0.16, -D - 0.3, -1.25, 0.32, D + 0.75, 2.6, '#9a978c']);
    for (let k = g0; k <= g1; k++) {
      const h = Math.max(0.3, sill + D);
      for (let j = 0; j < 4; j++)
        B.push([-hw + k + 0.16, -D + (j * h) / 4, -0.5, 0.68, h / 4 - 0.02, 0.14, j % 2 ? '#8f3a2a' : '#a34431']);
      B.push(
        [-hw + k + 0.47, sill, -0.46, 0.06, 0.9 - sill, 0.06, C.iron],
        [-hw + k + 0.3, 0.86, -0.62, 0.4, 0.22, 0.36, C.iron],
      );
    }
    B.push([-hw + g0 - 0.2, 1.06, -0.75, g1 - g0 + 1.4, 0.12, 0.62, C.iron]);
    {
      const x = -hw + g0 - 2.1;
      courses0(B, x, 0.02, -0.72, 1.5, 1.15, 1.4);
      B.push(
        [x - 0.12, 1.17, -0.84, 1.74, 0.12, 1.64, C.tile],
        [x + 0.05, 1.29, -0.62, 1.4, 0.16, 1.2, C.tile2],
        [x + 0.25, 1.45, -0.4, 1.0, 0.14, 0.76, C.tile],
        [x + 0.5, 0.45, 0.66, 0.5, 0.42, 0.06, C.glow, { glow: 1 }],
      );
    }
    {
      const x = -hw + g1 + 1.4,
        y = -(top - land[Math.min(b.w - 1, g1 + 2)]);
      courses0(B, x, y - 0.2, 0.7, 2.0, 1.7, 1.5);
      B.push(
        [x - 0.1, y + 1.5, 0.6, 2.2, 0.14, 1.7, '#5d6468'],
        [x + 0.1, y + 1.64, 0.8, 1.8, 0.16, 1.2, '#4f565a'],
        [x + 0.35, y + 0.6, 2.18, 0.45, 0.5, 0.06, C.glow, { glow: 1 }],
        [x + 1.2, y + 0.6, 2.18, 0.45, 0.5, 0.06, C.glow, { glow: 1 }],
      );
    }
  }
  return B;
}
function courses0(B, x, y, z, w, h, d) {
  const n = Math.round(h / 0.24);
  for (let k = 0; k < n; k++) B.push([x, y + (k * h) / n, z, w, h / n, d, k % 2 ? C.brick : C.brick2]);
}
const TIMBER = ['hut', 'pile', 'longhouse', 'store', 'weaver', 'fisher', 'guard', 'school', 'round'];
function legs(b, B) {
  if (!b.stilts) return 0.12;
  const w = b.w - 0.3,
    d = b.d - 0.3,
    h = 1.25;
  for (const x of [-w / 2, -0.1, w / 2 - 0.2])
    for (const z of [-d / 2, d / 2 - 0.2]) B.push([x, -0.4, z, 0.2, h + 0.4, 0.2, C.log]);
  B.push([-w / 2 - 0.1, h - 0.14, -d / 2 - 0.1, w + 0.2, 0.16, d + 0.2, C.plank, { bottom: 1 }]);
  for (let k = 0; k < 4; k++) B.push([-0.35, k * 0.3, d / 2 + 0.75 - k * 0.18, 0.7, 0.12, 0.2, C.plank2]); // steps
  return h;
}
function ropes(b, w, d, top, B) {
  if (!b.brace) return;
  for (const x of [-w * 0.32, w * 0.32]) {
    for (let k = 0; k < 7; k++)
      for (const s of [-1, 1]) {
        const u = k / 6;
        B.push([x, top * (1 - u * 0.92) + 0.1, s * (0.1 + u * (d / 2 + 0.55)) - 0.05, 0.08, 0.26, 0.1, C.rope]);
      }
    for (const s of [-1, 1]) B.push([x - 0.08, 0, s * (d / 2 + 0.62) - 0.12, 0.24, 0.26, 0.24, C.stone]);
  }
}

/** How wide to build: out to the edge of the plot wherever another house is joined on. */
let lastW = 0;
const reach = w => ((lastW = w), row ? (row[0] ? half : w / 2) + (row[1] ? half : w / 2) : w);
/** Set a house in a row in its place, and trim whatever would run into the next one: eaves, log ends, side windows, firewood. A house that stands
 *  taller than its neighbour keeps all that above the neighbour's roof. */
function party(B, edge) {
  const wide = { l: row[0] ? edge : 0, r: row[1] ? edge : 0 },
    own = lastW / 2,
    mid = ((wide.r || own) - (wide.l || own)) / 2,
    out = [];
  for (const q of B) {
    let x0 = q[0] + mid,
      x1 = x0 + q[3];
    const y = q[1] + q[4] * 0.5;
    if (row[0] && (top0 <= row[0][1] + 0.35 || y < row[0][2])) x0 = Math.max(x0, -edge);
    if (row[1] && (top0 <= row[1][1] + 0.35 || y < row[1][2])) x1 = Math.min(x1, edge);
    if (x1 - x0 > 0.02) {
      q[0] = x0;
      q[3] = x1 - x0;
      out.push(q);
    }
  }
  return out;
}
/** A building as one mesh. */
export const building = b => mesh(boxes(b), b.id || 1);
function boxes(b) {
  const B = [],
    hp = b.kind === 'bridge' ? b.hp : (b.roof ?? b.hp),
    s = b.id || 1,
    P = b.prog;
  shabby = b.wall ?? 1;
  seed0 = s;
  heavy = (b.lv || 0) > 3 && TIMBER.includes(b.kind);
  const rotated = b.rot % 2 === 1,
    w0 = rotated ? b.d : b.w,
    d0 = rotated ? b.w : b.d;
  const q = { ...b, w: w0, d: d0, stilts: b.stilts || BUILD[b.kind].raised };
  if (b.kind === 'dam') return wallOf(b);
  if (P < 1 && b.kind !== 'field' && b.kind !== 'bridge') {
    // the house itself, as far up as they have got, inside its scaffolding
    const w = w0 - 0.3,
      d = d0 - 0.3,
      L = boxes({ ...b, prog: 1, sails: false, lit: 0 });
    let top = 0;
    for (const q of L) top = Math.max(top, q[1] + q[4]);
    const cut = P * (top + 0.15);
    for (const q of L) if (q[1] + q[4] * 0.5 < cut) B.push(q);
    if (b.kind === 'link') return B;
    B.push([-w / 2, 0, -d / 2, w, 0.05, d, C.soil2]);
    if (top > 1.3 && !DEEP.includes(b.kind)) {
      const h = Math.min(top - 0.2, cut + 0.95),
        n = Math.max(1, Math.floor((h - 0.3) / 1.1));
      for (const x of [-w / 2 - 0.08, w / 2 - 0.02])
        for (const z of [-d / 2 - 0.08, d / 2 - 0.02]) B.push([x, 0, z, 0.1, h, 0.1, C.log2]);
      for (let k = 1; k <= n; k++) {
        const y = Math.min(h - 0.12, k * 1.1 - 0.15);
        for (const z of [-d / 2 - 0.1, d / 2 - 0.12]) B.push([-w / 2 - 0.12, y, z, w + 0.24, 0.06, 0.22, C.plank, { bottom: 1 }]);
        for (const x of [-w / 2 - 0.1, w / 2 - 0.04]) B.push([x, y + 0.02, -d / 2, 0.08, 0.07, d, C.log]);
      }
      for (const x of [w * 0.18, w * 0.18 + 0.3]) B.push([x, 0, d / 2 + 0.12, 0.05, Math.min(h, 1.5), 0.05, C.log]);
      for (let k = 0; k < 5; k++) B.push([w * 0.18, 0.15 + k * 0.28, d / 2 + 0.12, 0.34, 0.05, 0.05, C.log2]);
    }
    for (let k = 0; k < 5 - Math.floor(P * 4); k++)
      B.push([
        -w / 2 + 0.1 + (k % 3) * 0.2,
        0.05 + ((k / 3) | 0) * 0.15,
        d / 2 - 0.55,
        0.17,
        0.14,
        0.9,
        k % 2 ? C.log2 : C.plank,
      ]);
    return B;
  }
  row = b.row && (b.row[0] || b.row[1]) ? b.row : null;
  half = w0 / 2;
  top0 = 0;
  switch (b.kind) {
    case 'hearth': {
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * 6.283;
        B.push([Math.cos(a) * 0.72 - 0.15, 0, Math.sin(a) * 0.72 - 0.15 + 0.35, 0.3, 0.26, 0.3, k % 2 ? C.stone : C.stone2]);
      }
      B.push([-0.45, 0.05, 0.27, 0.9, 0.16, 0.18, C.dark], [-0.1, 0.12, -0.05, 0.18, 0.16, 0.85, C.log]);
      // carved totem with a storm-bird
      B.push(
        [-0.25, 0, -1.25, 0.5, 0.7, 0.5, C.log],
        [-0.22, 0.7, -1.22, 0.44, 0.55, 0.44, C.teal],
        [-0.3, 1.25, -1.28, 0.6, 0.5, 0.56, C.log2],
        [-0.2, 1.4, -0.74, 0.12, 0.14, 0.06, C.white],
        [0.08, 1.4, -0.74, 0.12, 0.14, 0.06, C.white],
        [-0.22, 1.75, -1.22, 0.44, 0.45, 0.44, C.red],
        [-0.26, 2.2, -1.25, 0.52, 0.5, 0.5, C.white],
        [-0.09, 2.32, -0.78, 0.18, 0.16, 0.24, C.thatch],
        [-1.0, 1.9, -1.1, 0.75, 0.16, 0.24, C.teal],
        [0.25, 1.9, -1.1, 0.75, 0.16, 0.24, C.teal],
        [-1.2, 2.04, -1.08, 0.5, 0.14, 0.2, C.white],
        [0.7, 2.04, -1.08, 0.5, 0.14, 0.2, C.white],
        [-0.12, 2.7, -1.1, 0.24, 0.22, 0.2, C.red],
      );
      // storm bell
      B.push(
        [0.95, 0, -0.95, 0.14, 1.5, 0.14, C.log],
        [0.95, 1.4, -0.95, 0.14, 0.12, 0.8, C.log],
        [0.88, 1.02, -0.5, 0.28, 0.3, 0.28, '#c98f3a'],
        [0.84, 0.94, -0.54, 0.36, 0.1, 0.36, '#dca548'],
      );
      for (const x of [-1.25, 0.9]) B.push([x, 0, 0.7, 0.35, 0.28, 0.7, C.log2]);
      break;
    }
    case 'tent': {
      // hides laced over a ridge pole, held out by ropes, open at one end
      const o = stilts(q, B),
        n = 8;
      for (let k = 0; k < n; k++)
        for (const e of [-1, 1])
          for (let j = 0; j < 4; j++) {
            if (hash2(k * 2 + (e > 0) + j * 31, s, 4) > hp * 1.15) continue;
            const u = k / n,
              z = 0.86 - u * 0.8,
              v = hash2(j + (e > 0 ? 7 : 0), s, 15);
            B.push([
              -0.86 + j * 0.43,
              o + u * 1.46,
              e > 0 ? z - 0.13 : -z,
              0.43,
              0.2,
              0.13,
              k === 5 ? C.red : shade(v > 0.5 ? C.hide : C.hide2, 0.94 + (j % 2) * 0.08),
            ]);
          }
      for (const x of [-0.92, 0.84])
        for (let k = 0; k < 6; k++)
          for (const e of [-1, 1]) B.push([x, o + k * 0.29, e * (0.84 - k * 0.17) - 0.045, 0.09, 0.32, 0.09, C.log]);
      B.push([-1.02, o + 1.46, -0.05, 2.06, 0.1, 0.1, C.log2]); // crossed poles, tied over the ridge
      for (let k = 0; k < 6; k++) B.push([-0.82, o + k * 0.24, -0.68 + k * 0.115, 0.06, 0.24, 1.36 - k * 0.23, C.hide2]);
      for (let k = 0; k < 5; k++)
        for (const e of [-1, 1])
          B.push([0.78, o + k * 0.24, e > 0 ? 0.24 - k * 0.03 : -0.68 + k * 0.115, 0.05, 0.24, 0.44 - k * 0.085, C.hide]);
      B.push([0.7, o, -0.24, 0.04, 1.05, 0.48, C.glow, { glow: 0.7 }]);
      if (o < 0.6) {
        for (const x of [-0.7, 0.62])
          for (const e of [-1, 1])
            B.push(
              [x, 0, e * 1.08 - 0.04, 0.08, 0.2, 0.08, C.log2],
              [x + 0.02, 0.14, e > 0 ? 0.84 : -1.06, 0.03, 0.03, 0.22, C.rope],
            );
        B.push([0.92, 0, 0.42, 0.24, 0.2, 0.42, C.hide2], [0.92, 0, -0.72, 0.26, 0.28, 0.26, C.log2]);
      }
      ropes(q, 1.8, 1.6, o + 1.6, B);
      break;
    }
    case 'hut': {
      const o = stilts(q, B),
        w = reach(2.5),
        d = 2.3;
      B.push([-w / 2 - 0.06, o - 0.12, -d / 2 - 0.06, w + 0.12, 0.22, d + 0.12, C.stone]);
      frame(w, d, 1.35, o + 0.06, C.log, C.log2, B);
      windows(w, d, o, B);
      const [y, W, D] = up(b, B, w, d, o + 1.36, 'log', C.log, C.log2),
        t = gable(W, D, y, hp, C.thatch, C.thatch2, B, s, 0.27);
      B.push([w * 0.22, y + 0.14, -0.55, 0.36, t - y + 0.36, 0.36, C.stone2]);
      ropes(q, W, D, t, B);
      break;
    }
    case 'longhouse': {
      const o = stilts(q, B),
        w = reach(4.5),
        d = 2.4;
      B.push([-w / 2 - 0.08, o - 0.12, -d / 2 - 0.08, w + 0.16, 0.42, d + 0.16, C.stone]);
      frame(w, d, 1.5, o + 0.2, C.log, C.plank, B);
      windows(w, d, o + 0.2, B);
      B.push([-w * 0.3, o + 0.7, d / 2 - 0.02, 0.4, 0.4, 0.05, C.glow, { glow: 1 }]);
      const [y, W, D] = up(b, B, w, d, o + 1.7, 'log', C.log, C.plank, '#8f7440'),
        t = gable(W, D, y, hp, '#a8894e', '#8f7440', B, s, 0.3, 0.34);
      for (const x of [-w / 2 - 0.36, w / 2 + 0.18])
        B.push([x, t - 0.1, -0.1, 0.18, 0.62, 0.2, C.red], [x, t + 0.36, 0.02, 0.18, 0.18, 0.36, C.red]);
      for (let k = 0; k < 4; k++) B.push([-1.6 + k * 0.9, o + 1.2, d / 2 + 0.02, 0.34, 0.34, 0.06, k % 2 ? C.teal : C.red]);
      ropes(q, W, D, t, B);
      break;
    }
    case 'turf': {
      const w = 2.6,
        d = 2.5;
      courses(w, d, 0.95, 0, C.sod, C.sod2, B, 0.24);
      B.push(
        [-0.42, 0, d / 2 - 0.06, 0.12, 1.12, 0.22, C.log],
        [0.3, 0, d / 2 - 0.06, 0.12, 1.12, 0.22, C.log],
        [-0.5, 1.02, d / 2 - 0.1, 1, 0.14, 0.3, C.log2],
      );
      for (let k = 0; k < 5; k++)
        for (const e of [-1, 1])
          for (let j = 0; j < 4; j++)
            if (hash2(k * 9 + j + (e > 0 ? 50 : 0), s, 9) < hp * 1.15)
              B.push([
                -1.45 + j * 0.725,
                0.9 + k * 0.2,
                e > 0 ? 1.4 - k * 0.31 - 0.36 : -1.4 + k * 0.31,
                0.725,
                0.24,
                0.38,
                hash2(k + j, s) > 0.5 ? C.turf : C.turf2,
              ]);
      for (let j = 0; j < 4; j++)
        if (hash2(j, s, 3) < hp * 1.2) B.push([-1.45 + j * 0.725, 1.86, -0.24, 0.725, 0.16, 0.48, C.turf]);
      for (const x of [-1.24, 1.08]) B.push([x, 0.95, -0.95, 0.16, 0.42, 1.9, C.sod], [x, 1.37, -0.5, 0.16, 0.34, 1.0, C.sod2]);
      for (let k = 0; k < 6; k++) {
        const x = hash2(k, s, 31) * 2.4 - 1.2,
          z = hash2(k, s, 32) * 2 - 1,
          y = 0.9 + (1.4 - Math.abs(z)) * 0.66;
        B.push([x, y, z, 0.07, 0.22, 0.07, k % 3 ? C.green : '#e8d26a']);
      }
      B.push([0.55, 1.5, -0.5, 0.26, 0.6, 0.26, C.stone2], [0.62, 0.42, d / 2 - 0.02, 0.32, 0.28, 0.05, C.glow, { glow: 1 }]);
      ropes(q, w, d, 1.9, B);
      break;
    }
    case 'pile': {
      const o = stilts(q, B),
        w = reach(2.3),
        d = 2.1;
      frame(w, d, 1.25, o + 0.04, C.plank, C.plank2, B);
      windows(w, d, o, B);
      const [y, W, D] = up(b, B, w, d, o + 1.3, 'log', C.plank, C.plank2),
        t = gable(W, D, y, hp, C.thatch2, '#a48f4d', B, s, 0.3, 0.3);
      for (let k = 0; k < 7; k++) B.push([-1.36 + k * 0.45, o, 1.24, 0.06, 0.42, 0.06, C.log2]);
      B.push([-1.36, o + 0.42, 1.23, 2.76, 0.07, 0.08, C.log2]);
      B.push([-1.15, 0, 0.9, 0.5, 0.18, 1.3, C.log2], [-1.05, 0.12, 1.0, 0.3, 0.1, 1.1, C.dark]);
      ropes(q, W, D, t, B);
      break;
    }
    case 'round': {
      // a ring of stone, more rings for each floor, then a cone of thatch
      const o = stilts(q, B),
        n = 14,
        R = 1.16,
        lv = Math.min(b.lv || 0, 14),
        top = o + 1.5 + lv * STOREY;
      let y = o,
        r = 0;
      for (let f = 0; f <= lv; f++) {
        const H = f ? STOREY - 0.14 : 1.5,
          m = f ? 3 : 5;
        if (f) {
          for (const [w, d] of [
            [2.94, 1.5],
            [1.5, 2.94],
            [2.4, 2.4],
          ])
            B.push([-w / 2, y, -d / 2, w, 0.14 + w * 0.002, d, C.log]);
          y += 0.14;
        }
        for (let j = 0; j < m; j++, r++)
          for (let k = 0; k < n; k++) {
            const a = ((k + (r % 2) * 0.5) / n) * 6.283,
              z = Math.sin(a) * R,
              x = Math.cos(a) * R;
            if (!f && j < 4 && z > 0.8 && Math.abs(x) < 0.5) continue;
            if (hash2(k + r * 20, s, 12) < 0.25 + shabby * 0.85)
              B.push([x - 0.3, y + (j * H) / m, z - 0.3, 0.6, H / m + 0.01, 0.6, (k + r) % 3 ? C.stone : C.stone2]);
          }
        if (f) {
          lite(B, -0.16, y + 0.3, 1.44, 0, lv < 6);
          for (const e of [-1, 1]) lite(B, e * 1.44, y + 0.3, -0.16, e, false);
        }
        y += H;
      }
      B.push(
        [-0.62, o, 0.8, 0.24, 1.1, 0.6, C.stone2],
        [0.38, o, 0.8, 0.24, 1.1, 0.6, C.stone2],
        [-0.68, o + 1.08, 0.8, 1.36, 0.2, 0.66, C.log],
      );
      door(B, 0, o, 1.3, 0.66, 1.02);
      for (const e of [-1, 1]) lite(B, e * 1.44, o + 0.55, -0.16, e, true);
      for (let r = 0; r < 6; r++) {
        const rad = 1.4 - r * 0.24,
          m = Math.max(5, 14 - r * 2);
        for (let k = 0; k < m; k++)
          if (hash2(k + r * 21, s, 9) < hp * 1.12) {
            const a = ((k + (r % 2) * 0.5) / m) * 6.283,
              W = rad * 0.42 + 0.16;
            B.push([
              Math.cos(a) * rad - W / 2,
              top - 0.02 + r * 0.31,
              Math.sin(a) * rad - W / 2,
              W,
              0.32,
              W,
              hash2(k, r, s) > 0.5 ? C.thatch : C.thatch2,
            ]);
          }
      }
      if (hp > 0.4)
        B.push([-0.22, top + 1.75, -0.22, 0.44, 0.22, 0.44, C.thatch2], [-0.13, top + 1.95, -0.13, 0.26, 0.16, 0.26, C.log2]);
      clutter(2.7, 2.7, o, B);
      ropes(q, 2.4, 2.4, top + 1.4, B);
      break;
    }
    case 'brickhouse': {
      const o = stilts(q, B),
        w = reach(2.4),
        d = 2.3;
      B.push([-w / 2 - 0.07, o - 0.12, -d / 2 - 0.07, w + 0.14, 0.24, d + 0.14, C.stone2]);
      courses(w, d, 1.4, o + 0.06, C.brick, C.brick2, B, 0.2);
      windows(w, d, o + 0.06, B);
      for (const x of [-w / 2 - 0.02, w / 2 - 0.12])
        for (const z of [-d / 2 - 0.02, d / 2 - 0.12]) B.push([x, o, z, 0.15, 1.46, 0.15, C.white]);
      B.push([w * 0.24 - 0.05, o + 0.44, d / 2 - 0.02, 0.46, 0.08, 0.1, C.white]);
      const [y, W, D] = up(b, B, w, d, o + 1.46, 'brick', C.brick, C.brick2, C.tile2),
        t = gable(W, D, y, hp, C.tile, C.tile2, B, s, 0.27, 0.2);
      B.push(
        [w * 0.2, y + 0.04, -0.62, 0.4, t - y + 0.56, 0.4, C.brick2],
        [w * 0.2 - 0.04, t + 0.56, -0.66, 0.48, 0.1, 0.48, C.stone2],
      );
      ropes(q, W, D, t, B);
      break;
    }
    case 'town': {
      const o = stilts(q, B),
        w = reach(2.5),
        d = 2.4;
      B.push([-w / 2 - 0.07, o - 0.12, -d / 2 - 0.07, w + 0.14, 0.24, d + 0.14, C.stone2]);
      courses(w, d, 1.1, o + 0.06, C.brick, C.brick2, B, 0.2);
      const n = 2 + Math.min(b.lv || 0, 14),
        Y = o + 1.16 + n;
      top0 = Y;
      for (let f = 0; f < n; f++) {
        const y = o + 1.16 + f * 1.0,
          W = w + 0.16 + Math.min(f, 1) * 0.1,
          D = d + 0.16 + Math.min(f, 1) * 0.1;
        courses(W, D, 0.92, y + 0.08, C.white, '#e3dac4', B, 0.23, false);
        B.push([-W / 2 - 0.03, y, -D / 2 - 0.03, W + 0.06, 0.1, D + 0.06, C.log]);
        for (let k = 0; k < 4; k++)
          for (const e of [-1, 1])
            B.push([-W / 2 + (k * (W - 0.12)) / 3, y + 0.08, e > 0 ? D / 2 - 0.07 : -D / 2 - 0.02, 0.12, 0.92, 0.09, C.log]);
        for (const e of [-1, 1])
          for (const z of [-D / 2, -0.06, D / 2 - 0.12])
            B.push([e > 0 ? W / 2 - 0.07 : -W / 2 - 0.02, y + 0.08, z, 0.09, 0.92, 0.12, C.log]);
        for (let k = 0; k < 3; k++) {
          const x = -W / 2 + 0.06 + ((k + 0.5) * (W - 0.12)) / 3 - 0.16;
          lite(B, x, y + 0.36, D / 2, 0, false);
          if (n < 8) B.push([x, y + 0.36, -D / 2 - 0.04, 0.32, 0.38, 0.05, C.glow, { glow: 1 }]);
        }
        for (const e of [-1, 1]) lite(B, (e * W) / 2, y + 0.36, 0.28, e, false);
        if (f === 0 || n < 5)
          for (let k = 0; k < 5; k++)
            B.push([-W / 2 + 0.1 + (k * (W - 0.3)) / 4, y - 0.06, D / 2 - 0.06, 0.1, 0.1, 0.16, C.log2]);
      }
      lite(B, 0.56, o + 0.42, d / 2, 0, true);
      lite(B, -0.88, o + 0.42, d / 2, 0, true);
      const t = gable(w + 0.26, d + 0.26, Y, hp, C.tile, C.tile2, B, s, 0.33, 0.16);
      B.push(
        [w * 0.2, Y + 0.04, -0.7, 0.42, t - Y + 0.56, 0.42, C.brick2],
        [-0.9, o + 1.0, d / 2 + 0.02, 0.08, 0.08, 0.5, C.iron],
        [-0.95, o + 0.66, d / 2 + 0.28, 0.2, 0.32, 0.04, C.teal],
      );
      ropes(q, w, d, t, B);
      break;
    }
    case 'court': {
      const o = legs(q, B),
        n = Math.min(b.lv || 0, 14),
        H = 1.5 + n * STOREY;
      B.push([-2.35, o - 0.12, -2.35, 4.7, 0.2, 4.7, C.stone2], [-1.05, o + 0.08, -1.05, 2.1, 0.05, 2.1, C.stone]);
      for (const [x, z, w, d] of [
        [-2.25, -2.25, 4.5, 1.25],
        [-2.25, -1, 1.25, 2],
        [1, -1, 1.25, 2],
        [-2.25, 1, 1.75, 1.25],
        [0.5, 1, 1.75, 1.25],
      ]) {
        const m = Math.round(H / 0.3);
        for (let k = 0; k < m; k++)
          if (shabby > 0.97 || hash2(k + x * 7 + z * 3, s, 12) < 0.3 + shabby * 0.8)
            B.push([
              x,
              o + 0.08 + (k * H) / m,
              z,
              w,
              H / m,
              d,
              k < 3 ? (k % 2 ? C.stone : C.stone2) : k % 2 ? C.brick : C.brick2,
            ]);
        for (let f = 0; f <= n; f++) {
          const y = o + 0.62 + f * STOREY,
            c = Math.max(1, Math.round(w / 1.1));
          for (let k = 0; k < c; k++)
            if (Math.abs(z + d / 2) > 1)
              B.push(
                [x + ((k + 0.5) * w) / c - 0.17, y, z > 0 ? z + d - 0.03 : z - 0.02, 0.34, 0.42, 0.05, C.glow, { glow: 1 }],
                [x + ((k + 0.5) * w) / c - 0.23, y - 0.07, z > 0 ? z + d - 0.03 : z - 0.06, 0.46, 0.06, 0.11, C.white],
                [x + ((k + 0.5) * w) / c - 0.02, y, z > 0 ? z + d + 0.02 : z - 0.04, 0.04, 0.42, 0.02, C.log],
              );
          if (z === -1)
            for (const v of [-0.6, 0.3]) B.push([x < 0 ? x - 0.02 : x + w - 0.03, y, v, 0.05, 0.42, 0.34, C.glow, { glow: 1 }]);
        }
      }
      for (let f = 1; f <= n; f++)
        for (const [x, z, w, d] of [
          [-2.3, -2.3, 4.6, 0.1],
          [-2.3, 2.2, 4.6, 0.1],
          [-2.3, -2.2, 0.1, 4.4],
          [2.2, -2.2, 0.1, 4.4],
        ])
          B.push([x, o + f * STOREY + 0.3, z, w, 0.12, d, '#d8cdb4']); // a stone band at every floor
      const y = o + 0.08 + H,
        roof = (x, z, w, d) => {
          const al = w > d,
            L = al ? w : d,
            m = Math.round(L / 0.5);
          for (let r = 0; r < 3; r++)
            for (let k = 0; k < m; k++)
              if (hash2(k + r * 11 + x * 5, s, 9) < hp * 1.12) {
                const i = r * 0.24;
                B.push(
                  al
                    ? [x + (k * L) / m, y + r * 0.24, z - 0.12 + i, L / m, 0.27, d + 0.24 - i * 2, k % 2 ? C.tile : C.tile2]
                    : [x - 0.12 + i, y + r * 0.24, z + (k * L) / m, w + 0.24 - i * 2, 0.27, L / m, k % 2 ? C.tile : C.tile2],
                );
              }
        };
      roof(-2.35, -2.25, 4.7, 1.25);
      roof(-2.25, -1, 1.25, 2);
      roof(1, -1, 1.25, 2);
      roof(-2.35, 1, 4.7, 1.25);
      B.push(
        [-0.5, o + 0.08 + 1.15, 1, 1, H - 1.15, 1.25, C.brick],
        [-0.5, o + 0.08, 2.1, 0.1, 1.15, 0.12, C.log],
        [0.4, o + 0.08, 2.1, 0.1, 1.15, 0.12, C.log],
      ); // the gate
      B.push(
        [-0.12, o + 0.1, -0.12, 0.24, 1.3, 0.24, C.log],
        [-0.75, o + 1.3, -0.75, 1.5, 0.9, 1.5, C.green],
        [-0.5, o + 2.1, -0.5, 1, 0.5, 1, '#6f9a45'],
        [1.5, y, -1.9, 0.42, 1.2, 0.42, C.brick2],
        [-1.9, y, 1.3, 0.42, 1.2, 0.42, C.brick2],
      );
      break;
    }
    case 'cob': {
      // flat-roofed, with beam ends poking through thick, rounded walls
      const o = stilts(q, B),
        w = reach(2.4),
        d = 2.3,
        H = 1.4,
        a = '#c08f63',
        a2 = '#b58459';
      B.push([-w / 2 - 0.08, o - 0.12, -d / 2 - 0.08, w + 0.16, 0.24, d + 0.16, C.stone2]);
      courses(w, d, H, o + 0.06, a, a2, B, 0.28);
      windows(w, d, o + 0.06, B);
      const y = up(b, B, w, d, o + 0.06 + H, 'cob', a, a2, a2)[0];
      for (let k = 0; k < 6; k++)
        if (hash2(k, s, 9) < hp * 1.12) B.push([-w / 2 + (k * w) / 6, y, -d / 2, w / 6, 0.16, d, k % 2 ? '#a97d55' : '#b38860']);
      for (const z of [-d / 2 - 0.05, d / 2 - 0.13]) B.push([-w / 2 - 0.05, y, z, w + 0.1, 0.34, 0.18, a]);
      for (const x of [-w / 2 - 0.05, w / 2 - 0.13]) B.push([x, y, -d / 2, 0.18, 0.34, d, a2]);
      for (let k = 0; k < 5; k++)
        for (const z of [d / 2, -d / 2 - 0.26]) B.push([-w / 2 + 0.22 + k * 0.46, y - 0.2, z, 0.1, 0.1, 0.26, C.log]);
      B.push([-0.75, 0, d / 2 + 0.3, 0.3, 0.36, 0.3, C.clay], [-0.4, 0, d / 2 + 0.42, 0.22, 0.26, 0.22, '#b07a53']);
      for (let k = 0; k * 0.32 < y + 0.2; k++) B.push([w / 2 + 0.08, 0.1 + k * 0.32, 0.2, 0.06, 0.06, 0.42, C.log2]);
      for (const z of [0.18, 0.6]) B.push([w / 2 + 0.07, 0, z, 0.08, y + 0.5, 0.06, C.log]);
      ropes(q, w, d, y + 0.3, B);
      break;
    }
    case 'raft': {
      // the mooring posts are drawn deep, for they stay in sight as the house rides up them
      for (const x of [-1.42, 1.26])
        for (const z of [-1.42, 1.26]) B.push([x + (x < 0 ? 0.2 : -0.2), 0.14, z + 0.02, 0.2, 0.12, 0.14, C.rope]);
      for (let k = 0; k < 7; k++) B.push([-1.3 + k * 0.38, 0, -1.3, 0.34, 0.24, 2.6, k % 2 ? C.log : C.log2]);
      for (let k = 0; k < 6; k++) B.push([-1.32, 0.24, -1.3 + k * 0.44, 2.64, 0.07, 0.41, k % 2 ? C.plank : C.plank2]);
      const o = 0.31,
        w = 2,
        d = 1.8;
      frame(w, d, 1.2, o, '#8fa39a', '#82968d', B);
      pane(B, 0.52, o + 0.5, d / 2 - 0.02, 0.3, 0.32, 0, false);
      for (const e of [-1, 1]) pane(B, (e * w) / 2 - e * 0.01, o + 0.5, -0.2, 0.42, 0.36, e);
      const t = gable(w, d, o + 1.2, hp, C.thatch, C.thatch2, B, s, 0.27, 0.22);
      B.push([1.02, o, 0.95, 0.26, 0.34, 0.26, C.log2], [-1.2, o, 1.0, 0.5, 0.1, 0.16, C.rope]);
      ropes(q, w, d, t, B);
      break;
    }
    case 'orchard': {
      const L = b.look || '3f',
        size = 0.45 + 0.2 * +L[0],
        m = L[1],
        leaf = m === 'n' ? null : m === 'b' ? ['#f3c6d4', '#f8e2ea', '#e9a9bf'] : ['#6a9c3f', '#78aa49', '#5c8c37'];
      for (let k = 0; k < 9; k++)
        if (P >= 1 || k / 9 < P) {
          const x = -1.32 + (k % 3) * 1.3,
            z = -1.32 + ((k / 3) | 0) * 1.3,
            r = size * (0.85 + hash2(k, s, 3) * 0.3),
            h = 0.95 * r + 0.15;
          B.push([x - 0.07, 0, z - 0.07, 0.14, h, 0.14, C.log], [x - 0.4, 0, z - 0.4, 0.8, 0.04, 0.8, C.soil2]);
          if (!leaf)
            for (const [a, c, e] of [
              [-0.3, 0, 0.6],
              [0, -0.3, 0],
            ])
              B.push(
                [x + a * r, h, z + c * r - 0.03, e ? 0.6 * r : 0.06, 0.06, e ? 0.06 : 0.6 * r, C.log2],
                [x + a * r, h, z + c * r - 0.03, 0.06, 0.4 * r, 0.06, C.log2],
              );
          else {
            B.push(
              [x - 0.52 * r, h - 0.1, z - 0.42 * r, 1.04 * r, 0.5 * r, 0.84 * r, leaf[k % 3]],
              [x - 0.4 * r, h - 0.02, z - 0.54 * r, 0.8 * r, 0.55 * r, 1.08 * r, leaf[(k + 1) % 3]],
              [x - 0.3 * r, h + 0.45 * r, z - 0.3 * r, 0.6 * r, 0.3 * r, 0.6 * r, leaf[(k + 2) % 3]],
            );
            if (m === 'f' || m === 'g')
              for (let j = 0; j < (m === 'f' ? 7 : 2); j++) {
                const a = j * 2.4 + k;
                B.push([
                  x + Math.cos(a) * 0.54 * r - 0.06,
                  h + hash2(j, k, s) * 0.4 * r,
                  z + Math.sin(a) * 0.54 * r - 0.06,
                  0.13,
                  0.13,
                  0.13,
                  j % 3 ? '#c8352b' : '#e0a032',
                ]);
              }
          }
        }
      for (const x of [-2, 1.9]) for (let k = 0; k < 3; k++) B.push([x, 0, -2 + k * 1.95, 0.1, 0.5, 0.1, C.log2]);
      B.push([1.45, 0, 1.55, 0.4, 0.26, 0.3, C.hide2], [1.49, 0.2, 1.59, 0.32, 0.1, 0.22, '#c8352b']);
      break;
    }
    case 'hive': {
      B.push([-0.9, 0.24, -0.26, 1.8, 0.08, 0.52, C.plank]);
      for (const x of [-0.8, 0.7]) for (const z of [-0.2, 0.12]) B.push([x, 0, z, 0.1, 0.26, 0.1, C.log]);
      for (let k = 0; k < 3; k++) {
        const x = -0.58 + k * 0.58;
        for (let j = 0; j < 4; j++) {
          const w = 0.46 - j * j * 0.035;
          B.push([x - w / 2, 0.32 + j * 0.13, -w / 2, w, 0.14, w, j % 2 ? C.thatch2 : C.thatch]);
        }
        B.push([x - 0.07, 0.34, 0.22, 0.14, 0.08, 0.03, C.dark]);
      }
      if (hp > 0.3)
        B.push(
          [-0.95, 1.02, -0.36, 1.9, 0.06, 0.4, C.plank2, { bottom: 1 }],
          [-0.95, 0.94, 0, 1.9, 0.06, 0.4, C.plank2, { bottom: 1 }],
        );
      for (const x of [-0.92, 0.84]) B.push([x, 0, -0.3, 0.08, 1.02, 0.08, C.log]);
      for (let k = 0; k < 6; k++)
        B.push(
          [-0.9 + k * 0.33, 0, 0.36, 0.07, 0.2 + (k % 3) * 0.06, 0.07, C.green],
          [-0.92 + k * 0.33, 0.2 + (k % 3) * 0.06, 0.34, 0.11, 0.09, 0.11, ['#e98aa0', '#ffe27a', '#a76bb0'][k % 3]],
        );
      break;
    }
    case 'wheel': {
      // a stone pier, the pit wheel on the axle, and an upright shaft that lifts the turning to the height of the workshops
      courses(0.84, 0.84, 0.2, 0, C.stone, C.stone2, B, 0.2);
      for (const x of [-0.4, 0.28]) for (const z of [-0.4, 0.28]) B.push([x, 0.1, z, 0.12, 1.98, 0.12, C.log]);
      for (const y of [1.42, 1.98]) {
        for (const z of [-0.42, 0.3]) B.push([-0.46, y, z, 0.92, 0.1, 0.12, C.log2, { bottom: 1 }]);
        for (const x of [-0.42, 0.3]) B.push([x, y, -0.46, 0.12, 0.1, 0.92, C.log2, { bottom: 1 }]);
      }
      B.push([-0.06, 0.2, -0.06, 0.12, 1.7, 0.12, C.iron], [0.16, 0.24, -0.1, 0.16, 0.2, 0.2, C.iron]);
      for (const [y, r] of [
        [0.56, 0.2],
        [1.6, 0.24],
      ])
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * 6.283;
          B.push([Math.cos(a) * r - 0.06, y, Math.sin(a) * r - 0.06, 0.12, 0.09, 0.12, k % 2 ? C.plank : C.log2, { bottom: 1 }]);
        }
      gable(0.92, 0.92, 2.08, hp, '#7a4d3a', '#6b4231', B, s, 0.2, 0.14);
      hung(B, b);
      break;
    }
    case 'watermill': {
      const o = stilts(q, B),
        w = reach(2.1),
        k0 = (w - 2.1) / 2,
        d = 2.2;
      top0 = o + 1.7;
      B.push([-w / 2 - 0.2, o - 0.12, -1.15, w + 0.2, 0.12, 2.3, C.stone2]);
      courses(w, d, 1.1, o, C.stone, C.stone2, B, 0.275);
      frame(w, d, 0.6, o + 1.1, '#dccfb2', '#cfc09f', B);
      const t = gable(w, d, o + 1.7, hp, '#7a4d3a', '#6b4231', B, s, 0.26, 0.24);
      pane(B, 0.5, o + 1.2, d / 2 - 0.02, 0.32, 0.34, 0, false);
      B.push(
        [1.05 + k0, o + 0.42, -0.08, 0.28, 0.16, 0.16, C.iron],
        [-1.4, 0, 1.12, 0.36, 0.4, 0.32, C.hide],
        [-1.05, 0, 1.16, 0.34, 0.34, 0.3, C.hide2],
      );
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * 6.283;
        B.push([0.55 + Math.cos(a) * 0.24 - 0.12, 0.28 + Math.sin(a) * 0.24 - 0.1, 1.16, 0.24, 0.2, 0.12, C.stone]);
      }
      const from = B.length;
      hung(B, b);
      for (let k = from; k < B.length; k++) B[k][0] += k0;
      ropes(q, w, d, t, B);
      break;
    }
    case 'hydro': {
      // a brick turbine house over a stone sluice, with an iron wheel in the stream and the lines leaving from its gable
      B.push([-1.25, 0, -1.15, 2.4, 0.16, 2.3, C.stone2]);
      courses(2.1, 1.9, 0.6, 0.16, C.stone, C.stone2, B, 0.3);
      courses(2.1, 1.9, 0.95, 0.76, C.brick, C.brick2, B, 0.24);
      const t = gable(2.1, 1.9, 1.71, hp, '#5d6468', '#4f565a', B, s, 0.22, 0.18);
      for (const x of [-0.62, 0.24])
        B.push(
          [x, 0.82, 0.93, 0.4, 0.62, 0.05, C.glow, { glow: 1 }],
          [x - 0.05, 1.44, 0.93, 0.5, 0.1, 0.09, C.stone],
          [x + 0.18, 0.82, 0.97, 0.04, 0.62, 0.03, C.iron],
          [x, 1.1, 0.97, 0.4, 0.04, 0.03, C.iron],
        );
      B.push(
        [-0.18, t - 0.06, -0.3, 0.36, 0.24, 0.6, C.iron],
        [1.02, 0.5, -0.2, 0.2, 0.42, 0.42, C.iron],
        [1.0, 0.94, -0.26, 0.24, 0.08, 0.54, '#e3b341'],
      );
      for (const z of [-0.5, 0, 0.5])
        B.push(
          [-1.1, 1.75, z - 0.03, 0.08, 0.6, 0.06, C.iron],
          [-1.15, 2.33, z - 0.07, 0.16, 0.12, 0.14, C.white],
          [-1.12, 2.45, z - 0.05, 0.1, 0.08, 0.1, '#2f7f7c'],
        );
      const from = B.length;
      hung(B, b);
      iron(B, from);
      break;
    }
    case 'windpump': {
      // an open tower, a pump rod down the middle, and a trough that carries the water off
      const h = 2.9;
      for (const [x, z] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ])
        for (let k = 0; k < 6; k++) {
          const r = 0.82 - k * 0.1;
          B.push([x * r - 0.07, (k * h) / 6, z * r - 0.07, 0.14, h / 6 + 0.02, 0.14, C.log]);
        }
      for (let k = 1; k < 6; k += 2) {
        const r = 0.86 - k * 0.1;
        for (const e of [-1, 1])
          B.push(
            [-r, (k * h) / 6, e * r - 0.04, r * 2, 0.08, 0.08, C.log2],
            [e * r - 0.04, (k * h) / 6, -r, 0.08, 0.08, r * 2, C.log2],
          );
      }
      B.push(
        [-0.42, h, -0.42, 0.84, 0.12, 0.84, C.plank],
        [-0.22, h + 0.12, -0.35, 0.44, 0.42, 0.8, C.plank2],
        [-0.05, 0.3, -0.05, 0.1, h, 0.1, C.iron],
        [-0.28, 0, -0.28, 0.56, 0.42, 0.56, C.stone],
        [0.2, 0.26, -0.12, 0.85, 0.12, 0.24, C.log2],
        [0.2, 0.36, -0.08, 0.8, 0.04, 0.16, '#3f8aa0'],
        [-0.05, h + 0.24, 0.4, 0.1, 0.1, 0.3, C.log],
        [-0.03, h + 0.2, -1, 0.06, 0.34, 0.66, C.red],
      );
      if (b.sails) {
        const R = [];
        sails(1, R, 0, 0);
        for (const r of R) B.push([r[0] * 0.5, PUMP_Y + r[1] * 0.5, 0.68 + r[2] * 0.5, r[3] * 0.5, r[4] * 0.5, r[5] * 0.5, r[6]]);
      }
      break;
    }
    case 'icehouse': {
      // a turfed dome over a deep pit, with a stone passage facing away from the sun
      for (let k = 0; k < 6; k++) {
        const r = 1.42 * Math.sqrt(1 - (k / 6.4) ** 2);
        B.push(
          [-r, k * 0.26, -r * 0.78, r * 2, 0.27, r * 1.56, k % 2 ? C.turf : C.turf2],
          [-r * 0.78, k * 0.26, -r, r * 1.56, 0.27, r * 2, k % 2 ? C.turf2 : C.turf],
        );
      }
      for (const x of [-0.58, 0.38]) B.push([x, 0, 0.9, 0.2, 0.98, 0.58, C.stone]);
      B.push(
        [-0.62, 0.96, 0.86, 1.24, 0.18, 0.64, C.stone2],
        [-0.38, 0, 1.3, 0.76, 0.94, 0.08, C.plank2],
        [0.2, 0.42, 1.38, 0.08, 0.1, 0.04, C.iron],
      );
      const n = b.sails ? 5 : Math.round((b.ice || 0) * 5);
      for (let k = 0; k < n; k++)
        B.push([
          0.72 + (k % 2) * 0.34,
          ((k / 2) | 0) * 0.26,
          1.02 + (k % 2) * 0.05,
          0.32,
          0.25,
          0.32,
          k % 2 ? '#cfeaf5' : '#b5dcee',
        ]);
      break;
    }
    case 'bath': {
      const o = 0.12,
        w = reach(2.4),
        d = 2.2;
      top0 = o + 1.35;
      B.push([-w / 2 - 0.15, 0, -1.25, w + 0.3, 0.14, 2.5, C.stone2]);
      courses(w, d, 1.35, o, '#9aa3a2', '#87908f', B, 0.27);
      const y = o + 1.35;
      for (let k = 0; k < 4; k++) {
        const r = 1 - k * 0.24,
          rl = row?.[0] ? 1 : r,
          rr = row?.[1] ? 1 : r,
          a = (-w / 2) * rl - 0.1,
          l = (w / 2) * (rl + rr) + 0.2;
        for (let j = 0; j < 4; j++)
          if (hash2(j + k * 4, s, 9) < hp * 1.12)
            B.push([a + (j * l) / 4, y + k * 0.22, (-d / 2) * r - 0.1, l / 4, 0.24, d * r + 0.2, (j + k) % 2 ? C.tile : C.tile2]);
      }
      for (const e of [-1, 1]) pane(B, (e * w) / 2 - e * 0.01, o + 0.72, -0.2, 0.4, 0.28, e, false);
      B.push([0.62, y, -0.7, 0.36, 1.35, 0.36, C.stone], [0.57, y + 1.3, -0.75, 0.46, 0.12, 0.46, C.stone2]);
      for (let k = 0; k < 9; k++)
        B.push([-1.42 + (k % 3) * 0.2, ((k / 3) | 0) * 0.15, 1.05, 0.18, 0.14, 0.4, k % 2 ? C.log2 : C.plank]);
      B.push([0.62, 0.1, 1.12, 0.56, 0.3, 0.28, C.log2], [0.66, 0.36, 1.15, 0.48, 0.05, 0.22, '#5fa9bd']);
      break;
    }
    case 'hall': {
      // great curved beams, a steep roof, shields along the eaves
      const o = 0.12,
        w = reach(4.5),
        d = 3.1;
      top0 = o + 1.5;
      B.push([-w / 2 - 0.15, 0, -1.7, w + 0.3, 0.16, 3.4, C.stone2]);
      frame(w, d, 1.5, o, C.log2, '#80573a', B);
      windows(w, d, o, B);
      const t = gable(w, d, o + 1.5, hp, '#a8874c', '#96773f', B, s, 0.34, 0.3);
      for (const x of [-w / 2 - 0.34, w / 2 + 0.16]) {
        for (const z of [-0.36, 0.2]) B.push([x, t - 0.1, z, 0.18, 0.7, 0.16, C.log]);
        B.push([x, t - 0.35, -0.12, 0.18, 0.75, 0.24, C.log]);
      }
      for (const x of [-1.5, 1.5])
        for (const e of [-1, 1])
          for (let k = 0; k < 3; k++) B.push([x - 0.12, k * 0.5, e * (d / 2 + 0.42 - k * 0.13) - 0.1, 0.24, 0.52, 0.2, C.log]);
      for (let k = 0; k < 4; k++) {
        const x = [-1.95, -1.1, 0.78, 1.72][k];
        B.push(
          [x, o + 0.98, d / 2 + 0.05, 0.36, 0.36, 0.06, PAINT[k]],
          [x + 0.13, o + 1.11, d / 2 + 0.1, 0.1, 0.1, 0.05, C.iron],
        );
      }
      ropes(q, w, d, t, B);
      break;
    }
    case 'press': {
      // big windows for the type-setters, a sign over the door, and bundles of the morning's paper on the step
      const o = 0.12,
        w = 3.3,
        d = 2.2;
      B.push([-w / 2 - 0.08, 0, -d / 2 - 0.08, w + 0.16, 0.16, d + 0.16, C.stone2]);
      courses(w, d, 1.5, o, C.brick, C.brick2, B, 0.25);
      gable(w, d, o + 1.5, hp, '#5d6468', '#4f565a', B, s, 0.25, 0.2);
      for (const x of [-1.2, 0.72])
        B.push(
          [x - 0.06, 0.52, 1.06, 0.62, 0.78, 0.08, C.white],
          [x, 0.58, 1.1, 0.5, 0.66, 0.07, C.glow, { glow: 1 }],
          [x + 0.23, 0.58, 1.15, 0.04, 0.66, 0.03, C.white],
          [x, 0.88, 1.15, 0.5, 0.04, 0.03, C.white],
        );
      B.push(
        [-0.95, 1.4, 1.12, 1.9, 0.34, 0.08, '#24443f'],
        [-0.8, 1.52, 1.19, 1.6, 0.05, 0.03, '#e9dfc4'],
        [-0.62, 1.61, 1.19, 1.24, 0.04, 0.03, '#e9dfc4'],
      );
      for (let k = 0; k < 5; k++)
        B.push([
          0.42 + (k % 2) * 0.3,
          0.02 + ((k / 2) | 0) * 0.14,
          1.28 + (k % 3) * 0.05,
          0.27,
          0.13,
          0.34,
          k % 2 ? '#efe9da' : '#e2dac6',
        ]);
      B.push([1.05, 1.9, -0.6, 0.34, 1.0, 0.34, C.brick2], [1.0, 2.86, -0.65, 0.44, 0.1, 0.44, C.stone]);
      B.push([-1.55, 0.02, 1.25, 0.5, 0.42, 0.4, C.plank], [-1.5, 0.44, 1.3, 0.4, 0.06, 0.3, C.plank2]);
      break;
    }
    case 'photo': {
      // a studio with a glass roof on the light side, and the camera on its legs out in front
      const o = 0.12,
        w = 2.3,
        d = 1.7;
      B.push([-w / 2 - 0.08, 0, -d / 2 - 0.28, w + 0.16, 0.16, d + 0.16, C.stone2]);
      const S = [];
      courses(w, d, 1.35, o, '#7d8f86', '#74867d', S, 0.225);
      for (const r of S) {
        r[2] -= 0.2;
        B.push(r);
      }
      for (let k = 0; k < 5; k++) {
        const z = -1.08 + k * 0.36,
          y = 2.12 - k * 0.15;
        B.push([
          -w / 2 - 0.1,
          y - 0.55,
          z,
          w + 0.2,
          0.09,
          0.37,
          k < 2 ? '#4f565a' : '#a9cdd3',
          k < 2 ? undefined : { glow: 0.28 },
        ]);
        if (k > 1) for (let j = 0; j < 5; j++) B.push([-w / 2 - 0.1 + j * 0.6, y - 0.47, z, 0.05, 0.04, 0.37, C.white]);
        B.push(
          [-w / 2, 1.47, z, 0.12, Math.max(0.02, y - 2.0), 0.36, '#74867d'],
          [w / 2 - 0.12, 1.47, z, 0.12, Math.max(0.02, y - 2.0), 0.36, '#74867d'],
        );
      }
      B.push(
        [0.42, 0.55, 0.6, 0.5, 0.6, 0.07, '#efe9da'],
        [0.48, 0.61, 0.64, 0.44, 0.48, 0.05, '#8d7a5c'],
        [0.58, 0.68, 0.67, 0.14, 0.24, 0.04, '#d9c9a3'],
        [0.74, 0.66, 0.67, 0.1, 0.2, 0.04, '#5a4a38'],
      );
      for (const [x, z] of [
        [-0.98, 1.0],
        [-0.62, 1.0],
        [-0.8, 1.32],
      ])
        B.push([x, 0, z, 0.05, 0.66, 0.05, C.log2]);
      B.push(
        [-0.98, 0.64, 1.0, 0.42, 0.34, 0.36, '#3a2a20'],
        [-0.94, 0.68, 0.84, 0.34, 0.26, 0.18, '#26282b'],
        [-0.85, 0.74, 1.35, 0.16, 0.16, 0.16, '#c9a455'],
      );
      break;
    }
    case 'gauge': {
      // painted a hand's breadth at a time, with a cut and a red board for every flood it has stood in
      B.push([-0.3, 0, -0.3, 0.6, 0.14, 0.6, C.stone2]);
      for (let k = 0; k < 10; k++) B.push([-0.09, 0.1 + k * 0.25, -0.09, 0.18, 0.25, 0.18, k % 2 ? '#c4402c' : '#f0ebdd']);
      B.push(
        [-0.13, 2.58, -0.13, 0.26, 0.08, 0.26, C.log2],
        [-0.05, 2.62, -0.05, 0.62, 0.07, 0.1, C.log],
        [0.3, 2.3, -0.13, 0.26, 0.26, 0.26, '#d9a441'],
        [0.26, 2.24, -0.17, 0.34, 0.07, 0.34, '#c08d32'],
        [0.4, 2.16, -0.03, 0.07, 0.1, 0.07, C.dark],
      );
      for (const m of b.marks || (b.sails ? [{ v: 0.9 }, { v: 1.5 }] : []))
        B.push(
          [-0.34, clamp(m.v, 0.06, 2.5) - 0.03, 0.09, 0.56, 0.07, 0.05, '#2f6f9c'],
          [-0.36, clamp(m.v, 0.06, 2.5) - 0.09, 0.09, 0.14, 0.19, 0.06, C.white],
        );
      break;
    }
    case 'link': {
      // y counts from the upper floor it opens on to; the ends run on inside both houses
      const L = w0 + 1.9,
        d = 1.5,
        h = 0.98,
        how = b.look || 'log',
        [c1, c2] = how === 'brick' ? [C.brick, C.brick2] : how === 'cob' ? ['#d9c39a', '#cdb68b'] : [C.log, C.plank],
        [r1, r2] = how === 'brick' ? [C.tile, C.tile2] : ['#a8894e', '#8f7440'];
      for (const z of [-0.62, 0.44]) B.push([-L / 2, -0.2, z, L, 0.2, 0.18, C.log]); // two great beams carry it
      for (let k = 0, n = Math.round(L / 0.42); k < n; k++)
        B.push([-L / 2 + (k * L) / n, 0, -d / 2 - 0.08, L / n - 0.02, 0.1, d + 0.16, k % 2 ? C.log2 : C.plank, { bottom: 1 }]);
      if (how === 'log') frame(L, d, h, 0.1, c1, c2, B, false);
      else courses(L, d, h, 0.1, c1, c2, B, how === 'cob' ? 0.32 : 0.24, false);
      const n = Math.max(1, Math.round(w0 / 1.1));
      for (let k = 0; k < n; k++) {
        const x = -w0 / 2 + ((k + 0.5) * w0) / n - 0.17;
        lite(B, x, 0.38, d / 2, 0, w0 / n > 1);
        B.push(
          [x, 0.38, -d / 2 - 0.03, 0.32, 0.38, 0.04, C.glow, { glow: 1 }],
          [x - 0.05, 0.32, -d / 2 - 0.08, 0.42, 0.05, 0.09, C.log2],
        );
      }
      // braces from the house walls up to the beams
      for (const e of [-1, 1])
        for (const z of [-0.6, 0.46])
          for (let k = 0; k < 4; k++)
            B.push([e * (w0 / 2 + 0.22 - k * 0.12) - 0.07, -0.68 + k * 0.13, z, 0.14, 0.15, 0.14, C.log2]);
      gable(L, d, h + 0.1, hp, r1, r2, B, s, 0.2, 0.16);
      break;
    }
    case 'school': {
      const o = stilts(q, B),
        w = reach(3.3),
        d = 2.1;
      B.push([-w / 2 - 0.08, o - 0.12, -d / 2 - 0.08, w + 0.16, 0.24, d + 0.16, C.stone2]);
      frame(w, d, 1.35, o + 0.06, '#c9b48a', '#bda77d', B);
      windows(w, d, o + 0.06, B);
      pane(B, -1.2, o + 0.56, d / 2 - 0.02, 0.34, 0.36);
      const [y, W, D] = up(b, B, w, d, o + 1.41, 'log', '#c9b48a', '#bda77d', '#4f565a'),
        t = gable(W, D, y, hp, '#5d6468', '#4f565a', B, s, 0.25, 0.24);
      for (const x of [-0.28, 0.18]) for (const z of [-0.24, 0.14]) B.push([x, t - 0.1, z, 0.1, 0.62, 0.1, C.white]);
      B.push(
        [-0.38, t + 0.5, -0.34, 0.76, 0.12, 0.68, C.red],
        [-0.24, t + 0.62, -0.2, 0.48, 0.14, 0.4, C.red],
        [-0.1, t + 0.18, -0.1, 0.2, 0.22, 0.2, '#dca548'],
      );
      B.push(
        [1.1, 0, 1.2, 0.08, 0.72, 0.08, C.log],
        [1.7, 0, 1.2, 0.08, 0.72, 0.08, C.log],
        [1.06, 0.62, 1.18, 0.76, 0.06, 0.12, C.log2],
        [1.36, 0.2, 1.16, 0.26, 0.05, 0.16, C.plank],
      );
      ropes(q, W, D, t, B);
      break;
    }
    case 'thresher': {
      // tall doors at both ends so the wind can blow the chaff away
      const o = stilts(q, B),
        w = reach(3.3),
        d = 2.2,
        H = 1.7;
      top0 = o + H + 0.06;
      B.push([-w / 2 - 0.08, o - 0.12, -d / 2 - 0.08, w + 0.16, 0.24, d + 0.16, C.stone2]);
      frame(w, d, H, o + 0.06, '#a3703f', '#956438', B);
      const t = gable(w, d, o + H + 0.06, hp, C.thatch, C.thatch2, B, s, 0.28, 0.26);
      B.push([-0.7, o + 0.06, d / 2 - 0.03, 1.4, 1.5, 0.1, C.dark]);
      for (const e of [-1, 1]) {
        B.push([e > 0 ? 0.72 : -1.36, o + 0.06, d / 2 + 0.05, 0.64, 1.46, 0.07, C.plank2]);
        for (const y of [0.25, 0.75, 1.25]) B.push([e > 0 ? 0.74 : -1.34, o + y, d / 2 + 0.12, 0.6, 0.07, 0.03, C.log]);
      }
      for (let k = 0; k < 5; k++)
        B.push([
          -0.5 + (k % 3) * 0.32,
          o + 0.08 + ((k / 3) | 0) * 0.24,
          d / 2 - 0.05 + (k % 2) * 0.05,
          0.3,
          0.24,
          0.3,
          k % 2 ? '#e3b341' : '#d3a23c',
        ]);
      B.push(
        [w / 2 + 0.02, 0, -0.5, 0.34, 0.5, 0.9, '#e3b341'],
        [w / 2 + 0.06, 0.5, -0.36, 0.26, 0.24, 0.62, '#d3a23c'],
        [-w / 2 - 0.34, 0, 0.3, 0.3, 0.4, 0.34, C.hide],
        [-w / 2 - 0.32, 0, -0.1, 0.28, 0.34, 0.32, C.hide2],
      );
      ropes(q, w, d, t, B);
      break;
    }
    case 'warehouse': {
      const o = stilts(q, B),
        w = reach(3.4),
        d = 3.2,
        H = 1.8;
      B.push([-w / 2 - 0.1, o - 0.12, -d / 2 - 0.1, w + 0.2, 0.26, d + 0.2, C.stone2]);
      courses(w, d, H, o, C.brick, C.brick2, B, 0.225, false);
      for (const x of [-w / 2 - 0.06, -0.12, w / 2 - 0.18])
        for (const z of [d / 2 - 0.02, -d / 2 - 0.08]) if (x !== -0.12 || z < 0) B.push([x, o, z, 0.24, H, 0.1, C.stone]);
      B.push(
        [-0.62, o, d / 2 - 0.02, 1.24, 1.34, 0.08, C.iron],
        [-0.03, o, d / 2 + 0.05, 0.06, 1.3, 0.04, C.dark],
        [-0.74, o + 1.34, d / 2 - 0.02, 1.48, 0.16, 0.14, C.stone],
      );
      for (const y of [0.3, 0.9]) B.push([-0.56, o + y, d / 2 + 0.05, 1.12, 0.07, 0.03, '#6a7278']);
      for (const x of [-1.35, 0.98]) B.push([x, o + 1.1, d / 2 - 0.02, 0.36, 0.3, 0.05, C.glow, { glow: 1 }]);
      const [y, W, D] = up(b, B, w, d, o + H, 'brick', C.brick, C.brick2, '#4f565a'),
        t = gable(W, D, y, hp, '#5d6468', '#4f565a', B, s, 0.22, 0.2);
      B.push([-0.07, t - 0.5, d / 2 - 0.3, 0.14, 0.14, 0.9, C.log], [-0.02, t - 1.05, d / 2 + 0.45, 0.04, 0.58, 0.04, C.rope]);
      for (const [x, z, c] of [
        [-1.7, 1.66, C.hide],
        [-1.3, 1.7, C.log2],
        [1.2, 1.66, C.log2],
        [1.2, 1.66, C.hide2],
      ])
        B.push([x, 0, z, 0.38, 0.4, 0.3, c]);
      ropes(q, W, D, t, B);
      break;
    }
    case 'granary': {
      const o = legs(q, B);
      for (const x of [-1.42, 1.02]) for (const z of [-1.42, 1.02]) B.push([x, o - 0.3, z, 0.42, 0.12, 0.42, C.stone]);
      const u = o,
        w = reach(2.2),
        d = 2.1;
      frame(w, d, 1.45, u, '#c19a62', '#b48d55', B);
      const [y, W, D] = up(b, B, w, d, u + 1.45, 'log', '#c19a62', '#b48d55'),
        t = gable(W, D, y, hp, C.thatch, '#d3b060', B, s, 0.3, 0.3);
      for (let k = 0; k < 4; k++) B.push([w / 2 - 0.04, u + 0.3 + k * 0.26, -0.5, 0.06, 0.1, 1, C.dark]);
      B.push([0.55, 0, 1.15, 0.36, 0.42, 0.3, C.hide], [0.95, 0, 1.12, 0.34, 0.36, 0.32, C.hide2]);
      ropes(q, W, D, t, B);
      break;
    }
    case 'sawmill': {
      const o = stilts(q, B),
        w = reach(2.1),
        k0 = (w - 2.1) / 2,
        d = 2.2;
      top0 = o + 1.56;
      B.push([-w / 2 - 0.2, o - 0.12, -1.15, w + 0.2, 0.5, 2.3, C.stone]);
      frame(w, d, 1.2, o + 0.36, C.plank2, C.plank, B);
      const t = gable(w, d, o + 1.56, hp, '#8f7048', '#7d6140', B, s, 0.25, 0.22);
      B.push([1.05 + k0, o + 0.42, -0.08, 0.28, 0.16, 0.16, C.iron], [-1.35, 0, 1.12, 0.22, 0.2, 0.36, C.log]);
      for (let k = 0; k < 4; k++)
        B.push([-1.3 + (k % 2) * 0.24, ((k / 2) | 0) * 0.2, 1.1, 0.22, 0.19, 0.38, k % 2 ? C.log : C.log2]);
      for (let k = 0; k < 4; k++) B.push([0.35, k * 0.1, 1.1, 0.75, 0.08, 0.36, k % 2 ? C.plank : C.plank2]);
      const from = B.length;
      hung(B, b);
      for (let k = from; k < B.length; k++) B[k][0] += k0;
      ropes(q, w, d, t, B);
      break;
    }
    case 'claypit': {
      // dug in steps, wet at the bottom, with bricks of clay drying under a roof
      B.push([-1.45, 0, -1.45, 2.9, 0.05, 2.9, C.clay2]);
      const lv = Math.min(4, b.lv || 0);
      for (let r = 0; r < 3; r++) {
        const h = 0.56 - r * 0.17,
          i = r * 0.26,
          c = [C.clay, '#935f3f', '#855436'][r];
        B.push(
          [-1.45 + i, 0, -1.45 + i, 2.9 - i * 2, h, 0.27, c],
          [-1.45 + i, 0, -1.18 + i, 0.27, h, 1.55 - i, c],
          [1.18 - i, 0, -1.18 + i, 0.27, h, 1.3 - i, c],
        );
      }
      for (let k = 0; k < 6; k++) B.push([-1.4 + k * 0.5, 0.56, -1.4, 0.16, 0.12, 0.14, k % 2 ? '#7c9a50' : '#6a8a42']);
      B.push(
        [-0.6, 0.05, -0.62, 1.15, 0.03, 0.75, '#6f7f78'],
        [-0.1, 0.06, -0.1, 0.06, 0.78, 0.06, C.plank2],
        [-0.17, 0.05, -0.12, 0.2, 0.24, 0.07, C.iron],
        [-0.17, 0.82, -0.1, 0.2, 0.05, 0.06, C.plank2],
      );
      B.push(
        [0.42, 0.18, 0.5, 0.5, 0.22, 0.42, C.plank],
        [0.47, 0.36, 0.54, 0.4, 0.12, 0.34, C.clay],
        [0.56, 0.05, 0.42, 0.22, 0.22, 0.08, C.log],
        [0.46, 0.26, 0.9, 0.05, 0.05, 0.42, C.log2],
        [0.83, 0.26, 0.9, 0.05, 0.05, 0.42, C.log2],
      );
      for (const x of [-1.32, -0.02]) for (const z of [0.55, 1.2]) B.push([x, 0, z, 0.09, z < 1 ? 1.2 : 1.0, 0.09, C.log]);
      for (let k = 0; k < 4; k++)
        B.push([-1.46, 1.22 - k * 0.07, 0.42 + k * 0.24, 1.66, 0.08, 0.27, k % 2 ? C.thatch : C.thatch2, { bottom: 1 }]);
      for (let r = 0; r < 2 + (lv > 1 ? 1 : 0); r++) {
        B.push([-1.28, 0.12 + r * 0.3, 0.6, 1.26, 0.04, 0.6, C.plank2, { bottom: 1 }]);
        for (let k = 0; k < 5; k++)
          for (const z of [0.64, 0.92])
            if (k + r * 5 < 6 + lv * 2)
              B.push([-1.22 + k * 0.24, 0.16 + r * 0.3, z, 0.18, 0.13, 0.22, k % 2 ? C.clay : '#b07a53']);
      }
      break;
    }
    case 'kiln': {
      const m = 1 + Math.min(2, b.lv || 0) * 0.12;
      for (let k = 0; k < 8; k++) {
        const r = (k > 2 ? 1 : m) * 0.92 * Math.sqrt(1 - (k / 8.6) ** 2);
        if (hash2(k, s, 12) < 0.4 + shabby * 0.7)
          drum(B, 0, -0.05, r, k * 0.19, 0.19, k % 3 === 2 ? C.brick2 : k % 2 ? C.brick : '#b06a4a');
      }
      B.push([-0.42, 0, 0.6, 0.84, 0.8, 0.3, C.brick2], [-0.5, 0.78, 0.58, 1.0, 0.1, 0.36, C.stone2]);
      B.push(
        [-0.22, 1.4, -0.27, 0.44, 0.6, 0.44, C.brick2],
        [-0.28, 1.96, -0.33, 0.56, 0.1, 0.56, C.stone2],
        [-0.3, 0.05, 0.84, 0.6, 0.58, 0.1, C.dark],
        [-0.22, 0.05, 0.9, 0.44, 0.34, 0.06, C.ember, { glow: 1 }],
      );
      for (let k = 0; k < 6 + 3 * Math.min(3, b.lv || 0); k++)
        B.push([0.55 + (k % 3) * 0.14, ((k / 3) | 0) * 0.12, 0.62, 0.13, 0.11, 0.3, k % 2 ? C.brick : '#b8664a']);
      B.push([-0.98, 0, 0.35, 0.3, 0.22, 0.55, C.log], [-0.95, 0.2, 0.4, 0.22, 0.18, 0.5, C.log2]);
      break;
    }
    case 'colliery': {
      // a winding wheel over the shaft, a boiler shed, and heaps of coal
      const K = ['#26282b', '#303338', '#1d1f22'];
      B.push(
        [-1.4, 0, -1.4, 2.8, 0.1, 2.8, '#4b4640'],
        [-0.75, 0.1, -0.85, 1.3, 0.3, 1.2, C.stone2],
        [-0.5, 0.4, -0.6, 0.8, 0.02, 0.7, '#0c0b0a'],
      );
      for (const x of [-0.8, 0.5]) {
        for (const z of [-0.95, 0.3]) B.push([x, 0.1, z, 0.13, 2.4, 0.13, C.log]);
        B.push([x, 1.2, -0.9, 0.12, 0.12, 1.3, C.log2], [x, 2.42, -0.95, 0.13, 0.14, 1.4, C.log]);
      }
      B.push([-0.8, 2.5, -0.38, 1.43, 0.12, 0.12, C.iron]);
      for (let k = 0; k < 12; k++) {
        const e = (k / 12) * 6.283;
        B.push([-0.12, 2.56 + Math.sin(e) * 0.42 - 0.08, -0.32 + Math.cos(e) * 0.42 - 0.08, 0.1, 0.17, 0.17, C.iron]);
      }
      B.push([-0.09, 0.4, -0.75, 0.04, 2.15, 0.04, C.rope], [-0.26, 0.45, -0.9, 0.4, 0.34, 0.34, C.plank]);
      for (const [x, z, r] of [
        [0.95, 0.75, 0.42],
        [0.4, 1.05, 0.3],
        [-0.95, 0.95, 0.36],
      ])
        for (let j = 0; j < 4; j++)
          for (let k = 0; k < 6 - j; k++) {
            const e = hash2(k + j * 9, s, x * 10) * 6.283,
              q = r * (1 - j * 0.24) * hash2(j, k, s);
            B.push([x + Math.cos(e) * q - 0.13, 0.1 + j * 0.15, z + Math.sin(e) * q - 0.13, 0.26, 0.19, 0.26, K[(k + j) % 3]]);
          }
      B.push(
        [0.62, 0.1, -0.3, 0.5, 0.05, 0.05, C.iron],
        [0.62, 0.1, 0.0, 0.5, 0.05, 0.05, C.iron],
        [0.7, 0.16, -0.34, 0.4, 0.3, 0.42, C.plank],
        [0.74, 0.42, -0.3, 0.32, 0.12, 0.34, K[0]],
      );
      if ((b.water || 0) > 0.6) B.push([-0.5, 0.42, -0.6, 0.8, 0.03, 0.7, '#2c5f70']);
      for (let k = 0; k < Math.min(3, b.lv || 0); k++) B.push([-1.36, 0.1, -1.2 + k * 0.42, 0.34, 0.34, 0.34, K[k]]);
      break;
    }
    case 'engine': {
      // brick hall, arched windows, a tall stack, and the beam that rocks over the flywheel
      const o = 0.12,
        w = 2.7,
        d = 2.2;
      B.push([-1.9, 0, -1.25, 3.8, 0.14, 2.5, C.stone2]);
      {
        const S = [];
        courses(w, d, 2.0, o, C.brick, C.brick2, S, 0.225, false);
        for (const r of S) {
          r[0] += 0.4;
          B.push(r);
        }
        const G = [],
          t = gable(w, d, o + 2, hp, '#5d6468', '#4f565a', G, s, 0.24, 0.2);
        for (const r of G) {
          r[0] += 0.4;
          B.push(r);
        }
        top0 = t;
      }
      for (const x of [-0.55, 0.25, 1.05])
        B.push(
          [x, o + 0.62, d / 2 - 0.02, 0.42, 0.95, 0.06, C.glow, { glow: 1 }],
          [x - 0.06, o + 1.56, d / 2 - 0.02, 0.54, 0.12, 0.1, C.stone],
          [x + 0.19, o + 0.62, d / 2 + 0.04, 0.04, 0.95, 0.02, C.iron],
          [x, o + 1.05, d / 2 + 0.04, 0.42, 0.04, 0.02, C.iron],
          [x - 0.04, o + 0.54, d / 2 - 0.02, 0.5, 0.08, 0.12, C.stone],
        );
      for (let k = 0; k < 13; k++) drum(B, -1.45, -0.55, 0.36 - k * 0.011, o + k * 0.34, 0.34, k % 4 === 3 ? C.brick2 : C.brick);
      drum(B, -1.45, -0.55, 0.32, o + 4.42, 0.16, C.stone2);
      B.push([-1.18, o + 0.3, -0.75, 0.3, 0.5, 0.4, C.brick2]);
      for (let k = 0; k < 14; k++) {
        const e = (k / 14) * 6.283;
        B.push([1.82, o + 0.85 + Math.sin(e) * 0.66 - 0.09, Math.cos(e) * 0.66 - 0.09, 0.12, 0.19, 0.19, C.iron]);
      }
      for (let k = 0; k < 3; k++) {
        const e = (k / 3) * 3.1416;
        for (let j = -4; j <= 4; j++)
          B.push([1.85, o + 0.85 + Math.sin(e) * j * 0.14 - 0.03, Math.cos(e) * j * 0.14 - 0.03, 0.06, 0.07, 0.07, '#6a7278']);
      }
      for (let k = 0; k < 9; k++)
        B.push([
          -1.72 + (k % 3) * 0.24,
          0.14 + ((k / 6) | 0) * 0.16,
          0.45 + (((k / 3) | 0) % 2) * 0.26,
          0.23,
          0.18,
          0.25,
          k % 2 ? '#26282b' : '#303338',
        ]);
      break;
    }
    case 'dynamo': {
      // small and square, with a ridge vent, and insulators where the lines leave
      courses(1.5, 1.5, 1.5, 0.12, C.brick, C.brick2, B, 0.25);
      B.push([-0.85, 0, -0.85, 1.7, 0.14, 1.7, C.stone2]);
      const t = gable(1.5, 1.5, 1.62, hp, '#5d6468', '#4f565a', B, s, 0.2, 0.16);
      B.push([-0.3, t - 0.08, -0.22, 0.6, 0.26, 0.44, C.iron], [-0.36, t + 0.18, -0.28, 0.72, 0.07, 0.56, '#5d6468']);
      for (const x of [-0.6, -0.2, 0.2, 0.6])
        B.push(
          [x - 0.03, 1.62, 0.78, 0.06, 0.34, 0.06, C.iron],
          [x - 0.07, 1.92, 0.74, 0.14, 0.1, 0.14, C.white],
          [x - 0.05, 2.02, 0.76, 0.1, 0.08, 0.1, '#2f7f7c'],
        );
      B.push(
        [0.42, 0.7, 0.75, 0.24, 0.3, 0.05, '#e3b341'],
        [0.5, 0.76, 0.8, 0.07, 0.18, 0.02, C.dark],
        [0.73, 0.5, -0.4, 0.06, 0.6, 0.7, C.iron],
      );
      break;
    }
    case 'sluice': {
      // two posts, a wheel to wind the leaf up, and the leaf itself
      const h = Math.max(1, (b.top ?? 1.2) - (b.low ?? 0)),
        H = h + 1.15;
      for (const x of [-0.5, 0.36]) for (const z of [-0.12]) B.push([x, -0.3, z, 0.14, H + 0.3, 0.24, C.log]);
      B.push([-0.58, H - 0.12, -0.14, 1.16, 0.14, 0.28, C.log2], [-0.46, -0.05, -0.16, 0.92, 0.12, 0.32, C.stone2]);
      const y = b.shut ? 0 : h * 0.86;
      for (let k = 0; k < 4; k++) B.push([-0.36, y + (k * h) / 4, -0.05, 0.72, h / 4 - 0.02, 0.1, k % 2 ? C.plank : C.plank2]);
      B.push(
        [-0.3, y + 0.08, 0.05, 0.6, 0.06, 0.03, C.iron],
        [-0.3, y + h - 0.2, 0.05, 0.6, 0.06, 0.03, C.iron],
        [-0.03, y + h - 0.05, -0.02, 0.06, Math.max(0.1, H + 0.5 - y - h), 0.05, C.iron],
      );
      for (let k = 0; k < 8; k++) {
        const e = (k / 8) * 6.283;
        B.push([Math.cos(e) * 0.24 - 0.05, H + 0.06, Math.sin(e) * 0.24 - 0.05, 0.1, 0.06, 0.1, '#b8432f']);
      }
      B.push([-0.24, H + 0.07, -0.02, 0.48, 0.04, 0.05, '#b8432f']);
      break;
    }
    case 'dome': {
      // one poured shell, thick at the foot, a deep porch, and round windows
      const n = 9,
        R = 1.42,
        P = ['#c9c5ba', '#c2beb3', '#cecabf'];
      B.push([-1.42, 0, -1.42, 2.84, 0.1, 2.84, C.stone2]);
      for (let k = 0; k < n; k++) {
        const y0 = Math.sin((k / n) * 1.5) * 1.95,
          y1 = Math.sin(((k + 1) / n) * 1.5) * 1.95,
          r = Math.cos(((k + 0.35) / n) * 1.5) * R;
        if (hash2(k, s, 31) > hp * 1.3 + 0.1) continue;
        for (let j = 0; j < 4; j++) {
          const q = r * [0.98, 0.86, 0.66, 0.42][j];
          B.push([
            -q,
            0.1 + y0,
            -Math.sqrt(Math.max(0.01, r * r - q * q)),
            q * 2,
            y1 - y0 + 0.012 - j * 0.002,
            Math.sqrt(Math.max(0.01, r * r - q * q)) * 2,
            P[(k + j) % 3],
          ]);
        }
      }
      B.push(
        [-0.55, 0.1, 0.95, 0.2, 1.05, 0.5, P[1]],
        [0.35, 0.1, 0.95, 0.2, 1.05, 0.5, P[1]],
        [-0.55, 1.12, 0.9, 1.1, 0.2, 0.55, P[2]],
      );
      door(B, 0, 0.12, 1.3, 0.64, 0.96);
      for (const e of [-1, 1])
        B.push(
          [e > 0 ? 1.22 : -1.32, 0.62, -0.2, 0.1, 0.4, 0.4, C.glow, { glow: 1 }],
          [e > 0 ? 1.2 : -1.34, 0.52, -0.28, 0.14, 0.1, 0.56, C.iron],
          [e > 0 ? 1.2 : -1.34, 1.0, -0.28, 0.14, 0.1, 0.56, C.iron],
        );
      B.push([-0.16, 2.0, -0.16, 0.32, 0.2, 0.32, C.iron], [-0.22, 2.2, -0.22, 0.44, 0.07, 0.44, C.iron]);
      break;
    }
    case 'balloon': {
      // a platform and winch, a shed for the gas, and the next balloon filling
      B.push([-1.4, 0, -1.4, 2.8, 0.16, 2.8, C.plank], [-1.44, 0, -1.44, 2.88, 0.1, 2.88, C.log]);
      for (let k = 0; k < 6; k++) B.push([-1.4, 0.16, -1.35 + k * 0.46, 2.8, 0.02, 0.42, k % 2 ? C.plank : C.plank2]);
      for (const [x, z] of [
        [-1.3, -1.3],
        [-0.25, -1.3],
        [-1.3, -0.4],
        [-0.25, -0.4],
      ])
        B.push([x, 0.16, z, 0.1, 1.2, 0.1, C.log]);
      B.push(
        [-1.25, 0.16, -1.25, 1.05, 1.1, 0.9, '#8d6240'],
        [-1.36, 1.3, -1.36, 1.3, 0.1, 0.7, C.red],
        [-1.36, 1.24, -0.76, 1.3, 0.1, 0.56, C.red],
      );
      drum(B, 0.9, -0.9, 0.32, 0.18, 0.9, C.iron);
      drum(B, 0.9, -0.9, 0.2, 1.08, 0.12, '#6a7278');
      B.push(
        [-1.0, 0.18, 0.55, 0.1, 0.7, 0.1, C.log],
        [-0.5, 0.18, 0.55, 0.1, 0.7, 0.1, C.log],
        [-0.92, 0.56, 0.48, 0.46, 0.24, 0.24, C.rope],
        [-0.4, 0.62, 0.52, 0.3, 0.06, 0.06, C.iron],
      );
      if (hp > 0.4)
        for (const q of balloonBoxes(0.62, 0.62)) {
          q[0] += 0.6;
          q[2] += 0.55;
          B.push(q);
        }
      B.push([0.52, 0.18, 0.47, 0.16, 0.48, 0.16, C.log2], [0.58, 0.5, -0.65, 0.05, 0.05, 1.1, C.iron]);
      B.push([1.24, 0.16, 1.2, 0.07, 2.3, 0.07, C.log2], [1.28, 2.1, 1.22, 0.5, 0.24, 0.05, '#e8743b']);
      break;
    }
    case 'tavern': {
      // a broad door between two lit windows, barrels, benches, and a painted sign
      const o = stilts(q, B),
        w = reach(3.3),
        d = 2.1;
      B.push([-w / 2 - 0.08, o - 0.12, -d / 2 - 0.08, w + 0.16, 0.24, d + 0.16, C.stone2]);
      frame(w, d, 1.35, o + 0.06, C.white, '#e2d9c4', B);
      windows(w, d, o + 0.06, B);
      pane(B, -1.24, o + 0.5, d / 2 - 0.02, 0.5, 0.46);
      const [y, W, D] = up(b, B, w, d, o + 1.41, 'log', C.white, '#e2d9c4', '#8a5232'),
        t = gable(W, D, y, hp, '#9a6238', '#83522f', B, s, 0.27, 0.26);
      for (const x of [-1.62, -0.6, 0.52, 1.52]) B.push([x, o + 0.06, d / 2 - 0.01, 0.1, 1.33, 0.07, C.log]);
      B.push([-0.58, o + 1.3, d / 2 + 0.02, 1.16, 0.1, 0.5, C.log2]);
      B.push(
        [0.5, o + 1.5, d / 2 + 0.05, 0.08, 0.08, 0.62, C.log],
        [0.52, o + 1.02, d / 2 + 0.22, 0.05, 0.44, 0.4, '#2f7f7c'],
        [0.5, o + 1.14, d / 2 + 0.32, 0.09, 0.2, 0.18, '#e3b341'],
        [-0.62, o + 1.02, d / 2 + 0.2, 0.14, 0.2, 0.14, C.glow, { glow: 1 }],
      );
      for (const [x, z] of [
        [1.2, 1.32],
        [1.52, 1.3],
      ]) {
        drum(B, x, z, 0.16, 0, 0.4, '#8a5a34');
        drum(B, x, z, 0.168, 0.1, 0.04, C.iron);
        drum(B, x, z, 0.168, 0.28, 0.04, C.iron);
      }
      B.push(
        [-1.55, 0.24, 1.2, 0.85, 0.06, 0.22, C.plank2],
        [-1.5, 0, 1.24, 0.08, 0.24, 0.14, C.log],
        [-0.82, 0, 1.24, 0.08, 0.24, 0.14, C.log],
        [1.0, y - 0.05, -0.5, 0.36, t - y + 0.6, 0.36, C.stone2],
      );
      ropes(q, W, D, t, B);
      break;
    }
    case 'firehall': {
      // wide red doors, a brass bell in a turret, hoses hung to dry
      const o = stilts(q, B),
        w = reach(2.4),
        d = 2.2;
      courses(w, d, 1.5, o, C.brick, C.brick2, B, 0.225, false);
      const t = gable(w, d, o + 1.5, hp, '#5d6468', '#4f565a', B, s, 0.25, 0.22);
      top0 = o + 1.5;
      for (const e of [-1, 1]) {
        B.push([e > 0 ? 0.03 : -0.72, o, d / 2 - 0.01, 0.69, 1.12, 0.08, C.red]);
        for (const y of [0.2, 0.86]) B.push([e > 0 ? 0.08 : -0.68, o + y, d / 2 + 0.07, 0.6, 0.08, 0.03, '#d9614c']);
        B.push([e > 0 ? 0.2 : -0.52, o + 0.5, d / 2 + 0.07, 0.32, 0.24, 0.02, C.glow, { glow: 0.8 }]);
      }
      B.push([-0.84, o + 1.12, d / 2 - 0.02, 1.68, 0.14, 0.14, C.stone]);
      for (const x of [-0.3, 0.2]) for (const z of [-0.26, 0.16]) B.push([x, t - 0.15, z, 0.1, 0.85, 0.1, C.white]);
      B.push(
        [-0.4, t + 0.66, -0.36, 0.8, 0.1, 0.72, C.red],
        [-0.24, t + 0.76, -0.2, 0.48, 0.14, 0.4, C.red],
        [-0.13, t + 0.3, -0.13, 0.26, 0.26, 0.26, '#e3b341'],
        [-0.17, t + 0.26, -0.17, 0.34, 0.07, 0.34, '#e3b341'],
      );
      B.push(
        [1.0, 0, 1.15, 0.34, 0.24, 0.24, '#b8432f'],
        [1.06, 0.24, 1.2, 0.05, 0.3, 0.05, C.iron],
        [-1.22, 0, 1.14, 0.28, 0.32, 0.28, C.log2],
      );
      ropes(q, w, d, t, B);
      break;
    }
    case 'boathouse': {
      // open to the river, a boat drawn up inside on the slip, oars and lifebelts on the wall
      const o = 0.1,
        H = 1.3;
      for (const x of [-1.15, 1.03]) for (const z of [-1.2, -0.05, 1.05]) B.push([x, -0.8, z, 0.14, H + 0.9, 0.14, C.log]);
      for (const e of [-1, 1])
        for (let k = 0; k < 4; k++)
          B.push([e > 0 ? 1.06 : -1.12, o + 0.1 + k * 0.3, -1.15, 0.07, 0.28, 2.3, k % 2 ? '#7f97a8' : '#7489a0']);
      for (let k = 0; k < 4; k++) B.push([-1.1, o + 0.1 + k * 0.3, -1.18, 2.2, 0.28, 0.07, k % 2 ? '#7489a0' : '#7f97a8']);
      B.push([-1.15, 0, -1.2, 2.3, 0.1, 2.4, C.plank2]);
      gable(2.3, 2.4, o + H, hp, C.red, '#a13a28', B, s, 0.2, 0.2);
      for (const x of [-0.34, 0.24]) B.push([x, 0.08, -0.9, 0.1, 0.06, 2.35, C.log]);
      B.push(
        [-0.36, 0.16, -0.75, 0.72, 0.1, 1.5, C.log],
        [-0.44, 0.22, -0.75, 0.1, 0.24, 1.5, C.plank],
        [0.34, 0.22, -0.75, 0.1, 0.24, 1.5, C.plank],
        [-0.26, 0.24, 0.72, 0.52, 0.24, 0.22, C.plank],
      );
      for (const x of [0.62, 0.74]) B.push([x, 0.1, 0.9, 0.05, 1.5, 0.05, C.rope]);
      for (const e of [-1, 1])
        B.push([e * 0.86 - 0.17, 0.78, 1.2, 0.34, 0.34, 0.07, C.white], [e * 0.86 - 0.08, 0.87, 1.22, 0.16, 0.16, 0.08, C.red]);
      break;
    }
    case 'mine': {
      B.push(
        [-1.4, 0, -1.4, 2.8, 0.7, 1.5, C.stone2],
        [-1.2, 0.7, -1.35, 2.3, 0.55, 1.25, C.stone],
        [-0.8, 1.25, -1.25, 1.5, 0.4, 0.9, C.stone2],
        [-0.55, 0, 0.02, 1.1, 1.05, 0.14, '#15110e'],
      );
      for (const x of [-0.72, 0.54]) B.push([x, 0, 0.05, 0.18, 1.25, 0.24, C.log]);
      B.push([-0.86, 1.2, 0.02, 1.72, 0.2, 0.3, C.log2]);
      for (const x of [-0.26, 0.2]) B.push([x, 0.03, 0.1, 0.06, 0.05, 1.35, C.iron]);
      for (let k = 0; k < 4; k++) B.push([-0.36, 0.01, 0.25 + k * 0.32, 0.72, 0.04, 0.1, C.log2]);
      B.push(
        [-0.28, 0.12, 0.7, 0.56, 0.36, 0.55, C.plank],
        [-0.22, 0.46, 0.75, 0.44, 0.14, 0.44, '#8a5b46'],
        [0.75, 0, 0.7, 0.5, 0.3, 0.5, '#7a4f3d'],
        [0.9, 0.28, 0.82, 0.26, 0.2, 0.28, '#96624c'],
        [-0.98, 0.9, 0.3, 0.14, 0.2, 0.14, C.glow, { glow: 1 }],
      );
      for (const x of [-0.5, 0.36]) B.push([x, 1.5, -0.95, 0.14, 1.5, 0.14, C.log]);
      B.push([-0.6, 2.95, -0.98, 1.2, 0.14, 0.2, C.log2], [-0.05, 1.7, -0.9, 0.05, 1.25, 0.05, C.rope]);
      if ((b.water || 0) > 0.6) B.push([-0.54, 0.02, 0.1, 1.08, 0.12, 0.4, '#2c5f70']);
      for (let k = 0; k < Math.min(3, b.lv || 0); k++) B.push([-1.35 + k * 0.1, 0, 0.35 + k * 0.32, 0.42, 0.34, 0.3, '#7a4f3d']);
      break;
    }
    case 'furnace': {
      B.push([-1.35, 0, -1.3, 2.7, 0.1, 2.6, C.stone2]);
      for (let k = 0; k < 9; k++) {
        const w = 1.7 - k * 0.09;
        if (hash2(k, s, 12) < 0.4 + shabby * 0.7)
          drum(B, -0.2, -0.25, w / 2, 0.1 + k * 0.3, 0.3, k % 3 === 2 ? C.stone2 : k % 2 ? C.brick : C.brick2);
      }
      B.push(
        [-0.62, 2.8, -0.67, 0.84, 0.14, 0.84, C.iron],
        [-0.42, 2.9, -0.47, 0.44, 0.06, 0.44, C.ember, { glow: 1 }],
        [-0.55, 0.1, 0.5, 0.7, 0.7, 0.12, C.dark],
        [-0.42, 0.12, 0.56, 0.44, 0.46, 0.08, C.ember, { glow: 1 }],
        [-0.34, 0.11, 0.62, 0.28, 0.05, 0.6, C.ember, { glow: 0.8 }],
      );
      B.push(
        [0.78, 0.1, -0.6, 0.5, 0.5, 0.75, C.log2],
        [0.86, 0.6, -0.5, 0.34, 0.2, 0.55, C.hide2],
        [0.6, 0.3, -0.35, 0.24, 0.14, 0.14, C.iron],
      );
      for (let k = 0; k < 3 + Math.min(4, b.lv || 0); k++)
        B.push([0.7 + (k % 2) * 0.28, 0.1 + ((k / 2) | 0) * 0.12, 0.65, 0.24, 0.11, 0.5, k % 2 ? C.iron : '#5b636a']);
      B.push([-1.3, 0.1, 0.55, 0.5, 0.3, 0.5, '#7a4f3d']);
      break;
    }
    case 'smithy': {
      const o = stilts(q, B),
        w = reach(2.3),
        k = (w - 2.3) / 2,
        d = 1.4;
      {
        const S = [];
        courses(1.3, d, 1.25, o, C.brick, C.stone2, S, 0.25, false);
        for (const r of S) {
          r[0] -= 0.5 + k;
          B.push(r);
        }
      }
      for (const z of [-0.65, 0.52]) B.push([1.0 + k, o, z, 0.14, 1.25, 0.14, C.log]);
      const [y, W, D] = up(b, B, w, d, o + 1.25, 'brick', C.brick, C.brick2, '#4f565a'),
        t = gable(W, D, y, hp, '#5d6468', '#4f565a', B, s, 0.24, 0.2);
      B.push(
        [-0.62 - k, o + 0.4, d / 2 - 0.1, 0.5, 0.42, 0.14, C.ember, { glow: 1 }],
        [-0.95 - k, y - 0.05, -0.45, 0.42, t - y + 0.75, 0.42, C.brick2],
      );
      B.push(
        [0.78, o, 0.05, 0.3, 0.34, 0.28, C.log],
        [0.68, o + 0.34, 0.08, 0.5, 0.18, 0.22, C.iron],
        [-1.3 - k, 0, 0.75, 0.14, 0.8, 0.1, C.log2],
        [-1.32 - k, 0.5, 0.82, 0.18, 0.18, 0.05, C.iron],
      );
      ropes(q, W, D, t, B);
      break;
    }
    case 'guard': {
      const o = stilts(q, B),
        w = reach(3.4);
      B.push([-w / 2 - 0.1, o - 0.12, -1.2, w + 0.2, 0.24, 2.4, C.stone2]);
      frame(w, 2.1, 1.35, o + 0.06, C.log, '#6b4a30', B);
      windows(w, 2.1, o, B);
      const [y, W, D] = up(b, B, w, 2.1, o + 1.42, 'log', C.log, '#6b4a30', '#74402f'),
        t = gable(W, D, y, hp, '#8a4a3a', '#74402f', B, s, 0.27);
      for (const x of [-1.1, 0.75])
        B.push([x, o + 0.62, 1.06, 0.4, 0.44, 0.08, C.red], [x + 0.14, o + 0.76, 1.1, 0.12, 0.16, 0.08, C.iron]);
      B.push(
        [1.5, 0, 1.1, 0.07, 1.5, 0.07, C.log2],
        [1.68, 0, 1.1, 0.07, 1.5, 0.07, C.log2],
        [1.4, 0.7, 1.08, 0.5, 0.08, 0.1, C.log],
        [1.48, 1.5, 1.08, 0.1, 0.22, 0.1, C.iron],
        [1.66, 1.5, 1.08, 0.1, 0.22, 0.1, C.iron],
        [-1.6, 0, 1.15, 0.12, 1.1, 0.12, C.log],
        [-1.78, 0.62, 1.18, 0.5, 0.1, 0.1, C.log],
        [-1.68, 1.05, 1.08, 0.28, 0.28, 0.26, C.thatch],
        [0, t, -0.03, 0.07, 0.9, 0.07, C.dark],
        [0.07, t + 0.5, -0.02, 0.6, 0.34, 0.05, C.red],
      );
      ropes(q, W, D, t, B);
      break;
    }
    case 'tower': {
      const n = Math.min(b.lv || 0, 8),
        h = 2.5 + n * 1.0;
      B.push([-0.85, 0, -0.85, 1.7, 0.7, 1.7, C.stone2], [-0.75, 0.7, -0.75, 1.5, 0.7, 1.5, C.stone]);
      for (let y = 1.4, k = 0; y < h - 0.01; y += 0.275, k++)
        B.push([-0.66, y, -0.66, 1.32, 0.275, 1.32, k % 2 ? C.log : C.log2]);
      B.push(
        [-0.3, 0, 0.8, 0.6, 1.0, 0.1, C.dark],
        [-0.08, h - 0.75, 0.62, 0.16, 0.42, 0.08, C.dark],
        [0.62, h - 0.75, -0.08, 0.08, 0.42, 0.16, C.dark],
        [-0.98, h, -0.98, 1.96, 0.16, 1.96, C.plank, { bottom: 1 }],
      );
      for (let k = 0; k < 4; k++)
        for (const e of [-0.98, 0.82])
          if (hash2(k + (e > 0 ? 9 : 0), s, 14) < shabby * 1.1)
            B.push(
              [-0.98 + k * 0.56, h + 0.16, e, 0.32, 0.5, 0.16, C.log2],
              [e, h + 0.16, -0.98 + k * 0.56, 0.16, 0.5, 0.32, C.log2],
            );
      for (const x of [-0.9, 0.78]) for (const z of [-0.9, 0.78]) B.push([x, h, z, 0.12, 1.5, 0.12, C.log]);
      for (let k = 0; k < 4; k++)
        if (hash2(k, s, 6) < hp * 1.2)
          B.push([
            -1.1 + k * 0.28,
            h + 1.5 + k * 0.2,
            -1.1 + k * 0.28,
            2.2 - k * 0.56,
            0.22,
            2.2 - k * 0.56,
            k % 2 ? '#74402f' : '#8a4a3a',
          ]);
      ropes(q, 1.4, 1.4, h, B);
      break;
    }
    case 'wall': {
      for (let k = 0; k < 14; k++) {
        const v = hash2(k, s, 3),
          h = (1.35 + v * 0.3) * (hash2(k, s, 5) < 0.2 + shabby ? 1 : 0.35) * (0.6 + 0.4 * hp);
        B.push(
          [-w0 / 2 + (k * w0) / 14, -0.3, -0.14, w0 / 14 - 0.02, h + 0.3, 0.27, v > 0.5 ? C.log : C.log2],
          [-w0 / 2 + (k * w0) / 14 + 0.07, h, -0.07, 0.13, 0.18, 0.13, C.plank2],
        );
      }
      for (const y of [0.4, 0.95]) B.push([-w0 / 2, y, -0.22, w0, 0.1, 0.1, C.plank]);
      break;
    }
    case 'rampart': {
      for (let k = 0; k < 6; k++) {
        const e = k % 2 ? 0.28 : 0;
        for (let j = 0; j < 7; j++)
          if (hash2(j + k * 9, s, 7) < 0.3 + shabby)
            B.push([
              -w0 / 2 + Math.max(0, j * 0.58 - e),
              -0.2 + k * 0.29,
              -0.34 + k * 0.02,
              Math.min(0.58, w0 - j * 0.58 + e),
              0.29,
              0.68 - k * 0.04,
              hash2(j, k, s) > 0.5 ? C.stone : C.stone2,
            ]);
      }
      for (let j = 0; j < 4; j++)
        if (hash2(j, s, 11) < shabby * 1.05) B.push([-w0 / 2 + 0.2 + j * 1.0, 1.52, -0.24, 0.55, 0.32, 0.48, C.stone]);
      break;
    }
    case 'ballista': {
      B.push(
        [-0.9, 0, -0.9, 1.8, 0.24, 1.8, C.stone2],
        [-0.12, 0.24, -0.12, 0.24, 0.7, 0.24, C.log],
        [-0.5, 0.24, -0.1, 1.0, 0.14, 0.2, C.log],
        [-0.1, 0.24, -0.5, 0.2, 0.14, 1.0, C.log],
        [-0.12, 0.94, -0.85, 0.24, 0.16, 1.75, C.log2],
        [-0.04, 1.1, -0.4, 0.08, 0.07, 1.35, C.plank2],
        [-0.08, 1.08, 0.92, 0.16, 0.12, 0.16, C.iron],
      );
      for (const e of [-1, 1])
        for (let k = 0; k < 4; k++)
          B.push(
            [e > 0 ? 0.12 + k * 0.24 : -0.36 - k * 0.24, 0.98, 0.62 - k * 0.12, 0.24, 0.1, 0.12, k === 3 ? C.iron : C.log],
            [e > 0 ? k * 0.24 : -0.24 - k * 0.24, 1.08, -0.42 + k * 0.17, 0.24, 0.03, 0.03, C.rope],
          );
      B.push([0.5, 0.24, -0.8, 0.3, 0.3, 0.3, C.log2], [-0.12, 0.96, -0.98, 0.24, 0.24, 0.12, C.iron]);
      break;
    }
    case 'armoury': {
      const o = stilts(q, B),
        w = reach(2.4),
        d = 2.2;
      courses(w, d, 1.35, o, C.brick, C.brick2, B, 0.225);
      const [y, W, D] = up(b, B, w, d, o + 1.35, 'brick', C.brick, C.brick2, '#4f565a'),
        t = gable(W, D, y, hp, '#5d6468', '#4f565a', B, s, 0.25, 0.22);
      windows(w, d, o, B);
      for (let k = 0; k < 3; k++) {
        const z = -0.7 + k * 0.52;
        B.push(
          [w / 2, o + 0.4, z, 0.07, 0.42, 0.38, [C.red, C.teal, C.thatch][k]],
          [w / 2 + 0.05, o + 0.54, z + 0.12, 0.05, 0.14, 0.14, C.iron],
        );
      }
      B.push(
        [-1.4, 0, 0.3, 0.34, 0.4, 0.6, C.plank],
        [-1.36, 0.4, 0.4, 0.26, 0.16, 0.16, C.iron],
        [-1.36, 0.4, 0.62, 0.26, 0.16, 0.16, C.iron],
        [-0.85, y - 0.05, -0.5, 0.36, t - y + 0.65, 0.36, C.brick2],
      );
      ropes(q, W, D, t, B);
      break;
    }
    case 'rod': {
      B.push(
        [-0.4, 0, -0.4, 0.8, 0.28, 0.8, C.stone],
        [-0.1, 0.28, -0.1, 0.2, 3.1, 0.2, C.log],
        [-0.04, 3.3, -0.04, 0.08, 1.35, 0.08, C.iron],
        [-0.12, 4.5, -0.12, 0.24, 0.1, 0.24, '#c98f3a'],
        [0.1, 0.2, -0.03, 0.05, 3.2, 0.05, '#c98f3a'],
      );
      for (const y of [1.1, 2.2]) B.push([-0.15, y, -0.15, 0.3, 0.08, 0.3, C.iron]);
      break;
    }
    case 'glass': {
      B.push([-1.85, 0, -1.3, 3.7, 0.42, 2.6, C.brick2], [-1.72, 0.42, -1.18, 3.44, 0.06, 2.36, C.soil]);
      for (let k = 0; k < 14; k++)
        B.push([
          -1.6 + (k % 7) * 0.47,
          0.46,
          k < 7 ? -0.9 : 0.35,
          0.34,
          0.24 + hash2(k, s) * 0.3,
          0.5,
          [C.green, '#7aa748', '#c5533c'][k % 3 === 0 ? 2 : k % 2],
        ]);
      for (let k = 0; k < 8; k++)
        for (const e of [-1, 1]) {
          const x = -1.8 + k * 0.5;
          B.push([x, 0.42, e > 0 ? 1.18 : -1.24, 0.07, 1.0, 0.07, C.iron]);
          if (k < 7) {
            if (hash2(k + (e > 0 ? 9 : 0), s, 8) < shabby * 1.1)
              B.push([x + 0.07, 1.25, e > 0 ? 1.2 : -1.24, 0.43, 0.16, 0.03, C.pane, { glow: 0.12 }]);
            for (let r = 0; r < 4; r++)
              if (hash2(k * 4 + r + (e > 0 ? 40 : 0), s, 9) < hp * 1.12 && r % 2 === k % 2)
                B.push([
                  x + 0.07,
                  1.4 + r * 0.2,
                  e > 0 ? 1.2 - r * 0.3 - 0.3 : -1.2 + r * 0.3,
                  0.43,
                  0.04,
                  0.3,
                  C.pane,
                  { glow: 0.12 },
                ]);
            for (let r = 0; r < 4; r++)
              B.push([x, 1.4 + r * 0.2, e > 0 ? 1.2 - r * 0.3 - 0.3 : -1.2 + r * 0.3, 0.07, 0.06, 0.3, C.iron]);
          }
        }
      B.push([-1.85, 2.14, -0.06, 3.6, 0.08, 0.12, C.iron], [1.7, 0.42, -0.3, 0.06, 1.1, 0.6, C.plank]);
      break;
    }
    case 'store': {
      const o = stilts(q, B),
        w = reach(2.4),
        d = 2.2;
      B.push([-w / 2 - 0.05, o - 0.1, -d / 2 - 0.05, w + 0.1, 0.3, d + 0.1, C.stone2]);
      frame(w, d, 1.5, o + 0.1, C.plank, C.plank2, B);
      const [y, W, D] = up(b, B, w, d, o + 1.6, 'log', C.plank, C.plank2, '#6d5a3f'),
        t = gable(W, D, y, hp, '#7f6a4a', '#6d5a3f', B, s, 0.22);
      for (const [x, z, c] of [
        [-1.35, 1.0, C.hide],
        [-1.0, 1.25, C.hide2],
        [1.05, 1.1, C.log2],
      ])
        B.push([x, 0, z, 0.36, 0.42, 0.36, c]);
      ropes(q, W, D, t, B);
      break;
    }
    case 'field': {
      const g = P < 1 ? P : 1;
      for (let k = 0; k < 8; k++)
        if (k / 8 <= g) B.push([-1.92, 0, -1.9 + k * 0.48, 3.84, k % 2 ? 0.05 : 0.13, 0.44, k % 2 ? C.soil : C.soil2]);
      for (const x of [-2, 1.9]) for (let k = 0; k < 5; k++) B.push([x, 0, -2 + k * 0.97, 0.1, 0.42, 0.1, C.log2]);
      if (b.mats)
        for (let k = 0; k < 4; k++) {
          B.push([-1.95, 0.95, -1.9 + k * 0.97, 3.9, 0.05, 0.62, k % 2 ? C.hide : '#c7b98f', { bottom: 1 }]);
          for (const x of [-1.95, 1.85]) B.push([x, 0, -1.62 + k * 0.97, 0.1, 0.95, 0.1, C.log]);
        }
      break;
    }
    case 'fold': {
      // rails round a paddock, an open-fronted shed with a hayloft, and a trough
      for (const z of [-2, 1.9]) for (let k = 0; k <= 5; k++) B.push([-2.5 + k * 0.98, 0, z, 0.11, 0.72, 0.11, C.log2]);
      for (const x of [-2.5, 2.4]) for (let k = 1; k < 4; k++) B.push([x, 0, -2 + k * 0.98, 0.11, 0.72, 0.11, C.log2]);
      if (P > 0.3)
        for (const y of [0.28, 0.54]) {
          B.push(
            [-2.45, y, -1.97, 4.9, 0.08, 0.06, C.log],
            [-2.47, y, -1.95, 0.06, 0.08, 3.9, C.log],
            [2.42, y, -1.95, 0.06, 0.08, 3.9, C.log],
            [-2.45, y, 1.93, 3.5, 0.08, 0.06, C.log2],
          );
        }
      if (P > 0.6) {
        for (const x of [-2.2, -1.1, 0]) for (const z of [-1.8, -0.62]) B.push([x, 0, z, 0.13, z < -1 ? 1.35 : 1.6, 0.13, C.log]);
        B.push(
          [-2.15, 0.1, -1.84, 2.2, 1.15, 0.07, C.plank],
          [-2.2, 0.1, -1.7, 0.07, 1.15, 1.1, C.plank2],
          [-2.1, 0.02, -1.7, 2.1, 0.08, 1.1, '#c9a95c'],
        );
        for (let k = 0; k < 5; k++) B.push([-2.38, 1.36 + k * 0.075, -2 + k * 0.33, 2.7, 0.1, 0.4, k % 2 ? C.thatch : C.thatch2]);
      }
      if (P >= 1) {
        B.push([0.9, 0, -1.7, 1.3, 0.3, 0.42, C.plank2], [1, 0.26, -1.62, 1.1, 0.06, 0.26, '#5f9fb0']);
        for (let k = 0; k < 3; k++) B.push([-1.95 + k * 0.6, 0.1, -1.62, 0.5, 0.34, 0.42, k % 2 ? '#d8b95e' : '#c9a74e']);
        B.push([1.05, 0.28, 1.93, 0.05, 0.5, 0.05, C.plank], [1.9, 0, 1.2, 0.5, 0.42, 0.5, '#6b4f33']);
      }
      break;
    }
    case 'lumber': {
      // an open shed over stacked logs, a sawhorse with a log on it, an axe in the block
      const o = stilts(q, B),
        w = reach(1.75),
        k0 = (w - 1.75) / 2,
        n = b.lv || 0,
        S = [],
        [y, W, D] = up(b, S, w, 1.45, o + 1.34, 'log', C.plank, C.plank2, null);
      if (!n) S.length = 0;
      for (const x of [-0.88 - k0, 0.74 + k0])
        for (const z of [-0.93, 0.35]) B.push([x, o, z, 0.14, !n && z < 0 ? 1.62 : 1.34, 0.14, C.log]);
      B.push([-0.88 - k0, o + 0.1, -0.98, w, 1.1, 0.07, C.plank2]);
      for (let k = 0; k < 4; k++)
        B.push([-0.92 - k0, o + 0.12 + k * 0.27, -0.9, 0.06, 0.2, 0.9 - k * 0.12, k % 2 ? C.plank : C.plank2]);
      if (n) {
        for (const r of S) {
          r[2] -= 0.24;
          B.push(r);
        }
        const R = [];
        gable(W, D, y, hp, C.thatch, C.thatch2, R, s, 0.24, 0.2);
        for (const r of R) {
          r[2] -= 0.24;
          B.push(r);
        }
      } else {
        B.push([-0.9 - k0, o + 1.3, 0.35, w + 0.05, 0.1, 0.12, C.log2]);
        for (let k = 0; k < 6; k++)
          for (let j = 0; j < 4; j++)
            if (hash2(k * 5 + j, s, 2) < hp * 1.15)
              B.push([
                -w / 2 - 0.125 + (j * (w + 0.25)) / 4,
                o + 1.62 - k * 0.075,
                -1.14 + k * 0.3 - hash2(j, k, s) * 0.04,
                (w + 0.25) / 4,
                0.12,
                0.35,
                hash2(j + k * 7, s, 6) > 0.5 ? C.thatch : C.thatch2,
                { bottom: 1 },
              ]);
      }
      for (let r = 0, i = 0; r < 3; r++)
        for (let k = 0; k < 4 - r; k++, i++) {
          const x = -0.74 + r * 0.115 + k * 0.23;
          B.push(
            [x, o + r * 0.2, -0.82, 0.22, 0.2, 1.05, i % 2 ? C.log : C.log2],
            [x + 0.03, o + 0.03 + r * 0.2, 0.225, 0.16, 0.14, 0.02, '#d2ab74'],
          );
        }
      for (const z of [0.62, 0.95])
        for (const e of [-1, 1])
          for (let k = 0; k < 3; k++) B.push([-0.42 + e * (0.18 - k * 0.09) - 0.035, k * 0.16, z, 0.07, 0.17, 0.07, C.log2]);
      B.push([-0.51, 0.42, 0.45, 0.2, 0.2, 0.75, C.log], [-0.48, 0.45, 1.19, 0.14, 0.14, 0.02, '#d2ab74']);
      B.push(
        [0.42, 0, 0.62, 0.36, 0.32, 0.36, C.log],
        [0.45, 0.31, 0.65, 0.3, 0.02, 0.3, '#d2ab74'],
        [0.6, 0.34, 0.76, 0.05, 0.42, 0.05, C.plank2],
        [0.54, 0.34, 0.75, 0.22, 0.14, 0.07, C.iron],
      );
      for (let k = 0; k < 5; k++)
        B.push([0.1 + hash2(k, s, 27) * 0.8, 0, 0.5 + hash2(k, s, 28) * 0.5, 0.1, 0.03, 0.06, '#d2ab74']);
      ropes(q, 1.7, 1.4, y + 0.1, B);
      break;
    }
    case 'fisher': {
      const o = stilts(q, B),
        w = reach(1.6);
      frame(w, 1.4, 1.1, o, C.plank, C.log2, B);
      const [y, W, D] = up(b, B, w, 1.4, o + 1.1, 'log', C.plank, C.log2),
        t = gable(W, D, y, hp, C.thatch, C.thatch2, B, s, 0.24, 0.2);
      B.push(
        [-0.95, 0, 0.85, 0.08, 1.1, 0.08, C.log],
        [0.8, 0, 0.85, 0.08, 1.1, 0.08, C.log],
        [-0.95, 1.02, 0.85, 1.83, 0.06, 0.06, C.rope],
      );
      for (let k = 0; k < 5; k++) B.push([-0.75 + k * 0.33, 0.7, 0.85, 0.1, 0.32, 0.05, '#8fb3bd']);
      ropes(q, W, D, t, B);
      break;
    }
    case 'quarry': {
      // steps cut back into the rock, squared blocks waiting, and a crane to lift them
      B.push([-1.42, 0, -1.42, 2.84, 0.07, 2.84, '#7d7a72']);
      const lv = Math.min(4, b.lv || 0),
        tone = v => (v > 0.66 ? '#96989a' : v > 0.33 ? C.stone : C.stone2);
      for (let r = 0; r < 3; r++)
        for (let k = 0; k < 6; k++) {
          const v = hash2(k + r * 9, s, 21),
            h = [1.25, 0.82, 0.4][r] + v * 0.22 - (k === 5 ? 0.2 : 0);
          B.push([-1.42 + k * 0.45, 0, -1.42 + r * 0.42, 0.46, h, 0.43, tone(v)]);
          if (v > 0.6 && !r) B.push([-1.36 + k * 0.45, h, -1.38, 0.3, 0.12, 0.26, '#7c9a50']);
        }
      for (let k = 0; k < 3; k++) {
        const v = hash2(k, s, 22);
        B.push([-1.42, 0, -0.16 + k * 0.42, 0.42 - k * 0.06, 0.62 - k * 0.18 + v * 0.1, 0.43, tone(v)]);
      }
      for (let k = 0; k < 5 + lv * 2; k++)
        B.push([
          0.62 + (k % 2) * 0.38,
          0.07 + ((k / 4) | 0) * 0.24,
          0.5 + (((k / 2) | 0) % 2) * 0.4,
          0.35,
          0.23,
          0.36,
          tone(hash2(k, s, 23)),
        ]);
      for (let k = 0; k < 6; k++) {
        const a = hash2(k, s, 24),
          c = hash2(k, s, 25);
        B.push([-0.9 + a * 1.3, 0.07, 0.25 + c * 0.95, 0.1 + a * 0.08, 0.08, 0.12, tone(c)]);
      }
      B.push(
        [-0.42, 0.07, 0.18, 0.16, 2.0, 0.16, C.log],
        [-0.6, 0.07, 0.08, 0.52, 0.12, 0.36, C.log2],
        [-0.46, 1.92, -0.7, 0.24, 0.14, 1.9, C.log2],
        [-0.4, 1.35, 0.32, 0.12, 0.6, 0.1, C.log],
        [-0.36, 0.95, 0.98, 0.04, 1.0, 0.04, C.rope],
        [-0.52, 0.62, 0.82, 0.36, 0.34, 0.36, C.stone],
        [-0.54, 0.76, 0.8, 0.4, 0.05, 0.4, C.rope],
        [-0.48, 1.6, -0.74, 0.28, 0.32, 0.26, C.stone2],
      );
      for (const x of [0.2, 0.44]) B.push([x, 0.05, -0.14, 0.05, 1.05, 0.05, C.log]);
      for (let k = 0; k < 4; k++) B.push([0.2, 0.2 + k * 0.23, -0.14, 0.29, 0.04, 0.05, C.log2]);
      break;
    }
    case 'weaver': {
      const o = stilts(q, B),
        w = reach(2.4);
      frame(w, 1.4, 1.2, o, C.plank2, C.plank, B);
      const [y, W, D] = up(b, B, w, 1.4, o + 1.2, 'log', C.plank2, C.plank, '#a08650'),
        t = gable(W, D, y, hp, '#b59a60', '#a08650', B, s, 0.25, 0.22);
      for (let k = 0; k < 3; k++) B.push([-1.05 + k * 0.75, 0.3 + o, 0.82, 0.5, 0.8, 0.05, [C.red, C.teal, C.white][k]]);
      ropes(q, W, D, t, B);
      break;
    }
    case 'sky': {
      const h = 3.1;
      for (const x of [-0.75, 0.6]) for (const z of [-0.75, 0.6]) B.push([x, 0, z, 0.16, h, 0.16, C.log]);
      for (const y of [0.9, 2.0])
        B.push(
          [-0.75, y, 0.62, 1.5, 0.1, 0.1, C.log2],
          [-0.75, y, -0.72, 1.5, 0.1, 0.1, C.log2],
          [-0.73, y, -0.7, 0.1, 0.1, 1.4, C.log2],
          [0.64, y, -0.7, 0.1, 0.1, 1.4, C.log2],
        );
      B.push([-0.95, h, -0.95, 1.9, 0.14, 1.9, C.plank, { bottom: 1 }]);
      for (const z of [-0.95, 0.85]) B.push([-0.95, h + 0.45, z, 1.9, 0.08, 0.08, C.log2]);
      for (const x of [-0.95, 0.87]) B.push([x, h + 0.45, -0.95, 0.08, 0.08, 1.9, C.log2]);
      for (const x of [-0.95, 0.83]) for (const z of [-0.95, 0.83]) B.push([x, h, z, 0.12, 1.5, 0.12, C.log]);
      for (let k = 0; k < 4; k++)
        if (hash2(k, s, 6) < hp * 1.2)
          B.push([
            -1.05 + k * 0.26,
            h + 1.5 + k * 0.17,
            -1.05 + k * 0.26,
            2.1 - k * 0.52,
            0.2,
            2.1 - k * 0.52,
            k % 2 ? C.thatch2 : C.thatch,
          ]);
      B.push([-0.03, h + 2.15, -0.03, 0.06, 0.8, 0.06, C.dark], [-0.03, h + 2.75, -0.03, 0.5, 0.18, 0.05, C.red]);
      for (let k = 0; k < 9; k++) B.push([0.8, 0.2 + k * 0.33, -0.25, 0.06, 0.07, 0.5, C.rope]);
      ropes(q, 1.5, 1.5, h, B);
      break;
    }
    case 'market': {
      // a paved square, three stalls along the back and two at the front, with room to walk between
      for (let k = 0; k < 24; k++) {
        const x = -2.75 + (k % 6) * 0.93,
          z = -2.2 + ((k / 6) | 0) * 1.15;
        if (hash2(k, s, 21) > 0.12) B.push([x + hash2(k, s, 22) * 0.08, 0, z, 0.84, 0.05, 1.04, k % 3 ? '#a39d8e' : '#938d80']);
      }
      const cloths = [C.red, C.teal, C.thatch, '#3f6a94', '#8a5a8c'],
        wares = [
          ['#c98f3a', C.green, '#b8432f'],
          [C.hide, '#3f6a94', C.red],
          [C.log2, C.plank, C.log],
          [C.clay, C.brick, C.clay2],
          [C.green, C.thatch, '#8a5a8c'],
        ];
      STALLS.forEach(([x, z, f], n) => {
        // `f` points at the buyers
        const at = (u, y, v, w, h, d, c, o) => B.push([x + u, y, f > 0 ? z + v : z - v - d, w, h, d, c, o]),
          col = cloths[n];
        for (const u of [-0.82, 0.74]) {
          at(u, 0, -0.98, 0.09, 1.72, 0.09, C.log);
          at(u, 0, 0.3, 0.09, 1.44, 0.09, C.log);
        }
        for (let k = 0; k < 6; k++)
          if (hash2(k + n * 7, s, 2) < hp * 1.15) {
            const c = k % 2 ? col : C.white,
              u = -0.9 + k * 0.3;
            at(u, 1.72, -1.1, 0.3, 0.07, 0.56, c, { bottom: 1 });
            at(u, 1.6, -0.56, 0.3, 0.08, 0.52, c, { bottom: 1 });
            at(u, 1.46, -0.06, 0.3, 0.08, 0.5, c, { bottom: 1 });
            at(u, 1.3, 0.42, 0.3, 0.2, 0.04, c);
          }
        at(-0.72, 0.5, -0.22, 1.44, 0.07, 0.46, C.plank2);
        at(-0.72, 0, 0.17, 1.44, 0.5, 0.05, C.plank);
        for (const u of [-0.7, 0.62]) at(u, 0, -0.18, 0.08, 0.5, 0.08, C.log2);
        for (let k = 0; k < 3; k++) {
          const c = wares[n][k],
            u = -0.62 + k * 0.44;
          at(u, 0.57, -0.14, 0.36, 0.1, 0.3, C.log2);
          for (let q = 0; q < 4; q++)
            at(u + 0.03 + (q % 2) * 0.16, 0.65, -0.11 + (q >> 1) * 0.13, 0.13, 0.09 + hash2(q + k * 5, n, s) * 0.08, 0.11, c);
        }
      });
      B.push(
        [-0.42, 0, 1.75, 0.42, 0.42, 0.42, C.log2],
        [0.08, 0, 1.9, 0.36, 0.34, 0.36, C.hide2],
        [2.62, 0, -0.35, 0.3, 0.44, 0.3, C.clay],
        [2.66, 0, 0.1, 0.24, 0.34, 0.24, C.clay2],
        [-2.9, 0, -0.3, 0.3, 0.3, 0.6, C.plank],
      );
      break;
    }
    case 'mint': {
      // a small, stout house with barred windows, and a sign like a great coin over the door
      const o = stilts(q, B),
        w = reach(2.4),
        d = 2.2;
      courses(w, d, 1.35, o, C.stone, C.stone2, B, 0.225);
      const [y, W, D] = up(b, B, w, d, o + 1.35, 'brick', C.brick, C.brick2, C.tile),
        t = gable(W, D, y, hp, C.tile, C.tile2, B, s, 0.25, 0.22);
      for (const x of [-0.98, 0.6]) {
        pane(B, x, o + 0.55, d / 2 - 0.02, 0.38, 0.36, 0, false);
        for (let k = 0; k < 3; k++) B.push([x + 0.05 + k * 0.12, o + 0.53, d / 2 + 0.06, 0.035, 0.4, 0.03, C.iron]);
      }
      for (const [k, r] of [
        [0, 0.2],
        [1, 0.15],
      ])
        B.push(
          [-r, o + 1.38 - r * 0.45, d / 2 + 0.06 + k * 0.03, r * 2, r * 0.9, 0.05, '#e3b341'],
          [-r * 0.45, o + 1.38 - r, d / 2 + 0.06 + k * 0.03, r * 0.9, r * 2, 0.05, '#e3b341'],
          [-r * 0.78, o + 1.38 - r * 0.78, d / 2 + 0.061 + k * 0.03, r * 1.56, r * 1.56, 0.05, k ? '#f3cf6a' : '#e3b341'],
        );
      B.push(
        [-0.95, y - 0.05, -0.5, 0.4, t - y + 0.7, 0.4, C.brick2],
        [1.02, 0, 1.12, 0.32, 0.3, 0.26, C.log2],
        [1.05, 0.3, 1.15, 0.26, 0.06, 0.2, C.iron],
      );
      ropes(q, W, D, t, B);
      break;
    }
    case 'well': {
      // a ring of stones, a windlass with its crank, a bucket, and a small shingled roof
      for (let r = 0; r < 2; r++)
        for (let k = 0; k < 10; k++) {
          const a = ((k + r * 0.5) / 10) * 6.283;
          B.push([
            Math.cos(a) * 0.4 - 0.13,
            r * 0.25,
            Math.sin(a) * 0.4 - 0.13,
            0.26,
            0.255,
            0.26,
            (k + r) % 3 ? C.stone : C.stone2,
          ]);
        }
      B.push(
        [-0.3, 0.05, -0.3, 0.6, 0.1, 0.6, '#2c5f70'],
        [-0.5, 0, -0.06, 0.1, 1.3, 0.12, C.log],
        [0.4, 0, -0.06, 0.1, 1.3, 0.12, C.log],
        [-0.42, 0.92, -0.06, 0.86, 0.12, 0.12, C.log2],
        [-0.12, 0.88, -0.09, 0.26, 0.2, 0.18, C.rope],
        [0.5, 0.94, -0.03, 0.12, 0.06, 0.06, C.iron],
        [0.58, 0.76, -0.03, 0.05, 0.24, 0.06, C.iron],
        [-0.01, 0.6, -0.01, 0.03, 0.32, 0.03, C.rope],
        [-0.1, 0.4, -0.1, 0.2, 0.2, 0.2, C.log2],
        [-0.11, 0.52, -0.11, 0.22, 0.03, 0.22, C.iron],
      );
      for (let r = 0; r < 3; r++)
        for (const e of [-1, 1])
          for (let k = 0; k < 4; k++)
            if (hash2(k + r * 5 + (e > 0 ? 40 : 0), s, 9) < hp * 1.12)
              B.push([
                -0.62 + k * 0.31,
                1.2 + r * 0.13,
                e > 0 ? 0.24 - r * 0.15 : -0.42 + r * 0.15,
                0.31,
                0.15,
                0.18,
                (k + r) % 2 ? C.thatch : C.thatch2,
                { bottom: 1 },
              ]);
      if (hp > 0.4) B.push([-0.64, 1.56, -0.07, 1.28, 0.09, 0.14, C.log2]);
      B.push([0.5, 0, 0.3, 0.22, 0.22, 0.22, C.log2]);
      break;
    }
    case 'cistern': {
      for (const [x, z, w, d] of [
        [-0.95, -0.95, 1.9, 0.24],
        [-0.95, 0.71, 1.9, 0.24],
        [-0.95, -0.71, 0.24, 1.42],
        [0.71, -0.71, 0.24, 1.42],
      ])
        B.push([x, 0, z, w, 0.8, d, C.stone], [x - 0.04, 0.8, z - 0.04, w + 0.08, 0.12, d + 0.08, C.stone2]);
      B.push([-0.72, 0.1, -0.72, 1.44, 0.1 + 0.52 * (b.water ?? 0.7), 1.44, '#2f7285']);
      for (const x of [-0.9, 0.78]) B.push([x, 0.9, -0.86, 0.12, 1.0, 0.12, C.log]);
      B.push(
        [-1.0, 1.86, -0.98, 2, 0.1, 0.5, C.plank, { bottom: 1 }],
        [-1.0, 1.72, -0.5, 2, 0.1, 0.42, C.plank2, { bottom: 1 }],
        [0.45, 0.9, 0.62, 0.26, 0.26, 0.26, C.log2],
      );
      break; // a little roof that tips the rain in
    }
    case 'cellar': {
      for (let k = 0; k < 5; k++)
        drum(
          B,
          0,
          -0.12,
          0.98 * Math.sqrt(1 - (k / 5.4) ** 2),
          k * 0.17,
          0.17,
          ['#6a8541', '#6f8a45', '#7c994c', '#7a964a', '#86a453'][k],
        );
      for (let k = 0; k < 9; k++) {
        const a = hash2(k, s, 31) * 6.28,
          r = hash2(k, s, 32) * 0.85;
        B.push([
          Math.cos(a) * r - 0.03,
          0.85 * Math.sqrt(1 - r * r),
          -0.12 + Math.sin(a) * r * 0.9 - 0.03,
          0.06,
          0.16,
          0.06,
          k % 4 ? '#93b45c' : '#e8d26a',
        ]);
      }
      for (const x of [-0.62, 0.44]) B.push([x, 0, 0.5, 0.18, 0.86, 0.5, C.stone]);
      B.push(
        [-0.62, 0.8, 0.46, 1.24, 0.16, 0.56, C.stone2],
        [-0.44, 0, 0.74, 0.88, 0.8, 0.08, C.plank2],
        [-0.03, 0.02, 0.82, 0.05, 0.76, 0.03, C.dark],
        [-0.3, 0.4, 0.82, 0.14, 0.06, 0.05, C.rope],
        [0.16, 0.4, 0.82, 0.14, 0.06, 0.05, C.rope],
        [0.5, 0.84, -0.3, 0.16, 0.5, 0.16, C.stone2],
      );
      break;
    }
    case 'mill': {
      const o = 0.1,
        n = 7,
        hh = 0.52;
      B.push([-1.3, -0.1, -1.3, 2.6, 0.3, 2.6, C.stone2]);
      for (let k = 0; k < n; k++) {
        const w = 2.2 - k * 0.15;
        drum(B, 0, 0, w / 2, o + k * hh, hh, k < 2 ? (k ? C.stone : C.stone2) : k % 2 ? '#dccfb2' : '#cfc09f');
      }
      B.push(
        [-0.31, o, 1.06, 0.62, 1.0, 0.08, C.dark],
        [0.42, o + 1.5, 0.84, 0.3, 0.34, 0.1, C.glow, { glow: 1 }],
        [-0.7, o + 2.6, 0.72, 0.28, 0.32, 0.06, C.glow, { glow: 1 }],
      );
      const t = o + n * hh;
      for (let k = 0; k < 4; k++)
        if (hash2(k, s, 5) < hp * 1.2)
          B.push([
            -0.78 + k * 0.17,
            t + k * 0.22,
            -0.8 + k * 0.1,
            1.56 - k * 0.34,
            0.24,
            1.6 - k * 0.2,
            k % 2 ? C.thatch2 : C.thatch,
          ]);
      B.push(
        [-0.1, MILL_Y - 0.1, 0.5, 0.2, 0.2, 0.85, C.log],
        [-1.1, 0.2, 1.0, 0.4, 0.42, 0.36, C.hide],
        [-1.15, 0.2, 0.6, 0.36, 0.36, 0.36, C.hide2],
      );
      if (b.sails) sails(1, B);
      ropes(q, 1.5, 1.5, t, B);
      break;
    }
    case 'healer': {
      const o = stilts(q, B),
        w = reach(2.3);
      top0 = o + 1.36;
      B.push([-w / 2 - 0.1, o - 0.12, -1.15, w + 0.2, 0.24, 2.3, C.stone]);
      frame(w, 2.1, 1.3, o + 0.06, '#d9ccb0', '#cdbf9f', B);
      windows(w, 2.1, o, B);
      const t = gable(w, 2.1, o + 1.36, hp, '#6f8f5a', '#5f7d4c', B, s, 0.26);
      for (let k = 0; k < 5; k++)
        B.push([-1.35 + k * 0.28, 0, 1.2, 0.2, 0.24 + (k % 2) * 0.12, 0.2, k % 2 ? C.green : '#a76bb0']);
      ropes(q, w, 2.1, t, B);
      break;
    }
    case 'midwife': {
      const o = stilts(q, B),
        w = reach(2.3);
      top0 = o + 1.36;
      B.push([-w / 2 - 0.1, o - 0.12, -1.15, w + 0.2, 0.24, 2.3, C.stone]);
      frame(w, 2.1, 1.3, o + 0.06, '#e2d3b8', '#d6c5a6', B);
      windows(w, 2.1, o, B);
      const t = gable(w, 2.1, o + 1.36, hp, '#b8654f', '#a55843', B, s, 0.26);
      // a line of small washing, and a tub
      B.push(
        [-1.36, 0, 1.3, 0.08, 1.05, 0.08, C.log],
        [0.02, 0, 1.3, 0.08, 1.05, 0.08, C.log],
        [-1.3, 0.96, 1.33, 1.34, 0.03, 0.03, C.rope],
      );
      for (let k = 0; k < 4; k++)
        B.push([
          -1.22 + k * 0.3,
          0.68 - (k % 2) * 0.06,
          1.32,
          0.2,
          0.28 + (k % 2) * 0.06,
          0.03,
          ['#f1ead8', '#9fc4d6', '#f1ead8', '#e8c07a'][k],
        ]);
      B.push([0.9, 0, 1.16, 0.42, 0.26, 0.34, C.log2], [0.95, 0.2, 1.2, 0.32, 0.08, 0.26, '#a9cfd8']);
      ropes(q, w, 2.1, t, B);
      break;
    }
    case 'nursery': {
      const o = stilts(q, B),
        w = reach(3.3),
        d = 1.9;
      top0 = o + 1.36;
      B.push([-w / 2 - 0.08, o - 0.12, -d / 2 - 0.3, w + 0.16, 0.24, d + 0.16, C.stone2]);
      const S = [];
      frame(w, d, 1.3, o + 0.06, '#dcc48e', '#cfb67e', S);
      windows(w, d, o + 0.06, S);
      const t = gable(w, d, o + 1.36, hp, '#4f8f8a', '#437d79', S, s, 0.26, 0.2);
      for (const r of S) {
        r[2] -= 0.22;
        B.push(r);
      }
      for (let k = 0; k < 4; k++)
        B.push([-1.5 + k * 0.86, o + 0.42, d / 2 - 0.2, 0.09, 0.44, 0.05, ['#c9573f', '#e3b341', '#5d8a3c', '#4a7fa8'][k]]);
      // a swing, a sand box and a hoop
      B.push(
        [-1.75, 0, 1.12, 0.1, 1.1, 0.1, C.log],
        [-0.75, 0, 1.12, 0.1, 1.1, 0.1, C.log],
        [-1.8, 1.08, 1.12, 1.2, 0.1, 0.1, C.log2],
        [-1.45, 0.3, 1.15, 0.03, 0.8, 0.03, C.rope],
        [-1.12, 0.3, 1.15, 0.03, 0.8, 0.03, C.rope],
        [-1.5, 0.26, 1.08, 0.46, 0.05, 0.18, C.plank],
        [0.7, 0, 0.98, 1.1, 0.16, 0.5, C.plank2],
        [0.77, 0.08, 1.04, 0.96, 0.1, 0.38, '#e2cf98'],
        [1.0, 0.17, 1.12, 0.16, 0.16, 0.16, '#d9c288'],
      );
      ropes(q, w, d, t, B);
      break;
    }
    case 'harbour': {
      // a plank quay on piles, a net loft, a hand crane, nets drying, and the boats when they are in
      for (const x of [-1.85, -0.65, 0.55, 1.7]) for (const z of [0.2, 1.35]) B.push([x, -2.2, z, 0.18, 2.55, 0.18, C.log]);
      for (let k = 0; k < 8; k++)
        B.push([-1.95 + k * 0.49, 0.18, -0.15, 0.46, 0.12, 1.65, k % 2 ? C.plank : C.plank2, { bottom: 1 }]);
      const w = 2.1,
        d = 1.15,
        S = [];
      courses(w, d, 1.2, 0.12, '#6d8796', '#7f97a8', S, 0.24, false);
      gable(w, d, 1.32, hp, C.tile, C.tile2, S, s, 0.22, 0.18);
      for (const r of S) {
        r[0] -= 0.8;
        r[2] -= 0.82;
        B.push(r);
      }
      B.push(
        [-1.1, 0.12, -0.27, 0.6, 0.95, 0.06, C.dark],
        [-0.35, 0.55, -0.27, 0.42, 0.36, 0.06, C.glow, { glow: 1 }],
        [-1.95, 0, -1.45, 3.9, 0.12, 1.3, C.stone2],
      );
      B.push(
        [1.35, 0.3, 0.15, 0.16, 1.7, 0.16, C.log],
        [1.38, 1.85, 0.2, 0.1, 0.1, 1.5, C.log2],
        [1.41, 1.0, 1.55, 0.04, 0.9, 0.04, C.rope],
        [1.3, 0.8, 1.42, 0.28, 0.24, 0.28, C.plank],
      );
      for (const x of [0.75, 1.75]) B.push([x, 0.12, -1.1, 0.08, 1.25, 0.08, C.log]);
      for (let k = 0; k < 4; k++) B.push([0.8, 0.35 + k * 0.26, -1.09, 1.0, 0.03, 0.04, C.rope]);
      for (let k = 0; k < 4; k++) B.push([0.9 + k * 0.24, 0.3, -1.08, 0.03, 0.95, 0.03, C.rope]);
      for (const x of [-1.7, -1.35, -1.52])
        B.push([x, x === -1.52 ? 0.52 : 0.3, 0.05, 0.3, 0.24, 0.3, x === -1.35 ? '#9fb3b8' : C.plank]);
      if (!b.atsea)
        for (const [x, c] of [
          [-1.35, C.red],
          [0.1, C.teal],
        ]) {
          B.push(
            [x - 0.34, -0.25, 1.62, 0.68, 0.3, 1.5, C.log],
            [x - 0.42, -0.05, 1.66, 0.1, 0.22, 1.42, c],
            [x + 0.32, -0.05, 1.66, 0.1, 0.22, 1.42, c],
            [x - 0.24, -0.12, 3.08, 0.48, 0.3, 0.2, c],
            [x - 0.04, 0, 2.2, 0.08, 1.6, 0.08, C.log2],
            [x - 0.12, 0.25, 2.3, 0.24, 0.2, 0.72, C.white],
          );
        }
      break;
    }
    case 'lighthouse': {
      // white and red bands, a gallery, and the lamp room
      B.push([-0.95, -0.3, -0.95, 1.9, 0.5, 1.9, C.stone2]);
      const H = 4.5,
        n = 10;
      for (let k = 0; k < n; k++)
        drum(B, 0, 0, 0.8 - k * 0.032, 0.2 + (k * H) / n, H / n, ((k / 2) | 0) % 2 ? '#b8432f' : '#efe9da');
      door(B, 0, 0.2, 0.82, 0.5, 0.9);
      for (const y of [1.7, 2.9, 3.9]) B.push([-0.1, y, 0.7 - y * 0.04, 0.2, 0.32, 0.06, C.dark]);
      const y = 0.2 + H;
      B.push([-0.8, y, -0.8, 1.6, 0.12, 1.6, C.stone, { bottom: 1 }]);
      for (const e of [-0.78, 0.72])
        B.push([-0.78, y + 0.42, e, 1.56, 0.05, 0.06, C.iron], [e, y + 0.42, -0.78, 0.06, 0.05, 1.56, C.iron]);
      for (const x of [-0.76, 0, 0.7]) for (const z of [-0.76, 0.7]) B.push([x, y + 0.1, z, 0.05, 0.36, 0.05, C.iron]);
      B.push([-0.34, y + 0.12, -0.34, 0.68, 0.66, 0.68, b.lit ? '#ffe9a8' : '#8fa7a8', { glow: b.lit ? 1.6 : 0.05 }]);
      for (const x of [-0.42, 0.34]) for (const z of [-0.42, 0.34]) B.push([x, y + 0.12, z, 0.08, 0.7, 0.08, C.iron]);
      B.push(
        [-0.52, y + 0.8, -0.52, 1.04, 0.14, 1.04, C.red],
        [-0.34, y + 0.94, -0.34, 0.68, 0.18, 0.68, '#a13a28'],
        [-0.14, y + 1.12, -0.14, 0.28, 0.2, 0.28, C.red],
        [-0.03, y + 1.3, -0.03, 0.06, 0.45, 0.06, C.iron],
      );
      break;
    }
    case 'seawall': {
      // great blocks, stepped to break the waves, with a walk along the top
      const H = 2.05 * (0.35 + 0.65 * b.hp),
        G = ['#8f9190', '#83868a', '#9a9b97', '#777b7e'];
      for (let j = 0; j < 5; j++)
        for (let k = 0; k < 5; k++) {
          const e = (j % 2) * 0.45,
            a = Math.max(0, k * 0.9 - e),
            w = Math.min(0.9, w0 - a, k ? 0.9 : 0.9 - e);
          if (w > 0.05 && hash2(k + j * 7, s, 3) < 0.55 + b.hp * 0.6)
            B.push([-w0 / 2 + a, (j * H) / 5, -0.62 + j * 0.05, w - 0.02, H / 5, 1.24 - j * 0.1, G[(k * 3 + j) % 4]]);
        }
      B.push([-w0 / 2, -0.4, -0.75, w0, 0.6, 1.5, '#6f7376'], [-w0 / 2, H, -0.42, w0, 0.1, 0.84, '#b3b1a8']);
      break;
    }
    case 'station': {
      // a long hall, a platform under a canopy, a signal, a clock and a heap of coal
      B.push([-2.4, 0, -1.35, 4.8, 0.3, 2.7, C.stone2]);
      const S = [];
      courses(3.3, 1.3, 1.5, 0.3, C.brick, C.brick2, S, 0.25, false);
      gable(3.3, 1.3, 1.8, hp, C.tile, C.tile2, S, s, 0.24, 0.2);
      for (const r of S) {
        r[0] -= 0.55;
        r[2] -= 0.55;
        B.push(r);
      }
      for (const x of [-1.75, -0.95, 0.35])
        B.push([x, 0.75, 0.08, 0.46, 0.62, 0.05, C.glow, { glow: 1 }], [x - 0.05, 0.66, 0.08, 0.56, 0.08, 0.1, C.white]);
      door(B, -0.15, 0.3, 0.12, 0.55, 1.05);
      for (const x of [-2.1, -0.6, 0.9]) B.push([x, 0.3, 1.02, 0.1, 1.25, 0.1, '#2f5f52']);
      B.push(
        [-2.3, 1.55, 0.1, 3.5, 0.1, 1.15, '#3f7a6a', { bottom: 1 }],
        [-2.3, 1.42, 1.18, 3.5, 0.16, 0.06, C.white],
        [-0.4, 1.95, 0.1, 0.5, 0.5, 0.08, C.white, { glow: 0.3 }],
        [-0.17, 2.17, 0.18, 0.04, 0.18, 0.02, C.dark],
        [-0.17, 2.17, 0.18, 0.15, 0.04, 0.02, C.dark],
      );
      B.push(
        [1.95, 0.3, 0.9, 0.12, 2.5, 0.12, C.white],
        [1.35, 2.5, 0.94, 0.62, 0.16, 0.05, C.red],
        [1.9, 2.3, 0.95, 0.2, 0.2, 0.16, '#5fd07a', { glow: 0.8 }],
      );
      for (let k = 0; k < 8; k++)
        B.push([
          1.4 + (k % 3) * 0.26,
          0.3 + ((k / 6) | 0) * 0.16,
          -1.1 + (((k / 3) | 0) % 2) * 0.3,
          0.25,
          0.18,
          0.28,
          k % 2 ? '#26282b' : '#303338',
        ]);
      for (const x of [-1.8, 0.6]) B.push([x, 0.3, 0.75, 0.7, 0.24, 0.22, C.plank]);
      break;
    }
    case 'telegraph': {
      // one room, and a tall pole with its cross-arms
      courses(1.35, 1.2, 1.15, 0.12, C.plank, C.plank2, B, 0.23);
      B.push([-0.8, 0, -0.75, 1.6, 0.14, 1.5, C.stone2]);
      gable(1.35, 1.2, 1.27, hp, '#5b7a72', '#4d6a62', B, s, 0.2, 0.18);
      B.push([0.2, 0.5, 0.6, 0.36, 0.36, 0.05, C.glow, { glow: 1 }], [0.72, 0, -0.8, 0.13, 3.5, 0.13, C.log]);
      for (const y of [2.6, 3.0, 3.35]) {
        B.push([0.35, y, -0.77, 0.88, 0.08, 0.08, C.log2]);
        for (const x of [0.38, 0.62, 0.9, 1.12]) B.push([x, y + 0.08, -0.76, 0.07, 0.12, 0.07, '#cfe6e2']);
      }
      break;
    }
    case 'memorial': {
      // a rough standing stone, its smoothed face cut with letters, and flowers at the foot
      B.push(
        [-0.48, 0, -0.42, 0.96, 0.14, 0.84, C.stone2],
        [-0.36, 0.14, -0.2, 0.72, 0.62, 0.36, C.stone],
        [-0.33, 0.76, -0.18, 0.66, 0.6, 0.33, '#93969a'],
        [-0.27, 1.36, -0.15, 0.54, 0.32, 0.28, C.stone],
        [-0.17, 1.68, -0.12, 0.34, 0.16, 0.22, '#93969a'],
        [-0.25, 0.42, 0.13, 0.5, 0.98, 0.05, '#c3c2b8'],
      );
      if (b.tale) {
        for (let k = 0; k < 6; k++)
          B.push([-0.18, 1.24 - k * 0.13, 0.18, k ? 0.2 + hash2(k, s) * 0.16 : 0.36, k ? 0.035 : 0.06, 0.01, '#4a4d50']);
        for (let k = 0; k < 7; k++)
          B.push([
            -0.42 + k * 0.125,
            0.14,
            0.24 + hash2(k, s, 2) * 0.1,
            0.08,
            0.1 + hash2(k, s, 4) * 0.08,
            0.08,
            ['#e06a5a', '#f0c457', '#efe9da', '#9a7fc4'][k % 4],
          ]);
      }
      break;
    }
    case 'bridge': {
      const w = b.w,
        n = Math.max(2, Math.round(w * 2 * Math.min(1, P)));
      for (let k = 0; k < n; k++)
        if (hash2(k, s, 8) < hp * 1.3)
          B.push([-w / 2 + k * 0.5, -0.16, -0.95, 0.44, 0.16, 1.9, k % 2 ? C.plank : C.plank2, { bottom: 1 }]);
      for (let k = 0; k <= w; k += 3) for (const z of [-1, 0.84]) B.push([-w / 2 + k - 0.08, -3, z, 0.2, 3.7, 0.2, C.log]);
      for (const z of [-0.98, 0.88]) B.push([-w / 2, 0.55, z, w * Math.min(1, P), 0.1, 0.1, C.log2]);
      break;
    }
  }
  if (!B.length) {
    const S = shape(b, w0, d0, hp);
    if (S) return S;
  }
  return row ? party(B, w0 / 2) : B;
}

export function trees(low = false) {
  const t = '#6d4a30',
    L = ['#ffffff', '#ececec', '#dadada'];
  // leaves are near-white so each tree and season can tint them
  const blob = (B, n, R, y0, H, sz, seed) => {
    for (let k = 0; k < n; k++) {
      const a = k * 2.4 + hash2(k, seed, 1),
        u = (k + 0.5) / n,
        y = y0 + u * H,
        rad = R * Math.sin(0.5 + u * 2.35) * (0.72 + hash2(k, seed, 2) * 0.36),
        s = sz * (0.8 + hash2(k, seed, 3) * 0.5);
      B.push([Math.cos(a) * rad - s / 2, y, Math.sin(a) * rad - s / 2, s, s * 0.8, s, L[u > 0.66 ? 0 : u > 0.33 ? 1 : 2]]);
    }
  };
  if (low) {
    // the same four trees with most of the leaf blocks left out, for groves too far off to tell
    const pine = [[-0.12, 0, -0.12, 0.24, 0.8, 0.24, t]],
      spruce = [[-0.1, 0, -0.1, 0.2, 0.6, 0.2, '#5d4030']];
    for (let k = 0; k < 4; k++) {
      const r = 0.86 - k * 0.2;
      pine.push([-r, 0.58 + k * 0.56, -r, r * 2, 0.56, r * 2, L[k % 2 ? 1 : 2]]);
      const q = 0.62 - k * 0.14;
      spruce.push([-q, 0.4 + k * 0.76, -q, q * 2, 0.76, q * 2, L[k % 2 ? 1 : 2]]);
    }
    return leafy([
      mesh(
        [
          [-0.14, 0, -0.14, 0.28, 1.3, 0.28, t],
          [-0.98, 1.1, -0.72, 1.96, 0.9, 1.44, L[2]],
          [-0.72, 1.2, -0.98, 1.44, 0.95, 1.96, L[1]],
          [-0.6, 1.9, -0.6, 1.2, 0.75, 1.2, L[0]],
        ],
        2,
      ),
      mesh(pine, 3),
      mesh(
        [
          [-0.09, 0, -0.09, 0.18, 1.4, 0.18, '#e0d2b2'],
          [-0.62, 1.2, -0.5, 1.24, 1.2, 1.0, L[1]],
          [-0.4, 1.8, -0.55, 0.8, 1.2, 1.1, L[0]],
        ],
        5,
      ),
      mesh(spruce, 6),
    ]);
  }
  const O = [
    [-0.15, 0, -0.15, 0.3, 1.35, 0.3, t],
    [-0.24, 0, -0.1, 0.14, 0.2, 0.2, t],
    [0.1, 0, -0.06, 0.16, 0.16, 0.2, t],
    [0.1, 0.85, -0.05, 0.42, 0.12, 0.12, t],
    [-0.5, 1.0, 0, 0.4, 0.12, 0.12, t],
    [-0.62, 1.25, -0.62, 1.24, 1.05, 1.24, L[1]],
  ];
  blob(O, 13, 0.82, 0.98, 1.35, 0.68, 4);
  const Bi = [];
  for (let k = 0; k < 6; k++) Bi.push([-0.09, k * 0.3, -0.09, 0.18, 0.3, 0.18, k % 2 ? '#d8c9a8' : '#e6d9ba']);
  for (let k = 0; k < 5; k++) Bi.push([-0.1 + (k % 2) * 0.09, 0.2 + k * 0.29, 0.085, 0.1, 0.05, 0.02, '#4a3526']);
  Bi.push([-0.34, 1.3, -0.34, 0.68, 1.35, 0.68, L[1]]);
  blob(Bi, 11, 0.5, 1.1, 1.75, 0.46, 9);
  const P = [[-0.12, 0, -0.12, 0.24, 0.7, 0.24, t]],
    tier = (Q, n, y0, dy, r0, hh, seed) => {
      for (let k = 0; k < n; k++) {
        const R = r0 * (1 - k / (n + 0.35)),
          y = y0 + k * dy;
        Q.push([-R * 0.78, y, -R * 0.78, R * 1.56, hh, R * 1.56, L[k % 2 ? 1 : 2]]);
        if (k < n - 1)
          for (let e = 0; e < 4; e++) {
            const a = e * 1.571 + (k % 2) * 0.785,
              s = R * 0.62;
            Q.push([
              Math.cos(a) * R * 0.74 - s / 2,
              y - 0.09 - hash2(k, e, seed) * 0.06,
              Math.sin(a) * R * 0.74 - s / 2,
              s,
              hh * 0.75,
              s,
              L[(k + e) % 3],
            ]);
          }
      }
    };
  tier(P, 5, 0.62, 0.43, 0.88, 0.4, 3);
  P.push([-0.1, 2.72, -0.1, 0.2, 0.32, 0.2, L[0]]);
  const S = [[-0.1, 0, -0.1, 0.2, 0.55, 0.2, '#5d4030']];
  tier(S, 7, 0.4, 0.4, 0.66, 0.38, 6);
  S.push([-0.07, 3.15, -0.07, 0.14, 0.4, 0.14, L[0]]);
  const all = [mesh(O, 2), mesh(P, 3), mesh(Bi, 5), mesh(S, 6)]; // broad, pine, then their cousins: birch and spruce
  return leafy(all);
}
/** What is left of trees: a bare standing trunk, a stump, and the blue band tied round one worth saving. */
export function remains() {
  const a = '#8a7256',
    b = '#7a644a',
    S = [
      [-0.15, 0, -0.15, 0.3, 0.9, 0.3, b],
      [-0.12, 0.9, -0.12, 0.24, 0.8, 0.24, a],
      [-0.08, 1.7, -0.07, 0.16, 0.6, 0.15, a],
      [-0.05, 2.3, -0.03, 0.09, 0.3, 0.09, b],
    ];
  for (const [y, d, l, s] of [
    [1.05, 0, 0.6, 1],
    [1.35, 1, 0.5, -1],
    [1.6, 0, 0.46, -1],
    [1.85, 1, 0.38, 1],
    [2.1, 0, 0.26, 1],
  ])
    for (let k = 0; k < 3; k++) {
      const u = s * (0.1 + ((k + 0.5) * l) / 3),
        w = 0.11 - k * 0.02;
      S.push([d ? -w / 2 : u - l / 6, y + k * 0.1, d ? u - l / 6 : -w / 2, d ? w : l / 3, w, d ? l / 3 : w, k % 2 ? b : a]);
    }
  return leafy([
    mesh(S, 4),
    mesh(
      [
        [-0.19, 0, -0.19, 0.38, 0.24, 0.38, '#6d4a30'],
        [-0.15, 0.24, -0.15, 0.3, 0.03, 0.3, '#d2ab74'],
        [-0.27, 0, -0.08, 0.1, 0.1, 0.16, '#5f4029'],
        [0.17, 0, -0.04, 0.1, 0.12, 0.14, '#5f4029'],
      ],
      5,
    ),
    mesh(
      [
        [-0.22, 0.42, -0.22, 0.44, 0.17, 0.44, '#3f9fe0'],
        [0.2, 0.26, -0.05, 0.06, 0.24, 0.1, '#7cc4f2'],
      ],
      0,
    ),
  ]);
}
/** Trees of other latitudes: a palm for the tropics and a tall cactus for hot deserts. */
function farTrees(low = false) {
  if (low)
    return leafy([
      mesh(
        [
          [-0.08, 0, -0.1, 0.2, 2.5, 0.2, '#926d48'],
          [-0.85, 2.42, -0.17, 1.94, 0.14, 0.34, '#ffffff'],
          [-0.05, 2.46, -0.97, 0.34, 0.14, 1.94, '#f0f0f0'],
          [-0.5, 2.36, -0.62, 1.24, 0.12, 1.24, '#e6e6e6'],
        ],
        7,
      ),
      mesh(
        [
          [-0.16, 0, -0.16, 0.32, 1.95, 0.32, '#5c7d45'],
          [0.16, 0.75, -0.1, 0.38, 0.75, 0.2, '#64854a'],
          [-0.5, 1.05, -0.1, 0.36, 0.55, 0.2, '#64854a'],
        ],
        8,
      ),
    ]); // for groves far off
  const L = ['#ffffff', '#e6e6e6'],
    P = [],
    K = [];
  for (let k = 0; k < 6; k++) P.push([-0.1 + k * 0.035, k * 0.42, -0.1, 0.2, 0.43, 0.2, k % 2 ? '#8a6a44' : '#9a7850']);
  for (let e = 0; e < 7; e++) {
    const a = (e / 7) * 6.283;
    for (let j = 0; j < 4; j++) {
      const r = 0.22 + j * 0.3,
        w = 0.34 - j * 0.05;
      P.push([
        0.12 + Math.cos(a) * r - w / 2,
        2.5 + [0.08, 0.13, 0, -0.24][j],
        Math.sin(a) * r - w / 2,
        w,
        0.12,
        w,
        L[(e + j) % 2],
      ]);
    }
  }
  P.push([0, 2.4, -0.12, 0.24, 0.2, 0.24, '#7a5230']);
  const g = '#5c7d45',
    h = '#6b8c50';
  K.push(
    [-0.16, 0, -0.16, 0.32, 1.9, 0.32, g],
    [-0.12, 1.9, -0.12, 0.24, 0.1, 0.24, h],
    [0.16, 0.75, -0.1, 0.3, 0.2, 0.2, h],
    [0.34, 0.75, -0.1, 0.2, 0.75, 0.2, g],
    [-0.42, 1.05, -0.1, 0.28, 0.2, 0.2, h],
    [-0.5, 1.05, -0.1, 0.2, 0.55, 0.2, g],
  );
  return leafy([mesh(P, 7), mesh(K, 8)]);
}
/** The same tree with leaves of a colour of its own, whatever the season. */
export function painted(g, hexes) {
  const o = g.clone(),
    c = o.attributes.color,
    l = o.attributes.leaf,
    C = hexes.map(h => new THREE.Color(h));
  for (let i = 0; i < c.count; i++)
    if (l.array[i] > 0.5) {
      const q = C[Math.floor(i / 24) % C.length],
        v = c.getX(i);
      c.setXYZ(i, q.r * v, q.g * v, q.b * v);
      l.array[i] = 0;
    }
  return o;
}
function leafy(all) {
  for (const g of all) {
    // mark which vertices are leaf
    const c = g.attributes.color,
      leaf = new Float32Array(c.count);
    for (let i = 0; i < c.count; i++) leaf[i] = Math.abs(c.getX(i) - c.getZ(i)) < 0.01 ? 1 : 0;
    g.setAttribute('leaf', new THREE.BufferAttribute(leaf, 1));
  }
  return all;
}

export const part = (boxes, j = 0.03) => mesh(boxes, 4, j);

/** A snowman, a pace tall, looking along +z. */
export const snowman = () =>
  part([
    [-0.3, 0, -0.3, 0.6, 0.5, 0.6, '#f4f8fb'],
    [-0.22, 0.48, -0.22, 0.44, 0.36, 0.44, '#eef4f8'],
    [-0.16, 0.82, -0.16, 0.32, 0.3, 0.32, '#f7fafc'],
    [-0.2, 0.8, -0.2, 0.4, 0.08, 0.4, '#c9573f'],
    [-0.03, 0.93, 0.15, 0.06, 0.06, 0.2, '#e08a35'],
    [-0.1, 1.0, 0.15, 0.05, 0.05, 0.03, '#2a2a2a'],
    [0.05, 1.0, 0.15, 0.05, 0.05, 0.03, '#2a2a2a'],
    [-0.2, 1.1, -0.2, 0.4, 0.05, 0.4, '#4a3a2c'],
    [-0.12, 1.14, -0.12, 0.24, 0.2, 0.24, '#4a3a2c'],
    [-0.55, 0.66, -0.03, 0.36, 0.05, 0.05, '#6b4a30'],
    [0.2, 0.62, -0.03, 0.36, 0.05, 0.05, '#6b4a30'],
  ]);
// ---------------------------------------------------------------- things that grow, graze and stand in far lands
/** Small things scattered over the ground. All painted in their own colours, so they need no leaf tint. */
export function props() {
  const ring = (n, r, f) =>
      Array.from({ length: n }, (_, k) => f(Math.cos((k / n) * 6.283) * r, Math.sin((k / n) * 6.283) * r, k)),
    g = ['#4f7a34', '#5d8a3c', '#466e2f'];
  const giant = [];
  for (let k = 0; k < 9; k++) {
    const w = 1.7 - k * 0.1;
    giant.push([-w / 2, k * 1.25, -w / 2, w, 1.26, w, k % 2 ? '#6b3f2a' : '#754731']);
  }
  for (const [x, z] of [
    [-1.3, -0.3],
    [0.7, 0.1],
    [-0.3, 0.7],
    [0, -1.3],
  ])
    giant.push([x, 0, z, 0.6, 0.9, 0.6, '#633a27']);
  for (let k = 0; k < 17; k++) {
    const a = k * 2.4,
      u = k / 17,
      r = 2.7 * Math.sin(0.7 + u * 2.1),
      s = 2.2 - u * 0.7;
    giant.push([Math.cos(a) * r - s / 2, 8.2 + u * 5.6, Math.sin(a) * r - s / 2, s, 1.5, s, g[k % 3]]);
  }
  const o = {
    rock: [
      [-0.6, -0.2, -0.5, 1.2, 0.8, 1, '#84868a'],
      [-0.35, 0.55, -0.3, 0.75, 0.45, 0.6, '#93959a'],
      [0.45, -0.2, 0.1, 0.5, 0.5, 0.5, '#74767a'],
    ],
    bush: [
      [-0.4, 0, -0.4, 0.8, 0.45, 0.8, '#6a8040'],
      [-0.25, 0.4, -0.2, 0.5, 0.28, 0.45, '#7a9048'],
      [0.25, 0, 0.1, 0.4, 0.3, 0.4, '#5f7438'],
    ],
    flower: ring(9, 0.55, (x, z, k) => [
      x * (0.5 + (k % 3) * 0.3),
      0,
      z * (0.5 + (k % 3) * 0.3),
      0.06,
      0.24 + (k % 3) * 0.07,
      0.06,
      '#5d8a3c',
    ]).concat(
      ring(9, 0.55, (x, z, k) => [
        x * (0.5 + (k % 3) * 0.3) - 0.05,
        0.24 + (k % 3) * 0.07,
        z * (0.5 + (k % 3) * 0.3) - 0.05,
        0.16,
        0.1,
        0.16,
        ['#e8607c', '#f4d04a', '#f3efe2', '#9a6ad0'][k % 4],
      ]),
    ),
    reed: ring(10, 0.5, (x, z, k) => [
      x * (0.4 + (k % 4) * 0.2),
      0,
      z * (0.4 + (k % 4) * 0.2),
      0.05,
      0.9 + (k % 3) * 0.25,
      0.05,
      k % 2 ? '#8a9a4c' : '#768a40',
    ]).concat(ring(4, 0.35, (x, z, k) => [x - 0.03, 0.95 + (k % 2) * 0.2, z - 0.03, 0.11, 0.26, 0.11, '#6b4226'])),
    snag: [
      [-0.12, 0, -0.12, 0.24, 1.9, 0.24, '#7c7468'],
      [0.1, 1.1, -0.05, 0.6, 0.1, 0.1, '#6e675c'],
      [-0.6, 1.45, -0.05, 0.5, 0.1, 0.1, '#6e675c'],
      [-0.05, 1.9, -0.05, 0.1, 0.5, 0.1, '#8a8276'],
    ],
    fern: ring(7, 1, (x, z, k) => [x * 0.28 - 0.16, 0.2 + (k % 2) * 0.1, z * 0.28 - 0.16, 0.32, 0.08, 0.32, '#4f8a3c']).concat(
      ring(7, 1, (x, z) => [x * 0.56 - 0.13, 0.12, z * 0.56 - 0.13, 0.26, 0.08, 0.26, '#5f9a44']),
    ),
    giant,
    bone: [[-0.05, 0, -1.2, 0.1, 0.12, 2.4, '#e8e0cc']]
      .concat(
        [-0.9, -0.5, -0.1, 0.3].flatMap(z =>
          [-1, 1].flatMap(e => [
            [e * 0.45 - 0.05, 0, z, 0.1, 0.75, 0.1, '#e8e0cc'],
            [e > 0 ? 0.05 : -0.45, 0.7, z, 0.4, 0.09, 0.1, '#ddd4be'],
          ]),
        ),
      )
      .concat([[-0.2, 0, 1.2, 0.4, 0.35, 0.55, '#efe8d6']]),
    mound: [
      [-0.5, 0, -0.5, 1, 0.8, 1, '#a0603c'],
      [-0.35, 0.8, -0.3, 0.7, 0.8, 0.65, '#ac6a44'],
      [-0.2, 1.6, -0.2, 0.4, 0.7, 0.4, '#b87650'],
      [0.35, 0, 0.1, 0.4, 1.1, 0.4, '#985836'],
    ],
    shard: [
      [-0.35, -0.3, -0.35, 0.7, 2.1, 0.7, '#a8d4ea'],
      [-0.2, 1.8, -0.15, 0.4, 0.9, 0.4, '#c8e6f4'],
      [0.3, -0.3, 0, 0.45, 1.4, 0.45, '#8fc4e0'],
      [-0.7, -0.3, 0.2, 0.4, 1, 0.4, '#b8dcee'],
    ],
    acacia: [
      [-0.12, 0, -0.12, 0.24, 1.5, 0.24, '#6e5238'],
      [0.05, 1.4, -0.06, 0.6, 0.14, 0.14, '#6e5238'],
      [-0.7, 1.55, -0.06, 0.6, 0.14, 0.14, '#6e5238'],
      [-1.5, 1.8, -1.2, 3, 0.3, 2.4, '#6f8a3c'],
      [-1.1, 2.08, -1.4, 2.2, 0.22, 2.8, '#7c9644'],
      [-0.8, 2.28, -0.7, 1.6, 0.18, 1.4, '#88a24c'],
    ],
  };
  return Object.fromEntries(Object.entries(o).map(([k, B]) => [k, mesh(B, 11, 0.05)]));
}
/** Every kind of tree by number: oak, pine, birch, spruce, palm, cactus, gold, red, pink, white and acacia. Made once. */
const FOREST = [];
let THINGS = null;
export function forest(low = false) {
  if (FOREST[+low]) return FOREST[+low];
  const g = [...trees(low), ...farTrees(low)];
  g.push(
    painted(g[0], ['#c98a24', '#dba035', '#b86f1c']),
    painted(g[2], ['#b8431f', '#cf5a26', '#9c3218']),
    painted(g[0], ['#e79ab4', '#f2b9ca', '#dc7f9f']),
    painted(g[2], ['#f6e3e6', '#ffffff', '#f0c9d4']),
    ...leafy([things().acacia.clone()]),
  );
  return (FOREST[+low] = g);
}
export const things = () => (THINGS ||= props());
/** Colour of one tree's leaves, by its kind, its place and how far autumn has come. */
export function leafTone(c, kind, x, z, autumn) {
  const r = hash2(x, z, 3),
    pine = kind === 1 || kind === 3,
    a = autumn * (pine ? 0.12 : 1);
  if (kind > 5) return (c.setScalar(0.82 + r * 0.36), c);
  c.setRGB(
    lerp(0.86 + r * 0.26, 1.5 + r * 1.1, a),
    lerp(0.88 + hash2(x, z, 4) * 0.2, 0.72 + r * 0.35, a),
    lerp(0.8 + r * 0.2, 0.3, a),
  );
  if (pine) c.multiplyScalar(kind === 3 ? 0.62 : 0.74);
  else if (kind === 2) c.multiplyScalar(1.16);
  return c;
}
/** Animals, facing +z. */
export function beast(kind) {
  const body = (c, w, h, l, leg, head, c2 = c, ex = []) => [
    [-w / 2, leg, -l / 2, w, h, l, c],
    [-head / 2, leg + h * 0.55, l / 2 - 0.05, head, head, head * 1.15, c2],
    ...[
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ].map(([a, b]) => [a * (w / 2 - 0.07) - 0.06, 0, b * (l / 2 - 0.12) - 0.06, 0.12, leg + 0.02, 0.12, c2]),
    ...ex,
  ];
  const horn = (y, z, c = '#d8cdb0') => [
    [-0.24, y, z, 0.05, 0.34, 0.05, c],
    [0.19, y, z, 0.05, 0.34, 0.05, c],
    [-0.34, y + 0.28, z, 0.12, 0.05, 0.05, c],
    [0.24, y + 0.28, z, 0.12, 0.05, 0.05, c],
  ];
  const B = {
    cattle: body('#8a4f32', 0.62, 0.58, 1.2, 0.46, 0.38, '#7a4329', [
      [-0.32, 0.62, -0.25, 0.64, 0.36, 0.5, '#efe6d6'],
      [-0.12, 0.72, 0.98, 0.24, 0.16, 0.08, '#e3c9b4'],
      [-0.32, 1.1, 0.68, 0.14, 0.07, 0.07, '#e8dcc0'],
      [0.18, 1.1, 0.68, 0.14, 0.07, 0.07, '#e8dcc0'],
    ]),
    deer: body('#a5703f', 0.4, 0.42, 0.95, 0.55, 0.28, '#8a5a32', horn(1.2, 0.55)),
    reindeer: body('#8d8272', 0.46, 0.46, 1, 0.5, 0.3, '#d6cfc0', horn(1.2, 0.6, '#6e5a44')),
    sheep: body('#efe9da', 0.52, 0.46, 0.75, 0.28, 0.26, '#3a332c'),
    goat: body('#d9d4c8', 0.36, 0.4, 0.7, 0.4, 0.24, '#b9b2a2', horn(0.95, 0.4, '#6b5f4e').slice(0, 2)),
    bison: body('#4a3222', 0.72, 0.7, 1.35, 0.45, 0.48, '#35231a', [
      [-0.4, 0.95, 0.05, 0.8, 0.42, 0.65, '#5a3d29'],
      ...horn(1.3, 0.85, '#cfc4a8').slice(0, 2),
    ]),
    camel: body('#c89a5c', 0.5, 0.5, 1.2, 0.85, 0.28, '#b98a4e', [
      [-0.18, 1.35, -0.2, 0.36, 0.36, 0.42, '#d0a468'],
      [-0.1, 1.1, 0.55, 0.2, 0.7, 0.2, '#c89a5c'],
      [-0.13, 1.7, 0.55, 0.26, 0.24, 0.46, '#c89a5c'],
    ]),
    elephant: body('#84827f', 1.25, 1.2, 1.9, 0.95, 0.85, '#7a7875', [
      [-0.13, 0.5, 1.75, 0.26, 1.3, 0.24, '#75736f'],
      [-0.85, 1.6, 0.95, 0.4, 0.75, 0.1, '#8f8c88'],
      [0.45, 1.6, 0.95, 0.4, 0.75, 0.1, '#8f8c88'],
      [-0.36, 1.2, 1.7, 0.1, 0.12, 0.55, '#efe6d0'],
      [0.26, 1.2, 1.7, 0.1, 0.12, 0.55, '#efe6d0'],
    ]),
    geese: [
      [-0.14, 0.2, -0.25, 0.28, 0.24, 0.5, '#ece8dc'],
      [-0.05, 0.4, 0.18, 0.1, 0.34, 0.1, '#ece8dc'],
      [-0.07, 0.7, 0.18, 0.14, 0.13, 0.18, '#2e2a26'],
      [-0.03, 0.72, 0.36, 0.06, 0.06, 0.12, '#e08a34'],
      [-0.1, 0, 0, 0.05, 0.2, 0.05, '#e08a34'],
      [0.05, 0, 0, 0.05, 0.2, 0.05, '#e08a34'],
    ],
    penguin: [
      [-0.18, 0.06, -0.15, 0.36, 0.62, 0.3, '#23262c'],
      [-0.13, 0.08, 0.13, 0.26, 0.5, 0.05, '#f1efe8'],
      [-0.13, 0.68, -0.12, 0.26, 0.22, 0.25, '#23262c'],
      [-0.05, 0.75, 0.13, 0.1, 0.06, 0.13, '#eaa23a'],
      [-0.25, 0.25, -0.08, 0.08, 0.36, 0.16, '#1c1e23'],
      [0.17, 0.25, -0.08, 0.08, 0.36, 0.16, '#1c1e23'],
    ],
    whale: [
      [-1.1, -0.9, -2.6, 2.2, 1.5, 5.2, '#33495c'],
      [-0.8, 0.5, -1.8, 1.6, 0.35, 3.6, '#3c5468'],
      [-0.12, 0.8, -1.2, 0.24, 0.45, 0.7, '#2c4052'],
      [-0.35, -0.3, -4.2, 0.7, 0.6, 1.7, '#33495c'],
      [-1.5, 0, -5, 3, 0.18, 0.9, '#2c4052'],
      [-0.08, 0.85, 1.5, 0.16, 1.5, 0.16, '#dff0f4'],
      [-0.35, 2.2, 1.25, 0.7, 0.3, 0.7, '#eef8fa'],
    ],
  }[kind];
  return mesh(B, 12, 0.04);
}
/** Landmarks, standing on ground whose height `y(x, z)` gives. */
export function landmark(kind, y, icy) {
  const B = [],
    st = icy > 1 ? ['#34363c', '#44474e', '#dfe9f0'] : ['#8f9190', '#7d7f7e', '#a09f98'],
    put = (x, h, z, w, t, d, c, f) => B.push([x - w / 2, h, z - d / 2, w, t, d, c, f]),
    base = y(0, 0);
  if (kind === 'ring') {
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 6.283,
        x = Math.cos(a) * 8,
        z = Math.sin(a) * 8,
        g = y(x, z),
        h = 3 + hash2(k, 3) * 1.2;
      put(x, g - 1, z, 1.1, h + 1, 1.1, st[k % 3]);
      if (k % 3) {
        const b = ((k + 0.5) / 14) * 6.283;
        put(Math.cos(b) * 8, g + h, Math.sin(b) * 8, 2.2, 0.6, 2.2, st[(k + 1) % 3]);
      }
    }
    put(0, base - 0.5, 0, 2.6, 1.3, 1.5, st[2]);
    put(3, y(3, 1) - 1, 1, 1.4, 5.6, 1.4, st[0]);
    put(-3, y(-3, 1) - 1, 1, 1.4, 5.6, 1.4, st[1]);
    put(0, base + 4.4, 1, 8, 0.8, 1.6, st[2]);
  }
  if (kind === 'tree') {
    for (let k = 0; k < 12; k++) {
      const w = 5.2 - k * 0.24;
      put(Math.sin(k * 0.5) * 0.4, base - 1 + k * 1.5, 0, w, 1.52, w, k % 2 ? '#6b4a30' : '#775438');
    }
    for (let k = 0; k < 9; k++) {
      const a = k * 0.7;
      put(
        Math.cos(a) * 3.6,
        y(Math.cos(a) * 3.6, Math.sin(a) * 3.6) - 0.5,
        Math.sin(a) * 3.6,
        1.6,
        1.4 + (k % 3) * 0.7,
        1.6,
        '#5f412a',
      );
    }
    for (let k = 0; k < 46; k++) {
      const a = k * 2.4,
        u = k / 46,
        r = 11.5 * Math.sin(0.6 + u * 2.2),
        s = 5.4 - u * 1.6;
      put(Math.cos(a) * r, base + 13 + u * 13, Math.sin(a) * r, s, 3, s, ['#4f7a34', '#5d8a3c', '#6b9844'][k % 3]);
    }
  }
  if (kind === 'horse') {
    const M = [
      '....................XX..',
      '...................XXXX.',
      '..................XXX.XX',
      'X..XXXXXXXXXXXXXXXXX....',
      '.XXXXXXXXXXXXXXXXXX.....',
      '...XXXXXXXXXXXXXX.......',
      '..XX..XX.....XX.XX......',
      '.XX....XX...XX...XXX....',
      'XX......XX.XX......XX...',
      '.........XXX............',
    ];
    M.forEach((row, j) =>
      [...row].forEach((c, i) => {
        if (c === 'X') {
          const x = (i - 12) * 1.7,
            z = (j - 5) * 1.9;
          put(x, y(x, z) - 0.6, z, 1.75, 1.25, 1.95, '#f4f1e6');
        }
      }),
    );
  }
  if (kind === 'tower') {
    for (let k = 0; k < 13; k++)
      for (let e = 0; e < 14; e++) {
        if (k > 7 && hash2(e, 4) < (k - 7) * 0.17) continue;
        const a = ((e + (k % 2) * 0.5) / 14) * 6.283;
        put(Math.cos(a) * 3.3, base - 1 + k * 1.05, Math.sin(a) * 3.3, 1.55, 1.07, 1.55, st[(k * 3 + e) % 3]);
      }
    for (let k = 0; k < 9; k++) {
      const x = hash2(k, 1) * 16 - 8,
        z = hash2(k, 2) * 16 - 8;
      put(x, y(x, z) - 0.3, z, 1.4, 0.9, 1.1, st[k % 3]);
    }
  }
  if (kind === 'arch') {
    const c =
      icy > 1 ? ['#8cc0dc', '#b4dcf0', '#74aacb'] : icy ? ['#77797b', '#8b8d8e', '#66686b'] : ['#a3603c', '#b8754c', '#94532f'];
    for (let k = 0; k < 19; k++) {
      const a = (k / 18) * Math.PI,
        x = -Math.cos(a) * 9,
        h = Math.sin(a) * 13,
        w = 4.6 - Math.sin(a) * 1.6;
      put(x, base - 2 + h, 0, w, 3.1, w * 0.9, c[k % 3]);
      if (k < 3 || k > 15) put(x * 1.05, base - 4, 0, w + 1.4, 6, w + 1, c[(k + 1) % 3]);
    }
  }
  if (kind === 'barrow') {
    for (let k = 0; k < 6; k++) {
      const r = 9 - k * 1.5;
      put(0, base - 1 + k, 0, r * 2, 1.05, r * 1.7, k % 2 ? '#7f9a48' : '#8ba652');
    }
    put(0, base, 7.6, 3, 2.6, 1.6, '#3a332c');
    put(-1.9, base, 8, 1, 3.1, 1.4, st[0]);
    put(1.9, base, 8, 1, 3.1, 1.4, st[1]);
    put(0, base + 3, 8, 5, 0.8, 1.6, st[2]);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * 6.283,
        x = Math.cos(a) * 12.5,
        z = Math.sin(a) * 12;
      put(x, y(x, z) - 0.5, z, 0.7, 2.6 + (k % 3) * 0.7, 0.7, st[k % 3]);
    }
  }
  if (kind === 'boat') {
    const w = ['#7a5536', '#8a6240', '#6b4a2f'];
    put(0, base - 0.2, 0, 0.8, 0.9, 17, w[2]);
    for (let k = 0; k < 9; k++) {
      const z = -7.6 + k * 1.9,
        r = 3.1 * Math.sin(((k + 1) / 10) * Math.PI);
      for (const e of [-1, 1])
        for (let j = 0; j < 4; j++)
          put(e * (0.5 + r * Math.sin((j + 1) * 0.38)), base + 0.4 + j * 1.05, z, 0.45, 1.15, 0.45, w[(k + j) % 3]);
    }
    for (const e of [-1, 1])
      for (let k = 0; k < 6; k++)
        if (hash2(k, e + 2) > 0.3) put(e * 2.9, base + 1.5 + (k % 2) * 1.1, -5 + k * 1.9, 0.25, 0.7, 2.6, w[k % 3]);
    put(0.6, base + 1, 0, 0.6, 9, 0.6, w[1]);
    put(0.6, base + 7.4, 0, 5.5, 0.4, 0.4, w[0]);
    put(0, base + 3, 8.4, 0.7, 4, 0.7, w[2]);
    put(0, base + 6.6, 8.8, 1.2, 0.9, 1.6, '#b8432f');
  }
  if (kind === 'head') {
    const c = ['#b89468', '#c8a478', '#a88458'];
    put(0, base - 4, 0, 9, 9, 8, c[0]);
    put(0, base + 5, -0.5, 8, 2.6, 7, c[1]);
    put(0, base + 0.6, 4.4, 1.8, 3.4, 1.8, c[1]);
    for (const e of [-1, 1]) {
      put(e * 2.4, base + 3.1, 4.1, 2.2, 0.8, 0.6, c[2]);
      put(e * 2.4, base + 2.2, 3.95, 1.7, 0.5, 0.4, '#6e5438');
      put(e * 4.9, base + 0.5, 0, 1, 3.2, 2, c[2]);
    }
    put(0, base - 0.7, 4.2, 3.4, 0.6, 0.7, c[2]);
    for (let k = 0; k < 7; k++) put(-3.6 + k * 1.2, base + 7.4, -0.2, 0.8, 1.6 + (k % 2), 5.4, k % 2 ? '#3f7f8f' : '#d0a23c');
  }
  if (kind === 'gate') {
    for (const e of [-1, 1]) {
      put(e * 4.6, base - 2, 0, 1.3, 13, 1.3, '#b8382a');
      put(e * 4.6, base - 1.6, 0, 1.9, 2.2, 1.9, '#3a332c');
    }
    put(0, base + 8, 0, 12, 0.9, 1, '#b8382a');
    put(0, base + 10.7, 0, 14.6, 1, 1.7, '#c4402f');
    put(0, base + 11.7, 0, 16.2, 0.5, 2.3, '#2e2a28');
    for (const e of [-1, 1]) put(e * 7.9, base + 12, 0, 1.5, 0.5, 2, '#2e2a28');
    put(0, base + 8.8, 0, 1.4, 1.9, 0.6, '#e0b04a');
    for (let k = 0; k < 6; k++)
      for (const e of [-1, 1]) {
        const z = 4 + k * 3;
        put(e * 3, y(e * 3, z) - 0.3, z, 0.8, 1.9, 0.8, st[k % 3]);
        put(e * 3, y(e * 3, z) + 1.6, z, 1.1, 0.5, 1.1, '#ffd890', { glow: 1 });
      }
  }
  if (kind === 'temple') {
    const c = ['#8d8a72', '#9b987f', '#7a7a62'];
    for (let k = 0; k < 7; k++) {
      const w = 21 - k * 2.7;
      put(0, base - 1.5 + k * 1.9, 0, w, 1.92, w, c[k % 3]);
      for (const e of [-1, 1]) put(e * w * 0.36, base + 0.4 + k * 1.9, w * 0.36, 1.6, 0.6, 1.6, '#5f8a3c');
    }
    for (let k = 0; k < 13; k++) put(0, base - 1.5 + k, 11.2 - k * 0.72, 3.8, 1.02, 1.4, c[(k + 1) % 3]);
    put(0, base + 11.8, 0, 3.6, 3.2, 3.6, c[1]);
    put(0, base + 12, 1.7, 1.4, 2.2, 0.4, '#1f1c18');
    put(0, base + 15, 0, 4.6, 0.7, 4.6, c[2]);
    put(0, base + 15.7, 0, 1, 1.4, 1, '#e0b04a');
  }
  if (kind === 'cairn') {
    for (let k = 0; k < 9; k++) {
      const w = 4.4 - k * 0.42;
      put(hash2(k, 5) * 0.5, base - 0.5 + k * 0.75, hash2(k, 6) * 0.5, w, 0.77, w, st[k % 3]);
    }
    put(0.2, base + 6, 0.2, 0.2, 5, 0.2, '#6b4a2f');
    put(1.2, base + 9.6, 0.2, 1.9, 1.1, 0.08, '#c4402f');
  }
  return mesh(B, 14, 0.06);
}
