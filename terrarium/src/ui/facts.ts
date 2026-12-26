/** Turns simulation state into words. */
import { ACT_TEXT, Agent, fullness, hunger, isAdult, lengthOf } from '../sim/agents';
import { ANIMALS, ANIMAL_IDS, AnimalId } from '../sim/species';
import { PLANTS, Plant } from '../sim/plants';
import { Item, World } from '../sim/world';
import { clamp } from '../sim/rng';

export const PLURAL: Record<AnimalId, string> = { springtail: 'springtails', woodlouse: 'woodlice', worm: 'earthworms', snail: 'snails', spider: 'jumping spiders', centipede: 'centipedes' };
export const days = (d: number) => (d < 1 ? `${Math.max(1, Math.round(d * 24))} hours` : d < 1.5 ? '1 day' : `${Math.round(d)} days`);
export const clockText = (t: number) => { const m = Math.floor((t % 1) * 1440); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const census = (w: World) => { const n = ANIMAL_IDS.reduce((a, k) => a + w.count[k], 0); return `${w.plants.length} plant${w.plants.length === 1 ? '' : 's'}, ${n} animal${n === 1 ? '' : 's'}`; };
export interface Meter { label: string; v: number }
export interface Facts { title: string; latin: string; line: string; now: string; meters: Meter[]; notes: string[] }

export function agentFacts(w: World, a: Agent): Facts {
  const d = ANIMALS[a.sp], mm = lengthOf(a) * 10, notes: string[] = [], T = w.env.tAir, wt = w.env.wet(w.ter.cell(a.x, a.z));
  const stage = isAdult(a) ? 'adult' : a.body < d.mass * d.mature * 0.4 ? 'juvenile' : 'half grown'; let now: string = ACT_TEXT[a.act]; const other = a.tid ? w.agentById(a.tid) : undefined;
  if ((a.act === 'chase' || a.act === 'stalk' || a.act === 'pounce') && other) now = `${ACT_TEXT[a.act].split(' ')[0]} a ${ANIMALS[other.sp].name.toLowerCase()}`; if (a.act === 'eat') now = `Eating ${a.food === 'plant' ? 'a leaf' : a.food === 'algae' ? 'algae off the glass' : a.food === 'cell' ? (a.sp === 'worm' ? 'soil' : 'mould and microbes') : foodName(w, a)}`; if (a.act === 'curl' && a.sp !== 'woodlouse') now = 'Tucked into its shell';
  if (a.brood) notes.push(a.sp === 'woodlouse' ? `Carrying ${a.brood.k} young in her pouch` : `Carrying ${a.brood.k} egg${a.brood.k > 1 ? 's' : ''}`); if (a.young) notes.push(`${a.young} offspring so far`); if (a.kills) notes.push(`${a.kills} kill${a.kills > 1 ? 's' : ''}`);
  if (T < d.temp[1]) notes.push(`Too cold: it wants at least ${d.temp[1]} °C`); if (T > d.temp[2]) notes.push(`Too hot: it wants at most ${d.temp[2]} °C`); if (a.hyd < 0.3) notes.push('Drying out'); if (wt < 0.2 && d.dry > 0.8) notes.push('The ground here is too dry for it'); if (a.age > d.life * 0.9) notes.push('Near the end of its life'); if (a.health < 0.6 && a.why) notes.push(`Weakened by ${a.why}`);
  return { title: d.name, latin: d.latin, line: `${d.sexes ? (a.female ? 'Female' : 'Male') : 'Hermaphrodite'}, ${stage}, ${days(a.age)} old, ${mm.toFixed(mm < 10 ? 1 : 0)} mm`.replace('Hermaphrodite, ', a.sp === 'springtail' ? '' : 'Hermaphrodite, ').replace(/^./, (c) => c.toUpperCase()), now, notes, meters: [{ label: 'Health', v: a.health }, { label: 'Fed', v: 1 - hunger(a) }, { label: 'Gut', v: fullness(a) }, { label: 'Water', v: a.hyd }, { label: 'Rested', v: 1 - a.tired }] };
}
function foodName(w: World, a: Agent) { const it = w.itemById(a.holding || a.tid); return !it ? 'its food' : it.kind === 'corpse' ? `a ${ANIMALS[it.sp as AnimalId].name.toLowerCase()}` : it.kind === 'cap' ? 'a mushroom' : 'a dead leaf'; }
export function plantFacts(w: World, p: Plant): Facts {
  const d = PLANTS[p.sp], n = p.leaves.length, eaten = p.leaves.reduce((s, l) => s + l.eat, 0) / Math.max(1, n), sen = p.leaves.reduce((s, l) => s + l.sen, 0) / Math.max(1, n), wet = w.env.wet(w.ter.cell(p.x, p.z)), T = w.env.tAir, notes: string[] = []; if (wet < d.wet[1]) notes.push('Its soil is too dry'); if (wet > d.wet[2]) notes.push('Its roots are waterlogged'); if (T < d.temp[1]) notes.push('Too cold to grow well'); if (T > d.temp[2]) notes.push('Too hot to grow well'); if (eaten > 0.12) notes.push(`${Math.round(eaten * 100)}% of its leaf has been eaten`); if (p.why && p.health < 0.6) notes.push(`Struggling: ${p.why}`);
  return { title: d.name, latin: d.latin, line: `${n} ${n === 1 ? 'leaf' : 'leaves'}, ${days(p.age)} old`, now: p.health < 0.35 ? 'Dying back' : p.turgor < 0.6 ? 'Wilting' : w.env.sun < 0.08 ? 'Respiring in the dark' : 'Photosynthesising', notes, meters: [{ label: 'Health', v: p.health }, { label: 'Turgor', v: p.turgor }, { label: 'Leaf', v: 1 - Math.min(1, eaten + sen * 0.6) }] };
}
export function itemFacts(it: Item): Facts {
  const left = clamp(it.c / it.c0), m = [{ label: 'Remaining', v: left }]; if (it.kind === 'cap') return { title: 'Mushroom', latin: 'Mycena sp.', line: `${days(it.age)} old`, now: it.age < 3 ? 'Swelling with water' : 'Collapsing', notes: ['The fruit of the fungus that rots the litter'], meters: [] };
  if (it.kind === 'corpse') { const d = ANIMALS[it.sp as AnimalId]; return { title: `Dead ${d.name.toLowerCase()}`, latin: d.latin, line: `Dead for ${days(it.age)}`, now: it.holder ? 'Being eaten' : 'Decomposing', notes: ['What is left feeds the soil'], meters: m }; }
  return { title: 'Dead leaf', latin: it.sp === 'beech' ? 'Fagus sylvatica' : PLANTS[it.sp as 'fern'].latin, line: `Fell ${days(it.age)} ago`, now: 'Decomposing', notes: [], meters: m };
}
export interface Trouble { text: string; advice: string }
/** What a careful keeper would notice first. */
export function troubles(w: World): Trouble[] {
  const e = w.env, o: Trouble[] = []; let wet = 0, pond = 0; for (const i of w.ter.cells) { wet += e.wet(i); pond += e.surf[i] > 0.2 ? 1 : 0; } wet /= w.ter.cells.length; pond /= w.ter.cells.length;
  if (e.o2pct < 14) o.push({ text: 'Oxygen is low', advice: 'Open the lid for a while.' }); if (e.co2ppm > 30000) o.push({ text: 'The air is stale', advice: 'Lift the lid to let it breathe.' }); if (e.tAir > 31) o.push({ text: 'Too hot', advice: 'Cool the room or dim the light.' }); if (e.tAir < 7) o.push({ text: 'Too cold', advice: 'Warm the room.' }); if (wet < 0.26) o.push({ text: 'The soil is dry', advice: 'Mist or pour some water.' }); if (wet > 0.985 && pond > 0.25) o.push({ text: 'Waterlogged', advice: 'Drain it, or let it air.' }); return o;
}
