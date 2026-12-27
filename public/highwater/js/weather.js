// Weather over the valley: seasons, passing systems, travelling storm cells and the
// upstream catchment that turns distant rain into river.
//
// Everything is a pure function of time and the list of scheduled systems, so a forecast is
// simply the same function evaluated ahead with an honest amount of error mixed in.
import { N } from './terrain.js';
import { Rng, clamp, hash2, lerp, smooth, wobble } from './util.js';
import { SITES, coastOf, latOf, siteOf } from './terrain.js';
import { dress, lineAt, overhead, squallRain, squallWind, PART } from './storms.js';
import { flipOf, leanOf, swingOf } from './climate.js';
import { dampness, dawn, layOf, showers, waves } from './airs.js';
import { GREAT, deepen, extreme, polar } from './extremes.js';
import { AT, airOf, coldAir, edge, gapOf, passing, setsOff, warmAir } from './fronts.js';

export const SEASON = 6,
  YEAR = 24;
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
export const seasonOf = t => Math.floor((((t % YEAR) + YEAR) % YEAR) / SEASON);
export const yearOf = t => Math.floor(t / YEAR);

export const SYS = {
  rain: { name: 'Rain', dur: [0.5, 0.9], cloud: 0.95 },
  deluge: { name: 'Great rain', dur: [1.0, 1.6], cloud: 1 },
  thunder: { name: 'Thunderstorm', dur: [0.45, 0.65], cloud: 0.75, cells: [1, 3] },
  hail: { name: 'Hailstorm', dur: [0.45, 0.6], cloud: 0.8, cells: [1, 2] },
  gale: { name: 'Gale', dur: [0.6, 1.0], cloud: 0.75 },
  heat: { name: 'Heatwave', dur: [1.6, 2.8], cloud: 0.02 },
  frost: { name: 'Hard frost', dur: [0.8, 1.3], cloud: 0.1 },
  snow: { name: 'Snowfall', dur: [0.6, 1.1], cloud: 0.95 },
  blizzard: { name: 'Blizzard', dur: [0.7, 1.1], cloud: 1 },
  fog: { name: 'Fog', dur: [0.4, 0.7], cloud: 0.4 },
  squall: { name: 'Squall', dur: [0.2, 0.3], cloud: 0.95, sly: true },
  twister: { name: 'Twister', dur: [0.7, 0.9], cloud: 0.9, cells: [1, 1], sly: true },
  icestorm: { name: 'Ice storm', dur: [0.8, 1.3], cloud: 1 },
  dust: { name: 'Dust storm', dur: [0.4, 0.8], cloud: 0.35 },
  dry: { name: 'Dry lightning', dur: [0.35, 0.6], cloud: 0.6 },
  icejam: { name: 'Ice jam', dur: [0.7, 0.95], cloud: 0.4 },
  cold: { name: 'Cold front', dur: [0.4, 0.6], cloud: 0.72 },
  warm: { name: 'Warm front', dur: [0.7, 1.1], cloud: 0.92 },
};
/** The name of a kind of weather, or of its extreme. */
export const called = (type, great) => (great && GREAT[type] ? GREAT[type].name : SYS[type].name);
/** Worth a warning, and worth ringing the bell for. */
export const BIG = ['thunder', 'hail', 'gale', 'blizzard', 'deluge', 'squall', 'twister', 'icestorm', 'dust', 'dry', 'icejam'];
export const BELL = BIG.filter(k => k !== 'deluge' && k !== 'icejam');
/** Skies that look alike from far off. */
const ALIKE = {
  rain: ['deluge', 'fog'],
  deluge: ['rain', 'thunder'],
  thunder: ['hail', 'squall', 'rain'],
  hail: ['thunder', 'squall'],
  gale: ['squall', 'deluge'],
  heat: ['dust', 'dry'],
  frost: ['snow', 'fog'],
  snow: ['icestorm', 'blizzard', 'rain'],
  blizzard: ['snow', 'gale', 'icestorm'],
  fog: ['rain'],
  squall: ['thunder', 'gale'],
  twister: ['thunder', 'hail'],
  icestorm: ['snow', 'rain'],
  dust: ['gale', 'heat'],
  dry: ['thunder', 'heat'],
  icejam: ['frost', 'snow'],
  cold: ['rain', 'gale'],
  warm: ['rain', 'fog'],
};
/** How many days ahead a watcher of each skill can see, and how badly they misjudge it. */
/** How much of the rain reaches the ground as water. Freezing rain sets where it lands, and snow never runs. */
export const runs = s => s.rain * smooth(-0.3, 0.8, s.temp) * (1 - clamp((s.glaze || 0) * 5));
export const HORIZON = [0.6, 1.7, 2.4, 3.2, 4];
const ERR = [0.6, 0.36, 0.25, 0.17, 0.1],
  GHOSTS = 0.17;

const WEIGHTS = [
  { rain: 3, thunder: 2, deluge: 1, gale: 0.3, fog: 0.9, frost: 0.4, squall: 0.9 },
  { thunder: 2.6, hail: 1.9, heat: 3.6, rain: 1.7, gale: 0.06, deluge: 0.45, squall: 1 },
  { rain: 2.8, gale: 0.95, deluge: 1.2, fog: 1.6, thunder: 0.9, squall: 0.6 },
  { snow: 2.8, blizzard: 1.6, frost: 1.5, gale: 0.45, rain: 0.5 },
];
/** How much each kind of weather wets the ground. */
const HEATED = { thunder: 13, hail: 16, squall: 16, twister: 18, dry: 17, dust: 11 }; // needs a sun-warmed afternoon at least this warm, C
const CHILLED = { snow: 3, blizzard: 2, icestorm: 3, frost: 13, icejam: 11 }; // and these need air already this cold
const SOAK = {
  rain: 0.4,
  deluge: 1,
  thunder: 0.32,
  hail: 0.3,
  squall: 0.2,
  twister: 0.25,
  snow: 0.35,
  blizzard: 0.4,
  icestorm: 0.4,
  fog: 0.05,
  cold: 0.1,
  warm: 0.3,
};
/** Ground dries with warmth, and faster beside the desert. */
const drying = (temp, arid) => Math.max(0, temp - 3) * 0.0068 * (1 + 0.7 * arid);

// The opening days teach each kind of weather in turn, gently.
const OPENING = [
  { type: 'rain', t0: 2.05, dur: 0.5, power: 0.3 },
  { type: 'thunder', t0: 3.45, dur: 0.6, power: 0.5 },
  { type: 'deluge', t0: 5.0, dur: 1.0, power: 0.5 },
];

