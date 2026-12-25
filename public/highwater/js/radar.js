// The radar's screen: where rain, hail and snow really are around the valley at this moment, and where they are going.
import { SYS } from './weather.js';
import { bearing } from './storms.js';
import { hash2, lerp, smooth } from './util.js';

/** How far it sees, in paces from the middle of the valley. */
export const RANGE = 300;
const noise = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j); return lerp(lerp(hash2(i, j, s), hash2(i + 1, j, s), u), lerp(hash2(i, j + 1, s), hash2(i + 1, j + 1, s), u), v); };
const BROAD = { rain: 0.34, deluge: 0.62, snow: 0.3, blizzard: 0.5, icestorm: 0.42, gale: 0.24 };

/** Everything in range now, ready to be asked about any spot. */
export function echoes(W, t) {
  const L = []; for (const s of W.systems) {
    if (s.ghost) continue; const x = Math.cos(s.dir), z = Math.sin(s.dir), id = s.id || 1;
    if (s.type === 'squall') { const a = (t - s.t0 - 0.05 * s.dur) * 620; if (a > -RANGE - 60 && a < RANGE + 90) L.push({ s, x, z, a, far: Math.max(0, -a), at: (f, g) => { const d = a + 7 * Math.sin(g * 0.05 + id) - f; return d < -5 ? 0 : (d < 16 ? smooth(-5, 3, d) * (0.62 + 0.38 * s.power) : 0.4 * smooth(110, 16, d)) * smooth(260, 190, Math.abs(g)) * (0.72 + 0.4 * noise(f * 0.09, g * 0.09, id)); } }); continue; }
    if (BROAD[s.type]) { const a = (t - s.t0) * 700, back = a - s.dur * 700; if (a > -RANGE && back < RANGE) L.push({ s, x, z, a, snow: s.type === 'snow' || s.type === 'blizzard', far: Math.max(0, -a), at: (f, g) => (f > a || f < back ? 0 : BROAD[s.type] * (0.6 + 0.6 * s.power) * smooth(0, 40, Math.min(a - f, f - back)) * (0.25 + 1.1 * noise((f - a) * 0.035, g * 0.035, id)) * smooth(330, 200, Math.abs(g))) }); }
  }
  for (const c of W.cellsAt(t)) {
    const s = c.sys, x = Math.cos(s.dir), z = Math.sin(s.dir), far = Math.max(0, Math.hypot(c.x - 64, c.z - 64) - 64), R = c.rad, spots = c.form === 'super' ? [[c.rain, 0.62, 0.78], [c.hail, 0.3, 1.05], [c.base, 0.17, 0.75]] : [[c, 0.6, 0.55 + 0.35 * c.k * s.power]]; if (far > RANGE + 60) continue;
    L.push({ s, x, z, cell: c, a: (64 - c.x) * -x + (64 - c.z) * -z, far, spot: (px, pz) => { let v = 0; for (const [o, r, k] of spots) { const d = ((px - o.x) ** 2 + (pz - o.z) ** 2) / (R * r) ** 2; if (d < 6) v = Math.max(v, k * Math.exp(-d)); } return v; } });
  }
  return L;
}
/** How strong the echo is at a spot, 0 to about 1.1, and whether it is snow. */
export function echoAt(L, x, z) { let v = 0, snow = false; const dx = x - 64, dz = z - 64; for (const e of L) { const q = e.spot ? e.spot(x, z) : e.at(dx * e.x + dz * e.z, dz * e.x - dx * e.z); if (q > v) { v = q; snow = !!e.snow; } } return [v, snow]; }
const HUES = [[0.12, '#2e6f6a'], [0.22, '#3f9a5a'], [0.34, '#6cc04f'], [0.46, '#e6d34a'], [0.6, '#ee9436'], [0.76, '#dd4433'], [0.95, '#c044b8']], SNOW = [[0.1, '#4d7596'], [0.2, '#86b3cf'], [0.34, '#cfe6f1']];
export const hue = (v, snow) => { let c = ''; for (const [k, h] of snow ? SNOW : HUES) if (v >= k) c = h; return c; };

