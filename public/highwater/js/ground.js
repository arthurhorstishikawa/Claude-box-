// How things sit on the ground: soft shade gathered under walls and trees, and the light that windows throw out at night.
// Painted into one small picture of the valley that the ground looks up, and only repainted when something moves or is built.
import { BUILD } from './defs.js';
import { N } from './terrain.js';
import { clamp } from './util.js';
const THREE = window.THREE;

const M = 2; // two dots to a pace, so that shade keeps close to the wall
const FLAT = new Set(['link', 'field', 'bridge', 'dam', 'seawall', 'quarry', 'claypit', 'earthpit', 'fold']),
  BRIGHT = { tavern: 1.2, lighthouse: 1.2, market: 0.7, school: 0.7, healer: 0.8, smithy: 0.9, furnace: 1.1, kiln: 0.9 };

/** Spread a picture softly by `r` dots each way: two passes along and two down, in time that does not grow with r. */
export function soften(a, r, tmp) {
  const w = 2 * r + 1,
    S = Math.sqrt(a.length);
  for (let pass = 0; pass < 2; pass++)
    for (const [from, to, step, line] of [
      [a, tmp, 1, S],
      [tmp, a, S, 1],
    ])
      for (let k = 0; k < S; k++) {
        const o = k * line;
        let sum = 0;
        for (let i = 0; i <= r; i++) sum += from[o + i * step];
        for (let i = 0; i < S; i++) {
          to[o + i * step] = sum / w;
          if (i + r + 1 < S) sum += from[o + (i + r + 1) * step];
          if (i - r >= 0) sum -= from[o + (i - r) * step];
        }
      }
}

export class Ground {
  constructor() {
    this.fit();
  }
  /** A picture as large as the village's land. */
  fit() {
    const S = N * M;
    if (this.tex?.image.width === S) return;
    this.shade = new Float32Array(S * S);
    this.lamp = new Float32Array(S * S);
    this.tmp = new Float32Array(S * S);
    this.data = new Uint8Array(S * S * 4);
    if (this.tex) {
      this.tex.dispose();
      this.tex.image = { data: this.data, width: S, height: S };
    } else this.tex = new THREE.DataTexture(this.data, S, S, THREE.RGBAFormat);
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.key = '';
  }
  /** Repaint if anything has been built, felled or grown since the last look. */
  update(g) {
    let key = g.seed + ':' + (g.land?.open.length || 0) + ':' + g.trees.length;
    for (const b of g.buildings) key += `,${b.id}.${b.x}.${b.z}.${b.w}${b.prog >= 1 ? '' : 'n'}`;
    let up = 0;
    for (const t of g.trees) if (t.alive && !t.dead) up += Math.round(t.size * 3);
    key += ':' + up;
    if (key === this.key) return false;
    this.key = key;
    this.paint(g);
    return true;
  }
  paint(g) {
    const { shade, lamp, tmp, data } = this,
      S = N * M;
    shade.fill(0);
    lamp.fill(0);
    const box = (a, x, z, w, d, v) => {
      for (let j = Math.max(0, Math.round(z * M)); j < Math.min(S, Math.round((z + d) * M)); j++)
        for (let i = Math.max(0, Math.round(x * M)); i < Math.min(S, Math.round((x + w) * M)); i++)
          a[j * S + i] = Math.max(a[j * S + i], v);
    };
    for (const b of g.buildings) {
      if (FLAT.has(b.kind)) continue;
      const up = b.prog >= 1;
      box(shade, b.x, b.z, b.w, b.d, up ? 1 : 0.4 * b.prog);
      const bright = BRIGHT[b.kind] || (BUILD[b.kind]?.house ? 1 : 0);
      if (up && bright) box(lamp, b.x, b.z, b.w, b.d, bright);
    }
    for (const t of g.trees) if (t.alive && !t.dead) box(shade, t.x - 0.25, t.z - 0.25, 1.5, 1.5, 0.75 * clamp(t.size));
    soften(shade, 2, tmp);
    soften(lamp, 4, tmp);
    for (let i = 0; i < S * S; i++) {
      data[i * 4] = clamp(shade[i]) * 255;
      data[i * 4 + 1] = clamp(lamp[i] * 1.6) * 255;
    }
    this.tex.needsUpdate = true;
  }
}
