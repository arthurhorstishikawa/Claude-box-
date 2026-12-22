// The game itself: driving, freight, the winch, sleeping, weather, day and night, and the camera.
{
  const { SIZE, HALF, T: TILE, clamp, lerp, smooth, rng, hash, GRASS, SAND, DIRT, GRAVEL, createWorld, createTile, scout } = PuddleWorld;
  const { createTruck, UPGRADES, SURFACE, HOOK } = HaulTruck;
  const { FREIGHT, freight, PLACES, truckModel, cabModel, CAB } = HaulModels;
  const { U, dome, FAR, makeLawn, makeRain, makeSmoke, makeFlotsam, makeGlass, makeLand, makeMaps, furnish, unmirrored } = HaulScenery;
  const T = THREE, S = HaulSound, $ = id => document.getElementById(id);
  const touch = matchMedia('(pointer:coarse)').matches, lowPower = touch || navigator.hardwareConcurrency <= 4;
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

  // ------------------------------------------------------------------ progress (kept in this browser)
  const KEY = 'small-haul-truck-1';
  const save = { coins: 0, levels: Object.fromEntries(Object.keys(UPGRADES).map(k => [k, 0])), fuel: 90, seed: (Math.random() * 1e9) | 0, mute: false, hour: 8, day: 1, tired: 0, loads: [], runs: 0, at: null, outside: false };
  try { const old = JSON.parse(localStorage.getItem(KEY) || 'null'); if (old) { Object.assign(save, old, { levels: { ...save.levels, ...old.levels } }); save.loads = save.loads.filter(l => FREIGHT[l.kind]); } } catch { /* private mode: play without saving */ }
  const store = () => { if (truck && mode !== 'title') save.at = safe.slice(); try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* ignore */ } };
  const lvl = (k, what) => UPGRADES[k][what][save.levels[k]];

  let world, truck, model, cab, home, mode = 'title', clock = 0, safe = null, sinking = 0, dryTime = 0, lowNote = false, outside = save.outside;
  const seated = () => !outside && (mode === 'drive' || mode === 'sleep');

  // ------------------------------------------------------------------ renderer
  const renderer = new T.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(45, 1, 0.25, 600);
  scene.fog = new T.Fog(0xffffff, 60, 190);
  const hemi = new T.HemisphereLight(0xffffff, 0x6b6a3e, 1), sun = new T.DirectionalLight(0xffffff, 3);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(lowPower ? 1024 : 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 120 });
  scene.add(hemi, sun, sun.target, dome); camera.layers.enable(FAR);
  const lamps = new T.SpotLight(0xffe7bd, 0, 60, 0.62, 0.7, 1.1); scene.add(lamps, lamps.target);
  let shine; const SHINY = ['paint', 'metal', 'glass', 'clear'];
  { // soft studio reflections for paint, chrome and glass
    const env = new T.Scene(), m = new T.Mesh(new T.SphereGeometry(10, 24, 16), new T.ShaderMaterial({ side: T.BackSide, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 d;void main(){vec3 n=normalize(d);vec3 c=n.y>0.?mix(vec3(.95,1.,1.05),vec3(.3,.55,.85),pow(n.y,.6)):mix(vec3(.4,.45,.25),vec3(.12,.16,.06),-n.y);c+=smoothstep(.93,.97,dot(n,normalize(vec3(.5,.75,.35))))*6.;gl_FragColor=vec4(c,1.);}' }));
    env.add(m); const pm = new T.PMREMGenerator(renderer), tex = pm.fromScene(env, 0.02).texture; pm.dispose();
    shine = tex; for (const f of SHINY) { HaulModels.finishes[f].envMap = tex; HaulModels.finishes[f].envMapIntensity = f === 'metal' ? 0.6 : 0.2; }
  }
  const lawn = makeLawn(lowPower ? 5200 : 11000, lowPower ? 38 : 50), rainMesh = makeRain(lowPower ? 900 : 1800), smoke = makeSmoke(lowPower ? 72 : 120, lowPower ? 4 : 7); scene.add(lawn, rainMesh, smoke.mesh);
  // The inside of the cab has a scene and lights of its own, drawn over the world.
  const cabScene = new T.Scene(), paneScene = new T.Scene(), cabHemi = new T.HemisphereLight(0xffffff, 0xa89d88, 1), cabSun = new T.DirectionalLight(0xffffff, 1), cabLamp = new T.PointLight(0xffc987, 0, 3, 1.6), cabEye = new T.PerspectiveCamera(60, 1, 0.03, 12), glass = makeGlass(); cabScene.add(cabHemi, cabSun, cabSun.target, cabLamp);
  const land = makeLand(), maps = makeMaps(renderer); scene.add(land.land, land.water); const flotsam = makeFlotsam(lowPower ? 9 : 16); scene.add(...flotsam.meshes.map(unmirrored)); [lawn, rainMesh, smoke.mesh, dome].forEach(unmirrored);

  // Final pass: a touch of grading, tired eyes that lose focus, and the eyelids themselves.
  const mirror = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType });
  const target = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: lowPower ? 2 : 4 });
  const lens = new T.ShaderMaterial({
    depthTest: false, depthWrite: false, defines: { TAPS: lowPower ? 9 : 14 }, uniforms: { part: { value: 1 }, edge: { value: new T.Vector2(1, 1) }, map: { value: target.texture }, px: { value: new T.Vector2() }, mid: { value: 0.45 }, amt: { value: 0 }, lid: { value: 0 } },
    vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `uniform sampler2D map;uniform vec2 px;uniform float mid,amt,part,lid;uniform vec2 edge;varying vec2 u;
      void main(){ float d=abs(u.y-mid), r=smoothstep(.17,.62,d)*amt; vec3 c=texture2D(map,min(u*part,edge)).rgb; if(r>.02){ float w=1.; for(int i=1;i<TAPS;i++){ float a=float(i)*2.4, l=sqrt(float(i)/float(TAPS-1)); c+=texture2D(map,min((u+vec2(cos(a),sin(a))*l*r*px)*part,edge)).rgb; w+=1.; } c/=w; }
      vec2 q=u-.5; c*=1.-dot(q,q)*.34; float g=dot(c,vec3(.3,.59,.11)); c=mix(vec3(g),c,1.05); if(lid>.001){ float e=(1.-lid)*.62-q.x*q.x*.5*(1.-lid); c*=smoothstep(e+.02,e-.1,abs(q.y)); } gl_FragColor=vec4(c,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
  const lensScene = new T.Scene(), lensCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); { const m = new T.Mesh(new T.PlaneGeometry(2, 2), lens); m.frustumCulled = false; lensScene.add(m); }
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  // `part` is how much of the off-screen buffers is drawn into. Changing it costs nothing, so the
  // picture can trade sharpness for speed mid-drive without a hitch.
  const ratio = Math.min(devicePixelRatio || 1, lowPower ? 1.6 : 2); let portrait = false, part = 1, bufW = 4, bufH = 4;
  const setPart = p => {
    part = p; const m = lowPower ? 0.36 : 0.5; const w = Math.round(bufW * part), h = Math.round(bufH * part);
    target.viewport.set(0, 0, w, h); target.scissor.set(0, 0, w, h); target.scissorTest = true;
    mirror.setSize(Math.max(4, bufW * m | 0), Math.max(4, bufH * m | 0));
    lens.uniforms.part.value = part; lens.uniforms.edge.value.set(part - 0.75 / bufW, part - 0.75 / bufH);
  };
  const setLens = () => { document.body.classList.toggle('cab', seated()); const f = seated() ? (portrait ? 82 : 66) : portrait ? 58 : 46; if (Math.abs(camera.fov - f) > 0.01 || cabEye.aspect !== camera.aspect) { camera.fov = cabEye.fov = f; cabEye.aspect = camera.aspect; } camera.updateProjectionMatrix(); cabEye.updateProjectionMatrix(); };
  const resize = () => {
    const w = innerWidth, h = innerHeight; if (!w || !h) return;
    renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); bufW = w * ratio | 0; bufH = h * ratio | 0; target.setSize(bufW, bufH); setPart(part); camera.aspect = w / h; portrait = w < h; setLens(); lens.uniforms.px.value.set(0.011 * Math.min(1, h / w), 0.011 * Math.min(1, w / h));
  };
  addEventListener('resize', resize); resize();

  // little pictures of each kind of freight
  const icons = {};
  function drawIcons() {
    const s = new T.Scene(), c = new T.PerspectiveCamera(24, 1, 0.1, 20), l = new T.DirectionalLight(0xffffff, 3); c.position.set(2.2, 1.9, 3.1); c.lookAt(0, 0.12, 0); l.position.set(2, 4, 3); s.add(l, new T.HemisphereLight(0xffffff, 0x99a088, 1.6));
    renderer.setPixelRatio(1); renderer.setSize(144, 144, false); renderer.setClearColor(0, 0);
    for (const id in FREIGHT) { const m = load3d(id); s.add(m); renderer.render(s, c); const cv = document.createElement('canvas'); cv.width = cv.height = 144; cv.getContext('2d').drawImage(renderer.domElement, 0, 0); icons[id] = cv.toDataURL(); s.remove(m); }
    resize();
  }

  // ------------------------------------------------------------------ state
  const lots = new Map(); // what stands on each loaded tile
  const tank = () => lvl('tank', 'size'), slots = () => lvl('bed', 'slots');
  const weather = { kind: 'sun', rain: 0, goal: 0, wind: new T.Vector2(0.5, 0.2), gust: 0, wet: 0, left: 30, bolt: 9, flash: 0, dir: 0.6, spins: 0 };
  const protos = {}, load3d = id => (protos[id] ||= freight(id)).clone();

  // ------------------------------------------------------------------ particles
  const PMAX = 420, bits = Array.from({ length: PMAX }, () => ({ life: 0 })), pPos = new Float32Array(PMAX * 3), pCol = new Float32Array(PMAX * 4), pSize = new Float32Array(PMAX); let pNext = 0;
  const pGeo = new T.BufferGeometry(); pGeo.setAttribute('position', new T.BufferAttribute(pPos, 3)); pGeo.setAttribute('tint', new T.BufferAttribute(pCol, 4)); pGeo.setAttribute('size', new T.BufferAttribute(pSize, 1));
  const pMat = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { k: { value: 1 } }, vertexShader: 'attribute vec4 tint;attribute float size;uniform float k;varying vec4 c;void main(){c=tint;vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=size*k/-p.z;gl_Position=projectionMatrix*p;}', fragmentShader: 'varying vec4 c;void main(){float d=length(gl_PointCoord-.5);if(c.a<.01||d>.5)discard;gl_FragColor=vec4(c.rgb,c.a*smoothstep(.5,.28,d));}' });
  const dust = new T.Points(pGeo, pMat); dust.frustumCulled = false; dust.renderOrder = 4; scene.add(unmirrored(dust));
  const puff = (x, y, z, vx, vy, vz, life, size, grow, grav, rgb, a) => { Object.assign(bits[pNext], { x, y, z, vx, vy, vz, life, full: life, size, grow, grav, rgb, a }); pNext = (pNext + 1) % PMAX; };
  function stepBits(dt) {
    bits.forEach((b, i) => {
      if (b.life > 0) { b.life -= dt; b.vy -= b.grav * dt; const w = b.grav < 3 ? 1 : 0.2; b.x += (b.vx + weather.wind.x * w * 0.5) * dt; b.y += b.vy * dt; b.z += (b.vz + weather.wind.y * w * 0.5) * dt; b.size += b.grow * dt; if (b.grav < 3) { b.vx *= 0.97; b.vz *= 0.97; } }
      const on = b.life > 0; pPos[i * 3] = on ? b.x : 0; pPos[i * 3 + 1] = on ? b.y : -99; pPos[i * 3 + 2] = on ? b.z : 0; pSize[i] = on ? b.size : 0;
      if (on) { pCol[i * 4] = b.rgb[0]; pCol[i * 4 + 1] = b.rgb[1]; pCol[i * 4 + 2] = b.rgb[2]; } pCol[i * 4 + 3] = on ? b.a * Math.min(1, (b.life / b.full) * 1.6) : 0;
    });
    for (const k of ['position', 'tint', 'size']) pGeo.attributes[k].needsUpdate = true;
  }
  const WATER = [0.62, 0.68, 0.7], MUD = [0.26, 0.17, 0.1], DUST = { [SAND]: [0.8, 0.63, 0.4], [DIRT]: [0.6, 0.45, 0.31], [GRAVEL]: [0.68, 0.65, 0.6], [GRASS]: [0.62, 0.58, 0.5] }, STEAM = [0.8, 0.82, 0.84];
  const rnd = s => (Math.random() - 0.5) * s;

  // ------------------------------------------------------------------ growing the land
  const names = [['Cold', 'Black', 'Lost', 'Iron', 'Long', 'Broken', 'Raven', 'Wolf', 'Copper', 'Bitter', 'Stone', 'Rain'], ['Ridge', 'Pass', 'Hollow', 'Divide', 'Basin', 'Range', 'Reach', 'Fork', 'Moor', 'Valley']];
  const nameOf = seed => { const r = rng(seed ^ 77); return names.map(l => l[Math.floor(r() * l.length)]).join(' '); };
  let nearby = [], nearAt = [1e9, 0]; // solid things close to the truck
  function solidsNear() { if (Math.hypot(truck.x - nearAt[0], truck.z - nearAt[1]) > 2) { nearAt = [truck.x, truck.z]; nearby = []; for (const t of world.tiles) for (const s of t.solids) if (Math.abs(s.x - truck.x) < 9 && Math.abs(s.z - truck.z) < 9) nearby.push(s); } return nearby; }
  // --- the endless country: grown in the background, furnished in small steps ---
  const pending = new Set(), work = []; let crew = null, turnOf = 0;
  function hire() {
    if (crew) return; crew = [];
    try {
      const url = URL.createObjectURL(new Blob([PuddleWorld.source + ';onmessage=e=>{if(e.data[3]==="scout"){postMessage({seed:e.data[0],places:PuddleWorld.scout(...e.data)});return}const t=PuddleWorld.createTile(...e.data);t.seed=e.data[0];postMessage(t,PuddleWorld.buffersOf(t))}'], { type: 'text/javascript' }));
      const n = clamp((navigator.hardwareConcurrency || 4) - 1, 1, lowPower ? 2 : 4);
      for (let i = 0; i < n; i++) { const w = { busy: false, w: new Worker(url) }; w.w.onmessage = e => { w.busy = false; if (e.data.places) { if (e.data.seed === world.seed) far.push(...e.data.places); } else arrive(e.data); seek(); }; w.w.onerror = () => { crew.splice(crew.indexOf(w), 1); pending.clear(); seek(); }; crew.push(w); }
    } catch { crew = []; }
  }
  const here = () => (truck ? [truck.x, truck.z] : start), far = [], asked = new Set(); let start = [0, 0]; // `far`: places beyond the land that is loaded
  function seek() { // ask for whichever tiles around the truck are missing, nearest first
    if (!world) return;
    for (const [tx, tz] of world.wanted(...here())) {
      const key = tx + ',' + tz, args = [world.seed, tx, tz, lowPower ? 0.65 : 1]; if (pending.has(key)) continue;
      if (crew.length) { const free = crew.find(w => !w.busy); if (!free) return; free.busy = true; pending.add(key); free.w.postMessage(args); }
      else { if (pending.size) return; pending.add(key); setTimeout(() => { const t = createTile(...args); t.seed = args[0]; arrive(t); seek(); }, 30); return; } // no workers here: grow it in place
    }
    // with nothing left to grow, send someone to look further out for places that want freight
    const [x, z] = here().map(v => Math.round(v / SIZE)); for (const [dx, dz] of [[2, 0], [0, 2], [-2, 0], [0, -2], [2, 2], [-2, -2], [2, -2], [-2, 2]]) { const tx = x + dx, tz = z + dz, key = tx + ',' + tz; if (asked.has(key)) continue; const free = crew.find(w => !w.busy); if (!free) return; asked.add(key); free.busy = true; free.w.postMessage([world.seed, tx, tz, 'scout']); return; }
  }
  function arrive(tile) {
    if (tile.seed !== world.seed) return; const key = tile.tx + ',' + tile.tz; pending.delete(key);
    if (Math.abs(tile.tx - Math.round(here()[0] / SIZE)) > 1 || Math.abs(tile.tz - Math.round(here()[1] / SIZE)) > 1) return; // you turned round meanwhile
    const old = world.install(tile); if (old) forget(old);
    const g = furnish(tile, lowPower); lots.set(tile, g); g.group.visible = false; scene.add(g.group); nearAt = [1e9, 0];
    const step = f => work.push(() => { if (lots.get(tile) === g) f(); }); maps.jobs(tile).forEach(step); g.jobs.forEach(step);
    step(() => {
      const K = TILE / 4, c = document.createElement('canvas'); c.width = c.height = K; c.getContext('2d').putImageData(new ImageData(tile.map, K, K), 0, 0); tile.canvas = c;
      tile.H = tile.splat = tile.flow = tile.state = tile.kind = tile.map = null; // now held by the world and the graphics chip
      g.group.visible = true; tile.ready = true;
    });
  }
  function forget(tile) { const g = lots.get(tile); if (g) { g.dispose(); lots.delete(tile); } }
  function labour(ms) { const t = performance.now(); while (work.length && performance.now() - t < ms) work.shift()(); }
  // Starts a new land, or picks up where you parked. Resolves once there is enough of it to drive on.
  function grow(seed) {
    for (const g of lots.values()) g.dispose(); lots.clear(); work.length = 0; pending.clear(); far.length = 0; asked.clear(); offers.clear();
    hire(); world = createWorld(seed); truck = null; sinking = 0; acc = 0;
    home = scout(seed, 0, 0).find(h => h.id === 'home'); const f = home.face, at = save.at || [home.stop.x + Math.sin(f) * 1, home.stop.z + Math.cos(f) * 1, f]; start = at.slice(0, 2);
    return new Promise(done => {
      const wait = () => {
        labour(20); seek();
        if (!truck && world.inside(...start)) {
          truck = createTruck(world, save.levels); truck.place(...at); safe = at.slice(); trail = [safe];
          Object.assign(weather, { kind: 'sun', goal: 0, rain: 0, wet: 0, left: 40 }); save.fuel = Math.min(save.fuel, tank()); rebuild(); hud(); snapCamera();
        }
        const ready = world.tiles.filter(t => t.ready).length; if (!$('play').hidden && $('play').disabled) $('play').textContent = `Laying out the land ${Math.min(9, ready)}/9`;
        if (truck && world.clearance(truck.x, truck.z) > 62) done(); else setTimeout(wait, 16);
      };
      wait();
    });
  }
  const scrap = g => { g.parent.remove(g); g.traverse(o => o.geometry && o.geometry.dispose()); };
  function rebuild() {
    if (model) { model.cargo.clear(); scrap(model.group); scrap(cab.group); scrap(cab.pane); }
    model = truckModel(save.levels); scene.add(model.group); cab = cabModel(save.levels); cab.glass.material = glass; cabScene.add(cab.group); paneScene.add(cab.pane);
    for (const f of SHINY) { cab.inside[f].envMap = shine; cab.inside[f].envMapIntensity = 0.3; } showLoad();
  }
  function showLoad() {
    model.cargo.clear(); let y = 0, m = 0; save.loads.slice().sort((a, b) => (FREIGHT[a.kind].last || 0) - (FREIGHT[b.kind].last || 0) || FREIGHT[b.kind].mass - FREIGHT[a.kind].mass).forEach(l => { const f = FREIGHT[l.kind], o = load3d(l.kind); o.position.y = y; model.cargo.add(o); y += f.h; m += f.mass; }); truck.load = m; truck.loadTop = y;
    $('slots').innerHTML = Array.from({ length: slots() }, (_, i) => { const l = save.loads[i]; return `<span>${l ? `<img alt="${FREIGHT[l.kind].name}" src="${icons[l.kind]}"><b style="width:${Math.round(l.cond * 100)}%"></b>` : ''}</span>`; }).join('');
  }

  // ------------------------------------------------------------------ freight
  const SENDS = { home: ['crates', 'machine', 'drums'], sawmill: ['planks', 'planks', 'crates'], quarry: ['blocks', 'blocks', 'drums'], farm: ['hay', 'crates', 'hay'], camp: ['logs', 'logs', 'planks'], drill: ['pipes', 'drums', 'machine'] }, offers = new Map();
  const between = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), km = u => (u * 2 < 950 ? Math.round(u / 5) * 10 + ' m' : (u / 500).toFixed(1) + ' km'), bearing = (dx, dz) => ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'][Math.round(((Math.atan2(dx, dz) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8];
  function offersAt(h) { // three jobs at every stop: one close, one further, one a long haul
    const had = offers.get(h.key); if (had && had.day === save.day && had.list.length) return had.list;
    const r = rng((hash(h.x | 0, h.z | 0) * 1e9 | 0) + save.day * 31 + save.runs * 7), seen = new Set([h.key]), all = [...world.houses, ...far].filter(p => !seen.has(p.key) && seen.add(p.key) && between(p, h) > 24).sort((a, b) => between(a, h) - between(b, h)), list = [], used = new Set();
    for (const [a, b] of [[0, 0.22], [0.22, 0.6], [0.6, 1]]) { const from = Math.floor(all.length * a), n = Math.max(1, Math.floor(all.length * b) - from), p = all[from + Math.floor(r() * n)]; if (!p || used.has(p.key)) continue; used.add(p.key); const kind = SENDS[h.id][Math.floor(r() * 3)], f = FREIGHT[kind], d = between(p, h); list.push({ kind, to: { key: p.key, id: p.id, x: p.stop.x, z: p.stop.z }, dist: d, pay: Math.round((16 + d * 0.36) * (0.6 + f.mass * 0.7) * f.rate), cond: 1 }); }
    offers.set(h.key, { day: save.day, list }); return list;
  }
  let place = null; // the stop you are parked at
  function accept(i) { const list = offersAt(place), job = list[i]; if (!job || save.loads.length >= slots()) return; list.splice(i, 1); save.loads.push({ ...job, from: place.key }); showLoad(); truck.vy -= 0.35; S.drop(); vibrate(25); store(); toast(`${FREIGHT[job.kind].name} for ${PLACES[job.to.id]}`, 'good'); sheet(); }
  function abandon(i) { // no pay and no fine; hand it back where you got it, undamaged, and it goes back on the list
    const l = save.loads[i]; if (!l) return; save.loads.splice(i, 1); if (place && l.from === place.key && l.cond > 0.92) offersAt(place).push(l);
    showLoad(); S.drop(); vibrate(25); store(); toast(`${FREIGHT[l.kind].name} abandoned`); if (!save.loads.length && !place) closeSheet(); else sheet();
  }
  function deliver() {
    for (const l of save.loads.filter(l => l.to.key === place.key)) { const pay = Math.round(l.pay * (l.cond > 0.92 ? 1 : l.cond)); save.loads.splice(save.loads.indexOf(l), 1); save.coins += pay; save.runs++; offers.delete(place.key); S.coin(2); vibrate(30); toast(l.cond > 0.92 ? `${FREIGHT[l.kind].name} delivered in good order. +${pay}` : `${FREIGHT[l.kind].name} delivered at ${Math.round(l.cond * 100)}%. +${pay}`, 'good'); showLoad(); hud(); store(); }
  }
  const hurt = (n) => { if (!save.loads.length || !(n > 0)) return; for (const l of save.loads) l.cond = Math.max(0.05, l.cond - n * FREIGHT[l.kind].fragile / lvl('bed', 'hold')); };

  // ------------------------------------------------------------------ HUD
  const toast = (text, cls = '') => { const d = document.createElement('div'); d.textContent = text; d.className = cls; $('toast').append(d); while ($('toast').children.length > 2) $('toast').firstChild.remove(); setTimeout(() => d.remove(), 2600); };
  const hud = () => { $('coins').textContent = save.coins; }, gauge = () => { const f = clamp(save.fuel / tank(), 0, 1); $('fuel').style.transform = `scaleX(${f.toFixed(3)})`; $('tank').classList.toggle('low', f < 0.22); $('awake').style.transform = `scaleX(${(1 - save.tired).toFixed(3)})`; $('rest').classList.toggle('low', save.tired > 0.72); [...$('slots').children].forEach((e, i) => { const l = save.loads[i], b = e.querySelector('b'); if (l && b) { b.style.width = Math.round(l.cond * 100) + '%'; b.className = l.cond < 0.6 ? 'low' : ''; } }); };
  const ICON = {
    sun: '<svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="6" fill="#f5a800"/><g stroke="#f5a800" stroke-width="2.6" stroke-linecap="round"><path d="M14 2v3M14 23v3M2 14h3M23 14h3M5.500 5.500l2 2M20.500 20.500l2 2M22.500 5.500l-2 2M7.500 20.500l-2 2"/></g></svg>',
    rain: '<svg viewBox="0 0 28 28"><path d="M8 17a5 5 0 0 1 .6-10A7 7 0 0 1 22 9a4 4 0 0 1-1 8z" fill="#7f97a5"/><path d="M9 20l-1.500 4M14 20l-1.500 4M19 20l-1.500 4" stroke="#2f7fd0" stroke-width="2.600" stroke-linecap="round"/></svg>',
    storm: '<svg viewBox="0 0 28 28"><path d="M8 16a5 5 0 0 1 .6-10A7 7 0 0 1 22 8a4 4 0 0 1-1 8z" fill="#46545e"/><path d="M15 13l-5 7h4l-1.500 6 6-8h-4l2-5z" fill="#ffc928"/></svg>',
    flood: '<svg viewBox="0 0 28 28"><path d="M8 13a4.500 4.500 0 0 1 .6-9A6.500 6.500 0 0 1 21 6a3.500 3.500 0 0 1-1 7z" fill="#46545e"/><path d="M3 18q2.750-3 5.500 0t5.500 0 5.500 0 5.500 0M3 23.500q2.750-3 5.500 0t5.500 0 5.500 0 5.500 0" fill="none" stroke="#2f7fc4" stroke-width="2.600" stroke-linecap="round"/></svg>',
    on: '<svg viewBox="0 0 28 28"><path d="M5 11h4l6-5v16l-6-5H5z" fill="#1d2b1c"/><path d="M18.500 10q3 4 0 8M21.500 7q5.500 7 0 14" fill="none" stroke="#1d2b1c" stroke-width="2.200" stroke-linecap="round"/></svg>',
    off: '<svg viewBox="0 0 28 28"><path d="M5 11h4l6-5v16l-6-5H5z" fill="#1d2b1c"/><path d="M19 11l6 6M25 11l-6 6" stroke="#d8331f" stroke-width="2.600" stroke-linecap="round"/></svg>',
  };
  // flood water on the map: a coarse look at which land is under
  const wetMap = document.createElement('canvas'), wetSize = 56, wetView = 128; wetMap.width = wetMap.height = wetSize; const wetCtx = wetMap.getContext('2d'), wetPix = wetCtx.createImageData(wetSize, wetSize), wetAt = [0, 0]; let wetIn = 0;
  function paintFlood() {
    wetAt[0] = truck.x; wetAt[1] = truck.z; const s = wetView / wetSize;
    for (let j = 0, o = 0; j < wetSize; j++) for (let i = 0; i < wetSize; i++, o += 4) { const k = world.cellAt(truck.x + (i + 0.5) * s - wetView / 2, truck.z + (j + 0.5) * s - wetView / 2), d = world.level - world.H[k]; wetPix.data[o] = 74; wetPix.data[o + 1] = 122; wetPix.data[o + 2] = 150; wetPix.data[o + 3] = clamp(d * 1400, 0, 215); }
    wetCtx.putImageData(wetPix, 0, 0);
  }
  function paintMap() {
    const c = $('map'), x = c.getContext('2d'), w = c.width, view = 90, k = w / view; x.save(); x.fillStyle = '#5a6a44'; x.fillRect(0, 0, w, w); x.translate(w / 2, w / 2); x.rotate(truck.yaw + Math.PI); // the truck's nose points up
    x.translate(-truck.x * k, -truck.z * k); for (const t of world.tiles) if (t.canvas) x.drawImage(t.canvas, (t.tx * SIZE - HALF) * k - 0.3, (t.tz * SIZE - HALF) * k - 0.3, SIZE * k + 0.6, SIZE * k + 0.6);
    if (world.rise > 0.03) { if (--wetIn < 0) { wetIn = 4; paintFlood(); } x.drawImage(wetMap, (wetAt[0] - wetView / 2) * k, (wetAt[1] - wetView / 2) * k, wetView * k, wetView * k); }
    for (const h of world.houses) if (Math.hypot(h.x - truck.x, h.z - truck.z) < 60) { x.save(); x.translate(h.x * k, h.z * k); x.rotate(-truck.yaw - Math.PI); x.fillStyle = '#fff'; x.fillRect(-9, -9, 18, 18); x.fillStyle = '#2b2d2f'; x.fillRect(-6, -6, 12, 12); x.restore(); }
    for (const p of world.pumps) if (Math.hypot(p.x - truck.x, p.z - truck.z) < 60) { x.save(); x.translate(p.x * k, p.z * k); x.rotate(-truck.yaw - Math.PI); x.fillStyle = '#fff'; x.fillRect(-9, -11, 18, 22); x.fillStyle = '#d8331f'; x.fillRect(-6, -8, 12, 16); x.fillStyle = '#fff'; x.fillRect(-3, -5, 6, 4); x.restore(); }
    x.restore();
    const a = truck.yaw + Math.PI, pin = (px, pz, draw) => { const dx = px - truck.x, dz = pz - truck.z, hx = (dx * Math.cos(a) - dz * Math.sin(a)) * k, hz = (dx * Math.sin(a) + dz * Math.cos(a)) * k, f = Math.min(1, (w / 2 - 22) / Math.max(Math.abs(hx), Math.abs(hz), 1)); x.save(); x.translate(w / 2 + hx * f, w / 2 + hz * f); draw(); x.restore(); }; // sticks to the rim when out of view
    pin(home.x, home.z, () => { x.fillStyle = '#fff'; x.beginPath(); x.arc(0, 0, 16, 0, 7); x.fill(); x.fillStyle = '#a84a1c'; x.beginPath(); x.moveTo(-11, 0); x.lineTo(0, -10); x.lineTo(11, 0); x.lineTo(7, 0); x.lineTo(7, 8); x.lineTo(-7, 8); x.lineTo(-7, 0); x.fill(); });
    for (const l of save.loads) pin(l.to.x, l.to.z, () => { x.fillStyle = '#1b1d1c'; x.beginPath(); x.arc(0, 0, 15, 0, 7); x.fill(); x.fillStyle = '#ffb02e'; x.beginPath(); x.moveTo(-5, 9); x.lineTo(-5, -9); x.lineTo(9, -4); x.lineTo(-2, 1); x.lineTo(-2, 9); x.fill(); });
    x.fillStyle = '#fff'; x.strokeStyle = '#1d2b1c'; x.lineWidth = 3; x.beginPath(); x.moveTo(w / 2, w / 2 - 13); x.lineTo(w / 2 + 10, w / 2 + 10); x.lineTo(w / 2, w / 2 + 5); x.lineTo(w / 2 - 10, w / 2 + 10); x.closePath(); x.stroke(); x.fill();
  }

  // --- the sheet: jobs, workshop, land ---
  let tab = 'jobs', sure = -1; // sure: the load whose Abandon button has been pressed once
  function sheet() {
    if (!place) tab = 'load';
    const cap = s => s[0].toUpperCase() + s.slice(1);
    $('sheet').querySelector('header').innerHTML = [['jobs', 'Jobs'], ['load', 'Cargo'], ['up', 'Workshop'], ['land', 'Land']].filter(([k]) => place || k === 'load').map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${n}</button>`).join('') + '<button id="close" aria-label="Back to the truck">×</button>';
    const full = save.loads.length >= slots();
    $('body').innerHTML = tab === 'jobs' ? `<h2>${cap(PLACES[place.id])}</h2>` + (full ? `<p class="note">The bed is full. Deliver or abandon ${save.loads.length > 1 ? 'a load' : 'your load'} first, or fit a bigger bed.</p>` : '') + offersAt(place).map((j, i) => { const f = FREIGHT[j.kind]; return `<div class="up job"><img alt="" src="${icons[j.kind]}"><h3>${f.name}</h3><p>To ${PLACES[j.to.id]}, ${km(j.dist)} ${bearing(j.to.x - place.x, j.to.z - place.z)}. ${(f.mass * 7).toFixed(1)} t${f.fragile > 0.7 ? ', fragile' : ''}</p><button class="buy" data-job="${i}" ${full ? 'disabled' : ''} aria-label="Take this load for ${j.pay} coins">${j.pay}</button></div>`; }).join('') + (offersAt(place).length ? '' : '<p class="note">Nothing more to send today. Come back tomorrow.</p>')
      : tab === 'load' ? (save.loads.map((l, i) => `<div class="up job"><img alt="" src="${icons[l.kind]}"><h3>${FREIGHT[l.kind].name}</h3><p>To ${PLACES[l.to.id]}, ${km(Math.hypot(l.to.x - truck.x, l.to.z - truck.z))} ${bearing(l.to.x - truck.x, l.to.z - truck.z)}. Pays ${l.pay}, ${Math.round(l.cond * 100)}% intact</p><button class="buy drop${sure === i ? ' sure' : ''}" data-drop="${i}" aria-label="${sure === i ? 'Yes, abandon' : 'Abandon'} ${FREIGHT[l.kind].name}">${sure === i ? 'Sure?' : 'Abandon'}</button></div>`).join('') || '<p class="note">Nothing on board.</p>') + (save.loads.length ? '<p class="note">An abandoned job pays nothing, but costs nothing either.</p>' : '')
      : tab === 'up' ? Object.entries(UPGRADES).map(([k, u]) => { const l = save.levels[k], cost = u.costs[l]; return `<div class="up"><h3>${u.name}<span class="pips">${u.costs.map((_, i) => `<u class="${i < l ? 'on' : ''}"></u>`).join('')}</span></h3><p>${cost ? 'Next: ' + u.notes[l + 1] : u.notes[l]}</p><button class="buy" data-buy="${k}" ${!cost || cost > save.coins ? 'disabled' : ''} aria-label="${cost ? `Buy ${u.name} for ${cost} coins` : `${u.name} is fully upgraded`}">${cost || 'Best'}</button></div>`; }).join('')
      : `<div class="land"><h3>${nameOf(save.seed)}</h3><p>Day ${save.day}, ${save.runs} ${save.runs === 1 ? 'load' : 'loads'} delivered. The country runs on for ever in every direction. You can also move your yard to an entirely new land: the truck, its parts and your coins come along, freight on board does not.</p><button class="wide" id="regrow">Move to a new land</button></div>`;
  }
  const openSheet = t => { tab = t || tab; sure = -1; mode = 'garage'; document.body.classList.add('busy'); $('sheet').hidden = false; input.reset(); setLens(); sheet(); }, closeSheet = () => { mode = 'drive'; document.body.classList.remove('busy'); $('sheet').hidden = true; setLens(); snapCamera(); };
  $('sheet').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const asked = sure; sure = -1;
    if (b.id === 'close') closeSheet();
    else if (b.dataset.drop) { const i = +b.dataset.drop; if (asked === i) abandon(i); else { sure = i; sheet(); } }
    else if (b.dataset.tab) { tab = b.dataset.tab; sheet(); $('body').scrollTop = 0; }
    else if (b.dataset.job) accept(+b.dataset.job);
    else if (b.dataset.buy) { const k = b.dataset.buy, cost = UPGRADES[k].costs[save.levels[k]]; if (!cost || cost > save.coins) return; save.coins -= cost; save.levels[k]++; if (k === 'tank') save.fuel = tank(); store(); S.buy(); rebuild(); const { x, z, yaw } = truck; truck.place(x, z, yaw); truck.vy = 0.8; hud(); sheet(); }
    else if (b.id === 'regrow') veil('Driving to a new land', async () => { save.seed = (Math.random() * 1e9) | 0; save.fuel = tank(); save.loads = []; save.at = null; await grow(save.seed); store(); closeSheet(); toast(`Welcome to ${nameOf(save.seed)}`, 'good'); });
  });
  function veil(text, fn) { $('veil').firstElementChild.textContent = text; $('veil').classList.add('on'); setTimeout(async () => { await fn(); $('veil').classList.remove('on'); }, 380); }

  // ------------------------------------------------------------------ input
  const keys = {}, pad = { steer: 0, go: 0, back: 0, reel: 0 }; let low = false, lookX = 0, lookY = 0, lookHeld = false, lookRest = 0;
  const input = {
    read() {
      const l = keys.ArrowLeft || keys.KeyA, r = keys.ArrowRight || keys.KeyD, go = Math.max(keys.ArrowUp || keys.KeyW ? 1 : 0, pad.go), back = Math.max(keys.ArrowDown || keys.KeyS || keys.Space ? 1 : 0, pad.back);
      return { steer: clamp((l ? 1 : 0) - (r ? 1 : 0) + pad.steer, -1, 1), go, back, low, reel: truck.winch && (keys.KeyE || pad.reel) ? 1 : 0 };
    },
    reset() { for (const k in keys) keys[k] = false; pad.steer = pad.go = pad.back = pad.reel = 0; $('knob').style.transform = ''; for (const b of ['go', 'back', 'winch']) $(b).classList.remove('on'); },
  };
  const setLow = on => { low = on; $('low').setAttribute('aria-pressed', on); S.clunk(); }, setView = () => { outside = !outside; save.outside = outside; lookX = lookY = 0; setLens(); snapCamera(); };
  addEventListener('keydown', e => {
    if (mode === 'title') return; if (e.code === 'Escape' && mode === 'garage') return closeSheet(); if (mode !== 'drive' || e.repeat) { if (mode === 'drive' && /^(Arrow|Space)/.test(e.code)) e.preventDefault(); return; }
    keys[e.code] = true; if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (e.code === 'KeyR') nextWeather(); if (e.code === 'KeyJ') $('slots').click(); if (e.code === 'KeyM') $('sound').click(); if (e.code === 'KeyQ') setLow(!low); if (e.code === 'KeyV') setView(); if (e.code === 'KeyE' && !truck.winch) { keys.KeyE = false; hook(); } if (e.code === 'KeyX' && truck.winch) unhook(); if (e.code === 'KeyZ' && !$('sleep').hidden) goToBed(); if ((e.code === 'KeyG' || e.code === 'Enter') && !$('act').hidden) $('act').click();
  });
  addEventListener('keyup', e => { keys[e.code] = false; }); addEventListener('blur', () => input.reset());
  const touchOn = () => document.body.classList.add('touch'); if (touch) touchOn(); addEventListener('touchstart', touchOn, { once: true, passive: true });
  { // steering: put a thumb anywhere on the left and slide
    const z = $('steer'); let id = null, x0 = 0;
    const move = x => { const v = clamp((x - x0) / 50, -1, 1); pad.steer = -Math.sign(v) * Math.pow(Math.abs(v), 1.35); $('knob').style.transform = `translateX(${v * 44}px)`; };
    z.addEventListener('pointerdown', e => { if (id !== null) return; id = e.pointerId; x0 = e.clientX; try { z.setPointerCapture(id); } catch { /* fine */ } e.preventDefault(); });
    z.addEventListener('pointermove', e => { if (e.pointerId === id) move(e.clientX); });
    for (const t of ['pointerup', 'pointercancel']) z.addEventListener(t, e => { if (e.pointerId === id) { id = null; pad.steer = 0; $('knob').style.transform = ''; } });
    for (const k of ['go', 'back']) { const b = $(k); b.addEventListener('pointerdown', e => { pad[k] = 1; b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch { /* fine */ } e.preventDefault(); }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => { pad[k] = 0; b.classList.remove('on'); }); }
    // look around by dragging anywhere else
    const v = $('view'); let at = null; v.addEventListener('pointerdown', e => { if (at || mode !== 'drive') return; at = [e.pointerId, e.clientX, e.clientY]; lookHeld = true; try { v.setPointerCapture(e.pointerId); } catch { /* fine */ } });
    v.addEventListener('pointermove', e => { if (!at || e.pointerId !== at[0]) return; const k = 3.2 / Math.min(innerWidth, innerHeight * 1.4); lookX = clamp(lookX + (e.clientX - at[1]) * k, -2.9, 2.9); lookY = clamp(lookY + (e.clientY - at[2]) * k, -0.75, 0.6); at[1] = e.clientX; at[2] = e.clientY; });
    for (const t of ['pointerup', 'pointercancel']) v.addEventListener(t, e => { if (at && e.pointerId === at[0]) { at = null; lookHeld = false; lookRest = 1.4; } });
    { const b = $('winch'); b.addEventListener('pointerdown', e => { e.preventDefault(); if (!truck.winch) { hook(); return; } pad.reel = 1; b.classList.add('on'); try { b.setPointerCapture(e.pointerId); } catch { /* fine */ } }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => { pad.reel = 0; b.classList.remove('on'); }); }
    document.addEventListener('contextmenu', e => e.preventDefault()); document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('dblclick', e => e.preventDefault());
  }
  $('low').onclick = () => setLow(!low); $('look').onclick = setView; $('unhook').onclick = () => unhook(); $('sleep').onclick = () => goToBed(); $('sky').onclick = () => nextWeather();
  $('sound').onclick = () => { save.mute = !save.mute; store(); S.mute(save.mute); $('sound').innerHTML = ICON[save.mute ? 'off' : 'on']; };
  $('sound').innerHTML = ICON[save.mute ? 'off' : 'on']; S.mute(save.mute);
  document.addEventListener('visibilitychange', () => { S.pause(document.hidden); input.reset(); if (document.hidden) store(); });

  // ------------------------------------------------------------------ weather
  const SKY = { sun: { top: 0x4f8fc4, low: 0xc6d6dc, light: 3.1, amb: 1.15, wind: 0.8, rain: 0, col: 0xfff0d8 }, rain: { top: 0x66757f, low: 0xa3adb0, light: 1.2, amb: 1.35, wind: 1.8, rain: 1, col: 0xe4eaee }, storm: { top: 0x2a333a, low: 0x69757b, light: 0.7, amb: 1.1, wind: 5.6, rain: 2.4, col: 0xcfdbe4 }, flood: { top: 0x3b4549, low: 0x7b8483, light: 0.9, amb: 1.2, wind: 3.4, rain: 2.8, col: 0xd8dcd6 } }, wild = () => weather.kind === 'storm' || weather.kind === 'flood';
  const now = { top: new T.Color(SKY.sun.top), low: new T.Color(SKY.sun.low), col: new T.Color(SKY.sun.col), light: 3.3, amb: 1.25 }, tmpC = new T.Color();
  function setWeather(k, hush) {
    const was = weather.kind; weather.kind = k; weather.left = { sun: 70, rain: 60, storm: 50, flood: 50 }[k] + Math.random() * 20; weather.dir += rnd(2); $('sky').innerHTML = ICON[k]; $('sky').setAttribute('aria-label', `Weather: ${k}. Tap to change`);
    if (mode === 'title' || hush) return;
    toast({ sun: 'The sky is clearing', rain: 'Rain. The tracks are turning to mud', storm: 'Storm! Streams are starting to run', flood: 'Flood! The lakes are rising. Get to high ground' }[k], k === 'flood' ? 'bad' : '');
  }
  const nextWeather = () => setWeather({ sun: 'rain', rain: 'storm', storm: 'flood', flood: 'sun' }[weather.kind]);
  let sight = 40, day = 1, night = 0;
  function stepWeather(dt) {
    if (mode === 'drive' && (weather.left -= dt) < 0) setWeather(weather.kind === 'sun' ? (weather.spins++ % 2 ? 'storm' : 'rain') : weather.kind === 'storm' && Math.random() < 0.5 ? 'flood' : 'sun'); // every other storm turns into a flood
    const s = SKY[weather.kind], e = 1 - Math.exp(-dt / 3.2);
    weather.rain += clamp(s.rain - weather.rain, -dt * 0.45, dt * 0.28); weather.wet += (Math.min(1, weather.rain * 1.4) - weather.wet) * (1 - Math.exp(-dt / (weather.rain > 0.1 ? 7 : 26)));
    now.top.lerp(tmpC.set(s.top), e); now.low.lerp(tmpC.set(s.low), e); now.col.lerp(tmpC.set(s.col), e); now.light += (s.light - now.light) * e; now.amb += (s.amb - now.amb) * e;
    weather.gust = 0.55 + 0.45 * Math.sin(clock * 0.9) * Math.sin(clock * 0.37 + 2) + 0.35 * Math.max(0, Math.sin(clock * 2.3 + Math.sin(clock * 0.6) * 3));
    const w = s.wind * weather.gust, a = weather.dir + Math.sin(clock * 0.21) * 0.4; weather.wind.x += (Math.cos(a) * w - weather.wind.x) * e; weather.wind.y += (Math.sin(a) * w - weather.wind.y) * e;
    weather.flash *= Math.exp(-dt * 5);
    if (wild() && weather.rain > 1.6 && (weather.bolt -= dt) < 0) { weather.bolt = 6 + Math.random() * 9; weather.flash = calm ? 0.15 : 0.8; if (mode === 'drive') S.thunder(0.4 + Math.random() * 1.4); }
    const f = weather.flash;
    // where the sun is. By night the same light is the moon, dim and blue; they swap while both are dark.
    const t = (save.hour - 5.5) / 15, up = t > 0 && t < 1 ? Math.sin(t * Math.PI) : -Math.sin(((save.hour + 3.5) % 24) / 9 * Math.PI); day = smooth(-0.06, 0.24, up); const dusk = smooth(0.5, 0.05, up) * day;
    if (up > 0) { const a = Math.round(t * Math.PI / 0.004) * 0.004; U.uSun.value.set(Math.cos(a) * 0.95, Math.max(0.16, Math.sin(a)), 0.42).normalize(); } else U.uSun.value.set(-0.45, 0.72, -0.4).normalize();
    const shineK = up > 0 ? smooth(0.0, 0.3, up) : 0.13; U.uNight.value = (1 - day) * smooth(0.9, 0.1, weather.rain);
    U.uSkyTop.value.copy(now.top).lerp(tmpC.set(0x54506a), dusk * 0.35).multiplyScalar(lerp(0.035, 1, day)).lerp(tmpC.set(0xc8d6ee), f * 0.6); U.uSkyLow.value.copy(now.low).lerp(tmpC.set(0xe39a62), dusk * 0.5 * smooth(1.2, 0, weather.rain)).multiplyScalar(lerp(0.055, 1, day)).lerp(tmpC.set(0xe6edf7), f * 0.5); U.uSunCol.value.copy(now.col).multiplyScalar(smooth(1, 3, now.light) * 1.2 * shineK);
    U.uWet.value = weather.wet; U.uRain.value = weather.rain; U.uWind.value.copy(weather.wind); U.uRunoff.value = world.runoff; U.uFill.value = world.fill; U.uSoak.value = world.soak; U.uRise.value = world.rise; U.uFlood.value = world.rise > 0.002 ? world.level : -99; U.uFloodOn.value = smooth(0.01, 0.12, world.rise); U.uTide.value = world.tide;
    scene.fog.color.copy(U.uSkyLow.value); // the haze starts nearer in rain, and always hides where the grown land ends
    sight += (Math.min(lerp(96, 66, clamp(weather.rain / 2.4, 0, 1)), Math.max(16, world.clearance(camera.position.x, camera.position.z) - 5)) - sight) * (1 - Math.exp(-dt * 1.5)); scene.fog.far = sight; scene.fog.near = sight * lerp(0.42, 0.16, clamp(weather.rain / 2.4, 0, 1));
    sun.color.copy(now.col).lerp(tmpC.set(up > 0 ? 0xff9a52 : 0x8fa9d8), up > 0 ? dusk * 0.65 : 0.9); sun.intensity = now.light * shineK + f * 3; hemi.color.copy(now.top).lerp(tmpC.set(0xffffff), 0.55); hemi.intensity = now.amb * lerp(0.17, 1, day) + f; night = Math.max(1 - day, weather.rain > 1.8 ? 0.55 : 0);
    rainMesh.visible = weather.rain > 0.03;
  }

  // ------------------------------------------------------------------ on the road
  let buzz = 0, filling = false, bill = 0, stuckFor = 0, stuck = false, overFor = 0, hinted = 0, trail = [], atPlace = '';
  const vibrate = ms => { if (touch && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* ignore */ } };
  const putBack = at => { unhook(true); truck.place(...at); safe = at.slice(); sinking = stuckFor = overFor = 0; stuck = false; snapCamera(); };
  function recover(msg) { // someone with a bigger truck pulls you back to the last firm ground
    const pay = Math.min(12, save.coins); save.coins -= pay; const dry = trail.filter(p => world.still(p[0], p[1]) < 0.15), at = dry[dry.length - 1] || [home.stop.x, home.stop.z, home.face];
    veil(msg || 'Recovery truck on its way', () => { putBack(at); hud(); store(); toast(pay ? `Pulled back to firm ground. -${pay}` : 'Pulled back to firm ground. This one is on the house'); });
  }
  function errands(dt) {
    // parked at a stop?
    const slow = Math.abs(truck.speed) < 1.2; place = world.houses.find(h => Math.hypot(h.stop.x - truck.x, h.stop.z - truck.z) < 5.6) || null;
    if (place && slow && atPlace !== place.key) { atPlace = place.key; const n = save.loads.length; deliver(); if (n === save.loads.length && !save.runs && !n) toast(`This is ${PLACES[place.id]}. See what needs hauling`); } if (!place) atPlace = '';
    // fuel: filled at any pump, free at your own yard, a few coins elsewhere (or on the house if you are broke)
    const pump = slow && save.fuel < tank() * (filling ? 1 : 0.95) && world.pumps.find(p => Math.hypot(p.stop[0] - truck.x, p.stop[1] - truck.z) < 5.2 || Math.hypot(p.x - truck.x, p.z - truck.z) < 3.4);
    if (pump) { if (!filling) { filling = true; bill = 0; } const d = Math.min(dt * tank() * 0.3, tank() - save.fuel); save.fuel += d; bill += pump.free ? 0 : d * 0.06; }
    if (filling && (!pump || save.fuel > tank() - 0.6)) { const pay = Math.min(save.coins, Math.round(bill)); save.coins -= pay; filling = false; lowNote = false; hud(); store(); if (pump) { S.coin(0); toast(pay ? `Tank full. -${pay}` : 'Tank full', 'good'); } }
    // time passes, and you get tired
    const was = save.hour; save.hour = (save.hour + dt / 28) % 24; if (save.hour < was) save.day++;
    const before = save.tired; save.tired = Math.min(1, save.tired + dt / 28 / 16 * lvl('bunk', 'tire') * (day < 0.3 ? 1.5 : 1)); if (before < 0.72 && save.tired >= 0.72) toast('Your eyes are getting heavy. Find a spot to park and sleep', 'bad');
  }
  // ------------------------------------------------------------------ the winch
  const cable = new T.InstancedMesh(new T.CylinderGeometry(0.011, 0.011, 1, 6), HaulModels.finishes.matte.clone(), 14); cable.material.vertexColors = false; cable.material.color.set(0x3c4043); cable.frustumCulled = false; cable.castShadow = true; cable.visible = false; scene.add(cable);
  const sling = new T.Mesh(new T.TorusGeometry(1, 0.13, 6, 20), new T.MeshLambertMaterial({ color: 0xb06a1f })); sling.rotation.x = Math.PI / 2; sling.visible = false; scene.add(sling);
  function anchor() { // the best thing to hook on to: solid, in reach, and more or less ahead
    const reach = lvl('winch', 'reach'); if (!reach) return null; const [hx, , hz] = truck.worldOf(...HOOK), fx = Math.sin(truck.yaw), fz = Math.cos(truck.yaw); let best = null, score = 1e9;
    for (const t of world.tiles) for (const s of t.solids) { if (!s.post) continue; const dx = s.x - hx, dz = s.z - hz, d = Math.hypot(dx, dz); if (d > reach || d < 2.2) continue; const c = (dx * fx + dz * fz) / d; if (c < 0.35) continue; const q = d * 0.6 - c * 9; if (q < score) { score = q; best = { x: s.x - dx / d * s.r, z: s.z - dz / d * s.r, cx: s.x, cz: s.z, r: s.r, d }; } }
    if (!best && lvl('winch', 'anchor')) { const d = 9; best = { x: hx + fx * d, z: hz + fz * d, r: 0.06, d, stake: true }; best.cx = best.x; best.cz = best.z; }
    return best;
  }
  function hook() {
    if (!save.levels.winch || Math.abs(truck.speed) > 2) return; const a = anchor(); if (!a) { toast('Nothing in reach to hook on to. Turn towards a tree or boulder'); return; }
    a.y = world.height(a.cx, a.cz) + (a.stake ? 0.05 : 0.4); truck.winch = a; const [x, y, z] = truck.worldOf(...HOOK); a.len = Math.hypot(a.x - x, a.y - y, a.z - z); S.clunk(); vibrate(20); toast(a.stake ? 'Ground anchor set. Hold to reel in' : 'Hooked on. Hold to reel in', 'good');
    sling.visible = true; sling.position.set(a.cx, a.y, a.cz); sling.scale.setScalar(a.r + 0.03);
  }
  function unhook(quiet) { if (!truck.winch) return; truck.winch = null; cable.visible = sling.visible = false; pad.reel = 0; if (!quiet) S.clunk(); }
  const cM = new T.Matrix4(), cA = new T.Vector3(), cB = new T.Vector3(), cD = new T.Vector3(), cQ = new T.Quaternion(), UP = new T.Vector3(0, 1, 0);
  function showCable() {
    const w = truck.winch; cable.visible = !!w; if (!w) return; const n = cable.count, sag = clamp(w.len - w.dist, 0, 1) * 0.5 + 0.05 * (1 - truck.tension);
    cA.set(...HOOK).applyMatrix4(model.group.matrixWorld); const x0 = cA.x, y0 = cA.y, z0 = cA.z, at = (v, t) => v.set(lerp(x0, w.x, t), lerp(y0, w.y, t) - Math.sin(t * Math.PI) * sag, lerp(z0, w.z, t));
    for (let i = 0; i < n; i++) { at(cA, i / n); at(cB, (i + 1) / n); cD.subVectors(cB, cA); const L = cD.length(); cQ.setFromUnitVectors(UP, cD.divideScalar(L || 1)); cM.compose(cA.add(cB).multiplyScalar(0.5), cQ, cB.set(1, L * 1.02, 1)); cable.setMatrixAt(i, cM); } cable.instanceMatrix.needsUpdate = true;
  }
  // ------------------------------------------------------------------ sleeping
  let nap = 0, slept = false, lid = 0, blink = 4;
  function goToBed() { if (mode !== 'drive' || Math.abs(truck.speed) > 0.3) return; unhook(true); mode = 'sleep'; nap = 0; slept = false; outside = false; input.reset(); setLens(); document.body.classList.add('busy', 'asleep'); S.clunk(); }
  function sleeping(dt) {
    nap += dt; lid = nap < 3.4 ? smooth(1.7, 2.8, nap) : smooth(5, 3.9, nap);
    if (nap > 3.1 && !slept) { slept = true; const h = lvl('bunk', 'hours'); if (save.hour + h >= 24) save.day++; save.hour = (save.hour + h) % 24; save.tired = 0; offers.clear(); if (weather.kind !== 'sun') setWeather('sun', true); weather.rain = 0; weather.left = 60; weather.wet *= 0.4; store(); }
    if (nap > 4.2 && nap - dt <= 4.2) toast(`Day ${save.day}, ${timeOf(save.hour)}. Slept well`, 'good');
    if (nap > 5.4) { mode = 'drive'; lid = 0; outside = save.outside; document.body.classList.remove('busy', 'asleep'); setLens(); snapCamera(); }
  }
  function drowse(dt) { // nodding off: long blinks that get longer
    if (mode !== 'drive') return; const t = smooth(0.78, 1, save.tired); if (!t) { lid = 0; return; } blink -= dt; if (blink < 0) blink = lerp(7, 3.4, t); const shut = lerp(0.35, 1.5, t); lid = blink < shut ? Math.min(1, Math.sin(blink / shut * Math.PI) * 1.6) * lerp(0.75, 1, t) : t * 0.12;
  }
  const timeOf = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor(h % 1 * 6) * 10).padStart(2, '0')}`;

  // ------------------------------------------------------------------ driving
  const BODY = [1.7, 0.85, 0, -0.85, -1.7], TURN = 1.7;
  function drive(dt) {
    const i = mode === 'drive' && !sinking ? input.read() : { steer: 0, go: mode === 'garage' && truck.speed < -0.4 ? 1 : 0, back: mode === 'garage' && truck.speed > 0.4 ? 1 : 0, low }; // reading the paperwork: foot on the brake
    if (lid > 0.8) i.steer += Math.sin(clock * 0.7) * 0.35; // asleep at the wheel
    if (mode === 'drive') { // the engine drinks with the throttle
      const cap = tank(); save.fuel = Math.max(0, save.fuel - dt * (0.05 + Math.max(i.go, i.back * 0.5, i.reel * 0.4) * (0.4 + truck.load * 0.08)) * lvl('engine', 'burn'));
      if (save.fuel < cap * 0.22 && !lowNote) { lowNote = true; toast('Fuel is low. Follow the arrow to a pump', 'bad'); }
      if (!save.fuel) { i.go = i.reel = 0; if (truck.speed < 0.5) i.back = 0; if (Math.abs(truck.speed) < 0.5 && !filling && (dryTime += dt) > 2.2) tow(); } else dryTime = 0;
    }
    // land that is still growing: wait at its edge
    if (!world.inside(truck.x + Math.sign(truck.vx) * 6, truck.z + Math.sign(truck.vz) * 6)) { truck.vx *= 1 - dt * 8; truck.vz *= 1 - dt * 8; i.go = i.back = 0; }
    truck.step(dt, i, weather.wet, { x: wild() ? weather.wind.x * 0.42 : 0, z: wild() ? weather.wind.y * 0.42 : 0 });
    // solid things: the truck is a row of circles
    for (const s of solidsNear()) for (const end of BODY) {
      const sx = Math.sin(truck.yaw) * end, sz = Math.cos(truck.yaw) * end, dx = truck.x + sx - s.x, dz = truck.z + sz - s.z, d = Math.hypot(dx, dz), R = s.r + 0.56;
      if (d >= R || d < 1e-4) continue;
      const nx = dx / d, nz = dz / d, arm = sz * nx - sx * nz, v = truck.vx * nx + truck.vz * nz + truck.yawV * arm; truck.x += nx * (R - d); truck.z += nz * (R - d); if (v >= 0) continue;
      const hit = -1.12 * v / (1 + arm * arm / TURN), tx = -nz, tz = nx, rub = clamp(-(truck.vx * tx + truck.vz * tz), -hit * 0.25, hit * 0.25); // a dull thump: a glancing blow turns the truck, and it rubs along
      truck.vx += nx * hit + tx * rub; truck.vz += nz * hit + tz * rub; truck.yawV += arm * hit / TURN; if (v < -0.8 && buzz < 0) { buzz = 0.3; S.thud(-v * 0.16); vibrate(30); hurt((-v - 0.8) * 0.045); jog.y -= v * 0.01; }
    }
    if (truck.depth > lvl('snorkel', 'depth')) { if (!sinking) { sinking = 1.6; toast('The engine has drowned. A snorkel would help', 'bad'); S.splash(0.4); } }
    if (sinking && mode === 'drive' && (sinking -= dt) <= 0) { sinking = 99; recover('Pulling you out of the water'); }
    // remember firm ground, for the recovery truck
    if (truck.contact > 0.9 && truck.depth < 0.1 && truck.bog < 0.2 && Math.abs(truck.roll) < 0.2) { const p = trail[trail.length - 1]; if (!p || Math.hypot(p[0] - truck.x, p[1] - truck.z) > 7) { trail.push([truck.x, truck.z, truck.yaw]); if (trail.length > 6) trail.shift(); } safe = [truck.x, truck.z, truck.yaw]; }
    // stuck?
    const push = i.go || i.back, still_ = Math.abs(truck.speed) < 0.22; stuckFor = push && still_ ? stuckFor + dt : Math.max(0, still_ ? stuckFor : stuckFor - dt * 3); stuck = stuckFor > 1.6; overFor = Math.abs(truck.roll) > 1 ? overFor + dt : 0;
    if (mode === 'drive') { if (stuck && hinted < clock) { hinted = clock + 14; toast(!low ? 'Bogged down. Try low gear' : save.levels.winch ? 'Still stuck. Hook the winch to a tree' : 'Stuck fast. Rock it back and forth, or call for recovery', 'bad'); } if (overFor > 0.4 && overFor - dt <= 0.4) { hurt(0.3); S.thud(0.6); vibrate(80); toast('Over she goes', 'bad'); }
      hurt(Math.max(0, truck.jolt - 22) * 0.04 * dt); }
    buzz -= dt; if (truck.jolt > 20 && buzz < 0) { buzz = 0.28; S.thud((truck.jolt - 14) * 0.012); vibrate(12); }
  }
  function tow() {
    const dry = world.pumps.filter(p => world.still(...p.stop) < 0.25), p = (dry.length ? dry : world.pumps).reduce((a, b) => (Math.hypot(a.x - truck.x, a.z - truck.z) < Math.hypot(b.x - truck.x, b.z - truck.z) ? a : b)), pay = Math.min(10, save.coins); save.coins -= pay; save.fuel = tank() * 0.12; dryTime = 0; hud(); store();
    veil('Out of fuel. Towing you to a pump…', () => { truck.place(p.stop[0], p.stop[1], p.face + Math.PI / 2); trail = []; putBack([truck.x, truck.z, truck.yaw]); toast(pay ? `Towed for ${pay} coins` : 'Towed for nothing, this once'); });
  }
  // tyre marks, spray and dust: once per frame
  let stomp = 0, lastGo = 0; const puffAt = new T.Vector3();
  function marks(dt) {
    const v = Math.abs(truck.speed);
    for (const [n, w] of truck.wheels.entries()) {
      if (!w.hit) continue;
      const spin = Math.abs(w.slipV), slide = spin + w.skid * 2.2; // how hard this tyre is slipping
      if (v > 0.25 || spin > 1) world.pressWheel(w.wx, w.wz, Math.min(3, (v + slide * 0.8) * dt * 14), truck.wet);
      const water = w.deep || 0, plough = truck.bodySunk, back = -Math.sign(truck.speed || 1), bx = Math.sin(truck.yaw) * back, bz = Math.cos(truck.yaw) * back;
      if (water > 0.02 && v > 1.2) {
        const q = Math.min(5, v * 0.35 + water * 5 + plough * 9 * v * 0.3); for (let k = 0; k < q; k++) if (Math.random() < dt * 38) { const s = Math.sign(w.x), lx = Math.cos(truck.yaw) * s, lz = -Math.sin(truck.yaw) * s; puff(w.wx + rnd(0.2), w.ground + water, w.wz + rnd(0.2), lx * (1 + Math.random() * 2 + plough * 3) + bx * 1.5, 1.6 + Math.random() * v * 0.32, lz * (1 + Math.random() * 2) + bz * 1.5, 0.45, 0.045 + Math.random() * 0.075, 0.03, 11, truck.kind >= DIRT && !truck.depth ? [0.55, 0.51, 0.45] : WATER, 0.6); }
        if (n < 2 && Math.random() < dt * v * 0.22) S.splash(water * 1.4 + plough * 0.3);
      } else if (truck.wet > 0.45 && truck.kind !== GRAVEL && v + Math.abs(w.slipV) > 1.5) { if (Math.random() < dt * (v + Math.abs(w.slipV) * 2) * 1.6) puff(w.wx, w.ground + 0.1, w.wz, bx * 2 + rnd(1.4), 1.5 + Math.random() * 1.6, bz * 2 + rnd(1.4), 0.55, 0.1, 0, 11, MUD, 1); }
      // dust hangs behind the wheels on loose ground; a slipping tyre smokes on anything
      if (water < 0.02) {
        const loose = truck.kind !== GRASS && truck.wet < 0.3, rate = (loose ? Math.max(0, v - 1.5) * 0.9 : 0) + Math.max(0, slide - 1) * (truck.wet > 0.45 ? 0.8 : 2.4);
        if (rate > 0 && Math.random() < dt * Math.min(rate, 12)) { const hard = Math.min(1, slide / 6), sl = Math.sign(truck.speed || 1) * Math.min(spin, 6) * 0.25; smoke.add(w.wx + rnd(0.16), w.ground + 0.14, w.wz + rnd(0.16), bx * (0.6 + v * 0.1) - Math.sin(truck.yaw) * sl + rnd(0.5), 0.35 + hard * 0.6, bz * (0.6 + v * 0.1) - Math.cos(truck.yaw) * sl + rnd(0.5), 0.2 + hard * 0.12, 0.6 + hard * 0.5, 0.9 + hard * 0.8 + Math.random() * 0.4, truck.wet > 0.45 ? STEAM : DUST[truck.kind], loose ? 0.6 + hard * 0.5 : 0.4 + hard * 0.6, w.ground); }
      } else if (plough > 0.12 && v > 3 && Math.random() < dt * 9 * plough * v * 0.4) smoke.add(w.wx, w.ground + water + 0.1, w.wz, truck.vx * 0.35 + rnd(1), 1.1, truck.vz * 0.35 + rnd(1), 0.22, 0.9, 0.8, STEAM, 0.5, w.ground + water); // mist off a big splash
    }
    { // exhaust: a wisp from petrol, rolling black clouds from a diesel under load
      const t = save.fuel > 0 ? truck.throttle : 0, d = 1, load = t * (1 - 0.35 * clamp(v / 9, 0, 1) + truck.load * 0.1); stomp = Math.max(stomp - dt * 1.6, t > lastGo + 0.4 ? 1 : 0); lastGo = t;
      const rate = d ? 2 + load * 12 + stomp * 12 : v < 4 ? t * 6 + stomp * 4 : t * 1.2;
      model.group.updateWorldMatrix(false, false);
      for (const e of model.exits) if (Math.random() < dt * rate / Math.sqrt(model.exits.length)) {
        const p = puffAt.set(...e).applyMatrix4(model.group.matrixWorld), soot = d ? clamp(load * 0.75 + stomp * 0.6, 0.08, 1) : 0, c = d ? lerp(0.45, 0.12, soot) : 0.55, up = model.stacks, keep = up ? 0.78 : 0.6;
        smoke.add(p.x, p.y, p.z, truck.vx * keep + (up ? 0 : -Math.sin(pose.yaw) * 1.4) + rnd(0.25), up ? 2.3 + load * 1.2 : 0.25, truck.vz * keep + (up ? 0 : -Math.cos(pose.yaw) * 1.4) + rnd(0.25), 0.07 + soot * 0.05, 0.3 + soot * 0.42, 0.7 + soot * 0.75, [c, c * 0.97, c * 0.94], d ? 0.35 + soot * 1.0 : 0.6, pose.y - 0.4);
      }
    }
    if (weather.rain > 1.2) { const n = Math.random() < dt * 9; if (n) puff(truck.x + rnd(24), truck.y + 1 + Math.random() * 3, truck.z + rnd(24), weather.wind.x, 0.4, weather.wind.y, 1.8, 0.16, 0, 0.3, [0.4, 0.38, 0.16], 1); } // flying leaves
  }
  const tiltQ = new T.Quaternion(), yawQ = new T.Quaternion(), eul = new T.Euler(), Y = new T.Vector3(0, 1, 0);
  // Physics runs in fixed steps that never line up with the screen, so what you see is blended
  // between the last two steps. Without this the truck trembles against the background.
  const POSE = ['x', 'y', 'z', 'yaw', 'pitch', 'roll'], was = {}, pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  const remember = () => { for (const k of POSE) was[k] = truck[k]; };
  function blend(t) { const jump = !(Math.abs(was.x - truck.x) + Math.abs(was.z - truck.z) + Math.abs(was.y - truck.y) < 1.5) || Math.abs(was.yaw - truck.yaw) > 0.5; for (const k of POSE) pose[k] = jump ? truck[k] : lerp(was[k], truck[k], t); }
  const jog = new T.Vector3(), jogV = new T.Vector3(); let lastV = [0, 0], wipe = -1.25, wipeDir = 1, wiping = false, dirt = 0, spray = 0, dashIn = 0;
  function poseTruck(dt) {
    const g = model.group; g.position.set(pose.x, pose.y, pose.z); g.quaternion.copy(yawQ.setFromAxisAngle(Y, pose.yaw)).multiply(tiltQ.setFromEuler(eul.set(-pose.pitch, 0, pose.roll))); g.updateMatrixWorld();
    const rest = lvl('suspension', 'rest');
    model.wheels.forEach((w, i) => { const p = truck.wheels[i], y = -rest + Math.min(p.c, rest - 0.02); w.y = lerp(w.y ?? y, y, Math.min(1, dt * 28)); w.hub.position.y = w.y; w.hub.rotation.y = i < 2 ? truck.steer * 0.55 : 0; w.spin.rotation.x = p.spin; });
    model.axles.forEach((a, i) => { const l = model.wheels[i * 2].y, r = model.wheels[i * 2 + 1].y; a.a.position.y = (l + r) / 2; a.a.rotation.z = Math.atan2(l - r, 0.98); for (const q of a.l) q.position.y = (l + r) / 2 + 0.02; });
    model.lampMat.emissiveIntensity = truck.braking ? 2.6 : night > 0.2 ? 0.8 : 0.1; const lit = smooth(0.25, 0.6, night); model.headMat.emissiveIntensity = lit * 2.2; for (const o of model.outside) o.visible = !seated();
    // headlights
    lamps.intensity = lit * 60 * lvl('lights', 'power'); lamps.distance = lvl('lights', 'reach') * 1.7; lamps.position.set(0, 0.5, 1.9).applyMatrix4(g.matrixWorld); lamps.target.position.set(0, -0.5, 13).applyMatrix4(g.matrixWorld);
    showCable();
    // --- the cab: wheel, wipers, glass, lights ---
    if (!cab) return; const c = cab.group; c.position.copy(g.position); c.quaternion.copy(g.quaternion); cab.pane.position.copy(g.position); cab.pane.quaternion.copy(g.quaternion); c.visible = seated(); if (!c.visible) return;
    cab.wheel.rotation.z = lerp(cab.wheel.rotation.z, -truck.steer * 2.6, Math.min(1, dt * 12));
    const wet = weather.rain * 0.7 + spray; if (wet > 0.12 || dirt > 0.3) wiping = true; else if (wipe < -1.2) wiping = false;
    if (wiping) { wipe += wipeDir * dt * (weather.rain > 1.5 ? 3.6 : 2.2); if (wipe > 0.32) { wipe = 0.32; wipeDir = -1; } if (wipe < -1.25) { wipe = -1.25; wipeDir = 1; } } cab.wipers.forEach(w => { w.rotation.z = wipe; });
    const v = Math.abs(truck.speed), dip = Math.max(truck.wheels[0].deep, truck.wheels[1].deep); spray = Math.max(0, spray - dt * 0.7, dip > 0.12 && v > 2 ? Math.min(1.4, dip * v * 0.8) : 0); dirt = clamp(dirt + dt * ((dip > 0.04 || truck.wet > 0.45 && truck.kind !== GRAVEL) && v > 2.5 ? 0.03 * v * 0.25 : 0) - dt * (weather.rain * 0.05 + spray * 0.25), 0, 0.75);
    const G = glass.uniforms; G.uWipe.value.set(wipe, wipeDir, wiping ? 1 : 0, 0); G.uMud.value = dirt; G.uSpray.value = spray; G.uLit.value = lerp(0.12, 1, day); G.uMist.value = weather.wet * 0.5;
    cabHemi.intensity = hemi.intensity * 1.7; cabHemi.color.copy(hemi.color); cabSun.color.copy(sun.color); cabSun.intensity = sun.intensity * 0.6; cabSun.target.position.copy(c.position); cabSun.position.copy(c.position).addScaledVector(U.uSun.value, 5); cabLamp.position.set(0, 1.05, mode === 'sleep' ? -0.05 : 0.3).applyMatrix4(g.matrixWorld); cabLamp.intensity = (1 - day) * (mode === 'sleep' ? 0.5 : 0.12);
    if ((dashIn -= dt) < 0) { dashIn = 0.09; paintDash(); }
  }
  function paintDash() { // the instruments are real: speed, revs, fuel, gear, clock
    const x = cab.face.getContext('2d'), dark = 1 - day, ink = dark > 0.5 ? '#ffb45a' : '#e9e4d2', red = '#ff5a36'; x.fillStyle = '#0d0e0e'; x.fillRect(0, 0, 512, 176);
    const dial = (cx, r, val, n, big, label, from = 0) => { x.strokeStyle = '#4a4a46'; x.lineWidth = 3; x.beginPath(); x.arc(cx, 90, r + 5, 0, 7); x.stroke(); for (let i = 0; i <= n; i++) { const a = (0.75 + 1.5 * i / n) * Math.PI, c = Math.cos(a), s = Math.sin(a), l = i % big ? 7 : 14; x.strokeStyle = from && i >= from ? red : ink; x.lineWidth = i % big ? 2 : 4; x.beginPath(); x.moveTo(cx + c * r, 90 + s * r); x.lineTo(cx + c * (r - l), 90 + s * (r - l)); x.stroke(); } x.fillStyle = ink; x.font = '600 15px Barlow,sans-serif'; x.textAlign = 'center'; x.fillText(label, cx, 90 + r * 0.72); const a = (0.75 + 1.5 * clamp(val, 0, 1)) * Math.PI; x.strokeStyle = red; x.lineWidth = 5; x.beginPath(); x.moveTo(cx - Math.cos(a) * 10, 90 - Math.sin(a) * 10); x.lineTo(cx + Math.cos(a) * (r - 8), 90 + Math.sin(a) * (r - 8)); x.stroke(); x.fillStyle = '#26282a'; x.beginPath(); x.arc(cx, 90, 9, 0, 7); x.fill(); };
    dial(92, 72, Math.abs(truck.speed) * 7.2 / 100, 20, 4, 'km/h'); dial(420, 72, truck.revs, 16, 4, 'rpm', 13);
    x.fillStyle = ink; x.textAlign = 'center'; x.font = '700 50px Barlow,sans-serif'; x.fillText(Math.round(Math.abs(truck.speed) * 7.2), 230, 62); x.fillText(truck.gear || 'N', 308, 62); x.font = '600 24px Barlow,sans-serif'; x.fillText(timeOf(save.hour), 256, 96);
    const f = clamp(save.fuel / tank(), 0, 1); x.fillStyle = '#33342f'; x.fillRect(196, 112, 120, 12); x.fillStyle = f < 0.22 ? red : ink; x.fillRect(196, 112, 120 * f, 12); x.font = '600 14px Barlow,sans-serif'; x.fillText('FUEL', 180, 123);
    [[low, 'LOW', '#ffb02e'], [truck.bog > 0.45, 'SLIP', '#ffb02e'], [night > 0.3, 'LAMPS', '#6fd06a'], [truck.depth > 0.5, 'WATER', red]].forEach(([on, t, c], i) => { x.fillStyle = on ? c : '#2c2d2b'; x.fillText(t, 190 + i * 44, 152); });
    cab.tex.needsUpdate = true;
  }

  // ------------------------------------------------------------------ camera
  const eye = new T.Vector3(), look = new T.Vector3(), wantE = new T.Vector3(), wantL = new T.Vector3(), headE = new T.Euler(0, 0, 0, 'YXZ'), headQ = new T.Quaternion(), headP = new T.Vector3(); let swing = 0, bunkK = 0, pull = 1, levelP = 0, levelR = 0; const STEADY = 1; // eyes stay on the horizon while the cab rocks around them
  function aim(dt = 1 / 60) {
    if (mode === 'garage') { const a = pose.yaw + 0.75 + Math.sin(clock * 0.2) * 0.35, side = innerHeight < 480, G = portrait ? 10 : 6.6; wantE.set(pose.x + Math.sin(a) * G, pose.y + G * 0.24, pose.z + Math.cos(a) * G); wantL.set(pose.x, pose.y + (side ? 0.5 : portrait ? -1.9 : -1.4), pose.z); if (side) { wantL.x += Math.cos(a) * 2.2; wantL.z -= Math.sin(a) * 2.2; } return; }
    if (mode === 'title') { const a = pose.yaw + 0.55 + Math.sin(clock * 0.1) * 0.4, G = portrait ? 9 : 7.2; wantE.set(pose.x + Math.sin(a) * G, pose.y + 1.1, pose.z + Math.cos(a) * G); wantL.set(pose.x, pose.y + 0.75, pose.z); if (innerHeight < 480) { wantL.x -= Math.cos(a) * 2; wantL.z += Math.sin(a) * 2; } return; }
    const v = clamp(truck.speed / 12, -0.3, 1); let D = (portrait ? 9.2 : 7.4) + v * 1.6, up = ((portrait ? 4 : 2.9) + v * 0.6) * (1 + lookY * 0.8); let d = pose.yaw - swing; d = Math.atan2(Math.sin(d), Math.cos(d)); swing += d * (1 - Math.exp(-dt * 3.6));
    const a = swing - lookX; let near = 1; for (let k = 1; k > 0.35; k -= 0.1) { near = k; if (!world.houses.some(h => Math.hypot(h.x - (pose.x - Math.sin(a) * D * k), h.z - (pose.z - Math.cos(a) * D * k)) < (h.id === 'home' ? 5 : 3.8))) break; }
    pull += (near - pull) * (1 - Math.exp(-dt * 6)); D *= pull; up *= 1 + (1 - pull) * 0.3; wantE.set(pose.x - Math.sin(a) * D, pose.y + up, pose.z - Math.cos(a) * D); const L = lookX ? 0.5 : 2.2 + v * 1.6; wantL.set(pose.x + Math.sin(a) * L, pose.y + 0.5, pose.z + Math.cos(a) * L);
  }
  function moveCamera(dt) {
    if (!lookHeld && (lookRest -= dt) < 0 && Math.abs(truck.speed) > 0.6) { const k = Math.exp(-dt * 3); lookX *= k; lookY *= k; if (Math.abs(lookX) + Math.abs(lookY) < 0.002) lookX = lookY = 0; }
    lens.uniforms.lid.value = lid; const heavy = mode === 'drive' ? smooth(0.7, 1, save.tired) : 0;
    if (seated()) { // sitting at the wheel: your head sways against the truck's movements
      const f = [truck.vx * Math.sin(pose.yaw) + truck.vz * Math.cos(pose.yaw), truck.vy], ax = calm ? 0 : clamp((f[0] - lastV[0]) / dt, -12, 12), ay = calm ? 0 : clamp((f[1] - lastV[1]) / dt, -30, 30); lastV = f;
      jogV.x += (-jog.x * 90 - jogV.x * 11 - truck.rollV * (calm ? 0 : 0.2)) * dt; jogV.y += (-jog.y * 130 - jogV.y * 13 - ay * 0.01) * dt; jogV.z += (-jog.z * 90 - jogV.z * 12 - ax * 0.07) * dt; jog.addScaledVector(jogV, dt); jog.clampScalar(-0.05, 0.05);
      const goal = mode === 'sleep' && nap < 4.3 ? 1 : 0; bunkK += (goal - bunkK) * (1 - Math.exp(-dt * 3.4)); const b = smooth(0, 1, bunkK);
      headP.set(lerp(CAB.eye[0], 0.26, b), lerp(CAB.eye[1], 0.72, b) + Math.sin(b * Math.PI) * 0.14, lerp(CAB.eye[2], -0.16, b)); if (!b) headP.add(jog); headP.z += Math.abs(lookX) > 1.2 && !b ? 0.05 : 0;
      headE.set(lerp((portrait ? -0.04 : -0.17) - lookY, 0.0, b), Math.PI + lerp(-lookX, -1.3, b), lerp(jog.x * 0.6, 0.35, b)); if (!b) { const e = 1 - Math.exp(-dt * 2.2); levelP += (pose.pitch - levelP) * e; levelR += (pose.roll - levelR) * e; headE.x -= clamp(pose.pitch - levelP, -0.2, 0.2) * 0.65 * STEADY; headE.z += clamp(pose.roll - levelR, -0.2, 0.2) * 0.65 * STEADY; } headQ.setFromEuler(headE);
      const g = model.group; camera.position.copy(headP).applyMatrix4(g.matrixWorld); camera.quaternion.copy(g.quaternion).multiply(headQ); swing = pose.yaw; eye.copy(camera.position); lens.uniforms.amt.value = heavy * 1.2; lens.uniforms.mid.value = 0.5; rainMesh.material.uniforms.uKeep.value = 1.5; return;
    }
    rainMesh.material.uniforms.uKeep.value = 0; lens.uniforms.amt.value = mode === 'drive' ? heavy : 0.35; lens.uniforms.mid.value = 0.46;
    aim(dt); wantE.y = Math.max(wantE.y, world.height(wantE.x, wantE.z) + 0.9, world.rise > 0.01 ? world.level + 0.7 : -99);
    const k = 1 - Math.exp(-dt * (mode === 'drive' ? 7 : 3)); eye.lerp(wantE, k); look.lerp(wantL, k); camera.position.copy(eye); camera.position.y = Math.max(camera.position.y, world.height(eye.x, eye.z) + 0.5); camera.lookAt(look);
  }
  function snapCamera() { remember(); blend(1); swing = truck.yaw; for (let i = 0; i < 40; i++) aim(); eye.copy(wantE); look.copy(wantL); jog.set(0, 0, 0); jogV.set(0, 0, 0); lastV = [0, 0]; levelP = pose.pitch; levelR = pose.roll; }

  // ------------------------------------------------------------------ frame
  const STEP = 1 / 120, still = { steer: 0, go: 0, back: 0 }, ahead = { x: 0, z: 0 }; let last = 0, acc = 0, hudIn = 0, seekIn = 0, half = false;
  // The sun moves in whole shadow-map pixels, so shadow edges hold still while you drive.
  const sunR = new T.Vector3(), sunU = new T.Vector3(), at = new T.Vector3();
  function placeSun() { sunR.crossVectors(UP, U.uSun.value).normalize(); sunU.crossVectors(U.uSun.value, sunR); const px = 44 / sun.shadow.mapSize.x; at.set(pose.x + Math.sin(swing) * 6, 0, pose.z + Math.cos(swing) * 6); const r = at.dot(sunR), u = at.dot(sunU); at.addScaledVector(sunR, Math.round(r / px) * px - r).addScaledVector(sunU, Math.round(u / px) * px - u); sun.target.position.copy(at); sun.position.copy(at).addScaledVector(U.uSun.value, 50); }
  const say = (id, text) => { const e = $(id); if (e.textContent !== text) e.textContent = text; };
  function tick(dt) {
    clock += dt; stepWeather(dt); acc += dt; if (mode === 'sleep') sleeping(dt); else drowse(dt);
    while (acc >= STEP) {
      remember(); if (mode === 'title') truck.step(STEP, still, 0); else { drive(STEP); if (mode === 'drive') errands(STEP); } acc -= STEP;
      if ((half = !half)) { truck.pushWater(1 / 60); ahead.x = truck.x + Math.sin(truck.yaw) * 5; ahead.z = truck.z + Math.cos(truck.yaw) * 5; world.stepWater(weather.rain, ahead, weather.kind === 'flood' ? 1 : 0); }
    }
    blend(acc / STEP); poseTruck(dt); if (mode !== 'title') marks(dt); flotsam.step(dt, world, truck, weather.wind, clock);
    labour(lowPower ? 2.5 : 4); if ((seekIn -= dt) < 0) { seekIn = 0.4; seek(); for (const g of lots.values()) g.cull(camera.position.x, camera.position.z, sight + 4); }
    stepBits(dt); moveCamera(dt); smoke.step(dt, weather.wind, camera.position, truck);
    U.uTime.value = clock; U.uCar.value.set(pose.x, pose.z, 0, 1); const f = mode !== 'drive' ? 0 : seated() ? 15 : 9, a = swing - lookX; U.uFocus.value.set(pose.x + Math.sin(a) * f, pose.z + Math.cos(a) * f);
    land.follow(camera.position.x + Math.sin(a) * 6, camera.position.z + Math.cos(a) * 6); dome.position.copy(camera.position); rainMesh.material.uniforms.uEye.value.copy(camera.position);
    placeSun();
    if ((hudIn -= dt) < 0 && mode === 'drive') { hudIn = 0.12; readouts(); }
    S.frame({ speed: truck.speed, throttle: save.fuel > 0 ? truck.throttle : 0, revs: truck.revs, on: save.fuel > 0 && !sinking && mode !== 'sleep', pipes: save.levels.exhaust, breath: save.levels.intake, level: save.levels.engine, rain: weather.rain, wind: weather.wind.length(), kind: truck.kind, contact: truck.contact, slip: truck.wheels.reduce((m, w) => Math.max(m, w.hit ? Math.abs(w.slipV) * 0.12 + w.skid * 0.3 : 0), 0), mud: truck.bog, winch: truck.winch && input.read().reel ? 0.4 + truck.tension * 0.6 : 0, brake: truck.braking, muffled: seated(), quiet: mode === 'title' || mode === 'garage' });
  }
  function readouts() {
    paintMap(); gauge(); say('speed', Math.round(Math.abs(truck.speed) * 7.2) + ' km/h');
    const sf = SURFACE[truck.kind], st = world.streamDepth(truck.x, truck.z) > 0.04; say('surface', truck.depth > 0.05 ? (world.pondAt(truck.x, truck.z) ? 'Lake' : 'Flood water') : st ? 'Stream' : truck.bodySunk > 0.12 ? 'Deep water' : truck.bog > 0.45 ? 'Deep mud' : truck.puddle > 0.02 ? 'Puddle' : truck.wet > 0.5 ? sf.wetName : sf.name);
    // the arrow: a pump when fuel is low, otherwise the nearest drop, otherwise the nearest stop with work
    const away = p => Math.hypot(p.x - truck.x, p.z - truck.z), nearest = l => l.reduce((a, b) => (away(a) < away(b) ? a : b)); let to = null, label = '';
    if (save.fuel < tank() * 0.22 && world.pumps.length) { to = nearest(world.pumps); label = 'Fuel pump'; } else if (save.loads.length) { const l = nearest(save.loads.map(l => l.to)); to = l; label = PLACES[l.id]; } else if (world.houses.length) { const h = nearest(world.houses.map(h => ({ ...h.stop, id: h.id }))); to = h; label = PLACES[h.id]; }
    $('radar').hidden = !to; if (to) { $('needle').style.transform = `rotate(${-(Math.atan2(to.x - truck.x, to.z - truck.z) - swing + lookX)}rad)`; say('dist', `${label[0].toUpperCase() + label.slice(1)} ${km(away(to))}`); }
    // buttons that only show when they can do something
    const slow = Math.abs(truck.speed) < 1.2, helpless = overFor > 1.5 || stuckFor > 6, act = $('act'); act.hidden = !(helpless || place && slow); say('act', helpless ? 'Call recovery' : 'Jobs and workshop'); act.dataset.do = helpless ? 'help' : 'sheet';
    const w = !!truck.winch; $('winch').hidden = !save.levels.winch || !(w || slow && (low || stuckFor > 0.8 || truck.bog > 0.3 || overFor) && anchor()); say('winchtext', w ? 'Reel in' : 'Winch'); $('unhook').hidden = !w;
    $('sleep').hidden = !(Math.abs(truck.speed) < 0.2 && truck.contact > 0.5 && !input.read().go && (save.tired > 0.3 || day < 0.4) && Math.abs(truck.roll) < 0.5);
  }
  $('slots').onclick = () => { if (mode === 'drive' && save.loads.length && !sinking) openSheet('load'); };
  $('act').onclick = () => ($('act').dataset.do === 'help' ? recover() : openSheet('jobs'));
  // Reflection pass: the same scene from below the waterline nearest the truck, without ground or lawn.
  const mirrorCam = new T.PerspectiveCamera(), waterline = new T.Plane(new T.Vector3(0, 1, 0), 0), mirrorAt = new T.Vector3(); let level = 0, mirrorLevel = null; const viewBox = new T.Frustum(), viewMat = new T.Matrix4(), pondBall = new T.Sphere();
  renderer.clippingPlanes = [waterline]; waterline.constant = 1e5; // always one plane, so shaders never need swapping
  U.uMirror.value = mirror.texture;
  function findLevel() { // nearest water to the truck, looking a little ahead
    if (world.fill > 0.12 || world.runoff > 0.2 || world.rise > 0.1) for (let d = 0; d < 9; d += 0.8) for (let k = 0; k < (d ? 8 : 1); k++) { const a = swing + k * 0.785, x = truck.x + Math.sin(swing) * 1.5 + Math.sin(a) * d, z = truck.z + Math.cos(swing) * 1.5 + Math.cos(a) * d; const w = Math.max(0, world.still(x, z)) + world.water(x, z); if (w > 0.03) return world.height(x, z) + w; }
    const pond = world.pondNear(truck.x, truck.z); camera.updateMatrixWorld(); viewBox.setFromProjectionMatrix(viewMat.multiplyMatrices(camera.projectionMatrix, viewMat.copy(camera.matrixWorld).invert())); pondBall.center.set(pond.x, pond.level, pond.z); pondBall.radius = pond.r + 1;
    return Math.hypot(pond.x - truck.x, pond.z - truck.z) < pond.r + 24 && viewBox.intersectsSphere(pondBall) ? world.level : null; // no reflections of a pond you can't see
  }
  function drawMirror() {
    level = findLevel(); U.uMirrorOn.value = 0; if (level === null || thrift > 1) return;
    mirrorLevel = mirrorLevel === null ? level : lerp(mirrorLevel, level, Math.abs(level - mirrorLevel) > 1.5 ? 1 : 0.12); const h = mirrorLevel;
    camera.updateMatrixWorld(); Object.assign(mirrorCam, { fov: camera.fov, aspect: camera.aspect, near: 0.3, far: lowPower ? 28 : 42 }); mirrorCam.updateProjectionMatrix();
    mirrorCam.position.set(camera.position.x, 2 * h - camera.position.y, camera.position.z); mirrorCam.up.set(0, -1, 0); camera.getWorldDirection(mirrorAt); mirrorCam.lookAt(mirrorCam.position.x + mirrorAt.x, mirrorCam.position.y - mirrorAt.y, mirrorCam.position.z + mirrorAt.z); mirrorCam.updateMatrixWorld(); mirrorCam.matrixWorldInverse.copy(mirrorCam.matrixWorld).invert();
    U.uMirrorMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);
    waterline.constant = -(h - 0.02);
    const auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.setClearColor(0, 0); renderer.setRenderTarget(mirror); renderer.render(scene, mirrorCam); renderer.shadowMap.autoUpdate = auto; waterline.constant = 1e5; U.uMirrorOn.value = 1;
  }
  function draw() {
    maps.update(world); land.water.visible = world.fill > 0.02 || world.runoff > 0.02 || world.rise > 0; drawMirror();
    pMat.uniforms.k.value = innerHeight * ratio * part / (2 * Math.tan(camera.fov * Math.PI / 360)); renderer.setRenderTarget(target);
    if (seated()) { // the cab is drawn first, into the nearest sliver of depth: the country behind the dashboard then costs nothing, and no water or smoke gets in
      const gl = renderer.getContext(), auto = renderer.shadowMap.autoUpdate; cabEye.position.copy(camera.position); cabEye.quaternion.copy(camera.quaternion); renderer.clear(); renderer.autoClear = false;
      renderer.shadowMap.autoUpdate = false; gl.depthRange(0, 0.02); renderer.render(cabScene, cabEye); renderer.shadowMap.autoUpdate = auto; gl.depthRange(0.02, 1); renderer.render(scene, camera); renderer.shadowMap.autoUpdate = false; gl.depthRange(0, 0.02); renderer.render(paneScene, cabEye); gl.depthRange(0, 1); renderer.shadowMap.autoUpdate = auto; renderer.autoClear = true;
    } else renderer.render(scene, camera);
    renderer.setRenderTarget(null); renderer.render(lensScene, lensCam); }

  // --- keeping it smooth ---
  // Watches the average frame time. Too slow: draw fewer pixels, then a thinner lawn, then no
  // reflections. Comfortable for a while: win some sharpness back, more cautiously each time that fails.
  let mean = 1 / 60, late = 0, even = 1 / 60, debt = 0, judge = 0, good = 0, patience = 5, thrift = 0; const LAWN = lawn.geometry.instanceCount;
  function setThrift(t) { thrift = t; lawn.geometry.instanceCount = Math.round(LAWN * [1, 0.65, 0.45][t]); }
  function govern(raw) {
    mean += (raw - mean) * 0.06; if ((judge -= raw) > 0) return; judge = 0.5;
    if (mean > 0.0195) { late++; if (good < 0) patience = Math.min(60, patience * 2); good = 0; if (late > 1) { late = 0; if (part > 0.56) setPart(Math.max(0.55, part * clamp(Math.sqrt(0.0165 / mean), 0.8, 0.94))); else if (thrift < 2) setThrift(thrift + 1); } }
    else { late = 0; good += 0.5; if (mean < 0.0175 && good > patience) { good = -3; if (thrift) setThrift(thrift - 1); else if (part < 1) setPart(Math.min(1, part * 1.07)); } }
  }
  // Frame times from the browser wobble by a millisecond or two; the game clock runs on their average
  // and quietly pays back the difference, so equal frames move equal distances.
  function steady(raw) { if (Math.abs(raw - even) > even * 0.6) { even = raw; debt = 0; return raw; } even += (raw - even) * 0.08; debt += raw - even; const pay = debt * 0.1; debt -= pay; return even + pay; }
  function frame(t) {
    requestAnimationFrame(frame); const raw = (t - last) / 1000; last = t; if (document.hidden || raw <= 0) return; tick(Math.min(steady(raw), 0.05)); draw(); if (raw < 0.25) govern(raw);
  }

  $('keys').textContent = touch ? 'Slide your left thumb to steer, pedals on the right, drag the view to look around. Best with the phone sideways.' : 'WASD or arrows to drive, drag to look. Q low gear, E winch, Z sleep, V view, G jobs, R weather.';
  const begin = () => { if (mode !== 'title') return; mode = 'drive'; $('start').hidden = true; $('play-hud').hidden = false; S.start(); setWeather('sun'); weather.left = 55; setLens(); snapCamera(); $('toast').innerHTML = ''; toast(`${nameOf(save.seed)}, day ${save.day}, ${timeOf(save.hour)}`, 'good'); };
  $('play').onclick = begin; setInterval(() => { if (mode === 'drive') store(); }, 15000);
  setTimeout(async () => { // let the title paint before the heavy work
    drawIcons(); $('sky').innerHTML = ICON.sun; const fresh = !save.at; await grow(save.seed); store();
    // build every shader now, so nothing stalls the first time it rains
    land.water.visible = rainMesh.visible = true; renderer.setRenderTarget(target); renderer.compile(scene, camera); renderer.compile(cabScene, cabEye); renderer.compile(paneScene, cabEye); renderer.setRenderTarget(null);
    $('play').disabled = false; $('play').textContent = fresh ? 'Start the engine' : 'Carry on';
    requestAnimationFrame(t => { last = t - 16; frame(t); });
  }, 60);

  globalThis.__haul = { camera, get s() { return { world, lots, truck, car: truck, model, cab, weather, save, mode, home, far, place, day, night, stuckFor, stuck, trail, lid }; }, tick, draw, grow, setWeather, begin, openSheet, closeSheet, rebuild, showLoad, snapCamera, hud, renderer, labour, tow, tank, work, setPart, offersAt, accept, hook, unhook, goToBed, setLow, setView, recover, get pose() { return pose; }, get quality() { return { part, thrift }; }, look(x, y) { lookX = x; lookY = y; lookRest = 9; } };
}
