/** The app: runs the clock, listens to fingers, and keeps the interface in step with the terrarium. */
import * as THREE from 'three';
import { Capacitor } from '@capacitor/core';
import { App as Native } from '@capacitor/app';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Assets } from './render/assets';
import { QUALITY, QualityId, drawnBySoftware, guessQuality } from './render/quality';
import { SCENES, SceneId, Stage } from './render/stage';
import { lengthOf } from './sim/agents';
import { CONTAINERS, ContainerId, scaleOfCon, wallU } from './sim/container';
import { BIRD_DECOR, DECOR, DecorKind } from './sim/decor';
import { PLANTS, PlantId, leafPose } from './sim/plants';
import { PRESETS, emptyWorld } from './sim/presets';
import { loadWorld, saveWorld } from './sim/save';
import { ANIMALS, AnimalId, BIRD_IDS, SMALL_IDS, isBird } from './sim/species';
import { clamp } from './sim/rng';
import { DAY, GroundTool, World } from './sim/world';
import { Meta, Prefs, Store, loadPrefs, savePrefs } from './store';
import { Boot } from './ui/boot';
import { h, icon } from './ui/dom';
import { Facts, PLURAL, agentFacts, census, clockText, days, decorFacts, eggFacts, itemFacts, nestFacts, plantFacts, troubles } from './ui/facts';
import { trends } from './ui/trends';

const SPEEDS = [0, 1, 5, 20, 60]; const stepFor = (s: number) => (s <= 1 ? 0.05 : s <= 5 ? 0.1 : 0.2);
type Pick = { type: 'agent' | 'plant' | 'item' | 'decor' | 'egg' | 'nest'; id: number };
interface Tool { name: string; hint: string; brush?: GroundTool | 'moss'; tap?: (x: number, z: number) => void; size?: boolean; pic?: string }
/** Present when the game is played as a page on claude.ai, where files are saved through the viewer. */
const hosted = (window as unknown as { claude?: { use(n: string): Promise<unknown> } }).claude;
const base = import.meta.env.BASE_URL, pic = (k: string) => `${base}cards/${k}.webp`;

export class Game {
  w!: World; st!: Stage; as = new Assets(); store = new Store(); prefs: Prefs = loadPrefs(); id = ''; speed = 1; before = 1;
  private canvas = document.getElementById('view') as HTMLCanvasElement; private ui = document.getElementById('ui')!; private last = 0; private acc = 0; private alpha = 1; private busy = true; private tool: Tool | null = null; private radius = 1.6; private pick: Pick | null = null; private following = false; private tab = 'Animals'; private open = ''; private slowUi = 0; private saveAt = 0; private dirtyBrush: { x: number; y: number } | null = null; private brushAt = 0;
  // ---- interface pieces
  private title = h('b'); private clock = h('small'); private alert = h('button.alert', { hidden: true, onclick: () => this.show('climate') }); private toastEl = h('div.toast', { role: 'status' }); private armed = h('div.armed', { hidden: true }); private ret = h('div.ret', { hidden: true });
  private panel = h('section.panel', { 'aria-live': 'off' }); private speeds = h('div.speeds', { role: 'group', 'aria-label': 'Speed' }); private nav: Record<string, HTMLButtonElement> = {}; private live: (() => void) | null = null;

