/** Small multiples: one line per population or reading, each on its own scale, scrubbed together. */
import { ANIMALS, ANIMAL_IDS } from '../sim/species';
import { Sample, World } from '../sim/world';
import { PLURAL } from './facts';
import { h } from './dom';

interface Series { name: string; get: (s: Sample) => number; fmt: (v: number) => string; zero: boolean; hue: string }
const cap = (s: string) => s[0].toUpperCase() + s.slice(1), int = (v: number) => String(Math.round(v));
const LIFE = '#c6d273', AIR = '#8fb8c9';
export function trends(w: World): HTMLElement {
  const list: Series[] = [...ANIMAL_IDS.map((k, i) => ({ name: cap(PLURAL[k]), get: (s: Sample) => s.n[i], fmt: int, zero: true, hue: LIFE, k })).filter((s) => w.count[s.k] || w.history.some((q) => s.get(q))), { name: 'Leaf area', get: (s) => s.plant, fmt: (v) => `${int(v)} cm²`, zero: true, hue: LIFE }, { name: 'Moss', get: (s) => s.moss, fmt: (v) => `${int(v)} mg`, zero: true, hue: LIFE }];
  const air: Series[] = [{ name: 'Temperature', get: (s) => s.temp, fmt: (v) => `${v.toFixed(0)} °C`, zero: false, hue: AIR }, { name: 'Humidity', get: (s) => s.rh * 100, fmt: (v) => `${int(v)}%`, zero: false, hue: AIR }, { name: 'Soil water', get: (s) => s.water * 100, fmt: (v) => `${int(v)}%`, zero: false, hue: AIR }, { name: 'Oxygen', get: (s) => s.o2, fmt: (v) => `${v.toFixed(1)}%`, zero: false, hue: AIR }, { name: 'Carbon dioxide', get: (s) => s.co2, fmt: (v) => (v > 9999 ? `${(v / 10000).toFixed(1)}%` : `${int(v)} ppm`), zero: false, hue: AIR }];
  const H = w.history; if (H.length < 3) return h('p.hint', null, 'The first readings arrive after a few terrarium hours. Speed time up to see them sooner.'); void ANIMALS;
  const N = Math.min(H.length, 160), data = Array.from({ length: N }, (_, i) => H[Math.round((i / (N - 1)) * (H.length - 1))]), t0 = data[0].t, t1 = data[N - 1].t || 1, when = h('p.hint', null, ''), rows: { s: Series; out: HTMLOutputElement; dot: SVGElement; bar: SVGElement; y: (v: number) => number }[] = [];
  const label = (i: number) => { when.textContent = i < 0 ? `Day ${Math.floor(t0) + 1} to day ${Math.floor(t1) + 1}. Drag across to read a moment.` : `Day ${Math.floor(data[i].t) + 1}, ${String(Math.floor((data[i].t % 1) * 24)).padStart(2, '0')}:00`; };
  const mk = (s: Series) => {
    const v = data.map(s.get), hi = Math.max(...v), lo = s.zero ? 0 : Math.min(...v), pad = s.zero ? Math.max(1, hi) * 0.08 : Math.max((hi - lo) * 0.15, hi * 0.01), a = lo - (s.zero ? 0 : pad), b = hi + pad, y = (q: number) => 36 - ((q - a) / (b - a || 1)) * 33, pts = v.map((q, i) => `${((i / (N - 1)) * 200).toFixed(1)},${y(q).toFixed(1)}`), el = h('div.tr'), svg = `<svg viewBox="0 0 200 38" preserveAspectRatio="none" role="img" aria-label="${s.name}: now ${s.fmt(v[N - 1])}, highest ${s.fmt(hi)}"><path d="M0 36.500H200" stroke="#343a2f" vector-effect="non-scaling-stroke"/>${s.zero ? `<path d="M0,36 L${pts.join(' L')} L200,36z" fill="${s.hue}" opacity=".1"/>` : ''}<polyline points="${pts.join(' ')}" fill="none" stroke="${s.hue}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/><path class="b" d="M0 0V38" stroke="#eceee4" stroke-opacity=".5" vector-effect="non-scaling-stroke" visibility="hidden"/><path class="d" d="M0 0h0" stroke="${s.hue}" stroke-width="9" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
    const out = h('output') as HTMLOutputElement, box = h('div'); box.innerHTML = svg; el.append(h('span', null, s.name), box, out); rows.push({ s, out, dot: box.querySelector('.d')!, bar: box.querySelector('.b')!, y }); return el;
  };
  const show = (i: number) => { label(i); const k = i < 0 ? N - 1 : i, x = (k / (N - 1)) * 200; for (const r of rows) { const v = r.s.get(data[k]), t = r.s.fmt(v).split(' '); r.out.replaceChildren(t[0]); if (t[1]) r.out.append(h('small', null, t[1])); r.dot.setAttribute('d', `M${x} ${r.y(v)}h0`); r.bar.setAttribute('d', `M${x} 0V38`); r.bar.setAttribute('visibility', i < 0 ? 'hidden' : 'visible'); } };
  const box: HTMLElement = h('div.trends', { tabindex: 0, 'aria-label': 'Trends. Use left and right arrows to read values.' }, h('h3.sect', null, 'Populations'), list.map(mk), h('h3.sect', null, 'Air and soil'), air.map(mk)); let at = -1;
  const move = (e: PointerEvent) => { const r = box.querySelector('svg')!.getBoundingClientRect(), f = (e.clientX - r.left) / r.width; if (f < -0.05 || f > 1.05) return; at = Math.max(0, Math.min(N - 1, Math.round(f * (N - 1)))); show(at); };
  box.addEventListener('pointermove', move); box.addEventListener('pointerdown', move); box.addEventListener('pointerleave', () => { at = -1; show(-1); }); box.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); at = Math.max(0, Math.min(N - 1, (at < 0 ? N - 1 : at) + (e.key === 'ArrowLeft' ? -1 : 1))); show(at); });
  show(-1); return h('div', null, when, box);
}
