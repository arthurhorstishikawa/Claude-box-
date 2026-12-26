#!/usr/bin/env python3
"""Bakes every tileable material used by Terrarium.

The ground materials are built the way real ground is: thousands of individual grains,
crumbs, fibres and chips are dropped into a z-buffer with their own shape and colour.
Output: public/textures/<name>_c.webp (sRGB colour)
        public/textures/<name>_n.webp (R,G = tangent normal xy, B = height)

Usage: pip install numpy scipy pillow numba; python3 tools/bake_textures.py [name ...]
"""
import sys, os, math
import numpy as np
from numba import njit
from PIL import Image
from scipy import ndimage as ndi

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'textures')
os.makedirs(OUT, exist_ok=True)


def fbm(n, base, octaves, rng, gain=0.5, ridged=False, aniso=(1, 1)):
    """Tileable value-noise fbm in roughly 0..1."""
    out = np.zeros((n, n), np.float32); amp = 1.0; tot = 0.0
    for o in range(octaves):
        fy, fx = int(base * aniso[0] * 2 ** o), int(base * aniso[1] * 2 ** o)
        if max(fx, fy) > n: break
        g = rng.random((max(fy, 1), max(fx, 1))).astype(np.float32)
        yy = (np.arange(n) + .5) / n * g.shape[0]; xx = (np.arange(n) + .5) / n * g.shape[1]
        v = ndi.map_coordinates(g, np.meshgrid(yy, xx, indexing='ij'), order=3, mode='grid-wrap')
        if ridged: v = 1 - np.abs(v * 2 - 1)
        out += v * amp; tot += amp; amp *= gain
    return out / tot


@njit(cache=True)
def stamp(H, C, x, y, z, a, b, c, ang, tilt, col, lump, seed, flat):
    """z-buffer ellipsoidal grains with lumpy outlines. flat>0 makes plate-like chips."""
    n = H.shape[0]
    for i in range(len(x)):
        ca, sa = math.cos(ang[i]), math.sin(ang[i])
        r = int(max(a[i], b[i]) * 1.35) + 2
        cx, cy = int(x[i]), int(y[i])
        p1, p2, p3 = seed[i] * 6.28, seed[i] * 39.1, seed[i] * 91.7
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                u = (dx * ca + dy * sa) / a[i]; v = (-dx * sa + dy * ca) / b[i]
                th = math.atan2(v, u)
                rad = 1 + lump * (0.5 * math.sin(2 * th + p1) + 0.35 * math.sin(3 * th + p2) + 0.25 * math.sin(5 * th + p3))
                d2 = (u * u + v * v) / (rad * rad)
                if d2 >= 1: continue
                s = math.sqrt(1 - d2)
                if flat > 0: s = min(1.0, s * (1 + flat)) * (1 - 0.15 * flat)
                h = z[i] + c[i] * s + tilt[i] * u * c[i] * .5
                # facets
                h += c[i] * lump * .18 * math.sin(u * 5 + p2) * math.sin(v * 4.3 + p3)
                X, Y = (cx + dx) % n, (cy + dy) % n
                if h > H[Y, X]:
                    H[Y, X] = h
                    k = 0.82 + 0.18 * s
                    C[Y, X, 0] = col[i, 0] * k; C[Y, X, 1] = col[i, 1] * k; C[Y, X, 2] = col[i, 2] * k


@njit(cache=True)
def fibres(H, C, x, y, z, ang, length, rad, curl, col):
    n = H.shape[0]
    for i in range(len(x)):
        px, py, t = x[i], y[i], ang[i]
        steps = int(length[i])
        for s in range(steps):
            f = s / steps
            t += curl[i] * math.sin(f * 7 + i)
            px += math.cos(t); py += math.sin(t)
            rr = rad[i] * (1 - 0.6 * f); R = int(rr) + 1
            zz = z[i] + 3.0 * math.sin(f * 3.14 * (1 + i % 3))
            for dy in range(-R, R + 1):
                for dx in range(-R, R + 1):
                    d2 = (dx * dx + dy * dy) / (rr * rr + 1e-6)
                    if d2 > 1: continue
                    h = zz + rr * math.sqrt(1 - d2)
                    X, Y = int(px + dx) % n, int(py + dy) % n
                    if h > H[Y, X]:
                        H[Y, X] = h
                        k = 0.7 + 0.3 * math.sqrt(1 - d2)
                        for q in range(3): C[Y, X, q] = col[i, q] * k


