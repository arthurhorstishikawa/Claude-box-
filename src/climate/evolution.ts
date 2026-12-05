import { clamp, smoothstep } from '../core/math';

/**
 * Evolution of a world's biosphere.
 *
 * Life starts as single cells and climbs a ladder of major transitions, each taking hundreds
 * of millions of years and each gated by the environment (as on Earth): first cells → oxygenic
 * photosynthesis → (oxygen builds up: the Great Oxidation) → complex (eukaryotic) cells →
 * multicellular life → complex animals in the sea → plants and animals on land.
 *
 * Underneath the ladder runs a tree of lineages. Each lineage has a thermal niche (optimum
 * temperature and tolerance) and a habitat (ocean, vents, land, ice); its abundance is how much
 * of the planet's current climate suits it. Lineages split (with their niche drifting), die out
 * at a background rate, and die out fast when the climate leaves them behind — so a warming or
 * cooling world selects new lineages, and abrupt changes (snowballs, impacts, fast warming)
 * cause mass extinctions followed by recoveries.
 */

export type LifeGroup = 'archaea' | 'bacteria' | 'cyanobacteria' | 'protists' | 'algae' | 'fungi' | 'animals' | 'plants';
export type Habitat = 'ocean' | 'vent' | 'land' | 'ice';

export interface Clade {
  id: number;
  parent: number;
  name: string;
  group: LifeGroup;
  habitat: Habitat;
  /** Optimum temperature (K) and tolerance (K, 1σ). */
  Topt: number;
  width: number;
  /** Years on the biosphere clock. */
  born: number;
  died: number | null;
  /** Relative abundance within its habitat (0..1). */
  share: number;
}

export type MilestoneId = 'cells' | 'photosynthesis' | 'oxidation' | 'eukaryotes' | 'multicellular' | 'animals' | 'landPlants' | 'landAnimals';

export const MILESTONES: { id: MilestoneId; label: string; text: string }[] = [
  { id: 'cells', label: 'First cells', text: 'Microbial life has appeared — single cells living off chemical energy in the oceans.' },
  { id: 'photosynthesis', label: 'Oxygenic photosynthesis', text: 'Microbes have learned to split water with starlight: oxygen is being released.' },
  { id: 'oxidation', label: 'Great Oxidation', text: 'The Great Oxidation: oxygen is accumulating in the air, and an ozone layer is forming.' },
  { id: 'eukaryotes', label: 'Complex cells', text: 'Complex (eukaryotic) cells have evolved, with nuclei and energy-making organelles.' },
  { id: 'multicellular', label: 'Multicellular life', text: 'Multicellular life: seaweeds and simple animals have appeared.' },
  { id: 'animals', label: 'Complex animals', text: 'An explosion of complex animals in the seas: eyes, shells and predators.' },
  { id: 'landPlants', label: 'Plants on land', text: 'Plants have colonized the land, changing its colour and albedo.' },
  { id: 'landAnimals', label: 'Animals on land', text: 'Animals have followed the plants onto land.' },
];

/** Mean waiting time (years) of each evolutionary step once its conditions are met. */
const STEP_MEAN: Partial<Record<MilestoneId, number>> = {
  cells: 3e8,
  photosynthesis: 5e8,
  eukaryotes: 4e8,
  multicellular: 4e8,
  animals: 2.5e8,
  landPlants: 1e8,
  landAnimals: 6e7,
};

export interface EvoEvent {
  t: number;
  kind: 'milestone' | 'extinction' | 'note';
  text: string;
}

/** What the biosphere sees of its planet each step. */
export interface EvoEnv {
  /** Global mean surface temperature (K). */
  T: number;
  /** Area-weighted temperature histograms of each habitat (bins of BIN_W K from BIN_T0). */
  hist: Record<Habitat, Float64Array>;
  /** Oxygen partial pressure (Pa). */
  O2: number;
  /** Stable liquid water at the surface (or under ice). */
  wet: boolean;
  /** Ocean liquid somewhere (even under an ice shell). */
  ocean: boolean;
  /** Surface water ice cover (0..1). */
  iceFrac: number;
  /** Land fraction (0..1). */
  landFrac: number;
  /** Host star temperature (pigments). */
  teff: number;
}