  async start() {
    const boot = new Boot(this.prefs.logos);
    try {
      await this.store.open(); if (!(this.prefs.quality in QUALITY)) this.prefs.quality = ''; const q = (this.prefs.quality || guessQuality()) as QualityId; boot.quality(q); await this.as.load(QUALITY[q].aniso, (f) => boot.progress(f * 0.85));
      this.st = new Stage(this.canvas, this.as, q); this.st.dof = this.prefs.dof ? 1 : 0; await this.st.setScene((this.prefs.scene in SCENES ? this.prefs.scene : 'forest') as SceneId); boot.progress(0.92);
    } catch (e) { console.error(e); boot.fail(`This device could not start the 3D view (${(e as Error).message}). WebGL 2 is needed.`); return; }
    this.build(); const metas = await this.store.all(), m = metas.find((x) => x.id === this.prefs.last) ?? metas[0]; let ok = false; if (m) ok = await this.load(m, boot.note); if (!ok) this.fresh('woodland', 'Woodland jar');
    this.input(); this.resize(); addEventListener('resize', () => this.resize()); document.addEventListener('visibilitychange', () => { if (document.hidden) void this.save(true); this.last = 0; }); addEventListener('pagehide', () => void this.save()); if (Capacitor.isNativePlatform()) { void Native.addListener('backButton', () => { if (!this.back()) void Native.minimizeApp(); }); void Native.addListener('pause', () => void this.save()); }
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); void this.save().then(() => location.reload()); });
    const tuned = this.prefs.tuned, tier = this.st.quality; if (tuned?.q === tier) { this.st.tune(tuned.trim, tuned.dyn); this.st.render(0.016, 1, 1); } else this.st.calibrate(); this.st.onTune = () => { this.prefs.tuned = { q: tier, trim: this.st.trim, dyn: this.st.dynamic }; this.keep(); }; this.st.onTune();
    await boot.done(!this.prefs.met); this.busy = false; requestAnimationFrame(this.loop); if (drawnBySoftware()) setTimeout(() => this.toast('This browser is drawing without the graphics chip, which is very slow. Turn on hardware acceleration in its settings.', 9000), this.prefs.met ? 1200 : 8000); if (!this.prefs.met) { setTimeout(() => this.toast('Drag to look around. Tap an animal to meet it.', 6000), 1500); this.prefs.met = true; this.keep(); }
  }
  private keep() { savePrefs(this.prefs); }
  private resize() { this.st.resize(innerWidth, innerHeight); this.shift(); }

  // ---------------------------------------------------------------- the clock
  private loop = (t: number) => {
    requestAnimationFrame(this.loop); if (t - this.last < 10) return; // a 120 Hz screen gets every other frame
    const dt = this.last ? Math.min(0.1, (t - this.last) / 1000) : 0.016; this.last = t; if (this.busy || document.hidden) return;
    this.applyBrush(t); this.advance(dt); this.st.render(dt, this.alpha, this.speed || 1); this.reticle();
    if ((this.slowUi += dt) > 0.25) { this.slowUi = 0; this.refresh(); } if ((this.saveAt += dt) > 25) { this.saveAt = 0; void this.save(); }
  };
  private advance(dt: number) {
    if (!this.speed) return; const s = stepFor(this.speed), end = performance.now() + 11; this.acc += dt * this.speed; while (this.acc >= s) { this.w.step(s); this.acc -= s; if (performance.now() > end) break; } if (this.acc > s) this.acc = s; this.alpha = clamp(this.acc / s);
  }
  setSpeed(s: number) { if (s) this.before = s; this.speed = s; [...this.speeds.children].forEach((b, i) => { const on = SPEEDS[i] === s; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); }

  // ---------------------------------------------------------------- worlds
  private adopt(w: World, id: string) { this.w = w; this.id = id; this.thumb = ''; this.prefs.last = id; this.keep(); this.disarm(); this.select(null); this.acc = 0; this.st.setWorld(w); this.title.textContent = w.name; this.refresh(); }
  fresh(preset: string, name: string) { const seed = (Math.random() * 1e6) | 0, p = PRESETS.find((x) => x.id === preset), w = p ? p.build(seed) : emptyWorld(preset as ContainerId, seed); w.name = name; w.env.clock = 0.4; if (p) w.run(0.02); this.adopt(w, `t${Date.now().toString(36)}`); this.setSpeed(1); this.saveAt = 22; }
  private async load(m: Meta, note?: HTMLElement) {
    try { const j = await this.store.read(m.id); if (!j) return false; const w = loadWorld(j); w.name = m.name; if (this.prefs.away) await this.catchUp(w, m, note); this.adopt(w, m.id); return true; } catch (e) { console.error(e); this.toast(`${m.name} could not be opened. Its file may be damaged.`); return false; }
  }
  /** Lives through the time that passed while the app was closed, up to three terrarium days. */
  private async catchUp(w: World, m: Meta, note?: HTMLElement) { const d = Math.min(3, (Date.now() - m.updated) / 1000 / DAY), n = Math.floor(d * 40); if (n < 2) return; for (let i = 0; i < n; i++) { w.run(1 / 40); if (i % 4 === 0) { if (note) note.textContent = `Living through the ${days(d)} you were away`; await new Promise((r) => setTimeout(r)); } } }
  private saving = false;
  private thumb = '';
  async save(picture = false) {
    if (this.saving || !this.w || !this.id) return; this.saving = true;
    try { const w = this.w; if (picture || !this.thumb) this.portrait(); await this.store.write({ id: this.id, name: w.name, container: w.con.name, day: Math.floor(w.day) + 1, census: census(w), updated: Date.now(), thumb: this.thumb }, saveWorld(w)); }
    catch (e) { console.error(e); this.toast('Could not save. The device may be out of storage.'); } finally { this.saving = false; }
  }

  private portrait() { const st = this.st, lock = st.pipe.lock; st.pipe.lock = 0; st.pipe.fresh = true; st.rig.overview(() => { st.render(0, this.alpha, 1); this.thumb = st.snapshot(320, 320); }); st.pipe.lock = lock; st.pipe.fresh = true; st.render(0, this.alpha, 1); }

  // ---------------------------------------------------------------- fingers
  private input() {
    const c = this.st.rig; c.onTap = (x, y) => this.tap(x, y); c.onHold = (x, y) => this.knock(x, y); c.onUserPan = () => this.unfollow(); this.canvas.tabIndex = 0;
    addEventListener('keydown', (e) => { if ((e.target as HTMLElement).tagName === 'INPUT') return; if (e.key === ' ' && (e.target as HTMLElement).tagName !== 'BUTTON') { this.setSpeed(this.speed ? 0 : this.before); e.preventDefault(); } if (e.key === 'Escape') this.back(); });
  }
  private back(): boolean { if (document.body.classList.contains('photo')) { this.photo(false); return true; } if (this.tool) { this.disarm(); return true; } if (this.open) { this.close(); return true; } if (this.pick) { this.select(null); return true; } return false; }
  private tap(x: number, y: number) {
    if (document.body.classList.contains('photo')) return; if (this.tool) { const g = this.st.groundAt(x, y); if (this.tool.tap) { if (g) this.tool.tap(g.x, g.z); else this.toast('Tap the ground inside the glass.'); } return; }
    const p = this.hit(x, y); if (!p && this.open && !this.pick) { this.close(); return; } this.select(p);
  }
  /** A long press taps the glass: anything close by is startled. */
  private knock(x: number, y: number) { const g = this.st.groundAt(x, y); if (!g || this.tool) return; this.w.knock(g.x, g.y, g.z, 4.5 * scaleOfCon(this.w.con)); navigator.vibrate?.(12); this.toast('You tap the glass'); }
  private hit(x: number, y: number): Pick | null {
    const { w, st } = this, ray = st.rayAt(x, y), g = st.groundAt(x, y), gd = g ? g.distanceTo(ray.origin) : 1e9, px = (2 * Math.tan((st.rig.cam.fov * Math.PI) / 360)) / innerHeight; const a = st.creatures.pick(ray, 20 * px), at = a ? st.creatures.posOf(a) : null, ad = at ? at.distanceTo(ray.origin) : 1e9, near: Pick | null = a && ad < gd + 1.2 ? { type: 'agent', id: a } : null;
    if (w.con.birds && !(near && isBird(w.agentById(a)!.sp))) { // nests, boxes and trees stand above the ground, where the height field cannot see them
      for (const n of w.nests) { const q = new THREE.Vector3(n.x, n.y + 1, n.z), d = q.distanceTo(ray.origin); if (n.built > 0 && d < ad && ray.distanceToPoint(q) < 3.4 + 8 * px * d) { const e = w.eggs.find((x) => x.nest === n.id); return e ? { type: 'egg', id: e.id } : { type: 'nest', id: n.id }; } }
      const d = st.decor.pick(st.caster, BIRD_DECOR); if (d && d.dist < gd + 1.5 && d.dist < ad - 2) return { type: 'decor', id: d.id };
    }
    if (near) return near;
    let best: Pick | null = null, bt = gd + 0.2; const v = new THREE.Vector3(), night = 1 - w.env.sun;
    for (const p of w.plants) for (const l of p.leaves) { const o = leafPose(p, l, w.ter, w.con, night); v.set(o.bx + o.dx * o.len * 0.5, o.by + o.dy * o.len * 0.5, o.bz + o.dz * o.len * 0.5); const t = v.clone().sub(ray.origin).dot(ray.direction); if (t < bt && ray.distanceToPoint(v) < Math.max(o.wid * 0.5, Math.min(o.len * 0.3, 0.9)) + 6 * px * t) { bt = t; best = { type: 'plant', id: p.id }; } }
    if (best || !g) return best; for (const e of w.eggs) if (Math.hypot(e.x - g.x, e.z - g.z) < 0.35 && Math.abs(e.y - g.y) < 0.5) return { type: 'egg', id: e.id };
    let bi = 1; for (const it of w.items) { const q = Math.hypot(it.x - g.x, it.z - g.z) / (it.len * 0.42 + 0.15); if (q < bi) { bi = q; best = { type: 'item', id: it.id }; } } if (best) return best; const d = w.ter.ownerAt(g.x, g.z); return d >= 0 && w.decor.some((q) => q.id === d) ? { type: 'decor', id: d } : null;
  }

  // ---------------------------------------------------------------- tools
  private arm(t: Tool) {
    this.tool = t; this.select(null); if (innerWidth < 820) this.close(); this.st.rig.onDrag = t.brush ? (x, y, ph) => { this.dirtyBrush = ph === 'end' ? null : { x, y }; } : null; const size = h('input', { type: 'range', min: 0.8, max: this.w.con.birds ? 11 : 4, step: 0.1, value: this.radius, 'aria-label': 'Brush size', oninput: (e: Event) => { this.radius = +(e.target as HTMLInputElement).value; fill(e.target as HTMLInputElement); } });
    this.armed.replaceChildren(h('div', null, h('b', null, t.name), h('small', null, t.hint)), ...(t.brush || t.size ? [size] : []), h('button.btn', { onclick: () => this.disarm(true) }, 'Done')); fill(size); this.armed.hidden = false; this.marks();
  }
  private disarm(reopen = false) { this.tool = null; this.dirtyBrush = null; if (this.st) this.st.rig.onDrag = null; this.armed.hidden = true; if (reopen && innerWidth < 820) this.show('add'); else this.marks(); }
  private marks() { for (const b of this.panel.querySelectorAll('.thing')) b.classList.toggle('on', !!this.tool && b.getAttribute('data-name') === this.tool.name); }
  private applyBrush(t: number) {
    const b = this.dirtyBrush, k = this.tool?.brush; if (!b || !k || t - this.brushAt < 70) return; this.brushAt = t; const g = this.st.groundAt(b.x, b.y); if (!g) return; if (k === 'moss') this.w.addMoss(g.x, g.z, this.radius, 0.35); else this.w.brush(k, g.x, g.z, this.radius, k === 'gravel' || k === 'sand' ? 0.09 : 0.12);
  }
  private place(name: string, hint: string, tap: (x: number, z: number) => void, img?: string): Tool { return { name, hint, tap, pic: img }; }
  private tools(): Record<string, Tool[]> {
    const w = () => this.w, birds = !!this.w.con.birds, big = birds ? 9 : 1; const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
    return {
      ...Object.fromEntries((birds ? [['Birds', BIRD_IDS], ['Animals', SMALL_IDS]] : [['Animals', SMALL_IDS]] as const).map(([t, ids]) => [t, (ids as AnimalId[]).map((k) => this.place(ANIMALS[k].name, ANIMALS[k].blurb, (x, z) => { const d = ANIMALS[k], room = isBird(k) ? Math.round(d.cap * 1.3) : Math.max(2, Math.round(w().cap(k) * Math.min(1.3, w().ter.cells.length / 900))); if (w().count[k] >= room) { this.toast(`${cap(PLURAL[k])} are already crowded in here.`); return; } w().addAnimal(k, x, z, Math.min(d.group, k === 'springtail' ? 12 : d.group > 3 && !isBird(k) ? 3 : isBird(k) ? 2 : 1)); this.placed(); }, k))])),
      Plants: (Object.keys(PLANTS) as PlantId[]).map((k) => this.place(PLANTS[k].name, PLANTS[k].blurb, (x, z) => { if (w().plants.length >= 60) { this.toast('There is no room for another plant.'); return; } w().addPlant(k, x, z, 0.5); this.placed(); }, k)).concat([{ name: 'Moss', hint: 'Drag to lay a living carpet', brush: 'moss', pic: 'moss' }]),
      Ground: ([['soil', 'Soil', 'Drag to heap it up'], ['sand', 'Sand', 'Drains fast, holds no food'], ['gravel', 'Gravel', 'A drainage layer below the soil'], ['pond', 'Pool', 'Presses a lined hollow for water'], ['dig', 'Dig', 'Drag to take ground away']] as const).map(([k, n, t]) => ({ name: n, hint: t, brush: k as GroundTool, pic: k })),
      'Wood and stone': (Object.keys(DECOR) as DecorKind[]).filter((k) => birds || !BIRD_DECOR.includes(k)).sort((a, b) => +BIRD_DECOR.includes(b) - +BIRD_DECOR.includes(a)).map((k) => this.place(DECOR[k].name, DECOR[k].blurb, (x, z) => { if (w().decor.length >= 24) { this.toast('There is no room for more.'); return; } w().addDecor(k, x, z); this.placed(); }, k)),
      'Soil life': [this.place('Leaf mould', 'Live bacteria and fungi to rot the litter', (x, z) => { w().inoculate(x, z); this.placed('Microbes added'); }, 'mould'), this.place('Dead leaves', 'Food for woodlice, worms and fungi', (x, z) => { w().addLitter(x, z, 4); this.placed(); }, 'litter'), this.place('Algae', 'A green film on the glass for snails', () => { w().seedAlgae(0.05); this.placed('Algae wiped on the glass'); }, 'algae')],
      Water: [this.place('Pour', birds ? 'A cupful at a time' : 'A tablespoon at a time', (x, z) => { w().pour(x, z, 12 * big, birds ? 5 : undefined); this.placed(); }, 'pour')],
    };
  }
  private placed(msg?: string) { navigator.vibrate?.(8); if (msg) this.toast(msg); }

  // ---------------------------------------------------------------- selection
  private select(p: Pick | null) { this.unfollow(); this.pick = p; if (!p) { this.ret.hidden = true; if (this.open === 'card') this.close(); return; } this.show('card'); }
  private unfollow() { if (!this.following) return; this.following = false; this.st.rig.follow = null; this.st.pipe.lock = 0; this.refresh(); }
  private follow() { const p = this.pick; if (p?.type !== 'agent') return; const a = this.w.agentById(p.id); if (!a) return; this.following = true; const g = () => this.st.creatures.posOf(p.id); this.st.rig.follow = g; this.st.rig.zoomTo(isBird(a.sp) ? lengthOf(a) * 5.5 : clamp(lengthOf(a) * 6.5, 4.5, 16)); this.refresh(); }
  private reticle() {
    const p = this.pick; if (!p) return; const c = this.st.rig.cam, v = new THREE.Vector3(); let r = 0; if (p.type === 'agent') { const a = this.w.agentById(p.id), q = this.st.creatures.posOf(p.id); if (a && q) { v.copy(q); r = lengthOf(a) * 0.7; if (this.following) this.st.pipe.lock = q.distanceTo(c.position); } } if (!r || this.following) { this.ret.hidden = true; return; }
    const d = v.distanceTo(c.position), s = Math.max(17, (r / d / Math.tan((c.fov * Math.PI) / 360)) * innerHeight * 0.5), b = this.canvas.getBoundingClientRect(); v.project(c); this.ret.hidden = false; this.ret.style.cssText = `width:${s * 2}px;height:${s * 2}px;transform:translate(${((v.x + 1) / 2) * b.width + b.left - s}px,${((1 - v.y) / 2) * b.height + b.top - s}px)`;
  }

  // ---------------------------------------------------------------- panels
  private build() {
    SPEEDS.forEach((s) => this.speeds.append(h('button', { onclick: () => this.setSpeed(s), 'aria-label': s ? `${s} times speed` : 'Pause' }, s ? `${s}×` : icon('pause')))); for (const [k, t] of [['add', 'Add'], ['climate', 'Climate'], ['journal', 'Journal']]) this.nav[k] = h('button', { onclick: () => (this.open === k ? this.close() : this.show(k)), 'aria-label': t }, icon(k), h('span', null, t));
    this.ui.append(h('div.top', null, h('button.place', { onclick: () => this.show('shelf'), 'aria-label': 'Your terrariums' }, icon('shelf'), h('span', null, this.title, this.clock)), h('div.right', null, h('button.sq', { onclick: () => this.photo(true), 'aria-label': 'Photograph' }, icon('photo')), h('button.sq', { onclick: () => this.show('settings'), 'aria-label': 'Settings' }, icon('settings')))), this.alert, this.ret,
      h('div.dock', null, h('div', null, this.speeds, h('i'), h('div.nav', { style: 'display:flex;gap:2px' }, ...Object.values(this.nav)))), this.armed, this.panel, h('div.shut', null, h('button', { 'aria-label': 'Take photograph', onclick: () => void this.shoot() }), h('button.btn', { onclick: () => this.photo(false) }, 'Close')), this.toastEl);
    addEventListener('contextmenu', (e) => e.preventDefault());
  }
  private toastT = 0; toast(s: string, ms = 2600) { this.toastEl.textContent = s; this.toastEl.classList.add('on'); clearTimeout(this.toastT); this.toastT = window.setTimeout(() => this.toastEl.classList.remove('on'), ms); }
  /** Slides the picture so its subject stays visible beside an open panel. */
  private shift() { const on = this.panel.classList.contains('open') && !document.body.classList.contains('photo'); this.st.rig.shift = !on ? { x: 0, y: 0 } : innerWidth >= 820 ? { x: 198 / innerWidth, y: 0 } : { x: 0, y: (Math.min(this.panel.offsetHeight, innerHeight * 0.56) * (this.open === 'card' ? 0.42 : 0.5)) / innerHeight }; }
  private close() { const was = this.open; this.open = ''; this.live = null; this.panel.classList.remove('open'); document.body.classList.remove('sheet'); for (const b of Object.values(this.nav)) b.classList.remove('on'); this.shift(); if (was === 'card' && this.pick) { this.pick = null; this.ret.hidden = true; this.unfollow(); } }
  private show(k: string) {
    if (k !== 'card' && this.pick) { this.pick = null; this.ret.hidden = true; this.unfollow(); } if (k !== 'add' && this.tool) this.disarm(); this.open = k; this.live = null; const [title, body, cls] = ({ add: () => this.addPanel(), climate: () => this.climatePanel(), journal: () => this.journalPanel(), shelf: () => this.shelfPanel(), settings: () => this.settingsPanel(), card: () => this.cardPanel(), new: () => this.newPanel() } as Record<string, () => [string, Node[], string]>)[k]();
    this.panel.className = `panel ${cls}${this.panel.classList.contains('open') ? ' open' : ''}`; const box = h('div.body', null, ...body.filter((n) => !(n as HTMLElement).classList?.contains('tabs'))), tabs = body.filter((n) => (n as HTMLElement).classList?.contains('tabs')); this.panel.replaceChildren(h('header', null, h('h2', null, title), h('button', { onclick: () => this.close(), 'aria-label': 'Close' }, icon('close'))), ...tabs, box); this.panel.setAttribute('aria-label', title);
    requestAnimationFrame(() => { this.panel.classList.add('open'); document.body.classList.add('sheet'); this.shift(); }); for (const [n, b] of Object.entries(this.nav)) b.classList.toggle('on', n === k); this.marks(); this.refresh();
  }
  private addPanel(): [string, Node[], string] {
    const all = this.tools(), grid = h('div'), tabs = h('div.tabs', { role: 'tablist' }); const draw = () => {
      [...tabs.children].forEach((b) => { const on = b.textContent === this.tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
      grid.replaceChildren(h('div.things', null, all[this.tab].map((t) => { const k = t.pic as AnimalId, n = this.tab === 'Animals' || this.tab === 'Birds' ? this.w.count[k] : this.tab === 'Plants' && t.pic !== 'moss' ? this.w.plants.filter((p) => p.sp === (t.pic as string)).length : 0; return h('button.thing', { 'data-name': t.name, onclick: () => (this.tool?.name === t.name ? this.disarm() : this.arm(t)) }, h('img', { src: pic(t.pic!), alt: '', loading: 'lazy' }), h('b', null, t.name), n ? h('span.n', { 'aria-label': `${n} living here` }, n) : null); })),
        ...(this.tab === 'Water' ? [h('div.btns', null, h('button.btn.go', { onclick: () => { this.w.mist(this.w.con.birds ? 90 : 8); this.toast('A fine mist settles on everything'); } }, 'Mist'), h('button.btn', { onclick: () => { this.w.drain(this.w.con.birds ? 250 : 25); this.toast('Drained a little water from the gravel'); } }, 'Drain'), h('button.btn', { onclick: () => { this.w.wipeGlass(); this.toast('Glass wiped clean'); } }, 'Wipe the glass'))] : [])); this.marks();
    };
    if (!all[this.tab]) this.tab = Object.keys(all)[0]; for (const k of Object.keys(all)) tabs.append(h('button', { role: 'tab', onclick: () => { this.tab = k; this.disarm(); draw(); } }, k)); draw(); return ['Add to the terrarium', [tabs, grid], 'fit'];
  }
  private slider(label: string, min: number, max: number, step: number, v: number, fmt: (v: number) => string, set: (v: number) => void) { const out = h('output', null, fmt(v)), i = h('input', { type: 'range', min, max, step, value: v, 'aria-label': label, oninput: () => { set(+i.value); out.textContent = fmt(+i.value); fill(i); } }) as HTMLInputElement; i.value = String(v); fill(i); return h('label.sl', null, label, out, i); }
  private climatePanel(): [string, Node[], string] {
    const e = this.w.env, s = e.set, read = h('div.read'), adv = h('div'); this.live = () => { const E = this.w.env; let wet = 0; for (const i of this.w.ter.cells) wet += E.wet(i); wet /= this.w.ter.cells.length; read.replaceChildren(...([[`${E.tAir.toFixed(1)}°`, 'air'], [`${Math.round(E.rh * 100)}%`, 'humidity'], [`${Math.round(wet * 100)}%`, 'soil water'], [`${E.o2pct.toFixed(1)}%`, 'oxygen'], [E.co2ppm > 9999 ? `${(E.co2ppm / 1e4).toFixed(1)}%` : `${Math.round(E.co2ppm)}`, E.co2ppm > 9999 ? 'carbon dioxide' : 'ppm carbon dioxide'], [clockText(E.clock), E.sun > 0.05 ? 'daylight' : 'night']] as const).map(([a, b]) => h('div', null, a, h('small', null, b)))); const t = troubles(this.w); adv.replaceChildren(...t.map((x) => h('div.row', null, icon('warn'), h('span', { style: 'flex:1' }, h('b', null, x.text), h('small', null, x.advice))))); };
    const lid = this.w.con.lid; return ['Climate', [read, adv, this.slider('Room temperature', 5, 36, 0.5, s.roomTemp, (v) => `${v} °C`, (v) => (s.roomTemp = v)), this.slider('Light', 0.05, 1, 0.01, s.light, (v) => (v < 0.3 ? 'Dim' : v < 0.6 ? 'Shade' : v < 0.85 ? 'Bright' : 'Full sun'), (v) => (s.light = v)), this.slider('Day length', 0.25, 0.8, 0.01, s.dayLength, (v) => `${Math.round(v * 24)} h`, (v) => (s.dayLength = v)), this.slider('Room humidity', 0.15, 0.95, 0.01, s.roomRH, (v) => `${Math.round(v * 100)}%`, (v) => (s.roomRH = v)), ...(this.w.con.birds ? [this.toggle('Morning round', 'Fresh seed, clean water, and a can for dry plants, every day at dawn', !!s.care, (v) => (s.care = v))] : []), ...(lid === 'mesh' ? [h('p.hint', null, 'The mesh roof lets the air of the room straight through.')] : lid === 'none' ? [h('p.hint', null, 'This bowl has no lid. It trades air and water with the room.')] : [this.slider(lid === 'cork' ? 'Cork' : lid === 'dome' ? 'Cloche' : 'Lid', 0, 1, 0.01, s.lid, (v) => (v < 0.02 ? 'Closed' : v < 0.35 ? 'Ajar' : 'Open'), (v) => (s.lid = v < 0.02 ? 0 : v))])], ''];
  }
  private journalPanel(): [string, Node[], string] {
    const logs = [...this.w.notes].reverse().slice(0, 60), when = (t: number) => `Day ${Math.floor(t) + 1}`, s = this.w.stats; const box = h('div', null, trends(this.w)); let n = this.w.history.length; let busy = false; box.addEventListener('pointerenter', () => (busy = true)); box.addEventListener('pointerleave', () => (busy = false)); this.live = () => { if (!busy && this.w.history.length > n) { n = this.w.history.length; box.replaceChildren(trends(this.w)); } };
    return ['Journal', [box, h('h3.sect', null, 'Events'), h('p.hint', { style: 'margin-bottom:6px' }, `${s.births} born, ${s.deaths} died, ${s.kills} of them caught by predators`), logs.length ? h('ul.log', null, logs.map((l) => h('li', null, h('time', null, when(l.t)), h('span', null, l.text)))) : h('p.hint', null, 'Nothing to report yet.')], 'tall'];
  }
  private cardPanel(): [string, Node[], string] {
    const p = this.pick!, w = this.w, box = h('div.label'), btns = h('div.btns'); let title = '';
    const facts = (): Facts | null => { if (p.type === 'agent') { const a = w.agentById(p.id); return a ? agentFacts(w, a) : null; } if (p.type === 'plant') { const q = w.plants.find((x) => x.id === p.id); return q ? plantFacts(w, q) : null; } if (p.type === 'item') { const q = w.itemById(p.id); return q ? itemFacts(q) : null; } if (p.type === 'egg') { const q = w.eggs.find((x) => x.id === p.id); return q ? eggFacts(w, q) : null; } if (p.type === 'nest') { const q = w.nests.find((x) => x.id === p.id); return q ? nestFacts(w, q) : null; } const d = w.decor.find((x) => x.id === p.id); return d ? decorFacts(w, d) : null; };
    let gone = false, shape = ''; const now = h('p.now'), line = h('p.line'), ms = h('div.meters'), ns = h('ul.notes'), lat = h('em');
    const draw = () => {
      const f = facts(); if (!f) { if (gone) return; gone = true; btns.replaceChildren(h('button.btn', { onclick: () => this.close() }, 'Close')); const why = p.type === 'agent' ? w.items.find((i) => i.kind === 'corpse' && i.seed === p.id) : null; now.textContent = why ? 'It has died' : 'It is gone'; ms.replaceChildren(); ns.replaceChildren(); if (this.following) this.unfollow(); return; }
      title = f.title; lat.textContent = f.latin; line.textContent = f.line; now.textContent = f.now; now.hidden = !f.now; const k = f.meters.map((m) => m.label).join(); if (k !== shape) { shape = k; ms.replaceChildren(...f.meters.map((m) => h('div.m', null, m.label, h('span'), h('u')))); } f.meters.forEach((m, i) => { const e = ms.children[i] as HTMLElement; e.querySelector('span')!.textContent = `${Math.round(clamp(m.v) * 100)}`; (e.querySelector('u') as HTMLElement).style.setProperty('--v', `${clamp(m.v) * 100}%`); e.classList.toggle('low', m.v < 0.25 && m.label !== 'Gut' && m.label !== 'Development' && m.label !== 'Remaining'); }); const t = f.notes.join('|'); if (ns.dataset.t !== t) { ns.dataset.t = t; ns.replaceChildren(...f.notes.map((n) => h('li', null, n))); } if (fb) fb.textContent = this.following ? 'Stop following' : 'Follow';
    };
    const fb = p.type === 'agent' ? h('button.btn.go', { onclick: () => (this.following ? this.unfollow() : this.follow()) }, 'Follow') : null; const out = h('button.btn.bad', { onclick: () => { w.remove(p.id); this.close(); this.toast('Taken out of the terrarium'); } }, p.type === 'plant' ? 'Uproot' : 'Take out');
    if (fb) { btns.append(fb, h('button.btn', { onclick: () => { const a = w.agentById(p.id); const l = w.agents.filter((q) => q.sp === a?.sp && this.st.creatures.posOf(q.id)); if (l.length < 2) { this.toast('It is the only one in sight.'); return; } const n = l[(l.findIndex((q) => q.id === p.id) + 1) % l.length], f = this.following; this.select({ type: 'agent', id: n.id }); if (f) this.follow(); } }, 'Next one')); }
    if (p.type === 'decor') { const d = w.decor.find((x) => x.id === p.id)!; if (d.food) btns.append(h('button.btn.go', { onclick: () => { w.fillDish(d); this.toast('Fresh seed in the dish'); } }, 'Fill it up')); btns.append(h('button.btn', { onclick: () => w.changeDecor(p.id, { rot: d.rot + 0.52 }) }, 'Turn'), h('button.btn', { onclick: () => w.changeDecor(p.id, { size: d.size * 1.15 }) }, 'Larger'), h('button.btn', { onclick: () => w.changeDecor(p.id, { size: d.size / 1.15 }) }, 'Smaller'), h('button.btn', { onclick: () => { this.close(); this.arm(this.place('Move', 'Tap where it should go', (x, z) => { w.changeDecor(p.id, { x, z }); this.disarm(); })); } }, 'Move')); } if (p.type !== 'egg' && p.type !== 'nest') btns.append(out);
    box.append(...(lat ? [lat] : []), line, now, ms, ns, btns); draw(); this.live = draw; return [title, [box], 'fit'];
  }
  private shelfPanel(): [string, Node[], string] {
    const box = h('div', null, h('p.hint', null, 'Opening the shelf')); const name = h('input.name', { value: this.w.name, maxLength: 40, 'aria-label': 'Name of this terrarium', onchange: () => { this.w.name = name.value.trim() || 'Terrarium'; this.title.textContent = this.w.name; void this.save(); } }) as HTMLInputElement;
    const draw = async () => { await this.save(true); const all = await this.store.all(); box.replaceChildren(h('div.shelf', null, all.map((m) => h(m.id === this.id ? 'button.card.on' : 'button.card', { onclick: () => void this.enter(m) }, h('img', { src: m.thumb, alt: '' }), h('div', null, h('b', null, m.name), h('small', null, `Day ${m.day}, ${m.census}`))))), h('div.btns', null, h('button.btn.go', { onclick: () => this.show('new') }, icon('add'), 'New terrarium'), all.length > 1 ? this.confirm('Discard this one', async () => { const id = this.id; this.id = ''; await this.store.remove(id); const rest = await this.store.all(); await this.load(rest[0]); void draw(); this.toast('Discarded'); }) : null), this.store.persistent ? '' : h('p.hint', { style: 'margin-top:12px' }, 'This browser is not letting the page store files, so terrariums last only until you close it.')); };
    void draw(); return ['Your terrariums', [name, h('div', { style: 'height:12px' }), box], 'tall'];
  }
  /** A button that asks once before doing something that cannot be undone. */
  private confirm(text: string, go: () => void) { const b = h('button.btn.bad', { onclick: () => { if (b.dataset.sure) go(); else { b.dataset.sure = '1'; b.textContent = 'Discard for good?'; setTimeout(() => { delete b.dataset.sure; b.textContent = text; }, 3500); } } }, text); return b; }
  private async enter(m: Meta) { if (m.id === this.id) { this.close(); return; } this.busy = true; document.body.classList.add('busy'); await this.save(); await new Promise((r) => setTimeout(r, 30)); await this.load(m); this.busy = false; document.body.classList.remove('busy'); this.close(); }
  private newPanel(): [string, Node[], string] {
    const go = async (k: string, n: string) => { await this.save(); this.fresh(k, n); this.close(); if (!PRESETS.some((p) => p.id === k)) { this.tab = 'Ground'; this.show('add'); } }; const card = (k: string, n: string, t: string) => h('button.card', { onclick: () => void go(k, n) }, h('img', { src: pic(`${k}-set`), alt: '', loading: 'lazy' }), h('div', null, h('b', null, n), h('small', null, t)));
    return ['New terrarium', [h('h3.sect', null, 'Planted and stocked'), h('div.shelf', null, PRESETS.map((p) => card(p.id, p.name, p.blurb))), h('h3.sect', null, 'Bare soil, yours to fill'), h('div.shelf', null, Object.values(CONTAINERS).map((c) => { const k = c.id; return h('button.card', { onclick: () => void go(PRESETS.some((p) => p.id === k) ? `${k}!` : k, c.name) }, h('img', { src: pic(`${k}-empty`), alt: '', loading: 'lazy' }), h('div', null, h('b', null, c.name), h('small', null, c.blurb))); }))], 'tall'];
  }
  private toggle(t: string, d: string, on: boolean, set: (v: boolean) => void) { const k = h(on ? 'span.sw.on' : 'span.sw'); const b = h('button.row', { role: 'switch', 'aria-checked': String(on), onclick: () => { on = !on; k.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); set(on); } }, h('span', null, h('b', null, t), h('small', null, d)), k); return b; }
  private settingsPanel(): [string, Node[], string] {
    const seg = (opts: [string, string][], cur: string, set: (k: string) => void, label: string) => { const s = h('div.seg', { role: 'group', 'aria-label': label }); for (const [k, n] of opts) s.append(h('button', { 'aria-pressed': String(k === cur), onclick: (e: Event) => { [...s.children].forEach((b) => { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-pressed', String(b === e.currentTarget)); }); set(k); } }, n)); [...s.children].forEach((b, i) => b.classList.toggle('on', opts[i][0] === cur)); return s; };
    const sw = (t: string, d: string, on: boolean, set: (v: boolean) => void) => this.toggle(t, d, on, (v) => { set(v); this.keep(); });
    const q = (this.prefs.quality || guessQuality()) as QualityId; return ['Settings', [h('h3.sect', null, 'Surroundings'), seg((Object.keys(SCENES) as SceneId[]).map((k) => [k, SCENES[k].name]), this.st.scene, (k) => { this.prefs.scene = k; this.keep(); void this.st.setScene(k as SceneId); }, 'Surroundings'), h('h3.sect', null, 'Picture quality'), seg((Object.keys(QUALITY) as QualityId[]).map((k) => [k, QUALITY[k].name]), q, async (k) => { if (k === q) return; this.prefs.quality = k; this.keep(); await this.save(); location.reload(); }, 'Picture quality'), h('p.hint', { style: 'margin:8px 0 6px' }, 'Resolution and effects also drop by themselves when the device struggles, and come back when it can carry them.'),
      sw('Depth of field', 'Blurs what the lens is not focused on', this.prefs.dof, (v) => { this.prefs.dof = v; this.st.dof = v ? 1 : 0; }), sw('Time passes while closed', 'Catches up on as much as three terrarium days', this.prefs.away, (v) => (this.prefs.away = v)), sw('Opening logos', 'Shown each time the game starts', this.prefs.logos, (v) => (this.prefs.logos = v)), h('p.hint', { style: 'margin-top:14px' }, 'One terrarium day lasts four minutes at normal speed. Hold a finger on the glass to tap it. Surroundings from Poly Haven (CC0). Thimblewren, Loamlight and Skitterwork are made up for this game; the techniques named while it loads are real.')], ''];
  }

  // ---------------------------------------------------------------- photographs
  private photo(on: boolean) { document.body.classList.toggle('photo', on); this.shift(); }
  private async shoot() {
    const st = this.st, s = st.scale; st.scale = Math.min(2, 2600 / Math.max(innerWidth, innerHeight) / Math.min(devicePixelRatio, st.q.pixel)); st.resize(innerWidth, innerHeight); st.render(0, this.alpha, 1); const url = this.canvas.toDataURL('image/jpeg', 0.92); st.scale = s; st.resize(innerWidth, innerHeight); const name = `${this.w.name.replace(/[^\w -]+/g, '') || 'Terrarium'} day ${Math.floor(this.w.day) + 1} ${clockText(this.w.day).replace(':', '')}.jpg`;
    try { if (Capacitor.isNativePlatform()) { await Filesystem.writeFile({ path: `Terrarium/${name}`, data: url.split(',')[1], directory: Directory.Documents, recursive: true }); this.toast('Saved to Documents, in the Terrarium folder'); } else if (hosted) { const d = await (hosted.use('downloads') as Promise<{ save(f: { filename: string; data: Blob }): Promise<unknown> } | null>); if (!d) { this.toast('This page cannot save files here.'); return; } await d.save({ filename: name, data: new Blob([Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }) }); this.toast('Photograph saved'); }
      else { h('a', { href: url, download: name }).click(); this.toast('Photograph saved'); } } catch (e) { this.toast(`Could not save the photograph (${(e as Error).message})`); }
  }

  /** Four times a second is plenty for words and meters. */
  private refresh() {
    const w = this.w; if (!w) return; this.clock.textContent = `Day ${Math.floor(w.day) + 1}, ${clockText(w.day)}`; const t = troubles(w)[0]; this.alert.hidden = !t || this.open === 'climate' || innerWidth < 820 && !!this.open; if (t && this.alert.dataset.t !== t.text) { this.alert.dataset.t = t.text; this.alert.replaceChildren(icon('warn'), t.text); } this.live?.();
  }
}
function fill(i: HTMLInputElement) { i.style.setProperty('--p', `${((+i.value - +i.min) / (+i.max - +i.min)) * 100}%`); }
void wallU;
