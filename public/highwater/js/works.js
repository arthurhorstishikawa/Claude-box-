// Shapes for the electric age and its neighbours: the power station, poles, batteries, the radio mast, the water tower,
// the cold store and the drying racks. Boxes only, in the same form as models.js.
import { hash2 } from './util.js';

const C = {
  log: '#7a5233',
  log2: '#8d6240',
  plank: '#a87d4f',
  plank2: '#b98c5b',
  stone: '#8b8d8c',
  stone2: '#75787a',
  iron: '#4a5056',
  iron2: '#6a7278',
  white: '#efe9da',
  red: '#b8432f',
  teal: '#2f7f7c',
  dark: '#26282b',
  glow: '#ffc36b',
  brick: '#a8583c',
  brick2: '#96492f',
  slate: '#5d6468',
  slate2: '#4f565a',
};
export const POLE_Y = 4.3,
  MAST = 8.6;
const round = (B, x, z, r, y, h, c, f) => {
  B.push(
    [x - r, y, z - r * 0.44, r * 2, h, r * 0.88, c, f],
    [x - r * 0.44, y, z - r, r * 0.88, h + 0.006, r * 2, c, f],
    [x - r * 0.78, y, z - r * 0.78, r * 1.56, h + 0.012, r * 1.56, c, f],
  );
};
const wall = (B, x, y, z, w, h, d, a, b, step = 0.24) => {
  const n = Math.max(1, Math.round(h / step));
  for (let k = 0; k < n; k++) {
    const e = k % 2 ? 0.015 : 0;
    B.push([x - w / 2 + e, y + (k * h) / n, z - d / 2 + e, w - e * 2, h / n, d - e * 2, k % 2 ? a : b]);
  }
};
/** A flat roof with a raised edge. */
const lid = (B, x, y, z, w, d, c = C.slate) => {
  B.push(
    [x - w / 2 - 0.1, y, z - d / 2 - 0.1, w + 0.2, 0.12, d + 0.2, c],
    [x - w / 2, y + 0.12, z - d / 2, w, 0.05, d, C.slate2],
  );
};
/** A lattice of four posts and crossed braces, narrowing as it goes up. */
const lattice = (B, x, z, r0, r1, y0, y1, n, a, b = a, t = 0.09) => {
  for (let k = 0; k < n; k++) {
    const u = k / n,
      y = y0 + (y1 - y0) * u,
      h = (y1 - y0) / n,
      r = r0 + (r1 - r0) * u,
      c = k % 2 ? a : b;
    for (const e of [-1, 1]) for (const g of [-1, 1]) B.push([x + e * r - t / 2, y, z + g * r - t / 2, t, h + 0.02, t, c]);
    for (const e of [-1, 1]) {
      B.push(
        [x - r, y, z + e * r - t * 0.3, r * 2, t * 0.7, t * 0.6, c],
        [x + e * r - t * 0.3, y, z - r, t * 0.6, t * 0.7, r * 2, c],
      );
      for (let j = 1; j < 4; j++) {
        const q = ((j / 4) * 2 - 1) * r * (k % 2 ? 1 : -1);
        B.push(
          [x + q - t * 0.4, y + (h * j) / 4, z + e * r - t * 0.25, t * 0.8, t * 0.8, t * 0.5, c],
          [x + e * r - t * 0.25, y + (h * j) / 4, z + q - t * 0.4, t * 0.5, t * 0.8, t * 0.8, c],
        );
      }
    }
  }
};

