// Everything on the ground: drawn as vector shapes in a 400-unit-high world.
import { clamp, lerp, smooth } from './storms.js';
import { PLANS, MATS, MW, MH, OPEN, DIRT, STONE, COAL, IRON, ROCK, span } from './structure.js';

export const H = 400, GROUND = 306;
const TAU = Math.PI * 2;
export const hash = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export const groundY = x => GROUND + Math.sin(x * .0041) * 7 + Math.sin(x * .0113 + 1) * 3.5;

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export const mix = (a, b, t) => { const p = typeof a === 'string' ? hex(a) : a, q = typeof b === 'string' ? hex(b) : b; return p.map((v, i) => v + (q[i] - v) * t); };
export const css = (c, a = 1) => { const v = typeof c === 'string' ? hex(c) : c; return `rgba(${v.map(x => x | 0).join()},${a})`; };
const shade = (c, k) => css(mix(c, k < 0 ? '#0c1420' : '#fff6df', Math.abs(k)));

// Seasonal palettes, blended continuously through the year (keys sit mid-season).
const PAL = [
  { leaf: '#7fb24a', leaf2: '#e9a9bb', grass: '#6f9f45', grass2: '#4f7d38', hill: '#7ea27a', hill2: '#5d8a5c', amt: .85 },
  { leaf: '#3f8a3c', leaf2: '#57a045', grass: '#7f9f3e', grass2: '#567f33', hill: '#6f9a78', hill2: '#4b7d52', amt: 1 },
  { leaf: '#d2691f', leaf2: '#e2a32a', grass: '#a98f42', grass2: '#7d6c34', hill: '#a48a68', hill2: '#8a6a45', amt: .8 },
  { leaf: '#8a7256', leaf2: '#8a7256', grass: '#8b8a72', grass2: '#686a58', hill: '#93a0a6', hill2: '#728089', amt: .06 },
];
export function palette(year) {
  const f = ((year * 4 - .15) + 4) % 4, i = Math.floor(f), u = smooth(.15, .85, f - i), a = PAL[i], b = PAL[(i + 1) % 4], o = {};
  for (const k in a) o[k] = k === 'amt' ? lerp(a[k], b[k], u) : mix(a[k], b[k], u);
  return o;
}

const poly = (g, pts, fill) => { g.fillStyle = fill; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); };
const blob = (g, x, y, rx, ry, fill, rot = 0) => { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); g.fill(); };
const line = (g, x1, y1, x2, y2, w, c) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };

export function hills(g, w, cam, pal, snow, haze) {
  for (const [par, y0, amp, f, col, hz] of [[.06, 285, 13, .0052, pal.hill, .5], [.16, 294, 12, .0088, pal.hill2, .22]]) {
    const c = mix(mix(col, '#eef3f6', snow * .8), haze, hz);
    g.fillStyle = css(c); g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= w + 12; x += 12) { const u = (x + cam * par) * f; g.lineTo(x, y0 - amp * (Math.sin(u) * .6 + Math.sin(u * 2.3 + 2) * .3 + .25)); }
    g.lineTo(w + 12, H); g.fill();
    if (par > .1) { // distant treeline
      const c2 = css(mix(mix(pal.leaf, '#1f3a34', .5), haze, .3)), s = 17;
      g.fillStyle = c2;
      for (let i = Math.floor(cam * par / s) - 1; i < (cam * par + w) / s + 1; i++) {
        if (hash(i) < .4) continue;
        const x = i * s - cam * par, u = i * s * f, y = y0 - amp * (Math.sin(u) * .6 + Math.sin(u * 2.3 + 2) * .3 + .25) + 3, h = 9 + hash(i + 9) * 11;
        g.beginPath(); g.moveTo(x - 5, y); g.quadraticCurveTo(x - 1, y - h * .6, x, y - h); g.quadraticCurveTo(x + 1, y - h * .6, x + 5, y); g.fill();
      }
    }
  }
}

