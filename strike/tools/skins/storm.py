#!/usr/bin/env python3
"""Lacke der Sturmkiste, selbst gezeichnet: python3 storm.py [name …] [--schau <ordner>]

Kachel und Werkzeuge wie in paint.py; mehrere leuchten in Bewegung oder tragen Metallflocken (Angaben in paints.ts).
"""
import os
import sys

import numpy as np
from PIL import Image

from kit import H, U, V, W, Draw, Paint, bezier, blur, cells, curve, flat, mix, noise, ramp, rgb, sample, step
from paint import FONT, ROOT, TAU, hue, lit

P = {}
f32 = np.float32


def storm(f):
    P[f.__name__] = f
    return f


def rel(cx, cy):
    """Abstand zu einem Punkt mit Umlauf: (dx, dy, r, Winkel)"""
    dx, dy = (U - cx + 1) % 2 - 1, (V - cy + 0.5) % 1 - 0.5
    return dx, dy, np.hypot(dx, dy), np.arctan2(dy, dx)


AA = 1.2 / H
inside = lambda d: step(-AA, AA, d)  # d > 0: innen


# ------------------------------------------------------------------ Standard und Selten


@storm
def splinter():
    """Splitter: scharfkantige Scherben in Schiefer, Stahlblau und Signalorange"""
    bits, edge = np.zeros((H, W), np.int64), np.full((H, W), 9, f32)
    r = np.random.default_rng(3)
    for i, (a, b) in enumerate(((2, 3), (7, -2), (-1, 4), (5, 4), (9, 1), (4, -5), (-3, 6))):
        ph = a * U / 2 + b * V + r.random()
        t = ph % 1 - 0.32 - 0.3 * r.random()
        t = np.where(np.abs(t) < 0.5, t, t - np.sign(t))
        bits += (t > 0) << i
        edge = np.minimum(edge, np.minimum(np.abs(t), 0.5 - np.abs(t)) / np.hypot(a / 2, b))
    k = (np.sin(bits * 78.233 + 1.7) * 43758.5453) % 1
    pal = np.array([rgb(c) for c in (0x15181C, 0x252B32, 0x3D4955, 0x5E7082, 0x8FA6B8, 0xF06A1E)])
    c = pal[np.digitize(k, [0.3, 0.55, 0.74, 0.88, 0.955])]
    shade = (np.sin(bits * 12.9898) * 43758.5453) % 1
    c = c * (0.86 + 0.28 * shade)[..., None]
    line = 1 - step(0.0006, 0.0016, edge)
    c = mix(c, rgb(0x0A0C0E), line * 0.7)
    g = noise(5, 60, 0.4)
    return Paint(c, shade * 0.5 + step(0, 0.004, edge) * 0.5 + g * 0.05, 1.6, 0.42 + 0.14 * shade + 0.06 * g, 0.25)


@storm
def forged():
    """Schmiedecarbon: gepresste Kohlefaserschnipsel unter Klarlack, dazwischen Kupfer"""
    r = np.random.default_rng(12)
    ang, tone, cu = Draw(), Draw(), Draw()
    for _ in range(3400):
        x, y, a = r.random() * 2, r.random(), r.random() * np.pi
        L, w = 0.018 + 0.05 * r.random() ** 2, 0.005 + 0.012 * r.random()
        c, s = np.cos(a), np.sin(a)
        q = [(x + c * u * L - s * v * w, y + s * u * L + c * v * w) for u, v in ((-1, -1 + 0.4 * r.random()), (1, -1), (1 - 0.3 * r.random(), 1), (-1, 1))]
        ang.poly(q, int(a / np.pi * 255))
        tone.poly(q, int(60 + 195 * r.random()))
        cu.poly(q, 255 if r.random() < 0.035 else 0)
    a, t, m = ang.get() * np.pi, tone.get(), step(0.4, 0.6, cu.get())
    fib = 0.5 + 0.5 * np.sin((U * np.sin(a) - V * np.cos(a)) * TAU * 170)
    sheen = 0.35 + 0.65 * np.abs(np.cos(a - 0.6)) ** 2
    v = (0.05 + 0.36 * t * sheen) * (0.72 + 0.4 * fib)
    c = v[..., None] * np.array([0.95, 1.0, 1.08], f32)
    c = mix(c, rgb(0xE08A52) * (0.55 + 0.5 * t * (0.7 + 0.4 * fib))[..., None], m)
    return Paint(c, t * 0.4 + fib * 0.12, 1.5, 0.14 + 0.16 * (1 - sheen), 0.35 + 0.65 * m)


@storm
def racer():
    """Boxengasse: gelochtes Leder mit Rennstreifen"""
    d, e, k = cells(21, 150, 75, 0.95)
    gr = step(0, 0.0035, e)
    band = lambda a, b: inside(V - a) * inside(b - V)
    red, white = band(0.36, 0.64), np.clip(band(0.335, 0.348) + band(0.652, 0.665), 0, 1)
    c = mix(mix(flat(0x17181B), rgb(0xC3141F), red), rgb(0xF2EFE8), white)
    n = 32
    row = np.floor(V * n)
    fx, fy = (U * n * 0.9 + 0.5 * (row % 2)) % 1 - 0.5, V * n % 1 - 0.5
    hole = step(-0.03, 0.03, 0.2 - np.hypot(fx / 0.9, fy)) * (1 - np.clip(blur(red + white, 9) * 6, 0, 1))
    seam = np.zeros((H, W), f32)
    for y in (0.31, 0.69):
        s = np.abs(V - y)
        dash = step(-0.1, 0.1, np.sin(U * TAU * 60) + 0.55)
        seam = np.maximum(seam, inside(0.0022 - s) * dash)
    c = c * (0.86 + 0.18 * gr * (0.6 + 0.4 * k))[..., None]
    c = mix(mix(c, rgb(0x050506), hole), rgb(0xE9E4DA), seam)
    groove = np.exp(-(((np.abs(np.abs(V - 0.5) - 0.19)) / 0.006) ** 2))
    h = gr * 0.5 + 0.1 * k - hole * 1.6 - groove * 0.9 + seam * 0.8
    return Paint(c, h, 2.2, 0.5 - 0.08 * gr + 0.2 * hole - 0.08 * red)


