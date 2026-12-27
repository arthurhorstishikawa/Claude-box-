/**
 * What is on screen while the game starts: three opening logos, then the loading page with a word on how the picture is made.
 * The companies are invented. The techniques are not: each one names something the renderer or the simulation really does,
 * and only those switched on at the current quality are listed.
 */
import { h } from './dom';
import { QUALITY, QualityId } from '../render/quality';
import { BIRD_TRIANGLES } from './lod';

const svg = (cls: string, box: string, body: string) => { const e = h('div.mark'); e.innerHTML = `<svg class="${cls}" viewBox="${box}" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`; return e; };
/** A wren with its tail cocked, standing on a thimble. */
const WREN = () => { let dots = ''; for (let r = 0; r < 4; r++) for (let i = 0; i < 7 - (r % 2); i++) { const y = 131 + r * 11, half = 27 + r * 2.4, x = 100 + ((i + (r % 2 ? 0.5 : 0)) / 6 - 0.5) * 2 * (half - 6); dots += `<circle cx="${x.toFixed(1)}" cy="${y}" r="2"/>`; } return svg('wren', '0 0 200 200', `<g fill="#26301c"><path d="M62 92C60 74 72 56 92 55c5-12 18-18 29-14 7 2 11 7 13 12l18 5-18 5c0 17-10 34-27 38-15 4-29 1-36-6L48 62l-9-27 10-3 12 26z"/><path d="M96 98l-3 20h5l4-19zM108 97l1 21h5l0-23z"/></g><circle cx="121" cy="52" r="2.6" fill="#efe8d6"/><path d="M79 76c12 8 25 6 33-6" stroke="#efe8d6" stroke-width="2.5"/><path d="M74 120h52l9 62c.6 5-2 8-7 8H72c-5 0-7.600-3-7-8z" fill="#b5532d"/><path d="M66 176h68" stroke="#efe8d6" stroke-width="2.500"/><g fill="#efe8d6">${dots}</g>`); };
/** Daylight above, layers of soil below. */
const LOAM = () => { let rays = ''; for (let i = 0; i <= 12; i++) { const a = Math.PI + (i / 12) * Math.PI, r = i % 2 ? 62 : 74; rays += `<path pathLength="1" d="M${(100 + Math.cos(a) * 46).toFixed(1)} ${(98 + Math.sin(a) * 46).toFixed(1)}L${(100 + Math.cos(a) * r).toFixed(1)} ${(98 + Math.sin(a) * r).toFixed(1)}"/>`; } let beds = ''; for (let i = 0; i < 6; i++) { const y = 110 + i * 12, w = Math.sqrt(Math.max(0, 74 * 74 - (y - 98) ** 2)); beds += `<path pathLength="1" d="M${(100 - w).toFixed(1)} ${y}q${(w / 2).toFixed(1)} ${i % 2 ? 7 : -6} ${w.toFixed(1)} 0t${w.toFixed(1)} 0"/>`; } return svg('loam draw', '0 0 200 200', `<path d="M66 98a34 34 0 0 1 68 0z" fill="#f0b04e"/><g stroke="#f0b04e" stroke-width="5">${rays}</g><g stroke="#d9c3a4" stroke-width="5">${beds}</g>`); };
/** Footprints of something with many legs. */
const TRACK = () => { let p = ''; for (let i = 0; i < 30; i++) { const t = i / 29, x = 22 + t * 236, y = 70 + Math.sin(t * 9.2) * 30, a = Math.atan2(Math.cos(t * 9.2) * 30 * 9.2, 236), nx = -Math.sin(a), ny = Math.cos(a); for (const s of [-1, 1]) { const o = s * 11, f = s * 21, l = -7; p += `<path style="animation-delay:${(t * 0.85 + (s > 0 ? 0.02 : 0)).toFixed(2)}s" d="M${(x + nx * o).toFixed(1)} ${(y + ny * o).toFixed(1)}L${(x + nx * f + Math.cos(a) * l).toFixed(1)} ${(y + ny * f + Math.sin(a) * l).toFixed(1)}"/>`; } } return svg('track', '0 0 280 140', `<g stroke="#cfe8df" stroke-width="4">${p}</g>`); };

