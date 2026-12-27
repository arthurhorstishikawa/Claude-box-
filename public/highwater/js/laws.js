// The laws of the village. Each one does some good and costs something, and the grown folk vote on it.
// Rules only: the panel is in ui.js. Whoever leads may pass a law against the vote, but people take it badly.
import { BUILD, DEEP } from './defs.js';
import { grown, old } from './people.js';
import { YEAR } from './weather.js';
import { landed } from './war.js';
import { KIND, idx, inside } from './terrain.js';
import { clamp, hash2 } from './util.js';

const job = (g, p) => (p.job && g.bmap?.get(p.job)?.kind) || '',
  wet = g => g.weather.discharge > 18,
  parent = (g, p) => g.people.some(q => q.par?.includes(p.name) && !grown(q, g.t));
/** good and bad are what it does; mood is what it adds to the spirit while it stands; `not` cannot stand beside it; yes says how one person leans, above nought for it. */
export const LAWS = {
  ration: {
    name: 'Rationing',
    good: 'Everyone eats a quarter less.',
    bad: 'The hurt heal slower, and nobody likes it.',
    mood: -0.08,
    yes: (g, p) => (g.foodDays < 5 ? 0.8 : g.foodDays < 10 ? 0.25 : -0.6) - (old(p, g.t) ? 0.1 : 0),
  },
  feast: {
    name: 'Harvest feast',
    good: 'One day each autumn everyone feasts, and spirits soar.',
    bad: 'It eats two days of food. No feast is held if stores are low.',
    mood: 0.01,
    yes: g => (g.foodDays > 8 ? 0.6 : -0.3),
  },
  rest: {
    name: 'Day of rest',
    good: 'Every sixth day is free, which lifts spirits all year.',
    bad: 'Only guards, healers and stokers work that day.',
    mood: 0.09,
    not: 'long',
    yes: (g, p) => (p.job ? 0.45 : 0.1) - (g.foodDays < 5 ? 0.8 : 0),
  },
  long: {
    name: 'Long days',
    good: 'Work starts before dawn and ends after dark, about a tenth more of it.',
    bad: 'Tired people heal slower and grumble.',
    mood: -0.07,
    not: 'rest',
    yes: (g, p) =>
      (p.job ? -0.35 : 0.15) + (g.foodDays < 5 ? 0.45 : 0) + (p.trait === 'strong' || p.trait === 'hardy' ? 0.35 : 0),
  },
  curfew: {
    name: 'Storm curfew',
    good: 'Everyone goes indoors by themselves when a storm turns dangerous.',
    bad: 'All work stops until it has passed.',
    mood: 0,
    yes: (g, p) =>
      0.15 +
      (g.stats.storms > 2 ? 0.25 : 0) +
      (g.stats.lost ? 0.2 : 0) +
      (parent(g, p) ? 0.2 : 0) -
      (p.trait === 'brave' ? 0.5 : 0),
  },
  clear: {
    name: 'Clear the low ground',
    good: 'When the river runs high, people from low homes sleep on higher ground.',
    bad: 'Crowded nights wear on them.',
    mood: -0.01,
    yes: (g, p) => (g.stats.crest > 24 ? 0.4 : 0.05) + (lowHome(g, g.bmap?.get(p.home)) ? 0.35 : -0.05),
  },
  code: {
    name: 'Building code',
    good: 'Everything you build from now on stands 14 km/h more wind.',
    bad: 'New buildings cost a quarter more wood and stone.',
    mood: 0,
    yes: (g, p) => (g.stats.storms > 3 ? 0.35 : 0) + (job(g, p) === 'lumber' || job(g, p) === 'quarry' ? -0.25 : 0.05),
  },
  banked: {
    name: 'Banked fires',
    good: 'Kilns and furnaces throw no sparks.',
    bad: 'They stand cold whenever it is dry and windy.',
    mood: 0,
    yes: (g, p) => (BUILD[job(g, p)]?.hot ? -0.7 : 0.12) + 0.5 * (g.weather.dryness || 0),
  },
  woods: {
    name: 'Forest law',
    good: 'Only full-grown trees are felled, and each one is planted again.',
    bad: 'Woodcutters bring in a sixth less.',
    mood: 0.01,
    yes: (g, p) => (job(g, p) === 'lumber' ? -0.6 : 0.15) + (p.trait === 'green' ? 0.4 : 0) - (g.res.wood < 30 ? 0.4 : 0),
  },
  open: {
    name: 'Open gates',
    good: 'Wanderers come twice as often, and are less choosy.',
    bad: 'Fever comes and spreads more easily.',
    mood: 0,
    not: 'closed',
    yes: (g, p) => (g.housing > g.pop + 2 ? 0.3 : -0.35) + (p.trait === 'kind' ? 0.4 : 0) - (g.sickly ? 0.4 : 0),
  },
  closed: {
    name: 'Closed gates',
    good: 'Fever spreads a third less.',
    bad: 'No wanderers join you.',
    mood: -0.01,
    not: 'open',
    yes: (g, p) => (g.sickly ? 0.55 : -0.3) + (p.trait === 'kind' ? -0.3 : 0) + (g.housing < g.pop ? 0.3 : 0),
  },
  apart: {
    name: 'The sick stay home',
    good: 'People with fever pass it on half as easily.',
    bad: 'They do no work until they are well.',
    mood: 0,
    yes: (g, p) => 0.2 + (g.sickly ? 0.4 : 0) - (p.sick > 0 ? 0.5 : 0),
  },
  drill: {
    name: 'Everyone drills',
    good: 'Every fit adult takes up a spear when raiders land.',
    bad: 'Drill takes a little time from all other work.',
    mood: -0.02,
    yes: (g, p) => (g.stats.raids ? 0.45 : -0.2) + (p.trait === 'brave' ? 0.5 : 0) - (old(p, g.t) ? 0.3 : 0),
  },
  tax: {
    name: 'Market tax',
    good: 'The village store keeps a third of every sale, not a tenth.',
    bad: 'Sellers have less to spend.',
    mood: -0.03,
    needs: 'coin',
    yes: (g, p) => (p.purse > 12 * (g.level || 1) ? -0.5 : 0) + (g.res.coin < 100 ? 0.35 : -0.25),
  },
};
export const NEED = 1; // the size of village, as an era, that has laws
export const has = (g, k) => !!g.laws?.includes(k);

