// Railways and the telegraph. Each line runs from here to another settlement of the tribe or to a neighbouring village: the
// part of it that crosses this valley lies on real ground, so snow, floods and gales stop it where they would.
// Rules only: rails, poles and trains are drawn in tracks.js.
import { FOLK } from './defs.js';
import { stoke } from './engines.js';
import { N, idx } from './terrain.js';
import { off } from './plots.js';
import { BIG, SYS, called } from './weather.js';
import { whither } from './war.js';

/** A train takes this share of the time a carrier does, and carries this much more. */
export const HASTE = 0.3,
  HAUL = 1.6,
  LOAD = 75;
const FIRE = 1.2; // coal for one journey
export const KINDS = {
  rail: { house: 'station', name: 'railway', lore: 'rail' },
  wire: { house: 'telegraph', name: 'telegraph line', lore: 'wire' },
};
const up = b => b.prog >= 1;
/** A crewed station or telegraph office in this village. */
export const office = (g, kind) => g.buildings.find(b => b.kind === KINDS[kind].house && up(b) && g.assigned(b) > 0) || null;
const anyOffice = (g, kind) => g.buildings.find(b => b.kind === KINDS[kind].house && up(b));

/** Where lines can go: friendly neighbours, and your own settlements with a station or office of their own. */
export function ends(g, realm, kind) {
  const L = FOLK.filter(f => !g.folk.find(o => o.id === f.id)?.gone).map(f => {
    const q = g.folk.find(o => o.id === f.id),
      w = whither(g, f.id);
    return {
      to: f.id,
      name: f.name,
      days: w.days,
      side: w.side,
      far: Math.max(1, (w.days - 0.5) / 0.85),
      why: q.rel < 0.4 ? 'They want to know you better first. Trade with them.' : '',
    };
  });
  for (const T of realm?.towns || [])
    if (T.id !== realm.here && T.snap) {
      const [x, z] = realm.home.cell,
        a = T.cell[0] - x,
        b = T.cell[1] - z;
      L.push({
        to: T.id,
        name: T.name,
        days: realm.gap(realm.home, T),
        side: Math.abs(a) >= Math.abs(b) || b < 0 ? (a < 0 ? 'west' : 'east') : 'south',
        far: Math.max(1, Math.hypot(a, b)),
        why: T.snap.buildings.some(q => q.kind === KINDS[kind].house && q.prog >= 1)
          ? ''
          : `${T.name} has no ${kind === 'rail' ? 'station' : 'telegraph office'} yet. Go there and build one.`,
      });
    }
  return L;
}
export const lineCost = (kind, far) =>
  kind === 'rail'
    ? { iron: Math.round(14 + 8 * (far - 1)), wood: Math.round(50 + 24 * (far - 1)), stone: Math.round(24 + 10 * (far - 1)) }
    : { iron: Math.round(4 + 2 * (far - 1)), wood: Math.round(24 + 12 * (far - 1)) };
export const lineTo = (g, kind, to) => (g.lines || []).find(l => l.kind === kind && l.to === to);

/** The ground before the platform, on whichever side the station faces. */
export function platform(b, out = 0.6) {
  const deep = (b.rot % 2 ? b.w : b.d) / 2 + out,
    a = (b.rot * Math.PI) / 2;
  return { x: b.x + b.w / 2 + Math.sin(a) * deep, z: b.z + b.d / 2 + Math.cos(a) * deep };
}

