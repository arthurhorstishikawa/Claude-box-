// node build.js  → writes index.html (single self-contained file)
const fs = require('fs'), path = require('path');
const R = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const order = ['src/shaders_sim.js', 'src/shaders_render.js', 'src/mesh.js', 'src/terrain.js', 'src/world.js', 'src/gl.js', 'src/sim.js', 'src/render.js', 'src/app.js'];
const worker = ['src/mesh.js', 'src/terrain.js', 'src/world.js'].map(R).join('\n');
if (/<\/script/i.test(worker)) throw new Error('worker source contains </script');
const js = order.map(R).join('\n');
try { new Function(js); new Function(worker); } catch (e) { console.error('BUILD STOPPED: the script does not parse —', e.message); process.exit(1); }   // never ship a page that cannot start
let html = R('template.html');
html = html.replace('/*CSS*/', () => R('ui.css')).replace('/*WORKER*/', () => worker).replace('/*JS*/', () => js);
fs.writeFileSync(path.join(__dirname, 'index.html'), html);
console.log('index.html', (html.length / 1024).toFixed(0) + ' KB');
