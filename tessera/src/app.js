/* ───────────── App: UI, camera, main loop ───────────── */
(function () {
  const $ = s => document.querySelector(s);
  const canvas = $('#gl'); const coarse = window.matchMedia && matchMedia('(pointer:coarse)').matches;
  const gl = canvas.getContext('webgl2', { antialias: !coarse, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!window.__TESSERA_TEST });
  const fatal = msg => { $('#boot-msg').textContent = msg; $('#boot-bar').style.display = 'none'; $('#skip').style.display = 'none'; $('#boot').classList.add('err'); };
  if (!gl) return fatal('WebGL2 is required.');
  if (!gl.getExtension('EXT_color_buffer_float')) return fatal('This device cannot render to float textures (EXT_color_buffer_float), which the weather solver needs.');
  gl.getExtension('EXT_float_blend'); gl.getExtension('OES_texture_float_linear');

  const S = {
    L: +(new URLSearchParams(location.search).get('L') || 6), seed: 20240617, yearDays: 120, speed: 1.5, paused: false,
    cam: { lat: 0.42, lon: 2.4, dist: 3.9, vlat: 0, vlon: 0, auto: true }, world: null, sim: null, rend: null, ready: false,
    probe: null, maxSteps: 3, acc: 0, fps: 60, simRate: 0, daysAtMark: 0, tMark: 0, partDensity: 1,
  };
  const rend = S.rend = new Renderer(gl, canvas);
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], MD = [31,28,31,30,31,30,31,31,30,31,30,31];
  const fmtN = n => n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : Math.round(n / 1000) + 'K';

  /* ── world building (worker) ── */
  let worker = null, mark = 0;
  function srcOf(id) { return document.getElementById(id).textContent; }
  function buildWorldAsync(L, seed, onProg) {
    return new Promise((res, rej) => {
      try {
        const blob = new Blob([srcOf('src-worker')], { type: 'text/javascript' });
        const w = new Worker(URL.createObjectURL(blob));
        w.onmessage = e => { if (e.data.done) { res(e.data.world); w.terminate(); } else onProg(e.data.progress, e.data.f); };
        w.onerror = ev => { w.terminate(); setTimeout(() => { try { res(buildWorld(L, seed, onProg)); } catch (e2) { rej(e2); } }, 30); };
        w.postMessage({ L, seed });
      } catch (err) {
        setTimeout(() => { try { res(buildWorld(L, seed, onProg)); } catch (e2) { rej(e2); } }, 30);
      }
    });
  }
  const bootShow = (msg, f) => { $('#boot').style.display = 'flex'; $('#boot-msg').textContent = msg; $('#boot-fill').style.width = Math.round(f * 100) + '%'; };

  async function load() {
    S.ready = false; cancelAnimationFrame(S.raf);
    if (S.sim) { S.sim.dispose(); freeRes(gl, mark); S.sim = null; if (S.rend.wallBuf) { gl.deleteBuffer(S.rend.wallBuf); } }
    $('#probe').hidden = true; $('#marker').style.display = 'none'; S.probe = null;
    $('#skip').style.display = 'none';
    bootShow('Raising continents…', 0.02);
    const labels = { mesh: 'Tiling the sphere…', terrain: 'Raising continents…', index: 'Indexing cells…', done: 'Uploading…' };
    let world;
    try { world = await buildWorldAsync(S.L, S.seed, (st, f) => bootShow(labels[st] || st, f * 0.45)); }
    catch (e) { return fatal('World generation failed: ' + e.message); }
    S.world = world;
    await new Promise(r => setTimeout(r, 20));
    mark = GLRES.length;
    try {
      S.sim = new Sim(gl, world.mesh, world.terr, { yearDays: S.yearDays, startPhase: 0.75, seed: S.seed % 1000 + 1 });
      rend.attach(S.sim, world.idx, world.IW, world.IH, world.terr.walls);
      rend.partCount = Math.round(256 * 128 * S.partDensity); rend.initParticles(rend.partCount);
    } catch (e) { console.error(e); return fatal('GPU setup failed: ' + e.message); }
    $('#sub').textContent = world.mesh.N.toLocaleString() + ' cells · ~' + Math.round(S.sim.dm * 1.15 / 1000) + ' km';
    await warmup(S.L >= 7 ? 4 : 6);
  }

  async function warmup(targetDays) {
    const sim = S.sim; let chunk = 6; const t0 = performance.now(); let skip = false;
    $('#skip').style.display = 'block'; $('#skip').onclick = () => { skip = true; };
    if (window.__TESSERA_TEST) skip = true;
    while (!skip && sim.days < targetDays) {
      const a = performance.now();
      for (let i = 0; i < chunk; i++) sim.step();
      sim.readCell(sim.A[sim.cur], 0);                  // sync with the GPU
      const dt = performance.now() - a;
      chunk = Math.max(2, Math.min(400, Math.round(chunk * (45 / Math.max(dt, 4)))));
      bootShow('Spinning up the atmosphere… day ' + sim.days.toFixed(1) + ' / ' + targetDays, 0.45 + 0.55 * sim.days / targetDays);
      await new Promise(r => setTimeout(r, 0));
    }
    $('#boot').style.display = 'none';
    S.ready = true; S.fcount = 3; S.last = performance.now(); S.tMark = S.last; S.daysAtMark = sim.days;
    S.raf = requestAnimationFrame(frame);
    if (!S.hinted) { S.hinted = true; setTimeout(() => toast('Drag to spin · pinch to zoom · tap any cell to inspect · ✦ opens a guided tour · ✎ lets you paint weather', 8000), 600); }
  }

  /* ── camera / input ── */
  const cam = S.cam; if (window.innerWidth < window.innerHeight) cam.dist = 3.3;
  let pointers = new Map(), pinch0 = 0, downPos = null, downT = 0, brushing = false;
  S.tool = 'look';
  const clampCam = () => { cam.lat = Math.max(-1.5, Math.min(1.5, cam.lat)); cam.dist = Math.max(1.12, Math.min(8, cam.dist)); };
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    cam.auto = false; cam.goto = null; cam.vlat = cam.vlon = 0;
    if (pointers.size === 1) { downPos = { x: e.clientX, y: e.clientY }; downT = performance.now(); if (S.tool !== 'look') { brushing = true; paint(e.clientX, e.clientY); } }
    if (pointers.size === 2) { brushing = false; hideRing(); const [a, b] = [...pointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); downPos = null; }
  });
  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (brushing && pointers.size === 1) { paint(e.clientX, e.clientY); return; }
    if (S.tool !== 'look' && pointers.size === 1) showRing(e.clientX, e.clientY);
    if (pointers.size === 1) {
      const k = (cam.dist - 1) * 0.0016 * Math.min(1.4, 900 / Math.max(canvas.clientHeight, 300)) + 0.00012;
      cam.lon -= dx * k; cam.lat += dy * k; cam.vlon = -dx * k; cam.vlat = dy * k; clampCam();
      if (downPos && Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 8) downPos = null;
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch0 > 0) { cam.dist = 1 + (cam.dist - 1) * (pinch0 / d); clampCam(); } pinch0 = d;
    }
  });
  const up = e => {
    const had = pointers.has(e.pointerId); pointers.delete(e.pointerId);
    if (brushing && pointers.size === 0) { brushing = false; hideRing(); downPos = null; }
    if (had && pointers.size === 0 && downPos && S.tool === 'look' && performance.now() - downT < 450) doProbe(e.clientX, e.clientY);
    if (pointers.size < 2) pinch0 = 0; downPos = null;
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => { e.preventDefault(); cam.auto = false; cam.dist = 1 + (cam.dist - 1) * Math.exp(e.deltaY * 0.0012); clampCam(); }, { passive: false });
  canvas.addEventListener('dblclick', () => { cam.dist = cam.dist > 2.4 ? 1.6 : (window.innerWidth < window.innerHeight ? 3.3 : 3.9); });

  /* ── probe ── */
  function rayDir(cx, cy) {
    const r = canvas.getBoundingClientRect(), nx = (cx - r.left) / r.width * 2 - 1, ny = 1 - (cy - r.top) / r.height * 2;
    const iv = rend.invVP, v = [nx, ny, 1, 1], o = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) o[i] = iv[i] * v[0] + iv[4 + i] * v[1] + iv[8 + i] * v[2] + iv[12 + i] * v[3];
    const w = [o[0] / o[3], o[1] / o[3], o[2] / o[3]], e = rend.eye, d = [w[0] - e[0], w[1] - e[1], w[2] - e[2]], l = Math.hypot(...d);
    return { e, d: d.map(x => x / l) };
  }
  function doProbe(cx, cy) {
    if (!S.ready) return;
    const { e, d } = rayDir(cx, cy), b = e[0]*d[0] + e[1]*d[1] + e[2]*d[2], c = e[0]**2 + e[1]**2 + e[2]**2 - 1.0, disc = b*b - c;
    if (disc < 0) { $('#probe').hidden = true; $('#marker').style.display = 'none'; S.probe = null; return; }
    const t = -b - Math.sqrt(disc), h = [e[0] + d[0]*t, e[1] + d[1]*t, e[2] + d[2]*t];
    const lat = Math.asin(h[2] / Math.hypot(...h)), lon = Math.atan2(h[1], h[0]);
    const ix = Math.min(S.world.IW - 1, Math.floor((lon / (2 * Math.PI) + .5) * S.world.IW)), iy = Math.min(S.world.IH - 1, Math.floor((lat / Math.PI + .5) * S.world.IH));
    S.probe = { cell: S.world.idx[(iy * S.world.IW + ix) * 4] | 0 }; showProbe();
  }
  function biomeName(land, T, P, veg, elev, snowc, ice) {
    if (!land) return ice > 0.5 ? 'Sea ice' : (elev < -3500 ? 'Deep ocean' : 'Ocean');
    if (snowc > 0.55) return 'Ice & snow'; const C = T - 273.15;
    if (veg < 0.1) return C > 9 ? 'Hot desert' : (C < -2 ? 'Polar desert' : 'Cold desert');
    if (C < -4) return 'Tundra'; if (C < 4) return 'Boreal forest';
    if (C < 17) return P < 520 ? 'Steppe' : (P < 900 ? 'Grassland' : 'Temperate forest');
    return P < 800 ? 'Scrubland' : (P < 1700 ? 'Savanna' : 'Rainforest');
  }
  function showProbe() {
    const sim = S.sim, i = S.probe.cell, c = sim.cur, A = sim.readCell(sim.A[c], i), B = sim.readCell(sim.B[c], i), C = sim.readCell(sim.C[c], i), Sg = sim.readCell(sim.S[c], i), R = sim.readCell(sim.R, i), E = sim.readCell(sim.E[sim.ce], i);
    const m = sim.mesh, px = m.pos[i*3], py = m.pos[i*3+1], pz = m.pos[i*3+2], elev = sim.terr.elev[i], land = elev > 0;
    const lat = Math.asin(pz) * 180 / Math.PI, lon = Math.atan2(py, px) * 180 / Math.PI;
    let ex = -py, ey = px, el = Math.hypot(ex, ey) || 1; ex /= el; ey /= el;
    const nx = -pz * px, ny = -pz * py, nz = 1 - pz * pz, nl = Math.hypot(nx, ny, nz) || 1;
    const wind = V => { const u = V[0]*ex + V[1]*ey, v = (V[0]*nx + V[1]*ny + V[2]*nz) / nl, s = Math.hypot(u, v); const from = (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360; return [s, from]; };
    const w1 = wind(B), w3 = wind(C); const comp = ['N','NE','E','SE','S','SW','W','NW'];
    const cd = a => comp[Math.round(a / 45) % 8];
    const slp = 1013.25 * Math.exp(A[2]), ps1 = 800 * Math.exp(A[2]);
    const es = 6.112 * Math.exp(17.67 * (A[0] - 273.15) / (A[0] - 29.65)), qs = 622 * es / Math.max(ps1 - 0.378 * es, 1), rh = Math.min(120, 100 * A[3] / qs);
    const snowc = land ? Math.min(1, Math.max(0, (Sg[3] - 2) / 38)) : 0, ice = land ? 0 : Math.min(1, Math.max(0, (271.4 - Sg[0]) / 1.2));
    const name = biomeName(land, E[0], E[1], E[2], elev, snowc, ice);
    const tC = k => (k - 273.15).toFixed(1) + '°C';
    $('#pb-title').textContent = name;
    $('#pb-loc').textContent = Math.abs(lat).toFixed(1) + '°' + (lat >= 0 ? 'N' : 'S') + '  ' + Math.abs(lon).toFixed(1) + '°' + (lon >= 0 ? 'E' : 'W') + '  ·  cell ' + i.toLocaleString();
    const rows = [
      ['Elevation', land ? Math.round(elev) + ' m' : Math.round(-elev) + ' m deep'],
      ['Air temperature', tC(A[0])], ['Ground', tC(Sg[0])], ['Upper air (~400 hPa)', tC(A[1])],
      ['Sea-level pressure', slp.toFixed(1) + ' hPa'], ['Humidity', rh.toFixed(0) + '% · ' + A[3].toFixed(1) + ' g/kg'],
      ['Surface wind', w1[0].toFixed(1) + ' m/s from ' + cd(w1[1])], ['Jet level wind', w3[0].toFixed(0) + ' m/s from ' + cd(w3[1])],
      ['Precipitation', R[0].toFixed(1) + ' mm/day'], ['Cloud water', Sg[1].toFixed(2) + ' g/kg'],
      land ? ['Snow', Sg[3].toFixed(0) + ' mm w.e.'] : ['Sea ice', (ice * 100).toFixed(0) + '%'],
      ['Climate mean', tC(E[0]) + ' · ' + Math.round(E[1]) + ' mm/yr'],
    ];
    $('#pb-rows').innerHTML = rows.map(r => '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>').join('');
    $('#probe').hidden = false;
  }
  $('#pb-close').onclick = () => { $('#probe').hidden = true; $('#marker').style.display = 'none'; S.probe = null; };

  /* ── UI wiring ── */
  const modeBox = $('#modes');
  MODES.forEach(m => { const b = document.createElement('button'); b.textContent = m.name; b.className = m.id === 0 ? 'on' : ''; b.onclick = () => { rend.opt.mode = m.id; [...modeBox.children].forEach((c, i) => c.classList.toggle('on', i === m.id)); drawLegend(); if (S.ready) { rend.colorPass(); } }; modeBox.appendChild(b); });
  const LAYERS = [['clouds', 'Clouds'], ['fronts', 'Fronts'], ['jet', 'Jet streams'], ['winds', 'Wind flow'], ['lines', 'Contours'], ['hl', 'Highs & lows']];
  const layBox = $('#layers');
  LAYERS.forEach(([k, name]) => { const b = document.createElement('button'); b.textContent = name; b.className = rend.opt[k] ? 'on' : ''; b.onclick = () => { rend.opt[k] = !rend.opt[k]; b.classList.toggle('on', rend.opt[k]); if (k === 'lines' && S.ready) rend.colorPass(); }; layBox.appendChild(b); });
  const DESC = ['Land cover from the simulated climate: vegetation grows, snow and sea ice come and go with the seasons.',
    'Air temperature near the ground. Isotherms every 5 °C when Contours is on.',
    'Sea-level pressure. Lows (L) spin up storms and bring rain; highs (H) bring clear skies. Winds circle them.',
    'Relative humidity of the lower air. Fronts and storms show up as wet ribbons.',
    'Near-surface wind speed.',
    'Precipitation rate. The tropical rain belt and mid-latitude storm tracks light up.',
    'Wind speed in the upper troposphere: jet streams are the bright ribbons, strongest around 30°–60° latitude.',
    'Spin of the upper air. Red = cyclonic (counter-clockwise in the north); the polar vortex is the big red cap.'];
  function drawLegend() {
    const m = MODES[rend.opt.mode], lg = $('#legend');
    if (m.id === 0) {
      const sw = [['#f2f6fa', 'Ice'], ['#85917a', 'Tundra'], ['#1a4d33', 'Taiga'], ['#35802b', 'Forest'], ['#8fa844', 'Grass'], ['#ad9e38', 'Savanna'], ['#dbb266', 'Desert'], ['#085c1f', 'Rainforest'], ['#2d8fa8', 'Ocean']];
      lg.innerHTML = '<div class="sw">' + sw.map(s => '<i style="background:' + s[0] + '"></i><u>' + s[1] + '</u>').join('') + '</div><div class="desc">' + DESC[0] + '</div>';
    } else {
      const g = m.stops.map((c, i) => c + ' ' + Math.round(i / (m.stops.length - 1) * 100) + '%').join(',');
      lg.innerHTML = '<div class="bar" style="background:linear-gradient(90deg,' + g + ')"></div><div class="lab"><span>' + m.lo + '</span><span>' + m.name + ' · ' + m.unit + '</span><span>' + m.hi + '</span></div><div class="desc">' + DESC[m.id] + '</div>';
    }
  }
  drawLegend();
  $('#gear').onclick = () => { $('#panel').classList.toggle('open'); };
  const seg = (id, cb) => { const el = $(id); el.querySelectorAll('button').forEach(b => b.onclick = () => { el.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); cb(b.dataset.v); }); };
  seg('#seg-q', v => { S.L = +v; load(); });
  seg('#seg-y', v => { S.yearDays = +v; if (S.sim) { S.sim.opt.yearDays = S.yearDays; } });
  seg('#seg-p', v => { S.partDensity = +v; if (S.ready) { rend.initParticles(Math.round(256 * 128 * S.partDensity)); } });
  const setSpeed = v => { S.speed = v; S.paused = v === 0; $('#speedbar').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.s === v)); };
  S.setSpeed = setSpeed; $('#speedbar').querySelectorAll('button').forEach(b => b.onclick = () => setSpeed(+b.dataset.s)); setSpeed(2);
  $('#exag').oninput = e => { rend.opt.exag = +e.target.value; $('#exag-v').textContent = '×' + e.target.value; };
  $('#newworld').onclick = () => { S.seed = (Math.random() * 1e9) | 0; $('#panel').classList.remove('open'); load(); };
  $('#restart').onclick = () => { if (S.sim) { S.sim.reset(0.75); $('#panel').classList.remove('open'); } };
  $('#seg-y button[data-v="120"]').classList.add('on'); $('#seg-q button[data-v="' + S.L + '"]')?.classList.add('on'); $('#seg-p button[data-v="1"]').classList.add('on');
  $('#exag').dispatchEvent(new Event('input'));
  $('#fs').onclick = () => { const d = document.documentElement; if (document.fullscreenElement) document.exitFullscreen(); else { try { const r = (d.requestFullscreen || d.webkitRequestFullscreen || (() => {})).call(d); if (r && r.catch) r.catch(() => {}); } catch (e) {} } };
  const go = (lat, dist) => { cam.auto = false; cam.goto = { lat, lon: undefined, dist }; };
  $('#np').onclick = () => go(1.38, 2.7); $('#sp').onclick = () => go(-1.38, 2.7);
  $('#lock').onclick = () => { cam.auto = !cam.auto; $('#lock').classList.toggle('on', cam.auto); };

  /* ── toast, tour, brush, highs & lows ── */
  let toastT = 0;
  function toast(msg, ms) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 5000); }
  S.toast = toast;
  function syncChips() {
    [...modeBox.children].forEach((c, i) => c.classList.toggle('on', i === rend.opt.mode));
    [...layBox.children].forEach((c, i) => c.classList.toggle('on', !!rend.opt[LAYERS[i][0]]));
    drawLegend(); if (S.ready) rend.colorPass();
  }
  const goTo = (lat, lon, dist) => { cam.auto = false; cam.goto = { lat, lon, dist }; };
  const SCENES = [
    { t: 'Polar vortex & jet stream', d: 'Fly over the winter pole: the upper-air jet (cyan/gold ribbons) circles the cold, spinning vortex.', mode: 7, on: ['jet', 'winds'], cam: [1.3, null, 2.7] },
    { t: 'Storms, fronts, highs & lows', d: 'Mid-latitude lows with cold (blue) and warm (red) fronts. Tap Contours for isobars.', mode: 2, on: ['clouds', 'fronts', 'winds', 'hl'], cam: [0.85, -2.2, 2.4] },
    { t: 'The tropical rain belt', d: 'Rain follows the sun: watch the ITCZ drift north and south with the seasons.', mode: 5, on: ['clouds', 'winds'], cam: [0.05, 0.4, 2.9], speed: 8 },
    { t: 'Biomes through the seasons', d: 'Speed time up and watch snow, sea ice and vegetation breathe with the year.', mode: 0, on: ['clouds'], cam: [0.45, 0.2, 3.3], speed: 8 },
    { t: 'Make your own storm', d: 'The brush paints a low-pressure centre into the ocean. Let go and watch the winds spin it up.', mode: 2, on: ['winds', 'clouds', 'hl'], cam: [0.4, -1.0, 2.6], tool: 'storm' },
  ];
  $('#tour-list').innerHTML = SCENES.map((c, i) => '<button class="tcard" data-i="' + i + '"><b>' + (i + 1) + '. ' + c.t + '</b><span>' + c.d + '</span></button>').join('');
  $('#tour-list').onclick = e => {
    const b = e.target.closest('.tcard'); if (!b || !S.ready) return; const sc = SCENES[+b.dataset.i];
    rend.opt.mode = sc.mode; for (const l of LAYERS) rend.opt[l[0]] = sc.on.includes(l[0]);
    syncChips(); setTool(sc.tool || 'look'); if (sc.speed) setSpeed(sc.speed); else if (S.paused) setSpeed(2);
    const c = sc.cam; goTo(c[0], c[1] === null ? cam.lon : c[1], c[2]); $('#tour').classList.remove('open'); toast(sc.d, 7000);
  };
  $('#tourbtn').onclick = () => { $('#tour').classList.toggle('open'); $('#panel').classList.remove('open'); };
  $('#gear').addEventListener('click', () => $('#tour').classList.remove('open'));

  const TOOLS = [['look', 'Look'], ['heat', '🔥 Warm'], ['cold', '❄ Cool'], ['wet', '💧 Moisten'], ['storm', '🌀 Low'], ['high', '☀ High']];
  const TOOLVAL = { heat: [0.35, 0, 0], cold: [-0.35, 0, 0], wet: [0, 0.6, 0], storm: [0, 0, -0.0022], high: [0, 0, 0.0022] };
  const toolBox = $('#tools');
  TOOLS.forEach(([k, name]) => { const b = document.createElement('button'); b.textContent = name; b.dataset.k = k; b.onclick = () => setTool(k); toolBox.appendChild(b); });
  function setTool(k) {
    S.tool = k; [...toolBox.children].forEach(c => c.classList.toggle('on', c.dataset.k === k));
    $('#brush').classList.toggle('on', k !== 'look'); toolBox.hidden = k === 'look' && !S.toolsOpen;
    canvas.style.cursor = k === 'look' ? 'grab' : 'crosshair'; if (k === 'look') hideRing();
    if (k !== 'look') { cam.auto = false; toast('Drag on the globe to paint. Pinch to zoom, “Look” to rotate again.', 4500); }
  }
  $('#brush').onclick = () => { if (S.tool !== 'look') { S.toolsOpen = false; setTool('look'); } else { S.toolsOpen = true; setTool('heat'); } };
  const ring = document.createElement('div'); ring.id = 'brushring'; $('#hud').appendChild(ring);
  const brushRad = () => 0.055 + 0.03 * (cam.dist - 1);
  function showRing(cx, cy) {
    const r = canvas.getBoundingClientRect(), pxR = brushRad() * r.height / (2 * Math.tan(rend.fov / 2) * Math.max(cam.dist - 1, 0.15));
    ring.style.display = 'block'; ring.style.left = (cx - r.left) + 'px'; ring.style.top = (cy - r.top) + 'px'; ring.style.width = ring.style.height = (2 * pxR) + 'px';
  }
  function hideRing() { ring.style.display = 'none'; }
  setTool('look');
  function paint(cx, cy) {
    if (!S.ready) return; showRing(cx, cy);
    const { e, d } = rayDir(cx, cy), b = e[0]*d[0] + e[1]*d[1] + e[2]*d[2], c = e[0]**2 + e[1]**2 + e[2]**2 - 1.0, disc = b*b - c; if (disc < 0) return;
    const t = -b - Math.sqrt(disc), h = [e[0] + d[0]*t, e[1] + d[1]*t, e[2] + d[2]*t], l = Math.hypot(...h), v = TOOLVAL[S.tool]; if (!v) return;
    S.sim.pk = [h[0] / l, h[1] / l, h[2] / l, brushRad() * 0.7, v[0], v[1], v[2], 0];
    if (S.paused) { S.sim.step(); S.sim.diag(); rend.colorPass(); }
  }

  const hlEls = []; for (let i = 0; i < 14; i++) { const d = document.createElement('div'); d.className = 'hl'; d.style.display = 'none'; $('#hud').appendChild(d); hlEls.push(d); }
  let hlList = [], hlT = 0;
  function computeHL() {
    const sim = S.sim, A = sim.readTex(sim.A[sim.cur]), { idx, IW, IH } = S.world, GW = 120, GH = 60, val = new Float32Array(GW * GH);
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const cell = idx[((Math.floor((j + .5) / GH * IH)) * IW + Math.floor((i + .5) / GW * IW)) * 4] | 0; val[j * GW + i] = 1013.25 * Math.exp(A[cell * 4 + 2]);
    }
    const out = [];
    for (let j = 4; j < GH - 4; j++) {
      const lat = ((j + .5) / GH - .5) * Math.PI; if (Math.abs(lat) > 1.35) continue;
      const rx = Math.min(GW / 2 - 1, Math.round(5 / Math.max(Math.cos(lat), 0.25)));
      for (let i = 0; i < GW; i++) {
        const v = val[j * GW + i]; let mx = true, mn = true;
        for (let dj = -5; dj <= 5 && (mx || mn); dj++) { const jj = j + dj; if (jj < 0 || jj >= GH) continue;
          for (let di = -rx; di <= rx; di++) { const w = val[jj * GW + (i + di + GW) % GW]; if (w > v) mx = false; if (w < v) mn = false; if (!mx && !mn) break; } }
        const lon = ((i + .5) / GW - .5) * 2 * Math.PI;
        if (mx && v > 1019) out.push({ k: 'H', v, lat, lon, s: v - 1013 });
        else if (mn && v < 1005) out.push({ k: 'L', v, lat, lon, s: 1013 - v });
      }
    }
    out.sort((a, b) => b.s - a.s); const keep = [];
    for (const o of out) { const p = [Math.cos(o.lat) * Math.cos(o.lon), Math.cos(o.lat) * Math.sin(o.lon), Math.sin(o.lat)]; o.p = p;
      if (keep.every(q => q.p[0]*p[0] + q.p[1]*p[1] + q.p[2]*p[2] < 0.9)) keep.push(o); if (keep.length >= 14) break; }
    hlList = keep;
  }
  function placeHL() {
    const V = rend.VP, e = rend.eye;
    hlEls.forEach((el, i) => {
      const o = rend.opt.hl && S.ready ? hlList[i] : null; if (!o) { el.style.display = 'none'; return; }
      const p = o.p, r = 1.02, x = p[0]*r, y = p[1]*r, z = p[2]*r, cw = V[3]*x + V[7]*y + V[11]*z + V[15];
      const facing = (p[0]*e[0] + p[1]*e[1] + p[2]*e[2]) > 1.0 + 0.04 && cw > 0; if (!facing) { el.style.display = 'none'; return; }
      const nx = (V[0]*x + V[4]*y + V[8]*z + V[12]) / cw, ny = (V[1]*x + V[5]*y + V[9]*z + V[13]) / cw;
      el.className = 'hl ' + o.k; el.innerHTML = o.k + '<small>' + Math.round(o.v) + '</small>'; el.style.display = 'block';
      el.style.left = ((nx * .5 + .5) * 100) + '%'; el.style.top = ((1 - (ny * .5 + .5)) * 100) + '%';
    });
  }

  function clockText() {
    const sim = S.sim, yd = S.yearDays, ph = ((sim.days / yd + sim.opt.startPhase) % 1 + 1) % 1;
    let doy = Math.floor(((ph - 0.75) * 365 + 355 + 365) % 365), mi = 0; while (mi < 11 && doy >= MD[mi]) { doy -= MD[mi]; mi++; }
    const decl = Math.sin(ph * 2 * Math.PI) * 23.44, yr = Math.floor((sim.days / yd) + 1e-9) + 1;
    const nseason = decl > 12 ? 'summer' : decl < -12 ? 'winter' : ((ph > 0.75 || ph < 0.25) ? 'spring' : 'autumn');
    return { date: MONTHS[mi] + ' ' + (doy + 1), sub: 'Year ' + yr + ' · day ' + sim.days.toFixed(1) + ' · N. ' + (decl > 12 ? 'summer' : decl < -12 ? 'winter' : (ph < 0.5 ? 'spring' : 'autumn')) };
  }

  /* ── main loop ── */
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : (S.L >= 8 ? 1.25 : 2)), w = Math.floor(canvas.clientWidth * dpr), h = Math.floor(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    rend.dpr = dpr;
  }
  let fpsAvg = 16, uiT = 0;
  function frame(now) {
    S.raf = requestAnimationFrame(frame);
    const dtR = Math.min(0.1, (now - S.last) / 1000); S.last = now;
    fpsAvg += ((now - (S._p || now)) - fpsAvg) * 0.08; S._p = now;
    resize();
    const sim = S.sim; let stepped = 0;
    if (!S.paused) {
      S.acc += S.speed * 86400 * dtR / sim.dt;
      const n = Math.min(Math.floor(S.acc), S.maxSteps); S.acc = Math.min(S.acc - n, 1.0);
      for (let i = 0; i < n; i++) sim.step();
      if (fpsAvg > 26 && S.maxSteps > 1) S.maxSteps = Math.max(1, Math.floor(S.maxSteps * 0.8));
      else if (fpsAvg < 19 && n >= S.maxSteps) S.maxSteps++;
      stepped = n;
    }
    if (cam.goto) { const g = cam.goto; let dl = g.lon === undefined ? 0 : ((g.lon - cam.lon + Math.PI * 3) % (2 * Math.PI)) - Math.PI; cam.lat += (g.lat - cam.lat) * 0.07; cam.lon += dl * 0.07; cam.dist += (g.dist - cam.dist) * 0.07; if (Math.abs(g.lat - cam.lat) < 0.004 && Math.abs(dl) < 0.01 && Math.abs(g.dist - cam.dist) < 0.01) cam.goto = null; }
    // camera inertia
    if (cam.auto) cam.lon += dtR * 0.05; else if (!pointers.size) { cam.lon += cam.vlon; cam.lat += cam.vlat; cam.vlon *= 0.93; cam.vlat *= 0.93; clampCam(); }
    if (stepped > 0 || (S.fcount = (S.fcount || 0) + 1) % 4 === 0) { sim.diag(); rend.colorPass(); }
    rend.updateParticles(2600 * Math.max(0.35, Math.min(1.3, cam.dist / 3.9)));
    rend.setCamera(cam, canvas.width, canvas.height); rend.draw();
    if (rend.opt.hl && now - hlT > 1800 && !pointers.size) { hlT = now; try { computeHL(); } catch (er) { hlList = []; } }
    placeHL();
    // marker
    if (S.probe) {
      const i = S.probe.cell, p = [S.sim.mesh.pos[i*3], S.sim.mesh.pos[i*3+1], S.sim.mesh.pos[i*3+2]], e = rend.eye;
      const facing = (p[0]*e[0] + p[1]*e[1] + p[2]*e[2]) > 1.0, V = rend.VP, r = 1.003;
      const x = p[0]*r, y = p[1]*r, z = p[2]*r, cw = V[3]*x + V[7]*y + V[11]*z + V[15];
      const nx = (V[0]*x + V[4]*y + V[8]*z + V[12]) / cw, ny = (V[1]*x + V[5]*y + V[9]*z + V[13]) / cw;
      const m = $('#marker'); m.style.display = facing ? 'block' : 'none'; m.style.left = ((nx * .5 + .5) * 100) + '%'; m.style.top = ((1 - (ny * .5 + .5)) * 100) + '%';
    }
    if (now - uiT > 250) {
      uiT = now; const ct = clockText(); $('#date').textContent = ct.date; $('#datesub').textContent = ct.sub;
      if (now - S.tMark > 1000) { S.simRate = (sim.days - S.daysAtMark) / ((now - S.tMark) / 1000); S.daysAtMark = sim.days; S.tMark = now; }
      $('#stat').textContent = Math.round(1000 / fpsAvg) + ' fps · ' + (S.paused ? 'paused' : S.simRate.toFixed(1) + ' sim-days/s') + ' · ' + sim.steps.toLocaleString() + ' steps';
    }
  }
  window.addEventListener('resize', resize);
  window.__tessera = S;
  S.load = load;
  load();
})();