export function ground(g, w, cam, pal, snow, wet, bend) {
  const top = css(mix(mix(pal.grass, '#f2f6f8', snow), '#2c3a30', wet * .22)), low = css(mix(mix(pal.grass2, '#c9d6de', snow * .9), '#22302a', wet * .25));
  g.fillStyle = top; g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= w + 10; x += 10) g.lineTo(x, groundY(x + cam));
  g.lineTo(w + 10, H); g.fill();
  g.fillStyle = low; g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= w + 10; x += 10) g.lineTo(x, groundY(x + cam) + 22 + 5 * Math.sin((x + cam) * .03));
  g.lineTo(w + 10, H); g.fill();
  poly(g, [[0, H], [0, 372], [w, 372], [w, H]], css(mix('#5b4632', '#8b98a2', snow * .5)));
  g.strokeStyle = top; g.lineWidth = 1.6; g.lineCap = 'round'; g.beginPath();
  for (let i = Math.floor(cam / 9); i < (cam + w) / 9; i++) {
    const x = i * 9 + hash(i) * 7, y = groundY(x), h = (4 + hash(i + 3) * 6) * (1 - snow * .75);
    g.moveTo(x - cam, y + 1); g.quadraticCurveTo(x - cam, y - h * .6, x - cam + bend * h * .6, y - h);
  }
  g.stroke();
}

export function tree(g, x, t, pal, snow, bend, time) {
  const y = groundY(t.x), s = t.s;
  g.save(); g.translate(x, y); g.scale(s, s);
  const bark = '#5c4430';
  if (t.st === 1) { poly(g, [[-7, 1], [7, 1], [5, -9], [-5, -10]], bark); blob(g, 0, -9.5, 5, 2, '#c69a66'); g.restore(); return; }
  if (t.st === 2) { // blown down
    line(g, -8, -4, 62, -7, 9, bark); line(g, 30, -6, 44, -20, 4, bark); blob(g, 62, -12, 22, 12, css(mix(pal.leaf, '#5d5a34', .4), clamp(pal.amt * 1.2)));
    g.restore(); return;
  }
  const b = bend * 15 + Math.sin(time * 1.4 + t.x) * (1 + Math.abs(bend) * 3);
  if (t.pine) {
    poly(g, [[-4, 1], [4, 1], [3 + b * .1, -30], [-3 + b * .1, -30]], bark);
    const c = mix(mix('#2f5f46', '#254b44', .4), '#e8eff2', snow * .5);
    for (let i = 0; i < 4; i++) {
      const yy = -14 - i * 22, w = 29 - i * 6, k = b * (i + 1) * .3;
      poly(g, [[-w + k, yy], [w + k, yy], [k * 1.35, yy - 36]], shade(c, -.12)); poly(g, [[-w + k, yy], [k + 3, yy - 3], [k * 1.35, yy - 36]], css(c));
      if (snow > .1) poly(g, [[-w * .5 + k, yy - 17], [w * .4 + k, yy - 18], [k * 1.35, yy - 37]], css('#f4f8fa', snow * .9));
    }
  } else {
    g.strokeStyle = t.burn ? '#241d1a' : bark; g.lineCap = 'round';
    for (const [ex, ey, lw] of [[0, -52, 9], [-20, -72, 4.5], [18, -76, 4.5], [3, -92, 4], [-9, -86, 3], [28, -62, 3]]) { g.lineWidth = lw; g.beginPath(); g.moveTo(0, ey === -52 ? 1 : -38); g.quadraticCurveTo(b * .2, -34, ex + b * -ey / 70, ey); g.stroke(); }
    const n = t.burn ? 0 : pal.amt, two = hash(t.x) > .55;
    if (n > .02) for (const [ex, ey, r] of [[-20, -68, 20], [20, -70, 19], [0, -92, 23], [-13, -86, 18], [15, -88, 18], [2, -70, 21]]) {
      const k = b * -ey / 70, c = two ? mix(pal.leaf, pal.leaf2, .7) : pal.leaf, rr = r * (.4 + .6 * n) * (n < .3 ? n * 3.3 : 1);
      blob(g, ex + k + 3, ey + 4, rr, rr * .86, shade(c, -.25)); blob(g, ex + k - 1, ey, rr * .92, rr * .8, css(c)); blob(g, ex + k - 5, ey - 5, rr * .5, rr * .38, shade(c, .14));
    }
    if (snow > .1) for (const [ex, ey] of [[-20, -73], [18, -77], [3, -93]]) blob(g, ex + b * -ey / 70, ey, 9, 3, css('#f6fafb', snow));
  }
  g.restore();
}