/** How the grown folk would vote today. A few always see things their own way. */
export function vote(g, k) {
  let yes = 0,
    no = 0;
  for (const p of g.people)
    if (grown(p, g.t) && !p.dead) {
      const c = hash2(p.id, k.charCodeAt(0) * 7 + k.charCodeAt(1), 17) - 0.5;
      if (LAWS[k].yes(g, p) + c * 1.5 > 0) yes++;
      else no++;
    }
  return { yes, no };
}
/** Why a law cannot be passed or lifted just now, or ''. */
export function barred(g, k) {
  return g.era < NEED ? 'young' : LAWS[k].needs && !g.known[LAWS[k].needs] ? 'lore' : g.council === Math.floor(g.t) ? 'met' : '';
}
/** Pass a law, or lift it. The council sits once a day. Returns the vote, or null if it could not be done. */
export function decree(g, k) {
  if (!LAWS[k] || barred(g, k)) return null;
  const on = !has(g, k),
    v = vote(g, k),
    L = LAWS[k],
    out = on && L.not && has(g, L.not) ? L.not : '',
    most = v.yes >= v.no;
  g.laws = (g.laws || []).filter(q => q !== k && q !== out);
  if (on) g.laws.push(k);
  g.council = Math.floor(g.t);
  g.stats.laws = Math.max(g.stats.laws || 0, g.laws.length);
  const sore = on ? !most : most && v.yes > v.no * 2;
  if (sore) g.spirit = clamp(g.spirit - 0.06);
  for (const p of g.people) p.think = 0;
  g.say(
    on
      ? `${L.name} is now law, ${v.yes} for and ${v.no} against${out ? `. ${LAWS[out].name} is lifted` : ''}${sore ? '. Most did not want it' : ''}`
      : `${L.name} is no longer law${sore ? '. Many are sorry to see it go' : ''}`,
    sore ? 'warn' : 'good',
  );
  return { ...v, on, sore };
}
/** What the laws do to the spirit. More than five, or seven with a village hall, and people feel hemmed in. */
export const mood = g =>
  (g.laws || []).reduce((s, k) => s + (LAWS[k]?.mood || 0), 0) - 0.03 * Math.max(0, (g.laws?.length || 0) - room(g));
export const room = g => (g.buildings.some(b => b.kind === 'hall' && b.prog >= 1) ? 7 : 5);
export const mouthful = g => (has(g, 'ration') ? 0.75 : 1);
export const mending = g => (has(g, 'ration') ? 0.7 : 1) * (has(g, 'long') ? 0.8 : 1);
export const effort = g => (has(g, 'drill') ? 0.96 : 1);
export const share = g => (has(g, 'tax') ? 0.33 : 0.1);
export const spread = g => (has(g, 'open') ? 1.35 : 1) * (has(g, 'closed') ? 0.67 : 1);

