// The game itself: driving, finding, hauling home, upgrades, weather and the camera.
{
  const { SIZE, HALF, T: TILE, clamp, lerp, smooth, rng, GRASS, SAND, DIRT, GRAVEL, createWorld, createTile, buffersOf } = PuddleWorld;
  const { createCar, UPGRADES, SURFACE, INERTIA } = HaulCar;
  const { THINGS, SLOTS, thing, carModel, shelfSlot, ladybird } = HaulModels;
  const { U, dome, FAR, makeLawn, makeRain, makeSmoke, makeFlotsam, makeLand, makeMaps, furnish, unmirrored } = HaulScenery;
  const T = THREE, S = HaulSound, $ = id => document.getElementById(id);
  const touch = matchMedia('(pointer:coarse)').matches, lowPower = touch || navigator.hardwareConcurrency <= 4;
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const uniques = Object.keys(THINGS).filter(k => !THINGS[k].common);

  // ------------------------------------------------------------------ progress (kept in this browser)
  const KEY = 'small-haul-1';
  const save = { coins: 0, found: [], levels: { suspension: 0, wheels: 0, tyres: 0, engine: 0, rack: 0, snorkel: 0, intake: 0, exhaust: 0, tank: 0, diesel: 0 }, ownDiesel: false, fuel: 80, seed: (Math.random() * 1e9) | 0, mute: false };
  try { const old = JSON.parse(localStorage.getItem(KEY) || 'null'); if (old) { Object.assign(save, old, { levels: { ...save.levels, ...old.levels } }); save.found = save.found.filter(f => THINGS[f]); } } catch { /* private mode: play without saving */ }
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* ignore */ } };

  // ------------------------------------------------------------------ renderer
  const renderer = new T.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(45, 1, 0.3, 600);
  scene.fog = new T.Fog(0xffffff, 60, 190);
  const hemi = new T.HemisphereLight(0xffffff, 0x6b6a3e, 1), sun = new T.DirectionalLight(0xffffff, 3);
  sun.castShadow = true; sun.shadow.mapSize.setScalar(lowPower ? 1024 : 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 120 });
  scene.add(hemi, sun, sun.target, dome); camera.layers.enable(FAR);
  { // soft studio reflections for paint, chrome and glass
    const env = new T.Scene(), m = new T.Mesh(new T.SphereGeometry(10, 24, 16), new T.ShaderMaterial({ side: T.BackSide, vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 d;void main(){vec3 n=normalize(d);vec3 c=n.y>0.?mix(vec3(.95,1.,1.05),vec3(.3,.55,.85),pow(n.y,.6)):mix(vec3(.4,.45,.25),vec3(.12,.16,.06),-n.y);c+=smoothstep(.93,.97,dot(n,normalize(vec3(.5,.75,.35))))*6.;gl_FragColor=vec4(c,1.);}' }));
    env.add(m); const pm = new T.PMREMGenerator(renderer), tex = pm.fromScene(env, 0.02).texture; pm.dispose();
    for (const f of ['paint', 'metal', 'glass', 'clear']) { HaulModels.finishes[f].envMap = tex; HaulModels.finishes[f].envMapIntensity = f === 'metal' ? 0.9 : 0.6; }
  }
  const lawn = makeLawn(lowPower ? 5200 : 11000, lowPower ? 38 : 50), rainMesh = makeRain(lowPower ? 900 : 1800); smoke = makeSmoke(lowPower ? 72 : 120, lowPower ? 4 : 7); scene.add(lawn, rainMesh, smoke.mesh);
  const land = makeLand(), maps = makeMaps(renderer); scene.add(land.land, land.water); const flotsam = makeFlotsam(lowPower ? 9 : 16); scene.add(...flotsam.meshes.map(unmirrored)); [lawn, rainMesh, smoke.mesh, dome].forEach(unmirrored);

  // Final pass: blur the near and far edges like a macro photo, so everything reads as small.
  const mirror = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType });
  const target = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: lowPower ? 2 : 4 });
  const lens = new T.ShaderMaterial({
    depthTest: false, depthWrite: false, defines: { TAPS: lowPower ? 9 : 14 }, uniforms: { part: { value: 1 }, edge: { value: new T.Vector2(1, 1) }, map: { value: target.texture }, px: { value: new T.Vector2() }, mid: { value: 0.45 }, amt: { value: 1 } },
    vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `uniform sampler2D map;uniform vec2 px;uniform float mid,amt,part;uniform vec2 edge;varying vec2 u;
      void main(){ float d=abs(u.y-mid), r=smoothstep(.17,.62,d)*amt; vec3 c=texture2D(map,min(u*part,edge)).rgb; if(r>.02){ float w=1.; for(int i=1;i<TAPS;i++){ float a=float(i)*2.4, l=sqrt(float(i)/float(TAPS-1)); c+=texture2D(map,min((u+vec2(cos(a),sin(a))*l*r*px)*part,edge)).rgb; w+=1.; } c/=w; }
      vec2 q=u-.5; c*=1.-dot(q,q)*.38; float g=dot(c,vec3(.3,.59,.11)); c=mix(vec3(g),c,1.12); gl_FragColor=vec4(c,1.);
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
  const resize = () => {
    const w = innerWidth, h = innerHeight; if (!w || !h) return;
    renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); bufW = w * ratio | 0; bufH = h * ratio | 0; target.setSize(bufW, bufH); setPart(part); camera.aspect = w / h; portrait = w < h; camera.fov = portrait ? 58 : 44; camera.updateProjectionMatrix(); lens.uniforms.px.value.set(0.011 * Math.min(1, h / w), 0.011 * Math.min(1, w / h));
  };
  addEventListener('resize', resize); resize();

  // little pictures of each find for the rack and the collection
  const icons = {};
  function drawIcons() {
    const s = new T.Scene(), c = new T.PerspectiveCamera(24, 1, 0.1, 20), l = new T.DirectionalLight(0xffffff, 3); c.position.set(0.9, 1.25, 2.6); c.lookAt(0, 0.32, 0); l.position.set(2, 4, 3); s.add(l, new T.HemisphereLight(0xffffff, 0x99a088, 1.6));
    renderer.setPixelRatio(1); renderer.setSize(144, 144, false); renderer.setClearColor(0, 0);
    for (const id in THINGS) { const m = thing(id); s.add(m); renderer.render(s, c); icons[id] = null; const cv = document.createElement('canvas'); cv.width = cv.height = 144; cv.getContext('2d').drawImage(renderer.domElement, 0, 0); icons[id] = cv.toDataURL(); s.remove(m); }
    resize();
  }

  // ------------------------------------------------------------------ state
  let world, car, model, home, items = [], shelfItems = [], carried = [], bugs = [], mode = 'title', clock = 0, safe = null, sinking = 0, dryTime = 0, lowNote = false;
  const gardens = new Map(); // what stands in each loaded garden, by tile
  const tank = () => UPGRADES.tank.size[save.levels.tank];
  const weather = { kind: 'sun', rain: 0, goal: 0, wind: new T.Vector2(0.5, 0.2), gust: 0, wet: 0, left: 30, bolt: 9, flash: 0, dir: 0.6, spins: 0 };
  const protoCache = {}, proto = id => (protoCache[id] ||= thing(id)), copy = id => proto(id).clone();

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
  const WATER = [0.62, 0.68, 0.7], MUD = [0.26, 0.17, 0.1], DUST = { [SAND]: [0.8, 0.63, 0.4], [DIRT]: [0.6, 0.45, 0.31], [GRAVEL]: [0.68, 0.65, 0.6], [GRASS]: [0.72, 0.73, 0.7] }, STEAM = [0.8, 0.82, 0.84];
  const rnd = s => (Math.random() - 0.5) * s;

  // ------------------------------------------------------------------ growing a garden
  const names = [['Mossy', 'Windy', 'Crooked', 'Sleepy', 'Bumble', 'Puddle', 'Clover', 'Hedgehog', 'Copper', 'Thistle', 'Marble', 'Drizzle'], ['Hollow', 'Patch', 'Corner', 'Bank', 'Green', 'Rise', 'Bottom', 'Border', 'End', 'Dell']];
  const nameOf = seed => { const r = rng(seed ^ 77); return names.map(l => l[Math.floor(r() * l.length)]).join(' '); };
  let nearby = [], nearAt = [1e9, 0]; // solid things close to the car
  function solidsNear() { if (Math.hypot(car.x - nearAt[0], car.z - nearAt[1]) > 2) { nearAt = [car.x, car.z]; nearby = []; for (const t of world.tiles) for (const s of t.solids) if (Math.abs(s.x - car.x) < 9 && Math.abs(s.z - car.z) < 9) nearby.push(s); } return nearby; }
  function addItem(id, x, z, y, extra) {
    const m = copy(id), it = { id, m, x, z, y: y ?? world.height(x, z), home: [x, z], vx: 0, vy: 0, vz: 0, wait: 0, bonus: 1, spin: Math.random() * 6, ...extra };
    m.scale.setScalar(1.15); scene.add(m); items.push(it); return it;
  }
  function removeItem(it) { scene.remove(it.m); items.splice(items.indexOf(it), 1); }

  // --- the endless garden: grown in the background, furnished in small steps ---
  const pending = new Set(), work = []; let crew = null, turnOf = 0;
  function hire() {
    if (crew) return; crew = [];
    try {
      const url = URL.createObjectURL(new Blob([PuddleWorld.source + ';onmessage=e=>{const t=PuddleWorld.createTile(...e.data);t.seed=e.data[0];postMessage(t,PuddleWorld.buffersOf(t))}'], { type: 'text/javascript' }));
      const n = clamp((navigator.hardwareConcurrency || 4) - 1, 1, lowPower ? 2 : 4);
      for (let i = 0; i < n; i++) { const w = { busy: false, w: new Worker(url) }; w.w.onmessage = e => { w.busy = false; arrive(e.data); seek(); }; w.w.onerror = () => { crew.splice(crew.indexOf(w), 1); pending.clear(); seek(); }; crew.push(w); }
    } catch { crew = []; }
  }
  function seek() { // ask for whichever gardens around the car are missing, nearest first
    if (!world) return;
    for (const [tx, tz] of world.wanted(car ? car.x : 0, car ? car.z : 0)) {
      const key = tx + ',' + tz, args = [world.seed, tx, tz, lowPower ? 0.65 : 1]; if (pending.has(key)) continue;
      if (crew.length) { const free = crew.find(w => !w.busy); if (!free) return; free.busy = true; pending.add(key); free.w.postMessage(args); }
      else { if (pending.size) return; pending.add(key); setTimeout(() => { const t = createTile(...args); t.seed = args[0]; arrive(t); seek(); }, 30); } // no workers here: grow it in place
    }
  }
  function arrive(tile) {
    if (tile.seed !== world.seed) return; const key = tile.tx + ',' + tile.tz; pending.delete(key);
    if (Math.abs(tile.tx - Math.round((car ? car.x : 0) / SIZE)) > 1 || Math.abs(tile.tz - Math.round((car ? car.z : 0) / SIZE)) > 1) return; // you turned round meanwhile
    const old = world.install(tile); if (old) forget(old);
    const g = furnish(tile, lowPower); gardens.set(tile, g); g.group.visible = false; scene.add(g.group); nearAt = [1e9, 0];
    const step = f => work.push(() => { if (gardens.get(tile) === g) f(); }); maps.jobs(tile).forEach(step); g.jobs.forEach(step);
    step(() => {
      const K = TILE / 4, c = document.createElement('canvas'); c.width = c.height = K; c.getContext('2d').putImageData(new ImageData(tile.map, K, K), 0, 0); tile.canvas = c;
      tile.H = tile.splat = tile.flow = tile.state = tile.kind = tile.map = null; // now held by the world and the graphics chip
      if (g.shelf) fillShelf(); stock(tile); g.group.visible = true; tile.ready = true;
    });
  }
  function forget(tile) { const g = gardens.get(tile); if (g) { g.dispose(); gardens.delete(tile); } for (let i = items.length - 1; i >= 0; i--) if (items[i].tile === tile || Math.hypot(items[i].x - car.x, items[i].z - car.z) > 150) removeItem(items[i]); }
  function labour(ms) { const t = performance.now(); while (work.length && performance.now() - t < ms) work.shift()(); }
  // Things worth finding. The further from home, the more they fetch.
  function stock(tile) {
    const r = rng(tile.tileSeed + 11), far = Math.max(Math.abs(tile.tx), Math.abs(tile.tz)), extra = { tile, bonus: 1 + far * 0.25 }, out = [...items, ...carried].map(i => i.id), spots = tile.spots.slice();
    const draw = list => list.splice(Math.floor(r() * list.length), 1)[0]; let left = uniques.filter(u => !save.found.includes(u) && !out.includes(u)); const again = !left.length; if (again) left = uniques.filter(u => !out.includes(u));
    for (let i = 0; i < (far ? 3 : 5) && left.length && spots.length; i++) { const id = draw(left), wade = tile.wade && !i && r() < 0.5, p = wade ? tile.wade : spots.splice(Math.floor(r() * Math.min(14, spots.length)), 1)[0]; addItem(id, p[0], p[1], undefined, { ...extra, bonus: extra.bonus * (again ? 0.6 : 1) }); }
    for (let i = 0; i < 7 && spots.length; i++) { const p = draw(spots); addItem(i % 3 ? 'acorn' : 'berry', p[0], p[1], undefined, extra); }
    for (let i = 0; i < (far ? 2 : 1) && spots.length; i++) { const p = draw(spots); addItem('fuel', p[0], p[1], undefined, extra); }
  }
  // Starts a new land. Resolves once there is enough of it to drive on.
  function grow(seed) {
    items.slice().forEach(removeItem); bugs.forEach(b => scene.remove(b.m)); for (const g of gardens.values()) g.dispose(); gardens.clear(); work.length = 0; pending.clear();
    hire(); world = createWorld(seed); car = null; carried = []; sinking = 0; acc = 0;
    return new Promise(done => {
      const wait = () => {
        labour(20); seek();
        if (!car && world.tiles.some(t => !t.tx && !t.tz)) {
          home = world.houses.find(h => h.id === 'home'); car = createCar(world, save.levels); car.place(home.stop.x + Math.sin(home.face) * 1.5, home.stop.z + Math.cos(home.face) * 1.5, home.face); safe = [car.x, car.z, car.yaw];
          bugs = Array.from({ length: 7 }, () => { const m = ladybird(); scene.add(m); return { m, x: car.x + rnd(60), z: car.z + rnd(60), a: Math.random() * 6, t: 0 }; });
          Object.assign(weather, { kind: 'sun', goal: 0, rain: 0, wet: 0, left: 28 }); save.fuel = Math.min(save.fuel, tank()); rebuildCar(); hud(); snapCamera();
        }
        const ready = world.tiles.filter(t => t.ready).length; if (!$('play').hidden && $('play').disabled) $('play').textContent = `Growing the garden… ${Math.min(9, ready)}/9`;
        if (car && world.clearance(car.x, car.z) > 62) done(); else setTimeout(wait, 16);
      };
      wait();
    });
  }
  function rebuildCar() {
    if (model) { scene.remove(model.group); model.group.traverse(o => o.geometry && o.geometry.dispose()); }
    model = carModel(save.levels); scene.add(model.group); showCargo();
  }
  function showCargo() {
    model.cargo.clear();
    carried.forEach((c, i) => { const m = copy(c.id); m.scale.setScalar(0.4); m.position.set(SLOTS[i][0], 0, SLOTS[i][1]); m.rotation.y = i * 1.3; model.cargo.add(m); c.m = m; });
    $('slots').innerHTML = Array.from({ length: UPGRADES.rack.slots[save.levels.rack] }, (_, i) => `<span>${carried[i] ? `<img alt="${THINGS[carried[i].id].name}" src="${icons[carried[i].id]}">` : ''}</span>`).join('');
  }
  function fillShelf() { const shelf = [...gardens.values()].map(g => g.shelf).find(Boolean); if (!shelf) return; shelf.children.filter(c => c.userData.show).forEach(c => shelf.remove(c)); save.found.forEach((id, i) => { const m = copy(id); m.userData.show = true; m.position.set(...shelfSlot(i)); shelf.add(m); }); }

  // ------------------------------------------------------------------ HUD
  const toast = (text, cls = '') => { const d = document.createElement('div'); d.textContent = text; d.className = cls; $('toast').append(d); while ($('toast').children.length > 2) $('toast').firstChild.remove(); setTimeout(() => d.remove(), 2600); };
  const hud = () => { $('coins').textContent = save.coins; }, gauge = () => { const f = clamp(save.fuel / tank(), 0, 1); $('fuel').style.transform = `scaleX(${f.toFixed(3)})`; $('tank').classList.toggle('low', f < 0.22); };
  const ICON = {
    sun: '<svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="6" fill="#f5a800"/><g stroke="#f5a800" stroke-width="2.6" stroke-linecap="round"><path d="M14 2v3M14 23v3M2 14h3M23 14h3M5.500 5.500l2 2M20.500 20.500l2 2M22.500 5.500l-2 2M7.500 20.500l-2 2"/></g></svg>',
    rain: '<svg viewBox="0 0 28 28"><path d="M8 17a5 5 0 0 1 .6-10A7 7 0 0 1 22 9a4 4 0 0 1-1 8z" fill="#7f97a5"/><path d="M9 20l-1.500 4M14 20l-1.500 4M19 20l-1.500 4" stroke="#2f7fd0" stroke-width="2.600" stroke-linecap="round"/></svg>',
    storm: '<svg viewBox="0 0 28 28"><path d="M8 16a5 5 0 0 1 .6-10A7 7 0 0 1 22 8a4 4 0 0 1-1 8z" fill="#46545e"/><path d="M15 13l-5 7h4l-1.500 6 6-8h-4l2-5z" fill="#ffc928"/></svg>',
    flood: '<svg viewBox="0 0 28 28"><path d="M8 13a4.500 4.500 0 0 1 .6-9A6.500 6.500 0 0 1 21 6a3.500 3.500 0 0 1-1 7z" fill="#46545e"/><path d="M3 18q2.750-3 5.500 0t5.500 0 5.500 0 5.500 0M3 23.500q2.750-3 5.500 0t5.500 0 5.500 0 5.500 0" fill="none" stroke="#2f7fc4" stroke-width="2.600" stroke-linecap="round"/></svg>',
    on: '<svg viewBox="0 0 28 28"><path d="M5 11h4l6-5v16l-6-5H5z" fill="#1d2b1c"/><path d="M18.500 10q3 4 0 8M21.500 7q5.500 7 0 14" fill="none" stroke="#1d2b1c" stroke-width="2.200" stroke-linecap="round"/></svg>',
    off: '<svg viewBox="0 0 28 28"><path d="M5 11h4l6-5v16l-6-5H5z" fill="#1d2b1c"/><path d="M19 11l6 6M25 11l-6 6" stroke="#d8331f" stroke-width="2.600" stroke-linecap="round"/></svg>',
  };
  // flood water on the map: a coarse look at which land is under
  const wetMap = document.createElement('canvas'), wetSize = 56, wetView = 90; wetMap.width = wetMap.height = wetSize; const wetCtx = wetMap.getContext('2d'), wetPix = wetCtx.createImageData(wetSize, wetSize), wetAt = [0, 0]; let wetIn = 0;
  function paintFlood() {
    wetAt[0] = car.x; wetAt[1] = car.z; const s = wetView / wetSize;
    for (let j = 0, o = 0; j < wetSize; j++) for (let i = 0; i < wetSize; i++, o += 4) { const k = world.cellAt(car.x + (i + 0.5) * s - wetView / 2, car.z + (j + 0.5) * s - wetView / 2), d = world.level - world.H[k]; wetPix.data[o] = 74; wetPix.data[o + 1] = 122; wetPix.data[o + 2] = 150; wetPix.data[o + 3] = clamp(d * 1400, 0, 215); }
    wetCtx.putImageData(wetPix, 0, 0);
  }
  function paintMap() {
    const c = $('map'), x = c.getContext('2d'), w = c.width, view = 62, k = w / view; x.save(); x.fillStyle = '#7c9a5a'; x.fillRect(0, 0, w, w); x.translate(w / 2, w / 2); x.rotate(car.yaw + Math.PI); // car's nose points up
    x.translate(-car.x * k, -car.z * k); for (const t of world.tiles) if (t.canvas) x.drawImage(t.canvas, (t.tx * SIZE - HALF) * k - 0.3, (t.tz * SIZE - HALF) * k - 0.3, SIZE * k + 0.6, SIZE * k + 0.6);
    if (world.rise > 0.03) { if (--wetIn < 0) { wetIn = 4; paintFlood(); } x.drawImage(wetMap, (wetAt[0] - wetView / 2) * k, (wetAt[1] - wetView / 2) * k, wetView * k, wetView * k); }
    const dot = (px, pz, r, col) => { x.fillStyle = '#fff'; x.beginPath(); x.arc(px * k, pz * k, r + 3, 0, 7); x.fill(); x.fillStyle = col; x.beginPath(); x.arc(px * k, pz * k, r, 0, 7); x.fill(); };
    for (const i of items) if (Math.hypot(i.x - car.x, i.z - car.z) < 24) dot(i.x, i.z, THINGS[i.id].common ? 3 : 6, i.id === 'fuel' ? '#d8331f' : '#ffc928');
    for (const p of world.pumps) if (Math.hypot(p.x - car.x, p.z - car.z) < 30) { x.save(); x.translate(p.x * k, p.z * k); x.rotate(-car.yaw - Math.PI); x.fillStyle = '#fff'; x.fillRect(-9, -11, 18, 22); x.fillStyle = '#d8331f'; x.fillRect(-6, -8, 12, 16); x.fillStyle = '#fff'; x.fillRect(-3, -5, 6, 4); x.restore(); }
    x.restore(); x.save(); x.translate(w / 2, w / 2); // home sticks to the rim when it is out of view
    const dx = home.x - car.x, dz = home.z - car.z, a = car.yaw + Math.PI, hx = (dx * Math.cos(a) - dz * Math.sin(a)) * k, hz = (dx * Math.sin(a) + dz * Math.cos(a)) * k, f = Math.min(1, (w / 2 - 22) / Math.max(Math.abs(hx), Math.abs(hz), 1));
    x.translate(hx * f, hz * f); x.fillStyle = '#fff'; x.beginPath(); x.arc(0, 0, 18, 0, 7); x.fill(); x.fillStyle = '#d8331f'; x.beginPath(); x.moveTo(-12, 0); x.lineTo(0, -11); x.lineTo(12, 0); x.lineTo(8, 0); x.lineTo(8, 9); x.lineTo(-8, 9); x.lineTo(-8, 0); x.fill(); x.restore();
    x.fillStyle = '#fff'; x.strokeStyle = '#1d2b1c'; x.lineWidth = 3; x.beginPath(); x.moveTo(w / 2, w / 2 - 13); x.lineTo(w / 2 + 10, w / 2 + 10); x.lineTo(w / 2, w / 2 + 5); x.lineTo(w / 2 - 10, w / 2 + 10); x.closePath(); x.stroke(); x.fill();
  }

  // --- garage sheet ---
  let tab = 'up';
  function sheet() {
    $('sheet').querySelector('header').innerHTML = [['up', 'Upgrades'], ['finds', `Finds ${save.found.length}/${uniques.length}`], ['land', 'Garden']].map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${k === tab}">${n}</button>`).join('') + '<button id="close" aria-label="Close garage">×</button>';
    $('body').innerHTML = tab === 'up' ? Object.entries(UPGRADES).map(([k, u]) => { if (k === 'diesel' && save.ownDiesel) return `<div class="up"><h3>${save.levels.diesel ? 'Diesel engine' : 'Petrol engine'}</h3><p>${u.notes[save.levels.diesel]}</p><button class="buy swap" data-swap="1">Fit ${save.levels.diesel ? 'petrol' : 'diesel'}</button></div>`; const l = save.levels[k], cost = u.costs[l]; return `<div class="up"><h3>${u.name}<span class="pips">${u.costs.map((_, i) => `<u class="${i < l ? 'on' : ''}"></u>`).join('')}</span></h3><p>${cost ? 'Next: ' + u.notes[l + 1] : u.notes[l]}</p><button class="buy" data-buy="${k}" ${!cost || cost > save.coins ? 'disabled' : ''} aria-label="${cost ? `Buy ${u.name} for ${cost} coins` : `${u.name} is fully upgraded`}">${cost || 'Best'}</button></div>`; }).join('')
      : tab === 'finds' ? '<div id="finds">' + uniques.map(u => { const y = save.found.includes(u); return `<figure class="${y ? '' : 'no'}"><img alt="" src="${icons[u]}"><figcaption>${y ? THINGS[u].name : 'Not found'}</figcaption></figure>`; }).join('') + '</div>'
      : `<div class="land"><h3>${nameOf(save.seed)}</h3><p>The gardens go on for ever in every direction. Things found further from home are worth more. You can also move house to an entirely new land. Your car, coins and shelf come with you, and anything you haven't found yet turns up somewhere new.</p><button class="wide" id="regrow">Move to a new land</button></div>`;
  }
  const openSheet = () => { mode = 'garage'; document.body.classList.add('busy'); $('sheet').hidden = false; input.reset(); sheet(); }, closeSheet = () => { mode = 'drive'; document.body.classList.remove('busy'); $('sheet').hidden = true; };
  $('sheet').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'close') closeSheet();
    else if (b.dataset.tab) { tab = b.dataset.tab; sheet(); }
    else if (b.dataset.swap) { save.levels.diesel = save.levels.diesel ? 0 : 1; store(); S.buy(); rebuildCar(); sheet(); }
    else if (b.dataset.buy) { const k = b.dataset.buy, cost = UPGRADES[k].costs[save.levels[k]]; if (!cost || cost > save.coins) return; save.coins -= cost; save.levels[k]++; if (k === 'diesel') save.ownDiesel = true; if (k === 'tank') save.fuel = tank(); store(); S.buy(); rebuildCar(); car.place(car.x, car.z, car.yaw); car.vy = 1.6; hud(); sheet(); }
    else if (b.id === 'regrow') veil('Growing a new land…', async () => { save.seed = (Math.random() * 1e9) | 0; save.fuel = tank(); store(); await grow(save.seed); closeSheet(); toast(`Welcome to ${nameOf(save.seed)}`, 'good'); });
  });
  function veil(text, fn) { $('veil').firstElementChild.textContent = text; $('veil').classList.add('on'); setTimeout(async () => { await fn(); $('veil').classList.remove('on'); }, 380); }

  // ------------------------------------------------------------------ input
  const keys = {}, pad = { steer: 0, go: 0, back: 0 };
  const input = {
    read() { // both pedals together (or Space) loosens the back wheels for a drift
      const l = keys.ArrowLeft || keys.KeyA, r = keys.ArrowRight || keys.KeyD, go = Math.max(keys.ArrowUp || keys.KeyW ? 1 : 0, pad.go), back = Math.max(keys.ArrowDown || keys.KeyS ? 1 : 0, pad.back), both = go > 0 && back > 0;
      return { steer: clamp((l ? 1 : 0) - (r ? 1 : 0) + pad.steer, -1, 1), go, back: both ? 0 : back, hand: !!keys.Space || both };
    },
    reset() { for (const k in keys) keys[k] = false; pad.steer = pad.go = pad.back = 0; $('knob').style.transform = ''; $('go').classList.remove('on'); $('back').classList.remove('on'); },
  };
  addEventListener('keydown', e => {
    if (mode === 'title') return; if (e.code === 'Escape' && mode === 'garage') return closeSheet(); if (mode !== 'drive' || e.repeat) { if (mode === 'drive' && /^(Arrow|Space)/.test(e.code)) e.preventDefault(); return; }
    keys[e.code] = true; if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (e.code === 'KeyR') nextWeather(); if (e.code === 'KeyM') $('sound').click(); if (e.code === 'KeyG' && !$('garage').hidden) openSheet(); if (e.code === 'KeyT') rescue('Back on your wheels');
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
    document.addEventListener('contextmenu', e => e.preventDefault()); document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('dblclick', e => e.preventDefault());
  }
  $('garage').onclick = openSheet; $('sky').onclick = () => nextWeather();
  $('sound').onclick = () => { save.mute = !save.mute; store(); S.mute(save.mute); $('sound').innerHTML = ICON[save.mute ? 'off' : 'on']; };
  $('sound').innerHTML = ICON[save.mute ? 'off' : 'on']; S.mute(save.mute);
  document.addEventListener('visibilitychange', () => { S.pause(document.hidden); input.reset(); });

  // ------------------------------------------------------------------ weather
  const SKY = { sun: { top: 0x3f9bdc, low: 0xcfeaf5, light: 3.3, amb: 1.25, wind: 0.6, rain: 0, col: 0xfff0d0 }, rain: { top: 0x71899a, low: 0xb9c7cc, light: 1.35, amb: 1.5, wind: 1.6, rain: 1, col: 0xe8eef2 }, storm: { top: 0x2c363f, low: 0x75838a, light: 0.75, amb: 1.2, wind: 5.6, rain: 2.4, col: 0xcfdbe4 }, flood: { top: 0x3f4a50, low: 0x868f8e, light: 0.95, amb: 1.3, wind: 3.4, rain: 2.8, col: 0xd8dcd6 } }, wild = () => weather.kind === 'storm' || weather.kind === 'flood';
  const now = { top: new T.Color(SKY.sun.top), low: new T.Color(SKY.sun.low), col: new T.Color(SKY.sun.col), light: 3.3, amb: 1.25 }, tmpC = new T.Color();
  function setWeather(k) {
    const was = weather.kind; weather.kind = k; weather.left = { sun: 45, rain: 45, storm: 50, flood: 50 }[k] + Math.random() * 20; weather.dir += rnd(2); $('sky').innerHTML = ICON[k]; $('sky').setAttribute('aria-label', `Weather: ${k}. Tap to change`);
    if (mode === 'title') return;
    toast({ sun: 'The sun is out', rain: 'Rain. Puddles are filling', storm: 'Storm! Streams are starting to run', flood: 'Flood! The ponds are bursting. Get to high ground' }[k], k === 'flood' ? 'bad' : '');
    if ((was === 'storm' || was === 'flood') && k !== 'flood') { const most = was === 'flood' ? 8 : 4, t = world.tileAt(car.x, car.z); let n = 0; for (const [x, z] of t ? t.runs : []) if (n < most && Math.hypot(x - car.x, z - car.z) > 8 && !items.some(i => Math.hypot(i.x - x, i.z - z) < 4)) { addItem('glass', x, z, undefined, { tile: t }); n++; } if (n) setTimeout(() => toast(was === 'flood' ? 'The water is going down. It has left sea glass behind' : 'Sea glass has washed up along the streams', 'good'), 1500); }
  }
  const nextWeather = () => setWeather({ sun: 'rain', rain: 'storm', storm: 'flood', flood: 'sun' }[weather.kind]);
  let sight = 40;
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
    U.uSkyTop.value.copy(now.top).lerp(tmpC.set(0xc8d6ee), f * 0.6); U.uSkyLow.value.copy(now.low).lerp(tmpC.set(0xe6edf7), f * 0.5); U.uSunCol.value.copy(now.col).multiplyScalar(smooth(1, 3, now.light) * 1.2);
    U.uWet.value = weather.wet; U.uRain.value = weather.rain; U.uWind.value.copy(weather.wind); U.uRunoff.value = world.runoff; U.uFill.value = world.fill; U.uSoak.value = world.soak; U.uRise.value = world.rise; U.uFlood.value = world.rise > 0.002 ? world.level : -99; U.uFloodOn.value = smooth(0.01, 0.12, world.rise); U.uTide.value = world.tide;
    scene.fog.color.copy(U.uSkyLow.value); // the haze starts nearer in rain, and always hides where the grown land ends
    sight += (Math.min(lerp(94, 78, clamp(weather.rain / 2.4, 0, 1)), Math.max(16, world.clearance(camera.position.x, camera.position.z) - 5)) - sight) * (1 - Math.exp(-dt * 1.5)); scene.fog.far = sight; scene.fog.near = sight * lerp(0.42, 0.16, clamp(weather.rain / 2.4, 0, 1));
    sun.color.copy(now.col); sun.intensity = now.light + f * 3; hemi.color.copy(U.uSkyTop.value).lerp(tmpC.set(0xffffff), 0.55); hemi.intensity = now.amb + f;
    rainMesh.visible = weather.rain > 0.03;
  }

  // ------------------------------------------------------------------ hauling
  let calmTime = 0, fullNote = 0, unloadIn = 0, unloaded = 0, buzz = 0, filling = false, bill = 0;
  const vibrate = ms => { if (touch && navigator.vibrate) try { navigator.vibrate(ms); } catch { /* ignore */ } };
  function fall(i) {
    const c = carried.splice(i, 1)[0], it = addItem(c.id, car.x + rnd(0.5), car.z + rnd(0.5), car.y + 1); Object.assign(it, { home: c.home, bonus: c.bonus, vx: car.vx * 0.5 + rnd(3), vz: car.vz * 0.5 + rnd(3), vy: 4, wait: 1.1 }); showCargo(); S.drop(); vibrate(40); toast(`The ${THINGS[c.id].name.toLowerCase()} fell off!`, 'bad');
  }
  function rescue(msg) { if (world.still(safe[0], safe[1]) > 0.2) safe = [home.stop.x, home.stop.z, home.face]; car.place(...safe); sinking = 0; toast(msg); snapCamera(); }
  function haul(dt) {
    // shaking works cargo loose; better springs mean less shaking
    const hold = UPGRADES.rack.hold[save.levels.rack]; let drop = -1;
    if (carried.length) carried.forEach((c, i) => { c.loose = Math.max(0, c.loose - dt * 0.12 + (Math.max(0, car.jolt - 32) * 0.32 / hold + (Math.abs(car.roll) > 0.68 ? 1.6 / hold : 0)) * dt * (0.7 + (i % 3) * 0.3)); if (c.loose > 1 && drop < 0) drop = i; });
    if (drop >= 0) fall(drop);
    // pick up
    fullNote -= dt;
    for (let n = items.length - 1; n >= 0; n--) {
      const it = items[n]; if (it.wait > 0 || Math.hypot(it.x - car.x, it.z - car.z) > 1.45 || Math.abs(it.y - car.y) > 2) continue;
      if (it.id === 'fuel') { if (save.fuel > tank() * 0.96) continue; removeItem(it); save.fuel = Math.min(tank(), save.fuel + 35); store(); S.pick(); vibrate(15); toast('Fuel can. That helps', 'good'); continue; }
      if (carried.length >= UPGRADES.rack.slots[save.levels.rack]) { if (fullNote < 0) { toast('Roof rack is full. Drive home to unload'); fullNote = 5; } continue; }
      removeItem(it); carried.push({ id: it.id, loose: 0, home: it.home, bonus: it.bonus }); showCargo(); S.pick(); vibrate(15); toast(`${THINGS[it.id].name} on the roof`);
    }
    // unload at home
    const near = Math.hypot(home.stop.x - car.x, home.stop.z - car.z) < 4.6; $('garage').hidden = !near || Math.abs(car.speed) > 2.5;
    unloadIn -= dt;
    if (near && Math.abs(car.speed) < 2 && carried.length && unloadIn < 0) {
      const c = carried.pop(), t = THINGS[c.id]; unloadIn = 0.38; const worth = Math.round(t.value * (c.bonus || 1)); save.coins += worth; if (!t.common && !save.found.includes(c.id)) { save.found.push(c.id); fillShelf(); } S.coin(unloaded++ % 6); store(); hud(); showCargo(); toast(`${t.name} home safe: +${worth}`, 'good');
      if (!t.common && save.found.length === uniques.length) setTimeout(() => toast('The shelf is complete. Every last thing found!', 'good'), 900);
    }
    if (!carried.length) unloaded = 0;
    // fuel: filled at any pump, free at home, a few coins elsewhere (or on the house if you are broke)
    const pump = Math.abs(car.speed) < 1.6 && save.fuel < tank() - 0.5 && world.pumps.find(p => Math.hypot(p.stop[0] - car.x, p.stop[1] - car.z) < 4 || Math.hypot(p.x - car.x, p.z - car.z) < 2.6);
    if (pump) { if (!filling) { filling = true; bill = 0; } const d = Math.min(dt * tank() * 0.3, tank() - save.fuel); save.fuel += d; bill += pump.free ? 0 : d * 0.07; if (save.fuel > tank() - 0.6) { const pay = Math.min(save.coins, Math.round(bill)); save.coins -= pay; filling = false; lowNote = false; hud(); store(); S.coin(0); toast(pay ? `Tank full. -${pay}` : 'Tank full', 'good'); } }
    else if (filling) { const pay = Math.min(save.coins, Math.round(bill)); save.coins -= pay; filling = false; hud(); store(); }
  }
  const drift = { x: 0, z: 0 };
  const waterDepth = (x, z, g) => { const still = world.still(x, z), more = world.water(x, z); return Math.max(0, still > 0 ? still + more : more); };
  function stepItems(dt) {
    for (let n = items.length - 1; n >= 0; n--) {
      const it = items[n], light = it.id === 'acorn' || it.id === 'berry'; it.wait -= dt; it.m.visible = Math.abs(it.x - car.x) < sight && Math.abs(it.z - car.z) < sight; if (!it.m.visible && !it.vy) continue; let g = world.height(it.x, it.z);
      // acorns and berries float: they bob on the waves and drift off with the current
      const deep = waterDepth(it.x, it.z, g);
      if (deep > 0.05 && it.vy < -1.5 && !it.plop) { it.plop = true; world.splashAt(it.x, it.z, 0.14); S.splash(0.15); }
      if (light && deep > 0.09) { g += deep - 0.09; world.flowAt(it.x, it.z, drift); it.dx = lerp(it.dx || 0, drift.x * 0.8 + weather.wind.x * 0.05, Math.min(1, dt * 4)); it.dz = lerp(it.dz || 0, drift.z * 0.8 + weather.wind.y * 0.05, Math.min(1, dt * 4)); it.x += it.dx * dt; it.z += it.dz * dt; if (!it.vy) it.y = lerp(it.y, g, Math.min(1, dt * 12)); }
      else if (light && !it.vy && it.y > g + 0.02 && it.y < g + 0.3) it.y = Math.max(g, it.y - dt); // settles as the water drains
      if (it.vy || it.y > g + 0.3 || !light && it.y > g + 0.02) { it.vy -= 14 * dt; it.x += it.vx * dt; it.z += it.vz * dt; it.y += it.vy * dt; if (it.y <= g) { it.y = g; if (it.vy < -2) { it.vy *= -0.35; it.vx *= 0.6; it.vz *= 0.6; } else it.vy = it.vx = it.vz = 0; }  }
      it.spin += dt * (it.vy ? 6 : 0.6); it.m.position.set(it.x, it.y + 0.04 + Math.sin(clock * 2 + it.spin) * 0.03, it.z); it.m.rotation.y = it.spin;
      if (!THINGS[it.id].common && Math.random() < dt * 1.6) puff(it.x + rnd(0.9), it.y + 0.4 + Math.random() * 0.9, it.z + rnd(0.9), 0, 0.5, 0, 0.8, 0.16, -0.1, 0, [1, 0.93, 0.6], 1);
    }
  }

  // ------------------------------------------------------------------ driving
  function drive(dt) {
    const i = mode === 'drive' && !sinking ? input.read() : { steer: 0, go: 0, back: 0 };
    if (mode === 'drive') { // the engine drinks with the throttle; the diesel drinks least
      const cap = tank(); save.fuel = Math.max(0, save.fuel - dt * (0.06 + Math.max(i.go, i.back * 0.5) * (0.72 + save.levels.engine * 0.08)) * UPGRADES.diesel.burn[save.levels.diesel]);
      if (save.fuel < cap * 0.22 && !lowNote) { lowNote = true; toast('Fuel is low. Follow the arrow to a pump', 'bad'); }
      if (!save.fuel) { i.go = 0; if (car.speed < 0.5) i.back = 0; if (Math.abs(car.speed) < 0.6 && !filling && (dryTime += dt) > 2.2) tow(); } else dryTime = 0;
    }
    // land that is still growing: wait at its edge
    if (!world.inside(car.x + Math.sign(car.vx) * 5, car.z + Math.sign(car.vz) * 5)) { car.vx *= 1 - dt * 8; car.vz *= 1 - dt * 8; i.go = i.back = 0; }
    car.step(dt, i, weather.wet, { x: wild() ? weather.wind.x * 0.42 : 0, z: wild() ? weather.wind.y * 0.42 : 0 });
    // solid things: the car is two circles
    for (const s of solidsNear()) for (const end of [0.78, 0, -0.78]) {
      const sx = Math.sin(car.yaw) * end, sz = Math.cos(car.yaw) * end, dx = car.x + sx - s.x, dz = car.z + sz - s.z, d = Math.hypot(dx, dz), R = s.r + 0.5;
      if (d >= R || d < 1e-4) continue;
      const nx = dx / d, nz = dz / d, arm = sz * nx - sx * nz, v = car.vx * nx + car.vz * nz + car.yawV * arm; car.x += nx * (R - d); car.z += nz * (R - d); if (v >= 0) continue;
      const hit = -1.25 * v / (1 + arm * arm / INERTIA), tx = -nz, tz = nx, rub = clamp(-(car.vx * tx + car.vz * tz), -hit * 0.25, hit * 0.25); // bounce, a glancing blow spins the car, and it rubs along
      car.vx += nx * hit + tx * rub; car.vz += nz * hit + tz * rub; car.yawV += arm * hit / INERTIA; if (v < -2.5) { S.thud(-v * 0.07); vibrate(25); carried.forEach(c => { c.loose += -v * 0.035; }); }
    }
    const deepest = UPGRADES.snorkel.depth[save.levels.snorkel];
    if (car.depth > deepest) { if (!sinking) { sinking = 1.3; toast('Engine flooded! A snorkel would help', 'bad'); S.splash(0.4); } }
    if (sinking && (sinking -= dt) <= 0) rescue('Towed back to dry land');
    if (car.contact > 0.9 && car.depth < 0.1 && (calmTime += dt) > 1.2) { calmTime = 0; safe = [car.x, car.z, car.yaw]; }
    buzz -= dt; if (car.jolt > 42 && buzz < 0) { buzz = 0.3; S.thud((car.jolt - 30) * 0.012); vibrate(12); }
  }
  function tow() {
    const dry = world.pumps.filter(p => world.still(...p.stop) < 0.25), p = (dry.length ? dry : world.pumps).reduce((a, b) => (Math.hypot(a.x - car.x, a.z - car.z) < Math.hypot(b.x - car.x, b.z - car.z) ? a : b)), pay = Math.min(10, save.coins); save.coins -= pay; save.fuel = tank() * 0.12; dryTime = 0; hud(); store();
    veil('Out of fuel. Towing you to a pump…', () => { car.place(p.stop[0], p.stop[1], p.face + Math.PI / 2); safe = [car.x, car.z, car.yaw]; snapCamera(); toast(pay ? `Towed for ${pay} coins` : 'Towed for nothing, this once'); });
  }
  // tyre marks, spray and dust: once per frame
  let stomp = 0, lastGo = 0; const puffAt = new T.Vector3();
  function marks(dt) {
    const v = Math.abs(car.speed);
    for (const [n, w] of car.wheels.entries()) {
      if (!w.hit) continue;
      const spin = Math.abs(w.slipV), slide = spin + w.skid * 2.2; // how hard this tyre is slipping
      if (v > 0.25 || spin > 1) world.pressWheel(w.wx, w.wz, Math.min(3, (v + slide * 0.8) * dt * 14), car.wet);
      const water = w.deep || 0, plough = car.bodySunk, back = -Math.sign(car.speed || 1), bx = Math.sin(car.yaw) * back, bz = Math.cos(car.yaw) * back;
      if (water > 0.02 && v > 1.2) {
        const q = Math.min(5, v * 0.35 + water * 5 + plough * 9 * v * 0.3); for (let k = 0; k < q; k++) if (Math.random() < dt * 38) { const s = Math.sign(w.x), lx = Math.cos(car.yaw) * s, lz = -Math.sin(car.yaw) * s; puff(w.wx + rnd(0.2), w.ground + water, w.wz + rnd(0.2), lx * (1 + Math.random() * 2 + plough * 3) + bx * 1.5, 1.6 + Math.random() * v * 0.32, lz * (1 + Math.random() * 2) + bz * 1.5, 0.45, 0.045 + Math.random() * 0.075, 0.03, 11, car.kind >= DIRT && !car.depth ? [0.55, 0.51, 0.45] : WATER, 0.6); }
        if (n < 2 && Math.random() < dt * v * 0.22) S.splash(water * 1.4 + plough * 0.3);
      } else if (car.wet > 0.45 && car.kind !== GRAVEL && v + Math.abs(w.slipV) > 1.5) { if (Math.random() < dt * (v + Math.abs(w.slipV) * 2) * 1.6) puff(w.wx, w.ground + 0.1, w.wz, bx * 2 + rnd(1.4), 1.5 + Math.random() * 1.6, bz * 2 + rnd(1.4), 0.55, 0.1, 0, 11, MUD, 1); }
      // dust hangs behind the wheels on loose ground; a slipping tyre smokes on anything
      if (water < 0.02) {
        const loose = car.kind !== GRASS && car.wet < 0.3, rate = (loose ? Math.max(0, v - 1.5) * 0.9 : 0) + Math.max(0, slide - 1) * (car.wet > 0.45 ? 0.8 : 2.4);
        if (rate > 0 && Math.random() < dt * Math.min(rate, 12)) { const hard = Math.min(1, slide / 6), sl = Math.sign(car.speed || 1) * Math.min(spin, 6) * 0.25; smoke.add(w.wx + rnd(0.16), w.ground + 0.14, w.wz + rnd(0.16), bx * (0.6 + v * 0.1) - Math.sin(car.yaw) * sl + rnd(0.5), 0.35 + hard * 0.6, bz * (0.6 + v * 0.1) - Math.cos(car.yaw) * sl + rnd(0.5), 0.2 + hard * 0.12, 0.6 + hard * 0.5, 0.9 + hard * 0.8 + Math.random() * 0.4, car.wet > 0.45 ? STEAM : DUST[car.kind], loose ? 0.6 + hard * 0.5 : 0.4 + hard * 0.6, w.ground); }
      } else if (plough > 0.12 && v > 3 && Math.random() < dt * 9 * plough * v * 0.4) smoke.add(w.wx, w.ground + water + 0.1, w.wz, car.vx * 0.35 + rnd(1), 1.1, car.vz * 0.35 + rnd(1), 0.22, 0.9, 0.8, STEAM, 0.5, w.ground + water); // mist off a big splash
    }
    { // exhaust: a wisp from petrol, rolling black clouds from a diesel under load
      const t = save.fuel > 0 ? car.throttle : 0, d = save.levels.diesel, load = t * (1 - 0.35 * clamp(v / 9, 0, 1)); stomp = Math.max(stomp - dt * 1.6, t > lastGo + 0.4 ? 1 : 0); lastGo = t;
      const rate = d ? 3 + load * 20 + stomp * 16 : v < 4 ? t * 6 + stomp * 4 : t * 1.2;
      model.group.updateWorldMatrix(false, false);
      for (const e of model.exits) if (Math.random() < dt * rate / Math.sqrt(model.exits.length)) {
        const p = puffAt.set(...e).applyMatrix4(model.group.matrixWorld), soot = d ? clamp(load * 0.75 + stomp * 0.6, 0.12, 1) : 0, c = d ? lerp(0.42, 0.1, soot) : 0.55, up = model.stacks, keep = up ? 0.78 : 0.6;
        smoke.add(p.x, p.y, p.z, car.vx * keep + (up ? 0 : -Math.sin(pose.yaw) * 1.4) + rnd(0.25), up ? 2.3 + load * 1.2 : 0.25, car.vz * keep + (up ? 0 : -Math.cos(pose.yaw) * 1.4) + rnd(0.25), 0.07 + soot * 0.05, 0.3 + soot * 0.42, 0.7 + soot * 0.75, [c, c * 0.97, c * 0.94], d ? 0.7 + soot * 1.1 : 0.6, pose.y - 0.4);
      }
    }
    if (weather.rain > 1.2) { const n = Math.random() < dt * 9; if (n) puff(car.x + rnd(24), car.y + 1 + Math.random() * 3, car.z + rnd(24), weather.wind.x, 0.4, weather.wind.y, 1.8, 0.16, 0, 0.3, [0.42, 0.52, 0.2], 1); } // flying leaves
  }
  const tiltQ = new T.Quaternion(), yawQ = new T.Quaternion(), eul = new T.Euler(), Y = new T.Vector3(0, 1, 0);
  // Physics runs in fixed steps that never line up with the screen, so what you see is blended
  // between the last two steps. Without this the car trembles against the background.
  const POSE = ['x', 'y', 'z', 'yaw', 'pitch', 'roll'], was = {}, pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  const remember = () => { for (const k of POSE) was[k] = car[k]; };
  function blend(t) { const jump = !(Math.abs(was.x - car.x) + Math.abs(was.z - car.z) + Math.abs(was.y - car.y) < 1.5) || Math.abs(was.yaw - car.yaw) > 0.5; for (const k of POSE) pose[k] = jump ? car[k] : lerp(was[k], car[k], t); }
  function poseCar(dt) {
    const g = model.group; g.position.set(pose.x, pose.y, pose.z); g.quaternion.copy(yawQ.setFromAxisAngle(Y, pose.yaw)).multiply(tiltQ.setFromEuler(eul.set(-Math.atan(pose.pitch), 0, Math.atan(pose.roll))));
    const s = UPGRADES.suspension, rest = s.rest[save.levels.suspension];
    model.wheels.forEach((w, i) => { const p = car.wheels[i], y = -rest + Math.min(p.c, rest - 0.02); w.y = lerp(w.y ?? y, y, Math.min(1, dt * 28)); w.hub.position.set(w.x, w.y, w.z); w.axle.position.set(w.x, w.y, w.z); w.hub.rotation.y = i < 2 ? car.steer * 0.5 : 0; w.spin.rotation.x = p.spin; w.spring.position.set(w.sx, w.y, w.z); w.spring.scale.y = Math.max(0.05, 0.12 - w.y); });
    model.lamp.emissiveIntensity = car.braking || input.read().hand ? 2.4 : weather.rain > 0.3 ? 0.7 : 0.1;
    carried.forEach((c, i) => { const w = c.loose > 0.3 ? c.loose : 0; c.m.rotation.z = Math.sin(clock * 30 + i) * w * 0.28; $('slots').children[i]?.classList.toggle('wob', w > 0); });
  }
  function stepBugs(dt) {
    for (const b of bugs) { b.t -= dt; const d = Math.hypot(b.x - car.x, b.z - car.z), run = d < 3.5; if (b.t < 0) { b.t = 1 + Math.random() * 3; b.go = Math.random() < 0.7; b.turn = rnd(2); } if (run) b.a = Math.atan2(b.x - car.x, b.z - car.z); b.a += (b.turn || 0) * dt; const v = run ? 2.6 : b.go && weather.rain < 1 ? 0.5 : 0, x = b.x + Math.sin(b.a) * v * dt, z = b.z + Math.cos(b.a) * v * dt; if (d > 48) { b.x = car.x + rnd(70); b.z = car.z + rnd(70); } else if (world.still(x, z) < -0.1) { b.x = x; b.z = z; } else b.a += 2; { const g = world.height(b.x, b.z); b.m.position.set(b.x, g + waterDepth(b.x, b.z, g), b.z); } b.m.rotation.y = b.a; }
  }

  // ------------------------------------------------------------------ camera
  const eye = new T.Vector3(), look = new T.Vector3(), wantE = new T.Vector3(), wantL = new T.Vector3(); let swing = 0, pull = 1;
  function aim(dt = 1 / 60) {
    if (mode === 'garage') { const a = pose.yaw + 0.75 + Math.sin(clock * 0.25) * 0.35, side = innerHeight < 480, G = portrait ? 6.6 : 4.7; wantE.set(pose.x + Math.sin(a) * G, pose.y + G * 0.3, pose.z + Math.cos(a) * G); wantL.set(pose.x, pose.y + (side ? 0.3 : portrait ? -1.35 : -1.2), pose.z); if (side) { wantL.x += Math.cos(a) * 1.5; wantL.z -= Math.sin(a) * 1.5; } return; }
    if (mode === 'title') { const a = home.face + 0.5 + Math.sin(clock * 0.12) * 0.5; wantE.set(pose.x + Math.sin(a) * 6.6, pose.y + 2.1, pose.z + Math.cos(a) * 6.6); wantL.set(pose.x, pose.y + (portrait ? 0.6 : 0.5), pose.z); if (innerHeight < 480) { wantL.x -= Math.cos(a) * 1.6; wantL.z += Math.sin(a) * 1.6; } return; }
    const v = clamp(car.speed / 12, -0.3, 1); let D = (portrait ? 6.6 : 6.1) + v * 1.6, up = (portrait ? 4.1 : 3) + v * 0.6; let d = pose.yaw - swing; d = Math.atan2(Math.sin(d), Math.cos(d)); swing += d * (1 - Math.exp(-dt * 4.7));
    // keep houses from getting between the camera and the car: come in closer and look down more
    let near = 1; for (let k = 1; k > 0.3; k -= 0.1) { const x = pose.x - Math.sin(swing) * D * k, z = pose.z - Math.cos(swing) * D * k; near = k; if (!world.houses.some(h => Math.hypot(h.x - x, h.z - z) < (h.id === 'home' ? 4.6 : 3.3)) && Math.hypot(home.shelfAt[0] - x, home.shelfAt[2] - z) > 4) break; }
    pull += (near - pull) * (1 - Math.exp(-dt * 6.3)); D *= pull; up *= 1 + (1 - pull) * 0.75;
    wantE.set(pose.x - Math.sin(swing) * D, pose.y + up, pose.z - Math.cos(swing) * D); const L = (2.2 + v * 1.6) * smooth(0.45, 1, pull); wantL.set(pose.x + Math.sin(swing) * L, pose.y - 0.05, pose.z + Math.cos(swing) * L);
  }
  function moveCamera(dt) {
    aim(dt); wantE.y = Math.max(wantE.y, world.height(wantE.x, wantE.z) + 1.3, world.rise > 0.01 ? world.level + 1 : -99);
    const k = 1 - Math.exp(-dt * (mode === 'drive' ? 7 : 3)); eye.lerp(wantE, k); look.lerp(wantL, k * 1.0); camera.position.copy(eye); camera.lookAt(look);
    lens.uniforms.mid.value = mode === 'drive' ? 0.44 : 0.5; lens.uniforms.amt.value = mode === 'drive' ? 1 : 1.25;
  }
  function snapCamera() { remember(); blend(1); swing = car.yaw; for (let i = 0; i < 40; i++) aim(); eye.copy(wantE); look.copy(wantL); }

  // ------------------------------------------------------------------ frame
  const STEP = 1 / 120, still = { steer: 0, go: 0, back: 0 }, ahead = { x: 0, z: 0 }; let last = 0, acc = 0, hudIn = 0, seekIn = 0, half = false;
  // The sun moves in whole shadow-map pixels, so shadow edges hold still while you drive.
  const sunR = new T.Vector3().crossVectors(new T.Vector3(0, 1, 0), U.uSun.value).normalize(), sunU = new T.Vector3().crossVectors(U.uSun.value, sunR), at = new T.Vector3();
  function placeSun() { const px = 44 / sun.shadow.mapSize.x; at.set(pose.x + Math.sin(swing) * 6, 0, pose.z + Math.cos(swing) * 6); const r = at.dot(sunR), u = at.dot(sunU); at.addScaledVector(sunR, Math.round(r / px) * px - r).addScaledVector(sunU, Math.round(u / px) * px - u); sun.target.position.copy(at); sun.position.copy(at).addScaledVector(U.uSun.value, 50); }
  const say = (id, text) => { const e = $(id); if (e.textContent !== text) e.textContent = text; };
  function tick(dt) {
    clock += dt; stepWeather(dt); acc += dt;
    while (acc >= STEP) {
      remember(); if (mode === 'title') car.step(STEP, still, 0); else { drive(STEP); if (mode === 'drive') haul(STEP); } acc -= STEP;
      if ((half = !half)) { car.pushWater(1 / 60); ahead.x = car.x + Math.sin(car.yaw) * 5; ahead.z = car.z + Math.cos(car.yaw) * 5; world.stepWater(weather.rain, ahead, weather.kind === 'flood' ? 1 : 0); }
    }
    blend(acc / STEP); if (mode !== 'title') marks(dt); flotsam.step(dt, world, car, weather.wind, clock);
    labour(lowPower ? 2.5 : 4); if ((seekIn -= dt) < 0) { seekIn = 0.4; seek(); for (const g of gardens.values()) g.cull(pose.x, pose.z, sight + 6); }
    stepItems(dt); stepBugs(dt); stepBits(dt); smoke.step(dt, weather.wind, camera.position, car); poseCar(dt); moveCamera(dt);
    U.uTime.value = clock; U.uCar.value.set(pose.x, pose.z, 0, 1); const f = mode === 'drive' ? 9 : 0; U.uFocus.value.set(pose.x + Math.sin(swing) * f, pose.z + Math.cos(swing) * f);
    land.follow(camera.position.x + Math.sin(swing) * 6, camera.position.z + Math.cos(swing) * 6); dome.position.copy(camera.position); rainMesh.material.uniforms.uEye.value.copy(camera.position);
    placeSun();
    if ((hudIn -= dt) < 0 && mode === 'drive') {
      hudIn = 0.1; paintMap(); gauge(); say('speed', Math.round(Math.abs(car.speed) * 3) + ' cm/s');
      const sf = SURFACE[car.kind], st = world.streamDepth(car.x, car.z) > 0.04; say('surface', car.depth > 0.05 ? (world.pondAt(car.x, car.z) ? 'Pond' : 'Flood water') : st ? 'Stream' : car.bodySunk > 0.12 ? 'Deep puddle' : car.puddle > 0.02 ? 'Puddle' : car.wet > 0.5 ? sf.wetName : sf.name);
      // the arrow: a pump when fuel is low, home when the rack is full, otherwise the nearest find
      const full = carried.length >= UPGRADES.rack.slots[save.levels.rack], far = p => Math.hypot(p.x - car.x, p.z - car.z); let aimAt = null, label = '';
      if (save.fuel < tank() * 0.22 && world.pumps.length) { aimAt = world.pumps.concat(items.filter(i => i.id === 'fuel')).reduce((a, b) => (far(a) < far(b) ? a : b)); label = aimAt.id ? 'Fuel can' : 'Fuel pump'; }
      else if (full) { aimAt = home.stop; label = 'Home'; }
      else { let bd = 1e9; for (const it of items) { if (it.id === 'fuel') continue; const d = far(it) + (THINGS[it.id].common ? 30 : 0); if (d < bd) { bd = d; aimAt = it; } } if (aimAt) label = THINGS[aimAt.id].common ? 'Small find' : 'Something shiny'; }
      $('radar').hidden = !aimAt; if (aimAt) { $('needle').style.transform = `rotate(${-(Math.atan2(aimAt.x - car.x, aimAt.z - car.z) - swing)}rad)`; say('dist', `${label} ${Math.round(far(aimAt) * 3)} cm`); }
    }
    S.frame({ speed: car.speed, throttle: save.fuel > 0 ? car.throttle : 0, diesel: save.levels.diesel, pipes: save.levels.exhaust, breath: save.levels.intake, level: save.levels.engine, rain: weather.rain, wind: weather.wind.length(), kind: car.kind, contact: car.contact, slip: car.wheels.reduce((m, w) => Math.max(m, w.hit ? Math.abs(w.slipV) * 0.12 + w.skid * 0.3 : 0), 0), quiet: mode !== 'drive' });
  }
  // Reflection pass: the same scene from below the waterline nearest the car, without ground or lawn.
  const mirrorCam = new T.PerspectiveCamera(), waterline = new T.Plane(new T.Vector3(0, 1, 0), 0), mirrorAt = new T.Vector3(); let level = 0, mirrorLevel = null; const viewBox = new T.Frustum(), viewMat = new T.Matrix4(), pondBall = new T.Sphere();
  renderer.clippingPlanes = [waterline]; waterline.constant = 1e5; // always one plane, so shaders never need swapping
  U.uMirror.value = mirror.texture;
  function findLevel() { // nearest water to the car, looking a little ahead
    if (world.fill > 0.12 || world.runoff > 0.2 || world.rise > 0.1) for (let d = 0; d < 9; d += 0.8) for (let k = 0; k < (d ? 8 : 1); k++) { const a = swing + k * 0.785, x = car.x + Math.sin(swing) * 1.5 + Math.sin(a) * d, z = car.z + Math.cos(swing) * 1.5 + Math.cos(a) * d; const w = Math.max(0, world.still(x, z)) + world.water(x, z); if (w > 0.03) return world.height(x, z) + w; }
    const pond = world.pondNear(car.x, car.z); camera.updateMatrixWorld(); viewBox.setFromProjectionMatrix(viewMat.multiplyMatrices(camera.projectionMatrix, viewMat.copy(camera.matrixWorld).invert())); pondBall.center.set(pond.x, pond.level, pond.z); pondBall.radius = pond.r + 1;
    return Math.hypot(pond.x - car.x, pond.z - car.z) < pond.r + 24 && viewBox.intersectsSphere(pondBall) ? world.level : null; // no reflections of a pond you can't see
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
    pMat.uniforms.k.value = innerHeight * ratio * part / (2 * Math.tan(camera.fov * Math.PI / 360)); renderer.setRenderTarget(target); renderer.render(scene, camera); renderer.setRenderTarget(null); renderer.render(lensScene, lensCam); }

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

  $('keys').textContent = touch ? 'Slide your left thumb to steer. Pedals are on the right: hold both to drift.' : 'Arrow keys or WASD to drive, space to skid, G for the garage, R for weather.';
  const begin = () => { if (mode !== 'title') return; mode = 'drive'; $('start').hidden = true; $('play-hud').hidden = false; S.start(); setWeather('sun'); weather.left = 25; swing = car.yaw; $('toast').innerHTML = ''; toast(`Welcome to ${nameOf(save.seed)}`, 'good'); };
  $('play').onclick = begin;
  setTimeout(async () => { // let the title paint before the heavy work
    drawIcons(); $('sky').innerHTML = ICON.sun; await grow(save.seed); store();
    // build every shader now, so nothing stalls the first time it rains
    land.water.visible = rainMesh.visible = true; renderer.setRenderTarget(target); renderer.compile(scene, camera); renderer.setRenderTarget(null);
    $('play').disabled = false; $('play').textContent = save.found.length || save.coins ? 'Carry on' : 'Drive';
    requestAnimationFrame(t => { last = t - 16; frame(t); });
  }, 60);

  globalThis.__haul = { get s() { return { world, gardens, car, model, items, carried, weather, save, mode, home }; }, tick, draw, grow, setWeather, begin, openSheet, rebuildCar, snapCamera, addItem, hud, renderer, labour, tow, tank, work, setPart, get pose() { return pose; }, get quality() { return { part, thrift }; } };
}
