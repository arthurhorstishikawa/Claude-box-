import { World } from '../src/sim/world';
import { On, newAgent } from '../src/sim/agents';
import { ANIMALS, AnimalId } from '../src/sim/species';
import type { ContainerId } from '../src/sim/container';
export const bare = (id: ContainerId = 'tank', seed = 5) => new World(id, seed).setup({ relief: 0.2, wet: 0.7 });
/** Adds one grown animal at an exact place. */
export function put(w: World, sp: AnimalId, x: number, z: number, share = 0.9) { const a = w.addAnimal(sp, x, z, 1)[0]; const was = a.body + a.res; a.body = ANIMALS[sp].mass * share; a.res = a.body * 0.25; w.env.out.c -= a.body + a.res - was; a.x = a.px = x; a.z = a.pz = z; a.y = a.py = w.ter.top(x, z); if (sp !== 'worm') a.on = On.Ground; return a; }
void newAgent;
export function drift(w: World, f: () => void) { const a = w.ledger(); f(); const b = w.ledger(); return { c: Math.abs(b.c - a.c), n: Math.abs(b.n - a.n), w: Math.abs(b.w - a.w), scale: a }; }
