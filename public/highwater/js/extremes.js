// The rare extremes: a heatwave, a cold front and a great rain far beyond the common run. Each needs the right season and years
// of quiet since the last, so most people meet one of each in a long life. They are the same weather made greater, and obey the same rules.
import { hash2 } from './util.js';

const YEAR = 24,
  APART = 4 * YEAR, // days between two of a kind
  QUIET = 14, // and between any two
  ODDS = { heat: 0.3, cold: 0.16, deluge: 0.2 };

/** What each is called, and what to do about it. A cold front may come as a blizzard when the air is already freezing. */
export const GREAT = {
  heat: {
    name: 'Extreme heatwave',
    tip: 'Heat to kill, for days. Fill cisterns now, keep the midday rest, and have free hands ready for fires. Crops will wither without wells.',
    say: 'Nobody living remembers heat like this. It will not lift for days. Keep people in the shade and near water.',
  },
  cold: {
    name: 'Arctic front',
    tip: 'Air from the pole, about 20° colder within hours, and it stays for days. Stock all the firewood you can. Crops will freeze in the ground.',
    say: 'Air straight from the pole has come down on us. This cold will last for days. Keep every fire fed.',
  },
  blizzard: {
    name: 'Arctic blizzard',
    tip: 'Snow, wind, and then the deepest cold in years, for days. Stock all the firewood you can and keep people in.',
    say: 'Air straight from the pole has come down on us. This cold will last for days. Keep every fire fed.',
  },
  deluge: {
    name: 'Extreme rain',
    tip: 'Days of rain, and a flood above every mark. Move people and food to high ground. Levees may not be enough.',
    say: 'The rain does not stop. The river will rise higher than anyone has seen. Get to high ground.',
  },
};
/** Whether this one is to be an extreme. Drawn from the land and the count of storms, so it disturbs no other chance. */
export function extreme(w, kind, at) {
  const G = (w.greats ||= {}),
    last = Math.max(-99, ...Object.values(G));
  if (at < YEAR * 1.4 || at - (G[kind] ?? -999) < APART || at - last < QUIET) return false;
  if (hash2(w.clim * 7 + w.nextId, Math.floor(at * 10), 97) >= ODDS[kind]) return false;
  G[kind] = at;
  return true;
}
/** Air straight from the pole: far colder than a common front, and slow to leave. It does not reach the tropics, nor come in summer. */
export const polar = (w, season) => season !== 1 && Math.abs(w.lat) > 27;
export function deepen(fr, r, lat) {
  fr.drop = Math.max(fr.drop, r.range(20, 26) * Math.min(1.1, Math.max(0.65, Math.abs(lat) / 45)));
  fr.rec = r.range(3.2, 4.6);
  fr.great = true;
}