/** Days a storm needs to cross one land, and how many lands wide each kind reaches. Rain and frost cover a country; a hailstorm, a few fields. */
const PASSAGE = 0.13,
  BREADTH = {
    rain: 4,
    deluge: 4,
    gale: 5,
    snow: 4,
    blizzard: 3.6,
    heat: 7,
    frost: 6,
    icestorm: 2.6,
    squall: 3,
    dust: 3,
    thunder: 1.7,
    hail: 1.4,
    twister: 1.4,
    dry: 1.6,
    fog: 1.2,
    cold: 6,
    warm: 6,
  };

export class Weather {
  /** opt.clim: the climate a whole region shares; opt.at: begin the record here instead of at the beginning. */
  constructor(seed, opt = {}) {
    this.seed = seed;
    this.clim = opt.clim ?? seed;
    this.site = SITES[siteOf(seed)];
    const lat = (this.lat = latOf(seed)),
      sea = coastOf(seed);
    this.flip = flipOf(lat);
    this.swing = swingOf(lat) * (sea ? 0.8 : 1);
    this.daily = sea ? 3.2 : 4.5;
    this.site = {
      ...this.site,
      lean: this.site.lean + leanOf(lat) - leanOf(45),
      wet: this.site.wet * (sea ? 1.12 : 1),
      gale: this.site.gale * (sea ? 1.35 : 1),
    };
    this.rng = new Rng(seed * 31 + 7);
    this.systems = [];
    this.arid = siteOf(seed) ? +(siteOf(seed) === 3) : hash2(seed, 17, 4) < 0.28 ? 1 : 0; // about one valley in four has desert to the west
    this.parch = 0.2; // dryness of the ground as the schedule sees it, 0 wet to 1.3
    this.dryness = 0.2; // and as it is right now
    this.lastTwist = 0;
    this.lastBig = -99;
    this.lead = null;
    this.met = null; // whose sky this land shares, if anyone's
    this.nextId = 1;
    this.head = 0;
    for (const o of OPENING)
      Object.assign(this.add(o.type === 'deluge' && this.site.wet < 0.8 ? 'thunder' : o.type, o.t0, o.dur, o.power), {
        eA: 0,
        sly: false,
      });
    this.nextFront = (opt.at ?? 6.6) + 1.4 + hash2(seed, 31, 8) * 1.6;
    this.head = 6.6;
    if (this.systems.some(s => s.type === 'deluge')) this.lastBig = 5;
    if (opt.at) {
      this.systems = [];
      this.head = opt.at + 0.8;
    }
    // upstream catchment
    this.quick = 3;
    this.wet = 0.35;
    this.pack = opt.at && this.season(opt.at) !== 3 ? 0 : 0.5;
    this.dam = 0;
    this.discharge = 7;
    this.gust = 0;
    this.now = null;
    this.demo = null;
  }

  add(type, t0, dur, power) {
    const r = this.rng,
      def = SYS[type];
    const s = {
      id: this.nextId++,
      type,
      t0,
      dur,
      power: clamp(power, 0.15, 1),
      dir: r.range(-0.6, 0.6) + (r.chance(0.8) ? 0 : Math.PI), // mostly from the west
      eT: r.range(-1, 1),
      eP: r.range(-1, 1),
      cells: null,
      done: false,
      alt: r.pick(ALIKE[type]),
      eA: r.next(),
      ghost: false,
      sly: !!def.sly || r.chance(0.12),
    };
    if (type === 'twister') s.side = r.range(-34, 34);
    if (type === 'dust') s.dir = r.range(-0.3, 0.3); // off the dry country to the west
    if (def.cells) {
      const n = r.int(def.cells[0], def.cells[1]);
      s.cells = [];
      for (let i = 0; i < n; i++)
        s.cells.push({
          side: i === 0 ? r.range(-10, 10) : r.range(-55, 55),
          lag: i === 0 ? 0 : r.range(-70, 70),
          rad: r.range(42, 56) * (i ? 0.8 : 1),
          k: i ? 0.75 : 1,
        });
    }
    this.systems.push(s);
    return s;
  }

  /** Every year has its own character: degrees above or below normal for its summer (0) or winter (1). */
  yearHeat(y, winter = 0) {
    const h = hash2(this.clim * 3 + winter, y, 61 + winter) * 2 - 1,
      swing = Math.sin((y / 7) * Math.PI * 2 + hash2(this.clim, 5, 77) * 6.28); // plus a slow run of warm and cool years
    return clamp(h * 3.6 + swing * 1.1, -4, 4.5) * (winter ? 0.75 : 1) * (y <= 0 ? 0.35 : 1);
  }
  /** The same, blended through the year so spring and autumn lead from one to the next. */
  anomaly(t) {
    const u = (t + this.flip - 8.5) / 12,
      i = Math.floor(u),
      at = k => this.yearHeat(Math.floor(k / 2), ((k % 2) + 2) % 2);
    return lerp(at(i), at(i + 1), smooth(0.2, 0.8, u - i));
  }
  /** The season here: south of the equator it is the other half of the year. */
  season(t) {
    return seasonOf(t + this.flip);
  }
  /** In some hot summers the rains fail as well. */
  drought(t) {
    return this.season(t) === 1 && this.yearHeat(yearOf(t + this.flip)) > 1 && hash2(this.clim, yearOf(t + this.flip), 23) < 0.68;
  }

  /** What the sky could plausibly do, given season, warmth and how dry the ground has become. */
  odds(at) {
    const w = { ...WEIGHTS[this.season(at)] },
      T = this.baseTemp(at),
      dry = this.parch,
      fail = this.drought(at),
      scale = (k, n) => {
        if (w[k]) w[k] *= n;
      };
    for (const k of ['rain', 'deluge', 'thunder', 'hail']) scale(k, (fail ? 0.3 : 1) * (this.arid ? 0.7 : 1) * this.site.wet);
    scale('gale', this.site.gale);
    scale('heat', (fail ? 1.6 : 1) * (this.arid ? 1.5 : 1) * clamp(1 + 0.3 * this.anomaly(at), 0.2, 2));
    scale('rain', clamp(1 - 0.1 * this.anomaly(at), 0.6, 1.4));
    scale('fog', 1 - clamp(dry * 1.4));
    // thunder, hail and squalls need warm air; snow needs cold
    scale('thunder', smooth(5, 11, T));
    scale('hail', smooth(12, 18, T));
    scale('squall', smooth(8, 14, T));
    scale('blizzard', smooth(4, 0, T));
    scale('frost', smooth(12, 5, T));
    scale('heat', smooth(9, 16, T)); // no frost in the tropics, no heatwave near the ice
    const chill = airOf(this.systems, at);
    if (chill < -3) {
      scale('frost', 4);
      scale('heat', 0.3);
    } else scale('frost', 1.5); // clear, still nights come in behind a cold front
    // bare dry ground is the one thing a dust storm cannot do without
    w.dust = (this.arid ? 2.2 * smooth(0.4, 0.75, dry) : 3 * smooth(0.68, 0.95, dry)) * smooth(6, 12, T);
    w.dry = 2 * smooth(0.55, 0.85, dry) * smooth(13, 18, T);
    // freezing rain falls only in the narrow band around zero
    w.icestorm = 1.7 * Math.exp(-(((T - 0.5) / 2.2) ** 2));
    for (const k in w) if (w[k] < 0.02) delete w[k];
    return w;
  }

