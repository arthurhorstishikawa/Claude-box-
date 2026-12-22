// Every model in the game, built from code. A Batch gathers coloured parts and bakes them into
// one mesh per finish, which keeps draw calls low enough for phones.
{
  const { rng } = PuddleWorld;
  const T = THREE, PI = Math.PI;

  const finishes = {
    matte: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: T.DoubleSide }),
    paint: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.05 }),
    metal: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.9 }),
    glass: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.2 }),
    clear: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.05, transparent: true, opacity: 0.55 }),
    glow: new T.MeshBasicMaterial({ vertexColors: true }),
  };

  class Batch {
    constructor() { this.parts = {}; }
    // place: [x, y, z], turn: [rx, ry, rz], size: number or [sx, sy, sz]
    add(geo, color, finish = 'matte', place = [0, 0, 0], turn = [0, 0, 0], size = 1) {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      const s = Array.isArray(size) ? size : [size, size, size];
      g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...place), new T.Quaternion().setFromEuler(new T.Euler(...turn)), new T.Vector3(...s)));
      (this.parts[finish] ||= []).push([g, color]);
      return this;
    }
    geometry(finish) {
      const list = this.parts[finish];
      const n = list.reduce((s, [g]) => s + g.attributes.position.count, 0);
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), c = new T.Color();
      let o = 0;
      for (const [g, color] of list) {
        const p = g.attributes.position;
        pos.set(p.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
        g.computeBoundingBox();
        const { min, max } = g.boundingBox;
        for (let i = 0; i < p.count; i++) {
          if (typeof color === 'function') color(c, p.getX(i), p.getY(i), p.getZ(i), (p.getY(i) - min.y) / (max.y - min.y || 1)); else c.set(color);
          col.set([c.r, c.g, c.b], (o + i) * 3);
        }
        o += p.count;
      }
      const out = new T.BufferGeometry();
      out.setAttribute('position', new T.BufferAttribute(pos, 3));
      out.setAttribute('normal', new T.BufferAttribute(nor, 3));
      out.setAttribute('color', new T.BufferAttribute(col, 3));
      return out;
    }
    build(shadow = true, looks = finishes) {
      const group = new T.Group();
      for (const f in this.parts) {
        const m = new T.Mesh(this.geometry(f), looks[f]);
        m.castShadow = shadow && f !== 'glow'; m.receiveShadow = shadow;
        group.add(m);
      }
      return group;
    }
  }

  // --- shape helpers ---
  const bev = (depth, r, seg = 2) => ({ depth: depth - r * 2, bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: seg, curveSegments: 10 });
  function box(w, h, d, r = 0.03) {
    r = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
    const s = new T.Shape(), a = w / 2 - r, b = h / 2 - r;
    s.moveTo(-a, -b); s.lineTo(a, -b); s.lineTo(a, b); s.lineTo(-a, b); s.closePath();
    const g = new T.ExtrudeGeometry(s, bev(d, r, 1));
    g.translate(0, 0, -(d / 2 - r));
    return g;
  }
  // side profile given as [z, y] points, extruded across x
  function side(shape, width, r = 0.04) {
    const g = new T.ExtrudeGeometry(shape, bev(width, r, 3));
    g.translate(0, 0, -(width / 2 - r)); g.rotateY(-PI / 2);
    return g;
  }
  const poly = pts => { const s = new T.Shape(); pts.forEach((p, i) => (i ? s.lineTo(...p) : s.moveTo(...p))); s.closePath(); return s; };
  const cyl = (r1, r2, h, n = 20) => new T.CylinderGeometry(r1, r2, h, n);
  const ball = (r, n = 18) => new T.SphereGeometry(r, n, Math.ceil(n * 0.7));
  const dome = (r, n = 22, a = PI / 2) => new T.SphereGeometry(r, n, 12, 0, PI * 2, 0, a);
  const ring = (r, t, n = 28, arc = PI * 2) => new T.TorusGeometry(r, t, 8, n, arc);
  const lathe = (pts, n = 32) => new T.LatheGeometry(new T.SplineCurve(pts.map(p => new T.Vector2(...p))).getPoints(pts.length * 5), n);
  const turned = (pts, n = 28) => new T.LatheGeometry(pts.map(p => new T.Vector2(...p)), n);
  const tube = (pts, r, n = 20, closed = false) => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p)), closed), n, r, r < 0.01 ? 4 : r < 0.06 ? 6 : 10, closed);
  const shade = (a, b) => { const A = new T.Color(a), B = new T.Color(b); return (c, x, y, z, t) => c.copy(A).lerp(B, t); };

  // A smooth surface from a function of (u, v) in 0..1, facing outwards for the +x side.
  function surface(fn, nu, nv, flip = false) {
    const pos = [], idx = [];
    for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) pos.push(...fn(i / nu, k / nv));
    for (let i = 0; i < nu; i++) for (let k = 0; k < nv; k++) { const a = i * (nv + 1) + k, b = a + nv + 1; flip ? idx.push(a, a + 1, b, b, a + 1, b + 1) : idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  // smooth curve through [x, y] keys, sorted by x
  const keyed = keys => x => {
    let i = 0; while (i < keys.length - 2 && x > keys[i + 1][0]) i++;
    const [a, b] = [keys[i], keys[i + 1]], p = keys[i - 1] || a, n = keys[i + 2] || b, h = b[0] - a[0], t = Math.min(1, Math.max(0, (x - a[0]) / h));
    const m0 = ((b[1] - p[1]) / (b[0] - p[0])) * h, m1 = ((n[1] - a[1]) / (n[0] - a[0])) * h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * m1;
  };


  // ------------------------------------------------------------------ the truck
  // Origin is the middle of the frame, nose towards +z, driver's side is +x. One unit is two metres.
  const PAINT = 0xa84a1c, DARK = 0x222527, RUBBER = 0x191a1c, STEEL = 0x8b9196, CHROME = 0xd5dadd, FRAME = 0x2b2d2f, WOOD = 0x8a6a45;
  const CAB = { back: -0.4, front: 0.98, brow: 0.88, floor: 0.2, sill: 0.64, roof: 1.17, w: 0.55, eye: [0.25, 0.9, 0.36] };
  const DECK = { y: 0.44, front: -0.52, back: -2.14 };

  function wheelModel(tyre, R, W) {
    const b = new Batch(), r0 = R * 0.56, flat = [0, 0, PI / 2];
    b.add(turned([[r0, -W * 0.42], [R * 0.84, -W / 2], [R * 0.95, -W * 0.4], [R * 0.965, 0], [R * 0.95, W * 0.4], [R * 0.84, W / 2], [r0, W * 0.42]], 32), RUBBER, 'matte', [0, 0, 0], flat);
    const n = [26, 22, 18, 15][tyre], lug = [0.007, 0.012, 0.019, 0.024][tyre]; // chevron lugs, taller with every tyre
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      const a = ((i + (s > 0 ? 0.5 : 0)) / n) * PI * 2, g = new T.BoxGeometry(W * 0.52, lug * 2, (R * PI * (tyre > 1 ? 0.8 : 1.15)) / n); g.rotateY(s * (0.2 + tyre * 0.1));
      b.add(g, 0x202224, 'matte', [s * W * 0.25, Math.cos(a) * R * 0.965, Math.sin(a) * R * 0.965], [a, 0, 0]);
      if (tyre) b.add(new T.BoxGeometry(0.01, R * 0.13, (R * 2) / n), 0x202224, 'matte', [s * W * 0.485, Math.cos(a) * R * 0.86, Math.sin(a) * R * 0.86], [a, 0, 0]);
    }
    for (const s of [-1, 1]) {
      const X = s * W * 0.3;
      b.add(turned([[r0 * 0.99, 0.06], [r0 * 0.93, 0.05], [r0 * 0.86, 0], [r0 * 0.5, -0.015], [0.001, -0.015]], 26), 0x3f4447, 'matte', [X, 0, 0], [0, 0, -s * PI / 2]);
      b.add(ring(r0 * 0.97, 0.01, 28), 0x9aa0a4, 'metal', [s * W * 0.43, 0, 0], [0, PI / 2, 0]);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; b.add(cyl(r0 * 0.1, r0 * 0.1, 0.012, 9), 0x17181a, 'matte', [X, Math.cos(a) * r0 * 0.68, Math.sin(a) * r0 * 0.68], flat); b.add(cyl(0.009, 0.009, 0.03, 6), CHROME, 'metal', [X, Math.cos(a + 0.39) * r0 * 0.42, Math.sin(a + 0.39) * r0 * 0.42], flat); }
      b.add(cyl(r0 * 0.24, r0 * 0.28, 0.09, 14), 0x54595d, 'metal', [X + s * 0.02, 0, 0], flat);
    }
    return b.build();
  }

  const hole = pts => { const p = new T.Path(); pts.forEach((q, i) => (i ? p.lineTo(...q) : p.moveTo(...q))); p.closePath(); return p; };
  const WINDOWS = [[[0.17, CAB.sill + 0.02], [0.9, CAB.sill + 0.02], [0.82, 1.09], [0.17, 1.09]], [[-0.31, 0.8], [-0.02, 0.8], [-0.02, 1.05], [-0.31, 1.05]]];
  const rubber = (pts, o) => { const cx = pts.reduce((a, p) => a + p[0], 0) / 4, cy = pts.reduce((a, p) => a + p[1], 0) / 4, s = poly(pts.map(([x, y]) => [x + Math.sign(x - cx) * o, y + Math.sign(y - cy) * o])); s.holes.push(hole(pts.map(([x, y]) => [x - Math.sign(x - cx) * 0.006, y - Math.sign(y - cy) * 0.006]))); return s; };
  // a stuffed shape: a ball pressed towards a box
  const cushion = (w, h, d, e = 0.42) => { const g = new T.SphereGeometry(1, 20, 14), p = g.attributes.position, q = v => Math.sign(v) * Math.pow(Math.abs(v), e); for (let i = 0; i < p.count; i++) p.setXYZ(i, q(p.getX(i)) * w / 2, q(p.getY(i)) * h / 2, q(p.getZ(i)) * d / 2); g.computeVertexNormals(); return g; };
  // one wall of the cab, with its door window and the little window by the bunk
  const cabWall = () => {
    const s = poly([[CAB.back, 0.08], [CAB.front, 0.08], [CAB.front, CAB.sill], [CAB.brow, CAB.roof], [CAB.back, CAB.roof]]);
    s.holes.push(...WINDOWS.map(hole)); return s;
  };

  function truckModel(levels) {
    const truck = new T.Group(), b = new Batch(), shell = new Batch(), { AXLES, WX } = HaulTruck, exits = [];
    const both = f => { f(1); f(-1); };
    // --- frame, axles, bumper ---
    both(s => { b.add(box(0.06, 0.13, 4.05, 0.012), FRAME, 'matte', [s * 0.24, 0, -0.03]); });
    for (const z of [1.95, 1, 0.3, -0.5, -1.16, -1.9]) b.add(box(0.5, 0.08, 0.07, 0.012), FRAME, 'matte', [0, 0, z]);
    b.add(box(1.14, 0.17, 0.09, 0.025), 0x34383b, 'matte', [0, 0, 2.05]); b.add(box(1.0, 0.03, 0.2, 0.01), 0x44494c, 'matte', [0, 0.09, 1.98]);
    both(s => { b.add(ring(0.032, 0.012, 14), 0xb3271a, 'paint', [s * 0.36, -0.05, 2.11], [0, PI / 2, 0]); b.add(cyl(0.035, 0.035, 0.03, 14), 0xd9d6c8, 'glass', [s * 0.47, 0.01, 2.1], [PI / 2, 0, 0]); });
    b.add(box(0.44, 0.17, 0.62, 0.05), 0x2f3133, 'matte', [0, 0.02, 1.3]); b.add(cyl(0.03, 0.03, 2.1, 8), 0x3b3e41, 'matte', [0, -0.05, 0.1], [PI / 2, 0, 0]); // sump and prop shaft
    // --- bonnet and grille ---
    const nose = side(poly([[0.94, 0.1], [1.92, 0.08], [1.97, 0.12], [1.97, 0.44], [1.9, 0.535], [1.6, 0.575], [0.94, 0.625]]), 0.78, 0.045), P = nose.attributes.position;
    for (let i = 0; i < P.count; i++) { const k = 1 - Math.max(0, P.getZ(i) - 0.94) * 0.09; P.setX(i, P.getX(i) * k); } nose.computeVertexNormals(); b.add(nose, PAINT, 'paint');
    b.add(box(0.018, 0.012, 0.92, 0.004), shade(0x7d3413, 0x7d3413), 'paint', [0, 0.592, 1.42], [0.05, 0, 0]); both(s => { for (let i = 0; i < 6; i++) b.add(box(0.012, 0.13, 0.03, 0.004), 0x1b1c1e, 'matte', [s * (0.386 - i * 0.004), 0.42, 1.12 + i * 0.06], [0.25, 0, 0]); b.add(box(0.02, 0.035, 0.06, 0.006), CHROME, 'metal', [s * 0.375, 0.5, 1.7]); });
    b.add(box(0.6, 0.35, 0.03, 0.02), 0x17191a, 'matte', [0, 0.28, 1.975]); for (let i = 0; i < 11; i++) b.add(box(0.018, 0.33, 0.03, 0.006), 0x9aa0a4, 'metal', [(i - 5) * 0.052, 0.28, 1.99]); b.add(box(0.64, 0.035, 0.045, 0.01), CHROME, 'metal', [0, 0.47, 1.985]);
    // --- front wings, steps, lamps ---
    const arch = (r1, r2, z, y, from, to) => { const s = new T.Shape(); s.absarc(z, y, r2, from, to, false); s.absarc(z, y, r1, to, from, true); s.closePath(); return s; };
    both(s => {
      b.add(side(arch(0.41, 0.445, 1.42, 0.0, 0.12, PI * 0.93), 0.3, 0.012), 0x25282a, 'matte', [s * 0.49, 0, 0]);
      b.add(box(0.3, 0.05, 0.16, 0.015), 0x25282a, 'matte', [s * 0.49, 0.12, 1.93]); b.add(box(0.25, 0.16, 0.13, 0.03), PAINT, 'paint', [s * 0.47, 0.22, 1.93]);
      b.add(cyl(0.072, 0.062, 0.05, 22), CHROME, 'metal', [s * 0.47, 0.235, 2.0], [PI / 2, 0, 0]); b.add(box(0.07, 0.04, 0.03, 0.01), 0xd8851c, 'glass', [s * 0.47, 0.33, 1.95]);
      for (const y of [-0.16, 0.0]) b.add(box(0.17, 0.02, 0.36, 0.006), 0x3a3d40, 'metal', [s * 0.52, y, 0.62]); both(q => b.add(box(0.02, 0.26, 0.02, 0.004), 0x2c2f31, 'matte', [s * 0.45, -0.05, 0.62 + q * 0.16]));
      // mirrors on their arms
      b.add(tube([[s * 0.56, 0.7, 0.86], [s * 0.68, 0.72, 0.92], [s * 0.68, 0.98, 0.9], [s * 0.56, 1.02, 0.82]], 0.009, 14), 0x1c1e20); b.add(box(0.1, 0.22, 0.03, 0.012), 0x1c1e20, 'matte', [s * 0.7, 0.86, 0.91]); b.add(box(0.084, 0.2, 0.006, 0.002), 0xaebcc6, 'glass', [s * 0.7, 0.86, 0.892]);
    });
    b.add(new T.CircleGeometry(0.056, 22), 0xffffff, 'matte', [0, -9, 0]);
    // --- cab shell: hidden while you sit in it ---
    both(s => { shell.add(side(cabWall(), 0.045, 0.012), PAINT, 'paint', [s * (CAB.w - 0.02), 0, 0]); for (const p of WINDOWS) shell.add(side(rubber(p, 0.016), 0.014, 0.003), 0x17191a, 'matte', [s * (CAB.w - 0.0), 0, 0]);
      shell.add(new T.PlaneGeometry(0.72, 0.44), 0x2b3a42, 'glass', [s * (CAB.w - 0.03), 0.87, 0.52], [0, s * PI / 2, 0]); shell.add(new T.PlaneGeometry(0.31, 0.27), 0x26333a, 'glass', [s * (CAB.w - 0.03), 0.925, -0.165], [0, s * PI / 2, 0]);
      for (const z of [0.12, 0.95]) shell.add(box(0.008, 0.5, 0.01, 0.002), 0x5f290f, 'matte', [s * (CAB.w + 0.004), 0.38, z]); shell.add(box(0.03, 0.03, 0.1, 0.01), CHROME, 'metal', [s * (CAB.w + 0.012), 0.56, 0.24]); shell.add(cyl(0.008, 0.008, 0.36, 8), CHROME, 'metal', [s * (CAB.w + 0.03), 0.72, 0.11]); });
    shell.add(box(CAB.w * 2, 0.56, 0.05, 0.015), PAINT, 'paint', [0, 0.36, CAB.front - 0.025]); shell.add(box(CAB.w * 2, CAB.roof - 0.08, 0.05, 0.015), PAINT, 'paint', [0, (CAB.roof + 0.08) / 2, CAB.back + 0.025]);
    { const roof = side(poly([[CAB.back, CAB.roof - 0.01], [CAB.brow + 0.04, CAB.roof - 0.01], [CAB.brow + 0.01, CAB.roof + 0.045], [0.4, CAB.roof + 0.075], [CAB.back + 0.03, CAB.roof + 0.06]]), CAB.w * 2 + 0.02, 0.025); shell.add(roof, 0xd9cfb8, 'paint'); }
    const rake = Math.atan2(CAB.front - CAB.brow, CAB.roof - CAB.sill), midZ = (CAB.front + CAB.brow) / 2, midY = (CAB.roof + CAB.sill) / 2;
    shell.add(new T.PlaneGeometry(CAB.w * 2 - 0.09, 0.5), 0x2f424c, 'glass', [0, midY, midZ - 0.01], [-rake, 0, 0]); shell.add(box(0.03, 0.52, 0.03, 0.006), PAINT, 'paint', [0, midY, midZ], [-rake, 0, 0]); shell.add(box(CAB.w * 2, 0.06, 0.05, 0.012), PAINT, 'paint', [0, CAB.roof - 0.03, CAB.brow + 0.0]);
    shell.add(box(CAB.w * 2 + 0.02, 0.02, 0.13, 0.006), 0x1e2123, 'matte', [0, CAB.roof - 0.005, CAB.brow + 0.08], [0.25, 0, 0]); for (let i = 0; i < 5; i++) shell.add(box(0.05, 0.025, 0.04, 0.008), 0xe09a2a, 'glass', [(i - 2) * 0.2, CAB.roof + 0.065, 0.74]);
    // --- fuel tanks ---
    const tl = levels.tank || 0, len = [0.36, 0.48, 0.44, 0.52][tl]; both(s => { if (s < 0 && tl < 2) { b.add(box(0.2, 0.2, 0.3, 0.02), 0x2c2f31, 'matte', [-0.42, -0.04, -0.12]); return; } b.add(cyl(0.125, 0.125, len, 22), 0xb9bfc3, 'metal', [s * 0.42, -0.03, -0.1], [PI / 2, 0, 0]); for (const k of [-0.3, 0.3]) b.add(ring(0.128, 0.008, 20), 0x2a2c2e, 'matte', [s * 0.42, -0.03, -0.1 + k * len]); });
    // --- flatbed ---
    const { y, front, back } = DECK, L = front - back, mid = (front + back) / 2; b.add(box(1.14, 0.04, L, 0.01), 0x3a3d3f, 'matte', [0, y - 0.045, mid]);
    for (let i = 0; i < 9; i++) b.add(box(0.12, 0.03, L - 0.04, 0.005), shade([0x7a5c3b, 0x8a6a45, 0x6f5436][i % 3], [0x7a5c3b, 0x8a6a45, 0x6f5436][i % 3]), 'matte', [(i - 4) * 0.124, y - 0.012, mid]);
    for (const z of [front - 0.1, mid, back + 0.12]) b.add(box(0.62, 0.3, 0.05, 0.01), FRAME, 'matte', [0, y - 0.2, z]); both(s => { b.add(box(0.03, 0.08, L, 0.008), 0x4a4e51, 'matte', [s * 0.575, y - 0.02, mid]); b.add(box(0.26, 0.02, 0.05, 0.006), 0x141516, 'matte', [s * 0.47, 0.12, back + 0.1]); b.add(box(0.24, 0.3, 0.012, 0.004), 0x18191a, 'matte', [s * 0.47, 0.18, back + 0.05]); });
    b.add(box(1.14, 0.09, 0.05, 0.012), 0x34383b, 'matte', [0, 0.05, back + 0.02]); // rear beam
    for (let i = 0; i < 5; i++) b.add(box(0.03, 0.6, 0.03, 0.006), 0x3f4346, 'matte', [(i - 2) * 0.27, y + 0.29, front - 0.02]); for (const h of [0.15, 0.38, 0.6]) b.add(box(1.14, 0.03, 0.03, 0.006), 0x3f4346, 'matte', [0, y + h, front - 0.02]); // headboard guards the cab
    const bed = levels.bed || 0; if (bed) both(s => { const n = bed > 1 ? 5 : 3; for (let i = 0; i < n; i++) b.add(box(0.03, bed > 1 ? 0.78 : 0.24, 0.035, 0.006), 0x3f4346, 'matte', [s * 0.565, y + (bed > 1 ? 0.38 : 0.11), front - 0.06 - (i / (n - 1)) * (L - 0.12)]); for (let i = 0; i < (bed > 1 ? 3 : 2); i++) b.add(box(0.016, 0.085, L - 0.04, 0.004), WOOD, 'matte', [s * 0.552, y + 0.06 + i * (bed > 1 ? 0.22 : 0.105), mid]); });
    // --- breathing ---
    const ex = levels.exhaust || 0, twin = ex > 1, tall = [1.18, 1.52, 1.5, 1.62][ex], pr = [0.026, 0.032, 0.032, 0.045][ex];
    for (const s of twin ? [1, -1] : [-1]) { const x = s * 0.47, z = -0.46; b.add(tube([[x * 0.4, 0, 0.1], [x, 0, -0.1], [x, 0.08, z], [x, 0.4, z]], pr, 14), 0x5b5550, 'metal'); b.add(cyl(pr * 1.9, pr * 1.9, 0.42, 16), ex ? CHROME : 0x4a4643, 'metal', [x, 0.66, z]); b.add(cyl(pr, pr, tall - 0.6, 14), ex ? CHROME : 0x5b5550, 'metal', [x, (tall + 0.6) / 2, z]); b.add(cyl(pr * 1.02, pr, 0.07, 14), 0x1a1a1a, 'matte', [x, tall + 0.03, z - 0.012], [-0.5, 0, 0]); exits.push([x, tall + 0.09, z - 0.03]); }
    const inl = levels.intake || 0; if (inl === 1) { b.add(box(0.26, 0.07, 0.3, 0.03), PAINT, 'paint', [0, 0.625, 1.5]); b.add(box(0.2, 0.045, 0.02, 0.01), 0x101112, 'matte', [0, 0.63, 1.655]); }
    if (inl > 1) for (const s of inl > 2 ? [1, -1] : [1]) { b.add(cyl(0.1, 0.1, 0.24, 24), CHROME, 'metal', [s * 0.49, 0.6, 1.12]); b.add(cyl(0.115, 0.115, 0.03, 24), CHROME, 'metal', [s * 0.49, 0.74, 1.12]); b.add(tube([[s * 0.49, 0.5, 1.12], [s * 0.4, 0.42, 1.2], [s * 0.3, 0.42, 1.25]], 0.035, 10), 0x2b2d2f); if (inl > 2) { b.add(cyl(0.03, 0.03, 0.36, 12), CHROME, 'metal', [s * 0.49, 0.92, 1.12]); b.add(cyl(0.05, 0.04, 0.06, 14), 0x1b1c1e, 'matte', [s * 0.49, 1.12, 1.12]); } }
    const sn = levels.snorkel || 0; if (sn) { const top = sn > 1 ? 1.5 : 1.28; b.add(tube([[-0.38, 0.45, 1.25], [-0.54, 0.47, 1.2], [-0.6, 0.55, 1.03], [-0.6, 0.72, 0.96], [-0.59, top - 0.04, 0.86]], 0.034, 26), 0x1d1f21); b.add(box(0.085, 0.09, 0.09, 0.02), 0x1d1f21, 'matte', [-0.59, top, 0.87]); b.add(box(0.06, 0.06, 0.012, 0.004), 0x44494c, 'matte', [-0.59, top, 0.918]); }
    // --- winch ---
    const wl = levels.winch || 0; if (wl) { const w = 0.3 + wl * 0.06, r = 0.045 + wl * 0.008; b.add(box(w + 0.16, 0.05, 0.2, 0.012), 0x2a2d2f, 'matte', [0, 0.1, 2.06]); both(s => b.add(cyl(r * 1.45, r * 1.45, 0.05, 18), [0, 0xb09a3a, 0xa62a1c, 0x1f2224][wl], 'paint', [s * (w / 2 + 0.03), 0.175, 2.06], [0, 0, PI / 2])); b.add(cyl(r, r, w, 18), 0x7e8487, 'metal', [0, 0.175, 2.06], [0, 0, PI / 2]); for (let i = 0; i < 10; i++) b.add(ring(r + 0.004, 0.007, 14), 0x9ba1a5, 'metal', [(i - 4.5) * w / 10.5, 0.175, 2.06], [0, PI / 2, 0]); b.add(box(0.2, 0.07, 0.03, 0.01), CHROME, 'metal', [0, 0.05, 2.12]); }
    // --- lamps that change ---
    const lampMat = new T.MeshStandardMaterial({ color: 0x5c0f0a, emissive: 0xff2a14, emissiveIntensity: 0.1, roughness: 0.4 }), headMat = new T.MeshStandardMaterial({ color: 0xf2efe2, emissive: 0xffedc4, emissiveIntensity: 0, roughness: 0.15 });
    both(s => { const m = new T.Mesh(new T.BoxGeometry(0.13, 0.05, 0.02), lampMat); m.position.set(s * 0.46, 0.05, back - 0.012); truck.add(m); const h = new T.Mesh(new T.CircleGeometry(0.06, 22), headMat); h.position.set(s * 0.47, 0.235, 2.028); truck.add(h); });
    if (levels.lights > 1) { shell.add(box(0.94, 0.07, 0.06, 0.012), 0x1b1d1f, 'matte', [0, CAB.roof + 0.13, 0.66]); for (let i = 0; i < 6; i++) { const h = new T.Mesh(new T.PlaneGeometry(0.12, 0.05), headMat); h.position.set((i - 2.5) * 0.15, CAB.roof + 0.13, 0.692); h.userData.shell = true; truck.add(h); } }
    const body = b.build(), cab = shell.build(); truck.add(body, cab);
    // --- wheels and axles ---
    const R = HaulTruck.UPGRADES.wheels.radius[levels.wheels || 0], W = HaulTruck.UPGRADES.tyres.width[levels.tyres || 0], proto = wheelModel(levels.tyres || 0, R, W), axleB = new Batch(); axleB.add(cyl(0.045, 0.045, WX * 2 - 0.1, 10), 0x35383a, 'matte', [0, 0, 0], [0, 0, PI / 2]); axleB.add(ball(0.12, 14), 0x35383a, 'matte', [0, 0, 0], [0, 0, 0], [1, 1, 0.9]);
    const axle = axleB.build(), leafB = new Batch(); for (let i = 0; i < 4; i++) leafB.add(box(0.07, 0.014, 0.62 - i * 0.12, 0.004), 0x4a4d50, 'matte', [0, 0.06 - i * 0.016, 0]); const leaf = leafB.build();
    const wheels = AXLES.flatMap(z => [WX, -WX].map(x => { const hub = new T.Group(), spin = proto.clone(); hub.add(spin); hub.position.set(x, 0, z); truck.add(hub); return { hub, spin, x, z }; })), axles = AXLES.map(z => { const a = axle.clone(); a.position.z = z; truck.add(a); const l = [0.24, -0.24].map(x => { const m = leaf.clone(); m.position.set(x, 0, z); truck.add(m); return m; }); return { a, l, z }; });
    const cargo = new T.Group(); cargo.position.set(0, y + 0.004, mid); truck.add(cargo);
    const outside = [cab, ...truck.children.filter(c => c.userData.shell)];
    return { group: truck, wheels, axles, cargo, exits, lampMat, headMat, outside, stacks: true };
  }

  // ------------------------------------------------------------------ inside the cab
  // Drawn on its own, after the world, so rain and river water never get in. Same coordinates as the truck.
  const inside = Object.fromEntries(Object.entries(finishes).map(([k, m]) => [k, m.clone()]));
  function cabModel(levels) {
    const g = new T.Group(), b = new Batch(), W = CAB.w - 0.035, { floor, sill, roof, front, brow, back } = CAB, VINYL = 0x5b554c, TAN = 0x9a8463, LINER = 0xc2b79f, BLACK = 0x2b2c2d, both = f => { f(1); f(-1); };
    const bk = levels.bunk || 0;
    // shell: door cards below, painted metal above, pale headlining
    both(s => {
      b.add(side(cabWall(), 0.03, 0.01), PAINT, 'paint', [s * W, 0, 0]); for (const p of WINDOWS) b.add(side(rubber(p, 0.014), 0.036, 0.004), 0x2a2a29, 'matte', [s * W, 0, 0]); b.add(box(0.02, 0.05, 1.2, 0.006), LINER, 'matte', [s * (W - 0.02), 1.125, 0.26]);
      b.add(box(0.03, 0.36, 0.78, 0.012), VINYL, 'matte', [s * (W - 0.025), 0.4, 0.53]); b.add(box(0.032, 0.1, 0.7, 0.012), TAN, 'matte', [s * (W - 0.03), 0.47, 0.53]); b.add(box(0.05, 0.03, 0.24, 0.012), BLACK, 'matte', [s * (W - 0.05), 0.55, 0.44]); b.add(box(0.012, 0.02, 0.08, 0.004), CHROME, 'metal', [s * (W - 0.045), 0.59, 0.66]);
      b.add(cyl(0.02, 0.02, 0.014, 12), CHROME, 'metal', [s * (W - 0.045), 0.38, 0.6], [0, 0, PI / 2]); b.add(box(0.012, 0.07, 0.014, 0.004), BLACK, 'matte', [s * (W - 0.058), 0.35, 0.6]);
      b.add(tube([[s * (W - 0.02), 0.72, 0.965], [s * (W - 0.02), 1.13, 0.885]], 0.024, 6), 0x47443d); // trimmed A-pillar
      b.add(box(0.3, 0.012, 0.13, 0.005), 0x2c2a27, 'matte', [s * 0.27, roof - 0.065, brow - 0.03], [0.65, 0, 0]); // sun visor
    });
    b.add(box(W * 2, 0.02, front - back, 0.004), 0x262523, 'matte', [0, floor - 0.01, (front + back) / 2]); b.add(box(W * 2, 0.02, brow - back, 0.004), LINER, 'matte', [0, roof - 0.005, (brow + back) / 2]);
    for (let i = 0; i < 6; i++) b.add(box(W * 2, 0.008, 0.012, 0.002), 0x8f846f, 'matte', [0, roof - 0.018, back + 0.14 + i * 0.2]);
    b.add(box(W * 2, 0.07, 0.04, 0.012), 0x2b2926, 'matte', [0, roof - 0.03, brow + 0.005]);
    const rake = Math.atan2(front - brow, roof - sill), midZ = (front + brow) / 2, midY = (roof + sill) / 2; b.add(box(0.022, 0.52, 0.022, 0.006), 0x47443d, 'matte', [0, midY, midZ - 0.012], [-rake, 0, 0]);
    // back wall with a window onto the load
    { const s = poly([[-W, floor], [W, floor], [W, roof], [-W, roof]]); s.holes.push(hole([[-0.3, 0.76], [0.3, 0.76], [0.3, 1.04], [-0.3, 1.04]])); const w = new T.ExtrudeGeometry(s, { depth: 0.025, bevelEnabled: false }); b.add(w, 0x8d8270, 'matte', [0, 0, back + 0.02]); for (const x of [-0.1, 0.1]) b.add(box(0.008, 0.3, 0.008, 0.002), 0x34383a, 'metal', [x, 0.9, back + 0.03]); }
    // dashboard: a long shelf with a hooded binnacle ahead of the driver
    b.add(side(poly([[0.80, 0.3], [0.97, 0.3], [0.975, sill + 0.005], [0.86, sill + 0.012], [0.775, 0.60], [0.765, 0.5]]), W * 2 - 0.01, 0.014), 0x4b4943, 'matte');
    b.add(side(poly([[0.79, 0.722], [0.89, 0.728], [0.94, 0.64], [0.82, 0.58], [0.802, 0.58], [0.815, 0.712]]), 0.35, 0.012), 0x363531, 'matte', [0.25, 0, 0]);
    b.add(box(W * 2 - 0.02, 0.012, 0.012, 0.003), 0x8b8272, 'metal', [0, 0.515, 0.763]);
    for (const x of [-0.07, -0.42, 0.47]) { b.add(box(0.1, 0.045, 0.02, 0.008), 0x111212, 'matte', [x, 0.575, 0.772], [-0.2, 0, 0]); for (let i = 0; i < 4; i++) b.add(box(0.09, 0.003, 0.012, 0.001), 0x54534f, 'matte', [x, 0.56 + i * 0.01, 0.763]); }
    b.add(box(0.16, 0.05, 0.02, 0.006), 0x131414, 'matte', [-0.07, 0.48, 0.762]); b.add(box(0.09, 0.022, 0.006, 0.002), 0xc98f35, 'matte', [-0.07, 0.484, 0.75]); both(s => b.add(cyl(0.011, 0.011, 0.02, 14), 0xa8a294, 'metal', [-0.07 + s * 0.063, 0.48, 0.748], [PI / 2, 0, 0])); // radio
    b.add(box(0.24, 0.1, 0.01, 0.004), 0x333230, 'matte', [-0.3, 0.45, 0.762]); for (let i = 0; i < 5; i++) { b.add(cyl(0.006, 0.006, 0.022, 8), CHROME, 'metal', [0.04 + i * 0.022 - 0.14, 0.425, 0.756], [PI / 2, 0, 0]); } // glovebox, switches
    b.add(box(0.19, 0.003, 0.12, 0.001), 0xe6e0cf, 'matte', [-0.24, sill + 0.02, 0.87], [0.06, 0.3, 0]); b.add(box(0.17, 0.006, 0.1, 0.002), 0x7a2f22, 'matte', [-0.31, sill + 0.022, 0.88], [0.05, -0.25, 0]); // papers and a road atlas
    b.add(cyl(0.028, 0.026, 0.13, 16), 0x46604a, 'paint', [-0.44, sill + 0.06, 0.85]); b.add(cyl(0.022, 0.026, 0.03, 14), 0xb9bfc3, 'metal', [-0.44, sill + 0.14, 0.85]); // flask
    // seats
    both(s => { const x = s * 0.25, L = 0x6f5340; b.add(cushion(0.33, 0.12, 0.34), L, 'matte', [x, 0.42, 0.33]); b.add(cushion(0.32, 0.44, 0.1), L, 'matte', [x, 0.66, 0.13], [-0.14, 0, 0]); b.add(cushion(0.2, 0.11, 0.07, 0.5), L, 'matte', [x, 0.93, 0.085], [-0.14, 0, 0]); for (const k of [-1, 1]) { b.add(cushion(0.07, 0.36, 0.13), 0x5b4231, 'matte', [x + k * 0.145, 0.65, 0.145], [-0.14, 0, 0]); b.add(cushion(0.07, 0.12, 0.31), 0x5b4231, 'matte', [x + k * 0.145, 0.435, 0.335]); } for (const k of [-0.05, 0.05]) b.add(box(0.004, 0.36, 0.1, 0.001), 0x4a3527, 'matte', [x + k, 0.66, 0.131], [-0.14, 0, 0]); b.add(cyl(0.09, 0.13, 0.18, 14), BLACK, 'matte', [x, 0.29, 0.33]); });
    // levers on the floor, transfer box and handbrake
    for (const [x, z, h, a, c] of [[0.0, 0.52, 0.34, 0.14, 0x111111], [-0.06, 0.47, 0.22, -0.1, 0xa62a1c], [0.045, 0.4, 0.18, -0.3, 0x111111]]) { b.add(cyl(0.007, 0.009, h, 8), 0xb1b5b8, 'metal', [x, floor + h / 2 + 0.02, z + Math.sin(a) * h * 0.5], [a, 0, 0]); b.add(ball(0.022, 12), c, 'paint', [x, floor + h + 0.02, z + Math.sin(a) * h]); b.add(new T.ConeGeometry(0.045, 0.06, 12), BLACK, 'matte', [x, floor + 0.03, z]); }
    for (const [x, w] of [[0.36, 0.05], [0.27, 0.06], [0.17, 0.04]]) b.add(box(w, 0.08, 0.012, 0.005), 0x101010, 'matte', [x, 0.29, 0.77], [-0.6, 0, 0]);
    b.add(cyl(0.022, 0.03, 0.26, 12), BLACK, 'matte', [0.25, 0.56, 0.75], [0.98, 0, 0]); // steering column
    // sleeping place: a bunk across the back
    const top = 0.46 + [0.05, 0.08, 0.1][bk], cloth = [0x6a6d5c, 0x39536b, 0x7a2f2a][bk];
    b.add(box(W * 2 - 0.02, 0.24, 0.36, 0.01), 0x5a4632, 'matte', [0, 0.33, back + 0.22]); b.add(box(W * 2 - 0.03, top - 0.44, 0.36, 0.025), 0xcfc7b3, 'matte', [0, (top + 0.45) / 2, back + 0.225]);
    b.add(surface((u, v) => { const x = lerp3(-W + 0.03, 0.2, u), z = back + 0.05 + v * 0.36; return [x, top + 0.02 + Math.sin(u * 9 + v * 3) * 0.008 + Math.sin(v * PI) * (0.025 + bk * 0.012) - (v > 0.93 ? 0.07 : 0), z]; }, 30, 10, true), (c, x, y, z) => { c.set(cloth); if (bk < 2 && Math.abs(((x * 14) % 1 + 1) % 1 - 0.5) < 0.1) c.multiplyScalar(1.45); if (bk > 1 && (Math.floor(x * 11 + 50) + Math.floor(z * 11 + 50)) % 2) c.multiplyScalar(0.7); }, 'matte');
    b.add(cushion(0.2, 0.09 + bk * 0.015, 0.28, 0.55), 0xe9e4d6, 'matte', [W - 0.13, top + 0.045, back + 0.21], [0, 0, 0.12]);
    b.add(box(W * 2 - 0.02, 0.02, 0.12, 0.005), 0x5a4632, 'matte', [0, 1.08, back + 0.1]); b.add(box(0.16, 0.05, 0.09, 0.012), 0x49505a, 'matte', [-0.3, 1.115, back + 0.1]); b.add(cyl(0.05, 0.05, 0.2, 14), 0x7b7a4e, 'matte', [0.1, 1.135, back + 0.1], [0, 0, PI / 2]); // shelf, tin, rolled coat
    if (bk > 0) { b.add(box(0.05, 0.12, 0.16, 0.012), 0x34383a, 'metal', [-W + 0.05, 0.66, -0.02]); for (let i = 0; i < 5; i++) b.add(box(0.054, 0.006, 0.12, 0.002), 0xb06a35, 'metal', [-W + 0.052, 0.62 + i * 0.02, -0.02]); } // heater
    if (bk > 1) { both(s => b.add(surface((u, v) => [s * (W - 0.05 + Math.sin(v * 26) * 0.012), 0.5 + u * 0.63, 0.0 + v * 0.12], 4, 26), 0x5d2320)); b.add(cyl(0.02, 0.035, 0.05, 14), 0xd2b36a, 'metal', [W - 0.08, 0.98, back + 0.12]); }
    b.add(cyl(0.035, 0.035, 0.015, 18), 0xe9e4d2, 'matte', [0, roof - 0.02, 0.25]);
    g.add(b.build(false, inside));

    // steering wheel: thin rim, three spokes
    const w = new Batch(); w.add(ring(0.128, 0.0095, 40), 0x2a2927); for (let i = 0; i < 3; i++) { const a = PI / 2 + (i - 1) * 1.9; w.add(box(0.12, 0.014, 0.008, 0.003), 0x8e9396, 'metal', [Math.cos(a) * 0.066, Math.sin(a) * 0.066, 0], [0, 0, a]); } w.add(cyl(0.03, 0.034, 0.022, 18), 0x1b1b1b, 'matte', [0, 0, 0], [PI / 2, 0, 0]);
    const wheel = w.build(false, inside), tilt = new T.Group(); tilt.position.set(0.25, 0.625, 0.675); tilt.rotation.x = PI + 0.98; tilt.add(wheel); g.add(tilt);
    // live instruments
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 176; const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
    const face = new T.Mesh(new T.PlaneGeometry(0.31, 0.107), new T.MeshBasicMaterial({ map: tex })); face.position.set(0.25, 0.648, 0.776); face.rotation.set(0.42, PI, 0); g.add(face);
    // windscreen glass, with whatever the weather puts on it, and the wipers outside it
    const glass = new T.Mesh(new T.PlaneGeometry(W * 2, 0.54), null); glass.position.set(0, midY, midZ + 0.004); glass.rotation.order = 'YXZ'; glass.rotation.set(rake, PI, 0); const pane = new T.Group(); pane.add(glass);
    const wipers = [0.4, -0.1].map(x => { const p = new T.Group(), k = new Batch(); k.add(box(0.012, 0.4, 0.006, 0.002), 0x101112, 'matte', [0, 0.2, 0.014]); k.add(box(0.007, 0.33, 0.012, 0.002), 0x0c0c0d, 'matte', [0.012, 0.235, 0.006]); p.add(k.build(false, inside)); p.position.set(x, sill + 0.01, front - 0.004); const h = new T.Group(); h.position.copy(p.position); h.rotation.set(-rake, 0, 0); p.position.set(0, 0, 0); h.add(p); g.add(h); return p; });
    return { group: g, pane, wheel, face: cv, tex, glass, wipers, inside };
  }
  const lerp3 = (a, b, t) => a + (b - a) * t;

  // ------------------------------------------------------------------ freight
  // Every load is one layer on the flatbed, about 1.0 wide and 1.5 long, so loads stack.
  const strap = (b, h) => { for (const z of [-0.45, 0.45]) { b.add(box(1.04, 0.012, 0.035, 0.003), 0xc7741f, 'matte', [0, h + 0.008, z]); for (const s of [-1, 1]) b.add(box(0.012, h, 0.035, 0.003), 0xc7741f, 'matte', [s * 0.518, h / 2, z]); } };
  const FREIGHT = {
    planks: { name: 'Sawn planks', mass: 0.5, h: 0.26, rate: 1, fragile: 0.5, make(b) { const r = rng(3); for (let y = 0; y < 4; y++) for (let i = 0; i < 7; i++) b.add(box(0.135, 0.05, 1.5 + r() * 0.06, 0.004), [0xd0a66e, 0xc4975c, 0xdab584][Math.floor(r() * 3)], 'matte', [(i - 3) * 0.142, 0.04 + y * 0.062, (r() - 0.5) * 0.03]); strap(b, 0.26); } },
    logs: { name: 'Spruce logs', mass: 0.7, h: 0.42, rate: 1.05, fragile: 0.2, make(b) { const r = rng(8); for (const [y, n] of [[0.105, 5], [0.27, 4], [0.36, 0]]) for (let i = 0; i < n; i++) { const q = 0.095 + r() * 0.012, x = (i - (n - 1) / 2) * 0.2, L = 1.45 + r() * 0.12; b.add(cyl(q, q * 0.94, L, 14), 0x5d4632, 'matte', [x, y, 0], [PI / 2, r() * 3, 0]); for (const s of [-1, 1]) { b.add(cyl(q * 0.93, q * 0.93, 0.004, 14), 0xc99f68, 'matte', [x, y, s * L / 2], [PI / 2, 0, 0]); b.add(ring(q * 0.5, 0.004, 14), 0xa67c49, 'matte', [x, y, s * (L / 2 + 0.002)]); } } strap(b, 0.38); } },
    pipes: { name: 'Steel pipes', mass: 0.65, h: 0.3, rate: 1.15, fragile: 0.35, make(b) { for (const [y, n] of [[0.085, 6], [0.225, 5]]) for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.165; b.add(turned([[0.066, -0.76], [0.078, -0.76], [0.078, 0.76], [0.066, 0.76], [0.066, -0.76]], 16), 0x7f868b, 'metal', [x, y, 0], [PI / 2, 0, 0]); } strap(b, 0.3); } },
    blocks: { name: 'Granite blocks', mass: 0.95, h: 0.34, rate: 1.3, fragile: 0.15, make(b) { const r = rng(5); for (const x of [-0.25, 0.25]) for (const z of [-0.5, 0, 0.5]) b.add(box(0.44 + r() * 0.03, 0.31, 0.44 + r() * 0.03, 0.02), [0x8d8c88, 0x9b9891, 0x7e7d7b][Math.floor(r() * 3)], 'matte', [x, 0.165, z], [0, (r() - 0.5) * 0.06, 0]); strap(b, 0.33); } },
    drums: { name: 'Fuel drums', mass: 0.6, h: 0.43, rate: 1.25, fragile: 0.8, make(b) { for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) { const c = [0x2c5a7a, 0x8a2d20, 0x3d5c3a][(i * 3 + j * 2) % 3], x = (i - 1.5) * 0.252, z = (j - 2) * 0.29; b.add(cyl(0.12, 0.12, 0.4, 16), c, 'paint', [x, 0.2, z]); for (const y of [0.01, 0.14, 0.27, 0.4]) b.add(new T.CylinderGeometry(0.127, 0.127, 0.012, 12, 1), c, 'paint', [x, y, z]); b.add(cyl(0.02, 0.02, 0.012, 8), 0x9a9fa3, 'metal', [x + 0.07, 0.405, z]); } strap(b, 0.41); } },
    hay: { name: 'Hay bales', mass: 0.28, h: 0.44, rate: 0.85, fragile: 0.25, make(b) { const r = rng(2); for (const y of [0, 1]) for (const x of [-0.25, 0.25]) for (const z of [-0.5, 0, 0.5]) { b.add(box(0.47, 0.205, 0.47, 0.03), [0xc2a24e, 0xb59443, 0xcdb061][Math.floor(r() * 3)], 'matte', [x, 0.11 + y * 0.215, z], [0, (r() - 0.5) * 0.05, 0]); for (const k of [-0.1, 0.1]) b.add(box(0.478, 0.212, 0.008, 0.002), 0x5d5330, 'matte', [x, 0.11 + y * 0.215, z + k]); } strap(b, 0.43); } },
    crates: { name: 'Supply crates', mass: 0.45, h: 0.42, rate: 1.3, fragile: 1, make(b) { const r = rng(6); for (const x of [-0.25, 0.25]) for (const z of [-0.5, 0, 0.5]) { b.add(box(0.44, 0.38, 0.44, 0.008), 0x9a7648, 'matte', [x, 0.2, z]); for (const y of [0.04, 0.36]) b.add(box(0.46, 0.05, 0.46, 0.006), 0x7e5e38, 'matte', [x, y, z]); for (const s of [-1, 1]) for (const q of [-1, 1]) b.add(box(0.045, 0.38, 0.045, 0.006), 0x7e5e38, 'matte', [x + s * 0.21, 0.2, z + q * 0.21]); if (r() > 0.4) b.add(new T.PlaneGeometry(0.16, 0.1), 0xd8d2c0, 'matte', [x + Math.sign(x) * 0.232, 0.22, z], [0, Math.sign(x) * PI / 2, 0]); } strap(b, 0.4); } },
    machine: { name: 'Drill generator', mass: 0.85, h: 0.6, rate: 1.7, fragile: 1.3, last: true, make(b) { b.add(box(0.92, 0.07, 1.5, 0.012), 0x2b2d2f, 'matte', [0, 0.04, 0]); b.add(box(0.72, 0.42, 1.0, 0.03), 0xc08a1e, 'paint', [0, 0.3, -0.16]); for (let i = 0; i < 9; i++) for (const s of [-1, 1]) b.add(box(0.01, 0.028, 0.46, 0.003), 0x2a2b2c, 'matte', [s * 0.363, 0.16 + i * 0.034, -0.26]); b.add(cyl(0.17, 0.17, 0.34, 22), 0x3d4a52, 'paint', [0, 0.27, 0.5], [PI / 2, 0, 0]); for (let i = 0; i < 9; i++) b.add(ring(0.172, 0.006, 22), 0x2e383e, 'matte', [0, 0.27, 0.37 + i * 0.033]); b.add(cyl(0.03, 0.03, 0.18, 12), 0x5b5550, 'metal', [0.2, 0.58, -0.4]); b.add(box(0.2, 0.16, 0.03, 0.006), 0x1d1f21, 'matte', [0.2, 0.36, 0.355]); strap(b, 0.1); } },
  };
  const freight = id => { const b = new Batch(); FREIGHT[id].make(b); return b.build(); };

  // ------------------------------------------------------------------ places. Front faces +z, one unit is two metres.
  const boards = (b, w, h, at, turn, tones, r, gap = 0.12, vert = true) => { const n = Math.max(1, Math.round((vert ? w : h) / gap)), m = new T.Matrix4().makeRotationFromEuler(new T.Euler(...turn)), v = new T.Vector3(); for (let i = 0; i < n; i++) { const u = ((i + 0.5) / n - 0.5) * (vert ? w : h), c = tones[Math.floor(r() * tones.length)]; v.set(vert ? u : 0, vert ? 0 : u, 0).applyMatrix4(m); b.add(vert ? box((w / n) * 0.97, h, 0.035, 0.004) : box(w, (h / n) * 0.97, 0.035, 0.004), c, 'matte', [at[0] + v.x, at[1] + v.y, at[2] + v.z], turn); } };
  // a pitched roof of ribbed sheet: ridge along x
  const roofing = (b, w, d, y, rise, color, over = 0.18) => { const run = d / 2 + over, len = Math.hypot(run, rise * (run / (d / 2))), a = Math.atan2(rise, d / 2); for (const s of [-1, 1]) { b.add(box(w + over * 2, 0.03, len, 0.006), color, 'matte', [0, y + rise - Math.sin(a) * len / 2, s * Math.cos(a) * len / 2], [s * a, 0, 0]); const n = Math.round((w + over * 2) / 0.2); for (let i = 0; i <= n; i++) b.add(box(0.025, 0.02, len, 0.004), color, 'matte', [(i / n - 0.5) * (w + over * 2), y + rise - Math.sin(a) * len / 2 + 0.022, s * Math.cos(a) * len / 2], [s * a, 0, 0]); } b.add(box(w + over * 2, 0.04, 0.16, 0.01), color, 'matte', [0, y + rise + 0.02, 0]); };
  const gable = (b, w, d, y, rise, color) => { const g = new T.ExtrudeGeometry(poly([[-d / 2, 0], [d / 2, 0], [0, rise]]), { depth: w - 0.02, bevelEnabled: false }); g.translate(0, 0, -(w - 0.02) / 2); g.rotateY(-PI / 2); b.add(g, color, 'matte', [0, y, 0]); };
  const pane = (b, w, h, at, turn = [0, 0, 0], lit = false) => { const m = new T.Matrix4().makeRotationFromEuler(new T.Euler(...turn)), p = (x, y, z) => { const v = new T.Vector3(x, y, z).applyMatrix4(m); return [at[0] + v.x, at[1] + v.y, at[2] + v.z]; }; b.add(box(w + 0.08, h + 0.08, 0.05, 0.008), 0xd8d2c4, 'matte', p(0, 0, 0), turn); b.add(new T.PlaneGeometry(w, h), lit ? 0xffce7a : 0x39505c, lit ? 'glow' : 'glass', p(0, 0, 0.03), turn); b.add(box(0.02, h, 0.02, 0.003), 0xd8d2c4, 'matte', p(0, 0, 0.034), turn); b.add(box(w, 0.02, 0.02, 0.003), 0xd8d2c4, 'matte', p(0, 0, 0.034), turn); };
  const lampPost = (b, x, z, h = 2.3) => { b.add(cyl(0.03, 0.045, h, 8), 0x4a4d4f, 'matte', [x, h / 2, z]); b.add(cyl(0.02, 0.02, 0.5, 8), 0x4a4d4f, 'matte', [x, h, z + 0.22], [PI / 2, 0, 0]); b.add(new T.ConeGeometry(0.14, 0.1, 14, 1, true), 0x33383a, 'matte', [x, h - 0.02, z + 0.44]); b.add(ball(0.05, 10), 0xffd68a, 'glow', [x, h - 0.06, z + 0.44]); };
  const heapOf = (b, r, h, at, color, seed) => { const g = new T.ConeGeometry(r, h, 26, 5), p = g.attributes.position, n = PuddleWorld.noise; for (let i = 0; i < p.count; i++) { const k = 1 + (n(p.getX(i) * 3 + seed, p.getZ(i) * 3 + seed) - 0.5) * 0.35; p.setXYZ(i, p.getX(i) * k, p.getY(i) * (0.9 + (k - 1)), p.getZ(i) * k); } g.computeVertexNormals(); b.add(g, color, 'matte', [at[0], at[1] + h / 2 - 0.03, at[2]]); };
  const cabin = (b, w, d, h, at, r, lit) => { // squared logs, laid in courses
    const n = Math.round(h / 0.17), q = new Batch(); for (let i = 0; i < n; i++) { const y = 0.1 + i * 0.17, c = [0x6d4f35, 0x7c5c3f, 0x614630][Math.floor(r() * 3)]; for (const s of [-1, 1]) { q.add(cyl(0.09, 0.09, w + 0.3, 8), c, 'matte', [0, y, s * d / 2], [0, 0, PI / 2]); q.add(cyl(0.09, 0.09, d + 0.3, 8), c, 'matte', [s * w / 2, y + 0.085, 0], [PI / 2, 0, 0]); } }
    q.add(box(w - 0.1, h, d - 0.1, 0.01), 0x3d2c1e, 'matte', [0, h / 2, 0]); gable(q, w, d, h, d * 0.36, 0x6d4f35); roofing(q, w, d, h, d * 0.36, 0x4b5550); q.add(box(0.46, 0.95, 0.06, 0.01), 0x44552f, 'matte', [-w * 0.2, 0.5, d / 2 + 0.09]); q.add(ball(0.02, 8), CHROME, 'metal', [-w * 0.2 + 0.17, 0.5, d / 2 + 0.13]); pane(q, 0.5, 0.42, [w * 0.22, h * 0.6, d / 2 + 0.09], [0, 0, 0], lit); q.add(cyl(0.06, 0.06, 0.8, 10), 0x3c3f41, 'matte', [w * 0.3, h + d * 0.36, -d * 0.2]);
    for (const f in q.parts) for (const [g, c] of q.parts[f]) { g.translate(...at); (b.parts[f] ||= []).push([g, c]); }
  };
  const logPile = (b, x, z, turn, r, n = 5) => { for (let l = 0; l < n; l++) for (let i = 0; i < n - l; i++) { const q = 0.13 + r() * 0.02, u = (i - (n - l - 1) / 2) * 0.28, y = 0.13 + l * 0.235, at = [x + Math.cos(turn) * u, y, z - Math.sin(turn) * u]; b.add(cyl(q, q * 0.92, 2.6, 9), [0x5d4632, 0x6b523b, 0x544030][Math.floor(r() * 3)], 'matte', at, [PI / 2, 0, -turn]); for (const s of [-1, 1]) b.add(cyl(q * 0.9, q * 0.9, 0.01, 9), 0xc99f68, 'matte', [at[0] + Math.sin(turn) * 1.305 * s, y, at[2] + Math.cos(turn) * 1.305 * s], [PI / 2, 0, -turn]); } };

  const PLACES = { home: 'your yard', sawmill: 'the sawmill', quarry: 'the quarry', farm: 'the farm', camp: 'the logging camp', drill: 'the drill site' };
  const houses = {
    home() { // haulage yard: a two-bay workshop of ribbed steel with an office on the end
      const b = new Batch(), r = rng(4), tin = [0x6f7f84, 0x74858a, 0x68777c]; b.add(box(9.4, 0.12, 4.0, 0.02), 0x8b8a84, 'matte', [0, 0.02, -0.35]);
      boards(b, 6.2, 2.4, [-1.4, 1.25, -2], [0, 0, 0], tin, r, 0.16); for (const x of [-4.5, 1.7]) boards(b, 3.3, 2.4, [x, 1.25, -0.35], [0, PI / 2, 0], tin, r, 0.16); boards(b, 6.2, 0.55, [-1.4, 2.18, 1.3], [0, 0, 0], tin, r, 0.16); for (const x of [-4.4, -1.4, 1.6]) b.add(box(0.24, 1.9, 0.12, 0.01), 0x5c6a6e, 'matte', [x, 1, 1.3]);
      gableAt(b, 6.2, 3.3, 2.45, 0.75, 0x6f7f84, -1.4, -0.35); roofAt(b, 6.2, 3.3, 2.45, 0.75, 0x7d3a26, -1.4, -0.35);
      for (let i = 0; i < 9; i++) b.add(box(2.7, 0.19, 0.03, 0.006), i % 2 ? 0xb9b3a4 : 0xaaa495, 'matte', [-2.9, 0.18 + i * 0.2, 1.24]); // one bay shut, one open
      b.add(box(2.7, 0.3, 0.05, 0.02), 0xb9b3a4, 'matte', [0.1, 1.8, 1.2]); b.add(box(2.6, 0.7, 0.5, 0.02), 0x4d3b2a, 'matte', [0.1, 0.45, -1.6]); b.add(box(0.5, 0.75, 0.4, 0.02), 0x9b2a1c, 'paint', [-0.8, 0.5, -0.9]); for (let i = 0; i < 3; i++) b.add(ring(0.24, 0.09, 18), RUBBER, 'matte', [1.1, 0.17 + i * 0.18, -0.6], [PI / 2, 0, 0]); b.add(box(1.4, 0.03, 0.08, 0.01), 0xfff0cc, 'glow', [0.1, 2.3, -0.4]);
      b.add(box(2.6, 1.55, 2.6, 0.02), 0xcfc5ae, 'matte', [3.15, 0.85, -0.6]); b.add(box(2.9, 0.1, 2.95, 0.02), 0x4a4d4f, 'matte', [3.15, 1.68, -0.55]); b.add(box(0.5, 1.05, 0.05, 0.01), 0x7d3a26, 'matte', [2.4, 0.6, 0.71]); pane(b, 0.95, 0.55, [3.6, 0.95, 0.71], [0, 0, 0], true); b.add(box(1.1, 0.04, 0.4, 0.01), 0x7d3a26, 'matte', [2.4, 1.28, 0.9], [0.2, 0, 0]);
      for (let i = 0; i < 4; i++) b.add(cyl(0.12, 0.12, 0.4, 14), [0x2c5a7a, 0x8a2d20][i % 2], 'paint', [4.3 - (i % 2) * 0.27, 0.27, 0.95 + (i >> 1) * 0.27]); lampPost(b, -4.85, 1.7); lampPost(b, 4.75, 1.6); return b.build();
    },
    sawmill() {
      const b = new Batch(), r = rng(7), old = [0x7b5d40, 0x8a6b4b, 0x6d5138, 0x917353]; for (const x of [-2.2, 0, 2.2]) for (const z of [-1.5, 0.9]) b.add(box(0.16, 2, 0.16, 0.01), 0x5f4630, 'matte', [x, 1, z]); boards(b, 4.5, 1.9, [0, 1, -1.55], [0, 0, 0], old, r, 0.2); boards(b, 2.4, 1.0, [-2.25, 1.5, -0.3], [0, PI / 2, 0], old, r, 0.2);
      gable(b, 4.5, 2.4, 2, 0.7, 0x7b5d40); for (const p of ['matte']) for (const e of b.parts[p].slice(-1)) e[0].translate(0, 0, -0.3); roofAt(b, 4.6, 2.5, 2, 0.72, 0x5b6668, 0, -0.3);
      b.add(box(3.6, 0.12, 0.7, 0.01), 0x4c5154, 'matte', [0, 0.55, -0.2]); for (const x of [-1.6, 0, 1.6]) b.add(box(0.1, 0.5, 0.6, 0.01), 0x3d4143, 'matte', [x, 0.26, -0.2]); b.add(cyl(0.42, 0.42, 0.015, 32), 0xb9bfc3, 'metal', [0.5, 0.68, -0.2], [PI / 2, 0, 0]); b.add(cyl(0.15, 0.14, 1.9, 12), 0x5d4632, 'matte', [-0.9, 0.76, -0.2], [0, 0, PI / 2]);
      logPile(b, -3.4, -0.4, 0, r, 5); for (let k = 0; k < 2; k++) for (let y = 0; y < 6; y++) for (let i = 0; i < 5; i++) b.add(box(0.15, 0.05, 1.7, 0.004), [0xd0a66e, 0xc4975c, 0xdab584][Math.floor(r() * 3)], 'matte', [2.9 + k * 0.9 + (i - 2) * 0.16, 0.12 + y * 0.075, -0.5]); heapOf(b, 0.8, 0.6, [1.4, 0, 1.2], 0xc9a469, 3); lampPost(b, 2.6, 1.4); return b.build();
    },
    quarry() {
      const b = new Batch(), r = rng(9); b.add(box(2.4, 0.9, 1.8, 0.03), 0x8b8a84, 'matte', [-1, 0.45, -0.7]); const hop = new T.CylinderGeometry(1.25, 0.5, 1, 4, 1, true); hop.rotateY(PI / 4); b.add(hop, 0xb0872b, 'matte', [-1, 1.9, -0.7]); for (const x of [-1.6, -0.4]) for (const z of [-1.3, -0.1]) b.add(box(0.11, 1.7, 0.11, 0.01), 0x4c5154, 'matte', [x, 1.2, z]); b.add(box(1.0, 0.6, 0.9, 0.04), 0x9c7624, 'paint', [-1, 1.2, -0.7]); b.add(cyl(0.34, 0.34, 0.12, 22), 0x3a3d3f, 'matte', [-1, 1.2, -0.18], [PI / 2, 0, 0]);
      { const a = 0.42, L = 3.6; b.add(box(L, 0.08, 0.5, 0.01), 0x2b2d2f, 'matte', [1.1, 1.35, -0.7], [0, 0, a]); for (const s of [-1, 1]) b.add(box(L, 0.13, 0.05, 0.01), 0xb0872b, 'matte', [1.1, 1.36, -0.7 + s * 0.28], [0, 0, a]); for (const [x, h] of [[1.4, 1.35], [2.4, 1.8]]) for (const s of [-1, 1]) b.add(box(0.07, h, 0.07, 0.01), 0x4c5154, 'matte', [x, h / 2, -0.7 + s * 0.3]); }
      heapOf(b, 1.3, 1.5, [3.1, 0, -0.7], 0x8f8c84, 5); heapOf(b, 0.9, 0.8, [-3.0, 0, 0.3], 0x7d7a72, 9); for (let i = 0; i < 5; i++) b.add(box(0.5, 0.42, 0.5, 0.03), [0x8d8c88, 0x9b9891, 0x7e7d7b][i % 3], 'matte', [0.4 + (i % 3) * 0.56, 0.21 + (i > 2 ? 0.43 : 0), 0.85], [0, r() * 0.1, 0]); b.add(box(1.2, 1.15, 0.9, 0.02), 0xc4bca8, 'matte', [-2.6, 0.6, -1.4]); pane(b, 0.5, 0.4, [-2.6, 0.75, -0.94], [0, 0, 0], true); lampPost(b, 1.4, 1.5); return b.build();
    },
    farm() {
      const b = new Batch(), r = rng(12), red = [0x7e2f22, 0x86352a, 0x752a1f]; const W = 3.8, D = 2.9; boards(b, W, 1.9, [-0.5, 1, D / 2 - 0.3], [0, 0, 0], red, r, 0.17); boards(b, W, 1.9, [-0.5, 1, -D / 2 - 0.3], [0, 0, 0], red, r, 0.17); for (const s of [-1, 1]) boards(b, D, 1.9, [-0.5 + s * W / 2, 1, -0.3], [0, PI / 2, 0], red, r, 0.17); gableAt(b, W, D, 1.95, 1.15, 0x7e2f22, -0.5, -0.3); roofAt(b, W, D, 1.95, 1.15, 0x55595b, -0.5, -0.3);
      const z = D / 2 - 0.27; b.add(box(1.5, 1.5, 0.05, 0.01), 0x5f2219, 'matte', [-0.5, 0.8, z]); for (const [x, y, w, h, a] of [[-0.5, 1.56, 1.6, 0.08, 0], [-0.5, 0.06, 1.6, 0.08, 0], [-1.28, 0.8, 0.08, 1.5, 0], [0.28, 0.8, 0.08, 1.5, 0], [-0.5, 0.8, 0.07, 1.5, 0], [-0.89, 0.8, 0.07, 1.62, 0.47], [-0.11, 0.8, 0.07, 1.62, -0.47]]) b.add(box(w, h, 0.03, 0.005), 0xd9d3c4, 'matte', [x, y, z + 0.04], [0, 0, a]);
      b.add(cyl(0.72, 0.72, 3.2, 26), 0xa9aeb0, 'metal', [2.4, 1.6, -0.6]); for (let i = 0; i < 11; i++) b.add(ring(0.725, 0.014, 26), 0x8b9194, 'metal', [2.4, 0.15 + i * 0.3, -0.6], [PI / 2, 0, 0]); b.add(dome(0.74, 26), 0x8d9396, 'metal', [2.4, 3.2, -0.6], [0, 0, 0], [1, 0.6, 1]);
      for (let i = 0; i < 6; i++) b.add(cyl(0.32, 0.32, 0.55, 20), [0xb59443, 0xc2a24e][i % 2], 'matte', [-3.1 + (i % 3) * 0.02, 0.32 + (i > 3 ? 0.55 : 0), 0.9 - (i % 4) * 0.68 - (i > 3 ? 0.34 : 0)], [0, 0, PI / 2]); lampPost(b, 1.6, 1.4); return b.build();
    },
    camp() {
      const b = new Batch(), r = rng(15); cabin(b, 2.3, 1.7, 1.2, [-1.2, 0, -0.7], r, true); cabin(b, 1.5, 1.4, 1.1, [1.6, 0, -0.9], r, false); logPile(b, 3.5, -0.2, 0, r, 5);
      for (let i = 0; i < 9; i++) { const a = i * 0.7; b.add(ball(0.08, 8), 0x7a776f, 'matte', [0.5 + Math.cos(a) * 0.32, 0.05, 1.1 + Math.sin(a) * 0.32]); } for (let i = 0; i < 4; i++) b.add(cyl(0.035, 0.04, 0.5, 7), 0x2a211b, 'matte', [0.5, 0.12, 1.1], [1.1, i * 1.57, 0]); b.add(ball(0.09, 8), 0xff8a2a, 'glow', [0.5, 0.08, 1.1], [0, 0, 0], [1.4, 0.5, 1.4]);
      for (const x of [-0.4, 1.4]) b.add(cyl(0.12, 0.12, 0.7, 9), 0x5d4632, 'matte', [x, 0.12, 1.15], [PI / 2, 0, 0]); b.add(cyl(0.22, 0.25, 0.4, 14), 0x6b523b, 'matte', [-2.9, 0.2, 0.9]); b.add(box(0.05, 0.34, 0.03, 0.005), 0x8a6a45, 'matte', [-2.86, 0.56, 0.9], [0, 0, -0.5]); b.add(box(0.12, 0.08, 0.02, 0.005), 0xa9aeb0, 'metal', [-2.93, 0.43, 0.9], [0, 0, -0.5]); lampPost(b, 2.7, 1.3, 2); return b.build();
    },
    drill() { // a lattice derrick on a steel floor
      const b = new Batch(), H = 7, at = (k, sx, sz) => { const w = 0.95 * (1 - k * 0.75); return [-0.7 + sx * w, 0.9 + k * H, -0.5 + sz * w]; }, beam = (p, q, t, c) => { const A = new T.Vector3(...p), B = new T.Vector3(...q), L = A.distanceTo(B), e = new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize())); b.add(new T.BoxGeometry(t, L, t), c, 'matte', A.add(B).multiplyScalar(0.5).toArray(), [e.x, e.y, e.z]); }, C = 0xa3341f;
      const ks = [0, 0.16, 0.31, 0.45, 0.58, 0.7, 0.81, 0.91, 1], corner = [[1, 1], [-1, 1], [-1, -1], [1, -1]]; for (const c of corner) beam(at(0, ...c), at(1, ...c), 0.075, C); for (let i = 0; i < ks.length; i++) for (let j = 0; j < 4; j++) { const c = corner[j], d = corner[(j + 1) % 4]; beam(at(ks[i], ...c), at(ks[i], ...d), 0.045, 0xd9d3c4); if (i < ks.length - 1) beam(at(ks[i], ...(i % 2 ? c : d)), at(ks[i + 1], ...(i % 2 ? d : c)), 0.035, C); }
      b.add(box(2.6, 0.12, 2.4, 0.02), 0x4c5154, 'matte', [-0.7, 0.86, -0.5]); for (const c of corner) b.add(box(0.14, 0.85, 0.14, 0.01), 0x4c5154, 'matte', [-0.7 + c[0] * 1.1, 0.42, -0.5 + c[1] * 1]); b.add(cyl(0.05, 0.05, 5.2, 10), 0x9aa0a4, 'metal', [-0.7, 3.2, -0.5]); b.add(box(0.3, 0.5, 0.3, 0.04), 0xc08a1e, 'paint', [-0.7, 4.2, -0.5]); b.add(ball(0.08, 10), 0xff4a2a, 'glow', [-0.7, 8.0, -0.5]);
      b.add(box(1.25, 1.2, 2.6, 0.02), 0x2f6076, 'matte', [1.9, 0.65, -0.6]); for (let i = 0; i < 13; i++) for (const s of [-1, 1]) b.add(box(0.03, 1.1, 0.08, 0.008), 0x2a566a, 'matte', [1.9 + s * 0.63, 0.65, -1.75 + i * 0.19]); pane(b, 0.5, 0.4, [1.9, 0.8, 0.71], [0, 0, 0], true); for (const x of [-2.6, -3.3]) { b.add(cyl(0.3, 0.3, 1.3, 20), 0xb9bdbe, 'paint', [x, 0.75, -0.7]); b.add(dome(0.3, 20), 0xb9bdbe, 'paint', [x, 1.4, -0.7], [0, 0, 0], [1, 0.4, 1]); }
      for (let i = 0; i < 9; i++) b.add(cyl(0.06, 0.06, 2.2, 10), 0x7f868b, 'metal', [2.95 + (i % 4 + (i > 3 ? 0.5 : 0)) * 0.13 - (i > 6 ? 0.3 : 0), 0.1 + (i > 3 ? 0.11 : 0) + (i > 6 ? 0.11 : 0), -0.5], [PI / 2, 0, 0]); lampPost(b, 1.1, 1.4); return b.build();
    },
  };
  function gableAt(b, w, d, y, rise, c, x, z) { gable(b, w, d, y, rise, c); const l = b.parts.matte; l[l.length - 1][0].translate(x, 0, z); }
  function roofAt(b, w, d, y, rise, c, x, z) { const n = b.parts.matte.length; roofing(b, w, d, y, rise, c); for (const e of b.parts.matte.slice(n)) e[0].translate(x, 0, z); }
  function pumpModel() { // front faces the truck
    const b = new Batch(); b.add(box(0.95, 0.1, 0.6, 0.02), 0x8b8a84, 'matte', [0, 0.05, 0]); b.add(box(0.36, 0.78, 0.26, 0.02), 0xa62a1c, 'paint', [0, 0.49, 0]); b.add(box(0.37, 0.1, 0.27, 0.02), 0xd9d3c4, 'paint', [0, 0.93, 0]); b.add(box(0.26, 0.17, 0.02, 0.005), 0xe9e4d6, 'matte', [0, 0.72, 0.135]); b.add(box(0.2, 0.05, 0.006, 0.002), 0x1d1f21, 'matte', [0, 0.74, 0.148]);
    b.add(tube([[0.19, 0.62, 0], [0.3, 0.5, 0.05], [0.31, 0.2, 0.08], [0.24, 0.16, 0.1], [0.21, 0.45, 0.06]], 0.016, 22), RUBBER); b.add(box(0.03, 0.12, 0.05, 0.008), 0x34383a, 'metal', [0.2, 0.52, 0.05]); b.add(cyl(0.025, 0.03, 1.9, 8), 0x4a4d4f, 'matte', [-0.36, 0.95, -0.15]); b.add(box(0.5, 0.32, 0.05, 0.015), 0xd9d3c4, 'paint', [-0.36, 1.85, -0.15]); b.add(box(0.44, 0.1, 0.056, 0.01), 0xa62a1c, 'paint', [-0.36, 1.85, -0.15]); b.add(ball(0.04, 8), 0xffd68a, 'glow', [-0.36, 2.06, -0.1]);
    b.add(cyl(0.34, 0.34, 1.1, 22), 0xb9bdbe, 'paint', [0, 0.45, -0.75], [0, 0, PI / 2]); return b.build();
  }

  // ------------------------------------------------------------------ wild plants and stones
  // a leaf or petal: folded along the middle, curling towards the tip, solid enough to see from both sides
  const petal = (len, w, curl = 0.18, tip = 0.5) => {
    const pos = [], idx = [], S = 5; // one thin sheet, drawn from both sides
    for (let i = 0; i <= S; i++) for (const e of [-1, 0, 1]) { const u = i / S, k = Math.pow(u, tip) * 1.25 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)), z = e * w * 0.5 * k; pos.push(u * len, Math.abs(e) * w * 0.11 * k - u * u * curl * len, z); }
    for (let i = 0; i < S; i++) for (const k of [0, 1]) { const a = i * 3 + k, b = a + 3; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  // One drooping spray of needles: a folded blade, cheap enough to use by the hundred.
  const spray = (len, w, droop, lift = 0) => { const P = [[0, 0, 0], [len * 0.45, lift, w / 2], [len * 0.45, lift, -w / 2], [len * 0.55, lift + w * 0.16 - droop * 0.35, 0], [len, -droop, 0]], g = new T.BufferGeometry(), t = []; for (const k of [0, 1, 3, 0, 3, 2, 1, 4, 3, 3, 4, 2]) t.push(...P[k]); g.setAttribute('position', new T.Float32BufferAttribute(t, 3)); g.computeVertexNormals(); return g; };
  // Leaves are lit as one soft crown, not as hundreds of flat bits.
  const crown = (geo, y0, H, R) => { const p = geo.attributes.position, n = geo.attributes.normal, v = new T.Vector3(), q = new T.Vector3(); for (let i = 0; i < p.count; i++) { v.set(p.getX(i) / R, 0.35 + Math.max(0, (p.getY(i) - y0) / H - 0.5) * 0.8, p.getZ(i) / R); q.fromBufferAttribute(n, i); if (q.y < 0) q.negate(); if (p.getY(i) > y0) v.addScaledVector(q, 0.45).normalize(), n.setXYZ(i, v.x, v.y, v.z); } return geo; };
  const bark = (a, b) => (c, x, y, z) => c.set(a).lerp(new T.Color(b), PuddleWorld.noise(x * 14 + 30, y * 5 + z * 14 + 30));
  const tint = (a, b, R) => (c, x, y, z) => c.set(a).lerp(new T.Color(b), Math.min(1, Math.hypot(x, z) / R));
  const stick = (pts, r, n = 4) => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p))), n, r, 3);
  const trees = {
    spruce(far) {
      const b = new Batch(), r = rng(21), H = 7.2; b.add(cyl(0.03, 0.17, H * 0.97, far ? 4 : 7), bark(0x4a382b, 0x6c5644), 'matte', [0, H * 0.485, 0]);
      if (far) { for (let i = 0; i < 6; i++) { const k = i / 6, R = 1.62 * (1 - k) ** 0.85 + 0.12; b.add(new T.ConeGeometry(R, 1.75 - k * 0.5, 7, 1, true), shade(0x18301f, 0x2f4f30), 'matte', [0, 1.35 + k * H * 0.78, 0], [0, i * 1.3, 0]); } return crown(b.geometry('matte'), 0.7, H, 1.6); }
      for (let i = 0; i < 15; i++) { const k = i / 15, R = 1.75 * (1 - k) ** 0.85 + 0.16, y = 0.85 + k * (H - 1.05), n = i < 10 ? 8 : 6; for (let j = 0; j < n; j++) { const a = (j / n) * PI * 2 + i * 0.7 + r() * 0.3, L = R * (0.82 + r() * 0.32); b.add(spray(L, 0.34 + L * 0.34, L * (0.42 + r() * 0.16), 0.03), tint(0x142619, [0x31532f, 0x3a5c35, 0x2b4b2e][Math.floor(r() * 3)], R), 'matte', [0, y + r() * 0.12, 0], [0, a, 0]); } }
      b.add(new T.ConeGeometry(0.09, 0.6, 5), 0x3a5c35, 'matte', [0, H - 0.05, 0]); return crown(b.geometry('matte'), 0.8, H, 1.7);
    },
    pine(far) { // bare warm trunk, flat clumps of needles up top
      const b = new Batch(), r = rng(33), H = 8.2; b.add(tube([[0, 0, 0], [0.08, H * 0.35, 0.05], [-0.05, H * 0.7, 0], [0.05, H * 0.97, 0.04]], 0.13, far ? 4 : 8), (c, x, y) => c.set(0x5a4334).lerp(new T.Color(0xa8693d), Math.min(1, Math.max(0, y / H - 0.25) * 2)));
      const clumps = 13; for (let i = 0; i < clumps; i++) { const k = i / (clumps - 1), a = i * 2.4, y = H * (0.56 + k * 0.42), d = 1.35 * Math.sin((0.25 + k * 0.72) * PI) * (0.6 + r() * 0.4), x = Math.cos(a) * d, z = Math.sin(a) * d, s = 0.75 + r() * 0.3 - k * 0.15; if (!far) b.add(stick([[0, y - 0.35, 0], [x * 0.5, y - 0.12, z * 0.5], [x, y, z]], 0.03, 3), 0x8a5a38);
        for (let j = 0; j < 9; j += far ? 2 : 1) b.add(spray(s * (0.85 + r() * 0.3), 0.5, -0.08 - r() * 0.3 + (j % 2) * 0.28, 0.05), [0x34552f, 0x466a38, 0x2c4a2b][j % 3], 'matte', [x, y, z], [0, j * 0.7 + r(), 0]); }
      return crown(b.geometry('matte'), H * 0.5, H * 0.6, 1.5);
    },
    birch(far) {
      const b = new Batch(), r = rng(41), H = 5.8; for (const [ox, lean, h] of far ? [[0, 0.1, H]] : [[0, 0.12, H], [0.25, -0.35, H * 0.8]]) { b.add(tube([[ox, 0, 0], [ox + lean * 0.4, h * 0.4, 0.05], [ox + lean, h * 0.95, 0]], 0.075, far ? 3 : 10), (c, x, y, z) => c.set(PuddleWorld.noise(y * 7 + 5, x * 6 + z * 6 + 9) > 0.66 ? 0x35312d : 0xcfcabc));
        const n = far ? 12 : 17; for (let i = 0; i < n; i++) { const k = i / n, a = i * 2.4, y = h * (0.42 + k * 0.6), d = (0.95 * Math.sin((0.2 + k * 0.76) * PI)) * (0.5 + r() * 0.6), x = ox + lean * k + Math.cos(a) * d, z = Math.sin(a) * d; for (let j = 0; j < (far ? 5 : 8); j++) b.add(spray((0.4 + r() * 0.22) * (far ? 1.35 : 1.12), far ? 0.42 : 0.32, 0.2 + r() * 0.25, 0.03), [0x7d8634, 0x99963a, 0x6b7a30, 0xb09a3a][Math.floor(r() * 4)], 'matte', [x + (r() - 0.5) * 0.4, y + (r() - 0.5) * 0.35, z + (r() - 0.5) * 0.4], [0, r() * 6.3, (r() - 0.5) * 0.8]); } }
      return crown(b.geometry('matte'), H * 0.38, H * 0.6, 1.1);
    },
    snag(far) { const b = new Batch(), r = rng(52), H = 4.6, c = bark(0x7a7368, 0x9d968a); b.add(tube([[0, 0, 0], [0.1, H * 0.4, 0], [0.02, H, 0.1]], 0.1, far ? 3 : 10), c); b.add(new T.ConeGeometry(0.22, 0.5, 7), c, 'matte', [0, 0.2, 0]); if (!far) for (let i = 0; i < 13; i++) { const a = i * 2.4, y = 1.2 + (i / 13) * (H - 1.4), L = 0.9 - (i / 13) * 0.55 + r() * 0.25; b.add(stick([[0.04, y, 0], [Math.cos(a) * L * 0.6, y + 0.1, Math.sin(a) * L * 0.6], [Math.cos(a + 0.2) * L, y - 0.08 + r() * 0.2, Math.sin(a + 0.2) * L]], 0.024, 4), c); } return b.geometry('matte'); },
  };
  const plants = {
    stump() { const b = new Batch(), c = bark(0x4c392b, 0x6e5642); b.add(turned([[0.42, -0.1], [0.3, 0.08], [0.25, 0.3], [0.24, 0.52]], 13), c); b.add(cyl(0.235, 0.235, 0.01, 13), 0xb5905e, 'matte', [0, 0.52, 0], [0.06, 0, 0]); for (const q of [0.08, 0.15]) b.add(ring(q, 0.006, 13), 0x8d6c43, 'matte', [0, 0.527, 0], [PI / 2 + 0.06, 0, 0]); for (let i = 0; i < 5; i++) b.add(new T.ConeGeometry(0.1, 0.55, 5), c, 'matte', [Math.cos(i * 1.26) * 0.33, 0.03, Math.sin(i * 1.26) * 0.33], [0, -i * 1.26, 1.9]); b.add(ball(0.16, 8), 0x55702f, 'matte', [0.18, 0.3, 0.1], [0, 0, 0], [0.8, 1, 0.8]); return b; },
    log() { const b = new Batch(), c = bark(0x4c392b, 0x705a45); b.add(cyl(0.2, 0.25, 3.4, 11), c, 'matte', [0, 0.2, 0], [0, 0.0, PI / 2 + 0.03]); b.add(cyl(0.19, 0.19, 0.01, 11), 0xa98455, 'matte', [-1.7, 0.25, 0], [0, 0, PI / 2]); for (const [x, a] of [[0.6, 0.7], [-0.4, -0.9], [1.2, 0.2]]) b.add(cyl(0.03, 0.05, 0.6, 6), c, 'matte', [x, 0.48, a * 0.25], [a, 0, 0.2]); for (const x of [-0.9, 0.1, 0.9]) b.add(ball(0.3, 9), 0x5d7a34, 'matte', [x, 0.32, 0.02], [0, 0, 0], [1.4, 0.42, 0.7]); return b; },
    boulder() { const g = new T.IcosahedronGeometry(0.9, 4), p = g.attributes.position, n = PuddleWorld.noise, v = new T.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const u = v.clone().normalize(), big = n(u.x * 1.6 + 7, u.y * 1.6 + u.z * 1.6 + 7), f = Math.min(1, 0.72 + big * 0.5), s = Math.min(f, 0.86 + n(u.x * 3 + 19, u.z * 3 + u.y * 2 + 19) * 0.16) + (n(u.x * 9 + 40, u.z * 9 + u.y * 9 + 40) - 0.5) * 0.05; p.setXYZ(i, u.x * s, u.y * s * 0.78, u.z * s * 0.88); } g.computeVertexNormals(); smoothNormals(g); return new Batch().add(g, (c, x, y, z) => { const k = n(x * 5 + 60, z * 5 + y * 4 + 60); c.set(0x66635d).lerp(new T.Color(0x9c978c), k); if (y > 0.35 && n(x * 2.4 + 90, z * 2.4 + 90) > 0.5) c.lerp(new T.Color(0x5c6b38), 0.7); if (y < 0.1) c.multiplyScalar(0.75); }, 'matte', [0, 0.35, 0]); },
    bush() { const b = new Batch(), r = rng(61); for (let i = 0; i < 26; i++) { const a = i * 2.4, k = i / 26, d = 0.5 * Math.sqrt(k); for (let j = 0; j < 3; j++) b.add(spray(0.34 + r() * 0.2, 0.2, -0.12 + r() * 0.3, 0.05), [0x4b5f2b, 0x5d6f31, 0x3f5228, 0x74743a][Math.floor(r() * 4)], 'matte', [Math.cos(a) * d, 0.18 + (1 - k) * 0.5 + r() * 0.16, Math.sin(a) * d], [0, a + (r() - 0.5) * 2.4, 0.25 + r() * 0.5]); } for (let i = 0; i < 6; i++) b.add(cyl(0.01, 0.015, 0.6, 4), 0x4a3a2a, 'matte', [Math.cos(i) * 0.12, 0.25, Math.sin(i) * 0.12], [Math.sin(i) * 0.5, 0, -Math.cos(i) * 0.5]); return b; },
    straw() { const b = new Batch(), r = rng(71); for (let i = 0; i < 13; i++) { const a = i * 2.4, h = 0.32 + r() * 0.3, d = r() * 0.08, l = 0.12 + r() * 0.2, w = 0.012; const P = [[Math.cos(a) * d, 0, Math.sin(a) * d], [Math.cos(a) * (d + l * 0.35), h * 0.65, Math.sin(a) * (d + l * 0.35)], [Math.cos(a) * (d + l), h, Math.sin(a) * (d + l)]], sx = -Math.sin(a) * w, sz = Math.cos(a) * w, g = new T.BufferGeometry(), t = []; for (const [p, s] of [[0, -1], [0, 1], [1, 0.8], [0, -1], [1, 0.8], [1, -0.8], [1, -0.8], [1, 0.8], [2, 0]]) t.push(P[p][0] + sx * s, P[p][1], P[p][2] + sz * s); g.setAttribute('position', new T.Float32BufferAttribute(t, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(t.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); b.add(g, shade(0x6d6a35, [0xb7a45c, 0xa59a55, 0xc7b46e][i % 3])); } return b; },
    fern() { const b = new Batch(), r = rng(81); for (let f = 0; f < 8; f++) { const a = f * 0.8 + r() * 0.3, L = 1.15 + r() * 0.35; let y = 0.05, d = 0.05; for (let i = 0; i < 4; i++) { const len = L * 0.42 * (1 - i * 0.12), rise = 0.42 - i * 0.24; b.add(spray(len, 0.5 * (1 - i * 0.2), 0.03, 0.02), [0x3f5a2a, 0x4d6a30, 0x5a7437][(f + i) % 3], 'matte', [Math.cos(a) * d, y, -Math.sin(a) * d], [0, a, rise]); d += len * Math.cos(rise) * 0.72; y += len * Math.sin(rise) * 0.72; } } return b; },
    reed() {
      const b = new Batch(); for (let i = 0; i < 6; i++) { const a = i * 1.9, r = 0.12 + (i % 3) * 0.13, h = 1.6 + (i % 4) * 0.4, x = Math.cos(a) * r, z = Math.sin(a) * r; b.add(new T.ConeGeometry(0.05, h, 4), shade(0x4b7d33, 0xa3bd5c), 'matte', [x, h / 2, z], [Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12]); if (i % 3 === 0) b.add(new T.CapsuleGeometry(0.08, 0.4, 2, 5), 0x6b4326, 'matte', [x * 1.4, h + 0.1, z * 1.4]); } return b;
    },
pebble() { const g = new T.IcosahedronGeometry(0.55, 1), p = g.attributes.position, n = PuddleWorld.noise; for (let i = 0; i < p.count; i++) { const k = 0.8 + n(p.getX(i) * 2.4 + 9, p.getY(i) * 2.4 + p.getZ(i) * 2 + 9) * 0.42; p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.66, p.getZ(i) * k * 0.85); } g.computeVertexNormals(); smoothNormals(g); return new Batch().add(g, (c, x, y, z, t) => { c.set(0x5d5a53).lerp(new T.Color(0x98938a), t * 0.6 + n(x * 9 + 20, z * 9 + y * 7 + 20) * 0.4); }, 'matte', [0, 0.18, 0]); },
  };
  function smoothNormals(g) { const p = g.attributes.position, n = g.attributes.normal, m = new Map(), key = i => p.getX(i).toFixed(3) + p.getY(i).toFixed(3) + p.getZ(i).toFixed(3); for (let i = 0; i < p.count; i++) { const k = key(i), v = m.get(k) || [0, 0, 0]; v[0] += n.getX(i); v[1] += n.getY(i); v[2] += n.getZ(i); m.set(k, v); } for (let i = 0; i < p.count; i++) { const v = m.get(key(i)), L = Math.hypot(...v) || 1; n.setXYZ(i, v[0] / L, v[1] / L, v[2] / L); } }

  // A tuft of short lawn: a few bent blades, dark at the root.
  function tuftGeometry() {
    const pos = [], col = [], nor = [], r = rng(12), A = new T.Color(0x39491f), B = new T.Color(0x7f8a45);
    for (let i = 0; i < 6; i++) {
      const a = r() * 6.28, d = r() * 0.24, h = 0.14 + r() * 0.2, w = 0.02 + r() * 0.012, bx = Math.cos(a) * d, bz = Math.sin(a) * d, lx = Math.cos(a) * h * 0.45, lz = Math.sin(a) * h * 0.45, px = -Math.sin(a) * w, pz = Math.cos(a) * w;
      const L = [bx - px, 0, bz - pz], R = [bx + px, 0, bz + pz], ML = [bx - px * 0.8 + lx * 0.3, h * 0.55, bz - pz * 0.8 + lz * 0.3], MR = [bx + px * 0.8 + lx * 0.3, h * 0.55, bz + pz * 0.8 + lz * 0.3], t = [bx + lx, h, bz + lz];
      for (const [v, k] of [[L, 0], [R, 0], [MR, 0.55], [L, 0], [MR, 0.55], [ML, 0.55], [ML, 0.55], [MR, 0.55], [t, 1]]) { pos.push(...v); const c = A.clone().lerp(B, k); col.push(c.r, c.g, c.b); nor.push(0, 1, 0); }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    return g;
  }

  globalThis.HaulModels = { finishes, Batch, truckModel, cabModel, CAB, DECK, FREIGHT, freight, PLACES, houses, pumpModel, trees, plants, tuftGeometry };
}
