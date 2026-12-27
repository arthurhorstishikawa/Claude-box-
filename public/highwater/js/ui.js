// Heads-up display, sheets and cards. Phone first, thumbs first.
import { GREAT } from './extremes.js';
import { airWord, feelsLike } from './airs.js';
import { passing, tellFront } from './fronts.js';
import { RENT, TIER, hint, priceUnder, rentOf, tierOf } from './rents.js';
import { BEASTS, HAY, RESTED, TIRED } from './land.js';
import {
  mates,
  warmOf,
  BUILD,
  faces,
  DEEP,
  GOODS,
  GROUPS,
  LOW,
  WALLS,
  FOLK,
  LORE,
  RECIPE,
  RES,
  RES_NAME,
  craftCost,
  crew as crewOf,
  eraName,
  eraPop,
  floorCost,
  hailproof,
  resist,
  rooms,
  unlearned,
  PARTS,
} from './defs.js';
import { bees } from './crafts.js';
import { REBUILD, rebuild } from './dams.js';
import { ahead, seaside } from './coast.js';
import { KINDS, ends, layLine, lineCost, lineTo, words } from './rails.js';
import { called, calendar, fest, nextFest, taleOf, telling, unmarked } from './tales.js';
import { LAWS, NEED, barred, has, restDay, room as lawRoom, vote } from './laws.js';
import { HOSE, burns } from './engines.js';
import { CELL, COALS, GIVE, PIPES, RACK, REACH, SPAN, TAKES, airing, gridOf, isNode, volted, why } from './grid.js';
import { EASE, FAIR, KEEP, WAGES, WARES, WARE_NAME, priceOf } from './market.js';
import { DOES, DRAW, GIVES } from './power.js';
import { aim, chance, defence, force, landed, marchOut, marchers, payOff, soldiers, whither } from './war.js';
import { SETTLE, SITES, VALLEYS, settleCost } from './region.js';
import { CORE, KIND, N, idx, latOf, siteOf } from './terrain.js';
import { SEATS } from './folk.js';
import { MARKS, WILDS, latText } from './globe.js';
import { BELL, BIG, HORIZON, SEASONS, SYS, YEAR, seasonOf, severity, yearOf, called as skyName } from './weather.js';
import { RECORDS, dateOf, mean, outlook, tags, versus, whole } from './almanac.js';
import { clamp, lerp, noise2 } from './util.js';
import {
  GROWN,
  OLD,
  TRADES,
  TRAITS,
  ageOf,
  best,
  birthRate,
  childrenOf,
  cradle,
  grown,
  old,
  skillWord,
  stage,
  worth,
} from './people.js';
import { icon, iconImage } from './icons.js';
import { callIn, frailOnes, sendAway, tripWords } from './trips.js';
import { ALBUM } from './press.js';
import { EVEN, PLACES, minded } from './kin.js';
import { FROM, answer, appeal, call, callCost, cannotCall, fame, mostCalled } from './moves.js';
import { FAR, holds, join, linksOf, near } from './spans.js';
import { ALARMS, hoursLeft } from './gauge.js';

/** Things with no roof to raise, rope or strap. */
const FLAT = [
  ...LOW,
  ...DEEP,
  'pylon',
  'wheel',
  'hydro',
  'plant',
  'cell',
  'radio',
  'watertower',
  'dryer',
  'dome',
  'engine',
  'dynamo',
  'balloon',
  'boathouse',
  'bridge',
  'hearth',
  'market',
  'sky',
  'rod',
  'glass',
  'hive',
  'windpump',
  'tower',
  'ballista',
  'harbour',
  'lighthouse',
  'station',
  'telegraph',
  'gauge',
  'link',
  ...WALLS,
];
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hours = d => {
  const h = d * 24;
  return h < 1 ? 'any moment' : h < 30 ? `in ${Math.round(h)} h` : `in ${d.toFixed(1)} days`;
};
const days = d => (d === 1 ? '1 day' : `${d} days`);
const odds = c => Math.max(1, Math.min(9, Math.round(c * 10)));
/** An honest arrival time: a window, not a moment. */
const when = u => {
  const a = Math.max(0, u.eta - u.err * 0.7),
    b = u.eta + u.err * 0.7;
  return b - a < 0.12 ? hours(u.eta) : `${Math.max(1, Math.round(a * 24))} to ${Math.round(b * 24)} h`;
};
const cost = (c, have) =>
  `<span class="cost">${
    Object.keys(c).length
      ? Object.entries(c)
          .map(([k, v]) => `<span class="${have && have[k] < v ? 'no' : ''}">${icon(k)}${v}</span>`)
          .join('')
      : 'Free'
  }</span>`;
const meter = (v, c) =>
  `<div class="meter"><i style="width:${Math.round(clamp(v) * 100)}%${c ? `;background:${c}` : ''}"></i></div>`;

const MOOD = {
    fine: 'All is well there.',
    flood: 'Flooded. They need food.',
    drought: 'Drought. They need food.',
    storm: 'Storm-torn. They need wood.',
  },
  plentyWord = n => (n > 0.68 ? 'Their stores are full.' : n > 0.4 ? 'They have enough to live on.' : 'Their stores are low.');