export const BIN_T0 = 200;
export const BIN_W = 4;
export const BIN_N = 50; // 200–400 K

const GROUP_LABEL: Record<LifeGroup, string> = {
  archaea: 'archaea',
  bacteria: 'bacteria',
  cyanobacteria: 'cyanobacteria',
  protists: 'protists',
  algae: 'algae & seaweeds',
  fungi: 'fungi',
  animals: 'animals',
  plants: 'plants',
};

export function groupLabel(g: LifeGroup): string {
  return GROUP_LABEL[g];
}

export const GROUP_COLOR: Record<LifeGroup, string> = {
  archaea: '#c77dff',
  bacteria: '#e07a5f',
  cyanobacteria: '#2ec4b6',
  protists: '#f2cc8f',
  algae: '#7fb069',
  fungi: '#b08968',
  animals: '#f4a259',
  plants: '#3a7d44',
};

const STEMS: Record<LifeGroup, string[]> = {
  archaea: ['Thermo', 'Pyro', 'Methano', 'Sulfo', 'Halo', 'Crena', 'Nitroso', 'Lokia'],
  bacteria: ['Aqui', 'Chloro', 'Desulfo', 'Geo', 'Rhodo', 'Clostri', 'Strepto', 'Ferro'],
  cyanobacteria: ['Synecho', 'Nosto', 'Oscilla', 'Prochloro', 'Anabae', 'Gloeo', 'Stroma'],
  protists: ['Amoebo', 'Ciliato', 'Flagello', 'Radio', 'Foramini', 'Diato', 'Dino'],
  algae: ['Chlamydo', 'Fuco', 'Ulvo', 'Lamina', 'Rhodo', 'Volvo', 'Caulo'],
  fungi: ['Myco', 'Asco', 'Lichen', 'Rhizo', 'Basidio'],
  animals: ['Spongio', 'Cnido', 'Trilo', 'Anomalo', 'Cephalo', 'Ichthyo', 'Arthro', 'Sauro', 'Thero'],
  plants: ['Cooksono', 'Rhynio', 'Lycopo', 'Equiseto', 'Filico', 'Cycado', 'Conifero', 'Magnolio'],
};
const ENDS: Record<LifeGroup, string[]> = {
  archaea: ['coccus', 'sphaera', 'archaeum', 'lobus', 'sulfus'],
  bacteria: ['bacter', 'coccus', 'spira', 'monas', 'bacillus'],
  cyanobacteria: ['cystis', 'nema', 'coccus', 'thrix', 'lyngbya'],
  protists: ['monas', 'zoon', 'phrys', 'cystis', 'nella'],
  algae: ['phyta', 'monas', 'cladus', 'phycus', 'lina'],
  fungi: ['myces', 'phora', 'spora', 'nella'],
  animals: ['pod', 'saurus', 'therium', 'caris', 'zoa', 'ella', 'pteris'],
  plants: ['phyton', 'dendron', 'pteris', 'carpus', 'folia'],
};

/** How long ago (years) each step happened on Earth. */
const EARTH_AGES: Record<MilestoneId, number> = {
  cells: 3.8e9,
  photosynthesis: 2.9e9,
  oxidation: 2.4e9,
  eukaryotes: 1.8e9,
  multicellular: 1.0e9,
  animals: 6e8,
  landPlants: 4.7e8,
  landAnimals: 4.2e8,
};

export class Biosphere {
  /** Biosphere clock (years). */
  clock = 0;
  achieved: Partial<Record<MilestoneId, number>> = {};
  clades: Clade[] = [];
  events: EvoEvent[] = [];
  /** Biodiversity relative to modern Earth (1 = 100%). */
  diversity = 0;
  /** Diversity over time (for charts): [clock, diversity, living lineages]. */
  curve: [number, number, number][] = [];
  /** Years waited on the current evolutionary step. */
  private progress = 0;
  private nextId = 1;
  private rngState: number;
  /** Slow and fast running means of the global temperature (for rapid-change stress). */
  private tSlow = NaN;
  private tFast = NaN;
  private hostile = 0;
  /** Recent extinction losses (fraction), to avoid reporting every small pulse. */
  private pulse = 0;
  private lastReport = -Infinity;
  private stressLost = 0;
  onEvent?: (msg: string, level: 'info' | 'warn' | 'danger') => void;