@storm
def tartan():
    """Karo: schwerer Wollstoff in Petrol, Schwarz und Glut, Faden für Faden gewebt"""
    n = 256
    sett = [(0x0E3A44, 26), (0x0B0D0F, 14), (0x0E3A44, 4), (0x0B0D0F, 4), (0x0E3A44, 4), (0x0B0D0F, 22), (0xE2622A, 4), (0x0B0D0F, 8), (0x1E5C66, 22), (0xE9DFC8, 2), (0x1E5C66, 14), (0xE9DFC8, 2), (0x1E5C66, 2)]
    th = np.concatenate([np.repeat(rgb(c)[None], k, 0) for c, k in sett])
    th = th[(np.arange(n) * len(th)) // n]
    iu, iv = np.floor(U * n).astype(int), np.floor(V * n).astype(int)
    warp = (iu + iv) % 4 < 2
    fu, fv = U * n % 1, V * n % 1
    r = np.random.default_rng(31)
    jit = 0.88 + 0.24 * r.random((2, 2 * n)).astype(f32)
    c = np.where(warp[..., None], th[iu % n] * jit[0][iu][..., None], th[iv % n] * jit[1][iv][..., None])
    prof = np.where(warp, np.sin(np.pi * fu), np.sin(np.pi * fv))
    fuzz = noise(32, 90, 0.2)
    return Paint(c * (0.7 + 0.34 * prof + 0.12 * (fuzz - 0.5))[..., None] * 1.15, prof * 0.7 + fuzz * 0.3, 1.7, 0.86)


@storm
def pour():
    """Acrylguss: Türkis, Nacht und Perlweiß ineinander gegossen, mit Goldadern"""
    n = [noise(40 + i, 1, 2.4, 9) - 0.5 for i in range(5)]
    t = 0.55 * n[0] + 0.45 * n[1]
    for i, k in enumerate((420, 260, 150)):
        t = sample(t, n[2 + i % 3] * k, n[2 + (i + 1) % 3] * k)
    s = (t - t.min()) / np.ptp(t) * 7.5
    k, f = np.floor(s).astype(int), s % 1
    pal = np.array([rgb(c) for c in (0x06121F, 0x0E5F73, 0x0A2238, 0xEFF4F2, 0x17A4AE, 0x081A2B, 0xBFE9E4, 0x0B3B55, 0x06121F)])
    a, b = pal[k % 9], pal[(k + 1) % 9]
    gx, gy = np.gradient(s)
    g = np.maximum(np.hypot(gx, gy), 1e-5)
    c = mix(a, b, step(-0.5, 0.5, (f - 1) / np.minimum(g, 0.2) + 0.5) * 0.5)
    c = c * (0.9 + 0.2 * noise(50, 2, 1.8))[..., None]
    e = np.minimum(f, 1 - f) / g
    d, ed, v = cells(46, 34, 17, 1.0, ((n[2]) * 0.1, (n[3]) * 0.1))
    lace = step(0.52, 0.68, noise(47, 1.5, 2.2)) * inside(0.004 + 0.012 * v - d)
    c = mix(c, pal[(k + 3) % 9], lace * 0.85)
    wide = 1.5 + 9 * noise(48, 2, 1.8) ** 2
    vein = (1 - step(wide, wide + 1.5, e)) * np.where(f < 0.5, k % 3 == 0, k % 3 == 2)
    gold = ramp(noise(49, 18, 0.8), [(0, 0xA9701F), (0.5, 0xE9BD55), (1, 0xFFF0BF)])
    c = mix(c, gold, vein)
    return Paint(c, vein * 0.8 + 0.1 * lace, 2.2, 0.11 + 0.14 * vein, vein, 0, 0)


@storm
def contour():
    """Höhenlinien: Roségold auf schwarzem Samt, ein Gebirge auf der Waffe"""
    n = noise(51, 1, 2.6, 14)
    n = blur(n, 3)
    s = n * 26
    gy, gx = np.gradient(s)
    g = np.maximum(np.hypot(gx, gy), 0.004)
    d = np.abs((s + 0.5) % 1 - 0.5) / g
    main = np.round(s) % 5 == 0
    line = np.where(main, 1 - step(1.5, 2.6, d), (1 - step(0.7, 1.7, d)) * 0.75)
    peak = Draw()
    lab = Draw()
    r = np.random.default_rng(52)
    for _ in range(9):
        x, y = r.random() * 1.9, r.random() * 0.95
        z = 400 + int(n[int(y * H) % H, int(x * H) % W] * 3600)
        lab.text(x, y, f'{z}', 0.02, FONT)
        peak.poly([(x - 0.012, y + 0.012), (x - 0.007, y + 0.003), (x - 0.002, y + 0.012)])
    t = np.maximum(lab.get(), peak.get())
    line = line * (1 - np.clip(blur(t, 7) * 6, 0, 1))
    m = np.maximum(line, t)
    gold = ramp(np.clip(0.2 + 0.8 * n, 0, 1), [(0, 0x9A4F3A), (0.5, 0xE59A7C), (1, 0xFFDCC4)])
    base = ramp(n, [(0, 0x07090B), (0.6, 0x101619), (1, 0x22302F)])
    return Paint(mix(base, gold, m), m * 0.7 + n * 1.5 + 0.06 * noise(53, 80, 0.3), 2.0, mix(np.full((H, W), 0.55, f32), 0.22, m), m)


# ------------------------------------------------------------------ Episch


@storm
def clockwork():
    """Uhrwerk: Zahnräder in drei Lagen, Genfer Streifen, blaue Schrauben und Rubine"""
    r = np.random.default_rng(64)
    st = (U * 12 + V * 8) % 1  # Genfer Streifen: jeder Schliff ein flacher Bogen
    fine = 0.5 + 0.5 * np.sin((V * 160 - U * 100 + 6 * (st - 0.5) ** 2) * TAU)
    c = ramp(np.clip(0.15 + 0.6 * st + 0.2 * fine, 0, 1), [(0, 0x14161B), (1, 0x5A606C)])
    h, rough, metal = st * 0.25 + fine * 0.05, np.full((H, W), 0.3, f32), np.ones((H, W), f32)
    brass = [(0, 0x6E4312), (0.5, 0xC9943A), (1, 0xFBE2A0)]
    steel = [(0, 0x3B4048), (0.5, 0x9BA4AE), (1, 0xF4F7FA)]
    rose = [(0, 0x6B2F1D), (0.5, 0xC97A55), (1, 0xFFD6BD)]
    spots = []
    for lay, (n, lo, hi) in enumerate(((8, 0.17, 0.27), (13, 0.09, 0.17), (22, 0.035, 0.075))):
        done = 0
        while done < n:
            x, y, R = r.random() * 2, r.random(), lo + (hi - lo) * r.random()
            if any(l == lay and np.hypot((x - a + 1) % 2 - 1, (y - b + 0.5) % 1 - 0.5) < (R + q) * (0.93 if lay else 0.8) for a, b, q, l in spots):
                R *= 0.6
                if r.random() < 0.7:
                    continue
            spots.append((x, y, R, lay))
            done += 1
            dx, dy, rr, th = rel(x, y)
            teeth = max(12, int(R * 190))
            tooth = R + (0.007 + 0.02 * R) * np.clip(np.sin(teeth * th + r.random() * 6) * 2.2, -1, 1)
            m = inside(tooth - rr)
            arms = int(r.choice([4, 5, 6]))
            a0 = r.random() * TAU
            ring, hub = R * 0.76, R * 0.27
            arm = np.abs((((th - a0) * arms / TAU + 0.5) % 1) - 0.5) * TAU / arms * rr
            hole = inside(ring - rr) * inside(rr - hub) * inside(arm - R * (0.05 + 0.05 * rr / R))
            if lay < 2 or R > 0.05:
                m = m * (1 - hole)
            shade = np.clip(sample(blur(m, 7 - 2 * lay), -9 + 2 * lay, -12 + 3 * lay) - m, 0, 1)
            c = c * (1 - 0.72 * shade[..., None])
            pal = [brass, steel, rose][int(r.integers(3))]
            grain = 0.5 + 0.5 * np.sin(rr * TAU * 330)
            sun = 0.5 + 0.5 * np.cos(2 * th + 6 * r.random())
            chamfer = np.exp(-(((tooth - rr) / 0.0035) ** 2)) + np.exp(-(((rr - ring) / 0.003) ** 2)) * (1 - hole)
            g = ramp(np.clip(0.28 + 0.34 * sun + 0.12 * grain + 0.35 * chamfer, 0, 1), pal)
            c = mix(c, g, m)
            h = mix(h, 1.2 + lay * 0.9 + 0.08 * grain - 0.5 * chamfer, m)
            rough = mix(rough, 0.2 + 0.1 * grain, m)
            # Lagerstein oder gebläute Schraube
            q = R * 0.13 if lay == 0 else R * 0.17
            cap = inside(q * 1.5 - rr)
            c = mix(c, ramp(np.clip(0.5 + 0.5 * np.cos(th * 1 + 2), 0, 1), brass), cap)
            h = mix(h, 2.0 + lay * 0.9, cap)
            stone = inside(q - rr)
            if lay != 1:
                c = mix(c, rgb(0xC00A2A) * (0.55 + 0.9 * np.exp(-(((dx + q * 0.3) ** 2 + (dy + q * 0.35) ** 2) / (q * 0.4) ** 2)))[..., None], stone)
                metal, rough = metal * (1 - stone), mix(rough, 0.06, stone)
                h = h + stone * np.sqrt(np.clip(1 - (rr / q) ** 2, 0, 1)) * 1.0
            else:
                slot = inside(q * 0.16 - np.abs(dx * np.sin(a0) - dy * np.cos(a0)))
                c = mix(c, ramp(np.clip(0.5 + 0.5 * np.cos(2 * th), 0, 1), [(0, 0x0C1C5C), (1, 0x5C8CFF)]), stone)
                c = mix(c, rgb(0x04060C), stone * slot)
                h = h - stone * slot * 1.2
    return Paint(np.clip(c, 0, 1), h, 1.7, rough, metal)


@storm
def flames():
    """Heißer Lack: Flammenzungen mit Zierlinie auf schwarzem Flockenlack"""
    def licks(n, seed, size, yb):
        """n Zungen über die ganze Länge, von unten (yb) nach oben"""
        q = np.random.default_rng(seed)
        d = Draw()
        for i in range(n):
            x0 = 2 * (i + 0.5 + 0.4 * (q.random() - 0.5)) / n
            L = min(0.86, (0.55 + 0.5 * q.random()) * size)
            w = (1.05 + 0.3 * q.random()) / n
            t = np.linspace(0, 1, 60)
            ph, fr = q.random(), 0.7 + 0.4 * q.random()
            bend = 0.085 * size * (np.sin(TAU * (t * fr + ph)) - np.sin(TAU * ph)) * t**0.7 + q.choice([-1, 1]) * 0.07 * t**2
            xs, ys = x0 + bend, yb - t * L
            wd = w * np.clip((1 - t) ** 1.25 * (1 + 0.25 * np.sin(np.pi * t)), 0, 1)
            d.poly([*zip(xs - wd, ys), *zip((xs + wd)[::-1], ys[::-1])])
            for s in (-1, 1):  # Nebenzungen, die sich nach außen rollen
                if q.random() < 0.75:
                    j = int(12 + 22 * q.random())
                    k = 0.5 + 0.5 * q.random()
                    b = curve([(xs[j], ys[j] + 0.03), (xs[j] + s * (wd[j] + 0.02), ys[j] - 0.05 * k), (xs[j] + s * (wd[j] + 0.012), ys[j] - 0.12 * k), (xs[j] + s * (wd[j] + 0.045 * k), ys[j] - 0.2 * k)], 14)
                    u = np.linspace(0, 1, len(b))
                    ww = w * 0.33 * (1 - u) ** 0.9
                    nr = np.stack([-np.gradient(b[:, 1]), np.gradient(b[:, 0])], 1)
                    nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-9)
                    d.poly([*map(tuple, b + nr * ww[:, None]), *map(tuple, (b - nr * ww[:, None])[::-1])])
        return step(0.35, 0.65, blur(d.get(), 1.6))

    base = ramp(noise(71, 1, 2.2, 6), [(0, 0x07060A), (1, 0x1A0E12)])
    yb = 0.98
    ghost = np.maximum(licks(8, 76, 1.0, yb), licks(6, 77, 0.8, yb))
    c = mix(base, rgb(0x64100F), ghost * 0.6)
    m = np.maximum(licks(10, 78, 1.05, yb), licks(13, 81, 0.6, yb)) * (V < yb)
    up = np.clip((yb - V) / 0.8, 0, 1)
    c1 = ramp(np.clip(up + 0.16 * (noise(72, 3, 1.8) - 0.5), 0, 1), [(0, 0xFFF6BE), (0.2, 0xFFCB2B), (0.48, 0xFF7A12), (0.78, 0xE3230F), (1, 0xA20C2E)])
    rim = step(0.0, 0.5, m) * (1 - step(0.5, 0.95, blur(m, 5)))
    c = c * (1 - 0.6 * np.clip(blur(m, 8) - m, 0, 1)[..., None])
    c = mix(c, c1, m)
    c = mix(c, rgb(0x8E0A12), rim * m * 0.55)
    b = blur(m, 2.0)
    pin = step(0.08, 0.2, b) * (1 - step(0.42, 0.6, b))
    c = mix(c, rgb(0x7FE3FF), pin)
    roll = lambda a: np.roll(a, -int(0.62 * H), 0)  # Fuß der Flammen an die Unterkante der Waffe
    return Paint(roll(c), roll(m * 0.5 + pin * 0.35), 1.6, roll(0.13 + 0.05 * m), roll(0.55 - 0.25 * m), 0, 0)