  /** Keep the record running a few days ahead, and forget the distant past. */
  ensure(t) {
    if (this.lead) this.follow(t);
    else if (!this.met) this.grow(t + 6);
    while (
      this.systems.length &&
      this.systems[0].t0 +
        Math.max(this.systems[0].dur, this.systems[0].fr ? this.systems[0].fr.at + this.systems[0].fr.rec : 0) <
        t - 2
    )
      this.systems.shift();
  }
  grow(until) {
    while (this.head < until) this.brew(this.head + this.rng.range(0.45, 1.5));
  }

  /** River ice breaking up: only a river that froze can jam, and only as it warms. */
  jams(at) {
    const thaw = (at + this.flip) % YEAR,
      mid = this.baseTemp(at - (thaw > 12 ? thaw - 20 : thaw + 4)),
      now = this.baseTemp(at);
    return (
      (thaw > 21.4 || thaw < 5) &&
      mid < 1.5 &&
      now > Math.max(mid, -5) &&
      at > 12 &&
      at - (this.lastJam || 0) > 12 &&
      !this.systems.some(s => s.type === 'icejam')
    );
  }
  /** Outflow over dry ground lifts a wall of dust and drives it ahead of the rain. */
  lift(made) {
    const T = this.baseTemp(made.t0) + 3,
      k = this.arid ? smooth(0.42, 0.75, this.parch) : smooth(0.55, 0.85, this.parch);
    delete made.front;
    if (k > 0.1 && T > 8 && (made.type === 'squall' || (made.type === 'thunder' && made.power > 0.6)))
      made.front = k * (0.5 + 0.5 * made.power);
  }
  /** Even a wrong guess at what is coming should be a sane one. */
  guess(made) {
    const { type, t0 } = made;
    if (this.parch < 0.45 && (made.alt === 'dust' || made.alt === 'dry')) made.alt = 'thunder';
    if (!this.plausible(made.alt, t0)) made.alt = this.instead(made.alt, t0);
    if (made.alt === type) made.alt = type === 'rain' ? 'fog' : type === 'snow' ? 'frost' : 'rain';
  }
  /** What a spell of weather leaves behind in the ground. */
  soak(type, at, len) {
    this.parch = clamp(
      this.parch -
        (SOAK[type] || 0) +
        len * drying(this.baseTemp(at) + 3 + (type === 'heat' ? 10 : 0), this.arid) * (SOAK[type] ? 0 : 1),
      0,
      1.3,
    );
  }

  /** The next weather of this land's own making. */
  brew(at) {
    const r = this.rng,
      season = this.season(at),
      year = yearOf(at);
    this.parch = clamp(this.parch + Math.max(0, at - this.head) * drying(this.baseTemp(at) + 2, this.arid), 0, 1.3);
    if (at >= (this.nextFront ?? at + 1) && at - this.lastBig <= 8.5 && !this.jams(at)) {
      this.front(at, year);
      return;
    }
    const w = this.odds(at);
    let total = 0;
    for (const k in w) total += w[k];
    let pick = r.next() * total,
      type = 'rain';
    for (const k in w) {
      pick -= w[k];
      if (pick <= 0) {
        type = k;
        break;
      }
    }
    // Never long without a real flood.
    if (season !== 3 && season !== 1 && at - this.lastBig > 8.5) type = 'deluge';
    let power = r.range(0.28, 0.78) + Math.min(0.32, year * 0.1);
    if (type === 'deluge') power += 0.12;
    if (year === 0 && ['squall', 'gale', 'hail'].includes(type)) power = Math.min(power, 0.45); // the first year is hard enough
    // A twister is a rare thing: a violent storm, in warm moist air, and even then seldom.
    const T = this.baseTemp(at) + 3,
      thaw = (at + this.flip) % YEAR;
    if (
      (type === 'thunder' || type === 'hail') &&
      power > 0.66 &&
      T > 16 &&
      this.parch < 0.6 &&
      at > 26 &&
      at - (this.lastTwist || 0) > YEAR * 2 &&
      r.chance(0.17)
    )
      type = 'twister';
    if (this.jams(at)) type = 'icejam';
    const span = SYS[type].dur;
    let len = r.range(span[0], span[1]),
      dome = false,
      great = false;
    // Once in a long while the heat settles over the land and will not move for days, and mostly in a hot summer.
    if (
      type === 'heat' &&
      thaw > 5 &&
      thaw < 10 &&
      at > YEAR &&
      at - (this.lastDome || 0) > YEAR * 2 &&
      this.anomaly(at) > -0.6 &&
      r.chance(0.6)
    ) {
      dome = true;
      len = r.range(4.2, 5.6);
      power = r.range(0.6, 0.95);
      this.lastDome = at;
    }
    if (type === 'heat' && thaw > 5 && thaw < 10 && this.anomaly(at) > 0 && extreme(this, 'heat', at)) {
      great = dome = true;
      len = r.range(5.4, 6.8);
      power = r.range(0.85, 1);
      this.lastDome = at;
    }
    // Storms that feed on heat wait for the afternoon, and if the day stays cool they come to nothing but rain.
    if (HEATED[type]) {
      const hour = r.range(0.52, 0.8),
        mid = at + len * 0.5,
        peak = Math.floor(mid) + hour;
      at = (peak < mid ? peak + 1 : peak) - len * 0.5;
      if (!this.plausible(type, at) || !this.plausible(type, at + len * 0.5)) type = this.instead(type, at);
    } else if (!this.plausible(type, at)) type = this.instead(type, at);
    if (type === 'twister') this.lastTwist = at;
    if (type === 'icejam') this.lastJam = at;
    if (type === 'deluge') {
      this.lastBig = at;
      if (this.airTemp(at) > 5 && this.airTemp(at + 1) > 5 && extreme(this, 'deluge', at)) {
        great = true;
        len = r.range(2.2, 2.8);
        power = r.range(0.88, 1);
      }
    }
    if (type === 'dust') power = clamp(0.3 + this.parch * 0.5, 0.3, 0.95);
    // the hotter the afternoon, the more violent the storm
    if (['thunder', 'hail', 'squall'].includes(type)) power += clamp((this.airTemp(at) - 22) * 0.02, 0, 0.14);
    const made = this.add(type, at, len, power);
    if (great && GREAT[type]) {
      made.great = true;
      made.sly = false;
    }
    if (dome && type === 'heat') {
      made.dome = true;
      made.sly = false;
    }
    this.lift(made);
    this.guess(made);
    this.soak(type, at, len);
    // some storms the watchers see never come at all
    if (r.chance(GHOSTS / (1 - GHOSTS))) {
      const when = at + r.range(-0.6, 1.2),
        g = this.falseAlarm(w, when);
      if (g) Object.assign(this.add(g, when, r.range(0.5, 0.9), r.range(0.3, 0.9)), { ghost: true, sly: false });
    }
    this.head = at + len;
    if (type === 'heat' && r.chance(0.72)) this.head = this.breakHeat(made, year);
  }

