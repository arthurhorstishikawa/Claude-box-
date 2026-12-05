import * as THREE from 'three';
import { AU, KPC, PARSEC } from '../core/constants';
import { V3 } from '../core/vec3';
import { rel } from './units';

const UNITS: { max: number; unit: number; name: string }[] = [
  { max: 0.05 * AU, unit: 1e3, name: 'km' },
  { max: 0.1 * PARSEC, unit: AU, name: 'AU' },
  { max: 1e3 * PARSEC, unit: PARSEC, name: 'pc' },
  { max: 1e3 * KPC, unit: KPC, name: 'kpc' },
  { max: Infinity, unit: 1e3 * KPC, name: 'Mpc' },
];

/**
 * A round grid spacing near `target` metres: 1, 2 or 5 × a power of ten in whichever unit
 * suits the scale (km, AU, pc, kpc, Mpc). Returns the spacing in metres and its label.
 */
export function niceGridStep(target: number): { step: number; label: string } {
  const u = UNITS.find((x) => target < x.max)!;
  const v = target / u.unit;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const m = v / p;
  const n = (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  const num = n >= 1e4 ? n.toLocaleString('en-US') : String(+n.toPrecision(2));
  const ly = u.name === 'pc' ? ` (${+(n * 3.2616).toPrecision(2)} ly)` : '';
  return { step: n * u.unit, label: `${num} ${u.name}${ly}` };
}

/** Lines per side of the centre, and segments per line (for the fade toward the rim). */
const HALF = 12;
const SEG = 24;

/**
 * A reference grid on the orbital plane through the focus (a galaxy's disc, else the ecliptic),
 * with a round spacing that follows the zoom, so distances can be read off at a glance.
 */
export class ScaleGrid {
  object: THREE.LineSegments;
  /** The current spacing, e.g. "2 kpc" (empty while hidden). */
  label = '';
  private pos: Float32Array;
  private col: Float32Array;

  constructor() {
    const lines = 2 * (2 * HALF + 1);
    const verts = lines * SEG * 2;
    this.pos = new Float32Array(verts * 3);
    this.col = new Float32Array(verts * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.object = new THREE.LineSegments(
      geo,
      new THREE.ShaderMaterial({
        uniforms: { uScale: { value: 1 } },
        // Kiloparsec-sized lines put w near 10²¹ and their interpolated colours overflow 32-bit
        // floats (NaN pixels that bloom smears over the screen). Rescaling the homogeneous
        // position by one factor for the whole grid draws the same lines with sane numbers.
        vertexShader: /* glsl */ `
          attribute vec3 color;
          uniform float uScale;
          varying vec3 vColor;
          void main(){
            vColor = color;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0) * uScale;
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          void main(){ gl_FragColor = vec4(vColor, 1.0); }`,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.object.frustumCulled = false;
    this.object.renderOrder = 8;
    this.object.visible = false;
  }

  /** Lay the grid around `center` on the plane with normal `normal`, sized for the camera. */
  update(camPos: V3, center: V3 | null, normal: V3, show: boolean): void {
    this.object.visible = show && !!center;
    if (!this.object.visible || !center) {
      this.label = '';
      return;
    }
    const d = Math.max(camPos.distTo(center), 1);
    const { step, label } = niceGridStep(d / 7);
    this.label = label;
    const n = normal.clone().normalize();
    const ex = V3.perpendicular(n).normalize();
    const ey = n.cross(ex).normalize();
    const R = HALF * step;
    const tmp = new THREE.Vector3();
    const p = new V3();
    let k = 0;
    const put = (a: number, b: number, bright: number) => {
      p.copy(center).addScaled(ex, a).addScaled(ey, b);
      rel(p, camPos, tmp);
      // Fade toward the rim so the grid has no hard edge.
      const r = Math.hypot(a, b) / R;
      const f = bright * Math.max(0, 1 - r * r);
      this.pos[k * 3] = tmp.x;
      this.pos[k * 3 + 1] = tmp.y;
      this.pos[k * 3 + 2] = tmp.z;
      this.col[k * 3] = 0.38 * f;
      this.col[k * 3 + 1] = 0.55 * f;
      this.col[k * 3 + 2] = 0.8 * f;
      k++;
    };
    for (let i = -HALF; i <= HALF; i++) {
      // The two lines through the centre are brighter.
      const bright = i === 0 ? 0.9 : 0.45;
      for (let s = 0; s < SEG; s++) {
        const t0 = -R + (2 * R * s) / SEG,
          t1 = -R + (2 * R * (s + 1)) / SEG;
        put(i * step, t0, bright);
        put(i * step, t1, bright);
        put(t0, i * step, bright);
        put(t1, i * step, bright);
      }
    }
    (this.object.material as THREE.ShaderMaterial).uniforms.uScale.value = 1 / d;
    const g = this.object.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }

  dispose(): void {
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
  }
}
