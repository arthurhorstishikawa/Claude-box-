import { describe, expect, it } from 'vitest';
// @ts-ignore plain modules
import { Game, LESSONS } from '../public/highwater/js/village.js';
// @ts-ignore
import { Realm } from '../public/highwater/js/region.js';

const second = () => {
  const r = new Realm(5), g = r.game; g.weather.systems.length = 0; g.weather.head = g.weather.nextFront = 999; for (const k in g.res) g.res[k] = 900; while (g.pop < 24) g.addPerson(g.hearth.x + 1, g.hearth.z + 4);
  for (let z = -4; z < 6; z++) for (let x = -4; x < 5; x++) r.charted.add(x + ',' + z); r.scout().sort((a: any, b: any) => a.days - b.days); expect(r.settle(r.scout()[0], 6, 'Early')).toBe('');
  for (let k = 0; k < 400 && r.towns.length < 2; k++) { g.t += 0.2; r.tick(0.2); } expect(r.towns).toHaveLength(2); return r;
};

describe('Highwater: the tutorial', () => {
  it('is there for the first town, and can be skipped for good', () => {
    const g = new Game(3); expect(g.learning).toBe(true); expect(g.goalAt(LESSONS - 1).text).toBe('Live through a winter'); g.setGuide(false); expect(g.learning).toBe(false); g.stats.rang = true; const at = g.goal, lore = g.lore; g.checkGoals(); expect(g.goal).toBe(at); expect(g.lore).toBe(lore);
    const back = Game.load(JSON.parse(JSON.stringify(g.save()))); expect(back.guide).toBe(false);
  });
  it('growing still counts with it off, and goals brought back pass over what is done without paying for it', () => {
    const g = new Game(3); g.setGuide(false); const got: string[] = []; g.on((t: string) => got.push(t)); const h = g.terrain.home; let f: any; for (let r = 5; r < 30 && !f; r++) for (let a = 0; a < 16 && !f; a++) f = g.place('field', h.x + Math.cos(a) * r, h.z + Math.sin(a) * r, 0, true); f.prog = 1; g.checkGoals(); expect(got).not.toContain('goal');
    const lore = g.lore; g.setGuide(true); expect(g.goal).toBeGreaterThan(0); expect(g.lore).toBe(lore); expect(got).not.toContain('goal'); expect(g.goalAt(g.goal).done()).toBeFalsy();
  });
  it('a second town never starts it, and going home finds the first as it was', () => {
    const r = second(), T = r.towns[1]; expect(r.game.guide).toBe(true); r.visit(T.id); expect(r.game.guide).toBe(false); expect(r.game.learning).toBe(false); const goal = r.game.goal; r.game.checkGoals(); expect(r.game.goal).toBe(goal);
    const L = Realm.load(JSON.parse(JSON.stringify(r.save()))); expect(L.game.guide).toBe(false); r.visit(1); expect(r.game.guide).toBe(true);
  });
  it('second towns in older saves lose it too', () => {
    const r = second(), T = r.towns[1]; delete T.snap.guide; r.visit(T.id); expect(r.game.guide).toBe(false); const d = JSON.parse(JSON.stringify(r.save())), here = d.towns.find((q: any) => q.id === T.id); delete here.snap.guide; expect(Realm.load(d).game.guide).toBe(false);
  });
});