@storm
def neontiger():
    """Neontiger: nachtschwarzes Fell, die Streifen glühen von Türkis bis Pink"""
    n1, n2, n3 = noise(81, 1, 2.0, 8) - 0.5, noise(82, 2, 1.8, 16) - 0.5, noise(83, 6, 1.4) - 0.5
    ph = U * 8 + 1.0 * n1 + 0.45 * n2 + 0.05 * n3 + 0.9 * np.abs(((V * 2 + 0.3 * n1) % 1) - 0.5)
    w = 0.03 + 0.2 * step(0.2, 0.85, noise(84, 2, 2.0, 9)) + 0.05 * np.cos(TAU * V * 2)
    d = w - np.abs((ph % 1) - 0.5)
    s = step(-0.012, 0.022, d + 0.03 * n3)
    fur = noise(85, 40, 0.5, ax=3.5, ay=0.35)
    fur = sample(fur, n2 * 40, n1 * 40)
    col = ramp(np.clip(0.5 + 0.5 * np.sin(TAU * (U / 2 + 0.35 * n1)), 0, 1), [(0, 0x17F1E0), (0.5, 0x4C7BFF), (1, 0xFF2FA8)])
    core = step(0.01, 0.09, d)
    base = ramp(np.clip(0.55 * fur + 0.4 * (n1 + 0.5), 0, 1), [(0, 0x050409), (0.7, 0x17122A), (1, 0x3A2E5C)])
    halo = np.clip(blur(s, 14) - s, 0, 1)
    c = mix(base + col * halo[..., None] * 0.35, mix(col, np.ones(3, f32), core * 0.35) * (0.72 + 0.4 * fur)[..., None], s)
    return Paint(c, fur * 0.8 - s * 0.15, 1.6, 0.5 - 0.15 * s, 0.1, s * (0.45 + 0.55 * core) * (0.6 + 0.5 * fur) + halo * 0.12)


