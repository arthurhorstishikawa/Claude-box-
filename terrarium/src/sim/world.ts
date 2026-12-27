/** One terrarium: owns the ground, the environment and everything alive, and advances them together. */
import { CONTAINERS, ContainerDef, ContainerId, confine, halfX, halfZ, wallDistance } from './container';
import { DECOR, DISH_FULL, Decor, DecorKind, Perch, SEED_NC, perchesOf } from './decor';
import { Nest, brood, dropNest, settle, tendNests } from './birds';
import { Terrain } from './terrain';
import { Env, WU, WV } from './env';
import { ANIMALS, ANIMAL_IDS, ANIMAL_NC, AnimalId, an, isBird, lower } from './species';
import { Agent, Genes, On, alarm, newAgent, stepAgent } from './agents';
import { Leaf, PLANTS, Plant, PlantHost, PlantId, leafArea, leafC, leafPose, newPlant, plantTotals, prepare, stepPlants } from './plants';
import { Rng, clamp, smooth } from './rng';

/** Real seconds in one terrarium day at normal speed. */
export const DAY = 240;

export type LitterKind = PlantId | 'beech';
export interface Item {
  id: number; kind: 'leaf' | 'corpse' | 'cap'; sp: LitterKind | AnimalId | 'cap'; x: number; y: number; z: number; rot: number; seed: number;
  c: number; n: number; c0: number; len: number; wid: number; age: number; /** id of the animal carrying it */ holder: number;
}
export interface Egg { id: number; sp: AnimalId; x: number; y: number; z: number; k: number; c: number; n: number; t: number; total: number; genes: Genes; /** birds: nest, last time anyone sat on it, days gone cold, mother */ nest?: number; sit?: number; cold?: number; mum?: number }
export interface Note { t: number; kind: string; text: string }
export interface Sample { t: number; n: number[]; plant: number; moss: number; rh: number; temp: number; o2: number; co2: number; water: number }
export type GroundTool = 'soil' | 'sand' | 'gravel' | 'dig' | 'pond';

export class World implements PlantHost {
  con: ContainerDef; ter: Terrain; env: Env; rng: Rng; dayS = DAY;
  time = 0; nextId = 1; name = 'Terrarium';
  plants: Plant[] = []; agents: Agent[] = []; items: Item[] = []; eggs: Egg[] = []; decor: Decor[] = []; nests: Nest[] = [];
  notes: Note[] = []; history: Sample[] = [];
  count = Object.fromEntries(ANIMAL_IDS.map((k) => [k, 0])) as Record<AnimalId, number>;
  /** How well hidden an animal is in each cell, and the best hiding places. */
  shelter: Float32Array; spots: { x: number; z: number }[] = [];
  /** Lets views know when to rebuild. */
  plantVersion = 0; stats = { births: 0, deaths: 0, kills: 0 };
  private acc = 0; private slow = 0; private map = new Map<number, Agent>(); private sampleAt = 0;

  constructor(id: ContainerId, public seed = 1) {
    this.con = CONTAINERS[id]; this.rng = new Rng(seed); this.ter = new Terrain(this.con); this.env = new Env(this.con, this.ter); this.shelter = new Float32Array(this.ter.n);
  }
  get day() { return this.env.clock; }
  /** Most of one kind the container can hold before crowding stops them breeding. */
  /** Living animals of a kind together with those about to hatch. */
  crowd(sp: AnimalId) { return this.count[sp] + this.eggs.reduce((n, e) => n + (e.sp === sp ? e.k : 0), 0); }
  cap(sp: AnimalId) { return isBird(sp) ? ANIMALS[sp].cap : Math.round(ANIMALS[sp].cap * (this.con.room ?? 1)); }
  private perchList: Perch[] = []; private perchAt = -1;
  /** Every twig a bird could sit on. */
  get perches() { if (this.perchAt !== this.ter.decorVersion) { this.perchAt = this.ter.decorVersion; this.perchList = this.con.birds ? this.decor.flatMap(perchesOf).filter((p) => p.y > this.ter.ground(p.x, p.z) + 4 && p.y < this.con.height - 8 && wallDistance(this.con, p.x, p.z, p.y) > 5.5) : []; } return this.perchList; }
  setup(o: { depth?: number; relief?: number; sandy?: number; wet?: number; rich?: number } = {}) {
    this.ter.fill(this.seed, o.depth, o.relief, o.sandy); this.env.measure(); this.env.init(this.seed, o.wet ?? 0.62, o.rich); this.ter.rasterise(this.decor); this.shade(); return this;
  }