def grains(H, C, rng, count, size, zr, pal, colvar=.12, lump=.25, squash=.7, flat=0., elong=(.6, 1.)):
    n = H.shape[0]
    s = size[0] * (size[1] / size[0]) ** (rng.random(count) ** 1.8)
    el = rng.uniform(*elong, count)
    pal = np.asarray(pal, np.float64)
    col = pal[rng.integers(0, len(pal), count)] * (1 + rng.normal(0, colvar, (count, 1))) * (1 + rng.normal(0, colvar * .25, (count, 3)))
    z = rng.uniform(*zr, count); order = np.argsort(z)
    stamp(H, C, rng.uniform(0, n, count), rng.uniform(0, n, count), z, s, s * el, s * squash, rng.uniform(0, 6.283, count),
          rng.normal(0, .5, count), np.clip(col, 0, 1), lump, rng.random(count), flat)


def normal(H, strength):
    gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) * .5 * strength
    gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) * .5 * strength
    l = 1 / np.sqrt(gx * gx + gy * gy + 1)
    return -gx * l, gy * l     # +y up in texture space (images are flipped on load)


def cavity(H, radii=(3, 9, 27)):
    """Multi-scale occlusion estimate from the height field."""
    ao = np.ones_like(H)
    for r in radii:
        d = ndi.gaussian_filter(H, r, mode='wrap') - H
        ao *= 1 / (1 + np.maximum(d, 0) / (r * .55))
    return ao


