/** Minimal canvas line chart (time series). */
export function drawChart(canvas: HTMLCanvasElement, t: number[], ys: { values: number[]; color: string; label: string }[], opts: { fmt?: (v: number) => string; xfmt?: (v: number) => string } = {}): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = canvas.clientWidth || 300;
  const H = canvas.clientHeight || 120;
  if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
    canvas.width = W * dpr;
    canvas.height = H * dpr;
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (t.length < 2) {
    ctx.fillStyle = '#8d9bb3';
    ctx.font = '11px Inter, sans-serif';
    ctx.fillText('Collecting data…', 10, H / 2);
    return;
  }
  let lo = Infinity,
    hi = -Infinity;
  for (const s of ys) for (const v of s.values) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (!Number.isFinite(lo)) return;
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.08;
  lo -= pad; hi += pad;
  const t0 = t[0], t1 = t[t.length - 1];
  const L = 44, R = 8, T = 8, B = 18;
  const X = (x: number) => L + ((x - t0) / Math.max(t1 - t0, 1e-9)) * (W - L - R);
  const Y = (y: number) => T + (1 - (y - lo) / (hi - lo)) * (H - T - B);
  ctx.strokeStyle = 'rgba(140,170,220,0.15)';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#8d9bb3';
  ctx.font = '10px "JetBrains Mono", monospace';
  for (let i = 0; i <= 3; i++) {
    const v = lo + ((hi - lo) * i) / 3;
    const y = Y(v);
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(W - R, y); ctx.stroke();
    ctx.fillText(opts.fmt ? opts.fmt(v) : v.toPrecision(3), 2, y + 3);
  }
  if (opts.xfmt) {
    ctx.fillText(opts.xfmt(t0), L, H - 4);
    const s = opts.xfmt(t1);
    ctx.fillText(s, W - R - ctx.measureText(s).width, H - 4);
  }
  for (const s of ys) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < t.length; i++) {
      const v = s.values[i];
      if (!Number.isFinite(v)) { started = false; continue; }
      const x = X(t[i]), y = Y(v);
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

/**
 * A galaxy's rotation curve: circular speed against radius (line) with the measured speeds of
 * the stars around it (dots) — the classic plot that revealed dark matter.
 */
export function drawRotationCurve(canvas: HTMLCanvasElement, curve: { r: number; v: number; vBH: number }[], stars: { r: number; v: number }[], rUnit: string, halo = true): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = canvas.clientWidth || 300;
  const H = canvas.clientHeight || 130;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (curve.length < 2) return;
  const r1 = curve[curve.length - 1].r;
  let v1 = 0;
  for (const c of curve) v1 = Math.max(v1, c.v);
  for (const s of stars) if (s.r <= r1) v1 = Math.max(v1, s.v);
  v1 *= 1.15;
  const L = 34, R = 8, T = 8, B = 18;
  const X = (r: number) => L + (r / r1) * (W - L - R);
  const Y = (v: number) => T + (1 - v / v1) * (H - T - B);
  ctx.font = '10px "JetBrains Mono", monospace';
  ctx.fillStyle = '#8d9bb3';
  ctx.strokeStyle = 'rgba(140,170,220,0.15)';
  for (let i = 0; i <= 3; i++) {
    const v = (v1 * i) / 3;
    ctx.beginPath(); ctx.moveTo(L, Y(v)); ctx.lineTo(W - R, Y(v)); ctx.stroke();
    ctx.fillText(v.toFixed(0), 2, Y(v) + 3);
  }
  ctx.fillText('km/s', 2, H - 4);
  const lab = `${r1.toPrecision(2)} ${rUnit}`;
  ctx.fillText(lab, W - R - ctx.measureText(lab).width, H - 4);
  ctx.fillText('0', L, H - 4);
  const line = (key: 'v' | 'vBH', col: string, dash: number[]) => {
    ctx.strokeStyle = col;
    ctx.setLineDash(dash);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    curve.forEach((c, i) => (i ? ctx.lineTo(X(c.r), Y(Math.min(c[key], v1))) : ctx.moveTo(X(c.r), Y(Math.min(c[key], v1)))));
    ctx.stroke();
    ctx.setLineDash([]);
  };
  line('vBH', 'rgba(255,170,120,0.8)', halo ? [4, 3] : []);
  if (halo) line('v', '#8bd8ff', []);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const s of stars) if (s.r <= r1) {
    ctx.beginPath();
    ctx.arc(X(s.r), Y(Math.min(s.v, v1)), 1.8, 0, 2 * Math.PI);
    ctx.fill();
  }
  // Legend in the empty middle band, clear of the flat curve above and the Keplerian one below.
  const ly = Y(v1 * 0.55);
  ctx.fillStyle = 'rgba(255,170,120,0.9)';
  if (!halo) {
    ctx.fillText('— black hole only', W - R - 110, ly);
    return;
  }
  ctx.fillStyle = '#8bd8ff';
  ctx.fillText('— with halo', W - R - 110, ly);
  ctx.fillStyle = 'rgba(255,170,120,0.9)';
  ctx.fillText('-- black hole only', W - R - 110, ly + 13);
}