  // ---------------------------------------------------------------- time
  /** Animals sorted into squares, so that looking for a neighbour does not mean asking everyone. */
  grid = { k: 1, s: 1e9, h: 0, bins: [[]] as Agent[][], at(v: number) { return clamp(Math.floor((v + this.h) / this.s), 0, this.k - 1); } }; birds: Agent[] = [];
  private sort() {
    const g = this.grid; if (g.s > 1e8) { g.h = Math.max(halfX(this.con), halfZ(this.con)); g.k = clamp(Math.round(g.h / 1.6), 6, 24); g.s = (g.h * 2) / g.k; g.bins = Array.from({ length: g.k * g.k }, () => []); }
    for (const b of g.bins) b.length = 0; this.birds.length = 0; for (const a of this.agents) { g.bins[g.at(a.x) * g.k + g.at(a.z)].push(a); if (isBird(a.sp)) this.birds.push(a); }
  }
  step(dt: number) {
    this.time += dt; this.sort(); if (this.can.length) this.trickle(dt);
    for (let i = this.agents.length - 1; i >= 0; i--) { const a = this.agents[i]; if (a && a.health > 0) stepAgent(this, a, dt); }
    this.sweep();
    this.acc += dt; while (this.acc >= 1) { this.acc -= 1; this.tick(1 / this.dayS); }
  }
  /** Environment, plants, litter and eggs: once per second. */
  private tick(d: number) {
    const G = prepare(this); this.env.step(d, G, (u) => this.env.foot(Math.floor(u * WU))); stepPlants(this, d); this.eggStep(d);
    if (++this.slow % 4 === 0) this.litter(d * 4); if (this.slow % 24 === 0) this.shade(); this.plantVersion++;
    if (this.con.birds) { tendNests(this, d); const c = this.day % 1; if (this.env.set.care && c >= 0.27 && c - d < 0.27) this.care(); }
    if (this.day >= this.sampleAt) { this.sampleAt = this.day + 0.1; this.sample(); }
  }
  /** Runs ahead without rendering. */
  run(days: number, dt = 0.2) { const end = this.time + days * this.dayS; while (this.time < end) this.step(dt); }