/** What a watcher at the screen would say. One line for each storm, nearest first. */
export function readout(W, t) {
  const seen = new Map(); for (const e of echoes(W, t)) { const o = seen.get(e.s); if (!o || e.far < o.far) seen.set(e.s, e); }
  return [...seen.values()].sort((a, b) => a.far - b.far).slice(0, 4).map(e => { const s = e.s, on = s.t0 <= t && s.t0 + s.dur > t, gone = s.t0 + s.dur <= t, h = Math.max(1, Math.round((s.t0 - t) * 24)), from = bearing(-Math.cos(s.dir), -Math.sin(s.dir)); return { s, on, gone, text: `<b>${SYS[s.type].name}</b> ${gone ? 'has gone by, and is moving off' : on ? 'is over the valley' : `from the ${from}, here in about ${h} hour${h > 1 ? 's' : ''}`}` }; });
}

/** Draw the screen into a square of side `S`. */
export function paint(x, S, W, t) {
  const L = echoes(W, t), n = 75, q = S / n, mid = S / 2, k = RANGE / mid; x.fillStyle = '#07191a'; x.fillRect(0, 0, S, S); x.save(); x.beginPath(); x.arc(mid, mid, mid - 1, 0, 6.2832); x.clip(); x.fillStyle = '#0c2624'; x.fillRect(0, 0, S, S);
  if (L.length) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const [v, snow] = echoAt(L, ((i + 0.5) * q - mid) * k + 64, ((j + 0.5) * q - mid) * k + 64), c = hue(v, snow); if (c) { x.fillStyle = c; x.fillRect(i * q, j * q, q + 0.5, q + 0.5); } }
  x.strokeStyle = 'rgba(170,220,205,.28)'; x.lineWidth = 1; for (const r of [1 / 3, 2 / 3, 1]) { x.beginPath(); x.arc(mid, mid, (mid - 1) * r, 0, 6.2832); x.stroke(); } x.beginPath(); x.moveTo(mid, 0); x.lineTo(mid, S); x.moveTo(0, mid); x.lineTo(S, mid); x.stroke();
  const w = 128 / k; x.strokeStyle = '#f3efe2'; x.lineWidth = 2; x.strokeRect(mid - w / 2, mid - w / 2, w, w); // the valley
  const done = new Set(); for (const e of L) { if (done.has(e.s)) continue; done.add(e.s); let px = e.cell ? (e.cell.x - 64) / k : e.x * e.a / k, pz = e.cell ? (e.cell.z - 64) / k : e.z * e.a / k; const l = Math.hypot(px, pz); if (l > mid * 0.88) { px *= mid * 0.88 / l; pz *= mid * 0.88 / l; } if (l < w * 0.4) continue; const X = mid + px, Z = mid + pz, u = 15; x.strokeStyle = x.fillStyle = '#fff'; x.lineWidth = 2.5; x.beginPath(); x.moveTo(X, Z); x.lineTo(X + e.x * u, Z + e.z * u); x.stroke(); x.beginPath(); x.moveTo(X + e.x * (u + 7), Z + e.z * (u + 7)); x.lineTo(X + e.x * u - e.z * 5, Z + e.z * u + e.x * 5); x.lineTo(X + e.x * u + e.z * 5, Z + e.z * u - e.x * 5); x.fill(); }
  const T = W.twister; if (T) { x.fillStyle = '#fff'; x.beginPath(); const X = mid + (T.x - 64) / k, Z = mid + (T.z - 64) / k; x.moveTo(X, Z + 7); x.lineTo(X - 6, Z - 5); x.lineTo(X + 6, Z - 5); x.fill(); }
  x.restore(); x.fillStyle = '#d6e6de'; x.font = '600 13px "Atkinson Hyperlegible", sans-serif'; x.textAlign = 'center'; for (const [s, a, b] of [['N', mid, 15], ['S', mid, S - 5], ['W', 9, mid + 5], ['E', S - 9, mid + 5]]) x.fillText(s, a, b); return L.length;
}