/** What a building costs here, with the code to be met. */
export function costOf(g, kind) {
  const c = BUILD[kind].cost;
  if (!coded(g, kind)) return c;
  const o = { ...c };
  for (const k of ['wood', 'stone']) if (o[k]) o[k] = Math.round(o[k] * 1.25);
  return o;
}
export const coded = (g, kind) => has(g, 'code') && BUILD[kind].resist < 200 && !DEEP.includes(kind);
/** Fires are banked on a dry, windy day. */
export const banked = (g, b) => has(g, 'banked') && !!BUILD[b.kind].hot && g.weather.dryness > 0.5 && g.weather.gust > 30;
/** Weather that sends everyone indoors under the curfew. */
export const curfew = g => {
  if (!has(g, 'curfew')) return false;
  const s = g.weather.now;
  return g.weather.gust > 58 || s.hail > 0.8 || s.bolt > 0.25 || s.snow > 0.65 || s.dust > 0.55 || !!g.weather.twister;
};
/** Whether a home stands low enough to be left when the river is up. */
function lowHome(g, b) {
  if (!b || b.stilts || BUILD[b.kind].floats) return false;
  const r = g.floodRisk(b);
  return r === null ? g.terrain.base[idx(b.x, b.z)] - g.terrain.plain(b.z) < 0.6 : r > 0.6;
}
export const leave = (g, b) => has(g, 'clear') && wet(g) && lowHome(g, b);

const KEEP = ['guard', 'tower', 'ballista', 'healer', 'midwife', 'engine', 'plant', 'boathouse', 'firehall', 'tavern', 'sky'];
export const restDay = g => (has(g, 'rest') && Math.floor(g.t) % 6 === 5) || g.feastTill > g.t;
/** Where someone spends a free day: about the fire in good weather, else the tavern or home. */
export function holiday(g, p) {
  if (!restDay(g) || g.res.food < g.pop || g.fires.length || landed(g) || KEEP.includes(job(g, p))) return null;
  const now = g.weather.now,
    h = g.center(g.hearth),
    foul = now.rain > 0.15 || now.snow > 0.2 || now.wind > 45 || now.temp < 0 || now.temp > 34,
    inn = g.buildings.find(b => b.kind === 'tavern' && b.open),
    b = foul || p.id % 3 === 0 ? (inn && p.id % 2 ? inn : g.byId(p.home)) : null;
  if (b) {
    const c = g.center(b);
    return { key: 'home' + b.id, x: c.x, z: c.z, target: b.id, act: 'home' };
  }
  const k = Math.floor(g.t * 9 + p.id * 0.61);
  for (let n = 0; n < 5; n++) {
    const a = (p.id * 2.39 + k * 1.3 + n) % 6.283,
      r = 3 + ((p.id * 5 + k * 3 + n * 2) % 6),
      x = h.x + Math.cos(a) * r,
      z = h.z + Math.sin(a) * r,
      i = idx(x | 0, z | 0);
    if (inside(x | 0, z | 0) && !g.occ[i] && g.water.h[i] < 0.05 && g.terrain.kind[i] !== KIND.BED)
      return { key: 'ease' + k, x, z, act: 'idle', near: 0.9 };
  }
  return { key: 'idle', x: h.x + Math.cos(p.id) * 2.7, z: h.z + Math.sin(p.id) * 2.7, act: 'idle', near: 1 };
}
/** The autumn feast, on the first fine day for it. */
export function feast(g) {
  const yr = Math.floor((g.t + g.weather.flip) / YEAR),
    now = g.weather.now;
  if (
    !has(g, 'feast') ||
    g.feasted === yr ||
    g.season !== 2 ||
    g.dayFrac < 0.4 ||
    g.dayFrac > 0.55 ||
    g.danger() ||
    now.rain > 0.2 ||
    g.foodDays < 7
  )
    return false;
  g.feasted = yr;
  g.res.food -= g.mouths * 0.78 * 2;
  g.spirit = clamp(g.spirit + 0.2);
  g.feastTill = g.t + 0.4;
  for (const p of g.people) p.think = 0;
  g.stats.feasts = (g.stats.feasts || 0) + 1;
  g.say('The harvest feast! Fires are lit and nobody works tonight.', 'good', g.center(g.hearth));
  return true;
}
/** Who fights beside the guard when everybody drills. */
export const militia = (g, p) =>
  has(g, 'drill') && landed(g) && !p.trip && !p.away && p.hp > 0.6 && !(p.sick > 0) && grown(p, g.t) && !old(p, g.t);
