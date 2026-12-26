import * as THREE from 'three';
import { World } from '../sim/world';
import { Assets } from './assets';
import { Quality } from './quality';
export class CreatureView { group = new THREE.Group(); constructor(public w: World, _a: Assets, _q: Quality) {} update(_dt: number, _al: number, _sp: number, _c: THREE.PerspectiveCamera) {} dispose() {} }
