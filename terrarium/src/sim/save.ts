/** Turns a World into plain JSON and back. */
import { World } from './world';
import { ContainerId } from './container';
import { Agent, On } from './agents';

export const SAVE_VERSION = 1;
const ENV_ARRAYS = ['surf', 'top', 'deep', 'detC', 'detN', 'humC', 'humN', 'mic', 'minN', 'moss', 'mossDry', 'aer', 'wallW', 'algae'] as const;
const ENV_NUMBERS = ['vap', 'co2', 'o2', 'tAir', 'tSoil', 'tRoom', 'sun', 'clock'] as const;
const TER_ARRAYS = ['gravel', 'soil', 'sand', 'clay'] as const;

function pack(a: ArrayLike<number>): string { const b = new Uint8Array(Float32Array.from(a).buffer); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); }
function unpack(s: string, into: Float64Array | Float32Array) { const r = atob(s), b = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) b[i] = r.charCodeAt(i); const f = new Float32Array(b.buffer); if (f.length !== into.length) throw new Error('Save does not match this container'); into.set(f); }
const num = (_: string, v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(7) : v);

export function saveWorld(w: World): string {
  const env: Record<string, unknown> = { set: w.env.set, out: w.env.out }, ter: Record<string, string> = {};
  for (const k of ENV_ARRAYS) env[k] = pack(w.env[k]); for (const k of ENV_NUMBERS) env[k] = w.env[k]; for (const k of TER_ARRAYS) ter[k] = pack(w.ter[k]);
  const agents = w.agents.map((a) => ({ ...a, path: null })), plants = w.plants.map((p) => ({ id: p.id, sp: p.sp, x: p.x, z: p.z, seed: p.seed, age: p.age, size: p.size, leaves: p.leaves, made: p.made, stem: p.stem, root: p.root, res: p.res, rn: p.rn, health: p.health, turgor: p.turgor, dead: p.dead, why: p.why }));
  return JSON.stringify({ v: SAVE_VERSION, con: w.con.id, seed: w.seed, rng: w.rng.s, name: w.name, time: w.time, nextId: w.nextId, stats: w.stats, env, ter, agents, plants, items: w.items, eggs: w.eggs, decor: w.decor, nests: w.nests, notes: w.notes, history: w.history }, num);
}
export function loadWorld(json: string): World {
  const s = JSON.parse(json); if (s.v !== SAVE_VERSION) throw new Error(`Unknown save version ${s.v}`);
  const w = new World(s.con as ContainerId, s.seed); for (const k of TER_ARRAYS) unpack(s.ter[k], w.ter[k]); w.ter.refresh(); w.env.measure();
  for (const k of ENV_ARRAYS) unpack(s.env[k], w.env[k]); for (const k of ENV_NUMBERS) w.env[k] = s.env[k]; w.env.set = s.env.set; w.env.out = s.env.out;
  w.rng.s = s.rng; w.name = s.name; w.time = s.time; w.nextId = s.nextId; w.stats = s.stats; w.plants = s.plants; w.items = s.items; w.eggs = s.eggs; w.decor = s.decor; w.nests = s.nests ?? []; for (const h of s.history) while (h.n.length < Object.keys(w.count).length) h.n.push(0); w.notes = s.notes; w.history = s.history;
  w.ter.rasterise(w.decor); w.restore(s.agents.map((a: Agent) => { if (a.on === On.Plant) { a.on = On.Ground; a.act = 'rest'; a.y = w.ter.top(a.x, a.z); } return a; })); w.shade(); return w;
}
