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
    L: +(new URLSearchParams(location.search).get('L') || (coarse ? 5 : 6)), seed: 20240617, yearDays: 120, speed: 1.5, paused: false,
    cam: { lat: 0.42, lon: 2.4, dist: 3.9, vlat: 0, vlon: 0, auto: true }, world: null, sim: null, rend: null, ready: false,
    probe: null, maxSteps: 3, acc: 0, fps: 60, simRate: 0, daysAtMark: 0, tMark: 0, partDensity: coarse ? 0.4 : 1, rscale: 1,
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
    S.ready = true; S.fcount = 3; resetEvents(); S.scanT = 0; S.last = performance.now(); S.tMark = S.last; S.daysAtMark = sim.days;
    S.raf = requestAnimationFrame(frame);
    if (!S.hinted) { S.hinted = true; setTimeout(() => toast('Drag to spin · pinch to zoom · tap any spot for its weather. Storms and records appear in the news bar below.', 8000), 600); }
  }

  /* ── camera / input ── */
  const cam = S.cam; if (window.innerWidth < window.innerHeight) cam.dist = 3.3;
  let pointers = new Map(), pinch0 = 0, downPos = null, downT = 0, brushing = false;
  S.tool = 'look';
  const clampCam = () => { cam.lat = Math.max(-1.5, Math.min(1.5, cam.lat)); cam.dist = Math.max(1.12, Math.min(8, cam.dist)); };
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    cam.auto = false; cam.goto = null; cam.vlat = cam.vlon = 0; closeSheets(); $('#lock').classList.remove('on');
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
      const k = (cam.dist - 1) * 0.0008 * Math.min(1.4, 900 / Math.max(canvas.clientHeight, 300)); cam.lon -= dx * k; cam.lat += dy * k; clampCam();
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

  /* ── views (each picks its own layers) ── */
  const VIEWS = [
    { m: 0, name: 'Earth',        on: ['clouds', 'winds', 'storms'] },
    { m: 1, name: 'Temperature',  on: ['fronts', 'winds', 'storms'] },
    { m: 2, name: 'Pressure',     on: ['fronts', 'winds', 'hl', 'storms'] },
    { m: 5, name: 'Rain',         on: ['fronts', 'winds', 'storms'] },
    { m: 6, name: 'Jet stream',   on: ['jet', 'winds', 'storms'] },
    { m: 7, name: 'Polar vortex', on: ['jet', 'storms'], pole: true },
  ];
  const LAYERS = [['clouds', 'Clouds'], ['fronts', 'Fronts'], ['jet', 'Jet streams'], ['winds', 'Wind flow'], ['lines', 'Contours'], ['hl', 'Highs & lows'], ['storms', 'Storm names']];
  const DESC = { 0: 'The living planet: vegetation, snow and sea ice follow the simulated climate.',
    1: 'Air temperature near the ground. Fronts mark where warm and cold air collide.',
    2: 'Sea-level pressure. Storms (L) bring wind and rain; highs (H) bring calm, clear skies.',
    5: 'Rain and snowfall. The tropical rain belt follows the sun; storms trail rain along their fronts.',
    6: 'Wind speed ~8 km up. The bright ribbons are the jet streams that steer the storms.',
    7: 'Spin of the upper air. The red cap over the winter pole is the polar vortex.' };
  const modeBox = $('#modes'), layBox = $('#layers');
  rend.opt.storms = true;
  VIEWS.forEach((v, i) => { const b = document.createElement('button'); b.textContent = v.name; b.onclick = () => setView(i, true); modeBox.appendChild(b); });
  LAYERS.forEach(([k, name]) => { const b = document.createElement('button'); b.textContent = name; b.onclick = () => { rend.opt[k] = !rend.opt[k]; syncChips(); }; layBox.appendChild(b); });
  function syncChips() {
    [...modeBox.children].forEach((c, i) => c.classList.toggle('on', VIEWS[i].m === rend.opt.mode));
    [...layBox.children].forEach((c, i) => c.classList.toggle('on', !!rend.opt[LAYERS[i][0]]));
    drawLegend(); if (S.ready) rend.colorPass();
  }
  function winterPole() { const ph = ((S.sim.days / S.yearDays + S.sim.opt.startPhase) % 1 + 1) % 1; return Math.sin(ph * 2 * Math.PI) < 0 ? 1.3 : -1.3; }
  function setView(i, fly) {
    const v = VIEWS[i]; rend.opt.mode = v.m; for (const [k] of LAYERS) rend.opt[k] = v.on.includes(k);
    syncChips();
    if (fly && v.pole && S.sim) goTo(winterPole(), cam.lon, 2.7);
  }
  function drawLegend() {
    const m = MODES[rend.opt.mode], lg = $('#legend');
    if (m.id === 0) {
      const sw = [['#f2f6fa', 'Ice'], ['#85917a', 'Tundra'], ['#1a4d33', 'Taiga'], ['#35802b', 'Forest'], ['#8fa844', 'Grass'], ['#ad9e38', 'Savanna'], ['#dbb266', 'Desert'], ['#085c1f', 'Jungle'], ['#2d8fa8', 'Ocean']];
      lg.innerHTML = '<div class="sw">' + sw.map(s => '<i style="background:' + s[0] + '"></i><u>' + s[1] + '</u>').join('') + '</div>';
    } else {
      const g = m.stops.map((c, i) => c + ' ' + Math.round(i / (m.stops.length - 1) * 100) + '%').join(',');
      lg.innerHTML = '<div class="lab"><span>' + m.lo + '</span><div class="bar" style="background:linear-gradient(90deg,' + g + ')"></div><span>' + m.hi + ' ' + m.unit + '</span></div>';
    }
    lg.innerHTML += '<div class="desc">' + (DESC[m.id] || '') + '</div>';
  }

  /* ── settings ── */
  const closeSheets = except => { ['#panel', '#tour', '#news'].forEach(id => { if (id !== except) $(id).classList.remove('open'); }); };
  const toggleSheet = id => { closeSheets(id); $(id).classList.toggle('open'); };
  $('#gear').onclick = () => toggleSheet('#panel');
  const seg = (id, cb) => { const el = $(id); el.querySelectorAll('button').forEach(b => b.onclick = () => { el.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); cb(b.dataset.v); }); };
  seg('#seg-q', v => { S.L = +v; closeSheets(); load(); });
  seg('#seg-y', v => { S.yearDays = +v; if (S.sim) { S.sim.opt.yearDays = S.yearDays; } });
  seg('#seg-p', v => { S.partDensity = +v; if (S.ready) { rend.initParticles(Math.round(256 * 128 * S.partDensity)); } });
  const setSpeed = v => { S.speed = v; S.paused = v === 0; $('#speedbar').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.s === v)); };
  S.setSpeed = setSpeed; $('#speedbar').querySelectorAll('button').forEach(b => b.onclick = () => setSpeed(+b.dataset.s)); setSpeed(2);
  $('#exag').oninput = e => { rend.opt.exag = +e.target.value; $('#exag-v').textContent = '×' + e.target.value; };
  $('#newworld').onclick = () => { S.seed = (Math.random() * 1e9) | 0; closeSheets(); load(); };
  $('#restart').onclick = () => { if (S.sim) { S.sim.reset(0.75); resetEvents(); closeSheets(); } };
  $('#seg-y button[data-v="120"]').classList.add('on'); $('#seg-q button[data-v="' + S.L + '"]')?.classList.add('on'); $('#seg-p button[data-v="' + S.partDensity + '"]')?.classList.add('on');
  $('#exag').dispatchEvent(new Event('input'));
  $('#fs').onclick = () => { const d = document.documentElement; if (document.fullscreenElement) document.exitFullscreen(); else { try { const r = (d.requestFullscreen || d.webkitRequestFullscreen || (() => {})).call(d); if (r && r.catch) r.catch(() => {}); } catch (e) {} } };
  const goTo = (lat, lon, dist) => { cam.auto = false; cam.goto = { lat, lon, dist }; $('#lock').classList.remove('on'); };
  $('#np').onclick = () => { goTo(1.38, cam.lon, 2.7); closeSheets(); }; $('#sp').onclick = () => { goTo(-1.38, cam.lon, 2.7); closeSheets(); };
  $('#lock').onclick = () => { cam.auto = !cam.auto; $('#lock').classList.toggle('on', cam.auto); };

  /* ── hints ── */
  let toastT = 0;
  function toast(msg, ms) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 5000); }
  S.toast = toast;

  /* ── explore (guided scenes) ── */
  const SCENES = [
    { t: 'Follow the strongest storm', d: 'Fly to the deepest low on the planet right now.', run: () => { const s = deepestStorm(); if (!s) { toast('No storm deep enough yet — speed up time and try again.', 4000); return; } setView(2); goTo(s.lat, s.lon, 2.2); toast((s.name ? s.kind + ' ' + s.name : 'This low') + ': ' + Math.round(s.p) + ' hPa. Watch the winds spiral in and the fronts trail behind it.', 7000); } },
    { t: 'Polar vortex & jet stream', d: 'The cold, spinning cap over the winter pole and the jet circling it.', run: () => { setView(5); goTo(winterPole(), cam.lon, 2.7); toast(DESC[7], 7000); } },
    { t: 'Fronts and the storm track', d: 'Where warm and cold air collide: cold fronts blue, warm fronts red.', run: () => { setView(1); goTo(winterPole() * 0.62, cam.lon, 2.6); toast('Blue lines are cold fronts pushing into warm air; red are warm fronts. Storms ride along them.', 7000); } },
    { t: 'The tropical rain belt', d: 'Watch the rain band drift north and south with the seasons.', run: () => { setView(3); goTo(0.05, cam.lon, 3.0); setSpeed(8); toast('Rain follows the sun: the belt moves toward the summer hemisphere.', 7000); } },
    { t: 'A year in fast-forward', d: 'Snow, sea ice and vegetation breathing with the seasons.', run: () => { setView(0); goTo(0.5, cam.lon, 3.4); setSpeed(8); cam.auto = true; $('#lock').classList.add('on'); toast('Watch the snow line and sea ice advance and retreat as the year turns.', 7000); } },
    { t: 'Make your own storm', d: 'Paint a low-pressure centre over the ocean and watch it spin up.', run: () => { setView(2); setTool('storm'); toast('Drag over the ocean to paint a low. Let go and watch the winds wrap around it.', 7000); } },
  ];
  $('#tour-list').innerHTML = SCENES.map((c, i) => '<button class="tcard" data-i="' + i + '"><b>' + c.t + '</b><span>' + c.d + '</span></button>').join('');
  $('#tour-list').onclick = e => { const b = e.target.closest('.tcard'); if (!b || !S.ready) return; closeSheets(); if (S.paused) setSpeed(2); setTool('look'); SCENES[+b.dataset.i].run(); };
  $('#tourbtn').onclick = () => toggleSheet('#tour');

  /* ── weather brush ── */
  const TOOLS = [['look', '✕ Done'], ['storm', '🌀 Storm'], ['high', '☀ High'], ['heat', '🔥 Heat'], ['cold', '❄ Cold'], ['wet', '💧 Moisture']];
  const TOOLVAL = { heat: [0.35, 0, 0], cold: [-0.35, 0, 0], wet: [0, 0.6, 0], storm: [0, 0, -0.0022], high: [0, 0, 0.0022] };
  const toolBox = $('#tools');
  TOOLS.forEach(([k, name]) => { const b = document.createElement('button'); b.textContent = name; b.dataset.k = k; b.onclick = () => setTool(k); toolBox.appendChild(b); });
  function setTool(k) {
    S.tool = k; [...toolBox.children].forEach(c => c.classList.toggle('on', c.dataset.k === k));
    $('#brush').classList.toggle('on', k !== 'look'); toolBox.hidden = k === 'look'; $('#modes').hidden = k !== 'look';
    canvas.style.cursor = k === 'look' ? 'grab' : 'crosshair'; if (k === 'look') hideRing();
    if (k !== 'look') { cam.auto = false; $('#lock').classList.remove('on'); }
  }
  $('#brush').onclick = () => { closeSheets(); if (S.tool !== 'look') setTool('look'); else { setTool('storm'); toast('Drag on the globe to paint weather · two fingers to move the camera', 4500); } };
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

  /* ── events: storm tracking, records, seasons ── */
  const NAMES = 'Ava Bram Cleo Dax Esme Finn Gaia Hugo Iris Jonah Kira Leo Mira Nico Opal Pax Quinn Rhea Soren Tess Uma Vito Wren Xavi Yara Zane'.split(' ');
  const D2R = Math.PI / 180, unit = (lat, lon) => [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  let EV, hlList = [];
  function resetEvents() { EV = { storms: [], nid: 0, rec: { hot: 41, cold: -44, jet: 82, rain: 45 }, cool: {}, news: [], season: null, scanDay: -1, highs: [] }; hlList = []; renderNews(); $('#ticker').classList.remove('show'); }
  const where = (lat, lon, land) => Math.abs(lat / D2R).toFixed(0) + '°' + (lat >= 0 ? 'N' : 'S') + ' ' + Math.abs(lon / D2R).toFixed(0) + '°' + (lon >= 0 ? 'E' : 'W') + (land === undefined ? '' : land ? ', inland' : ', at sea');
  function post(icon, text, lat, lon, big) {
    const ev = { icon, text, lat, lon, day: S.sim.days }; EV.news.unshift(ev); if (EV.news.length > 30) EV.news.pop();
    const t = $('#ticker'); $('#tk-icon').textContent = icon; $('#tk-text').textContent = text; $('#tk-day').textContent = 'day ' + ev.day.toFixed(0);
    t.dataset.i = 0; t.classList.add('show'); t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash');
    $('#newsbtn').textContent = EV.news.length; renderNews();
  }
  function renderNews() {
    const L = $('#news-list'); if (!L || !EV) return;
    L.innerHTML = EV.news.length ? EV.news.map((e, i) => '<button class="tcard" data-i="' + i + '"><b>' + e.icon + ' ' + e.text + '</b><span>Day ' + e.day.toFixed(1) + (e.lat !== undefined ? ' · ' + where(e.lat, e.lon) + ' · tap to fly there' : '') + '</span></button>').join('') : '<p class="empty">Nothing yet — storms, records and seasons will show up here.</p>';
  }
  function flyToEvent(e) { if (!e || e.lat === undefined) return; goTo(e.lat, e.lon, 2.3); S.focus = { p: unit(e.lat, e.lon), t: performance.now() }; }
  $('#tk-text').onclick = $('#tk-icon').onclick = () => flyToEvent(EV.news[0]);
  $('#newsbtn').onclick = () => toggleSheet('#news');
  $('#news-list').onclick = e => { const b = e.target.closest('.tcard'); if (!b) return; closeSheets(); flyToEvent(EV.news[+b.dataset.i]); };
  function deepestStorm() { let best = null; for (const s of EV.storms) if (!best || s.p < best.p) best = s; return best && best.p < 1004 ? best : null; }
  function cooled(k, days) { const t = EV.cool[k]; if (t !== undefined && S.sim.days - t < days) return false; EV.cool[k] = S.sim.days; return true; }

  function scanEvents() {
    const sim = S.sim, day = sim.days, { a, b, GW, GH } = rend.sample();
    const val = j => a[j * 4];
    const lows = [], highs = [];
    for (let j = 3; j < GH - 3; j++) {
      const lat = ((j + .5) / GH - .5) * Math.PI; if (Math.abs(lat) > 1.36) continue;
      const rx = Math.min(GW / 2 - 1, Math.round(4 / Math.max(Math.cos(lat), 0.25)));
      for (let i = 0; i < GW; i++) {
        const v = val(j * GW + i); if (v > 1003 && v < 1019) continue;
        let mx = true, mn = true, wmax = 0;
        for (let dj = -4; dj <= 4 && (mx || mn); dj++) { const jj = j + dj; if (jj < 0 || jj >= GH) continue;
          for (let di = -rx; di <= rx; di++) { const k = jj * GW + (i + di + GW) % GW, w = val(k); if (w > v) mx = false; if (w < v) mn = false; if (Math.abs(dj) <= 3 && Math.abs(di) <= 3) wmax = Math.max(wmax, a[k * 4 + 2]); if (!mx && !mn) break; } }
        const lon = ((i + .5) / GW - .5) * 2 * Math.PI, land = b[(j * GW + i) * 4 + 1] > 0;
        if (mn && v <= 1003) lows.push({ p: v, lat, lon, u: unit(lat, lon), w: wmax, land });
        else if (mx && v >= 1019) highs.push({ p: v, lat, lon, u: unit(lat, lon) });
      }
    }
    // track lows → named storms
    const used = new Set();
    for (const s of EV.storms) {
      let bi = -1, bd = Math.cos(9 * D2R);
      lows.forEach((l, k) => { if (!used.has(k)) { const d = dot(l.u, s.u); if (d > bd) { bd = d; bi = k; } } });
      if (bi >= 0) { const l = lows[bi]; used.add(bi); Object.assign(s, { p: l.p, lat: l.lat, lon: l.lon, u: l.u, w: l.w, land: l.land, miss: 0 }); s.seen++; s.hist.push([day, l.p]); s.minP = Math.min(s.minP, l.p); }
      else s.miss++;
    }
    lows.forEach((l, k) => { if (!used.has(k)) EV.storms.push({ ...l, born: day, seen: 1, miss: 0, hist: [[day, l.p]], minP: l.p, tropical: Math.abs(l.lat) < 25 * D2R, lvl: 0 }); });
    EV.storms = EV.storms.filter(s => {
      if (s.miss <= 2) return true;
      if (s.name && s.minP < 985 && day - s.born > 1.5) post('🌫', s.kind + ' ' + s.name + ' fades after ' + (day - s.born).toFixed(1) + ' days (lowest ' + Math.round(s.minP) + ' hPa)', s.lat, s.lon);
      return false;
    });
    const quiet = day < 2;
    for (const s of EV.storms) {
      if (s.miss) continue;
      if (!s.name && s.p < 993 && s.seen >= 3 && EV.storms.filter(o => o.name && !o.miss).length < 8) {
        s.name = NAMES[EV.nid++ % NAMES.length]; s.kind = s.tropical ? 'Tropical storm' : 'Storm';
        if (!quiet) post('🌀', s.kind + ' ' + s.name + ' forms ' + where(s.lat, s.lon, s.land) + ' · ' + Math.round(s.p) + ' hPa', s.lat, s.lon);
      }
      if (!s.name) continue;
      const lv = s.p < 965 ? 3 : s.p < 975 ? 2 : s.p < 985 ? 1 : 0;
      if (lv > s.lvl) { s.lvl = lv; if (!quiet) post('📉', s.name + ' deepens to ' + Math.round(s.p) + ' hPa' + (s.w > 18 ? ', winds ' + Math.round(s.w) + ' m/s' : ''), s.lat, s.lon); }
      if (!s.bomb) { const old = s.hist.find(h => day - h[0] <= 1.05 && day - h[0] >= 0.8); if (old && s.p - old[1] <= -14) { s.bomb = true; s.kind = 'Bomb cyclone'; post('💥', s.name + ' bombs out: ' + Math.round(s.p - old[1]) + ' hPa in 24 h', s.lat, s.lon); } }
      if (s.tropical && !s.hurr && s.w >= 30 && s.p < 986 && Math.abs(s.lat) < 32 * D2R) { s.hurr = true; s.kind = 'Hurricane'; post('🌀', s.name + ' becomes a hurricane · ' + Math.round(s.w) + ' m/s winds', s.lat, s.lon); }
      if (s.hist.length > 40) s.hist.shift();
    }
    EV.highs = highs;
    // extremes
    if (day > 2.5) {
      let hot = { v: -99 }, cold = { v: 99 }, jet = { v: 0 }, rain = { v: 0 }, bliz = { v: 0 };
      for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
        const k = (j * GW + i) * 4, land = b[k + 1] > 0, T = a[k + 1], pr = a[k + 3];
        const lat = ((j + .5) / GH - .5) * Math.PI, lon = ((i + .5) / GW - .5) * 2 * Math.PI;
        if (land && T > hot.v) hot = { v: T, lat, lon }; if (land && T < cold.v) cold = { v: T, lat, lon };
        if (b[k] > jet.v && Math.abs(lat) < 1.3) jet = { v: b[k], lat, lon };
        if (pr > rain.v) rain = { v: pr, lat, lon, land };
        if (land && T < -1 && pr > bliz.v) bliz = { v: pr, lat, lon };
      }
      if (hot.v > EV.rec.hot && cooled('hot', 1.5)) { EV.rec.hot = hot.v + 0.5; post('🔥', 'Heat record: ' + hot.v.toFixed(1) + ' °C ' + where(hot.lat, hot.lon), hot.lat, hot.lon); }
      if (cold.v < EV.rec.cold && cooled('cold', 1.5)) { EV.rec.cold = cold.v - 0.5; post('🥶', 'Cold record: ' + cold.v.toFixed(1) + ' °C ' + where(cold.lat, cold.lon), cold.lat, cold.lon); }
      if (jet.v > EV.rec.jet && cooled('jet', 3)) { EV.rec.jet = jet.v + 4; post('💨', 'Jet stream roars at ' + Math.round(jet.v) + ' m/s (' + Math.round(jet.v * 3.6) + ' km/h) ' + where(jet.lat, jet.lon), jet.lat, jet.lon); }
      if (rain.v > EV.rec.rain && cooled('rain', 2.5)) { EV.rec.rain = Math.max(EV.rec.rain, rain.v * 0.9); post('⛈', 'Torrential rain: ' + Math.round(rain.v) + ' mm/day ' + where(rain.lat, rain.lon, rain.land), rain.lat, rain.lon); }
      if (bliz.v > 7 && cooled('bliz', 3)) post('❄️', 'Blizzard: ' + Math.round(bliz.v) + ' mm/day of snow ' + where(bliz.lat, bliz.lon), bliz.lat, bliz.lon);
    }
    // seasons
    const ph = ((day / S.yearDays + sim.opt.startPhase) % 1 + 1) % 1, q = Math.floor(((ph - 0.75 + 1) % 1) * 4 + 1e-6);
    if (EV.season !== null && q !== EV.season) post(['❄️', '🌱', '☀️', '🍂'][q], ['Northern winter begins — the north pole slips into polar night', 'Spring equinox — day and night are equal everywhere', 'Northern summer solstice — the sun stands over the northern tropic', 'Autumn equinox — the north heads toward winter'][q]);
    EV.season = q;
    // labels for the globe
    hlList = [];
    for (const s of EV.storms) if (s.name && !s.miss) hlList.push({ k: 'S', v: s.p, p: s.u, name: s.name, hurr: s.hurr });
    if (rend.opt.hl) {
      const pick = (arr, k) => arr.sort((x, y) => k === 'H' ? y.p - x.p : x.p - y.p).forEach(o => { if (hlList.length < 18 && hlList.every(q2 => dot(q2.p, o.u) < 0.93)) hlList.push({ k, v: o.p, p: o.u }); });
      pick(lows.slice(), 'L'); pick(highs, 'H');
    }
  }
  const hlEls = []; for (let i = 0; i < 18; i++) { const d = document.createElement('div'); d.className = 'hl'; d.style.display = 'none'; $('#hud').appendChild(d); hlEls.push(d); }
  function project(p, r) {
    const V = rend.VP, x = p[0]*r, y = p[1]*r, z = p[2]*r, cw = V[3]*x + V[7]*y + V[11]*z + V[15], e = rend.eye;
    const vis = dot(p, e) > 1.0 + 0.04 && cw > 0;
    return { vis, x: ((V[0]*x + V[4]*y + V[8]*z + V[12]) / cw * .5 + .5) * 100, y: (1 - ((V[1]*x + V[5]*y + V[9]*z + V[13]) / cw * .5 + .5)) * 100 };
  }
  function placeHL() {
    hlEls.forEach((el, i) => {
      const o = S.ready ? hlList[i] : null; if (!o || (o.k === 'S' && !rend.opt.storms)) { el.style.display = 'none'; return; }
      const q = project(o.p, 1.03); if (!q.vis) { el.style.display = 'none'; return; }
      const cls = 'hl ' + o.k + (o.hurr ? ' hurr' : ''), html = o.k === 'S' ? '🌀 ' + o.name + '<small>' + Math.round(o.v) + '</small>' : o.k + '<small>' + Math.round(o.v) + '</small>';
      if (el.className !== cls) el.className = cls; if (el._h !== html) { el.innerHTML = html; el._h = html; }
      el.style.display = 'block'; el.style.left = q.x + '%'; el.style.top = q.y + '%';
    });
  }
  resetEvents();
  setView(0);

  function clockText() {
    const sim = S.sim, yd = S.yearDays, ph = ((sim.days / yd + sim.opt.startPhase) % 1 + 1) % 1;
    let doy = Math.floor(((ph - 0.75) * 365 + 355 + 365) % 365), mi = 0; while (mi < 11 && doy >= MD[mi]) { doy -= MD[mi]; mi++; }
    const decl = Math.sin(ph * 2 * Math.PI) * 23.44, yr = Math.floor((sim.days / yd) + 1e-9) + 1;
    const nseason = decl > 12 ? 'summer' : decl < -12 ? 'winter' : ((ph > 0.75 || ph < 0.25) ? 'spring' : 'autumn');
    return { date: MONTHS[mi] + ' ' + (doy + 1), sub: 'Year ' + yr + ' · day ' + sim.days.toFixed(0) + ' · ' + ['winter', 'spring', 'summer', 'autumn'][Math.floor(((mi + 1) % 12) / 3)] + ' in the north' };
  }

  /* ── main loop ── */
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2) * S.rscale, w = Math.floor(canvas.clientWidth * dpr), h = Math.floor(canvas.clientHeight * dpr);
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
      if (fpsAvg > 29 && S.maxSteps > 1) S.maxSteps = Math.max(1, Math.floor(S.maxSteps * 0.8));
      else if (fpsAvg < 22 && n >= S.maxSteps) S.maxSteps++;
      stepped = n;
    }
    if (cam.goto) { const g = cam.goto; let dl = g.lon === undefined ? 0 : ((g.lon - cam.lon + Math.PI * 3) % (2 * Math.PI)) - Math.PI; cam.lat += (g.lat - cam.lat) * 0.07; cam.lon += dl * 0.07; cam.dist += (g.dist - cam.dist) * 0.07; if (Math.abs(g.lat - cam.lat) < 0.004 && Math.abs(dl) < 0.01 && Math.abs(g.dist - cam.dist) < 0.01) cam.goto = null; }
    // camera inertia
    if (cam.auto) cam.lon += dtR * 0.05; else if (!pointers.size) { cam.lon += cam.vlon; cam.lat += cam.vlat; cam.vlon *= 0.93; cam.vlat *= 0.93; clampCam(); }
    if (stepped > 0 || (S.fcount = (S.fcount || 0) + 1) % 4 === 0) { sim.diag(); rend.colorPass(); }
    rend.updateParticles(2600 * Math.max(0.35, Math.min(1.3, cam.dist / 3.9)));
    rend.setCamera(cam, canvas.width, canvas.height); rend.draw();
    if (now - S.scanT > 1500 && sim.days - EV.scanDay > 0.2 && !pointers.size) { S.scanT = now; EV.scanDay = sim.days; try { scanEvents(); } catch (er) { console.error(er); } }
    placeHL();
    // dynamic render resolution: keep the frame rate up on slow GPUs
    if (now - (S.rsT || 0) > 1500) { S.rsT = now; if (fpsAvg > 30 && S.maxSteps <= 1 && S.rscale > 0.55) S.rscale = Math.max(0.55, S.rscale - 0.1); else if (fpsAvg < 18 && S.rscale < 1) S.rscale = Math.min(1, S.rscale + 0.05); }
    // marker
    if (!S.probe && S.focus) { const q = project(S.focus.p, 1.003), m = $('#marker'), age = now - S.focus.t; if (age > 5000) { S.focus = null; m.style.display = 'none'; } else { m.style.display = q.vis ? 'block' : 'none'; m.style.left = q.x + '%'; m.style.top = q.y + '%'; m.classList.add('pulse'); } }
    if (S.probe) {
      $('#marker').classList.remove('pulse');
      const i = S.probe.cell, p = [S.sim.mesh.pos[i*3], S.sim.mesh.pos[i*3+1], S.sim.mesh.pos[i*3+2]], e = rend.eye;
      const facing = (p[0]*e[0] + p[1]*e[1] + p[2]*e[2]) > 1.0, V = rend.VP, r = 1.003;
      const x = p[0]*r, y = p[1]*r, z = p[2]*r, cw = V[3]*x + V[7]*y + V[11]*z + V[15];
      const nx = (V[0]*x + V[4]*y + V[8]*z + V[12]) / cw, ny = (V[1]*x + V[5]*y + V[9]*z + V[13]) / cw;
      const m = $('#marker'); m.style.display = facing ? 'block' : 'none'; m.style.left = ((nx * .5 + .5) * 100) + '%'; m.style.top = ((1 - (ny * .5 + .5)) * 100) + '%';
    }
    if (now - uiT > 250) {
      uiT = now; const ct = clockText(); $('#date').textContent = ct.date; $('#datesub').textContent = ct.sub;
      if (now - S.tMark > 1000) { S.simRate = (sim.days - S.daysAtMark) / ((now - S.tMark) / 1000); S.daysAtMark = sim.days; S.tMark = now; }
      $('#stat').textContent = (S.paused ? 'paused' : S.simRate.toFixed(1) + ' days/s') + ' · ' + Math.round(1000 / fpsAvg) + ' fps';
    }
  }
  window.addEventListener('resize', resize);
  window.__tessera = S;
  S.load = load;
  load();
})();
