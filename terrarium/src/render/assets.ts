import * as THREE from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

const base = import.meta.env.BASE_URL;
export const TEX = ['soil', 'sand', 'gravel', 'rock', 'bark', 'wood', 'drops', 'skin', 'cuticle', 'fittonia', 'soft', 'fern', 'peperomia', 'dead', 'blade'] as const;
export type TexName = (typeof TEX)[number];
export interface Pair { c: THREE.Texture; n: THREE.Texture }

export class Assets {
  tex = {} as Record<TexName, Pair>; private envs = new Map<string, THREE.DataTexture>();
  async load(aniso: number, progress: (f: number) => void) {
    const L = new THREE.TextureLoader(); let done = 0; const total = TEX.length * 2;
    await Promise.all(TEX.flatMap((k) => { this.tex[k] = {} as Pair; return (['c', 'n'] as const).map(async (s) => {
      const t = await L.loadAsync(`${base}textures/${k}_${s}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; if (s === 'c' && k !== 'drops') t.colorSpace = THREE.SRGBColorSpace; this.tex[k][s] = t; progress(++done / total);
    }); }));
  }
  async env(name: string) {
    let t = this.envs.get(name); if (t) return t;
    t = await new EXRLoader().setDataType(THREE.HalfFloatType).loadAsync(`${base}hdri/${name}.exr`) as THREE.DataTexture;
    t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.mapping = THREE.EquirectangularReflectionMapping; t.needsUpdate = true; this.envs.set(name, t); return t;
  }
}