def save(name, C, H, strength=1., ao=True, aopow=1., size=None, q=90, norm_blur=0.):
    H = H.astype(np.float32)
    if ao: C = C * (cavity(H) ** aopow)[..., None]
    nx, ny = normal(ndi.gaussian_filter(H, norm_blur, mode='wrap') if norm_blur else H, strength)
    lo, hi = np.percentile(H, .5), np.percentile(H, 99.5)
    h = np.clip((H - lo) / (hi - lo + 1e-6), 0, 1)
    N = np.stack([nx * .5 + .5, ny * .5 + .5, h], -1)
    for suf, A, qq in (('c', C, q), ('n', N, 92)):
        im = Image.fromarray((np.clip(A, 0, 1) * 255 + .5).astype(np.uint8))
        if size: im = im.resize((size, size), Image.LANCZOS)
        im.save(f'{OUT}/{name}_{suf}.webp', quality=qq, method=6)
    print(name, [os.path.getsize(f'{OUT}/{name}_{s}.webp') // 1024 for s in 'cn'], 'KB')


# Colours below are sRGB values, picked from what the material looks like in photographs.
def soil():
    rng = np.random.default_rng(3); n = 1024
    H = (fbm(n, 4, 5, rng) * 26 - 40).astype(np.float64); C = np.zeros((n, n, 3)); C[:] = (.09, .065, .05)
    dark = [(.17, .12, .09), (.21, .15, .11), (.14, .10, .08), (.25, .18, .13), (.19, .14, .11)]
    grains(H, C, rng, 26000, (2, 9), (-34, -6), dark, .16, .3)
    grains(H, C, rng, 5200, (6, 22), (-26, 2), dark, .15, .34)
    grains(H, C, rng, 420, (16, 36), (-24, -2), dark, .12, .36)
    # bark chips, sand grains, perlite
    grains(H, C, rng, 420, (7, 26), (-12, 6), [(.30, .19, .12), (.36, .24, .15), (.22, .14, .1)], .15, .3, .22, 1.2, (.25, .55))
    grains(H, C, rng, 1500, (1.5, 4), (-14, 4), [(.55, .47, .37), (.45, .37, .29), (.62, .56, .48)], .12, .2)
    grains(H, C, rng, 26, (6, 13), (-10, 2), [(.72, .69, .63)], .06, .4)
    k = 260
    fibres(H, C, rng.uniform(0, n, k), rng.uniform(0, n, k), rng.uniform(-8, 6, k), rng.uniform(0, 6.28, k), rng.uniform(30, 170, k),
           rng.uniform(.8, 2.4, k), rng.normal(0, .05, k), np.array([(.34, .24, .16), (.42, .31, .2), (.25, .17, .12)])[rng.integers(0, 3, k)])
    grains(H, C, rng, 9000, (1, 2.6), (-20, 6), dark, .3, .2)
    C *= (.86 + .28 * fbm(n, 3, 4, rng))[..., None]
    save('soil', C, H, .5, aopow=.8, norm_blur=.7)


def sand():
    rng = np.random.default_rng(5); n = 1024
    H = (fbm(n, 3, 3, rng) * 14 - 30).astype(np.float64); C = np.zeros((n, n, 3)); C[:] = (.42, .33, .24)
    pal = [(.80, .69, .53), (.74, .61, .45), (.85, .77, .64), (.68, .54, .40), (.78, .66, .52), (.88, .83, .74), (.60, .46, .35)]
    grains(H, C, rng, 34000, (3, 6.5), (-24, -4), pal, .08, .22, .8, .2, (.65, 1))
    grains(H, C, rng, 2600, (5, 10), (-18, 0), pal, .08, .26, .8, .2)
    grains(H, C, rng, 900, (3, 6), (-10, 0), [(.33, .27, .24), (.45, .33, .28), (.26, .24, .23)], .12, .25)
    save('sand', C, H, .55, aopow=.55, norm_blur=.6)


def gravel():
    rng = np.random.default_rng(8); n = 1024
    H = np.full((n, n), -90.); C = np.zeros((n, n, 3)); C[:] = (.08, .07, .06)
    pal = [(.47, .45, .42), (.56, .52, .46), (.38, .37, .36), (.62, .57, .50), (.50, .42, .35), (.33, .32, .32), (.66, .63, .58)]
    grains(H, C, rng, 2400, (14, 34), (-70, -36), pal, .09, .18, .75, .15, (.65, 1))
    grains(H, C, rng, 520, (24, 48), (-50, -14), pal, .09, .16, .72, .15, (.65, 1))
    grain = fbm(n, 48, 4, rng, .7); veins = fbm(n, 6, 5, rng, .55, True)
    C *= (.78 + .44 * grain)[..., None] * (1 + .25 * (veins > .82))[..., None]
    H += (grain - .5) * 3
    save('gravel', C, H, .5, aopow=.9, norm_blur=1.)


def rock():
    rng = np.random.default_rng(13); n = 1024
    a = fbm(n, 3, 8, rng, .55); r = fbm(n, 3, 7, rng, .55, True); warp = fbm(n, 4, 4, rng)
    yy, xx = np.mgrid[0:n, 0:n]
    r = ndi.map_coordinates(r, [(yy + warp * 160) % n, (xx + a * 160) % n], order=1, mode='grid-wrap')
    crack = np.clip((r - .8) * 9, 0, 1)
    pits = fbm(n, 90, 3, rng, .7)
    H = a * 90 - crack * 11 + (pits - .5) * 9 - np.clip(pits - .62, 0, 1) * 30
    base = np.array([.44, .425, .40]); warm = np.array([.52, .455, .37]); dark = np.array([.27, .265, .26])
    m1 = np.clip(fbm(n, 4, 6, rng, .6) * 2.4 - .8, 0, 1)[..., None]; m2 = np.clip(fbm(n, 9, 6, rng, .65) * 3 - 1.4, 0, 1)[..., None]
    C = base * (1 - m1) + warm * m1; C = C * (1 - m2 * .55) + dark * m2 * .55
    sp = rng.random((n, n)); sp = ndi.gaussian_filter(sp, .9, mode='wrap'); sp = (sp - sp.mean()) / sp.std()
    C *= (1 + .10 * sp)[..., None]; C *= (1 - .5 * crack)[..., None]
    # crustose lichen: pale green-grey rosettes with darker centres
    L = np.zeros((n, n)); edge = fbm(n, 24, 4, rng, .6)
    for _ in range(26):
        cx, cy, R = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(14, 62)
        dx = (xx - cx + n / 2) % n - n / 2; dy = (yy - cy + n / 2) % n - n / 2
        d = np.hypot(dx, dy) / R + (edge - .5) * 1.1
        L = np.maximum(L, np.clip((1 - d) * 7, 0, 1) * (.55 + .45 * np.clip(d, 0, 1)))
    lc = np.array([.60, .635, .53]) * (.8 + .4 * pits)[..., None]
    C = C * (1 - L[..., None] * .8) + lc * L[..., None] * .8; H += L * 3.5
    save('rock', C, H, .42, aopow=.6, norm_blur=.8)


def bark():
    rng = np.random.default_rng(21); n = 1024
    yy, xx = np.mgrid[0:n, 0:n]
    warp = fbm(n, 3, 5, rng) * 90
    a = fbm(n, 6, 6, rng, .55, True, (1, 3)); a = ndi.map_coordinates(a, [yy, (xx + warp) % n], order=1, mode='grid-wrap')
    plates = np.clip((.80 - a) * 5, 0, 1) ** .7
    fine = fbm(n, 12, 6, rng, .65, False, (1, 5)); flake = fbm(n, 5, 5, rng, .5, False, (3, 1))
    H = plates * 34 + fine * 20 + np.floor(flake * 7) * 1.6
    c1, c2, c3 = np.array([.13, .09, .065]), np.array([.40, .30, .22]), np.array([.50, .43, .36])
    t = np.clip(plates * .75 + (fine - .5) * .9, 0, 1)[..., None]; C = c1 * (1 - t) + c2 * t
    g = np.clip(flake * 3 - 1.4, 0, 1)[..., None] * plates[..., None] * .6; C = C * (1 - g) + c3 * g
    gr = np.clip(fbm(n, 5, 5, rng, .6) * 4 - 2.4, 0, 1)[..., None] * .35; C = C * (1 - gr) + np.array([.30, .34, .18]) * gr
    save('bark', C, H, .55, aopow=1., norm_blur=.8)


def wood():
    rng = np.random.default_rng(31); n = 1024
    yy, xx = np.mgrid[0:n, 0:n] / n
    warp = fbm(n, 2, 3, rng, .45, False, (1, 2)); plank = np.floor(yy * 4).astype(int); loc = (yy * 4) % 1
    C = np.zeros((n, n, 3)); H = np.zeros((n, n))
    for p in range(4):
        m = plank == p; off = rng.uniform(0, 5); cx = rng.uniform(.2, .8)
        rings = np.sin(((loc - .5) * 2.2 + warp * 1.5 + off + np.cos((xx - cx) * 6.283) * .16) * 13.)
        rings = (rings * .5 + .5) ** 2.2
        tone = rng.uniform(.86, 1.1)
        c = np.array([.42, .275, .17]) * (1 - rings[..., None]) + np.array([.315, .195, .12]) * rings[..., None]
        C[m] = (c * tone)[m]; H[m] = (-rings * 3)[m]
    fib = fbm(n, 4, 7, rng, .7, False, (34, 1)); pore = (fbm(n, 5, 5, rng, .75, False, (50, 1)) > .66)
    C *= (.72 + .56 * fib)[..., None]; C *= (1 - .38 * pore)[..., None]; H += fib * 7 - pore * 5
    gap = np.minimum(loc, 1 - loc) * n / 4; g = np.clip(gap / 3.5, 0, 1); C *= (.25 + .75 * g)[..., None]; H -= (1 - g) * 16
    save('wood', C, H, .4, ao=False, norm_blur=.8)


def drops():
    """Condensation: R,G normal, B height; colour file holds the per-drop threshold (drops grow as it is passed)."""
    rng = np.random.default_rng(41); n = 1024
    T = np.ones((n, n)); H = np.zeros((n, n))
    pts = []
    for R0, R1, cnt in ((22, 34, 34), (11, 20, 200), (5, 9, 900), (2.2, 4, 4200)):
        for _ in range(cnt):
            x, y, r = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(R0, R1)
            if any(min(abs(x - a), n - abs(x - a)) ** 2 + min(abs(y - b), n - abs(y - b)) ** 2 < (r + c) ** 2 * .92 for a, b, c in pts[-1200:]): continue
            pts.append((x, y, r))
            R = int(r * 1.25) + 1; dy, dx = np.mgrid[-R:R + 1, -R:R + 1]
            k = rng.uniform(1, 1.18); w = 1 + .1 * np.sin(np.arctan2(dy, dx) * 2 + rng.uniform(0, 6))
            d2 = ((dx * w) ** 2 + (dy / k) ** 2) / r ** 2; m = d2 < 1
            X, Y = (int(x) + dx) % n, (int(y) + dy) % n
            h = np.where(m, np.sqrt(np.clip(1 - d2, 0, 1)) * r * .6, 0); up = h > H[Y, X]
            t = np.clip(.12 + .75 * (r / 34) ** .55 + rng.uniform(-.1, .1), .04, .97)
            H[Y, X] = np.where(up, h, H[Y, X]); T[Y, X] = np.where(up, t, T[Y, X])
    save('drops', np.repeat(T[..., None], 3, -1), H, 1., ao=False, size=512, norm_blur=.6)


def skin():
    """Snail / slug skin: polygonal tubercles separated by grooves."""
    rng = np.random.default_rng(51); n = 512; k = 420
    P = rng.random((k, 2)) * n
    yy, xx = np.mgrid[0:n, 0:n]; d1 = np.full((n, n), 1e9); d2 = d1.copy()
    for x, y in P:
        dx = np.abs(xx - x); dx = np.minimum(dx, n - dx) * 1.25; dy = np.abs(yy - y); dy = np.minimum(dy, n - dy)
        d = np.hypot(dx, dy); d2 = np.where(d < d1, d1, np.minimum(d2, d)); d1 = np.minimum(d1, d)
    e = np.clip((d2 - d1) / 9, 0, 1); H = np.sqrt(e) * 9 + fbm(n, 16, 4, rng) * 3
    C = np.repeat((.55 + .45 * e)[..., None], 3, -1) * (.9 + .2 * fbm(n, 8, 4, rng))[..., None]
    save('skin', C, H, .6, ao=False, norm_blur=1.)


def cuticle():
    """Arthropod cuticle: fine overlapping scales, pits and scratches."""
    rng = np.random.default_rng(61); n = 512
    H = np.zeros((n, n)); C = np.ones((n, n, 3)) * .5
    grains(H, C, rng, 5200, (4, 9), (0, 5), [(.8, .8, .8), (.7, .7, .7), (.9, .9, .9)], .06, .1, .25, 1., (.8, 1))
    pits = fbm(n, 60, 2, rng) ; H -= np.clip(pits - .72, 0, 1) * 18
    C *= (.8 + .4 * fbm(n, 10, 5, rng))[..., None]
    save('cuticle', C, H, .5, ao=False, norm_blur=1.)


# ---- leaves: u runs base->tip, v across the blade (midrib at .5) ----
def leafbase(n=512):
    v, u = np.mgrid[0:n, 0:n] / (n - 1.); return u, v * 2 - 1


def veins(u, v, count, angle, width, wob, rng, curve=.35, net=26):
    """Distance-based venation: midrib, curved laterals and a fine reticulate network."""
    a = np.abs(v); s = np.sign(v)
    mid = np.exp(-(a / (width * 1.7 * (1.15 - u * .8))) ** 2)
    ph = (u - a * angle - a * a * curve + wob * .02 + s * .018) * count
    f = np.abs(ph - np.round(ph)); taper = np.clip(1.1 - a, .15, 1)
    lat = np.exp(-(f / (width * count * .55 * taper)) ** 2) * (a < .97)
    k = (rng.random((net * net, 2))); d1 = np.full(u.shape, 9.); d2 = d1.copy()
    vv = v * .5 + .5
    for i, (px, py) in enumerate(k):
        d = np.hypot(u - px, vv - py); d2 = np.where(d < d1, d1, np.minimum(d2, d)); d1 = np.minimum(d1, d)
    e = np.clip((d2 - d1) * net * 2.4, 0, 1)
    return mid, lat, 1 - e


def leaf(name, seed, base, base2, veinc, count, angle, width, relief, spots=None, vein_mix=(.7, .5, .15), quilt=1.):
    rng = np.random.default_rng(seed); u, v = leafbase(); n = u.shape[0]
    wob = (fbm(n, 4, 3, rng) - .5) * 2
    mid, lat, net = veins(u, v, count, angle, width, wob, rng)
    blot = fbm(n, 5, 6, rng, .6)[..., None]
    C = np.array(base) * (1 - blot) + np.array(base2) * blot
    C = C * (.9 + .2 * fbm(n, 70, 3, rng, .7))[..., None]
    w = np.clip(np.maximum.reduce([mid * vein_mix[0], lat * vein_mix[1], net ** 3 * vein_mix[2]]), 0, 1)[..., None]
    C = C * (1 - w) + np.array(veinc) * w
    edge = np.clip((np.abs(v) - .9) * 8, 0, 1)[..., None]; C *= 1 - edge * .18
    H = -(mid * 9 + lat * 6) * relief + (1 - net) * 2.6 * quilt * relief + fbm(n, 60, 3, rng) * 1.6
    if spots:
        sp = np.clip(fbm(n, 14, 5, rng, .65) * 5 - spots[1], 0, 1)[..., None]; C = C * (1 - sp) + np.array(spots[0]) * sp
    save(name, C, H, .55, ao=False, norm_blur=1.1)


def leaves():
    leaf('fittonia', 71, (.115, .25, .10), (.17, .33, .12), (.86, .74, .74), 9, .42, .017, 1.3, vein_mix=(.95, .9, .62), quilt=1.6)
    leaf('soft', 72, (.24, .43, .11), (.33, .52, .15), (.52, .66, .30), 11, .5, .012, .7)
    leaf('fern', 73, (.17, .35, .09), (.26, .46, .13), (.36, .50, .20), 9, .55, .02, .9, vein_mix=(.6, .4, 0.))
    leaf('peperomia', 74, (.10, .24, .10), (.15, .31, .13), (.40, .54, .33), 5, .35, .02, .7, vein_mix=(.8, .5, .02), quilt=.3)
    leaf('dead', 75, (.40, .245, .125), (.56, .37, .20), (.25, .14, .075), 12, .5, .012, 1.6, ((.20, .12, .075), 2.7), vein_mix=(.8, .65, .3), quilt=1.6)
    leaf('blade', 76, (.21, .37, .09), (.30, .47, .13), (.42, .57, .22), 1, .0, .03, .7, vein_mix=(.6, 0, 0), quilt=.2)


ALL = dict(soil=soil, sand=sand, gravel=gravel, rock=rock, bark=bark, wood=wood, drops=drops, skin=skin, cuticle=cuticle, leaves=leaves)
if __name__ == '__main__':
    for k in (sys.argv[1:] or ALL): ALL[k]()