export function bush(g, x, b, pal, snow, bend) {
  const y = groundY(b.x), c = mix(mix(pal.leaf, '#4a5a34', .35), '#eef3f5', snow * .55), k = bend * 5;
  blob(g, x + 2, y - 8, 22, 12, shade(c, -.25)); blob(g, x - 8 + k, y - 13, 13, 11, css(c)); blob(g, x + 9 + k, y - 14, 13, 11, shade(c, -.08)); blob(g, x + k, y - 20, 12, 10, shade(c, .08));
  for (let i = 0; i < b.n * 3; i++) { const a = hash(b.x + i), c2 = hash(b.x + i * 7); blob(g, x - 17 + a * 34 + k, y - 5 - c2 * 20, 2.6, 2.6, '#b3203d'); blob(g, x - 18 + a * 34 + k, y - 6 - c2 * 20, .9, .9, '#ffd9dc'); }
}

const MATCOL = ['#9a6d42', '#8d9095', '#7d838c'];
function piece(g, p, st, snow, lit) {
  if (st.hp <= 0) return;
  const xs = p.poly.map(q => q[0]), ys = p.poly.map(q => q[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2, by = Math.max(...ys), worn = 1 - st.hp;
  g.save();
  g.translate(cx, by); g.rotate(worn * worn * .16 * (cx < 0 ? -1 : 1) * (p.kind === 'post' ? .3 : 1)); g.translate(-cx, -by);
  let c = MATCOL[st.mat]; if (p.kind === 'roof') c = ['#a9823f', '#596673', '#4b5560'][st.mat]; if (p.id === 'back') c = mix(c, '#2a2320', .45); if (p.kind === 'chimney' && st.mat === 0) c = '#a0563f';
  poly(g, p.poly, css(mix(c, '#2b2420', worn * .35)));
  g.save(); g.beginPath(); p.poly.forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b)); g.clip();
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = by;
  g.strokeStyle = 'rgba(25,18,14,.32)'; g.lineWidth = 1.2; g.beginPath();
  if (p.kind === 'roof') { const s = (p.poly[1][1] - p.poly[0][1]) / (p.poly[1][0] - p.poly[0][0]); for (let x = x0; x < x1; x += 9) { g.moveTo(x, y0 - 6); g.lineTo(x - s * 12, y1 + 6); } for (const o of [5, 10]) { g.moveTo(p.poly[0][0], p.poly[0][1] + o); g.lineTo(p.poly[1][0], p.poly[1][1] + o); } }
  else if (st.mat === 0 && p.kind !== 'chimney') for (let y = y0 + 8; y < y1; y += 9) { g.moveTo(x0, y); g.lineTo(x1, y); }
  else for (let y = y0 + 7, r = 0; y < y1; y += 8, r++) { g.moveTo(x0, y); g.lineTo(x1, y); for (let x = x0 + (r % 2 ? 5 : 11); x < x1; x += 13) { g.moveTo(x, y); g.lineTo(x, y - 8); } }
  g.stroke();
  if (st.mat === 2) { g.strokeStyle = '#3a4048'; g.lineWidth = 3; g.beginPath(); g.moveTo(x0, y1 - 2); g.lineTo(x1, y0 + 2); g.moveTo(x0, y0 + 2); g.lineTo(x1, y1 - 2); g.stroke(); }
  if (p.id === 'back') { g.fillStyle = `rgba(255,170,80,${lit * .22})`; g.fillRect(x0, y0, x1 - x0, y1 - y0); }
  // Damage: cracks first, then holes.
  const n = Math.floor(worn * 9);
  g.strokeStyle = 'rgba(15,10,10,.75)'; g.lineWidth = 1.5; g.beginPath();
  for (let i = 0; i < n; i++) { let x = lerp(x0, x1, hash(i * 3 + cx)), y = lerp(y0, y1, hash(i * 5 + cx)); g.moveTo(x, y); for (let k = 0; k < 3; k++) { x += (hash(i + k + cx) - .5) * 20; y += hash(i * 2 + k) * 11; g.lineTo(x, y); } }
  g.stroke();
  if (worn > .4) { g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < (worn - .4) * 11; i++) { const x = lerp(x0, x1, hash(i * 11 + cx + 1)), y = lerp(y0, y1, hash(i * 13 + cx)), r = 4 + hash(i) * 5; poly(g, [[x - r, y - 2], [x + 1, y - r], [x + r, y + 1], [x, y + r * .8]], '#000'); } }
  g.restore();
  if (snow > .1 && p.kind === 'roof') { const [a, b] = p.poly; line(g, a[0], a[1] - 1, b[0], b[1] - 1, 7 * snow, '#f5f9fb'); }
  g.restore();
}
export function building(g, x, y, b, o) {
  g.save(); g.translate(x, y);
  const pl = PLANS[b.kind].pieces, P = id => pl.find(p => p.id === id);
  blob(g, 0, 2, PLANS[b.kind].half + 10, 5, 'rgba(20,25,20,.28)');
  if (P('back')) piece(g, P('back'), b.parts.back, 0, o.fire || 0);
  if (b.kind === 'house') {
    if (b.parts.back.hp > .3) { // window
      poly(g, [[-48, -46], [-26, -46], [-26, -26], [-48, -26]], css(mix('#26323c', '#ffcf7a', o.glow))); line(g, -37, -46, -37, -26, 2, '#4a3524'); line(g, -48, -36, -26, -36, 2, '#4a3524');
    }
    poly(g, [[36, 0], [70, 0], [66, -34], [40, -34]], '#6c655f'); poly(g, [[43, 0], [63, 0], [61, -22], [45, -22]], '#1b1513');
    if (o.fire > 0) for (let i = 0; i < 4; i++) { const h = (9 + 8 * Math.abs(Math.sin(o.t * 7 + i * 2))) * (.5 + .5 * o.fire); poly(g, [[45 + i * 4, 0], [52 + i * 3, 0], [48.5 + i * 3.4 + Math.sin(o.t * 9 + i), -h]], ['#ff9a2e', '#ffd257', '#ff7420', '#ffbf40'][i]); }
    poly(g, [[-70, 0], [-34, 0], [-34, -11], [-70, -11]], '#7a4b38'); poly(g, [[-70, -11], [-56, -11], [-56, -16], [-70, -16]], '#e6dcc4');
    if (o.cellar) { poly(g, [[-22, 1], [6, 1], [2, -3], [-18, -3]], '#3d2c1e'); line(g, -10, -2, -6, -2, 2, '#c9b28a'); }
  }
  if (b.kind === 'shed') for (let i = 0; i < Math.min(9, o.food); i++) blob(g, -24 + (i % 5) * 12, -6 - Math.floor(i / 5) * 10, 6, 5.5, ['#c98a35', '#b3503b', '#dcc06a'][i % 3]);
  o.inside?.();
  for (const p of pl) if (p.id !== 'back') piece(g, p, b.parts[p.id], o.snow, 0);
  if (b.kind === 'house' && o.fire > 0 && b.parts.chimney.hp > 0) for (let i = 0; i < 6; i++) { const a = (o.t * .35 + i / 6) % 1; blob(g, 52 + o.wind * a * a * 26 + Math.sin(a * 8 + i) * 4, -132 - a * 62 * (1 - Math.min(.7, Math.abs(o.wind) * .4)), 5 + a * 13, 5 + a * 10, `rgba(225,225,225,${.45 * (1 - a)})`); }
  g.restore();
}

