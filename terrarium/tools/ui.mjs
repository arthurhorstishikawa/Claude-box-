// Drives the real app like a person would and photographs each step: node tools/ui.mjs [phone|wide] [script-file]
import { createRequire } from 'module'; import { spawn } from 'child_process'; import fs from 'fs'; import path from 'path';
const require = createRequire(import.meta.url), { chromium } = require('playwright'), mode = process.argv[2] ?? 'phone', port = 6000 + Math.floor(Math.random() * 700); fs.mkdirSync('shots', { recursive: true });
const srv = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { stdio: 'pipe', detached: true }); await new Promise((r) => srv.stdout.on('data', (d) => /ready/.test(d) && r()));
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const p = await b.newPage(mode === 'phone' ? { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true } : { viewport: { width: 1180, height: 760 } }); p.setDefaultTimeout(40000); p.on('console', (m) => m.type() === 'error' && console.log(m.text().slice(0, 600))); p.on('pageerror', (e) => console.log('PAGEERROR', e.stack?.slice(0, 700)));
  await p.addInitScript(() => localStorage.setItem('terrarium.prefs', localStorage.getItem('terrarium.prefs') ?? JSON.stringify({ quality: 'low', met: true, logos: false }))); await p.goto(`http://localhost:${port}/`); await p.waitForFunction('window.game && window.game.w && !document.querySelector(".boot")', null, { timeout: 90000 });
  await p.evaluate(() => { const s = window.game.st; s.governed = false; s.scale = 0.42; s.resize(innerWidth, innerHeight); }); // software rendering is slow; this is about the interface
  const shot = async (n) => { await p.waitForTimeout(500); await p.screenshot({ path: `shots/ui_${n}.png` }); console.log(n); }, g = (s) => p.evaluate(s);
  await (await import(path.resolve(process.argv[3] ?? 'tools/tour.mjs'))).default({ p, shot, g, mode });
} finally { await b.close(); process.kill(-srv.pid); }
