// Renders views to shots/. Usage: node tools/shots.mjs name "query" "js run in page before the shot" [WxH]
import { createRequire } from 'module'; import { spawn } from 'child_process'; import fs from 'fs';
const require = createRequire(import.meta.url), { chromium } = require('playwright'), port = 5200 + Math.floor(Math.random() * 700); fs.mkdirSync('shots', { recursive: true });
const srv = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { stdio: 'pipe', detached: true }); await new Promise((r) => srv.stdout.on('data', (d) => /ready/.test(d) && r()));
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const jobs = [], seen = new Set(); for (let i = 2; i < process.argv.length; i += 4) jobs.push(process.argv.slice(i, i + 4));
  await Promise.all(jobs.map(async ([name, q, js, size]) => {
    const [w, h] = (size || '900x700').split('x').map(Number), p = await b.newPage({ viewport: { width: w, height: h } }); p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader/i.test(m.text()) && !seen.has(m.text().slice(0, 300)) && seen.add(m.text().slice(0, 300)) && console.log(name, m.text().match(/ERROR: 0:.*|^> .*/gm)?.slice(0, 6).join('\n').slice(0, 900) ?? m.text().slice(0, 500))); p.on('pageerror', (e) => console.log(name, 'PAGEERROR', e.stack?.slice(0, 800)));
    await p.goto(`http://localhost:${port}/?${q || ''}`); await p.waitForFunction('window.READY', null, { timeout: 110000 }); const t = Date.now();
    // the script may call shot('name') any number of times; otherwise one picture is taken at the end
    const out = await p.evaluate(async ([js, name]) => { const pics = {}, T = window.T, V = T.V; const shot = (n) => { T.st.pipe.fresh = true; T.frame(1); pics[n] = document.getElementById('view').toDataURL('image/png'); }; const r = js ? await eval(`(async()=>{${js}})()`) : null; if (r) console.warn(JSON.stringify(r)); if (!Object.keys(pics).length) shot(name); return pics; }, [js || '', name]);
    for (const [n, url] of Object.entries(out)) fs.writeFileSync(`shots/${n}.png`, Buffer.from(url.split(',')[1], 'base64')); console.log(name, 'ok', Date.now() - t, 'ms');
  }));
} finally { await b.close(); process.kill(-srv.pid); }