export function plot(g, x, y, p, time, bend) {
  poly(g, [[x - 25, y + 4], [x + 25, y + 4], [x + 20, y - 5], [x - 20, y - 5]], css(mix('#8a6440', '#4a3121', p.wet)));
  for (let i = -1; i < 2; i++) line(g, x - 17, y + i * 3, x + 17, y + i * 3, 1, 'rgba(30,18,10,.35)');
  if (p.k) {
    const a = clamp(p.g), dead = p.hp <= 0, tone = c => css(mix(c, '#7b6a45', dead ? 1 : (1 - p.hp) * .7));
    for (const dx of [-13, 0, 13]) {
      const k = dead ? 9 : bend * 9 + Math.sin(time * 2 + dx) * 1.2;
      if (p.k === 'corn') {
        const h = 6 + a * 46; line(g, x + dx, y, x + dx + k * a, y - h, 2.6, tone('#5f8f35'));
        for (let i = 1; i < 4 * a + 1; i++) { const yy = y - h * i / 5; line(g, x + dx + k * a * i / 5, yy, x + dx + (i % 2 ? 11 : -11) * a + k * a, yy - 7 * a, 2.6, tone('#7cb043')); }
        if (a > .75) blob(g, x + dx + 4 + k * a * .6, y - h * .6, 3.6, 7.5, tone('#f2c53d'), .25);
      } else {
        const h = 4 + a * 14; for (const q of [-1, 0, 1]) line(g, x + dx, y - 2, x + dx + q * 6 * a + k * .3, y - h - (q ? 0 : 4 * a), 3, tone('#5fa045'));
        if (a > .6) { blob(g, x + dx, y - 2, 6 * a, 5 * a, tone('#efe6dc')); blob(g, x + dx, y - 4, 5.4 * a, 2.8 * a, tone('#a8467a')); }
      }
    }
    if (a >= 1 && !dead) { const s = 2 + Math.sin(time * 4); g.strokeStyle = 'rgba(255,240,170,.9)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y - 66 - s); g.lineTo(x, y - 58); g.moveTo(x - 6, y - 64); g.lineTo(x + 6, y - 60); g.moveTo(x + 6, y - 64); g.lineTo(x - 6, y - 60); g.stroke(); }
  }
  if (p.cov) { g.fillStyle = '#d8c79c'; g.beginPath(); g.moveTo(x - 27, y + 4); g.quadraticCurveTo(x - 22, y - 34, x, y - 36); g.quadraticCurveTo(x + 22, y - 34, x + 27, y + 4); g.fill(); g.strokeStyle = '#a48f62'; g.lineWidth = 2; for (const q of [-13, 0, 13]) { g.beginPath(); g.moveTo(x + q * 1.4, y + 3); g.quadraticCurveTo(x + q * 1.2, y - 24, x + q * .5, y - 34); g.stroke(); } }
}

export function player(g, x, y, p, time) {
  const run = Math.abs(p.v) > 12, ph = p.walk, d = p.dir;
  g.save(); g.translate(x, y); g.scale(d, 1);
  if (p.hurt > 0) g.globalAlpha = .55 + .45 * Math.sin(time * 40);
  const sw = run ? Math.sin(ph) : 0, bob = run ? Math.abs(Math.cos(ph)) * 2 : Math.sin(time * 2) * .6, lean = run ? 3 : 0;
  blob(g, 0, 1, 15, 3.5, 'rgba(15,20,20,.3)');
  const leg = s => { const kx = s * 8, fx = s * 13, fy = -Math.max(0, -s) * 5; line(g, 0, -20, kx * .7 + 1, -10, 6, '#3d4a57'); line(g, kx * .7 + 1, -10, fx * .8, fy - 2, 5.5, '#3d4a57'); line(g, fx * .8, fy - 1.5, fx * .8 + 5, fy - 1, 5.5, '#4b3021'); };
  leg(-sw);
  leg(sw);
  // coat, bag, scarf
  const cy = -bob, coat = p.coat ? '#7d5a3a' : '#c4512d', dark = p.coat ? '#5e4129' : '#93371f';
  poly(g, [[-10, -17 + cy], [11, -17 + cy], [8 + lean, -42 + cy], [-6 + lean, -42 + cy]], coat); poly(g, [[-10, -17 + cy], [-3, -17 + cy], [-1 + lean, -42 + cy], [-6 + lean, -42 + cy]], dark);
  if (p.coat) for (let i = 0; i < 5; i++) blob(g, -8 + i * 4.5, -17 + cy, 3.4, 3, '#e4d6bd');
  line(g, -10, -24 + cy, 10, -24 + cy, 2.6, '#4b3021');
  g.strokeStyle = '#f0c24a'; g.lineWidth = 4.5; g.beginPath(); g.moveTo(3 + lean, -42 + cy); g.quadraticCurveTo(-9, -43 + cy, -14 - Math.abs(p.v) * .04, -37 + cy + Math.sin(time * 9) * 2.5); g.stroke();
  // head
  blob(g, 2 + lean, -50 + cy, 8, 8.6, '#e2ae85'); blob(g, 6 + lean, -50 + cy, 1.3, 1.7, '#2a1c18'); line(g, 9 + lean, -48.5 + cy, 10.5 + lean, -48 + cy, 2.2, '#d2966d');
  poly(g, [[-13 + lean, -53 + cy], [16 + lean, -53 + cy], [14 + lean, -56 + cy], [-11 + lean, -57 + cy]], '#5a4630'); g.fillStyle = '#725a3c'; g.beginPath(); g.moveTo(-7 + lean, -56 + cy); g.quadraticCurveTo(-5 + lean, -68 + cy, 2 + lean, -66 + cy); g.quadraticCurveTo(10 + lean, -67 + cy, 10 + lean, -56 + cy); g.fill(); line(g, -7 + lean, -57 + cy, 10 + lean, -57 + cy, 2, '#c4512d');
  // arms
  if (p.draw > 0) {
    const a = -p.aim; g.save(); g.translate(3 + lean, -38 + cy); g.rotate(a); line(g, 0, 0, 17, 0, 4.6, coat); blob(g, 18, 0, 2.8, 2.8, '#e2ae85');
    const pull = 17 - p.draw * 15; g.strokeStyle = '#6b4526'; g.lineWidth = 3; g.beginPath(); g.moveTo(14, -19); g.quadraticCurveTo(25, 0, 14, 19); g.stroke(); g.strokeStyle = '#eee'; g.lineWidth = 1; g.beginPath(); g.moveTo(14, -19); g.lineTo(pull, 0); g.lineTo(14, 19); g.stroke(); line(g, pull, 0, pull + 26, 0, 1.8, '#d8c79c'); poly(g, [[pull + 26, -3], [pull + 33, 0], [pull + 26, 3]], '#5b6570'); g.restore();
  } else if (p.act > 0) {
    const a = -1.6 + Math.sin(p.act * 9) * 1.1; g.save(); g.translate(3 + lean, -37 + cy); g.rotate(a); line(g, 0, 0, 14, 0, 4.6, dark); line(g, 13, 0, 27, 0, 3, '#7a5332'); if (p.tool === 'pick') { g.strokeStyle = p.pick ? '#aeb8c2' : '#777d84'; g.lineWidth = 4; g.beginPath(); g.moveTo(24, -11); g.quadraticCurveTo(32, 0, 24, 11); g.stroke(); } else if (p.tool === 'axe') poly(g, [[22, 0], [30, 0], [32, 11], [20, 10]], '#9aa4ae'); g.restore();
  } else { line(g, 2 + lean, -38 + cy, 5 + sw * 9, -25 + cy, 4.8, dark); blob(g, 5 + sw * 9, -24 + cy, 2.6, 2.6, '#e2ae85'); g.strokeStyle = '#6b4526'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-13, -46 + cy); g.quadraticCurveTo(-20, -30 + cy, -10, -16 + cy); g.stroke(); }
  g.restore();
}

