// Voxel models, each a list of boxes merged into one geometry with baked vertex colours.
import { hash2 } from './util.js';
const THREE = window.THREE;

const col = new THREE.Color();
const FACES = [
  [1, 0, 0, [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], 0.86],
  [-1, 0, 0, [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], 0.82],
  [0, 1, 0, [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], 1],
  [0, -1, 0, [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], 0.55],
  [0, 0, 1, [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], 0.92],
  [0, 0, -1, [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], 0.78],
];

/** Boxes: [x, y, z, w, h, d, colour, flags]. flags.glow marks lit windows; flags.bottom keeps the underside. */
export function mesh(boxes, seed = 1, jitter = 0.07) {
  const pos = [], nor = [], colr = [], glow = [], ind = [];
  boxes.forEach((b, n) => {
    const [x, y, z, w, h, d, c, f] = b;
    col.set(c); const j = 1 + (hash2(n, seed, 5) - 0.5) * 2 * jitter;
    for (const [nx, ny, nz, q, sh] of FACES) {
      if (ny === -1 && !(f && f.bottom)) continue;
      const o = pos.length / 3;
      for (const [a, e, g] of q) {
        pos.push(x + a * w, y + e * h, z + g * d); nor.push(nx, ny, nz);
        const ao = (ny === 0 && e === 0 ? 0.84 : 1) * sh * j;
        colr.push(col.r * ao, col.g * ao, col.b * ao); glow.push(f && f.glow ? f.glow : 0);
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
  log: '#7a5233', log2: '#8d6240', plank: '#a87d4f', plank2: '#b98c5b', thatch: '#c9a455', thatch2: '#b78f43', stone: '#8b8d8c', stone2: '#75787a',
  hide: '#d8c4a0', hide2: '#c2a67c', red: '#b8432f', teal: '#2f7f7c', dark: '#3a2a20', rope: '#cbb58a', glow: '#ffc36b', soil: '#5a4030', soil2: '#6b4c37', white: '#efe9da', green: '#5f8a3a',
};

let shabby = 1, seed0 = 1; // wall soundness of the building being modelled: weak walls show gaps

function frame(w, d, h, o, wall, wall2, B) {
  // planked walls made of horizontal logs
  const x0 = -w / 2, z0 = -d / 2, t = 0.18, n = Math.round(h / 0.3);
  for (let k = 0; k < n; k++) {
    const y = o + k * (h / n), c = k % 2 ? wall : wall2, e = k % 2 ? 0.1 : 0;
    if (shabby < 0.97) { // broken courses: short boards, with holes where the storm got in
      const m = Math.max(2, Math.round(w / 0.5)), keep = q => hash2(q + k * 17, seed0, 12) < 0.25 + shabby * 0.85;
      for (let q = 0; q < m; q++) { const x = x0 + q * w / m; if (keep(q)) B.push([x, y, z0, w / m, h / n, t, c]); if (keep(q + 40) && !(y < o + 1.05 && Math.abs(x + w / m / 2) < 0.4)) B.push([x, y, z0 + d - t, w / m, h / n, t, c]); }
      const v = Math.max(2, Math.round(d / 0.5)); for (let q = 0; q < v; q++) for (const r of [0, 1]) if (keep(q + 80 + r * 30)) B.push([r ? x0 + w - t : x0, y, z0 + q * d / v, t, h / n, d / v, c]);
      continue;
    }
    B.push([x0 - e, y, z0, w + 2 * e, h / n, t, c], [x0, y, z0 - e, t, h / n, d + 2 * e, c], [x0 + w - t, y, z0 - e, t, h / n, d + 2 * e, c]);
    if (y < o + 1.05) { const s = (w - 0.62) / 2; B.push([x0 - e, y, z0 + d - t, s + e, h / n, t, c], [x0 + s + 0.62, y, z0 + d - t, s + e, h / n, t, c]); }
    else B.push([x0 - e, y, z0 + d - t, w + 2 * e, h / n, t, c]);
  }
  B.push([-0.31, o, z0 + d - 0.12, 0.62, 1.0, 0.06, C.dark]);
}

export const MILL_Y = 3.5;
/** Four lattice sails around the shaft, in the mill's own space. Torn sails lose their cloth. */
function sails(hp, B, y = MILL_Y, z = 1.36, furl = false) {
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const box = (u, v, w, h, zz, dz, c) => { // u along the arm, v across it
      const x0 = dx ? (dx > 0 ? u : -u - w) : dy > 0 ? -v - h : v, y0 = dy ? (dy > 0 ? u : -u - w) : dx > 0 ? v : -v - h; B.push([x0, y + y0, z + zz, dx ? w : h, dx ? h : w, dz, c]);
    };
    box(0.1, -0.05, 2.25, 0.1, 0, 0.1, C.log); for (let k = 0; k < 5; k++) { box(0.55 + k * 0.4, 0.05, 0.05, 0.46, 0.02, 0.05, C.log2); if (hash2(k + dx * 5, dy + 3, 4) < hp * 1.1) box(0.55 + k * 0.4, furl ? 0.05 : 0.07, 0.36, furl ? 0.1 : 0.42, 0.04, furl ? 0.12 : 0.03, k % 2 ? '#e8dfc6' : C.white); }
  }
  B.push([-0.16, y - 0.16, z - 0.04, 0.32, 0.32, 0.2, C.dark]);
}
/** The turning part on its own, centred on the shaft. */
export function rotor(b) { const B = []; sails(b.roof ?? 1, B, 0, 0, b.furl); return mesh(B, b.id); }

/** A stepped gable roof of thatch blocks; `hp` drops blocks so damage can be seen. */
function gable(w, d, o, hp, c1, c2, B, seed, step = 0.24, over = 0.28) {
  const rows = Math.ceil((d / 2 + over) / 0.36), blocks = Math.ceil((w + over * 2) / 0.5), bw = (w + over * 2) / blocks;
  for (let r = 0; r < rows; r++) for (const s of [-1, 1]) for (let k = 0; k < blocks; k++) {
    const q = hash2(k + r * 13 + (s > 0 ? 71 : 0), seed, 9);
    if (q > hp * 1.12) continue;
    const zz = d / 2 + over - r * 0.36;
    B.push([-w / 2 - over + k * bw, o + r * step - q * 0.03, s > 0 ? zz - 0.38 : -zz, bw, step + 0.06, 0.38, q > 0.5 ? c1 : c2]);
  }
  const top = o + rows * step;
  for (let k = 0; k < blocks; k++) if (hash2(k, seed, 3) < hp * 1.2) B.push([-w / 2 - over + k * bw, top - 0.05, -0.2, bw, 0.18, 0.4, c2]);
  // gable ends
  for (let r = 0; r < rows - 1; r++) { const hw = d / 2 - r * 0.36 - 0.1; if (hw > 0.1) for (const s of [-1, 1]) B.push([s > 0 ? w / 2 - 0.16 : -w / 2, o + r * step, -hw, 0.16, step, hw * 2, C.plank2]); }
  return top;
}

function windows(w, d, o, B) {
  for (const s of [-1, 1]) B.push([s * (w / 2) - (s > 0 ? 0.02 : 0.04), o + 0.5, -0.25, 0.06, 0.4, 0.5, C.glow, { glow: 1 }]);
  B.push([w * 0.24, o + 0.5, d / 2 - 0.02, 0.36, 0.36, 0.05, C.glow, { glow: 1 }]);
}

/** Ground level of the top storey: stilts first, then any floors added beneath the roof. */
function stilts(b, B) {
  const o = legs(b, B), n = Math.min(b.lv || 0, 14);
  if (b.foot) B.push([-b.w / 2 + 0.05, -0.3, -b.d / 2 + 0.05, b.w - 0.1, 0.4, b.d - 0.1, C.stone2]);
  if (!n || b.kind === 'quarry') return o;
  const [w, d] = { hut: [2.5, 2.3], longhouse: [4.5, 2.4], store: [2.4, 2.2], weaver: [2.4, 1.4], fisher: [1.6, 1.4], lumber: [1.75, 1.6] }[b.kind] || [b.w - 0.5, b.d - 0.7];
  for (let k = 0; k < n; k++) {
    const y = o + k * STOREY, stone = k < n - 1 || n > 2;
    B.push([-w / 2, y, -d / 2, w, STOREY - 0.14, d, stone ? (k % 2 ? C.stone : C.stone2) : C.plank], [-w / 2 - 0.09, y + STOREY - 0.14, -d / 2 - 0.09, w + 0.18, 0.14, d + 0.18, C.log2]);
    for (const x of [-w / 2 - 0.03, w / 2 - 0.13]) for (const z of [-d / 2 - 0.03, d / 2 - 0.13]) B.push([x, y, z, 0.16, STOREY - 0.14, 0.16, C.log]);
    const m = Math.max(1, Math.round(w / 1.1));
    for (let q = 0; q < m; q++) { const x = -w / 2 + (q + 0.5) * w / m - 0.16; if (k || q) for (const z of [d / 2 - 0.02, -d / 2 - 0.03]) B.push([x, y + 0.38, z, 0.32, 0.36, 0.05, C.glow, { glow: 1 }]); }
    if (!k) B.push([-w / 2 + w / m / 2 - 0.28, y, d / 2 - 0.02, 0.56, 0.86, 0.06, C.dark]);
  }
  return o + n * STOREY;
}
export const STOREY = 1.1;
function legs(b, B) {
  if (!b.stilts) return 0.12;
  const w = b.w - 0.3, d = b.d - 0.3, h = 1.25;
  for (const x of [-w / 2, -0.1, w / 2 - 0.2]) for (const z of [-d / 2, d / 2 - 0.2]) B.push([x, -0.4, z, 0.2, h + 0.4, 0.2, C.log]);
  B.push([-w / 2 - 0.1, h - 0.14, -d / 2 - 0.1, w + 0.2, 0.16, d + 0.2, C.plank, { bottom: 1 }]);
  for (let k = 0; k < 4; k++) B.push([-0.35, k * 0.3, d / 2 + 0.75 - k * 0.18, 0.7, 0.12, 0.2, C.plank2]); // steps
  return h;
}
function ropes(b, w, d, top, B) {
  if (!b.brace) return;
  for (const x of [-w * 0.32, w * 0.32]) {
    for (let k = 0; k < 7; k++) for (const s of [-1, 1]) { const u = k / 6; B.push([x, top * (1 - u * 0.92) + 0.1, s * (0.1 + u * (d / 2 + 0.55)) - 0.05, 0.08, 0.26, 0.1, C.rope]); }
    for (const s of [-1, 1]) B.push([x - 0.08, 0, s * (d / 2 + 0.62) - 0.12, 0.24, 0.26, 0.24, C.stone]);
  }
}

export function building(b) {
  const B = [], hp = b.kind === 'bridge' ? b.hp : b.roof ?? b.hp, s = b.id || 1, P = b.prog; shabby = b.wall ?? 1; seed0 = s;
  const rotated = b.rot % 2 === 1, w0 = rotated ? b.d : b.w, d0 = rotated ? b.w : b.d;
  const q = { ...b, w: w0, d: d0 };
  if (P < 1 && b.kind !== 'field' && b.kind !== 'bridge') {
    // scaffolding that fills in as people work
    const w = w0 - 0.4, d = d0 - 0.4, h = 1.9 * P;
    B.push([-w / 2, 0, -d / 2, w, 0.1, d, C.soil2]);
    for (const x of [-w / 2, w / 2 - 0.12]) for (const z of [-d / 2, d / 2 - 0.12]) B.push([x, 0, z, 0.12, 2, 0.12, C.log2]);
    const n = Math.floor(h / 0.3); for (let k = 0; k < n; k++) { B.push([-w / 2, 0.1 + k * 0.3, -d / 2, w, 0.26, 0.14, C.plank], [-w / 2, 0.1 + k * 0.3, -d / 2, 0.14, 0.26, d, C.plank2]); }
    for (let k = 0; k < 5; k++) B.push([w * 0.05 + (k % 3) * 0.2, 0.1 + ((k / 3) | 0) * 0.16, d * 0.05, 0.16, 0.14, 1, C.log2]);
    return mesh(B, s);
  }
  switch (b.kind) {
    case 'hearth': {
      for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283; B.push([Math.cos(a) * 0.72 - 0.15, 0, Math.sin(a) * 0.72 - 0.15 + 0.35, 0.3, 0.26, 0.3, k % 2 ? C.stone : C.stone2]); }
      B.push([-0.45, 0.05, 0.27, 0.9, 0.16, 0.18, C.dark], [-0.1, 0.12, -0.05, 0.18, 0.16, 0.85, C.log]);
      // carved totem with a storm-bird
      B.push([-0.25, 0, -1.25, 0.5, 0.7, 0.5, C.log], [-0.22, 0.7, -1.22, 0.44, 0.55, 0.44, C.teal], [-0.3, 1.25, -1.28, 0.6, 0.5, 0.56, C.log2], [-0.2, 1.4, -0.74, 0.12, 0.14, 0.06, C.white], [0.08, 1.4, -0.74, 0.12, 0.14, 0.06, C.white], [-0.22, 1.75, -1.22, 0.44, 0.45, 0.44, C.red], [-0.26, 2.2, -1.25, 0.52, 0.5, 0.5, C.white], [-0.09, 2.32, -0.78, 0.18, 0.16, 0.24, C.thatch], [-1.0, 1.9, -1.1, 0.75, 0.16, 0.24, C.teal], [0.25, 1.9, -1.1, 0.75, 0.16, 0.24, C.teal], [-1.2, 2.04, -1.08, 0.5, 0.14, 0.2, C.white], [0.7, 2.04, -1.08, 0.5, 0.14, 0.2, C.white], [-0.12, 2.7, -1.1, 0.24, 0.22, 0.2, C.red]);
      // storm bell
      B.push([0.95, 0, -0.95, 0.14, 1.5, 0.14, C.log], [0.95, 1.4, -0.95, 0.14, 0.12, 0.8, C.log], [0.88, 1.02, -0.5, 0.28, 0.3, 0.28, '#c98f3a'], [0.84, 0.94, -0.54, 0.36, 0.1, 0.36, '#dca548']);
      for (const x of [-1.25, 0.9]) B.push([x, 0, 0.7, 0.35, 0.28, 0.7, C.log2]);
      break;
    }
    case 'tent': {
      const o = stilts(q, B), n = 7;
      for (let k = 0; k < n; k++) for (const e of [-1, 1]) { if (hash2(k * 2 + (e > 0), s, 4) > hp * 1.15) continue; const u = k / n; B.push([-0.85, o + u * 1.5, e > 0 ? 0.84 - u * 0.84 - 0.14 : -0.84 + u * 0.84, 1.7, 0.24, 0.16, k === 2 ? C.red : k % 2 ? C.hide : C.hide2]); }
      for (const x of [-0.95, 0.82]) B.push([x, o, -0.06, 0.12, 1.85, 0.12, C.log]);
      B.push([-0.95, o + 1.6, -0.06, 1.9, 0.1, 0.12, C.log], [0.75, o, -0.28, 0.06, 0.9, 0.5, C.glow, { glow: 0.8 }]);
      ropes(q, 1.8, 1.6, o + 1.6, B); break;
    }
    case 'hut': {
      const o = stilts(q, B), w = 2.5, d = 2.3;
      B.push([-w / 2 - 0.06, o - 0.12, -d / 2 - 0.06, w + 0.12, 0.22, d + 0.12, C.stone]);
      frame(w, d, 1.35, o + 0.06, C.log, C.log2, B); windows(w, d, o, B);
      const t = gable(w, d, o + 1.36, hp, C.thatch, C.thatch2, B, s, 0.27);
      B.push([w * 0.22, o + 1.5, -0.55, 0.36, t - o - 1.0, 0.36, C.stone2]); ropes(q, w, d, t, B); break;
    }
    case 'longhouse': {
      const o = stilts(q, B), w = 4.5, d = 2.4;
      B.push([-w / 2 - 0.08, o - 0.12, -d / 2 - 0.08, w + 0.16, 0.42, d + 0.16, C.stone]);
      frame(w, d, 1.5, o + 0.2, C.log, C.plank, B); windows(w, d, o + 0.2, B);
      B.push([-w * 0.3, o + 0.7, d / 2 - 0.02, 0.4, 0.4, 0.05, C.glow, { glow: 1 }]);
      const t = gable(w, d, o + 1.7, hp, '#a8894e', '#8f7440', B, s, 0.3, 0.34);
      for (const x of [-w / 2 - 0.36, w / 2 + 0.18]) B.push([x, t - 0.1, -0.1, 0.18, 0.62, 0.2, C.red], [x, t + 0.36, 0.02, 0.18, 0.18, 0.36, C.red]);
      for (let k = 0; k < 4; k++) B.push([-1.6 + k * 0.9, o + 1.2, d / 2 + 0.02, 0.34, 0.34, 0.06, k % 2 ? C.teal : C.red]);
      ropes(q, w, d, t, B); break;
    }
    case 'store': {
      const o = stilts(q, B), w = 2.4, d = 2.2;
      B.push([-w / 2 - 0.05, o - 0.1, -d / 2 - 0.05, w + 0.1, 0.3, d + 0.1, C.stone2]);
      frame(w, d, 1.5, o + 0.1, C.plank, C.plank2, B);
      const t = gable(w, d, o + 1.6, hp, '#7f6a4a', '#6d5a3f', B, s, 0.22);
      for (const [x, z, c] of [[-1.35, 1.0, C.hide], [-1.0, 1.25, C.hide2], [1.05, 1.1, C.log2]]) B.push([x, 0, z, 0.36, 0.42, 0.36, c]);
      ropes(q, w, d, t, B); break;
    }
    case 'field': {
      const g = P < 1 ? P : 1;
      for (let k = 0; k < 8; k++) if (k / 8 <= g) B.push([-1.92, 0, -1.9 + k * 0.48, 3.84, k % 2 ? 0.05 : 0.13, 0.44, k % 2 ? C.soil : C.soil2]);
      for (const x of [-2, 1.9]) for (let k = 0; k < 5; k++) B.push([x, 0, -2 + k * 0.97, 0.1, 0.42, 0.1, C.log2]);
      if (b.mats) for (let k = 0; k < 4; k++) { B.push([-1.95, 0.95, -1.9 + k * 0.97, 3.9, 0.05, 0.62, k % 2 ? C.hide : '#c7b98f', { bottom: 1 }]); for (const x of [-1.95, 1.85]) B.push([x, 0, -1.62 + k * 0.97, 0.1, 0.95, 0.1, C.log]); }
      break;
    }
    case 'lumber': {
      const o = stilts(q, B);
      for (const x of [-0.85, 0.7]) for (const z of [-0.85, 0.35]) B.push([x, o, z, 0.14, z < 0 ? 1.5 : 1.2, 0.14, C.log]);
      for (let k = 0; k < 5; k++) if (hash2(k, s, 2) < hp * 1.15) B.push([-0.98, o + 1.5 - k * 0.09, -1 + k * 0.32, 1.9, 0.12, 0.34, k % 2 ? C.thatch : C.thatch2]);
      for (let k = 0; k < 6; k++) B.push([-0.75 + (k % 3) * 0.24, o + ((k / 3) | 0) * 0.2, -0.8, 0.2, 0.19, 1.15, k % 2 ? C.log : C.log2]);
      B.push([0.25, 0, 0.55, 0.36, 0.34, 0.36, C.log], [0.38, 0.34, 0.7, 0.06, 0.4, 0.06, C.plank2], [0.3, 0.6, 0.68, 0.24, 0.14, 0.08, C.stone]);
      ropes(q, 1.7, 1.4, o + 1.4, B); break;
    }
    case 'fisher': {
      const o = stilts(q, B);
      frame(1.6, 1.4, 1.1, o, C.plank, C.log2, B); const t = gable(1.6, 1.4, o + 1.1, hp, C.thatch, C.thatch2, B, s, 0.24, 0.2);
      B.push([-0.95, 0, 0.85, 0.08, 1.1, 0.08, C.log], [0.8, 0, 0.85, 0.08, 1.1, 0.08, C.log], [-0.95, 1.02, 0.85, 1.83, 0.06, 0.06, C.rope]);
      for (let k = 0; k < 5; k++) B.push([-0.75 + k * 0.33, 0.7, 0.85, 0.1, 0.32, 0.05, '#8fb3bd']);
      ropes(q, 1.6, 1.4, t, B); break;
    }
    case 'quarry': {
      B.push([-1.35, 0, -1.35, 2.7, 0.08, 2.7, '#7d7a72']);
      const st = [[-1.2, -1.2, 0.9, 0.8], [-0.2, -1.3, 0.7, 0.5], [0.6, -1.1, 0.6, 0.9], [-1.25, -0.2, 0.6, 0.45], [0.75, 0.4, 0.5, 0.4]];
      for (const [x, z, w, h] of st) B.push([x, 0, z, w, h, w, hash2(x * 9, s) > 0.5 ? C.stone : C.stone2]);
      for (const x of [-0.5, 0.35]) B.push([x, 0, -0.1, 0.14, 1.9, 0.14, C.log]);
      B.push([-0.6, 1.8, -0.1, 1.2, 0.14, 0.14, C.log2], [-0.06, 0.75, -0.06, 0.05, 1.05, 0.05, C.rope], [-0.22, 0.45, -0.2, 0.36, 0.3, 0.36, C.stone]);
      break;
    }
    case 'weaver': {
      const o = stilts(q, B); frame(2.4, 1.4, 1.2, o, C.plank2, C.plank, B); const t = gable(2.4, 1.4, o + 1.2, hp, '#b59a60', '#a08650', B, s, 0.25, 0.22);
      for (let k = 0; k < 3; k++) B.push([-1.05 + k * 0.75, 0.3 + o, 0.82, 0.5, 0.8, 0.05, [C.red, C.teal, C.white][k]]);
      ropes(q, 2.4, 1.4, t, B); break;
    }
    case 'sky': {
      const h = 3.1; for (const x of [-0.75, 0.6]) for (const z of [-0.75, 0.6]) B.push([x, 0, z, 0.16, h, 0.16, C.log]);
      for (const y of [0.9, 2.0]) B.push([-0.75, y, 0.62, 1.5, 0.1, 0.1, C.log2], [-0.75, y, -0.72, 1.5, 0.1, 0.1, C.log2], [-0.73, y, -0.7, 0.1, 0.1, 1.4, C.log2], [0.64, y, -0.7, 0.1, 0.1, 1.4, C.log2]);
      B.push([-0.95, h, -0.95, 1.9, 0.14, 1.9, C.plank, { bottom: 1 }]);
      for (const z of [-0.95, 0.85]) B.push([-0.95, h + 0.45, z, 1.9, 0.08, 0.08, C.log2]); for (const x of [-0.95, 0.87]) B.push([x, h + 0.45, -0.95, 0.08, 0.08, 1.9, C.log2]);
      for (const x of [-0.95, 0.83]) for (const z of [-0.95, 0.83]) B.push([x, h, z, 0.12, 1.5, 0.12, C.log]);
      for (let k = 0; k < 4; k++) if (hash2(k, s, 6) < hp * 1.2) B.push([-1.05 + k * 0.26, h + 1.5 + k * 0.17, -1.05 + k * 0.26, 2.1 - k * 0.52, 0.2, 2.1 - k * 0.52, k % 2 ? C.thatch2 : C.thatch]);
      B.push([-0.03, h + 2.15, -0.03, 0.06, 0.8, 0.06, C.dark], [-0.03, h + 2.75, -0.03, 0.5, 0.18, 0.05, C.red]);
      for (let k = 0; k < 9; k++) B.push([0.8, 0.2 + k * 0.33, -0.25, 0.06, 0.07, 0.5, C.rope]);
      ropes(q, 1.5, 1.5, h, B); break;
    }
    case 'market': {
      for (const [ox, oz, c1] of [[-1.05, -0.7, C.red], [0.95, -0.7, C.teal], [-1.05, 0.75, C.thatch]]) {
        for (const x of [-0.75, 0.65]) for (const z of [-0.5, 0.4]) B.push([ox + x, 0, oz + z, 0.1, z < 0 ? 1.55 : 1.3, 0.1, C.log]);
        for (let k = 0; k < 6; k++) if (hash2(k + ox * 7, s, 2) < hp * 1.15) B.push([ox - 0.85 + k * 0.28, 1.4, oz - 0.6, 0.28, 0.08, 1.15, k % 2 ? c1 : C.white, { bottom: 1 }]);
        B.push([ox - 0.7, 0, oz - 0.1, 1.4, 0.6, 0.45, C.plank]);
        for (let k = 0; k < 3; k++) B.push([ox - 0.6 + k * 0.45, 0.6, oz - 0.02, 0.28, 0.2, 0.28, [C.thatch, C.green, C.hide][(k + (ox > 0 ? 1 : 0)) % 3]]);
      }
      B.push([1.2, 0, 0.5, 0.5, 0.5, 0.5, C.log2], [0.7, 0, 0.8, 0.4, 0.36, 0.4, C.hide2]); break;
    }
    case 'well': {
      for (const [x, z, w, d] of [[-0.45, -0.45, 0.9, 0.18], [-0.45, 0.27, 0.9, 0.18], [-0.45, -0.3, 0.18, 0.6], [0.27, -0.3, 0.18, 0.6]]) B.push([x, 0, z, w, 0.5, d, C.stone]);
      B.push([-0.28, 0.1, -0.28, 0.56, 0.08, 0.56, '#2c5f70'], [-0.42, 0.5, -0.05, 0.1, 0.8, 0.1, C.log], [0.32, 0.5, -0.05, 0.1, 0.8, 0.1, C.log], [-0.55, 1.25, -0.4, 1.1, 0.12, 0.8, C.thatch2], [-0.42, 1.37, -0.22, 0.84, 0.12, 0.44, C.thatch]); break;
    }
    case 'cistern': {
      for (const [x, z, w, d] of [[-0.95, -0.95, 1.9, 0.24], [-0.95, 0.71, 1.9, 0.24], [-0.95, -0.71, 0.24, 1.42], [0.71, -0.71, 0.24, 1.42]]) B.push([x, 0, z, w, 0.8, d, C.stone], [x - 0.04, 0.8, z - 0.04, w + 0.08, 0.12, d + 0.08, C.stone2]);
      B.push([-0.72, 0.1, -0.72, 1.44, 0.1 + 0.52 * (b.water ?? 0.7), 1.44, '#2f7285']);
      for (const x of [-0.9, 0.78]) B.push([x, 0.9, -0.86, 0.12, 1.0, 0.12, C.log]);
      B.push([-1.0, 1.86, -0.98, 2, 0.1, 0.5, C.plank, { bottom: 1 }], [-1.0, 1.72, -0.5, 2, 0.1, 0.42, C.plank2, { bottom: 1 }], [0.45, 0.9, 0.62, 0.26, 0.26, 0.26, C.log2]); break; // a little roof that tips the rain in
    }
    case 'cellar': {
      B.push([-0.98, 0, -0.98, 1.96, 0.34, 1.96, '#6f8a45'], [-0.82, 0.34, -0.9, 1.64, 0.3, 1.5, '#7c994c'], [-0.6, 0.64, -0.8, 1.2, 0.2, 1.1, '#86a453']);
      for (const x of [-0.62, 0.44]) B.push([x, 0, 0.5, 0.18, 0.86, 0.5, C.stone]); B.push([-0.62, 0.8, 0.46, 1.24, 0.16, 0.56, C.stone2], [-0.44, 0, 0.74, 0.88, 0.8, 0.08, C.plank2], [-0.03, 0.02, 0.82, 0.05, 0.76, 0.03, C.dark], [-0.3, 0.4, 0.82, 0.14, 0.06, 0.05, C.rope], [0.16, 0.4, 0.82, 0.14, 0.06, 0.05, C.rope], [0.5, 0.84, -0.3, 0.16, 0.5, 0.16, C.stone2]); break;
    }
    case 'mill': {
      const o = 0.1, n = 7, hh = 0.52; B.push([-1.3, -0.1, -1.3, 2.6, 0.3, 2.6, C.stone2]);
      for (let k = 0; k < n; k++) { const w = 2.2 - k * 0.15; B.push([-w / 2, o + k * hh, -w / 2, w, hh, w, k < 2 ? (k ? C.stone : C.stone2) : k % 2 ? '#dccfb2' : '#cfc09f']); }
      B.push([-0.31, o, 1.06, 0.62, 1.0, 0.08, C.dark], [0.42, o + 1.5, 0.84, 0.3, 0.34, 0.1, C.glow, { glow: 1 }], [-0.7, o + 2.6, 0.72, 0.28, 0.32, 0.06, C.glow, { glow: 1 }]);
      const t = o + n * hh; for (let k = 0; k < 4; k++) if (hash2(k, s, 5) < hp * 1.2) B.push([-0.78 + k * 0.17, t + k * 0.22, -0.8 + k * 0.1, 1.56 - k * 0.34, 0.24, 1.6 - k * 0.2, k % 2 ? C.thatch2 : C.thatch]);
      B.push([-0.1, MILL_Y - 0.1, 0.5, 0.2, 0.2, 0.85, C.log], [-1.1, 0.2, 1.0, 0.4, 0.42, 0.36, C.hide], [-1.15, 0.2, 0.6, 0.36, 0.36, 0.36, C.hide2]);
      if (b.sails) sails(1, B); ropes(q, 1.5, 1.5, t, B); break;
    }
    case 'healer': {
      const o = stilts(q, B); B.push([-1.25, o - 0.12, -1.15, 2.5, 0.24, 2.3, C.stone]);
      frame(2.3, 2.1, 1.3, o + 0.06, '#d9ccb0', '#cdbf9f', B); windows(2.3, 2.1, o, B); const t = gable(2.3, 2.1, o + 1.36, hp, '#6f8f5a', '#5f7d4c', B, s, 0.26);
      for (let k = 0; k < 5; k++) B.push([-1.35 + k * 0.28, 0, 1.2, 0.2, 0.24 + (k % 2) * 0.12, 0.2, k % 2 ? C.green : '#a76bb0']);
      ropes(q, 2.3, 2.1, t, B); break;
    }
    case 'bridge': {
      const w = b.w, n = Math.max(2, Math.round(w * 2 * Math.min(1, P)));
      for (let k = 0; k < n; k++) if (hash2(k, s, 8) < hp * 1.3) B.push([-w / 2 + k * 0.5, -0.16, -0.95, 0.44, 0.16, 1.9, k % 2 ? C.plank : C.plank2, { bottom: 1 }]);
      for (let k = 0; k <= w; k += 3) for (const z of [-1, 0.84]) B.push([-w / 2 + k - 0.08, -3, z, 0.2, 3.7, 0.2, C.log]);
      for (const z of [-0.98, 0.88]) B.push([-w / 2, 0.55, z, w * Math.min(1, P), 0.1, 0.1, C.log2]);
      break;
    }
  }
  return mesh(B, s);
}

export function trees() {
  const t = '#6d4a30', L = ['#ffffff', '#ececec', '#dadada'];
  // leaves are near-white so each tree and season can tint them
  const broad = mesh([[-0.14, 0, -0.14, 0.28, 1.3, 0.28, t], [-0.75, 1.0, -0.7, 1.5, 0.75, 1.4, L[1]], [-0.95, 1.35, -0.45, 1.9, 0.7, 0.95, L[2]], [-0.5, 1.2, -0.95, 1.0, 0.8, 1.9, L[1]], [-0.62, 1.75, -0.62, 1.24, 0.6, 1.24, L[0]], [-0.32, 2.3, -0.36, 0.7, 0.35, 0.7, L[0]]], 2);
  const pine = mesh([[-0.12, 0, -0.12, 0.24, 0.8, 0.24, t], [-0.8, 0.6, -0.8, 1.6, 0.42, 1.6, L[2]], [-0.62, 1.02, -0.62, 1.24, 0.42, 1.24, L[1]], [-0.46, 1.44, -0.46, 0.92, 0.42, 0.92, L[2]], [-0.32, 1.86, -0.32, 0.64, 0.42, 0.64, L[1]], [-0.17, 2.28, -0.17, 0.34, 0.5, 0.34, L[0]]], 3);
  for (const g of [broad, pine]) {
    // mark which vertices are leaf
    const c = g.attributes.color, leaf = new Float32Array(c.count);
    for (let i = 0; i < c.count; i++) leaf[i] = Math.abs(c.getX(i) - c.getZ(i)) < 0.01 ? 1 : 0;
    g.setAttribute('leaf', new THREE.BufferAttribute(leaf, 1));
  }
  return [broad, pine];
}

export const part = (boxes, j = 0.03) => mesh(boxes, 4, j);
