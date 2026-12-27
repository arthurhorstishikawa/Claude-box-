/** Orbit, pan and zoom by touch, mouse or wheel, with inertia; can follow a moving target. */
import * as THREE from 'three';
import { clamp } from '../sim/rng';

export class CameraRig {
  cam = new THREE.PerspectiveCamera(28, 1, 0.5, 1800); target = new THREE.Vector3(0, 7, 0); yaw = 0.35; pitch = 0.2; dist = 62;
  private goal = { yaw: 0.35, pitch: 0.2, dist: 62, t: new THREE.Vector3(0, 7, 0) }; private vy = 0; private vp = 0;
  follow: (() => THREE.Vector3 | null) | null = null; bounds = { r: 12, h: 20, min: 3.2, max: 110, floor: -0.2 }; idle = 0;
  onTap: (x: number, y: number) => void = () => {}; onHold: (x: number, y: number) => void = () => {}; onDrag: ((x: number, y: number, phase: 'start' | 'move' | 'end') => void) | null = null; onUserPan: () => void = () => {}; onCut: () => void = () => {};
  private pts = new Map<number, { x: number; y: number }>(); private start = { x: 0, y: 0, t: 0, moved: false, hold: 0 };
  constructor(private el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId); this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); this.idle = 0; this.vy = this.vp = 0;
      if (this.pts.size === 1) { this.start = { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false, hold: window.setTimeout(() => { const s = this.start; /* a late frame must not turn a tap into a hold: let any waiting lift arrive first */ s.hold = window.setTimeout(() => { if (this.start === s && !s.moved && this.pts.size === 1 && !this.onDrag) { s.moved = true; this.onHold(e.clientX, e.clientY); } }, 40); }, 520) }; this.onDrag?.(e.clientX, e.clientY, 'start'); } else { this.start.moved = true; clearTimeout(this.start.hold); if (this.pts.size === 2) this.onDrag?.(e.clientX, e.clientY, 'end'); }
    });
    el.addEventListener('pointermove', (e) => {
      const p = this.pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; this.idle = 0;
      if (this.pts.size === 1) {
        if (Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) > 7) { this.start.moved = true; clearTimeout(this.start.hold); }
        if (this.onDrag && !(e.buttons & 2)) this.onDrag(e.clientX, e.clientY, 'move'); else if (e.buttons & 2 || e.shiftKey) this.pan(dx, dy); else if (this.start.moved) { this.vy = -dx * 0.0052; this.vp = dy * 0.0042; this.goal.yaw += this.vy; this.goal.pitch += this.vp; }
      } else if (this.pts.size === 2) {
        const o = [...this.pts.entries()].find(([k]) => k !== e.pointerId)![1], d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y); if (d1 > 8) this.goal.dist *= Math.pow(d0 / d1, 1.15); this.pan(dx / 2, dy / 2);
      }
      p.x = e.clientX; p.y = e.clientY;
    });
    const up = (e: PointerEvent) => { if (!this.pts.delete(e.pointerId)) return; clearTimeout(this.start.hold); if (this.pts.size === 0) { this.onDrag?.(e.clientX, e.clientY, 'end'); if (!this.start.moved && e.timeStamp - this.start.t < 520 && e.type === 'pointerup') this.onTap(e.clientX, e.clientY); } };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => { e.preventDefault(); this.idle = 0; this.goal.dist *= Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0011)); }, { passive: false });
  }
  private pan(dx: number, dy: number) { this.onUserPan(); const k = (this.dist * Math.tan((this.cam.fov * Math.PI) / 360) * 2) / this.el.clientHeight, c = Math.cos(this.yaw), s = Math.sin(this.yaw); this.goal.t.x += -dx * k * c - dy * k * s * Math.sin(this.pitch); this.goal.t.z += dx * k * s - dy * k * c * Math.sin(this.pitch); this.goal.t.y += dy * k * Math.cos(this.pitch); }
  private wide = 1.22;
  frame(r: number, h: number, soil: number, wide = 1.22) { this.wide = wide; this.bounds = { r, h, min: 3.2, max: Math.max(r, h) * 6.5, floor: -0.3 }; this.goal.t.set(0, Math.max(soil + 1.5, h * 0.42), 0); this.fit(); }
  fit() { const v = (this.cam.fov * Math.PI) / 360, a = Math.min(1, this.cam.aspect * 1.02); this.goal.dist = clamp(Math.max((this.bounds.h * 0.68) / Math.tan(v), (this.bounds.r * this.wide) / (Math.tan(v) * a) * (this.cam.aspect < 1.1 ? 1 : 0.9)), 10, this.bounds.max); this.goal.pitch = 0.17; }
  look(t: THREE.Vector3, dist: number, yaw = this.goal.yaw, pitch = this.goal.pitch, snap = false) { if (snap) this.onCut(); this.goal.t.copy(t); this.goal.dist = dist; this.goal.yaw = yaw; this.goal.pitch = pitch; if (snap) { this.target.copy(t); this.dist = dist; this.yaw = yaw; this.pitch = pitch; } }
  /** Runs \`f\` with the whole container in frame, then puts the camera back. */
  overview(f: () => void) { const g = this.goal, s = { yaw: this.yaw, pitch: this.pitch, dist: this.dist, t: this.target.clone(), sh: { ...this.sh }, to: this.shift, g: { ...g, t: g.t.clone() } }, fo = this.follow; this.follow = null; g.t.set(0, this.bounds.h * 0.44, 0); g.yaw = 0.35; this.shift = { x: 0, y: 0 }; this.fit(); this.update(100); f(); this.follow = fo; this.yaw = s.yaw; this.pitch = s.pitch; this.dist = s.dist; this.target.copy(s.t); this.sh = s.sh; this.shift = s.to; Object.assign(g, { yaw: s.g.yaw, pitch: s.g.pitch, dist: s.g.dist }); g.t.copy(s.g.t); this.update(0); }
  /** Slides the picture on the sensor, in screen fractions, so a panel does not cover the subject. */
  shift = { x: 0, y: 0 }; private sh = { x: 0, y: 0 };
  zoomTo(d: number) { this.goal.dist = d; }
  resize(w: number, h: number) { this.cam.aspect = w / h; this.cam.fov = w < h ? 34 : 28; this.cam.updateProjectionMatrix(); }
  update(dt: number) {
    const g = this.goal, b = this.bounds; this.idle += dt; if (!this.pts.size) { g.yaw += this.vy; g.pitch += this.vp; const f = Math.exp(-dt * 5); this.vy *= f; this.vp *= f; }
    const f = this.follow?.(); if (f) g.t.lerp(f, 1 - Math.exp(-dt * 6));
    g.pitch = clamp(g.pitch, -0.12, 1.45); g.dist = clamp(g.dist, b.min, b.max); const m = Math.hypot(g.t.x, g.t.z); if (m > b.r * 1.1) { g.t.x *= (b.r * 1.1) / m; g.t.z *= (b.r * 1.1) / m; } g.t.y = clamp(g.t.y, 0, b.h);
    const k = 1 - Math.exp(-dt * 9); this.yaw += (g.yaw - this.yaw) * k; this.pitch += (g.pitch - this.pitch) * k; this.dist *= Math.pow(g.dist / this.dist, k); this.target.lerp(g.t, k);
    const c = this.cam, cp = Math.cos(this.pitch); c.position.set(this.target.x + Math.sin(this.yaw) * cp * this.dist, Math.max(b.floor, this.target.y + Math.sin(this.pitch) * this.dist), this.target.z + Math.cos(this.yaw) * cp * this.dist); c.lookAt(this.target);
    const q = 1 - Math.exp(-dt * 10); this.sh.x += (this.shift.x - this.sh.x) * q; this.sh.y += (this.shift.y - this.sh.y) * q; c.near = clamp(this.dist * 0.08, 0.15, 3); if (Math.abs(this.sh.x) + Math.abs(this.sh.y) > 1e-4) c.setViewOffset(c.aspect, 1, this.sh.x * c.aspect, this.sh.y, c.aspect, 1); else c.clearViewOffset(); c.updateMatrixWorld();
  }
}
