// Highwater: boot, input, saving and the frame loop.
import { MARK, tally } from './marks.js';
import { REACH, survey } from './level.js';
import { RENT, TIER, free, hint, priceAll, priceAt, tierOf } from './rents.js';
import { DAY } from './village.js';
import { Realm, VALLEYS } from './region.js';
import { firstLand, latText } from './globe.js';
import { World } from './render.js';
import { Fx } from './fx.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { BUILD, faces, BUILD_ORDER, WALLS, WHEELS } from './defs.js';
import { lakeOf, sillOf } from './dams.js';
import { N, SITES, idx, latOf, siteOf } from './terrain.js';
import { clamp } from './util.js';
import { icon } from './icons.js';
import { runs, called } from './weather.js';
import { risk, forecast, lay } from './floodworker.js';
import { joinNote } from './grid.js';
import { floors, hitch, join, noPair, pairs } from './spans.js';
import { dateOf } from './almanac.js';
import { paste, subject } from './press.js';
import { shoot } from './camera.js';
import { PLOT, SIDE, WIDE, describe } from './plots.js';

const $ = s => document.querySelector(s),
  KEY = 'highwater.save.v1',
  SKIP = 15,
  LINES = [...WALLS, 'seawall'];

class App {
  constructor() {
    this.sound = new Sound();
    this.world = new World($('#view'));
    this.fx = new Fx(this.world);
    this.fx.audio = this.sound;
    this.shots = this.world.portraits(BUILD_ORDER);
    this.ui = new UI(this);
    this.speed = 1;
    this.playing = false;
    this.time = 0;
    this.last = 0;
    this.input();
    addEventListener('resize', () => this.resize());
    this.resize();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.playing) this.save(true);
        this.sound.ctx?.suspend?.().catch(() => {});
      } else if (this.sound.ctx) this.sound.start();
    });
    addEventListener('pagehide', () => {
      if (this.playing) this.save(true);
    });
    this.worker = null;
    try {
      this.worker = new Worker(new URL('./floodworker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = e => this.fromWorker(e.data);
      this.worker.onerror = () => {
        const w = this.worker;
        this.worker = null;
        w?.terminate();
        if (!this.game?.risk) this.askRisk();
        if (this.job) this.sliceFlood(this.job);
      };
    } catch {
      this.worker = null;
    }
  }

  resize() {
    this.world.resize(window.innerWidth, window.innerHeight);
    if (this.game && this.time) this.world.draw();
  }

  use(game) {
    this.game = game;
    this.stage = null;
    this.world.overlay = null;
    this.replay = null;
    this.floodBusy = false;
    this.job = null;
    this.world.attach(game, this.realm?.globe ? this.realm : null);
    this.fx.attach(game);
    this.askRisk();
  }
  /** Take up a whole region: the settlement being played, and the rest under their stewards. */
  rule(realm) {
    this.realm = realm;
    realm.on((t, d) => {
      if (t === 'settled') {
        this.ui.settled(d);
        this.save(true);
      }
      if (t === 'charted') {
        this.ui.charted(d);
        this.save();
      }
      if (t === 'settled' || t === 'charted' || t === 'lost') this.world.out?.refresh();
    });
    this.use(realm.game);
  }
  /** Ride to another settlement and carry on from there. */
  visit(id) {
    const T = this.realm.town(id);
    if (!T || this.riding || T.id === this.realm.here) return;
    this.riding = true;
    if (this.mode) this.endMode();
    this.ui.close();
    const v = $('#veil');
    v.querySelector('p').textContent = `Riding to ${T.name}`;
    v.hidden = false;
    const speed = this.speed;
    setTimeout(() => {
      // let the veil paint before the valley is carved
      try {
        this.use(this.realm.visit(id));
        this.begin();
        this.setSpeed(speed || 1);
        this.save(true);
        this.ui.toast(`You are in ${T.name}`, 'info');
      } finally {
        this.riding = false;
        this.last = 0;
        v.hidden = true;
      }
    }, 60);
  }
  /** The parcel of locked land under a point of the ground, if any. */
  parcelAt(f) {
    if (!f || !this.realm) return null;
    const O = (WIDE - N) / 2,
      a = Math.floor((f.x + O) / PLOT),
      b = Math.floor((f.z + O) / PLOT);
    if (a < 0 || b < 0 || a >= SIDE || b >= SIDE) return null;
    return this.realm.parcels().find(q => q.plots.includes(b * SIDE + a));
  }
  /** Look over the land round about, and unlock a piece of it. */
  land(on = null) {
    if (this.mode) this.endMode();
    this.ui.close();
    this.mode = { kind: 'land', on };
    const r = this.world.rig;
    if (on === null) {
      r.tx = r.tz = N / 2;
    }
    r.tdist = this.world.w < this.world.h ? 310 : 230;
    r.tpitch = 1.2;
    r.tyaw = Math.round(r.tyaw / 6.2832) * 6.2832; // north at the top
    r.tlift = 0;
    this.drawLand();
  }
  drawLand() {
    const m = this.mode,
      R = this.realm,
      L = (m.list = R.parcels()),
      q = L.find(p => p.plots[0] === m.on),
      why = q && R.cannotUnlock(q),
      n = this.game.land?.open.length || 0;
    this.world.plots(L, m.on);
    this.ui.tool(
      `${
        !L.length
          ? '<p><b>All the land here is yours.</b></p>'
          : q
            ? `<p><b>${(m.about ||= {})[m.on] || (m.about[m.on] = describe(R.globe, R.home.cell, q.plots))}.</b> ${why || `Costs ${q.cost.wood} wood for boundary posts.`}</p>`
            : `<p>Tap a green piece of land to look at it. Each piece you unlock slows the game a little.${n ? ` You have unlocked ${n} of 20.` : ''}</p>`
      }<div class="row"><button class="btn grow" id="tdone">Done</button>${q ? `<button class="btn go grow" id="tland" ${why ? 'disabled' : ''}>Unlock, ${q.cost.wood} wood</button>` : ''}</div>`,
    );
    $('#tdone').onclick = () => this.endMode();
    if (q && !why) $('#tland').onclick = () => this.unlock(q);
  }
  unlock(q) {
    if (this.riding) return;
    this.riding = true;
    const v = $('#veil');
    v.querySelector('p').textContent = 'Setting out the new land';
    v.hidden = false;
    setTimeout(() => {
      try {
        const was = N,
          r = this.world.rig,
          view = { ...r },
          speed = this.speed,
          why = this.realm.unlock(q);
        if (why) {
          this.ui.toast(why, 'warn');
          return;
        }
        this.endMode();
        const by = (N - was) / 2; // the first time, the whole map moves over to make room
        for (const k of ['x', 'z', 'tx', 'tz']) view[k] += by;
        this.use(this.realm.game);
        this.ui.attach(this.game);
        Object.assign(r, view);
        this.setSpeed(speed);
        this.save(true);
        this.sound.play('good');
        this.ui.toast('The land is yours. Build on it as you like', 'good');
        this.land();
        Object.assign(r, { tx: view.tx, tz: view.tz });
      } finally {
        this.riding = false;
        this.last = 0;
        v.hidden = true;
      }
    }, 60);
  }
  askRisk() {
    const seed = this.game.seed,
      T = lay(this.game.terrain, this.game.untouched.slice());
    if (T.shut) for (let i = 0; i < T.bed.length; i++) if (T.shut[i]) T.bed[i] = this.game.terrain.bed[i];
    if (this.worker) this.worker.postMessage({ type: 'risk', seed, T });
    else
      setTimeout(() => {
        if (this.game.seed === seed && !this.game.risk) this.fromWorker({ type: 'risk', seed, n: T.bed.length, ...risk(T) });
      }, 1200);
  }
  fromWorker(m) {
    if (m.type === 'risk' && m.seed === this.game.seed && m.n === this.game.untouched.length) {
      this.game.risk = m.map;
      this.stage = m.stage;
    }
    if (m.type === 'forecast' && m.id === this.job?.id) {
      this.job = null;
      this.floodBusy = false;
      this.playFlood(m.frames, m.breaks);
    }
  }

  // ---------------------------------------------------------------- title and saves
  title() {
    this.playing = false;
    document.body.classList.add('titled');
    $('#title').classList.remove('gone');
    const saved = this.saved,
      b = $('#tbtn');
    b.innerHTML = saved
      ? `<button class="btn go" data-t="go">Continue</button><p>${this.savedNote()}</p><button class="btn" data-t="new">Start anew</button>`
      : '<button class="btn go" data-t="new">Light the first fire</button>';
    b.onclick = e => {
      const t = e.target.closest('[data-t]')?.dataset.t;
      if (!t) return;
      this.sound.start();
      if (t === 'go' && this.looking) {
        e.target.closest('button').textContent = 'Looking for your latest save';
        const go = () => {
          if (this.playing) return;
          this.looking = null;
          $('#tbtn [data-t=go]')?.click();
        };
        Promise.race([this.looking, new Promise(r => setTimeout(r, 3000))]).then(go);
        return;
      }
      if (t === 'go') {
        try {
          this.rule(Realm.load(JSON.parse(JSON.stringify(this.saved))));
        } catch (err) {
          console.error(err);
          try {
            localStorage.setItem(KEY + '.kept', JSON.stringify(this.saved));
          } catch {}
          this.rule(new Realm(this.seed()));
        }
        this.begin();
      } else this.newGame();
    };
    if (!this.own)
      // a storm to look at while you decide; a village already begun shows its own sky
      this.game.weather.demo = {
        rain: 0.75,
        wind: 78,
        cloud: 0.96,
        hail: 0,
        bolt: 0.45,
        snow: 0,
        fog: 0,
        temp: 12,
        up: 0.5,
        dir: 0.4,
      };
    Object.assign(this.world.rig, { tpitch: 0.27, tdist: 27, pitch: 0.27, dist: 27 });
  }
  /** What waits behind Continue: the season and weather it was left in, and how long ago. */
  savedNote() {
    const d = this.saved,
      T = d.towns?.find(q => q.id === d.here)?.snap || d,
      m = Math.round((Date.now() - (d.at || Date.now())) / 60000),
      ago =
        m < 1
          ? 'just now'
          : m < 60
            ? `${m} minute${m > 1 ? 's' : ''} ago`
            : m < 2880
              ? `${Math.round(m / 60)} hour${m >= 90 ? 's' : ''} ago`
              : `${Math.round(m / 1440)} days ago`;
    const s = this.own && this.game.weather.now?.stormK > 0.25 ? this.game.weather.now.storm : null;
    return `Day ${Math.floor(T.t) + 1}${s ? `, ${called(s.type, s.great).toLowerCase()} overhead` : ''}. Saved ${ago}.`;
  }
  toTitle() {
    this.ui.close();
    this.save(true);
    if (!this.game.over) this.saved ||= this.realm.save();
    this.own = true;
    this.title();
  }
  /** Stand the saved village behind the title, under the weather it was left in. */
  backdrop() {
    this.own = false;
    if (this.saved)
      try {
        const R = Realm.load(JSON.parse(JSON.stringify(this.saved)));
        this.realm = R;
        this.use(R.game);
        this.own = true;
      } catch (e) {
        console.warn('Could not show the saved village', e);
      }
  }
  seed() {
    return 1 + Math.floor(Math.random() * 99999);
  }
  newGame(not) {
    this.rule(new Realm(firstLand(Math.random, not)));
    this.begin();
    const s = this.game.seed,
      lat = latOf(s),
      V = VALLEYS[siteOf(s)],
      cool = lat + (siteOf(s) === 1 ? 12 : 0),
      year =
        cool < 16
          ? 'It is hot all year here.'
          : cool < 33
            ? 'Summers are long and hot, winters mild.'
            : cool < 45
              ? 'Summers are warm and winters short.'
              : 'Winters here are long and cold.';
    this.ui.card(
      `<h2>Eight people, one river</h2><p><b>${SITES[siteOf(s)].name}, ${latText(lat)}.</b> ${V.good} ${V.bad} ${year}</p><p>The river feeds your fields and one day it will come for your homes. Watch the sky strip at the top: storms show there first.</p><p>Drag to move, pinch to zoom, twist to turn. Start with a field.</p><div class="row"><button class="btn" data-act="reroll">Another land</button><button class="btn" data-act="guide" data-k="off">Skip tutorial</button></div><button class="btn go" data-act="hide">Begin</button>`,
    );
  }
  begin() {
    this.playing = true;
    this.game.weather.demo = null;
    this.game.weather.update(this.game.t, 1e-6, this.game.real);
    document.body.classList.remove('titled');
    $('#title').classList.add('gone');
    this.ui.attach(this.game);
    this.ui.bell();
    this.setSpeed(1);
    const r = this.world.rig;
    r.tlift = 0;
    r.tpitch = 0.62;
    r.tdist = 36;
    r.tyaw = 0.55;
  }
  /** A photograph for the album: of something the photographer has gone out for, or of what is on the screen. */
  snap(q) {
    const g = this.game,
      src = shoot(this.world, g, q);
    if (!src) return;
    const town = this.realm.home.name,
      when = dateOf(g.t, g.weather.flip).replace(/^./, c => c.toUpperCase()),
      first = q && !(this.realm.album || []).some(e => e.why === q.why);
    paste(this.realm, {
      t: Math.round(g.t * 100) / 100,
      town,
      when,
      cap: `${q ? q.why : 'A view'}, ${town}`,
      why: q?.why,
      s: q?.s || undefined,
      src,
    });
    if (q) {
      g.stats.plates = (g.stats.plates || 0) + 1;
      if (first) g.lore += 2;
    }
    const f = $('#flash');
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
    this.sound.play('tap');
    this.ui.toast(
      q ? `The photographer has a plate: ${q.why.toLowerCase()}${first ? '. +2 lore' : ''}` : 'One for the album',
      'good',
      { sheet: 'album' },
    );
  }
  save(now) {
    if (now) this.cloudAt = 0;
    if (this.game.over) {
      if (this.realm.towns.some(T => T.snap)) return; // the tribe lives on elsewhere; wait until someone picks up the thread
      this.saved = null;
      try {
        localStorage.removeItem(KEY);
      } catch {}
      this.cloud(null);
      return;
    }
    const d = this.realm.save();
    d.at = Date.now();
    this.saved = d;
    try {
      localStorage.setItem(KEY, JSON.stringify(d));
    } catch {}
    this.cloud(d);
  }
  /** Keep a copy with the artifact, so a village survives a new phone. Quietly optional. */
  cloud(d) {
    if (!this.doc) return;
    const now = Date.now();
    if (this.cloudBusy) {
      if (!this.cloudAt || !d) this.after = [d];
      return;
    }
    if (d && now - (this.cloudAt || 0) < 20000) return;
    this.cloudAt = now;
    this.cloudBusy = true;
    // a phone may cut an upload off in mid-air, and it then never ends: give up on it, so that the next one can go
    let late = false;
    const sending = this.push(d, now).catch(() => {});
    sending.then(() => {
      if (late && this.saved) {
        this.cloudAt = 0;
        this.cloud(this.saved);
      }
    }); // it got there after all, perhaps over a newer one
    Promise.race([
      sending,
      new Promise(r =>
        setTimeout(() => {
          late = true;
          r();
        }, 10000),
      ),
    ]).finally(() => {
      this.cloudBusy = false;
      const q = this.after;
      this.after = null;
      if (q) {
        this.cloudAt = 0;
        this.cloud(q[0]);
      }
    });
  }
  /** One document for the settlement being played and one for each of the others: changed ones first, then the stalest. */
  async push(d, now) {
    if (!d) {
      await this.doc.delete();
      return;
    }
    const R = this.realm,
      away = d.towns.filter(T => T.id !== d.here),
      sent = (this.sent ||= new Map()),
      due = away.filter(T => R.dirty.has(T.id) || !sent.has(T.id));
    if (!due.length && away.length) due.push(away.reduce((a, b) => (sent.get(a.id) <= sent.get(b.id) ? a : b)));
    const main = JSON.stringify({
        ...d,
        towns: d.towns.map(T => (T.id === d.here ? T : { id: T.id, name: T.name, seed: T.seed, days: T.days, ref: true })),
      }),
      rest = due.map(T => [T.id, JSON.stringify(T)]); // written out now, before play moves on
    for (const [id, s] of rest) {
      await this.doc.collection('towns').doc(`t${id}`).set({ save: s, at: now, clim: d.clim });
      sent.set(id, now);
      R.dirty.delete(id);
    }
    await this.doc.set({ save: main, at: now });
  }
  async pull(v) {
    const d = JSON.parse(v.save);
    if (!d.towns?.some(T => T.ref)) return d;
    const got = await Promise.all(
      d.towns.map(async T => {
        if (!T.ref) return T;
        const s = (await this.doc.collection('towns').doc(`t${T.id}`).get()).data();
        return s && s.clim === d.clim ? JSON.parse(s.save) : null;
      }),
    );
    if (got.some(T => !T || !T.snap)) throw new Error('A settlement is missing from the cloud save');
    d.towns = got;
    return d;
  }
  async findCloud() {
    try {
      if (!window.claude?.use) return;
      const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      if (!db || !user) return;
      const id = await user.id();
      if (!id) return;
      const doc = db.doc(`data/users/${id}/highwater`),
        snap = await doc.get();
      const v = snap.exists ? snap.data() : null;
      if (v?.save && (!this.saved || v.at > (this.saved.at || 0) + 5000)) {
        this.doc = doc;
        const d = await this.pull(v);
        d.at = v.at;
        if (!this.playing) {
          this.saved = d;
          this.backdrop();
          this.title();
        }
      }
      this.doc = doc;
    } catch (e) {
      console.warn('No cloud save', e);
    }
  }

  /** What the player likes, kept on this device. */
  get prefs() {
    if (!this._prefs) {
      this._prefs = { slow: true };
      try {
        Object.assign(this._prefs, JSON.parse(localStorage.getItem('highwater.prefs') || '{}'));
      } catch {}
    }
    return this._prefs;
  }
  setPref(k, v) {
    this.prefs[k] = v;
    try {
      localStorage.setItem('highwater.prefs', JSON.stringify(this.prefs));
    } catch {}
  }
  /** Something wants attention: stop hurrying. Skipping always ends here; triple speed only if asked to. */
  notice(danger) {
    if (this.speed === SKIP) {
      this.setSpeed(1);
      return true;
    }
    if (danger && this.speed === 3 && this.prefs.slow) {
      this.setSpeed(1);
      return true;
    }
    return false;
  }
  goHome() {
    const h = this.game.center(this.game.hearth),
      r = this.world.rig;
    r.tlift = 0;
    r.tpitch = 0.62;
    r.tdist = 34;
    r.tx = h.x;
    r.tz = h.z;
    this.ui.close();
  }
  setSpeed(v) {
    if (v === SKIP) {
      this.skipTo = Math.floor(this.game.t - 0.2) + 1.2;
      this.skipping = this.game.t;
    }
    this.speed = v;
    document.querySelectorAll('#speed button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === v));
  }
  ring() {
    if (!this.playing || this.game.over) return;
    this.game.ring();
    this.game.autoRang = false;
    if (!this.game.bell) this.sound.play('good');
  }
  /** Turn the view to a rainbow, opposite the sun, or to the northern lights. */
  lookSky(k) {
    if (k === 'storm') {
      this.lookStorm();
      return;
    }
    const r = this.world.rig,
      s = this.world.sunDir,
      h = this.game.terrain.home;
    let a = 0; // north, for the lights
    if (k === 'bow') a = Math.atan2(s.x, s.z) + (window.innerWidth < window.innerHeight ? 0.44 : 0);
    if (k === 'sun') a = Math.atan2(-s.x, -s.z);
    if (k === 'front') {
      const { dir, at } = this.game.weather.now.sky,
        side = at > 0 ? -1 : 1; // once over, it is to be seen going away
      a = Math.atan2(side * Math.cos(dir), side * Math.sin(dir));
    }
    while (a - r.tyaw > Math.PI) a -= 6.2832;
    while (a - r.tyaw < -Math.PI) a += 6.2832;
    r.tyaw = a;
    r.tpitch = 0.13;
    r.tdist = 40;
    r.tlift = k === 'sun' ? clamp(89 * Math.tan(Math.asin(clamp(s.y, 0, 0.95)) - 0.05), 22, 110) : 22; // high enough to take in the sun
    r.tx = h.x;
    r.tz = h.z;
  }
  /** Turn to the storm that is standing nearest, low down, so that all of it shows. */
  lookStorm() {
    const r = this.world.rig,
      g = this.game,
      W = g.weather,
      h = g.terrain.home,
      L = W.line,
      c = (W.cells || []).find(q => q.form === 'super') || (W.cells || [])[0];
    if (!L && !c) return;
    const p = L ? { x: h.x + Math.cos(L.dir) * L.a, z: h.z + Math.sin(L.dir) * L.a } : c.base || c;
    let a = L ? Math.PI * 1.5 - L.dir - Math.PI + 0.45 : Math.atan2(h.x - p.x, h.z - p.z);
    while (a - r.tyaw > Math.PI) a -= 6.2832;
    while (a - r.tyaw < -Math.PI) a += 6.2832;
    const near = L ? Math.abs(L.a) < 45 : Math.hypot(c.x - h.x, c.z - h.z) < c.rad * 1.5; // a line is best seen running away at a slant
    this.ui.close();
    r.tyaw = a;
    r.tpitch = near ? 0.16 : 0.12;
    r.tdist = 40;
    r.tlift = near ? 17 : L ? 25 : 42;
    r.tx = h.x;
    r.tz = h.z;
  }
  /** Fly to the middle of a land that is known. */
  flyTo(cx, cz) {
    const r = this.world.rig,
      o = this.world.out;
    if (!o || !this.realm.knows(cx, cz)) return;
    this.ui.close();
    r.tlift = 0;
    const L = o.globe.land(cx, cz),
      v = o.heart(cx, cz);
    if (v) {
      o.last = [cx, cz];
      const far = Math.hypot(v.x - r.x, v.z - r.z) > 500;
      r.tx = v.x;
      r.tz = v.z + 2;
      r.tpitch = 0.5;
      r.tdist = 38;
      if (far) {
        r.x = v.x + (r.x < v.x ? -90 : 90);
        r.z = v.z;
      }
      return;
    }
    const a = L.mark ? Math.atan2(L.mx - cx * 320 - 64, L.mz - cz * 320 - 64) : 0,
      d = !L.mark ? 0 : 9,
      x = (L.mark ? L.mx - Math.sin(a) * d : cx * 320 + 64) - o.off[0],
      z = (L.mark ? L.mz - Math.cos(a) * d : cz * 320 + 64) - o.off[1],
      far = Math.hypot(x - r.x, z - r.z) > 500;
    o.last = [cx, cz];
    r.tx = x;
    r.tz = z;
    r.tpitch = 0.36;
    r.tdist = 58;
    if (L.mark) r.tyaw = r.yaw + ((a + 2.75 - r.yaw + Math.PI * 9) % (Math.PI * 2)) - Math.PI;
    if (far) {
      r.x = x + (r.x < x ? -90 : 90);
      r.z = z;
    }
  }
  /** Building and digging happen at home: come back first if the eye has wandered. */
  nearHome() {
    const r = this.world.rig,
      h = this.game.terrain.home;
    if (!this.world.within(r.tx, r.tz)) {
      r.tx = r.x = h.x;
      r.tz = r.z = h.z;
      r.y = this.game.ground(h.x, h.z);
      this.world.updateCamera(0.001);
    }
  }
  goTo(x, z) {
    const r = this.world.rig;
    r.tlift = 0;
    r.tpitch = Math.max(r.tpitch, 0.5);
    r.tx = x;
    r.tz = z;
    r.tdist = Math.min(r.tdist, 30);
  }
  /** Turn the eye to the coming storm. */
  look(s) {
    const r = this.world.rig,
      g = this.game,
      h = g.terrain.home;
    const T = g.weather.twister;
    if (T) {
      r.tyaw = Math.atan2(h.x - T.x, h.z - T.z);
      r.tpitch = 0.24;
      r.tdist = 46;
      r.tlift = 14;
      r.tx = h.x;
      r.tz = h.z;
      return;
    }
    if (s && (s === g.weather.line?.sys || (g.weather.cells || []).some(c => c.sys === s))) {
      this.lookStorm();
      return;
    }
    if (s) {
      let a = Math.PI / 2 - s.dir;
      while (a - r.tyaw > Math.PI) a -= 6.2832;
      while (a - r.tyaw < -Math.PI) a += 6.2832;
      r.tyaw = a;
      r.tpitch = 0.2;
      r.tdist = 44;
      r.tlift = 19;
      r.tx = h.x;
      r.tz = h.z;
    } else {
      r.tx = g.terrain.riverX(h.z) - 6;
      r.tz = h.z;
      r.tpitch = 0.45;
      r.tdist = 38;
      r.tlift = 0;
    }
  }
  select(o) {
    this.sel = o;
  }

  // ---------------------------------------------------------------- placing
  startPlace(k, from) {
    this.nearHome();
    if (k === 'link') return this.startSpan();
    const r = this.world.rig;
    r.tlift = 0;
    r.tpitch = Math.max(r.tpitch, 0.6);
    const h = this.world.pick(window.innerWidth / 2, window.innerHeight * 0.45);
    this.mode = {
      kind: 'place',
      what: k,
      x: from ? from[0] : h ? h.x : r.tx,
      z: from ? from[1] : h ? h.z : r.tz,
      rot: faces(k) ? ((Math.round(r.yaw / (Math.PI / 2)) % 4) + 4) % 4 : 0,
    }; // doors start out facing whoever is looking
    if (k === 'dam') {
      const T = this.game.terrain;
      let best = null;
      for (let z = (T.top || 0) + 22; z < N - 10; z++) {
        const f = this.game.canPlace(k, T.riverX(z), z);
        if (f.bad || f.open) continue;
        const v = f.w + (z > T.home.z - 6 ? 40 : 0) - z * 0.15 + (f.ok || !/way/.test(f.why) ? 0 : 60);
        if (!best || v < best[2]) best = [T.riverX(z), z, v];
      }
      const z = best ? best[1] : 30;
      this.mode.x = T.riverX(z);
      this.mode.z = z;
      this.goTo(T.riverX(z), z);
      r.tdist = 58;
    } else if (k === 'bridge') {
      const c = this.game.terrain.crossing;
      this.mode.x = c.x;
      this.mode.z = c.z;
      this.goTo(c.x, c.z);
    } else {
      // begin somewhere sensible
      let best = null,
        bd = 1e9;
      for (let b = -22; b <= 22; b++)
        for (let a = -22; a <= 22; a++) {
          const d = a * a + b * b;
          if (d < bd && this.game.canPlace(k, this.mode.x + a, this.mode.z + b, this.mode.rot).ok) {
            bd = d;
            best = [this.mode.x + a, this.mode.z + b];
          }
        }
      if (best) {
        [this.mode.x, this.mode.z] = best;
        r.tx = best[0];
        r.tz = best[1];
      }
    }
    this.moveGhost();
  }
  /** Joining two homes: choose one, then the other, then build. */
  startSpan() {
    const r = this.world.rig,
      away = p => Math.hypot(p.f.x + p.f.w / 2 - r.tx, p.f.z + p.f.d / 2 - r.tz),
      best = pairs(this.game).sort((p, q) => away(p) - away(q))[0];
    this.mode = { kind: 'span', what: 'link', a: null, b: null, why: '' };
    if (best) this.goTo(best.f.x + best.f.w / 2, best.f.z + best.f.d / 2);
    r.tpitch = Math.max(r.tpitch, 0.7);
    this.spanNote();
  }
  /** The home drawn under a finger. */
  homeAt(x, y) {
    let best = null,
      bd = 1e9;
    for (const b of this.game.buildings) {
      if (b.kind === 'link' || !BUILD[b.kind].house) continue;
      const c = this.game.center(b),
        s = this.world.screen(c.x, b.y + 0.4 + floors(b) * 0.55, c.z),
        e = this.world.screen(b.x + b.w, b.y + 0.4 + floors(b) * 0.55, b.z + b.d),
        d = Math.hypot(s.x - x, s.y - y);
      if (d < Math.max(28, Math.hypot(e.x - s.x, e.y - s.y)) && d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }
  tapSpan(x, y) {
    const m = this.mode,
      b = this.homeAt(x, y);
    if (!b) return;
    const pairsWith = q => pairs(this.game).some(p => (p.a === q && p.b === b) || (p.b === q && p.a === b));
    m.why = '';
    if (b === m.a || b === m.b) {
      m.a = b === m.a ? m.b : m.a;
      m.b = null;
    } else if (m.a && pairsWith(m.a)) m.b = b;
    else if (pairs(this.game).some(p => p.a === b || p.b === b)) {
      m.a = b;
      m.b = null;
    } else m.why = hitch(this.game, b);
    this.sound.play(m.why ? 'no' : 'tap');
    this.spanNote();
  }
  spanNote() {
    const m = this.mode,
      g = this.game,
      P = pairs(g),
      name = b => BUILD[b.kind].name.toLowerCase(),
      hit = m.b && P.find(p => (p.a === m.a && p.b === m.b) || (p.a === m.b && p.b === m.a)),
      can = new Set(P.filter(p => !m.a || p.a === m.a || p.b === m.a).flatMap(p => [p.a, p.b]));
    this.world.ghost(hit ? 'link' : null, hit?.f, hit?.f.rot, true);
    this.world.light([...can].map(b => [b, b === m.a || b === m.b ? '#ffd45e' : '#5df0a8']));
    const note = m.why
      ? `${m.why}.`
      : hit
        ? `From the ${name(m.a)} to the ${name(m.b)}. Both get more beds, and people walk beneath.`
        : m.a
          ? 'Now tap the second home. Green ones can be joined to it.'
          : P.length
            ? 'Tap the first home. Green ones can be joined.'
            : `${noPair(g)}.`;
    this.ui.tool(
      `<p class="${m.why || !P.length ? 'no' : ''}"><b>${BUILD.link.name}.</b> ${note}</p><div class="row"><button class="btn" id="tx" aria-label="Cancel">${icon('x')}</button><button class="btn go grow" id="tok" ${hit ? '' : 'disabled'}>${icon('ok')}Build here</button></div>`,
    );
    $('#tx').onclick = () => {
      this.endMode();
      this.sound.play('tap');
    };
    $('#tok').onclick = () => {
      const why = join(g, m.a, m.b);
      this.sound.play(why ? 'no' : 'place');
      if (why) this.ui.toast(why, 'warn');
      this.endMode();
    };
  }
  moveGhost() {
    const m = this.mode,
      g = this.game;
    if (WHEELS.includes(m.what) && !m.turned) m.rot = g.riverSide(g.canPlace(m.what, m.x, m.z, m.rot), m.rot);
    const f = g.canPlace(m.what, m.x, m.z, m.rot);
    m.f = f;
    this.world.ghost(m.what, f, m.rot, f.ok);
    const d = BUILD[m.what],
      risk = f.ok ? g.floodRisk(f) : null;
    let note = f.why;
    if (f.ok) {
      const s = g.shelterAt(f.x + f.w / 2, f.z + f.d / 2);
      if (m.what === 'field') {
        let q = 0;
        for (let z = f.z; z < f.z + f.d; z++) for (let x = f.x; x < f.x + f.w; x++) q += g.terrain.fert[idx(x, z)] / (f.w * f.d);
        note = `<b>${q > 0.95 ? 'Rich soil.' : q > 0.75 ? 'Fair soil.' : 'Thin soil.'}</b> `;
      } else {
        const j = g.rowAt(m.what, f, m.rot);
        note =
          (j ? `<b>Joins the building${j[0] && j[1] ? 's on both sides' : ' beside it'}.</b> ` : '') +
          (s > 0.12 ? `<b>Sheltered by trees.</b> ` : '');
      }
      const slip = g.slideRisk(f);
      if (slip > 0.45) note += '<b>Under a bare slope that could slip in long rain.</b> ';
      note +=
        risk === null || m.what === 'seawall'
          ? ''
          : risk > 0.9
            ? 'Floods in most wet years.'
            : risk > 0.6
              ? 'A big flood would reach here.'
              : risk > 0.3
                ? 'Only a great flood reaches here.'
                : 'Above every flood we remember.';
    }
    m.lake = null;
    if (m.what === 'dam' && !f.bad && !f.open) {
      const L = lakeOf(g.terrain, f),
        hit = new Set();
      m.lake = L.o;
      for (let i = 0; i < N * N; i++)
        if (L.o[i] && g.occ[i]) {
          const b = g.byId(g.occ[i]);
          if (b && b.kind !== 'bridge' && b.kind !== 'dam') hit.add(b);
        }
      if (f.ok) note = `${f.w} paces long${f.more ? `, ${f.more} more stone` : ''}. The blue ground will be lake.`;
      if (hit.size) note += ` <b>It would drown ${hit.size} of your buildings.</b>`;
    }
    if (f.ok && d.house && g.rents) note += ` Homes here are <b>${TIER[tierOf(g, f)].toLowerCase()}</b>.`;
    if (f.ok) note = joinNote(g, m.what, f) || note;
    if (m.what === 'seawall' && f.ok) note = 'Join pieces in a line, with high ground at both ends.';
    this.ui.tool(
      `<p class="${f.ok ? '' : 'no'}"><b>${d.name}.</b> ${note}</p><div class="row"><button class="btn" id="tx" aria-label="Cancel">${icon('x')}</button><button class="btn" id="tr" aria-label="Turn" ${m.what === 'bridge' || m.what === 'dam' ? 'disabled' : ''}>${icon('turn')}</button><button class="btn go grow" id="tok" ${f.ok ? '' : 'disabled'}>${icon('ok')}Build here</button>${LINES.includes(m.what) || m.what === 'bridge' || m.what === 'dam' ? '' : `<button class="btn" id="tm" aria-pressed="${!!m.more}" aria-label="Keep building more of these">×2+</button>`}</div>`,
    );
    const tm = $('#tm');
    if (tm)
      tm.onclick = () => {
        m.more = !m.more;
        this.sound.play('tap');
        this.moveGhost();
      };
    $('#tx').onclick = () => {
      this.endMode();
      this.sound.play('tap');
    };
    $('#tr').onclick = () => {
      m.turned = true;
      m.rot = (m.rot + 1) % 4;
      this.moveGhost();
      this.sound.play('tap');
    };
    $('#tok').onclick = () => {
      const b = g.place(m.what, m.x, m.z, m.rot);
      if (b && LINES.includes(m.what) && g.afford(g.costOf(m.what))) {
        this.sound.play('place');
        m.x += m.rot % 2 ? 0 : 4;
        m.z += m.rot % 2 ? 4 : 0;
        this.world.rig.tx = m.x;
        this.world.rig.tz = m.z;
        this.moveGhost();
      } else if (b && m.more && g.afford(g.costOf(m.what))) {
        this.sound.play('place');
        this.startPlace(m.what, [b.x + b.w / 2, b.z + b.d / 2]);
        this.mode.more = true;
        this.mode.rot = m.rot;
        this.moveGhost();
      } else if (b) {
        this.sound.play('place');
        this.endMode();
      } else this.sound.play('no');
    };
  }
  startDig(what = 'levee') {
    this.ui.close();
    this.nearHome();
    this.mode = { kind: 'dig', what };
    const r = this.world.rig;
    r.tlift = 0;
    r.tpitch = Math.max(r.tpitch, 0.85);
    this.drawDig();
  }
  drawDig() {
    const m = this.mode,
      g = this.game,
      T = {
        levee: ['Levee', 'Drag to raise a bank. Paint again to go higher.'],
        ditch: ['Ditch', 'Drag to dig. Water follows it, and you get earth for levees.'],
        path: ['Path', 'Free. Folk walk 60% faster than on grass, until rain makes it mud.'],
        pave: ['Road', '1 stone a pace. Over twice as fast as grass, in any weather. Raiders use it too.'],
        shaft: [
          'Shaft',
          g.known.gears
            ? '1 wood a pace. Drag from a mill up to the walls of what it should drive, or on past more workshops. People walk under it. Each pace loses 1% of the power.'
            : 'Learn shafts and gears in Lore first. Then a mill or waterwheel can drive saws, looms, bellows and pumps.',
        ],
        save: [
          'Save',
          'Drag over trees to save them, and again to let them go. Free hands carry them water in drought and fire, and nobody cuts them.',
        ],
        level: [
          'Flatten',
          'Tap ground to take its height, or set it with − and +. Then drag a box over everything that should match.',
        ],
        plant: [
          'Plant',
          'Free. Drag to plant saplings. Roots hold steep ground in long rain: orange stripes mark slopes that could slip.',
        ],
        price: [
          'Prices',
          g.known.coin
            ? `Drag over ground to set what homes there cost. Cheap where it floods or smokes, dear where it is dry and close to the market.`
            : 'Learn coinage in Lore first. Then people can pay rent, and you choose where homes are cheap or dear.',
        ],
        clear: ['Clear', 'Drag over anything outlined to undo it. Work not started yet is simply called off.'],
      };
    const own = m.what === 'price' && g.known.coin; // prices get a small sheet to themselves, so the homes stay in view
    this.ui.tool(
      `${
        own
          ? ''
          : `<div class="row five">${Object.keys(T)
              .map(
                k =>
                  `<button class="btn grow" data-w="${k}" aria-pressed="${m.what === k}"${MARK[k] ? ` style="--mark:${MARK[k]}"` : ''}>${T[k][0]}</button>`,
              )
              .join('')}</div><p>${T[m.what][1]} Use two fingers to move the view.</p>`
      }${m.what === 'level' ? '<div class="row"><button class="btn" id="ldn" aria-label="Lower">−</button><p class="grow mid" id="lto"></p><button class="btn" id="lup" aria-label="Higher">+</button></div><p id="lnote"></p>' : ''}${own ? `<div class="row">${TIER.map((n, k) => `<button class="btn grow" data-tier="${k}" aria-pressed="${(m.tier ??= 0) === k}" style="--mark:${MARK[['cheap', 'fair', 'dear'][k]]}">${n}, ${RENT[k]}</button>`).join('')}</div><p id="pnote"></p><p><b id="earth"></b></p>` : ''}<div class="row">${own ? `<button class="btn" data-w="levee" aria-label="Back to ground work">${icon('dig')}</button>` : '<p class="grow"><b id="earth"></b></p>'}${m.what === 'save' ? '<button class="btn" id="tbest">Save 20 more</button>' : m.what === 'plant' ? '<button class="btn" id="tstumps">Replant stumps</button>' : m.what === 'price' ? (own ? `<button class="btn" id="tfree" ${g.rents ? '' : 'disabled'}>No rent</button><button class="btn grow" id="tfit">Price it for me</button>` : '') : '<button class="btn" id="tstop">Drop the rest</button><button class="btn" id="tmore">More land</button>'}<button class="btn ${m.what === 'level' ? '' : 'go'}" id="tdone">Done</button>${m.what === 'level' ? '<button class="btn go" id="tlevel">Flatten it</button>' : ''}</div>`,
    );
    $('#tool').onclick = e => {
      const q = e.target.closest('[data-tier]')?.dataset.tier;
      if (q) {
        m.tier = +q;
        this.sound.play('tap');
        this.drawDig();
        return;
      }
      const w = e.target.closest('[data-w]')?.dataset.w;
      if (w) {
        m.what = w;
        m.box = m.plan = null;
        this.sound.play('tap');
        this.drawDig();
      }
    };
    $('#tdone').onclick = () => this.endMode();
    if ($('#tmore')) $('#tmore').onclick = () => this.land();
    if ($('#tfit')) {
      $('#tfit').onclick = () => {
        this.sound.play(priceAll(g) ? 'place' : 'no');
        m.spot = null;
        this.ui.toast('Every home and the ground around is priced at what it is worth', 'good');
        this.drawDig();
      };
      $('#tfree').onclick = () => {
        free(g);
        this.sound.play('tap');
        this.ui.toast('Homes are free again', 'info');
        this.drawDig();
      };
    }
    if ($('#tbest'))
      $('#tbest').onclick = () => {
        this.sound.play(g.keepBest(20) ? 'place' : 'no');
        this.earthNote();
      };
    if ($('#tstumps'))
      $('#tstumps').onclick = () => {
        const n = g.replant();
        this.sound.play(n ? 'place' : 'no');
        this.ui.toast(n ? `${n} stumps marked for new trees` : 'No stumps with room for a new tree', n ? 'good' : 'info');
        this.earthNote();
      };
    if ($('#tstop'))
      $('#tstop').onclick = () => {
        for (const w of g.works.slice()) g.unplan(w);
        this.sound.play('tap');
        this.earthNote();
      };
    if (m.what === 'level') {
      m.to ??= Math.round(g.hearth.y * 2) / 2;
      const by = d => () => {
        m.to = clamp(m.to + d, 2, 40);
        this.sound.play('tap');
        this.levelNote();
      };
      $('#ldn').onclick = by(-0.5);
      $('#lup').onclick = by(0.5);
      $('#tlevel').onclick = () => {
        const n = m.box ? g.levelOff(m.box, m.to) : 0;
        this.sound.play(n ? 'place' : 'no');
        if (n) {
          const s = g.earthShort;
          this.ui.toast(
            s
              ? `${n} squares marked. ${s} more earth needed: dig a ditch, or level higher ground`
              : `${n} squares marked to flatten`,
            s ? 'warn' : 'good',
          );
          m.box = m.plan = null;
        }
        this.levelNote();
      };
    }
    this.earthNote();
  }
  /** The chosen height in words, and what the marked box would take. */
  levelNote() {
    const m = this.mode,
      g = this.game,
      e = $('#lto');
    if (!e) return;
    const d = m.to - g.hearth.y,
      p = (m.plan = m.box ? survey(g, m.box, m.to) : null),
      put = (q, t) => {
        if (q.innerHTML !== t) q.innerHTML = t;
      };
    put(
      e,
      `Height: <b>${Math.abs(d) < 0.1 ? 'level with the hearth' : `${+Math.abs(d).toFixed(2)} ${d > 0 ? 'above' : 'below'} the hearth`}</b>`,
    );
    $('#tlevel').disabled = !p?.cells.length;
    const left = p?.skip
      ? ` ${p.skip} left as they are (${Object.keys(p.why)
          .map(k => ({ built: 'buildings', river: 'river', shaft: 'shafts', kept: 'saved trees', edge: 'edge of the land' })[k])
          .join(', ')}).`
      : '';
    put(
      $('#lnote'),
      !p
        ? 'Nothing selected yet.'
        : !p.cells.length
          ? `Already at that height.${left}`
          : `<b>${[p.dig && `${p.dig} to dig down`, p.fill && `${p.fill} to fill up`].filter(Boolean).join(', ')}.</b> ${p.earth < 0 ? `Takes ${-p.earth} earth.` : p.earth > 0 ? `Gives ${p.earth} earth.` : ''}${left}`,
    );
  }
  /** Stretch the box from where the finger came down to where it is now. */
  boxTo(a, x, y) {
    const m = this.mode,
      f = this.world.pick(a.x, a.y),
      h = this.world.pick(x, y);
    m.from ||= f && [Math.floor(f.x), Math.floor(f.z)];
    if (!m.from || !h) return;
    const [u, v] = m.from,
      s = clamp(Math.floor(h.x), Math.max(0, u - REACH + 1), Math.min(N - 1, u + REACH - 1)),
      t = clamp(Math.floor(h.z), Math.max(0, v - REACH + 1), Math.min(N - 1, v + REACH - 1)),
      box = [Math.min(u, s), Math.min(v, t), Math.max(u, s), Math.max(v, t)];
    if (String(box) !== String(m.box)) {
      m.box = box;
      this.levelNote();
    }
  }
  /** What the ground last touched would fetch, or how many homes stand at each price. */
  priceNote() {
    const e = $('#earth'),
      g = this.game,
      m = this.mode,
      q = $('#pnote');
    if (!g.known.coin) {
      e.textContent = '';
      return;
    }
    const n = [0, 0, 0];
    for (const b of g.buildings) if (BUILD[b.kind].house && b.prog >= 1) n[tierOf(g, b)]++;
    e.textContent = g.rents ? `Homes: ${n[0]} cheap, ${n[1]} fair, ${n[2]} dear` : 'Homes are free for now';
    q.innerHTML = m.spot
      ? hint(g, m.spot).text
      : 'Drag over ground to price it, in coins a day for each grown person. <b>Cheap</b> where it floods or smokes, <b>dear</b> where it is dry and near the market.';
  }
  earthNote() {
    const e = $('#earth'),
      g = this.game,
      m0 = this.mode?.what;
    if (m0 === 'price') {
      this.priceNote();
      return;
    }
    if (m0 === 'level') this.levelNote();
    if (e && m0 === 'save') {
      const K = g.grove,
        n = g.wanting;
      e.textContent = `${K.length} saved${n ? `, ${n} need water` : ''}`;
    } else if (e && m0 === 'plant') {
      const n = g.works.filter(w => w.mode === 'plant').length;
      e.textContent = n ? `${n} to plant` : 'Nothing to plant yet';
    } else if (e)
      e.textContent = `${m0 === 'pave' ? `Stone ${Math.floor(g.res.stone)}` : m0 === 'shaft' ? `Wood ${Math.floor(g.res.wood)}` : `Earth ${g.earth}`}${this.laidNote(m0)}`;
  }
  /** How much of the chosen kind is done, and how much is still only marked out. */
  laidNote(k) {
    const g = this.game;
    if (!k || k === 'clear' || k === 'plant' || k === 'level') return g.works.length ? `, ${g.works.length} to do` : '';
    const { done, todo } = tally(g, k);
    return `, ${done} done${todo ? `, ${todo} to do` : ''}`;
  }
  paint(px, py) {
    const h = this.world.pick(px, py),
      m = this.mode;
    if (!h) return;
    const x = Math.floor(h.x),
      z = Math.floor(h.z);
    if (m.what === 'level') {
      m.to = clamp(Math.round(this.game.ground(x, z) * 4) / 4, 2, 40);
      this.sound.play('tap');
      this.levelNote();
      return;
    }
    const a = m.last || [x, z],
      n = Math.max(Math.abs(x - a[0]), Math.abs(z - a[1]), 1);
    for (let k = 0; k <= n; k++) {
      const cx = Math.round(a[0] + ((x - a[0]) * k) / n),
        cz = Math.round(a[1] + ((z - a[1]) * k) / n),
        key = cz * N + cx;
      if (m.what === 'shaft' && k) {
        const px = Math.round(a[0] + ((x - a[0]) * (k - 1)) / n);
        if (px !== cx && Math.round(a[1] + ((z - a[1]) * (k - 1)) / n) !== cz) this.game.earthwork(px, cz, 'shaft');
      }
      /* shafts join side to side, never corner to corner */ if (m.done.has(key)) continue;
      m.done.add(key);
      if (m.what === 'price') {
        if (k === n) {
          const o = this.game.occ[key],
            b = o && this.game.byId(o);
          m.spot = b && BUILD[b.kind].house ? b : { x: cx - 1, z: cz - 1, w: 3, d: 3 };
        }
        const had = this.game.rents;
        if (priceAt(this.game, cx, cz, m.tier || 0)) {
          this.sound.play('tap');
          if (!had) {
            this.ui.toast('From now on people pay rent to the village store', 'info');
            const f = $('#tfree');
            if (f) f.disabled = false;
          }
        } else if (!this.game.known.coin && !m.told) {
          m.told = true;
          this.ui.toast('Learn coinage in Lore first', 'warn');
          this.sound.play('no');
        }
        continue;
      }
      if (m.what === 'save') {
        if (m.on === undefined) {
          const t = [
            [0, 0],
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
            [1, 1],
            [-1, -1],
            [1, -1],
            [-1, 1],
          ]
            .map(q => this.game.treeAt.get((cz + q[1]) * N + cx + q[0]))
            .find(t => t && t.alive && !t.dead);
          if (!t) continue;
          m.on = !t.keep;
        }
        if (this.game.keepAt(cx, cz, m.on)) this.sound.play('tap');
        continue;
      }
      const r = this.game.earthwork(cx, cz, m.what);
      if (r === 'ok' || r === 'dropped') this.sound.play('tap');
      if (r === 'earth' && !m.told) {
        m.told = true;
        this.ui.toast('Out of earth. Dig a ditch to get more.', 'warn');
        this.sound.play('no');
      }
      if ((r === 'lore' || r === 'wood') && !m.told) {
        m.told = true;
        this.ui.toast(r === 'lore' ? 'Learn shafts and gears in Lore first' : 'Out of wood for shafts', 'warn');
        this.sound.play('no');
      }
      if (r === 'stone' && !m.told) {
        m.told = true;
        this.ui.toast('Out of stone for paving', 'warn');
        this.sound.play('no');
      }
      if (r === 'deep' && !m.told) {
        m.told = true;
        this.ui.toast(m.what === 'levee' ? 'Too deep to bank up here' : 'No road can lie in the river. Build a bridge.', 'warn');
      }
    }
    m.last = [x, z];
    this.earthNote();
  }
  endMode() {
    this.world.plots(null);
    this.mode = null;
    this.world.ghost(null);
    this.world.light([]);
    $('#tool').onclick = null;
    this.ui.tool('');
  }

  // ---------------------------------------------------------------- flood reading
  readFlood() {
    if (this.floodBusy) return;
    const g = this.game,
      w = g.water,
      fc = g.weather.forecast(g.t, g.skill, 2, 6);
    const d = {
      sea: w.sea,
      secs: 2 * 55 * 8,
      q: fc.map(s => s.discharge),
      rain: fc.map(runs),
      inCells: w.inCells,
      outs: w.outs,
      shut: w.shut,
      shore: w.shore,
      leveeCells: w.leveeCells.slice(),
    };
    for (const k of ['bed', 'h', 'qx', 'qz', 'rough', 'soil', 'cap', 'levee', 'leveeHp', 'sed']) d[k] = w[k].slice();
    for (const b of g.buildings) if (b.kind === 'sluice' && b.prog >= 1 && !b.mode && !b.shut) d.bed[idx(b.x, b.z)] = b.top; // a gate left to itself will be down before the flood is over
    for (const b of g.buildings)
      if (b.kind === 'dam' && b.up && !b.gap && b.mode !== 'shut' && g.assigned(b))
        for (let x = b.g0; x <= b.g1; x++)
          d.bed[idx(x, b.z)] = Math.min(d.bed[idx(x, b.z)], Math.max(sillOf(g.terrain, b), b.crest - 1.4)); // and a keeper will have wound the gates down
    this.floodBusy = true;
    this.job = { id: Math.random(), data: d };
    if (this.worker) this.worker.postMessage({ type: 'forecast', id: this.job.id, data: d });
    else this.sliceFlood(this.job);
    this.ui.toast('The elders study the river', 'info');
  }
  sliceFlood(job) {
    const it = forecast(job.data);
    this.slice = () => {
      const t = performance.now();
      let s;
      do s = it.next();
      while (!s.done && performance.now() - t < 7);
      if (s.done) {
        this.slice = null;
        this.fromWorker({ type: 'forecast', id: job.id, ...s.value });
      }
    };
  }
  playFlood(frames, breaks) {
    const g = this.game;
    const hit = new Set();
    for (const f of frames)
      for (let i = 0; i < N * N; i++)
        if (f[i] > 0.15 && g.occ[i]) {
          const b = g.byId(g.occ[i]);
          if (b && !['bridge', 'dam', 'seawall', 'harbour'].includes(b.kind) && !(b.stilts && f[i] < 1.2)) hit.add(b);
        }
    this.replay = { frames, t: 0, k: -1 };
    this.ui.close();
    const r = this.world.rig;
    r.tlift = 0;
    r.tdist = 62;
    r.tpitch = 0.95;
    r.tx = (g.terrain.home.x + g.terrain.riverX(g.terrain.home.z)) / 2;
    r.tz = g.terrain.home.z;
    const names = {};
    for (const b of hit) names[BUILD[b.kind].name] = (names[BUILD[b.kind].name] || 0) + 1;
    this.ui.card(
      `<h2>${hit.size ? 'Water will reach us' : 'We should stay dry'}</h2><p>${
        hit.size
          ? 'In the next two days the river looks set to reach: ' +
            Object.entries(names)
              .map(([k, n]) => `${n > 1 ? n + ' ' : ''}${k.toLowerCase()}${n > 1 ? 's' : ''}`)
              .join(', ') +
            '.'
          : 'Nothing you have built is in the way of the water over the next two days.'
      }${breaks ? ' A levee may give way.' : ''}</p><div class="row"><button class="btn go" data-act="hide">I see it</button></div>`,
    );
  }
  overlayTick(dt) {
    const w = this.world,
      U = w.U.uOverlay;
    let on = 0;
    if (this.replay) {
      const p = this.replay;
      p.t += dt;
      const k = Math.min(p.frames.length - 1, Math.floor(p.t / 0.8));
      if (k !== p.k) {
        p.k = k;
        const f = p.frames[k],
          o = (w.overlay = new Float32Array(N * N));
        for (let i = 0; i < o.length; i++) o[i] = f[i] > 0.06 ? clamp(0.25 + f[i] * 0.55) : 0;
      }
      on = 1;
      if (p.t > p.frames.length * 0.8 + 5) this.replay = null;
    } else if (this.mode?.lake) {
      w.overlay = this.mode.lake;
      on = 1;
    } else if (this.mode?.what === 'plant') {
      w.overlay = this.game.slopes.score;
      on = 0.8;
    } else if (this.mode?.what === 'save') {
      if (!this.thirst || this.thirst.t !== Math.floor(this.game.t * 20)) {
        const o = new Float32Array(N * N);
        for (const t of this.game.trees) if (t.alive && !t.dead && t.dry > 0.15) o[idx(t.x, t.z)] = clamp(t.dry);
        this.thirst = { t: Math.floor(this.game.t * 20), o };
      }
      w.overlay = this.thirst.o;
      on = 0.8;
    } else if (this.mode && this.mode.kind !== 'span' && this.mode.kind !== 'land' && this.game.risk) {
      w.overlay = this.game.risk;
      on = 0.8;
    }
    if (on) w.U.uWater.value = this.replay || this.mode?.lake ? 1 : 0;
    if (
      this.mode &&
      this.mode.kind !== 'land' &&
      !['plant', 'save', 'link'].includes(this.mode.what) &&
      this.game.risk &&
      !this.told
    ) {
      this.told = true;
      this.ui.toast('Orange stripes mark ground a flood can reach', 'info');
    }
    U.value += (on - U.value) * Math.min(1, dt * 5);
    if (U.value < 0.01 && !on) {
      U.value = 0;
      w.overlay = null;
    }
  }

  // ---------------------------------------------------------------- touch, mouse, keys
  input() {
    const c = $('#view'),
      P = new Map();
    let moved = 0,
      start = null,
      two = null,
      dragGhost = false;
    const pan = (dx, dy) => {
      const r = this.world.rig;
      if (r.tlift) {
        r.tlift = 0;
        r.tpitch = Math.max(r.tpitch, 0.5);
      }
      const k = (r.dist / this.world.h) * (2 * Math.tan((this.world.cam.fov * Math.PI) / 360)),
        s = Math.sin(r.yaw),
        q = Math.cos(r.yaw),
        f = 1 / Math.max(0.35, Math.sin(r.pitch));
      r.tx -= (dx * q + dy * f * s) * k;
      r.tz -= (-dx * s + dy * f * q) * k;
    };
    c.addEventListener('pointerdown', e => {
      if (!this.playing) return;
      try {
        c.setPointerCapture(e.pointerId);
      } catch {}
      P.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button });
      this.sound.start();
      if (P.size === 1) {
        moved = 0;
        start = { x: e.clientX, y: e.clientY, t: performance.now() };
        const m = this.mode;
        dragGhost = false;
        if (m?.kind === 'place' && e.button === 0) {
          const s = this.world.screen(m.f.x + m.f.w / 2, this.game.ground(m.x, m.z) + 0.6, m.f.z + m.f.d / 2);
          dragGhost = Math.hypot(s.x - e.clientX, s.y - e.clientY) < 64;
        }
        if (m?.kind === 'dig') {
          m.done = new Set();
          m.last = null;
          m.told = false;
          m.on = undefined;
          m.from = null;
          m.was = m.box;
          m.drag = true;
        }
      }
      if (P.size === 2) {
        const [a, b] = [...P.values()];
        two = {
          d: Math.hypot(a.x - b.x, a.y - b.y),
          a: Math.atan2(b.y - a.y, b.x - a.x),
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
        };
        if (this.mode?.what === 'level' && this.mode.drag) {
          this.mode.box = this.mode.was;
          this.mode.drag = false;
          this.levelNote();
        }
        moved = 99;
      }
    });
    c.addEventListener('pointermove', e => {
      const p = P.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x,
        dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      const r = this.world.rig,
        m = this.mode;
      if (P.size === 2 && two) {
        const [a, b] = [...P.values()],
          d = Math.hypot(a.x - b.x, a.y - b.y),
          an = Math.atan2(b.y - a.y, b.x - a.x),
          x = (a.x + b.x) / 2,
          y = (a.y + b.y) / 2;
        r.tdist *= two.d / Math.max(20, d);
        let da = an - two.a;
        if (da > 3.14) da -= 6.283;
        if (da < -3.14) da += 6.283;
        r.tyaw += da;
        if (m?.kind === 'dig') pan(x - two.x, y - two.y);
        else {
          pan(x - two.x, 0);
          r.tpitch += (y - two.y) * 0.005;
        }
        two = { d, a: an, x, y };
        return;
      }
      moved += Math.abs(dx) + Math.abs(dy);
      if (p.b === 2 || p.b === 1) {
        r.tyaw -= dx * 0.006;
        r.tpitch += dy * 0.005;
        return;
      }
      if (P.size !== 1 || moved < 7) return;
      if (m?.what === 'level') {
        if (m.drag) this.boxTo(start, e.clientX, e.clientY);
        return;
      }
      if (m?.kind === 'dig') {
        this.paint(e.clientX, e.clientY);
        return;
      }
      if (dragGhost) {
        const h = this.world.pick(e.clientX, e.clientY - (e.pointerType === 'touch' ? 34 : 0));
        if (h && (Math.round(h.x) !== Math.round(m.x) || Math.round(h.z) !== Math.round(m.z))) {
          m.x = h.x;
          m.z = h.z;
          this.moveGhost();
        }
        return;
      }
      pan(dx, dy);
    });
    const up = e => {
      const p = P.get(e.pointerId);
      if (!p) return;
      P.delete(e.pointerId);
      if (P.size < 2) two = null;
      if (P.size === 0 && moved < 9 && e.type === 'pointerup' && p.b === 0) this.tap(e.clientX, e.clientY);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener(
      'wheel',
      e => {
        e.preventDefault();
        if (this.playing) ((this.world.rig.tlift = 0), (this.world.rig.tdist *= Math.exp(clamp(e.deltaY, -120, 120) * 0.0016)));
      },
      { passive: false },
    );
    document.addEventListener('gesturestart', e => e.preventDefault());
    document.addEventListener('dblclick', e => e.preventDefault());
    this.keys = new Set();
    addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('keydown', e => {
      if (!this.playing || e.ctrlKey || e.metaKey) return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      if (k === 'escape') {
        if (this.mode) this.endMode();
        else this.ui.close();
      }
      if (e.target.closest?.('button')) return;
      if (k === ' ') {
        e.preventDefault();
        this.setSpeed(this.speed ? 0 : 1);
      }
      if (k === 'b') this.ring();
      if (k === 'r' && this.mode?.kind === 'place') {
        this.mode.turned = true;
        this.mode.rot = (this.mode.rot + 1) % 4;
        this.moveGhost();
      }
      if (k === 'enter' && ['place', 'span'].includes(this.mode?.kind)) $('#tok')?.click();
    });
  }
  tap(x, y) {
    const h = this.world.pick(x, y),
      m = this.mode,
      g = this.game;
    if (m?.kind === 'dig') {
      this.paint(x, y);
      return;
    }
    if (m?.kind === 'span') return this.tapSpan(x, y);
    if (m?.kind === 'land') {
      const q = !h && this.parcelAt(this.world.pickFar(x, y));
      m.on = q ? q.plots[0] : null;
      this.sound.play('tap');
      this.drawLand();
      return;
    }
    if (!h) {
      const f = !m && this.world.pickFar(x, y),
        q = this.parcelAt(f);
      if (q?.near) {
        this.sound.play('tap');
        this.land(q.plots[0]);
        return;
      }
      if (f) {
        this.sound.play('tap');
        this.ui.openLand(...f.cell);
      }
      return;
    }
    if (m?.kind === 'place') {
      m.x = h.x;
      m.z = h.z;
      this.moveGhost();
      return;
    }
    let who = null,
      wd = 26;
    for (const p of g.people)
      if (!p.inside) {
        const s = this.world.screen(p.x, p.y + 0.5, p.z),
          d = Math.hypot(s.x - x, s.y - y);
        if (d < wd) {
          wd = d;
          who = p;
        }
      }
    let what = null,
      bd = 1e9;
    for (const b of g.buildings) {
      const c = g.center(b),
        s = this.world.screen(c.x, b.y + 0.9, c.z),
        e = this.world.screen(b.x + b.w, b.y + 0.9, b.z + b.d),
        r = Math.max(24, Math.hypot(e.x - s.x, e.y - s.y)),
        d = Math.hypot(s.x - x, s.y - y);
      if (d < r && d < bd) {
        bd = d;
        what = b;
      }
    }
    const o = g.occ[idx(clamp(h.x | 0, 0, N - 1), clamp(h.z | 0, 0, N - 1))];
    if (o) what = g.byId(o) || what;
    if (who && (!what || what.kind === 'field' || wd < 14)) {
      this.sel = who;
      this.ui.show('person', who);
      this.sel = who;
      this.sound.play('tap');
    } else if (what) {
      this.ui.sure = 0;
      this.ui.show('building', what);
      this.sound.play('tap');
    } else this.ui.close();
  }

  // ---------------------------------------------------------------- frame
  frame(t) {
    requestAnimationFrame(q => this.frame(q));
    if (this.last && t - this.last < 10) return;
    /* a very quick screen gets every other frame: smooth enough, and the phone stays cool */ const raw = this.last
      ? (t - this.last) / 1000
      : 0.016;
    this.last = t;
    const dt = clamp(raw, 0.001, 0.1);
    this.time += dt;
    const g = this.game;
    if (!g) return;
    let gdt = this.playing ? dt * this.speed : dt;
    if (this.playing)
      for (const k of this.keys) {
        const r = this.world.rig,
          v = r.dist * dt * 0.9,
          s = Math.sin(r.yaw),
          c = Math.cos(r.yaw),
          f = {
            w: [-s, -c],
            arrowup: [-s, -c],
            s: [s, c],
            arrowdown: [s, c],
            a: [-c, s],
            arrowleft: [-c, s],
            d: [c, -s],
            arrowright: [c, -s],
          }[k];
        if (f) {
          r.tx += f[0] * v;
          r.tz += f[1] * v;
        }
        if (k === 'q') r.tyaw -= dt * 1.4;
        if (k === 'e') r.tyaw += dt * 1.4;
      }
    if (!this.playing) {
      this.world.rig.tyaw += dt * 0.045;
      if (this.own) {
        g.weather.update(g.t, 1e-9, g.real + this.time);
        g.bmap = new Map(g.buildings.map(b => [b.id, b]));
      } else {
        const f = g.t;
        g.t = 1.62;
        g.water.inflow = 12;
        g.real += dt;
        g.weather.update(1.62, 0, g.real);
        g.weather.discharge = 12;
        g.bmap = new Map(g.buildings.map(b => [b.id, b]));
        g.water.advance(dt * 8, 6);
        if (Math.random() < dt * 0.42) {
          const a = Math.random() * 6.28,
            d = 24 + Math.random() * 34,
            x = clamp(64 + Math.cos(a) * d, 3, 124),
            z = clamp(64 + Math.sin(a) * d, 3, 124);
          this.fx.bolt({ x, z, y: g.ground(x, z) });
        }
        g.t = f;
      }
    } else if (this.speed > 0) {
      const n = Math.max(1, Math.ceil(gdt / 0.06)),
        step = gdt / n,
        t0 = performance.now();
      let k = 0;
      while (k < n) {
        g.update(step);
        k++;
        if (this.speed === SKIP && performance.now() - t0 > 22) break;
      }
      gdt = step * k;
      if (this.speed === SKIP && g.t >= this.skipTo) this.setSpeed(1);
      if (!g.over) this.realm.tick(gdt / DAY);
    } else g.weather.cells = g.weather.cellsAt(g.t);
    if (this.slice) this.slice();
    if (this.playing && this.speed > 0 && this.speed !== SKIP && (this.lens = (this.lens || 0) - dt) < 0) {
      this.lens = 1;
      const q = subject(g);
      if (q) this.plate = q;
    }
    this.overlayTick(dt);
    this.world.update(dt, gdt, this.time);
    this.world.marks.update(dt, this.game, this.mode, this.world.rig.dist);
    this.fx.update(dt, gdt, this.time);
    this.world.adapt(raw * 1000);
    this.world.draw();
    if (this.plate) {
      const q = this.plate;
      this.plate = null;
      this.snap(q);
    }
    const W = g.weather,
      r = this.world.rig;
    this.sound.update(dt, {
      rain: this.fx.localRain || 0,
      hail: this.fx.localHail || 0,
      gust:
        W.gust +
        W.twistAt(r.x, r.z) * 0.7 +
        (W.twister ? 40 * clamp(1 - Math.hypot(W.twister.x - r.x, W.twister.z - r.z) / 90) : 0),
      q: W.discharge,
      nearRiver: clamp(1.3 - Math.abs(r.x - g.terrain.riverX(r.z)) / 50) * clamp(1.4 - r.dist / 80),
      night: g.isNight,
      temp: W.now.temp,
    });
    const sel = this.sel,
      ring = this.world.ring;
    ring.visible = !!(sel && g.people.includes(sel) && !sel.inside && this.ui.open === 'person');
    if (ring.visible) {
      ring.position.set(sel.x, sel.y + 0.05, sel.z);
      this.world.rig.tx = sel.x;
      this.world.rig.tz = sel.z;
    }
    if (this.playing) {
      this.uiT = (this.uiT || 0) - dt;
      if (this.uiT <= 0) {
        this.uiT = 0.25;
        this.ui.tick();
        if (this.world.held) {
          this.world.held = false;
          if (!this.toldEdge || this.time - this.toldEdge > 45) {
            this.toldEdge = this.time;
            this.ui.toast('Nobody knows what lies there. Send scouts from Towns.', 'info');
          }
        }
        if (this.mode?.kind === 'dig') this.earthNote();
        if (this.mode?.kind === 'place' && !BUILD[this.mode.what]) this.endMode();
      }
      this.saveT = (this.saveT || 0) + dt;
      const over = g.weather.now.stormK > 0.25 ? g.weather.now.storm?.id : 0;
      if (over !== this.under && this.saveT > 2) {
        this.under = over;
        this.saveT = 0;
        this.save(true);
      }
      if (this.saveT > 12) {
        this.saveT = 0;
        this.save();
      }
    }
  }
}

function boot(data) {
  const app = (window.highwater = new App());
  try {
    const s = localStorage.getItem(KEY);
    if (s) app.saved = JSON.parse(s);
  } catch {}
  if (data?.save) app.saved = data.save;
  app.backdrop();
  if (!app.own) {
    app.realm = new Realm(app.saved?.towns?.find(T => T.id === app.saved.here)?.seed || app.saved?.seed || firstLand());
    app.use(app.realm.game);
  }
  app.title();
  requestAnimationFrame(t => app.frame(t));
  app.looking = app.findCloud().finally(() => {
    app.looking = null;
  });
  window.claude?.hot?.snapshot?.(() => (app.playing && !app.game.over ? { save: app.realm.save() } : {}));
}
const start = d => {
  try {
    boot(d);
  } catch (e) {
    console.error(e);
    const l = $('#load');
    if (l) l.textContent = 'This browser could not start the 3D view. Try an up-to-date browser with WebGL 2.';
  }
};
if (window.claude?.hot?.ready) window.claude.hot.ready(start);
else start(window.claude?.hot?.data ?? {});
