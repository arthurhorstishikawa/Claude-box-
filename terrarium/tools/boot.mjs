// Photographs the start of the game: node tools/boot.mjs
import { createRequire } from 'module'; import { spawn } from 'child_process';
const require = createRequire(import.meta.url), { chromium } = require('playwright'), port = 6800 + Math.floor(Math.random() * 100);
const srv = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { stdio: 'pipe', detached: true }); await new Promise((r) => srv.stdout.on('data', (d) => /ready/.test(d) && r()));
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try { await Promise.all([['p', { width: 390, height: 780 }], ['w', { width: 1180, height: 700 }]].map(async ([n, viewport]) => { const p = await b.newPage({ viewport }); p.on('pageerror', (e) => console.log('PAGEERROR', e.stack?.slice(0, 700)));
  await p.route('**/hdri/**', async (r) => { await new Promise((q) => setTimeout(q, 24000)); await r.continue().catch(() => {}); }); // hold the start back, so each page can be photographed
  await p.addInitScript(() => localStorage.setItem('terrarium.prefs', JSON.stringify({ quality: 'medium', logos: true }))); await p.goto(`http://localhost:${port}/`);
  for (const [i, s] of [[1, '.one'], [2, '.two'], [3, '.three']]) { await p.waitForSelector(s); await p.waitForTimeout(1350); await p.screenshot({ path: `shots/boot_${n}${i}.png` }); }
  await p.waitForSelector('.lod img'); await p.waitForTimeout(900); await p.screenshot({ path: `shots/boot_${n}4.png` }); await p.waitForTimeout(5300); await p.screenshot({ path: `shots/boot_${n}5.png` }); })); } finally { await b.close(); process.kill(-srv.pid); }
