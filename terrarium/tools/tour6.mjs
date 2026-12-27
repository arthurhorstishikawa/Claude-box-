// the remaining corners: keyboard, photo mode, journal, settings, the demijohn
export default async ({ p, shot: snap, g, mode }) => {
  const shot = (n) => snap(`${mode}_${n}`); await g("game.fresh('aviary','Finch aviary')"); await g('game.w.run(4.4)'); await p.waitForTimeout(600);
  await p.keyboard.press(' '); const a = await g('game.speed'); await p.keyboard.press(' '); console.log('space', a, '→', await g('game.speed')); await g('game.setSpeed(0)');
  await p.click('[aria-label=Journal]').catch(() => g("game.show('journal')")); await p.waitForTimeout(700); await shot('journal'); await g('game.close()'); await p.waitForTimeout(300);
  await g("game.show('settings')"); await p.waitForTimeout(500); await shot('settings'); await g('game.close()'); await p.waitForTimeout(300);
  await p.click('.right button >> nth=0'); await p.waitForTimeout(600); await shot('photo'); await p.keyboard.press('Escape'); await p.waitForTimeout(300); console.log('photo mode left', !(await g("document.body.classList.contains('photo')")));
};
