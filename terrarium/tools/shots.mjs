// Renders views to shots/. Usage: node tools/shots.mjs name "query" "js run in page before the shot" [WxH]
import { createRequire } from 'module'; import { spawn } from 'child_process'; import fs from 'fs';
const require = createRequire(import.meta.url), { chromium } = require('playwright'), port = 5200 + Math.floor(Math.random() * 700); fs.mkdirSync('shots', { recursive: true });
const srv = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { stdio: 'pipe', detached: true }); await new Promise((r) => srv.stdout.on('data', (d) => /ready/.test(d) && r()));
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const jobs = []; for (let i = 2; i < process.argv.length; i += 4) jobs.push(process.argv.slice(i, i + 4));
  await Promise.all(jobs.map(async ([name, q, js, size]) => {
    const [w, h] = (size || '900x700').split('x').map(Number), p = await b.newPage({ viewport: { width: w, height: h } }); p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader/i.test(m.text()) && console.log(name, m.text().slice(0, 1500))); p.on('pageerror', (e) => console.log(name, 'PAGEERROR', e.stack?.slice(0, 800)));
    await p.goto(`http://localhost:${port}/?${q || ''}`); await p.waitForFunction('window.READY', null, { timeout: 110000 }); const t = Date.now();
    const url = await p.evaluate(async (js) => { const r = js ? await eval(`(async()=>{${js}})()`) : null; if (r) console.warn(JSON.stringify(r)); window.T.st.pipe.fresh=true; window.T.frame(1); return document.getElementById('view').toDataURL('image/png'); }, js || '');
    fs.writeFileSync(`shots/${name}.png`, Buffer.from(url.split(',')[1], 'base64')); console.log(name, 'ok', Date.now() - t, 'ms');
  }));
} finally { await b.close(); process.kill(-srv.pid); }