  private dead: Agent[] = [];
  private sweep() { if (this.dead.length) { for (const a of this.dead) { const i = this.agents.indexOf(a); if (i >= 0) { this.agents.splice(i, 1); this.count[a.sp]--; this.map.delete(a.id); } } this.dead.length = 0; } }
  /** Turns an animal into a carcass; all of its matter stays in the terrarium. */
  die(a: Agent, why: string): Item {
    a.health = 0; a.why = why; this.dead.push(a); this.stats.deaths++; if (why.startsWith('caught')) this.stats.kills++; if (a.holding) { const h = this.itemById(a.holding); if (h) h.holder = 0; }
    const s = Math.cbrt(a.body / ANIMALS[a.sp].mass), c = a.body + a.res + a.gutC + (a.brood?.c ?? 0), n = a.body * ANIMAL_NC + a.rn + a.gutN + (a.brood?.n ?? 0);
    const it: Item = { id: this.nextId++, kind: 'corpse', sp: a.sp, x: a.x, y: a.on === On.Ground || a.on === On.Soil ? a.y : this.ter.top(a.x, a.z), z: a.z, rot: a.hd, seed: a.id, c, n, c0: c, len: ANIMALS[a.sp].len * s, wid: a.genes.tint, age: 0, holder: 0 };
    this.items.push(it); return it;
  }
  hatch(sp: AnimalId, x: number, z: number, c: number, n: number, genes: Genes) {
    const p = { x, z }; confine(this.con, p, this.ter.ground(x, z), 0.35); const a = newAgent(this, sp, p.x, p.z, 0.01, { ...genes }); if (isBird(sp)) a.hyd = 1;
    a.body = Math.min(c * 0.72, n / ANIMAL_NC); a.res = c - a.body; a.rn = Math.max(0, n - a.body * ANIMAL_NC); a.age = 0; a.tired = 0.1; if (a.res > a.body * 0.5) { this.env.respire(a.res - a.body * 0.5); a.res = a.body * 0.5; }
    this.join(a); this.stats.births++; return a;
  }
  private join(a: Agent) { this.agents.push(a); this.map.set(a.id, a); this.count[a.sp]++; }
  restore(list: Agent[]) { this.agents = []; this.map.clear(); for (const k of ANIMAL_IDS) this.count[k] = 0; list.forEach((a) => this.join(a)); this.sampleAt = this.day + 0.1; }
  agentById(id: number) { const a = this.map.get(id); return a && a.health > 0 ? a : undefined; }
  itemById(id: number) { return this.items.find((i) => i.id === id); }
  removeItem(it: Item) { const i = this.items.indexOf(it); if (i >= 0) { this.soil(this.ter.cell(it.x, it.z), Math.max(0, it.c), Math.max(0, it.n)); this.items.splice(i, 1); } }
  soil(cell: number, c: number, n: number) { this.env.detC[cell] += c; this.env.detN[cell] += n; }
  toSoil(x: number, z: number, c: number, n: number) { this.soil(this.ter.cell(x, z), c, n); }
  dropLeaf(p: Plant, l: Leaf, c: number, n: number) {
    const d = PLANTS[p.sp]; if (c < 0.12 || this.items.length > 220 || p.sp === 'creeper') { this.toSoil(p.x, p.z, c, n); return; }
    const o = leafPose(p, l, this.ter, this.con, 0), q = { x: o.bx + o.dx * o.len * 0.5 + this.rng.gauss() * 0.4, z: o.bz + o.dz * o.len * 0.5 + this.rng.gauss() * 0.4 }; confine(this.con, q, this.ter.ground(q.x, q.z), 0.5);
    this.items.push({ id: this.nextId++, kind: 'leaf', sp: p.sp, x: q.x, y: this.ter.top(q.x, q.z), z: q.z, rot: this.rng.range(0, 6.28), seed: this.rng.int(1e9), c, n, c0: c / (1 - Math.min(0.9, l.eat)), len: d.leafLen * p.size * (p.sp === 'oxalis' ? 0.45 : l.g), wid: d.leafWid * p.size * l.g, age: 0, holder: 0 });
  }
  addSeedling(sp: PlantId, x: number, z: number, c: number, n: number) {
    const p = newPlant(this.nextId++, sp, x, z, this.rng, 0, this.con.flora); p.leaves = []; p.made = 0; p.stem = p.root = 0; p.res = c; p.rn = n; p.age = 0; this.plants.push(p); this.log('sprout', `A young ${PLANTS[sp].name.toLowerCase()} has come up`);
  }
  log(kind: string, text: string) { const l = this.notes[this.notes.length - 1]; if (l && l.text === text && this.day - l.t < 0.2) return; this.notes.push({ t: this.day, kind, text }); if (this.notes.length > 160) this.notes.shift(); }