export function animal(g, x, y, a, time, winter) {
  g.save(); g.translate(x, y); g.scale(a.dir, 1);
  const c = a.k === 'rabbit' ? mix('#a5805a', '#eef0ee', winter) : '#a3673a', sw = Math.sin(a.ph || 0), run = Math.abs(a.v || 0) > 5;
  if (a.dead) { g.translate(0, -5); g.rotate(Math.PI * .5 * (a.k === 'rabbit' ? .8 : .95)); g.globalAlpha = .95; }
  blob(g, 0, 1, a.k === 'rabbit' ? 10 : 24, 3, 'rgba(15,20,20,.25)');
  if (a.k === 'rabbit') {
    const h = run ? Math.abs(sw) * 9 : 0; g.translate(0, -h);
    blob(g, -1, -8, 10, 7.5, css(c)); blob(g, 8, -14, 5.5, 5, css(c)); blob(g, 6, -23, 2, 7, css(c), run ? -.7 : -.15); blob(g, 9, -23, 1.8, 7, shade(c, -.2), run ? -.6 : .1); blob(g, -11, -9, 3.6, 3.6, '#fff'); blob(g, 10, -15, 1.1, 1.1, '#211'); line(g, -5, -2, 0 - sw * 4 * run, 0, 3.5, css(c)); line(g, 5, -3, 7 + sw * 4 * run, 0, 3, css(c));
  } else {
    for (const [lx, s] of [[-15, 1], [-11, -1], [11, -1], [15, 1]]) line(g, lx, -24, lx + (run ? sw * s * 11 : 0), 0, 3.6, shade(c, s < 0 ? -.35 : -.12));
    blob(g, 0, -29, 21, 10, css(c)); blob(g, 2, -24, 15, 5, '#e3c7a2'); blob(g, -20, -33, 4, 5, '#f7efe2');
    const eat = !run && Math.sin(time * .5 + a.id) > .2, hx = eat ? 32 : 28, hy = eat ? -12 : -53;
    line(g, 15, -32, hx - 3, hy + 3, 8.5, css(c)); blob(g, hx + 2, hy, 8, 4.8, css(c), .35); blob(g, hx + 8, hy + 3, 2.2, 1.8, '#2a1c18'); blob(g, hx - 5, hy - 5, 2.2, 5, shade(c, -.15), -.9); blob(g, hx + 2, hy - 1.5, 1.2, 1.2, '#1a1110');
    if (a.stag) { g.strokeStyle = '#d9c19a'; g.lineWidth = 2.2; g.beginPath(); for (const q of [-1, 1]) { g.moveTo(hx - 2, hy - 4); g.quadraticCurveTo(hx - 12 + q * 2, hy - 14, hx - 7 + q * 7, hy - 25); g.moveTo(hx - 8 + q, hy - 13); g.lineTo(hx - 1 + q * 5, hy - 18); } g.stroke(); }
  }
  g.restore();
}