/** The rails beside the platform: one entry a pace, or null where they cannot lie. */
export function siding(g, b) {
  const a = (b.rot * Math.PI) / 2,
    q = platform(b, 0.62),
    dx = Math.cos(a),
    dz = -Math.sin(a),
    out = [];
  for (let k = -5; k <= 5; k++) {
    const x = q.x + dx * k,
      z = q.z + dz * k,
      i = off(g.terrain, x, z) ? -1 : idx(x | 0, z | 0),
      o = i >= 0 && g.occ[i];
    out.push(i < 0 || (o && o !== b.id) || Math.abs(g.terrain.bed[i] - b.y) > 0.7 ? null : [x, g.terrain.bed[i], z]);
  }
  // no loose pieces beyond a gap
  for (const s of [-1, 1]) for (let k = 5, on = true; k >= 0 && k <= 10; k += s) if (!(on &&= !!out[k])) out[k] = null;
  return out;
}
/** The cells of ground those rails take up right in front of the platform. Nothing else may be built there. */
export const berth = b => {
  const a = (b.rot * Math.PI) / 2,
    q = platform(b, 0.62);
  return [-2, -1, 0, 1, 2].map(k => idx((q.x + Math.cos(a) * k) | 0, (q.z - Math.sin(a) * k) | 0));
};
/** The way across this valley, from the building to where the road leaves it. A railway comes in along the platform. */
function route(g, kind, side) {
  const b = anyOffice(g, kind),
    e = g.terrain.exits[side];
  if (!b) return null;
  if (kind === 'rail') {
    const R = siding(g, b),
      mid = R.length >> 1;
    let best = null;
    if (R[mid])
      for (const s of [-1, 1]) {
        let k = mid;
        while (R[k + s]) k += s;
        const along = [],
          cell = q => idx(q[0] | 0, q[2] | 0);
        for (let j = R[mid - 2 * s] ? (R[mid - s] ? mid - 2 * s : mid) : R[mid - s] ? mid - s : mid; j !== k + s; j += s)
          along.push(cell(R[j]));
        const own = new Set(along),
          p = g.findPath(R[k][0], R[k][2], e[0], e[1], 0, 9000);
        if (!p) continue;
        const L = [...along, ...p.filter(i => g.occ[i] !== b.id && !own.has(i))];
        if (!best || p.length < best.n) best = { n: p.length, L };
      }
    if (best) return best.L;
  }
  const q = platform(b, 0.5),
    p = g.findPath(q.x, q.z, e[0], e[1], b.id, 9000);
  return p ? p.filter(i => g.occ[i] !== b.id) : null;
}
/** The station has been turned about: its lines start from the new side. */
export function reroute(g, all) {
  for (const l of g.lines || []) if (all || l.kind === 'rail') l.cells = route(g, l.kind, l.side) || l.cells;
  g.linesV = (g.linesV || 0) + 1;
}
export function layLine(g, realm, kind, to) {
  const E = ends(g, realm, kind).find(e => e.to === to);
  if (!E || E.why) return E?.why || 'Nobody lives there';
  if (lineTo(g, kind, to)) return 'There is a line already';
  const c = lineCost(kind, E.far);
  if (!anyOffice(g, kind)) return `Build a ${kind === 'rail' ? 'station' : 'telegraph office'} first`;
  if (!g.afford(c)) return 'Not enough in store';
  const cells = route(g, kind, E.side);
  if (!cells)
    return E.side === 'east' ? 'No way across the river. Build a bridge or a dam.' : 'There is no way through for a line';
  g.pay(c);
  (g.lines ||= []).push({ kind, to, name: E.name, side: E.side, days: E.days, far: E.far, cells, prog: 0, cut: 0, why: '' });
  g.linesV = (g.linesV || 0) + 1;
  g.say(`Work starts on the ${KINDS[kind].name} to ${E.name}`, 'info');
  return '';
}
/** A line is laid from both ends at once, so the other town gets its half as well. */
export function mirror(g, realm) {
  for (const T of realm.towns)
    for (const l of T.snap?.lines || [])
      if (l.to === realm.here && !lineTo(g, l.kind, T.id)) {
        const E = ends(g, realm, l.kind).find(e => e.to === T.id),
          cells = E && route(g, l.kind, E.side);
        if (cells) (g.lines ||= []).push({ ...l, to: T.id, name: T.name, side: E.side, cells, cut: 0, why: '' });
      }
  if (g.lines) g.lines = g.lines.filter(l => typeof l.to !== 'number' || realm.town(l.to));
  g.linesV = (g.linesV || 0) + 1;
}