  private eggStep(d: number) {
    for (let i = this.eggs.length - 1; i >= 0; i--) {
      const e = this.eggs[i], c = this.ter.cell(e.x, e.z), T = this.env.tSoil, df = ANIMALS[e.sp], bird = isBird(e.sp); if (bird) { if (!brood(this, e, d)) { this.soil(c, e.c, e.n); this.eggs.splice(i, 1); this.log('death', `A clutch of ${lower(e.sp)} eggs went cold`); continue; } } else e.t -= d * Math.pow(2, (T - 20) / 10) * smooth(df.temp[0], df.temp[1], T);
      const r = e.c * 0.012 * d; e.c -= r; this.env.respire(r); // embryos breathe
      if (!bird && (this.env.wet(c) < 0.14 && this.env.rh < 0.75 && this.rng.chance(d * 0.8) || this.env.surf[c] > 0.4 && !df.floats && this.rng.chance(d))) { const q = 1 / e.k; this.soil(c, e.c * q, e.n * q); e.c -= e.c * q; e.n -= e.n * q; e.k--; }
      if (e.t <= 0 && e.k > 0) { for (let k = 0; k < e.k; k++) { const a = this.hatch(e.sp, e.x + this.rng.gauss() * 0.25, e.z + this.rng.gauss() * 0.25, e.c / e.k, e.n / e.k, e.genes); if (bird) settle(this, a, e); } this.log('birth', `${e.k} ${lower(e.sp)}${e.k > 1 ? 's' : ''} hatched`); e.k = 0; }
      if (e.k <= 0) this.eggs.splice(i, 1);
    }
  }
  /** Fallen leaves, carcasses and mushrooms break down in place; fungi fruit where they are doing well. */
  private litter(d: number) {
    const env = this.env;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]; it.age += d; const c = this.ter.cell(it.x, it.z);
      if (it.kind === 'cap' && it.age < 3) { const q = Math.min(env.mic[c] * 0.2, d * 0.7); env.mic[c] -= q; it.c += q; it.n += q * 0.13; it.c0 = Math.max(it.c0, it.c); continue; }
      const k = (it.kind === 'leaf' ? 0.035 : it.kind === 'cap' ? 0.4 : 0.22) * env.moistResp(c) * Math.pow(2, (env.tSoil - 20) / 10) * clamp(env.mic[c] / env.A / 0.35, 0.2, 2.2) * env.o2Factor(), q = it.c * Math.min(0.5, k * d), n = it.n * Math.min(0.5, k * d);
      it.c -= q; it.n -= n; const m = q * 0.18, mn = Math.min(m * 0.13, n); env.mic[c] += mn / 0.13; this.soil(c, q - mn / 0.13, n - mn);
      if (it.c < it.c0 * 0.06 || it.c < 0.004) this.removeItem(it);
    }
    if (this.rng.chance(d * 0.9) && this.items.filter((i) => i.kind === 'cap').length < 9) {
      const c = this.rng.pick(this.ter.cells); if (env.mic[c] / env.A > 0.42 && env.wet(c) > 0.55 && env.surf[c] < 0.01 && this.ter.cover[c] < 0.3 && env.tSoil < 27) {
        const x = this.ter.cx(c), z = this.ter.cz(c); if (wallDistance(this.con, x, z, this.ter.h[c]) > 0.5) { const q = env.mic[c] * 0.1; env.mic[c] -= q; this.items.push({ id: this.nextId++, kind: 'cap', sp: 'cap', x, y: this.ter.top(x, z), z, rot: this.rng.range(0, 6.28), seed: this.rng.int(1e9), c: q, n: q * 0.13, c0: 1.6, len: this.rng.range(0.7, 1.6), wid: 0, age: 0, holder: 0 }); this.log('sprout', 'A mushroom is pushing up'); }
      }
    }
  }
  /** Rebuilds the shelter map. */
  shade() {
    const { ter, env, shelter } = this; for (const i of ter.cells) shelter[i] = ter.cover[i] * 0.55 + Math.min(0.35, env.lai[i] * 0.12) + Math.min(0.2, env.moss[i] * 0.25);
    for (const it of this.items) if (it.kind === 'leaf') shelter[ter.cell(it.x, it.z)] += 0.3; this.spots = [];
    for (const i of ter.cells) { const x = ter.cx(i), z = ter.cz(i), g = ter.gap(x, z); if (g > 0.15) { shelter[i] += 0.5; this.spots.push({ x, z }); } else if (ter.cover[i] > 0 && ter.cover[i] < 0.6) this.spots.push({ x, z }); }
  }
  private sample() {
    let plant = 0; for (const p of this.plants) { const d = PLANTS[p.sp]; for (const l of p.leaves) plant += leafArea(d, p, l) * (1 - l.eat); } let moss = 0, w = 0; for (const i of this.ter.cells) { moss += this.env.moss[i]; w += this.env.wet(i); }
    this.history.push({ t: +this.day.toFixed(2), n: ANIMAL_IDS.map((k) => this.count[k]), plant: Math.round(plant), moss: Math.round(moss), rh: +this.env.rh.toFixed(3), temp: +this.env.tAir.toFixed(1), o2: +this.env.o2pct.toFixed(2), co2: Math.round(this.env.co2ppm), water: +(w / this.ter.cells.length).toFixed(3) });
    if (this.history.length > 900) this.history = this.history.filter((_, i) => i % 2 === 0 || i > 600);
  }

  // ---------------------------------------------------------------- the keeper's hand. All matter added or removed is booked in env.out
  private give(c: number, n: number, w = 0) { this.env.out.c -= c; this.env.out.n -= n; this.env.out.w -= w; }
  brush(kind: GroundTool, x: number, z: number, r: number, amt: number) {
    const { ter, env } = this, before = Float64Array.from(ter.soil); ter.brush(kind, x, z, r, amt);
    for (const i of ter.cells) {
      const d = ter.soil[i] - before[i]; if (d > 1e-6 && kind === 'soil') { const o = (d / 3) * env.A; env.detC[i] += o * 1.7; env.detN[i] += o * 0.08; env.humC[i] += o * 34; env.humN[i] += o * 34 / 15; env.mic[i] += o * 0.26; env.minN[i] += o * 0.16; env.top[i] += d * 0.1; this.give(o * 35.96, o * (0.08 + 34 / 15 + 0.26 * 0.13 + 0.16), d * 0.1 * env.A); }
      else if (d < -1e-6) { const f = clamp(-d / before[i]); for (const [C, nc] of [[env.humC, 0], [env.humN, -1], [env.detC, 0], [env.detN, -1], [env.mic, 0.13]] as [Float64Array, number][]) { const q = C[i] * f; C[i] -= q; if (nc < 0) env.out.n += q; else { env.out.c += q; env.out.n += q * nc; } } }
      if (d !== 0 && env.moss[i] > 0 && Math.abs(d) > 0.3) { env.detC[i] += env.moss[i]; env.detN[i] += env.moss[i] * 0.04; env.moss[i] = 0; }
    }
    env.measure(); for (const d of this.decor) d.y = this.rest(d); ter.rasterise(this.decor); this.settle();
  }
  private settle() { this.shade(); for (const it of this.items) if (!it.holder) it.y = this.ter.top(it.x, it.z); this.plantVersion++; for (const e of this.eggs) e.y = Math.min(e.y, this.ter.top(e.x, e.z)); }
  /** Height at which a piece of decor beds into the ground. */
  private rest(d: Decor) { const g = this.ter.sample(this.ter.h, d.x, d.z); return g + (d.kind === 'rock' ? d.size * 0.24 : d.kind === 'branch' ? 0.35 : d.kind === 'slate' ? 0.02 : 0); }
  addDecor(kind: DecorKind, x: number, z: number, size = DECOR[kind].size, rot = this.rng.range(0, 6.28)): Decor {
    const p = { x, z }, box = this.con.shape === 'box' ? Math.min(this.con.w, this.con.d) : 2 * this.ter.groundRadius(); const tall = kind === 'tree' || kind === 'nestbox'; size = tall ? size : Math.min(size, box * (kind === 'branch' ? 0.62 : 0.4)); confine(this.con, p, this.con.soil, kind === 'tree' ? box * 0.3 : kind === 'nestbox' ? 11 : Math.min(size * (kind === 'branch' || kind === 'bark' ? 0.55 : 1.25), box * 0.42));
    const d: Decor = { id: this.nextId++, kind, x: p.x, y: 0, z: p.z, rot, tilt: kind === 'branch' ? this.rng.range(0.25, 0.55) : this.rng.range(-0.12, 0.12), size, seed: this.rng.int(1e6) }; if (kind === 'dish') { d.food = { c: 0, n: 0 }; this.fillDish(d); } d.y = this.rest(d); this.decor.push(d); this.ter.rasterise(this.decor); this.settle(); return d;
  }
  changeDecor(id: number, c: Partial<Pick<Decor, 'x' | 'z' | 'rot' | 'size'>>) {
    const d = this.decor.find((q) => q.id === id); if (!d) return; Object.assign(d, c); const box = this.con.shape === 'box' ? Math.min(this.con.w, this.con.d) : 2 * this.ter.groundRadius(), long = d.kind === 'branch' || d.kind === 'bark'; for (const n of this.nests.filter((q) => q.decor === id)) dropNest(this, n); if (d.kind === 'tree' || d.kind === 'nestbox') d.size = clamp(d.size, DECOR[d.kind].size * 0.6, Math.min(DECOR[d.kind].size * 1.15, this.con.height - 22)); else d.size = clamp(d.size, DECOR[d.kind].size * 0.4, Math.min(DECOR[d.kind].size * 1.8, box * (d.kind === 'branch' ? 0.62 : 0.4)));
    confine(this.con, d, this.con.soil, d.kind === 'tree' ? box * 0.3 : d.kind === 'nestbox' ? 11 : Math.min(d.size * (long ? 0.55 : 1.25), box * 0.42)); d.y = this.rest(d); this.ter.rasterise(this.decor); this.settle(); for (const a of this.agents) if (a.on === On.Ground) { a.under = 0; a.y = this.ter.top(a.x, a.z); }
  }
  /** Fresh seed in a dish. */
  fillDish(d: Decor) { if (!d.food) return; const q = Math.max(0, DISH_FULL * (d.size / DECOR.dish.size) ** 2 - d.food.c); d.food.c += q; d.food.n += q * SEED_NC; this.give(q, q * SEED_NC); }
  /** The keeper's morning round in an aviary: seed, clean water, and a can for dry plants. */
  care() {
    const e = this.env, t = this.ter; for (const d of this.decor) this.fillDish(d); let wet = 0, dry = 0, w = 0; for (const i of t.cells) { if (t.clay[i]) { const q = Math.max(0, 1.1 - e.surf[i]); e.surf[i] += q; w += q; } else { wet += e.wet(i); dry++; } }
    if (wet / Math.max(1, dry) < 0.62) for (const i of t.cells) if (!t.clay[i]) { const q = Math.max(0, 0.75 * e.topCap(i) - e.top[i]) + Math.max(0, 0.45 * e.deepCap(i) - e.deep[i]) * 0.3; e.top[i] += q; w += q; } this.give(0, 0, w * e.A);
  }
  /** An egg-bound bird with nowhere to nest loses her clutch. */
  soilBrood(a: Agent) { const b = a.brood; if (!b) return; a.brood = null; this.toSoil(a.x, a.z, b.c, b.n); }
  removeDecor(id: number) { const gone = this.decor.find((d) => d.id === id); if (gone?.food) { this.env.out.c += gone.food.c; this.env.out.n += gone.food.n; } for (const n of this.nests.filter((q) => q.decor === id)) dropNest(this, n); this.decor = this.decor.filter((d) => d.id !== id); this.ter.rasterise(this.decor); this.settle(); for (const a of this.agents) if (a.on === On.Ground) { a.under = 0; a.y = this.ter.top(a.x, a.z); } }
  /** Water runs from the can over a second or two, spreading as it lands. */
  pour(x: number, z: number, ml: number, r = 1.2) { this.can.push({ x, z, ml, r }); }
  private can: { x: number; z: number; ml: number; r: number }[] = [];
  private trickle(dt: number) { for (const c of this.can) { const q = Math.min(c.ml, 7 * dt); c.ml -= q; this.wetten(c.x, c.z, q, c.r); } this.can = this.can.filter((c) => c.ml > 1e-9); this.env.level(5); }
  private wetten(x: number, z: number, ml: number, r: number) {
    const cs = this.ter.cells.filter((i) => Math.hypot(this.ter.cx(i) - x, this.ter.cz(i) - z) < r); if (!cs.length) cs.push(this.ter.cell(x, z)); for (const i of cs) this.env.surf[i] += ml / cs.length / this.env.A; this.give(0, 0, ml);
  }
  /** Fine spray: settles on everything, including the glass. */
  mist(ml: number) {
    const e = this.env, k = (ml * 0.25) / (WU * WV * e.wallCellA); let left = ml; for (let i = 0; i < WU * WV; i++) { const q = k * (0.5 + this.rng.f()); e.wallW[i] += q; left -= q * e.wallCellA; } for (const i of this.ter.cells) e.top[i] += left / (this.ter.cells.length * e.A); this.give(0, 0, ml);
  }
  drain(ml: number) { const e = this.env; let tot = 0; for (const i of this.ter.cells) tot += e.surf[i] + e.deep[i]; const f = clamp(ml / (tot * e.A + 1e-9)); for (const i of this.ter.cells) { const q = (e.surf[i] + e.deep[i]) * f; e.surf[i] *= 1 - f; e.deep[i] *= 1 - f; e.out.w += q * e.A; } }
  addPlant(sp: PlantId, x: number, z: number, grown = 0.5): Plant {
    const q = { x, z }; confine(this.con, q, this.ter.ground(x, z), 0.8); const p = newPlant(this.nextId++, sp, q.x, q.z, this.rng, grown, this.con.flora), t = plantTotals([p]); this.plants.push(p); this.give(t.c, t.n); this.plantVersion++; return p;
  }
  addMoss(x: number, z: number, r: number, amt = 1.6) {
    const e = this.env; for (const i of this.ter.cells) { const d = Math.hypot(this.ter.cx(i) - x, this.ter.cz(i) - z) / r; if (d < 1 && e.surf[i] < 0.3) { const q = amt * e.A * (1 - d * d) * this.rng.range(0.7, 1.2), add = Math.max(0, Math.min(q, 4 * e.A - e.moss[i])); e.moss[i] += add; this.give(add, add * 0.04); } } this.shade();
  }
  addLitter(x: number, z: number, k = 5) {
    for (let i = 0; i < k; i++) { const q = { x: x + this.rng.gauss() * 1.6 * (this.con.flora ?? 1), z: z + this.rng.gauss() * 1.6 * (this.con.flora ?? 1) }; confine(this.con, q, this.ter.ground(q.x, q.z), 1); const len = this.rng.range(2.4, 4) * (this.con.flora ? 1.8 : 1), c = len * len * 1.5; this.items.push({ id: this.nextId++, kind: 'leaf', sp: 'beech', x: q.x, y: this.ter.top(q.x, q.z), z: q.z, rot: this.rng.range(0, 6.28), seed: this.rng.int(1e9), c, n: c / 38, c0: c, len, wid: len * 0.56, age: 0, holder: 0 }); this.give(c, c / 38); } this.shade();
  }
  /** A spoonful of living leaf mould: bacteria and fungi, with algae for the glass. */
  inoculate(x: number, z: number, r = 2.2) {
    const e = this.env; for (const i of this.ter.cells) { const d = Math.hypot(this.ter.cx(i) - x, this.ter.cz(i) - z) / r; if (d < 1) { const q = 0.5 * e.A * (1 - d * d), h = q * 3; e.mic[i] += q; e.detC[i] += h; e.detN[i] += h / 16; this.give(q + h, q * 0.13 + h / 16); } } this.seedAlgae(0.012);
  }
  seedAlgae(a: number) { const e = this.env; for (let v = 0; v < 5; v++) for (let u = 0; u < WU; u++) { const q = a * this.rng.f() ** 2 * (1 - v / 5) * 2; e.algae[v * WU + u] += q; this.give(q * e.wallCellA, q * e.wallCellA * 0.04); } }
  wipeGlass() { const e = this.env; for (let k = 0; k < WU * WV; k++) { e.out.c += e.algae[k] * e.wallCellA; e.out.n += e.algae[k] * e.wallCellA * 0.04; e.out.w += e.wallW[k] * e.wallCellA; e.algae[k] = 0; e.wallW[k] = 0; } }
  addAnimal(sp: AnimalId, x: number, z: number, n = ANIMALS[sp].group) {
    const out: Agent[] = []; for (let i = 0; i < n; i++) { const q = { x: x + this.rng.gauss() * (n > 1 ? (isBird(sp) ? 6 : 1) : 0.1), z: z + this.rng.gauss() * (n > 1 ? (isBird(sp) ? 6 : 1) : 0.1) }; confine(this.con, q, this.ter.ground(q.x, q.z), ANIMALS[sp].len * 0.35 + 0.1); const a = newAgent(this, sp, q.x, q.z, this.rng.range(0.55, 1)); if (n > 1) a.female = i % 2 === 0; this.give(a.body + a.res, a.body * ANIMAL_NC + a.rn); this.join(a); out.push(a); }
    if (n === 1 && ANIMALS[sp].sexes) { const m = this.agents.filter((b) => b.sp === sp && b !== out[0]); if (m.length) out[0].female = m.filter((b) => b.female).length <= m.length / 2; } return out;
  }
  /** Lifts something out of the terrarium. */
  remove(id: number): boolean {
    const a = this.agentById(id); if (a) { const it = this.die(a, 'removed'); this.stats.deaths--; this.sweep(); this.env.out.c += it.c; this.env.out.n += it.n; this.items.splice(this.items.indexOf(it), 1); return true; }
    const p = this.plants.find((q) => q.id === id); if (p) { const t = plantTotals([p]); this.env.out.c += t.c; this.env.out.n += t.n; this.plants.splice(this.plants.indexOf(p), 1); this.plantVersion++; return true; }
    const it = this.itemById(id); if (it) { this.env.out.c += it.c; this.env.out.n += it.n; this.items.splice(this.items.indexOf(it), 1); return true; }
    if (this.decor.some((d) => d.id === id)) { this.removeDecor(id); return true; } return false;
  }
  /** A finger tapping the glass, or prodding the ground. */
  knock(x: number, y: number, z: number, r = 4) { for (const a of this.agents) { const q = Math.hypot(a.x - x, a.y - y, a.z - z); if (q < r && a.on !== On.Plant) alarm(this, a, x, z, q); } }

  /** Everything inside plus everything that has crossed the glass; constant for ever if the books balance. */
  ledger() {
    const e = this.env.totals(), p = plantTotals(this.plants); let c = e.c + p.c + this.env.out.c, n = e.n + p.n + this.env.out.n;
    for (const a of this.agents) { c += a.body + a.res + a.gutC + (a.brood?.c ?? 0); n += a.body * ANIMAL_NC + a.rn + a.gutN + (a.brood?.n ?? 0); }
    for (const i of this.items) { c += i.c; n += i.n; } for (const g of this.eggs) { c += g.c; n += g.n; } for (const g of this.nests) { c += g.c; n += g.n; } for (const d of this.decor) if (d.food) { c += d.food.c; n += d.food.n; } return { c, n, w: e.w + this.env.out.w };
  }
  extent() { return { x: halfX(this.con), z: halfZ(this.con) }; }
  leafCarbon() { let c = 0; for (const p of this.plants) for (const l of p.leaves) c += leafC(PLANTS[p.sp], p, l); return c; }
}