export function shape(b, w0, d0, hp) {
  const B = [],
    s = b.id || 1;
  switch (b.kind) {
    case 'plant': {
      // a long brick hall with tall windows, the boiler house behind it, a great chimney, and coal in the yard
      B.push([-2.45, 0, -1.9, 4.9, 0.16, 3.8, C.stone2]);
      wall(B, 0.55, 0.16, 0.45, 3.5, 2.3, 2.2, C.brick, C.brick2);
      lid(B, 0.55, 2.46, 0.45, 3.5, 2.2);
      wall(B, 0.75, 0.16, -1.2, 2.9, 3.1, 1.2, C.brick2, C.brick);
      lid(B, 0.75, 3.26, -1.2, 2.9, 1.2);
      for (let k = 0; k < 5; k++) {
        const x = -0.95 + k * 0.7;
        B.push(
          [x, 0.7, 1.52, 0.4, 1.25, 0.05, C.glow, { glow: b.sails || b.lit > 0.2 ? 1 : 0.25 }],
          [x - 0.06, 1.95, 1.52, 0.52, 0.12, 0.1, C.stone],
          [x - 0.04, 0.6, 1.52, 0.48, 0.1, 0.12, C.stone],
          [x + 0.18, 0.7, 1.56, 0.04, 1.25, 0.03, C.iron],
          [x, 1.25, 1.56, 0.4, 0.04, 0.03, C.iron],
        );
      }
      for (const x of [-1.22, 2.16]) B.push([x, 0.16, 1.5, 0.16, 2.3, 0.1, C.stone]);
      for (let k = 0; k < 4; k++)
        B.push([-0.75 + k * 0.8, 2.6, 0.1, 0.5, 0.3, 0.7, '#7d9aa2'], [-0.79 + k * 0.8, 2.9, 0.06, 0.58, 0.06, 0.78, C.iron]);
      for (let k = 0; k < 3; k++) B.push([-0.2 + k * 0.85, 3.4, -1.35, 0.34, 0.34, 0.34, C.iron2]);
      B.push([-2.25, 0.16, -1.55, 1.0, 0.7, 1.0, C.stone]);
      for (let k = 0; k < 16; k++)
        round(
          B,
          -1.75,
          -1.05,
          0.44 - k * 0.012,
          0.86 + k * 0.41,
          0.42,
          k > 12 ? (k % 2 ? C.white : C.red) : k % 4 === 3 ? C.brick2 : C.brick,
        );
      round(B, -1.75, -1.05, 0.31, 7.42, 0.14, C.stone2);
      B.push([-1.35, 1.6, -1.25, 0.75, 0.45, 0.4, C.brick2]);
      for (let j = 0; j < 5; j++)
        for (let k = 0; k < 9 - j * 2; k++) {
          const a = hash2(k + j * 9, s) * 6.283,
            r = 0.62 * (1 - j * 0.2) * (0.4 + 0.6 * hash2(j, k, s));
          B.push([
            -1.85 + Math.cos(a) * r - 0.14,
            0.14 + j * 0.15,
            0.55 + Math.sin(a) * r - 0.14,
            0.28,
            0.2,
            0.28,
            (j + k) % 2 ? '#26282b' : '#34373c',
          ]);
        }
      for (let k = 0; k < 8; k++)
        B.push([-1.6 + k * 0.13, 0.5 + k * 0.26, -0.1 - k * 0.07, 0.3, 0.09, 0.3, k % 2 ? C.iron : C.iron2]);
      for (const z of [-0.2, 0.25]) B.push([2.3, 0.3, z, 0.16, 0.18, 1.75, '#3f7f8a']);
      B.push([2.24, 0.2, 1.5, 0.28, 0.4, 0.3, C.iron2]);
      for (const x of [0.2, 0.75, 1.3, 1.85])
        B.push(
          [x - 0.03, 2.6, 1.32, 0.06, 0.5, 0.06, C.iron],
          [x - 0.08, 3.08, 1.27, 0.16, 0.12, 0.16, C.white],
          [x - 0.05, 3.2, 1.3, 0.1, 0.08, 0.1, C.teal],
        );
      break;
    }
    case 'pylon': {
      // a tarred pole with two arms; a broken one leans on its stump
      const fell = b.down > 0,
        h = fell ? 1.5 : 4.7;
      B.push([-0.1, 0, -0.1, 0.2, h, 0.2, C.log], [-0.24, 0, -0.24, 0.48, 0.14, 0.48, C.stone2]);
      if (fell) {
        for (let k = 0; k < 7; k++) B.push([-0.08, 1.45 - k * 0.2, 0.1 + k * 0.42, 0.16, 0.2, 0.44, C.log2]);
        B.push([-0.9, 0.25, 2.5, 1.8, 0.09, 0.09, C.log2]);
      } else {
        for (const [y, l] of [
          [4.24, 0.95],
          [3.72, 0.75],
        ]) {
          B.push([-l, y, -0.05, l * 2, 0.1, 0.1, C.log2]);
          for (const e of [-1, 1])
            for (const f of [0.92, 0.45]) B.push([e * l * f - 0.05, y + 0.1, -0.05, 0.1, 0.15, 0.1, '#cfe6e2']);
        }
        B.push([0.1, 2.8, -0.16, 0.3, 0.5, 0.32, C.iron2], [0.14, 3.3, -0.05, 0.08, 0.12, 0.1, '#cfe6e2']);
      }
      break;
    }
    case 'cell': {
      // a brick shed, vents, and a row of lamps that shows how full it is
      B.push([-0.9, 0, -0.8, 1.8, 0.14, 1.6, C.stone2]);
      wall(B, 0, 0.14, 0, 1.55, 1.2, 1.35, C.brick, C.brick2);
      lid(B, 0, 1.34, 0, 1.55, 1.35);
      for (const x of [-0.5, 0, 0.5]) B.push([x - 0.14, 1.5, -0.2, 0.28, 0.22, 0.4, C.iron2]);
      for (const e of [-1, 1])
        for (let k = 0; k < 4; k++) B.push([e > 0 ? 0.77 : -0.81, 0.5 + k * 0.13, -0.35, 0.04, 0.05, 0.7, C.iron]);
      B.push([-0.24, 0.14, 0.66, 0.48, 0.9, 0.06, '#7f8f86'], [0.14, 0.56, 0.72, 0.05, 0.08, 0.03, C.dark]);
      const n = Math.round((b.charge ?? (b.sails ? 1 : 0)) * 4);
      for (let k = 0; k < 4; k++)
        B.push([-0.62, 0.4 + k * 0.18, 0.68, 0.2, 0.12, 0.03, k < n ? '#5fd07a' : '#33413a', { glow: k < n ? 1 : 0 }]);
      break;
    }
    case 'coldstore': {
      // thick white walls, no windows, a heavy door and the machines that carry the heat away
      B.push([-1.4, 0, -1.3, 2.8, 0.16, 2.6, C.stone2]);
      wall(B, 0, 0.16, -0.05, 2.5, 1.75, 2.2, '#e9e6da', '#dfdccf', 0.29);
      lid(B, 0, 1.91, -0.05, 2.5, 2.2);
      for (const x of [-1.27, 1.17]) for (const z of [-1.17, 0.97]) B.push([x, 0.16, z, 0.1, 1.75, 0.1, C.iron2]);
      B.push(
        [-0.62, 0.16, 1.05, 0.9, 1.3, 0.1, '#b9c4c6'],
        [-0.68, 0.16, 1.03, 0.06, 1.36, 0.1, C.iron],
        [0.28, 0.16, 1.03, 0.06, 1.36, 0.1, C.iron],
        [0.1, 0.7, 1.15, 0.08, 0.3, 0.05, C.iron],
        [-0.64, 0.45, 1.15, 0.3, 0.06, 0.03, C.iron],
        [-0.64, 1.1, 1.15, 0.3, 0.06, 0.03, C.iron],
        [0.55, 1.05, 1.06, 0.5, 0.36, 0.03, '#3f8aa0'],
        [0.77, 1.1, 1.09, 0.06, 0.26, 0.02, C.white],
        [0.67, 1.2, 1.09, 0.26, 0.06, 0.02, C.white],
      );
      for (const x of [-0.7, 0.25]) {
        B.push(
          [x, 2.06, -0.65, 0.72, 0.42, 0.72, C.iron2],
          [x + 0.08, 2.48, -0.57, 0.56, 0.05, 0.56, C.dark],
          [x + 0.32, 2.52, -0.57, 0.08, 0.03, 0.56, '#aab2b4'],
          [x + 0.08, 2.52, -0.33, 0.56, 0.03, 0.08, '#aab2b4'],
        );
      }
      B.push(
        [1.25, 0.6, -0.5, 0.08, 1.5, 0.1, '#c98f3a'],
        [0.9, 2.06, -0.5, 0.42, 0.09, 0.1, '#c98f3a'],
        [0.42, 1.55, 1.07, 0.1, 0.1, 0.05, b.cool > 0.35 || b.sails ? '#5fd07a' : '#e05a45', { glow: 1 }],
      );
      break;
    }
    case 'watertower': {
      // staves and hoops on tall braced legs, a pointed cap and the pipe down the middle
      const h = 3.1;
      for (const e of [-1, 1])
        for (const f of [-1, 1]) {
          B.push([e * 0.72 - 0.16, 0, f * 0.72 - 0.16, 0.32, 0.18, 0.32, C.stone2]);
          for (let k = 0; k < 6; k++) {
            const r = 0.72 - k * 0.03;
            B.push([e * r - 0.075, 0.1 + (k * h) / 6, f * r - 0.075, 0.15, h / 6 + 0.02, 0.15, C.log]);
          }
        }
      for (const y of [1.1, 2.15])
        for (const e of [-1, 1])
          B.push([-0.66, y, e * 0.65 - 0.04, 1.32, 0.09, 0.08, C.log2], [e * 0.65 - 0.04, y, -0.66, 0.08, 0.09, 1.32, C.log2]);
      B.push(
        [-0.9, h + 0.08, -0.9, 1.8, 0.12, 1.8, C.plank, { bottom: 1 }],
        [-0.07, 0, -0.07, 0.14, h + 0.1, 0.14, C.iron2],
        [-0.2, 0, -0.2, 0.4, 0.42, 0.4, C.brick],
      );
      for (let k = 0; k < 6; k++) round(B, 0, 0, 0.84, h + 0.2 + k * 0.25, 0.25, k % 2 ? C.plank : C.plank2);
      for (const y of [0.36, 0.86, 1.4]) round(B, 0, 0, 0.865, h + y, 0.06, C.iron);
      for (let k = 0; k < 6; k++) round(B, 0, 0, 0.95 - k * 0.16, h + 1.7 + k * 0.13, 0.14, k % 2 ? '#4d6a62' : '#5b7a72');
      B.push([-0.04, h + 2.45, -0.04, 0.08, 0.26, 0.08, C.iron]);
      for (let k = 0; k < 13; k++) B.push([0.6, 0.2 + k * 0.26, 0.86, 0.3, 0.04, 0.04, C.log2]);
      for (const x of [0.58, 0.88]) B.push([x, 0, 0.86, 0.05, h + 0.4, 0.05, C.log]);
      if (b.iced)
        for (let k = 0; k < 9; k++)
          B.push([
            -0.8 + k * 0.19,
            h - 0.3 - hash2(k, s) * 0.3,
            0.8 - hash2(k, 3) * 0.3,
            0.06,
            0.4 + hash2(k, s) * 0.3,
            0.06,
            '#d9eff7',
          ]);
      break;
    }
    case 'radio': {
      // a tall red and white mast with stays, and the room the voice comes from
      wall(B, -0.38, 0.12, 0.3, 1.05, 1.05, 1.1, C.plank, C.plank2, 0.21);
      B.push([-0.95, 0, -0.3, 1.15, 0.12, 1.2, C.stone2]);
      lid(B, -0.38, 1.17, 0.3, 1.05, 1.1, '#4d6a62');
      B.push([-0.74, 0.5, 0.84, 0.32, 0.34, 0.04, C.glow, { glow: 1 }], [-0.28, 0.12, 0.84, 0.34, 0.78, 0.05, C.red]);
      lattice(B, 0.42, -0.42, 0.3, 0.1, 0.1, MAST - 1.2, 9, C.red, C.white);
      B.push(
        [0.1, 0, -0.74, 0.64, 0.12, 0.64, C.stone],
        [0.39, MAST - 1.2, -0.45, 0.06, 1.2, 0.06, C.iron],
        [0.35, MAST - 0.02, -0.49, 0.14, 0.16, 0.14, '#ff5040', { glow: b.on || b.sails ? 1.6 : 0.1 }],
      );
      for (const [e, f] of [
        [-1, 0.2],
        [0.55, -0.5],
        [0.35, 1.25],
      ])
        for (let k = 0; k < 16; k++) {
          const u = k / 16;
          B.push([
            0.42 + (e - 0.0) * (1 - u) * 0.95 - (e > 0 ? 0 : 0),
            0.05 + u * (MAST - 3),
            -0.42 + (f + 0.42) * (1 - u) * 0.95,
            0.025,
            (MAST - 3) / 16 + 0.02,
            0.025,
            C.iron2,
          ]);
        }
      B.push([0.26, 3.4, -0.2, 0.32, 0.2, 0.3, '#c9ccc6'], [0.2, 3.32, 0.08, 0.44, 0.36, 0.08, '#aab2b4']);
      break; // the siren's horn
    }
    case 'earthpit': {
      // a cut stepped down through turf and topsoil, a heap that grows with the store, a barrow and its plank run
      const S = ['#6b8a42', '#7a5a3c', '#664a32', '#563d2a'],
        n = b.sails ? 3 : b.pile || 0,
        lv = Math.min(4, b.lv || 0);
      B.push([-1.46, 0, -1.46, 2.92, 0.05, 2.92, '#5f4630']);
      for (let r = 0; r < 3; r++) {
        const h = 0.54 - r * 0.17,
          i = r * 0.24,
          c = S[r + 1];
        B.push([-1.46 + i, 0, -1.46 + i, 2.92 - i * 2, h, 0.25, c], [-1.46 + i, 0, -1.21 + i, 0.25, h, 1.5 - i, c]);
      }
      for (let k = 0; k < 9; k++)
        B.push([-1.46 + k * 0.325, 0.54, -1.46, 0.3, 0.05 + hash2(k, s) * 0.05, 0.25, k % 2 ? S[0] : '#5e7c3a']);
      for (let k = 0; k < 4; k++)
        B.push([-1.46, 0.54, -1.2 + k * 0.37, 0.25, 0.05 + hash2(k, s, 4) * 0.05, 0.35, k % 2 ? '#5e7c3a' : S[0]]);
      for (let j = 0; j < n + 1; j++) {
        const R = 0.34 + n * 0.1 - j * 0.15;
        if (R > 0.08)
          for (let k = 0; k < 9 - j; k++) {
            const a = (k / (9 - j)) * 6.283 + j,
              q = R * (0.55 + 0.45 * hash2(k, j, s));
            B.push([
              0.72 + Math.cos(a) * q - 0.17,
              0.03 + j * 0.19,
              0.62 + Math.sin(a) * q - 0.17,
              0.34,
              0.22,
              0.34,
              S[1 + ((k + j) % 3)],
            ]);
          }
        if (R > 0.08) B.push([0.72 - R * 0.6, 0.03 + j * 0.19, 0.62 - R * 0.6, R * 1.2, 0.22, R * 1.2, S[1 + (j % 2)]]);
      }
      for (let k = 0; k < 6; k++) B.push([-0.75 + k * 0.06, 0.05, -0.62 + k * 0.3, 0.3, 0.05, 0.29, k % 2 ? C.plank : C.plank2]);
      B.push(
        [-0.92, 0.2, 0.62, 0.42, 0.22, 0.5, C.plank],
        [-0.87, 0.38, 0.67, 0.32, 0.1, 0.4, S[2]],
        [-0.77, 0.05, 0.46, 0.12, 0.24, 0.2, C.iron],
        [-0.9, 0.24, 1.1, 0.05, 0.05, 0.36, C.log2],
        [-0.55, 0.24, 1.1, 0.05, 0.05, 0.36, C.log2],
      );
      for (const [x, z] of [
        [-0.35, -0.85],
        [0.35, -0.72],
      ])
        B.push(
          [x, 0.1, z, 0.05, 0.72, 0.05, C.plank2],
          [x - 0.08, 0.05, z - 0.01, 0.2, 0.22, 0.06, C.iron],
          [x - 0.06, 0.8, z, 0.17, 0.05, 0.05, C.plank2],
        );
      for (let k = 0; k < lv; k++)
        B.push(
          [1.0, 0.05, -1.05 + k * 0.32, 0.36, 0.3, 0.28, k % 2 ? C.plank : C.plank2],
          [1.03, 0.33, -1.02 + k * 0.32, 0.3, 0.06, 0.22, S[2]],
        );
      break;
    }
    case 'dryer': {
      // three rails under a narrow roof, with the catch hung along them
      const n = b.sails ? 4 : Math.min(4, Math.ceil((b.dried || 0) / 24)),
        wet = b.sails ? 1 : b.hung || 0,
        K = ['#b5533a', '#c98a5b', '#a8462f', '#d0a27a'];
      for (const x of [-1.32, 0, 1.24]) {
        for (const z of [-0.7, 0.62]) B.push([x, 0, z, 0.09, 1.5, 0.09, C.log]);
        B.push([x + 0.02, 1.42, -0.8, 0.07, 0.08, 1.6, C.log2]);
      }
      for (const [j, z] of [-0.55, 0, 0.5].entries())
        for (const y of [0.78, 1.36]) {
          B.push([-1.34, y, z, 2.68, 0.045, 0.045, C.log2]);
          for (let k = 0; k < 13; k++) {
            const at = j * 2 + (y > 1 ? 1 : 0),
              full = at < n + 1 && n,
              fresh = at === 5 && wet > 0.03;
            if (!full && !fresh) continue;
            const h = 0.3 + hash2(k, at, s) * 0.16;
            B.push([-1.24 + k * 0.2, y - h, z - 0.01, 0.11, h, 0.06, fresh ? '#e0b0a0' : K[(k + at) % 4]]);
          }
        }
      for (let k = 0; k < 5; k++)
        if (hash2(k, s, 7) < hp * 1.2)
          B.push(
            [-1.45 + k * 0.58, 1.52, -0.88, 0.57, 0.07, 0.9, k % 2 ? '#c9a455' : '#b78f43', { bottom: 1 }],
            [-1.45 + k * 0.58, 1.5, 0.02, 0.57, 0.07, 0.86, k % 2 ? '#b78f43' : '#c9a455', { bottom: 1 }],
          );
      break;
    }
    default:
      return null;
  }
  return B;
}