/** Building, blocking, breaking and mending. */
export function tendLines(g, dt, realm) {
  for (const k of ['rail', 'wire'])
    for (const b of g.buildings) if (b.kind === KINDS[k].house) b.dull = !(g.lines || []).some(l => l.kind === k);
  const T = g.terrain,
    W = g.water,
    free = g.freeFolk().length,
    calm = g.weather.gust < 58 && !g.bell && !g.isNight;
  for (const l of g.lines || []) {
    const other = typeof l.to === 'number' ? realm?.town(l.to) : null;
    if (l.prog < 1) {
      if (calm)
        l.prog = Math.min(
          1,
          l.prog + (dt * (0.3 + 0.12 * Math.min(6, free)) * (l.kind === 'rail' ? 0.75 : 1.5)) / Math.sqrt(l.far),
        );
      if (l.prog >= 1) {
        g.stats[l.kind + 's'] = (g.stats[l.kind + 's'] || 0) + 1;
        g.linesV++;
        g.say(
          l.kind === 'rail' ? `The railway to ${l.name} is open!` : `The first message has come down the wire from ${l.name}`,
          'good',
        );
        g.emit('line', { l });
      } else {
        l.why = 'being built';
        continue;
      }
    }
    let why = '',
      wash = 0,
      at = 0;
    if (l.kind === 'rail') {
      let snow = g.snow > 0.55 && !g.known.plough;
      for (const i of l.cells) {
        const o = g.occ[i] && g.bmap.get(g.occ[i]),
          deck = o && (o.kind === 'bridge' || o.kind === 'dam');
        if (deck ? W.h[i] + T.bed[i] > o.y + 0.1 : W.h[i] > 0.28) {
          why = 'under water';
          at = i;
          if (W.speed(i) > 1.1) wash++;
        }
        const t = g.treeAt.get(i);
        if (t && t.fall >= 1) {
          why ||= 'a tree is down across it';
          at ||= i;
        }
      }
      if (l.cells.some(i => g.occ[i] && !g.bmap.get(g.occ[i]))) why ||= 'broken';
      if (snow) why ||= 'deep snow';
      if (wash > 2) l.cut = Math.min(1, l.cut + dt * 5);
      if (other?.snap && !why) {
        if (other.snap.snow > 0.55 && !g.known.plough) why = `deep snow at ${l.name}`;
        else if (other.W.discharge > 62) why = `the river is over it at ${l.name}`;
      }
      if (!other && !why && g.folk.find(f => f.id === l.to)?.mood === 'flood' && g.weather.discharge > 24)
        why = `floodwater at ${l.name}`;
    } else {
      const risk =
        (g.ice > 0.5 ? (g.ice - 0.5) * 7 : 0) +
        (g.weather.gust > 86 ? (g.weather.gust - 86) * 0.06 : 0) +
        (g.weather.twister ? 2 : 0);
      if (!l.cut && risk && g.rng.chance(risk * dt)) l.cut = 1;
    }
    if (l.cut > 0) {
      why = l.kind === 'rail' ? 'washed out' : 'the wire is down';
      if (calm && !(l.kind === 'rail' && wash) && g.ice < 0.4) {
        l.cut = Math.max(0, l.cut - dt * (0.35 + 0.35 * Math.min(4, free)));
        if (!l.cut) why = '';
      }
    }
    if (why !== l.why) {
      const c = at || l.cells[l.cells.length >> 1],
        spot = { x: c % N, z: (c / N) | 0 };
      if (why && (!l.why || l.why === 'being built'))
        g.say(l.kind === 'rail' ? `The railway to ${l.name} is blocked: ${why}` : `The wire to ${l.name} is down`, 'warn', spot);
      else if (!why && l.why && l.why !== 'being built')
        g.say(l.kind === 'rail' ? `Trains run to ${l.name} again` : `The wire to ${l.name} is up again`, 'good', spot);
      l.why = why;
      g.linesV++;
    }
  }
}
/** The line a train could take there now, or null. */
export const railTo = (g, to) => {
  const l = lineTo(g, 'rail', to);
  return l && l.prog >= 1 && !l.why && office(g, 'rail') ? l : null;
};
const wireTo = (g, to) => {
  const l = lineTo(g, 'wire', to);
  return l && l.prog >= 1 && !l.why && office(g, 'wire') ? l : null;
};
/** Light the engine for one journey. False without fuel. */
export const fire = g => stoke(g.res, FIRE);
/** Show a train on its way across the valley. */
export function depart(g, l, back = false, n = 2, more = {}) {
  (g.trains ||= []).push({ to: l.to, u: 0, back, n, ...more });
  if (g.trains.length > 4) g.trains.shift();
}

