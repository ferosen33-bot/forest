#!/usr/bin/env python3
"""Lackbilder für Waffen, Handschuhe und Kleidung: python3 paint.py [name …] → apps/web/public/assets/paint/<name>.webp

Jedes Bild ist eine nahtlose Kachel (2048×1024) mit Farbe, Relief, Rauheit, Metall, Leuchten und Schiller (kit.Paint).
Alles selbst gezeichnet; `--schau <ordner>` legt zusätzlich eine beleuchtete Vorschau ab.
"""
import os
import sys

import numpy as np

from kit import H, U, V, W, Draw, Paint, bezier, blur, cells, curve, flat, mix, noise, normal, ramp, rgb, sample, step

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
FONT = os.path.join(ROOT, 'node_modules', '@fontsource', 'chakra-petch', 'files', 'chakra-petch-latin-700-normal.woff')  # OFL
TAU = 2 * np.pi
P = {}


def paint(f):
    P[f.__name__] = f
    return f


def hue(h, s=1.0, v=1.0):
    """Weicher Farbkreis"""
    c = 0.5 + 0.5 * np.cos(TAU * (np.asarray(h)[..., None] + np.array([0, 0.67, 0.33], np.float32)))
    return (mix(np.float32(1), c, s) * v).astype(np.float32)


def rays(a, ang, r, w):
    return np.stack([np.cos(ang) * r, np.sin(ang) * r], -1)


# ------------------------------------------------------------------ Standard


