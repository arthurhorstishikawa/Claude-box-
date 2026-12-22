// The model landscape: heights, ground types, and the water that runs over it.
// No rendering in here, so the whole thing can be run and tested on its own.
{
  const SIZE = 96, HALF = SIZE / 2;      // world is 96 x 96 units; the car is about 2.3 long
  const N = 449, CELL = SIZE / (N - 1);  // simulation grid
  const POND_LEVEL = -0.75;
  const GRASS = 0, SAND = 1, DIRT = 2, GRAVEL = 3;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const hash = (x, y) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  function noise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    return lerp(lerp(hash(ix, iy), hash(ix + 1, iy), fx), lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), fx), fy);
  }
  const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1 + 3) * 0.3 + noise(x * 4.3 + 1, y * 4.3 + 9) * 0.15;

  // ---------------------------------------------------------------- planning a garden
  // Everything about the layout comes from the seed: the lie of the land, where the pond and
  // dunes sit, who lives where, and how the lanes wind between them.
  function planGarden(seed) {
    const r = rng(seed), ox = Math.floor(r() * 4000) + 200, oz = Math.floor(r() * 4000) + 200;
    const n = (x, z) => noise(x + ox, z + oz), f = (x, z) => fbm(x + ox, z + oz);
    const between = (a, b) => a + (b - a) * r();

    // --- hills: warped noise with some ridges, then worn down by running water ---
    const M = 192, U = SIZE / (M - 1), land = new Float32Array(M * M);
    const amp = between(7, 13), ridge = between(0, 4), scale = between(0.03, 0.045);
    for (let z = 0; z < M; z++) for (let x = 0; x < M; x++) {
      const X = x * U, Z = z * U, wx = (f(X * 0.03 + 50, Z * 0.03) - 0.5) * 26, wz = (f(X * 0.03, Z * 0.03 + 90) - 0.5) * 26;
      const a = f((X + wx) * scale, (Z + wz) * scale), b = 1 - Math.abs(f((X - wz) * scale * 0.9 + 300, (Z + wx) * scale * 0.9) * 2 - 1);
      land[z * M + x] = (a - 0.5) * amp + (b - 0.75) * ridge + 0.8;
    }
    erode(land, M, r);
    for (let i = 0; i < land.length; i++) if (land[i] < 0) land[i] *= 0.18; // low ground flattens into meadows, above the pond
    // smooth (cubic B-spline) lookup so the coarse grid never shows
    const spline = t => [(1 - t) ** 3 / 6, (3 * t * t * t - 6 * t * t + 4) / 6, (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, (t * t * t) / 6];
    const landAt = (x, z) => {
      const fx = clamp((x + HALF) / U, 0, M - 1.001), fz = clamp((z + HALF) / U, 0, M - 1.001), ix = fx | 0, iz = fz | 0;
      const a = spline(fx - ix), b = spline(fz - iz);
      let s = 0;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) s += a[i] * b[j] * land[clamp(iz + j - 1, 0, M - 1) * M + clamp(ix + i - 1, 0, M - 1)];
      return s;
    };

    // --- pond: in the lowest hollow of a few candidates ---
    const pond = { r: between(6, 9.5), level: POND_LEVEL, x: 0, z: 0 };
    let low = Infinity;
    for (let i = 0; i < 14; i++) {
      const x = between(-26, 26), z = between(-26, 26), h = landAt(x, z);
      if (h < low) { low = h; pond.x = x; pond.z = z; }
    }
    const pondDist = (x, z) => Math.hypot(x - pond.x, z - pond.z) + (n(x * 0.2, z * 0.2) - 0.5) * 4.5;

    // --- dunes: the top slice of a slow noise field, so every garden has some but never too much ---
    const field = (x, z) => n(x * 0.034 + 700, z * 0.034) + (n(x * 0.15, z * 0.15 + 40) - 0.5) * 0.16;
    const samples = [];
    for (let z = -HALF; z < HALF; z += 3) for (let x = -HALF; x < HALF; x += 3) samples.push(field(x, z));
    samples.sort((a, b) => a - b);
    const cutoff = samples[Math.floor(samples.length * between(0.74, 0.88))];
    const duneAt = (x, z) => smooth(cutoff - 0.02, cutoff + 0.06, field(x, z));
    const da = between(0, Math.PI), dx = Math.cos(da) * 0.38, dz = Math.sin(da) * 0.38, dh = between(1.3, 2);

    const baseHeight = (x, z) => {
      let h = landAt(x, z);
      const dune = duneAt(x, z);
      if (dune > 0) h = lerp(h, h * 0.45 + 0.4 + Math.pow(Math.max(0, 1.03 - Math.hypot(Math.sin(x * dx + z * dz + n(x * 0.06, z * 0.06) * 4.5), 0.25)), 1.25) * dh * (0.5 + n(x * 0.07 + 9, z * 0.07)), dune);
      const d = pondDist(x, z);
      h = lerp(h, -0.45 + (d - pond.r) * 0.08, smooth(pond.r + 10, pond.r + 1.5, d));
      return lerp(h, -1.95, smooth(pond.r + 1.2, 2, d));
    };

    // --- houses: home first, then neighbours, all spread out and on fairly level ground ---
    const steep = (x, z) => Math.hypot(baseHeight(x + 3, z) - baseHeight(x - 3, z), baseHeight(x, z + 3) - baseHeight(x, z - 3));
    const houses = [], ids = ['teapot', 'can', 'pot', 'mushroom', 'birdhouse'];
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    for (const id of ['home', ...ids]) {
      const pad = id === 'home' ? 7.5 : 3, edge = HALF - (id === 'home' ? 13 : 8);
      let best = null, score = Infinity;
      for (let t = 0; t < 90; t++) {
        const x = between(-edge, edge), z = between(-edge, edge);
        if (Math.hypot(x - pond.x, z - pond.z) < pond.r + pad + 6) continue;
        const near = houses.reduce((m, h) => Math.min(m, Math.hypot(h.x - x, h.z - z)), 99);
        if (near < 19) continue;
        const s = steep(x, z) + duneAt(x, z) * 4 - Math.min(near, 34) * 0.04;
        if (s < score) { score = s; best = { id, x, z, pad }; }
      }
      if (best) houses.push(best);
    }
    // face the gate towards the middle of things, turned a little
    houses.forEach((h, i) => {
      const a = Math.atan2(-h.x * 0.8 + pond.x * 0.2, -h.z * 0.8 + pond.z * 0.2) + between(-0.6, 0.6), L = i ? between(8.5, 11) : 13;
      h.kind = i === 0 || i % 2 === 0 ? GRAVEL : DIRT;
      h.stop = { x: h.x + Math.sin(a) * 4.6, z: h.z + Math.cos(a) * 4.6 };
      h.gate = [clamp(h.x + Math.sin(a) * L, 5 - HALF, HALF - 5), clamp(h.z + Math.cos(a) * L, 5 - HALF, HALF - 5)];
      h.face = a;
    });

    // --- lanes: cheapest routes over the land, happy to join up with a lane that is already there ---
    const Q = 64, C = SIZE / Q, cost = new Float32Array(Q * Q), used = new Uint8Array(Q * Q);
    const at = i => [((i % Q) + 0.5) * C - HALF, (Math.floor(i / Q) + 0.5) * C - HALF];
    const cell = p => clamp(Math.floor((p[1] + HALF) / C), 0, Q - 1) * Q + clamp(Math.floor((p[0] + HALF) / C), 0, Q - 1);
    for (let i = 0; i < Q * Q; i++) {
      const [x, z] = at(i), rim = HALF - Math.max(Math.abs(x), Math.abs(z));
      cost[i] = 1 + steep(x, z) * 0.9 + duneAt(x, z) * 0.8 + n(x * 0.13 + 5, z * 0.13) * 3 + smooth(6, 2, rim) * 5;
      if (Math.hypot(x - pond.x, z - pond.z) < pond.r + 3.5) cost[i] += 60;
      for (const h of houses) if (Math.hypot(x - h.x, z - h.z) < h.pad + 1.5) cost[i] += 40;
    }
    const route = (from, to) => {
      const a = cell(from), b = cell(to), D = new Float32Array(Q * Q).fill(Infinity), prev = new Int32Array(Q * Q).fill(-1), open = new Set([a]);
      D[a] = 0;
      while (open.size) {
        let i = -1;
        for (const k of open) if (i < 0 || D[k] < D[i]) i = k;
        if (i === b) break;
        open.delete(i);
        const x = i % Q, z = Math.floor(i / Q);
        for (let qz = -1; qz <= 1; qz++) for (let qx = -1; qx <= 1; qx++) {
          const X = x + qx, Z = z + qz, j = Z * Q + X;
          if ((!qx && !qz) || X < 0 || Z < 0 || X >= Q || Z >= Q) continue;
          const d = D[i] + Math.hypot(qx, qz) * (used[j] ? 0.35 : 1) * (cost[i] + cost[j]) * 0.5;
          if (d < D[j]) { D[j] = d; prev[j] = i; open.add(j); }
        }
      }
      const out = [to.slice()];
      for (let i = prev[b]; i >= 0 && i !== a; i = prev[i]) { out.push(at(i)); used[i] = 1; }
      out.push(from.slice());
      for (let pass = 0; pass < 5; pass++) for (let q = 1; q < out.length - 1; q++) for (const m of [0, 1]) out[q][m] = (out[q - 1][m] + out[q][m] * 2 + out[q + 1][m]) / 4;
      return out.reverse();
    };
    const paths = [], lane = (a, b) => paths.push({ pts: curve(route(a, b), 0.4), w: 1.7, kind: DIRT });
    const joined = [houses[0]], rest = houses.slice(1);
    const gap = (a, b) => Math.hypot(a.gate[0] - b.gate[0], a.gate[1] - b.gate[1]);
    while (rest.length) {
      let pick = [Infinity];
      for (const a of joined) rest.forEach((b, i) => { if (gap(a, b) < pick[0]) pick = [gap(a, b), a, b, i]; });
      lane(pick[1].gate, pick[2].gate); joined.push(pick[2]); rest.splice(pick[3], 1);
    }
    if (houses.length > 3) lane(houses[houses.length - 1].gate, houses[1].gate); // closes a loop
    const far = houses[2] || houses[0], side = r() < 0.5 ? 0 : 1, out = far.gate.slice(); // one lane leaves the garden
    out[side] = Math.sign(out[side] || 1) * (HALF - 0.1);
    lane(far.gate, out);
    for (const h of houses) {
      const L = Math.hypot(h.gate[0] - h.stop.x, h.gate[1] - h.stop.z), b = between(-0.13, 0.13) * L, s = h.stop;
      const mid = [(h.gate[0] + s.x) / 2 - ((h.gate[1] - s.z) / L) * b, (h.gate[1] + s.z) / 2 + ((h.gate[0] - s.x) / L) * b];
      paths.push({ pts: curve([h.gate, mid, [s.x, s.z]], 0.4), w: 1.35, kind: h.kind, house: h });
    }
    return { n, pond, pondDist, duneAt, baseHeight, houses, paths };
  }

  // Raindrops roll downhill, pick up soil where they run fast and drop it where they slow.
  function erode(h, M, r) {
    for (let d = 0; d < 26000; d++) {
      let x = 1 + r() * (M - 3), z = 1 + r() * (M - 3), dx = 0, dz = 0, speed = 1, water = 1, soil = 0;
      for (let step = 0; step < 34; step++) {
        const ix = x | 0, iz = z | 0, k = iz * M + ix, u = x - ix, v = z - iz;
        const a = h[k], b = h[k + 1], c = h[k + M], e = h[k + M + 1];
        const gx = (b - a) * (1 - v) + (e - c) * v, gz = (c - a) * (1 - u) + (e - b) * u, here = lerp(lerp(a, b, u), lerp(c, e, u), v);
        dx = dx * 0.25 - gx * 0.75; dz = dz * 0.25 - gz * 0.75;
        const L = Math.hypot(dx, dz);
        if (L < 1e-5) break;
        dx /= L; dz /= L; x += dx; z += dz;
        if (x < 1 || z < 1 || x > M - 2.01 || z > M - 2.01) break;
        const jx = x | 0, jz = z | 0, j = jz * M + jx, p = x - jx, q = z - jz;
        const drop = lerp(lerp(h[j], h[j + 1], p), lerp(h[j + M], h[j + M + 1], p), q) - here;
        const can = Math.max(-drop, 0.004) * speed * water * 3.2;
        let put;
        if (soil > can || drop > 0) put = drop > 0 ? Math.min(drop, soil) : (soil - can) * 0.25;
        else put = -Math.min((can - soil) * 0.22, -drop);
        soil -= put;
        h[k] += put * (1 - u) * (1 - v); h[k + 1] += put * u * (1 - v); h[k + M] += put * (1 - u) * v; h[k + M + 1] += put * u * v;
        speed = Math.sqrt(Math.max(0.01, speed * speed - drop * 2.5)); water *= 0.96;
      }
    }
  }

  // Catmull-Rom through the knots, resampled at an even step.
  function curve(knots, step) {
    const out = [], at = i => knots[clamp(i, 0, knots.length - 1)];
    for (let i = 0; i < knots.length - 1; i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)], k = Math.max(1, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step));
      for (let j = 0; j < k; j++) {
        const t = j / k, q = m => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t * t * t);
        out.push([q(0), q(1)]);
      }
    }
    out.push(knots[knots.length - 1].slice());
    return out;
  }

  // Finds where storm runoff would go: flood the map upward from its edges and the pond so every
  // cell knows its way downhill, count how much land drains through each one, and keep the busiest
  // lines. Each becomes a winding channel with its own graded bed, dry until a storm fills it.
  function carveStreams(H, houses, pond, kind, seed) {
    const M = N >> 1, step = 2, size = M * M;
    const h = new Float32Array(size), down = new Int32Array(size).fill(-1), seen = new Uint8Array(size), order = [];
    const px = i => (i % M) * step * CELL - HALF, pz = i => Math.floor(i / M) * step * CELL - HALF;
    for (let i = 0; i < size; i++) {
      h[i] = H[Math.floor(i / M) * step * N + (i % M) * step];
      for (const c of houses) if (Math.hypot(px(i) - c.x, pz(i) - c.z) < c.pad + 1) h[i] += 4; // flow round the houses
    }
    const heap = [], key = new Float32Array(size);
    const push = i => {
      let c = heap.push(i) - 1;
      while (c > 0) { const p = (c - 1) >> 1; if (key[heap[p]] <= key[i]) break; heap[c] = heap[p]; c = p; }
      heap[c] = i;
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        let c = 0;
        for (;;) {
          let k = c * 2 + 1;
          if (k >= heap.length) break;
          if (k + 1 < heap.length && key[heap[k + 1]] < key[heap[k]]) k++;
          if (key[heap[k]] >= key[last]) break;
          heap[c] = heap[k]; c = k;
        }
        heap[c] = last;
      }
      return top;
    };
    for (let i = 0; i < size; i++) {
      const x = i % M, z = Math.floor(i / M), edge = !x || !z || x === M - 1 || z === M - 1;
      if (edge || (h[i] < pond.level && Math.hypot(px(i) - pond.x, pz(i) - pond.z) < pond.r + 4)) { seen[i] = 1; key[i] = h[i]; push(i); }
    }
    while (heap.length) {
      const i = pop(), x = i % M, z = Math.floor(i / M);
      order.push(i);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Z = z + dz, j = Z * M + X;
        if (X < 0 || Z < 0 || X >= M || Z >= M || seen[j]) continue;
        seen[j] = 1; down[j] = i;
        key[j] = Math.max(h[j], key[i] + 0.0005 * Math.hypot(dx, dz)); push(j);
      }
    }
    const acc = new Float32Array(size).fill(1);
    for (let q = size - 1; q >= 0; q--) if (down[order[q]] >= 0) acc[down[order[q]]] += acc[order[q]];

    // flowMap: direction and speed (r,g), how much this is stream bed (b), depth when brim-full (a)
    const MIN = 620, flowMap = new Uint8Array(N * N * 4), near = new Float32Array(N * N).fill(9), ground = H.slice(), stones = [], r = rng(seed + 31);
    const fed = new Uint8Array(size), done = new Uint8Array(size), surface = new Float32Array(size), outlets = [];
    for (let i = 0; i < size; i++) if (acc[i] >= MIN && down[i] >= 0) fed[down[i]] = 1;
    for (let i = 0; i < flowMap.length; i += 4) flowMap[i] = flowMap[i + 1] = 128;
    const cellOf = (x, z) => clamp(Math.round((z + HALF) / CELL), 0, N - 1) * N + clamp(Math.round((x + HALF) / CELL), 0, N - 1);
    for (let i = 0; i < size; i++) {
      if (acc[i] < MIN || fed[i]) continue;
      const line = [], ids = [];
      let j = i, joins = -1;
      for (; j >= 0; j = down[j]) { line.push([px(j), pz(j), acc[j]]); ids.push(j); if (done[j]) { joins = j; break; } done[j] = 1; }
      const n = line.length, last = n - 1;
      if (n < 14) { if (joins < 0) for (const q of ids) surface[q] = h[q]; else for (const q of ids) if (q !== joins) surface[q] = surface[joins]; continue; }
      const end = line[last], offEdge = joins < 0 && Math.max(Math.abs(end[0]), Math.abs(end[1])) > HALF - 1;
      // relax the grid-stepped line into curves, then let it meander
      for (let pass = 0; pass < 14; pass++) for (let q = 1; q < last; q++) for (const m of [0, 1]) line[q][m] = (line[q - 1][m] + line[q][m] * 2 + line[q + 1][m]) / 4;
      const dir = line.map((_, q) => { const a = line[Math.max(0, q - 2)], b = line[Math.min(last, q + 2)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; });
      const bend = line.map((_, q) => (noise(q * 0.13 + i, 3.7) - 0.5) * 2.6 * smooth(0, 10, q) * smooth(0, 10, last - q));
      line.forEach((p, q) => { p[0] -= dir[q][1] * bend[q]; p[1] += dir[q][0] * bend[q]; });
      line.forEach((_, q) => { const a = line[Math.max(0, q - 1)], b = line[Math.min(last, q + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; dir[q] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; });
      // water level: just under the banks, never uphill, stepping down through pools and little falls
      const bank = line.map(p => ground[cellOf(p[0], p[1])]), lvl = new Float32Array(n), foot = joins >= 0 ? surface[joins] : offEdge ? -99 : pond.level;
      for (let q = last; q >= 0; q--) { let g = 0, c = 0; for (let t = -3; t <= 3; t++) if (bank[q + t] !== undefined) { g += bank[q + t]; c++; } lvl[q] = Math.max(g / c - 0.1, q < last ? lvl[q + 1] : foot, foot); }
      if (foot > -90) lvl[last] = foot;
      for (let q = 0; q <= last; q++) { const S = 0.34, t = lvl[q] / S, step = (Math.floor(t) + smooth(0.55, 1, t - Math.floor(t))) * S; lvl[q] = Math.max(lerp(lvl[q], step, 0.6 * smooth(0, 8, last - q)), foot); }
      ids.forEach((id, q) => { if (id !== joins) surface[id] = lvl[q]; });
      if (offEdge) outlets.push({ x: clamp(end[0], -HALF, HALF), z: clamp(end[1], -HALF, HALF), size: Math.min(1, end[2] / 3000) });
      const wide = line.map((p, q) => { const big = Math.min(1, 0.4 + p[2] / 5000) * smooth(0, 18, q), ford = kind[cellOf(p[0], p[1])] >= DIRT; return { R: (0.35 + big * 0.62 + (noise(q * 0.3, i) - 0.5) * 0.25) * (ford ? 1.3 : 1), D: (0.05 + big * 0.22) * (ford ? 0.75 : 1), on: smooth(0, 6, q) }; });
      line.forEach((p, q) => {
        const { R, D, on } = wide[q], span = R * 2.2, [dx, dz] = dir[q], fall = Math.max(0, lvl[Math.max(0, q - 1)] - lvl[Math.min(last, q + 1)]) / 0.86;
        const speed = clamp(0.9 + fall * 9, 0.9, 4.4) / 4.5;
        for (let zi = Math.max(0, Math.ceil((p[1] - span + HALF) / CELL)); zi <= Math.min(N - 1, (p[1] + span + HALF) / CELL); zi++)
          for (let xi = Math.max(0, Math.ceil((p[0] - span + HALF) / CELL)); xi <= Math.min(N - 1, (p[0] + span + HALF) / CELL); xi++) {
            const ex = xi * CELL - HALF - p[0], ez = zi * CELL - HALF - p[1], u = Math.hypot(ex, ez) / R, k = zi * N + xi;
            if (u >= near[k] || u > 2.2) continue;
            near[k] = u;
            const along = ex * dx + ez * dz, o = clamp(q + Math.sign(along), 0, last), L = lerp(lvl[q], lvl[o], clamp(Math.abs(along) / 0.43, 0, 0.5));
            const bed = u < 1 ? L - D * (1 - u * u) : L + 0.07 * smooth(1, 1.35, u) + Math.max(0, u - 1.35) * 0.1; // a rounded bed between low banks
            H[k] = lerp(ground[k], bed, smooth(2.2, 1.35, u) * on);
            const f = smooth(1.9, 0.5, u) * on, depth = L - H[k];
            flowMap[k * 4] = 128 + dx * speed * 127; flowMap[k * 4 + 1] = 128 + dz * speed * 127; flowMap[k * 4 + 2] = f * 255; flowMap[k * 4 + 3] = u < 1.7 && on > 0.3 ? clamp((depth + 0.1) / 0.6 * 255, 1, 255) : 0;
          }
        if (q > 14 && q < last - 6 && r() < 0.3 && kind[cellOf(p[0], p[1])] < DIRT) { const a = (r() - 0.5) * 1.7 * R; stones.push({ x: p[0] - dz * a, z: p[1] + dx * a, s: 0.2 + r() * r() * 0.42 }); }
      });
    }
    // water piles up against a stone and breaks white just below it
    for (const t of stones) { const c = cellOf(t.x, t.z), dx = (flowMap[c * 4] - 128) / 127, dz = (flowMap[c * 4 + 1] - 128) / 127, L = Math.hypot(dx, dz) || 1; for (let q = 0; q < 4; q++) { const k = cellOf(t.x + dx / L * q * CELL, t.z + dz / L * q * CELL), v = Math.max(Math.hypot(flowMap[k * 4] - 128, flowMap[k * 4 + 1] - 128), 1), up = Math.min(125, v + (72 - q * 14) * Math.min(1, t.s * 2.4)) / v; flowMap[k * 4] = 128 + (flowMap[k * 4] - 128) * up; flowMap[k * 4 + 1] = 128 + (flowMap[k * 4 + 1] - 128) * up; } }
    const streamCells = [];
    for (let k = 0; k < N * N; k++) if (near[k] < 0.6 && flowMap[k * 4 + 2] > 150) streamCells.push(k);
    return { flowMap, outlets, streamCells, stones };
  }

  function createWorld(seed) {
    const { n: noise, pond, pondDist, duneAt, baseHeight, houses, paths } = planGarden(seed);
    const world = {};
    const H = new Float32Array(N * N);      // ground height, including ruts pressed in by tyres
    const splat = new Uint8Array(N * N * 4); // r sand, g dirt, b gravel, a unused
    const kind = new Uint8Array(N * N);
    const roadDist = new Float32Array(N * N).fill(99);

    // --- lane heights: follow the land, but smoothed so the road rides over it ---
    for (const p of paths) {
      const raw = p.pts.map(q => Math.max(baseHeight(q[0], q[1]), -0.2)), n = raw.length;
      p.y = raw.map((_, i) => {
        let s = 0;
        for (let k = -9; k <= 9; k++) s += raw[clamp(i + k, 0, n - 1)];
        return s / 19;
      });
    }
    // where lanes meet they agree on a height
    const meet = new Map();
    for (const p of paths) for (const i of [0, p.pts.length - 1]) { const k = p.pts[i].map(v => v.toFixed(2)).join(); if (!meet.has(k)) meet.set(k, []); meet.get(k).push(p.y[i]); }
    for (const p of paths) {
      const n = p.pts.length, off = i => { const l = meet.get(p.pts[i].map(v => v.toFixed(2)).join()); return l.reduce((a, b) => a + b) / l.length - p.y[i]; };
      const a = off(0), b = off(n - 1);
      p.y = p.y.map((y, i) => y + a * smooth(Math.min(16, n * 0.6), 0, i) + b * smooth(Math.min(16, n * 0.6), 0, n - 1 - i));
      if (p.house) p.house.y = p.y[n - 1];
    }

    // nearest path point per cell, per path
    const sumW = new Float32Array(N * N), sumY = new Float32Array(N * N), maxW = new Float32Array(N * N);
    const wDirt = new Float32Array(N * N), wGravel = new Float32Array(N * N), wheel = new Float32Array(N * N);
    const toCell = v => (v + HALF) / CELL;
    for (const p of paths) {
      const best = new Map();
      p.pts.forEach((q, i) => {
        const endPad = p.house ? smooth(4.5, 0, (p.pts.length - 1 - i) * 0.4) * 1.3 : 0; // turning circle by the house
        const w = p.w + endPad, R = w + 3.2;
        const x0 = Math.max(0, Math.ceil(toCell(q[0] - R))), x1 = Math.min(N - 1, Math.floor(toCell(q[0] + R)));
        const z0 = Math.max(0, Math.ceil(toCell(q[1] - R))), z1 = Math.min(N - 1, Math.floor(toCell(q[1] + R)));
        for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
          const d = Math.hypot(x * CELL - HALF - q[0], z * CELL - HALF - q[1]) - w, k = z * N + x, b = best.get(k);
          if (d < R - w && (!b || d < b[0])) best.set(k, [d, p.y[i], w]);
        }
      });
      for (const [k, [d, y, w]] of best) {
        const t = smooth(3.2, 0, d);
        sumW[k] += t * t; sumY[k] += y * t * t;
        maxW[k] = Math.max(maxW[k], t);
        roadDist[k] = Math.min(roadDist[k], d);
        const x = (k % N) * CELL - HALF, z = Math.floor(k / N) * CELL - HALF;
        const edge = smooth(0.25, -0.35, d + (noise(x * 1.3, z * 1.3) - 0.5) * 0.9);
        const arr = p.kind === DIRT ? wDirt : wGravel;
        arr[k] = Math.max(arr[k], edge);
        wheel[k] = Math.max(wheel[k], Math.exp(-(((d + w - 0.55) / 0.24) ** 2)) * edge);
      }
    }

    for (let zi = 0; zi < N; zi++) for (let xi = 0; xi < N; xi++) {
      const k = zi * N + xi, x = xi * CELL - HALF, z = zi * CELL - HALF;
      let h = baseHeight(x, z);
      for (const c of houses) h = lerp(h, c.y, smooth(c.pad + 2.5, c.pad, Math.hypot(x - c.x, z - c.z)));
      if (sumW[k] > 0) h = lerp(h, sumY[k] / sumW[k], maxW[k]);

      const pd = pondDist(x, z) - pond.r;
      let sand = Math.max(duneAt(x, z), smooth(5.8, 2.8, pd + (noise(x * 0.5, z * 0.5) - 0.5) * 3));
      let gravel = wGravel[k], dirt = wDirt[k] * (1 - gravel);
      const drift = duneAt(x, z) * smooth(0.45, 0.7, noise(x * 0.3 + 4, z * 0.3)); // sand blown across the lane
      dirt *= 1 - drift * 0.9;
      const hard = dirt + gravel;
      sand *= 1 - hard;

      // Lanes sit a little low and are full of dips: that is where the water ends up.
      const pot = smooth(0.52, 0.8, noise(x * 0.36 + 31, z * 0.36 + 17)) * 0.46 + smooth(0.6, 0.85, noise(x * 1.1 + 3, z * 1.1 + 8)) * 0.12;
      const crown = clamp(-roadDist[k] / 1.3, 0, 1);
      h += hard * (crown * 0.1 - 0.02 - pot) - wheel[k] * 0.035;
      h += (1 - hard) * (noise(x * 0.9, z * 0.9) - 0.5) * 0.2 + hard * (noise(x * 1.9, z * 1.9) - 0.5) * 0.05;

      H[k] = h;
      splat[k * 4] = sand * 255; splat[k * 4 + 1] = dirt * 255; splat[k * 4 + 2] = gravel * 255; splat[k * 4 + 3] = 255;
      kind[k] = gravel > 0.5 ? GRAVEL : dirt > 0.5 ? DIRT : sand > 0.5 ? SAND : GRASS;
    }

    const { flowMap, outlets, streamCells, stones } = carveStreams(H, houses, pond, kind, seed);

    // --- water ---
    const W = new Float32Array(N * N);     // standing water depth
    const damp = new Float32Array(N * N);  // soaked ground, lingers after a puddle drains
    const track = new Float32Array(N * N); // tyre marks
    const rut = new Float32Array(N * N);   // how far tyres have pressed the ground down
    const state = new Uint8Array(N * N * 4);
    const hardCells = [];
    for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) if (kind[z * N + x] >= DIRT) hardCells.push(z * N + x);
    const isHard = Uint8Array.from(kind, k => (k >= DIRT ? 1 : 0));

    // Rain lands on every cell. Grass and sand soak it up at once; packed dirt and gravel
    // shed it downhill, so puddles collect wherever the lane dips (or where you left ruts).
    // This cheap version runs away from the car; next to it the wave solver below moves the water.
    function flow(dt, rain, from, to, back, first) {
      const gain = rain * 0.0095 * dt, loss = (rain > 0.25 ? 0.0016 : 0.0042) * dt, n = hardCells.length;
      for (let q = from; q < to; q++) {
        const i = hardCells[back ? n - 1 - q : q], z = (i / N) | 0, x = i - z * N;
        let w = W[i];
        if (first) w = Math.max(0, w + gain - loss);
        if (w > 0.0004 && !(x >= winX && z >= winZ && x < winX + M && z < winZ + M)) {
          const g = H[i];
          for (let m = 0; m < 4; m++) {
            const j = i + (m === 0 ? 1 : m === 1 ? -1 : m === 2 ? N : -N);
            const diff = g + w - H[j] - W[j];
            if (diff > 0) {
              const f = Math.min(w, diff) * 0.24;
              w -= f;
              if (isHard[j]) W[j] += f;
            }
          }
        }
        W[i] = w;
      }
    }

    // --- waves ---
    // Shallow-water solver in a window that follows the car. Water has momentum here: it is shoved
    // aside by the car, sloshes back, runs over the lip of a puddle and reflects off banks.
    // Lane water moves for real (W); pond and streams carry waves on top of their level (eta).
    const M = 128, GRAV = 14, WALL = 0, LANE = 1, OPEN = 2;
    const eta = new Float32Array(N * N), velX = new Float32Array(N * N), velZ = new Float32Array(N * N), foam = new Float32Array(N * N), hull = new Float32Array(N * N);
    const dep = new Float32Array(M * M), srf = new Float32Array(M * M), mode = new Uint8Array(M * M), wave = new Uint8Array(M * M * 4).fill(128);
    const pondCell = Uint8Array.from(H, (_, i) => (pondDist((i % N) * CELL - HALF, ((i / N) | 0) * CELL - HALF) < pond.r + 4 ? 1 : 0));
    let winX = 1, winZ = 1, hullCells = [], quiet = false;
    // Stream depth. The level drops evenly along the whole channel, so shallow edges dry out first.
    const runAt = i => { const b = flowMap[i * 4 + 3]; return b ? Math.max(0, b / 425 - 0.1 - (1 - world.runoff) * 0.3) : 0; };
    const runNear = (x, z) => { const fx = clamp(toCell(x), 0, N - 1.001), fz = clamp(toCell(z), 0, N - 1.001), k = (fz | 0) * N + (fx | 0), tx = fx % 1, tz = fz % 1; return lerp(lerp(runAt(k), runAt(k + 1), tx), lerp(runAt(k + N), runAt(k + N + 1), tx), tz); };

    function moveWindow(x, z) {
      const nx = clamp(Math.round(toCell(x)) - M / 2, 1, N - 2 - M), nz = clamp(Math.round(toCell(z)) - M / 2, 1, N - 2 - M);
      if (Math.abs(nx - winX) < 4 && Math.abs(nz - winZ) < 4) return;
      for (let j = nz; j < nz + M; j++) for (let i = nx; i < nx + M; i++) if (i < winX || j < winZ || i >= winX + M || j >= winZ + M) { const k = j * N + i; eta[k] = velX[k] = velZ[k] = foam[k] = 0; }
      winX = nx; winZ = nz;
    }
    // Which water, how deep and how high is each cell of the window?
    function survey() {
      let wet = 0;
      for (let j = 0, o = 0; j < M; j++) for (let i = 0, k = (winZ + j) * N + winX; i < M; i++, k++, o++) {
        const h = H[k]; let d = pondCell[k] ? pond.level - h : 0;
        if (d < 0.01) d = world.runoff > 0.02 ? runAt(k) : 0;
        if (d > 0.02) { if (W[k]) W[k] *= 0.96; mode[o] = OPEN; dep[o] = d; srf[o] = eta[k]; wet++; }
        else { eta[k] = 0; if (isHard[k]) { mode[o] = LANE; dep[o] = W[k]; srf[o] = h + W[k]; if (W[k] > 0.004) wet++; } else { mode[o] = WALL; dep[o] = 0; srf[o] = h; } }
      }
      return wet;
    }
    function face(vel, k, o, ko, oo, dt) { // speed through one cell edge, then the water it carries
      const a = mode[o], b = mode[oo]; let v = vel[k], q;
      if (a === OPEN && b === OPEN) {
        v = (v + (GRAV * dt / CELL) * (srf[o] - srf[oo])) * 0.994; vel[k] = v;
        q = v * (dep[o] + dep[oo]) * 0.5 * dt / CELL; eta[k] -= q; eta[ko] += q; return;
      }
      if ((a === LANE || b === LANE) && a !== OPEN && b !== OPEN) {
        if (dep[o] < 0.0015 && dep[oo] < 0.0015) { vel[k] = 0; return; }
        const depth = Math.max(srf[o], srf[oo]) - Math.max(srf[o] - dep[o], srf[oo] - dep[oo]);
        if (depth < 0.0015) { vel[k] = 0; return; }
        v = (v + (GRAV * dt / CELL) * (srf[o] - srf[oo])) / (1 + dt * (0.35 + 0.03 / depth)); v = clamp(v, -3, 3);
        const from = v > 0 ? dep[o] : dep[oo]; if (from <= 0) { vel[k] = 0; return; }
        vel[k] = v; q = clamp(v * Math.min(depth, from) * dt / CELL, -from * 0.22, from * 0.22);
        if (a === LANE) W[k] = Math.max(0, W[k] - q); if (b === LANE) W[ko] = Math.max(0, W[ko] + q); return; // what runs onto grass soaks in
      }
      vel[k] = 0;
    }
    function stepWaves(dt) {
      quiet = !survey(); if (quiet) return;
      for (let j = 0; j < M - 1; j++) for (let i = 0, k = (winZ + j) * N + winX, o = j * M; i < M - 1; i++, k++, o++) {
        if (mode[o] || mode[o + 1]) face(velX, k, o, k + 1, o + 1, dt); else velX[k] = 0;
        if (mode[o] || mode[o + M]) face(velZ, k, o, k + N, o + M, dt); else velZ[k] = 0;
        if (foam[k] > 0.004) foam[k] *= 0.972; else foam[k] = 0;
        if (eta[k]) { const rim = Math.min(i, j, M - 2 - i, M - 2 - j); eta[k] *= rim < 8 ? 0.9 : 0.9985; } // waves die out at the window's rim instead of bouncing
      }
    }
    // The car takes up room: water rises where the hull arrives, drops where it leaves, and is dragged along.
    // `under(lx, lz)` gives the height of the car's underside at a point in its own frame.
    function displace(car, under, dt) {
      const old = hullCells; hullCells = [];
      const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw), cx = Math.round(toCell(car.x)), cz = Math.round(toCell(car.z)), speed = Math.hypot(car.vx, car.vz);
      const put = (k, b) => { const d = clamp((b - hull[k]) * 0.6, -0.16, 0.16); hull[k] = b; if (!d) return; if (pondCell[k] || runAt(k) > 0.02) eta[k] = clamp(eta[k] + d, -0.3, 0.3); else if (isHard[k]) W[k] = Math.max(0, W[k] + (d > 0 ? Math.min(d, W[k]) : d)); };
      if (!quiet && !car.over) for (let j = -7; j <= 7; j++) for (let i = -7; i <= 7; i++) {
        const x = cx + i, z = cz + j; if (x <= winX || z <= winZ || x >= winX + M - 1 || z >= winZ + M - 1) continue;
        const k = z * N + x, dx = x * CELL - HALF - car.x, dz = z * CELL - HALF - car.z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        const cover = clamp((0.56 - Math.abs(lx)) / 0.2, 0, 1) * clamp((1.24 - Math.abs(lz)) / 0.24, 0, 1);
        const deep = pondCell[k] && pond.level - H[k] > 0.01 ? pond.level - H[k] : Math.max(isHard[k] ? W[k] : 0, runAt(k)); if (deep < 0.012 || !cover) continue;
        const tyre = clamp(1 - Math.hypot(Math.abs(lx) - 0.41, Math.abs(lz) - 0.8) / 0.32, 0, 1), body = clamp(H[k] + deep - under(lx, lz), 0, deep);
        const b = Math.max(body * cover, tyre * deep * 0.5); if (b <= 0.002) continue;
        put(k, b); hullCells.push(k);
        const share = b / deep, grab = Math.min(0.6, dt * 14) * share, side = Math.sign(lx) * speed * 0.4; // pushed forward and out to both sides
        velX[k] += (car.vx * 0.55 + cs * side - velX[k]) * grab; velZ[k] += (car.vz * 0.55 - sn * side - velZ[k]) * grab;
        foam[k] = Math.min(1, foam[k] + share * speed * dt * 0.9);
      }
      const now = new Set(hullCells); for (const k of old) if (!now.has(k)) put(k, 0);
    }
    // Something plops in: a ring runs outwards.
    function splashAt(x, z, size) {
      const cx = Math.round(toCell(x)), cz = Math.round(toCell(z));
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const a = cx + i, b = cz + j; if (a < 1 || b < 1 || a > N - 2 || b > N - 2) continue; const k = b * N + a, f = Math.exp(-(i * i + j * j) * 0.6) - 0.16; if (pondCell[k] || runAt(k) > 0.02) eta[k] = clamp(eta[k] - f * size, -0.3, 0.3); else if (W[k] > 0.02) W[k] = Math.max(0, W[k] - Math.min(W[k] * 0.6, f * size)); }
    }
    // Bytes for the water shader: height offset from the slow maps, slope, foam.
    function packWaves() {
      if (quiet) { if (!world.waveBlank) { for (let i = 0; i < wave.length; i += 4) { wave[i] = wave[i + 1] = wave[i + 2] = 128; wave[i + 3] = 0; } world.waveBlank = true; return true; } return false; }
      world.waveBlank = false; survey();
      const g = 1 / (2 * CELL);
      for (let j = 0, o = 0; j < M; j++) for (let i = 0, k = (winZ + j) * N + winX; i < M; i++, k++, o++) {
        const m = mode[o], p = o * 4, rim = Math.min(1, Math.min(i, j, M - 1 - i, M - 1 - j) / 8);
        if (m === WALL || dep[o] < 0.004 || !rim) { wave[p] = wave[p + 1] = wave[p + 2] = 128; wave[p + 3] = 0; continue; }
        const s = srf[o], at = n => (mode[n] === m && dep[n] > 0.01 ? srf[n] : s);
        const gx = (at(o + 1) - at(o - 1)) * g, gz = (at(o + M) - at(o - M)) * g, off = m === OPEN ? s : dep[o] - state[k * 4] / 425, steep = Math.hypot(gx, gz);
        if (steep > 0.3) foam[k] = Math.min(1, foam[k] + (steep - 0.3) * 0.12);
        wave[p] = clamp(128 + off * rim * 400, 0, 255); wave[p + 1] = clamp(128 + gx * rim * 100, 0, 255); wave[p + 2] = clamp(128 + gz * rim * 100, 0, 255); wave[p + 3] = Math.min(1, foam[k]) * rim * 255;
      }
      return true;
    }

    // --- ground state ---
    // Packs the ground into bytes for the terrain shader, a strip of rows at a time. `dirty` lists
    // the 16-row bands that changed, so only those are sent to the graphics chip.
    const dirty = new Uint8Array(Math.ceil(N / 16)).fill(1);
    let pooled = 0;
    function pack(z0, z1, dt, rain) {
      const dry = Math.exp(-dt / 28), fade = dt * (rain > 0.3 ? 0.02 : 0.006);
      for (let i = z0 * N, o = i * 4, end = z1 * N; i < end; i++, o += 4) {
        const t = track[i];
        if (t > 0) { track[i] = Math.max(0, t - fade * (isHard[i] ? 1 : 2.2)); state[o + 2] = t * 255; state[o + 3] = Math.min(255, rut[i] * 2550); }
        if (!isHard[i]) continue;
        const w = W[i];
        damp[i] = w > 0.008 ? 1 : damp[i] * dry;
        if (w > 0.012) pooled++;
        state[o] = Math.min(255, w * 425); // 0..0.6
        state[o + 1] = damp[i] * 255;
      }
      for (let b = z0 >> 4; b <= (z1 - 1) >> 4; b++) dirty[b] = 1;
    }
    function packNear(x, z) { // the patch around the car stays fresh every step
      const cx = clamp(Math.round(toCell(x)), 14, N - 15), cz = clamp(Math.round(toCell(z)), 14, N - 15);
      for (let j = cz - 14; j <= cz + 14; j++) for (let i = cx - 14, k = j * N + i; i <= cx + 14; i++, k++) { const o = k * 4; if (track[k] > 0) { state[o + 2] = track[k] * 255; state[o + 3] = Math.min(255, rut[k] * 2550); } if (isHard[k]) { state[o] = Math.min(255, W[k] * 425); if (W[k] > 0.008) { damp[k] = 1; state[o + 1] = 255; } } }
      for (let b = (cz - 14) >> 4; b <= (cz + 14) >> 4; b++) dirty[b] = 1;
    }

    // Called 60 times a second. The far lanes take turns so every step costs about the same.
    let phase = 0;
    world.runoff = 0; // 0 dry gullies .. 1 streams in full spate
    world.pooled = 0;
    function stepWater(rain, car, ahead) {
      const dt = 1 / 60, goal = smooth(1.15, 2.2, rain), n = hardCells.length, half = n >> 1, turn = phase & 3;
      world.runoff += (goal - world.runoff) * (1 - Math.exp(-dt / (goal > world.runoff ? 24 : 40)));
      if (rain > 0.01 || world.pooled) { if (turn < 2) flow(dt * 4, rain, turn ? half : 0, turn ? n : half, false, true); else flow(dt * 4, rain, turn === 3 ? half : 0, turn === 3 ? n : half, true, false); }
      moveWindow(ahead.x, ahead.z); stepWaves(dt);
      pack(Math.floor(phase * N / 8), Math.floor((phase + 1) * N / 8), dt * 8, rain); packNear(car.x, car.z);
      if ((phase = (phase + 1) & 7) === 0) { world.pooled = pooled; pooled = 0; }
    }

    // Depth and direction of storm runoff at a point.
    function streamAt(x, z) {
      const k = cellAt(x, z) * 4, depth = runNear(x, z);
      return { depth, dx: (flowMap[k] - 128) / 127, dz: (flowMap[k + 1] - 128) / 127 };
    }

    function sample(arr, x, z) {
      const fx = clamp(toCell(x), 0, N - 1.001), fz = clamp(toCell(z), 0, N - 1.001);
      const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, k = iz * N + ix;
      return lerp(lerp(arr[k], arr[k + 1], tx), lerp(arr[k + N], arr[k + N + 1], tx), tz);
    }
    const cellAt = (x, z) => clamp(Math.round(toCell(z)), 0, N - 1) * N + clamp(Math.round(toCell(x)), 0, N - 1);

    // A wheel presses the ground and leaves a mark.
    function pressWheel(x, z, amount, wet) {
      const cx = Math.round(toCell(x)), cz = Math.round(toCell(z));
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const xi = cx + dx, zi = cz + dz;
        if (xi < 1 || zi < 1 || xi > N - 2 || zi > N - 2) continue;
        const f = clamp(1.25 - Math.hypot(xi * CELL - HALF - x, zi * CELL - HALF - z) / 0.21, 0, 1);
        if (!f) continue;
        const k = zi * N + xi, t = kind[k];
        track[k] = Math.max(track[k], f * [0.7, 1, 0.9, 0.5][t]);
        const max = [0.012, 0.08, wet > 0.4 ? 0.085 : 0.03, 0.03][t] * f;
        const add = Math.min(max - rut[k], amount * 0.02 * f);
        if (add > 0) { rut[k] += add; H[k] -= add; }
      }
    }

    return Object.assign(world, {
      HALF, seed, pond, pondDist, H, W, flowMap, outlets, streamCells, stones, streamAt, splat, state, kind, roadDist, paths, houses, isHard, hardCells,
      height: (x, z) => sample(H, x, z),
      water: (x, z) => Math.max(sample(W, x, z), world.runoff > 0.02 ? runNear(x, z) : 0) + (quiet ? 0 : Math.max(-0.2, sample(eta, x, z))),
      // which way, and how fast, the water at a point is moving
      flowAt(x, z, out) { const k = cellAt(x, z), run = world.runoff > 0.05 ? runAt(k) : 0, s = 4.5 * Math.min(1, run / 0.1); out.x = velX[k] + (flowMap[k * 4] - 128) / 127 * s; out.z = velZ[k] + (flowMap[k * 4 + 1] - 128) / 127 * s; return out; },
      kindAt: (x, z) => kind[cellAt(x, z)],
      roadAt: (x, z) => roadDist[cellAt(x, z)],
      inside: (x, z) => Math.abs(x) < HALF && Math.abs(z) < HALF,
      stepWater, pressWheel, displace, splashAt, packWaves, wave, WAVES: M, dirty, get windowAt() { return [winX, winZ]; },
    });
  }

  globalThis.PuddleWorld = { SIZE, HALF, N, CELL, GRASS, SAND, DIRT, GRAVEL, clamp, lerp, smooth, rng, noise, hash, createWorld };
}
