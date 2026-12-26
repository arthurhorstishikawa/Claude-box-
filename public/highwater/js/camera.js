// Taking photographs: one extra frame from a chosen spot, cut square to the plate and toned the way old prints were.
import { N } from './terrain.js';
import { clamp } from './util.js';

export const PLATE = [320, 240];
/** Tone, soft edges and a little grain. `d` is RGBA. */
export function tone(d, w, h) {
  let lo = 255,
    hi = 0;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] * 0.34 + d[i + 1] * 0.5 + d[i + 2] * 0.16;
    d[i + 3] = v; // kept here for a moment
    if (i % 64 === 0) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  const span = Math.max(40, hi - lo);
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const u = x / w - 0.5,
        q = y / h - 0.5,
        edge = 1 - 0.95 * Math.max(0, u * u + q * q - 0.16),
        k = (i * 7919) % 104729,
        v = clamp(((d[i + 3] - lo) / span) * 0.94 + 0.04 + ((k % 97) / 97 - 0.5) * 0.045) * edge;
      d[i] = 34 + v * 208;
      d[i + 1] = 24 + v * 200;
      d[i + 2] = 17 + v * 172;
      d[i + 3] = 255;
    }
  return d;
}
/** Take a picture. Without a place it is of whatever the player is looking at. Returns a JPEG, or null if it cannot be had. */
export function shoot(world, g, q) {
  const r = world.rig,
    was = { ...r },
    shake = world.shake;
  try {
    if (q) {
      const h = g.center(g.hearth);
      let x = h.x,
        z = h.z,
        yaw = r.yaw,
        dist = q.wide ? 46 : 34,
        pitch = 0.3,
        lift = q.wide ? 5 : 0;
      if (q.x !== undefined) {
        // stand on this side of it, with the village in front
        yaw = Math.atan2(h.x - q.x, h.z - q.z);
        x = clamp(h.x + (q.x - h.x) * 0.35, 6, N - 6);
        z = clamp(h.z + (q.z - h.z) * 0.35, 6, N - 6);
        lift = 8;
        pitch = 0.2;
      }
      if (q.bow) {
        const s = world.sunDir;
        yaw = Math.atan2(s.x, s.z);
        lift = 13;
        pitch = 0.16;
      }
      if (q.flood) pitch = 0.55;
      Object.assign(r, {
        x,
        z,
        tx: x,
        tz: z,
        y: g.ground(x, z) + 0.8,
        yaw,
        tyaw: yaw,
        dist,
        tdist: dist,
        pitch,
        tpitch: pitch,
        lift,
        tlift: lift,
      });
      world.shake = 0;
      world.updateCamera(1e-6);
      world.cam.updateMatrixWorld();
      world.updatePeople(g.real);
      world.r.shadowMap.needsUpdate = true;
    }
    world.draw();
    const c = world.r.domElement,
      [w, h] = PLATE,
      e = document.createElement('canvas'),
      cw = Math.min(c.width, (c.height * w) / h),
      ch = (cw * h) / w;
    e.width = w;
    e.height = h;
    const X = e.getContext('2d', { willReadFrequently: true });
    X.drawImage(c, (c.width - cw) / 2, (c.height - ch) * (q ? 0.5 : 0.42), cw, ch, 0, 0, w, h);
    const px = X.getImageData(0, 0, w, h);
    tone(px.data, w, h);
    X.putImageData(px, 0, 0);
    return e.toDataURL('image/jpeg', 0.62);
  } catch (err) {
    console.warn('The plate was spoiled', err);
    return null;
  } finally {
    if (q) {
      Object.assign(r, was);
      world.shake = shake;
      world.updateCamera(1e-6);
      world.cam.updateMatrixWorld();
      world.updatePeople(g.real);
      world.shadowDirty = true;
      world.draw();
    }
  }
}
