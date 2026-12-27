import { describe, expect, it } from 'vitest';
// @ts-ignore plain modules
import { DAY } from '../public/highwater/js/village.js';
// @ts-ignore
import { Realm } from '../public/highwater/js/region.js';
// @ts-ignore
import { answer, fame, moves } from '../public/highwater/js/moves.js';

const build = (pop = 40, homes = 12, seed = 5) => {
  const r = new Realm(seed), g = r.game; g.era = 3; const w = g.weather, quiet = () => { w.systems.length = 0; w.head = w.nextFront = 9999; }; quiet(); w.update(8.5, 1e-6, 0); g.t = 8.5; g.spirit = 0.8;
  const h = g.terrain.home; let n = 0; for (let q = 5; q < 50 && n < homes; q++) for (let a = 0; a < 30 && n < homes; a++) { const b = g.place('longhouse', h.x + Math.cos(a / 4.8) * q, h.z + Math.sin(a / 4.8) * q, 0, true); if (b) { b.prog = 1; n++; } }
  while (g.pop < pop) g.addPerson(h.x + 1, h.z + 4); for (const k in g.res) g.res[k] = 900; g.bmap = new Map(g.buildings.map((b: any) => [b.id, b])); for (const id of ['hollin', 'saltmere', 'reedwick']) r.village(id);
  const run = (days: number, stop = () => false) => { for (let t = 0; t < days && !stop(); t += 0.01) { g.t += 0.01; if (g.isNight) g.t += 0.4; w.gust = 5; g.weather.now.wind = 5; g.bell = false; moves(g, r); } };
  return { r, g, run };
};
const folk = (r: any) => Object.values(r.villages).reduce((n: number, V: any) => n + V.pop, 0) as number;

describe('Highwater: people move house', () => {
  it('families come to a big village with a reason, and neighbours lose those who leave them', () => {
    const { r, g, run } = build(); const V: any = r.villages; V.saltmere.mood = 'flood'; const was = folk(r), pop = g.pop; let near = 0; const said: string[] = []; g.on((t: string, d: any) => { if (t === 'say') said.push(d.text); });
    run(14); expect(g.stats.movedIn).toBeGreaterThan(5); expect(g.pop).toBe(pop + g.stats.movedIn); expect(said.some(s => /moved here from Saltmere\. The flood/.test(s))).toBe(true);
    for (const p of g.people) if (/^Came from (Saltmere|Hollin|Reedwick)/.test(p.log[0][1])) near++; expect(was - folk(r)).toBe(near); expect(near).toBeGreaterThan(0); expect(g.people.length - pop - near).toBeGreaterThan(0);
    expect(new Set(g.people.map((p: any) => p.name)).size).toBe(g.pop); for (const p of g.people) if (p.mate) expect(g.people.find((q: any) => q.name === p.mate).mate).toBe(p.name);
  });
  it('a small camp and closed gates draw nobody', () => {
    const a = build(); a.g.era = 1; a.run(8); expect(a.g.stats.movedIn).toBeUndefined(); const b = build(); b.g.laws = ['closed']; b.run(8); expect(b.g.stats.movedIn).toBeUndefined();
  });
  it('asks when there are more people than homes, keeps the answer, and saves them while they wait', () => {
    const { r, g, run } = build(40, 4); while (g.pop < g.housing) g.addPerson(g.hearth.x, g.hearth.z + 4); const pop = g.pop; run(20, () => g.movers?.phase === 'wait'); expect(g.movers.phase).toBe('wait'); expect(g.pop).toBe(pop); const n = g.movers.who.length;
    const L = Realm.load(JSON.parse(JSON.stringify(r.save()))); expect(L.game.movers.who).toHaveLength(n); answer(g, r, 'none'); expect(g.pop).toBe(pop); expect(g.movers.phase).toBe('off'); run(1); expect(g.movers).toBeNull(); answer(L.game, L, 'all'); expect(L.game.pop).toBe(pop + n); expect(L.game.movers).toBeNull();
  });
  it('unhappy people leave for a neighbour, who gains them', () => {
    const { r, g, run } = build(); g.spirit = 0.1; g.res.food = 0; g.starving = true; const was = folk(r); run(5); expect(g.stats.movedOut).toBeGreaterThan(0); expect(folk(r)).toBe(was + g.stats.movedOut); expect(g.people.filter((p: any) => p.dead)).toHaveLength(g.stats.movedOut);
  });
  it('a good life is worth more than a poor one, and the whole game runs with it', () => {
    const { r, g } = build(); const a = fame(g).v; g.res.food = 10; g.spirit = 0.2; expect(fame(g).v).toBeLessThan(a); expect(fame(g).bad).toContain('thin stores'); g.spirit = 0.8; g.res.food = 900; for (let k = 0; k < 2 * DAY * 10; k++) { g.weather.systems.length = 0; g.res.food = 900; g.update(0.1); r.tick(0.1 / DAY); } expect(g.pop).toBeGreaterThan(30);
  });
});