# ------------------------------------------------------------------ Legendär


@storm
def lightning():
    """Hochspannung: Entladungen, die über gebläuten Stahl kriechen"""
    r = np.random.default_rng(92)
    thick, thin = Draw(), Draw()

    def bolt(a, b, w, depth, d):
        p = np.array([a, b], float)
        size = np.hypot(*(p[1] - p[0]))
        dev = size * 0.17
        while size > 0.008:
            mid = (p[1:] + p[:-1]) / 2
            seg = p[1:] - p[:-1]
            mid += np.stack([-seg[:, 1], seg[:, 0]], 1) / np.maximum(np.linalg.norm(seg, axis=1, keepdims=True), 1e-6) * r.normal(0, dev * 0.62, (len(mid), 1))
            q = np.empty((len(p) + len(mid), 2))
            q[::2], q[1::2] = p, mid
            p, size, dev = q, size / 2, dev / 2
        d.line(p, np.linspace(w, w * 0.45, len(p)))
        if depth:
            for _ in range(r.integers(3, 7)):
                i = r.integers(3, len(p) - 6)
                t = p[min(i + 5, len(p) - 1)] - p[i]
                a1 = np.arctan2(t[1], t[0]) + r.choice([-1, 1]) * (0.35 + 0.6 * r.random())
                L = np.hypot(*(np.array(b) - a)) * (0.16 + 0.3 * r.random())
                bolt(p[i], p[i] + np.array([np.cos(a1), np.sin(a1)]) * L, w * 0.55, depth - 1, thin)

    for y, k in ((0.1, 0.2), (0.35, -0.25), (0.6, 0.12), (0.85, 0.1)):
        n = 3
        xs = np.linspace(0, 2, n + 1)
        ys = np.concatenate([[y], y + r.normal(0, 0.1, n - 1), [y]])
        for i in range(n):
            bolt((xs[i], ys[i]), (xs[i + 1], ys[i + 1]), 0.0052, 2, thick)
    a, b = thick.get(), thin.get()
    core = np.clip(a + 0.8 * b, 0, 1)
    halo = np.clip(blur(a, 7) * 2.4 + blur(b, 5) * 1.5, 0, 1)
    wide = np.clip(blur(a, 34) * 4 + blur(b, 24) * 1.6, 0, 1)
    br = noise(93, 60, 0.4, ax=0.03)
    st = ramp(np.clip(0.55 * noise(94, 1, 2.0, 7) + 0.3 * br, 0, 1), [(0, 0x05060C), (0.6, 0x111A33), (1, 0x2C3E70)])
    c = st + rgb(0x2B3CFF) * wide[..., None] * 0.55
    c = mix(np.clip(c, 0, 1), rgb(0x6FA8FF), halo * 0.8)
    c = mix(c, rgb(0xF2F8FF), step(0.25, 0.8, core))
    return Paint(c, core * 0.3 + br * 0.2, 1.5, 0.24 + 0.1 * br, 0.75 * (1 - step(0.2, 0.7, core)), np.clip(core + halo * 0.55 + wide * 0.16, 0, 1))