  /** New air comes in, and what it meets decides what happens. */
  front(at, year) {
    const r = this.rng,
      season = this.season(at);
    if (r.chance(0.26)) {
      // warm air first; the cold is never far behind it
      const fr = warmAir(r, this.lat),
        type = this.airTemp(at) < 0.5 ? 'snow' : 'warm',
        d = SYS[type].dur,
        len = r.range(d[0], d[1]),
        s = this.add(type, at, len, r.range(0.3, 0.75));
      fr.at = len * AT.warm;
      s.fr = fr;
      s.sly = false;
      this.guess(s);
      this.soak(type, at, len);
      this.head = at + len;
      this.nextFront = at + gapOf(r, season, this.lat) * 0.6;
      return;
    }
    const fr = coldAir(r, season, this.lat);
    let when = Math.floor(at) + r.range(0.55, 0.76);
    if (when < at + 0.05) when++;
    // the fiercest are those that come over in the heat of the afternoon
    const hot = this.airTemp(when) + fr.warm,
      day = hot >= 17 && r.chance(0.75),
      T = day ? hot : this.airTemp(at);
    let type = setsOff(r, T, this.parch, this.arid, season === 2 ? 0.16 * this.site.gale : season === 3 ? 0.05 : 0);
    const d = SYS[type].dur,
      len = r.range(d[0], d[1]);
    if (day) {
      while (when - len * 0.5 < this.head + 0.05) when++;
      at = when - len * 0.5;
    } else if (HEATED[type]) type = 'cold'; // by night there is no heat to feed on
    if (!this.plausible(type, at) || (HEATED[type] && !this.plausible(type, at + len * 0.5))) type = 'cold';
    let power = clamp(
      r.range(0.28, 0.7) +
        (fr.drop - 6) * 0.025 +
        (HEATED[type] ? clamp((T - 22) * 0.02, 0, 0.16) : 0) +
        Math.min(0.14, year * 0.05),
      0.2,
      0.95,
    );
    if (year === 0 && HEATED[type]) power = Math.min(power, 0.45);
    const great = (type === 'cold' || type === 'blizzard') && polar(this, season) && extreme(this, 'cold', at);
    if (great) {
      deepen(fr, r, this.lat);
      power = r.range(0.8, 0.95);
    }
    if (type === 'dust') power = clamp(0.3 + this.parch * 0.5, 0.3, 0.95);
    if (CHILLED[type]) fr.warm = clamp(CHILLED[type] - 0.1 - this.airTemp(at), 0, fr.warm); // never so mild ahead that the snow would be rain
    const s = this.add(type, at, len, power);
    s.dir = r.range(-0.5, 0.5);
    if (great) {
      s.great = true;
      s.sly = false;
    }
    fr.at = len * AT[type];
    fr.lead = clamp((at - this.head) * 0.9 + fr.at, 0.1, 0.8);
    s.fr = fr;
    this.lift(s);
    this.guess(s);
    this.soak(type, at, len); // the warm air ahead reaches back no further than the last weather
    this.head = at + len;
    this.nextFront = at + gapOf(r, season, this.lat);
  }

  // ---------------------------------------------------------------- one sky over many settlements
  /** Share the sky of `lead`, which lies `dx`, `dz` lands to the west and north. A brand new settlement takes it up at once. */
  tie(lead, id, dx, dz, fresh) {
    this.lead = lead;
    this.dx = dx;
    this.dz = dz;
    if (this.met?.from === id && !fresh) return;
    if (fresh) {
      this.systems = this.systems.filter(s => s.t0 <= fresh);
      this.head = fresh;
    }
    this.met = { from: id, n: -1, since: this.head - 0.3 };
  }
  untie() {
    this.lead = null;
    this.met = null;
  }
  /** Days for a storm to come here from the lead settlement, and how likely it is to hold together that far. */
  passage(s) {
    const c = Math.cos(s.dir),
      q = Math.sin(s.dir),
      along = this.dx * c + this.dz * q,
      aside = this.dz * c - this.dx * q,
      w = BREADTH[s.type] ?? 2;
    return { late: clamp(along * PASSAGE, -1, 1), odds: Math.exp(-((aside / w) ** 2) - (along / (w * 2)) ** 2) };
  }
  follow(t) {
    const L = this.lead(),
      M = this.met;
    L.grow(t + 7.2);
    for (const s of [...L.systems].sort((a, b) => a.id - b.id)) {
      if (s.id <= M.n) continue;
      if (s.t0 > t + 7) break;
      M.n = s.id;
      const p = this.passage(s),
        at = s.t0 + p.late;
      if (at < M.since) continue;
      if (s.type === 'icejam' || this.rng.next() > p.odds) {
        if (!s.ghost && at > this.head) this.brew(at);
      } // it went by, or fell apart on the way: this land makes its own weather
      else this.receive(s, at, p);
    }
  }
  /** A storm another settlement has had comes through here: later or sooner, a little changed, and as the air here allows. */
  receive(s, at, { odds }) {
    const r = this.rng,
      len = s.dur * r.range(0.92, 1.08);
    let type = s.type === 'twister' ? 'thunder' : s.type,
      power = s.power * r.range(0.8, 1.1) * (0.8 + 0.2 * odds);
    this.parch = clamp(this.parch + Math.max(0, at - this.head) * drying(this.baseTemp(at) + 2, this.arid), 0, 1.3);
    if (!s.ghost && this.jams(at)) {
      this.brew(at);
      return;
    }
    if (type === 'dust' && this.parch < 0.4) type = 'gale';
    if (type === 'dry' && this.parch < 0.5) type = 'rain';
    if (!this.plausible(type, at) || (HEATED[type] && !this.plausible(type, at + len * 0.5))) type = this.instead(type, at);
    const made = this.add(type, at, len, power);
    made.dir = s.dir;
    made.kin = s.id;
    if (s.dome && type === 'heat') {
      made.dome = true;
      made.sly = false;
    }
    if (s.breaks) made.breaks = true;
    if (s.great && type === s.type) {
      made.great = true;
      made.sly = false;
      made.power = Math.max(made.power, 0.8);
      (this.greats ||= {})[type === 'blizzard' ? 'cold' : type] = at;
    }
    if (s.fr && !s.ghost) made.fr = { ...s.fr, at: len * (s.fr.at / s.dur) };
    if (s.ghost) {
      made.ghost = true;
      made.sly = false;
    } else {
      if (type === 'deluge') this.lastBig = at;
      this.lift(made);
      this.soak(type, at, len);
      this.head = Math.max(this.head, at + len);
    }
    this.guess(made);
  }
  /** Word of a storm from those who have it now: no more doubt about what it is, and little about when. */
  assure(s) {
    s.eA = 0;
    s.eT *= 0.2;
    s.eP *= 0.4;
    s.sly = false;
    s.told = true;
  }