export class UI {
  constructor(app) {
    this.app = app;
    this.open = null;
    this.speed = 1;
    this.toasts = [];
    $('#sclose').innerHTML = icon('x');
    $('#sclose').onclick = () => this.close();
    $('#speed').innerHTML = [
      [0, 'pause', 'Pause'],
      [1, 'play', 'Normal speed'],
      [3, 'fast', 'Triple speed'],
      [10, 'skip', 'Skip ahead until something happens, or morning'],
    ]
      .map(([v, i, n]) => `<button data-v="${v}" aria-label="${n}">${icon(i)}</button>`)
      .join('');
    $('#speed').onclick = e => {
      const b = e.target.closest('button');
      if (b) {
        app.setSpeed(+b.dataset.v);
        app.sound.play('tap');
      }
    };
    $('#bell').onclick = () => app.ring();
    $('#home').innerHTML = icon('home');
    $('#home').onclick = () => {
      app.sound.play('tap');
      app.goHome();
    };
    $('#bar').innerHTML = [
      ['build', 'Build'],
      ['dig', 'Ground'],
      ['people', 'Tribe'],
      ['towns', 'Towns'],
      ['trade', 'Trade'],
      ['lore', 'Lore'],
    ]
      .map(([k, n]) => `<button data-k="${k}">${icon(k)}<span>${n}</span></button>`)
      .join('');
    $('#bar').onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      app.sound.play('tap');
      const k = b.dataset.k;
      if (k === 'dig') app.startDig();
      else this.show(k);
    };
    $('#sky').onclick = () => {
      app.sound.play('tap');
      this.show('sky');
    };
    $('#goal').onclick = () => {
      app.sound.play('tap');
      this.goalCard();
    };
    $('#res').onclick = () => this.show('people');
    $('#sbody').addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (b && !b.disabled) this.act(b.dataset.act, b.dataset);
    });
    $('#card').addEventListener('click', e => {
      const b = e.target.closest('[data-act]');
      if (b) this.act(b.dataset.act, b.dataset);
    });
    $('#sbody').addEventListener('change', e => {
      if (e.target.id === 'rename') {
        const T = app.realm.town(this.data),
          v = e.target.value.trim();
        if (T && v) {
          T.name = v.slice(0, 18);
          app.realm.dirty.add(T.id);
          $('#shead h2').textContent = T.name;
        }
      }
    });
    for (const k of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'])
      $('#sbody').addEventListener(k, e => this.mapTouch(e));
    this.res = $('#res');
    this.fcT = 0;
  }

  get g() {
    return this.app.game;
  }

  attach(g) {
    this.close();
    this.hideCard();
    $('#toasts').innerHTML = '';
    this.warnedFor = null;
    this.mapSel = this.mapAt = null;
    g.on((t, d) => {
      const s = this.app.sound;
      if (
        ['raidseen', 'raidin', 'report', 'request', 'movers', 'era', 'over', 'twister', 'breach'].includes(t) ||
        (t === 'say' && (d.tone === 'bad' || d.tone === 'warn'))
      )
        this.app.notice(['raidin', 'raidseen', 'twister', 'breach'].includes(t) || (t === 'say' && d.tone === 'bad'));
      if (t === 'say') this.toast(d.text, d.tone, d.at);
      if (t === 'say' && d.tone === 'bad') s.play('bad');
      if (t === 'wrecked') s.play('crash');
      if (t === 'slide') {
        s.play('slide');
        const near = d.lost || Math.hypot(d.x - this.g.hearth.x, d.z - this.g.hearth.z) < 30;
        this.toast(near ? 'Landslide!' : 'A far hillside slipped in the rain', near ? 'bad' : 'warn', d);
      }
      if (t === 'creak') {
        const c = this.g.center(d.b);
        this.toast(`Days of rain have loosened the hill above the ${BUILD[d.b.kind].name.toLowerCase()}`, 'bad', c);
      }
      if (t === 'goal') {
        s.play('good');
        this.toast(`Done: ${d.g.text}. +2 lore`, 'good');
      }
      if (t === 'era') {
        s.play('era');
        if (g.guide === false)
          this.toast(`${this.place ? this.app.realm.home.name : 'The camp'} is now a ${d.name.toLowerCase()}`, 'good');
        else
          this.card(
            `<h2>${{ Hamlet: 'The camp is a hamlet', Village: 'A village stands here', 'River town': 'A river town' }[d.name] || `${d.name}`}</h2><p>${{ Hamlet: 'Smoke from many roofs. You can now build roundhouses, brick houses, longhouses and a healer, open a mine, add floors, and send a second caravan. With 16 people, some could settle a new valley: send scouts from Towns to find one.', Village: 'Folk along the valley speak of you. Traders bring bigger loads.', 'River town': 'You have beaten the river, the hail and the wind, and there is no end to how far you can grow. When land runs short, build upward.' }[d.name] || `${g.pop} people now live behind your banks. Another caravan can take the road, and more wanderers will come.`}</p><div class="row"><button class="btn go" data-act="hide">Carry on</button></div>`,
          );
      }
      if (t === 'report') this.report(d);
      if (t === 'request') this.request(d);
      if (t === 'movers') this.newcomers(d);
      if (t === 'raidseen') this.raidSeen(d);
      if (t === 'raidin') {
        s.play('bad');
        if (!$('#card').hidden && this.raidCard) this.hideCard();
      }
      if (t === 'raidover') this.raidOver(d);
      if (t === 'clash' && Math.random() < 0.4) s.play('clash');
      if (t === 'over') this.over();
      if (t === 'bell') {
        if (d.on) s.bell();
        this.bell();
      }
    });
    this.tick(true);
  }

  // ---------------------------------------------------------------- always-on
  tick(force) {
    const g = this.g,
      now = g.weather.now;
    const chip = (k, v, sub, low, label) =>
      `<button aria-label="${label}" class="${low ? 'low' : ''}">${icon(k)}<span>${v}</span>${sub ? `<small>${sub}</small>` : ''}</button>`;
    const html =
      RES.map(k =>
        chip(
          k,
          Math.floor(g.res[k]),
          '',
          k === 'food' ? g.res.food < g.pop * 1.5 : k === 'wood' && now.temp < 5 && g.res.wood < 6,
          RES_NAME[k],
        ),
      ).join('') +
      chip('people', g.pop, `/${g.housing}`, g.pop > g.housing, 'People and homes') +
      chip('spirit', Math.round(g.spirit * 100), '', g.spirit < 0.3, 'Spirit');
    if (html !== this._res) {
      this._res = html;
      this.res.innerHTML = html;
    }
    const made = GOODS.filter(k => g.res[k] >= 1),
      gh0 = made
        .map(k => `<span>${icon(k)}${Math.floor(g.res[k])}${made.length > 4 ? '' : `<em>${RES_NAME[k]}</em>`}</span>`)
        .join('');
    if (gh0 !== this._goods) {
      this._goods = gh0;
      const e = $('#goods');
      e.innerHTML = gh0;
      e.hidden = !gh0;
    }
    const cond = this.condition(now),
      nh = `${icon(cond[0])}<b>${Math.round(now.temp)}°</b><span>${Math.round(g.weather.gust / 5) * 5} km/h</span>`;
    if (nh !== this._now) {
      this._now = nh;
      $('#now').innerHTML = nh;
      $('#sky').setAttribute('aria-label', `${cond[1]}, ${Math.round(now.temp)} degrees. Open the weather almanac`);
    }
    this.fcT -= 1;
    if (this.fcT <= 0 || force) {
      this.fcT = 4;
      this.fc = g.weather.forecast(g.t, g.skill, 3, 12);
      this.drawStrip();
    }
    this.drawGauge();
    this.alert();
    if (this.askCard && g.movers?.phase !== 'wait') this.hideCard();
    const goal = g.guide !== false && g.goalAt(g.goal),
      gh = goal
        ? `<b>${esc(goal.text)}</b><span>${this.place}${eraName(g.era)}, ${SEASONS[g.season].toLowerCase()} of year ${yearOf(g.t) + 1}</span>`
        : `<b>${this.place}${eraName(g.era)}</b><span>${SEASONS[g.season]}, year ${yearOf(g.t) + 1}</span>`;
    if (gh !== this._goal) {
      this._goal = gh;
      $('#goal').innerHTML = gh;
    }
    const n = Object.keys(LORE).filter(
      k => !g.known[k] && LORE[k].cost <= g.lore && !(LORE[k].after && !g.known[LORE[k].after]),
    ).length;
    const lb = $('#bar [data-k=lore]');
    lb.querySelector('i')?.remove();
    if (n) lb.insertAdjacentHTML('beforeend', `<i>${n}</i>`);
    if (this.open && this.live.includes(this.open)) this.render(true);
  }
  live = ['sky', 'building', 'book', 'towns', 'town', 'guard'];
  get place() {
    const R = this.app.realm;
    return R && R.towns.length > 1 ? `${esc(R.home?.name || '')}, ` : '';
  }

  condition(n) {
    if (this.g.weather.twister) return ['twister', 'Twister on the ground'];
    if (n.hail > 0.6) return ['hail', 'Hail'];
    if (n.glaze > 0.2) return ['icestorm', 'Freezing rain'];
    if (n.dust > 0.25) return ['dust', 'Dust storm'];
    if (n.jam > 0.3) return ['icejam', 'Ice jam upstream'];
    if (n.bolt > 0.2 && n.rain < 0.1) return ['dry', 'Dry lightning'];
    if (n.bolt > 0.2) return ['thunder', 'Thunderstorm'];
    if (n.snow > 0.6 && n.wind > 45) return ['blizzard', 'Blizzard'];
    if (n.snow > 0.05) return ['snow', 'Snow'];
    if (n.rain > 0.5) return ['deluge', 'Heavy rain'];
    if (n.rain > 0.04) return ['rain', 'Rain'];
    if (n.wind > 62) return ['gale', 'Gale'];
    if (n.fog > 0.301) return ['fog', 'Fog'];
    if (n.fog > 0.12) return ['fog', 'Mist'];
    if (n.temp > 30) return ['heat', 'Heat'];
    if (n.temp < -6) return ['frost', 'Bitter cold'];
    if (n.cloud > 0.62) return ['cloud', 'Overcast'];
    return this.g.isNight ? ['moon', 'Clear night'] : ['sun', 'Fair'];
  }

  canvas(c) {
    const r = Math.min(window.devicePixelRatio || 1, 2),
      w = c.clientWidth,
      h = c.clientHeight;
    if (!w) return null;
    if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) {
      c.width = Math.round(w * r);
      c.height = Math.round(h * r);
    }
    const x = c.getContext('2d');
    x.setTransform(r, 0, 0, r, 0, 0);
    x.clearRect(0, 0, w, h);
    return [x, w, h];
  }

  /** Three days of sky: light and dark, cloud, rain, wind and the storms the watchers can see. */
  drawStrip() {
    const q = this.canvas($('#strip'));
    if (q) this.paintSky(q[0], q[1], q[2], 0, q[2], true);
  }

  paintSky(x, w, h, top, bh, small) {
    const g = this.g,
      f = this.fc,
      n = f.length,
      X = i => (i / (n - 1)) * w;
    for (let i = 0; i < n - 1; i++) {
      const s = f[i],
        d = s.t - Math.floor(s.t),
        day = clamp(1 - Math.abs(d - 0.53) / 0.36) ** 0.5,
        c = s.cloud;
      const mix = (a, b, k) => a.map((v, j) => Math.round(lerp(v, b[j], k)));
      let col = mix([18, 38, 58], [92, 160, 198], day);
      col = mix(col, mix([28, 40, 48], [112, 130, 138], day), c * 0.85);
      if (s.rain > 0.3 || s.snow > 0.3 || s.hail > 0.3) col = mix(col, [44, 60, 70], 0.55);
      x.fillStyle = `rgb(${col})`;
      x.fillRect(X(i), top, w / (n - 1) + 1, bh);
    }
    const base = top + bh;
    for (let i = 0; i < n - 1; i++) {
      const s = f[i],
        r = Math.max(s.rain, s.snow);
      if (r > 0.02) {
        x.fillStyle = s.snow > s.rain ? '#f2f7fb' : '#8fd3e8';
        x.fillRect(X(i) + 0.5, base - r * bh * 0.55, w / (n - 1) - 1, r * bh * 0.55);
      }
    }
    x.beginPath();
    for (let i = 0; i < n; i++) x.lineTo(X(i), base - clamp(f[i].wind / 130) * bh * 0.92);
    x.strokeStyle = '#f3efe2';
    x.lineWidth = small ? 1.5 : 2;
    x.stroke();
    for (const u of g.weather.warnings(g.t, g.skill))
      if (u.s.fr && u.as === u.s.type) {
        // the edge of new air, drawn as on any weather map
        const at = ((passing(u.s) + (u.on ? 0 : u.eta + g.t - u.s.t0) - g.t) / 3) * w;
        if (at < 2 || at > w - 4) continue;
        const cold = u.s.fr.kind === 'cold',
          z = small ? 4 : 6;
        x.fillStyle = x.strokeStyle = cold ? '#8cc2ff' : '#ff9468';
        x.globalAlpha = 0.3 + 0.7 * u.chance;
        x.lineWidth = 2;
        x.beginPath();
        x.moveTo(at, top);
        x.lineTo(at, base);
        x.stroke();
        for (let y = base - z * 1.5; y > base - bh * 0.62; y -= z * 2.7) {
          x.beginPath();
          if (cold) {
            x.moveTo(at, y - z);
            x.lineTo(at + z * 1.5, y);
            x.lineTo(at, y + z);
          } else x.arc(at, y, z, -Math.PI / 2, Math.PI / 2);
          x.fill();
        }
        x.globalAlpha = 1;
      }
    const size = small ? 20 : 26;
    for (const u of g.weather.warnings(g.t, g.skill)) {
      const at = ((u.eta + (u.on ? 0 : u.s.dur / 2)) / 3) * w;
      if (at > w - 6) continue;
      const blur = u.on ? 0 : ((u.err * 0.8) / 3) * w;
      if (blur > 3) {
        const gr = x.createLinearGradient(at - blur, 0, at + blur, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0)');
        gr.addColorStop(0.5, 'rgba(255,255,255,.3)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = gr;
        x.fillRect(at - blur, top, blur * 2, bh);
      }
      const known = g.skill > 0 || u.eta < 0.2,
        im = iconImage(known ? u.as : 'cloud', '#ffffff');
      x.globalAlpha = 0.35 + 0.65 * u.chance;
      if (im) x.drawImage(im, clamp(at - size / 2, 1, w - size - 1), top + 3, size, size);
      x.globalAlpha = 1;
    }
    // what lies beyond the watchers' sight
    const seen = Math.min(1, HORIZON[g.skill] / 3);
    if (seen < 1) {
      x.fillStyle = 'rgba(14,33,31,.62)';
      x.fillRect(seen * w, top, w, bh);
      x.fillStyle = '#b9cbc3';
      x.font = `${small ? 12 : 13}px "Atkinson Hyperlegible", sans-serif`;
      x.textAlign = 'center';
      if (w * (1 - seen) > 60) x.fillText(small ? 'unseen' : 'beyond sight', (w * (1 + seen)) / 2, top + bh / 2 + 4);
    }
    x.fillStyle = 'rgba(243,239,226,.75)';
    for (let d = Math.ceil(g.t); d < g.t + 3; d++) x.fillRect(((d - g.t) / 3) * w, top, 1, bh);
  }

  stage(q) {
    const s = this.app.stage;
    if (!s) return -1.15 + 1.5 * Math.pow(clamp((q - 5) / 75), 0.55);
    for (let i = 1; i < s.length; i++)
      if (q <= s[i][0] || i === s.length - 1) return lerp(s[i - 1][1], s[i][1], (q - s[i - 1][0]) / (s[i][0] - s[i - 1][0]));
  }
  drawGauge() {
    const c = this.canvas($('#gauge'));
    if (!c) return;
    const [x, w, h] = c,
      g = this.g,
      st = this.stage(g.weather.discharge),
      Y = v => h * (0.36 - v * 0.36);
    x.fillStyle = '#0e2422';
    x.fillRect(0, 0, w, h);
    x.fillStyle = '#6b4c37';
    x.beginPath();
    x.moveTo(0, h);
    x.lineTo(0, Y(0));
    x.lineTo(9, Y(0));
    x.lineTo(14, Y(-1.4));
    x.lineTo(w - 14, Y(-1.4));
    x.lineTo(w - 9, Y(0));
    x.lineTo(w, Y(0));
    x.lineTo(w, h);
    x.fill();
    const y = Y(st),
      hot = st > -0.05;
    x.globalAlpha = 0.88;
    x.fillStyle = hot ? '#ff5b3d' : st > -0.45 ? '#f0c457' : '#8fd3e8';
    x.beginPath();
    const over = y < Y(0),
      k = over ? 0 : 9 + ((y - Y(0)) / (Y(-1.4) - Y(0))) * 5;
    x.moveTo(k, y);
    x.lineTo(w - k, y);
    if (over) {
      x.lineTo(w, Y(0));
      x.lineTo(w - 9, Y(0));
    }
    x.lineTo(w - 14, Y(-1.4));
    x.lineTo(14, Y(-1.4));
    if (over) {
      x.lineTo(9, Y(0));
      x.lineTo(0, Y(0));
    }
    x.fill();
    x.globalAlpha = 1;
    const up = this.fc && this.fc[4] ? this.fc[4].discharge - g.weather.discharge : 0;
    if (Math.abs(up) > 2.5) {
      x.fillStyle = '#f3efe2';
      x.beginPath();
      const s = up > 0 ? -1 : 1,
        m = w / 2,
        q = h - 9;
      x.moveTo(m - 6, q - s * 4);
      x.lineTo(m + 6, q - s * 4);
      x.lineTo(m, q + s * 4);
      x.fill();
    }
  }

  /** The storm banner: what is coming, how bad, and the one button that matters. */
  alert() {
    const g = this.g,
      el = $('#alert'),
      now = g.weather.now;
    let html = '',
      cls = '';
    const list = g.weather
      .warnings(g.t, g.skill)
      .filter(u => (BIG.includes(u.as) || u.great) && (u.on ? g.t < u.s.t0 + u.s.dur * 0.75 : u.eta < (g.skill ? 0.5 : 0.28)));
    const u = list.find(q => q.on) || list[0],
      q12 = this.fc ? Math.max(...this.fc.slice(0, 14).map(s => s.discharge)) : 0;
    if (u) {
      const s = severity(u.as, u.p),
        bits = [];
      if (!u.on) bits.push(`${odds(u.chance)} in 10`);
      if (s.wind > 50) bits.push(`wind to ${Math.round((s.wind * 1.1) / 5) * 5} km/h`);
      if (s.hail > 0.8) bits.push(`hail ${s.hail.toFixed(0)} cm`);
      if (u.as === 'deluge') bits.push(u.great ? 'the river will rise above every mark' : 'river will rise');
      if (u.great && u.as === 'heat') bits.push('deadly heat for days');
      if (u.great && u.on && u.s.fr) bits.push('deep cold for days');
      if (s.cold >= 1 && u.as !== 'icestorm') bits.push('deep cold');
      if (u.as === 'icestorm') bits.push('ice loads the roofs');
      if (u.as === 'icejam') bits.push('river blocked, then a surge');
      if (u.as === 'dry') bits.push('fires likely');
      if (u.as === 'dust') bits.push('soil will dry out');
      if (u.s.breaks && u.as === u.s.type) bits.push('it will break the heat');
      if (!u.on && u.s.fr && u.as === u.s.type && u.s.fr.kind === 'cold')
        bits.push(`then ${Math.round(u.s.fr.drop + u.s.fr.warm)}° colder`);
      if (!u.on && u.s.front > 0.2 && u.as === u.s.type) bits.push('a wall of dust in front');
      html = `<div><b>${u.on ? `${skyName(u.as, u.great)} ${u.as === 'icejam' ? 'upstream' : u.as === 'twister' && !g.weather.twister ? 'forming' : u.as === 'twister' ? 'on the ground' : 'overhead'}` : `${u.chance > 0.6 ? '' : 'Perhaps '}${u.chance > 0.6 ? skyName(u.as, u.great) : skyName(u.as, u.great).toLowerCase()} ${hours(u.eta)}`}</b><span>${bits.join(', ')}</span></div>`;
      cls = u.on ? '' : 'watch';
    } else if (g.weather.discharge > 34 || q12 > 38) {
      html = `<div><b>${g.weather.discharge > 34 ? 'River over its banks' : 'Flood on the way'}</b><span>${g.weather.discharge > q12 - 3 ? 'The crest is passing.' : 'Still rising. Check your levees.'}</span></div>`;
      cls = g.weather.discharge > 34 ? '' : 'watch';
    }
    const deep = !u && g.weather.extremeNow(g.t);
    if (deep?.fr) {
      html = `<div><b>${skyName(deep.type, true)}</b><span>deep cold for days, keep every fire fed</span></div>`;
      cls = '';
    }
    const R = g.raid;
    if (R?.units) {
      const f = R.units.filter(q => q.side === 'foe');
      html = `<div><b>${R.rout ? 'The raiders are running' : 'Raiders in the valley'}</b><span>${f.length} of ${R.n} left${g.bell ? '' : R.rout ? '' : '. Ring the bell to get folk inside.'}</span></div>`;
      cls = R.rout ? 'watch' : '';
    } else if (R?.seen && !html) {
      html = `<div><b>Raiders ${hours(Math.max(0.02, R.at - g.t))}</b><span>about ${R.n}, by the ${R.side} road</span></div>`;
      cls = 'watch';
    }
    if (html) html += '<button data-look>Look</button>';
    if (html !== this._alert) {
      this._alert = html;
      el.hidden = !html;
      el.className = cls;
      el.innerHTML = html;
      const b = el.querySelector('[data-look]');
      if (b)
        b.onclick = () => {
          const q = this.g.raid,
            f = q?.units?.find(v => v.side === 'foe' && !(v.delay > 0));
          if (f) this.app.goTo(f.x, f.z);
          else if (q?.seen && /Raiders/.test(this._alert)) {
            const e = this.g.terrain.exits[q.side];
            this.app.goTo(e[0], e[1]);
          } else this.app.look(u ? u.s : null);
        };
      if (u && this.warnedFor !== u.s.id) {
        this.warnedFor = u.s.id;
        this.app.sound.play('bad');
        this.app.notice(true);
      }
    }
    $('#bell').classList.toggle('urge', !g.bell && g.danger() && (BELL.includes(now.storm?.type) || landed(g)));
  }
  bell() {
    const b = $('#bell'),
      on = this.g.bell;
    b.setAttribute('aria-pressed', on);
    b.innerHTML = icon('bell') + (on ? 'All clear' : 'Shelter');
  }

  /** Covers every field at once, or says how many there is cloth for. */
  matButton() {
    const g = this.g,
      n = g.bare.length,
      can = Math.min(n, Math.floor(g.res.cloth / 4));
    return `<button class="btn" data-act="matall" ${can ? '' : 'disabled'}>${can && can < n ? `Cover ${can} of ${n} bare fields` : n > 1 ? `Cover all ${n} bare fields` : 'Cover the bare field'}${cost({ cloth: 4 * (can || n) }, g.res)}</button>`;
  }
  /** The goal in hand, what it is for, and the way out of the tutorial. */
  goalCard() {
    const g = this.g,
      q = g.guide !== false && g.goalAt(g.goal);
    this.card(
      q
        ? `<h2>${esc(q.text)}</h2><p>${esc(q.hint)}</p><div class="row"><button class="btn" data-act="guide" data-k="off">${g.learning ? 'Skip tutorial' : 'Hide goals'}</button><button class="btn go" data-act="hide">Carry on</button></div>`
        : `<h2>${this.place}${eraName(g.era)}</h2><p>${g.pop} people live here. Goals are off in this town.</p><div class="row"><button class="btn" data-act="guide" data-k="on">Show goals</button><button class="btn go" data-act="hide">Carry on</button></div>`,
    );
  }
  toast(text, tone = 'info', at) {
    const b = document.createElement('button');
    b.className = tone;
    b.textContent = text;
    b.onclick = () => {
      if (at?.sky) this.app.lookSky(at.sky);
      else if (at?.sheet) this.show(at.sheet);
      else if (at) this.app.goTo(at.x, at.z);
      b.remove();
    };
    const box = $('#toasts');
    box.prepend(b);
    while (box.children.length > 4) box.lastChild.remove();
    setTimeout(() => b.remove(), tone === 'bad' ? 8000 : 5500);
  }
  card(html) {
    this.askCard = false;
    this.raidCard = false;
    const c = $('#card');
    c.innerHTML = html;
    c.hidden = false;
    clearTimeout(this.cardT);
  }
  hideCard() {
    this.askCard = false;
    $('#card').hidden = true;
    clearTimeout(this.cardT);
  }

  report(r) {
    const facts = [
      r.great && r.type === 'heat'
        ? [`${Math.round(r.hi)}°`, 'at the hottest']
        : r.great && r.type !== 'deluge'
          ? [`${Math.round(r.lo)}°`, 'at the coldest']
          : [`${Math.round(r.wind)} km/h`, 'strongest gust'],
      r.hail > 0.4
        ? [`${r.hail.toFixed(1)} cm`, 'hail']
        : [`${this.stage(r.crest) >= 0 ? '+' : ''}${(this.stage(r.crest) * 2).toFixed(1)} m`, 'river at the bank'],
      [`+${r.lore}`, 'lore learned'],
    ];
    const lost = [];
    if (r.dead) lost.push(`${r.dead} dead`);
    if (r.lost.length) lost.push(`lost: ${r.lost.join(', ').toLowerCase()}`);
    if (r.food > 1) lost.push(`${Math.round(r.food)} food spoiled`);
    if (r.crop > 0.3) lost.push('crops beaten down');
    if (r.trees > 3) lost.push(`${r.trees} trees down`);
    if (r.dmg > 0.5) lost.push('roofs need mending');
    this.card(
      `<h2>${r.verdict}</h2><p>The ${r.name.toLowerCase()} has passed. ${lost.length ? esc(lost.join('; ').replace(/^./, c => c.toUpperCase())) + '.' : 'Nothing was lost.'}${r.tale ? ` People have begun to call it <b>${esc(r.tale.name)}</b>.` : ''}</p><div class="facts">${facts.map(f => `<div><b>${f[0]}</b>${f[1]}</div>`).join('')}</div><div class="row"><button class="btn go" data-act="hide">Carry on</button></div>`,
    );
    this.cardT = setTimeout(() => this.hideCard(), 14000);
  }
  /** More people want to live here than there are homes for. */
  newcomers(M) {
    const g = this.g,
      n = M.who.length,
      room = Math.max(0, g.housing - g.pop);
    this.card(
      `<h2>${n} people from ${esc(M.name)}</h2><p>${esc(M.why)}. They ask to live here, and ${room ? `there are homes for ${room} of them` : 'no home stands empty'}. They will wait most of a day, and move in if you build enough homes.</p><button class="btn go" data-act="movers" data-k="all">Take everyone in</button><div class="row">${room ? `<button class="btn" data-act="movers" data-k="room">Only ${room}</button>` : ''}<button class="btn" data-act="movers" data-k="none">Say no</button><button class="btn" data-act="hide">Let them wait</button></div>`,
    );
    this.askCard = true;
  }
  /** What draws people here from elsewhere, what keeps them away, and who came last. */
  movingRows() {
    const g = this.g,
      f = fame(g),
      L = g.movings || [],
      list = a => a.join(', ').replace(/, ([^,]*)$/, ' and $1');
    if (g.era < FROM)
      return `<div class="panel"><h3>Moving here</h3><p>Wanderers find you now and then. Once this is a village of ${eraPop(FROM)}, families will move here from other places. You need not wait: send someone to ask.</p><button class="btn go" data-act="invite">Invite people</button></div>`;
    return `<div class="panel"><h3>Moving here</h3>${meter(f.v, '#a5d66a')}<p>${f.good.length ? `People are drawn by ${list(f.good)}. ` : ''}${f.bad.length ? `They are put off by ${list(f.bad)}. ` : ''}${g.laws?.includes('closed') ? '<b>Your gates are closed.</b>' : ''}</p>${g.movers?.phase === 'wait' ? `<button class="btn go" data-act="asked">${g.movers.who.length} people wait for an answer</button>` : ''}${L.map(q => `<div class="line"><span>${esc(q.name)}<small> ${esc(q.why.replace(/^./, c => c.toLowerCase()))}</small></span><b>${q.n}</b></div>`).join('')}<button class="btn go" data-act="invite">Invite people</button></div>`;
  }
  request(q) {
    const f = FOLK.find(v => v.id === q.id);
    this.card(
      `<h2>${f.name} asks for help</h2><p>"${q.why} Could you spare ${q.n} ${q.res}?" Your carriers would take it over. They will remember it, and share their lore.</p><div class="row"><button class="btn" data-act="deny">Not now</button><button class="btn go" data-act="aid">Send ${q.n} ${q.res}</button></div>`,
    );
  }
  raidSeen(R) {
    const g = this.g,
      P = Math.round(force(g)),
      can = g.res[R.ask.res] >= R.ask.n;
    this.card(
      `<h2>Raiders on the ${R.side} road</h2><p>About <b>${R.n}</b> of ${esc(R.name)} will be here ${hours(Math.max(0.05, R.at - g.t))}. ${P ? `Your guard is worth <b>${P}</b> of them.` : 'You have no guard.'} They will leave for ${R.ask.n} ${R.ask.res}, but a band that is paid comes back larger.</p><div class="row"><button class="btn" data-act="payoff" ${can ? '' : 'disabled'}>Pay ${R.ask.n} ${R.ask.res}</button><button class="btn go" data-act="hide">Stand firm</button></div>`,
    );
    clearTimeout(this.cardT);
    this.raidCard = true;
  }
  raidOver(R) {
    const got = R.lost.map(([k, n]) => `${Math.floor(n)} ${k}`).join(', '),
      bits = [];
    if (R.slain) bits.push(`${R.slain} fell`);
    if (R.drowned) bits.push(`the river took ${R.drowned}`);
    if (R.burned) bits.push(`${R.burned} homes were torched`);
    this.card(
      `<h2>${R.won ? 'They leave with nothing' : 'The raid is over'}</h2><p>${esc(R.name).replace(/^./, c => c.toUpperCase())} came with ${R.n}. ${got ? `They got away with ${got}. ` : ''}${bits.length ? bits.join(', ').replace(/^./, c => c.toUpperCase()) + '.' : ''}</p><div class="row"><button class="btn" data-act="guard">See the guard</button><button class="btn go" data-act="hide">Carry on</button></div>`,
    );
    this.cardT = setTimeout(() => this.hideCard(), 14000);
  }
  /** Settlers have reached their valley. */
  settled({ T, n }) {
    this.app.sound.play('era');
    this.card(
      `<h2>${esc(T.name)} is founded</h2><p>${n} settlers have lit their first fire in the ${SITES[siteOf(T.seed)].name.toLowerCase()}. They will manage for a while on their own, but only you can plan what to build.</p><div class="row"><button class="btn" data-act="hide">Later</button><button class="btn go" data-act="visit" data-k="${T.id}">Go there</button></div>`,
    );
    clearTimeout(this.cardT);
  }
  /** What brought the tribe down, so the next one can do better. */
  epitaph() {
    const D = Object.entries(this.g.stats.deaths || {}).sort((a, b) => b[1] - a[1]),
      W = {
        hunger: ['hunger', 'More fields and fishers, and a granary filled by autumn, would have fed them.'],
        cold: ['the cold', 'Keep more firewood in store before winter.'],
        flood: ['the flood', 'Build higher, or raise a levee.'],
        heat: ['the heat', 'Shade, wells and a cistern help in great heat.'],
        sick: ['fever', 'A healer and clean water would have helped.'],
        raid: ['raiders', 'Walls and a guard hall slow them.'],
      };
    if (!D.length) return 'The last of them lost hope and left.';
    const [k, n] = D[0],
      w = W[k] || ['storms', 'Ring the bell early, and dig a storm cellar.'];
    return `Most were lost to <b>${w[0]}</b> (${n}). ${w[1]}`;
  }
  over() {
    const g = this.g,
      R = this.app.realm;
    if (R.towns.length > 1) {
      const name = esc(R.home.name);
      R.fall();
      const T = R.towns.reduce((a, b) => (R.view(a).pop >= R.view(b).pop ? a : b));
      this.card(
        `<h2>${name} has fallen</h2><p>Its fires are out. But the tribe lives on in ${R.towns.length > 1 ? `${R.towns.length} other valleys` : esc(T.name)}.</p><div class="row"><button class="btn go" data-act="visit" data-k="${T.id}">Go to ${esc(T.name)}</button></div>`,
      );
      clearTimeout(this.cardT);
      return;
    }
    this.card(
      `<h2>The fires are out</h2><p>The tribe lasted ${Math.floor(g.t - 1)} days and came through ${g.stats.storms} storms. ${this.epitaph()}</p><div class="row"><button class="btn go" data-act="new">Start again</button></div>`,
    );
    clearTimeout(this.cardT);
  }

  // ---------------------------------------------------------------- sheets
  show(k, data) {
    if (this.app.mode) this.app.endMode();
    this.open = k;
    this.data = data;
    $('#sheet').hidden = false;
    $('#sbody').scrollTop = 0;
    $('#sheet').style.animation = '';
    this.render();
  }
  close() {
    this.open = null;
    $('#sheet').hidden = true;
    this.app.select && this.app.select(null);
  }
  render(soft) {
    if (soft && this.mapDrag) return; // nor a map
    if (soft && document.activeElement?.closest?.('#sbody input')) return; // never snatch a field from under someone's fingers
    const v =
      this[
        {
          build: 'vBuild',
          people: 'vTribe',
          trade: 'vTrade',
          lore: 'vLore',
          sky: 'vSky',
          book: 'vBook',
          towns: 'vTowns',
          town: 'vTown',
          found: 'vFound',
          guard: 'vGuard',
          laws: 'vLaws',
          building: 'vBuilding',
          person: 'vPerson',
          folk: 'vFolk',
          births: 'vBirths',
          invite: 'vInvite',
          tales: 'vTales',
          paper: 'vPaper',
          album: 'vAlbum',
        }[this.open]
      ];
    if (!v) return;
    const [t, h] = v.call(this);
    $('#shead h2').textContent = t;
    if (h !== this._body || !soft) {
      this._body = h;
      $('#sbody').innerHTML = h;
    }
    if (this.open === 'sky') this.drawChart();
    if (this.open === 'book') this.drawDays();
    if (this.open === 'towns' || this.open === 'found') this.drawMaps();
  }

  vBuild() {
    const g = this.g;
    const tab = this.tab || (this.tab = g.goal < 1 ? 'Food' : 'Homes');
    return [
      'Build',
      `<div class="tabs" role="group" aria-label="Kind of building">${Object.keys(GROUPS)
        .map(k => `<button data-act="tab" data-k="${k}" aria-pressed="${k === tab}">${k}</button>`)
        .join('')}</div><div class="items">${GROUPS[tab]
        .filter(k => !BUILD[k].coast || seaside(g))
        .map(k => {
          const d = BUILD[k],
            lock = (d.era || 0) > g.era,
            l = lock ? '' : unlearned(g.known, k),
            price = g.costOf(k),
            can = g.afford(price) && !lock && !l;
          return `<button class="item ${can ? '' : 'off'}" data-act="${l ? 'tolore' : 'place'}" data-k="${k}" ${lock ? 'disabled' : ''}><img src="${this.app.shots[k] || ''}" alt=""><b>${d.name}</b>${cost(price, g.res)}<p>${lock ? `Needs a ${eraName(d.era).toLowerCase()}${unlearned(g.known, k) ? `, and ${LORE[d.lore].name.toLowerCase()} from Lore` : ''}.` : l ? `Learn ${LORE[l].name.toLowerCase()} in Lore first. ${d.desc}` : d.desc}</p></button>`;
        })
        .join('')}</div>`,
    ];
  }

  vTribe() {
    const g = this.g,
      needs = g.needs(),
      ropes = g.unroped(),
      free = g.freeFolk().length,
      away = g.people.filter(p => p.trip).length,
      kinds = {};
    for (const b of g.buildings)
      if (b.prog >= 1 && BUILD[b.kind].slots) {
        const k = (kinds[b.kind] ||= { at: 0, want: 0, max: 0 });
        if (b.top) k.top = true;
        k.at += g.assigned(b);
        k.want += b.want;
        k.max += crewOf(b);
      }
    this.needList = needs;
    const hurt = g.people.filter(p => p.hp < 0.7);
    return [
      `${eraName(g.era)} of ${g.pop}`,
      `
      ${
        needs.length
          ? `<div class="panel"><h3>What needs you</h3>${needs
              .slice(0, 7)
              .map(
                (n, i) =>
                  `<button class="need ${n.bad ? 'bad' : ''}" data-act="need" data-i="${i}">${esc(n.text)}${icon('arrow')}</button>`,
              )
              .join('')}</div>`
          : ''
      }
      <div class="panel"><div class="line"><span>Spirit</span><b>${Math.round(g.spirit * 100)}</b></div>${meter(g.spirit, '#f0c457')}<div class="line"><span>Food lasts</span><b>${g.foodDays > 99 ? 'over 99' : Math.floor(g.foodDays)} days</b></div><p>Homes for <b>${g.housing}</b>, storage for <b>${g.capacity}</b> of each good. ${g.pop < g.housing ? 'Wanderers will come if food and spirit hold.' : 'Build homes and more will come.'}</p></div>
      <div class="panel"><h3>Laws</h3><p>${g.era < NEED ? `A camp needs no laws. They come once you are a ${eraName(NEED).toLowerCase()} of ${eraPop(NEED)}.` : g.laws?.length ? `<b>${g.laws.map(k => LAWS[k].name).join(', ')}</b>.${restDay(g) ? ' Today is a free day.' : ''}` : 'None yet. People vote, and you decide.'}</p>${g.era < NEED ? '' : '<button class="btn" data-act="laws">Open the law book</button>'}</div>
      ${this.census()}
      ${this.movingRows()}
      <div class="panel"><h3>Work</h3><div class="line"><span>Free hands</span><b>${free}</b></div>${away ? `<div class="line"><span>On the road</span><b>${away}</b></div>` : ''}${Object.entries(
        kinds,
      )
        .map(
          ([k, v]) =>
            `<div class="line"><span>${BUILD[k].name}${v.at < v.want ? ` <small>(${v.at} there)</small>` : ''}</span><div class="step"><button class="pin" data-act="topkind" data-k="${k}" aria-pressed="${!!v.top}" aria-label="Fill ${BUILD[k].name} first">1st</button><button data-act="crew" data-k="${k}" data-n="-1" aria-label="Fewer at ${BUILD[k].name}">−</button><b>${v.want}/${v.max}</b><button data-act="crew" data-k="${k}" data-n="1" aria-label="More at ${BUILD[k].name}">+</button></div></div>`,
        )
        .join(
          '',
        )}<p>People move by themselves to what the village needs most: food and firewood when they run short, and out of the fields in the cold. Press <b>1st</b> to fill a job before all others.</p><p>Free hands build, dig, mend and forage. ${g.laid ? `Your roads run <b>${g.laid}</b> paces${g.mud > 0.4 ? ', and the unpaved ones are mud' : ''}.` : 'Lay paths under Ground and everyone gets to work sooner.'}</p></div>
      ${
        g.bare.length || g.matted.length
          ? `<div class="panel"><h3>Hail mats</h3><p>${g.matted.length} of ${g.matted.length + g.bare.length} fields are covered.</p>${g.bare.length ? this.matButton() : ''}${g.matted.length ? `<button class="btn" data-act="unmatall">Take off ${g.matted.length}, ${g.matted.length * 4} cloth back</button>` : ''}</div>`
          : ''
      }
      ${ropes.length ? `<div class="panel"><h3>Before the wind</h3><button class="btn" data-act="ropeall" ${g.res.wood >= 8 && g.res.stone >= 2 ? '' : 'disabled'}>Rope ${ropes.length} roofs${cost({ wood: 8 * ropes.length, stone: 2 * ropes.length }, g.res)}</button></div>` : ''}
      <div class="panel"><h3>Guard</h3><p>${soldiers(g).length ? `<b>${soldiers(g).length}</b> guards, worth <b>${Math.round(force(g))}</b> raiders.` : 'Nobody stands guard. Raiders come for full stores.'}</p><button class="btn" data-act="guard">Guard and raiders</button></div>
      ${
        hurt.length
          ? `<div class="panel"><h3>Hurt</h3>${hurt
              .slice(0, 12)
              .map(
                p => `<div class="line"><span>${esc(p.name)}</span><div style="width:45%">${meter(p.hp, '#ff5b3d')}</div></div>`,
              )
              .join('')}</div>`
          : ''
      }
      <div class="panel"><button class="switch" data-act="autobell" aria-pressed="${g.autoBell}">Let the watcher ring the storm bell</button><button class="switch" data-act="siesta" aria-pressed="${g.siesta !== false}">Rest at midday in great heat</button><button class="switch" data-act="sound" aria-pressed="${this.app.sound.on}">Sound</button><button class="switch" data-act="autoslow" aria-pressed="${this.app.prefs.slow}">Drop to normal speed in danger</button></div>
      <div class="panel"><h3>Stories and festivals</h3><p>${this.festLine()}</p><button class="btn" data-act="tales">What the village remembers</button></div>
      <div class="panel"><h3>Lately</h3><div class="logs">${
        g.log
          .slice(0, 12)
          .map(l => `<div><span>Day ${Math.floor(l.t)}</span>${esc(l.text)}</div>`)
          .join('') || '<p>Nothing yet.</p>'
      }</div></div>
      <div class="row"><button class="btn" data-act="title">Save and leave</button></div>`,
    ];
  }

  vLaws() {
    const g = this.g,
      on = g.laws || [],
      most = lawRoom(g),
      met = g.council === Math.floor(g.t),
      keys = [...on, ...Object.keys(LAWS).filter(k => !on.includes(k))];
    return [
      'Laws',
      `<div class="panel"><p>${met ? '<b>The council has met today.</b> It sits again tomorrow.' : '<b>The council is ready.</b> It can pass or lift one law a day.'} Passing a law most people are against costs spirit. ${on.length > most ? `<b>With more than ${most} laws, people feel hemmed in.</b>` : `People put up with ${most} laws${most < 7 ? ', and 7 once there is a village hall' : ''}.`}</p></div>${keys
        .map(k => {
          const L = LAWS[k],
            yes = has(g, k),
            v = vote(g, k),
            stop = barred(g, k),
            n = v.yes + v.no || 1,
            m = Math.round(L.mood * 100);
          return `<div class="panel law${yes ? ' on' : ''}"><div class="line"><h3>${L.name}</h3>${yes ? '<b>In force</b>' : ''}</div><p>${L.good}</p><p>${L.bad}${m ? ` Spirit <b>${m > 0 ? '+' : '−'}${Math.abs(m)}</b>.` : ''}</p><div class="line"><span>${v.yes} for</span><span>${v.no} against</span></div>${meter(v.yes / n, v.yes >= v.no ? undefined : '#ff5b3d')}<button class="btn${!yes && v.yes >= v.no && !stop ? ' go' : ''}" data-act="decree" data-k="${k}" ${stop ? 'disabled' : ''}>${stop === 'lore' ? `Learn ${LORE[L.needs].name.toLowerCase()} first` : stop === 'met' ? (yes ? 'Lift it tomorrow' : 'Tomorrow') : yes ? 'Lift this law' : L.not && has(g, L.not) ? `Pass it, and lift ${LAWS[L.not].name.toLowerCase()}` : v.yes >= v.no ? 'Pass this law' : 'Pass it anyway'}</button></div>`;
        })
        .join('')}
      <div class="row"><button class="btn" data-act="people">Back to the tribe</button></div>`,
    ];
  }

  vGuard() {
    const g = this.g,
      S = soldiers(g),
      fit = marchers(g),
      P = force(g),
      now = g.weather.now,
      a = aim(now, g.isNight),
      F = g.foe,
      busy = g.caravans.find(c => c.war),
      drill = S.length ? S.reduce((s, p) => s + (p.drill || 0), 0) / S.length : 0;
    const air =
      now.fog > 0.3
        ? 'Fog hides them until they are close, and blinds the archers.'
        : now.rain > 0.2
          ? 'Rain slackens the bows and bogs the roads.'
          : now.wind > 45
            ? 'The wind throws arrows wide.'
            : now.snow > 0.2
              ? 'Snow slows them on the road.'
              : g.weather.discharge > 20
                ? 'The river runs too high to wade. Only the bridge crosses it.'
                : g.weather.dryness > 0.6
                  ? 'Everything is dry. Torches would take.'
                  : 'Good light and dry strings.';
    const odd = (id, n) => {
      const k = [...fit].sort((p, q) => (q.drill || 0) - (p.drill || 0)).slice(0, n),
        arms = Math.min(g.arms, k.length),
        p = k.reduce((s, q, i) => s + (1 + 0.8 * (q.drill || 0)) * (i < arms ? 1.5 : 1) * (0.5 + 0.5 * q.hp), 0);
      return odds(chance(p, defence(g, id)));
    };
    const go = (id, text) => {
      const w = whither(g, id),
        n = fit.length,
        off = n < 3 || busy || g.raid;
      return `<div class="panel"><div class="line"><h3>${esc(w.name).replace(/^./, c => c.toUpperCase())}</h3><b>${n >= 3 ? `${odd(id, n)} in 10` : ''}</b></div><p>${text} ${days(w.days)} each way by the ${w.side} road.</p><button class="btn ${id === 'camp' ? 'go' : ''}" data-act="march" data-k="${id}" ${off ? 'disabled' : ''}>${busy ? 'The guard is away' : g.raid ? 'Raiders are coming' : n < 3 ? 'Needs 3 fit guards' : this.sure === 'm' + id ? `Tap again: ${n} guards march` : `March with ${n} guards`}</button></div>`;
    };
    return [
      'Guard',
      `<div class="panel"><div class="line"><span>Guards</span><b>${S.length}</b></div><div class="line"><span>Drill</span><b>${Math.round(drill * 100)}%</b></div>${meter(drill, '#f0c457')}<div class="line"><span>Sets of arms</span><b>${Math.floor(g.arms || 0)}</b></div><div class="line"><span>Worth in raiders</span><b>${Math.round(P)}</b></div><p>${S.length ? 'Guards drill at the hall day by day, and fight better for it.' : 'Build a guard hall to raise a guard. Towers, walls and a high river help too.'}</p></div>
      <div class="panel"><h3>Fighting weather</h3><div class="line"><span>Bows shoot true</span><b>${Math.round(a * 100)}%</b></div>${meter(a)}<p>${air} Raiders do not set out in storms, and hail or a gale breaks their nerve.</p></div>
      ${busy ? `<div class="panel line"><span>March on ${esc(whither(g, busy.to).name)}</span><b>${busy.phase === 'away' ? `Back ${hours(Math.max(0.05, busy.back - g.t))}` : busy.phase === 'home' ? 'Nearly home' : 'Setting out'}</b></div>` : ''}
      ${F?.seen ? go('camp', `About <b>${Math.round(F.n)}</b> of them. Break the camp and the raids stop for a good while.`) : '<div class="panel"><h3>Raiders</h3><p>None have been seen yet. Bands gather when they hear of full stores, and hunger in drought or deep winter brings them sooner.</p></div>'}
      ${
        S.length
          ? `<div class="panel"><h3>Neighbours</h3><p>You could march on a neighbour for plunder. They would never forgive it, their friends would trust you less, and they would come back in force. Friends, left in peace, send spears when you are raided.</p></div>${g.folk
              .filter(f => f.met)
              .map(f =>
                go(
                  f.id,
                  `Defended by about <b>${Math.round(defence(g, f.id))}</b>.${f.rel >= 0.55 ? ' They are your friends.' : ''}`,
                ),
              )
              .join('')}`
          : ''
      }
      <div class="row"><button class="btn" data-act="people">Back to the tribe</button></div>`,
    ];
  }

  vTrade() {
    const g = this.g,
      m = g.count('market');
    const word = r => (r > 0.75 ? 'Close friends' : r > 0.5 ? 'Friends' : r > 0.25 ? 'Friendly enough' : 'Wary');
    const mood = MOOD,
      full = plentyWord,
      tripDays = n => (n === 1 ? 'A day' : `${n} days`);
    return [
      'Trade',
      `${m ? '' : '<div class="panel"><p><b>You need a market to send caravans.</b> Meanwhile, here is what your neighbours would swap.</p></div>'}${m ? (b => `<div class="panel"><div class="line"><h3>Your market</h3><b>${b?.shut ? 'Shut' : 'Open'}</b></div><p>${b?.shut || `Deals struck today: <b>${g.fairs?.done || 0}</b>.`}</p><div class="row"><button class="btn" data-act="mymarket">Go to the market</button></div></div>`)(g.buildings.find(q => q.kind === 'market' && q.prog >= 1)) : ''}
      ${g.caravans.length ? `<div class="panel"><h3>On the road</h3>${g.caravans.map(c => `<div class="line"><span>${c.war ? 'War party, ' : c.call ? 'Envoy, ' : ''}${esc((c.far || whither(g, c.to)).name)}</span><b>${c.phase === 'out' ? 'Setting out' : c.phase === 'home' ? 'Nearly home' : `Back ${hours(Math.max(0.05, c.back - g.t))}`}</b></div>`).join('')}</div>` : ''}
      ${g.folk
        .filter(f => !f.gone)
        .map(f => {
          const d = FOLK.find(q => q.id === f.id);
          return `<div class="panel"><div class="line"><h3>${d.name}</h3><b>${word(f.rel)}</b></div>${meter(f.rel, d.hue)}<p>${d.note} ${mood[f.mood]}</p><p>${f.live ? `About <b>${f.pop}</b> people. ${full(f.plenty)} ` : ''}${tripDays(whither(g, f.id).days)} each way.${this.app.realm?.knows(...SEATS[f.id]) ? '' : ' Your people have not been there yet.'}</p>${this.app.realm?.knows(...SEATS[f.id]) ? `<button class="btn" data-act="seefolk" data-k="${f.id}">Look at ${d.name}</button>` : ''}${f.offers.map((o, i) => `<div class="offer"><div class="swap"><span class="${g.res[o.give] < o.a ? 'no' : ''}">${icon(o.give)}${o.a}</span>${icon('arrow')}<span>${icon(o.get)}${o.b}</span></div><button class="btn go" data-act="send" data-f="${f.id}" data-i="${i}" ${o.used || !m || g.res[o.give] < o.a ? 'disabled' : ''}>${o.used ? 'Sent' : 'Send'}</button></div>`).join('')}</div>`;
        })
        .join('')}`,
    ];
  }

  vLore() {
    const g = this.g;
    return [
      `Lore: ${Math.floor(g.lore)}`,
      `<div class="panel"><p>Every storm you live through teaches something. Come through unhurt and you learn more. A watcher in the sky watch adds a little each day.</p></div><div class="items">${Object.entries(
        LORE,
      )
        .map(([k, l]) => {
          const wait = l.after && !g.known[l.after];
          return `<button class="item ${g.known[k] || (g.lore >= l.cost && !wait) ? '' : 'off'}" data-act="learn" data-k="${k}" ${g.known[k] || wait || g.lore < l.cost ? 'disabled' : ''}><b>${l.name}</b><span class="cost">${g.known[k] ? 'Known' : `<span>${icon('lore')}${l.cost}</span>`}</span><p>${wait ? `Learn ${LORE[l.after].name.toLowerCase()} first. ` : ''}${l.desc}</p></button>`;
        })
        .join(
          '',
        )}${(n => `<button class="item ${g.lore >= craftCost(n) ? '' : 'off'}" data-act="learn" data-k="craft" ${g.lore < craftCost(n) ? 'disabled' : ''}><b>Finer craft ${n + 1}</b><span class="cost"><span>${icon('lore')}${craftCost(n)}</span></span><p>All work and every harvest 8% better. There is always more to learn.</p></button>`)(g.known.craft || 0)}</div>`,
    ];
  }

  signs() {
    const g = this.g,
      n = g.weather.now,
      a = g.weather.sample(g.t + 0.35),
      fall = n.pressure - a.pressure;
    if (fall > 12) return 'Swallows skim the grass and the air tastes of iron. Something big is close.';
    if (fall > 5) return 'The smoke lies flat and the cattle bunch together. A change is coming.';
    if (n.pressure < 1002) return 'The air is heavy and the ears pop. The storm is on us.';
    if (n.sky.band > 0.4 && n.sky.at < 0) return 'A long roll of cloud lies across the sky, with a cold wind behind it.';
    if (n.sky.veil > 0.5) return 'Thin cloud is spreading very high up, and the sun wears a ring. Expect long rain within a day.';
    if (n.sky.fresh > 0.5) return 'The wind has gone round and the air is washed clean. Showers and sun by turns.';
    if (n.rime > 0.4) return 'White frost on every blade of grass. It will be gone by mid-morning.';
    if (fall < -5) return 'The smoke climbs straight again. It is clearing.';
    if (n.temp > 27) return 'The soil cracks and the leaves curl. The fields want water.';
    return 'High larks and lazy smoke. The weather holds.';
  }
  air() {
    const h = this.g.haze || 0;
    return h > 0.7 ? 'Choking, folk heal slowly' : h > 0.38 ? 'Smoky and still' : h > 0.18 ? 'A little smoke' : 'Clear';
  }
  feels() {
    const n = this.g.weather.now,
      f = Math.round(feelsLike(n.temp, n.damp, this.g.weather.gust)),
      w = airWord(n.temp, n.damp);
    return `${f}°${w ? `, ${w}` : ''}`;
  }
  ground() {
    const d = this.g.weather.dryness;
    return d > 0.8 ? 'Parched, dust can lift' : d > 0.5 ? 'Dry, fires spread' : d > 0.25 ? 'Fair' : 'Damp';
  }
  vSky() {
    const g = this.g,
      n = g.weather.now,
      W = g.weather,
      c = this.condition(n),
      st = this.stage(W.discharge),
      w = W.warnings(g.t, g.skill);
    const crest = this.fc.reduce((m, s) => (s.discharge > m.discharge ? s : m), this.fc[0]),
      cs = this.stage(crest.discharge);
    const tip = {
      hail: 'Cover fields with mats and ring the bell.',
      thunder: 'Ring the bell when it breaks.',
      gale: 'Rope down the roofs. Tents will not stand.',
      blizzard: 'Stock wood and keep folk in.',
      deluge: 'Look to your levees and move food uphill.',
      frost: 'Young crops may die back.',
      heat: 'Fields dry, work slows, and the old and small suffer. Wells, shade trees and a midday rest help. Heat like this often breaks in a violent squall.',
      snow: 'Roads slow down.',
      rain: 'Good for the fields.',
      fog: 'Harmless.',
      squall: 'A wall of wind, over fast. Get folk inside.',
      twister: 'Nothing stands in its path. Shelter everyone.',
      icestorm: 'Ice will load roofs until they fail. Rope them and mend early.',
      dust: 'It strips the soil and chokes the fields. Mats and wells help.',
      dry: 'Fire weather. Keep free hands ready to douse.',
      icejam: 'The river drops, then comes down in one surge. Leave the low ground.',
      cold: 'A gust, a shower and a sharp drop. Watch for frost on young crops.',
      warm: 'Long soft rain, then milder air.',
    };
    const canRun = g.known.river && g.count('sky'),
      over = W.over(g.terrain.home.x, g.terrain.home.z);
    return [
      c[1],
      `
      ${over ? `<div class="panel"><h3>The storm in sight</h3><p>${over.text}</p><button class="btn" data-act="lookstorm">Look at it</button></div>` : ''}
      <div class="panel"><p>${this.signs()}${W.arid ? ' Desert lies to the west, and dust comes off it when the ground dries.' : ''}</p><div class="line"><span>River</span><b>${st >= 0 ? `${(st * 2).toFixed(1)} m over the bank` : `${(-st * 2).toFixed(1)} m below the bank`}</b></div><div class="line"><span>Feels like</span><b>${this.feels()}</b></div><div class="line"><span>Ground</span><b>${this.ground()}</b></div><div class="line"><span>Air</span><b>${this.air()}</b></div><div class="line"><span>Likely crest in three days</span><b>${cs >= 0 ? `${(cs * 2).toFixed(1)} m over` : `${(-cs * 2).toFixed(1)} m below`}</b></div></div>
      ${this.tideRows()}
      <div class="panel"><h3>Next three days</h3><canvas id="chart"></canvas><div class="key"><span><i style="background:#8fd3e8"></i>rain</span><span><i style="background:#f3efe2"></i>wind</span><span><i style="background:#ff5b3d"></i>river level, shaded where unsure</span><span><i style="background:#a08050"></i>river bank</span></div></div>
      <div class="panel"><h3>What the watchers see</h3>${
        w.length
          ? w
              .map(u => {
                const s = severity(u.as, u.p),
                  clear = u.on || g.skill > 0 || u.eta < 0.2,
                  b = [],
                  sp = u.err * 0.9;
                if (s.wind > 50)
                  b.push(`${Math.round((s.wind * (1 - sp)) / 5) * 5} to ${Math.round((s.wind * (1.1 + sp)) / 5) * 5} km/h`);
                if (s.hail > 0.7) b.push(`hail to ${Math.max(1, s.hail * (1 + sp)).toFixed(0)} cm`);
                return `<div class="warn">${icon(clear ? u.as : 'cloud')}<div><em>${clear ? skyName(u.as, u.great) + (!u.on && u.chance < 0.62 ? `, or ${SYS[u.alt].name.toLowerCase()}` : '') : 'Something unsettled'}</em><p>${clear ? (u.on ? '' : `About ${odds(u.chance)} in 10. `) + (b.length ? b.join(', ') + '. ' : '') + (u.great ? GREAT[u.as].tip : tip[u.as]) + (u.s.front > 0.2 && u.as === u.s.type ? ' It drives a wall of dust ahead of it.' : '') + (u.s.fr && u.as === u.s.type ? ` ${tellFront(u.s)}` : '') : 'Too far off to read. A sky watch would tell you more.'}</p></div><b>${u.on ? 'Now' : when(u)}</b></div>`;
              })
              .join('')
          : `<p>Nothing within sight${g.skill === 0 ? ', though without a sky watch you barely see half a day ahead' : ''}.</p>`
      }<p>Watchers are often wrong. Far-off storms can change their kind, come early or late, or never come. Squalls and twisters give almost no warning.</p></div>
      <div class="panel"><h3>Weather book</h3>${this.bookLines()}<button class="btn" data-act="book">Open the weather book</button></div>
      <div class="panel"><h3>Flood reading</h3><p>${canRun ? 'Runs the coming river over your land as it stands now, banks and ditches included, and plays it on the map.' : 'With a sky watch and the lore of river reading, you can watch a coming flood before it comes. Until then, blue shading while you build shows where floods have reached before.'}</p><button class="btn go" data-act="flood" ${canRun && !this.app.floodBusy ? '' : 'disabled'}>${this.app.floodBusy ? 'Reading the river' : 'Show the coming flood'}</button></div>`,
    ];
  }
  drawChart() {
    const c = $('#chart');
    if (!c) return;
    const q = this.canvas(c);
    if (!q) return;
    const [x, w, h] = q,
      f = this.fc,
      n = f.length,
      top = h * 0.56;
    this.paintSky(x, w, h, 0, top, false);
    x.fillStyle = '#0e2422';
    x.fillRect(0, top + 3, w, h);
    const Y = s => top + 3 + (h - top - 20) * (0.42 - s * 0.42),
      X = i => (i / (n - 1)) * w;
    x.strokeStyle = '#a08050';
    x.lineWidth = 3;
    x.beginPath();
    x.moveTo(0, Y(0));
    x.lineTo(w, Y(0));
    x.stroke();
    const err = [0.8, 0.5, 0.35, 0.22, 0.13][this.g.skill],
      off = i => Math.min(1.6, i / 12) * err;
    x.beginPath();
    f.forEach((s, i) => x.lineTo(X(i), Y(this.stage(s.discharge * (1 + off(i)) + 9 * off(i)))));
    for (let i = n - 1; i >= 0; i--) x.lineTo(X(i), Y(this.stage(Math.max(4, f[i].discharge * (1 - off(i) * 0.6)))));
    x.fillStyle = 'rgba(255,91,61,.28)';
    x.fill();
    x.beginPath();
    f.forEach((s, i) => x.lineTo(X(i), Y(this.stage(s.discharge))));
    x.strokeStyle = '#ff5b3d';
    x.lineWidth = 3;
    x.stroke();
    x.fillStyle = '#b9cbc3';
    x.font = '13px "Atkinson Hyperlegible", sans-serif';
    const g = this.g;
    x.textAlign = 'left';
    x.fillText('Now', 4, h - 4);
    x.textAlign = 'center';
    for (let d = Math.ceil(g.t); d < g.t + 3; d++) {
      const p = ((d + 0.5 - g.t) / 3) * w;
      if (p > 50 && p < w - 24) x.fillText(`Day ${d}`, p, h - 4);
    }
  }

  /** The season so far against the book, and its guess at the next. */
  bookLines() {
    const g = this.g,
      b = g.book,
      v = versus(b, g.t),
      o = outlook(b, g.weather, g.t),
      deg = Math.abs(v?.d ?? 0).toFixed(1),
      out = [];
    if (v) out.push(`This ${v.season} is running <b>${deg}° ${v.d >= 0 ? 'warmer' : 'cooler'}</b> than the others in the book.`);
    if (o) {
      const e = o.est,
        hot = o.season === 'summer',
        far = Math.abs(e) > 2.2 ? 'much ' : '';
      out.push(
        `The next ${o.season} looks <b>${Math.abs(e) < 0.8 ? 'much like most' : `${far}${hot ? (e > 0 ? 'hotter' : 'cooler') : e > 0 ? 'milder' : 'colder'} than most`}</b>. ${Math.abs(e) < 0.8 ? '' : hot ? (e > 0 ? 'Expect long heat, dust and hard squalls. ' : 'Expect more rain and less heat. ') : e > 0 ? 'Less snow, and a smaller thaw. ' : 'Stock wood early. '}${o.n < 4 ? 'With so few years written down, this is a rough guess.' : o.n < 9 ? 'The book is right more often than not.' : 'The book is seldom far wrong.'}`,
      );
    } else
      out.push(
        `Each day is written down. After ${2 - whole(b).length === 1 ? 'one more full year' : 'two full years'}, the book can guess at the season to come.`,
      );
    return out.map(q => `<p>${q}</p>`).join('');
  }
  sights() {
    const s = this.g.book.sights || {},
      n = (k, a, b) => (s[k] ? `${s[k]} ${s[k] > 1 ? b : a}` : ''),
      t = [
        n('bow', 'rainbow', 'rainbows'),
        n('lights', 'night of northern lights', 'nights of northern lights'),
        n('shelf', 'shelf cloud', 'shelf clouds'),
        n('super', 'turning storm', 'turning storms'),
      ]
        .filter(Boolean)
        .join(' and ');
    return t ? `<p>Also seen: ${t}.</p>` : '';
  }
  riverAt(q) {
    const s = this.stage(q);
    return s >= 0 ? `${(s * 2).toFixed(1)} m over` : `${(-s * 2).toFixed(1)} m below`;
  }
  festLine() {
    const g = this.g,
      F = fest(g),
      n = nextFest(g);
    if (F) return `<b>${esc(F.name)} is tonight.</b>`;
    if (g.nofest) return 'Festivals are not being kept.';
    if (!n) return 'A camp of 12 keeps its first festival.';
    return `Next: <b>${esc(n.name)}</b>, ${n.in < 1 ? 'today' : n.in < 2 ? 'tomorrow' : `in ${Math.round(n.in)} days`}.`;
  }
  /** The village's own book: the storms it tells of, its festivals, and the people with names. */
  vTales() {
    const g = this.g,
      S = [...(g.tales?.storms || [])].sort((a, b) => b.t - a.t),
      top = [...S].sort((a, b) => b.w - a.w)[0],
      N = g.people.filter(p => p.nick),
      C = calendar(g),
      d0 = Math.floor((g.t + g.weather.flip) % YEAR);
    return [
      'What we remember',
      `
      <div class="panel"><h3>Festivals</h3><p>${this.festLine()}</p>${C.map(q => `<div class="line"><span>${esc(q.name)}</span><b>${SEASONS[Math.floor(q.d / 6) % 4]}, ${(q.d - d0 + YEAR) % YEAR === 0 ? 'today' : `in ${(q.d - d0 + YEAR) % YEAR} days`}</b></div>`).join('')}<p>A festival takes food for an evening and lifts every heart. A storm puts it off. Your worst storms get days of their own.</p><button class="switch" data-act="nofest" aria-pressed="${!g.nofest}">Keep festivals</button></div>
      <div class="panel"><h3>Storms we tell of</h3>${S.map(e => `<div class="tale"><b>${esc(e.name)}${e === top && S.length > 1 ? ', the worst of all' : ''}</b><small>${dateOf(e.t, g.weather.flip).replace(/^./, c => c.toUpperCase())}</small>${(q => (q ? `<img src="${q.src}" alt="${esc(q.cap)}">` : ''))((this.app.realm?.album || []).find(q => q.s === e.t))}<p>${esc(telling(g, e))}${g.buildings.some(b => b.tale === e.id && b.prog >= 1) ? ' A stone stands for it.' : ''}</p></div>`).join('') || '<p>None yet. Only storms that cost you something are remembered.</p>'}${unmarked(g) ? '<button class="btn" data-act="tostone">Raise a memorial stone</button>' : ''}</div>
      ${N.length ? `<div class="panel"><h3>People with a name</h3><div class="kin">${N.map(p => `<button class="chip" data-act="person" data-i="${p.id}">${esc(called(p))}</button>`).join('')}</div></div>` : ''}
      <div class="row"><button class="btn" data-act="people">Back to the tribe</button></div>`,
    ];
  }
  /** Where a station or telegraph office can lay its lines, and how those that stand are doing. */
  lineRows(b) {
    const g = this.g,
      R = this.app.realm,
      kind = b.kind === 'station' ? 'rail' : 'wire',
      word = KINDS[kind].name,
      out = [];
    for (const e of ends(g, R, kind)) {
      const l = lineTo(g, kind, e.to),
        c = lineCost(kind, e.far);
      out.push(
        `<div class="line"><span>${esc(e.name)}</span><b>${l ? esc(words(l)) : `${e.days.toFixed(1)} days on foot`}</b></div>`,
      );
      if (l && l.prog < 1) out.push(meter(l.prog, '#f0c457'));
      else if (l && l.cut) out.push(meter(1 - l.cut, '#ff5b3d'));
      else if (l) {
        if (kind === 'rail' && typeof l.to === 'number')
          out.push(
            `<button class="switch" data-act="freight" data-k="${l.to}" aria-pressed="${!l.still}">Even out the stores of both towns</button>`,
          );
      } else
        out.push(
          e.why
            ? `<p>${esc(e.why)}</p>`
            : `<button class="btn" data-act="lay" data-k="${e.to}" ${g.afford(c) ? '' : 'disabled'}>Lay a ${word}${cost(c, g.res)}</button>`,
        );
    }
    return `<div class="panel">${out.join('')}<p>${kind === 'rail' ? `Trains take a third of the time and carry more. Each trip burns a little coal or wood. ${g.known.plough ? 'Your ploughs keep the snow off.' : 'Deep snow stops them.'} Floodwater does too, and can wash the track out.` : 'You hear of storms standing over them now, often hours before they get here. Ice and gales bring the wire down, and free hands put it back up.'}</p></div>`;
  }
  /** Dams, harbours and the rest: how each of them is getting on. */
  worksRows(b) {
    const g = this.g,
      W = g.weather,
      up = b.prog >= 1;
    if (!up) return [];
    if (b.kind === 'dam') {
      if (b.gap) return ['<p><b>The dam has burst.</b> The river runs through the gap until you close it.</p>'];
      const soon = W.warnings(g.t, g.skill).find(u => u.as === 'deluge' && u.eta < 1.2);
      return [
        `<div class="line"><span>Lake</span><b>${Math.round((b.lake || 0) * 100)}%${b.long ? `, ${b.long} paces long` : ''}</b></div>${meter(b.lake || 0, '#8fd3e8')}<div class="line"><span>Power</span><b>${Math.round((b.power || 0) * 100)}%</b></div>${meter(b.power || 0, '#f0c457')}<div class="line"><span>River in, and let through</span><b>${Math.round(W.discharge)}, ${Math.round(Math.max(0, b.out || 0))}</b></div>`,
        `<p>${b.over > 0 ? '<b>Water is running over the wall and eating at its foot. Open the gates!</b>' : b.stuck ? '<b>Nobody is there to work the gates.</b>' : soon && b.mode !== 'open' ? '<b>Great rain is coming. Open the gates now, and the empty lake will hold most of it.</b>' : b.lake > 0.95 ? 'The lake is full. What comes in goes out.' : b.lake > 0.12 ? 'The lake is filling. It waters fields within 50 paces and keeps wells up.' : 'The lake has only begun to fill.'}</p>`,
      ];
    }
    if (b.kind === 'link') {
      const E = [b.a, b.b].map(k => BUILD[g.byId(k)?.kind]?.name.toLowerCase() || 'house');
      return [
        `<p>Joins the ${E[0]} and the ${E[1]}. ${b.prog < 1 ? 'Then each has room for more people, and both stand firmer and warmer.' : 'It gives both more room, and helps them hold against wind and cold.'} People walk freely beneath it. If either house loses its upper floor, it falls.</p>`,
      ];
    }
    if (b.kind === 'station') return this.stationRows();
    if (b.kind === 'press') {
      const e = g.paper?.L.at(-1);
      return [
        `<p>${b.lack ? '<b>No wood to make paper from.</b>' : !g.assigned(b) ? '<b>Nobody is setting type.</b>' : e ? `Paper number ${e.n} came out this morning.`.replace('this morning', Math.floor(e.t) === Math.floor(g.t) ? 'this morning' : 'last') : 'The first paper comes out in the morning.'}</p>${e ? `<h3>${esc(e.head)}</h3><button class="btn go" data-act="paper">Read the ${esc(e.name.split(' ').at(-1))}</button>` : ''}`,
      ];
    }
    if (b.kind === 'photo') {
      const A = this.app.realm?.album || [];
      return [
        `<p>${g.assigned(b) ? 'Out with the camera when a storm, a flood or a rainbow is worth a plate.' : '<b>Nobody works the camera.</b>'}</p>${
          A.length
            ? `<div class="plates">${A.slice(-3)
                .reverse()
                .map(q => `<img src="${q.src}" alt="${esc(q.cap)}">`)
                .join('')}</div>`
            : ''
        }<div class="row"><button class="btn" data-act="album">Album, ${A.length}</button><button class="btn go" data-act="snap" ${g.assigned(b) ? '' : 'disabled'}>Take a picture</button></div>`,
      ];
    }
    if (b.kind === 'gauge') {
      const m = q => `${Math.abs(q * 2).toFixed(1)} m`,
        h = hoursLeft(b),
        at = b.alarm ?? -0.5;
      return [
        `<div class="line"><span>River now</span><b>${(b.v ?? -3) <= -2.9 ? 'Out of sight' : b.v >= 0 ? `${m(b.v)} up the post` : `${m(b.v)} below its foot`}</b></div><div class="line"><span>${(b.rise || 0) < -0.12 ? 'Falling' : (b.rise || 0) > 0.12 ? 'Rising' : 'Steady'}</span><b>${Math.abs(b.rise || 0) > 0.12 ? `${((Math.abs(b.rise) * 2) / 24).toFixed(2)} m an hour` : ''}</b></div>${h !== null && h < 48 ? `<p><b>At this pace it reaches the post in ${Math.max(1, Math.round(h))} hour${Math.round(h) > 1 ? 's' : ''}.</b></p>` : ''}`,
        `<h3>Ring the bell when the river is</h3><div class="tabs">${ALARMS.map(q => `<button data-act="alarm" data-k="${q}" aria-pressed="${!b.mute && at === q}">${q < 0 ? `${(-q * 2).toFixed(0)} m below` : q ? `${(q * 2).toFixed(0)} m up` : 'At its foot'}</button>`).join('')}<button data-act="alarm" data-k="off" aria-pressed="${!!b.mute}">Never</button></div>`,
        b.marks?.length
          ? `<h3>Marks on the post</h3>${b.marks.map(q => `<div class="line"><span>${dateOf(q.t, W.flip).replace(/^./, c => c.toUpperCase())}</span><b>${m(q.v)}</b></div>`).join('')}`
          : '<p>No flood has reached this post yet.</p>',
      ];
    }
    if (b.kind === 'harbour') {
      const F = g.fleet?.find(f => f.b === b.id);
      return [
        `<p>${F ? `<b>The boats are out.</b> They should be home ${hours(Math.max(0.02, F.back - g.t))}.` : b.idle ? `<b>${b.idle}</b>` : !g.assigned(b) ? '<b>No crew.</b>' : 'The boats go out on fair mornings and come home by evening.'}</p>${g.stats.seafish ? `<div class="line"><span>Landed so far</span><b>${Math.round(g.stats.seafish)} food</b></div>` : ''}`,
      ];
    }
    if (b.kind === 'lighthouse')
      return [
        `<p>${!g.assigned(b) ? '<b>Nobody keeps the lamp.</b>' : b.lit ? 'The lamp is burning.' : 'The lamp is lit at dusk, in fog and in storms.'} Boats caught out are far likelier to find their way home by it.</p>`,
      ];
    if (b.kind === 'seawall')
      return ['<p>It keeps out the sea while it stands. A surge will find any gap in the line, and big waves wear it down.</p>'];
    if (b.kind === 'memorial') {
      const e = taleOf(g, b);
      return [
        e
          ? `<h3>${esc(e.name)}</h3><p>${esc(telling(g, e))}</p>`
          : '<p>The stone is blank. It is waiting for a storm worth remembering.</p>',
      ];
    }
    return [];
  }
  /** Who travels by the railway, and the train that takes people out of a storm's way. */
  stationRows() {
    const g = this.g,
      open = (g.lines || []).some(l => l.kind === 'rail' && l.prog >= 1 && !l.why),
      F = g.fares,
      V = g.guests?.length || 0,
      R = g.refuge,
      n = frailOnes(g).length;
    if (!(g.lines || []).some(l => l.kind === 'rail'))
      return [
        '<p><b>These rails go nowhere yet.</b> Choose below where to lay a line. It is built by free hands, across real ground.</p>',
      ];
    return [
      `<h3>Passengers</h3><p>${V ? `${V} visitor${V > 1 ? 's are' : ' is'} in town.` : g.coming ? 'A train is on its way in.' : open ? 'Visitors come on fair mornings.' : 'No trains are running.'} A market, a tavern and other sights draw more.</p>${g.stats.visitors ? `<div class="line"><span>Visitors so far</span><b>${g.stats.visitors}</b></div>${F?.coin ? `<div class="line"><span>Coins they have spent</span><b>${F.coin}</b></div>` : ''}` : ''}`,
      `<h3>Out of the storm's way</h3><p>${R ? `<b>${tripWords(g)}.</b>` : `Send children, the old, the sick and the hurt down the line until it is safe. ${n ? `That is ${n} people now.` : 'Everyone here is grown and well.'}`}</p>${R ? (R.phase === 'gather' ? '<button class="btn" data-act="stay">Call it off</button>' : R.phase === 'away' && !R.call ? '<button class="btn" data-act="callback">Bring them home</button>' : '') : `<button class="btn go" data-act="sendaway" ${open && n ? '' : 'disabled'}>Send them away</button>`}<button class="switch" data-act="fleeing" aria-pressed="${!!g.fleeing}">Do this by itself before a great storm</button>`,
    ];
  }
  /** The morning's paper, laid out as one. */
  vPaper() {
    const g = this.g,
      L = g.paper?.L || [],
      k = clamp(this.issue ?? L.length - 1, 0, L.length - 1),
      e = L[k];
    if (!e) return ['The paper', '<div class="panel"><p>Nothing has been printed yet.</p></div>'];
    const pic = e.pic && (this.app.realm?.album || []).find(q => q.id === e.pic),
      day = dateOf(e.t, g.weather.flip).replace(/^./, c => c.toUpperCase());
    return [
      'The paper',
      `<article class="paper"><h1>${esc(e.name)}</h1><div class="dated"><span>No. ${e.n}</span><span>${day}</span></div><h2>${esc(e.head)}</h2>${pic ? `<img src="${pic.src}" alt="${esc(pic.cap)}">` : ''}<p>${esc(e.lead)}</p><h3>The sky</h3><p>${esc(e.sky)}</p>${e.news.length ? `<h3>Also today</h3>${e.news.map(q => `<p>${esc(q)}.</p>`.replace(/([.!?])\.<\/p>$/, '$1</p>')).join('')}` : ''}${e.born.length ? `<h3>Born</h3><p>${e.born.map(esc).join(', ')}.</p>` : ''}${
        e.prices
          ? `<h3>At the market</h3><p>${e.prices
              .map(([q, n]) => `${WARE_NAME[q] || q} ${n}`)
              .join(', ')
              .replace(/^./, c => c.toUpperCase())} coins.</p>`
          : ''
      }<h3>Notices</h3>${e.notes.map(q => `<p>${esc(q)}</p>`).join('')}</article>
      <div class="row"><button class="btn" data-act="issue" data-n="-1" ${k > 0 ? '' : 'disabled'}>Older</button><button class="btn" data-act="issue" data-n="1" ${k < L.length - 1 ? '' : 'disabled'}>Newer</button></div>`,
    ];
  }
  vAlbum() {
    const A = [...(this.app.realm?.album || [])].reverse();
    return [
      'Album',
      `${A.map(q => `<figure class="plate"><img src="${q.src}" alt="${esc(q.cap)}"><figcaption>${esc(q.cap)}<small>${esc(q.when)}</small></figcaption><div class="row"><button class="btn" data-act="keep" data-i="${q.id}" aria-pressed="${!!q.keep}">${q.keep ? 'Kept' : 'Keep for good'}</button><button class="btn" data-act="tear" data-i="${q.id}">Throw away</button></div></figure>`).join('') || '<div class="panel"><p>No pictures yet. The photographer goes out when the weather is at its worst.</p></div>'}<div class="panel"><p>The album holds ${ALBUM}. When it is full, the oldest picture you have not kept makes room.</p></div>`,
    ];
  }
  tideRows() {
    const g = this.g,
      T = g.tide;
    if (!seaside(g) || !T) return '';
    const A = ahead(g),
      lv = v => (v >= 6 ? `${((v - 6) * 2).toFixed(1)} m over the banks` : `${((6 - v) * 2).toFixed(1)} m below the banks`),
      at = Math.max(0, A.t - g.t);
    return `<div class="panel"><h3>The sea</h3><div class="line"><span>Now, ${T.up ? 'rising' : 'falling'}</span><b>${lv(T.level)}</b></div><div class="line"><span>Next high tide</span><b>${hours(Math.max(0, A.high - g.t))}</b></div><div class="line"><span>Highest in the next day</span><b>${lv(A.v)}</b></div><p>${A.over > 0 ? `<b>A storm surge is likely ${hours(at)}. It will come in over the low ground in the south.</b>` : T.surge > 0.4 ? 'Wind is piling the water up against the shore.' : 'Low air pressure and an onshore gale lift the sea. It is worst on top of a high tide.'}</p></div>`;
  }
  vBook() {
    const g = this.g,
      b = g.book,
      ys = b.years.slice(-40).reverse();
    const recs = Object.entries(RECORDS)
      .filter(([k]) => b.rec[k])
      .map(
        ([k, R]) =>
          `<div class="rec">${icon(R.icon)}<div><em>${R.name}</em><p>${dateOf(b.rec[k].t, b.flip).replace(/^./, c => c.toUpperCase())}</p></div><b>${R.say ? R.say(b.rec[k].v) : this.riverAt(b.rec[k].v)}</b></div>`,
      )
      .join('');
    const row = y => {
      const s = mean(y.summer),
        t = tags(b, y),
        now = y.y === yearOf(g.t),
        any = y.hi > -99;
      return `<tr><th scope="row">${y.y + 1}</th><td>${s === null ? '–' : s.toFixed(1) + '°'}</td><td>${any ? Math.round(y.hi) + '°' : '–'}</td><td>${any ? Math.round(y.lo) + '°' : '–'}</td><td>${Math.round(y.rain)}</td><td>${Math.round(y.gust)}</td></tr>${t.length || now ? `<tr class="tag"><td></td><td colspan="5">${[now ? 'So far' : '', ...t.slice(0, 2)].filter(Boolean).join(', ')}</td></tr>` : ''}`;
    };
    return [
      'Weather book',
      `
      <div class="panel">${this.bookLines()}</div>
      <div class="panel"><h3>The last ${Math.max(1, b.days.length)} days</h3><p id="dayread" aria-live="polite"></p><canvas id="days" role="img" aria-label="Daily high and low temperature, with rain below"></canvas><div class="key"><span><i style="background:#f0c457"></i>low to high, °C</span><span><i style="background:#8fd3e8"></i>rain, mm</span></div></div>
      <div class="panel"><h3>Records</h3>${recs ? recs + this.sights() : '<p>None yet. The first days are still being written.</p>'}</div>
      <div class="panel"><h3>Year by year</h3>${ys.length ? `<table class="years"><thead><tr><th>Year</th><th>Summer</th><th>High</th><th>Low</th><th>Rain</th><th>Gust</th></tr></thead><tbody>${ys.map(row).join('')}</tbody></table><p>Summer is the average. Rain in mm, gusts in km/h.</p>` : '<p>The first year has only begun.</p>'}</div>
      <div class="row"><button class="btn" data-act="sky">Back to the sky</button></div>`,
    ];
  }
  /** Each day's low to high as one bar, with rain on its own strip beneath, on the same days. */
  drawDays() {
    const c = $('#days'),
      b = this.g.book,
      D = b.days;
    if (!c) return;
    const q = this.canvas(c),
      read = $('#dayread');
    if (!q) return;
    const [x, w, h] = q;
    if (!D.length) {
      read.textContent = 'The first full day will appear here.';
      return;
    }
    const L = 34,
      n = 24,
      step = (w - L) / n,
      X = i => L + (i + n - D.length + 0.5) * step,
      bw = Math.max(4, step - 3),
      top = 16,
      mid = h * 0.66,
      rb = h - 20,
      rt = mid + 18;
    let lo = Math.min(...D.map(d => d.lo)),
      hi = Math.max(...D.map(d => d.hi));
    lo = Math.floor((lo - 1) / 5) * 5;
    hi = Math.ceil((hi + 1) / 5) * 5;
    const Y = v => mid - ((v - lo) / (hi - lo)) * (mid - top),
      rm = Math.max(20, ...D.map(d => d.rain));
    x.font = '12px "Atkinson Hyperlegible", sans-serif';
    x.textBaseline = 'middle';
    x.textAlign = 'right';
    const gap = hi - lo > 30 ? 20 : 10;
    for (let v = Math.ceil(lo / gap) * gap; v <= hi; v += gap) {
      x.fillStyle = v === 0 ? 'rgba(243,239,226,.45)' : 'rgba(243,239,226,.14)';
      x.fillRect(L, Math.round(Y(v)), w - L, 1);
      x.fillStyle = '#b9cbc3';
      x.fillText(`${v}°`, L - 6, Y(v));
    }
    x.fillStyle = 'rgba(243,239,226,.3)';
    x.fillRect(L, rb, w - L, 1);
    x.fillStyle = '#b9cbc3';
    x.fillText(Math.round(rm), L - 6, rt + 2);
    const at = this.pick ?? D.length - 1,
      bar = (X0, y0, y1, col) => {
        x.fillStyle = col;
        x.beginPath();
        x.roundRect(X0 - bw / 2, y0, bw, Math.max(2, y1 - y0), Math.min(4, bw / 2));
        x.fill();
      };
    D.forEach((d, i) => {
      if (i === at) {
        x.fillStyle = 'rgba(243,239,226,.13)';
        x.fillRect(X(i) - step / 2, top - 8, step, rb - top + 8);
      }
      bar(X(i), Y(d.hi), Y(d.lo), '#f0c457');
      if (d.rain > 0.5) bar(X(i), rb - (d.rain / rm) * (rb - rt), rb, '#8fd3e8');
    });
    x.textAlign = 'center';
    x.fillStyle = '#b9cbc3';
    let last = -99;
    D.forEach((d, i) => {
      if ((i === 0 || seasonOf(d.n + (b.flip || 0)) !== seasonOf(d.n - 1 + (b.flip || 0))) && X(i) - last > 56 && X(i) < w - 22) {
        last = X(i);
        x.fillText(SEASONS[seasonOf(d.n)], Math.max(L + 22, X(i)), h - 7);
      }
    });
    const d = D[at];
    read.innerHTML = `Day ${d.n}, ${dateOf(d.n, b.flip)}: <b>${Math.round(d.lo)}° to ${Math.round(d.hi)}°</b>${d.rain >= 1 ? `, ${Math.round(d.rain)} mm rain` : ''}${d.snow >= 1 ? `, ${Math.round(d.snow)} cm snow` : ''}, gusts to ${Math.round(d.gust)} km/h${d.kind && SYS[d.kind] ? `. ${SYS[d.kind].name}` : ''}`;
    c.onpointerdown = c.onpointermove = e => {
      if (e.type === 'pointermove' && e.pointerType === 'mouse' ? false : e.type === 'pointermove' && !e.buttons) return;
      const r = c.getBoundingClientRect(),
        i = clamp(Math.round((e.clientX - r.left - L) / step - 0.5) - (n - D.length), 0, D.length - 1);
      if (i !== this.pick) {
        this.pick = i;
        this.drawDays();
      }
    };
  }

  /** Electricity: what this makes or takes, and how the lines it hangs on are doing. */
  gridLines(b) {
    const g = this.g,
      T = TAKES[b.kind];
    if (!isNode(b) && !T) return [];
    const G = isNode(b)
        ? gridOf(g, b)
        : (g.grids || []).find(q =>
            q.ids.some(i => {
              const n = g.byId(i);
              return n && Math.hypot(n.x + n.w / 2 - b.x - b.w / 2, n.z + n.d / 2 - b.z - b.d / 2) < REACH[n.kind];
            }),
          ),
      n1 = v => (Math.round(v * 10) / 10).toString(),
      out = [];
    if (b.kind === 'hydro')
      out.push(
        `<div class="line"><span>Making</span><b>${n1(b.make || 0)} of ${GIVE.hydro}</b></div>${meter((b.make || 0) / GIVE.hydro, '#ffe27a')}<p>${{ flood: '<b>The river is too high for the wheel.</b>', frost: '<b>The wheel is iced up.</b>', low: '<b>The river runs very low.</b> There is little to turn it.', dry: '<b>No stream on the side its wheel faces.</b> Turn it.' }[b.stuck] || (b.power > 0.85 ? 'A fine strong stream.' : b.power > 0.45 ? 'A steady stream. It makes more after rain.' : 'The river is on the low side.')}</p>`,
      );
    if (b.kind === 'plant')
      out.push(
        `<div class="line"><span>Making</span><b>${n1(b.make || 0)} of ${GIVE.plant}</b></div>${meter((b.make || 0) / GIVE.plant, '#ffe27a')}<div class="line"><span>Cooling water</span><b>${Math.round((b.cool ?? 1) * 100)}%</b></div>${meter(b.cool ?? 1, '#8fd3e8')}<p>${b.lack ? '<b>No coal, and too little wood to spare.</b>' : b.flood > 0.1 ? '<b>Water has put the fires out.</b>' : !g.assigned(b) ? '<b>Nobody stokes it.</b>' : `It burns about <b>${n1(COALS[0] + (COALS[1] - COALS[0]) * (b.ask || 0))}</b> ${g.res.coal >= 0.5 ? 'coal' : "loads of coal's worth of wood"} a day at this load.${b.cool < 0.6 ? ' <b>The river is too low to cool it.</b>' : ''}`}</p>`,
      );
    if (b.kind === 'cell')
      out.push(
        `<div class="line"><span>Charge</span><b>${Math.round((b.charge || 0) * 100)}%</b></div>${meter(b.charge || 0, '#5fd07a')}<p>Full, it would keep 20 lamps burning for ${Math.round((CELL / 2) * 24)} hours.</p>`,
      );
    if (b.kind === 'dynamo')
      out.push(
        `<div class="line"><span>Making</span><b>${n1(b.make || 0)} of ${GIVE.dynamo}</b></div>${meter((b.make || 0) / GIVE.dynamo, '#ffe27a')}<p>${!b.net ? '<b>Join it to an engine, a dam or a mill with a shaft.</b>' : (b.ask || 0) > 0.05 && (b.drive || 0) < 0.3 ? '<b>Too little power on the shaft.</b>' : 'It turns only as hard as the lines ask.'}</p>`,
      );
    if (b.down)
      out.push(
        `<p><b>The lines are down here.</b> Free hands put them up once the weather lets them: ${Math.round((1 - b.down) * 100)}% done.</p>`,
      );
    if (T && !(b.kind === 'watertower' && b.water > 0.95))
      out.push(
        `<div class="line"><span>Electricity</span><b>${Math.round((b.volt || 0) * 100)}%</b></div>${meter(b.volt || 0, '#ffe27a')}${!G ? `<p><b>No power lines reach here.</b> ${b.kind === 'watertower' ? 'A shaft will do as well.' : g.known.grid ? `Stand it within ${REACH.pylon} paces of a power pole.` : `Build within ${REACH.dynamo} paces of a power house.`}</p>` : (b.volt || 0) < 0.6 && !(b.kind === 'watertower' && b.water > 0.95) ? `<p><b>Not enough to go round.</b> ${why(g)}</p>` : ''}`,
      );
    if (isNode(b) && G) {
      const has = G.ids.map(i => g.byId(i)).filter(Boolean),
        N = k => has.filter(q => q.kind === k).length,
        parts = [
          ['dynamo', 'power house', 'power houses'],
          ['plant', 'power station', 'power stations'],
          ['hydro', 'river turbine', 'river turbines'],
          ['cell', 'battery house', 'battery houses'],
          ['pylon', 'pole', 'poles'],
        ]
          .map(([k, a, c]) => N(k) && `${N(k)} ${N(k) > 1 ? c : a}`)
          .filter(Boolean);
      out.push(
        `<h3>These lines</h3><div class="line"><span>Made, and wanted</span><b>${n1(G.have)}, ${n1(G.need)}</b></div>${meter(G.need ? Math.min(1, G.have / G.need) : G.have ? 1 : 0, '#ffe27a')}${G.room ? `<div class="line"><span>In the batteries</span><b>${Math.round(G.store * 100)}%</b></div>${meter(G.store, '#5fd07a')}` : ''}<p>${parts.join(', ')}, reaching <b>${G.lamps}</b> building${G.lamps === 1 ? '' : 's'}. ${G.short ? `<b>The ${G.short} ${G.short === 'lamps' || G.short === 'fans' ? 'go' : 'goes'} without.</b> ${why(g)}` : ''} ${isNode(b) && ['dynamo', 'pylon', 'plant'].includes(b.kind) ? `Reaches ${REACH[b.kind]} paces, and joins the next pole up to ${SPAN} off.` : ''}</p>`,
      );
    }
    return out;
  }
  /** What a mill gives to its shafts, or what a machine gets from them. */
  powerLines(b) {
    const g = this.g,
      out = [],
      num = v => (Math.round(v * 10) / 10).toString();
    if (!g.known.gears || !(GIVES[b.kind] || DRAW[b.kind])) return out;
    const n = g.nets.find(q => q.src.includes(b.id) || q.use.includes(b.id));
    if (GIVES[b.kind])
      out.push(
        n
          ? `<div class="line"><span>Power on the shaft</span><b>${num(n.have || 0)}, needs ${num(n.need || 0)}</b></div>${meter(n.need ? Math.min(1, n.have / n.need) : n.have ? 1 : 0, '#ff9a3c')}<p>Joined to ${n.use.length ? `<b>${n.use.length}</b> workshop${n.use.length > 1 ? 's' : ''}` : 'nothing yet'}, ${n.cells.length ? `over ${n.cells.length} paces of shaft` : 'with no shaft needed'}.${b.ungeared ? ' The stones stand still, so all its power goes to the shaft.' : ''}</p>`
          : b.kind === 'wheel'
            ? ''
            : '<p>Lay a shaft from here, in Ground, to drive workshops with it.</p>',
      );
    else
      out.push(
        n
          ? `<div class="line"><span>Power</span><b>${Math.round((b.drive || 0) * 100)}%</b></div>${meter(b.drive || 0, '#ff9a3c')}<p>${!n.src.length ? '<b>Nothing turns this shaft.</b> ' : g.wantsPower(b) <= 0 ? 'No use for it just now. ' : (b.drive || 0) < 0.05 ? '<b>The shaft stands still.</b> ' : ''}${DOES[b.kind]}</p>`
          : `<p>A shaft from a mill or waterwheel could drive this. ${DOES[b.kind]}</p>`,
      );
    return out;
  }
  /** The stalls today, the last deals struck, and with coinage, prices and pay. */
  marketLines(b) {
    const g = this.g,
      F = g.fairs || { came: 0, done: 0, was: 0 },
      D = g.deals || [],
      out = [],
      shown = WARES.filter(k => ['food', 'wood', 'cloth'].includes(k) || g.res[k] >= 1);
    out.push(
      `<p>${b.shut ? `<b>${b.shut}</b>` : 'The stalls are open.'} ${g.known.coin ? '' : 'People swap what they have, and often nobody wants it. <b>Coinage</b>, in Lore, would change that.'}</p><div class="line"><span>Found what they wanted today</span><b>${F.done} of ${Math.max(F.came, F.done)}</b></div><div class="line"><span>People well supplied</span><b>${Math.round((g.bustle || 0) * 100)}%</b></div>${meter(g.bustle || 0, '#f0c457')}<p>They are happier, and work ${Math.round(EASE * 100)}% faster.</p>`,
    );
    if (D.length)
      out.push(
        `<h3>Last deals</h3><div class="logs">${D.map(d => `<div>${d.from ? `${esc(d.to)} got ${WARE_NAME[d.k]} from ${esc(d.from)}` : `${esc(d.to)} bought ${WARE_NAME[d.k]} from the village store`}, ${d.price ? `for ${d.price} coin${d.price > 1 ? 's' : ''}` : `for ${WARE_NAME[d.for]}`}</div>`).join('')}</div>`,
      );
    if (g.known.coin) {
      const w = g.wage ?? FAIR,
        dear = (g.level || 0.25) / 0.6;
      out.push(
        `<h3>Prices today</h3>${shown.map(k => `<div class="line"><span>${{ food: 'Food for a few days', wood: 'A bundle of firewood', cloth: 'A length of cloth', clay: 'Pots', iron: 'An iron tool' }[k]}</span><b>${priceOf(g, k)}</b></div>`).join('')}<p>What is scarce costs more.${dear > 1.5 ? ` So much coin is about that everything costs <b>${dear.toFixed(1)} times</b> what it did.` : ''}</p>`,
      );
      out.push(
        `<h3>Pay for each grown person, a day</h3><div class="kin">${WAGES.map(([n, k]) => `<button class="chip" data-act="wage" data-n="${k}" aria-pressed="${k === w}">${n}${k ? ` ${k}` : ''}</button>`).join('')}</div><p>${!w ? 'Unpaid people have little to spend.' : g.res.coin <= KEEP + 0.5 ? `<b>Too few coins to pay everyone in full.</b> The store keeps back its last ${KEEP}.` : `Work goes <b>${Math.round((g.paid || 0) * 100)}%</b> faster for it.`} Coins come back to the store when people buy from it. Caravans and a mint bring new ones.</p>`,
      );
      const B = g.rentBook,
        late = g.behind || 0,
        mind = g.rentMood || 0;
      out.push(
        `<h3>Rent</h3>${g.rents ? `<div class="line"><span>Came in yesterday</span><b>${Math.round(B?.was || 0)}</b></div><div class="line"><span>Came in today</span><b>${Math.round(B?.got || 0)}</b></div><p>${late ? `<b>${late} cannot pay.</b> Give them cheaper ground, or better pay.` : mind < -0.02 ? 'People grumble that homes cost more than they are worth.' : mind > 0.01 ? 'People are glad of the low rents.' : 'People find the rents fair.'}</p>` : '<p>Homes are free. Set prices and rent comes back to the store.</p>'}<button class="btn" data-act="prices">Choose where homes are cheap or dear</button>`,
      );
    }
    return out;
  }
  /** What a home costs, what the ground is worth, and how its people take it. */
  rentLines(b) {
    const g = this.g,
      t = tierOf(g, b),
      h = hint(g, b),
      L = g.people.filter(p => p.home === b.id && grown(p, g.t)),
      late = L.filter(p => p.owe > 0.3).length;
    return `<h3>Rent, a day for each grown person</h3><div class="kin">${TIER.map((n, k) => `<button class="chip" data-act="rent" data-n="${k}" aria-pressed="${!!g.rents && k === t}">${n} ${RENT[k]}</button>`).join('')}</div><p>${h.text} ${!g.rents ? 'Homes are free until you set a price.' : late ? `<b>${late} of ${L.length} cannot pay.</b> They look for somewhere cheaper.` : t > h.tier ? 'People think it costs too much.' : t < h.tier ? 'People are glad to get it so cheap.' : 'People find the price right.'}</p>`;
  }
  /** What the trades of crafts.js have to say for themselves. */
  craftLines(b) {
    const g = this.g,
      now = g.weather.now,
      line = (k, v, m, c) => `<div class="line"><span>${k}</span><b>${v}</b></div>${m === undefined ? '' : meter(m, c)}`,
      pc = v => `${Math.round((v || 0) * 100)}%`,
      crew = g.assigned(b);
    switch (b.kind) {
      case 'market':
        return this.marketLines(b);
      case 'orchard':
        return [
          b.age < 1
            ? `${line('Young trees', pc(b.age), b.age)}<p>They need about five warm days before they bear.</p>`
            : `${line('Fruit', pc(b.grow), b.grow, '#f0c457')}${line('Health', pc(b.health), b.health)}<p>${!crew ? '<b>Nobody tends the trees. The fruit will not be picked.</b>' : b.grow >= 1 ? 'Ripe. They are picking.' : b.grow > 0.03 && b.grow < 0.35 ? 'In blossom. <b>A frost now would ruin it.</b>' : b.grow > 0.55 ? 'Heavy with fruit. A gale would shake it down.' : now.temp < 6 ? 'Asleep until it is warmer.' : 'In leaf.'}${bees(g.buildings, b) > 1 ? ' Bees are helping.' : ''}</p>`,
        ];
      case 'engine':
        return [
          `${line('Steam', pc(b.power), b.power, '#ff9a3c')}<p>${b.lack ? '<b>No coal, and too little wood to spare.</b>' : !crew ? '<b>Nobody stokes it.</b>' : b.flood > 0.1 ? '<b>Water has put the fire out.</b>' : `It burns about <b>${burns(b.load || 0).toFixed(1)}</b> ${g.res.coal >= 0.5 ? 'coal' : "loads of coal's worth of wood"} a day at this load. Wind, frost and low water do not matter to it.`}</p>`,
        ];
      case 'dryer': {
        const v = airing(now);
        return [
          `${line('Put by', `${Math.floor(b.dried || 0)} of ${RACK}`, (b.dried || 0) / RACK, '#c98a5b')}${line('On the racks', pc(b.hung), b.hung || 0)}<p>${(b.dried || 0) >= RACK - 1 ? 'Full. This food will keep for a year.' : g.res.food < (b.dried || 0) + 15 ? 'No fresh food to spare for drying.' : v <= 0 ? (g.bell ? 'Taken in out of the wet.' : '<b>Too wet to dry anything.</b> Ring the bell before rain and it is carried in.') : v > 0.55 ? 'Fine drying weather.' : now.wind < 10 ? 'Drying slowly. It wants wind.' : 'Drying.'}</p>`,
        ];
      }
      case 'watertower':
        return [
          `${line('Water in the tank', pc(b.water), b.water || 0, '#8fd3e8')}<p>${b.iced ? `<b>The pipes are frozen.</b> They thaw above −2°.` : b.dry ? '<b>The river and the wells are too low to pump.</b>' : (b.water || 0) < 0.05 ? '<b>Empty.</b> It needs a shaft or electricity to pump.' : 'Clean water at every door, and hydrants within 26 paces.'} The pipes freeze below ${String(PIPES).replace('-', '−')}°.</p>`,
        ];
      case 'radio':
        return [
          `<p>${!volted(b) ? '<b>Silent.</b>' : !crew ? '<b>Nobody at the microphone.</b>' : '<b>On the air.</b> Boats and caravans get warning of storms, people run when the siren sounds, and there is music in the evenings.'}${g.stats.called ? ` Boats called home so far: <b>${g.stats.called}</b>.` : ''}</p>`,
        ];
      case 'sluice':
        return [
          `<p>${b.shut ? '<b>Shut.</b> No water passes.' : '<b>Open.</b> Water flows freely.'} ${b.mode ? 'You are working it by hand.' : 'It drops by itself when the water nears the top of the banks.'}</p>`,
        ];
      case 'balloon':
        return [
          `<p>${g.t - (b.flown ?? -9) < 1.3 ? '<b>Fresh word from the high winds.</b> Forecasts are at their surest.' : '<b>No balloon has flown lately.</b>'} ${b.idle || 'Good weather to let one up.'}${g.count('sky') ? '' : ' It needs a sky watch to read it.'}</p>`,
        ];
      case 'firehall':
        return [
          `<p>${!crew ? '<b>No fire hands.</b>' : now.temp < -8 ? '<b>Water freezes in the hoses in this frost.</b>' : 'Ready.'} They reach any fire within ${HOSE} paces.</p>`,
        ];
      case 'boathouse':
        return [
          `<p>${!crew ? '<b>Nobody to row.</b>' : g.boats?.some(o => o.b === b.id) ? '<b>The boat is out.</b>' : g.weather.gust > 95 ? '<b>No boat can live in this wind.</b>' : 'The boat is ready.'}${g.stats.rescued ? ` People saved so far: <b>${g.stats.rescued}</b>.` : ''}</p>`,
        ];
      case 'tavern':
        return [
          `<p>${!crew ? '<b>Nobody to pour.</b>' : !b.open ? '<b>Shut.</b> No grain to spare, or water on the floor.' : b.open > 1.3 ? '<b>Full to the door.</b> There is no better place in this weather.' : 'Open, and lifting spirits.'}${g.known.coin ? ' People pay in coin, which goes to the village store.' : ''}</p>`,
        ];
      case 'hive':
        return [
          `${line('Bees flying', pc(b.power), b.power, '#f0c457')}<p>${b.power > 0.1 ? 'Busy. Crops within 12 paces grow a fifth faster.' : g.isNight ? 'Asleep in the hive.' : now.rain > 0.05 ? 'They stay in out of the rain.' : now.temp < 10 ? 'Too cold for them to fly.' : 'Too windy or dull for them to fly.'}</p>`,
        ];
      case 'wheel': {
        const L = {};
        for (const k of g.nets?.find(q => q.src.includes(b.id))?.use || []) {
          const n = BUILD[g.byId(k)?.kind]?.name.toLowerCase();
          if (n) L[n] = (L[n] || 0) + 1;
        }
        const who = Object.entries(L).map(([k, n]) => (n > 1 ? `${k} (${n})` : k));
        return [
          `${line('The wheel', pc(b.power), b.power, '#8fd3e8')}<p>${{ flood: '<b>The river is too high for the wheel.</b>', frost: '<b>The wheel is iced up.</b>', low: '<b>Too little water to turn the wheel.</b>', dry: '<b>No stream on the side its wheel faces.</b> Turn it.' }[b.stuck] || 'Turning. Nobody needs to tend it.'}</p>`,
          who.length
            ? `<p>It drives: <b>${who.join(', ')}</b>.</p>`
            : `<p>It drives nothing yet. Build a workshop against it, or lay a shaft to one with Ground. It can turn: ${Object.keys(
                DRAW,
              )
                .map(k => BUILD[k].name.toLowerCase())
                .join(', ')}.</p>`,
        ];
      }
      case 'watermill':
        return [
          `${line('The wheel', pc(b.power), b.power, '#8fd3e8')}<p>${b.stuck === 'flood' ? '<b>The river is too high for the wheel.</b>' : b.stuck === 'frost' ? '<b>The wheel is iced up.</b>' : b.stuck === 'low' ? '<b>Too little water to turn the wheel.</b>' : b.stuck === 'dry' ? '<b>No stream on the side its wheel faces.</b> Turn it, or drive it by a shaft.' : !crew ? '<b>No miller.</b>' : `Bread for <b>${Math.round(45 * (b.power || 0))}</b>. They eat a third less grain.`}</p>`,
        ];
      case 'windpump':
        return [
          `${line('Wind on the sails', `${Math.round(g.millWind(b))} km/h`)}${meter(b.power || 0, '#f0c457')}<p>${b.furl ? 'Braked for the storm.' : now.temp < -3 ? '<b>Frozen up.</b>' : (b.power || 0) < 0.05 ? 'Hardly turning. It wants wind.' : b.drains ? `Lifting water off <b>${b.drains}</b> squares of land.` : 'Turning. The land around is dry.'}</p>`,
        ];
      case 'icehouse':
        return [
          `${line('Ice', pc(b.ice), b.ice || 0, '#bfe6f4')}<p>${b.ice > 0.02 ? 'Food spoils far slower, and there is something cold to drink in a heat wave.' : 'Empty. People fill it from the river in hard frost.'}</p>`,
        ];
      case 'bath':
        return [
          `<p>${b.lit > 0.3 ? 'The water is hot. A third less sickness, and better spirits.' : '<b>The fire is out.</b> It needs firewood in store and dry floors.'} It burns about <b>${(0.5 + 0.02 * g.pop).toFixed(1)}</b> wood a day.</p>`,
        ];
      case 'midwife':
        return [
          `<p>${crew ? 'Goes to every birth. Couples have children half as fast again.' : '<b>Nobody works here.</b>'} One is enough for 90 people, and you have ${g.pop}.</p>`,
        ];
      case 'nursery': {
        const n = g.people.filter(p => !grown(p, g.t) && ageOf(p, g.t) >= 1 && minded(g, p) === b).length;
        return [
          `${line('Children who come here', `${n} of ${PLACES}`, n / PLACES)}<p>${crew ? 'Parents with help have their next child sooner.' : '<b>Nobody minds the children.</b>'}${n > PLACES ? ' <b>Too many for one house.</b>' : ''}</p>`,
        ];
      }
      case 'school':
        return [
          `<p>${crew ? `<b>${g.people.filter(p => !grown(p, g.t)).length}</b> children in the valley. Everyone learns their trade a quarter faster.` : '<b>No teacher.</b>'}</p>`,
        ];
      case 'raft':
        return [
          `<p>${b.lift > 0.15 ? `<b>Afloat</b>, ${b.lift.toFixed(1)} paces up on the flood.` : 'Resting on the ground, ready to float.'}</p>`,
        ];
      case 'cob':
        return ['<p>Its people stay cool in a heat wave. Keep it off low ground: water melts the walls.</p>'];
    }
    return [];
  }
  vBuilding() {
    const g = this.g,
      b = this.data,
      d = BUILD[b.kind];
    if (!g.buildings.includes(b)) {
      setTimeout(() => this.close());
      return ['', ''];
    }
    const rows = [];
    const c = g.center(b);
    if (b.prog < 1) rows.push(`<p>Being built.</p>${meter(b.prog, '#f0c457')}`);
    else if (b.kind !== 'field')
      rows.push(
        `${(b.kind === 'bridge'
          ? [['Piles', b.base]]
          : b.kind === 'dam' || b.kind === 'seawall'
            ? [['Wall', b.hp]]
            : LOW.includes(b.kind) || b.kind === 'rod'
              ? []
              : [
                  [PARTS[b.kind]?.[0] || (WALLS.includes(b.kind) ? 'Top' : 'Roof'), b.roof],
                  [PARTS[b.kind]?.[1] || 'Walls', b.wall],
                  ...(b.kind === 'link' ? [] : [['Footings', b.base]]),
                ]
        )
          .map(
            ([k, v]) =>
              `<div class="line"><span>${k}</span><b>${v < 0.1 && k === 'Roof' ? 'Gone' : Math.round(v * 100) + '%'}</b></div>${meter(v, v < 0.5 ? '#ff5b3d' : '')}`,
          )
          .join(
            '',
          )}${b.hp < 0.92 && b.kind !== 'well' ? `<p>${b.roof < 0.1 ? 'Open to the sky: wind now works on the walls.' : b.base < 0.5 ? 'The river has undercut it and it leans.' : 'Free hands will mend it, using wood.'}${g.stalled(b) ? ` <b>Not being mended: ${g.stalled(b)}.</b>` : ''}</p>` : ''}`,
      );
    if (b.kind === 'field' && b.prog >= 1)
      rows.push(
        `<div class="line"><span>Growth</span><b>${Math.round(b.grow * 100)}%</b></div>${meter(b.grow, '#f0c457')}<div class="line"><span>Crop health</span><b>${Math.round(b.health * 100)}%</b></div>${meter(b.health)}<p>${b.wet > 0.1 ? 'Standing water is drowning the roots.' : b.soil < 0.12 ? 'The soil is parched.' : b.soil > 0.9 ? 'The soil is soaked.' : 'The soil is good and damp.'} ${b.rest ? 'It lies fallow under clover.' : ''}</p><div class="line"><span>Soil</span><b>${b.fert > 1.1 ? 'Very rich' : b.fert > 0.85 ? 'Rich' : b.fert > TIRED ? 'Fair' : 'Worn out'}</b></div>${meter(b.fert / 1.45, b.fert < TIRED ? '#ff5b3d' : '#a9743f')}<p>${b.rest ? `Ready to sow in about <b>${Math.max(1, Math.ceil((RESTED - b.fert) / 0.1))} days</b>.` : 'Every harvest tires the soil. River mud, manure from a fold nearby, or a rest brings it back.'}</p>`,
      );
    if (b.kind === 'fold' && b.prog >= 1) rows.push(this.foldLines(b));
    if (b.kind === 'lumber' && b.prog >= 1) {
      const q = g.stand(b);
      rows.push(
        `<div class="line"><span>Trees to fell</span><b>${q.grown}</b></div><div class="line"><span>Still growing</span><b>${q.young}</b></div><p>${b.idle ? '<b>No grown trees within reach.</b> ' : ''}${b.replant === false ? 'They cut and move on. The woods will thin out.' : 'They plant a new tree where each one stood, away from homes and roads. It is ready to fell in 6 to 8 warm days.'}</p>`,
      );
    }
    if (b.kind === 'fisher' && b.eff !== undefined)
      rows.push(
        `<p>${b.eff < 0.4 ? 'Little to catch in this weather.' : 'The fishing is good.'}${b.foul > 0.12 ? ` Mine water from upstream costs <b>${Math.round(55 * Math.min(1, b.foul))}%</b> of the catch${g.weather.discharge < 9 ? ', worst when the river is low like this' : ''}.` : ''}</p>`,
      );
    if ((d.house || b.kind === 'field') && b.prog >= 1 && b.smoke > 0.3)
      rows.push(
        `<p><b>${b.smoke > 0.8 ? 'Thick smoke' : 'Smoke'} lies over it.</b> ${d.house ? 'Its people heal slowly and lose heart.' : 'The crop grows slower.'} Wind and rain will clear it.</p>`,
      );
    if ((b.kind === 'furnace' || b.kind === 'kiln') && b.prog >= 1)
      rows.push('<p>Smoke mostly drifts east. On a still, cold day it settles over the valley.</p>');
    if ((b.kind === 'mine' || b.kind === 'colliery') && b.prog >= 1)
      rows.push('<p>Its water fouls the fishing downstream, to the south.</p>');
    if (b.kind === 'well' && b.prog >= 1)
      rows.push(
        `<p>${g.wells > 0.9 ? 'The water stands high.' : g.wells > 0.45 ? 'The water is sinking in the drought.' : 'Nearly dry. Only rain or a cistern will help.'}</p>`,
      );
    if (b.kind === 'cistern' && b.prog >= 1)
      rows.push(
        `<div class="line"><span>Water</span><b>${Math.round((b.water || 0) * 100)}%</b></div>${meter(b.water || 0, '#8fd3e8')}<p>${(b.water || 0) < 0.02 ? 'Empty. It fills when it rains.' : 'It waters dry fields and feeds the bucket line within 14 paces.'}</p>`,
      );
    if (d.slots && b.prog >= 1 && g.assigned(b)) {
      if (!b.way || g.t > b.way.till) b.way = { till: g.t + 0.15, w: g.commute(b) };
      const w = b.way.w,
        e = g.roads && b.haul ? b.haul.ease : 1;
      if (w)
        rows.push(
          `<div class="line"><span>Walk to work</span><b>${Math.round(w.paces)} paces${w.saved > 0.04 ? `, ${Math.round(w.saved * 100)}% quicker by road` : ''}</b></div>${e > 1.02 ? `<div class="line"><span>Carrying goods by road</span><b>+${Math.round((e - 1) * 100)}% work</b></div>` : ''}`,
        );
    }
    if ((b.kind === 'cellar' || b.kind === 'hall') && b.prog >= 1)
      rows.push(
        `<p>${g.cellarWet(b) ? '<b>Flooded. Nobody can shelter here.</b>' : `Room for <b>${d.refuge}</b> when the bell rings. ${b.kind === 'hall' ? 'Good company lifts every heart.' : 'No wind can touch it.'}`}</p>`,
      );
    if (b.kind === 'mill' && b.prog >= 1)
      rows.push(
        `<div class="line"><span>Wind on the sails</span><b>${Math.round(g.millWind(b))} km/h</b></div>${meter(b.power || 0, '#f0c457')}<p>${b.roof < 0.3 ? 'The sails are torn.' : b.furl ? 'Sails furled for the storm.' : !g.assigned(b) ? 'No miller. The sails will be left to tear in a storm.' : (b.power || 0) < 0.08 ? 'Hardly turning. It wants wind.' : `Bread for <b>${Math.round(30 * b.power)}</b> people, who eat a third less grain.`}</p>`,
      );
    if (b.prog >= 1)
      b.kind === 'market'
        ? rows.unshift(...this.craftLines(b))
        : rows.push(...this.worksRows(b), ...this.craftLines(b), ...this.gridLines(b), ...this.powerLines(b));
    if (b.prog >= 1) {
      const out = { clay: 'clay', ore: 'ore', wood: 'wood', iron: 'iron' };
      if (RECIPE[b.kind]) {
        const R = RECIPE[b.kind];
        rows.push(
          `<p>${!g.assigned(b) ? '<b>Nobody tends the fire.</b>' : b.banked ? '<b>The fire is banked, by law, until the dry wind drops.</b>' : b.full ? '<b>The stores are full.</b>' : b.lack ? `<b>Waiting for ${out[b.lack]}.</b>` : b.lit > 0.3 ? 'The fire is hot.' : 'The fire is low.'} ${
            b.kind === 'mint'
              ? '1 iron makes 30 coins'
              : `${Object.entries(R.from)
                  .map(([k, n]) => `${n} ${k}`)
                  .join(' and ')} make 1 ${R.to}`
          }.</p>`,
        );
        if (g.weather.dryness > 0.6 && b.kind !== 'mint')
          rows.push('<p><b>The land is dry. In a strong wind, sparks will travel.</b></p>');
      }
      if (b.kind === 'furnace' && b.lit > 0.3) rows.push('<p>Homes within 9 paces burn half the wood.</p>');
      if (b.kind === 'smithy')
        rows.push(
          `<p>${g.sharp > 0 ? 'Tools are keen: all work goes <b>20%</b> faster.' : b.lack ? '<b>Waiting for iron.</b>' : 'The forge is cold.'} Uses about 1 iron a day.</p>`,
        );
      if (b.kind === 'earthpit')
        rows.push(
          `<div class="line"><span>Earth ready to use</span><b>${g.earth}</b></div><p>${b.stuck === 'flood' ? '<b>Under water. Nobody can dig.</b>' : b.stuck ? '<b>Frozen too hard to dig.</b>' : b.full ? 'The heap is high enough. The digging goes on when you use some.' : !g.assigned(b) ? '<b>Nobody digs here.</b>' : g.earthShort ? `Levelling still lacks <b>${g.earthShort}</b>.` : 'Adds 5 to 8 a day, for levees and levelling in Ground.'}</p>`,
        );
      if (b.kind === 'claypit')
        rows.push(
          `<p>${b.stuck === 'flood' ? '<b>Under water. The flood is leaving fresh clay.</b>' : b.stuck ? '<b>Frozen too hard to dig.</b>' : b.mud > 0.3 ? 'Floods have left it rich in clay.' : 'Good digging.'}</p>`,
        );
      if (b.kind === 'mine' || b.kind === 'colliery')
        rows.push(
          `<div class="line"><span>Water in the shaft</span><b>${Math.round((b.water || 0) * 100)}%</b></div>${meter(b.water || 0, '#8fd3e8')}<p>${(b.water || 0) > 0.6 ? '<b>Flooded. The crew is bailing.</b>' : `Dry enough to dig, and to shelter <b>${d.refuge}</b> from any storm but a flood.`}</p>`,
        );
      if (b.kind === 'sawmill')
        rows.push(
          `<p>${b.stuck === 'flood' ? '<b>The river is too high for the wheel.</b>' : b.stuck === 'frost' ? '<b>The wheel is iced up.</b>' : b.stuck === 'low' ? '<b>Too little water to turn the wheel.</b>' : b.stuck === 'dry' ? '<b>No stream on the side its wheel faces.</b> Turn it, or drive it by a shaft.' : !g.assigned(b) ? '<b>No sawyer.</b>' : `The wheel turns: <b>${Math.round(g.sawing * 100)}%</b> more wood from every tree.`}</p>`,
        );
      if (b.kind === 'granary') rows.push(`<p>Keeps <b>${d.keeps * (1 + (b.lv || 0))}</b> food dry and slow to spoil.</p>`);
      if (b.kind === 'glass')
        rows.push(
          `<div class="line"><span>Growing</span><b>${Math.round((b.power || 0) * 100)}%</b></div>${meter(b.power || 0)}<p>${b.roof < 0.5 ? '<b>Broken panes let the cold in.</b>' : g.weather.now.cloud > 0.6 ? 'It wants sun.' : 'Warm and green inside.'}</p>`,
        );
      if (b.kind === 'rod')
        rows.push(
          `<p>Guards everything within 18 paces.${g.stats.rod ? ` The rods have taken <b>${g.stats.rod}</b> strikes.` : ''}</p>`,
        );
      if (b.kind === 'guard') {
        const S = g.people.filter(p => p.job === b.id),
          k = S.length ? S.reduce((s, p) => s + (p.drill || 0), 0) / S.length : 0;
        rows.push(
          `<div class="line"><span>Drill</span><b>${Math.round(k * 100)}%</b></div>${meter(k, '#f0c457')}<p>${S.length ? 'They walk the bounds by day, and wake for any raid.' : '<b>The hall is empty.</b>'}</p>`,
        );
      }
      if (b.kind === 'tower' || b.kind === 'ballista') {
        const k = aim(g.weather.now, g.isNight);
        rows.push(
          `<div class="line"><span>Aim in this weather</span><b>${Math.round(k * 100)}%</b></div>${meter(k)}<p>${!g.assigned(b) ? '<b>Nobody is on watch.</b>' : b.kind === 'ballista' ? (g.weather.now.wind > 60 || g.weather.now.rain > 0.6 ? '<b>Too wet or windy to shoot.</b>' : 'Reaches 26 paces.') : 'Reaches 15 paces. Raiders are seen most of a day off.'}</p>`,
        );
      }
      if (b.kind === 'armoury')
        rows.push(
          `<p>${b.full ? 'Every guard is armed.' : b.lack ? `<b>Waiting for ${b.lack}.</b>` : g.assigned(b) ? 'The hammers ring.' : '<b>No armourer.</b>'} <b>${Math.floor(g.arms)}</b> sets ready.</p>`,
        );
      if (WALLS.includes(b.kind)) rows.push('<p>Your folk pass through the gates. Raiders have to break it or walk round.</p>');
      if (d.house && warmOf(b))
        rows.push(
          `<p>${d.warm ? 'Thick walls' : 'Shared walls'}: its people burn <b>${Math.round(warmOf(b) * b.wall * 100)}%</b> less wood.</p>`,
        );
      if (mates(b))
        rows.push(
          `<p>Joined to the building${mates(b) > 1 ? 's on both sides' : ' beside it'}. The row ${d.house ? 'keeps warmer and ' : ''}stands firmer in wind, but fire crosses from one to the next.</p>`,
        );
    }
    if (b.kind === 'hearth') rows.push('<p>Folk with nowhere drier to go shelter here. The bell calls everyone in.</p>');
    if (d.resist < 200 && b.kind !== 'bridge')
      rows.push(
        `<p>Stands wind to <b>${resist(b)} km/h</b>${b.kind === 'mill' && !b.furl ? `, or <b>${resist({ ...b, furl: true })}</b> with sails furled` : ''}${hailproof(b) < 9 ? `, hail to <b>${hailproof(b)} cm</b>` : ''}. Trees upwind here cut the wind by <b>${Math.round(g.shelterAt(c.x, c.z) * 100)}%</b>.</p>`,
      );
    const r = g.floodRisk(b);
    if (r !== null && !['bridge', 'dam', 'seawall', 'link'].includes(b.kind) && b.kind !== 'sluice')
      rows.push(
        `<p>${b.stilts ? 'Raised above most floods.' : r > 0.9 ? 'Floods here in most wet years.' : r > 0.6 ? 'A big flood would reach it.' : r > 0.3 ? 'Only a great flood would reach it.' : 'High and dry.'}</p>`,
      );
    const crew =
      d.slots && b.prog >= 1
        ? `<div class="panel line"><span>Crew (${g.assigned(b)} at it)</span><div class="step"><button data-act="less" aria-label="Fewer">−</button><b>${b.want}/${crewOf(b)}</b><button data-act="more" aria-label="More">+</button></div></div>${b.want ? `<div class="panel"><button class="switch" data-act="top" aria-pressed="${!!b.top}">Fill this before anything else</button>${g.assigned(b) < b.want ? `<p>${g.whyEmpty(b)}</p>` : ''}</div>` : ''}`
        : '';
    const up = [];
    const U = (k, n, can) => up.push(`<button class="btn" data-act="up" data-k="${k}" ${can ? '' : 'disabled'}>${n}</button>`);
    if (b.kind === 'lumber' && b.prog >= 1)
      U('replant', b.replant === false ? 'Plant new trees again' : 'Stop planting new trees', true);
    if (g.canRise(b)) {
      const c = floorCost(b),
        gain = d.house ? `room for ${d.house} more` : d.cap ? `holds ${d.cap} more` : 'one more worker';
      U(
        'floor',
        `${['quarry', 'claypit', 'earthpit'].includes(b.kind) ? 'Dig another terrace' : b.kind === 'mine' || b.kind === 'colliery' ? 'Dig a deeper gallery' : DEEP.includes(b.kind) ? 'Build a bigger fire' : 'Add a floor'}, ${gain}${cost(c, g.res)}`,
        g.afford(c),
      );
    }
    if (d.house && b.prog >= 1 && g.known.coin) up.push(this.rentLines(b));
    if (d.house && b.prog >= 1) rows.push(`<p>Room for <b>${rooms(b, 'house')}</b>${b.lv ? ` on ${b.lv + 1} floors` : ''}.</p>`);
    if (b.prog >= 1) {
      if (g.known.stilts && !b.stilts && !FLAT.includes(b.kind) && !['mill', 'turf', 'raft', 'hall'].includes(b.kind))
        U('stilts', 'Raise on stilts, 14 wood', g.res.wood >= 14);
      if (g.era >= 1 && !b.foot && !FLAT.includes(b.kind) && !['tent', 'raft'].includes(b.kind))
        U('foot', 'Stone footings against scour, 12 stone', g.res.stone >= 12);
      if (g.known.brace && !b.brace && (!FLAT.includes(b.kind) || b.kind === 'sky'))
        U('brace', 'Rope the roof, 8 wood 2 stone', g.res.wood >= 8 && g.res.stone >= 2);
      if (g.count('smithy') && !b.strap && !FLAT.includes(b.kind) && b.kind !== 'tent')
        U('strap', 'Iron straps: 26 km/h more wind, thicker hail, 5 iron', g.res.iron >= 5);
      if (g.known.mats && b.kind === 'field' && !b.mats) {
        U('mats', 'Hail mats, 4 cloth', g.res.cloth >= 4);
        if (g.bare.length > 1) up.push(this.matButton());
      }
      if (g.era >= 1 && holds(b.kind)) {
        const L = near(g, b),
          can = L.filter(e => !e.f.why).slice(0, 3),
          mine = linksOf(g, b);
        for (const l of mine)
          up.push(
            `<p>A bridge room ${l.prog < 1 ? 'is being built' : 'joins it'} to the ${BUILD[g.byId(l.a === b.id ? l.b : l.a)?.kind]?.name.toLowerCase() || 'next house'}.</p>`,
          );
        for (const e of can)
          up.push(
            `<button class="btn" data-act="span" data-k="${e.b.id}" ${g.afford(g.costOf('link')) ? '' : 'disabled'}>Bridge room ${e.f.rot ? (e.b.z < b.z ? 'north' : 'south') : e.b.x < b.x ? 'west' : 'east'} to the ${BUILD[e.b.kind].name.toLowerCase()}, ${e.f.gap} pace${e.f.gap > 1 ? 's' : ''}${cost(g.costOf('link'), g.res)}</button>`,
          );
        if (!can.length && !mine.length)
          up.push(
            `<p>${L.length ? `No bridge room to the ${BUILD[L[0].b.kind].name.toLowerCase()} yet: ${L[0].f.why}.` : `A bridge room can join it to another home up to ${FAR} paces away. Both need two floors.`}</p>`,
          );
      }
      if (b.mats) {
        U('unmat', 'Take off the hail mats, 4 cloth back', true);
        const n = g.matted.length;
        if (n > 1) up.push(`<button class="btn" data-act="unmatall">Take them off all ${n} fields, ${n * 4} cloth back</button>`);
      }
    }
    if (
      b.prog >= 1 &&
      ![
        'link',
        'bridge',
        'sluice',
        'mine',
        'colliery',
        'hearth',
        'rod',
        'well',
        'cistern',
        'cellar',
        'dam',
        'seawall',
        'memorial',
        ...WALLS,
      ].includes(b.kind)
    ) {
      const q = g.shadeOn(b),
        hot = g.weather.now.temp > 28;
      if (hot || q > 0.15)
        rows.push(
          `<p>${q > 0.15 ? `Trees shade it, taking up to <b>${Math.max(1, Math.round((d.house ? 3 : 6) * q))}°</b> off the heat.` : 'No trees shade it from this heat. Plant some with Ground.'}</p>`,
        );
    }
    if (b.kind !== 'link' && b.kind !== 'bridge' && b.kind !== 'dam' && g.slideRisk(b) > 0.45)
      rows.push(`<p><b>A bare slope stands over it.</b> Plant trees there with Ground, or long rain may bring it down.</p>`);
    if (b.kind === 'sluice' && b.prog >= 1)
      up.push(
        `<div class="kin">${[
          ['', 'By itself'],
          ['shut', 'Keep shut'],
          ['open', 'Keep open'],
        ]
          .map(
            ([k, n]) => `<button class="chip" data-act="gate" data-k="${k}" aria-pressed="${(b.mode || '') === k}">${n}</button>`,
          )
          .join('')}</div>`,
      );
    if (b.kind === 'dam' && b.prog >= 1) {
      if (b.gap)
        up.push(
          `<button class="btn go" data-act="redam" ${g.afford(REBUILD) ? '' : 'disabled'}>Close the gap${cost(REBUILD, g.res)}</button>`,
        );
      else {
        up.push(
          `<p>Gates</p><div class="kin">${[
            ['', 'Let the keeper judge'],
            ['open', 'Open'],
            ['shut', 'Shut'],
          ]
            .map(
              ([k, n]) =>
                `<button class="chip" data-act="gate" data-k="${k}" aria-pressed="${(b.mode || '') === k}">${n}</button>`,
            )
            .join('')}</div>`,
        );
        if (!b.apron) U('apron', 'Stone apron: water over the top does a third of the harm, 40 stone', g.res.stone >= 40);
      }
    }
    if (b.kind === 'harbour' && b.prog >= 1)
      up.push(`<button class="switch" data-act="bold" aria-pressed="${!!b.bold}">Put out even when a storm is forecast</button>`);
    if (GIVES[b.kind] && !['engine', 'dam', 'wheel'].includes(b.kind) && b.prog >= 1 && g.known.gears)
      up.push(
        `<button class="btn" data-act="gear">${b.ungeared ? 'Grind grain again' : 'Stop grinding, all power to the shaft'}</button>`,
      );
    if (b.kind === 'field' && b.prog >= 1)
      up.push(`<button class="btn" data-act="fallow">${b.rest ? 'Sow it again now' : 'Rest it under clover'}</button>`);
    if (b.kind === 'fold' && b.prog >= 1) {
      const B = BEASTS[b.beast || 'sheep'],
        n = b.beast === 'cattle' ? 1 : 2,
        c = { food: Math.round(B.meat * n * 1.5) };
      up.push(
        `<button class="btn" data-act="buyherd" ${b.herd < B.max && g.res.food >= c.food ? '' : 'disabled'}>Bring in ${n} more${cost(c, g.res)}</button><button class="btn" data-act="cull" ${b.herd ? '' : 'disabled'}>Slaughter ${n} for ${n * B.meat} food</button><p>Swap the animals for 12 food</p><div class="kin">${Object.keys(
          BEASTS,
        )
          .map(
            k =>
              `<button class="chip" data-act="swapherd" data-k="${k}" aria-pressed="${k === (b.beast || 'sheep')}">${BEASTS[k].name}</button>`,
          )
          .join('')}</div>`,
      );
    }
    return [
      d.name,
      `<div class="panel">${rows.join('')}</div>${(b.kind === 'station' || b.kind === 'telegraph') && b.prog >= 1 ? this.lineRows(b) : ''}${crew}${up.length ? `<div class="panel">${up.join('')}</div>` : ''}${b.kind === 'hearth' ? '' : `<div class="row">${b.prog < 1 || b.hp < 0.98 ? `<button class="btn ${b.first ? 'go' : ''}" data-act="first" aria-pressed="${!!b.first}">${b.first ? 'Doing this first' : b.prog < 1 ? 'Build this first' : 'Mend this first'}</button>` : ''}${faces(b.kind) || WALLS.includes(b.kind) ? `<button class="btn" data-act="turn">${icon('turn')}Turn</button>` : ''}<button class="btn" data-act="raze">${this.sure === b.id ? 'Tap again to confirm' : b.prog < 1 ? 'Cancel, full refund' : 'Take down'}</button></div>`}`,
    ];
  }

  foldLines(b) {
    const g = this.g,
      B = BEASTS[b.beast || 'sheep'],
      h = b.herd ?? B.start,
      near = g.fields.filter(f => Math.hypot(f.x - b.x, f.z - b.z) < 13).length;
    return `<div class="line"><span>${B.name}</span><b>${h} of ${B.max}</b></div>${meter(h / B.max)}<div class="line"><span>Grass</span><b>${Math.round((b.grass ?? 0.8) * 100)}%</b></div>${meter(b.grass ?? 0.8, '#79b04a')}<div class="line"><span>Hay in the loft</span><b>${(b.hay ?? 1).toFixed(1)} days</b></div>${meter((b.hay ?? 1) / HAY, '#f0c457')}<p>${!h ? 'The fold stands empty.' : b.how === 'hunger' ? '<b>They are starving.</b>' : b.penned ? 'Brought in under the shed.' : b.how === 'hay' ? 'Living on hay.' : b.how === 'grain' ? 'Out of hay, so they are eating your grain.' : 'Out at grass.'}${b.dry > 0.5 ? ' <b>They have no water.</b> A well, a cistern or the river must be close.' : ''} ${B.note}</p><p>${near ? `Manure goes to <b>${near}</b> field${near > 1 ? 's' : ''} nearby.` : 'No field is near enough for the manure.'}${g.assigned(b) ? '' : ' <b>Nobody tends them:</b> no milk, wool or hay, and nobody to bring them in.'}</p>`;
  }
  /** Children, workers and the old, decade by decade. */
  census() {
    const g = this.g,
      t = g.t,
      n = { child: 0, adult: 0, elder: 0 },
      bins = Array(9).fill(0);
    for (const p of g.people) {
      const a = ageOf(p, t);
      n[a < GROWN ? 'child' : a < OLD ? 'adult' : 'elder']++;
      bins[Math.min(8, Math.floor(a / 10))]++;
    }
    const top = Math.max(1, ...bins),
      y = (g.stats.census || []).find(e => e.y === yearOf(t)) || { born: 0, died: 0, came: 0 };
    return `<div class="panel"><h3>People</h3><div class="ages" role="img" aria-label="People by age: ${bins.map((b, k) => `${b} aged ${k * 10}${k === 8 ? ' and over' : ` to ${k * 10 + 9}`}`).join(', ')}">${bins.map((b, k) => `<div><b>${b || ''}</b><i style="height:${Math.round((b / top) * 44)}px"></i><span>${k * 10}${k === 8 ? '+' : ''}</span></div>`).join('')}</div>
      <p><b>${n.child}</b> children, <b>${n.adult}</b> grown, <b>${n.elder}</b> old. This year ${y.born} born, ${y.came} came, ${y.died} died${y.left ? `, ${y.left} left` : ''}.</p><div class="row"><button class="btn" data-act="births">Births</button><button class="btn" data-act="folk">Everyone</button></div></div>`;
  }
  /** How many the envoy is to ask for. */
  asking() {
    return clamp(this.askFor || 4, 1, Math.max(1, mostCalled(this.g)));
  }
  /** Send someone out to ask people to come and live here. */
  vInvite() {
    const g = this.g,
      R = this.app.realm,
      n = this.asking(),
      most = mostCalled(g),
      f = fame(g),
      list = a => a.join(', ').replace(/, ([^,]*)$/, ' and $1'),
      out = g.caravans.find(c => c.call),
      word = a =>
        a > 0.75
          ? 'Most would come'
          : a > 0.5
            ? 'About half would come'
            : a > 0.28
              ? 'A few would come'
              : 'Hardly anyone would come',
      row = (id, name, text, far) => {
        const why = cannotCall(g, id, n);
        return `<div class="panel"><div class="line"><h3>${esc(name)}</h3><b>${far}</b></div><p>${text}</p><p><b>${word(appeal(g, R, id))}</b>, from what they have heard.</p><button class="btn ${why ? '' : 'go'}" data-act="call" data-k="${id}" ${why ? 'disabled' : ''}>${why || `Send someone to ask ${n}`}</button></div>`;
      };
    return [
      'Invite people',
      `${out ? `<div class="panel"><div class="line"><span><b>${esc(out.call.who)}</b>, to ${esc((out.far || whither(g, out.to)).name)}</span><b>${out.phase === 'out' ? 'Setting out' : out.phase === 'home' ? 'Nearly home' : `Back ${hours(Math.max(0.05, out.back - g.t))}`}</b></div></div>` : ''}
      <div class="panel"><p>One of your people walks there, tells of life here, and brings back whoever says yes.</p><div class="line"><span>Ask for</span><div class="step"><button data-act="asknum" data-n="-1" aria-label="Ask for fewer" ${n <= 1 ? 'disabled' : ''}>−</button><b>${n}</b><button data-act="asknum" data-n="1" aria-label="Ask for more" ${n >= most ? 'disabled' : ''}>+</button></div></div><div class="line"><span>Food for the road</span>${cost(callCost(n), g.res)}</div><div class="line"><span>Empty homes for</span><b>${Math.max(0, g.housing - g.pop)}</b></div></div>
      <div class="panel"><h3>What people hear of you</h3>${meter(f.v, '#a5d66a')}<p>${f.good.length ? `They like ${list(f.good)}. ` : ''}${f.bad.length ? `They are put off by ${list(f.bad)}.` : ''}</p></div>
      ${g.folk
        .filter(q => !q.gone)
        .map(q => {
          const V = R.village(q.id),
            W = whither(g, q.id);
          return row(q.id, W.name, `${V.pop} people. ${MOOD[V.mood]} ${plentyWord(V.plenty)}`, `${days(W.days)} there and back`);
        })
        .join('')}
      ${row('far', 'Distant lands', 'Families past the neighbours, whose harvests failed or whose wells ran dry. A longer walk, and nobody nearby is the poorer for it.', '2 to 5 days')}
      <button class="btn" data-act="people">Back to the tribe</button>`,
    ];
  }
  /** Births year by year, what helps them and what holds them back. */
  vBirths() {
    const g = this.g,
      R = this.app.realm,
      t = g.t,
      L = g.stats.census || [],
      now = yearOf(t),
      lot = g.lot,
      c = cradle(g.people, lot),
      kids = g.people.filter(p => !grown(p, t)).length,
      show = L.slice(-14),
      top = Math.max(4, ...show.map(e => birthRate(e) ?? 0)),
      at = show.find(e => e.y === this.birthAt) || show.at(-1),
      say = v => (v === null ? 'not counted' : v < 10 ? v.toFixed(1) : Math.round(v)),
      cell = v => (v === null ? '–' : v < 10 ? v.toFixed(1) : Math.round(v)),
      why = {
        room: 'The homes are packed, with no space for another cradle. <b>Build homes.</b>',
        food: 'Food is too short to raise children. <b>Store at least 3 days of it.</b>',
        spirit: 'People have too little hope to start a family. <b>Lift their spirits above 42.</b>',
      },
      held = [
        [c.able, 'Could have a child now'],
        [c.nursing, 'Have a baby to raise first'],
        [c.full, 'Have four children at home'],
        [c.away, 'One of them is on the road'],
        [c.unwell, 'One of them is hurt or sick'],
        [c.old, 'Past the age for it'],
      ].filter(q => q[0]),
      rate = birthRate(L.find(e => e.y === now)),
      others = R.towns.filter(T => T.id !== R.here && T.snap);
    return [
      'Births',
      `<div class="panel"><div class="line"><span>Births for every 100 people, this year</span><b>${rate === null ? 'Too soon to say' : say(rate)}</b></div><div class="line"><span>Children now</span><b>${kids} of ${g.pop}</b></div><div class="line"><span>Expected in the next year</span><b>${c.stop.length ? 'None' : `About ${Math.round(c.hope)}`}</b></div>${c.stop.map(k => `<p>${why[k]}</p>`).join('')}<p>About ${EVEN} for every 100 make up for those who die of old age. Below that, a village needs newcomers to hold its size.${g.pop > g.housing ? ' <b>Families are sleeping two to a bed.</b>' : ''}</p></div>
      <div class="panel"><h3>Help for families</h3><div class="line"><span>Midwife</span><b>${lot.care > 1.49 ? 'For everyone' : lot.care > 1 ? 'Too few' : g.count('midwife') ? 'Nobody at work' : 'None'}</b></div><div class="line"><span>Children minded by day</span><b>${Math.round(lot.ease * 100)}%</b></div>${lot.care > 1.49 && lot.ease > 0.99 ? '' : "<p>A midwife's house and a children's house, both under Folk in Build, bring children sooner.</p>"}</div>
      <div class="panel"><h3>Births for every 100 people, by year</h3>${
        show.length
          ? `<p aria-live="polite">Year ${at.y + 1}${at.y === now ? ', so far' : ''}: <b>${say(birthRate(at))}</b> for every 100. ${at.born} born, ${at.died} died.</p><div class="births" role="group" aria-label="Births by year">${show.map(e => `<button data-act="birthyear" data-k="${e.y}" aria-pressed="${e === at}" aria-label="Year ${e.y + 1}: ${say(birthRate(e))} births for every 100 people"><i style="height:${Math.round(((birthRate(e) ?? 0) / top) * 84)}px"></i><span>${e.y + 1}</span></button>`).join('')}</div>`
          : '<p>The first year has only begun.</p>'
      }</div>
      <div class="panel"><h3>Couples</h3><div class="line"><span>Sharing a hearth</span><b>${c.pairs}</b></div>${held.map(([n, k]) => `<div class="line"><span>${k}</span><b>${n}</b></div>`).join('')}<div class="line"><span>Of an age to pair, and single</span><b>${c.single}</b></div></div>
      ${
        g.babies?.length
          ? `<div class="panel"><h3>Born lately</h3>${g.babies
              .map(b => {
                const p = g.people.find(q => q.id === b.id && q.name === b.name),
                  text = `<b>${esc(b.name)}</b><small> to ${esc(b.par.join(' and '))}, ${dateOf(b.t, g.weather.flip)}</small>`;
                return p
                  ? `<button class="need plain" data-act="person" data-i="${p.id}"><span>${text}</span>${icon('arrow')}</button>`
                  : `<div class="line"><span>${text}</span></div>`;
              })
              .join('')}</div>`
          : ''
      }
      ${
        L.length
          ? `<div class="panel"><h3>Year by year</h3><table class="years"><thead><tr><th>Year</th><th>Per 100</th><th>Born</th><th>Died</th><th>Came</th><th>Left</th></tr></thead><tbody>${[
              ...L,
            ]
              .reverse()
              .map(
                e =>
                  `<tr><th scope="row">${e.y + 1}${e.y === now ? ' so far' : ''}</th><td>${cell(birthRate(e))}</td><td>${e.born}</td><td>${e.died}</td><td>${e.came}</td><td>${e.left || 0}</td></tr>`,
              )
              .join('')}</tbody></table></div>`
          : ''
      }
      ${others.length ? `<div class="panel"><h3>Your other settlements, this year</h3>${others.map(T => ((e, r) => `<div class="line"><span>${esc(T.name)}<small> ${e?.born || 0} born, ${e?.died || 0} died</small></span><b>${r === null ? 'Too soon to say' : `${cell(r)} per 100`}</b></div>`)(...(e => [e, birthRate(e)])((T.snap.stats.census || []).find(e => e.y === yearOf(T.t))))).join('')}</div>` : ''}
      <button class="btn" data-act="people">Back to the tribe</button>`,
    ];
  }
  role(p) {
    const g = this.g,
      t = g.t,
      b = p.job && g.byId(p.job),
      s = stage(p, t);
    return s === 'baby'
      ? 'Baby'
      : s === 'child'
        ? 'Child'
        : p.trip
          ? 'On the road'
          : b
            ? BUILD[b.kind].name
            : s === 'elder'
              ? 'Elder'
              : 'Free hands';
  }
  vFolk() {
    const g = this.g,
      t = g.t,
      F = {
        All: () => true,
        Free: p => !p.job && !p.trip && grown(p, t),
        Children: p => !grown(p, t),
        Old: p => old(p, t),
        Hurt: p => p.hp < 0.7,
        Sick: p => p.sick > 0,
        Masters: p => (best(p)?.[1] || 0) > 0.85,
      },
      f = F[this.who] ? this.who : 'All';
    const L = g.people.filter(F[f]).sort((a, b) => a.born - b.born),
      show = this.whoAll === f ? L : L.slice(0, 60);
    return [
      'Everyone',
      `<div class="tabs" role="group" aria-label="Who to show">${Object.keys(F)
        .map(k => `<button data-act="who" data-k="${k}" aria-pressed="${k === f}">${k}</button>`)
        .join('')}</div><div class="panel folk">${
        show
          .map(p => {
            const b = best(p);
            return `<button class="need plain" data-act="person" data-i="${p.id}"><span><b>${esc(called(p))}</b> ${Math.floor(ageOf(p, t))}<small>${this.role(p)}${b && b[1] > 0.25 ? `, ${skillWord(b[1]).toLowerCase()} in ${TRADES[b[0]].toLowerCase()}` : ''}</small></span>${p.hp < 0.7 ? `<em>${Math.round(p.hp * 100)}%</em>` : ''}${icon('arrow')}</button>`;
          })
          .join('') || '<p>Nobody.</p>'
      }${L.length > show.length ? `<button class="btn" data-act="whoall">Show all ${L.length}</button>` : ''}</div>`,
    ];
  }
  vPerson() {
    const p = this.data,
      g = this.g,
      t = g.t;
    if (!g.people.includes(p)) {
      setTimeout(() => this.close());
      return ['', ''];
    }
    const b = p.job && g.byId(p.job),
      age = ageOf(p, t),
      s = stage(p, t),
      T = TRAITS[p.trait],
      by = n => g.people.find(q => q.name === n),
      link = n => {
        const q = by(n);
        return q
          ? `<button class="chip" data-act="person" data-i="${q.id}">${esc(n)}, ${Math.floor(ageOf(q, t))}</button>`
          : `<span class="chip off">${esc(n)}</span>`;
      };
    const kids = childrenOf(p, g.people),
      sibs = p.par ? g.people.filter(q => q !== p && q.par?.some(n => p.par.includes(n))) : [],
      sk = Object.entries(p.skill || {})
        .filter(e => e[1] > 0.02)
        .sort((x, y) => y[1] - x[1]);
    const doing = p.swept
      ? '<b>In the water!</b>'
      : p.goal?.act === 'perch'
        ? '<b>Cut off from every roof, and keeping to high ground.</b>'
        : p.at === 'fight'
          ? '<b>Fighting.</b>'
          : p.sea
            ? '<b>Out at sea.</b>'
            : p.trip
              ? (c => (c?.war ? 'On the march.' : c?.call ? 'Asking people to come and live here.' : 'Carrying goods.'))(
                  g.caravans.find(c => c.id === p.trip),
                )
              : s === 'baby'
                ? 'Too small to leave the house.'
                : p.visit
                  ? p.visit.role === 'sell'
                    ? `Selling ${WARE_NAME[p.visit.ware]} at the market.`
                    : `At the market, looking for ${WARE_NAME[p.visit.wish]}.`
                  : p.at === 'rest'
                    ? 'Resting in the shade until the heat eases.'
                    : s === 'child'
                      ? p.inside
                        ? 'Kept indoors.'
                        : 'Playing near the fire.'
                      : b
                        ? `Works at the ${BUILD[b.kind].name.toLowerCase()}, worth <b>${worth(p, b.kind, t).toFixed(1)}</b> plain hands.`
                        : 'Free to build, dig and forage.';
    const kinds = [...new Set(g.buildings.filter(q => q.prog >= 1 && BUILD[q.kind].slots).map(q => q.kind))];
    return [
      `${esc(called(p))}, ${Math.floor(age)}`,
      `<div class="panel"><p>${doing}${p.home ? '' : ' Has no home yet.'}${p.sick > 0 ? ' <b>Sick with fever, and kept in bed.</b>' : ''}</p><div class="line"><span>Health</span><b>${Math.round(p.hp * 100)}%</b></div>${meter(p.hp, p.hp < 0.5 ? '#ff5b3d' : '')}${g.known.coin && grown(p, t) ? `<div class="line"><span>Purse</span><b>${Math.floor(p.purse || 0)} coins</b></div>${g.rents && p.home && g.byId(p.home) ? `<div class="line"><span>Rent</span><b>${rentOf(g, g.byId(p.home))} a day${p.owe > 0.3 ? ', cannot pay' : ''}</b></div>` : ''}` : ''}${T ? `<p><b>${T.name}.</b> ${T.text}.</p>` : ''}${s === 'elder' ? '<p>Too old for hard work, but remembers much. The old bring lore.</p>' : ''}</div>
      ${sk.length ? `<div class="panel"><h3>Trades</h3>${sk.map(([k, v]) => `<div class="line"><span>${TRADES[k]}</span><b>${skillWord(v)}</b></div>${meter(v, '#f0c457')}`).join('')}</div>` : ''}
      ${p.mate || p.par || kids.length ? `<div class="panel"><h3>Family</h3>${p.mate ? `<div class="kin"><span>Partner</span>${link(p.mate)}</div>` : ''}${p.par ? `<div class="kin"><span>Parents</span>${p.par.map(link).join('')}</div>` : ''}${sibs.length ? `<div class="kin"><span>Siblings</span>${sibs.map(q => link(q.name)).join('')}</div>` : ''}${kids.length ? `<div class="kin"><span>Children</span>${kids.map(q => link(q.name)).join('')}</div>` : ''}</div>` : ''}
      ${grown(p, t) && !p.trip ? `<div class="panel"><h3>Work</h3><div class="kin"><button class="chip" data-act="setjob" data-k="" aria-pressed="${!b}">Free hands</button>${kinds.map(k => `<button class="chip" data-act="setjob" data-k="${k}" aria-pressed="${b?.kind === k}">${BUILD[k].name}</button>`).join('')}</div><p>If a place is full, whoever is least good at it steps aside.</p></div>` : ''}
      <div class="panel"><h3>Story</h3><div class="logs">${(p.log || []).map(([d, x]) => `<div><span>Year ${yearOf(d) + 1}</span>${esc(x)}</div>`).join('') || '<p>Not much yet.</p>'}</div></div>
      <div class="row"><button class="btn" data-act="folk">Everyone</button></div>`,
    ];
  }

  // ---------------------------------------------------------------- settlements
  vTowns() {
    const R = this.app.realm,
      g = this.g;
    this.mapSel ||= [...R.home.cell];
    this.mapAt ||= { x: R.home.cell[0], z: R.home.cell[1] };
    const row = T => {
      const v = R.view(T),
        here = T.id === R.here,
        sky = v.now,
        bits = [`${v.pop} people, homes for ${v.housing}`, `${Math.floor(v.res.food)} food, ${Math.floor(v.res.wood)} wood`],
        news = T.news?.[0];
      return `<div class="panel town"><div class="line"><h3>${esc(T.name)}</h3><b>${here ? 'You are here' : `${days(R.home ? R.gap(R.home, T) : T.days)} away`}</b></div><p>${SITES[siteOf(T.seed)].name}, ${latText(latOf(T.seed)).toLowerCase()}. ${bits.join('. ')}.</p>
        <div class="line sky">${icon(this.skyIcon(sky, v.gust))}<span><b>${Math.round(sky.temp)}°</b> ${Math.round(v.gust / 5) * 5} km/h${v.hurt ? `, <b>${v.hurt} to mend</b>` : ''}</span></div>
        ${!here && news && g.t - news.t < 12 ? `<p class="news ${news.tone}">Day ${Math.floor(news.t)}: ${esc(news.text)}</p>` : ''}
        ${here ? '' : `<div class="row"><button class="btn go" data-act="visit" data-k="${T.id}">Go there</button><button class="btn" data-act="carry" data-k="${T.id}">Send or fetch</button></div>`}</div>`;
    };
    const road = [
      ...R.scouts.map(s => [`Scouts, ${s.people.map(p => p.name).join(' and ')}`, s.at]),
      ...R.parties.map(p => [`${p.people.length} settlers to ${p.name}`, p.at]),
      ...R.loads.map(l => [
        `${
          l.people
            ? l.people.length + ' people'
            : Object.entries(l.res)
                .map(([k, n]) => `${n} ${k}`)
                .join()
        } to ${R.town(l.to)?.name || 'home'}`,
        l.at,
      ]),
    ];
    return [
      R.towns.length > 1 ? `${R.towns.length} settlements, ${R.pop} people` : 'The world',
      `<div class="atlas"><canvas id="globe" role="img" aria-label="Map of the known world. Drag to move, tap a land to choose it."></canvas><div class="mapkeys"><button class="btn" data-act="mapzoom" aria-label="${this.mapWide ? 'Closer' : 'Wider'}">${this.mapWide ? '+' : '−'}</button><button class="btn" data-act="maphome" aria-label="Back to this settlement">${icon('home')}</button></div></div>
      ${this.vLand(...this.mapSel)}
      ${road.length ? `<div class="panel"><h3>On the road</h3>${road.map(([k, at]) => `<div class="line"><span>${esc(k)}</span><b>${hours(Math.max(0.02, at - g.t))}</b></div>`).join('')}</div>` : ''}
      ${R.towns.map(row).join('')}${FOLK.filter(f => R.knows(...SEATS[f.id]) && R.village(f.id))
        .map(
          f =>
            `<div class="panel town"><div class="line"><h3>${f.name}</h3><b>${days(whither(g, f.id).days)} away</b></div><p>Neighbours. ${f.kind}.</p>${this.folkLine(R.village(f.id))}<div class="row"><button class="btn" data-act="seefolk" data-k="${f.id}">Look at ${f.name}</button><button class="btn" data-act="totrade">Trade</button><button class="btn" data-act="invite">Invite</button></div></div>`,
        )
        .join('')}`,
    ];
  }
  /** The land chosen on the map: what is known of it and what can be done there. */
  vLand(cx, cz) {
    const R = this.app.realm,
      G = R.globe,
      L = G.land(cx, cz),
      lat = latText(L.lat),
      T = R.at(cx, cz),
      look = R.knows(cx, cz) ? `<button class="btn" data-act="flyto">Look there</button>` : '';
    if (!R.knows(cx, cz)) {
      if (!R.edge(cx, cz))
        return `<div class="panel land"><h3>Unknown</h3><p>${lat}. Far beyond anything your people have seen. Chart the lands between first.</p></div>`;
      const why = R.cannotScout(cx, cz),
        hint = {
          sea: 'There is salt on the wind from that side. Scouts will need a boat.',
          range: 'Peaks stand above the cloud there. It will be a hard climb.',
          ice: 'The sky glows white over it at night. They must dress for the cold.',
          valley:
            L.site === 3
              ? 'Dust comes from that side.'
              : L.site === 4
                ? 'Flocks of birds rise from it, as over a great wood.'
                : 'Rain clouds pass over it, and wild geese.',
        }[L.kind];
      return `<div class="panel land"><div class="line"><h3>Unknown land</h3><b>${lat}</b></div><p>${hint}</p><div class="line"><span>There and back</span><b>${days(R.scoutDays(cx, cz))}</b></div>${cost(R.scoutCost(cx, cz), this.g.res)}<button class="btn go" data-act="scout" ${why ? 'disabled' : ''}>${why || 'Send two scouts'}</button></div>`;
    }
    const c = G.climate(L),
      M = MARKS[L.mark],
      wild = `<p>${WILDS[L.wild].say.replace(/^./, q => q.toUpperCase())}.</p>${M ? `<p><b>${M[0]}.</b> ${M[1]}</p>` : ''}`,
      say = `${c.word}, about ${c.mean}° over the year.`,
      seas = L.lat < 0 ? ' Its seasons run opposite to the north.' : '';
    if (T)
      return T.id === R.here
        ? `<div class="panel land"><div class="line"><h3>${esc(T.name)}</h3><b>${lat}</b></div><p>${say} Drag the map to see more, and tap a clouded land beside a known one to send scouts.</p></div>`
        : `<div class="panel land"><div class="line"><h3>${esc(T.name)}</h3><b>${lat}</b></div><p>${say}${seas}</p><div class="row"><button class="btn go" data-act="visit" data-k="${T.id}">Go there</button>${look}</div></div>`;
    const f = FOLK.find(q => q.id === L.folk);
    if (f) {
      const V = R.village(f.id);
      return `<div class="panel land"><div class="line"><h3>${f.name}</h3><b>${lat}</b></div><p>${f.kind}. ${f.note}</p>${this.folkLine(V)}${look}</div>`;
    }
    if (L.kind !== 'valley')
      return `<div class="panel land"><div class="line"><h3>${L.name}</h3><b>${lat}</b></div><p>${{ sea: Math.abs(L.lat) > 66 ? 'Sea, and floating ice.' : 'Open sea. Nobody can settle it, but it keeps the lands around it mild, and sends them gales.', range: 'Mountains. Too steep to settle. Passes follow the river.', ice: 'Ice, hundreds of metres deep. Nothing grows, and nobody could stay.' }[L.kind]}</p>${wild}${look}</div>`;
    const s = R.site(cx, cz),
      pop = this.g.pop < SETTLE.need,
      hard =
        c.mean < 3
          ? ' Winters here kill the unready.'
          : c.mean > 21
            ? ' It never freezes, but the heat is hard on people and fields.'
            : '';
    return `<div class="panel land"><div class="line"><h3>${L.name}</h3><b>${lat}</b></div><p><b>${SITES[L.site].name}${L.coast ? ' near the sea' : ''}.</b> ${say}${hard}${seas}</p>${wild}<p>${VALLEYS[L.site].good} ${VALLEYS[L.site].bad}</p>${s ? `<div class="row"><button class="btn go grow" data-act="pickvalley" ${pop ? 'disabled' : ''}>${pop ? `Settling needs ${SETTLE.need} people` : `Settle here, ${days(s.days)} away`}</button>${look}</div>` : `<p>Settlers are on their way.</p>${look}`}</div>`;
  }
  /** A neighbour as it stands today: people, sky, damage and stores. */
  folkLine(V) {
    const n = V.W.now,
      hit = V.down || 0;
    return `<div class="line sky">${icon(this.skyIcon(n, V.W.gust))}<span><b>${V.pop} people</b>, ${Math.round(n.temp)}°, ${Math.round(V.W.gust / 5) * 5} km/h${hit ? `, <b>${hit} house${hit > 1 ? 's' : ''} broken</b>` : ''}</span></div><p>${MOOD[V.mood]} ${plentyWord(V.plenty)}</p>`;
  }
  openLand(cx, cz) {
    this.mapSel = [cx, cz];
    this.mapAt = { x: cx, z: cz };
    this.show('towns');
  }
  charted({ L, hurt, gift }) {
    this.app.sound.play('era');
    this.mapSel = [L.cx, L.cz];
    this.mapAt = { x: L.cx, z: L.cz };
    const what =
        L.kind === 'sea'
          ? 'open sea'
          : L.kind === 'range'
            ? 'mountains'
            : L.kind === 'ice'
              ? 'ice'
              : `a ${SITES[L.site].name.toLowerCase()}`,
      M = MARKS[L.mark];
    this.card(
      `<h2>${esc(L.name)}</h2><p>Your scouts are home. They found ${what} at ${latText(L.lat).toLowerCase()}: ${WILDS[L.wild].say}.${M ? ` And they saw ${M[0]}. ${M[1]}` : ''}${gift ? ` They brought back ${gift[1]} ${gift[0]}.` : ''}${hurt ? ' One of them came home hurt.' : ''}</p><div class="row"><button class="btn" data-act="towns">Map</button><button class="btn go" data-act="flyto">Look there</button></div>`,
    );
  }
  /** The known world from above. Every land is a tile, painted once from the ground itself. */
  drawGlobe() {
    const c = $('#globe');
    if (!c) return;
    const R = this.app.realm,
      G = R.globe,
      dpr = Math.min(2, devicePixelRatio || 1),
      w = c.clientWidth,
      h = c.clientHeight;
    if (!w) return;
    if (c.width !== Math.round(w * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const x = c.getContext('2d'),
      S = this.mapWide ? 26 : 52,
      at = this.mapAt,
      X = i => w / 2 + (i - at.x - 0.5) * S,
      Y = j => h / 2 + (j - at.z - 0.5) * S;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    x.imageSmoothingEnabled = false;
    x.fillStyle = '#122a28';
    x.fillRect(0, 0, w, h);
    if (this.tileFor !== G) {
      this.tileFor = G;
      this.tiles = new Map();
    }
    const Q = 16;
    const tile = (cx, cz) => {
      const L = G.land(cx, cz),
        k = `${cx},${cz},${L.seed}`;
      let t = this.tiles.get(k);
      if (t) return t;
      if (this.tiles.size > 700) this.tiles.clear();
      t = document.createElement('canvas');
      t.width = t.height = Q;
      const q = t.getContext('2d'),
        im = q.createImageData(Q, Q);
      for (let j = 0; j < Q; j++)
        for (let i = 0; i < Q; i++) {
          const sum = [0, 0, 0];
          for (let e = 0; e < 4; e++) {
            const px = cx * 320 - 96 + ((i + 0.25 + (e & 1) * 0.5) * 320) / Q,
              pz = cz * 320 - 96 + ((j + 0.25 + (e >> 1) * 0.5) * 320) / Q,
              o = G.at(px, pz),
              hh = o.h,
              p = G.paint(o, px, pz);
            let r = [Math.sqrt(p[0]) * 255, Math.sqrt(p[1]) * 255, Math.sqrt(p[2]) * 255];
            if (p[3]) r = [118 * p[0], 156 * p[1], 78 * p[2]];
            if (hh < 3) {
              const d = Math.min(1, (3 - hh) / 7);
              r = Math.abs(L.lat) > 66 ? [170, 198, 208] : [92 - 50 * d, 158 - 66 * d, 178 - 50 * d];
            } else if (hh < o.lake) r = [78, 150, 172];
            else if (o.d < 11 && o.flow > 0.5 && L.kind !== 'ice') r = [86, 156, 178];
            const s = 0.86 + Math.min(0.3, Math.max(0, hh - 4) * 0.007);
            for (let q = 0; q < 3; q++) sum[q] += (r[q] * s) / 4;
          }
          im.data.set([...sum, 255], (j * Q + i) * 4);
        }
      q.putImageData(im, 0, 0);
      this.tiles.set(k, t);
      return t;
    };
    for (let j = Math.floor(at.z - h / S / 2); j <= at.z + h / S / 2 + 1; j++)
      for (let i = Math.floor(at.x - w / S / 2); i <= at.x + w / S / 2 + 1; i++) {
        const px = X(i),
          py = Y(j);
        if (R.knows(i, j)) x.drawImage(tile(i, j), px, py, S + 0.6, S + 0.6);
        else {
          const e = R.edge(i, j);
          for (let b = 0; b < 4; b++)
            for (let a = 0; a < 4; a++) {
              const v = noise2((i * 4 + a) * 0.5, (j * 4 + b) * 0.5, 3);
              x.fillStyle = `rgba(190,212,210,${(e ? 0.17 : 0.05) + v * (e ? 0.17 : 0.06)})`;
              x.fillRect(px + (a * S) / 4, py + (b * S) / 4, S / 4 + 0.5, S / 4 + 0.5);
            }
          if (e) {
            x.fillStyle = 'rgba(240,248,244,.75)';
            x.font = `600 ${S * 0.34}px sans-serif`;
            x.textAlign = 'center';
            x.textBaseline = 'middle';
            x.fillText('?', px + S / 2, py + S / 2);
          }
        }
      }
    const dot = (i, j, col, r, name) => {
      const px = X(i) + S / 2,
        py = Y(j) + S / 2;
      x.fillStyle = '#10211f';
      x.beginPath();
      x.arc(px, py, r + 2, 0, 7);
      x.fill();
      x.fillStyle = col;
      x.beginPath();
      x.arc(px, py, r, 0, 7);
      x.fill();
      if (name && !this.mapWide) {
        x.font = '600 12px "Atkinson Hyperlegible", sans-serif';
        x.textAlign = 'center';
        x.textBaseline = 'top';
        x.lineWidth = 3;
        x.strokeStyle = 'rgba(10,28,26,.85)';
        x.strokeText(name, px, py + r + 3);
        x.fillStyle = '#fff';
        x.fillText(name, px, py + r + 3);
      }
    };
    if (!this.mapWide)
      for (let j = Math.floor(at.z - 4); j <= at.z + 4; j++)
        for (let i = Math.floor(at.x - 5); i <= at.x + 5; i++)
          if (R.knows(i, j)) {
            const L = G.land(i, j);
            if (!L.mark) continue;
            const px = X(i) + ((L.mx - i * 320 + 96) / 320) * S,
              py = Y(j) + ((L.mz - j * 320 + 96) / 320) * S;
            x.save();
            x.translate(px, py);
            x.rotate(0.785);
            x.fillStyle = '#10211f';
            x.fillRect(-4.5, -4.5, 9, 9);
            x.fillStyle = '#ffe9a8';
            x.fillRect(-2.5, -2.5, 5, 5);
            x.restore();
          }
    const f = this.mapWide ? 0.6 : 1;
    for (const [i, j, id] of FOLK.map((q, k) => [...SEATS[q.id], k]))
      if (R.knows(i, j) && !R.at(i, j)) dot(i, j, FOLK[id].hue, 5 * f, FOLK[id].name);
    for (const T of R.towns) dot(...T.cell, T.id === R.here ? '#f0c457' : '#ff7a55', 7 * f, T.name);
    const [hx, hz] = R.home.cell;
    for (const s of [...R.scouts, ...R.parties]) {
      x.strokeStyle = '#fff';
      x.lineWidth = 2;
      x.setLineDash([3, 5]);
      x.beginPath();
      x.moveTo(X(hx) + S / 2, Y(hz) + S / 2);
      x.lineTo(X(s.cell[0]) + S / 2, Y(s.cell[1]) + S / 2);
      x.stroke();
      x.setLineDash([]);
      dot(...s.cell, '#fff', 3.5 * f);
    }
    x.strokeStyle = '#f0c457';
    x.lineWidth = 2.5;
    x.strokeRect(X(this.mapSel[0]) + 1.5, Y(this.mapSel[1]) + 1.5, S - 3, S - 3);
    x.font = '600 11px "Atkinson Hyperlegible", sans-serif';
    x.textAlign = 'left';
    x.textBaseline = 'middle';
    const gap = this.mapWide ? 2 : 1;
    for (let j = Math.ceil((at.z - h / S / 2) / gap) * gap; j <= at.z + h / S / 2; j += gap) {
      const l = G.lat(j),
        text = Math.abs(l) < 1 ? '0°' : `${Math.abs(l)}°${l > 0 ? 'N' : 'S'}`;
      x.lineWidth = 3;
      x.strokeStyle = 'rgba(10,28,26,.9)';
      x.strokeText(text, 5, Y(j) + S / 2);
      x.fillStyle = '#dff0ea';
      x.fillText(text, 5, Y(j) + S / 2);
    }
  }
  /** Drag the map about; a tap picks a land. */
  mapTouch(e) {
    const D = this.mapDrag;
    if (e.type === 'pointerdown') {
      if (e.target.id !== 'globe') return;
      e.preventDefault();
      this.mapDrag = { x: e.clientX, y: e.clientY, m: 0 };
      try {
        e.target.setPointerCapture(e.pointerId);
      } catch {}
      return;
    }
    if (!D) return;
    const S = this.mapWide ? 26 : 52;
    if (e.type === 'pointermove') {
      const dx = e.clientX - D.x,
        dy = e.clientY - D.y;
      D.x = e.clientX;
      D.y = e.clientY;
      D.m += Math.abs(dx) + Math.abs(dy);
      if (D.m > 6) {
        this.mapAt.x -= dx / S;
        this.mapAt.z -= dy / S;
        this.drawGlobe();
      }
      return;
    }
    this.mapDrag = null;
    if (e.type === 'pointerup' && D.m <= 6) {
      const r = $('#globe').getBoundingClientRect(),
        cx = Math.floor(this.mapAt.x + (e.clientX - r.left - r.width / 2) / S + 0.5),
        cz = Math.floor(this.mapAt.z + (e.clientY - r.top - r.height / 2) / S + 0.5);
      this.mapSel = [cx, cz];
      this.app.sound.play('tap');
      this.render();
    }
  }
  skyIcon(n, gust) {
    return n.hail > 0.6
      ? 'hail'
      : n.bolt > 0.2
        ? 'thunder'
        : n.dust > 0.25
          ? 'dust'
          : n.snow > 0.2
            ? 'snow'
            : n.rain > 0.5
              ? 'deluge'
              : n.rain > 0.04
                ? 'rain'
                : gust > 62
                  ? 'gale'
                  : n.fog > 0.3
                    ? 'fog'
                    : n.temp > 30
                      ? 'heat'
                      : n.temp < -6
                        ? 'frost'
                        : n.cloud > 0.62
                          ? 'cloud'
                          : this.g.isNight
                            ? 'moon'
                            : 'sun';
  }
  /** The valley from above: water, woods, rock and good soil. */
  drawMaps() {
    if (this.open === 'towns') {
      this.drawGlobe();
      return;
    }
    for (const c of document.querySelectorAll('.vmap')) {
      const T = this.data?.terrain;
      if (!T) continue;
      const x = c.getContext('2d'),
        im = x.createImageData(CORE, CORE),
        dry = T.site === 3,
        wood = new Set(T.trees.map(t => idx(t.x, t.z)));
      for (let i = 0; i < CORE * CORE; i++) {
        const up = T.base[i] - T.plain((i / CORE) | 0),
          k = T.kind[i],
          e = i % CORE && i >= CORE ? clamp((T.base[i] - T.base[i - 1 - CORE]) * 0.22, -0.3, 0.3) : 0;
        let q =
          k === KIND.BED
            ? [86, 156, 178]
            : k === KIND.ROCK
              ? [140, 140, 138]
              : k === KIND.SAND
                ? [203, 176, 121]
                : k === KIND.DIRT
                  ? [168, 134, 92]
                  : wood.has(i)
                    ? [52, 92, 48]
                    : up < 1.4
                      ? dry
                        ? [150, 158, 84]
                        : [122, 170, 74]
                      : dry
                        ? [190, 172, 104]
                        : [146, 176, 92];
        const s = 1 - e;
        im.data.set([q[0] * s, q[1] * s, q[2] * s, 255], i * 4);
      }
      x.putImageData(im, 0, 0);
      x.fillStyle = '#b8432f';
      x.fillRect(T.home.x - 4, T.home.z - 4, 8, 8);
      x.fillStyle = '#fff';
      x.fillRect(T.home.x - 2, T.home.z - 2, 4, 4);
    }
  }
  vFound() {
    const c = this.data,
      R = this.app.realm,
      n = this.settlers || SETTLE.parties[0],
      why = R.cannot(n);
    return [
      `Settle ${esc(c.name)}`,
      `<div class="panel valley"><canvas class="vmap" width="128" height="128" role="img" aria-label="Map of the valley"></canvas><div><p><b>${SITES[c.site].name}, ${days(c.days)} away</b></p><p>${VALLEYS[c.site].good} ${VALLEYS[c.site].bad}</p></div></div>
      <div class="panel"><label for="tname"><h3>Name</h3></label><input id="tname" maxlength="18" autocomplete="off" value="${esc(c.name)}"></div>
      <div class="panel"><h3>Settlers</h3><div class="tabs" role="group">${SETTLE.parties.map(k => `<button data-act="party" data-k="${k}" aria-pressed="${k === n}">${k} people</button>`).join('')}</div><p>They carry</p>${cost(settleCost(n), this.g.res)}<p>They take your lore with them, and tents, tools and seed enough to begin.</p></div>
      <div class="row"><button class="btn" data-act="towns">Back</button><button class="btn go grow" data-act="setout" ${why ? 'disabled' : ''}>${why || 'Set out'}</button></div>`,
    ];
  }
  vTown() {
    const R = this.app.realm,
      T = R.town(this.data),
      h = R.home;
    if (!T || !T.snap || !h) {
      setTimeout(() => this.show('towns'));
      return ['', ''];
    }
    const a = R.view(h),
      b = R.view(T);
    const line = (k, name, x, y, n) =>
      `<div class="haul"><span>${icon(k)}${name}</span><b>${x}</b><b>${y}</b><button class="btn" data-act="haul" data-k="${k}" data-n="${n}" aria-label="Send ${n} ${name}" ${x < n ? 'disabled' : ''}>Send ${n}</button><button class="btn" data-act="fetch" data-k="${k}" data-n="${n}" aria-label="Fetch ${n} ${name}" ${y < n ? 'disabled' : ''}>Fetch ${n}</button></div>`;
    const rows = [...RES, ...GOODS]
      .filter(k => RES.includes(k) || a.res[k] >= 1 || b.res[k] >= 1)
      .map(k => line(k, RES_NAME[k], Math.floor(a.res[k]), Math.floor(b.res[k]), GOODS.includes(k) || k === 'cloth' ? 10 : 25));
    return [
      esc(T.name),
      `<div class="panel"><label for="rename"><h3>Name</h3></label><input id="rename" maxlength="18" autocomplete="off" value="${esc(T.name)}"></div><div class="panel"><div class="haul head"><span></span><em>Here</em><em>There</em><em></em><em></em></div>${rows.join('')}${line('people', 'People', a.pop, b.pop, 2)}<p>${days(R.gap(h, T))} on the road, longer in bad weather. ${a.cap ? `They can store ${b.cap} of each.` : ''}</p></div>
      ${T.news?.length ? `<div class="panel"><h3>Word from the steward</h3><div class="logs">${T.news.map(l => `<div><span>Day ${Math.floor(l.t)}</span>${esc(l.text)}</div>`).join('')}</div></div>` : ''}<div class="row"><button class="btn" data-act="towns">Back</button><button class="btn go grow" data-act="visit" data-k="${T.id}">Go there</button></div>`,
    ];
  }

  // ---------------------------------------------------------------- actions
  act(a, d) {
    const g = this.g,
      app = this.app,
      s = app.sound;
    if (a === 'guide') {
      g.setGuide(d.k === 'on');
      this.hideCard();
      s.play('tap');
      this.tick(true);
      if (d.k === 'off') this.toast('Tap the box at the top to bring goals back', 'info');
      return;
    }
    if (a === 'hide') {
      this.hideCard();
      s.play('tap');
    }
    if (a === 'tolore') {
      s.play('tap');
      this.show('lore');
      return;
    }
    if (a === 'place') {
      if (!g.afford(g.costOf(d.k))) {
        s.play('no');
        this.toast(`Not enough for a ${BUILD[d.k].name.toLowerCase()} yet`, 'warn');
        return;
      }
      this.close();
      app.startPlace(d.k);
    }
    if (a === 'learn') {
      if (g.learn(d.k)) s.play('good');
      this.render();
    }
    if (a === 'send') {
      const f = g.folk.find(q => q.id === d.f),
        r = g.sendCaravan(f, f.offers[d.i]);
      if (r) {
        s.play('no');
        this.toast(r, 'warn');
      } else s.play('place');
      this.render();
    }
    if (a === 'paper' || a === 'album') {
      s.play('tap');
      this.issue = undefined;
      this.show(a);
      return;
    }
    if (a === 'issue') {
      this.issue = clamp((this.issue ?? g.paper.L.length - 1) + +d.n, 0, g.paper.L.length - 1);
      s.play('tap');
      this.render();
    }
    if (a === 'snap') {
      this.close();
      app.snap();
      return;
    }
    if (a === 'keep' || a === 'tear') {
      const A = app.realm.album,
        q = A.find(e => e.id === +d.i);
      if (q && a === 'keep') q.keep = !q.keep;
      else if (q) A.splice(A.indexOf(q), 1);
      s.play('tap');
      this.render();
    }
    if (a === 'alarm') {
      const b = this.data;
      b.mute = d.k === 'off';
      if (!b.mute) b.alarm = +d.k;
      b.rung = (b.v ?? -3) > (b.alarm ?? -0.5); // no alarm for water that is already there
      s.play('tap');
      this.render();
    }
    if (a === 'fleeing') {
      g.fleeing = !g.fleeing;
      s.play('tap');
      this.render();
    }
    if (a === 'sendaway') {
      const why = sendAway(g, app.realm);
      if (why) {
        this.toast(why, 'warn');
        s.play('no');
      } else s.play('place');
      this.render();
    }
    if (a === 'stay' && g.refuge?.phase === 'gather') {
      callIn(g);
      s.play('tap');
      this.render();
    }
    if (a === 'callback' && g.refuge) {
      g.refuge.call = true;
      s.play('tap');
      this.render();
    }
    if (a === 'aid') {
      const q = g.request;
      this.hideCard();
      if (q) {
        const r = g.sendCaravan(
          g.folk.find(f => f.id === q.id),
          null,
          q,
        );
        if (r) {
          this.toast(r, 'warn');
          s.play('no');
        } else g.request = null;
      }
    }
    if (a === 'deny') {
      this.hideCard();
      if (g.request) {
        const f = g.folk.find(q => q.id === g.request.id);
        f.rel = clamp(f.rel - 0.05);
        g.request = null;
      }
    }
    if (a === 'more' || a === 'less') {
      const b = this.data;
      b.want = clamp(b.want + (a === 'more' ? 1 : -1), 0, crewOf(b));
      g.assignJobs();
      s.play('tap');
      this.render();
    }
    if (a === 'births' || a === 'invite') {
      s.play('tap');
      this.show(a);
      return;
    }
    if (a === 'birthyear') {
      this.birthAt = +d.k;
      this.render();
      return;
    }
    if (a === 'asknum') {
      this.askFor = clamp((this.askFor || 4) + +d.n, 1, Math.max(1, mostCalled(g)));
      s.play('tap');
      this.render();
      return;
    }
    if (a === 'call') {
      const why = call(g, app.realm, d.k, this.asking());
      if (why) this.toast(why, 'warn');
      s.play(why ? 'no' : 'place');
      this.render();
      return;
    }
    if (a === 'folk') {
      s.play('tap');
      this.show('folk');
    }
    if (a === 'who') {
      this.who = d.k;
      s.play('tap');
      this.render();
      $('#sbody').scrollTop = 0;
    }
    if (a === 'whoall') {
      this.whoAll = this.who || 'All';
      this.render();
    }
    if (a === 'person') {
      const p = g.people.find(q => q.id === +d.i);
      if (p) {
        s.play('tap');
        this.show('person', p);
        app.sel = p;
        if (!p.inside && !p.away) app.goTo(p.x, p.z);
      }
    }
    if (a === 'setjob') {
      const ok = g.setJob(this.data, d.k);
      s.play(ok ? 'tap' : 'no');
      this.render();
    }
    if (a === 'top') {
      this.data.top = !this.data.top;
      g.assignJobs();
      s.play('tap');
      this.render();
    }
    if (a === 'topkind') {
      const L = g.buildings.filter(b => b.kind === d.k),
        on = !L.some(b => b.top);
      for (const b of L) b.top = on;
      g.assignJobs();
      s.play('tap');
      this.render();
    }
    if (a === 'crew') {
      const L = g.buildings.filter(b => b.kind === d.k && b.prog >= 1),
        up = +d.n > 0,
        b = up
          ? L.filter(q => q.want < crewOf(q)).sort((p, q) => p.want - q.want)[0]
          : L.filter(q => q.want > 0).sort((p, q) => q.want - p.want)[0];
      if (b) {
        b.want += +d.n;
        g.assignJobs();
        s.play('tap');
      } else s.play('no');
      this.render();
    }
    if (a === 'need') {
      const n = this.needList?.[d.i];
      s.play('tap');
      if (n?.b && g.buildings.includes(n.b)) {
        app.goTo(g.center(n.b).x, g.center(n.b).z);
        this.show('building', n.b);
      } else if (n?.act === 'ropes') {
        $('#sbody [data-act=ropeall]')?.scrollIntoView({ block: 'center' });
      } else if (n?.act === 'movers') {
        this.close();
        if (g.movers?.who) this.newcomers(g.movers);
        return;
      } else if (n?.act === 'mats') {
        $('#sbody [data-act=matall]')?.scrollIntoView({ block: 'center' });
      } else if (n?.act === 'grove') {
        app.startDig('save');
      } else if (n?.act === 'lines') {
        const b = g.buildings.find(q => q.kind === (/railway/.test(n.text) ? 'station' : 'telegraph'));
        if (b) {
          app.goTo(g.center(b).x, g.center(b).z);
          this.show('building', b);
        }
      } else if (n) {
        this.tab = { food: 'Food', wood: 'Work', homes: 'Homes', store: 'Food', health: 'Folk', water: 'Weather' }[n.act];
        this.show('build');
      }
    }
    if (a === 'asked' && g.movers?.phase === 'wait') {
      s.play('tap');
      this.close();
      this.newcomers(g.movers);
      return;
    }
    if (a === 'movers') {
      this.hideCard();
      answer(g, app.realm, d.k);
      s.play(d.k === 'none' ? 'tap' : 'place');
      return;
    }
    if (a === 'span') {
      const why = join(g, this.data, g.byId(+d.k));
      if (why) {
        this.toast(why, 'warn');
        s.play('no');
      } else s.play('place');
      this.render();
    }
    if (a === 'matall') {
      const n = g.matAll();
      if (n) {
        s.play('place');
        this.toast(`${n} field${n > 1 ? 's' : ''} covered with hail mats`, 'good');
      } else s.play('no');
      this.render();
    }
    if (a === 'ropeall') {
      const n = g.ropeAll();
      if (n) {
        s.play('place');
        this.toast(`${n} roofs roped down`, 'good');
      } else s.play('no');
      this.render();
    }
    if (a === 'autoslow') {
      app.setPref('slow', !app.prefs.slow);
      s.play('tap');
      this.render();
    }
    if (a === 'turn') {
      const why = g.turn(this.data);
      if (why) {
        this.toast(why, 'warn');
        s.play('no');
      } else s.play('place');
      this.render();
    }
    if (a === 'first') {
      const b = this.data;
      for (const q of g.buildings) if (q !== b) q.first = false;
      b.first = !b.first;
      for (const p of g.people) p.think = 0;
      s.play('tap');
      this.render();
    }
    if (a === 'seefolk') {
      s.play('tap');
      app.flyTo(...SEATS[d.k]);
      return;
    }
    if (a === 'totrade') {
      s.play('tap');
      this.show('trade');
      return;
    }
    if (a === 'lookstorm') {
      s.play('tap');
      app.lookStorm();
      return;
    }
    if (a === 'unmatall') {
      s.play(g.unmatAll() ? 'place' : 'no');
      this.render();
    }
    if (a === 'up') {
      if (g.upgrade(this.data, d.k)) s.play('place');
      else s.play('no');
      this.render();
    }
    if (a === 'reroll') {
      s.play('tap');
      this.hideCard();
      app.newGame(siteOf(g.seed));
      return;
    }
    if (a === 'gear') {
      this.data.ungeared = !this.data.ungeared;
      s.play('place');
      this.render();
    }
    if (a === 'gate') {
      this.data.mode = d.k;
      if (this.data.kind === 'sluice') g.workGate(this.data);
      s.play('place');
      this.render();
    }
    if (a === 'redam') {
      s.play(rebuild(g, this.data) ? 'place' : 'no');
      this.render();
    }
    if (a === 'bold') {
      this.data.bold = !this.data.bold;
      s.play('tap');
      this.render();
    }
    if (a === 'lay') {
      const r = layLine(g, app.realm, this.data.kind === 'station' ? 'rail' : 'wire', isNaN(+d.k) ? d.k : +d.k);
      if (r) {
        this.toast(r, 'warn');
        s.play('no');
      } else s.play('place');
      this.render();
    }
    if (a === 'freight') {
      const l = lineTo(g, 'rail', +d.k);
      if (l) l.still = !l.still;
      s.play('tap');
      this.render();
    }
    if (a === 'nofest') {
      g.nofest = !g.nofest;
      s.play('tap');
      this.render();
    }
    if (a === 'tales') {
      s.play('tap');
      this.show('tales');
    }
    if (a === 'tostone') {
      s.play('tap');
      this.tab = 'Folk';
      this.show('build');
    }
    if (a === 'decree') {
      const v = g.decree(d.k);
      s.play(v ? (v.sore ? 'no' : 'good') : 'no');
      this.render();
      if (v?.on) $('#sbody').scrollTop = 0;
    }
    if (a === 'rent') {
      s.play(priceUnder(g, this.data, +d.n) ? 'place' : 'tap');
      this.render();
    }
    if (a === 'prices') {
      s.play('tap');
      app.startDig('price');
      return;
    }
    if (a === 'wage') {
      g.wage = +d.n;
      s.play('tap');
      this.render();
    }
    if (a === 'mymarket') {
      const b = g.buildings.find(q => q.kind === 'market' && q.prog >= 1);
      if (b) {
        const c = g.center(b);
        s.play('tap');
        app.goTo(c.x, c.z);
        this.show('building', b);
      }
    }
    if (a === 'fallow') {
      g.restField(this.data, !this.data.rest);
      s.play('place');
      this.render();
    }
    if (a === 'buyherd' || a === 'cull') {
      if (a === 'cull' ? g.cull(this.data) : g.buyHerd(this.data)) s.play('place');
      else s.play('no');
      this.render();
    }
    if (a === 'swapherd') {
      if (g.swapHerd(this.data, d.k)) s.play('place');
      else s.play('no');
      this.render();
    }
    if (a === 'raze') {
      if (this.sure === this.data.id) {
        g.remove(this.data);
        this.sure = 0;
        this.close();
        s.play('crash');
      } else {
        this.sure = this.data.id;
        this.render();
      }
    }
    if (a === 'siesta') {
      g.siesta = g.siesta === false;
      s.play('tap');
      this.render();
    }
    if (a === 'autobell') {
      if (!g.count('sky') && !g.autoBell) {
        this.toast('Build a sky watch first', 'warn');
        s.play('no');
      } else g.autoBell = !g.autoBell;
      this.render();
    }
    if (a === 'sound') {
      app.sound.toggle();
      this.render();
    }
    if (a === 'book' || a === 'sky') {
      this.pick = null;
      s.play('tap');
      this.show(a);
    }
    if (a === 'flood') {
      app.readFlood();
      this.render();
    }
    if (a === 'tab') {
      this.tab = d.k;
      s.play('tap');
      this.render();
      $('#sbody').scrollTop = 0;
    }
    if (a === 'towns' || a === 'guard' || a === 'laws' || a === 'people') {
      this.hideCard();
      this.sure = 0;
      s.play('tap');
      this.show(a);
    }
    if (a === 'payoff') {
      const r = payOff(g);
      this.hideCard();
      if (r) {
        this.toast(r, 'warn');
        s.play('no');
      } else s.play('place');
    }
    if (a === 'march') {
      if (this.sure !== 'm' + d.k) {
        this.sure = 'm' + d.k;
        s.play('tap');
        this.render();
      } else {
        this.sure = 0;
        const r = marchOut(g, d.k, 99);
        if (r) {
          this.toast(r, 'warn');
          s.play('no');
        } else s.play('era');
        this.render();
      }
    }
    if (a === 'carry') {
      s.play('tap');
      this.show('town', +d.k);
    }
    if (a === 'visit') {
      this.hideCard();
      s.play('place');
      app.visit(+d.k);
    }
    if (a === 'pickvalley') {
      s.play('tap');
      const c = app.realm.site(...this.mapSel);
      if (c) this.show('found', c);
    }
    if (a === 'scout') {
      const r = app.realm.explore(...this.mapSel);
      if (r) {
        this.toast(r, 'warn');
        s.play('no');
      } else {
        s.play('place');
        app.save();
      }
      this.render();
    }
    if (a === 'flyto') {
      this.hideCard();
      s.play('tap');
      app.flyTo(...this.mapSel);
    }
    if (a === 'mapzoom') {
      this.mapWide = !this.mapWide;
      s.play('tap');
      this.render();
    }
    if (a === 'maphome') {
      this.mapSel = [...app.realm.home.cell];
      this.mapAt = { x: this.mapSel[0], z: this.mapSel[1] };
      s.play('tap');
      this.render();
    }
    if (a === 'party') {
      const v = $('#tname').value;
      this.settlers = +d.k;
      s.play('tap');
      this.render();
      $('#tname').value = v;
    }
    if (a === 'setout') {
      const r = app.realm.settle(this.data, this.settlers || SETTLE.parties[0], $('#tname').value);
      if (r) {
        this.toast(r, 'warn');
        s.play('no');
        this.render();
      } else {
        s.play('era');
        app.save(true);
        this.show('towns');
      }
    }
    if (a === 'haul' || a === 'fetch') {
      const R = app.realm,
        o = a === 'haul',
        r = R.send(o ? R.here : this.data, o ? this.data : R.here, d.k, +d.n);
      if (r) {
        this.toast(r, 'warn');
        s.play('no');
      } else {
        s.play('place');
        this.toast(`${d.n} ${d.k} on the road`, 'info');
      }
      this.render();
    }
    if (a === 'title') {
      app.save(true);
      app.toTitle();
    }
    if (a === 'new') {
      this.hideCard();
      app.newGame();
    }
  }

  // ---------------------------------------------------------------- placing and digging
  tool(html) {
    const t = $('#tool');
    t.hidden = !html;
    $('#bar').hidden = !!html;
    $('#side').hidden = !!html && this.app.mode?.kind !== 'dig';
    t.innerHTML = html || '';
  }
}
