export default async ({ p, shot, g }) => {
  await g(`(()=>{const a=game.w.agents.find(a=>a.sp==='woodlouse');game.select({type:'agent',id:a.id});game.follow()})()`); await p.waitForTimeout(3500); await shot('card'); await p.click('.panel header button'); await p.waitForTimeout(300); await p.click('.place'); await p.waitForTimeout(1500); await shot('shelf'); await p.click('.btn.go'); await shot('new'); await p.click('.panel header button'); await p.waitForTimeout(400); await p.click('[aria-label=Settings]'); await shot('settings');
};