/** The rocky ridge with the mine mouth. */
export function ridge(g, x, y, snow) {
  const c = mix('#7d7a78', '#e7eef2', snow * .55);
  poly(g, [[x - 130, y + 6], [x - 96, y - 58], [x - 58, y - 84], [x - 20, y - 128], [x + 40, y - 150], [x + 110, y - 196], [x + 420, y - 230], [x + 420, y + 40], [x - 130, y + 40]], css(c));
  poly(g, [[x - 58, y - 84], [x - 20, y - 128], [x - 4, y - 88], [x - 30, y - 40]], shade(c, .14)); poly(g, [[x + 40, y - 150], [x + 110, y - 196], [x + 96, y - 110], [x + 58, y - 60]], shade(c, .1)); poly(g, [[x + 58, y - 60], [x + 96, y - 110], [x + 190, y - 150], [x + 240, y + 40], [x + 60, y + 40]], shade(c, -.18));
  poly(g, [[x - 30, y + 2], [x - 26, y - 62], [x + 26, y - 62], [x + 30, y + 2]], '#15110f');
  line(g, x - 30, y + 2, x - 27, y - 62, 8, '#6d4a2c'); line(g, x + 30, y + 2, x + 27, y - 62, 8, '#6d4a2c'); line(g, x - 36, y - 64, x + 36, y - 64, 9, '#7f5735');
  blob(g, x + 18, y - 50, 14, 14, 'rgba(255,190,90,.28)'); blob(g, x + 18, y - 50, 4, 5, '#ffcf6b');
  for (const [a, b] of [[-62, 7], [-50, 5], [48, 8]]) blob(g, x + a, y - b * .4, b * 1.4, b, shade(c, -.2));
}