  /** What a storm that never comes looked like: likelier the storms the season really brings. */
  falseAlarm(w, when) {
    const K = Object.keys(w).filter(
      k => (BIG.includes(k) || k === 'rain' || k === 'snow') && !SYS[k].sly && this.plausible(k, when),
    );
    let o = k => w[k] * (k === 'gale' ? 0.6 : 1),
      n = this.rng.next() * K.reduce((a, k) => a + o(k), 0);
    for (const k of K) if ((n -= o(k)) <= 0) return k;
    return K[0];
  }

  /** Heat builds for days, then one afternoon a violent storm breaks it and the temperature crashes. */
  breakHeat(heat, year) {
    const r = this.rng,
      pick = r.next(),
      type = pick < 0.6 ? 'squall' : pick < 0.85 ? 'thunder' : 'hail',
      d = SYS[type].dur,
      len = r.range(d[0], d[1]);
    let peak = Math.floor(heat.t0 + heat.dur * 0.75) + r.range(0.55, 0.74);
    while (peak < heat.t0 + 0.9) peak++;
    const at = peak - len / 2;
    if (!this.plausible(type, at)) return heat.t0 + heat.dur;
    let power = r.range(0.5, 0.85) + Math.min(0.15, year * 0.05);
    if (year === 0) power = Math.min(power, 0.5);
    heat.dur = (at - heat.t0) / 0.8; // still near its height when the storm arrives
    const s = this.add(type, at, len, power);
    s.breaks = true;
    s.alt = type !== 'thunder' ? 'thunder' : this.plausible('squall', at) ? 'squall' : 'rain';
    const lift = this.arid ? smooth(0.42, 0.75, this.parch) : smooth(0.55, 0.85, this.parch);
    if (lift > 0.1 && type !== 'hail') s.front = lift * (0.5 + 0.5 * power);
    s.fr = { ...coldAir(r, 1, this.lat), warm: 0, at: len * AT[type] };
    this.nextFront = at + gapOf(r, 1, this.lat); // cooler air has come in under the heat
    this.parch = clamp(this.parch - SOAK[type]);
    return at + len;
  }

  /** How strongly a system is felt over the valley at time t, 0..1. */
  static envelope(s, t, shift = 0) {
    const u = (t - s.t0 - shift) / s.dur;
    if (u <= 0 || u >= 1) return 0;
    if (s.cells) {
      const g = (u - 0.52) / 0.2;
      return Math.exp(-g * g);
    }
    return smooth(0, 0.22, u) * (1 - smooth(0.74, 1, u));
  }

  /** A long heatwave that is over the land now. */
  heatSpell(t) {
    return this.systems.find(s => s.dome && t > s.t0 && t < s.t0 + s.dur);
  }

  /** An extreme that is over the land now. */
  extremeNow(t) {
    return this.systems.find(s => s.great && t > (s.fr ? passing(s) : s.t0) && t < s.t0 + (s.fr ? s.fr.at + s.fr.rec : s.dur));
  }

  /** Air temperature before any storm touches it: season, hour, and the passing warm and cool spells, and whatever fronts have been through. */
  airTemp(t, see = null) {
    return (
      this.baseTemp(t) +
      airOf(this.systems, t, see) +
      this.daily * Math.sin((t - Math.floor(t) - 0.36) * Math.PI * 2) +
      wobble(t * 0.45, this.seed) * 3
    );
  }

  /** Could this kind of weather happen in the air there is? */
  plausible(type, t) {
    const T = this.airTemp(t);
    return !(T < HEATED[type]) && !(T > CHILLED[type]);
  }
  /** A sensible stand-in when it could not. */
  instead(type, t) {
    const T = this.airTemp(t);
    return type === 'dust' ? 'gale' : T < 1 ? 'snow' : 'rain';
  }

  baseTemp(t) {
    const yr = (((t + this.flip) % YEAR) + YEAR) % YEAR;
    return 11 + this.swing * Math.cos(((yr - 8) / YEAR) * Math.PI * 2) + this.anomaly(t) + this.site.lean;
  }

