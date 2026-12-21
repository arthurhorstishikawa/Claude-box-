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
    L: +(new URLSearchParams(location.search).get('L') || 5), seed: 20240617, wtype: (() => { const q = new URLSearchParams(location.search).get('world'); if (q) return q; try { return localStorage.getItem('tessera.world') || 'earth'; } catch (e) { return 'earth'; } })(), yearDays: 120, speed: 1.5, paused: false,
    cam: { lat: 0.42, lon: 2.4, dist: 3.9, vlat: 0, vlon: 0, auto: true }, world: null, sim: null, rend: null, ready: false,
    probe: null, maxSteps: 3, acc: 0, fps: 60, simRate: 0, daysAtMark: 0, tMark: 0, partDensity: 1, rscale: 1,
  };
  const rend = S.rend = new Renderer(gl, canvas);
  const WNAME = { earth: 'Earthlike', pangaea: 'Supercontinent', twins: 'Twin continents', shattered: 'Many continents', islands: 'Archipelago', ocean: 'Water world', volcanic: 'Volcanic', alpine: 'Mountain world', polar: 'Polar lands', belt: 'Tropical belt', dry: 'Dry world', classic: 'Classic', random: 'Surprise' };
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], MD = [31,28,31,30,31,30,31,31,30,31,30,31];
  const fmtN = n => n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : Math.round(n / 1000) + 'K';

  /* ── world building (worker) ── */
  let worker = null, mark = 0;
  function srcOf(id) { return document.getElementById(id).textContent; }
  function buildWorldAsync(L, seed, onProg, type) {
    return new Promise((res, rej) => {
      try {
        const blob = new Blob([srcOf('src-worker')], { type: 'text/javascript' });
        const w = new Worker(URL.createObjectURL(blob));
        w.onmessage = e => { if (e.data.done) { res(e.data.world); w.terminate(); } else onProg(e.data.progress, e.data.f); };
        w.onerror = ev => { w.terminate(); setTimeout(() => { try { res(buildWorld(L, seed, onProg, type)); } catch (e2) { rej(e2); } }, 30); };
        w.postMessage({ L, seed, type });
      } catch (err) {
        setTimeout(() => { try { res(buildWorld(L, seed, onProg, type)); } catch (e2) { rej(e2); } }, 30);
      }
    });
  }
  const bootShow = (msg, f) => { $('#boot').style.display = 'flex'; $('#boot-msg').textContent = msg; $('#boot-fill').style.width = Math.round(f * 100) + '%'; };

  async function load() {
    S.ready = false; cancelAnimationFrame(S.raf);
    if (S.sim) { S.sim.dispose(); freeRes(gl, mark); S.sim = null; if (S.rend.wallBuf) { gl.deleteBuffer(S.rend.wallBuf); } }
    $('#probe').hidden = true; $('#marker').style.display = 'none'; S.probe = null; clearStations(); if (SV.id) closeSV();
    if (CIV) { CIV.list = []; civMarks(); }
    const tryResume = S.tryResume !== false; S.tryResume = false;
    const save = tryResume ? await loadSave() : null;
    if (save) { S.seed = save.seed; S.wtype = save.wtype; S.yearDays = save.yearDays; syncWorld(); $('#seg-y').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.v === S.yearDays)); }
    $('#skip').style.display = 'none';
    bootShow('Raising continents…', 0.02);
    const labels = { mesh: 'Tiling the sphere…', terrain: S.wtype === 'classic' ? 'Raising continents…' : 'Drifting plates, carving rivers…', index: 'Indexing cells…', done: 'Uploading…' };
    let world;
    try { world = await buildWorldAsync(S.L, S.seed, (st, f) => bootShow(labels[st] || st, f * 0.45), S.wtype); }
    catch (e) { return fatal('World generation failed: ' + e.message); }
    S.world = world;
    await new Promise(r => setTimeout(r, 20));
    mark = GLRES.length;
    try {
      S.sim = new Sim(gl, world.mesh, world.terr, { yearDays: S.yearDays, startPhase: 0.75, seed: S.seed % 1000 + 1 });
      rend.attach(S.sim, world.idx, world.IW, world.IH, world.terr.walls);
      rend.partCount = Math.round(256 * 128 * S.partDensity); rend.initParticles(rend.partCount);
    } catch (e) { console.error(e); return fatal('GPU setup failed: ' + e.message); }
    $('#sub').textContent = (S.wtype === 'random' ? '🎲 ' : '') + (WNAME[world.terr.kind] || WNAME[S.wtype] || 'World') + ' · ' + world.mesh.N.toLocaleString() + ' cells · ~' + Math.round(S.sim.dm * 1.15 / 1000) + ' km';
    S.freshMsg = !!(save && save.fresh);
    if (save && !save.fresh) {
      S.hinted = true; await warmup(0, true);
      try { applySave(save); const ct = clockText(); toast('Welcome back — your planet carried on from ' + ct.date + ', ' + ct.sub.split(' · ').slice(0, 2).join(' · '), 6000); return; }
      catch (e) { console.warn('resume failed, starting fresh', e); }
    }
    await warmup(S.L >= 7 ? 4 : 6);
    // a fresh world: balanced carbon cycle, first tribes, then save it straight away
    carbonReset(); civReset(); carbonTick(true); if (CIV.on) civSpawn(spawnCount()); civUpload(true); saveGame('new');
  }

  async function warmup(targetDays, resume) {
    const sim = S.sim; let chunk = 6; const t0 = performance.now(); let skip = !!resume;
    $('#skip').style.display = 'block'; $('#skip').onclick = () => { skip = true; };
    if (window.__TESSERA_TEST) skip = true;
    while (!skip && sim.days < targetDays) {
      const a = performance.now();
      for (let i = 0; i < chunk; i++) sim.step();
      sim.readCell(sim.A[sim.cur], 0);                  // sync with the GPU
      const dt = performance.now() - a;
      chunk = Math.max(2, Math.min(400, Math.round(chunk * (45 / Math.max(dt, 4)))));
      bootShow('Spinning up the atmosphere… day ' + sim.days.toFixed(1) + ' / ' + targetDays, 0.45 + 0.45 * sim.days / targetDays);
      await new Promise(r => setTimeout(r, 0));
    }
    // then spin the oceans up (45 days of ocean-only steps) so the gyres are already flowing when the planet appears
    for (let done = 0, total = 4320, ch = 96; done < total && !resume && !(skip && !window.__TESSERA_TEST);) {
      const a = performance.now(); done += sim.spinOcean(Math.min(ch, total - done)); sim.readCell(sim.Ocur, 0);
      ch = Math.max(8, Math.min(960, Math.round(ch * (45 / Math.max(performance.now() - a, 4)))));
      bootShow('Spinning up the oceans… ' + Math.round(done / 96) + ' / 45 days', 0.9 + 0.1 * done / total);
      await new Promise(r => setTimeout(r, 0));
    }
    $('#boot').style.display = 'none';
    S.ready = true; S.fcount = 3; resetEvents(); S.scanT = 0; S.last = performance.now(); S.tMark = S.last; S.daysAtMark = sim.days;
    S.raf = requestAnimationFrame(frame);
    if (S.freshMsg) { S.freshMsg = false; S.hinted = true; setTimeout(() => toast('TESSERA has new terrain and living biomes, so your old planet couldn’t carry on — here’s a fresh one of the same kind.', 8000), 600); }
    if (!S.hinted) { S.hinted = true; setTimeout(() => toast('Drag to spin · pinch to zoom · tap any spot for its weather. Big events show up in the news bar below.', 8000), 600); }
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
  function biomeName(land, T, P, veg, elev, snowc, ice, tr, gr, lake) {
    if (!land) return lake ? (ice > 0.5 ? 'Frozen lake' : 'Lake') : ice > 0.5 ? 'Sea ice' : (elev < -3500 ? 'Deep ocean' : 'Ocean');
    if (tr !== undefined && snowc <= 0.55) {                 // from the living vegetation
      const C = T - 273.15, cov = tr + 0.75 * gr;
      if (cov < 0.1) return C > 9 ? 'Hot desert' : (C < -2 ? 'Polar desert' : 'Cold desert');
      if (tr > 0.4) return C < 3 ? 'Boreal forest' : C < 18 ? 'Temperate forest' : P > 1700 ? 'Rainforest' : 'Dry tropical forest';
      if (C < -3) return 'Tundra';
      if (C < 17) return gr > 0.5 ? (P < 500 ? 'Steppe' : 'Prairie') : (tr > 0.15 ? 'Woodland' : 'Scrub');
      return tr > 0.12 ? 'Savanna' : (gr > 0.4 ? 'Tropical grassland' : 'Scrubland');
    }
    if (snowc > 0.55) return 'Ice & snow'; const C = T - 273.15;
    if (veg < 0.1) return C > 9 ? 'Hot desert' : (C < -2 ? 'Polar desert' : 'Cold desert');
    if (C < -4) return 'Tundra'; if (C < 4) return 'Boreal forest';
    if (C < 17) return P < 520 ? 'Steppe' : (P < 900 ? 'Grassland' : 'Temperate forest');
    return P < 800 ? 'Scrubland' : (P < 1700 ? 'Savanna' : 'Rainforest');
  }
  function showProbe() {
    const sim = S.sim, i = S.probe.cell, snap = sim.cellSnap(i), { A, B, C, R, E } = snap, Sg = snap.S;
    const m = sim.mesh, px = m.pos[i*3], py = m.pos[i*3+1], pz = m.pos[i*3+2], elev = sim.terr.elev[i], land = elev > 0;
    const lat = Math.asin(pz) * 180 / Math.PI, lon = Math.atan2(py, px) * 180 / Math.PI;
    let ex = -py, ey = px, el = Math.hypot(ex, ey) || 1; ex /= el; ey /= el;
    const nx = -pz * px, ny = -pz * py, nz = 1 - pz * pz, nl = Math.hypot(nx, ny, nz) || 1;
    const wind = V => { const u = V[0]*ex + V[1]*ey, v = (V[0]*nx + V[1]*ny + V[2]*nz) / nl, s = Math.hypot(u, v); const from = (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360; return [s, from]; };
    const w1 = wind(B), w3 = wind(C); const comp = ['N','NE','E','SE','S','SW','W','NW'];
    const cd = a => comp[Math.round(a / 45) % 8];
    const slp = 1013.25 * Math.exp(A[2]), ps1 = 800 * Math.exp(A[2]);
    const es = 6.112 * Math.exp(17.67 * (A[0] - 273.15) / (A[0] - 29.65)), qs = 622 * es / Math.max(ps1 - 0.378 * es, 1), rh1 = 100 * A[3] / qs;
    const qsat = (T, p) => { const e = 6.112 * Math.exp(17.67 * (T - 273.15) / (T - 29.65)); return 622 * e / Math.max(p - 0.378 * e, 1); };
    const rh = (() => { const snowc = land ? Math.min(1, Math.max(0, (Sg[3] - 2) / 38)) : 0, ice = land ? 0 : Math.min(1, Math.max(0, Sg[3] / 35));
      const w0 = Math.min(1, Sg[2] * (0.6 + 0.6 * E[2]) + 0.45 * E[3] * Math.min(1, Math.max(0, (Sg[2] - 0.08) / 0.22))), wet = land ? w0 + (0.7 - w0) * snowc : 1 - 0.3 * ice;
      const q = A[3] + 0.45 * wet * Math.max(qsat(Sg[0], 1000 * Math.exp(A[2])) - A[3], 0); return Math.min(100, 100 * q / qsat(0.4 * Sg[0] + 0.6 * (A[0] + 14), 1013 * Math.exp(A[2]))); })();
    const snowc = land ? Math.min(1, Math.max(0, (Sg[3] - 2) / 38)) : 0, ice = land ? 0 : Math.min(1, Math.max(0, Sg[3] / 35)), iceM = land ? 0 : Sg[3] / 100;
    const name = biomeName(land, E[0], E[1], E[2], elev, snowc, ice, land && VX ? VX[i*4] : undefined, land && VX ? VX[i*4+1] : 0, sim.terr.down && sim.terr.down[i] >= 0);
    const tC = k => (k - 273.15).toFixed(1) + '°C';
    $('#pb-title').textContent = name;
    $('#pb-loc').textContent = Math.abs(lat).toFixed(1) + '°' + (lat >= 0 ? 'N' : 'S') + '  ' + Math.abs(lon).toFixed(1) + '°' + (lon >= 0 ? 'E' : 'W') + '  ·  cell ' + i.toLocaleString() + '  ·  live, day ' + sim.days.toFixed(1);
    const rows = [
      ['Elevation', land ? Math.round(elev) + ' m' : Math.round(-elev) + ' m deep'],
      ['Air temperature', tC(0.4 * Sg[0] + 0.6 * (A[0] + 14))], ['Ground / sea surface', tC(Sg[0])], ['Air at ~2 km', tC(A[0])], ['Upper air (~8 km)', tC(A[1])],
      ['Sea-level pressure', slp.toFixed(1) + ' hPa'], ['Humidity', rh.toFixed(0) + '%' + (rh > 99.5 ? ' · fog' : '')], ['Cloud layer (~2 km)', rh1 >= 100 ? 'saturated — cloud' : Math.round(rh1) + '% · ' + A[3].toFixed(1) + ' g/kg'],
      ['Surface wind', w1[0].toFixed(1) + ' m/s from ' + cd(w1[1])], ['Jet level wind', w3[0].toFixed(0) + ' m/s from ' + cd(w3[1])],
      ['Precipitation', R[0] < 0.05 ? 'none' : R[0].toFixed(1) + ' mm/day of ' + (0.4 * Sg[0] + 0.6 * (A[0] + 14) < 274 ? 'snow' : 'rain')], ['Cloud water', Sg[1].toFixed(2) + ' g/kg'],
      ...((() => { const o = CIV && CIV.owner[i]; const c = o >= 0 ? civByID(o) : null; return c && c.alive ? [['Belongs to', ERAS[c.era][1] + ' the ' + c.name + ' (' + ERAS[c.era][0].toLowerCase() + ')']] : []; })()),
      ...(land && VX ? [(() => { const t = Math.round(100 * VX[i*4]), g = Math.round(100 * VX[i*4+1]);
        return ['Vegetation', (t + g < 3 ? 'bare ground' : t + '% trees · ' + g + '% grass')]; })()] : []),
      ...(land ? [] : [['Algae', Math.round(100 * algaeJS(Sg[0] - 273.15, Sg[3])) + '% productive']]),
      ...((() => { const ae = snap.Ae[0]; return ae > 0.02 ? [['Volcanic haze', 'blocks ' + Math.round(100 * (1 - Math.exp(-0.8 * ae))) + '% of the sunlight']] : []; })()),
      ...(land ? [] : [(() => { const O = snap.O, w = wind(O); return ['Ocean current', w[0] < 0.005 ? 'still' : w[0].toFixed(2) + ' m/s toward ' + cd((w[1] + 180) % 360)]; })(), (() => { const v = snap.O[3]; return ['Water moving', Math.abs(v) < 0.15 ? 'barely up or down' : (v > 0 ? 'up ' : 'down ') + Math.abs(v).toFixed(1) + ' m/day' + (v > 0 ? ' (upwelling)' : v < -3 ? ' (deep sinking)' : ' (sinking)')]; })()]),
      land ? ['Snow', Sg[3].toFixed(0) + ' mm w.e.'] : ['Sea ice', iceM < 0.01 ? 'none' : (iceM < 1 ? Math.round(iceM * 100) + ' cm' : iceM.toFixed(1) + ' m') + ' thick' + (Sg[0] > 272.9 ? ' · melting' : '')],
      ['Climate mean', tC(E[0]) + ' · ' + Math.round(E[1]) + ' mm/yr'],
      ...((() => { if (!(WARM.n && WARM.n.every(x => x > 0))) return []; const Y = S.yearDays, fm = (sim.days / Y * 12) % 12, k1 = Math.floor(fm), k0 = (k1 + 11) % 12, f = fm - k1;
        const b = WARM.sum[k0][i] + (WARM.sum[k1][i] - WARM.sum[k0][i]) * f, v = sim.readCell(sim.V[sim.ce], i)[2], an = v - b;
        return [['Vs normal for the date', (an >= 0 ? '+' : '−') + Math.abs(an).toFixed(1) + ' °C ' + (Math.abs(an) < 0.5 ? '(normal)' : an > 0 ? 'warmer' : 'cooler')]]; })()),
    ];
    $('#pb-rows').innerHTML = rows.map(r => '<div><span>' + r[0] + '</span><b>' + r[1] + '</b></div>').join('');
    $('#pb-st').textContent = stationAt(i) ? '📈 Show ' + stationAt(i).name + '’s graphs' : '📍 Make this a weather station';
    $('#probe').hidden = false;
  }
  $('#pb-st').onclick = () => { if (S.probe) addStation(S.probe.cell); };

  /* ── weather stations: log a cell's weather over time and draw it as graphs ── */
  const ST = { list: [], next: 1, lastT: -1e9, v: 'T' };
  const SVARS = [['T', 'Air temp', '°C', '#ff9b54'], ['P', 'Pressure', 'hPa', '#8fb7ff'], ['W', 'Wind', 'm/s', '#5ee0c4'], ['R', 'Rain', 'mm/day', '#4aa8ff'],
    ['H', 'Humidity', '%', '#b28dff'], ['G', 'Ground / sea', '°C', '#ffd166'], ['C', 'Current', 'm/s', '#34d1ff'], ['I', 'Snow / ice', '', '#e6eefc']];
  function stationAt(cell) { return ST.list.find(s => s.cell === cell); }
  function addStation(cell) {
    const ex = stationAt(cell); if (ex) { openStations(); return; }
    if (ST.list.length >= 16) { toast('That’s 16 stations — remove one first.'); return; }
    const m = S.sim.mesh, x = m.pos[cell*3], y = m.pos[cell*3+1], z = m.pos[cell*3+2], id = ST.next++;
    const pin = document.createElement('div'); pin.className = 'pin'; pin.textContent = id; pin.onclick = () => openSV(id); $('#hud').appendChild(pin);
    const st = { id, name: 'Station ' + id, cell, lat: Math.asin(z), lon: Math.atan2(y, x), land: S.sim.terr.elev[cell] > 0, t: [], d: {}, yr: {}, pin };
    for (const [k] of SVARS) st.d[k] = [];
    ST.list.push(st); logStations(true); syncStBtn();
    $('#pb-st').textContent = '📈 Show ' + st.name + '’s graphs';
    toast(st.name + ' is logging. Let time run, then tap 📍 (bottom bar) or the pin to see its graphs.', 6000);
  }
  function removeStation(id) {
    if (SV.id === id) closeSV();
    const i = ST.list.findIndex(s => s.id === id); if (i < 0) return;
    ST.list[i].pin.remove(); ST.list.splice(i, 1); syncStBtn(); drawStations(true);
  }
  function clearStations() { ST.list.forEach(s => s.pin.remove()); ST.list = []; ST.next = 1; ST.lastT = -1e9; syncStBtn(); }
  function syncStBtn() { const b = $('#stbtn'); b.hidden = !ST.list.length; b.textContent = '📍' + (ST.list.length || ''); if (!ST.list.length) $('#stations').classList.remove('open'); }
  function logStations(force) {
    if (!ST.list.length || !S.sim) return;
    const d = S.sim.days, every = Math.max(0.1, Math.min(S.speed || 0, 8) / 15);
    if (!force && d - ST.lastT < every) return; ST.lastT = d;
    const v = rend.stations(ST.list.map(s => s.cell));
    ST.list.forEach((s, i) => {
      if (s.t.length && d <= s.t[s.t.length - 1]) return;
      s.t.push(d); for (const [k] of SVARS) s.d[k].push(v[i][k]);
      yearTrack(s, d, v[i]);
      if (s.t.length > 5000) { s.t.splice(0, 1000); for (const [k] of SVARS) s.d[k].splice(0, 1000); }
    });
  }
  /* ── yearly highs and lows: kept per station, per variable, per year (they survive the graph's trimming) ── */
  const yearOf = d => Math.floor(d / S.yearDays + 1e-9);
  const fullYear = (e, q) => e.from - q * S.yearDays < 1 && (q + 1) * S.yearDays - e.to < 1.5;   // logged from its first day to its last
  function dayLabel(d) {
    const ph = ((d / S.yearDays + S.sim.opt.startPhase) % 1 + 1) % 1;
    let doy = Math.floor(((ph - 0.75) * 365 + 355 + 365) % 365), mi = 0; while (mi < 11 && doy >= MD[mi]) { doy -= MD[mi]; mi++; }
    return MONTHS[mi] + ' ' + (doy + 1);
  }
  function yearTrack(s, d, v) {
    const y = yearOf(d);
    for (const [k] of SVARS) {
      const x = v[k]; if (!Number.isFinite(x)) continue;
      const Y = (s.yr[k] = s.yr[k] || {}), e = Y[y] || (Y[y] = { hi: -Infinity, lo: Infinity, hiD: d, loD: d, from: d, to: d, ds: new Float32Array(Math.ceil(S.yearDays)), dn: new Uint16Array(Math.ceil(S.yearDays)) });
      if (x > e.hi) { e.hi = x; e.hiD = d; } if (x < e.lo) { e.lo = x; e.loD = d; } e.to = d;
      const di = Math.min(e.ds.length - 1, Math.max(0, Math.floor(d - y * S.yearDays))); e.ds[di] += x; e.dn[di]++;   // daily means, for year-on-year overlays
    }
    // a new all-time record high / low of air temperature (only once a full earlier year is on file)
    const T = s.yr.T, e = T && T[y]; if (!e) return;
    const past = Object.keys(T).map(Number).filter(q => q < y && T[q].from - q * S.yearDays < 1 && (q + 1) * S.yearDays - T[q].to < 1.5);
    if (!past.length) return;
    const rh = Math.max(...past.map(q => T[q].hi)), rl = Math.min(...past.map(q => T[q].lo));
    s.rec = s.rec || {};
    if (e.hi > rh + 0.05 && s.rec.hi !== y) { s.rec.hi = y; post('🔥', s.name + ' sets a record high: ' + e.hi.toFixed(1) + ' °C (old record ' + rh.toFixed(1) + ' °C)', s.lat, s.lon); }
    if (e.lo < rl - 0.05 && s.rec.lo !== y) { s.rec.lo = y; post('🥶', s.name + ' sets a record low: ' + e.lo.toFixed(1) + ' °C (old record ' + rl.toFixed(1) + ' °C)', s.lat, s.lon); }
  }
  function yearTable(s, V) {
    const k = V[0], Y = s.yr[k]; if (!Y) return '';
    const ys = Object.keys(Y).map(Number).sort((a, b) => b - a); if (!ys.length) return '';
    const cur = yearOf(S.sim.days), u = V[2] ? ' ' + V[2] : '', noLow = k === 'R' || k === 'C' || k === 'W';
    const dp = (k === 'C') ? 2 : (k === 'P' || k === 'I' || k === 'H') ? 0 : 1, f = x => x.toFixed(dp);
    const full = q => Y[q].from - q * S.yearDays < 1 && (q + 1) * S.yearDays - Y[q].to < 1.5;
    const rows = ys.slice(0, 4).map(q => {
      const e = Y[q], tag = q === cur ? 'so far' : full(q) ? '' : 'part';
      return '<tr' + (q === cur ? ' class="cur"' : '') + '><td>Year ' + (q + 1) + (tag ? ' <i>' + tag + '</i>' : '') + '</td><td class="hi">▲ ' + f(e.hi) + '<small>' + dayLabel(e.hiD) + '</small></td>' + (noLow ? '' : '<td class="lo">▼ ' + f(e.lo) + '<small>' + dayLabel(e.loD) + '</small></td>') + '</tr>';
    }).join('');
    // comparison with the year before, and records over every year on file
    let cmp = '';
    const a = Y[cur], b = Y[cur - 1];
    if (a && b) {
      const sg = x => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(dp);
      cmp = 'vs Year ' + cur + ': high ' + sg(a.hi - b.hi) + (noLow ? '' : ', low ' + sg(a.lo - b.lo)) + u + (full(cur) ? '' : ' (this year so far)');
    }
    if (ys.length > 1) {
      const qh = ys.reduce((m, q) => Y[q].hi > Y[m].hi ? q : m, ys[0]), ql = ys.reduce((m, q) => Y[q].lo < Y[m].lo ? q : m, ys[0]);
      cmp += (cmp ? ' · ' : '') + 'records: ▲ ' + f(Y[qh].hi) + ' (Year ' + (qh + 1) + ')' + (noLow ? '' : ', ▼ ' + f(Y[ql].lo) + ' (Year ' + (ql + 1) + ')');
    } else cmp = cmp || 'Comparisons appear once a second year starts (a year here is ' + S.yearDays + ' days).';
    return '<table>' + rows + '</table><div class="st-cmp">' + cmp + '</div>';
  }
  /* ── full-screen station view: every year, any two side by side ── */
  function yStats(e) {
    const n = e.ds.length, dm = new Float32Array(n); let sm = 0, c = 0;
    for (let i = 0; i < n; i++) { if (e.dn[i]) { dm[i] = e.ds[i] / e.dn[i]; sm += dm[i]; c++; } else dm[i] = NaN; }
    return { dm, mean: c ? sm / c : NaN, total: sm, days: c, cover: c / n };
  }
  const SV = { id: 0, k: 'T', a: null, b: null, last: 'b' };
  document.body.appendChild($('#stv'));            // lives outside the HUD, which is hidden while it is open
  function svStation() { return ST.list.find(x => x.id === SV.id); }
  function svYears(s) { const Y = s.yr[SV.k] || {}; return Object.keys(Y).map(Number).sort((a, b) => a - b); }
  function openSV(id) {
    const s = ST.list.find(x => x.id === id); if (!s) return;
    SV.id = id; SV.k = ST.v; const ys = svYears(s); SV.b = ys.length ? ys[ys.length - 1] : null; SV.a = ys.length > 1 ? ys[ys.length - 2] : null; SV.last = 'b';
    $('#stv').hidden = false; document.body.classList.add('stv-open'); renderSV(true);
  }
  function closeSV() { $('#stv').hidden = true; document.body.classList.remove('stv-open'); SV.id = 0; }
  $('#stv-x').onclick = closeSV;
  $('#stv-fly').onclick = () => { const s = svStation(); closeSV(); if (s) { closeSheets(); goTo(s.lat, s.lon, 2.4); S.focus = { p: unit(s.lat, s.lon), t: performance.now() }; } };
  $('#stv-var').innerHTML = SVARS.map(v => '<button data-k="' + v[0] + '">' + v[1] + '</button>').join('');
  $('#stv-var').onclick = e => { const b = e.target.closest('button'); if (!b) return; SV.k = b.dataset.k; renderSV(true); };
  $('#stv-a').onchange = e => { SV.a = e.target.value === '' ? null : +e.target.value; renderSV(); };
  $('#stv-b').onchange = e => { SV.b = e.target.value === '' ? null : +e.target.value; renderSV(); };
  $('#stv-years').onclick = e => {                     // tap two years: each tap fills the slot not filled last time
    const r = e.target.closest('[data-y]'); if (!r) return; const y = +r.dataset.y;
    if (y === SV.a || y === SV.b) return; if (SV.last === 'b') { SV.a = y; SV.last = 'a'; } else { SV.b = y; SV.last = 'b'; } renderSV();
  };
  document.querySelector('.stv-pre').onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const s = svStation(); if (!s) return;
    if (b.dataset.p === 'tl') { const cur = yearOf(S.sim.days); SV.a = cur - 1; SV.b = cur; }
    else {
      const T = s.yr.T || {}, ys = Object.keys(T).map(Number), st = ys.map(y => ({ y, m: yStats(T[y]), full: fullYear(T[y], y) }));
      const cur = yearOf(S.sim.days); let pool = st.filter(o => o.full);
      if (pool.length < 2) pool = st.filter(o => o.full || (o.y !== cur && o.m.cover >= 0.8));     // nearly complete past years may stand in; the year in progress never does
      if (pool.length < 2) { toast('Needs two finished years on file. Year ' + (cur + 1) + ' ends on day ' + Math.round((cur + 1) * S.yearDays) + ' — let time run.', 5000); return; }
      pool.sort((p, q) => p.m.mean - q.m.mean); SV.a = pool[0].y; SV.b = pool[pool.length - 1].y;
      if (pool.some(o => !o.full)) toast('Some years are only partly logged, so their means lean toward the seasons they cover.', 5000);
    }
    renderSV();
  };
  function renderSV(full) {
    const s = svStation(); if (!s) { closeSV(); return; }
    const V = SVARS.find(v => v[0] === SV.k), Y = s.yr[SV.k] || {}, ys = svYears(s), cur = yearOf(S.sim.days);
    const noLow = SV.k === 'R' || SV.k === 'C' || SV.k === 'W', dp = SV.k === 'C' ? 2 : (SV.k === 'P' || SV.k === 'I' || SV.k === 'H') ? 0 : 1, f = x => Number.isFinite(x) ? x.toFixed(dp) : '–', u = V[2] ? ' ' + V[2] : '';
    $('#stv-name').textContent = '📍' + s.id + ' ' + s.name; $('#stv-loc').textContent = where(s.lat, s.lon, s.land) + ' · a year here is ' + S.yearDays + ' days';
    $('#stv-var').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.k === SV.k));
    if (SV.a !== null && !Y[SV.a]) SV.a = null; if (SV.b !== null && !Y[SV.b]) SV.b = null;
    const opts = sel => '<option value="">—</option>' + ys.map(y => '<option value="' + y + '"' + (y === sel ? ' selected' : '') + '>Year ' + (y + 1) + (y === cur ? ' (now)' : '') + '</option>').join('');
    const oa = opts(SV.a), ob = opts(SV.b); if ($('#stv-a')._h !== oa) { $('#stv-a').innerHTML = oa; $('#stv-a')._h = oa; } if ($('#stv-b')._h !== ob) { $('#stv-b').innerHTML = ob; $('#stv-b')._h = ob; }
    const A = SV.a !== null ? Y[SV.a] : null, B = SV.b !== null ? Y[SV.b] : null, sa = A && yStats(A), sb = B && yStats(B);
    svChart($('#stv-cv'), V, sa, sb);
    // side-by-side numbers
    const lbl = (y, e) => 'Year ' + (y + 1) + (y === cur ? ' <i>so far</i>' : !fullYear(e, y) ? ' <i>part</i>' : '');
    const dif = (x, y) => (Number.isFinite(x) && Number.isFinite(y)) ? ((y - x >= 0 ? '+' : '−') + Math.abs(y - x).toFixed(dp)) : '';
    let st = '';
    if (A || B) {
      const row = (name, va, vb, da, db) => '<tr><td>' + name + '</td><td class="a">' + f(va) + (da ? '<small>' + da + '</small>' : '') + '</td><td class="b">' + f(vb) + (db ? '<small>' + db + '</small>' : '') + '</td><td class="d">' + dif(va, vb) + '</td></tr>';
      st = '<table><tr><th></th><th class="a">' + (A ? lbl(SV.a, A) : '—') + '</th><th class="b">' + (B ? lbl(SV.b, B) : '—') + '</th><th>B − A</th></tr>'
        + row('Average', sa && sa.mean, sb && sb.mean)
        + ((sa && sb && (sa.days !== sb.days)) ? (() => { let x = 0, y = 0, c = 0; for (let i = 0; i < Math.min(sa.dm.length, sb.dm.length); i++) if (Number.isFinite(sa.dm[i]) && Number.isFinite(sb.dm[i])) { x += sa.dm[i]; y += sb.dm[i]; c++; }
            return c ? row('Average, same days <small>' + c + ' days both logged</small>', x / c, y / c) : ''; })() : '')
        + row('High', A && A.hi, B && B.hi, A && dayLabel(A.hiD), B && dayLabel(B.hiD))
        + (noLow ? '' : row('Low', A && A.lo, B && B.lo, A && dayLabel(A.loD), B && dayLabel(B.loD)))
        + (SV.k === 'R' ? row('Total (mm)', sa && sa.total, sb && sb.total) : '')
        + '<tr><td>Days logged</td><td class="a">' + (sa ? sa.days : '–') + '</td><td class="b">' + (sb ? sb.days : '–') + '</td><td></td></tr></table>';
    } else st = '<p class="stv-hint">' + (ys.length ? 'Pick two years above, or tap them in the list below.' : 'No data yet — let time run.') + '</p>';
    if ($('#stv-stats')._h !== st) { $('#stv-stats').innerHTML = st; $('#stv-stats')._h = st; }
    // every year on file
    const T = s.yr.T || {}, tm = ys.map(y => T[y] ? yStats(T[y]) : null), full2 = tm.map((m, i) => m && fullYear(T[ys[i]], ys[i]) ? m.mean : NaN).filter(Number.isFinite);
    const hot = full2.length > 1 ? Math.max(...full2) : NaN, cold = full2.length > 1 ? Math.min(...full2) : NaN;
    const yl = ys.slice().reverse().map(y => { const e = Y[y], m = yStats(e), tmn = T[y] ? yStats(T[y]) : null, badge = tmn && fullYear(T[y], y) ? (tmn.mean === hot ? ' 🔥' : tmn.mean === cold ? ' 🥶' : '') : '';
      return '<div class="yr' + (y === SV.a ? ' sa' : '') + (y === SV.b ? ' sb' : '') + '" data-y="' + y + '"><b>' + lbl(y, e) + badge + '</b><span>avg ' + f(m.mean) + u + '</span><span class="hi">▲ ' + f(e.hi) + '</span>' + (noLow ? '' : '<span class="lo">▼ ' + f(e.lo) + '</span>') + '</div>'; }).join('') || '<p class="stv-hint">No years yet.</p>';
    if ($('#stv-years')._h !== yl) { $('#stv-years').innerHTML = yl; $('#stv-years')._h = yl; }
  }
  function svChart(cv, V, sa, sb) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), W = cv.clientWidth * dpr, H = cv.clientHeight * dpr; if (!W) return;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const c = cv.getContext('2d'); c.clearRect(0, 0, W, H); c.font = (10 * dpr) + 'px system-ui,sans-serif';
    const sets = [[sa, '#ffb070'], [sb, '#6fc3ff']].filter(x => x[0]);
    if (!sets.length) { c.fillStyle = 'rgba(220,230,255,.5)'; c.fillText('Pick two years to overlay them here.', 10 * dpr, H / 2); return; }
    const n = Math.max(...sets.map(x => x[0].dm.length)); let lo = Infinity, hi = -Infinity;
    for (const [m] of sets) for (const v of m.dm) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (!Number.isFinite(lo)) { c.fillStyle = 'rgba(220,230,255,.5)'; c.fillText('No data in these years yet.', 10 * dpr, H / 2); return; }
    if (['R', 'W', 'C', 'I'].includes(V[0])) lo = 0; if (hi - lo < 1e-6) { hi += 1; if (lo) lo -= 1; } const pad = (hi - lo) * 0.08; hi += pad; if (lo) lo -= pad;
    const pl = 36 * dpr, pr = 8 * dpr, pt = 10 * dpr, pb = 18 * dpr, cw = W - pl - pr, ch = H - pt - pb, X = i => pl + (i + 0.5) / n * cw, Yp = v => pt + (1 - (v - lo) / (hi - lo)) * ch;
    c.strokeStyle = 'rgba(255,255,255,.08)'; c.fillStyle = 'rgba(220,230,255,.6)'; c.textAlign = 'right'; c.lineWidth = 1;
    for (let i = 0; i <= 4; i++) { const v = lo + (hi - lo) * i / 4, y = Yp(v); c.beginPath(); c.moveTo(pl, y); c.lineTo(W - pr, y); c.stroke(); c.fillText(v.toFixed(Math.abs(hi - lo) < 5 ? 1 : 0), pl - 4 * dpr, y + 3 * dpr); }
    c.textAlign = 'center';
    for (let i = 0; i <= 4; i++) { const di = Math.round(i / 4 * (n - 1)); c.fillText(dayLabel(di), Math.min(W - pr - 14 * dpr, Math.max(pl + 14 * dpr, X(di))), H - 4 * dpr); }
    if (lo < 0 && hi > 0 && V[2] === '°C') { c.strokeStyle = 'rgba(160,200,255,.3)'; c.setLineDash([4 * dpr, 4 * dpr]); c.beginPath(); c.moveTo(pl, Yp(0)); c.lineTo(W - pr, Yp(0)); c.stroke(); c.setLineDash([]); }
    for (const [m, col] of sets) {
      if (V[0] === 'R') { c.fillStyle = col + 'aa'; const bw = Math.max(1, cw / n * 0.45); for (let i = 0; i < m.dm.length; i++) if (m.dm[i] > 0.05) c.fillRect(X(i) - (col === '#ffb070' ? bw : 0), Yp(m.dm[i]), bw, Yp(0) - Yp(m.dm[i])); continue; }
      c.strokeStyle = col; c.lineWidth = 2 * dpr; c.lineJoin = 'round'; c.beginPath(); let pen = false;
      for (let i = 0; i < m.dm.length; i++) { const v = m.dm[i]; if (!Number.isFinite(v)) { pen = false; continue; } if (pen) c.lineTo(X(i), Yp(v)); else { c.moveTo(X(i), Yp(v)); pen = true; } }
      c.stroke();
    }
  }
  function openStations(id) {
    closeSheets('#stations'); $('#stations').classList.add('open'); drawStations(true);
    if (id) { const el = document.querySelector('#st-list [data-id="' + id + '"]'); if (el) el.scrollIntoView({ block: 'nearest' }); }
  }
  $('#stbtn').onclick = () => $('#stations').classList.contains('open') ? closeSheets() : openStations();
  $('#st-var').innerHTML = SVARS.map(v => '<button data-k="' + v[0] + '"' + (v[0] === ST.v ? ' class="on"' : '') + '>' + v[1] + '</button>').join('');
  $('#st-var').onclick = e => { const b = e.target.closest('button'); if (!b) return; ST.v = b.dataset.k; $('#st-var').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); drawStations(); };
  $('#st-list').onclick = e => {
    const rm = e.target.closest('.st-rm'); if (rm) { removeStation(+rm.dataset.id); return; }
    const op = e.target.closest('.st-open'); if (op) { openSV(+op.dataset.id); return; }
    const go = e.target.closest('.st-go'); if (go) { const s = ST.list.find(x => x.id === +go.dataset.id); if (s) { closeSheets(); goTo(s.lat, s.lon, 2.4); S.focus = { p: unit(s.lat, s.lon), t: performance.now() }; } }
  };
  function drawStations(rebuild) {
    const L = $('#st-list'); if (!$('#stations').classList.contains('open')) return;
    if (!ST.list.length) { L.innerHTML = '<p class="empty">Tap any cell, then “Make this a weather station”.</p>'; return; }
    if (rebuild || L.children.length !== ST.list.length) {
      L.innerHTML = ST.list.map(s => '<div class="st" data-id="' + s.id + '"><div class="st-h"><button class="st-open" data-id="' + s.id + '"><b>📍' + s.id + ' ' + s.name + ' <em>all years ›</em></b><span>' + where(s.lat, s.lon, s.land) + '</span></button><button class="st-go" data-id="' + s.id + '" title="Show on the globe">🌍</button><button class="st-rm" data-id="' + s.id + '" title="Remove">×</button></div><div class="st-now"></div><canvas></canvas><div class="st-yr"></div></div>').join('');
    }
    const V = SVARS.find(v => v[0] === ST.v);
    ST.list.forEach((s, i) => { const card = L.children[i]; card.querySelector('.st-now').textContent = nowLine(s); chart(card.querySelector('canvas'), s, V);
      const yt = card.querySelector('.st-yr'), h = yearTable(s, V); if (yt._h !== h) { yt.innerHTML = h; yt._h = h; } });
  }
  function nowLine(s) {
    const n = s.t.length - 1; if (n < 0) return '';
    const g = k => s.d[k][n];
    return g('T').toFixed(1) + ' °C · ' + g('P').toFixed(0) + ' hPa · ' + g('W').toFixed(1) + ' m/s · ' + g('R').toFixed(1) + ' mm/d' + (s.land ? '' : ' · current ' + g('C').toFixed(2) + ' m/s') + '  — ' + (s.t[n] - s.t[0]).toFixed(1) + ' days logged';
  }
  function chart(cv, s, V) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2), W = cv.clientWidth * dpr, H = cv.clientHeight * dpr; if (!W) return;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const c = cv.getContext('2d'); c.clearRect(0, 0, W, H);
    const t = s.t, y = s.d[V[0]], n = t.length;
    c.font = (10 * dpr) + 'px system-ui,sans-serif'; c.fillStyle = 'rgba(220,230,255,.55)';
    if (n < 2) { c.fillText('Collecting data… let time run.', 8 * dpr, H / 2); return; }
    const pl = 34 * dpr, pr = 6 * dpr, pt = 8 * dpr, pb = 16 * dpr, cw = W - pl - pr, ch = H - pt - pb;
    let lo = Infinity, hi = -Infinity; for (const v of y) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (V[0] === 'R' || V[0] === 'W' || V[0] === 'C' || V[0] === 'I') lo = 0;
    if (hi - lo < 1e-6) { hi += 1; lo -= V[0] === 'R' ? 0 : 1; } const pad = (hi - lo) * 0.08; hi += pad; if (lo !== 0) lo -= pad;
    const t0 = t[0], t1 = t[n - 1], X = v => pl + (v - t0) / Math.max(t1 - t0, 1e-6) * cw, Y = v => pt + (1 - (v - lo) / (hi - lo)) * ch;
    // winter shading for this station's hemisphere
    const yd = S.yearDays, ph0 = S.sim.opt.startPhase, hs = s.lat >= 0 ? 1 : -1;
    c.fillStyle = 'rgba(120,160,255,.07)';
    for (let x = 0; x < cw; x += 2 * dpr) { const td = t0 + x / cw * (t1 - t0), dec = Math.sin(((td / yd + ph0) % 1) * 2 * Math.PI); if (dec * hs < -0.5) c.fillRect(pl + x, pt, 2 * dpr, ch); }
    // grid
    c.strokeStyle = 'rgba(255,255,255,.08)'; c.lineWidth = 1; c.fillStyle = 'rgba(220,230,255,.6)'; c.textAlign = 'right';
    for (let i = 0; i <= 3; i++) { const v = lo + (hi - lo) * i / 3, yy = Y(v); c.beginPath(); c.moveTo(pl, yy); c.lineTo(W - pr, yy); c.stroke(); c.fillText(v.toFixed(Math.abs(hi - lo) < 5 ? 1 : 0), pl - 4 * dpr, yy + 3 * dpr); }
    c.textAlign = 'left'; c.fillText('day ' + t0.toFixed(0), pl, H - 3 * dpr); c.textAlign = 'right'; c.fillText('day ' + t1.toFixed(0) + (V[2] ? '  ·  ' + V[2] : ''), W - pr, H - 3 * dpr);
    if (lo < 0 && hi > 0 && V[2] === '°C') { c.strokeStyle = 'rgba(160,200,255,.35)'; c.setLineDash([4 * dpr, 4 * dpr]); c.beginPath(); c.moveTo(pl, Y(0)); c.lineTo(W - pr, Y(0)); c.stroke(); c.setLineDash([]); }
    const step = Math.max(1, Math.floor(n / (cw / dpr)));
    if (V[0] === 'R') {      // rain as bars
      c.fillStyle = V[3]; const bw = Math.max(1, cw / n * step);
      for (let i = 0; i < n; i += step) { let m = 0; for (let j = i; j < Math.min(n, i + step); j++) m = Math.max(m, y[j]); if (m > 0.05) c.fillRect(X(t[i]), Y(m), bw, Y(0) - Y(m)); }
    } else {
      const grd = c.createLinearGradient(0, pt, 0, pt + ch); grd.addColorStop(0, V[3] + '55'); grd.addColorStop(1, V[3] + '00');
      c.beginPath(); c.moveTo(X(t[0]), Y(y[0])); for (let i = step; i < n; i += step) c.lineTo(X(t[i]), Y(y[i])); c.lineTo(X(t[n - 1]), Y(y[n - 1]));
      c.strokeStyle = V[3]; c.lineWidth = 1.6 * dpr; c.lineJoin = 'round'; c.stroke();
      c.lineTo(X(t[n - 1]), pt + ch); c.lineTo(X(t[0]), pt + ch); c.closePath(); c.fillStyle = grd; c.fill();
    }
    // this year's high and low so far
    const yy = s.yr[V[0]] && s.yr[V[0]][yearOf(S.sim.days)];
    if (yy && V[0] !== 'R') {
      c.setLineDash([3 * dpr, 3 * dpr]); c.lineWidth = 1;
      for (const [val, col] of [[yy.hi, 'rgba(255,130,110,.7)'], ...(V[0] === 'W' || V[0] === 'C' ? [] : [[yy.lo, 'rgba(120,180,255,.7)']])]) {
        if (val < lo || val > hi) continue; c.strokeStyle = col; c.beginPath(); c.moveTo(pl, Y(val)); c.lineTo(W - pr, Y(val)); c.stroke();
      }
      c.setLineDash([]);
    }
    c.fillStyle = '#fff'; c.beginPath(); c.arc(X(t[n - 1]), Y(y[n - 1]), 2.6 * dpr, 0, 7); c.fill();
  }
  function placePins() {
    for (const s of ST.list) {
      const q = project(unit(s.lat, s.lon), 1.02);
      if (!q.vis) { s.pin.style.display = 'none'; continue; }
      s.pin.style.display = 'block'; s.pin.style.left = q.x + '%'; s.pin.style.top = q.y + '%';
    }
  }
  $('#pb-close').onclick = () => { $('#probe').hidden = true; $('#marker').style.display = 'none'; S.probe = null; };

  /* ── views (each picks its own layers) ── */
  const VIEWS = [
    { m: 0, name: 'Earth',        on: ['clouds', 'rivers', 'civs'] },
    { m: 4, name: 'Wind',         on: ['winds'] },
    { m: 1, name: 'Temperature',  on: ['fronts', 'winds', ] },
    { m: 2, name: 'Pressure',     on: ['fronts', 'winds', 'hl', ] },
    { m: 5, name: 'Rain',         on: ['fronts', 'winds', ] },
    { m: 6, name: 'Jet stream',   on: ['jet', 'winds', ] },
    { m: 7, name: 'Polar vortex', on: ['jet'], pole: true },
    { m: 8, name: 'Ocean',        on: ['winds'] },
    { m: 9, name: 'Carbon',       on: ['rivers', 'civs'] },
    { m: 10, name: 'Warming',     on: [] },
  ];
  const LAYERS = [['clouds', 'Clouds'], ['fronts', 'Fronts'], ['jet', 'Jet streams'], ['winds', 'Wind flow'], ['lines', 'Contours'], ['hl', 'Highs & lows'], ['rivers', 'Rivers'], ['civs', 'Nations']];
  const DESC = { 0: 'The living planet. Forests and grasslands grow toward what the climate can carry — forests slowly, spreading from their edges — and change colour with each hemisphere’s seasons: fresh green in spring, deep green in summer, orange woods and golden grass in autumn, dull grey-brown in winter. Rivers drain the rain to the sea. Grey sea ice is new, white is thick, blue is melting.',
    10: 'Warming and cooling: the last few weeks compared with what is normal here for this time of year. Red is warmer than normal, blue cooler. The planet learns its normal climate in years 2–4, before any industry.',
    1: 'Air temperature near the ground. Rain showers leave cool pools behind, and snow and sea ice keep the poles cold.',
    4: 'Wind speed near the ground. The streaks show where the air is going.',
    2: 'Sea-level pressure. Big lows (L) bring wind and rain; highs (H) bring calm, clear skies.',
    5: 'Rain and snowfall. The tropical rain belt follows the sun; the mid-latitude belts follow the jet stream.',
    6: 'Wind speed ~8 km up. The bright ribbons are the jet streams, meandering around the planet.',
    9: 'Where CO₂ is taken up. Sea: algae, bright green where the water is 5–24 °C, dimmer in 10% steps for each degree outside, dark under ice. Land: forest density. Coloured land belongs to civilisations; tan is farmland.',
    8: 'Sea-surface temperature and ocean currents (streaks, sped up). Winds spin the oceans into great gyres; warm currents race along the western edges of oceans, and cold deep water wells up off some coasts. Switch to ↕ to see water rising and sinking.',
    7: 'Spin of the upper air. The red cap over the winter pole is the polar vortex. When it collapses, the cap breaks into lobes and Arctic air spills toward the mid-latitudes.' };
  const modeBox = $('#modes'), layBox = $('#layers');
  VIEWS.forEach((v, i) => { const b = document.createElement('button'); b.textContent = v.name; b.onclick = () => setView(i, true); modeBox.appendChild(b); });
  LAYERS.forEach(([k, name]) => { const b = document.createElement('button'); b.textContent = name; b.onclick = () => { rend.opt[k] = !rend.opt[k]; syncChips(); saveViewPrefs(); }; layBox.appendChild(b); });
  function syncChips() {
    [...modeBox.children].forEach((c, i) => c.classList.toggle('on', VIEWS[i].m === rend.opt.mode));
    [...layBox.children].forEach((c, i) => c.classList.toggle('on', !!rend.opt[LAYERS[i][0]]));
    drawLegend(); if (S.ready) rend.colorPass();
  }
  function winterPole() { const ph = ((S.sim.days / S.yearDays + S.sim.opt.startPhase) % 1 + 1) % 1; return Math.sin(ph * 2 * Math.PI) < 0 ? 1.3 : -1.3; }
  // the layers you switch on or off are remembered per view (and kept on this device between visits)
  const PREF_KEY = 'tessera.viewLayers.v1';
  let PREFS = {}; try { PREFS = JSON.parse(localStorage.getItem(PREF_KEY) || '{}') || {}; } catch (e) { PREFS = {}; }
  if (!PREFS.rv) { PREFS.rv = 1; for (const v of [0, 8]) if (Array.isArray(PREFS[v]) && !PREFS[v].includes('rivers')) PREFS[v].push('rivers'); }
  if (!PREFS.cv) { PREFS.cv = 1; for (const v of [0, 8]) if (Array.isArray(PREFS[v]) && !PREFS[v].includes('civs')) PREFS[v].push('civs'); }   // rivers arrived later: show them on views saved before
  function saveViewPrefs() {
    if (S.view === undefined || CINE.on) return;
    PREFS[S.view] = LAYERS.map(([k]) => k).filter(k => rend.opt[k]);
    try { localStorage.setItem(PREF_KEY, JSON.stringify(PREFS)); } catch (e) { /* storage blocked: still remembered for this visit */ }
  }
  function setView(i, fly, useSaved = fly) {
    const v = VIEWS[i], on = (useSaved && Array.isArray(PREFS[i])) ? PREFS[i] : v.on;
    S.view = i; rend.opt.mode = v.m; for (const [k] of LAYERS) rend.opt[k] = on.includes(k);
    syncChips();
    if (fly && v.pole && S.sim) goTo(winterPole(), cam.lon, 2.7);
  }
  function drawLegend() {
    const m = MODES[rend.opt.mode], lg = $('#legend');
    if (m.id === 9) {
      lg.innerHTML = '<div class="sw">' + [['#0d1229', 'No algae'], ['#1f5a52', '40%'], ['#25a370', '70%'], ['#26f28c', '100%'], ['#6b5c45', 'Bare land'], ['#0f6b1f', 'Forest'], ['#c7a95c', 'Farmland']].map(s => '<i style="background:' + s[0] + '"></i><u>' + s[1] + '</u>').join('') + '</div>';
    } else if (m.id === 0) {
      const sw = [['#cdd6e2', 'Ice'], ['#85917a', 'Tundra'], ['#1a4d33', 'Taiga'], ['#35802b', 'Forest'], ['#085c1f', 'Jungle'], ['#80ad3d', 'Grass'], ['#b39e61', 'Dry grass'], ['#dbb266', 'Desert'], ['#2d8fa8', 'Ocean']];
      lg.innerHTML = '<div class="sw">' + sw.map(s => '<i style="background:' + s[0] + '"></i><u>' + s[1] + '</u>').join('') + '</div>';
    } else if (m.id === 8 && rend.opt.ocnV) {
      lg.innerHTML = '<div class="lab"><span>sinking</span><div class="bar" style="background:linear-gradient(90deg,#9e40f2,#5c339e,#1a2138,#1a8c9e,#59fa9e)"></div><span>upwelling</span></div>';
    } else {
      const g = m.stops.map((c, i) => c + ' ' + Math.round(i / (m.stops.length - 1) * 100) + '%').join(',');
      lg.innerHTML = '<div class="lab"><span>' + m.lo + '</span><div class="bar" style="background:linear-gradient(90deg,' + g + ')"></div><span>' + m.hi + ' ' + m.unit + '</span></div>';
    }
    lg.innerHTML += '<div class="desc">' + (m.id === 8 && rend.opt.ocnV ? 'Water moving up or down (sped-up streaks show the currents). Green: cold deep water wells up where currents pull apart — off coasts where wind drags surface water away, and in places along the equator. Purple: water sinks where currents pile it up (gyre centres), and bright purple marks deep sinking, where winter air chills open polar sea until it turns dense and plunges.' : (DESC[m.id] || '')) + '</div>';
    if (m.id === 10 && warmNote()) lg.innerHTML += '<div class="desc"><b>' + warmNote() + '</b></div>';
    if (m.id === 8) {
      lg.innerHTML += '<div class="vx"><div class="vx-b"><button id="ov-t"' + (rend.opt.ocnV ? '' : ' class="on"') + '>🌡 Surface temperature</button><button id="ov-v"' + (rend.opt.ocnV ? ' class="on"' : '') + '>↕ Upwelling & sinking</button></div></div>';
      $('#ov-t').onclick = () => { rend.opt.ocnV = false; syncChips(); }; $('#ov-v').onclick = () => { rend.opt.ocnV = true; syncChips(); };
    }
    if (m.id === 7) {
      lg.innerHTML += '<div class="vx"><div class="vx-m"><span id="vx-lab">Polar vortex</span><div class="vx-bar"><i id="vx-fill"></i></div><b id="vx-val">–</b></div>' +
        '<div class="vx-b"><button id="vx-kill">💥 Collapse it</button><button id="vx-hunt">' + (S.hunt ? '■ Stop search' : '🔎 Find a natural collapse') + '</button></div></div>';
      $('#vx-kill').onclick = collapseVortex; $('#vx-hunt').onclick = () => S.hunt ? stopHunt('Search stopped.') : startHunt();
      vortexMeter();
    }
  }
  /* ── polar vortex: meter, forced collapse, hunt for a natural one ── */
  const HN = ['northern', 'southern'];
  const winterH = () => winterPole() > 0 ? 0 : 1;
  function vortexMeter() {
    const el = $('#vx-val'); if (!el || !S.sim) return;
    const st = S.sim.readStrat(), h = winterH(), v = st[h];
    const lab = v.u < 0 ? 'collapsed' : v.u < 20 ? 'weak' : v.u < 40 ? 'moderate' : 'strong';
    $('#vx-lab').textContent = (h ? 'Southern' : 'Northern') + ' vortex';
    el.textContent = Math.round(v.u) + ' m/s · ' + lab;
    const f = $('#vx-fill'); f.style.width = Math.max(3, Math.min(100, (v.u + 15) / 80 * 100)) + '%'; f.style.background = v.u < 0 ? '#ff5d6c' : v.u < 20 ? '#ffb347' : '#53d6ff';
  }
  function collapseVortex() {
    if (!S.sim) return; const h = winterH();
    S.sim.kick = h + 1; stopHunt();
    setView(6); goTo(h ? -1.3 : 1.3, cam.lon, 2.7); if (S.paused) setSpeed(2);
    post('💥', 'You collapsed the ' + HN[h] + ' polar vortex: the stratosphere over the pole warms by ~40 °C', h ? -1.3 : 1.3);
    if (EV) { EV.vc[h] = true; EV.arm[h] = false; EV.ob[h] = false; EV.vcDay[h] = S.sim.days; }
    const wv = S.sim.readStrat()[h].winter;
    toast(wv < 0.35 ? 'It is close to the equinox, so the effect is weak — collapses do the most damage in midwinter. Try again when the clock says winter.' : 'The westerlies around the pole stall and the polar high stretches into lobes reaching the mid-latitudes. Frigid air pours south along them over the next days — switch to Temperature to watch it spill.', 10000);
  }
  function startHunt() {
    if (!S.sim) return; closeSheets();
    S.hunt = { from: S.sim.days }; setSpeed(8); drawLegend();
    toast('Fast-forwarding until a polar vortex collapses on its own: weather waves from below have to brake it hard enough. This can take a few simulated winters.', 8000);
  }
  function stopHunt(msg) { if (!S.hunt) return; S.hunt = null; drawLegend(); if (msg) toast(msg, 4000); }
  // a collapse counts only once the winter vortex has been established (not while it is still spinning up in autumn)
  function vortexWatch(st) {
    for (let h = 0; h < 2; h++) {
      const v = st[h], lat = h ? -1.3 : 1.3;
      if (v.winter < 0) EV.arm[h] = false; else if (v.u > 25 && v.winter > 0.2) EV.arm[h] = true;
      if (EV.arm[h] && !EV.vc[h] && v.u < 0) {
        EV.vc[h] = true; EV.arm[h] = false; EV.ob[h] = false; EV.vcDay[h] = S.sim.days;
        if (S.hunt) {
          const took = S.sim.days - S.hunt.from; S.hunt = null; setSpeed(0); setView(6); goTo(lat, cam.lon, 2.7);
          post('💥', 'Found one! The ' + HN[h] + ' polar vortex collapsed on its own — a sudden stratospheric warming', lat);
          toast('Found after ' + took.toFixed(0) + ' days: a burst of planetary waves braked the ' + HN[h] + ' vortex until it reversed. Paused here — press play to watch the cold air break out.', 12000);
        } else post('💥', 'The ' + HN[h] + ' polar vortex has collapsed on its own — sudden stratospheric warming over the pole', lat);
      } else if (EV.vc[h] && (v.u > 20 || v.winter < -0.2)) { EV.vc[h] = false; if (v.winter > -0.2) post('🌀', 'The ' + HN[h] + ' polar vortex has rebuilt: ' + Math.round(v.u) + ' m/s', lat); }
    }
  }
  function huntCheck() {
    const st = S.sim.readStrat(), yrs = (S.sim.days - S.hunt.from) / S.yearDays;
    vortexWatch(st); if (!S.hunt) return;
    const h = winterH(); $('#toast').classList.contains('show') || toast('Searching… ' + yrs.toFixed(1) + ' years in · ' + HN[h] + ' vortex ' + Math.round(st[h].u) + ' m/s', 1600);
    if (yrs > 40) stopHunt('No natural collapse in 40 years this time — try 💥 Collapse it, or a new world.');
  }

  /* ── settings ── */
  const closeSheets = except => { ['#panel', '#tour', '#news', '#stations', '#civs', '#msn'].forEach(id => { if (id !== except) $(id).classList.remove('open'); }); };
  const toggleSheet = id => { closeSheets(id); $(id).classList.toggle('open'); };
  $('#gear').onclick = () => toggleSheet('#panel');
  const seg = (id, cb) => { const el = $(id); el.querySelectorAll('button').forEach(b => b.onclick = () => { el.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); cb(b.dataset.v); }); };
  seg('#seg-y', v => { S.yearDays = +v; if (S.sim) { S.sim.opt.yearDays = S.yearDays; } });
  seg('#seg-p', v => { S.partDensity = +v; if (S.ready) { rend.initParticles(Math.round(256 * 128 * S.partDensity)); } });
  const setSpeed = v => { S.speed = v; S.paused = v === 0; if (v !== 8 && S.hunt) { S.hunt = null; drawLegend(); } $('#speedbar').querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.s === v)); };
  S.setSpeed = setSpeed; $('#speedbar').querySelectorAll('button').forEach(b => b.onclick = () => setSpeed(+b.dataset.s)); setSpeed(2);
  $('#exag').oninput = e => { rend.opt.exag = +e.target.value; $('#exag-v').textContent = '×' + e.target.value; };
  $('#newworld').onclick = () => { S.seed = (Math.random() * 1e9) | 0; closeSheets(); load(); };
  // world types: picking one builds a fresh world of that kind (and is remembered on this device)
  const WNOTE = { earth: 'Drifting plates: continents with mountain belts where they collide, trenches and island arcs where oceans dive, ridges where they split.',
    pangaea: 'All the land fused into one supercontinent, ringed by a world ocean. Expect a vast, dry interior.',
    islands: 'Mostly ocean with small continents, volcanic island arcs and hotspot chains.',
    ocean: '95% ocean: only island arcs and volcanic peaks break the surface.',
    dry: 'Land covers most of the planet; the seas are small and inland.',
    twins: 'Two great continents on opposite sides of the planet, each with its own climate and rivers.',
    shattered: 'Many mid-sized continents scattered by fast-breaking plates: long coastlines and narrow seas.',
    volcanic: 'A young, restless world: island arcs and dozens of volcanic hotspot chains rising from the sea.',
    alpine: 'Plates crash together fast: high ranges and plateaus cut by deep river valleys.',
    polar: 'Land gathers at high latitudes around open tropical oceans. Cold, snowy continents.',
    belt: 'A ring of land along the tropics with open polar oceans: jungles, monsoons and deserts.',
    random: 'Each new world picks a type at random. Every world is also a little different: plate count, land share and roughness change with the seed.',
    classic: 'The original noise-based continents.' };
  const WCOMMON = ' Rivers drain every continent to the sea, carving valleys; deep basins hold lakes.';
  function syncWorld() { $('#seg-w').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === S.wtype)); $('#w-note').textContent = (WNOTE[S.wtype] || '') + WCOMMON; }
  $('#seg-w').onclick = e => { const b = e.target.closest('button'); if (!b || b.dataset.v === S.wtype) return; S.wtype = b.dataset.v; try { localStorage.setItem('tessera.world', S.wtype); } catch (er) { } syncWorld(); S.seed = (Math.random() * 1e9) | 0; closeSheets(); load(); };
  syncWorld();
  $('#restart').onclick = () => { if (S.sim) { S.sim.reset(0.75); resetEvents(); ST.list.forEach(s => { s.t = []; s.yr = {}; for (const k in s.d) s.d[k] = []; }); ST.lastT = -1e9; closeSheets(); carbonReset(); civReset(); carbonTick(true); if (CIV.on) civSpawn(spawnCount()); civUpload(true); saveGame('restart'); } };
  $('#seg-y button[data-v="120"]').classList.add('on'); $('#seg-p button[data-v="' + S.partDensity + '"]')?.classList.add('on');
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
  /* ── cinematic mode: letterboxed camera tour, three looks only ── */
  const CINE = S.cine = { on: false, i: 0, k: 0 };
  const CLOOKS = [{ m: 0, name: 'The living planet' }, { m: 1, name: 'Air temperature' }, { m: 8, name: 'Sea temperature' }];
    function cineStart() {
    if (!S.ready) return;
    CINE.on = true; CINE.prev = { opt: Object.assign({}, rend.opt), dist: cam.dist, lat: cam.lat, lon: cam.lon };
    closeSheets(); $('#probe').hidden = true; S.probe = null; setTool('look'); S.hunt = null;
    document.body.classList.add('cine'); if (S.paused || S.speed < 2) setSpeed(2);
    cam.auto = false; cam.goto = null; $('#cine-hint').style.opacity = 1; setTimeout(() => { $('#cine-hint').style.opacity = 0; }, 3500);
    cineLock(); cineShot(performance.now());
  }
  // keep the phone screen on while the film plays (where the browser allows it)
  function cineLock() { try { if (navigator.wakeLock && !CINE.lock) navigator.wakeLock.request('screen').then(l => { CINE.lock = l; l.addEventListener('release', () => { CINE.lock = null; }); }).catch(() => {}); } catch (e) { } }
  document.addEventListener('visibilitychange', () => { if (CINE.on && document.visibilityState === 'visible') { cineLock(); CINE.shot && (CINE.shot.t0 = performance.now()); } });
  function cineStop() {
    if (!CINE.on) return; CINE.on = false; document.body.classList.remove('cine');
    if (CINE.lock) { CINE.lock.release().catch(() => {}); CINE.lock = null; }
    cam.tgt = null; cam.up = null; Object.assign(rend.opt, CINE.prev.opt); cam.dist = CINE.prev.dist; cam.lat = Math.max(-1.45, Math.min(1.45, cam.lat)); cam.vlat = cam.vlon = 0;
    $('#cine-fade').style.opacity = 0; syncChips();
  }
  // every shot is drawn fresh: a random look (never the same twice in a row), a random kind of camera move,
  // random length, height, speed and heading, and a target that is often something worth seeing
  const CKINDS = ['orbit', 'glide', 'horizon', 'pole', 'rise', 'dive', 'sweep', 'drift'];
  const rr = (a, b) => a + Math.random() * (b - a), pickOther = (n, last) => { let k; do { k = (Math.random() * n) | 0; } while (n > 1 && k === last); return k; };
  function cineTarget(look) {
    const sim = S.sim, m = sim.mesh, N = m.N;
    if (Math.random() < 0.3) return [rr(-1.1, 1.1), rr(0, 6.283)];           // sometimes just somewhere
    const c = sim.cur, Sx = sim.readTex(sim.S[c]), Ax = look === 1 ? sim.readTex(sim.A[c]) : null, Ox = look === 8 ? sim.readTex(sim.Ocur) : null;
    const tA = i => 0.4 * Sx[i*4] + 0.6 * (Ax[i*4] + 14), mode = (Math.random() * 3) | 0;
    let best = 0, bs = -1e9;
    for (let n = 0; n < 700; n++) {
      const i = (Math.random() * N) | 0, land = sim.terr.elev[i] > 0; let sc = Math.random();
      if (look === 1) { const nb = m.nbr; let g = 0; for (let k = 0; k < 3; k++) g = Math.max(g, Math.abs(tA(i) - tA(nb[i*3+k])));
        sc += mode === 0 ? g : mode === 1 ? (tA(i) - 290) / 6 : (250 - tA(i)) / 6; }                                  // a front, a hot spot or a cold pool
      else if (look === 8) { if (land) continue; const sp = Math.hypot(Ox[i*4], Ox[i*4+1], Ox[i*4+2]), ice = Sx[i*4+3];
        sc += mode === 0 ? sp * 8 : mode === 1 ? (ice > 5 && ice < 120 ? 3 : 0) : (Sx[i*4] - 295) / 3; }               // a fast current, an ice edge or warm water
      else { if (!land && Math.random() < 0.85) continue; const snow = Sx[i*4+3]; sc += mode === 0 ? (snow > 2 && snow < 150 ? 2 : 0) : mode === 1 ? sim.terr.elev[i] / 1500 : 0; }   // a snow line, mountains, or anywhere
      if (sc > bs) { bs = sc; best = i; }
    }
    return [Math.asin(m.pos[best*3+2]), Math.atan2(m.pos[best*3+1], m.pos[best*3])];
  }
  function cineShot(now) {
    const li = pickOther(CLOOKS.length, CINE.lastLook), look = CLOOKS[li]; CINE.lastLook = li; CINE.k++;
    const ki = pickOther(CKINDS.length, CINE.lastKind), kind = CKINDS[ki]; CINE.lastKind = ki;
    rend.opt.mode = look.m; for (const [k] of LAYERS) rend.opt[k] = false; rend.opt.winds = true; rend.opt.ocnV = false; syncChips();
    let [tl, tn] = cineTarget(look.m); tl = Math.max(-1.25, Math.min(1.25, tl));
    const dir = Math.random() < 0.5 ? -1 : 1, sp = rr(0.75, 1.35), sh = { kind, t0: now, dur: rr(9000, 16000), look, dir };
    if (kind === 'orbit') Object.assign(sh, { d0: rr(2.6, 3.2), d1: rr(2.1, 2.5), dlat: rr(-0.3, 0.3), dlon: 0.55 * dir * sp });
    if (kind === 'glide') Object.assign(sh, { d0: rr(1.6, 1.85), d1: rr(1.5, 1.7), dlat: rr(0.15, 0.4) * dir, dlon: rr(0.2, 0.4) * sp, ahead: rr(0.15, 0.3) });
    if (kind === 'horizon') Object.assign(sh, { d0: rr(1.17, 1.26), d1: rr(1.15, 1.22), dlat: rr(-0.08, 0.08), dlon: 0.32 * dir * sp, ahead: rr(0.3, 0.42) });
    if (kind === 'pole') { const ns = Math.random() < 0.5 ? 1 : -1; tl = rr(0.9, 1.15) * ns; Object.assign(sh, { d0: rr(2.1, 2.5), d1: rr(1.8, 2.0), dlat: 0.25 * ns, dlon: 0.8 * dir * sp }); }
    if (kind === 'rise') Object.assign(sh, { d0: 1.2, d1: rr(2.4, 3.0), dlat: rr(-0.2, 0.2), dlon: 0.3 * dir * sp, ahead: 0.38, ahead1: 0 });     // lift off the surface into orbit
    if (kind === 'dive') Object.assign(sh, { d0: rr(2.6, 3.0), d1: 1.22, dlat: rr(-0.2, 0.2), dlon: 0.3 * dir * sp, ahead: 0, ahead1: 0.36 });   // fall from orbit to the horizon
    if (kind === 'sweep') Object.assign(sh, { d0: rr(1.9, 2.2), d1: rr(1.9, 2.2), dlat: rr(-0.25, 0.25), dlon: rr(1.1, 1.5) * dir, ahead: rr(0.05, 0.15) });   // a fast pass along a latitude
    if (kind === 'drift') Object.assign(sh, { d0: rr(1.35, 1.5), d1: rr(1.3, 1.45), dlat: rr(-0.06, 0.06), dlon: 0.08 * dir, ahead: rr(0.1, 0.2) });   // nearly still: watch the weather move
    // centre the move on the target
    sh.lat0 = Math.max(-1.35, Math.min(1.35, tl - sh.dlat / 2)); sh.lon0 = tn - sh.dlon / 2;
    if (sh.ahead || sh.ahead1) { const a = Math.max(sh.ahead || 0, sh.ahead1 || 0) * 0.5, hd = Math.atan2(sh.dlat, sh.dlon * Math.cos(tl)); sh.lat0 -= a * Math.sin(hd); sh.lon0 -= a * Math.cos(hd) / Math.max(Math.cos(tl), 0.3); }
    CINE.shot = sh; tagEl().classList.remove('show');
    const cap = $('#cine-cap'); cap.classList.remove('show');
    cap.querySelector('b').textContent = look.name; { const c = clockText(); cap.querySelector('span').textContent = c.date + ' · ' + c.sub; }
    clearTimeout(CINE.t1); clearTimeout(CINE.t2);
    CINE.t1 = setTimeout(() => { if (CINE.on) cap.classList.add('show'); }, 900); CINE.t2 = setTimeout(() => cap.classList.remove('show'), sh.dur - 2600);
    $('#cine-fade').style.opacity = 0;
  }
  /* data callout: one visible cell per shot, pinned on screen, its numbers live */
  const tagEl = () => $('#cine-tag');
  function cinePick(sh) {
    const sim = S.sim, c = sim.cur, m = sim.mesh, Sx = sim.readTex(sim.S[c]), Ax = sim.readTex(sim.A[c]), look = sh.look.m;
    const tAir = i => 0.4 * Sx[i*4] + 0.6 * (Ax[i*4] + 14) - 273.15;
    let best = -1, bs = -1e9; const want = Math.random() < 0.5 ? 1 : 0;          // alternate: the warmest / coldest spot in frame
    for (let n = 0; n < 900; n++) {
      const i = (Math.random() * m.N) | 0, p = [m.pos[i*3], m.pos[i*3+1], m.pos[i*3+2]], q = project(p, 1.02);
      if (!q.vis || q.x < 24 || q.x > 76 || q.y < 26 || q.y > 66) continue;
      const land = sim.terr.elev[i] > 0; let sc;
      if (look === 1) sc = (want ? tAir(i) : -tAir(i));
      else if (look === 8) { if (land) continue; sc = Sx[i*4+3] > 5 ? 5 + Math.random() : (want ? Sx[i*4] : -Sx[i*4]) / 10; }
      else { if (!land) continue; const snow = Sx[i*4+3]; sc = (snow > 2 && snow < 200 ? 1.5 : 0) + Math.random() * 4; }   // land, snow edges are fun
      sc -= Math.hypot(q.x - 50, q.y - 46) * 0.02;        // mild preference for the middle of the frame
      if (sc > bs) { bs = sc; best = i; }
    }
    return best;
  }
  function cineTagText(sh) {
    const sim = S.sim, i = sh.cell, snap = sim.cellSnap(i), { A, E } = snap, Sg = snap.S;
    const m = sim.mesh, elev = sim.terr.elev[i], land = elev > 0, la = Math.asin(m.pos[i*3+2]), lo = Math.atan2(m.pos[i*3+1], m.pos[i*3]);
    const air = 0.4 * Sg[0] + 0.6 * (A[0] + 14) - 273.15, snowc = land ? Math.min(1, Math.max(0, (Sg[3] - 2) / 38)) : 0, ice = land ? 0 : Math.min(1, Math.max(0, Sg[3] / 35));
    const name = biomeName(land, E[0], E[1], E[2], elev, snowc, ice), t = v => (v >= 0 ? '' : '−') + Math.abs(v).toFixed(1) + ' °C';
    const where2 = Math.abs(la / D2R).toFixed(0) + '°' + (la >= 0 ? 'N' : 'S') + ' ' + Math.abs(lo / D2R).toFixed(0) + '°' + (lo >= 0 ? 'E' : 'W');
    let big, rows;
    if (sh.look.m === 1) { big = t(air); rows = [name + ' · ' + where2, 'air near the ground']; }
    else if (sh.look.m === 8) { big = t(Sg[0] - 273.15); rows = ['sea surface · ' + where2, Sg[3] > 5 ? 'sea ice ' + (Sg[3] / 100).toFixed(2) + ' m thick' : (elev < -3500 ? 'deep ocean' : 'open water')]; }
    else { big = name; rows = [t(air) + ' · ' + where2, land ? (Sg[3] < 1 ? 'no snow' : 'snow ' + Math.round(100 * snowc) + '% · ' + Math.round(Sg[3]) + ' mm deep') : (Sg[3] > 5 ? 'sea ice ' + (Sg[3] / 100).toFixed(2) + ' m' : 'open water')]; }
    return '<b>' + big + '</b>' + rows.map(r => '<span>' + r + '</span>').join('');
  }
  function cineTag(now, sh, u) {
    const el = tagEl();
    if (!sh.cell && now - sh.t0 > 1400) { sh.cell = cinePick(sh); if (sh.cell < 0) sh.cell = null; sh.tagT = 0; }
    if (!sh.cell) { el.classList.remove('show'); return; }
    const m = S.sim.mesh, i = sh.cell, q = project([m.pos[i*3], m.pos[i*3+1], m.pos[i*3+2]], 1.02);
    if (!q.vis || q.x < 6 || q.x > 94 || q.y < 20 || q.y > 72 || u > (sh.dur - 1600) / sh.dur) { el.classList.remove('show'); return; }
    if (now - sh.tagT > 1000) { sh.tagT = now; el.querySelector('.tx').innerHTML = cineTagText(sh); }
    el.style.left = q.x + '%'; el.style.top = q.y + '%'; el.classList.toggle('left', q.x > 58); el.classList.add('show');
  }
  function cineUpdate(now) {
    const sh = CINE.shot; let u = (now - sh.t0) / sh.dur;
    if (u >= 1) { cineShot(now); return cineUpdate(now); }
    try { cineTag(now, sh, u); } catch (e) { console.error(e); }
    if (u > (sh.dur - 900) / sh.dur) $('#cine-fade').style.opacity = 1;
    const e = u * u * (3 - 2 * u), lat = sh.lat0 + sh.dlat * e, lon = sh.lon0 + sh.dlon * u, d = sh.d0 + (sh.d1 - sh.d0) * e;
    cam.lat = lat; cam.lon = lon; cam.dist = d;
    const amax = Math.max(sh.ahead || 0, sh.ahead1 || 0);
    if (amax > 0) {
      // look at a point ahead along the direction of travel (an oblique, horizon-revealing shot); rise/dive blend
      // between that and looking straight down, turning "up" from the sky to the heading so the view never flips
      const w = sh.ahead1 !== undefined ? (sh.ahead + (sh.ahead1 - sh.ahead) * e) / amax : 1;
      const hd = Math.atan2(sh.dlat, sh.dlon * Math.cos(lat)), cl = Math.cos(lat), sl = Math.sin(lat), co = Math.cos(lon), so = Math.sin(lon);
      const tl = lat + amax * Math.sin(hd), tn = lon + amax * Math.cos(hd) / Math.max(cl, 0.2);
      const rad = [cl * co, cl * so, sl], hv = [Math.sin(hd) * -sl * co - Math.cos(hd) * so, Math.sin(hd) * -sl * so + Math.cos(hd) * co, Math.sin(hd) * cl];
      cam.tgt = [Math.cos(tl) * Math.cos(tn) * w, Math.cos(tl) * Math.sin(tn) * w, Math.sin(tl) * w];
      const up = rad.map((r, j) => r * w + hv[j] * (1 - w) + 1e-4), ul = Math.hypot(...up); cam.up = up.map(x => x / ul);
    } else { cam.tgt = null; cam.up = null; }
  }
  window.addEventListener('pointerdown', ev => { if (CINE.on) { ev.stopPropagation(); ev.preventDefault(); cineStop(); } }, true);
  window.addEventListener('keydown', ev => { if (CINE.on && (ev.key === 'Escape' || ev.key === ' ')) cineStop(); });
  const SCENES = [
    { t: '🎬 Cinematic mode', d: 'Sit back: slow letterboxed fly-bys of the living planet, its air temperature and its seas. Tap to leave.', run: () => cineStart() },
    { t: 'Trade winds & westerlies', d: 'The planet’s steady wind belts: easterly trades near the equator, westerlies further out.', run: () => { setView(1); goTo(0.35, cam.lon, 3.0); toast('Trade winds blow from the east toward the equator; the westerlies sweep the mid-latitudes, waving as weather systems pass.', 8000); } },
    { t: 'Polar vortex & jet stream', d: 'The cold, spinning cap over the winter pole and the jet circling it.', run: () => { setView(6); goTo(winterPole(), cam.lon, 2.7); toast(DESC[7], 7000); } },
    { t: 'Collapse the polar vortex', d: 'Trigger a sudden stratospheric warming over the winter pole and watch the cold air escape.', run: () => collapseVortex() },
    { t: 'Hunt for a natural collapse', d: 'Fast-forward until the polar vortex collapses on its own.', run: () => { setView(6); startHunt(); } },
    { t: 'Fronts and the storm track', d: 'Where warm and cold air collide: cold fronts blue, warm fronts red.', run: () => { setView(2); goTo(winterPole() * 0.62, cam.lon, 2.6); toast('Blue lines are cold fronts pushing into warm air; red are warm fronts. Weather systems ride along them.', 7000); } },
    { t: 'The tropical rain belt', d: 'Watch the rain band drift north and south with the seasons.', run: () => { setView(4); goTo(0.05, cam.lon, 3.0); setSpeed(8); toast('Rain follows the sun: the belt moves toward the summer hemisphere.', 7000); } },
    { t: 'A year in fast-forward', d: 'Snow, sea ice and vegetation breathing with the seasons.', run: () => { setView(0); goTo(0.5, cam.lon, 3.4); setSpeed(8); cam.auto = true; $('#lock').classList.add('on'); toast('Watch the snow line and sea ice advance and retreat as the year turns.', 7000); } },
    { t: '🌋 Erupt a volcano', d: 'Tap anywhere to blow a volcano. Its sulfur veil drifts on the jet stream and dims the sun for weeks.', run: () => { setView(0); setTool('volcano'); toast('Tap a spot on the globe to erupt', 5000); } },
    { t: 'Paint your own weather', d: 'Drop a big low or high onto the map and watch the winds react.', run: () => { setView(3); setTool('storm'); toast('Drag to paint a low. Let go and watch the winds swing around it.', 7000); } },
  ];
  $('#tour-list').innerHTML = SCENES.map((c, i) => '<button class="tcard" data-i="' + i + '"><b>' + c.t + '</b><span>' + c.d + '</span></button>').join('');
  $('#tour-list').onclick = e => { const b = e.target.closest('.tcard'); if (!b || !S.ready) return; closeSheets(); if (S.paused) setSpeed(2); setTool('look'); SCENES[+b.dataset.i].run(); };
  $('#tourbtn').onclick = () => toggleSheet('#tour');

  /* ── weather brush ── */
  const TOOLS = [['look', '✕ Done'], ['storm', '🌀 Low'], ['high', '☀ High'], ['heat', '🔥 Heat'], ['cold', '❄ Cold'], ['wet', '💧 Moisture'], ['volcano', '🌋 Volcano']];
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
  const brushRad = () => 0.11 + 0.04 * (cam.dist - 1);
  function showRing(cx, cy) {
    const r = canvas.getBoundingClientRect(), pxR = brushRad() * r.height / (2 * Math.tan(rend.fov / 2) * Math.max(cam.dist - 1, 0.15));
    ring.style.display = 'block'; ring.style.left = (cx - r.left) + 'px'; ring.style.top = (cy - r.top) + 'px'; ring.style.width = ring.style.height = (2 * pxR) + 'px';
  }
  function hideRing() { ring.style.display = 'none'; }
  setTool('look');
  function paint(cx, cy) {
    if (!S.ready) return; showRing(cx, cy);
    const { e, d } = rayDir(cx, cy), b = e[0]*d[0] + e[1]*d[1] + e[2]*d[2], c = e[0]**2 + e[1]**2 + e[2]**2 - 1.0, disc = b*b - c; if (disc < 0) return;
    const t = -b - Math.sqrt(disc), h = [e[0] + d[0]*t, e[1] + d[1]*t, e[2] + d[2]*t], l = Math.hypot(...h), v = TOOLVAL[S.tool];
    if (S.tool === 'volcano') return erupt(h.map(x => x / l));
    if (!v) return;
    S.sim.pk = [h[0] / l, h[1] / l, h[2] / l, brushRad() * 0.7, v[0], v[1], v[2], 0];
    if (S.paused) { S.sim.step(); S.sim.diag(); rend.colorPass(); }
  }

  /* ── volcano: one big eruption per tap; the sulfate veil is a GPU tracer that dims sunlight ── */
  function erupt(p) {
    if (S.sim.volc || performance.now() - (S.eruptT || 0) < 1200) return;
    S.eruptT = performance.now(); S.sim.erupt(p); hideRing();
    const lat = Math.asin(p[2]), lon = Math.atan2(p[1], p[0]);
    EV.volc = { day: S.sim.days, lat, lon, peak: 0, said: {} };
    post('🌋', 'Eruption at ' + where(lat, lon) + ': a column of ash and sulfur shoots into the upper air', lat, lon, true);
    if (S.paused || S.speed < 2) setSpeed(2);
    setTool('look'); if (rend.opt.mode !== 0) setView(0);
    toast('The plume rides the upper winds. Over the next weeks the veil spreads and dims the sunlight — try the Temperature view.', 7000);
  }
  function volcWatch() {
    const v = EV.volc; if (!v || S.sim.days - (v.scan || -9) < 2) return; v.scan = S.sim.days;
    const sim = S.sim, A = sim.readTex(sim.Aer), m = sim.mesh; let tot = 0, cov = 0, mx = 0;
    for (let i = 0; i < m.N; i++) { const a = A[i * 4]; tot += a * m.area[i]; if (a > 0.05) cov += m.area[i]; if (a > mx) mx = a; }
    const area = 4 * Math.PI, pct = 100 * cov / area, mean = tot / area; v.peak = Math.max(v.peak, mean);
    const days = (sim.days - v.day).toFixed(0), say = (k, icon, t) => { if (!v.said[k]) { v.said[k] = 1; post(icon, t, v.lat, v.lon); } };
    if (pct > 8) say('a', '🌫️', 'The volcanic veil now shades ' + pct.toFixed(0) + '% of the planet, ' + days + ' days after the eruption');
    if (pct > 25) say('b', '🌫️', 'Volcanic haze has spread over ' + pct.toFixed(0) + '% of the globe; under the thickest part sunlight is down ' + Math.round(100 * (1 - Math.exp(-0.8 * mx))) + '%');
    if (v.peak > 0 && mean < 0.12 * v.peak && sim.days - v.day > 15) { say('c', '☀️', 'The volcanic veil has mostly settled out, ' + days + ' days on: the sun is back to full strength'); EV.volc = null; }
  }

  /* ── events: records, seasons, ice, snow, polar vortex ── */
  const D2R = Math.PI / 180, unit = (lat, lon) => [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
  let EV, hlList = [];
  function resetEvents() { EV = { rec: { hot: 40, cold: -45, jet: 70 }, cool: {}, news: [], season: null, scanDay: -1, trend: {}, vc: [false, false], arm: [false, false], ob: [false, false], vcDay: [0, 0] }; hlList = []; renderNews(); $('#ticker').classList.remove('show'); }
  const where = (lat, lon, land) => Math.abs(lat / D2R).toFixed(0) + '°' + (lat >= 0 ? 'N' : 'S') + ' ' + Math.abs(lon / D2R).toFixed(0) + '°' + (lon >= 0 ? 'E' : 'W') + (land === undefined ? '' : land ? ', inland' : ', at sea');
  function post(icon, text, lat, lon, big) {
    const ev = { icon, text, lat, lon, day: S.sim.days }; EV.news.unshift(ev); if (EV.news.length > 30) EV.news.pop();
    const t = $('#ticker'); $('#tk-icon').textContent = icon; $('#tk-text').textContent = text; $('#tk-day').textContent = 'day ' + ev.day.toFixed(0);
    t.dataset.i = 0; t.classList.add('show'); t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash');
    $('#newsbtn').textContent = EV.news.length; renderNews();
    try { msnPost(icon, text); } catch (e) { console.error(e); }
  }
  function renderNews() {
    const L = $('#news-list'); if (!L || !EV) return;
    L.innerHTML = EV.news.length ? EV.news.map((e, i) => '<button class="tcard" data-i="' + i + '"><b>' + e.icon + ' ' + e.text + '</b><span>Day ' + e.day.toFixed(1) + (e.lat !== undefined ? (e.lon !== undefined ? ' · ' + where(e.lat, e.lon) : '') + ' · tap to look' : '') + '</span></button>').join('') : '<p class="empty">Nothing yet — seasons, records, sea ice, snow and the polar vortex will show up here.</p>';
  }
  function flyToEvent(e) { if (!e || e.lat === undefined) return; const lon = e.lon === undefined ? cam.lon : e.lon; goTo(e.lat, lon, e.lon === undefined ? 3.0 : 2.4); if (e.lon !== undefined) S.focus = { p: unit(e.lat, lon), t: performance.now() }; }
  $('#tk-text').onclick = $('#tk-icon').onclick = () => flyToEvent(EV.news[0]);
  $('#newsbtn').onclick = () => toggleSheet('#news');
  $('#news-list').onclick = e => { const b = e.target.closest('.tcard'); if (!b) return; closeSheets(); flyToEvent(EV.news[+b.dataset.i]); };
  function cooled(k, days) { const t = EV.cool[k]; if (t !== undefined && S.sim.days - t < days) return false; EV.cool[k] = S.sim.days; return true; }

  function scanEvents() {
    volcWatch();
    const sim = S.sim, day = sim.days, { a, b, GW, GH } = rend.sample();
    const latOf = j => ((j + .5) / GH - .5) * Math.PI, lonOf = i => ((i + .5) / GW - .5) * 2 * Math.PI;
    // big highs and lows (wide search window: only planetary-scale systems)
    const lows = [], highs = [];
    for (let j = 4; j < GH - 4; j++) {
      const lat = latOf(j); if (Math.abs(lat) > 1.3) continue;
      const rx = Math.min(GW / 2 - 1, Math.round(7 / Math.max(Math.cos(lat), 0.3)));
      for (let i = 0; i < GW; i++) {
        const v = a[(j * GW + i) * 4]; if (v > 1005 && v < 1019) continue;
        let mx = true, mn = true;
        for (let dj = -6; dj <= 6 && (mx || mn); dj++) { const jj = j + dj; if (jj < 0 || jj >= GH) continue;
          for (let di = -rx; di <= rx; di++) { const w = a[(jj * GW + (i + di + GW) % GW) * 4]; if (w > v) mx = false; if (w < v) mn = false; if (!mx && !mn) break; } }
        if (mn && v <= 1005) lows.push({ p: v, u: unit(lat, lonOf(i)) }); else if (mx && v >= 1019) highs.push({ p: v, u: unit(lat, lonOf(i)) });
      }
    }
    hlList = [];
    if (rend.opt.hl) {
      const pick = (arr, k) => arr.sort((x, y) => k === 'H' ? y.p - x.p : x.p - y.p).forEach(o => { if (hlList.length < 12 && hlList.every(q => dot(q.p, o.u) < 0.85)) hlList.push({ k, v: o.p, p: o.u }); });
      pick(lows, 'L'); pick(highs, 'H');
    }
    if (day < 2) { EV.season = null; }
    // planetary diagnostics
    let snowN = 0, landN = 0, iceN = 0, iceS = 0, ocN = 0, ocS = 0, rainW = 0, rainLat = 0, vxN = 0, vnN = 0, vxS = 0, vnS = 0;
    let hot = { v: -99 }, cold = { v: 99 }, jet = { v: 0 }; const cm = [{ v: 99 }, { v: 99 }];
    for (let j = 0; j < GH; j++) {
      const lat = latOf(j), cw = Math.cos(lat);
      for (let i = 0; i < GW; i++) {
        const k = (j * GW + i) * 4, land = b[k + 1] > 0, T = a[k + 1], pr = a[k + 3], lon = lonOf(i);
        if (land && lat > 0.35) { landN += cw; if (b[k + 2] > 10) snowN += cw; }
        if (!land && lat > 0.6) { ocN += cw; if (b[k + 2] > 20) iceN += cw; }
        if (!land && lat < -0.6) { ocS += cw; if (b[k + 2] > 20) iceS += cw; }
        if (Math.abs(lat) < 0.45) { rainW += pr * cw; rainLat += pr * cw * lat; }
        if (lat > 0.96 && lat < 1.22) { vxN += b[k] * cw; vnN += cw; } if (lat < -0.96 && lat > -1.22) { vxS += b[k] * cw; vnS += cw; }
        if (land && Math.abs(lat) > 0.6 && Math.abs(lat) < 0.96) { const hh = lat > 0 ? 0 : 1; if (T < cm[hh].v) cm[hh] = { v: T, lat, lon }; }
        if (land && T > hot.v) hot = { v: T, lat, lon }; if (land && T < cold.v) cold = { v: T, lat, lon };
        if (b[k] > jet.v && Math.abs(lat) < 1.3) jet = { v: b[k], lat, lon };
      }
    }
    const M = { snow: snowN / Math.max(landN, 1e-6), iceN: iceN / Math.max(ocN, 1e-6), iceS: iceS / Math.max(ocS, 1e-6), itcz: rainLat / Math.max(rainW, 1e-6) / D2R, vN: vxN / Math.max(vnN, 1e-6), vS: vxS / Math.max(vnS, 1e-6) };
    const pct = x => Math.round(x * 100) + '%';
    if (day > 4) {
      if (hot.v > EV.rec.hot && cooled('hot', 6)) { EV.rec.hot = hot.v + 1; post('🔥', 'Heat record: ' + hot.v.toFixed(1) + ' °C at ' + where(hot.lat, hot.lon), hot.lat, hot.lon); }
      if (cold.v < EV.rec.cold && cooled('cold', 6)) { EV.rec.cold = cold.v - 1; post('🥶', 'Cold record: ' + cold.v.toFixed(1) + ' °C at ' + where(cold.lat, cold.lon), cold.lat, cold.lon); }
      if (jet.v > EV.rec.jet && cooled('jet', 8)) { EV.rec.jet = jet.v + 5; post('💨', 'Jet stream peaks at ' + Math.round(jet.v) + ' m/s (' + Math.round(jet.v * 3.6) + ' km/h) near ' + where(jet.lat, jet.lon), jet.lat, jet.lon); }
      // turning points of slow planetary quantities
      const turn = (key, v, minSwing, upMsg, downMsg, lat) => {
        const t = EV.trend[key] || (EV.trend[key] = { hi: v, lo: v, dir: 0 });
        if (v > t.hi) t.hi = v; if (v < t.lo) t.lo = v;
        if (t.dir >= 0 && v < t.hi - minSwing) { if (t.dir === 1 && upMsg) post(upMsg[0], upMsg[1](t.hi), lat); t.dir = -1; t.lo = v; }
        else if (t.dir <= 0 && v > t.lo + minSwing) { if (t.dir === -1 && downMsg) post(downMsg[0], downMsg[1](t.lo), lat); t.dir = 1; t.hi = v; }
      };
      turn('snow', M.snow, 0.06, ['❄️', v => 'Northern snow cover peaks: ' + pct(v) + ' of the land'], ['🌱', v => 'Northern snow cover bottoms out at ' + pct(v) + ' — the melt is over'], 1.0);
      turn('iceN', M.iceN, 0.08, ['🧊', v => 'Arctic sea ice reaches its maximum: ' + pct(v) + ' of the polar ocean'], ['🌊', v => 'Arctic sea ice hits its minimum: ' + pct(v)], 1.35);
      turn('iceS', M.iceS, 0.08, ['🧊', v => 'Antarctic sea ice reaches its maximum: ' + pct(v) + ' of the southern ocean'], ['🌊', v => 'Antarctic sea ice hits its minimum: ' + pct(v)], -1.15);
      turn('vN', M.vN, 4, ['🌀', v => 'Northern polar vortex at full strength: ' + Math.round(v) + ' m/s winds circle the pole'], null, 1.35);
      turn('vS', M.vS, 4, ['🌀', v => 'Southern polar vortex at full strength: ' + Math.round(v) + ' m/s winds circle the pole'], null, -1.35);
      if (EV.itcz !== undefined && Math.sign(M.itcz) !== Math.sign(EV.itcz) && Math.abs(M.itcz) > 0.8 && cooled('itcz', 10)) post('🌧', 'The tropical rain belt crosses the equator, heading ' + (M.itcz > 0 ? 'north' : 'south'), 0.02);
      if (Math.abs(M.itcz) > 0.8) EV.itcz = M.itcz;
    }
    // stratospheric vortex collapse / recovery
    vortexWatch(sim.readStrat()); vortexMeter();
    for (let h = 0; h < 2; h++) if (EV.vc[h] && !EV.ob[h] && day - EV.vcDay[h] > 3 && cm[h].v < 99) {
      EV.ob[h] = true; post('🥶', (h ? 'Antarctic' : 'Arctic') + ' air spills out of the broken vortex: ' + cm[h].v.toFixed(0) + ' °C at ' + where(cm[h].lat, cm[h].lon), cm[h].lat, cm[h].lon);
    }
    // seasons
    const ph = ((day / S.yearDays + sim.opt.startPhase) % 1 + 1) % 1, q = Math.floor(((ph - 0.75 + 1) % 1) * 4 + 1e-6);
    if (EV.season !== null && q !== EV.season) post(['❄️', '🌱', '☀️', '🍂'][q], ['Northern winter solstice — the north pole is in polar night', 'Spring equinox — day and night are equal everywhere', 'Northern summer solstice — the sun stands over the northern tropic', 'Autumn equinox — the north turns toward winter'][q]);
    EV.season = q; EV.M = M;
  }
  const hlEls = []; for (let i = 0; i < 18; i++) { const d = document.createElement('div'); d.className = 'hl'; d.style.display = 'none'; $('#hud').appendChild(d); hlEls.push(d); }
  function project(p, r) {
    const V = rend.VP, x = p[0]*r, y = p[1]*r, z = p[2]*r, cw = V[3]*x + V[7]*y + V[11]*z + V[15], e = rend.eye;
    const vis = dot(p, e) > 1.0 + 0.04 && cw > 0;
    return { vis, x: ((V[0]*x + V[4]*y + V[8]*z + V[12]) / cw * .5 + .5) * 100, y: (1 - ((V[1]*x + V[5]*y + V[9]*z + V[13]) / cw * .5 + .5)) * 100 };
  }
  function placeHL() {
    hlEls.forEach((el, i) => {
      const o = S.ready ? hlList[i] : null; if (!o) { el.style.display = 'none'; return; }
      const q = project(o.p, 1.03); if (!q.vis) { el.style.display = 'none'; return; }
      const cls = 'hl ' + o.k, html = o.k + '<small>' + Math.round(o.v) + '</small>';
      if (el.className !== cls) el.className = cls; if (el._h !== html) { el.innerHTML = html; el._h = html; }
      el.style.display = 'block'; el.style.left = q.x + '%'; el.style.top = q.y + '%';
    });
  }
  resetEvents();
  setView(0, false, true);

  function clockText() {
    const sim = S.sim, yd = S.yearDays, ph = ((sim.days / yd + sim.opt.startPhase) % 1 + 1) % 1;
    let doy = Math.floor(((ph - 0.75) * 365 + 355 + 365) % 365), mi = 0; while (mi < 11 && doy >= MD[mi]) { doy -= MD[mi]; mi++; }
    const decl = Math.sin(ph * 2 * Math.PI) * 23.44, yr = Math.floor((sim.days / yd) + 1e-9) + 1;
    const nseason = decl > 12 ? 'summer' : decl < -12 ? 'winter' : ((ph > 0.75 || ph < 0.25) ? 'spring' : 'autumn');
    return { date: MONTHS[mi] + ' ' + (doy + 1), sub: 'Year ' + yr + ' · day ' + sim.days.toFixed(0) + ' · ' + ['winter', 'spring', 'summer', 'autumn'][Math.floor(((mi + 1) % 12) / 3)] + ' in the north' };
  }

  /* ══════════ Carbon cycle ══════════
     One global CO2 level (ppm) with a resting point near 280 ppm when nobody burns anything:
       dC/dt = civilisations − d(plant store)/dt − ocean water − algae
     plant store ∝ mean vegetation cover (farms and cities replace forest), slightly fertilised by CO2: growing
     forests take CO2 up, shrinking ones release it, steady ones are neutral.
     the sea pulls the air toward C_eq: warmer water holds less (+4%/K), algae (100% at 5–24 °C, 10% less per degree
     outside, none under ice) pump carbon down and lower it; the deep ocean leaks swallowed carbon back over ~5 years.
     Greenhouse push = 3 K per doubling; snow/ice albedo and the rest of the climate respond on their own. */
  const CO2_0 = 280, S0C = 0, K_OCN = 1 / 300, LAND_C = 250;      // LAND_C: ppm of CO2 held by plants per unit of mean vegetation cover
  const smt = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const algaeJS = (c, iceCm) => iceCm > 5 ? 0 : Math.max(0, 1 - 0.1 * Math.ceil(Math.max(5 - c, 0) + Math.max(c - 24, 0) - 1e-4));
  let CB;
  let ENSO = { T: 0, h: 0, phase: null, sim: null, lastD: -1, mn: 0, mx: 0, lon: 0, since: 0 };
  let WARM = { start: null, sum: null, n: null, lastM: -1, upT: 0, N: 0 };
  function warmTick() {
    const sim = S.sim; if (!sim) return; const Y = S.yearDays, N = sim.mesh.N, yr = sim.days / Y, mAbs = Math.floor(yr * 12);
    if (!WARM.sum || WARM.N !== N) { WARM = { start: null, sum: [], n: new Array(12).fill(0), lastM: mAbs, upT: 0, N }; for (let k = 0; k < 12; k++) WARM.sum.push(new Float32Array(N)); }
    if (mAbs !== WARM.lastM) {
      const done = (mAbs + 11) % 12, y = Math.floor(yr - 1 / 24); WARM.lastM = mAbs;              // the month that just ended
      if (WARM.start === null) WARM.start = Math.max(2, y);
      if (y === WARM.start + 3 && WARM.n.every(x => x > 0) && !WARM.told) { WARM.told = 1; post('🌡️', 'The planet now knows its normal climate: the Warming view shows where it runs hot or cold'); }
      if (y >= WARM.start && y < WARM.start + 3) { const V = sim.readTex(sim.V[sim.ce]), sm = WARM.sum[done], n = WARM.n[done]; for (let i = 0; i < N; i++) sm[i] = (sm[i] * n + V[i*4+2]) / (n + 1); WARM.n[done] = n + 1; WARM.upT = 0; }
    }
    if (rend.opt.mode !== 10) return; const now = performance.now(); if (now - WARM.upT < 400) return; WARM.upT = now;
    const ready = WARM.n.every(x => x > 0), out = new Float32Array(sim.W * sim.H * 4); if (ready !== WARM.rd) { WARM.rd = ready; drawLegend(); }
    if (ready) { const fm = (yr * 12) % 12, k1 = Math.floor(fm), k0 = (k1 + 11) % 12, f = fm - k1, a = WARM.sum[k0], b = WARM.sum[k1];
      for (let i = 0; i < N; i++) { out[i*4] = a[i] + (b[i] - a[i]) * f; out[i*4+1] = 1; } }
    sim.setBase(out);
  }
  function warmNote() { if (WARM.n && WARM.n.every(x => x > 0)) return ''; const y = (WARM.start === null ? 2 : WARM.start) + 3; return 'Learning what is normal for each place — ready in year ' + y + '.'; }
  function carbonReset() { CB = cbFresh(); if (S.sim) S.sim.ghk = 0; ENSO = { T: 0, h: 0, phase: null, sim: null, lastD: -1, mn: 0, mx: 0, lon: 0, since: 0 }; WARM = { start: null, sum: null, n: null, lastM: -1, upT: 0, N: 0 }; }
  function cbFresh() { return { C: CO2_0, D: 0, F0: 0, A0: 0, T0: 0, O0: 0, n0: 0, base0: -1, F: 1, A: 1, open: 1, Tsea: 0, hist: [], lastT: -1, flux: { civ: 0, forest: 0, algae: 0, ocean: 0, nat: S0C }, Ds0: 0, desert: 0, said: {} }; }
  carbonReset();
  let EX = null, VX = null;                        // last climate + biome readbacks (E and V textures), shared with civs and the probe
  function carbonTick(force) {
    const sim = S.sim, d = sim.days; if (CB.lastT < 0) CB.lastT = d;
    const dt = d - CB.lastT; if (!force && dt < S.yearDays / 12) return; CB.lastT = d;   // once a month: the GPU readbacks below are what costs
    const m = sim.mesh, Ex = EX = sim.readTex(sim.E[sim.ce]), Sx = sim.readTex(sim.S[sim.cur]), el = sim.terr.elev;
    const Vx = VX = sim.readTex(sim.V[sim.ce]);
    let F = 0, A = 0, ow = 0, oa = 0, ts = 0, la = 0, da = 0;
    for (let i = 0; i < m.N; i++) {
      const w = m.area[i];
      if (el[i] > 0) {
        F += Ex[i*4+2] * w; la += w;
        if (Vx[i*4] + 0.75 * Vx[i*4+1] < 0.12 && Sx[i*4+3] < 15 && Ex[i*4] > 268) da += w;                // desert
        continue;
      }
      oa += w; const c = Sx[i*4] - 273.15, ice = Sx[i*4+3]; A += algaeJS(c, ice) * w; if (ice <= 5) { ow += w; ts += c * w; }
    }
    const Tsea = ts / Math.max(ow, 1e-9), open = ow / Math.max(oa, 1e-9);
    {             // rivers: rain minus what evaporates, frozen ground holds its water
      CB.rivT = d; const ro = new Float32Array(m.N);
      for (let i = 0; i < m.N; i++) if (el[i] > 0) { const Tc = Ex[i*4] - 273.15, P = Ex[i*4+1]; ro[i] = Tc < -12 ? 0 : Math.max(0, P - Math.max(120, 250 + 32 * Tc)) / 1000; }
      const fz = new Uint8Array(m.N); for (let i = 0; i < m.N; i++) { const az = Math.abs(m.pos[i*3+2]); fz[i] = el[i] > 0 && (Sx[i*4+3] > 15 || az > 0.966 || (az > 0.9 && el[i] > 150)) ? 1 : 0; }
      rend.riverRunoff(ro, fz);
    }
    // baselines: averaged over the first year (so the seasons don't bias them), then frozen
    if (CB.base0 < 0) CB.base0 = d;
    // (measured over the second year: the first is spent letting forests and grasslands settle into the climate)
    if (d - CB.base0 >= S.yearDays && d - CB.base0 < 2 * S.yearDays && !CB.rb) { CB.rb = 1; CB.n0 = 0; }
    if (d - CB.base0 < 2 * S.yearDays || !CB.n0) { const n = ++CB.n0; CB.F0 += (F - CB.F0) / n; CB.A0 += (A - CB.A0) / n; CB.T0 += (Tsea - CB.T0) / n; CB.O0 += (open - CB.O0) / n; }
    if (d - CB.base0 >= 2 * S.yearDays && d - CB.base0 < 3 * S.yearDays) { const n = CB.nD = (CB.nD || 0) + 1; CB.Ds0 += (da / la - CB.Ds0) / n; }   // deserts: baseline once the rains have settled (year 3)
    CB.desert = da / Math.max(la, 1e-9);
    CB.F = F / Math.max(CB.F0, 1e-9); CB.A = A / Math.max(CB.A0, 1e-9); CB.Tsea = Tsea; CB.open = open;
    // A carbon cycle with a resting point (no civilisations → it settles back near 280 ppm):
    //  · land plants are a STORE of carbon, ∝ vegetation cover (a little more when CO2 fertilises them): growing
    //    forests take CO2 up, dying or cleared ones give it back, a steady forest is carbon-neutral
    //  · the sea settles toward the CO2 level it can hold (Ceq): algae pump carbon down (lower Ceq), warm water holds less;
    //    what the deep ocean has swallowed leaks back out over ~5 years
    const civ = civEmissions(), steps = Math.max(1, Math.ceil(dt / 2)), h = dt / steps, vegF = F / Math.max(la, 1e-9);
    for (let k = 0; k < steps; k++) {
      const store = LAND_C * vegF * Math.pow(CB.C / CO2_0, 0.3);
      if (!(CB.Ls > 0)) CB.Ls = store;
      let land = (store - CB.Ls) / 15; CB.Ls += h * land;                     // plants catch up with the climate over ~2 weeks
      if (d - CB.base0 < 2 * S.yearDays) land = 0;                              // (the first two years the biomes are still settling in: no carbon effect)
      const kO = K_OCN * (open / Math.max(CB.O0, 1e-6)), Cphys = CO2_0 / 0.88 * (1 + 0.042 * (Tsea - CB.T0)) + 0.15 * (CB.D || 0);
      const water = kO * (CB.C - Cphys), algae = kO * Cphys * 0.12 * Math.min(1.3, CB.A);
      CB.C = Math.min(5000, Math.max(100, CB.C + h * (civ - land - water - algae)));
      CB.D = (CB.D || 0) + h * (water + algae) - h * (CB.D || 0) / (5 * S.yearDays);
      CB.flux = { civ, forest: land, algae, ocean: water, nat: 0 };
    }
    if (!isFinite(CB.C)) CB.C = CO2_0;               // never let one bad number poison the climate
    sim.ghk = 3.0 * Math.log2(CB.C / CO2_0);
    CB.hist.push([d, CB.C]); if (CB.hist.length > 1500) CB.hist = CB.hist.filter((_, i) => i % 2 === 0);
    const say = (k, icon, t) => { if (!CB.said[k]) { CB.said[k] = 1; post(icon, t); } };
    for (const [lvl, t] of [[350, 'CO₂ passes 350 ppm'], [400, 'CO₂ passes 400 ppm — the planet is warming'], [450, 'CO₂ passes 450 ppm: heat records are getting common'], [560, 'CO₂ has doubled (560 ppm): about +3 °C of greenhouse push before feedbacks'], [800, 'CO₂ at 800 ppm: a hothouse world is coming']]) if (CB.C > lvl) say('c' + lvl, '🏭', t);
    if (CB.C < 230) say('low', '🧊', 'CO₂ has fallen to ' + Math.round(CB.C) + ' ppm — the planet is cooling toward an ice age');
    if (d - CB.base0 > 2 * S.yearDays && CB.A < 0.8) say('a80', '🦠', 'Algae are dying back in warming seas: ocean plankton down ' + Math.round(100 * (1 - CB.A)) + '%');
    if (d - CB.base0 > 2 * S.yearDays && CB.A < 0.6) say('a60', '🦠', 'Plankton collapse: algae at ' + Math.round(100 * CB.A) + '% — the sea absorbs less CO₂');
    if (d - CB.base0 > 3 * S.yearDays && CB.Ds0 > 0.01) {
      const r = CB.desert / CB.Ds0;
      if (r > 1.25 && !CB.said.d125) { CB.said.d125 = 1; CB.said.d80 = 0; post('🏜️', 'Deserts are spreading: ' + Math.round(100 * (r - 1)) + '% more barren land than at the start'); }
      if (r < 0.8 && !CB.said.d80) { CB.said.d80 = 1; CB.said.d125 = 0; post('🌱', 'The deserts are greening: ' + Math.round(100 * (1 - r)) + '% less barren land than at the start'); }
    }
    if (d - CB.base0 > 2 * S.yearDays && CB.F < 0.8) say('f80', '🌲', 'Forests have shrunk ' + Math.round(100 * (1 - CB.F)) + '% — less CO₂ is being taken up on land');
    civHabit();
  }
  function setCO2(v) { CB.C = v; if (S.sim) S.sim.ghk = 3.0 * Math.log2(CB.C / CO2_0); CB.said = {}; }

  /* ══════════ Civilisations ══════════
     Tribes settle the most liveable land (mild, wet, near the coast) and grow toward what their land can feed.
     They spread cell by cell, clear forest for farms (the climate sees that: less vegetation, brighter land, less
     CO2 uptake), and advance: tribe → farming → kingdom → industrial → modern. Industry burns fuel (CO2);
     when CO2 gets high, modern nations switch to clean energy. A climate that turns against them shrinks them. */
  const ERAS = [['Tribe', '⛺'], ['Farming', '🌾'], ['Kingdom', '🏰'], ['Industrial', '🏭'], ['Modern', '🏙️']];
  const CAPC = [3, 12, 40, 120, 200], FOOT = [0.12, 0.42, 0.58, 0.72, 0.78];
  const CCOL = ['#ff6b6b', '#ffd93d', '#59c9ff', '#b28dff', '#ff9f43', '#4be3a0', '#ff7ad9', '#d7f06b'];
  let CIV;
  function civReset() { CIV = { list: [], owner: new Int16Array(S.sim ? S.sim.mesh.N : 1).fill(-1), h: null, lastT: -1, dirty: true, upT: 0, next: 0, on: CIV ? CIV.on : true }; civMarks(); if (S.sim) civUpload(true); }
  const SYL = ['ka', 'ru', 'mi', 'to', 'sa', 'el', 'an', 'or', 've', 'li', 'zu', 'ta', 'no', 'qu', 'ar', 'en', 'is', 'ba', 'do', 'ry', 'th', 'ul', 'ma', 'ke'];
  function civName(r) { const n = 2 + (r() < 0.45 ? 1 : 0); let s = ''; for (let i = 0; i < n; i++) s += SYL[(r() * SYL.length) | 0]; return s[0].toUpperCase() + s.slice(1) + (r() < 0.5 ? 'i' : r() < 0.5 ? 'an' : 'ans'); }
  function civHabit() {
    if (!EX || !S.sim) return; const m = S.sim.mesh, el = S.sim.terr.elev, N = m.N, h = CIV.h && CIV.h.length === N ? CIV.h : (CIV.h = new Float32Array(N));
    for (let i = 0; i < N; i++) {
      if (el[i] <= 0 || Math.abs(m.pos[i*3+2]) > 0.93) { h[i] = 0; continue; }
      const Tc = EX[i*4] - 273.15, P = EX[i*4+1];
      let v = smt(-6, 10, Tc) * (1 - smt(27, 38, Tc)) * smt(120, 800, P) * (1 - 0.5 * smt(1400, 2600, P)) * (el[i] > 2500 ? 0.3 : 1);   // dense rainforest is hard to clear and farm
      for (let k = 0; k < 3; k++) if (el[m.nbr[i*3+k]] <= 0) { v = v * 1.25 + 0.04; break; }
      h[i] = Math.min(1, v);
    }
  }
  function civSpawn(n) {
    if (!S.sim || !CIV.h) return; const m = S.sim.mesh, h = CIV.h, r = Math.random, picks = [];
    const cand = []; for (let i = 0; i < m.N; i++) if (h[i] > 0.35 && CIV.owner[i] < 0) cand.push(i);
    for (let t = 0; t < 400 && picks.length < n && cand.length; t++) {
      const i = cand[(r() * cand.length) | 0]; if (r() > h[i]) continue;
      const p = [m.pos[i*3], m.pos[i*3+1], m.pos[i*3+2]];
      if (picks.some(j => p[0]*m.pos[j*3] + p[1]*m.pos[j*3+1] + p[2]*m.pos[j*3+2] > Math.cos(0.42))) continue;
      if (CIV.list.some(c => c.alive && p[0]*m.pos[c.cap*3] + p[1]*m.pos[c.cap*3+1] + p[2]*m.pos[c.cap*3+2] > Math.cos(0.42))) continue;
      picks.push(i);
    }
    for (const i of picks) {
      const id = CIV.next++, c = { id, name: civName(r), col: CCOL[id % CCOL.length], cap: i, cells: [i], pop: 2, peak: 2, tech: 0, era: 0, green: 0, emis: 0, alive: true, born: S.sim.days, said: {} };
      CIV.owner[i] = id; CIV.list.push(c);
      post('⛺', 'A tribe, the ' + c.name + ', settles at ' + where(Math.asin(m.pos[i*3+2]), Math.atan2(m.pos[i*3+1], m.pos[i*3]), true), Math.asin(m.pos[i*3+2]), Math.atan2(m.pos[i*3+1], m.pos[i*3]));
    }
    CIV.dirty = true; civMarks();
  }
  const civByID = id => CIV.list.find(c => c.id === id);
  function civTick() {
    if (!S.sim || !CIV.h) return; const d = S.sim.days; if (CIV.lastT < 0) CIV.lastT = d;
    const dt = d - CIV.lastT; if (dt < 0.5) return; CIV.lastT = d;
    const m = S.sim.mesh, el = S.sim.terr.elev, h = CIV.h, own = CIV.owner, lat = i => Math.asin(m.pos[i*3+2]), lon = i => Math.atan2(m.pos[i*3+1], m.pos[i*3]);
    civAccord();
    // room to grow: all nations together stop at ~40% of the land (on Earth farms and cities cover about that much),
    // and green modern nations protect what is left of the wild
    if (!CIV.landN || !CIV.tropN) { CIV.landN = 0; CIV.tropN = 0; for (let i = 0; i < m.N; i++) if (el[i] > 0) { CIV.landN++; if (Math.abs(m.pos[i*3+2]) < 0.26) CIV.tropN++; } }
    let ownN = 0, ownT = 0; for (const c of CIV.list) if (c.alive) { ownN += c.cells.length; for (const i of c.cells) if (Math.abs(m.pos[i*3+2]) < 0.26) ownT++; }
    const tropFull = ownT >= 0.3 * Math.max(1, CIV.tropN);   // leave most of the rainforest belt standing
    const room = 1 - Math.min(1, ownN / (0.4 * CIV.landN));
    for (const c of CIV.list) {
      if (!c.alive) continue;
      let K = 0.5; for (const i of c.cells) K += h[i] * CAPC[c.era];
      // history runs on sim YEARS, whatever the year length: tribe → modern takes roughly 10–15 years
      const yr = dt / S.yearDays;
      c.pop = Math.max(0, c.pop + Math.min(0.5, yr * 2.5) * c.pop * (1 - c.pop / K)); c.peak = Math.max(c.peak, c.pop);
      c.tech += yr * 0.16 * (1 + Math.log10(1 + c.pop));
      const era = Math.min(4, Math.floor(c.tech));
      if (era > c.era) { c.era = era; CIV.dirty = true; civMarks();
        const msg = ['', 'The ' + c.name + ' learn to farm — forests start giving way to fields', 'The ' + c.name + ' found a kingdom', 'Industrial revolution: the ' + c.name + ' start burning coal', 'The ' + c.name + ' enter the modern age'][era];
        post(ERAS[era][1], msg, lat(c.cap), lon(c.cap)); }
      // spread when crowded
      if (c.pop > 0.7 * K && room > 0 && !(c.era >= 4 && c.green > 0.5) && Math.random() < Math.min(1, yr * 70 * Math.sqrt(room))) {
        const tries = 1 + c.era; let met = null;
        for (let t = 0; t < tries; t++) {
          let best = -1, bh = 0.08;
          for (const i of c.cells) for (let k = 0; k < 3; k++) { const j = m.nbr[i*3+k]; if (own[j] >= 0) { if (own[j] !== c.id) met = own[j]; continue; } if (el[j] <= 0 || (tropFull && Math.abs(m.pos[j*3+2]) < 0.26)) continue; const v = h[j] + 0.05 * Math.random(); if (v > bh) { bh = v; best = j; } }
          if (best < 0) break; own[best] = c.id; c.cells.push(best); CIV.dirty = true;
        }
        if (met !== null && !c.said['m' + met]) { const o = civByID(met); if (o && o.alive) { c.said['m' + met] = 1; o.said['m' + c.id] = 1; post('🤝', 'The ' + c.name + ' and the ' + o.name + ' meet at their borders', lat(c.cap), lon(c.cap)); } }
      }
      // climate action: industrial and modern nations respond as CO2 climbs, faster when the climate hurts them
      // and faster again once a global accord is signed. Green nations replant forest; the most advanced capture CO2.
      if (c.era >= 3) {
        const aware = smt(370, 520, CB.C) + (c.said.f ? 0.3 : 0) + (CIV.accord ? 0.3 : 0);
        const rate = (c.era >= 4 ? 0.2 : 0.07) * aware / S.yearDays;   // slow on purpose: CO2 stays high for years before the switch pays off   // per day, from a per-year pace: clean energy takes years to build
        if (aware > 0.15 && !c.said.g0) { c.said.g0 = 1; post('📜', 'The ' + c.name + ' pass climate laws and start building clean energy', lat(c.cap), lon(c.cap)); }
        c.green = Math.min(1, c.green + dt * rate);
        if (c.green > 0.5 && !c.said.gh) { c.said.gh = 1; post('🌳', 'The ' + c.name + ' are halfway to clean energy and start replanting forests', lat(c.cap), lon(c.cap)); CIV.dirty = true; }
        if (c.green > 0.95 && !c.said.g1) { c.said.g1 = 1; post('☀️', 'The ' + c.name + ' now run almost entirely on clean energy', lat(c.cap), lon(c.cap)); }
        if (c.era >= 4 && c.green > 0.9 && !c.said.cc) { c.said.cc = 1; post('🧲', 'The ' + c.name + ' start capturing CO₂ straight from the air', lat(c.cap), lon(c.cap)); }
        if (c.green > 0.5 && Math.random() < dt * 0.2) CIV.dirty = true;
      }
      // emissions rise with industry, peak, then fall as efficiency improves; clean energy cuts the rest
      const inten = smt(2.8, 3.4, c.tech) * (1 - 0.5 * smt(3.8, 5.5, c.tech));
      c.emis = 0.000036 * Math.pow(c.pop, 0.8) * inten * (1 - c.green) - (c.era >= 4 && c.green > 0.9 ? (0.009 + 0.000006 * Math.pow(c.pop, 0.8)) * smt(290, 340, CB.C) : 0);   // capture winds down once CO2 is back near pre-industrial
      // hard times: the climate no longer feeds them
      if (c.pop < 0.62 * c.peak && c.peak > 5 && !c.said.f) { c.said.f = 1; post('🥀', 'Hard times for the ' + c.name + ': heat and failed harvests — population down ' + Math.round(100 * (1 - c.pop / c.peak)) + '%', lat(c.cap), lon(c.cap)); }
      if (c.pop > 0.9 * c.peak) c.said.f = 0;
      if (c.pop < 0.3 && d - c.born > 20) { c.alive = false; for (const i of c.cells) own[i] = -1; c.cells = []; CIV.dirty = true; civMarks(); post('💀', 'The ' + c.name + ' civilisation has collapsed', lat(c.cap), lon(c.cap)); }
    }
  }
  function civAccord() {
    if (CIV.accord) return; const d = S.sim.days; if (CB.C < 400) { CIV.hiT = null; return; } if (CIV.hiT == null) CIV.hiT = d; if (d - CIV.hiT < 4 * S.yearDays) return;   // years of arguing before an accord const ind = CIV.list.filter(c => c.alive && c.era >= 3); if (ind.length < 2) return;
    CIV.accord = true; post('🌐', 'Climate accord: the ' + ind.map(c => c.name).join(', the ') + ' agree to cut CO₂ together');
  }
  function civPolicy(c) {
    if (c.era < 3) return 'no industry yet';
    if (c.emis < 0) return '🧲 capturing CO₂ · ' + Math.round(100 * c.green) + '% clean';
    if (c.green > 0.5) return '🌳 replanting · ' + Math.round(100 * c.green) + '% clean';
    if (c.green > 0.02) return '📜 climate laws · ' + Math.round(100 * c.green) + '% clean';
    return '⛽ burning fuel, no action yet';
  }
  function civEmissions() { let e = 0; if (CIV) for (const c of CIV.list) if (c.alive) e += c.emis; return e; }
  function civUpload(force) {
    if (!S.sim || (!CIV.dirty && !force)) return; const now = performance.now(); if (!force && now - CIV.upT < 500) return; CIV.upT = now; CIV.dirty = false;
    const sim = S.sim, W = sim.W, buf = new Uint8Array(W * sim.H * 4), own = CIV.owner;
    const rgb = {}; for (const c of CIV.list) rgb[c.id] = [parseInt(c.col.slice(1, 3), 16), parseInt(c.col.slice(3, 5), 16), parseInt(c.col.slice(5, 7), 16), Math.round(255 * FOOT[c.era] * (1 - 0.5 * smt(0.5, 1, c.green || 0))), c.cap];
    for (let i = 0; i < own.length; i++) { const o = own[i]; if (o < 0) continue; const q = rgb[o]; if (!q) continue; const k = i * 4; buf[k] = q[0]; buf[k+1] = q[1]; buf[k+2] = q[2]; buf[k+3] = i === q[4] ? 255 : q[3]; }
    sim.setCiv(buf);
  }
  // capital markers
  let civEls = [];
  function civMarks() {
    civEls.forEach(e => e.remove()); civEls = []; if (!CIV) return;
    for (const c of CIV.list) { if (!c.alive) continue; const e = document.createElement('div'); e.className = 'civ'; e.style.setProperty('--c', c.col); e.innerHTML = '<i>' + ERAS[c.era][1] + '</i><span>' + c.name + '</span>'; e.onclick = () => openCivs(); e._c = c; $('#hud').appendChild(e); civEls.push(e); }
  }
  function placeCivs() {
    if (!civEls.length || !S.sim) return; const m = S.sim.mesh, show = rend.opt.civs && (rend.opt.mode === 0 || rend.opt.mode === 9);
    for (const e of civEls) { const i = e._c.cap, q = project([m.pos[i*3], m.pos[i*3+1], m.pos[i*3+2]], 1.02); if (!show || !q.vis) { e.style.display = 'none'; continue; } e.style.display = 'block'; e.style.left = q.x + '%'; e.style.top = q.y + '%'; }
  }

  /* ── the Carbon & civilisations sheet ── */
  function openCivs() { closeSheets('#civs'); $('#civs').classList.add('open'); drawCivs(); }
  function drawCivs() {
    if (!$('#civs').classList.contains('open') || !CB) return;
    const f = CB.flux, r2 = x => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(2);
    $('#co2-v').textContent = Math.round(CB.C); $('#co2-d').textContent = 'greenhouse push ' + (S.sim.ghk > -0.05 ? '+' : '−') + Math.abs(S.sim.ghk).toFixed(1) + ' °C (before feedbacks)';
    $('#co2-flux').innerHTML = '<div><span>🏭 Civilisations</span><b>' + r2(f.civ) + '</b></div><div><span>🌲 Forests (' + Math.round(100 * CB.F) + '%)</span><b>' + r2(-f.forest) + '</b></div><div><span>🦠 Algae (' + Math.round(100 * CB.A) + '%)</span><b>' + r2(-f.algae) + '</b></div><div><span>🌊 Ocean water' + (f.ocean < 0 ? ' (releasing)' : '') + '</span><b>' + r2(-f.ocean) + '</b></div><div class="tot"><span>Net, ppm per day</span><b>' + r2(f.civ - f.forest - f.algae - f.ocean) + '</b></div>';
    if (document.activeElement !== $('#co2-set')) { $('#co2-set').value = Math.round(CB.C); } $('#co2-sv').textContent = Math.round(+$('#co2-set').value) + ' ppm';
    // CO2 history
    const cv = $('#co2-cv'), dpr = Math.min(window.devicePixelRatio || 1, 2), W = cv.clientWidth * dpr, H = cv.clientHeight * dpr;
    if (W) { if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const c = cv.getContext('2d'); c.clearRect(0, 0, W, H); const hs = CB.hist;
      if (hs.length > 1) { let lo = Math.min(...hs.map(x => x[1]), 270), hi = Math.max(...hs.map(x => x[1]), 300); const t0 = hs[0][0], t1 = hs[hs.length - 1][0], X = t => (t - t0) / Math.max(t1 - t0, 1e-6) * W, Y = v => H - 4 * dpr - (v - lo) / (hi - lo) * (H - 14 * dpr);
        c.strokeStyle = 'rgba(255,255,255,.12)'; c.setLineDash([3 * dpr, 3 * dpr]); c.beginPath(); c.moveTo(0, Y(280)); c.lineTo(W, Y(280)); c.stroke(); c.setLineDash([]);
        c.beginPath(); hs.forEach((p, i) => i ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1]))); c.strokeStyle = '#ffb070'; c.lineWidth = 1.8 * dpr; c.stroke();
        c.fillStyle = 'rgba(220,230,255,.6)'; c.font = (10 * dpr) + 'px system-ui'; c.fillText(Math.round(hi) + ' ppm', 4 * dpr, 11 * dpr); c.fillText('280 = start', 4 * dpr, Y(280) - 3 * dpr); }
      else { const c = cv.getContext('2d'); c.fillStyle = 'rgba(220,230,255,.5)'; c.font = (10 * dpr) + 'px system-ui'; c.fillText('Collecting…', 6 * dpr, H / 2); } }
    const live = CIV.list.filter(c => c.alive).sort((a, b) => b.pop - a.pop), dead = CIV.list.filter(c => !c.alive);
    const fmtP = p => p >= 1000 ? (p / 1000).toFixed(1) + 'M' : Math.round(p * 1000).toLocaleString();
    const html = live.map(c => '<div class="cv" data-id="' + c.id + '"><i style="background:' + c.col + '"></i><b>' + ERAS[c.era][1] + ' ' + c.name + '</b><span>' + ERAS[c.era][0] + ' · ' + civPolicy(c) + '</span><span>' + fmtP(c.pop) + ' people · ' + c.cells.length + ' cells' + (Math.abs(c.emis) > 0.001 ? ' · ' + (c.emis > 0 ? '+' : '−') + Math.abs(c.emis).toFixed(2) + ' ppm/day' : '') + '</span></div>').join('')
      + (dead.length ? '<p class="note">Collapsed: ' + dead.map(c => c.name).join(', ') + '</p>' : '') + (live.length ? '' : '<p class="note">' + (CIV.on ? 'No civilisations right now.' : 'Civilisations are switched off.') + '</p>');
    const L = $('#civ-list'); if (L._h !== html) { L.innerHTML = html; L._h = html; }
    $('#civ-on').textContent = CIV.on ? 'Switch off' : 'Switch on';
  }
  $('#civbtn').onclick = () => $('#civs').classList.contains('open') ? closeSheets() : openCivs();
  $('#co2-set').oninput = e => { $('#co2-sv').textContent = e.target.value + ' ppm'; };
  $('#co2-set').onchange = e => { setCO2(+e.target.value); post('🎚️', 'You set CO₂ to ' + e.target.value + ' ppm'); drawCivs(); };
  $('#civ-list').onclick = e => { const r = e.target.closest('.cv'); if (!r) return; const c = civByID(+r.dataset.id); if (!c) return; const m = S.sim.mesh; closeSheets(); setView(0, true); goTo(Math.asin(m.pos[c.cap*3+2]), Math.atan2(m.pos[c.cap*3+1], m.pos[c.cap*3]), 2.2); };
  $('#civ-on').onclick = () => { CIV.on = !CIV.on; if (!CIV.on) { const keep = CIV.on; civReset(); CIV.on = keep; post('🏳️', 'Civilisations switched off'); } else { civSpawn(spawnCount()); } drawCivs(); };
  $('#civ-new').onclick = () => { CIV.on = true; civSpawn(3); drawCivs(); };
  const spawnCount = () => ({ earth: 5, pangaea: 6, twins: 6, shattered: 6, islands: 4, ocean: 3, volcanic: 4, alpine: 5, polar: 4, belt: 5, dry: 6, classic: 5 })[S.sim && S.sim.terr.kind || S.wtype] || 5;

  /* ══════════ Save & resume (IndexedDB on this device) ══════════ */
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('tessera', 1); r.onupgradeneeded = () => r.result.createObjectStore('saves'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const idbDo = (mode, fn) => idb().then(db => new Promise((res, rej) => { const tx = db.transaction('saves', mode), st = tx.objectStore('saves'); let out; const q = fn(st); if (q) q.onsuccess = () => { out = q.result; }; tx.oncomplete = () => { db.close(); res(out); }; tx.onerror = () => { db.close(); rej(tx.error); }; }));
  const SAVE = { t: 0, ok: null, busy: false };
  async function saveGame(why) {
    if (!S.ready || !S.sim || SAVE.busy) return; SAVE.busy = true;
    try {
      const data = { v: 1, tv: SAVE_TV, at: Date.now(), L: S.L, seed: S.seed, wtype: S.wtype, yearDays: S.yearDays, sim: S.sim.snapshot(),
        carbon: JSON.parse(JSON.stringify(CB)), civ: { list: CIV.list.map(c => Object.assign({}, c)), owner: CIV.owner, next: CIV.next, on: CIV.on, accord: !!CIV.accord },
        st: { next: ST.next, list: ST.list.map(s => ({ id: s.id, name: s.name, cell: s.cell, lat: s.lat, lon: s.lon, land: s.land, t: s.t, d: s.d, yr: s.yr, rec: s.rec })) },
        ev: { rec: EV.rec, news: EV.news, said: EV.said || null }, enso: { T: ENSO.T, h: ENSO.h, phase: ENSO.phase }, warm: WARM.sum ? { start: WARM.start, n: WARM.n, sum: WARM.sum, N: WARM.N } : null };
      await idbDo('readwrite', st => st.put(data, 'auto')); SAVE.t = Date.now(); SAVE.ok = true;
    } catch (e) { console.warn('save failed', e); SAVE.ok = false; }
    SAVE.busy = false; saveNote();
  }
  function saveNote() { const el = $('#save-note'); if (!el) return; el.textContent = SAVE.ok === false ? 'This browser won’t let the page save here, so the planet resets when you close it.' : SAVE.t ? '💾 Saved automatically · ' + new Date(SAVE.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' — closing the page keeps your planet.' : '💾 Your planet saves automatically.'; }
  // tv: terrain/biome version. The world is rebuilt from its seed on resume, so a save from an older generator
  // (or one damaged by a bad number) can't carry on: keep its world type, seed and year, start the planet afresh.
  const SAVE_TV = 2;
  function saveDamaged(d) { try { if (!isFinite(d.carbon.C)) return true; for (const k of ['A', 'S']) { const a = d.sim.tex[k]; for (let i = 0; i < a.length; i += 97) if (!isFinite(a[i])) return true; } return false; } catch (e) { return true; } }
  async function loadSave() { try { const d = await idbDo('readonly', st => st.get('auto')); if (!(d && d.v === 1 && d.L === S.L)) return null; if (d.tv !== SAVE_TV || saveDamaged(d)) d.fresh = true; return d; } catch (e) { SAVE.ok = false; return null; } }
  function applySave(d) {
    S.sim.restore(d.sim);
    CB = Object.assign(cbFresh(), d.carbon); if (!isFinite(CB.C)) CB.C = CO2_0; S.sim.ghk = 3.0 * Math.log2(CB.C / CO2_0);   // fields added since the save get their defaults
    CIV = { list: d.civ.list, owner: d.civ.owner, h: null, lastT: -1, dirty: true, upT: 0, next: d.civ.next, on: d.civ.on, accord: !!d.civ.accord };
    ST.next = d.st.next; for (const s of d.st.list) { const pin = document.createElement('div'); pin.className = 'pin'; pin.textContent = s.id; pin.onclick = () => openSV(s.id); $('#hud').appendChild(pin); ST.list.push(Object.assign(s, { pin })); }
    syncStBtn(); EV.rec = d.ev.rec; EV.news = d.ev.news || []; renderNews(); $('#newsbtn').textContent = EV.news.length;
    WARM = { start: null, sum: null, n: null, lastM: -1, upT: 0, N: 0 }; if (d.warm && d.warm.N === S.sim.mesh.N && d.warm.sum && d.warm.sum.length === 12) WARM = { start: d.warm.start, sum: d.warm.sum.map(x => new Float32Array(x)), n: d.warm.n.slice(), lastM: Math.floor(S.sim.days / S.yearDays * 12), upT: 0, N: d.warm.N };
    ENSO = Object.assign({ T: 0, h: 0, phase: null, sim: null, lastD: -1, mn: 0, mx: 0, lon: 0, since: 0 }, d.enso || {}); ENSO.sim = null; ENSO.lastD = -1;
    CB.lastT = -1; carbonTick(true); civUpload(true); civMarks();
  }
  setInterval(() => { if (S.ready && !document.hidden) saveGame('auto'); }, 45000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame('hide'); });
  window.addEventListener('pagehide', () => saveGame('hide'));

  /* ── test monitor: one row of global numbers per sim year, to copy out after a long run ── */
  const MON = { rows: [], lastY: -1, run: false };

  /* ── El Niño: a slow see-saw of the widest tropical ocean. A damped oscillator (heat piling up in the warm west, then
     sloshing east) with random kicks gives warm (El Niño) and cool (La Niña) phases every 2–7 years. The pattern warms
     or cools the eastern half of that ocean; the rain belt and the droughts then follow the warm water on their own. ── */
  function ensoBuild() {
    const sim = S.sim, m = sim.mesh, el = sim.terr.elev, N = m.N, NX = 120, NY = 60, D = 360 / NX;
    const land = new Float32Array(NX * NY), cnt = new Float32Array(NX * NY), bin = new Int32Array(N);
    for (let i = 0; i < N; i++) { const la = Math.asin(m.pos[i*3+2]) * 180 / Math.PI, lo = Math.atan2(m.pos[i*3+1], m.pos[i*3]) * 180 / Math.PI;
      const r = Math.min(NY - 1, Math.floor((la + 90) / 3)), c = Math.min(NX - 1, Math.floor((lo + 180) / D)), b = r * NX + c; bin[i] = b; cnt[b]++; if (el[i] > 0) land[b]++; }
    const isL = (r, c) => { c = ((c % NX) + NX) % NX; for (let k = 0; k < NX; k++) { const b = r * NX + ((c + k) % NX); if (cnt[b]) return land[b] / cnt[b] > 0.5; if (k > 2) break; } return false; };
    const run = (r, c) => { let e = 0, w = 0; while (e < NX && !isL(r, c + e + 1)) e++; while (w < NX && !isL(r, c - w - 1)) w--; return [w, e]; };   // sea bins west (≤0) and east of c
    // the widest basin along the equator
    const r0 = NY >> 1; let best = null;
    for (const rr of [r0 - 1, r0]) for (let c = 0; c < NX; c++) { if (isL(rr, c)) continue; const [w, e] = run(rr, c); const wd = e - w + 1; if (!best || wd > best.wd) best = { wd, west: c + w, east: c + e }; }
    const out = new Float32Array(sim.W * sim.H * 4);
    if (best && best.wd * D >= 50) {
      const wd = Math.min(best.wd, NX);
      for (let i = 0; i < N; i++) { if (el[i] > 0) continue; const la = Math.asin(m.pos[i*3+2]) * 180 / Math.PI; if (Math.abs(la) > 16) continue;
        const c = bin[i] % NX; const f = (((c - best.west) % NX) + NX) % NX / Math.max(1, wd - 1); if (f > 1.02) continue;     // outside the basin
        const ty = Math.max(0, 1 - (la / 14) * (la / 14));
        const pat = smt(0.35, 0.9, f) - 0.35 * smt(0.4, 0.05, f);
        out[i*4] = 1.6 * ty * pat; }
      ENSO.lon = ((best.west + wd * 0.75) * D - 180) * Math.PI / 180;
    }
    sim.setEnso(out); ENSO.sim = sim; ENSO.ok = !!(best && best.wd * D >= 50);
  }
  function ensoTick() {
    const sim = S.sim; if (!sim) return; if (ENSO.sim !== sim) ensoBuild(); if (!ENSO.ok) { sim.enso = 0; return; }
    const d = sim.days; if (ENSO.lastD < 0 || d < ENSO.lastD) ENSO.lastD = d; let dt = d - ENSO.lastD; if (dt < 0.25) return; ENSO.lastD = d;
    const Y = S.yearDays, w = 2 * Math.PI / (6 * Y), del = 1 / (2.5 * Y), sig = Math.sqrt(2 * del) * 0.75;
    while (dt > 0) { const h = Math.min(dt, 2); dt -= h;
      const ph = 2 * Math.PI * ((d - dt) / Y), lock = 1 + 0.5 * Math.cos(ph - 2 * Math.PI * 0.92);   // kicks are strongest late in the year: events peak around then
      let g = 0; for (let k = 0; k < 6; k++) g += Math.random(); g = (g - 3) * Math.SQRT2;
      const T = ENSO.T, dd = T > 0 ? 0.3 * del : 2.2 * del;   // warm events grow easily and run big; cold ones are held back (as on Earth)
      ENSO.T += h * (-dd * T + w * ENSO.h) + sig * Math.sqrt(h) * lock * g * (T > 0 ? 1.5 : 1); ENSO.h += h * (-w * T - del * ENSO.h); }
    ENSO.T = Math.max(-3, Math.min(3.5, ENSO.T));
    ENSO.mn = Math.min(ENSO.mn, ENSO.T); ENSO.mx = Math.max(ENSO.mx, ENSO.T);
    sim.enso = ENSO.T > 0 ? 1.35 * ENSO.T : ENSO.T;            // El Niños run warmer than La Niñas run cold
    const T = ENSO.T, lat = 0, lon = ENSO.lon;
    if (d - ENSO.since > 0.25 * Y) {
      if (T > 1.2 && ENSO.phase !== 'n') { ENSO.phase = 'n'; ENSO.since = d; ENSO.big = 0; post('🌊', T > 2.2 ? 'A strong El Niño: the eastern tropical ocean runs hot — rain moves east, droughts hit the western shores' : 'El Niño: the eastern tropical ocean warms and the rain belt drifts east with it', lat, lon); }
      else if (ENSO.phase === 'n' && T > 2.4 && !ENSO.big) { ENSO.big = 1; post('🔥', 'This El Niño is turning into a monster: record-hot tropical ocean, floods in the east, fires and drought in the west', lat, lon); }
      else if (T < -0.9 && ENSO.phase !== 'a') { ENSO.phase = 'a'; ENSO.since = d; post('🌀', 'La Niña: cold water wells up in the eastern tropical ocean — the west turns wetter, the east drier', lat, lon); }
      else if (Math.abs(T) < 0.3 && ENSO.phase) { post('〰️', (ENSO.phase === 'n' ? 'El Niño' : 'La Niña') + ' fades: the tropical ocean is back to normal', lat, lon); ENSO.phase = null; ENSO.since = d; }
    }
  }
  const MON_COLS = ['year', 'CO2', 'civ', 'land', 'algae', 'water', 'deepD', 'Tglob', 'Tland', 'SST', 'iceN%', 'iceS%', 'trees', 'grass', 'tropRain', 'desert%', 'civs', 'eras', 'green%', 'civLand%', 'civTrop%', 'enso', 'ensoMin', 'ensoMax', 'days/s', 'fps'];
  function monSample() {
    const sim = S.sim; if (!sim || !CB) return; const m = sim.mesh, el = sim.terr.elev, N = m.N;
    const Sx = sim.readTex(sim.S[sim.cur]), Vx = sim.readTex(sim.V[sim.ce]), Ex = sim.readTex(sim.E[sim.ce]);
    let T = 0, w = 0, Tl = 0, wl = 0, Ts = 0, ws = 0, iN = 0, oN = 0, iS = 0, oS = 0, tr = 0, gr = 0; const P = [];
    for (let i = 0; i < N; i++) {
      const a = m.area[i], t = Sx[i*4] - 273.15, z = m.pos[i*3+2]; T += t * a; w += a;
      if (el[i] > 0) { Tl += t * a; wl += a; tr += Vx[i*4] * a; gr += Vx[i*4+1] * a; if (Math.abs(z) < 0.26) P.push(Ex[i*4+1]); }
      else { const ice = Sx[i*4+3] > 35; if (z > 0) { oN += a; if (ice) iN += a; } else { oS += a; if (ice) iS += a; } if (!ice) { Ts += t * a; ws += a; } }
    }
    P.sort((x, y) => x - y); const f = CB.flux || {}, L = CIV ? CIV.list.filter(c => c.alive) : [];
    const r = [(sim.days / S.yearDays).toFixed(2), CB.C.toFixed(1), (f.civ || 0).toFixed(3), (f.forest || 0).toFixed(3), (f.algae || 0).toFixed(3), (f.ocean || 0).toFixed(3), (CB.D || 0).toFixed(1),
      (T / w).toFixed(2), (Tl / wl).toFixed(2), (Ts / Math.max(ws, 1e-9)).toFixed(2), (100 * iN / oN).toFixed(1), (100 * iS / oS).toFixed(1), (tr / wl).toFixed(3), (gr / wl).toFixed(3),
      P.length ? P[P.length >> 1].toFixed(0) : '-', (100 * (CB.desert || 0)).toFixed(1), L.length, L.map(c => c.era).join(''), L.length ? Math.round(100 * L.reduce((s, c) => s + (c.green || 0), 0) / L.length) : 0,
      ...(() => { let own = 0, lc = 0, ot = 0, lt = 0; const O = CIV && CIV.owner; for (let i = 0; i < N; i++) if (el[i] > 0) { lc++; const t = Math.abs(m.pos[i*3+2]) < 0.26; if (t) lt++; if (O && O[i] >= 0) { own++; if (t) ot++; } } return [(100 * own / lc).toFixed(1), (100 * ot / Math.max(lt, 1)).toFixed(1)]; })(),
      ENSO.T.toFixed(2), ENSO.mn.toFixed(2), ENSO.mx.toFixed(2),
      (S.simRate || 0).toFixed(2), Math.round(1000 / fpsAvg)];
    ENSO.mn = ENSO.mx = ENSO.T;
    MON.rows.push(r); monDraw();
  }
  function monDraw() {
    $('#mon-tb').innerHTML = '<tr>' + MON_COLS.map(c => '<th>' + c + '</th>').join('') + '</tr>' + MON.rows.slice().reverse().map(r => '<tr>' + r.map(v => '<td>' + v + '</td>').join('') + '</tr>').join('');
    $('#mon-st').textContent = (WNAME[S.sim.terr.kind] || S.wtype) + ' · seed ' + S.seed + ' · ' + S.yearDays + '-day year · storm ' + S.sim.par.stormIn + ' · ' + MON.rows.length + ' rows' + (MON.run ? ' · running to year ' + MON.until : '');
  }
  function monTick() {
    if ($('#mon').hidden || !S.sim) return; const y = Math.floor(S.sim.days / S.yearDays);
    if (y !== MON.lastY) { MON.lastY = y; monSample(); }
    if (MON.run && S.sim.days / S.yearDays >= MON.until) { MON.run = false; setSpeed(0); toast('Test finished: copy the results and paste them to Claude.', 6000); }
  }
  function setLite(on) { S.lite = !!on; rend.lite = S.lite; if (!S.lite && rend.pFrac < 0.5) rend.pFrac = 0.5; try { localStorage.setItem('tessera.lite', S.lite ? '1' : '0'); } catch (e) {} $('#seg-g').querySelectorAll('button').forEach(b => b.classList.toggle('on', (b.dataset.v === 'lite') === S.lite)); }
  $('#seg-g').onclick = e => { const b = e.target.closest('button'); if (b) setLite(b.dataset.v === 'lite'); };
  setLite((() => { try { return localStorage.getItem('tessera.lite') === '1'; } catch (e) { return false; } })());
  $('#monbtn').onclick = () => { closeSheets(); $('#mon').hidden = false; if ($('#mon-seed')) $('#mon-seed').value = S.seed; if ($('#mon-storm') && S.sim) $('#mon-storm').value = String(S.sim.par.stormIn); if (!MON.rows.length) { MON.lastY = Math.floor(S.sim.days / S.yearDays); monSample(); } else monDraw(); };
  $('#mon-x').onclick = () => { $('#mon').hidden = true; };
  $('#mon-now').onclick = () => monSample();
  $('#mon-clr').onclick = () => { MON.rows = []; monDraw(); };
  if ($('#mon-storm')) { $('#mon-storm').value = String(S.sim ? S.sim.par.stormIn : 1); $('#mon-storm').onchange = e => { if (S.sim) S.sim.par.stormIn = +e.target.value; }; }
  if ($('#mon-go')) $('#mon-go').onclick = () => { const v = parseInt(($('#mon-seed').value || '').replace(/\D/g, ''), 10); if (!isFinite(v)) { toast('Type a seed number first'); return; } S.seed = v | 0; MON.rows = []; MON.run = false; $('#mon').hidden = true; load(); };
  $('#mon-run').onclick = () => { if ($('#mon-storm')) S.sim.par.stormIn = +$('#mon-storm').value; MON.until = Math.floor(S.sim.days / S.yearDays) + +($('#mon-yrs') ? $('#mon-yrs').value : 20); MON.run = true; setSpeed(99); monDraw(); };
  $('#mon-copy').onclick = async () => {
    const txt = 'TESSERA monitor · ' + (WNAME[S.sim.terr.kind] || S.wtype) + ' · seed ' + S.seed + ' · ' + S.yearDays + '-day year · ' + navigator.userAgent.replace(/\s+/g, ' ').slice(0, 120) + '\n' + MON_COLS.join('\t') + '\n' + MON.rows.map(r => r.join('\t')).join('\n');
    try { await navigator.clipboard.writeText(txt); toast('Copied ' + MON.rows.length + ' rows.'); }
    catch (e) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('Copied ' + MON.rows.length + ' rows.'); } catch (e2) { toast('Copy blocked: select the table text by hand.'); } ta.remove(); }
  };

  /* ── main loop ── */
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2) * (S.lite ? Math.min(S.rscale, 0.6) : S.rscale), w = Math.floor(canvas.clientWidth * dpr), h = Math.floor(canvas.clientHeight * dpr);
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
      // MAX: as many steps per frame as the device can take while staying around 20 fps; otherwise follow the clock
      const mx = S.speed >= 99;
      S.acc = mx ? S.maxSteps : S.acc + S.speed * 86400 * dtR / sim.dt;
      const n = Math.min(Math.floor(S.acc), S.maxSteps); S.acc = Math.min(S.acc - n, 1.0);
      for (let i = 0; i < n; i++) sim.step();
      const hi = mx ? 52 : 29, lo = mx ? 42 : 22;                     // frame-time window [ms]
      if (fpsAvg > hi && S.maxSteps > 1) S.maxSteps = Math.max(1, Math.floor(S.maxSteps * 0.85));
      else if (fpsAvg < lo && n >= S.maxSteps) S.maxSteps = Math.min(400, S.maxSteps + Math.max(1, Math.floor(S.maxSteps * (mx ? 0.08 : 0)))) ;
      stepped = n;
    }
    if (cam.goto) { const g = cam.goto; let dl = g.lon === undefined ? 0 : ((g.lon - cam.lon + Math.PI * 3) % (2 * Math.PI)) - Math.PI; cam.lat += (g.lat - cam.lat) * 0.07; cam.lon += dl * 0.07; cam.dist += (g.dist - cam.dist) * 0.07; if (Math.abs(g.lat - cam.lat) < 0.004 && Math.abs(dl) < 0.01 && Math.abs(g.dist - cam.dist) < 0.01) cam.goto = null; }
    // camera inertia
    if (cam.auto) cam.lon += dtR * 0.05; else if (!pointers.size) { cam.lon += cam.vlon; cam.lat += cam.vlat; cam.vlon *= 0.93; cam.vlat *= 0.93; clampCam(); }
    if (CINE.on) cineUpdate(now);
    // recolour the planet at most ~22×/s while time runs (and now and then when paused, for brushes / view changes)
    S.fcount = (S.fcount || 0) + 1;
    if ((stepped > 0 && now - (S.colT || 0) > 45) || S.fcount % 4 === 0) { S.colT = now; if (rend.opt.fronts || rend.opt.mode === 7) sim.diag(); rend.colorPass(); }   // diagnostics only feed fronts and the vortex view
    rend.updateParticles(2600 * Math.max(0.35, Math.min(1.3, cam.dist / 3.9)));
    rend.setCamera(cam, canvas.width, canvas.height);
    S.fc = (S.fc || 0) + 1; if (!(S.lite && !S.paused && S.speed > 1 && !pointers.size && !cam.goto && !CINE.on && (S.fc & 1))) rend.draw();   // lite: draw every other frame while time runs fast
    if (now - S.scanT > 1500 && sim.days - EV.scanDay > 0.2 && !pointers.size) { S.scanT = now; EV.scanDay = sim.days; try { scanEvents(); } catch (er) { console.error(er); } }
    if (S.hunt && now - (S.huntT || 0) > 300) { S.huntT = now; try { huntCheck(); } catch (er) { console.error(er); S.hunt = null; } }
    try { if (!S.paused || rend.opt.mode === 10) warmTick(); } catch (er) { console.error(er); } if (!S.paused) { try { ensoTick(); domeTick(); } catch (er) { console.error(er); } } if (!S.paused && CIV) { try { carbonTick(); civTick(); } catch (er) { console.error(er); } } if (CIV) { civUpload(); placeCivs(); }
    try { monTick(); } catch (er) { console.error(er); }
    try { msnTick(now); } catch (er) { console.error(er); }
    placeHL(); placePins();
    if (!S.paused) logStations(); if (now - (S.stdT || 0) > 600) { S.stdT = now; drawStations(); if (SV.id) renderSV(); drawCivs(); }
    // dynamic render resolution: keep the frame rate up on slow GPUs
    if (now - (S.rsT || 0) > 1500) {          // (fpsAvg is the mean frame time in ms)
      S.rsT = now; const pf = rend.pFrac || 1; if (S.lite) rend.pFrac = Math.min(pf, 0.35);
      if (fpsAvg > 30 && S.maxSteps <= 1) { if (pf > 0.5) rend.pFrac = Math.max(0.5, pf - 0.125); else if (S.rscale > 0.55) S.rscale = Math.max(0.55, S.rscale - 0.1); }   // slow: thin the streaks first, then lower the resolution
      else if (fpsAvg < 18) { if (S.rscale < 1) S.rscale = Math.min(1, S.rscale + 0.05); else if (pf < 1) rend.pFrac = Math.min(1, pf + 0.125); }
    }
    // marker
    if (!S.probe && S.focus) { const q = project(S.focus.p, 1.003), m = $('#marker'), age = now - S.focus.t; if (age > 5000) { S.focus = null; m.style.display = 'none'; } else { m.style.display = q.vis ? 'block' : 'none'; m.style.left = q.x + '%'; m.style.top = q.y + '%'; m.classList.add('pulse'); } }
    if (S.probe) {
      $('#marker').classList.remove('pulse');
      // keep the tapped cell's readout live while time runs
      if (now - (S.pbT || 0) > 400 && S.sim.days !== S.pbDay) { S.pbT = now; S.pbDay = S.sim.days; showProbe(); }
      const i = S.probe.cell, p = [S.sim.mesh.pos[i*3], S.sim.mesh.pos[i*3+1], S.sim.mesh.pos[i*3+2]], e = rend.eye;
      const facing = (p[0]*e[0] + p[1]*e[1] + p[2]*e[2]) > 1.0, V = rend.VP, r = 1.003;
      const x = p[0]*r, y = p[1]*r, z = p[2]*r, cw = V[3]*x + V[7]*y + V[11]*z + V[15];
      const nx = (V[0]*x + V[4]*y + V[8]*z + V[12]) / cw, ny = (V[1]*x + V[5]*y + V[9]*z + V[13]) / cw;
      const m = $('#marker'); m.style.display = facing ? 'block' : 'none'; m.style.left = ((nx * .5 + .5) * 100) + '%'; m.style.top = ((1 - (ny * .5 + .5)) * 100) + '%';
    }
    if (now - uiT > 250) {
      uiT = now; const ct = clockText(); $('#date').textContent = ct.date; $('#datesub').textContent = ct.sub;
      if (now - S.tMark > 1000) { { const r = (sim.days - S.daysAtMark) / ((now - S.tMark) / 1000); S.simRate = S.simRate > 0 ? S.simRate * 0.6 + r * 0.4 : r; } S.daysAtMark = sim.days; S.tMark = now; }
      $('#stat').textContent = (S.paused ? 'paused' : S.simRate.toFixed(S.simRate < 1 ? 2 : 1) + ' days/s') + ' · ' + Math.round(1000 / fpsAvg) + ' fps · CO₂ ' + Math.round(CB.C);
    }
  }
  window.addEventListener('resize', resize);



  /* ── export / import: the whole planet as one file, to move it to another copy or device ── */
  const TA = { Float32Array, Int16Array, Int32Array, Uint8Array, Uint16Array, Int8Array, Uint32Array, Float64Array };
  function packSave(d) { const bufs = []; let n = 0;
    const walk = v => { if (v && ArrayBuffer.isView(v)) { const b = new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength)); bufs.push(b); n += b.length; return { __ta: v.constructor.name, i: bufs.length - 1 }; }
      if (Array.isArray(v)) return v.map(walk); if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = walk(v[k]); return o; } return v; };
    const js = new TextEncoder().encode(JSON.stringify({ d: walk(d), sz: bufs.map(b => b.length) })), out = new Uint8Array(8 + js.length + n), dv = new DataView(out.buffer);
    out.set([84, 83, 82, 49]); dv.setUint32(4, js.length, true); out.set(js, 8); let o = 8 + js.length; for (const b of bufs) { out.set(b, o); o += b.length; } return out; }
  function unpackSave(u) { if (!(u[0] === 84 && u[1] === 83 && u[2] === 82 && u[3] === 49)) throw new Error('not a TESSERA world file');
    const dv = new DataView(u.buffer, u.byteOffset), jl = dv.getUint32(4, true), H = JSON.parse(new TextDecoder().decode(u.subarray(8, 8 + jl))); const bufs = []; let o = 8 + jl; for (const z of H.sz) { bufs.push(u.slice(o, o + z)); o += z; }
    const walk = v => { if (v && typeof v === 'object' && v.__ta) { const b = bufs[v.i]; return new TA[v.__ta](b.buffer, 0, b.byteLength / TA[v.__ta].BYTES_PER_ELEMENT); } if (Array.isArray(v)) return v.map(walk); if (v && typeof v === 'object') { const r = {}; for (const k in v) r[k] = walk(v[k]); return r; } return v; };
    return walk(H.d); }
  async function gz(u, dir) { if (typeof CompressionStream === 'undefined') return u; const st = new Blob([u]).stream().pipeThrough(dir ? new CompressionStream('gzip') : new DecompressionStream('gzip')); return new Uint8Array(await new Response(st).arrayBuffer()); }
  $('#w-exp').onclick = async () => {
    try { await saveGame('export'); const d = await idbDo('readonly', st => st.get('auto')); if (!d) throw new Error('nothing saved yet');
      const raw = packSave(d), z = await gz(raw, true); let b64 = ''; for (let i = 0; i < z.length; i += 0x8000) b64 += String.fromCharCode.apply(null, z.subarray(i, i + 0x8000));
      const txt = JSON.stringify({ format: 'tessera-world', v: 1, gz: z !== raw, seed: S.seed, world: S.wtype, year: Math.floor(S.sim.days / S.yearDays), data: btoa(b64) });
      const name = 'tessera-' + (WNAME[S.sim.terr.kind] || S.wtype).toLowerCase().replace(/\W+/g, '-') + '-' + S.seed + '-year' + Math.floor(S.sim.days / S.yearDays) + '.json', mb = (txt.length / 1e6).toFixed(1);
      const dl = window.claude && window.claude.use ? await Promise.race([window.claude.use('downloads'), new Promise(r => setTimeout(() => r(null), 8000))]) : null;
      if (dl) { try { await dl.save({ filename: name, data: new Blob([txt]) }); toast('World exported (' + mb + ' MB). Keep the file safe.', 4000); } catch (er) { toast(er && er.code === 'declined' ? 'Export cancelled' : er && er.code === 'host_unavailable' ? 'This app can’t save files: open the artifact in a browser to export' : 'Export failed: ' + (er && (er.message || er.code)), 5000); } return; }
      if (window.claude && window.claude.use) { toast('Saving files isn’t available in this view', 5000); return; }
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], { type: 'application/json' })); a.download = name;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); toast('World exported (' + mb + ' MB). Keep the file safe.', 4000);
    } catch (e) { console.error(e); toast('Export failed: ' + e.message, 5000); } };
  $('#w-imp').onclick = () => $('#w-file').click();
  $('#w-file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { let u = new Uint8Array(await f.arrayBuffer());
      if (u[0] === 0x7b) { const j = JSON.parse(new TextDecoder().decode(u)); if (j.format !== 'tessera-world') throw new Error('not a TESSERA world file'); const bs = atob(j.data); u = new Uint8Array(bs.length); for (let i = 0; i < bs.length; i++) u[i] = bs.charCodeAt(i); }
      if (u[0] === 0x1f && u[1] === 0x8b) u = await gz(u, false); const d = unpackSave(u);
      if (!(d && d.v === 1 && d.sim)) throw new Error('not a TESSERA world file'); if (d.L !== S.L) throw new Error('this world was made at a different detail level');
      await idbDo('readwrite', st => st.put(d, 'auto')); closeSheets(); toast('Loading the imported world…', 3000); S.tryResume = true; load();
    } catch (er) { console.error(er); toast('Import failed: ' + er.message, 5000); } };
  /* ── heat domes: now and then in summer a high stalls over mid-latitude land for one to three weeks ── */
  var DOME = { sim: null, h: [null, null], lastD: -1, cool: [0, 0] };
  function domeTick() {
    const sim = S.sim; if (!sim) return; if (DOME.sim !== sim) { DOME = { sim, h: [null, null], lastD: sim.days, cool: [0, 0] }; sim.domeAmp = [0, 0]; }
    const d = sim.days; if (d - DOME.lastD < 0.25 && d >= DOME.lastD) return; const step = Math.max(0, Math.min(d - DOME.lastD, 5)); DOME.lastD = d;
    const sD = sim.decl()[0], m = sim.mesh, el = sim.terr.elev, amp = [0, 0];
    for (let h = 0; h < 2; h++) {
      const D = DOME.h[h];
      if (D) { const t = d - D.t0; if (t > D.dur || t < 0) { DOME.h[h] = null; DOME.cool[h] = d + 4; sim.setDome(h, 0, 0, 1, 0); continue; }
        amp[h] = D.a * Math.min(1, t / 3) * Math.min(1, (D.dur - t) / 3); continue; }
      const summer = h === 0 ? sD > 0.12 : sD < -0.12; if (!summer || d < DOME.cool[h] || d < 60) continue;
      const pr = 0.06 * (1 + 0.3 * Math.max(0, sim.ghk || 0)) * step; if (Math.random() > pr) continue;
      // the simulated weather picks the spot: hot, dry land already sitting under high pressure
      const A = sim.readTex(sim.A[sim.cur]), Sx = sim.readTex(sim.S[sim.cur]); let c = -1, best = 0;
      for (let i = 0; i < m.N; i++) { const la = Math.asin(m.pos[i*3+2]) * 180 / Math.PI; if (!(el[i] > 0 && el[i] < 2200 && (h === 0 ? la : -la) > 25 && Math.abs(la) < 55)) continue;
        const slp = 1013.25 * Math.exp(A[i*4+2]), T = 0.4 * Sx[i*4] + 0.6 * (A[i*4] + 14) - 273.15, soil = Sx[i*4+2];
        if (slp < 1012 || T < 18 || Sx[i*4+3] > 2) continue; const sc = (slp - 1012) + 10 * (1 - soil) + 0.4 * (T - 18) + 2 * Math.random(); if (sc > best) { best = sc; c = i; } }
      if (c < 0) continue;
      const dur = 7 + Math.random() * 13, a = 0.8 + Math.random() * 0.6;
      DOME.h[h] = { t0: d, dur, a, c }; sim.setDome(h, m.pos[c*3], m.pos[c*3+1], m.pos[c*3+2], 0.2);
      const lat = Math.asin(m.pos[c*3+2]), lon = Math.atan2(m.pos[c*3+1], m.pos[c*3]);
      post('🥵', (a > 1.2 ? 'A fierce heat dome' : 'A heat dome') + ' parks over ' + Math.abs(lat * 57.3).toFixed(0) + '°' + (lat >= 0 ? 'N' : 'S') + ' ' + Math.abs(lon * 57.3).toFixed(0) + '°' + (lon >= 0 ? 'E' : 'W') + ': a stalled high bakes the land under clear skies for ' + Math.round(dur) + ' days or so', lat, lon);
    }
    sim.domeAmp = amp;
  }
  /* ── missions: goals to reach with the brush, volcanoes, the vortex tools and time ── */
  var MSN = null;
  const msnDone = (() => { try { return new Set(JSON.parse(localStorage.getItem('tessera.msn') || '[]')); } catch (e) { return new Set(); } })();
  function globalT() { const s = S.sim, m = s.mesh, Sx = s.readTex(s.S[s.cur]), A = s.readTex(s.A[s.cur]); let t = 0, w = 0; for (let i = 0; i < m.N; i++) { const a = m.area[i]; t += a * (0.4 * Sx[i*4] + 0.6 * (A[i*4] + 14)); w += a; } return t / w - 273.15; }
  function minSLP() { const s = S.sim, A = s.readTex(s.A[s.cur]); let mn = 1e9; for (let i = 0; i < s.mesh.N; i++) mn = Math.min(mn, A[i*4+2]); return 1013.25 * Math.exp(mn); }
  const MISSIONS = [
    { id: 'storm', icon: '🌀', t: 'Storm chaser', d: 'Brew a deep storm: get the pressure somewhere below 970 hPa. Tip: the ✎ brush “Low” over warm sea.',
      tick(st) { const p = minSLP(); st.best = Math.min(st.best || 1e9, p); return { p: Math.min(1, Math.max(0, (1005 - st.best) / 35)), s: 'Deepest low: ' + st.best.toFixed(0) + ' hPa (goal 970)', done: st.best < 970 }; } },
    { id: 'eqsnow', icon: '❄️', t: 'Snow on the equator', d: 'Get snow lying on land within 10° of the equator. Tip: high mountains and the ✎ “Cold” brush.',
      tick(st) { const s = S.sim, m = s.mesh, Sx = s.readTex(s.S[s.cur]), el = s.terr.elev; let best = 0; for (let i = 0; i < m.N; i++) if (el[i] > 0 && Math.abs(m.pos[i*3+2]) < 0.174) best = Math.max(best, Sx[i*4+3]); st.best = Math.max(st.best || 0, best); return { p: Math.min(1, st.best / 5), s: 'Deepest equatorial snow: ' + st.best.toFixed(1) + ' mm (goal 5)', done: st.best >= 5 }; } },
    { id: 'volc', icon: '🌋', t: 'Volcanic winter', d: 'Cool the whole planet by 1 °C within one year. Tip: the ✎ brush has a volcano.', limit: 1,
      start(st) { st.T0 = globalT(); st.ema = st.T0; },
      tick(st) { const T = globalT(); st.ema += (T - st.ema) * 0.15; const dT = st.T0 - st.ema; return { p: Math.min(1, Math.max(0, dT)), s: 'Cooled ' + dT.toFixed(2) + ' °C (goal 1.0)', done: dT >= 1 }; } },
    { id: 'vortex', icon: '💥', t: 'Break the vortex', d: 'Collapse a polar vortex: trigger it in ✦ Explore, or wait for one to break on its own in winter.', ev: ['💥'] },
    { id: 'outbreak', icon: '🥶', t: 'Arctic outbreak', d: 'Get frigid polar air to spill out of a broken vortex. Break one in winter, then watch.', ev: ['🥶'] },
    { id: 'nino', icon: '🌊', t: 'Monster El Niño', d: 'Witness an El Niño stronger than +2.2. Rare: speed time up and be patient.',
      tick(st) { st.best = Math.max(st.best || -9, ENSO.T); return { p: Math.min(1, Math.max(0, st.best / 2.2)), s: 'Strongest El Niño so far: ' + st.best.toFixed(2) + ' (goal 2.2)', done: st.best > 2.2 }; } },
    { id: 'record', icon: '🔥', t: 'Record breaker', d: 'Have a weather station set a record high. Place stations (tap the globe → 📍) and let the years roll.', ev: ['🔥'] },
    { id: 'desert', icon: '🏜️', t: 'Desert gardener', d: 'Shrink the world’s deserts by 2 points within two years. Tip: the ✎ “Moisture” brush on desert edges.', limit: 2,
      start(st) { st.D0 = 100 * (CB.desert || 0); },
      tick(st) { const D = 100 * (CB.desert || 0), dd = st.D0 - D; return { p: Math.min(1, Math.max(0, dd / 2)), s: 'Deserts: ' + D.toFixed(1) + '% (started at ' + st.D0.toFixed(1) + '%)', done: dd >= 2 }; } },
    { id: 'hold', icon: '🌡️', t: 'Hold the line', d: 'With nations on, keep global warming under +1.5 °C until every nation runs on clean energy. Volcanoes and the brush are allowed; the CO₂ slider is not.',
      start(st) { st.T0 = globalT(); st.ema = st.T0; st.peak = 0; },
      tick(st) { const T = globalT(); st.ema += (T - st.ema) * 0.1; const w = st.ema - st.T0; st.peak = Math.max(st.peak, w);
        const L = CIV && CIV.on ? CIV.list.filter(c => c.alive) : []; const ind = L.filter(c => c.era >= 3), g = ind.length ? Math.min(...ind.map(c => c.green || 0)) : 0;
        if (!CIV || !CIV.on) return { p: 0, s: 'Switch nations on in 🏛 first', fail: false };
        return { p: L.length && ind.length === L.length ? g : 0, s: 'Warming ' + (w >= 0 ? '+' : '') + w.toFixed(2) + ' °C (peak ' + st.peak.toFixed(2) + ', limit 1.5) · greenest laggard ' + Math.round(100 * g) + '%',
          done: L.length > 0 && ind.length === L.length && g > 0.95, fail: st.peak > 1.5 ? 'Warming passed +1.5 °C' : false }; },
      ev: { '🎚️': 'You touched the CO₂ slider' } },
  ];
  function msnRender() {
    $('#msn-score').textContent = msnDone.size + ' / ' + MISSIONS.length + ' done';
    $('#msn-list').innerHTML = MISSIONS.map(m => '<div class="msn-it' + (msnDone.has(m.id) ? ' ok' : '') + '"><div class="ic">' + m.icon + '</div><div class="tx"><b>' + m.t + (m.limit ? ' <small style="color:var(--dim);font-weight:500">· ' + m.limit + ' yr limit</small>' : '') + '</b><span>' + m.d + '</span></div><button data-m="' + m.id + '">' + (MSN && MSN.m.id === m.id ? 'Active' : msnDone.has(m.id) ? 'Again' : 'Start') + '</button></div>').join('');
    $('#msn-list').querySelectorAll('button').forEach(b => b.onclick = () => msnStart(b.dataset.m));
  }
  function msnStart(id) {
    const m = MISSIONS.find(x => x.id === id); if (!m || !S.sim) return;
    MSN = { m, st: {}, day0: S.sim.days, t: 0, end: null }; if (m.start) m.start(MSN.st);
    closeSheets(); $('#msn-bar').hidden = false; document.body.classList.add('msn-on'); $('#msn-bar').classList.remove('done'); $('#mb-i').textContent = m.icon; $('#mb-n').textContent = m.t; $('#mb-s').textContent = m.ev && !m.tick ? 'Waiting for it to happen…' : 'Starting…'; $('#mb-f').style.width = '0%';
    msnRender();
  }
  function msnEnd(ok, why) {
    if (!MSN) return; const m = MSN.m; MSN.end = performance.now();
    if (ok) { msnDone.add(m.id); try { localStorage.setItem('tessera.msn', JSON.stringify([...msnDone])); } catch (e) {} $('#msn-bar').classList.add('done'); $('#mb-f').style.width = '100%'; $('#mb-s').textContent = 'Mission complete! 🏆'; post('🏆', 'Mission complete: ' + m.t); }
    else { $('#mb-s').textContent = 'Mission failed: ' + why; toast('❌ ' + m.t + ' failed — ' + why, 5000); }
    MSN.over = true; msnRender(); setTimeout(() => { if (MSN && MSN.over) { MSN = null; $('#msn-bar').hidden = true; document.body.classList.remove('msn-on'); msnRender(); } }, 6000);
  }
  function msnPost(icon, text) {
    if (!MSN || MSN.over) return; const ev = MSN.m.ev; if (!ev) return;
    if (Array.isArray(ev)) { if (ev.includes(icon)) msnEnd(true); }
    else if (ev[icon]) msnEnd(false, ev[icon]);
  }
  function msnTick(now) {
    if (!MSN || MSN.over || !S.sim || now - MSN.t < 1500) return; MSN.t = now; const m = MSN.m, yrs = (S.sim.days - MSN.day0) / S.yearDays;
    if (m.tick) { const r = m.tick(MSN.st); $('#mb-f').style.width = Math.round(100 * r.p) + '%'; $('#mb-s').textContent = r.s + (m.limit ? ' · ' + Math.max(0, m.limit - yrs).toFixed(1) + ' yr left' : '');
      if (r.done) return msnEnd(true); if (r.fail) return msnEnd(false, r.fail); }
    if (m.limit && yrs > m.limit) msnEnd(false, 'time ran out');
  }
  $('#msnbtn').onclick = () => { if ($('#msn').classList.contains('open')) closeSheets(); else { closeSheets('#msn'); msnRender(); $('#msn').classList.add('open'); } };
  $('#mb-x').onclick = () => { if (MSN && !MSN.over) { toast('Mission abandoned'); } MSN = null; $('#msn-bar').hidden = true; document.body.classList.remove('msn-on'); msnRender(); };
  window.__tessera = S;
  S._civ = () => ({ CIV, CB }); S._warm = () => WARM; S.goTo = (la, lo, d) => goTo(la, lo, d);
  S.load = load;
  load();
})();
