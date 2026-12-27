/** Mushrooms and eggs. */
import * as THREE from 'three';
import { World } from '../sim/world';
import { AnimalId } from '../sim/species';
import { clamp, hash, smooth } from '../sim/rng';
import { Assets } from './assets';
import { hook } from './shaders';

function mushroom(): THREE.BufferGeometry {
  // profile: stem, gills, cap. Colour and translucency are chosen by height in the shader
  const p: [number, number][] = [[0.001, -0.05], [0.075, -0.05], [0.06, 0.1], [0.045, 0.35], [0.042, 0.6], [0.05, 0.71], [0.2, 0.69], [0.36, 0.61], [0.42, 0.55], [0.43, 0.57], [0.4, 0.68], [0.31, 0.82], [0.18, 0.92], [0.07, 0.96], [0.001, 0.97]];
  const c = new THREE.CatmullRomCurve3(p.map((q) => new THREE.Vector3(q[0], q[1], 0)), false, 'centripetal').getPoints(54).map((v) => new THREE.Vector2(Math.max(0.0005, v.x), v.y)), g = new THREE.LatheGeometry(c, 40), P = g.getAttribute('position'); const n = c.length;
  const prof = new Float32Array(P.count); for (let i = 0; i < P.count; i++) { const f = (i % n) / (n - 1), a = Math.floor(i / n) * (6.28318 / 40); prof[i] = f; if (f > 0.36 && f < 0.62) { const w = 1 + 0.0; P.setXYZ(i, P.getX(i) * w, P.getY(i) + 0.012 * Math.sin(a * 20) * Math.sin((f - 0.36) / 0.26 * 3.14), P.getZ(i) * w); } } g.setAttribute('aF', new THREE.BufferAttribute(prof, 1)); g.computeVertexNormals(); return g;
}
export class LitterView {
  group = new THREE.Group(); private caps: THREE.InstancedMesh; private eggs: THREE.InstancedMesh; private M = new THREE.Matrix4(); private Q = new THREE.Quaternion(); private E = new THREE.Euler(); private S = new THREE.Vector3(); private V = new THREE.Vector3();
  constructor(private w: World, _as: Assets) {
    const cm = hook(new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide }), { key: 'cap', vertPars: 'attribute float aF; varying float vF; varying vec3 vLo;', vert: 'vF=aF; vLo=position;', fragPars: 'varying float vF; varying vec3 vLo;', color: `float ra=atan(vLo.z,vLo.x), rr=length(vLo.xz); float cap=smoothstep(.60,.66,vF); vec3 st=mix(vec3(.42,.26,.14),vec3(.80,.72,.60),smoothstep(0.,.55,vF)); vec3 gl=vec3(.74,.64,.50)*(.62+.38*sin(ra*46.)); vec3 cp=mix(vec3(.60,.36,.17),vec3(.33,.16,.07),smoothstep(.32,.0,rr)); cp*=.88+.2*sin(ra*46.)*smoothstep(.2,.42,rr); vec3 mc=mix(st,gl,smoothstep(.36,.42,vF)); mc=mix(mc,cp,cap); diffuseColor.rgb*=mc*(.85+.3*vnoise(vLo*vec3(14.,4.,14.)));`, sss: 'sssColor=diffuseColor.rgb*vec3(1.2,.95,.7)*.8; sssWrap=.5;' });
    this.caps = new THREE.InstancedMesh(mushroom(), cm, 24); const em = hook(new THREE.MeshPhysicalMaterial({ roughness: 0.25, clearcoat: 0.6 }), { key: 'egg', sss: 'sssColor=diffuseColor.rgb*.7; sssWrap=.7;' }); this.eggs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), em, 400); for (const m of [this.caps, this.eggs]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.group.add(m); }
  }
  update() {
    const { w } = this, col = new THREE.Color(); let n = 0;
    for (const it of w.items) if (it.kind === 'cap' && n < 24) { const g = smooth(0, 3, it.age), old = clamp((it.age - 5) / 6), s = it.len * (0.18 + 0.82 * g) * (0.6 + 0.4 * clamp(it.c / it.c0 * 1.5)), h = (k: number) => hash(it.seed, k); this.E.set((h(0) - 0.5) * 0.5 + old * 0.5, it.rot, (h(1) - 0.5) * 0.5); const wd = (0.5 + 0.5 * smooth(0.3, 1, g)) * (1 - old * 0.3); this.caps.setMatrixAt(n, this.M.compose(this.V.set(it.x, w.ter.top(it.x, it.z) - 0.02, it.z), this.Q.setFromEuler(this.E), this.S.set(s * wd, s, s * wd))); col.setRGB(1 - old * 0.4, 1 - old * 0.5, 1 - old * 0.55); this.caps.setColorAt(n++, col); }
    this.caps.count = n; this.caps.instanceMatrix.needsUpdate = true; if (this.caps.instanceColor) this.caps.instanceColor.needsUpdate = true;
    const R: Partial<Record<AnimalId, [number, number]>> = { springtail: [0.035, 0xe9e2cc], snail: [0.1, 0xf4f1e6], worm: [0.11, 0xb98a3c], spider: [0.06, 0xe8d9b0], centipede: [0.06, 0x7a6a50], woodlouse: [0.05, 0xf0e6c0] }; let k = 0;
    for (const e of w.eggs) { const q0 = R[e.sp]; if (!q0) continue; const [r, c] = q0; for (let i = 0; i < e.k && k < 400; i++) { const a = i * 2.4, q = r * 1.15 * Math.sqrt(i) * 1.1, x = e.x + Math.cos(a) * q, z = e.z + Math.sin(a) * q; this.S.setScalar(r * (0.9 + 0.2 * hash(e.id, i))); if (e.sp === 'worm') this.S.y *= 0.8; const base = e.sp === 'worm' ? e.y : w.ter.top(x, z); this.eggs.setMatrixAt(k, this.M.compose(this.V.set(x, base + r * 0.6, z), this.Q.identity(), this.S)); this.eggs.setColorAt(k++, col.set(c).lerp(new THREE.Color(0x8a7a5a), 0.4 * clamp(1 - e.t / e.total))); } }
    this.eggs.count = k; this.eggs.instanceMatrix.needsUpdate = true; if (this.eggs.instanceColor) this.eggs.instanceColor.needsUpdate = true;
  }
  dispose() { for (const m of [this.caps, this.eggs]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }
}