  /** Weather at the centre of the valley. `warp` lets forecasts bend timing and strength. */
  sample(t, warp = null) {
    const o = {
      t,
      temp: this.airTemp(t, warp),
      wind: 9 + 7 * (wobble(t * 1.7, this.seed + 5) + 0.6),
      dir: wobble(t * 0.4, this.seed + 9) * 0.9,
      cloud: clamp(0.28 + wobble(t * 1.3, this.seed + 13) * 0.38),
      rain: 0,
      snow: 0,
      hail: 0,
      bolt: 0,
      fog: 0,
      dust: 0,
      glaze: 0,
      jam: 0,
      up: 0,
      storm: null,
      stormK: 0,
      pressure: 1018,
      damp: 0.5,
      rime: 0,
      sky: layOf(this.systems, t, warp),
    };
    let worst = 0.65,
      most = 1.1;
    const L = o.sky;
    if (L.fresh) {
      // clean air behind the cold: the glass climbs, the wind goes round, and the cloud breaks into heaps
      o.cloud = lerp(o.cloud, 0.3, L.fresh * 0.75);
      o.wind += L.fresh * 7;
      o.dir += L.fresh * 0.7 * (this.lat < 0 ? -1 : 1);
      o.pressure += L.fresh * 7;
      const wet = showers(L, t, this.seed);
      if (wet) {
        o.rain += wet * 0.3;
        o.up += wet * 0.08;
        o.cloud = lerp(o.cloud, 0.6, wet);
        o.wind += wet * 10;
      }
    }
    if (L.veil) o.cloud = lerp(o.cloud, 0.5, L.veil * 0.6);
    for (const s of this.systems) {
      if (t < s.t0 - 1 || t > s.t0 + s.dur + 1) continue;
      let shift = 0,
        scale = 1,
        type = s.type;
      if (warp) {
        const w = warp(s);
        if (!w) continue;
        shift = w.shift;
        scale = w.scale;
        type = w.as;
      }
      if (s.ghost && !warp) {
        // a storm that breaks up on the hills: the glass drops, the sky greys, and that is all
        const g = Weather.envelope({ ...s, cells: null }, t);
        o.pressure -= g * 9;
        o.cloud = lerp(o.cloud, 0.7, g * 0.7);
        o.wind += g * 9;
        continue;
      }
      const p = clamp(s.power * scale, 0.05, 1),
        def = SYS[type];
      const k = Weather.envelope(s, t, shift);
      if (s.front && (type === 'squall' || type === 'thunder')) {
        // the dust wall arrives before the rain and is washed out by it
        const v = (t - s.t0 - shift) / (type === 'squall' ? s.dur : s.dur * 0.6),
          f = smooth(-0.6, -0.25, v) * (1 - smooth(0.2, 0.5, v)) * s.front;
        if (f > 0) {
          o.dust += f;
          o.wind += f * 34;
          o.dir = lerp(o.dir, s.dir, f);
          if (f * 0.6 > o.stormK) {
            o.stormK = f * 0.6;
            o.storm = s;
          }
        }
      }
      // the glass falls before the storm does
      const lead =
        smooth(s.t0 + shift - 0.6, s.t0 + shift + s.dur * 0.4, t) *
        (1 - smooth(s.t0 + shift + s.dur * 0.6, s.t0 + shift + s.dur + 0.3, t));
      if (!['heat', 'frost', 'icejam'].includes(type)) o.pressure -= lead * (8 + 24 * p);
      else o.pressure += lead * 9;
      if (type === 'squall')
        o.cloud = Math.max(
          o.cloud,
          lerp(o.cloud, 0.82, smooth(-0.3, -0.06, t - s.t0 - shift) * (1 - smooth(s.dur, s.dur + 0.15, t - s.t0 - shift))),
        ); // its anvil shades the land well before the wind
      if (k <= 0) continue;
      if (k * p > o.stormK) {
        o.stormK = k * p;
        o.storm = s;
      }
      if (s.fr && type === s.type && s.fr.kind === 'cold') {
        const e = edge(s, t, shift);
        o.pressure -= e * 3;
        if (type === 'cold') {
          o.wind += e * (20 + 24 * p);
          o.rain += e * (0.1 + 0.3 * p);
          o.up += e * 0.1;
        }
      } // a gust, a shower and a turn of the wind
      const great = s.great && type === s.type,
        near = smooth(0, 0.35, k),
        r = waves(t - shift, this.seed);
      o.cloud = lerp(o.cloud, def.cloud, near);
      o.dir = lerp(o.dir, s.dir, near);
      switch (type) {
        case 'rain':
          o.rain += k * r * (0.14 + 0.36 * p);
          o.up += k * (0.12 + 0.34 * p);
          o.wind += k * (8 + 22 * p);
          o.temp -= 3 * k;
          break;
        case 'deluge':
          o.rain += k * r * (0.34 + 0.46 * p);
          o.up += k * (0.3 + 0.72 * p) * (great ? 1.55 : 1);
          if (great) {
            o.rain += k * 0.15;
            most = 1.6;
          }
          o.wind += k * (14 + 26 * p);
          o.temp -= 4 * k;
          if (p > 0.6) o.bolt += k * 0.12;
          break;
        case 'thunder':
          o.rain += k * (0.45 + 0.5 * p);
          o.up += k * (0.2 + 0.4 * p);
          o.wind += k * (30 + 48 * p);
          o.bolt += k * (0.35 + 0.65 * p);
          o.temp -= k * (6 + 0.4 * Math.max(0, o.temp - 20));
          if (p > 0.42) o.hail += k * k * p * 1.9;
          break;
        case 'hail':
          o.rain += k * (0.4 + 0.4 * p);
          o.up += k * (0.15 + 0.35 * p);
          o.wind += k * (38 + 52 * p);
          o.bolt += k * (0.5 + 0.5 * p);
          o.temp -= k * (9 + 0.4 * Math.max(0, o.temp - 20));
          o.hail += k * k * (1.2 + 4.2 * p);
          break;
        case 'gale':
          o.wind += k * (44 + 56 * p);
          o.rain += k * r * 0.12;
          o.temp -= 2 * k;
          break;
        case 'heat':
          o.temp += k * (6 + 6 * p + (great ? 4.5 : 0));
          if (great) worst = lerp(worst, 0.85, k);
          o.wind *= 1 - 0.4 * k;
          break;
        case 'frost':
          o.temp -= k * (7 + 6 * p) * (this.extremeNow(t)?.fr ? 0.3 : 1); // air from the pole has hardly any warmth left to lose
          o.wind *= 1 - 0.5 * k;
          break;
        case 'snow':
          o.snow += k * r * (0.3 + 0.4 * p);
          o.wind += k * (4 + 14 * p);
          o.temp = Math.min(o.temp, -1) - k * 2;
          break;
        case 'blizzard':
          o.snow += k * r * (0.6 + 0.4 * p);
          o.wind += k * (42 + 46 * p);
          o.temp = Math.min(o.temp, -3) - k * 5;
          break;
        case 'squall':
          {
            const u = (t - s.t0 - shift) / s.dur;
            o.wind += squallWind(u) * (58 + 62 * p);
            o.rain += squallRain(u) * 0.8;
          }
          o.up += k * 0.25;
          o.bolt += k * 0.3;
          o.temp -= k * (5 + 0.55 * Math.max(0, o.temp - 20));
          break;
        case 'twister':
          o.rain += k * (0.3 + 0.3 * p);
          o.up += k * 0.25;
          o.wind += k * (26 + 26 * p);
          o.bolt += k * (0.4 + 0.4 * p);
          o.hail += k * k * 1.4 * p;
          o.temp -= 5 * k;
          break;
        case 'icestorm':
          o.temp = Math.min(o.temp, -0.6) - k * 1.2;
          o.rain += k * r * (0.3 + 0.3 * p);
          o.glaze += k * (0.45 + 0.55 * p);
          o.wind += k * (6 + 18 * p);
          break;
        case 'dust':
          o.dust += k * (0.45 + 0.55 * p);
          o.wind += k * (34 + 40 * p);
          o.temp += k * 4;
          break;
        case 'dry':
          o.bolt += k * (0.3 + 0.5 * p);
          o.wind += k * (16 + 26 * p);
          o.temp += k * 2;
          break;
        case 'icejam':
          o.jam += k * (0.4 + 0.6 * p);
          break;
        case 'cold':
          o.wind += k * (4 + 10 * p) * (great ? 1.8 : 1);
          break;
        case 'warm':
          o.rain += k * r * (0.08 + 0.17 * p);
          o.up += k * (0.08 + 0.16 * p);
          o.wind += k * (4 + 8 * p);
          break;
        case 'fog':
          o.fog += k * (0.5 + 0.5 * p);
          o.wind *= 1 - 0.75 * k;
          break;
      }
    }
    if (o.temp > 34) o.temp = 34 + (o.temp - 34) * worst; // the worst heat has a ceiling
    if (o.temp < 0.5 && o.rain > 0 && o.glaze < 0.05) {
      o.snow += o.rain * 0.8;
      o.rain = 0;
      o.up *= 0.15;
    }
    o.rain = clamp(o.rain);
    o.snow = clamp(o.snow);
    o.up = clamp(o.up, 0, most);
    o.dust = clamp(o.dust) * (1 - 0.85 * smooth(0.1, 0.5, o.rain));
    o.glaze = clamp(o.glaze);
    o.jam = clamp(o.jam);
    o.damp = dampness(o, L, t, this.seed, this.arid, this.parch);
    const { mist, rime } = dawn(o, t, this.lat, this.seed);
    o.fog = Math.max(o.fog, mist * 0.3);
    o.rime = rime;
    if (this.demo) Object.assign(o, this.demo);
    return o;
  }

