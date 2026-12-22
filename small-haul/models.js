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
    build(shadow = true) {
      const group = new T.Group();
      for (const f in this.parts) {
        const m = new T.Mesh(this.geometry(f), finishes[f]);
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

  // ------------------------------------------------------------------ the car
  const RED = 0xd8331f, CREAM = 0xf6efe0, RUBBER = 0x1b1c1e, DARK = 0x26292c, CHROME = 0xd5dadd;

  function wheelModel(tyre, rim, radius, width) {
    const b = new Batch(), R = radius, W = width, r0 = R * [0.62, 0.6, 0.62, 0.56][rim];
    const flat = [0, 0, PI / 2]; // lathe axis onto x
    b.add(turned([[r0, -W * 0.42], [R * 0.86, -W / 2], [R * 0.97, -W * 0.36], [R, 0], [R * 0.97, W * 0.36], [R * 0.86, W / 2], [r0, W * 0.42]], 30), RUBBER, 'matte', [0, 0, 0], flat);
    // tread blocks get bigger with each tyre
    const n = [0, 30, 26, 22][tyre], lug = [0, 0.006, 0.010, 0.014][tyre];
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      const a = ((i + (s > 0 ? 0.5 : 0)) / n) * PI * 2;
      b.add(new T.BoxGeometry(W * 0.46, lug * 2, (R * PI) / n), 0x25272a, 'matte', [s * W * 0.27, Math.cos(a) * R * 0.985, Math.sin(a) * R * 0.985], [a, 0, 0]);
    }
    const metal = [0xc9ced1, 0xd9dcdd, 0xcfd5d9, 0xb9954a][rim];
    for (const s of [-1, 1]) {
      const X = s * W * 0.36;
      b.add(cyl(r0, r0, 0.03, 26), rim > 1 ? 0x2b2e31 : metal, rim > 1 ? 'matte' : 'paint', [X * 0.62, 0, 0], flat); b.add(turned([[r0 * 0.98, 0.05], [r0 * 0.9, 0.03], [r0 * 0.86, -0.04]], 26), metal, rim > 1 ? 'metal' : 'paint', [X * 0.95, 0, 0], [0, 0, -s * PI / 2]);
      b.add(ring(R * 0.8, 0.008, 30), 0x3a3d40, 'matte', [s * W * 0.475, 0, 0], [0, PI / 2, 0]); for (let i = 0; i < 5; i++) { const a = (i / 5) * PI * 2; b.add(cyl(0.012, 0.012, 0.02, 6), CHROME, 'metal', [X * 1.0, Math.cos(a) * r0 * 0.2 * 1.6, Math.sin(a) * r0 * 0.2 * 1.6], flat); }
      b.add(ring(r0 * 0.96, 0.018, 26), CHROME, 'metal', [X * 1.12, 0, 0], [0, PI / 2, 0]);
      b.add(cyl(r0 * 0.24, r0 * 0.28, 0.05, 14), CHROME, 'metal', [X * 0.95, 0, 0], flat);
      const spokes = [10, 8, 5, 8][rim];
      for (let i = 0; i < spokes; i++) {
        const a = (i / spokes) * PI * 2;
        if (rim < 2) b.add(cyl(r0 * 0.12, r0 * 0.12, 0.012, 10), DARK, 'matte', [X * 0.86, Math.cos(a) * r0 * 0.62, Math.sin(a) * r0 * 0.62], flat);
        else b.add(box(0.03, r0 * 0.78, r0 * 0.2, 0.01), rim === 3 ? 0xc9a24f : 0xf0f3f5, 'metal', [X * 0.95, Math.cos(a) * r0 * 0.52, Math.sin(a) * r0 * 0.52], [a, 0, 0]);
      }
      if (rim > 3) for (let i = 0; i < 12; i++) { const a = (i / 12) * PI * 2; b.add(ball(0.014, 6), CHROME, 'metal', [X * 1.22, Math.cos(a) * r0 * 0.96, Math.sin(a) * r0 * 0.96]); }
    }
    return b.build();
  }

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

  // A low four-door saloon. Origin is the chassis centre, nose towards +z.
  const PAINT = 0x9d1b1a, TRIM = 0x1c1e20;
  const deckLine = keyed([[-1.36, 0.1], [-1.33, 0.19], [-1.24, 0.235], [-0.95, 0.255], [0, 0.26], [0.5, 0.25], [0.95, 0.222], [1.24, 0.18], [1.33, 0.13], [1.36, 0.06]]);
  const halfWidth = keyed([[-1.36, 0.4], [-1.3, 0.445], [-1.1, 0.48], [-0.6, 0.5], [0.3, 0.5], [0.9, 0.485], [1.15, 0.465], [1.3, 0.43], [1.36, 0.385]]);
  function carModel(levels) {
    const car = new T.Group(), b = new Batch(), WZ = HaulCar.WZ, A = 0.305, ay = -0.115, sill = -0.215;
    const bottom = z => { const d = Math.min(Math.abs(z - WZ), Math.abs(z + WZ)); return d < A ? Math.max(sill, ay + Math.sqrt(A * A - d * d)) : sill + Math.max(0, Math.abs(z) - 1.12) * 0.25; };
    const width = z => halfWidth(z) + 0.012 * (Math.exp(-(((z - WZ) / 0.3) ** 2)) + Math.exp(-(((z + WZ) / 0.3) ** 2)));
    // stations along the car, packed tightly round the arches so they cut cleanly
    const zs = []; for (let i = 0; i <= 60; i++) zs.push(-1.36 + (i / 60) * 2.72);
    for (const c of [-WZ, WZ]) for (let i = 0; i <= 26; i++) zs.push(c - A * Math.cos((i / 26) * PI));
    zs.sort((a, c) => a - c);
    // one flank from its lower edge, out to the waist, over the shoulder and in to the centre line
    const skin = (z, v, out = 0) => {
      const w = width(z) + out, top = deckLine(z), lo = bottom(z), waist = Math.max(0.055, lo + 0.004);
      if (v < 0.4) { const y = lo + (waist - lo) * (v / 0.4); return [w * (1 - 0.055 * Math.max(0, (0.055 - y) / 0.27) ** 2), y, z]; }
      const a = ((v - 0.4) / 0.6) * PI / 2, n = 2 / 5.5;
      return [w * Math.pow(Math.max(0, Math.cos(a)), n), waist + (top + 0.018 - waist) * Math.pow(Math.sin(a), n) - 0.018 * Math.pow(Math.cos(a), n * 2) * Math.sin(a), z];
    };
    for (const m of [1, -1]) {
      b.add(surface((u, v) => { const p = skin(zs[Math.round(u * (zs.length - 1))], v); return [p[0] * m, p[1], p[2]]; }, zs.length - 1, 26, m > 0), PAINT, 'paint');
      // nose and tail panels close the ends
      for (const e of [1.36, -1.36]) b.add(surface((u, v) => { const p = skin(e, v); return [p[0] * m * u, p[1], e + Math.sign(e) * 0.02 * (1 - u * u)]; }, 6, 26, m * e < 0), PAINT, 'paint');
    }
    b.add(box(0.8, 0.12, 0.98, 0.02), TRIM, 'matte', [0, -0.15, 0]); b.add(box(0.5, 0.18, 2.5, 0.02), TRIM, 'matte', [0, -0.11, 0]);
    for (const e of [-1.24, 1.24]) b.add(box(0.8, 0.12, 0.16, 0.03), TRIM, 'matte', [0, -0.13, e]);

    // --- glasshouse: a tapered box of glass strips and painted pillars ---
    const floor = 0.235, roofY = 0.565, zRear = [-1.0, -0.66], zFront = [0.56, 0.1], wide = [0.452, 0.355];
    const house = (x, zn, h, out = 0) => {
      const e = h + 0.09 * Math.sin(h * PI), a = zRear[0] + (zRear[1] - zRear[0]) * e, c = zFront[0] + (zFront[1] - zFront[0]) * e, w = wide[0] + (wide[1] - wide[0]) * (h - 0.13 * Math.sin(h * PI)) + out;
      const bow = 0.05 * (1 - x * x) * Math.sign(zn) * Math.max(0, Math.abs(zn) * 4 - 3); // screens curve in plan
      return [x * w, floor + (roofY - floor) * h, (a + c) / 2 + ((c - a) / 2 + out) * zn + bow];
    };
    const round = (z0, k) => Array.from({ length: 7 }, (_, i) => { const a = (i / 6) * PI / 2; return [1 - k + k * Math.sin(a), Math.sign(z0) * (1 - k * 0.8 + k * 0.8 * Math.cos(a))]; });
    const line = (a, c) => Array.from({ length: 7 }, (_, i) => [a[0] + ((c[0] - a[0]) * i) / 6, a[1] + ((c[1] - a[1]) * i) / 6]);
    const strips = [ // path round the +x half, front to back
      ['glass', line([0, 1], [0.88, 1]), 0.09, 0.94], ['paint', round(1, 0.12)], ['paint', line([1, 0.904], [1, 0.85])],
      ['glass', line([1, 0.85], [1, 0.1]), 0.1, 0.9], ['trim', line([1, 0.1], [1, 0.03])], ['glass', line([1, 0.03], [1, -0.6]), 0.1, 0.9],
      ['paint', line([1, -0.6], [1, -0.904])], ['paint', round(-1, 0.12).reverse()], ['glass', line([0.88, -1], [0, -1]), 0.12, 0.92],
    ];
    for (const m of [1, -1]) for (const [what, path, lo = 0, hi = 1] of strips) {
      const strip = (h0, h1, out, color, fin) => b.add(surface((u, v) => { const p = path[Math.round(u * (path.length - 1))], q = house(p[0], p[1], h0 + (h1 - h0) * v, out); return [q[0] * m, q[1], q[2]]; }, path.length - 1, 8, m < 0), color, fin);
      if (what === 'glass') { strip(lo, hi, -0.008, 0x31444c, 'clear'); strip(0, lo, 0, PAINT, 'paint'); strip(hi, 1, 0, PAINT, 'paint'); strip(lo - 0.02, lo + 0.015, 0.003, CHROME, 'metal'); strip(hi - 0.012, hi + 0.018, 0.003, CHROME, 'metal'); }
      else strip(0, 1, what === 'trim' ? -0.002 : 0, what === 'trim' ? TRIM : PAINT, what === 'trim' ? 'matte' : 'paint');
    }
    const rim = strips.flatMap(q => q[1]);
    for (const m of [1, -1]) b.add(surface((u, v) => { const p = rim[Math.round(u * (rim.length - 1))], q = house(p[0], p[1], 1), s = Math.cos(v * PI / 2), zc = (zRear[1] + zFront[1]) / 2; return [q[0] * m * s, roofY + 0.05 * Math.pow(Math.sin(v * PI / 2), 0.8), zc + (q[2] - zc) * s]; }, rim.length - 1, 10, m < 0), PAINT, 'paint');

    // --- inside ---
    const hide = 0xb39a78;
    b.add(box(0.82, 0.04, 1.4, 0.01), 0x25211f, 'matte', [0, 0.272, -0.22]); b.add(box(0.8, 0.07, 0.16, 0.03), 0x25211f, 'matte', [0, 0.29, 0.32]);
    for (const x of [-0.19, 0.19]) { b.add(box(0.27, 0.22, 0.07, 0.03), hide, 'matte', [x, 0.35, -0.22], [-0.2, 0, 0]); b.add(box(0.13, 0.06, 0.04, 0.018), hide, 'matte', [x, 0.485, -0.255], [-0.2, 0, 0]); }
    b.add(box(0.7, 0.18, 0.08, 0.03), hide, 'matte', [0, 0.33, -0.66], [-0.25, 0, 0]); b.add(ring(0.072, 0.009, 22), TRIM, 'matte', [0.19, 0.345, 0.14], [-0.5, 0, 0]);

    // --- shut lines, handles, brightwork: laid a hair above the skin ---
    const onSkin = (pts, r, color, fin, out = 0.002) => { for (const m of [1, -1]) b.add(tube(pts.map(([z, v]) => { const p = skin(z, v, out); return [p[0] * m, p[1], p[2]]; }), r, pts.length * 2), color, fin); };
    const span = (z0, z1, v, n = 14) => Array.from({ length: n + 1 }, (_, i) => [z0 + ((z1 - z0) * i) / n, v]), rise = (z, v0, v1) => Array.from({ length: 9 }, (_, i) => [z, v0 + ((v1 - v0) * i) / 8]);
    for (const z of [0.42, -0.2]) onSkin(rise(z, 0.05, 0.71), 0.0035, 0x3b0a0a, 'matte', 0); onSkin([[-0.5, 0.36], [-0.52, 0.45], [-0.6, 0.55], [-0.66, 0.63], [-0.66, 0.71]], 0.0035, 0x3b0a0a, 'matte', 0); onSkin(span(-0.48, 0.42, 0.05), 0.0035, 0x3b0a0a, 'matte', 0);
    onSkin(span(-0.46, 0.46, 0.2), 0.009, CHROME, 'metal'); onSkin(span(-1.3, -1.1, 0.42, 6), 0.007, CHROME, 'metal'); onSkin(span(1.1, 1.3, 0.42, 6), 0.007, CHROME, 'metal');
    onSkin(span(0.46, 1.3, 0.79), 0.0035, 0x3b0a0a, 'matte', 0); onSkin(span(-1.3, -1.0, 0.79), 0.0035, 0x3b0a0a, 'matte', 0);
    for (const c of [-WZ, WZ]) for (const m of [1, -1]) {
      const lip = []; for (let i = 0; i <= 20; i++) { const a = 0.32 + (i / 20) * (PI - 0.64), z = c + Math.cos(a) * A; lip.push([(width(z) - 0.002) * m, ay + Math.sin(a) * A, z]); }
      b.add(tube(lip, 0.009, 30), CHROME, 'metal'); const well = new T.Shape(); well.moveTo(-A, -0.08); well.lineTo(A, -0.08); well.lineTo(A, 0); well.absarc(0, 0, A, 0, PI); well.closePath();
      b.add(side(well, 0.02, 0.003), 0x111214, 'matte', [m * 0.2, ay, c]);
      b.add(surface((u, v) => { const a = -0.25 + v * (PI + 0.5); return [m * (0.2 + u * (width(c) - 0.215)), ay + Math.sin(a) * A, c + Math.cos(a) * A]; }, 1, 24, m < 0), 0x111214, 'matte');
    }
    for (const x of [1, -1]) {
      for (const z of [-0.09, -0.56]) { b.add(box(0.016, 0.018, 0.12, 0.007), CHROME, 'metal', [x * 0.502, 0.165, z]); b.add(box(0.012, 0.03, 0.09, 0.004), 0x4a0d0c, 'matte', [x * 0.494, 0.163, z]); }
      b.add(tube([[x * 0.44, 0.27, 0.4], [x * 0.5, 0.3, 0.42], [x * 0.53, 0.31, 0.42]], 0.009, 8), CHROME, 'metal'); b.add(ball(0.045, 14), PAINT, 'paint', [x * 0.555, 0.32, 0.42], [0, 0, 0], [1, 0.75, 0.6]); b.add(cyl(0.036, 0.036, 0.004, 16), 0xb9cbd3, 'metal', [x * 0.555, 0.32, 0.394], [PI / 2, 0, 0], [1, 1, 0.75]);
      // twin lamps, indicators
      for (const [q, R] of [[0.315, 0.062], [0.19, 0.052]]) { b.add(turned([[0, 0], [R * 0.7, 0.006], [R, 0.03], [R * 1.12, 0.03], [R * 1.12, -0.02]], 24), CHROME, 'metal', [x * q, 0.045, 1.352], [PI / 2, 0, 0]); b.add(ball(R * 0.36, 10), 0xfff2c8, 'glow', [x * q, 0.045, 1.362]); b.add(dome(R, 18), 0xeef6f8, 'clear', [x * q, 0.045, 1.374], [PI / 2, 0, 0], [1, 0.32, 1]); }
      b.add(box(0.1, 0.028, 0.02, 0.008), 0xff9a2a, 'paint', [x * 0.3, -0.045, 1.37]);
      b.add(tube([[x * 0.3, 0.262, 0.52], [x * 0.12, 0.268, 0.535]], 0.005, 6), TRIM); b.add(tube([[x * 0.3 - 0.06, 0.262, 0.545], [x * 0.3 - 0.19, 0.335, 0.47]], 0.0055, 6), TRIM); // wipers
    }
    // grille
    b.add(box(0.27, 0.115, 0.03, 0.012), CHROME, 'metal', [0, 0.05, 1.376]); b.add(box(0.245, 0.092, 0.034, 0.006), 0x0e0f11, 'matte', [0, 0.05, 1.377]);
    for (let i = -7; i <= 7; i++) b.add(box(0.005, 0.09, 0.01, 0.002), CHROME, 'metal', [i * 0.0155, 0.05, 1.393]); b.add(cyl(0.02, 0.02, 0.008, 16), CHROME, 'metal', [0, 0.05, 1.4], [PI / 2, 0, 0]);
    b.add(tube([[0, 0.232, 0.6], [0, 0.21, 0.95], [0, 0.155, 1.3]].map(p => [p[0], p[1] + 0.03, p[2]]), 0.012, 14), PAINT, 'paint'); // bonnet crease
    // wrap-round bumpers with rubber strips, and plates
    for (const e of [1, -1]) {
      const bar = off => Array.from({ length: 17 }, (_, i) => { const a = (i / 16) * 2 - 1, k = Math.pow(Math.abs(a), 5); return [a * (0.475 + off), -0.105, e * (1.43 + off - k * 0.3)]; });
      b.add(tube(bar(0), 0.034, 40), CHROME, 'metal'); b.add(tube(bar(0.028), 0.013, 40), TRIM);
      for (const x of [-0.24, 0.24]) b.add(box(0.04, 0.085, 0.05, 0.014), TRIM, 'matte', [x, -0.1, e * 1.455]);
      b.add(box(0.25, 0.062, 0.01, 0.004), e > 0 ? 0xfbfaf4 : 0xf3cf45, 'paint', [0, e > 0 ? -0.1 : 0.015, e * (e > 0 ? 1.478 : 1.392)]); for (const [i, h] of [[-3, 1], [-2, 1], [-1, 0.7], [1, 1], [2, 0.7], [3, 1]]) b.add(box(0.017, 0.036 * h, 0.004, 0.001), 0x1c1e22, 'matte', [i * 0.031, e > 0 ? -0.1 : 0.015, e * (e > 0 ? 1.484 : 1.398)]);
    }
    b.add(tube([[-0.33, 0.13, -1.378], [0, 0.135, -1.398], [0.33, 0.13, -1.378]], 0.007, 14), CHROME, 'metal'); b.add(box(0.07, 0.02, 0.02, 0.007), CHROME, 'metal', [0, 0.165, -1.375]);
    b.add(tube([[0.42, 0.25, 0.62], [0.44, 0.55, 0.5], [0.45, 0.78, 0.42]], 0.0035, 8), CHROME, 'metal'); // aerial

    // --- upgrades you can see ---
    const eng = levels.engine, breath = levels.intake || 0, ex = levels.exhaust || 0, exits = [];
    // exhausts: tailpipes, or for the diesel, chrome stacks up the back of the cabin
    const pipes = [[-0.25], [-0.27, -0.2], [-0.27, -0.19, 0.19, 0.27], [-0.24, 0.24]][ex], bore = [0.022, 0.024, 0.026, 0.042][ex];
    if (!levels.diesel) for (const x of pipes) { b.add(cyl(bore, bore, 0.17, 14), CHROME, 'metal', [x, -0.185, -1.4], [PI / 2, 0, 0]); b.add(ring(bore, 0.005, 16), CHROME, 'metal', [x, -0.185, -1.485]); b.add(cyl(bore * 0.8, bore * 0.8, 0.01, 12), 0x0d0e10, 'matte', [x, -0.185, -1.482], [PI / 2, 0, 0]); exits.push([x, -0.17, -1.52]); }
    else for (const x of ex ? [-1, 1] : [-1]) {
      const X = x * 0.43, r = [0.026, 0.028, 0.034, 0.042][ex], tall = [0.74, 0.8, 0.9, 1.02][ex];
      b.add(tube([[X * 0.9, 0.17, -0.98], [X, 0.25, -0.99], [X, 0.36, -0.99], [X, tall, -0.99], [X, tall + 0.05, -1.03]], r, 26), CHROME, 'metal'); b.add(cyl(r * 1.45, r * 1.45, 0.24, 18), 0x9aa1a6, 'metal', [X, 0.47, -0.99]);
      for (let i = 0; i < 5; i++) b.add(cyl(r * 1.5, r * 1.5, 0.012, 18), 0x2a2c2e, 'matte', [X, 0.39 + i * 0.04, -0.99]); // slotted heat shield
      b.add(cyl(r * 0.75, r * 0.75, 0.01, 12), 0x0b0b0c, 'matte', [X, tall + 0.055, -1.034], [-0.65, 0, 0]); b.add(box(X * 2 * x * 0.12, 0.02, 0.03, 0.005), TRIM, 'matte', [X * 0.95, 0.27, -0.99]);
      exits.push([X, tall + 0.09, -1.06]);
    }
    if (levels.diesel) for (let i = 0; i < 4; i++) for (const x of [-1, 1]) b.add(box(0.012, 0.012, 0.1, 0.004), TRIM, 'matte', [x * 0.462, 0.1 + i * 0.022, 0.62]); // louvres in the wings
    // intakes on the bonnet
    if (breath === 1 || breath === 2) { const w = breath === 1 ? 0.2 : 0.32, h = breath === 1 ? 0.268 : 0.3; b.add(side(poly([[0.66, 0.235], [1.04, 0.215], [1.02, h], [0.84, h - 0.006]]), w, 0.012), PAINT, 'paint'); b.add(box(w - 0.03, h - 0.24, 0.012, 0.004), 0x0d0e10, 'matte', [0, (h + 0.225) / 2, 1.032]); b.add(box(w, 0.008, 0.012, 0.003), CHROME, 'metal', [0, h - 0.002, 1.03]); }
    if (breath > 2) {
      b.add(box(0.27, 0.05, 0.4, 0.012), 0x1a1c1f, 'matte', [0, 0.248, 0.88]); b.add(box(0.2, 0.05, 0.34, 0.012), 0x9aa1a6, 'metal', [0, 0.285, 0.88]);
      for (const x of [-0.06, 0.06]) for (let i = 0; i < 4; i++) { b.add(lathe([[0.022, 0], [0.022, 0.05], [0.026, 0.075], [0.04, 0.092]], 18), CHROME, 'metal', [x, 0.305, 0.755 + i * 0.083], [0, 0, -x * 2]); b.add(cyl(0.02, 0.02, 0.004, 12), 0x0b0b0c, 'matte', [x * 1.12, 0.37, 0.755 + i * 0.083]); }
    }
    if (eng > 2) { for (const x of [-0.27, 0.27]) b.add(surface((u, v) => { const z = 0.58 + u * 0.74; return [x + (v - 0.5) * 0.06, deckLine(z) + 0.0215 - x * x * 0.1, z]; }, 16, 1), CREAM, 'paint'); b.add(side(poly([[-1.36, 0.235], [-1.14, 0.25], [-1.2, 0.29], [-1.4, 0.315]]), 0.82, 0.01), PAINT, 'paint'); }
    else if (eng > 0) b.add(box(0.1, 0.03, 0.006, 0.003), eng > 1 ? 0xd6a53a : CHROME, 'metal', [0.3, 0.12, -1.375]); // badge
    if (levels.tyres > 1) for (const x of [-1, 1]) for (const z of [-WZ, WZ]) b.add(box(0.18, 0.13, 0.01, 0.003), 0xc33a22, 'matte', [x * 0.4, -0.235, z - A - 0.015], [0.1, 0, 0]);
    if (levels.suspension > 1) b.add(box(0.5, 0.012, 0.42, 0.004), CHROME, 'metal', [0, -0.215, 1.18], [-0.28, 0, 0]);
    if (levels.snorkel) { b.add(tube([[-0.49, 0.13, 0.62], [-0.525, 0.2, 0.55], [-0.48, 0.34, 0.41], [-0.42, 0.56, 0.17], [-0.42, 0.66, 0.13]], 0.022, 26), TRIM); b.add(box(0.065, 0.07, 0.07, 0.015), TRIM, 'matte', [-0.42, 0.69, 0.14]); }
    // roof rack
    const rk = levels.rack, zf = 0.1, zb = -0.68, y = 0.665, hx = 0.33;
    for (const x of [-hx, hx]) { b.add(cyl(0.012, 0.012, zf - zb, 8), CHROME, 'metal', [x, y, (zf + zb) / 2], [PI / 2, 0, 0]); for (const z of [zf - 0.04, zb + 0.04]) b.add(cyl(0.011, 0.014, 0.09, 8), CHROME, 'metal', [x, y - 0.045, z]); }
    for (let i = 0; i <= 5; i++) b.add(box(hx * 2, 0.012, 0.03, 0.005), 0xa87848, 'matte', [0, y, zb + 0.03 + ((zf - zb - 0.06) * i) / 5]);
    if (rk > 1) { for (const x of [-hx, hx]) { b.add(cyl(0.01, 0.01, zf - zb, 8), CHROME, 'metal', [x, y + 0.08, (zf + zb) / 2], [PI / 2, 0, 0]); for (const z of [zf, (zf + zb) / 2, zb]) b.add(cyl(0.008, 0.008, 0.08, 6), CHROME, 'metal', [x, y + 0.04, z]); } for (const z of [zf, zb]) b.add(cyl(0.01, 0.01, hx * 2, 8), CHROME, 'metal', [0, y + 0.08, z], [0, 0, PI / 2]); }
    if (rk > 2) for (const x of [-0.2, -0.07, 0.07, 0.2]) { b.add(cyl(0.044, 0.036, 0.035, 16), TRIM, 'matte', [x, y + 0.085, zf + 0.025], [PI / 2, 0, 0]); b.add(dome(0.038, 14), 0xffe9a8, 'glow', [x, y + 0.085, zf + 0.04], [PI / 2, 0, 0], [1, 0.4, 1]); }
    car.add(b.build());

    // brake lamps get their own material so they can light up
    const lamp = new T.MeshStandardMaterial({ color: 0xa8120c, emissive: 0xff2010, emissiveIntensity: 0.1, roughness: 0.25 });
    for (const x of [-0.29, 0.29]) { const m = new T.Mesh(box(0.17, 0.065, 0.03, 0.012), lamp); m.position.set(x, 0.045, -1.375); car.add(m); }
    { const t = new Batch(); for (const x of [-1, 1]) { t.add(box(0.19, 0.085, 0.02, 0.014), CHROME, 'metal', [x * 0.29, 0.045, -1.37]); t.add(box(0.05, 0.06, 0.03, 0.01), 0xf39a2c, 'paint', [x * 0.365, 0.045, -1.379]); } car.add(t.build()); }

    // wheels, half-shafts and coil springs
    const W = HaulCar.UPGRADES.wheels, r = W.radius[levels.wheels], w = W.width[levels.wheels];
    const coil = [], turns = 5; for (let i = 0; i <= 60; i++) coil.push([Math.cos((i / 60) * turns * PI * 2) * 0.05, i / 60, Math.sin((i / 60) * turns * PI * 2) * 0.05]);
    const coilGeo = tube(coil, 0.012 + levels.suspension * 0.002, 70), coilMat = new T.MeshStandardMaterial({ color: [0x777b7e, 0x2f7fd0, 0xf2b21c, 0x35b36b][levels.suspension], roughness: 0.4 });
    const wheels = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([x, z]) => {
      const hub = new T.Group(), spin = wheelModel(levels.tyres, levels.wheels, r, w), spring = new T.Mesh(coilGeo, coilMat), axle = new Batch().add(cyl(0.022, 0.022, 0.4, 8), 0x4a4f53, 'metal', [-x * 0.2, 0, 0], [0, 0, PI / 2]).build();
      hub.add(spin); car.add(hub, spring, axle);
      return { hub, spin, spring, axle, x: x * (0.492 - w / 2), z: z * WZ, sx: x * 0.27 };
    });
    const cargo = new T.Group(); cargo.position.y = y + 0.01; car.add(cargo);
    return { exits, stacks: !!levels.diesel, group: car, wheels, lamp, cargo };
  }
  const SLOTS = [[0.17, -0.06], [-0.17, -0.06], [0.17, -0.3], [-0.17, -0.3], [0.17, -0.54], [-0.17, -0.54]];

  // ------------------------------------------------------------------ things to find
  // Each stands on y = 0 and is about 0.8 across: household things, next to a matchbox-sized car.
  const scallop = () => {
    const g = new T.BufferGeometry(), p = [], idx = [], R = 16, S = 48;
    for (let i = 0; i <= R; i++) for (let j = 0; j <= S; j++) {
      const t = i / R, a = (j / S - 0.5) * 2.5, rr = t * 0.52 * (1 + 0.03 * Math.cos(j * PI / 3));
      p.push(Math.sin(a) * rr, Math.sin(t * PI * 0.62) * 0.2 * Math.cos(a * 0.75) + Math.cos((j * PI) / 3) * 0.018 * t, Math.cos(a) * rr - 0.25);
    }
    for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, b, a + 1, b, b + 1, a + 1, a + 1, b, a, a + 1, b + 1, b); }
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setIndex(idx);
    const flat = g.toNonIndexed(); flat.computeVertexNormals();
    return flat;
  };
  const pip = (b, x, y, z) => b.add(ball(0.055, 10), 0x24262b, 'paint', [x, y, z]);
  const THINGS = {
    button: { name: 'Coat button', value: 40, make(b) {
      const s = new T.Shape(); s.absarc(0, 0, 0.36, 0, PI * 2);
      for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const h = new T.Path(); h.absarc(x * 0.09, y * 0.09, 0.05, 0, PI * 2, true); s.holes.push(h); }
      b.add(new T.ExtrudeGeometry(s, bev(0.12, 0.03)), 0x2f8fc4, 'paint', [0, 0.42, 0], [-0.25, 0, 0]);
      b.add(ring(0.33, 0.045), 0x46a9dd, 'paint', [0, 0.44, 0.08], [-0.25, 0, 0]);
    } },
    marble: { name: 'Glass marble', value: 45, make(b) {
      b.add(ball(0.36, 28), 0xa8dcd6, 'clear', [0, 0.36, 0]);
      [0xf0562f, 0xf6c02e, 0x2c68c9].forEach((c, i) => b.add(new T.SphereGeometry(0.27, 14, 12, (i * PI * 2) / 3, 0.8), c, 'paint', [0, 0.36, 0], [0.5, 0.3, 0.6], [0.6, 1, 0.6]));
    } },
    key: { name: 'Brass key', value: 60, make(b) {
      const c = 0xd6a53a, t = [0, 0, 0.12];
      b.add(ring(0.17, 0.05), c, 'metal', [-0.32, 0.3, 0], t); b.add(cyl(0.045, 0.045, 0.66, 12), c, 'metal', [0.16, 0.36, 0], [0, 0, PI / 2 + 0.12]);
      b.add(box(0.07, 0.2, 0.06, 0.01), c, 'metal', [0.43, 0.29, 0], t); b.add(box(0.07, 0.15, 0.06, 0.01), c, 'metal', [0.3, 0.28, 0], t);
      b.add(ring(0.055, 0.02), c, 'metal', [-0.12, 0.33, 0], [0, PI / 2, 0]);
    } },
    thimble: { name: 'Silver thimble', value: 50, make(b) {
      b.add(lathe([[0.31, 0], [0.33, 0.03], [0.29, 0.07], [0.27, 0.3], [0.23, 0.52], [0.13, 0.62], [0, 0.64]]), CHROME, 'metal');
      for (let r = 0; r < 5; r++) for (let i = 0; i < 16; i++) { const a = ((i + (r % 2) / 2) / 16) * PI * 2, R = 0.272 - r * 0.009; b.add(ball(0.016, 5), 0x7f878c, 'metal', [Math.cos(a) * R, 0.24 + r * 0.06, Math.sin(a) * R]); }
    } },
    cap: { name: 'Bottle cap', value: 30, make(b) {
      const s = new T.Shape();
      for (let i = 0; i <= 84; i++) { const a = (i / 84) * PI * 2, r = 0.36 + 0.022 * Math.cos(a * 21); i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(r, 0); }
      b.add(new T.ExtrudeGeometry(s, { depth: 0.13, bevelEnabled: true, bevelSize: -0.04, bevelThickness: 0.05, bevelOffset: 0, bevelSegments: 3 }), 0x1f9a62, 'paint', [0, 0.38, 0], [-0.35, 0, 0]);
      const st = new T.Shape(); for (let i = 0; i < 10; i++) { const a = (i / 10) * PI * 2 + PI / 2, r = i % 2 ? 0.09 : 0.2; i ? st.lineTo(Math.cos(a) * r, Math.sin(a) * r) : st.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      b.add(new T.ExtrudeGeometry(st, { depth: 0.02, bevelEnabled: false }), CREAM, 'paint', [0, 0.445, 0.173], [-0.35, 0, 0]);
    } },
    penny: { name: 'Lost penny', value: 55, make(b) {
      const t = [PI / 2 - 0.25, 0, 0];
      b.add(cyl(0.35, 0.35, 0.05, 40), 0xc4703a, 'metal', [0, 0.36, 0], t); b.add(ring(0.33, 0.025, 40), 0xd98a50, 'metal', [0, 0.367, 0.026], [-0.25, 0, 0]);
      b.add(ball(0.11, 14), 0xd98a50, 'metal', [0.01, 0.42, 0.02], [-0.25, 0, 0], [0.9, 1.1, 0.3]); b.add(dome(0.18, 16), 0xd98a50, 'metal', [0, 0.19, 0.075], [-0.25, 0, 0], [1, 0.75, 0.2]);
    } },
    shell: { name: 'Scallop shell', value: 45, make(b) {
      b.add(scallop(), (c, x, y, z) => c.set(0xf9e3d0).lerp(new T.Color(0xe6795c), 0.5 + 0.5 * Math.sin(Math.hypot(x, z + 0.25) * 26)), 'paint', [0, 0.12, 0], [0.55, 0, 0]);
      b.add(box(0.3, 0.05, 0.12, 0.02), 0xf0c4ac, 'paint', [0, 0.26, -0.22], [0.55, 0, 0]);
    } },
    matchbox: { name: 'Matchbox', value: 40, make(b) {
      b.add(box(0.78, 0.24, 0.5, 0.01), 0xf0b429, 'matte', [0, 0.14, 0]); b.add(box(0.8, 0.17, 0.44, 0.01), 0xe8dcc4, 'matte', [0.12, 0.14, 0]);
      b.add(box(0.74, 0.16, 0.51, 0.004), 0x6b3a2a, 'matte', [0, 0.14, 0]); b.add(box(0.42, 0.012, 0.32, 0.004), 0xd8331f, 'matte', [-0.05, 0.262, 0]);
      b.add(cyl(0.1, 0.1, 0.012, 20), CREAM, 'matte', [-0.05, 0.27, 0]);
      for (const z of [-0.12, 0, 0.13]) { b.add(box(0.4, 0.035, 0.035, 0.004), 0xe6c793, 'matte', [0.36, 0.24, z], [0, z, 0.08]); b.add(ball(0.04, 8), 0xc2251b, 'matte', [0.56, 0.255, z * 0.8]); }
    } },
    die: { name: 'Lucky die', value: 45, make(b) {
      b.add(box(0.56, 0.56, 0.56, 0.07), 0xfbf8f0, 'paint', [0, 0.28, 0]); const f = 0.272;
      pip(b, 0, 0.545, 0); for (const s of [-1, 1]) { pip(b, s * 0.14, 0.28 + s * 0.14, f - 0.01); for (const y of [-1, 1]) { pip(b, f - 0.01, 0.28 + y * 0.14, s * 0.14); pip(b, -f + 0.01, 0.28 + y * 0.14, s * 0.14); } } pip(b, 0, 0.28, f - 0.01);
    } },
    cup: { name: 'Dolls’ teacup', value: 65, make(b) {
      b.add(lathe([[0, 0.03], [0.22, 0.03], [0.4, 0.09], [0.42, 0.11], [0.22, 0.06], [0, 0.055]]), 0xf7f4ee, 'paint');
      const p = [[0, 0.09], [0.14, 0.08], [0.14, 0.13], [0.25, 0.22], [0.3, 0.45], [0.31, 0.5], [0.28, 0.49], [0.23, 0.25], [0.1, 0.17], [0, 0.16]];
      b.add(turned(p, 32), 0xf7f4ee, 'paint'); b.add(ring(0.304, 0.014), 0x3560b8, 'paint', [0, 0.47, 0], [PI / 2, 0, 0]); b.add(ring(0.39, 0.012), 0x3560b8, 'paint', [0, 0.1, 0], [PI / 2, 0, 0]);
      b.add(cyl(0.26, 0.25, 0.01, 24), 0x8a4b20, 'glass', [0, 0.4, 0]); b.add(ring(0.11, 0.025, 18, PI * 1.25), 0xf7f4ee, 'paint', [0.31, 0.33, 0], [0, 0, -1.95]);
      for (let i = 0; i < 7; i++) { const a = (i / 7) * PI * 2; b.add(ball(0.035, 8), 0x3560b8, 'paint', [Math.cos(a) * 0.268, 0.33, Math.sin(a) * 0.268], [0, -a, 0], [0.3, 1, 1]); }
    } },
    pawn: { name: 'Chess pawn', value: 50, make(b) {
      b.add(lathe([[0.27, 0], [0.28, 0.08], [0.2, 0.14], [0.13, 0.22], [0.09, 0.42], [0.1, 0.5]]), 0x7a4424, 'paint'); b.add(cyl(0.17, 0.15, 0.05, 24), 0x7a4424, 'paint', [0, 0.51, 0]); b.add(ball(0.15, 20), 0x7a4424, 'paint', [0, 0.65, 0]);
    } },
    ring: { name: 'Garnet ring', value: 110, make(b) {
      b.add(ring(0.27, 0.042, 36), 0xe3b341, 'metal', [0, 0.31, 0]); b.add(new T.OctahedronGeometry(0.15, 1), 0xc0123c, 'glass', [0, 0.69, 0], [0, 0.4, 0], [1, 0.85, 1]);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; b.add(cyl(0.012, 0.012, 0.14, 6), 0xe3b341, 'metal', [Math.cos(a) * 0.12, 0.65, Math.sin(a) * 0.12], [Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35]); }
    } },
    battery: { name: 'Flat battery', value: 35, make(b) {
      const t = [0, 0, PI / 2]; b.add(cyl(0.19, 0.19, 0.6, 26), 0x2b2d33, 'paint', [-0.08, 0.2, 0], t); b.add(cyl(0.192, 0.192, 0.2, 26), 0xd98436, 'metal', [0.24, 0.2, 0], t); b.add(cyl(0.07, 0.07, 0.06, 14), CHROME, 'metal', [0.37, 0.2, 0], t);
      b.add(box(0.12, 0.03, 0.01, 0.002), CREAM, 'paint', [0.24, 0.2, 0.193]); b.add(box(0.03, 0.12, 0.01, 0.002), CREAM, 'paint', [0.24, 0.2, 0.193]);
    } },
    spool: { name: 'Cotton reel', value: 50, make(b) {
      for (const y of [0.05, 0.59]) b.add(cyl(0.28, 0.28, 0.09, 28), 0xdcb27a, 'matte', [0, y, 0]); b.add(cyl(0.07, 0.07, 0.66, 14), 0x5d4024, 'matte', [0, 0.32, 0]);
      for (let i = 0; i < 9; i++) b.add(ring(0.19, 0.032, 24), i % 2 ? 0xe04f86 : 0xcf3f76, 'matte', [0, 0.12 + i * 0.05, 0], [PI / 2, 0, 0.0]); b.add(cyl(0.2, 0.2, 0.44, 20), 0xcf3f76, 'matte', [0, 0.32, 0]);
    } },
    pencil: { name: 'Pencil stub', value: 35, make(b) {
      const t = [0, 0, PI / 2]; b.add(cyl(0.12, 0.12, 0.46, 6), 0xf1b51c, 'paint', [0, 0.13, 0], t); b.add(cyl(0.12, 0.035, 0.2, 12), 0xe8c79a, 'matte', [0.33, 0.13, 0], t); b.add(cyl(0.036, 0.005, 0.07, 8), 0x2c2d31, 'matte', [0.46, 0.13, 0], t);
      b.add(cyl(0.125, 0.125, 0.1, 16), CHROME, 'metal', [-0.27, 0.13, 0], t); b.add(cyl(0.115, 0.1, 0.12, 16), 0xe8788a, 'matte', [-0.37, 0.13, 0], [0, 0, -PI / 2]);
    } },
    brick: { name: 'Toy brick', value: 40, make(b) {
      b.add(box(0.8, 0.3, 0.42, 0.015), 0x2660c8, 'paint', [0, 0.15, 0]); for (let i = 0; i < 4; i++) for (const z of [-0.1, 0.1]) b.add(cyl(0.065, 0.065, 0.08, 16), 0x2660c8, 'paint', [-0.3 + i * 0.2, 0.34, z]);
    } },
    // --- everyday finds that keep turning up ---
    fuel: { name: 'Fuel can', value: 0, common: true, fuel: true, make(b) {
      b.add(box(0.44, 0.52, 0.2, 0.05), 0xc9301f, 'paint', [0, 0.27, 0]); for (const s of [1, -1]) for (const t of [0.7, -0.7]) b.add(box(0.44, 0.035, 0.02, 0.008), 0xa3230f, 'paint', [0, 0.27, s * 0.103], [0, 0, t]);
      b.add(tube([[-0.13, 0.52, 0], [-0.12, 0.61, 0], [0.06, 0.61, 0], [0.07, 0.52, 0]], 0.022, 14), TRIM); b.add(cyl(0.045, 0.045, 0.09, 14), 0xf2c230, 'paint', [0.15, 0.56, 0], [0, 0, -0.5]);
    } },
    acorn: { name: 'Acorn', value: 8, common: true, make(b) {
      b.add(lathe([[0, 0.02], [0.05, 0.05], [0.19, 0.2], [0.21, 0.36], [0.19, 0.42]], 20), 0xb7772f, 'paint'); b.add(lathe([[0.235, 0.38], [0.25, 0.44], [0.17, 0.55], [0.03, 0.6], [0.03, 0.68], [0, 0.69]], 20), 0x6d4a28);
    } },
    berry: { name: 'Wild strawberry', value: 12, common: true, make(b) {
      b.add(lathe([[0, 0.02], [0.11, 0.1], [0.24, 0.34], [0.2, 0.48], [0, 0.52]], 20), 0xd9202c, 'paint');
      for (let i = 0; i < 26; i++) { const a = i * 2.4, y = 0.12 + (i / 26) * 0.34, r = y < 0.34 ? 0.12 + (y - 0.1) * 0.53 : 0.25 - (y - 0.34) * 0.3; b.add(ball(0.016, 5), 0xf6d36a, 'matte', [Math.cos(a) * r, y, Math.sin(a) * r]); }
      for (let i = 0; i < 6; i++) { const a = (i / 6) * PI * 2; b.add(new T.ConeGeometry(0.05, 0.2, 5), 0x3f8f35, 'matte', [Math.cos(a) * 0.11, 0.53, Math.sin(a) * 0.11], [Math.sin(a) * 1.4, 0, -Math.cos(a) * 1.4]); } b.add(cyl(0.015, 0.02, 0.14, 6), 0x3f8f35, 'matte', [0, 0.6, 0]);
    } },
    glass: { name: 'Sea glass', value: 28, common: true, storm: true, make(b) {
      b.add(new T.DodecahedronGeometry(0.32, 1), 0x4fc7ae, 'clear', [0, 0.16, 0], [0, 0.6, 0], [1.1, 0.5, 0.85]); b.add(new T.DodecahedronGeometry(0.2, 1), 0x7fe0ca, 'glass', [0, 0.16, 0], [0, 0.2, 0], [1.1, 0.4, 0.8]);
    } },
  };
  function thing(id) { const b = new Batch(); THINGS[id].make(b); return b.build(); }

  // ------------------------------------------------------------------ houses
  function windowAt(b, x, y, z, ry, w = 0.7, h = 0.75, frame = CREAM) {
    const at = (dx, dy, dz) => [x + Math.cos(ry) * dx + Math.sin(ry) * dz, y + dy, z - Math.sin(ry) * dx + Math.cos(ry) * dz], t = [0, ry, 0];
    b.add(box(w + 0.14, h + 0.14, 0.1, 0.02), frame, 'matte', at(0, 0, 0), t); b.add(box(w, h, 0.04, 0.005), 0xffdf94, 'glow', at(0, 0, 0.045), t);
    for (const d of [-1, 1]) b.add(box(w * 0.2, h * 0.94, 0.03, 0.01), 0xfff6e0, 'matte', at(d * w * 0.38, 0, 0.05), t); b.add(box(0.05, h, 0.06, 0.005), frame, 'matte', at(0, 0, 0.055), t); b.add(box(w, 0.05, 0.06, 0.005), frame, 'matte', at(0, 0, 0.055), t); b.add(box(w + 0.26, 0.07, 0.2, 0.02), frame, 'matte', at(0, -h / 2 - 0.09, 0.07), t);
  }
  function doorAt(b, x, y, z, ry, color, w = 0.9, h = 1.5) {
    const s = new T.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, 0, PI); s.closePath();
    const f = new T.ExtrudeGeometry(s, bev(0.1, 0.02)), at = (dx, dy, dz) => [x + Math.cos(ry) * dx + Math.sin(ry) * dz, y + dy, z - Math.sin(ry) * dx + Math.cos(ry) * dz], t = [0, ry, 0];
    b.add(f, 0x7a5636, 'matte', at(0, 0, -0.02), t, [1.18, 1.08, 1]); b.add(f, color, 'paint', at(0, 0, 0.05), t);
    for (const dx of [-0.22, 0, 0.22]) b.add(box(0.02, h * 0.78, 0.02, 0.004), 0x33241a, 'matte', at(dx * w, h * 0.42, 0.15), t);
    b.add(ball(0.05, 10), 0xe3b341, 'metal', at(w * 0.33, h * 0.42, 0.17), t); b.add(box(w + 0.4, 0.12, 0.45, 0.04), 0x9a958a, 'matte', at(0, 0.02, 0.28), t);
  }
  function shingles(b, w, len, colorA, colorB, place, tilt, dir) {
    const r = rng(9), rows = 9;
    for (let i = 0; i < rows; i++) for (let x = -w / 2 + (i % 2 ? 0.16 : 0); x < w / 2; x += 0.34) {
      const t = (i + 0.5) / rows, cw = Math.min(0.32, w / 2 - x);
      if (cw < 0.08) continue;
      const c = new T.Color(colorA).lerp(new T.Color(colorB), r());
      b.add(box(cw, 0.06, len / rows + 0.09, 0.015), c.getHex(), 'matte', [place[0] + x + cw / 2, place[1] - Math.sin(tilt) * t * len + 0.05, place[2] + dir * Math.cos(tilt) * t * len], [dir * (tilt - 0.08), 0, 0]);
    }
  }
  const houses = {
    // Home: a cottage with a lean-to garage. Front faces +z.
    home() {
      const b = new Batch(), r = rng(4);
      const W = 4.2, D = 3.2, H = 2.1;
      b.add(box(W, H, D, 0.05), 0xf2ead8, 'matte', [0, 0.25 + H / 2, 0]);
      for (let i = 0; i < 44; i++) { const f = i % 2 ? 1 : -1, u = (i / 44) * W - W / 2 + 0.06; b.add(box(0.24 + r() * 0.1, 0.2 + r() * 0.12, 0.16, 0.06), [0x8f8b82, 0xa39d92, 0x7d7a74][i % 3], 'matte', [u, 0.28 + r() * 0.12, f * D / 2]); }
      for (let i = 0; i < 26; i++) { const f = i % 2 ? 1 : -1; b.add(box(0.16, 0.2 + r() * 0.12, 0.26, 0.06), [0x8f8b82, 0xa39d92, 0x7d7a74][i % 3], 'matte', [f * W / 2, 0.28 + r() * 0.12, (i / 26) * D - D / 2 + 0.06]); }
      for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) b.add(box(0.18, H, 0.18, 0.03), 0x6d4a2d, 'matte', [x, 0.25 + H / 2, z]);
      for (const z of [-D / 2, D / 2]) b.add(box(W + 0.1, 0.16, 0.16, 0.03), 0x6d4a2d, 'matte', [0, 0.2 + H, z]);
      const gable = new T.ExtrudeGeometry(poly([[-D / 2, 0], [D / 2, 0], [0, 1.65]]), { depth: W - 0.05, bevelEnabled: false }); gable.translate(0, 0, -(W - 0.05) / 2); gable.rotateY(-PI / 2);
      b.add(gable, 0xf2ead8, 'matte', [0, 0.25 + H, 0]);
      const tilt = Math.atan2(1.65, D / 2), len = Math.hypot(1.65, D / 2) + 0.42;
      for (const d of [-1, 1]) { b.add(box(W + 0.5, 0.08, len, 0.02), 0x5a3a26, 'matte', [0, 2.4 + 1.65 - Math.sin(tilt) * len / 2, d * Math.cos(tilt) * len / 2], [d * tilt, 0, 0]); shingles(b, W + 0.6, len, 0xb9442c, 0xd9694a, [0, 2.44 + 1.65, 0], tilt, d); }
      b.add(cyl(0.11, 0.11, W + 0.64, 10), 0x9c3522, 'matte', [0, 4.14, 0], [0, 0, PI / 2]);
      b.add(box(0.6, 1.5, 0.6, 0.04), 0xa5573f, 'matte', [-1.15, 3.95, -0.6]); b.add(box(0.76, 0.16, 0.76, 0.04), 0x7f4231, 'matte', [-1.15, 4.7, -0.6]); b.add(cyl(0.16, 0.2, 0.32, 14), 0xc97a54, 'matte', [-1.15, 4.9, -0.6]);
      doorAt(b, -0.1, 0.24, D / 2, 0, 0x2f7f86); windowAt(b, -1.4, 1.35, D / 2 + 0.02, 0); windowAt(b, 1.3, 1.35, D / 2 + 0.02, 0); windowAt(b, -W / 2 - 0.02, 1.35, 0, -PI / 2, 0.9);
      const attic = [ring(0.3, 0.06, 24), cyl(0.28, 0.28, 0.05, 24)]; for (const s of [-1, 1]) { b.add(attic[0], CREAM, 'matte', [s * (W / 2 + 0.01), 2.95, 0], [0, PI / 2, 0]); b.add(attic[1], 0xffdf94, 'glow', [s * W / 2, 2.95, 0], [0, 0, PI / 2]); }
      for (const x of [-1.4, 1.3]) { b.add(box(0.95, 0.2, 0.26, 0.03), 0x8a5a34, 'matte', [x, 0.78, D / 2 + 0.2]); for (let i = 0; i < 9; i++) { const fx = x - 0.4 + i * 0.1, fy = 0.98 + r() * 0.12, fz = D / 2 + 0.16 + r() * 0.12; for (let k = 0; k < 4; k++) b.add(petal(0.16, 0.08), 0x4f9a3d, 'matte', [fx, 0.88, fz], [0, k * 1.6 + i, 0.9]); for (let k = 0; k < 5; k++) b.add(ball(0.036, 7), [0xe8486a, 0xf7c531, 0xffffff][i % 3], 'matte', [fx + Math.cos(k * 1.257) * 0.045, fy + Math.sin(k * 1.257) * 0.045, fz + 0.03]); b.add(ball(0.026, 7), 0xf0a21c, 'matte', [fx, fy, fz + 0.055]); } }
      // garage lean-to on the +x side
      const gx = W / 2 + 1.15;
      b.add(box(0.12, 1.75, 2.9, 0.02), 0xb98955, 'matte', [gx + 1.05, 1.05, -0.05]); b.add(box(2.2, 1.9, 0.12, 0.02), 0xa87a49, 'matte', [gx, 1.1, -1.45]);
      for (let i = 0; i < 8; i++) b.add(box(0.03, 1.7, 0.03, 0.005), 0x7d5630, 'matte', [gx + 1.115, 1.05, -1.4 + i * 0.36]);
      for (const x of [-0.98, 1.02]) b.add(box(0.16, 1.85, 0.16, 0.03), 0x6d4a2d, 'matte', [gx + x, 1.08, 1.4]); b.add(box(2.25, 0.18, 0.18, 0.03), 0x6d4a2d, 'matte', [gx, 2.02, 1.4]);
      b.add(box(2.6, 0.1, 3.4, 0.03), 0x4f7d8a, 'matte', [gx + 0.05, 2.16, 0], [0, 0, -0.1]); for (let i = 0; i < 9; i++) b.add(cyl(0.035, 0.035, 3.4, 6), 0x6698a5, 'matte', [gx - 1.1 + i * 0.29, 2.27 - i * 0.029, 0], [PI / 2, 0, 0]);
      b.add(box(2, 0.05, 2.7, 0.01), 0x8d8a84, 'matte', [gx, 0.16, 0]); b.add(box(1.5, 0.08, 0.5, 0.02), 0x8a5a34, 'matte', [gx, 0.95, -1.15]); for (const x of [-0.65, 0.65]) b.add(box(0.09, 0.8, 0.4, 0.02), 0x6d4a2d, 'matte', [gx + x, 0.55, -1.15]);
      b.add(box(0.4, 0.26, 0.24, 0.03), RED, 'paint', [gx - 0.35, 1.12, -1.15]); b.add(cyl(0.09, 0.09, 0.24, 14), 0x2f7fd0, 'paint', [gx + 0.3, 1.11, -1.1]);
      const old = [cyl(0.36, 0.36, 0.2, 20)]; for (let i = 0; i < 3; i++) b.add(old[0], RUBBER, 'matte', [gx + 0.7, 0.28 + i * 0.21, -0.7]);
      b.add(ball(0.13, 12), 0xffe9a8, 'glow', [gx, 1.88, 1.42]); b.add(cyl(0.05, 0.16, 0.12, 12), DARK, 'matte', [gx, 1.98, 1.42]);
      // shutters, timber framing, ivy, lamp, barrel, mailbox and a wood pile
      for (const x of [-1.4, 1.3]) for (const d of [-1, 1]) { b.add(box(0.26, 0.86, 0.06, 0.02), 0x2f7f86, 'matte', [x + d * 0.6, 1.35, D / 2 + 0.05]); for (let i = 0; i < 6; i++) b.add(box(0.19, 0.03, 0.03, 0.006), 0x24656b, 'matte', [x + d * 0.6, 1.05 + i * 0.12, D / 2 + 0.085], [0.5, 0, 0]); }
      for (const s of [-1, 1]) { b.add(box(0.08, 0.14, 3.2, 0.02), 0x6d4a2d, 'matte', [s * W / 2, 2.38, 0]); for (const d of [-1, 1]) b.add(box(0.08, 0.12, 0.95, 0.02), 0x6d4a2d, 'matte', [s * W / 2, 2.75, d * 0.95], [d * 0.8, 0, 0]); }
      for (let i = 0; i < 46; i++) { const t = i / 46, w = Math.sin(i * 2.4) * (0.42 - t * 0.2); b.add(petal(0.2, 0.17, 0.1, 0.5), [0x3f7d33, 0x4f9440, 0x357030][i % 3], 'matte', [-W / 2 + 0.12 + Math.abs(w) * 0.9, 0.35 + t * 2.0, D / 2 + 0.1 + (i % 3) * 0.03], [0.9, i * 1.7, 0.5]); }
      for (let i = 0; i < 12; i++) b.add(box(0.29, 0.13, 0.03, 0.01), i % 3 ? 0x99503a : 0xb8664b, 'matte', [-1.15 + ((i % 2) - 0.5) * 0.3, 3.75 + Math.floor(i / 2) * 0.15, -0.29]);
      b.add(tube([[0.62, 1.95, D / 2], [0.62, 2.05, D / 2 + 0.2], [0.62, 1.95, D / 2 + 0.3]], 0.018, 8), DARK); b.add(cyl(0.09, 0.07, 0.17, 6), 0xffdf94, 'glow', [0.62, 1.82, D / 2 + 0.3]); b.add(new T.ConeGeometry(0.13, 0.1, 6), DARK, 'matte', [0.62, 1.95, D / 2 + 0.3]);
      b.add(lathe([[0.27, 0.12], [0.35, 0.4], [0.35, 0.65], [0.28, 0.95]], 20), 0x8a5a34, 'matte', [1.95, 0, D / 2 + 0.55]); for (const y of [0.3, 0.76]) b.add(ring(0.335, 0.025, 24), 0x55595c, 'metal', [1.95, y, D / 2 + 0.55], [PI / 2, 0, 0]); b.add(cyl(0.27, 0.27, 0.02, 20), 0x3f7f98, 'glass', [1.95, 0.9, D / 2 + 0.55]);
      b.add(box(0.1, 0.95, 0.1, 0.02), 0x6d4a2d, 'matte', [-2.7, 0.5, D / 2 + 1.2]); b.add(side((() => { const m = new T.Shape(); m.moveTo(-0.27, 0); m.lineTo(0.27, 0); m.lineTo(0.27, 0.2); m.absarc(0, 0.2, 0.27, 0, PI); m.closePath(); return m; })(), 0.36, 0.02), RED, 'paint', [-2.7, 0.95, D / 2 + 1.2]); b.add(box(0.02, 0.26, 0.05, 0.006), 0xffc928, 'paint', [-2.51, 1.32, D / 2 + 1.2]);
      for (let k = 0; k < 9; k++) { const row = k < 4 ? 0 : k < 7 ? 1 : 2, n = k - [0, 4, 7][row]; b.add(cyl(0.14, 0.14, 0.7, 12), 0x7b5533, 'matte', [-W / 2 - 0.5, 0.25 + row * 0.24, -1.0 + n * 0.29 + row * 0.145], [0, 0, PI / 2]); b.add(cyl(0.115, 0.115, 0.71, 12), 0xd9b27c, 'matte', [-W / 2 - 0.5, 0.25 + row * 0.24, -1.0 + n * 0.29 + row * 0.145], [0, 0, PI / 2]); }
      return b.build();
    },
    teapot() {
      const b = new Batch(), c = 0x3f86a8;
      b.add(lathe([[0, 0], [1.0, 0.02], [1.15, 0.15], [1.75, 0.9], [1.7, 1.75], [1.15, 2.4], [0.85, 2.5]], 40), c, 'paint'); b.add(lathe([[0.95, 2.48], [0.9, 2.6], [0.5, 2.85], [0.12, 2.95], [0.1, 3.05]], 32), c, 'paint'); b.add(ball(0.2), CREAM, 'paint', [0, 3.18, 0]);
      b.add(tube([[-1.5, 0.95, 0], [-2.1, 1.15, 0], [-2.35, 1.8, 0], [-2.75, 2.25, 0]], 0.26, 24), c, 'paint'); b.add(ring(0.26, 0.05), CREAM, 'paint', [-2.77, 2.27, 0], [0.8, PI / 2, 0]); b.add(ring(0.62, 0.14, 26, PI * 1.2), c, 'paint', [1.72, 1.4, 0], [0, 0, -1.85]);
      b.add(ring(1.72, 0.05, 40), CREAM, 'paint', [0, 1.72, 0], [PI / 2, 0, 0]); b.add(ring(1.2, 0.05, 40), CREAM, 'paint', [0, 2.36, 0], [PI / 2, 0, 0]);
      for (let i = 0; i < 9; i++) { const a = 0.75 + (i / 8) * (PI * 2 - 1.5); for (let k = 0; k < 6; k++) { const q = (k / 6) * PI * 2; b.add(ball(0.09, 8), CREAM, 'paint', [Math.sin(a) * 1.745 + Math.cos(a) * Math.cos(q) * 0.13, 1.2 + Math.sin(q) * 0.13, Math.cos(a) * 1.745 - Math.sin(a) * Math.cos(q) * 0.13]); } }
      doorAt(b, 0, 0.05, 1.62, 0, 0xd8932a, 0.9, 1.45); windowAt(b, 1.2, 1.35, 1.27, 0.76, 0.5, 0.5); windowAt(b, -1.2, 1.35, 1.27, -0.76, 0.5, 0.5);
      return b.build();
    },
    can() {
      const b = new Batch();
      b.add(turned([[1.5, 0], [1.56, 0.04], [1.56, 0.12], [1.48, 0.16], [1.48, 2.9], [1.56, 2.94], [1.56, 3.02], [1.46, 3.02], [1.46, 2.86], [0, 2.86]], 44), 0xc9cfd2, 'metal'); b.add(new T.CylinderGeometry(1.5, 1.5, 2.1, 44, 1, true), 0xd8402c, 'paint', [0, 1.5, 0]); b.add(new T.CylinderGeometry(1.51, 1.51, 0.9, 44, 1, true), CREAM, 'paint', [0, 1.75, 0]);
      for (const y of [0.52, 2.48]) b.add(ring(1.5, 0.035, 44), 0xe3b341, 'metal', [0, y, 0], [PI / 2, 0, 0]);
      for (const a of [PI * 0.62, PI * 1.38]) { b.add(ball(0.32, 20), 0xd8202c, 'paint', [Math.sin(a) * 1.46, 1.74, Math.cos(a) * 1.46], [0, a, 0], [1, 0.95, 0.35]); b.add(new T.ConeGeometry(0.13, 0.16, 6), 0x3f8f35, 'matte', [Math.sin(a) * 1.55, 2.07, Math.cos(a) * 1.55]); }
      b.add(cyl(1.42, 1.42, 0.05, 40), 0xb9c0c4, 'metal', [0, 3.6, -1.0], [-1.0, 0, 0]); for (const r of [0.6, 1.0]) b.add(ring(r, 0.03, 36), 0xdfe4e6, 'metal', [0, 3.62, -0.96], [PI / 2 - 1, 0, 0]);
      b.add(cyl(0.12, 0.12, 0.9, 12), 0x5c6266, 'metal', [0.8, 3.2, 0.3]); b.add(new T.ConeGeometry(0.25, 0.22, 12), 0x5c6266, 'metal', [0.8, 3.74, 0.3]);
      doorAt(b, 0, 0.05, 1.42, 0, 0x2f6f9f, 0.9, 1.45); windowAt(b, 1.02, 1.5, 1.14, 0.73, 0.45, 0.5); windowAt(b, -1.02, 1.5, 1.14, -0.73, 0.45, 0.5);
      return b.build();
    },
    pot() {
      const b = new Batch(), c = 0xc8683f;
      b.add(turned([[1.75, 0], [1.8, 0.05], [1.8, 0.62], [1.72, 0.68], [1.6, 0.7], [1.12, 2.85], [1.02, 2.95], [0.35, 2.95], [0.32, 2.9]], 44), shade(0xb85a35, 0xd97c50), 'matte'); b.add(ring(1.45, 0.05, 40), 0xf2e2cd, 'matte', [0, 1.5, 0], [PI / 2, 0, 0]);
      for (let i = 0; i < 22; i++) { const a = (i / 22) * PI * 2; b.add(new T.ConeGeometry(0.13, 0.24, 3), 0xf2e2cd, 'matte', [Math.sin(a) * 1.35, 1.8, Math.cos(a) * 1.35], [0, a, 0], [1, 1, 0.4]); }
      b.add(cyl(0.3, 0.34, 0.2, 16), 0x4a3020, 'matte', [0, 2.96, 0]); b.add(tube([[0, 3, 0], [0.05, 3.5, 0.05], [-0.05, 4, 0]], 0.05), 0x5fa33c); for (const [a, y, s] of [[0, 3.95, 0.5], [PI, 4.0, 0.46], [1.5, 3.55, 0.3]]) b.add(ball(s, 14), 0x74bd48, 'matte', [Math.cos(a) * s * 0.9, y + 0.12, Math.sin(a) * s * 0.9], [0, -a, 0.35], [1, 0.12, 0.55]);
      doorAt(b, 0, 0.05, 1.66, 0, 0x4d8b4a, 0.95, 1.5); windowAt(b, 1.0, 1.35, 1.1, 0.74, 0.5, 0.5); windowAt(b, -1.0, 1.35, 1.1, -0.74, 0.5, 0.5);
      return b.build();
    },
    mushroom() {
      const b = new Batch();
      b.add(lathe([[1.45, 0], [1.5, 0.12], [1.15, 1.1], [1.05, 2.1], [1.2, 2.5]], 36), shade(0xe6d8bd, 0xfaf4e6), 'matte'); b.add(turned([[1.1, 2.35], [2.5, 2.15], [2.62, 2.2]], 40), 0xeedfc4, 'matte');
      b.add(lathe([[2.62, 2.18], [2.66, 2.35], [2.3, 3.2], [1.4, 3.95], [0.5, 4.2], [0, 4.22]], 44), 0xcf2b26, 'paint'); const r = rng(5);
      for (let i = 0; i < 17; i++) { const t = 0.12 + ((i * 0.618) % 1) * 0.75, a = i * 2.4, R = 2.62 * Math.sin((t * PI) / 2), y = 2.2 + 2.02 * Math.cos((t * PI) / 2) * 1.0; b.add(ball(0.2 + r() * 0.17, 12), 0xfdf6e8, 'matte', [Math.cos(a) * R * 1.0, y + 0.02, Math.sin(a) * R], [Math.sin(a) * t * 1.45, 0, -Math.cos(a) * t * 1.45], [1, 0.32, 1]); }
      b.add(ring(1.18, 0.1, 36), 0xf2e8d2, 'matte', [0, 1.95, 0], [PI / 2, 0, 0]); doorAt(b, 0, 0.05, 1.2, 0, 0x8a4a2a, 0.9, 1.4); windowAt(b, 1.0, 1.35, 0.72, 0.95, 0.42, 0.45); windowAt(b, -1.0, 1.35, 0.72, -0.95, 0.42, 0.45);
      b.add(cyl(0.14, 0.16, 0.8, 12), 0x8d8a84, 'matte', [1.1, 4.0, -0.6]);
      return b.build();
    },
    birdhouse() {
      const b = new Batch();
      b.add(box(2.7, 2.6, 2.6, 0.04), 0xe9c04a, 'matte', [0, 1.4, 0]); for (let i = 0; i < 7; i++) for (const z of [-1, 1]) b.add(box(2.72, 0.03, 0.02, 0.005), 0xb98d25, 'matte', [0, 0.45 + i * 0.36, z * 1.3]);
      const g = new T.ExtrudeGeometry(poly([[-1.35, 0], [1.35, 0], [0, 1.35]]), { depth: 2.55, bevelEnabled: false }); b.add(g, 0xe9c04a, 'matte', [0, 2.7, -1.28]);
      for (const d of [-1, 1]) for (let i = 0; i < 6; i++) b.add(box(0.44, 0.11, 3.2, 0.03), i % 2 ? 0x4f7d57 : 0x5b8c63, 'matte', [d * (0.18 + i * 0.3), 4.06 - i * 0.3, 0], [0, 0, -d * 0.72]);
      b.add(ring(0.48, 0.08, 30), 0x7a5636, 'matte', [0, 2.75, 1.32]); b.add(cyl(0.47, 0.47, 0.06, 30), 0x2a1d14, 'matte', [0, 2.75, 1.28], [PI / 2, 0, 0]); b.add(cyl(0.07, 0.07, 0.7, 10), 0x7a5636, 'matte', [0, 2.05, 1.6], [PI / 2, 0, 0]);
      b.add(ball(0.27, 16), 0x3f8fc9, 'matte', [0, 2.62, 1.38]); b.add(ball(0.2, 14), 0xf0a05a, 'matte', [0, 2.52, 1.5]); b.add(new T.ConeGeometry(0.06, 0.2, 8), 0xf2b21c, 'matte', [0, 2.68, 1.72], [PI / 2, 0, 0]); for (const x of [-0.1, 0.1]) b.add(ball(0.035, 8), 0x15161a, 'glass', [x, 2.73, 1.6]);
      doorAt(b, 0, 0.1, 1.3, 0, 0xb0452f, 0.85, 1.35); for (const x of [-1, 1]) windowAt(b, x * 1.36, 1.6, 0, (x * PI) / 2, 0.7, 0.6);
      return b.build();
    },
  };

  // Three wooden steps beside the house where finds go on show.
  function shelfModel() {
    const b = new Batch();
    for (let i = 0; i < 3; i++) { b.add(box(6.2, 0.12, 0.95, 0.03), 0xc79a62, 'matte', [0, 0.4 + i * 0.5, -i * 0.95]); for (const x of [-2.9, 0, 2.9]) b.add(box(0.14, 0.4 + i * 0.5, 0.8, 0.02), 0x8a5f38, 'matte', [x, 0.2 + i * 0.25, -i * 0.95]); }
    return b.build();
  }
  // A fuel pump: glass globe, dial, hose.
  function pumpModel() {
    const b = new Batch(), RED = 0xc9301f;
    b.add(box(0.9, 0.12, 0.7, 0.04), 0x9d978b, 'matte', [0, 0.06, 0]); b.add(box(0.56, 1.35, 0.4, 0.05), RED, 'paint', [0, 0.8, 0]); b.add(box(0.6, 0.1, 0.44, 0.03), CREAM, 'paint', [0, 1.5, 0]); b.add(box(0.6, 0.1, 0.44, 0.03), CREAM, 'paint', [0, 0.2, 0]);
    b.add(cyl(0.17, 0.17, 0.03, 26), CREAM, 'paint', [0, 1.18, 0.2], [PI / 2, 0, 0]); b.add(ring(0.17, 0.018, 26), CHROME, 'metal', [0, 1.18, 0.215]); b.add(box(0.012, 0.13, 0.01, 0.003), 0x1c1e22, 'matte', [0.03, 1.22, 0.222], [0, 0, -0.5]);
    b.add(box(0.34, 0.26, 0.02, 0.02), CREAM, 'paint', [0, 0.72, 0.2]); b.add(turned([[0, 0.36], [0.16, 0.24], [0.18, 0.12], [0.1, 0], [0, 0]], 16), RED, 'paint', [0, 0.6, 0.212], [0, 0, 0], [0.36, 0.6, 0.1]);
    b.add(cyl(0.1, 0.13, 0.12, 18), CHROME, 'metal', [0, 1.6, 0]); b.add(ball(0.24, 22), 0xfff0c4, 'glow', [0, 1.84, 0]); b.add(cyl(0.05, 0.1, 0.06, 14), CHROME, 'metal', [0, 2.08, 0]);
    b.add(tube([[0.28, 1.28, 0], [0.44, 1.22, 0.05], [0.5, 0.7, 0.12], [0.42, 0.36, 0.1], [0.36, 0.7, 0.08], [0.34, 1.0, 0.05]], 0.028, 30), TRIM); b.add(box(0.06, 0.22, 0.07, 0.02), CHROME, 'metal', [0.34, 1.04, 0.05]);
    return b.build();
  }
  const shelfSlot = i => [-2.6 + (i % 6) * 1.04, 0.47 + Math.floor(i / 6) * 0.5, -Math.floor(i / 6) * 0.95];

  // ------------------------------------------------------------------ plants and garden bits
  // a leaf or petal: folded along the middle, curling towards the tip, solid enough to see from both sides
  const petal = (len, w, curl = 0.18, tip = 0.5) => {
    const pos = [], idx = [], S = 5; // one thin sheet, drawn from both sides
    for (let i = 0; i <= S; i++) for (const e of [-1, 0, 1]) { const u = i / S, k = Math.pow(u, tip) * 1.25 * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)), z = e * w * 0.5 * k; pos.push(u * len, Math.abs(e) * w * 0.11 * k - u * u * curl * len, z); }
    for (let i = 0; i < S; i++) for (const k of [0, 1]) { const a = i * 3 + k, b = a + 3; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  };
  const plants = {
    daisy() {
      const b = new Batch(); b.add(tube([[0, 0, 0], [0.1, 0.8, 0.04], [0.06, 1.6, 0], [0, 2.3, 0]], 0.05, 14), shade(0x3d7a2c, 0x74b04a));
      for (let i = 0; i < 24; i++) b.add(petal(0.7 - (i % 2) * 0.08, 0.2, 0.1 + (i % 3) * 0.05), shade(i % 2 ? 0xf1f0ea : 0xffffff, 0xffffff), 'matte', [Math.cos(i * 0.262) * 0.16, 2.32 + (i % 2) * 0.03, -Math.sin(i * 0.262) * 0.16], [0, i * 0.262, 0.12 + (i % 2) * 0.12]);
      b.add(ball(0.24, 9), 0xf3b01a, 'matte', [0, 2.38, 0], [0, 0, 0], [1, 0.55, 1]); for (let i = 0; i < 18; i++) { const a = i * 2.4, q = Math.sqrt(i / 18) * 0.21; b.add(new T.OctahedronGeometry(0.036), i > 11 ? 0xe39a12 : 0xffd447, 'matte', [Math.cos(a) * q, 2.38 + Math.sqrt(0.0605 - q * q) * 0.55, Math.sin(a) * q]); }
      b.add(new T.ConeGeometry(0.17, 0.16, 10), 0x5b9440, 'matte', [0, 2.25, 0], [PI, 0, 0]);
      for (const [a, l] of [[0.4, 1], [1.7, 0.75], [2.9, 0.95], [4.1, 0.8], [5.2, 0.9]]) b.add(petal(l, 0.34, 0.35, 0.8), shade(0x3a7a2a, 0x62a23f), 'matte', [0, 0.06, 0], [0, a, 0.55]); return b;
    },
    poppy() {
      const b = new Batch(); b.add(tube([[0, 0, 0], [-0.12, 0.7, 0], [-0.05, 1.3, 0.04], [0.03, 1.85, 0]], 0.036, 12), shade(0x3d7a2c, 0x74b04a));
      for (let i = 0; i < 6; i++) { const a = i * 1.047, o = i % 2; b.add(petal(0.62, 0.72, -0.35, 0.6), shade(o ? 0xb81f18 : 0xc92a1c, o ? 0xe8452c : 0xf25a36), 'matte', [0.03, 1.86 + o * 0.02, 0], [0, a, o ? 0.42 : 0.25]); }
      b.add(ball(0.12, 12), 0x33402a, 'matte', [0.03, 1.97, 0]); for (let i = 0; i < 12; i++) { const a = i * 0.524; b.add(new T.OctahedronGeometry(0.03), 0x1f1a1c, 'matte', [0.03 + Math.cos(a) * 0.19, 2.0, Math.sin(a) * 0.19]); }
      b.add(tube([[0, 0.3, 0], [0.25, 0.9, 0.1], [0.42, 1.2, 0.16], [0.52, 1.08, 0.2]], 0.024, 12), 0x6aa344); b.add(ball(0.1, 10), 0x5e9a3f, 'matte', [0.54, 1.0, 0.21], [0, 0, 0], [0.8, 1.35, 0.8]);
      for (let k = 0; k < 4; k++) for (let i = 1; i < 5; i++) for (const d of [-1, 1]) { const a = k * 1.6 + 0.5; b.add(petal(0.26, 0.09, 0.2, 0.8), 0x4d8f36, 'matte', [Math.cos(a) * i * 0.13, 0.08 + i * 0.075, -Math.sin(a) * i * 0.13], [0, a + d * 0.8, 0.3]); } return b;
    },
    bluebell() {
      const b = new Batch(); b.add(tube([[0, 0, 0], [0.02, 0.9, 0], [0.16, 1.6, 0], [0.55, 1.86, 0], [0.8, 1.72, 0]], 0.034, 18), shade(0x3f7a35, 0x6d8f5a));
      for (const [x, y, d, k] of [[0.8, 1.68, 0, 0.8], [0.62, 1.8, 0.1, 0.95], [0.42, 1.76, -0.12, 1.05], [0.26, 1.62, 0.12, 1.1], [0.14, 1.42, -0.12, 1.15]]) { b.add(tube([[x, y, 0], [x + 0.03, y + 0.02, d * 0.8], [x + 0.04, y - 0.08, d]], 0.014, 6), 0x5a7a5c); b.add(turned([[0.02, 0], [0.07, -0.03], [0.09, -0.12], [0.1, -0.2], [0.15, -0.25], [0.13, -0.245], [0.08, -0.18]], 12), shade(0x7f8ff0, 0x4452c4), 'matte', [x + 0.04, y - 0.06, d], [d, 0, 0.15], k); }
      for (const a of [0.3, 1.5, 2.7, 3.9, 5.1]) b.add(petal(1.25, 0.14, 0.5, 0.7), shade(0x3a7630, 0x68a549), 'matte', [0, 0.03, 0], [0, a, 0.95]); return b;
    },
    fern() {
      const b = new Batch();
      for (let f = 0; f < 7; f++) { const a = f * 0.9 + (f % 2) * 0.2, L = 1.35 + (f % 3) * 0.25, H = 1.15 - (f % 3) * 0.2, at = t => [Math.cos(a) * L * t, H * Math.sin(t * 2.3) * 0.95 + 0.02, -Math.sin(a) * L * t]; b.add(tube([0, 0.25, 0.5, 0.75, 1].map(at), 0.022, 12), 0x5f8f3a);
        for (let i = 2; i < 11; i++) { const t = i / 11; for (const d of [-1, 1]) b.add(petal(0.4 * Math.sin((t * 0.9 + 0.12) * PI) + 0.05, 0.11, 0.25, 0.7), i % 2 ? 0x4c9135 : 0x5aa23e, 'matte', at(t), [0, a + d * 1.15, 0.12 - t * 0.35]); } } return b;
    },
    clock() { // dandelion clock
      const b = new Batch(); b.add(tube([[0, 0, 0], [0.06, 1.4, 0], [0, 2.7, 0]], 0.045, 10), shade(0x5e8f45, 0xb0c98a)); b.add(ball(0.1, 8), 0x9a8a5c, 'matte', [0, 2.75, 0]);
      const dir = new T.Vector3(), up = new T.Vector3(0, 1, 0), q = new T.Quaternion(), e = new T.Euler();
      for (let i = 0; i < 64; i++) { // each seed: a hair with a little star of fluff
        const y = 1 - (i / 63) * 2, r = Math.sqrt(1 - y * y), a = i * 2.4; dir.set(Math.cos(a) * r, y, Math.sin(a) * r); e.setFromQuaternion(q.setFromUnitVectors(up, dir)); const t = [e.x, e.y, e.z], P = k => [dir.x * k, 2.75 + dir.y * k, dir.z * k];
        b.add(new T.CylinderGeometry(0.004, 0.004, 0.4, 3), 0xe9eadf, 'matte', P(0.3), t); b.add(new T.ConeGeometry(0.105, 0.05, 7, 1, true), 0xffffff, 'matte', P(0.51), [t[0], t[1], t[2]]);  }
      for (let i = 0; i < 7; i++) for (let k = 0; k < 4; k++) b.add(new T.ConeGeometry(0.13 + k * 0.03, 0.34, 3), 0x4a8a34, 'matte', [Math.cos(i * 0.9) * (0.2 + k * 0.23), 0.08 + k * 0.05, -Math.sin(i * 0.9) * (0.2 + k * 0.23)], [0, i * 0.9, -PI / 2 + 0.2], [1, 1, 0.2]); return b;
    },
    toadstool() {
      const b = new Batch(); b.add(lathe([[0.2, 0], [0.15, 0.3], [0.12, 0.9], [0.16, 1.05]], 8), 0xf5ecd8); b.add(lathe([[0.66, 0.95], [0.72, 1.0], [0.62, 1.25], [0.34, 1.46], [0, 1.52]], 16), shade(0xe04a30, 0xb81e1c), 'matte'); b.add(turned([[0.12, 0.84], [0.45, 0.93], [0.67, 0.96]], 16), 0xf3e6cd); for (let i = 0; i < 26; i++) { const a = i * 0.2417; b.add(new T.PlaneGeometry(0.5, 0.05), 0xd9c6a4, 'matte', [Math.cos(a) * 0.4, 0.895, -Math.sin(a) * 0.4], [0, a, 0.2]); } b.add(lathe([[0.13, 0.74], [0.24, 0.66], [0.26, 0.62], [0.14, 0.7]], 18), 0xfaf2df);
      for (let i = 0; i < 9; i++) { const t = 0.2 + (i % 3) * 0.27, a = i * 2.4; b.add(ball(0.075, 6), 0xfff8ea, 'matte', [Math.cos(a) * 0.7 * Math.sin(t * 1.57), 0.97 + 0.51 * Math.cos(t * 1.57), Math.sin(a) * 0.7 * Math.sin(t * 1.57)], [0, 0, 0], [1, 0.6, 1]); }
      b.add(lathe([[0.09, 0], [0.06, 0.4]], 10), 0xf5ecd8, 'matte', [0.45, 0, 0.2]); b.add(dome(0.25, 10), 0xdb4436, 'matte', [0.45, 0.36, 0.2]); return b;
    },
    clover() {
      const b = new Batch(), heart = new T.Shape(); heart.moveTo(0, 0); heart.bezierCurveTo(0.06, 0.1, 0.17, 0.14, 0.17, 0.25); heart.bezierCurveTo(0.17, 0.35, 0.05, 0.36, 0, 0.29); heart.bezierCurveTo(-0.05, 0.36, -0.17, 0.35, -0.17, 0.25); heart.bezierCurveTo(-0.17, 0.14, -0.06, 0.1, 0, 0);
      const leaf = new T.ExtrudeGeometry(heart, { depth: 0.012, bevelEnabled: false, curveSegments: 3 }); leaf.rotateX(-PI / 2); leaf.rotateY(-PI / 2); const mark = petal(0.3, 0.3, 0, 0.5).translate(0.03, 0.0, 0);
      for (const [x, z, h] of [[0, 0, 0.8], [0.42, 0.2, 0.55], [-0.3, 0.38, 0.62], [0.1, -0.44, 0.5], [-0.42, -0.2, 0.44]]) { b.add(tube([[x * 0.3, 0, z * 0.3], [x * 0.8, h * 0.6, z * 0.8], [x, h, z]], 0.018, 6), 0x5a9440); for (let i = 0; i < 3; i++) { const t = [0, (i / 3) * PI * 2 + x * 5, 0.16]; b.add(leaf, i ? 0x4f9b3e : 0x458b35, 'matte', [x, h, z], t); b.add(mark, 0x9cc886, 'matte', [x, h, z], t); } }
      b.add(tube([[0, 0, 0.1], [0.1, 0.6, 0.2], [0.14, 1.0, 0.24]], 0.02, 6), 0x5a9440); for (let i = 0; i < 34; i++) { const y = 1 - (i / 33) * 1.6, q = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.4; b.add(new T.ConeGeometry(0.035, 0.14, 4), i > 24 ? 0xd9a0b8 : 0xf7eef2, 'matte', [0.14 + Math.cos(a) * q * 0.12, 1.08 + y * 0.12, 0.24 + Math.sin(a) * q * 0.12], [Math.sin(a) * q * 1.4, 0, -Math.cos(a) * q * 1.4]); } return b;
    },
    reed() {
      const b = new Batch(); for (let i = 0; i < 6; i++) { const a = i * 1.9, r = 0.12 + (i % 3) * 0.13, h = 1.6 + (i % 4) * 0.4, x = Math.cos(a) * r, z = Math.sin(a) * r; b.add(new T.ConeGeometry(0.05, h, 4), shade(0x4b7d33, 0xa3bd5c), 'matte', [x, h / 2, z], [Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12]); if (i % 3 === 0) b.add(new T.CapsuleGeometry(0.08, 0.4, 4, 10), 0x6b4326, 'matte', [x * 1.4, h + 0.1, z * 1.4]); } return b;
    },
    pebble() { const g = new T.SphereGeometry(0.55, 16, 10), p = g.attributes.position, r = PuddleWorld.noise; for (let i = 0; i < p.count; i++) { const s = 0.8 + r(p.getX(i) * 2.4 + 9, p.getY(i) * 2.4 + p.getZ(i) * 2 + 9) * 0.42; p.setXYZ(i, p.getX(i) * s, p.getY(i) * s * 0.66, p.getZ(i) * s * 0.85); } g.computeVertexNormals(); const n = PuddleWorld.noise; return new Batch().add(g, (c, x, y, z, t) => { c.set(0x6d685f).lerp(new T.Color(0xbdb7ab), t * 0.75 + n(x * 9 + 20, z * 9 + y * 7 + 20) * 0.35); if (Math.abs(x * 0.8 + y * 1.3 - 0.2) < 0.045) c.lerp(new T.Color(0xe9e4d8), 0.8); if (t < 0.35 && n(x * 4 + 50, z * 4 + 50) > 0.5) c.lerp(new T.Color(0x5e8f35), 0.6); }, 'matte', [0, 0.18, 0]); },
    twig() { const b = new Batch(); b.add(tube([[-1.5, 0.12, 0], [-0.4, 0.17, 0.12], [0.5, 0.15, -0.05], [1.6, 0.2, 0.1]], 0.12, 16), 0x6b4c33); b.add(tube([[0.2, 0.15, 0], [0.6, 0.35, 0.4], [0.9, 0.65, 0.6]], 0.06, 8), 0x7a583c); b.add(ball(0.3, 8), 0x6fae45, 'matte', [0.95, 0.72, 0.7], [0.4, 0.6, 0.4], [1, 0.1, 0.5]); return b; },
    pinecone() {
      const b = new Batch(); b.add(ball(0.4, 14), 0x4a2f1c, 'matte', [0, 0.68, 0], [0, 0, 0], [0.8, 1.6, 0.8]);
      for (let i = 0; i < 84; i++) { const t = i / 84, a = i * 2.4, r = 0.1 + 0.31 * Math.sin((0.16 + t * 0.8) * PI); b.add(petal(0.25 * (1 - t * 0.35), 0.3 * (1 - t * 0.4), -0.25, 0.8), shade(0x64401f, i % 3 ? 0xa5763f : 0xb98a50), 'matte', [Math.cos(a) * r * 0.75, 0.12 + t * 1.18, -Math.sin(a) * r * 0.75], [0, a, 0.25 + t * 0.95]); } return b;
    },
  };

  function ladybird() {
    const b = new Batch(); b.add(dome(0.3, 18), 0xd8261c, 'paint', [0, 0.06, 0], [0, 0, 0], [0.9, 0.8, 1.1]); b.add(dome(0.16, 12), 0x1a1a1d, 'paint', [0, 0.06, 0.32]); b.add(box(0.015, 0.02, 0.5, 0.004), 0x1a1a1d, 'matte', [0, 0.297, 0]);
    for (const [x, z] of [[0.13, 0.12], [-0.13, 0.12], [0.16, -0.1], [-0.16, -0.1]]) b.add(ball(0.055, 8), 0x1a1a1d, 'paint', [x, 0.25, z], [0, 0, 0], [1, 0.4, 1]); for (const x of [-1, 1]) for (const z of [-0.15, 0.03, 0.2]) b.add(box(0.2, 0.025, 0.03, 0.005), 0x1a1a1d, 'matte', [x * 0.3, 0.05, z], [0, 0, x * -0.3]);
    return b.build();
  }

  // A tuft of short lawn: a few bent blades, dark at the root.
  function tuftGeometry() {
    const pos = [], col = [], nor = [], r = rng(12), A = new T.Color(0x3a6b22), B = new T.Color(0x9ccb4e);
    for (let i = 0; i < 6; i++) {
      const a = r() * 6.28, d = r() * 0.24, h = 0.2 + r() * 0.26, w = 0.045 + r() * 0.02, bx = Math.cos(a) * d, bz = Math.sin(a) * d, lx = Math.cos(a) * h * 0.45, lz = Math.sin(a) * h * 0.45, px = -Math.sin(a) * w, pz = Math.cos(a) * w;
      const L = [bx - px, 0, bz - pz], R = [bx + px, 0, bz + pz], ML = [bx - px * 0.8 + lx * 0.3, h * 0.55, bz - pz * 0.8 + lz * 0.3], MR = [bx + px * 0.8 + lx * 0.3, h * 0.55, bz + pz * 0.8 + lz * 0.3], t = [bx + lx, h, bz + lz];
      for (const [v, k] of [[L, 0], [R, 0], [MR, 0.55], [L, 0], [MR, 0.55], [ML, 0.55], [ML, 0.55], [MR, 0.55], [t, 1]]) { pos.push(...v); const c = A.clone().lerp(B, k); col.push(c.r, c.g, c.b); nor.push(0, 1, 0); }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    return g;
  }

  globalThis.HaulModels = { finishes, Batch, carModel, wheelModel, SLOTS, THINGS, thing, houses, shelfModel, pumpModel, shelfSlot, plants, ladybird, tuftGeometry };
}