const TILE = [null, '#6e4f36', '#7a7774', '#6a6663', '#77706b', '#2c2a2c'];
export const TS = 46;
export function mine(g, w, m, p, time, cam) {
  g.fillStyle = '#17120f'; g.fillRect(0, 0, w, H);
  g.save(); g.translate(-cam.x, -cam.y);
  const c0 = Math.max(0, Math.floor(cam.x / TS)), c1 = Math.min(MW - 1, Math.ceil((cam.x + w) / TS));
  for (let r = 0; r < MH; r++) for (let c = c0; c <= c1; c++) {
    const i = r * MW + c, t = m.t[i], x = c * TS, y = r * TS;
    if (t === OPEN) {
      g.fillStyle = '#2a211c'; g.fillRect(x, y, TS + .5, TS + .5); g.fillStyle = 'rgba(255,220,170,.05)'; blob(g, x + 12 + hash(i) * 20, y + 26, 9, 6, 'rgba(0,0,0,.18)');
      if (m.prop[i]) { line(g, x + 8, y + TS, x + 9, y + 6, 6, '#8a5f38'); line(g, x + TS - 8, y + TS, x + TS - 9, y + 6, 6, '#6d4a2c'); line(g, x + 2, y + 5, x + TS - 2, y + 5, 8, '#9a6d42'); }
      const s = m.str[i];
      if (s > .05) { g.strokeStyle = `rgba(255,${190 - s * 130 | 0},110,${.35 + s * .6})`; g.lineWidth = 1 + s * 2; g.beginPath(); for (let k = 0; k < 2 + s * 5; k++) { const a = x + hash(i + k) * TS; g.moveTo(a, y - 9 * s); g.lineTo(a + 5 * (hash(k) - .5), y + 2); g.lineTo(a + 9 * (hash(k + i) - .5), y + 4 + s * 9); } g.stroke(); if (s > .4) for (let k = 0; k < 4; k++) blob(g, x + hash(k + i) * TS, y + ((time * 60 + hash(k) * 46) % TS), 1.6, 2.4, '#a8947c'); }
      continue;
    }
    g.fillStyle = TILE[t]; g.fillRect(x, y, TS + .5, TS + .5);
    g.fillStyle = 'rgba(255,240,220,.07)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + TS, y); g.lineTo(x + TS * (.3 + hash(i) * .5), y + TS * .45); g.fill(); g.fillStyle = 'rgba(0,0,0,.15)'; g.beginPath(); g.moveTo(x, y + TS); g.lineTo(x + TS, y + TS); g.lineTo(x + TS, y + TS * hash(i + 4)); g.fill();
    if (t === COAL || t === IRON) for (let k = 0; k < 6; k++) { const a = x + 8 + hash(i + k * 3) * 30, b = y + 8 + hash(i * 2 + k) * 30, q = 4 + hash(k + i) * 3; poly(g, [[a - q, b], [a, b - q], [a + q, b - 1], [a + 1, b + q]], t === COAL ? '#17171b' : '#c9713d'); poly(g, [[a - q * .5, b - 1], [a, b - q], [a + q * .5, b - 2]], t === COAL ? '#4a4d57' : '#ffb98a'); }
  }
  // exit ladder
  for (const q of [0, 14]) line(g, TS * 1.5 - 7 + q, TS * 2, TS * 1.5 - 7 + q, TS * .2, 3, '#a47a4a'); for (let y = 1; y < 6; y++) line(g, TS * 1.5 - 7, TS * 2 - y * 14, TS * 1.5 + 7, TS * 2 - y * 14, 3, '#a47a4a');
  if (p.dig) { const x = p.dig.c * TS, y = p.dig.r * TS; g.strokeStyle = 'rgba(255,240,210,.85)'; g.lineWidth = 2; g.strokeRect(x + 2, y + 2, TS - 4, TS - 4); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x, y, TS, TS * p.dig.p); }
  p.paint();
  if (m.water > .02) { const y = (MH - 1 - m.water) * TS; g.fillStyle = 'rgba(52,110,140,.62)'; g.beginPath(); g.moveTo(0, MH * TS); for (let x = 0; x <= MW * TS; x += 16) g.lineTo(x, y + Math.sin(x * .05 + time * 2) * 2); g.lineTo(MW * TS, MH * TS); g.fill(); }
  g.restore();
  const lx = p.x - cam.x, ly = p.y - cam.y, l = g.createRadialGradient(lx, ly, 30, lx, ly, 235 + Math.sin(time * 9) * 4);
  l.addColorStop(0, 'rgba(255,180,90,.10)'); l.addColorStop(.45, 'rgba(20,12,8,.35)'); l.addColorStop(1, 'rgba(6,5,8,.93)'); g.fillStyle = l; g.fillRect(0, 0, w, H);
}

export function bolt(g, x0, y0, x1, y1, seed, a) {
  const path = (xa, ya, xb, yb, w, n, s) => { g.lineWidth = w; g.beginPath(); g.moveTo(xa, ya); let bx = 0, by = 0; for (let i = 1; i <= n; i++) { const u = i / n, x = lerp(xa, xb, u) + (i < n ? (hash(s + i) - .5) * 44 : 0), y = lerp(ya, yb, u); g.lineTo(x, y); if (i === (n >> 1)) { bx = x; by = y; } } g.stroke(); return [bx, by]; };
  g.strokeStyle = `rgba(190,205,255,${a * .35})`; path(x0, y0, x1, y1, 9, 12, seed); g.strokeStyle = `rgba(255,255,255,${a})`; const [bx, by] = path(x0, y0, x1, y1, 2.6, 12, seed); path(bx, by, bx + 70 * (hash(seed) - .5) * 2, by + 60, 1.3, 6, seed + 5);
}