  /** Storm cells near the map: where the towers stand right now. */
  cellsAt(t) {
    const out = [];
    for (const s of this.systems) {
      if (!s.cells || s.ghost || t < s.t0 - 0.35 || t > s.t0 + s.dur + 0.3) continue;
      const travel = Weather.travel(s, t),
        hand = this.lat < 0 ? -1 : 1;
      const cx = Math.cos(s.dir),
        cz = Math.sin(s.dir);
      s.cells.forEach((c, i) => {
        let a = travel - c.lag,
          side = c.side;
        if (s.type === 'twister' && !i) {
          a = travel - PART.base[0] * c.rad;
          side = this.track(s, t) - PART.base[1] * hand * c.rad;
        } // the twister hangs from the storm's own base
        out.push(
          dress(
            { x: N / 2 + cx * a - cz * side, z: N / 2 + cz * a + cx * side, rad: c.rad, k: c.k, p: s.power, sys: s, c },
            !i,
            hand,
          ),
        );
      });
    }
    return out;
  }

  /** How far along its way a storm with towers is: 0 as it crosses the middle of the valley. */
  static travel(s, t) {
    return ((t - (s.t0 + s.dur * 0.52)) / s.dur) * 330;
  }
  /** How far to the side a twister wanders. */
  track(s, t) {
    return s.side + 9 * wobble(clamp(((t - s.t0) / s.dur - 0.3) / 0.45) * 5, s.id * 3.7);
  }
  /** What stands over a spot right now: which part of which storm. */
  over(x, z) {
    return this.now ? overhead(this.cells || [], this.line, this.now, x, z) : null;
  }

  /** A twister's foot, if one is on the ground: it wanders across the valley in its own time. */
  twisterAt(t) {
    for (const s of this.systems) {
      if (s.type !== 'twister' || s.ghost) continue;
      const u = ((t - s.t0) / s.dur - 0.3) / 0.45;
      if (u <= 0 || u >= 1) continue;
      const a = Weather.travel(s, t),
        side = this.track(s, t),
        cx = Math.cos(s.dir),
        cz = Math.sin(s.dir);
      return {
        x: N / 2 + cx * a - cz * side,
        z: N / 2 + cz * a + cx * side,
        rad: 2.4 + 2.6 * s.power,
        k: smooth(0, 0.12, u) * (1 - smooth(0.88, 1, u)),
        p: s.power,
        sys: s,
      };
    }
    return null;
  }
  /** The leading edge of a dust storm: how far it still has to come, in cells (negative is upwind). */
  dustFront(t) {
    if (this.dryness < 0.3) return null;
    for (const s of this.systems) {
      if (s.ghost || !(s.front > 0.15 || s.type === 'dust')) continue;
      const v = s.type === 'dust' ? t - s.t0 - 0.08 : t - s.t0 + 0.32 * (s.type === 'squall' ? s.dur : s.dur * 0.6),
        a = v * 900;
      if (a > -190 && a < 0) return { a, dir: s.dir, k: s.front || s.power, id: s.id };
    }
    return null;
  }
  /** Wind the twister adds at a spot, km/h. */
  twistAt(x, z) {
    const w = this.twister;
    if (!w) return 0;
    const d = Math.hypot(x - w.x, z - w.z);
    if (d > w.rad * 6) return 0;
    return (130 + 130 * w.p) * w.k * (d < w.rad ? 1 : Math.exp((-(d - w.rad) / w.rad) * 1.1));
  }

  /** How much a supercell's updraft holds up over a spot: 1 right under the rain-free base. */
  static held(c, x, z) {
    return c.base ? Math.exp(-((x - c.base.x) ** 2 + (z - c.base.z) ** 2) / (c.rad * c.rad * 0.09)) : 0;
  }
  /** Rain rate 0..1 at a spot on the map. */
  rainAt(x, z, now, cells) {
    if (!now.rain) return 0;
    if (!cells.length || !(now.storm && now.storm.cells)) return now.rain;
    let r = now.rain * 0.15,
      dry = 0;
    for (const c of cells) {
      const o = c.rain || c,
        d2 = ((x - o.x) ** 2 + (z - o.z) ** 2) / (c.rad * c.rad * 0.55);
      if (d2 < 9) r += Math.exp(-d2) * c.k * (0.5 + 0.5 * c.p);
      dry = Math.max(dry, Weather.held(c, x, z));
    }
    return Math.min(1, r) * (1 - 0.85 * dry); // the updraft holds the rain up
  }
  hailAt(x, z, now, cells) {
    if (now.hail < 0.05) return 0;
    let r = 0;
    for (const c of cells) {
      const o = c.hail || c,
        d2 = ((x - o.x) ** 2 + (z - o.z) ** 2) / (c.rad * c.rad * 0.34);
      if (d2 < 9) r = Math.max(r, Math.exp(-d2) * c.k * (1 - 0.85 * Weather.held(c, x, z)));
    }
    return this.demo ? now.hail : now.hail * Math.min(1, r * 1.25);
  }

  /** Rain far upstream fills the river: a fast store, soil that saturates, and a snowpack. */
  static catchment(st, s, dt) {
    const runoff = s.up * (0.42 + 0.58 * st.wet);
    let melt = 0;
    if (s.temp > 1 && st.pack > 0) {
      melt = Math.min(st.pack / dt, (s.temp - 1) * 0.022 + s.up * 0.25);
      st.pack -= melt * dt;
    }
    st.pack = Math.min(2.2, st.pack + s.snow * dt * 1.4);
    st.quick += (runoff * 235 + melt * 62) * dt - (st.quick * dt) / 0.36;
    st.wet = clamp(st.wet + (s.up * 1.7 - 0.13 * (0.6 + Math.max(0, s.temp) / 20)) * dt);
    st.discharge = 4 + 2.5 * st.wet + st.quick * (1 / 0.36) * 0.36;
    // ice across the river holds it back, then goes all at once
    if (s.jam > 0.15) {
      st.dam = (st.dam || 0) + (3 + 7 * s.jam) * dt;
      st.discharge *= 1 - 0.75 * smooth(0.1, 0.5, s.jam);
    } else if (st.dam > 0.02) {
      const out = Math.min(st.dam / dt, st.dam / 0.11);
      st.dam -= out * dt;
      st.discharge += out;
    }
    return st.discharge;
  }

