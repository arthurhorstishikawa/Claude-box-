/* ───────────── World generation: mesh + terrain + lat/lon → cell lookup map (runs in a Web Worker) ───────────── */
function buildIndexMap(mesh, IW, IH) {
  const { N, pos } = mesh, BW = 256, BH = 128;
  const bin = new Int32Array(N), cnt = new Int32Array(BW * BH + 1);
  for (let i = 0; i < N; i++) {
    const z = pos[i*3+2], lon = Math.atan2(pos[i*3+1], pos[i*3]);
    const by = Math.min(BH - 1, Math.floor((Math.asin(z) / Math.PI + .5) * BH)), bx = Math.min(BW - 1, Math.floor((lon / (2 * Math.PI) + .5) * BW));
    bin[i] = by * BW + bx; cnt[bin[i] + 1]++;
  }
  for (let i = 0; i < BW * BH; i++) cnt[i+1] += cnt[i];
  const fill = cnt.slice(0, BW * BH), items = new Int32Array(N);
  for (let i = 0; i < N; i++) items[fill[bin[i]]++] = i;
  const out = new Float32Array(IW * IH * 4);
  for (let iy = 0; iy < IH; iy++) {
    const lat = ((iy + .5) / IH - .5) * Math.PI, cl = Math.cos(lat), sl = Math.sin(lat);
    const by = Math.min(BH - 1, Math.floor((iy + .5) / IH * BH));
    const rx = Math.min(BW >> 1, Math.ceil(1.6 / Math.max(cl, 0.01)) + 1);
    for (let ix = 0; ix < IW; ix++) {
      const lon = ((ix + .5) / IW - .5) * 2 * Math.PI, x = cl * Math.cos(lon), y = cl * Math.sin(lon);
      const bx = Math.min(BW - 1, Math.floor((ix + .5) / IW * BW));
      let best = -2, bi = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = by + dy; if (yy < 0 || yy >= BH) continue;
        for (let dx = -rx; dx <= rx; dx++) {
          const xx = (bx + dx + BW) % BW, b = yy * BW + xx;
          for (let q = cnt[b]; q < cnt[b+1]; q++) { const i = items[q], d = pos[i*3]*x + pos[i*3+1]*y + pos[i*3+2]*sl; if (d > best) { best = d; bi = i; } }
        }
      }
      out[(iy * IW + ix) * 4] = bi;
    }
  }
  return out;
}
function buildWorld(L, seed, progress, type) {
  progress && progress('mesh', 0.0);
  const mesh = buildMesh(L);
  progress && progress('terrain', 0.2);
  const kind = resolveWorldType(type || 'earth', seed);
  const terr = kind === 'classic' ? genTerrain(mesh, seed, 0.31) : genTerrainPlates(mesh, seed, kind);
  progress && progress('index', 0.85);
  const IW = L >= 8 ? 2048 : 1024, IH = IW >> 1;
  const idx = buildIndexMap(mesh, IW, IH);
  progress && progress('done', 1.0);
  return { mesh, terr, idx, IW, IH };
}
if (typeof self !== 'undefined' && typeof document === 'undefined') {
  self.onmessage = e => {
    const { L, seed, type } = e.data;
    const w = buildWorld(L, seed, (s, f) => self.postMessage({ progress: s, f }), type);
    const m = w.mesh, tr = w.terr;
    const tl = [m.tv.buffer, m.vp.buffer, m.nbr.buffer, m.pos.buffer, m.g.buffer, m.area.buffer, tr.elev.buffer, tr.lvl.buffer, tr.walls.buffer, w.idx.buffer];
    self.postMessage({ done: true, world: w }, tl);
  };
}