@paint
def digital():
    """Pixeltarn: vier Farben in Blöcken verschiedener Größe"""
    def block(seed, px, lo, hi):
        n = noise(seed, lo, 1.6, hi)
        s = n[px // 2 :: px, px // 2 :: px]
        return np.repeat(np.repeat(s, px, 0), px, 1)

    a, b, c, d = block(1, 32, 2, 14), block(2, 32, 3, 18), block(3, 16, 4, 30), block(4, 16, 5, 40)
    col = flat(0x32424C)
    col = mix(col, rgb(0x6E8590), a > 0.6)
    col = mix(col, rgb(0x182129), b > 0.66)
    col = mix(col, rgb(0xA9BAC0), (c > 0.8) & (a > 0.45))
    col = mix(col, rgb(0x0F6F84), d > 0.9)
    grain = noise(5, 60, 0.4)
    return Paint(col * (0.93 + 0.14 * grain[..., None]), grain, 2.2, 0.62 + 0.12 * grain, 0.05)


@paint
def knurl():
    """Rändel: eloxiertes Aluminium mit gefrästen Sechsecken, die zu einer Seite auslaufen"""
    nx, ny = 48, 28
    x, y = U * nx / 2, V * ny
    row = np.floor(y)
    q = np.stack([x, y])
    best = np.full((H, W), 9.0, np.float32)
    for j in (-1, 0, 1):
        r = row + j
        ox = np.floor(x - 0.5 * (r % 2)) + 0.5 * (r % 2) + 0.5
        for i in (-1, 0, 1):
            dx, dy = np.abs(q[0] - ox - i), np.abs(q[1] - r - 0.5) * 0.866 * nx / ny / 0.866 * 0.99
            best = np.minimum(best, np.maximum(dx, dx * 0.5 + dy * 0.866))
    cell = 1 - step(0.34, 0.47, best)
    fade = step(0.35, 0.62, noise(11, 1, 2.2, 4) * 0.6 + 0.4 * np.abs(np.sin(U * np.pi)))
    brushed = noise(12, 20, 0.8, ay=1, ax=18)
    h = -cell * fade + brushed * 0.015
    col = mix(rgb(0xC4501C), rgb(0xE8752C), brushed)
    col = mix(col, rgb(0x2A1A14), cell * fade * 0.86)
    return Paint(col, h, 9, 0.36 + 0.2 * cell * fade, 0.75)


@paint
def walnut():
    """Nussholz: gewellte Maserung, feine Poren, Seidenlack"""
    warp = (noise(21, 1, 2.4, ax=0.3, ay=1.4) - 0.5) * 0.5 + (noise(22, 3, 2.0, ax=0.2, ay=1) - 0.5) * 0.05
    r = V * 5 + warp * 6
    ring = r - np.floor(r)
    band = np.where(ring < 0.82, ring / 0.82, (1 - ring) / 0.18)
    fine = noise(23, 40, 0.7, ax=0.05, ay=1.5)
    pores = step(0.78, 0.92, noise(24, 60, 0.3, ax=0.08, ay=1.2)) * step(0.2, 0.7, band)
    t = np.clip(0.75 * band + 0.35 * (fine - 0.5) + 0.15 * (noise(25, 1, 2) - 0.5), 0, 1)
    col = ramp(t, [(0, 0x7A4A28), (0.35, 0x6B3D20), (0.7, 0x4A2815), (1, 0x2A150B)])
    col = col * (1 - 0.55 * pores[..., None])
    return Paint(col, -pores * 0.5 + fine * 0.2, 3, 0.3 + 0.22 * pores, 0.0)


@paint
def dune():
    """Düne: matter Sandlack, vom Wind geriffelt, mit dunkler Kante"""
    w = noise(31, 1, 2.4, 10) * 2.2
    ph = (V * 16 + w * 5 + 0.6 * np.sin(TAU * U)) % 1
    rip = np.where(ph < 0.75, ph / 0.75, (1 - ph) / 0.25)
    g = noise(32, 90, 0.2)
    col = ramp(np.clip(rip * 0.8 + (g - 0.5) * 0.3, 0, 1), [(0, 0x8F7550), (0.6, 0xBFA277), (1, 0xDCC49A)])
    col = mix(col, rgb(0x5B4A34), step(0.6, 0.75, noise(33, 1.5, 2.2, 12)) * 0.45)
    return Paint(col, rip * 0.7 + g * 0.12, 7, 0.78, 0.0)


@paint
def nylon():
    """Rippstopp-Gewebe für Handschuhe und Kleidung: Fäden, Verstärkungsgitter"""
    n = 96
    x, y = U * n, V * n
    over = (np.floor(x) + np.floor(y)) % 2
    fx, fy = np.sin(np.pi * (x % 1)), np.sin(np.pi * (y % 1))
    h = np.where(over > 0, fx, fy) ** 0.7
    rib = np.maximum(step(0.90, 0.98, np.abs(((U * 12) % 1) * 2 - 1)), step(0.90, 0.98, np.abs(((V * 12) % 1) * 2 - 1)))
    lum = 0.72 + 0.32 * h + 0.1 * (noise(41, 2, 1.8) - 0.5) + 0.16 * rib
    return Paint(rgb(0x5E666E) * lum[..., None], h * 0.6 + rib * 1.0, 3.2, 0.86, 0.0)


# ------------------------------------------------------------------ Selten


@paint
def twill():
    """Karbon mit Kupferfäden: Köperbindung, jeder achte Strang ist Metall"""
    n = 64
    x, y = U * n, V * n
    ix, iy = np.floor(x), np.floor(y)
    warp_top = ((ix + iy) % 4) < 2
    a, b = x % 1, y % 1
    prof = np.where(warp_top, np.sin(np.pi * a), np.sin(np.pi * b))
    along = np.where(warp_top, ((iy + b + ix) % 4) / 2, ((ix + a + iy + 2) % 4) / 2) % 1
    fibre = np.where(warp_top, noise(51, 90, 0.2, ax=2, ay=0.05), noise(52, 90, 0.2, ax=0.05, ay=2))
    sheen = np.sin(np.pi * along) ** 0.8
    copper = np.where(warp_top, ix % 8 == 3, iy % 8 == 3)
    base = np.where(warp_top, 0.13, 0.055) + 0.10 * sheen * prof + 0.05 * (fibre - 0.5)
    col = base[..., None] * np.array([1.0, 1.04, 1.1], np.float32)
    cu = ramp(np.clip(0.25 + 0.6 * sheen * prof + 0.25 * (fibre - 0.5), 0, 1), [(0, 0x5A2412), (0.5, 0xB8602F), (1, 0xF0A878)])
    col = mix(col, cu, copper)
    return Paint(col, prof * 0.8 + sheen * 0.3, 4.5, np.where(copper, 0.28, 0.24), np.where(copper, 0.95, 0.15))


@paint
def temper():
    """Anlassfarben: Stahl, der beim Erhitzen Gold, Purpur und Blau anläuft"""
    t = noise(61, 1, 2.3, 24) * 0.75 + 0.25 * (0.5 + 0.5 * np.sin(TAU * (U * 0.5 + 0.12 * np.sin(TAU * V))))
    br = noise(62, 30, 0.5, ax=0.06, ay=1.2)
    col = ramp(np.clip(t + (br - 0.5) * 0.06, 0, 1), [(0, 0xA9A79E), (0.22, 0xD8B55C), (0.36, 0xC97A38), (0.47, 0x9A3A6A), (0.58, 0x4D3AA8), (0.7, 0x2368C8), (0.84, 0x3FB3C9), (1, 0xB4C4C0)])
    r = np.random.default_rng(63)
    sc = Draw()
    for _ in range(260):
        x, y, a, L = r.random() * 2, r.random(), r.normal(0, 0.25), r.random() ** 2 * 0.25 + 0.02
        sc.line([(x, y), (x + np.cos(a) * L, y + np.sin(a) * L)], 0.0006, int(90 + 150 * r.random()))
    s = sc.get()
    return Paint(col * (0.86 + 0.28 * br[..., None]) + s[..., None] * 0.12, br * 0.1 - s * 0.35, 4, 0.2 + 0.16 * br + 0.2 * s, 0.96)


@paint
def seigaiha():
    """Wellenschlag: überlappende Bögen in Indigo mit Goldrand"""
    n = 12  # Schuppen je Kachelhöhe
    R = 1 / n
    col, h = flat(0x0E1B3E), np.zeros((H, W), np.float32)
    done = np.zeros((H, W), bool)
    gold = np.zeros((H, W), np.float32)
    r = np.random.default_rng(71)
    val = r.random((2 * n, n))
    # untere Reihen liegen oben
    for k in range(2, -4, -1):
        row = np.floor(V * 2 * n) + k
        for side in (0, 1):
            off = (row % 2) * R
            cx = (np.floor((U - off) / (2 * R)) + side) * 2 * R + off
            d = np.hypot(U - cx, V - (row + 1) * R / 2) / R
            m = (d < 1) & ~done
            ix, iy = np.round((cx - off) / (2 * R)).astype(int) % n, row.astype(int) % (2 * n)
            v = val[iy, ix]
            ringp = (d * 4) % 1
            line = np.maximum(1 - step(0.03, 0.09, np.abs(ringp - 0.5) * 2 - 0.82 + 0.0), 0) * 0
            edge = step(0.80, 0.86, ringp)
            c = ramp(np.clip(v * 0.75 + 0.25 * (1 - d), 0, 1), [(0, 0x10224F), (0.45, 0x1D4A8C), (0.8, 0x3E8FBF), (1, 0xCFE6E6)])
            col = np.where(m[..., None], c * (0.72 + 0.28 * (1 - d[..., None])), col)
            gold = np.where(m, edge, gold)
            h = np.where(m, (1 - d) * 0.6 + edge * 0.35, h)
            done |= m
    n1 = noise(72, 20, 0.8)
    col = mix(col, ramp(n1, [(0, 0x8A5E1E), (0.5, 0xD6A648), (1, 0xFFE7A0)]), gold)
    return Paint(col, blur(h, 0.7), 7, mix(0.34, 0.2, gold), mix(0.05, 0.95, gold))


@paint
def circuit():
    """Platine: Leiterbahnen mit 45°-Ecken, Lötaugen, Chips; ein Teil der Bahnen leuchtet"""
    r = np.random.default_rng(81)
    G = 64
    used = np.zeros((G, 2 * G), bool)
    tr, gl, pad, hole, chip, pins = (Draw() for _ in range(6))
    dirs = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
    chips = []
    for _ in range(11):
        x, y, w, hh = r.integers(0, 2 * G), r.integers(0, G), r.integers(5, 11), r.integers(4, 8)
        ys, xs = (np.arange(y - 2, y + hh + 2) % G)[:, None], (np.arange(x - 2, x + w + 2) % (2 * G))[None]
        if used[ys, xs].any():
            continue
        used[ys, xs] = True
        chips.append((x, y, w, hh))
        chip.poly([(x / G, y / G), ((x + w) / G, y / G), ((x + w) / G, (y + hh) / G), (x / G, (y + hh) / G)])
        for i in np.arange(0.5, w, 0.5):
            for yy in (y - 0.7, y + hh + 0.15):
                pins.poly([((x + i - 0.12) / G, yy / G), ((x + i + 0.12) / G, yy / G), ((x + i + 0.12) / G, (yy + 0.55) / G), ((x + i - 0.12) / G, (yy + 0.55) / G)])
    for _ in range(2600):
        x, y, d = int(r.integers(0, 2 * G)), int(r.integers(0, G)), int(r.integers(0, 4)) * 2
        if used[y, x]:
            continue
        path = [(x, y)]
        used[y, x] = True
        for _ in range(int(r.integers(4, 40))):
            if r.random() < 0.16:
                d = (d + (1 if r.random() < 0.5 else 7)) % 8
            ok = False
            for t in (d, (d + 1) % 8, (d + 7) % 8):
                nx, ny = path[-1][0] + dirs[t][0], path[-1][1] + dirs[t][1]
                if not used[ny % G, nx % (2 * G)]:
                    d, ok = t, True
                    break
            if not ok:
                break
            used[ny % G, nx % (2 * G)] = True
            path.append((nx, ny))
        if len(path) < 3:
            continue
        pts = [((a + 0.5) / G, (b + 0.5) / G) for a, b in path]
        lit = r.random() < 0.24
        (gl if lit else tr).line(pts, 0.0042)
        for e in (pts[0], pts[-1]):
            pad.disc(*e, 0.0058)
            hole.disc(*e, 0.0026)
    tr, gl, pad, hole, chip, pins = (d.get() for d in (tr, gl, pad, hole, chip, pins))
    fib = noise(82, 60, 0.4)
    col = mix(rgb(0x06211F), rgb(0x0B3430), fib)
    col = mix(col, rgb(0x17645A), tr)
    col = mix(col, rgb(0x1FE6D8), gl)
    col = mix(col, rgb(0xD8AE5A), pad)
    col = mix(col, rgb(0x050708), hole)
    col = mix(col, rgb(0xB9C0C4), pins)
    col = mix(col, rgb(0x14171B), chip)
    metal = np.clip(pad + pins, 0, 1) * (1 - hole)
    return Paint(col, tr * 0.4 + gl * 0.4 + pad * 0.6 - hole + chip * 1.4 + pins * 0.7, 3.5, 0.34 + 0.25 * chip - 0.1 * metal, metal * 0.95, gl * 0.95)


@paint
def halftone():
    """Druckwerk: große Farbflächen, Rasterpunkte, Tuschekanten"""
    r = np.random.default_rng(91)
    a = noise(92, 1, 2.6, 5)
    d = (U + V) * 2 + (a - 0.5) * 1.2
    k = np.floor(d % 4).astype(int)
    pal = np.stack([rgb(c) for c in (0xF6E8C8, 0xF2347A, 0x18B8D8, 0xFFC928)])
    col = pal[k]
    g = 56
    x, y = (U + V) * g / 2, (U - V) * g / 2
    dot = np.hypot(x % 1 - 0.5, y % 1 - 0.5)
    size = 0.08 + 0.5 * (d % 1)
    dots = 1 - step(size - 0.03, size + 0.03, dot)
    col = mix(col, pal[(k + 1) % 4] * 0.9, dots * (k != 0) + dots * 0.8 * (k == 0))
    e = d % 1
    rough = (noise(93, 10, 1.2) - 0.5) * 0.05
    ink = 1 - step(0.035, 0.05, np.minimum(e, 1 - e) + rough)
    s = Draw()
    for _ in range(26):
        x0, y0, a0 = r.random() * 2, r.random(), r.random() * TAU
        L = 0.06 + 0.1 * r.random()
        for j in range(5):
            b = a0 + (j - 2) * 0.16
            p, q = (x0 + np.cos(b) * L * 0.4, y0 + np.sin(b) * L * 0.4), (x0 + np.cos(b) * L, y0 + np.sin(b) * L)
            w = 0.004
            s.poly([p, (q[0] - np.sin(b) * w, q[1] + np.cos(b) * w), (q[0] + np.sin(b) * w, q[1] - np.cos(b) * w)])
    ink = np.clip(ink + s.get(), 0, 1)
    col = mix(col, rgb(0x120E16), ink)
    return Paint(col, ink * 0.3, 2, 0.4 + 0.15 * ink, 0.0)


@paint
def leaves():
    """Herbstlaub: übereinanderliegende Blätter mit Adern"""
    r = np.random.default_rng(101)
    col, h = flat(0x2B2115), np.zeros((H, W), np.float32)
    pal = [0x8C4A1C, 0xB86B22, 0x6E5A28, 0x4C4524, 0x9C3B1A, 0xC98B34, 0x5B3A1E]
    for layer in range(5):
        masks = [(Draw(), Draw()) for _ in pal]
        for _ in range(70):
            x, y, a, L = r.random() * 2, r.random(), r.random() * TAU, 0.06 + 0.07 * r.random()
            t = np.linspace(0, 1, 22)
            lobes = 1 + 0.22 * np.sin(t * TAU * 3.5)
            half = np.sin(np.pi * t**0.8) * 0.42 * lobes
            c, s = np.cos(a), np.sin(a)
            pt = lambda u, w: (x + (u * c - w * s) * L, y + (u * s + w * c) * L)
            leaf, vein = masks[r.integers(len(pal))]
            leaf.poly([pt(u, w) for u, w in zip(t, half)] + [pt(u, -w) for u, w in zip(t[::-1], half[::-1])])
            vein.line([pt(-0.18, 0), pt(0.92, 0)], 0.0022)
            for u in np.linspace(0.15, 0.75, 6):
                w = np.interp(u + 0.12, t, half) * 0.86
                for sg in (1, -1):
                    vein.line([pt(u, 0), pt(u + 0.14, sg * w)], 0.0012)
        for (lf, vn), c in zip(masks, pal):
            m, v = lf.get(), vn.get()
            sh = sample(blur(m, 5), -4, -6)
            col = col * (1 - 0.5 * np.clip(sh - m, 0, 1)[..., None])
            tone = 0.8 + 0.4 * noise(110 + layer, 4, 1.4)
            col = mix(col, rgb(c) * tone[..., None], m)
            col = mix(col, rgb(c) * 1.5, v * m * 0.7)
            h = h * (1 - m) + m * (0.25 * layer + 0.2 + 0.18 * v)
    return Paint(col, blur(h, 0.8), 5, 0.72, 0.0)


# ------------------------------------------------------------------ Episch


@paint
def damascus():
    """Damast: gefaltete Stahllagen, geätzt"""
    w1, w2 = noise(121, 1, 2.0, 9), noise(122, 3, 2.0, 16)
    t = V * 2 + w1 * 2.1 + w2 * 0.7
    k = 13
    p = (t * k) % 1
    lay = step(0.1, 0.24, p) * (1 - step(0.56, 0.72, p))
    fine = (t * k * 4) % 1
    lay = np.clip(lay + 0.22 * step(0.3, 0.5, fine) * (1 - step(0.7, 0.9, fine)), 0, 1)
    br = noise(123, 40, 0.4, ax=0.08, ay=1)
    col = mix(rgb(0x2B2F36), rgb(0xC9CED3), lay) * (0.9 + 0.2 * br[..., None])
    col = mix(col, rgb(0x7C93B4), 0.22 * w1)
    return Paint(col, lay * 0.6 + br * 0.05, 5, 0.42 - 0.24 * lay, 0.95)


@paint
def frost():
    """Eisblumen: gefiederte Kristalle auf tiefblauem Eis"""
    r = np.random.default_rng(131)
    big, small = Draw(), Draw()

    def fern(x, y, a, L, depth, w):
        n = 16
        pts, ang = [(x, y)], a
        bend = r.normal(0, 0.045)
        for i in range(n):
            ang += bend
            pts.append((pts[-1][0] + np.cos(ang) * L / n, pts[-1][1] + np.sin(ang) * L / n))
            if depth and 1 <= i < n - 1:
                for sg in (1, -1):
                    fern(*pts[-1], ang + sg * (1.02 - 0.012 * i), L * (0.42 * (1 - i / n) + 0.05), depth - 1, w * 0.5)
        (big if depth > 1 else small).line(pts, np.linspace(w, w * 0.25, n + 1), 255 if depth else 170)

    for _ in range(30):
        x, y, a0 = r.random() * 2, r.random(), r.random() * TAU
        for j in range(int(r.integers(1, 4))):
            fern(x, y, a0 + j * TAU / 6 * r.integers(1, 3), 0.2 + 0.22 * r.random(), 2, 0.0036)
    b, s = big.get(), small.get()
    ice = np.clip(b + 0.75 * s, 0, 1)
    halo = np.clip(blur(ice, 9) * 1.3, 0, 1)
    n1 = noise(132, 1, 2)
    col = ramp(n1 * 0.7 + 0.15, [(0, 0x05162E), (0.5, 0x0F4A7C), (1, 0x2E90B8)])
    col = mix(col, rgb(0x7CC8E4), halo * 0.6)
    col = mix(col, rgb(0xF2FBFF), ice)
    return Paint(col, ice * 0.9 + halo * 0.8, 3.2, 0.12 + 0.3 * ice, 0.2, 0.0, 0.25 + 0.5 * halo)


@paint
def kintsugi():
    """Kintsugi: zerbrochenes schwarzes Porzellan, mit Gold gefügt"""
    wx, wy = noise(141, 3, 1.9, 40), noise(142, 3, 1.9, 40)
    wv = ((wx - 0.5) * 0.12, (wy - 0.5) * 0.12)
    _, e1, v1 = cells(143, 8, 4, 0.95, wv)
    _, e2, v2 = cells(144, 20, 10, 0.95, wv)
    var = noise(145, 3, 1.6)
    seam = 1 - step(0.003 + 0.007 * var, 0.006 + 0.008 * var, e1)
    sub = (1 - step(0.0012, 0.003, e2)) * (v1 > 0.52)
    gold = np.clip(seam + sub, 0, 1)
    round_ = np.clip(1 - e1 / 0.014, 0, 1) * seam + sub * 0.35
    glaze = noise(146, 1, 2.0)
    col = ramp(v1 * 0.55 + glaze * 0.45, [(0, 0x080A10), (0.5, 0x10182A), (1, 0x1E3350)])
    speck = step(0.93, 0.97, noise(147, 70, 0.1))
    col = mix(col, rgb(0xB98A34), speck * 0.5)
    col = mix(col, ramp(noise(148, 12, 1), [(0, 0x9A641A), (0.5, 0xE0AC48), (1, 0xFFEDAE)]), gold)
    # Scherben stehen eine Spur schief: Jede spiegelt anders
    tilt = (v1 - 0.5) * U * 1.2 + (v2 * 0 + v1 * 7 % 1 - 0.5) * V * 1.2
    p = Paint(col, round_ * 1.1 - 0.3 * np.clip(1 - e1 / 0.03, 0, 1), 5, mix(0.07 + speck * 0.2, 0.22, gold), np.clip(gold + speck * 0.5, 0, 1))
    del tilt
    return p


@paint
def serpent():
    """Schlangenhaut: überlappende Schuppen in Smaragd und Schwarz"""
    n = 22
    x, y = U * n / 2 * 2, V * n
    best_h, tone, edge = np.full((H, W), -9.0, np.float32), np.zeros((H, W), np.float32), np.zeros((H, W), np.float32)
    pat = noise(151, 2, 2.2, 7)
    for j in range(-1, 3):
        row = np.floor(y) + j
        ox = 0.5 * (row % 2)
        for i in (0, 1):
            cx = np.floor(x - ox) + i + ox + 0.0
            dx, dy = (x - cx) / 0.56, (y - row) / 1.05
            d = np.hypot(dx, np.where(dy > 0, dy * 0.92, dy * 1.5))
            hh = np.where(d < 1, np.sqrt(np.maximum(1 - d * d, 0)) * 0.55 - j * 0.34 + dy * 0.25, -9)
            sx, sy = (np.round(cx / n * H).astype(int) + 7) % W, np.round(row / n * H).astype(int) % H
            m = hh > best_h
            best_h = np.where(m, hh, best_h)
            tone = np.where(m, pat[sy, sx], tone)
            edge = np.where(m, d, edge)
    ridge = 0
    col = ramp(tone, [(0, 0x07110D), (0.42, 0x0B2A1E), (0.55, 0x0E7A4E), (0.75, 0x33C27A), (1, 0xD9E86A)])
    col = col * (1.12 - 0.75 * step(0.5, 1, edge))[..., None]
    return Paint(col, best_h * 1.2 + ridge, 9, 0.2 + 0.25 * step(0.6, 1, edge), 0.25, 0.0, 0.45)


@paint
def graffiti():
    """Graffiti: Sprühlinien mit Kontur, Farbnebel und Läufern auf Betongrau"""
    r = np.random.default_rng(161)
    n1 = noise(162, 2, 1.6)
    col = ramp(n1, [(0, 0x1A1B20), (1, 0x33353E)])
    h = np.zeros((H, W), np.float32)
    pal = [0xFF2E7E, 0x19D3FF, 0xFFC21A, 0x8A4DFF, 0x39E07A, 0xFF6A1A]
    for c in pal:
        m = Draw()
        for _ in range(4):
            m.disc(r.random() * 2, r.random(), 0.05 + 0.09 * r.random(), 210)
        fog = np.clip(blur(m.get(), 34) * 1.2, 0, 1)
        grain = noise(170 + c % 97, 120, 0.0)
        col = mix(col, rgb(c), np.clip(fog * 0.75 + (grain - 0.72) * fog * 1.6, 0, 0.92))
    for k in range(20):
        c = pal[k % len(pal)]
        core, out, shine = Draw(), Draw(), Draw()
        x, y, a = r.random() * 2, r.random(), r.random() * TAU
        pts = [(x, y)]
        for _ in range(int(r.integers(5, 9))):
            a += r.normal(0, 1.25)
            L = 0.09 + 0.12 * r.random()
            pts.append((pts[-1][0] + np.cos(a) * L, pts[-1][1] + np.sin(a) * L * 0.8))
        cv = curve(pts, 16)
        w = 0.028 + 0.026 * r.random()
        out.line(cv, w + 0.02)
        core.line(cv, w)
        shine.line(cv + (-w * 0.16, -w * 0.22), w * 0.16)
        for _ in range(5):
            q = cv[r.integers(len(cv))]
            L = 0.05 + 0.13 * r.random()
            for d_, ww in ((out, 0.012), (core, 0.006)):
                d_.line([q, (q[0], q[1] + L)], ww)
                d_.disc(q[0], q[1] + L, ww * 0.75)
        o, cc, sh = out.get(), core.get(), shine.get()
        col = mix(col, rgb(0x0B0B10), o)
        body = mix(rgb(c), rgb(pal[(k + 2) % len(pal)]), np.clip((V * 3 + k * 0.37) % 1, 0, 1) * 0.65)
        col = mix(col, body, cc)
        col = mix(col, rgb(0xFFFFFF), sh * 0.75)
        h = np.maximum(h * (1 - o), cc * 0.6 + o * 0.3)
    return Paint(col, h, 2.5, 0.38 + 0.2 * n1, 0.0)


@paint
def weave():
    """Neonfaden: schwarzes Gewebe, durchzogen von leuchtenden Nähten"""
    base = nylon()
    line = Draw()
    n = 8  # Waben je Kachelbreite, vier Reihen
    for j in range(4):
        for i in range(n):
            x, y, d = (i + 0.5 * (j % 2)) * 0.25, j * 0.25, 0.055
            line.line([(x, y), (x + 0.07, y), (x + 0.125, y + d), (x + 0.195, y + d), (x + 0.25, y)], 0.0042)
            line.line([(x + 0.125, y + d), (x + 0.125, y + 0.25 - d * 0.2)], 0.0024)
    s = line.get()
    dash = 1.0
    glow = s * dash
    halo = blur(glow, 7)
    col = base.color * 0.26 + rgb(0x2FE0FF) * (halo[..., None] * 0.5)
    col = mix(col, rgb(0x9FF4FF), glow)
    p = Paint(col, None, 1, 0.8, 0.0, glow)
    p.n = base.n
    return p


# ------------------------------------------------------------------ Legendär


@paint
def magma():
    """Magmakern: erstarrte Schollen, darunter glüht es"""
    w = ((noise(191, 2, 1.8, 60) - 0.5) * 0.16, (noise(192, 2, 1.8, 60) - 0.5) * 0.16)
    _, e1, v1 = cells(193, 14, 7, 0.95, w)
    _, e2, _ = cells(194, 38, 19, 0.95, w)
    heat = noise(195, 1, 2.2, 8)
    wd = 0.004 + 0.02 * step(0.35, 0.9, heat)
    cr = np.clip(1 - e1 / wd, 0, 1)
    fine = np.clip(1 - e2 / 0.004, 0, 1) * step(0.45, 0.8, heat)
    t = np.clip(cr**0.7 + fine * 0.6, 0, 1)
    near = np.exp(-e1 / 0.022) * step(0.3, 0.8, heat)
    rock = noise(196, 8, 1.3)
    col = ramp(rock * 0.7 + v1 * 0.3, [(0, 0x0B0908), (0.6, 0x231C1A), (1, 0x4A403C)])
    col = mix(col, rgb(0x7A1606), near * 0.75)
    col = mix(col, ramp(t, [(0, 0x8C1204), (0.4, 0xFF4A08), (0.75, 0xFFA21A), (1, 0xFFF0A0)]), step(0.02, 0.35, t))
    h = step(0, 0.05, e1) * 0.8 + rock * 0.55 - t * 0.6
    return Paint(col, h, 6, 0.75 - 0.3 * t, 0.0, np.clip(t * 1.05 + near * 0.28, 0, 1))


@paint
def sakura():
    """Kirschblüte: Zweige mit Blüten vor nachtblauem Lack, Goldwolken und Mond"""
    r = np.random.default_rng(204)
    g = noise(201, 1, 2.2, 6)
    col = ramp(np.clip(0.55 * V + 0.45 * g, 0, 1), [(0, 0x061523), (0.5, 0x0D3247), (1, 0x15606A)])
    metal, h = np.zeros((H, W), np.float32), np.zeros((H, W), np.float32)
    film = np.zeros((H, W), np.float32)
    gold = ramp(0.3 + 0.4 * noise(202, 14, 0.9), [(0, 0xA87224), (0.5, 0xE4B552), (1, 0xFFF0B8)])
    # Wolkenbänder aus Goldlinien
    cl = Draw()
    for _ in range(9):
        x, y, L = r.random() * 2, r.random(), 0.16 + 0.22 * r.random()
        for k in range(3):
            cl.line([(x + k * 0.05, y + k * 0.018), (x + L - k * 0.02, y + k * 0.018)], 0.0032)
            cl.disc(x + k * 0.05, y + k * 0.018, 0.005)
            cl.disc(x + L - k * 0.02, y + k * 0.018, 0.005)
    moon = Draw()
    moon.disc(0.62, 0.36, 0.15)
    moon.disc(1.66, 0.8, 0.09)
    for m, a in ((cl.get(), 1.0), (moon.get(), 1.0)):
        col = mix(col, gold, m * a)
        metal, h = np.maximum(metal, m), np.maximum(h, m * 0.3)
    wood, spots = Draw(), []

    def branch(x, y, a, L, w, depth):
        pts, ang = [(x, y)], a
        n = 9
        for i in range(n):
            ang += r.normal(0, 0.16)
            pts.append((pts[-1][0] + np.cos(ang) * L / n, pts[-1][1] + np.sin(ang) * L / n))
            if depth and i > 1 and r.random() < 0.5:
                branch(*pts[-1], ang + r.choice([-1, 1]) * (0.5 + 0.5 * r.random()), L * 0.5, w * 0.55, depth - 1)
            if w < 0.013 and r.random() < 0.62:
                spots.append((pts[-1][0] + r.normal(0, 0.012), pts[-1][1] + r.normal(0, 0.012)))
        wood.line(curve(pts, 5), np.linspace(w, w * 0.45, n * 5 + 1))

    for x, y, a in ((0.0, 0.9, -0.35), (0.95, 0.12, 0.45), (1.3, 0.98, -0.5), (0.45, 0.45, 0.25)):
        branch(x, y, a, 0.75, 0.024, 2)
    wd = wood.get()
    col = col * (1 - 0.35 * np.clip(sample(blur(wd, 6), -7, -9) - wd, 0, 1)[..., None])
    col = mix(col, ramp(noise(203, 30, 0.6, ax=0.3), [(0, 0x1C0F12), (1, 0x5A3434)]), wd)
    h = np.maximum(h * (1 - wd), blur(wd, 2) * 0.7)
    metal *= 1 - wd
    # Blüten in drei Lagen, dazu treibende Blätter
    for lay in range(3):
        petal, inner, vein, stamen = (Draw() for _ in range(4))
        pick = [s for i, s in enumerate(spots) if i % 3 == lay]
        for x, y in pick:
            a0, R = r.random() * TAU, 0.021 + 0.014 * r.random()
            for k in range(5):
                a = a0 + k * TAU / 5
                t = np.linspace(0, 1, 15)
                hw = np.sin(np.pi * np.clip(t * 0.93 + 0.04, 0, 1)) ** 0.75 * 0.46
                u = t * 1.0 - 0.12 * np.exp(-(((t - 1) / 0.001) ** 2))
                c, s = np.cos(a), np.sin(a)
                q = lambda uu, ww: (x + (uu * c - ww * s) * R, y + (uu * s + ww * c) * R)
                petal.poly([q(uu, ww) for uu, ww in zip(u, hw)] + [q(0.86, 0)] + [q(uu, -ww) for uu, ww in zip(u[::-1], hw[::-1])], int(205 + 50 * r.random()))
                inner.poly([q(0, 0), q(0.42, 0.16), q(0.62, 0), q(0.42, -0.16)])
                vein.line([q(0.12, hw[3] * 0.9), q(0.9, hw[-3] * 0.95)], 0.0007)
                b = a + TAU / 10
                stamen.line([(x, y), (x + np.cos(b) * R * 0.42, y + np.sin(b) * R * 0.42)], 0.0008)
                stamen.disc(x + np.cos(b) * R * 0.44, y + np.sin(b) * R * 0.44, 0.0014)
        for _ in range(30):
            x, y, a, R = r.random() * 2, r.random(), r.random() * TAU, 0.008 + 0.008 * r.random()
            petal.poly([(x + np.cos(a + t) * R * (1 if abs(t) < 1.6 else 0.6), y + np.sin(a + t) * R * 0.62) for t in np.linspace(-np.pi, np.pi, 14)], 230)
        m, inn, vn, st = petal.get(), blur(inner.get(), 2), vein.get(), stamen.get()
        cover = step(0.25, 0.6, m)
        col = col * (1 - 0.45 * np.clip(sample(blur(cover, 4), -4, -5) - cover, 0, 1)[..., None])
        c = ramp(np.clip((m - 0.75) * 4, 0, 1), [(0, 0xF08CB4), (0.5, 0xF9B9D0), (1, 0xFFE9F1)])
        c = mix(c, rgb(0xD8316E), inn * 0.75)
        c = mix(c, rgb(0xE06C98), vn * 0.4)
        col = mix(col, c, cover)
        col = mix(col, rgb(0xFFDF7A), st)
        h = np.maximum(h * (1 - cover), blur(cover, 1.5) * (0.6 + 0.2 * lay) + st * 0.2)
        metal, film = metal * (1 - cover), film * (1 - cover) + cover * 0.25
    return Paint(col, h, 3.4, mix(0.2, 0.42, step(0.3, 0.8, h)) - 0.02 * metal, metal * 0.95, 0.0, film)


@paint
def nebula():
    """Sternennebel: Gaswolken in Magenta und Türkis, Sterne mit Strahlen"""
    r = np.random.default_rng(211)
    w1, w2 = noise(212, 1, 2.0), noise(213, 1, 2.0)
    warp = lambda a, k: sample(a, (w1 - 0.5) * k, (w2 - 0.5) * k)
    a, b, c = warp(noise(214, 1, 1.9), 360), warp(noise(215, 1, 1.8), 300), warp(noise(216, 2, 1.6), 240)
    lanes = step(0.35, 0.75, warp(noise(217, 2, 1.7), 200))
    col = ramp(a * 0.6, [(0, 0x02030B), (1, 0x141B4A)])
    col = col + rgb(0xE0248E) * (step(0.42, 1.0, a) ** 1.6)[..., None] * 0.95
    col = col + rgb(0x1AA8E8) * (step(0.45, 1.0, b) ** 1.7)[..., None] * 0.95
    col = col + rgb(0xFFB45A) * ((step(0.62, 1.0, a) * step(0.4, 0.9, c)) ** 1.5)[..., None] * 0.8
    col = col * (0.32 + 0.68 * lanes[..., None]) * (0.75 + 0.5 * c[..., None])
    tiny = np.zeros((H, W), np.float32)
    ys, xs = r.integers(0, H, 5200), r.integers(0, W, 5200)
    tiny[ys, xs] = r.random(5200) ** 5 * 5 + 0.25
    st = tiny + blur(tiny, 0.8) * 4
    big = np.zeros((H, W), np.float32)
    for _ in range(46):
        x, y, s = r.random() * 2, r.random(), 0.3 + r.random() ** 3
        dx, dy = (U - x + 1) % 2 - 1, (V - y + 0.5) % 1 - 0.5
        d2 = dx * dx + dy * dy
        big += s * (np.exp(-d2 / 6e-6) * 1.4 + 0.55 * np.exp(-np.abs(dx) / (0.014 * s)) * np.exp(-((dy / 0.0011) ** 2)) + 0.55 * np.exp(-np.abs(dy) / (0.014 * s)) * np.exp(-((dx / 0.0011) ** 2)) + 0.18 * np.exp(-d2 / 1.8e-4))
    s = np.clip(st * 0.8 + big, 0, 1.4)
    col = 1 - np.exp(-col * 1.35)
    col = col + s[..., None] * np.array([0.95, 0.97, 1], np.float32)
    lum = col.mean(-1)
    return Paint(col, None, 1, 0.09, 0.0, np.clip(0.55 * step(0.25, 0.9, lum) + s * 0.7, 0, 1), 0.12)


@paint
def opal():
    """Opal: Farbsplitter in milchigem Stein, die mit dem Blick wandern"""
    w = ((noise(221, 3, 1.8) - 0.5) * 0.1, (noise(222, 3, 1.8) - 0.5) * 0.1)
    _, e1, v1 = cells(223, 28, 14, 1.0, w)
    _, e2, v2 = cells(224, 70, 35, 1.0, w)
    milk = noise(225, 1, 2.0)
    h1 = hue(v1 * 0.8 + 0.25 * v2 + milk * 0.5, 0.95)
    flake = step(0, 0.02, e1) * (0.45 + 0.55 * v2)
    col = mix(rgb(0x0D1A2C), rgb(0xBFD9DE), step(0.2, 0.95, milk) * 0.5)
    col = mix(col, h1 * 0.95, flake * step(0.15, 0.6, noise(226, 2, 1.7)) * 0.85)
    tilt = blur((v1 * 3 % 1) * 0.6 + v2 * 0.3, 1.2)
    return Paint(col, tilt, 1.3, 0.08, 0.15, 0.06 * flake, 1.0)


@paint
def baroque():
    """Barockgravur: Ranken in poliertem Gold, der Grund geschwärzt"""
    r = np.random.default_rng(231)
    lines, dots = Draw(), Draw()

    def scroll(x, y, a, R, sg, depth, w):
        t = np.linspace(0, 1, 60)
        ang = a + sg * t * TAU * 1.35
        rad = R * (1 - t) ** 1.15
        cx, cy = x - np.cos(a) * R, y - np.sin(a) * R
        p = np.stack([cx + np.cos(ang) * rad, cy + np.sin(ang) * rad], -1)
        lines.line(p, np.linspace(w, w * 0.4, 60))
        dots.disc(cx, cy, w * 0.95)
        for k in (8, 15, 22, 30, 38):  # Blätter am Außenrand
            q, d = p[k], ang[k] + sg * 0.9
            L = R * 0.42 * (1 - k / 60)
            tip = (q[0] + np.cos(d) * L, q[1] + np.sin(d) * L)
            m = ((q[0] + tip[0]) / 2, (q[1] + tip[1]) / 2)
            n = (-np.sin(d) * L * 0.26, np.cos(d) * L * 0.26)
            up = bezier([q, (m[0] + n[0] * 2, m[1] + n[1] * 2), tip], 10)
            dn = bezier([tip, (m[0] - n[0] * 0.6, m[1] - n[1] * 0.6), q], 10)
            lines.poly([*map(tuple, up), *map(tuple, dn)])
        if depth:
            for k, s2 in ((3, -sg), (18, -sg)):
                scroll(*p[k], ang[k] + (np.pi if s2 != sg else 0), R * 0.55, s2, depth - 1, w * 0.72)

    for j in range(6):
        for i in range(12):
            x, y = (i + 0.5 * (j % 2)) / 6, (j + 0.5) / 6
            scroll(x + r.normal(0, 0.006), y, r.choice([0, 1]) * np.pi + r.normal(0, 0.3), 0.075, 1 if (i + j) % 2 else -1, 1, 0.0088)
    m = np.clip(lines.get() + dots.get(), 0, 1)
    soft = blur(m, 2.6)
    punch = step(0.55, 0.8, noise(232, 60, 0.1, 110))
    g = ramp(np.clip(soft * 0.75 + 0.25 * noise(233, 4, 1.5), 0, 1), [(0, 0x8A5A16), (0.45, 0xD29A36), (0.8, 0xF6CE70), (1, 0xFFF3C4)])
    col = mix(mix(rgb(0x17110A), rgb(0x4A3212), punch), g, m)
    return Paint(col, soft * 1.6 + punch * 0.12 * (1 - m), 5, mix(0.55, 0.17, m), mix(0.7, 1.0, m))


# ------------------------------------------------------------------ Ikone


@paint
def prisma():
    """Prisma: geschliffene Flächen aus Spiegelfolie"""
    r = np.random.default_rng(241)
    nx, ny = 20, 10
    px = (np.arange(nx)[None] + 0.5 + (r.random((ny, nx)) - 0.5) * 0.8) * 2 / nx
    py = (np.arange(ny)[:, None] + 0.5 + (r.random((ny, nx)) - 0.5) * 0.8) / ny
    tri = np.zeros((H, W, 3), np.float32)
    edge = Draw()
    from PIL import Image, ImageDraw

    im = [Image.new('F', (W, H), 0) for _ in range(3)]
    ds = [ImageDraw.Draw(i) for i in im]
    pt = lambda i, j: (px[j % ny, i % nx] + (i // nx) * 2, py[j % ny, i % nx] + (j // ny))
    for j in range(ny):
        for i in range(nx):
            a, b, c, d = pt(i, j), pt(i + 1, j), pt(i, j + 1), pt(i + 1, j + 1)
            for t in ((a, b, c), (b, d, c)) if r.random() < 0.5 else ((a, b, d), (a, d, c)):
                v = (r.normal(0, 0.3), r.normal(0, 0.3), r.random())
                for ox in (-2, 0):
                    for oy in (-1, 0):
                        for k in range(3):
                            ds[k].polygon([((x + ox) * H, (y + oy) * H) for x, y in t], fill=float(v[k]))
                edge.line([*t, t[0]], 0.0022)
    tri = np.stack([np.asarray(i) for i in im], -1)
    e = edge.get()
    col = mix(hue(tri[..., 2] * 0.5 + U * 0.5 + 0.55, 0.55), rgb(0xFFFFFF), 0.35) * (0.62 + 0.38 * tri[..., 2:3])
    col = mix(col, rgb(0xFFFFFF), e * 0.8)
    p = Paint(col, None, 1, 0.07 + 0.12 * e, 0.92, e * 0.12, 1.0)
    p.n = (np.clip(tri[..., 0], -0.7, 0.7) * (1 - e), np.clip(tri[..., 1], -0.7, 0.7) * (1 - e))
    return p


@paint
def koi():
    """Koi: Fische ziehen durch dunkles Wasser, Seerosen und goldene Wellenringe"""
    r = np.random.default_rng(251)
    # Wasser mit Lichtnetz
    w = ((noise(252, 2, 1.9) - 0.5) * 0.14, (noise(253, 2, 1.9) - 0.5) * 0.14)
    _, e, _ = cells(254, 24, 12, 0.9, w)
    net = np.exp(-e / 0.006)
    deep = noise(255, 1, 2.1)
    col = ramp(deep, [(0, 0x02141C), (0.5, 0x06343E), (1, 0x0E6A6C)]) + rgb(0x5FD8C8) * (net * 0.16)[..., None]
    metal, h = np.zeros((H, W), np.float32), net * 0.12
    gold = ramp(noise(256, 10, 1), [(0, 0xA06A20), (0.5, 0xE2B050), (1, 0xFFEFB4)])
    rings = Draw()
    for _ in range(9):
        x, y = r.random() * 2, r.random()
        for k in range(3):
            R = 0.03 + 0.028 * k
            a = np.linspace(0, TAU, 50)
            rings.line(np.stack([x + np.cos(a) * R, y + np.sin(a) * R * 0.72], -1), 0.0016)
    g = rings.get()
    col, metal, h = mix(col, gold, g), np.maximum(metal, g), h + g * 0.3
    # Seerosenblätter
    pad, pv = Draw(), Draw()
    for _ in range(13):
        x, y, R, a0 = r.random() * 2, r.random(), 0.028 + 0.034 * r.random(), r.random() * TAU
        a = np.linspace(a0 + 0.2, a0 + TAU - 0.2, 40)
        pad.poly([(x, y), *zip(x + np.cos(a) * R, y + np.sin(a) * R)])
        for b in np.linspace(a0 + 0.4, a0 + TAU - 0.4, 11):
            pv.line([(x, y), (x + np.cos(b) * R * 0.92, y + np.sin(b) * R * 0.92)], 0.0009)
    m, v = pad.get(), pv.get()
    col = col * (1 - 0.4 * np.clip(sample(blur(m, 7), -9, -12) - m, 0, 1)[..., None])
    col = mix(col, mix(rgb(0x1E5A34), rgb(0x4C9A4E), noise(257, 3, 1.5)), m)
    col = mix(col, rgb(0x9ED07A), v * 0.55)
    h, metal = h * (1 - m) + m * 0.3 + v * 0.08, metal * (1 - m)
    # Fische: Rückenlinie, Umriss, Flossen, Zeichnung in Fischkoordinaten
    for f in range(15):
        x, y, a, L = (f * 0.755 + 0.08 * r.random()) % 2, (f * 0.6 + 0.08 * r.random()) % 1, r.random() * TAU, 0.3 + 0.1 * r.random()
        bend = r.choice([-1, 1]) * (0.7 + 0.7 * r.random())
        t = np.linspace(0, 1, 46)
        ang = a + bend * (t - 0.3) ** 2 * 1.6 + 0.12 * np.sin(t * TAU)
        sp = np.stack([x + np.cumsum(np.cos(ang)) * L / 46, y + np.cumsum(np.sin(ang)) * L / 46], -1)
        nn = np.stack([-np.sin(ang), np.cos(ang)], -1)
        hw = L * 0.135 * np.sqrt(np.clip(t / 0.16, 0, 1)) * (1 - 0.86 * step(0.25, 1.0, t))
        body, fins, rays_, mark, eye = Draw(), Draw(), Draw(), Draw(), Draw()
        body.poly([*map(tuple, sp + nn * hw[:, None]), *map(tuple, (sp - nn * hw[:, None])[::-1])])

        def fin(i, sg, L1, spread, back, n=9):
            q = sp[i] + nn[i] * hw[i] * sg * 0.8
            b0 = ang[i] + sg * spread
            for k in range(n):
                b = b0 + sg * back * (k / (n - 1) - 0.5)
                lk = L1 * (0.75 + 0.25 * np.sin(np.pi * k / (n - 1)))
                tip = q + np.array([np.cos(b), np.sin(b)]) * lk
                nx_ = b0 + sg * back * ((k + 1) / (n - 1) - 0.5)
                tip2 = q + np.array([np.cos(nx_), np.sin(nx_)]) * L1 * (0.75 + 0.25 * np.sin(np.pi * min(1, (k + 1) / (n - 1))))
                if k < n - 1:
                    fins.poly([tuple(q), tuple(tip), tuple(tip2)], 190)
                rays_.line([tuple(q), tuple(tip)], 0.001, 200)

        for sg in (1, -1):
            fin(11, sg, L * 0.27, 1.05, 0.95)
            fin(26, sg, L * 0.13, 0.75, 0.7, 6)
            fin(45, sg, L * 0.34, 0.22 + 0.1, 0.62, 8)
        for _ in range(int(r.integers(4, 7))):
            i = int(r.integers(3, 40))
            c = sp[i] + nn[i] * hw[i] * r.uniform(-0.7, 0.7)
            R = L * (0.045 + 0.05 * r.random())
            b = np.linspace(0, TAU, 26)
            wob = 1 + 0.28 * np.sin(b * 3 + r.random() * 6) + 0.15 * np.sin(b * 5 + r.random() * 6)
            loc = np.stack([np.cos(b) * R * wob * 1.5, np.sin(b) * R * wob], -1)
            ca, sa = np.cos(ang[i]), np.sin(ang[i])
            mark.poly([(c[0] + p[0] * ca - p[1] * sa, c[1] + p[0] * sa + p[1] * ca) for p in loc])
        for sg in (1, -1):
            eye.disc(*(sp[4] + nn[4] * hw[4] * 0.72 * sg), L * 0.013)
        bm, fm, rm, mm, em = body.get(), fins.get(), rays_.get(), mark.get(), eye.get()
        whole = np.clip(bm + fm, 0, 1)
        col = col * (1 - 0.5 * np.clip(sample(blur(whole, 9), -14, -18) - whole, 0, 1)[..., None])
        main, spot = [(0xF7F1E6, 0xE8421C), (0xF7F1E6, 0xF0701A), (0xF0B73A, 0xF7F1E6), (0x1B1E26, 0xE8421C)][f % 4]
        col = mix(col, mix(rgb(main), rgb(0xFFFFFF), 0.25), fm * 0.72)
        col = mix(col, rgb(main) * 0.75, rm * 0.5 * (1 - bm))
        dome = np.clip(blur(bm, 9), 0, 1)
        # Schuppen: Bogenmuster quer über den Körper
        s1 = np.hypot((U * 62) % 1 - 0.5, (V * 62 + 0.5 * (np.floor(U * 62) % 2)) % 1 - 0.5)
        sc = step(0.36, 0.5, s1) * bm
        c = mix(rgb(main), rgb(spot), step(0.4, 0.6, blur(mm, 1.5)))
        c = c * (0.55 + 0.5 * dome[..., None]) * (1 - 0.16 * sc[..., None])
        col = mix(col, c, bm)
        col = mix(col, rgb(0x08090C), em)
        h = h * (1 - whole) + fm * 0.25 + rm * 0.1 + dome * bm * 1.6 - sc * 0.06
        metal = metal * (1 - whole) + bm * (0.55 if f % 4 == 2 else 0.12)
    return Paint(col, blur(h, 0.7), 5, mix(0.12, 0.28, step(0.2, 0.7, h)), metal, 0.0, 0.2)


@paint
def prototype():
    """SIGNAL Prototyp: weiße Keramikplatten, Orange und Schwarz, Beschriftung, leuchtende Fugen"""
    r = np.random.default_rng(261)
    seam, orange, black, ink, glow, screw = (Draw() for _ in range(6))
    # Plattenstöße: zwei Reihen mit schrägen Trennfugen
    xs = [0.0, 0.31, 0.72, 1.08, 1.4, 1.77]
    for y in (0.0, 0.5):
        seam.line([(0, y), (2, y)], 0.005)
        for i, x in enumerate(xs):
            x = x + (0.17 if y else 0)
            s = 0.09 if (i + (y > 0)) % 2 else -0.09
            seam.line([(x, y), (x, y + 0.16), (x + s, y + 0.25), (x + s, y + 0.5)], 0.005)
    rect = lambda d, x, y, w, h_, sk=0.0: d.poly([(x + sk, y), (x + w + sk, y), (x + w, y + h_), (x, y + h_)])
    for x, y, w, h_ in ((0.33, 0.06, 0.2, 0.12), (1.1, 0.3, 0.27, 0.16), (0.55, 0.62, 0.3, 0.09), (1.62, 0.56, 0.14, 0.3), (0.02, 0.8, 0.26, 0.14)):
        rect(orange, x, y, w, h_, 0.05)
    for x, y, w, h_ in ((0.78, 0.03, 0.24, 0.07), (1.46, 0.36, 0.24, 0.1), (0.92, 0.56, 0.09, 0.32), (0.3, 0.86, 0.3, 0.07)):
        rect(black, x, y, w, h_, 0.04)
    for k in range(7):  # Warnstreifen
        rect(black, 1.17 + k * 0.034, 0.9, 0.017, 0.06, 0.03)
        rect(black, 0.06 + k * 0.03, 0.4, 0.015, 0.05, 0.025)
    for x, y, L in ((0.35, 0.215, 0.34), (1.12, 0.13, 0.26), (0.22, 0.555, 0.28), (1.3, 0.74, 0.3), (0.95, 0.955, 0.2)):
        glow.line([(x, y), (x + L, y)], 0.0075)
    T = lambda x, y, t, s, d=ink, v=255: d.text(x, y, t, s, FONT, v)
    T(0.8, 0.13, 'SIGNAL', 0.13)
    T(1.42, 0.05, '07', 0.2, orange)
    T(0.05, 0.6, 'PRÄZISION', 0.05)
    T(0.05, 0.665, 'BAUREIHE S · PROTOTYP 07', 0.024)
    T(1.12, 0.585, 'STRIKE', 0.12)
    T(0.36, 0.33, 'NICHT ÖFFNEN – KERN UNTER SPANNUNG', 0.02)
    T(0.36, 0.36, 'SIGNAL BAY WERK 2', 0.02)
    T(1.8, 0.14, 'S/N 0261-07', 0.026)
    T(1.45, 0.92, 'KALIBRIERT', 0.03)
    for x, y in ((1.8, 0.2), (0.62, 0.42), (1.12, 0.71)):  # Strichcodes
        q = x
        for _ in range(26):
            w = r.choice([0.0016, 0.003, 0.0045])
            rect(ink, q, y, w, 0.042)
            q += w + r.choice([0.002, 0.0035])
    for x in np.arange(0.06, 2, 0.21):
        for y in (0.03, 0.47, 0.53, 0.97):
            screw.disc(x, y, 0.008)
    s, o, b, i, g, sc = (d.get() for d in (seam, orange, black, ink, glow, screw))
    chip = step(0.9, 0.97, noise(262, 14, 1.2) * 0.72 + 0.35 * blur(s, 6))
    grime = noise(263, 3, 1.5)
    col = ramp(grime, [(0, 0xCFD3D4), (0.6, 0xE9EBEA), (1, 0xF5F6F4)])
    col = mix(col, rgb(0xFF6A1A), o)
    col = mix(col, rgb(0x17191D), b)
    dark = np.clip(b + 0, 0, 1)
    col = mix(col, mix(rgb(0x1A1C20), rgb(0xF2F2EE), dark), i * 0.95)
    col = mix(col, rgb(0x30343A), chip)
    col = mix(col, rgb(0x0B0C0E), s)
    col = mix(col, rgb(0x7FF0FF), g)
    ring = np.clip(blur(sc, 1.5) - blur(sc, 4), 0, 1)
    col = mix(col, rgb(0x54585E), sc)
    h = 1 - s * 1.2 - chip * 0.35 - sc * 0.5 + ring + o * 0.05 + b * 0.05 - g * 0.6
    orange_peel = noise(264, 40, 0.5, 90) * 0.02
    return Paint(col, blur(h, 0.7) + orange_peel, 4, 0.22 + 0.3 * chip + 0.25 * s + 0.1 * grime, np.clip(sc + chip * 0.8, 0, 1), g)


# ------------------------------------------------------------------ Handschuhe und Kleidung


@paint
def leather():
    """Narbenleder mit Steppnähten"""
    w = ((noise(271, 8, 1.4) - 0.5) * 0.02, (noise(272, 8, 1.4) - 0.5) * 0.02)
    _, e1, v1 = cells(273, 170, 85, 0.95, w)
    crease = step(0.8, 0.97, noise(274, 5, 1.3, ax=1.4, ay=0.6)) * 0.6
    pebble = np.clip(e1 / 0.0035, 0, 1) ** 0.6
    tone = 0.75 + 0.25 * noise(275, 1.5, 1.8) + 0.1 * (v1 - 0.5)
    col = mix(rgb(0x2C1509), rgb(0x8E5127), pebble) * tone[..., None]
    col = col * (1 - 0.3 * crease[..., None])
    st, groove = Draw(), Draw()
    for y in (0.25, 0.75):
        for off in (-0.012, 0.012):
            for x in np.arange(0, 2, 0.02):
                st.line([(x, y + off), (x + 0.0125, y + off)], 0.0036)
        groove.line([(0, y), (2, y)], 0.004)
    s, g = st.get(), groove.get()
    col = mix(col, rgb(0x140A05), g)
    col = mix(col, rgb(0xE0BF86), s)
    return Paint(col, pebble * 0.5 - crease * 0.6 - g * 1.5 + s * 0.9, 4.5, 0.5 + 0.15 * (1 - pebble) - 0.08 * crease, 0.0)


@paint
def hazard():
    """Quarantäne: Warnstreifen auf Gummi, abgerieben, mit Zeichen"""
    d = (U + V) * 5
    st = step(0.47, 0.49, np.abs((d % 1) * 2 - 1)) 
    wear = step(0.62, 0.8, noise(281, 5, 1.4)) * 0.8
    grain = noise(282, 60, 0.4)
    col = mix(rgb(0x15140F), rgb(0xEDB90E), st)
    col = mix(col, rgb(0x2E2B24), wear * (0.4 + 0.6 * (grain > 0.45)))
    dirt = noise(283, 2, 1.7)
    return Paint(col * (0.72 + 0.4 * dirt[..., None]), grain * 0.35 + st * 0.2, 3.4, 0.6 + 0.2 * wear, 0.0)


def lit(p, light=(-0.45, -0.55, 0.7)):
    """Grobe Beleuchtung für die Vorschau (nur zum Ansehen)"""
    L = np.array(light) / np.linalg.norm(light)
    nx, ny = p.n
    nz = np.sqrt(np.clip(1 - nx**2 - ny**2, 0, 1))
    dif = np.clip(nx * L[0] + ny * L[1] + nz * L[2], 0, 1)
    hx, hy, hz = np.array([L[0], L[1], L[2] + 1]) / np.linalg.norm([L[0], L[1], L[2] + 1])
    sp = np.clip(nx * hx + ny * hy + nz * hz, 0, 1) ** (4 / np.maximum(p.rough, 0.06) ** 2) * (1 - p.rough) ** 3 * 0.6
    c = p.color**2.2
    out = c * (0.25 + 0.95 * dif[..., None]) + sp[..., None] * mix(np.float32(1), c, p.metal) * 1.2 + c * p.glow[..., None] * 1.5
    return np.clip(out, 0, 1) ** (1 / 2.2)


# Stoffe und Leder leben von feinen Poren und Fäden: Relief in voller Auflösung
FINE = {'leather', 'nylon', 'twill', 'weave'}

if __name__ == '__main__':
    args = sys.argv[1:]
    show = args.pop(args.index('--schau') + 1) if '--schau' in args else None
    args = [a for a in args if a != '--schau']
    out = os.path.join(ROOT, 'apps', 'web', 'public', 'assets', 'paint')
    os.makedirs(out, exist_ok=True)
    for name in args or P:
        p = P[name]()
        p.save(os.path.join(out, name + '.webp'), fine=name in FINE)
        if show:
            from PIL import Image

            Image.fromarray((lit(p) * 255).astype(np.uint8)).resize((1024, 512), Image.LANCZOS).save(os.path.join(show, name + '.jpg'), quality=90)
        print(f"{name:10} {os.path.getsize(os.path.join(out, name + '.webp')) / 1e6:.2f} MB", flush=True)