interface Tech { sign: string; name: string; what: string; if?: (q: (typeof QUALITY)[QualityId]) => boolean; art?: () => HTMLElement }
const TECH: Tech[] = [
  { sign: 'LOD', name: 'Level of detail', what: 'Up close an animal gets every hair and feather. As you pull back it is swapped for lighter models you cannot tell apart at that size.', art: () => { const t = BIRD_TRIANGLES; return h('figure.lod', null, h('img', { src: `${import.meta.env.BASE_URL}cards/lod.webp`, alt: 'The same zebra finch as three wire models, from dense to sparse' }), h('figcaption', null, ...t.map((n) => h('span', null, n.toLocaleString('en'), h('small', null, 'triangles'))))); } },
  { sign: 'PBR', name: 'Physically based rendering', what: 'Bark, chitin, wet soil and glass each scatter light by the same measured rules, so they stay believable at noon and by moonlight.' },
  { sign: 'SSAO', name: 'Screen space ambient occlusion', what: 'Darkens the places skylight can hardly reach, like the gap under a leaf or the fold behind a wing.', if: (q) => q.ao },
  { sign: 'PCSS', name: 'Percentage closer soft shadows', what: 'A shadow is crisp where a stem meets the ground and softens with distance from whatever casts it.' },
  { sign: 'IBL', name: 'Image based lighting', what: 'The room around the glass is a real place, photographed in every direction. It lights the scene and shows in the reflections.' },
  { sign: 'SSS', name: 'Subsurface scattering', what: 'Light passes into leaves, petals and thin skin and comes out again somewhere else. It is why a fern glows from behind.' },
  { sign: 'DOF', name: 'Depth of field', what: 'The lens behaves like one held a few centimetres away, so only a thin slice of the world is sharp.', if: (q) => q.dofTaps > 0 },
  { sign: 'GPU', name: 'Instanced skinning', what: 'Every leg, antenna and wing is bent on the graphics chip, a whole species in a single draw.' },
  { sign: 'C:N', name: 'Closed nutrient ledger', what: 'Each milligram of carbon and nitrogen is counted. What a woodlouse eats has to come from a leaf, and goes back to the soil.' },
];

export class Boot {
  private el = h('div.boot'); private page = h('div.page'); private bar = h('u'); private word = h('p.note', { role: 'status' }, 'Preparing the glasshouse'); private tech = h('div.tech'); private cards: Promise<void>; private skip = () => {}; private turn = 0; private timer = 0; private list: Tech[] = [TECH[0]]; private since = 0;
  constructor(logos: boolean) {
    this.page.append(h('div.head', null, h('h1', null, 'Terrarium')), this.tech, h('div.foot', null, this.bar, this.word)); this.el.append(this.page); document.body.append(this.el);
    this.cards = logos ? this.play([[WREN(), 'Thimblewren', 'presents', 'one'], [LOAM(), 'Loamlight', 'Rendering', 'two'], [TRACK(), 'skitterwork', 'Animal behaviour', 'three']]) : Promise.resolve(); void this.cards.then(() => { this.since = performance.now(); this.next(); this.timer = window.setInterval(() => this.next(), 5200); });
  }
  private async play(all: [HTMLElement, string, string, string][]) {
    let stop = false, old: HTMLElement | null = null; for (const [mark, name, role, cls] of all) { if (stop) break; const c = h(`button.logo.${cls}`, { 'aria-label': `${name}, ${role}. Tap to skip` }, mark, h('b', null, name), h('small', null, role)); this.el.append(c); const gone = old; if (gone) setTimeout(() => gone.remove(), 400); /* each card fades in over the last */ await new Promise<void>((r) => { const t = window.setTimeout(r, 1750); this.skip = () => { stop = true; clearTimeout(t); r(); }; c.addEventListener('click', this.skip); }); old = c; }
    if (old) { const last: HTMLElement = old; last.classList.add('off'); setTimeout(() => last.remove(), 420); }
  }
  /** Only what this device will actually draw with. */
  quality(id: QualityId) { this.list = TECH.filter((t) => !t.if || t.if(QUALITY[id])); }
  private next() { const t = this.list[this.turn++ % this.list.length], c = h('div.item', null, h('b', null, t.sign), h('h2', null, t.name), h('p', null, t.what), t.art?.() ?? null); this.tech.replaceChildren(c); }
  progress(f: number) { this.bar.style.setProperty('--p', `${f * 100}%`); }
  say(t: string) { this.word.textContent = t; }
  get note() { return this.word; }
  fail(t: string) { this.skip(); clearInterval(this.timer); this.tech.replaceChildren(); this.say(t); }
  /** Waits for the logos, leaves the first note up long enough to read, then clears the screen. */
  async done(first: boolean) { this.progress(1); await this.cards; const left = (first ? 2600 : 900) - (performance.now() - this.since); if (left > 0) await new Promise<void>((r) => { const t = setTimeout(r, left); this.el.addEventListener('click', () => { clearTimeout(t); r(); }, { once: true }); }); clearInterval(this.timer); this.el.classList.add('gone'); setTimeout(() => this.el.remove(), 800); }
}