/** What the wire brings: storms that stand over the far end of a line now, and are on their way here. */
export function wireNews(g, realm, tell) {
  const W = g.weather,
    lines = (g.lines || []).filter(l => l.kind === 'wire' && wireTo(g, l.to));
  if (!lines.length) return;
  const kin = (w, s) => (w.met ? s.kin : s.id);
  for (const s of W.systems) {
    if (s.wired || s.ghost || !BIG.includes(s.type)) continue;
    const eta = s.t0 - g.t,
      k = kin(W, s);
    if (eta < 0.02 || eta > 0.9 || k === undefined) continue;
    for (const l of lines) {
      const far = typeof l.to === 'number' ? realm.town(l.to)?.W : realm.village(l.to)?.W,
        o = far?.systems.find(q => !q.ghost && kin(far, q) === k && q.t0 <= g.t && q.t0 + q.dur > g.t - 0.05);
      if (!o) continue;
      s.wired = s.told = true;
      W.assure(s);
      const h = Math.max(1, Math.round(eta * 24));
      g.stats.wired = (g.stats.wired || 0) + 1;
      g.say(
        `Telegraph from ${l.name}: ${called(o.type, o.great).toLowerCase()} over them now. ${o.type === s.type ? 'It' : `Expect ${SYS[s.type].name.toLowerCase()} here. It`} should reach you in about ${h} hour${h > 1 ? 's' : ''}.`,
        'warn',
      );
      tell?.(s);
      break;
    }
  }
}
/** Trains keep the towns of the tribe level: what one has plenty of goes to where there is little. One load each half day. */
export function freight(g, realm) {
  if (g.t < (g.freightT ?? 0)) return;
  g.freightT = g.t + 0.5;
  if (g.isNight) return;
  for (const l of g.lines || []) {
    if (l.kind !== 'rail' || l.still || !railTo(g, l.to)) continue;
    const T = typeof l.to === 'number' && realm?.town(l.to);
    if (!T?.snap) continue;
    const A = realm.view(realm.home),
      B = realm.view(T);
    let best = null;
    for (const k of ['food', 'wood', 'stone', 'cloth', 'clay', 'ore', 'coal', 'brick', 'iron']) {
      const a = (A.res[k] || 0) / A.cap,
        b = (B.res[k] || 0) / B.cap,
        d = a - b;
      if (
        Math.abs(d) > 0.3 &&
        (!best || Math.abs(d) > Math.abs(best.d)) &&
        !realm.loads.some(q => q.res?.[k] && [q.from, q.to].includes(T.id))
      )
        best = { k, d };
    }
    if (best) {
      const out = best.d > 0,
        S = out ? A : B,
        n = Math.min(LOAD, Math.floor((S.res[best.k] || 0) * 0.3));
      if (n >= 5) {
        realm.send(out ? realm.here : T.id, out ? T.id : realm.here, best.k, n);
        g.stats.freight = (g.stats.freight || 0) + n;
      }
    }
  }
}
export const words = l =>
  l.prog < 1 ? `Being laid: ${Math.round(l.prog * 100)}%` : l.why ? `Blocked: ${l.why}` : l.kind === 'rail' ? 'Open' : 'Up';