  constructor(seed: number) {
    this.rngState = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  }

  private rand(): number {
    this.rngState = (this.rngState * 48271) % 2147483647;
    return (this.rngState - 1) / 2147483646;
  }

  private gauss(): number {
    const u = Math.max(this.rand(), 1e-12);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.rand());
  }

  has(m: MilestoneId): boolean {
    return this.achieved[m] !== undefined;
  }

  /** Compatibility ladder: 0 lifeless, 1 microbes, 2 oxygenic photosynthesis, 3 land plants, 4 complex animals. */
  get stage(): number {
    if (!this.has('cells')) return 0;
    if (this.has('landAnimals')) return 4;
    if (this.has('landPlants')) return 3;
    if (this.has('photosynthesis')) return 2;
    return 1;
  }

  living(): Clade[] {
    return this.clades.filter((c) => c.died === null);
  }

  /** Force the ladder to a compatibility stage (seeding by the player, scenarios, saves). */
  setStage(stage: number, env?: Partial<EvoEnv>, history = false): void {
    const ladder: MilestoneId[][] = [[], ['cells'], ['cells', 'photosynthesis'], ['cells', 'photosynthesis', 'oxidation', 'eukaryotes', 'multicellular', 'landPlants'], ['cells', 'photosynthesis', 'oxidation', 'eukaryotes', 'multicellular', 'animals', 'landPlants', 'landAnimals']];
    const want = ladder[clamp(Math.round(stage), 0, 4)];
    if (want.length === 0) {
      this.sterilize();
      return;
    }
    for (const m of Object.keys(this.achieved) as MilestoneId[]) if (!want.includes(m)) delete this.achieved[m];
    const T = env?.T ?? 288;
    const now = this.clock;
    for (const m of want) {
      if (this.has(m)) continue;
      // A world that starts out alive gets Earth's history (dates before the present);
      // life added in play arrives now.
      if (history) this.clock = now - EARTH_AGES[m];
      this.achieved[m] = this.clock;
      this.founders(m, T);
    }
    this.clock = now;
    this.progress = 0;
    if (this.diversity < 0.02) this.diversity = [0, 0.02, 0.05, 0.4, 1][clamp(Math.round(stage), 0, 4)];
  }

  sterilize(): void {
    const any = this.living().length > 0;
    for (const c of this.clades) if (c.died === null) c.died = this.clock;
    this.achieved = {};
    this.progress = 0;
    this.diversity = 0;
    if (any) this.log('extinction', 'All life has been extinguished.');
  }

  private log(kind: EvoEvent['kind'], text: string): void {
    this.events.push({ t: this.clock, kind, text });
    if (this.events.length > 60) this.events.splice(0, this.events.length - 60);
  }

  private name(group: LifeGroup): string {
    const s = STEMS[group];
    const e = ENDS[group];
    return s[Math.floor(this.rand() * s.length)] + e[Math.floor(this.rand() * e.length)];
  }

  private spawn(parent: Clade | null, group: LifeGroup, habitat: Habitat, Topt: number, width: number): Clade {
    const c: Clade = { id: this.nextId++, parent: parent?.id ?? 0, name: this.name(group), group, habitat, Topt, width, born: this.clock, died: null, share: 0.1 };
    this.clades.push(c);
    return c;
  }

  /** The first lineages of a new transition, branching off the closest existing relative. */
  private founders(m: MilestoneId, T: number): void {
    const liv = this.living();
    const pick = (g: LifeGroup[]): Clade | null => {
      const cand = liv.filter((c) => g.includes(c.group));
      return cand.length ? cand[Math.floor(this.rand() * cand.length)] : null;
    };
    const Tw = clamp(T, 260, 330);
    switch (m) {
      case 'cells': {
        // The last common ancestor at hydrothermal vents, then the two prokaryote domains.
        const luca = this.spawn(null, 'archaea', 'vent', 340, 12);
        luca.name = 'LUCA';
        this.spawn(luca, 'archaea', 'ocean', Tw + 5, 10);
        this.spawn(luca, 'bacteria', 'ocean', Tw, 10);
        break;
      }
      case 'photosynthesis':
        this.spawn(pick(['bacteria']), 'cyanobacteria', 'ocean', Tw, 9);
        break;
      case 'eukaryotes':
        // Endosymbiosis: an archaeon engulfs a bacterium.
        this.spawn(pick(['archaea']), 'protists', 'ocean', Tw, 9);
        break;
      case 'multicellular': {
        const p = pick(['protists']);
        this.spawn(p, 'algae', 'ocean', Tw, 9);
        this.spawn(p, 'fungi', 'ocean', Tw, 10);
        break;
      }
      case 'animals':
        this.spawn(pick(['protists']), 'animals', 'ocean', Tw, 7);
        break;
      case 'landPlants': {
        const p = pick(['algae']);
        this.spawn(p, 'plants', 'land', Tw - 3, 9);
        this.spawn(pick(['fungi']), 'fungi', 'land', Tw - 3, 10);
        break;
      }
      case 'landAnimals':
        this.spawn(pick(['animals']), 'animals', 'land', Tw - 3, 8);
        break;
      case 'oxidation':
        break;
    }
  }

  /** Can life of this world's kind exist at all right now? */
  private viable(env: EvoEnv): boolean {
    return env.ocean && env.T < 395;
  }

  /** Conditions under which the next step of evolution can happen. */
  private nextStep(env: EvoEnv): MilestoneId | null {
    const habitableSurface = env.wet && env.T > 250 && env.T < 345;
    if (!this.has('cells')) return env.ocean && env.T > 240 && env.T < 380 ? 'cells' : null;
    if (!habitableSurface) return null;
    if (!this.has('photosynthesis')) return 'photosynthesis';
    if (!this.has('eukaryotes')) return env.O2 > 200 ? 'eukaryotes' : null;
    if (!this.has('multicellular')) return env.O2 > 2e3 ? 'multicellular' : null;
    if (!this.has('animals')) return env.O2 > 5e3 ? 'animals' : null;
    if (!this.has('landPlants')) return env.O2 > 1e4 && env.landFrac > 0.02 && env.T > 265 && env.T < 320 ? 'landPlants' : null;
    if (!this.has('landAnimals')) return env.O2 > 1.2e4 ? 'landAnimals' : null;
    return null;
  }

  /** Abundance of a niche given the habitat's temperature histogram (0..1 of the habitat). */
  private fit(c: Clade, h: Float64Array): number {
    let s = 0,
      tot = 0;
    for (let i = 0; i < BIN_N; i++) {
      if (h[i] <= 0) continue;
      const T = BIN_T0 + (i + 0.5) * BIN_W;
      const z = (T - c.Topt) / c.width;
      s += h[i] * Math.exp(-0.5 * z * z);
      tot += h[i];
    }
    return tot > 0 ? s / tot : 0;
  }

  /** The conditions at the last step (for explaining what evolution is waiting for). */
  private last: { T: number; O2: number; wet: boolean; ocean: boolean; landFrac: number } | null = null;

  /** What the next evolutionary step is, and whether the world currently allows it. */
  outlook(): { next: string; blocked: string | null } | null {
    const e = this.last;
    const order: MilestoneId[] = ['cells', 'photosynthesis', 'eukaryotes', 'multicellular', 'animals', 'landPlants', 'landAnimals'];
    const next = order.find((m) => !this.has(m));
    if (!next) return null;
    const label = MILESTONES.find((m) => m.id === next)!.label;
    if (!e) return { next: label, blocked: null };
    let blocked: string | null = null;
    if (next === 'cells') blocked = !e.ocean ? 'needs liquid water' : e.T <= 240 || e.T >= 380 ? 'too cold or hot' : null;
    else if (!e.wet || e.T <= 250 || e.T >= 345) blocked = !e.wet ? 'needs open water at the surface' : e.T <= 250 ? 'too cold' : 'too hot';
    else if (next === 'eukaryotes' && e.O2 <= 200) blocked = 'needs a little oxygen (0.2 kPa)';
    else if (next === 'multicellular' && e.O2 <= 2e3) blocked = 'needs more oxygen (2 kPa)';
    else if (next === 'animals' && e.O2 <= 5e3) blocked = 'needs more oxygen (5 kPa)';
    else if (next === 'landPlants') blocked = e.O2 <= 1e4 ? 'needs an ozone layer (10 kPa O₂)' : e.landFrac <= 0.02 ? 'needs land' : e.T <= 265 || e.T >= 320 ? 'land too cold or hot' : null;
    else if (next === 'landAnimals' && e.O2 <= 1.2e4) blocked = 'needs more oxygen (12 kPa)';
    return { next: label, blocked };
  }

  step(dtYears: number, env: EvoEnv): void {
    if (dtYears <= 0) return;
    this.last = { T: env.T, O2: env.O2, wet: env.wet, ocean: env.ocean, landFrac: env.landFrac };
    this.clock += dtYears;
    // Rapid climate change: the gap between fast (~20 kyr) and slow (~2 Myr) mean temperatures.
    if (!Number.isFinite(this.tSlow)) this.tSlow = this.tFast = env.T;
    this.tFast += (env.T - this.tFast) * (1 - Math.exp(-dtYears / 2e4));
    this.tSlow += (env.T - this.tSlow) * (1 - Math.exp(-dtYears / 2e6));
    if (!this.has('cells')) {
      this.climb(dtYears, env);
      return;
    }
    if (!this.viable(env)) {
      this.hostile += dtYears;
      if (this.hostile > 2e5) this.sterilize();
      return;
    }
    this.hostile = 0;
    this.climb(dtYears, env);
    this.select(dtYears, env);
  }

  /** Wait out (and take) the next step of the evolutionary ladder. */
  private climb(dtYears: number, env: EvoEnv): void {
    // The Great Oxidation is not an invention but a tipping point of the oxygen budget.
    if (this.has('photosynthesis') && !this.has('oxidation') && env.O2 > 1e3) {
      this.achieved.oxidation = this.clock;
      this.announce('oxidation');
    }
    const next = this.nextStep(env);
    if (!next) return;
    const mean = STEP_MEAN[next] ?? 3e8;
    this.progress += dtYears;
    // Each step takes its own random time: never under a fifth of the mean (big transitions
    // need groundwork), then equally likely at any moment (exponential waiting).
    const over = this.progress - 0.2 * mean;
    if (over > 0 && this.rand() < 1 - Math.exp(-Math.min(dtYears, over) / (0.8 * mean))) {
      this.achieved[next] = this.clock;
      this.progress = 0;
      this.founders(next, env.T);
      this.announce(next);
    }
  }

  private announce(m: MilestoneId): void {
    const ms = MILESTONES.find((x) => x.id === m)!;
    this.log('milestone', ms.label);
    this.onEvent?.(ms.text, 'info');
  }

  /** Natural selection on the lineage tree, and the biodiversity that follows from it. */
  private select(dtYears: number, env: EvoEnv): void {
    const liv = this.living();
    // Abundance of each lineage in its habitat.
    const byHab: Record<Habitat, number> = { ocean: 0, vent: 0, land: 0, ice: 0 };
    for (const c of liv) {
      const f = this.fit(c, env.hist[c.habitat]);
      c.share = f;
      byHab[c.habitat] += f;
    }
    // Stress from fast change (beyond ~3 K in a few tens of thousands of years) and from ice.
    const shock = Math.max(0, Math.abs(this.tFast - this.tSlow) - 3) / 6;
    const iceStress = smoothstep(0.7, 0.95, env.iceFrac);
    const cap = this.has('animals') ? 34 : this.has('eukaryotes') ? 24 : 14;
    // Process long steps in chunks so rates stay meaningful.
    const chunk = 5e6;
    let left = dtYears;
    let lost = 0,
      total = liv.length;
    for (let guard = 0; left > 0 && guard < 40; guard++) {
      const d = Math.min(left, chunk);
      left -= d;
      const alive = this.living();
      for (const c of alive) {
        // Lineages split every ~40 Myr (faster in small, young trees; slower near capacity).
        const crowd = alive.length / cap;
        const spec = (1 / 4e7) * Math.max(0, 1.4 - crowd) * (0.3 + c.share);
        if (this.rand() < 1 - Math.exp(-d * spec)) this.split(c, env);
        // Extinction: background (~60 Myr life of a lineage), lack of suitable climate, crowding,
        // rapid change and global glaciation (which spares vent dwellers).
        const unfit = smoothstep(0.08, 0.0, c.share);
        const stress = (shock + iceStress * (c.habitat === 'vent' ? 0 : c.habitat === 'ice' ? 0.2 : 1)) * (c.group === 'archaea' || c.group === 'bacteria' ? 0.25 : 1);
        const ext = 1 / 6e7 + unfit / 3e6 + Math.max(0, crowd - 1) / 2e7 + (stress * 0.5) / Math.max(d, 1);
        if (this.rand() < 1 - Math.exp(-d * ext)) {
          // The last lineage of a whole group hangs on (refuges) unless the world is truly hostile.
          const kin = this.living().filter((k) => k.group === c.group && k.habitat === c.habitat);
          if (kin.length <= 1 && c.share > 0.01) continue;
          c.died = this.clock;
          // Losses to stress (not the steady background turnover) make an extinction event.
          if (unfit > 0.5 || stress > 0.15) lost++;
        }
      }
      total = Math.max(total, this.living().length + lost);
    }
    // Diversity relaxes toward what the ladder and the climate support; extinctions knock it back.
    const hab = env.wet ? clamp(byHab.ocean + 0.5 * byHab.land, 0, 3) / 1.2 : 0.1;
    const K = ([0, 0.02, 0.05, 0.4, 1][this.stage] + (this.has('animals') && this.stage < 4 ? 0.25 : 0) + (this.has('multicellular') && !this.has('animals') ? 0.05 : 0)) * clamp(hab, 0.15, 1.2);
    this.diversity += (K - this.diversity) * (1 - Math.exp(-dtYears / 3e7));
    const frac = total > 0 ? lost / total : 0;
    const pulse = Math.min(0.9, frac * 0.8 + (shock > 0.3 ? Math.min(0.5, shock * 0.15) * Math.min(1, dtYears / 1e4) : 0));
    this.diversity *= 1 - pulse;
    this.pulse = this.pulse * Math.exp(-dtYears / 2e6) + pulse;
    this.stressLost = this.stressLost * Math.exp(-dtYears / 2e6) + lost;
    if (this.pulse > 0.3 && this.stressLost >= 3 && this.clock - this.lastReport > 5e6) {
      this.stressLost = 0;
      const why = iceStress > 0.5 ? 'global glaciation' : shock > 0.3 ? (this.tFast > this.tSlow ? 'rapid warming' : 'rapid cooling') : 'a changing climate';
      const msg = `Mass extinction (${why}): about ${Math.round(Math.min(0.95, this.pulse) * 100)}% of lineages lost.`;
      this.log('extinction', msg);
      this.onEvent?.(msg, 'danger');
      this.lastReport = this.clock;
      this.pulse = 0;
    }
    this.prune();
    const last = this.curve[this.curve.length - 1];
    if (!last || this.clock - last[0] > 2e6 || Math.abs(this.diversity - last[1]) > 0.05) {
      this.curve.push([this.clock, this.diversity, this.living().length]);
      if (this.curve.length > 400) this.curve = this.curve.filter((_, i) => i % 2 === 0 || i === this.curve.length - 1);
    }
  }

  /** A new lineage: niche drifts, and sometimes it moves into a new habitat. */
  private split(c: Clade, env: EvoEnv): void {
    let habitat = c.habitat;
    if (c.habitat === 'vent' && this.rand() < 0.3) habitat = 'ocean';
    else if (c.habitat === 'ocean' && (c.group === 'archaea' || c.group === 'bacteria') && this.rand() < 0.15) habitat = 'vent';
    else if ((c.group === 'cyanobacteria' || c.group === 'algae') && c.habitat !== 'ice' && env.iceFrac > 0.05 && this.living().filter((k) => k.habitat === 'ice').length < 3 && this.rand() < 0.08) habitat = 'ice';
    else if (c.group === 'bacteria' && env.landFrac > 0.02 && this.rand() < 0.1) habitat = 'land';
    // Drift toward where the habitat actually is (selection), plus random variation.
    const h = env.hist[habitat];
    let mean = c.Topt,
      wsum = 0,
      acc = 0;
    for (let i = 0; i < BIN_N; i++) {
      acc += h[i] * (BIN_T0 + (i + 0.5) * BIN_W);
      wsum += h[i];
    }
    if (wsum > 0) mean = acc / wsum;
    const Topt = clamp(c.Topt + 0.25 * (mean - c.Topt) + this.gauss() * 6, habitat === 'vent' ? 300 : 240, habitat === 'vent' ? 395 : 360);
    const width = clamp(c.width * Math.exp(this.gauss() * 0.15), 4, 18);
    this.spawn(c, c.group, habitat, Topt, width);
  }

  /** Keep the stored tree small: forget the oldest dead tips. */
  private prune(): void {
    if (this.clades.length <= 220) return;
    const parents = new Set(this.clades.filter((c) => c.died === null).map((c) => c.parent));
    const dead = this.clades.filter((c) => c.died !== null && !parents.has(c.id) && c.name !== 'LUCA').sort((a, b) => (a.died ?? 0) - (b.died ?? 0));
    const drop = new Set(dead.slice(0, this.clades.length - 200).map((c) => c.id));
    this.clades = this.clades.filter((c) => !drop.has(c.id));
  }

  /** Sudden catastrophe (impact winter, sterilizing heat): fraction of lineages killed. */
  catastrophe(severity: number, why: string): void {
    if (!this.has('cells')) return;
    let lost = 0;
    const liv = this.living();
    for (const c of liv) {
      const tough = c.group === 'archaea' || c.group === 'bacteria' ? 0.3 : c.habitat === 'vent' ? 0.2 : 1;
      if (this.rand() < severity * tough) {
        const kin = this.living().filter((k) => k.group === c.group);
        if (kin.length <= 1 && severity < 0.99) continue;
        c.died = this.clock;
        lost++;
      }
    }
    if (lost === 0) return;
    this.diversity *= 1 - clamp(severity, 0, 0.95);
    const msg = `Mass extinction (${why}): ${Math.round((100 * lost) / Math.max(liv.length, 1))}% of lineages lost.`;
    this.log('extinction', msg);
    this.onEvent?.(msg, 'danger');
    this.lastReport = this.clock;
  }

  /** Microbial colour in the sea: purple (early anoxygenic microbes) or the star-adapted pigment. */
  dominantOcean(): LifeGroup | null {
    let best: Clade | null = null;
    for (const c of this.clades) if (c.died === null && c.habitat === 'ocean' && (!best || c.share > best.share)) best = c;
    if (!best) return null;
    if (this.has('photosynthesis')) return this.has('multicellular') ? 'algae' : 'cyanobacteria';
    return best.group;
  }

  serialize(): unknown {
    return { clock: this.clock, achieved: this.achieved, clades: this.clades, events: this.events, diversity: this.diversity, curve: this.curve, progress: this.progress, nextId: this.nextId, rng: this.rngState, tSlow: this.tSlow, tFast: this.tFast, hostile: this.hostile };
  }

  restore(o: any): void {
    if (!o) return;
    this.clock = o.clock ?? 0;
    this.achieved = { ...(o.achieved ?? {}) };
    this.clades = (o.clades ?? []).map((c: Clade) => ({ ...c }));
    this.events = (o.events ?? []).slice();
    this.diversity = o.diversity ?? 0;
    this.curve = (o.curve ?? []).map((p: number[]) => p.slice());
    this.progress = o.progress ?? 0;
    this.nextId = o.nextId ?? this.clades.reduce((m, c) => Math.max(m, c.id + 1), 1);
    this.rngState = o.rng ?? this.rngState;
    this.tSlow = o.tSlow ?? NaN;
    this.tFast = o.tFast ?? NaN;
    this.hostile = o.hostile ?? 0;
  }
}