@storm
def aurora():
    """Nordlicht: Vorhänge aus Licht über einer verschneiten Bergkette"""
    sky = ramp(np.clip(0.5 + 0.5 * np.cos(TAU * (V - 0.05)), 0, 1), [(0, 0x03101F), (0.5, 0x061A33), (1, 0x0A1030)])
    r = np.random.default_rng(101)
    st = Draw()
    for _ in range(700):
        st.disc(r.random() * 2, r.random(), 0.0005 + 0.0013 * r.random() ** 4, int(80 + 175 * r.random()))
    stars = st.get()
    c, glow = sky + stars[..., None] * 0.9, stars * 0.7
    x = U / 2
    for k, (y0, amp, L, seed, bright) in enumerate(((0.42, 0.075, 0.3, 102, 1.0), (0.98, 0.06, 0.26, 103, 0.75), (0.66, 0.05, 0.2, 104, 0.6))):
        base = y0 + amp * np.sin(TAU * (2 * x + k * 0.3)) + amp * 0.55 * np.sin(TAU * (5 * x + 0.17 + k * 0.4)) + amp * 0.2 * np.sin(TAU * (13 * x + k))
        fold = np.abs(np.cos(TAU * (2 * x + k * 0.3)) * 2 + 0.55 * 5 * np.cos(TAU * (5 * x + 0.17 + k * 0.4))) / 4.75
        d = (base - V + 0.35) % 1 - 0.35  # > 0: oberhalb der Unterkante
        ray = noise(seed, 3, 1.1, ax=0.55, ay=40)
        ray = sample(ray, 60 * d, 0)
        I = np.where(d > 0, np.exp(-d / (L * (0.35 + 0.75 * ray))), np.exp(d / 0.008)) * (0.25 + 0.95 * ray) * (0.6 + 0.6 * fold) * bright
        I = np.clip(I, 0, 1).astype(f32)
        col = ramp(np.clip(d / L, 0, 1), [(0, 0xB8FFD0), (0.12, 0x3DFF9A), (0.45, 0x16C8B4), (0.8, 0x6C4DFF), (1, 0xC33BFF)])
        c = c * (1 - 0.5 * I[..., None]) + col * I[..., None] * 1.05
        glow = np.maximum(glow, I)
    # Berge am See, in dem sich das Licht spiegelt
    shore = 0.655
    mir = np.clip(np.round((2 * shore - V[:, 0]) * H).astype(int), 0, H - 1)
    rip = (noise(107, 4, 1.2, ax=0.12, ay=3) - 0.5) * 26
    for s, y, a, dark in ((105, 0.63, 0.17, 0.0), (106, 0.655, 0.11, 1.0)):
        x1 = np.arange(W) / W
        q = sum(w * np.abs((x1 * k + o) % 1 - 0.5) * 2 for k, w, o in ((5, 0.6, 0.1 + s * 0.37), (11, 0.28, 0.6), (23, 0.12, 0.3), (61, 0.05, 0.2))) if s else 0
        top = (y - a * (q + 0.05 * (noise(s, 20, 1.2, ay=300)[H // 2] - 0.5)))[None]
        d = V - top
        m = inside(d) * inside(shore - V)
        lee = np.gradient(blur(noise(s + 5, 5, 1.7, ax=1.5, ay=0.7), 1.0), axis=1) * 60
        snow = np.clip(0.5 + lee, 0, 1) * np.exp(-d / (0.05 + 0.05 * dark))
        mc = mix(flat(0x04090F if dark else 0x081624), rgb(0xA8E6D8), np.clip(snow, 0, 1) * (0.5 if dark else 0.3))
        c, glow = mix(c, mc, m), glow * (1 - m)
    f = np.clip((V - shore) / 0.16, 0, 1)
    wet = inside(V - shore) * (1 - step(0.75, 1.0, f))
    rc, rg = sample(c[mir], rip * (0.3 + f), rip * f * 0.6), sample(glow[mir], rip * (0.3 + f), rip * f * 0.6)
    c, glow = mix(c, rc * 0.62 + rgb(0x04141C), wet), mix(glow, rg * 0.45, wet)
    return Paint(np.clip(c, 0, 1), stars * 0.1, 1.0, 0.16, 0.12, np.clip(glow, 0, 1))


@storm
def raden():
    """Perlmutt: Hanfblattmuster aus Seeohrschalen in schwarzem Lack, mit Golddraht gefasst"""
    nx = 12  # Dreiecke je Kachelbreite
    a = 2 / nx
    hh = 1 / 6
    ix, iy = U / a, V / hh
    row = np.floor(iy)
    fy = iy - row
    x = ix - 0.5 * (row % 2) * 1.0
    fx = x - np.floor(x)
    # Zeile zwischen zwei Gitterreihen: aufrechtes oder hängendes Dreieck
    up = fy > np.abs(fx - 0.5) * 2 * 1.0
    flip = lambda q: np.where(up, q, 1 - q)
    py = np.where(up, 1 - fy, fy)  # Höhe über der Grundseite in Dreieckshöhen
    px = np.where(up, fx - 0.5, ((fx + 0.5) % 1) - 0.5)
    X, Y = px * a, py * hh
    vs = [(-a / 2, 0.0), (a / 2, 0.0), (0.0, hh)]
    ce = (0.0, hh / 3)
    seg = lambda p, q: np.abs((X - p[0]) * (q[1] - p[1]) - (Y - p[1]) * (q[0] - p[0])) / np.hypot(q[0] - p[0], q[1] - p[1])
    e = np.min([seg(vs[i], vs[(i + 1) % 3]) for i in range(3)] + [seg(vs[i], ce) for i in range(3)], 0)
    ang = np.floor((np.arctan2(Y - ce[1], X - ce[0]) / TAU * 3 + 0.25) % 3)
    cid = (np.floor(x) % nx) + (row % 6) * 31 + up * 977 + ang * 3571
    k = ((np.sin(cid * 12.9898) * 43758.5453) % 1).astype(f32)
    w1, w2 = noise(111, 2, 2.0), noise(112, 5, 1.9)
    ph = 1.6 * w1 + 0.9 * w2 + 0.9 * k
    shell = hue(0.7 + 0.24 * np.sin(TAU * ph * 0.7), 0.62, 1.0) * (0.66 + 0.34 * np.sin(TAU * (ph * 2.2 + w2 * 1.5)) ** 2)[..., None]
    shell = mix(shell, rgb(0xEAFBF4), 0.35 * step(0.45, 0.9, w2))
    keep = step(0.47, 0.5, noise(113, 1, 2.2, 5) * 0.8 + 0.34 * k)
    piece = keep * step(0.0028, 0.0042, e)
    wire = keep * (1 - step(0.0012, 0.0026, e))
    dust = blur((np.random.default_rng(114).random((H, W)) < 0.012 * (1 - keep)).astype(f32), 0.8)
    dust = step(0.06, 0.14, dust) * (1 - keep)
    gold = rgb(0xE8B95A)
    c = mix(ramp(noise(115, 1, 2.2, 6), [(0, 0x040406), (1, 0x120A14)]), shell, piece)
    c = mix(c, gold, np.maximum(wire, dust * 0.8))
    return Paint(c, piece * (0.5 + 0.12 * k + 0.1 * w2) + wire * 0.8, 1.6, 0.12 + 0.05 * k * piece + 0.1 * wire, np.maximum(wire, dust))


@storm
def synth():
    """Rasterküste: versinkende Sonne, Gitter bis zum Horizont, Palmen"""
    r = np.random.default_rng(121)
    hor = 0.56
    y = V
    c = ramp(np.clip(y / hor, 0, 1), [(0, 0x0A0420), (0.45, 0x2B0B52), (0.8, 0x8E1B74), (1, 0xFF5E7E)])
    glow = 0.12 * step(0.5, 1, y / hor) * (y < hor)
    st = Draw()
    for _ in range(260):
        st.disc(r.random() * 2, r.random() * 0.36, 0.0006 + 0.0012 * r.random() ** 3, int(90 + 165 * r.random()))
    s = st.get()
    c, glow = c + s[..., None], np.maximum(glow, s * 0.7)
    for cx, R in ((0.5, 0.29),):
        dx, dy, rr, _ = rel(cx, 0.43)
        t = (V - 0.43 + R) / (2 * R)
        slit = step(0.0, 0.06, ((V * 24) % 1) - np.clip((t - 0.42) * 1.15, 0, 1) * (t > 0.42))
        m = inside(R - rr) * (V < hor) * np.where(t > 0.42, slit, 1)
        c = mix(c, ramp(np.clip(t, 0, 1), [(0, 0xFFF27A), (0.45, 0xFF9A3C), (1, 0xFF2D86)]), m)
        halo = np.exp(-np.clip(rr - R, 0, 9) / 0.05) * (V < hor) * (1 - m)
        c = c + rgb(0xFF3C8C) * halo[..., None] * 0.35
        glow = np.maximum(glow, m * 0.75)
    # Gebirge als Drahtgitter
    top = hor - 0.12 * noise(122, 2, 1.4, ay=200)[H // 2][None] ** 1.4 * (0.35 + 1.1 * step(0.35, 0.9, np.abs((U + 0.5) % 2 - 1)))
    m = inside(V - top) * (V < hor)
    edge = np.exp(-(((V - top) / 0.0022) ** 2)) * (V < hor)
    wire = m * np.clip((1 - step(0.02, 0.09, np.abs(((U * 40 + (V - hor) * 22) % 1) - 0.5) * 1.0)) + (1 - step(0.02, 0.09, np.abs(((U * 40 - (V - hor) * 22) % 1) - 0.5))), 0, 1)
    c = mix(c, rgb(0x14062E), m)
    c = mix(c, rgb(0x31E1FF), np.clip(edge + wire * 0.35, 0, 1))
    glow = np.maximum(glow * (1 - m), np.clip(edge + wire * 0.3, 0, 1))
    # Boden: Gitter in Fluchtpunktperspektive
    f = np.clip((V - hor) / (1 - hor), 1e-4, 1)
    z = 0.16 / f
    ln = lambda q, w: 1 - step(w * 0.35, w, np.abs((q + 0.5) % 1 - 0.5))
    gx = ln(((U + 0.5) % 2 - 1) * z * 9 / 0.4, np.clip(z * 9 / 0.4 * 2.6 / H, 0, 0.5))
    gz = ln(z * 5.2, np.clip(0.16 / f**2 * 5.2 * 2.2 / (H * (1 - hor)), 0, 0.5))
    floor = V >= hor
    fade = 1 - step(0.82, 1.0, f)
    g = np.clip(gx + gz, 0, 1) * floor * (0.35 + 0.65 * step(0.02, 0.2, f)) * fade
    c = np.where(floor[..., None], mix(ramp(f, [(0, 0x5A1160), (0.3, 0x1B0836), (1, 0x0A0420)]), rgb(0xFF3BD4), g), c)
    c = c + (rgb(0xFF3BD4) * (blur(g.astype(f32), 5) * 0.5)[..., None]) * floor[..., None]
    glow = np.where(floor, g, glow)
    # Palmen
    p = Draw()
    for x0, s0, lean in ((0.13, 0.3, 0.05), (0.21, 0.22, -0.03), (0.92, 0.34, -0.06), (1.22, 0.26, 0.05), (1.4, 0.36, -0.04), (1.86, 0.3, -0.05)):
        tr = bezier([(x0, hor + 0.03), (x0 + lean * 0.2, hor - s0 * 0.4), (x0 + lean, hor + 0.03 - s0)], 20)
        p.line(tr, np.linspace(0.011, 0.006, 20))
        hx, hy = tr[-1]
        for k in range(11):
            a = -np.pi * (0.02 + 0.096 * k) + r.normal(0, 0.08)
            L = s0 * (0.36 + 0.1 * r.random())
            fr = bezier([(hx, hy), (hx + np.cos(a) * L * 0.6, hy + np.sin(a) * L * 0.62), (hx + np.cos(a) * L, hy + np.sin(a) * L * 0.35 + L * 0.42)], 22)
            p.line(fr, np.linspace(0.004, 0.0015, 22))
            for i in range(2, 21):
                t = fr[i] - fr[i - 1]
                t = t / np.linalg.norm(t)
                ll = L * 0.2 * np.sin(np.pi * min(1, i / 21 + 0.08))
                for q in (1, -1):
                    p.line([tuple(fr[i]), (fr[i][0] + (t[0] * 0.5 - q * t[1] * 0.6) * ll, fr[i][1] + (t[1] * 0.5 + abs(t[0]) * 0.85) * ll)], [0.003, 0.0008])
    m = p.get()
    c, glow = mix(c, rgb(0x0B0218), m), glow * (1 - m)
    return Paint(np.clip(c, 0, 1), m * 0.3 + g * 0.2, 1.5, 0.2, 0.2, np.clip(glow, 0, 1))


# ------------------------------------------------------------------ Ikone


@storm
def jelly():
    """Tiefseelicht: Quallen treiben durch schwarzes Wasser und leuchten von innen"""
    r = np.random.default_rng(135)
    n = noise(131, 1, 2.2, 8)
    c = ramp(n, [(0, 0x01040D), (0.6, 0x041432), (1, 0x0A2C5A)])
    glow, h = np.zeros((H, W), f32), np.zeros((H, W), f32)
    pl = Draw()
    for _ in range(420):
        pl.disc(r.random() * 2, r.random(), 0.0006 + 0.002 * r.random() ** 3, int(60 + 195 * r.random()))
    pk = pl.get()
    pt = hue(noise(132, 2, 1.8) * 0.4 + 0.45, 0.6)
    c, glow = c + pt * pk[..., None] * 0.9, pk * 0.8
    tones = [(0x0AE0FF, 0xB9FBFF), (0xFF3FB4, 0xFFD3F0), (0x7A5CFF, 0xDDD2FF), (0x18FFC0, 0xD8FFF0)]
    for x, y, R, a, k in ((0.34, 0.36, 0.17, -0.45, 0), (1.12, 0.62, 0.2, 0.35, 1), (1.72, 0.24, 0.13, -0.15, 2), (0.76, 0.86, 0.1, 0.9, 3), (1.5, 0.94, 0.085, -0.8, 0), (0.08, 0.82, 0.075, 0.3, 1), (0.72, 0.16, 0.06, 0.6, 2)):
        A, B = (rgb(q) for q in tones[k])
        ca, sa = np.cos(a), np.sin(a)
        to = lambda u, v: (x + (u * ca - v * sa) * R, y + (u * sa + v * ca) * R)
        # Fangfäden und Mundarme (v > 0: nach unten)
        thin, arms = Draw(), Draw()
        for i in range(18):
            u0 = -0.92 + 1.84 * i / 17
            L, f, p0 = 2.3 + 1.6 * r.random(), 1.0 + 1.4 * r.random(), r.random() * TAU
            t = np.linspace(0, 1, 60)
            thin.line([to(u0 * (1 - 0.35 * q) + 0.14 * q * np.sin(TAU * f * q + p0), 0.12 + L * q) for q in t], np.linspace(0.0024, 0.0006, 60) * (R / 0.15) ** 0.5)
        for i in range(5):
            u0, L, p0 = -0.34 + 0.17 * i, 1.3 + 0.9 * r.random(), r.random() * TAU
            t = np.linspace(0, 1, 80)
            mid = np.stack([u0 * (1 + 0.5 * t) + 0.1 * t * np.sin(TAU * 1.3 * t + p0), 0.05 + L * t], 1)
            wd = 0.085 * (1 - t) ** 0.7 * (1 + 0.45 * np.sin(TAU * 11 * t + p0))
            arms.poly([to(m[0] - w, m[1]) for m, w in zip(mid, wd)] + [to(m[0] + w, m[1]) for m, w in zip(mid[::-1], wd[::-1])], int(120 + 90 * r.random()))
        dx, dy, _, _ = rel(x, y)
        u, v = (dx * ca + dy * sa) / R, (-dx * sa + dy * ca) / R
        # Schirm: oben rund, unten mit Saum
        scal = 0.16 + 0.05 * np.abs(np.sin(np.arcsin(np.clip(u, -1, 1)) * 9))
        prof = np.where(v < 0, u**2 + (v / 0.86) ** 2, u**2 / np.clip(1 - 0.35 * np.clip(v / 0.2, 0, 1), 0.1, 1) ** 2 + (v / scal) ** 2 * (np.abs(v) / scal > 0.0))
        e = 1 - np.sqrt(np.maximum(prof, 1e-6))
        bell = step(-0.012, 0.012, e)
        rim = np.exp(-((e / 0.055) ** 2)) * bell
        th = np.arcsin(np.clip(u / np.sqrt(np.clip(1 - (np.minimum(v, 0) / 0.86) ** 2, 0.02, 1)), -1, 1))
        rib = np.exp(-(((th * 8 / np.pi + 0.5) % 1 - 0.5) / 0.09) ** 2) * bell * step(0.02, 0.3, e)
        ring = np.exp(-(((np.hypot(u / 0.42, (v + 0.32) / 0.26) - 1) / 0.16) ** 2)) * bell
        dots = step(0.55, 0.8, noise(140 + k, 30, 0.6)) * bell * step(0.05, 0.4, e) * 0.4
        body = bell * (0.16 + 0.5 * np.clip(1 - e * 1.4, 0, 1) ** 2)
        tn, ar = thin.get(), blur(arms.get(), 0.8)
        frill = np.clip((ar - blur(ar, 4)) * 3, 0, 1)
        lum = np.clip(body + rim * 0.9 + rib * 0.45 + ring * 0.8 + dots, 0, 1)
        halo = np.clip(blur(lum, 40) * 1.6 + blur(tn, 12) * 1.2 + blur(ar, 16) * 0.6, 0, 1)
        c = c + A * halo[..., None] * 0.5
        c = mix(c, A * 0.9, np.clip(tn * 0.75, 0, 1))
        c = mix(c, mix(A * 0.75, B, frill), np.clip(ar * 0.85, 0, 1) * (1 - bell * 0.5))
        c = mix(c, mix(A, B, np.clip(rim + ring * 0.8 + rib * 0.4, 0, 1)), lum)
        glow = np.maximum.reduce([glow, lum * 0.95, tn * 0.6, ar * 0.5 + frill * 0.4, halo * 0.3])
        h = np.maximum(h, bell * np.sqrt(np.clip(1 - np.clip(prof, 0, 1), 0, 1)) + rib * 0.1)
    return Paint(np.clip(c, 0, 1), h, 3.0, 0.1 + 0.08 * n, 0, np.clip(glow, 0, 1))


# Stelle des Bildes, die in der Mitte der Waffe liegt
FOCUS = {'synth': (0.52, 0.47), 'jelly': (1.1, 0.66), 'aurora': (0.7, 0.48), 'lightning': (0.6, 0.35), 'clockwork': (0.3, 0.35)}

if __name__ == '__main__':
    args = sys.argv[1:]
    show = args.pop(args.index('--schau') + 1) if '--schau' in args else None
    args = [a for a in args if a != '--schau']
    out = os.path.join(ROOT, 'apps', 'web', 'public', 'assets', 'paint')
    for name in args or P:
        p = P[name]()
        p.shift(*FOCUS.get(name, (0, 0)))
        p.save(os.path.join(out, name + '.webp'), 78)
        if show:
            Image.fromarray((lit(p) * 255).astype(np.uint8)).save(os.path.join(show, name + '.jpg'), quality=90)
        print(f"{name:10} {os.path.getsize(os.path.join(out, name + '.webp')) / 1e6:.2f} MB", flush=True)
