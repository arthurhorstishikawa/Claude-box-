// The model landscape: heights, ground types, and the water that runs over it.
// No rendering in here, so the whole thing can be run and tested on its own, or in a worker.
// The land has no end: it is made of 96 x 96 unit gardens, each grown from the seed and its own
// position, which agree with their neighbours along every shared edge.
const puddleWorldSource = function () {
  const SIZE = 96, HALF = SIZE / 2;      // one garden; the car is about 2.3 units long
  const N = 449, CELL = SIZE / (N - 1);  // its grid
  const POND_LEVEL = -0.75;
  const GRASS = 0, SAND = 1, DIRT = 2, GRAVEL = 3;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mod = (a, n) => ((a % n) + n) % n;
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

  // Heights along the edges between gardens come from the seed alone, so both sides agree.
  function edgeHeight(seed, x, z) { const a = seed % 5000, h = (fbm(x * 0.024 + a, z * 0.024 - a) - 0.47) * 7.5 + (noise(x * 0.11 + a, z * 0.11) - 0.5) * 0.5 + 0.7; return h < 0 ? h * 0.18 : h; }
  const rimOf = (x, z) => HALF - Math.max(Math.abs(x), Math.abs(z)); // distance to the edge, in garden coordinates
  // Where lanes cross an edge. side 0: between (i-1, j) and (i, j). side 1: between (i, j-1) and (i, j).
  const crossing = (seed, side, i, j) => { const a = (seed % 100003) + side * 7919; return hash(i * 3 + a, j * 5 - a) < 0.16 ? null : (hash(i * 11 - a, j * 17 + a) - 0.5) * 52; };

  const seedOf = (seed, tx, tz) => (!tx && !tz ? seed : (hash(tx * 73 + (seed % 9973), tz * 179 + (seed >> 9)) * 2 ** 31) | 0);

  // ---------------------------------------------------------------- planning a garden
  // Everything about the layout comes from the seed: the lie of the land, where the pond and
  // dunes sit, who lives where, and how the lanes wind between them.
  function planGarden(tileSeed, seed, tx, tz) {
    const r = rng(tileSeed), ox = Math.floor(r() * 4000) + 200, oz = Math.floor(r() * 4000) + 200;
    const n = (x, z) => noise(x + ox, z + oz), f = (x, z) => fbm(x + ox, z + oz);
    const between = (a, b) => a + (b - a) * r();

    // --- hills: warped noise with some ridges, then worn down by running water ---
    const M = 192, U = SIZE / (M - 1), land = new Float32Array(M * M);
    const amp = between(9.5, 14), ridge = between(1.5, 4.5), scale = between(0.028, 0.042);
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
    const duneAt = (x, z) => smooth(cutoff - 0.02, cutoff + 0.06, field(x, z)) * smooth(5, 13, rimOf(x, z));
    const da = between(0, Math.PI), dx = Math.cos(da) * 0.38, dz = Math.sin(da) * 0.38, dh = between(1.3, 2);

    const baseHeight = (x, z) => {
      const rim = rimOf(x, z), blend = smooth(2, 18, rim), edge = blend < 1 ? edgeHeight(seed, x + tx * SIZE, z + tz * SIZE) : 0;
      if (!blend) return edge;
      let h = landAt(x, z);
      const dune = duneAt(x, z);
      if (dune > 0) h = lerp(h, h * 0.45 + 0.4 + Math.pow(Math.max(0, 1.03 - Math.hypot(Math.sin(x * dx + z * dz + n(x * 0.06, z * 0.06) * 4.5), 0.25)), 1.25) * dh * (0.5 + n(x * 0.07 + 9, z * 0.07)), dune);
      const d = pondDist(x, z);
      h = lerp(h, -0.45 + (d - pond.r) * 0.08, smooth(pond.r + 10, pond.r + 1.5, d));
      h = lerp(h, -1.95, smooth(pond.r + 1.2, 2, d));
      return blend < 1 ? lerp(edge, h, blend) : h;
    };

    // --- houses: home first in the first garden, then neighbours, all spread out and on fairly level ground ---
    const steep = (x, z) => Math.hypot(baseHeight(x + 3, z) - baseHeight(x - 3, z), baseHeight(x, z + 3) - baseHeight(x, z - 3));
    const houses = [], ids = ['sawmill', 'quarry', 'farm', 'camp', 'drill'];
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    const first = !tx && !tz;
    for (const id of first ? ['home', ...ids] : ids.slice(0, 3 + Math.floor(r() * 2))) {
      const pad = id === 'home' ? 7.5 : 4.4, edge = HALF - (id === 'home' ? 16 : 13);
      let best = null, score = Infinity;
      for (let t = 0; t < 90; t++) {
        const x = between(-edge, edge), z = between(-edge, edge);
        if (Math.hypot(x - pond.x, z - pond.z) < pond.r + pad + 6) continue;
        const near = houses.reduce((m, h) => Math.min(m, Math.hypot(h.x - x, h.z - z)), 99);
        if (near < 24) continue;
        const s = steep(x, z) + duneAt(x, z) * 4 - Math.min(near, 44) * 0.05;
        if (s < score) { score = s; best = { id, x, z, pad }; }
      }
      if (best) houses.push(best);
    }
    // face the gate towards the middle of things, turned a little
    houses.forEach((h, i) => {
      const a = Math.atan2(-h.x * 0.8 + pond.x * 0.2, -h.z * 0.8 + pond.z * 0.2) + between(-0.6, 0.6), L = i || !first ? between(11, 13) : 14.5;
      h.kind = i === 0 || i % 2 === 0 ? GRAVEL : DIRT;
      h.stop = { x: h.x + Math.sin(a) * 5.9, z: h.z + Math.cos(a) * 5.9 };
      h.gate = [clamp(h.x + Math.sin(a) * L, 9 - HALF, HALF - 9), clamp(h.z + Math.cos(a) * L, 9 - HALF, HALF - 9)];
      h.face = a;
    });

    // --- lanes: cheapest routes over the land, happy to join up with a lane that is already there ---
    const Q = 64, C = SIZE / Q, cost = new Float32Array(Q * Q), used = new Uint8Array(Q * Q);
    const at = i => [((i % Q) + 0.5) * C - HALF, (Math.floor(i / Q) + 0.5) * C - HALF];
    const cell = p => clamp(Math.floor((p[1] + HALF) / C), 0, Q - 1) * Q + clamp(Math.floor((p[0] + HALF) / C), 0, Q - 1);
    for (let i = 0; i < Q * Q; i++) {
      const [x, z] = at(i), rim = HALF - Math.max(Math.abs(x), Math.abs(z));
      cost[i] = 1 + steep(x, z) * 0.9 + duneAt(x, z) * 0.8 + n(x * 0.13 + 5, z * 0.13) * 3 + (rim < 8 ? 60 : 0);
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
    const paths = [], lane = (a, b, tail = []) => paths.push({ pts: curve(route(a, b), 0.4).concat(tail), w: 1.7, kind: DIRT });
    const joined = [houses[0]], rest = houses.slice(1);
    const gap = (a, b) => Math.hypot(a.gate[0] - b.gate[0], a.gate[1] - b.gate[1]);
    while (rest.length) {
      let pick = [Infinity];
      for (const a of joined) rest.forEach((b, i) => { if (gap(a, b) < pick[0]) pick = [gap(a, b), a, b, i]; });
      lane(pick[1].gate, pick[2].gate); joined.push(pick[2]); rest.splice(pick[3], 1);
    }
    if (houses.length > 3) lane(houses[houses.length - 1].gate, houses[1].gate); // closes a loop
    // Lanes run on into the gardens next door: straight across the edge, so both halves line up.
    for (const [side, i, j, sx, sz] of [[0, tx, tz, -1, 0], [0, tx + 1, tz, 1, 0], [1, tx, tz, 0, -1], [1, tx, tz + 1, 0, 1]]) {
      const c = crossing(seed, side, i, j); if (c === null) continue;
      const at = s => (sx ? [sx * (HALF + s), c] : [c, sz * (HALF + s)]), tail = []; for (let k = -22; k <= 8; k++) tail.push(at(k * 0.4));
      const from = at(-9.2), near = houses.reduce((m, h) => (Math.hypot(h.gate[0] - from[0], h.gate[1] - from[1]) < Math.hypot(m.gate[0] - from[0], m.gate[1] - from[1]) ? h : m));
      lane(near.gate, from, tail);
    }
    for (const h of houses) {
      const L = Math.hypot(h.gate[0] - h.stop.x, h.gate[1] - h.stop.z), b = between(-0.13, 0.13) * L, s = h.stop;
      const mid = [(h.gate[0] + s.x) / 2 - ((h.gate[1] - s.z) / L) * b, (h.gate[1] + s.z) / 2 + ((h.gate[0] - s.x) / L) * b];
      paths.push({ pts: curve([h.gate, mid, [s.x, s.z]], 0.4), w: 1.35, kind: h.kind, house: h });
    }
    return { n, r, pond, pondDist, duneAt, baseHeight, houses, paths };
  }

  // Raindrops roll downhill, pick up soil where they run fast and drop it where they slow.
  function erode(h, M, r) {
    for (let d = 0; d < 20000; d++) {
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

  // Finds where storm runoff would go: flood the map upward from the pond so every
  // cell knows its way downhill, count how much land drains through each one, and keep the busiest
  // lines. Each becomes a winding channel with its own graded bed, dry until a storm fills it.
  function carveStreams(H, houses, pond, kind, seed) {
    const M = N >> 1, step = 2, size = M * M;
    const h = new Float32Array(size), down = new Int32Array(size).fill(-1), seen = new Uint8Array(size), order = [];
    const px = i => (i % M) * step * CELL - HALF, pz = i => Math.floor(i / M) * step * CELL - HALF;
    for (let i = 0; i < size; i++) {
      h[i] = H[Math.floor(i / M) * step * N + (i % M) * step];
      for (const c of houses) if (Math.hypot(px(i) - c.x, pz(i) - c.z) < c.pad + (c.pad > 5 ? 5 : 2) || Math.hypot(px(i) - c.stop.x, pz(i) - c.stop.z) < 7.5) h[i] += 4; // flow round the houses and their yards
      h[i] += 5 * smooth(9, 2, rimOf(px(i), pz(i))); // and stay inside this garden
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
      if ((h[i] < pond.level && Math.hypot(px(i) - pond.x, pz(i) - pond.z) < pond.r + 4)) { seen[i] = 1; key[i] = h[i]; push(i); }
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
    const MIN = 900, flowMap = new Uint8Array(N * N * 4), near = new Float32Array(N * N).fill(9), ground = H.slice(), stones = [], r = rng(seed + 31);
    const fed = new Uint8Array(size), done = new Uint8Array(size), surface = new Float32Array(size);
    for (let i = 0; i < size; i++) if (acc[i] >= MIN && down[i] >= 0) fed[down[i]] = 1;
    for (let i = 0; i < flowMap.length; i += 4) flowMap[i] = flowMap[i + 1] = 128;
    const cellOf = (x, z) => clamp(Math.round((z + HALF) / CELL), 0, N - 1) * N + clamp(Math.round((x + HALF) / CELL), 0, N - 1);
    const inPond = k => ground[k] < pond.level + 0.12 && Math.hypot((k % N) * CELL - HALF - pond.x, Math.floor(k / N) * CELL - HALF - pond.z) < pond.r + 4;
    for (let i = 0; i < size; i++) {
      if (acc[i] < MIN || fed[i]) continue;
      const line = [], ids = [];
      let j = i, joins = -1;
      for (; j >= 0; j = down[j]) { line.push([px(j), pz(j), acc[j]]); ids.push(j); if (done[j]) { joins = j; break; } done[j] = 1; }
      while (line.length > 1 && rimOf(line[0][0], line[0][1]) < 8.5) { surface[ids[0]] = h[ids[0]]; line.shift(); ids.shift(); }
      const n = line.length, last = n - 1;
      if (n < 14) { if (joins < 0) for (const q of ids) surface[q] = h[q]; else for (const q of ids) if (q !== joins) surface[q] = surface[joins]; continue; }
      // relax the grid-stepped line into curves, then let it meander
      for (let pass = 0; pass < 14; pass++) for (let q = 1; q < last; q++) for (const m of [0, 1]) line[q][m] = (line[q - 1][m] + line[q][m] * 2 + line[q + 1][m]) / 4;
      const dir = line.map((_, q) => { const a = line[Math.max(0, q - 2)], b = line[Math.min(last, q + 2)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; });
      const bend = line.map((_, q) => (noise(q * 0.13 + i, 3.7) - 0.5) * 2.6 * smooth(0, 10, q) * smooth(0, 10, last - q));
      line.forEach((p, q) => { p[0] -= dir[q][1] * bend[q]; p[1] += dir[q][0] * bend[q]; });
      line.forEach((_, q) => { const a = line[Math.max(0, q - 1)], b = line[Math.min(last, q + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; dir[q] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; });
      // water level: just under the banks, never uphill, stepping down through pools and little falls
      const bank = line.map(p => ground[cellOf(p[0], p[1])]), lvl = new Float32Array(n), foot = joins >= 0 ? surface[joins] : pond.level;
      for (let q = last; q >= 0; q--) { let g = 0, c = 0; for (let t = -3; t <= 3; t++) if (bank[q + t] !== undefined) { g += bank[q + t]; c++; } lvl[q] = Math.max(g / c - 0.1, q < last ? lvl[q + 1] : foot, foot); }
      lvl[last] = foot;
      for (let q = 0; q <= last; q++) { const S = 0.34, t = lvl[q] / S, step = (Math.floor(t) + smooth(0.55, 1, t - Math.floor(t))) * S; lvl[q] = Math.max(lerp(lvl[q], step, 0.6 * smooth(0, 8, last - q)), foot); }
      ids.forEach((id, q) => { if (id !== joins) surface[id] = lvl[q]; });
      const wide = line.map((p, q) => { const big = Math.min(1, 0.4 + p[2] / 9000) * smooth(0, 18, q), ford = kind[cellOf(p[0], p[1])] >= DIRT; return { R: (0.35 + big * 0.62 + (noise(q * 0.3, i) - 0.5) * 0.25) * (ford ? 1.3 : 1), D: (0.05 + big * 0.22) * (ford ? 0.75 : 1), on: smooth(0, 6, q) }; });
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
            H[k] = lerp(ground[k], bed, smooth(2.2, 1.35, u) * on); if (inPond(k)) H[k] = Math.min(H[k], ground[k]); // the mouth stays open
            const f = smooth(1.9, 0.5, u) * on, depth = L - H[k];
            flowMap[k * 4] = 128 + dx * speed * 127; flowMap[k * 4 + 1] = 128 + dz * speed * 127; flowMap[k * 4 + 2] = f * 255; flowMap[k * 4 + 3] = u < 1.7 && on > 0.3 ? clamp((depth + 0.1) / 0.6 * 255, 1, 255) : 0;
          }
        if (q > 14 && q < last - 6 && r() < 0.3 && kind[cellOf(p[0], p[1])] < DIRT) { const a = (r() - 0.5) * 1.7 * R; stones.push({ x: p[0] - dz * a, z: p[1] + dx * a, s: 0.2 + r() * r() * 0.42 }); }
      });
    }
    // banks: however deep the channel cuts or however high it rides, the land beside it slopes no more
    // steeply than a car can climb. Two sweeps carry the limits outward from every channel.
    const S1 = 0.5 * CELL, S2 = S1 * Math.SQRT2, hi = new Float32Array(N * N).fill(1e6), lo = new Float32Array(N * N).fill(-1e6), before = H.slice();
    for (let k = 0; k < N * N; k++) if (near[k] < 1.45) hi[k] = lo[k] = H[k];
    const ease = (k, j, d) => { if (hi[j] + d < hi[k]) hi[k] = hi[j] + d; if (lo[j] - d > lo[k]) lo[k] = lo[j] - d; };
    for (let z = 1; z < N; z++) for (let x = 1; x < N - 1; x++) { const k = z * N + x; ease(k, k - 1, S1); ease(k, k - N, S1); ease(k, k - N - 1, S2); ease(k, k - N + 1, S2); }
    for (let z = N - 2; z >= 0; z--) for (let x = N - 2; x > 0; x--) { const k = z * N + x; ease(k, k + 1, S1); ease(k, k + N, S1); ease(k, k + N + 1, S2); ease(k, k + N - 1, S2); }
    for (let k = 0; k < N * N; k++) {
      if (near[k] < 1.45 || hi[k] > 1e5 || inPond(k) || (H[k] <= hi[k] && H[k] >= lo[k])) continue;
      const x = (k % N) * CELL - HALF, z = Math.floor(k / N) * CELL - HALF; let on = smooth(2, 5, rimOf(x, z)); // never at the shared border
      for (const c of houses) on *= smooth(c.pad - 0.5, c.pad + 1.5, Math.hypot(x - c.x, z - c.z));
      H[k] = lerp(H[k], clamp(H[k], Math.min(lo[k], hi[k]), Math.max(lo[k], hi[k])), on);
    }
    for (let pass = 0; pass < 2; pass++) for (let z = 2; z < N - 2; z++) for (let x = 2; x < N - 2; x++) { const k = z * N + x; if (near[k] >= 1.2 && H[k] !== before[k]) H[k] = (H[k] * 2 + (H[k - 1] + H[k + 1] + H[k - N] + H[k + N]) * 0.5) / 4; }
    // water piles up against a stone and breaks white just below it
    for (const t of stones) { const c = cellOf(t.x, t.z), dx = (flowMap[c * 4] - 128) / 127, dz = (flowMap[c * 4 + 1] - 128) / 127, L = Math.hypot(dx, dz) || 1; for (let q = 0; q < 4; q++) { const k = cellOf(t.x + dx / L * q * CELL, t.z + dz / L * q * CELL), v = Math.max(Math.hypot(flowMap[k * 4] - 128, flowMap[k * 4 + 1] - 128), 1), up = Math.min(125, v + (72 - q * 14) * Math.min(1, t.s * 2.4)) / v; flowMap[k * 4] = 128 + (flowMap[k * 4] - 128) * up; flowMap[k * 4 + 1] = 128 + (flowMap[k * 4 + 1] - 128) * up; } }
    const streamCells = [];
    for (let k = 0; k < N * N; k++) if (near[k] < 0.6 && flowMap[k * 4 + 2] > 150) streamCells.push(k);
    return { flowMap, streamCells, stones };
  }

  // One garden, start to finish. Pure: the same arguments always give the same garden.
  // `thin` sows fewer plants for phones.
  function createTile(seed, tx, tz, thin = 1) {
    const X0 = tx * SIZE, Z0 = tz * SIZE, tileSeed = seedOf(seed, tx, tz);
    const { r, pond, pondDist, duneAt, baseHeight, houses, paths } = planGarden(tileSeed, seed, tx, tz);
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
      p.y = p.y.map((y, i) => { const t = smooth(9, 4.5, rimOf(p.pts[i][0], p.pts[i][1])); return t ? lerp(y, Math.max(-0.2, edgeHeight(seed, p.pts[i][0] + X0, p.pts[i][1] + Z0)), t) : y; }); // the garden next door does the same
      if (p.house && p.house.id === 'home') { const up = Math.max(0, 0.85 - p.y[n - 1]); p.y = p.y.map((y, i) => y + up * smooth(Math.min(34, n * 0.8), 0, n - 1 - i)); } // home stays above any flood
      { // No track climbs steeper than a plain truck can manage: hills are cut through and hollows filled in.
        let i0 = 0, i1 = n - 1; while (i0 < i1 && rimOf(...p.pts[i0]) < 2) i0++; while (i1 > i0 && rimOf(...p.pts[i1]) < 2) i1--; // the border itself is shared with next door
        const e0 = p.y[i0], e1 = p.y[i1], g = Math.max(0.17 * 0.4, Math.abs(e1 - e0) / Math.max(1, i1 - i0)), hi = p.y.slice(), lo = p.y.slice();
        for (let i = i0 + 1; i <= i1; i++) { hi[i] = Math.min(hi[i], hi[i - 1] + g); lo[i] = Math.max(lo[i], lo[i - 1] - g); }
        for (let i = i1 - 1; i >= i0; i--) { hi[i] = Math.min(hi[i], hi[i + 1] + g); lo[i] = Math.max(lo[i], lo[i + 1] - g); }
        const cut = p.y.map((y, i) => i <= i0 || i >= i1 ? y : clamp((hi[i] + lo[i]) / 2, Math.max(e0 - g * (i - i0), e1 - g * (i1 - i)), Math.min(e0 + g * (i - i0), e1 + g * (i1 - i))));
        p.y = cut.map((y, i) => { const w = Math.min(6, i - i0, i1 - i); if (w <= 0) return y; let t = 0; for (let k = -w; k <= w; k++) t += cut[i + k]; return t / (2 * w + 1); }); // rounded crests
      }
      if (p.house) p.house.y = p.y[n - 1];
    }

    // nearest path point per cell, per path
    const sumW = new Float32Array(N * N), sumY = new Float32Array(N * N), maxW = new Float32Array(N * N);
    const wDirt = new Float32Array(N * N), wGravel = new Float32Array(N * N), wheel = new Float32Array(N * N);
    const toCell = v => (v + HALF) / CELL;
    for (const p of paths) {
      const best = new Map();
      p.pts.forEach((q, i) => {
        const endPad = p.house ? smooth(6, 0, (p.pts.length - 1 - i) * 0.4) * 2 : 0; // turning circle by the house
        const w = p.w + endPad, R = w + 6.5;
        const x0 = Math.max(0, Math.ceil(toCell(q[0] - R))), x1 = Math.min(N - 1, Math.floor(toCell(q[0] + R)));
        const z0 = Math.max(0, Math.ceil(toCell(q[1] - R))), z1 = Math.min(N - 1, Math.floor(toCell(q[1] + R)));
        for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
          const d = Math.hypot(x * CELL - HALF - q[0], z * CELL - HALF - q[1]) - w, k = z * N + x, b = best.get(k);
          if (d < R - w && (!b || d < b[0])) best.set(k, [d, p.y[i], w]);
        }
      });
      for (const [k, [d, y, w]] of best) {
        const t = smooth(6.5, 0, d);
        sumW[k] += t * t; sumY[k] += y * t * t;
        maxW[k] = Math.max(maxW[k], t);
        roadDist[k] = Math.min(roadDist[k], d);
        const x = (k % N) * CELL - HALF, z = Math.floor(k / N) * CELL - HALF;
        const edge = smooth(0.25, -0.35, d + (noise((x + X0) * 1.3, (z + Z0) * 1.3) - 0.5) * 0.9);
        const arr = p.kind === DIRT ? wDirt : wGravel;
        arr[k] = Math.max(arr[k], edge);
        wheel[k] = Math.max(wheel[k], Math.exp(-(((d + w - 0.5) / 0.2) ** 2)) * edge);
      }
    }

    for (let zi = 0; zi < N; zi++) for (let xi = 0; xi < N; xi++) {
      const k = zi * N + xi, x = xi * CELL - HALF, z = zi * CELL - HALF, gx = x + X0, gz = z + Z0;
      let h = baseHeight(x, z);
      for (const c of houses) h = lerp(h, c.y, smooth(c.pad + (c.pad > 5 ? 7 : 5), c.pad, Math.hypot(x - c.x, z - c.z)));
      if (sumW[k] > 0) h = lerp(h, sumY[k] / sumW[k], maxW[k]);
      for (const c of houses) { const d = Math.hypot(x - c.stop.x, z - c.stop.z); if (d < 9.5) h = lerp(h, c.y, smooth(9.5, 4.4, d) * smooth(1.5, 6, rimOf(x, z))); } // somewhere level to park

      const pd = pondDist(x, z) - pond.r;
      let sand = Math.max(duneAt(x, z), smooth(5.8, 2.8, pd + (noise(gx * 0.5, gz * 0.5) - 0.5) * 3));
      let gravel = wGravel[k], dirt = wDirt[k] * (1 - gravel);
      const drift = duneAt(x, z) * smooth(0.45, 0.7, noise(gx * 0.3 + 4, gz * 0.3)); // sand blown across the lane
      dirt *= 1 - drift * 0.9;
      const hard = dirt + gravel;
      sand *= 1 - hard;

      let yard = 1; for (const c of houses) yard = Math.min(yard, 0.22 + 0.78 * smooth(5, 9, Math.hypot(x - c.stop.x, z - c.stop.z))); // yards are kept level
      // Lanes sit a little low and are full of dips: that is where the water ends up.
      const pot = (smooth(0.5, 0.8, noise(gx * 0.17 + 31, gz * 0.17 + 17)) * 0.26 + smooth(0.6, 0.9, noise(gx * 0.45 + 3, gz * 0.45 + 8)) * 0.05) * yard;
      const crown = yard * clamp(-roadDist[k] / 1.3, 0, 1);
      h += hard * (crown * 0.1 - 0.02 - pot) - wheel[k] * 0.075;
      h += (1 - hard) * ((noise(gx * 0.9, gz * 0.9) - 0.5) * 0.09 + (noise(gx * 0.25 + 60, gz * 0.25) - 0.5) * 0.4) + hard * (noise(gx * 1.7, gz * 1.7) - 0.5) * 0.02;

      H[k] = h;
      splat[k * 4] = sand * 255; splat[k * 4 + 1] = dirt * 255; splat[k * 4 + 2] = gravel * 255; splat[k * 4 + 3] = 255;
      kind[k] = gravel > 0.5 ? GRAVEL : dirt > 0.5 ? DIRT : sand > 0.5 ? SAND : GRASS;
    }

    const { flowMap, streamCells, stones } = carveStreams(H, houses, pond, kind, tileSeed);


    // Where puddles stand: fill every dip in the lanes to the brim. Water that reaches grass or sand soaks away.
    const basin = new Float32Array(N * N), level = new Float32Array(N * N).fill(Infinity), heap = [];
    const push = (k, v) => { level[k] = v; let c = heap.push(k) - 1; while (c > 0) { const p = (c - 1) >> 1; if (level[heap[p]] <= v) break; heap[c] = heap[p]; c = p; } heap[c] = k; };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { let c = 0; for (;;) { let k = c * 2 + 1; if (k >= heap.length) break; if (k + 1 < heap.length && level[heap[k + 1]] < level[heap[k]]) k++; if (level[heap[k]] >= level[last]) break; heap[c] = heap[k]; c = k; } heap[c] = last; } return top; };
    const isHard = k => kind[k] >= DIRT;
    for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) { const k = z * N + x; if (!isHard(k)) continue; if (x < 3 || z < 3 || x > N - 4 || z > N - 4 || !isHard(k - 1) || !isHard(k + 1) || !isHard(k - N) || !isHard(k + N)) push(k, Math.max(H[k], [k - 1, k + 1, k - N, k + N].reduce((m, j) => (isHard(j) ? m : Math.min(m, H[j] + 0.08)), x < 3 || z < 3 || x > N - 4 || z > N - 4 ? H[k] : 1e8))); } // the turf at the edge holds a little back
    while (heap.length) { const k = pop(); for (const j of [k - 1, k + 1, k - N, k + N]) if (isHard(j) && level[j] === Infinity) push(j, Math.max(H[j], level[k])); }
    for (let k = 0; k < N * N; k++) if (level[k] < 1e8) basin[k] = clamp(level[k] - H[k], 0, 0.6);

    const height = (x, z) => { const fx = clamp(toCell(x), 0, N - 1.001), fz = clamp(toCell(z), 0, N - 1.001), k = (fz | 0) * N + (fx | 0), a = fx % 1, b = fz % 1; return lerp(lerp(H[k], H[k + 1], a), lerp(H[k + N], H[k + N + 1], a), b); };
    const kindAt = (x, z) => kind[clamp(Math.round(toCell(z)), 0, N - 1) * N + clamp(Math.round(toCell(x)), 0, N - 1)], roadAt = (x, z) => roadDist[clamp(Math.round(toCell(z)), 0, N - 1) * N + clamp(Math.round(toCell(x)), 0, N - 1)], streamy = (x, z) => flowMap[(clamp(Math.round(toCell(z)), 0, N - 1) * N + clamp(Math.round(toCell(x)), 0, N - 1)) * 4 + 2];

    // --- plants and litter, sown where each one would really turn up ---
    const solids = [], plants = {};
    const home = houses.find(h => h.id === 'home');
    for (const h of houses) { // walls are a row of circles; the yard in front stays clear
      const spots = h.id === 'home' ? [-3.6, -2.4, -1.2, 0, 1.2, 2.4, 3.6].flatMap(x => [[x, -1.1, 1], [x, 0.4, 1]]) : [-1.7, -0.6, 0.6, 1.7].flatMap(x => [[x, -0.9, 0.95], [x, 0.5, 0.95]]);
      for (const [x, z, R] of spots) solids.push({ x: h.x + Math.cos(h.face) * x + Math.sin(h.face) * z, z: h.z - Math.sin(h.face) * x + Math.cos(h.face) * z, r: R });
    }
    // a fuel pump beside one driveway in every garden
    const pumpHouse = home || houses[0], pf = pumpHouse.face, ps = pumpHouse.stop, pump = { x: ps.x + Math.cos(pf) * 3.4, z: ps.z - Math.sin(pf) * 3.4, face: pf - Math.PI / 2, stop: [ps.x, ps.z], free: !!home };
    pump.y = height(pump.x, pump.z); solids.push({ x: pump.x, z: pump.z, r: 0.5 });
    const blocked = (x, z) => houses.some(h => Math.hypot(h.x - x, h.z - z) < (h === home ? 9 : 6) || Math.hypot(h.stop.x - x, h.stop.z - z) < 5.2);
    const sow = (name, count, ok, scale, solid = 0, clump = 1, gap = 0.8) => {
      const list = (plants[name] ||= { solid, at: [] }).at, goal = list.length / 6 + count; let tries = 0;
      while (list.length / 6 < goal && tries++ < count * 60) {
        const c0 = [(r() - 0.5) * SIZE, (r() - 0.5) * SIZE]; if (!ok(...c0)) continue;
        for (let k = 0; k < clump && list.length / 6 < goal; k++) {
          const x = k ? c0[0] + (r() - 0.5) * 5 : c0[0], z = k ? c0[1] + (r() - 0.5) * 5 : c0[1];
          if (rimOf(x, z) < 0.2 || !ok(x, z) || roadAt(x, z) < gap || blocked(x, z)) continue;
          const s = lerp(scale[0], scale[1], r()); list.push(x + X0, height(x, z) - 0.04, z + Z0, s, r() * 6.28, (r() - 0.5) * 0.12); if (solid) { solids.push({ x, z, r: solid * s, post: gap > 1 }); }
        }
      }
    };
    const on = (k, f = () => true) => (x, z) => kindAt(x, z) === k && streamy(x, z) < 90 && f(x, z), patchy = (o, t) => (x, z) => noise((x + X0) * 0.09 + o + (seed % 97), (z + Z0) * 0.09) > t, away = (x, z) => pondDist(x, z) > pond.r + 1, q = thin;
    const flat = (x, z, most = 0.75) => Math.hypot(height(x + 0.7, z) - height(x - 0.7, z), height(x, z + 0.7) - height(x, z - 0.7)) / 1.4 < most, wood = (t, f) => (x, z) => patchy(20, t)(x, z) && flat(x, z) && (!f || f(x, z)), up = y => (x, z) => height(x, z) > y && away(x, z);
    // forest first: spruce in the dips, pine on the rises, birch along the edges, and the dead among them
    sow('spruce', 74 * q | 0, on(GRASS, wood(0.5, away)), [0.75, 1.35], 0.2, 5, 1.7); sow('pine', 40 * q | 0, on(GRASS, wood(0.44, up(1))), [0.8, 1.25], 0.2, 3, 1.7);
    sow('birch', 26 * q | 0, on(GRASS, (x, z) => away(x, z) && flat(x, z)), [0.75, 1.15], 0.15, 3, 1.6); sow('snag', 11, on(GRASS, away), [0.7, 1.2], 0.17, 1, 1.5); sow('stump', 12, on(GRASS, away), [0.8, 1.3], 0.3, 2, 1.3);
    sow('log', 9, on(GRASS, away), [0.7, 1.1], 0.4, 1, 1.5); sow('boulder', 24, (x, z) => away(x, z) && streamy(x, z) < 90 && kindAt(x, z) <= SAND, [0.5, 1.7], 0.6, 2, 1.4);
    sow('bush', 60 * q | 0, on(GRASS), [0.5, 1.15], 0, 4); sow('fern', 90 * q | 0, on(GRASS, patchy(20, 0.45)), [0.22, 0.45], 0, 6); sow('straw', 230 * q | 0, (x, z) => kindAt(x, z) <= SAND && streamy(x, z) < 90, [0.5, 1.1], 0, 8, 0.2);
    sow('stone', 130 * q | 0, (x, z) => away(x, z) && streamy(x, z) < 90, [0.12, 0.42], 0, 5, -0.4);
    sow('reed', 46, (x, z) => { const d = pond.level - height(x, z); return pondDist(x, z) < pond.r + 2.5 && d > -0.12 && d < 0.35; }, [0.4, 0.7], 0, 7);
    const bankside = (x, z) => { const f = streamy(x, z); return f > 15 && f < 110 && kindAt(x, z) === GRASS; };
    sow('bush', 16 * q | 0, bankside, [0.4, 0.8]); sow('reed', 40, bankside, [0.3, 0.55], 0, 3);
    for (const t of stones) plants.stone.at.push(t.x + X0, height(t.x, t.z) - 0.05 * t.s, t.z + Z0, t.s * 0.8, r() * 6.28, 0);

    // --- bytes for the graphics chip and the map ---
    const M = N - 1, C = M * M, out = { H: new Float32Array(C), splat: new Uint8Array(C * 4), flow: new Uint8Array(C * 4), state: new Uint8Array(C * 4), kind: new Uint8Array(C), map: new Uint8ClampedArray((M / 4) ** 2 * 4) };
    for (let z = 0, o = 0; z < M; z++) for (let x = 0; x < M; x++, o++) {
      const k = z * N + x, i = o * 4, X = x * CELL - HALF, Z = z * CELL - HALF;
      out.H[o] = H[k]; out.kind[o] = kind[k] | (pondDist(X, Z) < pond.r + 4 ? 4 : 0);
      out.splat[i] = splat[k * 4]; out.splat[i + 1] = splat[k * 4 + 1]; out.splat[i + 2] = splat[k * 4 + 2]; out.splat[i + 3] = basin[k] * 425;
      out.flow.set(flowMap.subarray(k * 4, k * 4 + 4), i);
      // ground slope, sampled so that it agrees with the garden next door
      const far = (dx, dz) => { const a = x + dx, b = z + dz; return a < 0 || b < 0 || a >= N || b >= N ? 2 * H[k] - H[(z - dz) * N + x - dx] : H[b * N + a]; };
      const sx = (far(-1, 0) - far(1, 0) + (far(-2, 0) - far(2, 0)) * 0.5) / (4 * CELL), sz = (far(0, -1) - far(0, 1) + (far(0, -2) - far(0, 2)) * 0.5) / (4 * CELL), L = Math.hypot(sx, 1, sz);
      out.state[i] = 128 + (sx / L) * 127; out.state[i + 1] = 128 + (sz / L) * 127;
    }
    const inks = [[74, 92, 54], [176, 154, 108], [128, 98, 68], [168, 160, 148]], K = M / 4;
    for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) { const o = j * 4 * M + i * 4, p = (j * K + i) * 4; let c = inks[out.kind[o] & 3]; if (out.kind[o] & 4 && out.H[o] < pond.level) c = [62, 96, 112]; const f = clamp(0.98 + (out.state[o * 4] + out.state[o * 4 + 1] - 256) * 0.004, 0.6, 1.25); for (let m = 0; m < 3; m++) out.map[p + m] = c[m] * f; out.map[p + 3] = 255; }
    const depths = []; { const R = pond.r + 4; for (let ring = 0; ring <= 40; ring++) for (let a = 0; a <= 72; a++) { const q = 0.01 + (R - 0.01) * ring / 40, t = a / 72 * Math.PI * 2; depths.push(pond.level - height(pond.x + Math.cos(t) * q, pond.z - Math.sin(t) * q)); } }

    const shift = p => { p.x += X0; p.z += Z0; return p; }, pair = p => [p[0] + X0, p[1] + Z0];
    for (const h of houses) { shift(h); shift(h.stop); h.gate = pair(h.gate); h.key = [tx, tz, h.id].join(); }
    solids.forEach(shift); shift(pump); pump.stop = pair(pump.stop); shift(pond); for (const k in plants) plants[k].at = Float32Array.from(plants[k].at);
    const runs = []; for (let t = 0; t < 60 && streamCells.length; t++) { const c = streamCells[Math.floor(r() * streamCells.length)]; runs.push([(c % N) * CELL - HALF + X0, Math.floor(c / N) * CELL - HALF + Z0]); }
    return { tx, tz, tileSeed, ...out, depths: Float32Array.from(depths), pond: { ...pond }, houses: houses.map(({ id, key, x, y, z, face, stop, gate }) => ({ id, key, x, y, z, face, stop, gate })), solids, pump, plants, runs };
  }

  // Only where the places are, for freight bound beyond the horizon. Much quicker than the whole tile.
  function scout(seed, tx, tz) {
    const tileSeed = seedOf(seed, tx, tz), X0 = tx * SIZE, Z0 = tz * SIZE;
    return planGarden(tileSeed, seed, tx, tz).houses.map(h => ({ id: h.id, key: [tx, tz, h.id].join(), x: h.x + X0, z: h.z + Z0, face: h.face, stop: { x: h.stop.x + X0, z: h.stop.z + Z0 } }));
  }
  const buffersOf = t => [t.H, t.splat, t.flow, t.state, t.kind, t.map, t.depths, ...Object.values(t.plants).map(p => p.at)].map(a => a.buffer);

  // ---------------------------------------------------------------- the endless garden
  // Nine gardens are held at once, in maps that wrap round: walk off one side and you are on the
  // other, where the garden ahead has meanwhile replaced the one left behind. Nothing ever moves in
  // memory, and neither the water nor the shaders notice where one garden stops and the next begins.
  const T = N - 1, NT = T * 3; // cells per garden, cells per map
  function createWorld(seed, thin = 1) {
    const world = { seed, runoff: 0, fill: 0, soak: 0, rise: 0, level: POND_LEVEL, tide: -99, surge: 0 }, slots = new Array(9).fill(null);
    const H = new Float32Array(NT * NT), kind = new Uint8Array(NT * NT), basin = new Uint8Array(NT * NT), flowMap = new Uint8Array(NT * NT * 4), state = new Uint8Array(NT * NT * 4);
    const toCell = v => (v + HALF) / CELL, tileOf = v => Math.floor((v + HALF) / SIZE), slotOf = (tx, tz) => mod(tz, 3) * 3 + mod(tx, 3);
    const tileAt = (x, z) => { const tx = tileOf(x), tz = tileOf(z), t = slots[slotOf(tx, tz)]; return t && t.tx === tx && t.tz === tz ? t : null; };
    const idx = (gx, gz) => mod(gz, NT) * NT + mod(gx, NT), cellAt = (x, z) => idx(Math.round(toCell(x)), Math.round(toCell(z)));

    function install(t) { // returns the garden that had to make room
      const slot = slotOf(t.tx, t.tz), old = slots[slot], ox = mod(t.tx, 3) * T, oz = mod(t.tz, 3) * T; slots[slot] = t;
      for (let z = 0; z < T; z++) {
        const a = z * T, b = (oz + z) * NT + ox;
        H.set(t.H.subarray(a, a + T), b); kind.set(t.kind.subarray(a, a + T), b); flowMap.set(t.flow.subarray(a * 4, (a + T) * 4), b * 4); state.set(t.state.subarray(a * 4, (a + T) * 4), b * 4);
        for (let x = 0; x < T; x++) basin[b + x] = t.splat[(a + x) * 4 + 3];
      }
      world.tiles = slots.filter(Boolean); world.houses = world.tiles.flatMap(q => q.houses); world.pumps = world.tiles.map(q => q.pump); refill = true;
      return old;
    }
    // gardens to grow next, nearest first
    function wanted(x, z) {
      const cx = tileOf(x), cz = tileOf(z), out = [];
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const t = slots[slotOf(cx + i, cz + j)]; if (!t || t.tx !== cx + i || t.tz !== cz + j) out.push([cx + i, cz + j, gapTo(x, z, cx + i, cz + j)]); }
      return out.sort((a, b) => a[2] - b[2]);
    }
    const gapTo = (x, z, tx, tz) => Math.hypot(Math.max(0, Math.abs(x - tx * SIZE) - HALF), Math.max(0, Math.abs(z - tz * SIZE) - HALF));
    // how far you can see before the land runs out: beyond the nine, or a garden still growing
    function clearance(x, z) { const cx = tileOf(x), cz = tileOf(z); let d = SIZE + HALF - Math.max(Math.abs(x - cx * SIZE), Math.abs(z - cz * SIZE)); for (const w of wanted(x, z)) d = Math.min(d, w[2]); for (const t of slots) if (t && !t.ready) d = Math.min(d, gapTo(x, z, t.tx, t.tz)); return d; }

    function sample(arr, x, z) {
      const fx = toCell(x), fz = toCell(z), ix = Math.floor(fx), iz = Math.floor(fz), a = mod(iz, NT) * NT, b = mod(iz + 1, NT) * NT, c = mod(ix, NT), d = mod(ix + 1, NT);
      return lerp(lerp(arr[a + c], arr[a + d], fx - ix), lerp(arr[b + c], arr[b + d], fx - ix), fz - iz);
    }

    // --- water ---
    // Lanes hold puddles, storms run streams. Far away both follow from how wet the weather has been:
    // every dip knows how deep it can fill. Around the car the water is simulated.
    const FLOOD = 1.25, M = 128, MASK = M - 1, GRAV = 14, WALL = 0, LANE = 1, OPEN = 2, POND = POND_LEVEL;
    // Every pond in every garden stands at the same level, so a flood is one sheet of water that rises
    // out of all of them at once and joins up over the low ground. Depth of that sheet over a cell:
    const stillOf = k => (kind[k] & 4 || world.rise > 0.01 ? world.level - H[k] : -9);
    const farWater = k => Math.max(0, basin[k] / 425 - (1 - world.fill) * 0.5);
    // Stream depth. The level drops evenly along the whole channel, so shallow edges dry out first.
    const runAt = k => { const b = flowMap[k * 4 + 3]; return b ? Math.max(0, b / 425 - 0.1 - (1 - world.runoff) * 0.3) : 0; };
    // Shallow-water solver in a window that follows the car. Water has momentum here: it is shoved
    // aside by the car, sloshes back, runs over the lip of a puddle and reflects off banks.
    // Lane water moves for real (W); pond and streams carry waves on top of their level (eta).
    const W = new Float32Array(M * M), eta = new Float32Array(M * M), velX = new Float32Array(M * M), velZ = new Float32Array(M * M), foam = new Float32Array(M * M), hull = new Float32Array(M * M);
    const dep = new Float32Array(M * M), srf = new Float32Array(M * M), mode = new Uint8Array(M * M), wave = new Uint8Array(M * M * 4).fill(128);
    let winX = 0, winZ = 0, placed = false, refill = true, hullCells = [], quiet = true;
    const near = (gx, gz) => ((gz & MASK) << 7) | (gx & MASK), inWindow = (gx, gz) => gx >= winX && gz >= winZ && gx < winX + M && gz < winZ + M;

    function moveWindow(x, z) {
      const nx = Math.round(toCell(x)) - M / 2, nz = Math.round(toCell(z)) - M / 2;
      if (placed && !refill && Math.abs(nx - winX) < 4 && Math.abs(nz - winZ) < 4) return;
      for (let j = nz; j < nz + M; j++) for (let i = nx; i < nx + M; i++) if (!placed || refill || !inWindow(i, j)) { const k = near(i, j); eta[k] = velX[k] = velZ[k] = foam[k] = hull[k] = 0; W[k] = farWater(idx(i, j)); }
      winX = nx; winZ = nz; placed = true; refill = false;
    }
    // Which water, how deep and how high is each cell of the window?
    function survey() {
      let wet = 0;
      for (let j = 0, o = 0; j < M; j++) {
        const gz = winZ + j, row = mod(gz, NT) * NT, nr = (gz & MASK) << 7;
        for (let i = 0, c = mod(winX, NT), n = winX & MASK; i < M; i++, o++, c = c + 1 === NT ? 0 : c + 1, n = (n + 1) & MASK) {
          const k = row + c, p = nr | n, h = H[k], t = kind[k]; let d = t & 4 || world.rise > 0.01 ? world.level - h : 0;
          if (world.runoff > 0.02) d = Math.max(d, runAt(k));
          if (d > 0.02) { W[p] = 0; mode[o] = OPEN; dep[o] = d; srf[o] = eta[p]; wet++; }
          else { eta[p] = 0; if ((t & 3) >= DIRT) { mode[o] = LANE; dep[o] = W[p]; srf[o] = h + W[p]; if (W[p] > 0.004) wet++; } else { mode[o] = WALL; dep[o] = 0; srf[o] = h + 0.08; W[p] = 0; } }
        }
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
      quiet = !survey(); if (quiet && world.fill < 0.02) return; quiet = false;
      const ease = dt * 0.3; // puddles slowly return to the level the weather has given them
      for (let j = 0; j < M - 1; j++) {
        const gz = winZ + j, row = mod(gz, NT) * NT, r0 = (gz & MASK) << 7, r1 = ((gz + 1) & MASK) << 7;
        for (let i = 0, o = j * M; i < M - 1; i++, o++) {
          const gx = winX + i, a = gx & MASK, k = r0 | a;
          if (mode[o] || mode[o + 1]) face(velX, k, o, r0 | ((a + 1) & MASK), o + 1, dt); else velX[k] = 0;
          if (mode[o] || mode[o + M]) face(velZ, k, o, r1 | a, o + M, dt); else velZ[k] = 0;
          if (foam[k] > 0.004) foam[k] *= 0.972; else foam[k] = 0;
          if (mode[o] === LANE) { const c = row + mod(gx, NT); if (basin[c] || W[k] > 0.0005) W[k] += (farWater(c) - W[k]) * ease; }
          else if (eta[k]) { const rim = Math.min(i, j, M - 2 - i, M - 2 - j); eta[k] *= rim < 8 ? 0.9 : 0.9985; } // waves die out at the window's rim instead of bouncing
        }
      }
    }
    const deepAt = (k, p) => { return Math.max(stillOf(k), W[p], runAt(k)); };
    const lift = (k, p, d) => { if (stillOf(k) > 0 || runAt(k) > 0.02) eta[p] = clamp(eta[p] + d, -0.3, 0.3); else if ((kind[k] & 3) >= DIRT) W[p] = Math.max(0, W[p] + (d > 0 ? Math.min(d, W[p]) : d)); };
    // The car takes up room: water rises where the hull arrives, drops where it leaves, and is dragged along.
    // `under(lx, lz)` gives the height of the car's underside at a point in its own frame.
    function displace(car, under, dt, foot) {
      const old = hullCells; hullCells = [];
      const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw), cx = Math.round(toCell(car.x)), cz = Math.round(toCell(car.z)), speed = Math.hypot(car.vx, car.vz);
      const put = (gx, gz, b) => { const p = near(gx, gz), d = clamp((b - hull[p]) * 0.6, -0.16, 0.16); hull[p] = b; if (d) lift(idx(gx, gz), p, d); };
      if (!quiet) for (let j = -10; j <= 10; j++) for (let i = -10; i <= 10; i++) {
        const gx = cx + i, gz = cz + j; if (!inWindow(gx, gz)) continue;
        const k = idx(gx, gz), p = near(gx, gz), dx = gx * CELL - HALF - car.x, dz = gz * CELL - HALF - car.z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
        const cover = clamp((foot.w - Math.abs(lx)) / 0.2, 0, 1) * clamp((foot.l - Math.abs(lz)) / 0.24, 0, 1); if (!cover) continue;
        const deep = deepAt(k, p); if (deep < 0.012) continue;
        let near_ = 9; for (const [x, z] of foot.wheels) near_ = Math.min(near_, Math.hypot(lx - x, lz - z));
        const tyre = clamp(1 - near_ / foot.r, 0, 1), body = clamp(H[k] + deep - under(lx, lz), 0, deep);
        const b = Math.max(body * cover, tyre * deep * 0.5); if (b <= 0.002) continue;
        put(gx, gz, b); hullCells.push([gx, gz]);
        const share = b / deep, grab = Math.min(0.6, dt * 14) * share, side = Math.sign(lx) * speed * 0.4; // pushed forward and out to both sides
        velX[p] += (car.vx * 0.55 + cs * side - velX[p]) * grab; velZ[p] += (car.vz * 0.55 - sn * side - velZ[p]) * grab;
        foam[p] = Math.min(1, foam[p] + share * speed * dt * 0.9);
      }
      for (const [gx, gz] of old) if (inWindow(gx, gz) && !hullCells.some(c => c[0] === gx && c[1] === gz)) put(gx, gz, 0);
    }
    // Something plops in: a ring runs outwards.
    function splashAt(x, z, size) {
      const cx = Math.round(toCell(x)), cz = Math.round(toCell(z));
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) if (inWindow(cx + i, cz + j)) lift(idx(cx + i, cz + j), near(cx + i, cz + j), -(Math.exp(-(i * i + j * j) * 0.6) - 0.16) * size);
    }
    // Bytes for the water shader: height offset from the far formula, slope, foam.
    let blank = false;
    function packWaves() {
      if (quiet) { if (blank) return false; for (let i = 0; i < wave.length; i += 4) { wave[i] = wave[i + 1] = wave[i + 2] = 128; wave[i + 3] = 0; } return (blank = true); }
      blank = false; survey();
      const g = 1 / (2 * CELL);
      for (let j = 0, o = 0; j < M; j++) {
        const gz = winZ + j, row = mod(gz, NT) * NT, nr = (gz & MASK) << 7;
        for (let i = 0; i < M; i++, o++) {
          const m = mode[o], q = o * 4, rim = Math.min(1, Math.min(i, j, M - 1 - i, M - 1 - j) / 8), k = row + mod(winX + i, NT), p = nr | ((winX + i) & MASK);
          if (m === WALL || !rim) { wave[q] = wave[q + 1] = wave[q + 2] = 128; wave[q + 3] = 0; continue; }
          const s = srf[o], off = m === OPEN ? s : dep[o] - farWater(k);
          let gx = 0, gz_ = 0;
          if (dep[o] > 0.004) { const at = n => (mode[n] === m && dep[n] > 0.01 ? srf[n] : s); gx = (at(o + 1) - at(o - 1)) * g; gz_ = (at(o + M) - at(o - M)) * g; const steep = Math.hypot(gx, gz_); if (steep > 0.3) foam[p] = Math.min(1, foam[p] + (steep - 0.3) * 0.12); }
          wave[q] = clamp(128 + off * rim * 400, 0, 255); wave[q + 1] = clamp(128 + gx * rim * 100, 0, 255); wave[q + 2] = clamp(128 + gz_ * rim * 100, 0, 255); wave[q + 3] = Math.min(1, foam[p]) * rim * 255;
        }
      }
      return true;
    }

    // Called 60 times a second.
    let wash = 0;
    function stepWater(rain, ahead, flood = 0) {
      const dt = 1 / 60, goal = smooth(1.15, 2.2, rain);
      world.runoff += (goal - world.runoff) * (1 - Math.exp(-dt / (goal > world.runoff ? 24 : 40)));
      world.fill = clamp(world.fill + (rain > 0.12 ? rain * dt / 42 : -dt / 110), 0, 1); // rain fills the dips, sun dries them
      world.soak = Math.max(world.fill, world.soak - dt / 170);
      // storms swell the ponds a little; a flood lifts them right over their banks, then drains slowly
      const top = flood ? FLOOD : world.runoff > 0.6 ? 0.22 : 0, speed = clamp((top - world.rise) * 0.6, top > world.rise ? 0 : -0.024, flood ? 0.046 : 0.012);
      world.rise = Math.max(0, world.rise + speed * dt); if (!top && world.rise < 0.004) world.rise = 0; world.surge += (clamp(speed / 0.046, -1, 1) - world.surge) * dt;
      world.level = POND + world.rise; world.tide = Math.max(world.level, world.tide - dt / 160); // the tide mark: silt that dries from the top
      moveWindow(ahead.x, ahead.z); stepWaves(dt);
      // rain and time soften tyre marks, one row of the window per step
      wash = (wash + 1) & MASK; const gz = winZ + wash, row = mod(gz, NT) * NT, fade = rain > 0.3 ? 11 : 3; let any = false;
      for (let i = 0; i < M; i++) { const o = (row + mod(winX + i, NT)) * 4 + 2; if (state[o]) { state[o] = Math.max(0, state[o] - fade); any = true; } }
      if (any) touch(winX, gz, winX + M - 1, gz);
    }
    // Parts of the ground map that changed and still have to reach the graphics chip: [x0, z0, x1, z1] in cells.
    const changed = [];
    function touch(x0, z0, x1, z1) { const b = changed[changed.length - 1]; if (b && Math.max(b[2], x1) - Math.min(b[0], x0) < 34 && Math.max(b[3], z1) - Math.min(b[1], z0) < 34) { b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], z0); b[2] = Math.max(b[2], x1); b[3] = Math.max(b[3], z1); } else changed.push([x0, z0, x1, z1]); if (changed.length > 400) changed.shift(); }

    // A wheel presses the ground and leaves a mark.
    function pressWheel(x, z, amount, wet) {
      const cx = Math.round(toCell(x)), cz = Math.round(toCell(z));
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const gx = cx + dx, gz = cz + dz, f = clamp(1.25 - Math.hypot(gx * CELL - HALF - x, gz * CELL - HALF - z) / 0.21, 0, 1); if (!f) continue;
        const k = idx(gx, gz), t = kind[k] & 3, o = k * 4;
        state[o + 2] = Math.max(state[o + 2], f * [0.7, 1, 0.9, 0.5][t] * 255);
        const max = [0.012, 0.08, wet > 0.4 ? 0.1 : 0.03, 0.03][t] * f * 2550, add = Math.min(max - state[o + 3], Math.ceil(amount * 51 * f));
        if (add >= 1) { state[o + 3] += add; H[k] -= Math.floor(add) / 2550; }
      }
      touch(cx - 1, cz - 1, cx + 1, cz + 1);
    }

    const waterAt = (x, z) => { // depth of puddle or stream, waves included
      const fx = toCell(x), fz = toCell(z), ix = Math.floor(fx), iz = Math.floor(fz), a = fx - ix, b = fz - iz, inside = placed && inWindow(ix, iz) && inWindow(ix + 1, iz + 1);
      const one = (gx, gz) => { const k = idx(gx, gz), run = world.runoff > 0.02 ? runAt(k) : 0, under = Math.max(0, stillOf(k)); if (!inside) return Math.max(farWater(k), run, under) - under; const p = near(gx, gz); return Math.max(W[p], run, under) - under + eta[p]; }; // what stands above pond or flood level
      return lerp(lerp(one(ix, iz), one(ix + 1, iz), a), lerp(one(ix, iz + 1), one(ix + 1, iz + 1), a), b);
    };
    const spare = { r: 0, level: POND, x: 1e9, z: 1e9 };
    return Object.assign(world, {
      tiles: [], houses: [], pumps: [], H, kind, basin, flowMap, state, wave, WAVES: M, changed, install, wanted, clearance, tileAt, cellAt, displace, splashAt, packWaves, stepWater, pressWheel, thin,
      get windowAt() { return [winX, winZ]; },
      height: (x, z) => sample(H, x, z), water: waterAt,
      // depth of pond or flood at a point, negative on the banks, -9 where neither can reach
      still: (x, z) => { const k = cellAt(x, z); return kind[k] & 4 || world.rise > 0.01 ? world.level - sample(H, x, z) : -9; },
      pondAt: (x, z) => !!(kind[cellAt(x, z)] & 4),
      kindAt: (x, z) => kind[cellAt(x, z)] & 3,
      mudAt: (x, z) => Math.min(0.85, basin[cellAt(x, z)] / 425 * 3.2), // the dips in a track never quite dry out
      bedAt: (x, z) => clamp((flowMap[cellAt(x, z) * 4 + 2] / 255 - 0.6) * 4, 0, 1), // washed stones on a stream bed
      streamDepth: (x, z) => (world.runoff > 0.02 ? runAt(cellAt(x, z)) : 0),
      // which way, and how fast, the water at a point is moving
      flowAt(x, z, out) { const gx = Math.round(toCell(x)), gz = Math.round(toCell(z)), k = idx(gx, gz), p = near(gx, gz), run = world.runoff > 0.05 ? runAt(k) : 0, s = 4.5 * Math.min(1, run / 0.1), w = inWindow(gx, gz); out.x = (w ? velX[p] : 0) + (flowMap[k * 4] - 128) / 127 * s; out.z = (w ? velZ[p] : 0) + (flowMap[k * 4 + 1] - 128) / 127 * s;
        const deep = world.rise > 0.05 ? world.level - H[k] : 0; // flood water spreads out from the ponds as it rises and drags back to them as it falls
        if (deep > 0) { const q = world.pondNear(x, z), dx = x - q.x, dz = z - q.z, L = Math.hypot(dx, dz) + 1, v = world.surge * 1.5 * Math.min(1, deep / 0.35) * Math.min(1, L / 5), a = noise(x * 0.12, z * 0.12) * 9, e = Math.abs(v) * 0.5 + 0.3 * Math.min(1, deep / 0.35) * Math.min(1, world.rise); out.x += dx / L * v + Math.sin(a) * e; out.z += dz / L * v + Math.cos(a) * e; }
        return out; },
      pondNear(x, z) { let best = spare, d = 1e9; for (const t of world.tiles) { const q = Math.hypot(t.pond.x - x, t.pond.z - z); if (q < d) { d = q; best = t.pond; } } return best; },
      inside: (x, z) => !!tileAt(x, z),
    });
  }

  globalThis.PuddleWorld = { SIZE, HALF, N, T, NT, CELL, GRASS, SAND, DIRT, GRAVEL, clamp, lerp, smooth, rng, noise, hash, createTile, scout, buffersOf, createWorld };
};
puddleWorldSource();
PuddleWorld.source = `(${puddleWorldSource})()`; // the same code, for the worker that grows gardens in the background