  update(t, dtDays, realT) {
    this.ensure(t);
    const s = (this.now = this.sample(t));
    Weather.catchment(this, s, dtDays);
    // gusts: a couple of octaves of noise, wilder as the wind rises
    const g = 1 + (0.22 + s.wind * 0.0022) * (wobble(realT * 0.55, 3) * 0.7 + wobble(realT * 1.7, 5) * 0.5);
    this.gust = s.wind * Math.max(0.3, g);
    this.dryness = clamp(
      (this.dryness ?? 0.2) + (drying(s.temp, this.arid) * (1 - s.cloud * 0.5) * 1.25 - s.rain * 1.3 - s.snow * 0.6) * dtDays,
      0,
      1.3,
    );
    if (!this.demo) s.dust *= smooth(0.25, 0.45, this.dryness); // damp ground gives up no dust, whatever the wind
    this.cells = this.cellsAt(t);
    this.twister = this.twisterAt(t);
    this.line = lineAt(this.systems, t);
    return s;
  }

  /** How a forecaster of the given skill (0..4) sees a coming system. */
  warp(now, skill) {
    const err = ERR[skill];
    return s => {
      const lead = Math.max(0, s.t0 - now);
      if (lead > HORIZON[skill] * (s.sly ? 0.1 + 0.05 * skill : 1)) return null;
      const settled = 0.16 + 0.09 * skill; // by now a false alarm has shown itself
      if (s.ghost && lead < settled) return null;
      const e = Math.min(1, lead) * err + lead * err * 0.25,
        sure = clamp(0.97 - err * 0.25 - e * 1.1, 0.35, 0.97);
      const as = lead > 0 && s.eA > sure ? s.alt : s.type;
      return {
        shift: s.eT * e * 0.8,
        scale: 1 + s.eP * e * 1.3,
        lead,
        err: e,
        as,
        chance: lead <= 0 ? 1 : sure * (lead < settled ? 1 : 1 - GHOSTS),
      };
    };
  }

  forecast(now, skill, days = 3, per = 12) {
    const warp = this.warp(now, skill),
      out = [];
    const st = { quick: this.quick, wet: this.wet, pack: this.pack, dam: this.dam, discharge: this.discharge };
    for (let i = 0; i <= days * per; i++) {
      const s = this.sample(now + i / per, warp);
      Weather.catchment(st, s, 1 / per);
      s.discharge = st.discharge;
      out.push(s);
    }
    return out;
  }

  /** Named systems the watchers can see coming, soonest first. */
  warnings(now, skill) {
    const warp = this.warp(now, skill),
      out = [];
    for (const s of this.systems) {
      if (s.t0 + s.dur < now) continue;
      const w = warp(s);
      if (!w) continue;
      out.push({
        s,
        as: w.as,
        alt: w.as === s.type ? s.alt : s.type,
        chance: w.chance,
        eta: Math.max(0, s.t0 + w.shift - now),
        on: s.t0 <= now,
        p: clamp(s.power * w.scale, 0.1, 1),
        great: !!s.great && w.as === s.type && w.lead < 0.7 + 0.35 * skill, // from far off it looks like any other
        err: w.err,
      });
    }
    return out.sort((a, b) => a.eta - b.eta);
  }

  save() {
    return {
      seed: this.seed,
      clim: this.clim,
      rs: this.rng.s,
      systems: this.systems,
      nextId: this.nextId,
      head: this.head,
      quick: this.quick,
      wet: this.wet,
      pack: this.pack,
      dam: this.dam,
      discharge: this.discharge,
      nextFront: this.nextFront,
      lastJam: this.lastJam,
      lastDome: this.lastDome,
      parch: this.parch,
      dryness: this.dryness,
      lastTwist: this.lastTwist,
      lastBig: this.lastBig,
      greats: this.greats,
      met: this.met ? { ...this.met } : null,
    };
  }
  static load(d) {
    const w = new Weather(d.seed);
    w.rng.s = d.rs;
    const { rs, ...rest } = d,
      old = d.parch === undefined;
    Object.assign(w, rest);
    if (d.nextFront === undefined) w.nextFront = w.head + 1;
    if (d.lastBig === undefined) w.lastBig = Math.max(-99, ...w.systems.filter(s => s.type === 'deluge').map(s => s.t0));
    if (old)
      for (const s of w.systems) {
        if (s.type === 'twister') s.type = 'thunder';
        if (s.type === 'dust' || s.type === 'dry') s.type = 'heat';
      } // saves from before storms had causes
    for (const s of w.systems)
      if (s.t0 > 7 && !w.plausible(s.type, s.t0)) {
        s.type = w.instead(s.type, s.t0);
        s.front = 0;
      }
    return w;
  }
}

/** Plain-language severity numbers for one system, for warnings and reports. */
export function severity(type, p) {
  const o = { wind: 0, hail: 0, rain: 0, flood: 0, cold: 0 };
  if (type === 'thunder') {
    o.wind = 45 + 48 * p;
    o.hail = p > 0.42 ? p * 1.9 : 0;
    o.rain = 0.6;
  }
  if (type === 'hail') {
    o.wind = 52 + 52 * p;
    o.hail = 1.2 + 4.2 * p;
    o.rain = 0.5;
  }
  if (type === 'gale') o.wind = 60 + 60 * p;
  if (type === 'blizzard') {
    o.wind = 56 + 46 * p;
    o.cold = 1;
  }
  if (type === 'deluge') {
    o.wind = 28 + 26 * p;
    o.rain = 1;
    o.flood = p;
  }
  if (type === 'rain') o.rain = 0.4;
  if (type === 'squall') {
    o.wind = 72 + 64 * p;
    o.rain = 0.6;
  }
  if (type === 'twister') {
    o.wind = 150 + 130 * p;
    o.hail = 1.2 * p;
    o.rain = 0.5;
  }
  if (type === 'icestorm') o.cold = 1;
  if (type === 'dust') o.wind = 46 + 42 * p;
  if (type === 'dry') o.wind = 28 + 28 * p;
  if (type === 'icejam') o.flood = 0.4 + 0.6 * p;
  if (type === 'frost') o.cold = 1;
  if (type === 'snow') o.cold = 0.5;
  return o;
}
