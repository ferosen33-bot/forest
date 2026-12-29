#!/usr/bin/env python3
"""Lacke nach gemeinfreien Kunstwerken: python3 art.py <Ordner für die Originale> [name …] [--schau <ordner>]

Die Fotos stammen aus den offenen Sammlungen des Metropolitan Museum of Art und des Cleveland Museum of Art (beide CC0) und
werden beim ersten Aufruf geladen. Hier werden daraus nahtlose Kacheln: Der Übergang folgt der unauffälligsten Naht, dazu
kommen Relief, Rauheit, Metall und Schiller. Aus Papier wird Blattgold, aus Druckfarbe Email, aus Tusche Goldlack.
"""
import json
import os
import sys
import urllib.request

import numpy as np
from PIL import Image

from kit import H, U, V, W, Paint, blur, cells, mix, noise, ramp, rgb, step

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
MET, CMA = 'https://collectionapi.metmuseum.org/public/collection/v1/objects/', 'https://openaccess-api.clevelandart.org/api/artworks/'
SOURCES = {
    'wave': (MET, 45434),  # Katsushika Hokusai, Die große Welle vor Kanagawa, um 1830–32
    'unicorn': (MET, 467642),  # Das Einhorn ruht im Garten, Wandteppich, 1495–1505
    'durer': (MET, 336223),  # Albrecht Dürer, Ritter, Tod und Teufel, 1513
    'cypress': (MET, 436535),  # Vincent van Gogh, Weizenfeld mit Zypressen, 1889
    'vanitas': (MET, 435904),  # Pieter Claesz, Stillleben mit Schädel und Schreibfeder, 1628
    'irises': (CMA, 132048),  # Watanabe Shikō, Schwertlilien, frühes bis mittleres 18. Jh.
    'thief': (CMA, 117129),  # William Morris, Strawberry Thief, um 1936 gedruckt
    'honey': (CMA, 117130),  # William Morris, Honeysuckle, frühes 20. Jh. gedruckt
    'fuji': (CMA, 111654),  # Katsushika Hokusai, Südwind, klarer Himmel, frühe 1830er
    'lilies': (CMA, 136510),  # Claude Monet, Seerosen (Agapanthus), um 1915–26
    'dragon': (CMA, 135593),  # Sesson Shūkei, Drache und Tiger, um 1546–56
    'lion': (CMA, 146212),  # Yamaguchi Sekkei, Löwen und Tiger in Päonien und Bambus, 1668
}
P, DIR = {}, ''


def art(f):
    P[f.__name__] = f
    return f


def fetch(name):
    path = os.path.join(DIR, name, 'bild.jpg')
    if not os.path.exists(path):
        get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'asset-fetch/1.0'}), timeout=60).read()
        api, i = SOURCES[name]
        o = json.loads(get(api + str(i)))
        if api == MET:
            assert o['isPublicDomain'], name
            url = o['primaryImage']
        else:
            assert o['data']['share_license_status'] == 'CC0', name
            url = o['data']['images']['print']['url']
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'wb') as f:
            f.write(get(url))
    return path


def lum(a):
    return a @ np.array([0.299, 0.587, 0.114], np.float32)


def soft(a, r):
    """Weichzeichnen ohne Umlauf (für Bilder, die noch keine Kachel sind)"""
    if a.ndim == 3:
        return np.stack([soft(a[..., k], r) for k in range(a.shape[2])], -1)
    n = int(r * 3) + 1
    p = np.pad(a, n, 'edge')
    fx, fy = np.meshgrid(np.fft.rfftfreq(p.shape[1]), np.fft.fftfreq(p.shape[0]))
    g = np.exp(-2 * np.pi**2 * r * r * (fx**2 + fy**2))
    return np.fft.irfft2(np.fft.rfft2(p) * g, p.shape)[n:-n, n:-n].astype(np.float32)


def flood(mask, seed):
    """Alle Stellen der Maske, die von `seed` aus zusammenhängend erreichbar sind (mit Umlauf an den Rändern)"""
    r = seed & mask
    for k in range(120):
        before = r.sum()
        for _ in range(2):
            run = np.cumsum(~mask, 1) + np.arange(mask.shape[0])[:, None] * (mask.shape[1] + 1)
            r = (np.bincount(run.ravel(), r.ravel()) > 0)[run] & mask
            mask, r = mask.T, r.T
        mask, r = (np.roll(q, (q.shape[0] // 2, q.shape[1] // 2), (0, 1)) for q in (mask, r))
        if k % 2 and r.sum() == before:
            break
    return r


def crop(name, x, y, w, ov, stretch=1.0, folds=()):
    """Ausschnitt ab (x, y), Breite w (Anteile des Fotos), auf Kachel + Überlappung skaliert. folds: senkrechte Falze (x)"""
    im = Image.open(fetch(name)).convert('RGB')
    iw, ih = im.size
    cw = w * iw
    ch = cw * (H + ov) / (W + ov) * stretch
    assert x + w <= 1.001 and y * ih + ch <= ih + 1, f'{name}: Ausschnitt ragt hinaus ({y + ch / ih:.3f})'
    a = np.asarray(im.resize((W + ov, H + ov), Image.LANCZOS, box=(x * iw, y * ih, min(iw, x * iw + cw), min(ih, y * ih + ch))), np.float32) / 255
    for f in folds:
        c = (f - x) / w * (W + ov)
        if 30 < c < W + ov - 30:
            a = unfold(a, c)
    return a


def unfold(a, c, r=16, k=7):
    """Falz eines Wandschirms schließen: je Zeile die dunkelste Stelle nahe c suchen und darüber hinweg überblenden"""
    x0 = int(c) - r
    d = soft(lum(a[:, x0 : x0 + 2 * r]), 0.8)
    d = np.stack([np.convolve(np.pad(d[:, i], 20, 'edge'), np.ones(41) / 41, 'valid') for i in range(2 * r)], 1)
    m = x0 + d.argmin(1)
    out, t = a.copy(), np.linspace(0, 1, 2 * k + 1)[None, :, None]
    rows = np.arange(a.shape[0])
    lo = np.stack([a[rows, np.clip(m - k - i, 0, a.shape[1] - 1)] for i in range(4)]).mean(0)
    hi = np.stack([a[rows, np.clip(m + k + i, 0, a.shape[1] - 1)] for i in range(4)]).mean(0)
    grain = (a - soft(a, 2.5))[rows[:, None], np.clip(m[:, None] + 24 + np.arange(2 * k + 1), 0, a.shape[1] - 1)]
    out[rows[:, None], np.clip(m[:, None] - k + np.arange(2 * k + 1), 0, a.shape[1] - 1)] = lo[:, None] * (1 - t) + hi[:, None] * t + grain
    return out


def path(cost, closed):
    """Weg der kleinsten Kosten von oben nach unten; closed: endet, wo er beginnt"""
    n, w = cost.shape

    def run(start=None):
        c = cost.copy()
        if start is not None:
            c[0] = 1e6
            c[0, start] = cost[0, start]
        back = np.zeros((n, w), int)
        for i in range(1, n):
            p = np.pad(c[i - 1], 1, constant_values=1e9)
            q = np.stack([p[:-2], p[1:-1], p[2:]])
            j = q.argmin(0)
            back[i] = np.arange(w) + j - 1
            c[i] += q[j, np.arange(w)]
        e = int(c[-1].argmin()) if start is None else start
        total, out = c[-1, e], np.zeros(n, int)
        for i in range(n - 1, -1, -1):
            out[i] = e
            e = back[i, e] if i else e
        return total, out

    return min((run(s) for s in range(4, w - 4, 7)), key=lambda r: r[0])[1] if closed else run()[1]


def wrap(a, ov, closed):
    """Rechten Rand in den linken übergehen lassen: Feines wechselt an der Naht, Flächenfarbe über die ganze Breite"""
    h, w = a.shape[0], a.shape[1] - ov
    left, right = a[:, :ov], a[:, w:]
    d = soft(np.abs(left - right).sum(-1) + 0.6 * np.abs(np.gradient(lum(left), axis=1) - np.gradient(lum(right), axis=1)), 1.5) + 0.02
    s = path(d.astype(np.float64), closed)
    far = np.arange(ov)[None] - s[:, None]
    fine, wide = (step(-r, r, far.astype(np.float32))[..., None] for r in (2.0, 26.0))
    edge = step(0, 0.25, np.minimum(np.arange(ov), ov - 1 - np.arange(ov)).astype(np.float32) / ov)[None, :, None]
    wide = mix(step(0, 1, (np.arange(ov) / ov).astype(np.float32))[None, :, None], wide, edge[..., 0])
    lo = soft(a, 12)
    ll, lr = lo[:, :ov], lo[:, w:]
    return np.concatenate([(right - lr) * (1 - fine) + (left - ll) * fine + lr * (1 - wide) + ll * wide, a[:, ov:w]], 1)


def tile(name, x, y, w, ov=150, focus=(0.5, 0.5), **kw):
    """Nahtlose Kachel; focus: Stelle, die in der Mitte der Waffe liegt"""
    a = wrap(crop(name, x, y, w, ov, **kw), ov, False)
    a = wrap(a.swapaxes(0, 1), ov, True).swapaxes(0, 1)
    return np.clip(np.roll(a, (-int(focus[1] * H), -int(focus[0] * W)), (0, 1)), 0, 1).astype(np.float32)


def grade(a, lo=0.0, hi=1.0, gamma=1.0, sat=1.0):
    a = np.clip((a - lo) / (hi - lo), 0, 1) ** gamma
    g = lum(a)[..., None]
    return np.clip(g + (a - g) * sat, 0, 1)


def hsv(a):
    mx, mn = a.max(-1), a.min(-1)
    d = np.maximum(mx - mn, 1e-5)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    return h, d / np.maximum(mx, 1e-5), mx


def leaf(seed, n=9):
    """Blattgold: quadratische Blätter mit überlappenden Kanten, feine Risse; (Farbe, Höhe, Rauheit)"""
    r = np.random.default_rng(seed)
    wob = (noise(seed + 1, 2, 2) - 0.5) * 0.012
    x, y = (U + wob) * n, (V - wob) * n
    ix, iy = np.floor(x).astype(int) % (2 * n), np.floor(y).astype(int) % n
    tone = r.random((n, 2 * n)).astype(np.float32)[iy, ix]
    fx, fy = x - np.floor(x), y - np.floor(y)
    e = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy)) / n
    seam = 1 - step(0.0, 0.0035, e.astype(np.float32))
    g = noise(seed + 2, 6, 1.1)
    c = ramp(np.clip(0.18 + 0.3 * tone + 0.45 * g + 0.2 * seam, 0, 1), [(0, 0x8E5B14), (0.35, 0xCB902C), (0.7, 0xEBC15C), (1, 0xFFECAE)])
    return c, tone * 0.25 + seam * 0.35 + 0.35 * noise(seed + 3, 24, 1.0), 0.24 + 0.16 * noise(seed + 4, 12, 0.9) - 0.05 * tone


def weave(n=300):
    """Leinenbindung: (Höhe, Wechsel der Fäden)"""
    x, y = U * n, V * n
    return (0.5 + 0.5 * np.sin(np.pi * x * 2) * np.sin(np.pi * y * 2)).astype(np.float32)


# ------------------------------------------------------------------ Werke


@art
def wave():
    """Die große Welle vor Kanagawa: Himmel aus Blattgold, Wasser aus blauem Email, Gischt aus Perlmutt"""
    a = tile('wave', 0.125, 0.135, 0.87, focus=(0.26, 0.42))
    l = lum(a)
    hu, s, v = hsv(a)
    # Himmel: zusammenhängende Papierfläche, begrenzt von den blauen Umrissen der Gischt
    paper = blur(l, 0.8) > 0.46
    crowd = blur((blur(l, 0.6) < 0.5).astype(np.float32), 11)
    sky = flood(paper & (crowd < 0.05), blur((~paper).astype(np.float32), 40) < 0.004)
    for _ in range(26):  # bis an den nächsten Umriss wachsen
        sky = sky | (paper & (blur(sky.astype(np.float32), 0.8) > 0.12))
    sky = step(0.3, 0.7, blur(sky.astype(np.float32), 1.0)) * step(0.36, 0.5, l)
    gc, gh, gr = leaf(31)
    blue = step(0.02, 0.2, a[..., 2] - a[..., 0] + 0.08)
    c = grade(a, 0.06, 0.88, 1.0, 1.35)
    c = mix(c, c * np.array([0.62, 0.86, 1.12], np.float32), blue * 0.8)
    c = mix(c, np.array([1, 0.985, 0.95], np.float32) * np.clip(l * 1.18, 0, 1)[..., None], step(0.55, 0.75, l) * (1 - sky))
    c = mix(c, gc * (0.75 + 0.3 * step(0.4, 0.8, l))[..., None], sky)
    ink = 1 - step(0.18, 0.42, l)
    foam = step(0.6, 0.78, l) * (1 - sky)
    h = blur(foam, 1.4) * 0.9 + sky * gh * 0.45 - blur(ink, 0.8) * 0.25
    rough = mix(mix(np.full((H, W), 0.16, np.float32), 0.24, foam), gr, sky)
    return Paint(c, h, 2.6, rough, sky, 0, foam * 0.55 + blue * (1 - sky) * 0.12)


@art
def fuji():
    """Roter Fuji: Der Berg aus gehämmertem Kupfer, der Himmel aus Lack"""
    a = tile('fuji', 0.13, 0.06, 0.83, focus=(0.6, 0.42))
    l = lum(a)
    red = step(0.04, 0.2, a[..., 0] - a[..., 2])
    c = grade(a, 0.1, 0.92, 1.3, 1.65)
    ham = cells(41, 90, 45, 0.9)[0]
    copper = ramp(np.clip(l * 0.8 + 0.25 * noise(42, 8, 1.2) - 0.12, 0, 1), [(0, 0x5A1A0C), (0.45, 0xC24A26), (0.75, 0xF0895A), (1, 0xFFD2B0)])
    c = mix(c, copper, red * 0.85)
    white = step(0.66, 0.8, l) * (1 - red)
    h = red * (0.6 - ham * 14 * 0.6) + white * 0.35 + 0.1 * noise(43, 60, 0.6)
    return Paint(c, h, 2.0, mix(mix(np.full((H, W), 0.2, np.float32), 0.3, red), 0.28, white), red * 0.92, 0, white * 0.4)


@art
def cypress():
    """Weizenfeld mit Zypressen: dicker Ölauftrag, jeder Pinselstrich ein Grat"""
    a = tile('cypress', 0.03, 0.2, 0.94, focus=(0.62, 0.45))
    l = lum(a)
    c = grade(a, 0.06, 0.92, 1.3, 1.6)
    d1, d2 = l - blur(l, 3), l - blur(l, 9)
    h = np.clip(0.5 + d1 * 2.2 + d2 * 1.6, 0, 1) + 0.05 * weave(230)
    return Paint(c, h, 4.2, 0.34 - 0.1 * np.clip(d2 * 4, 0, 1) + 0.12 * noise(51, 10, 1.0))


@art
def lilies():
    """Seerosen: weiches Öl, die Blüten schimmern"""
    a = tile('lilies', 0.06, 0.0, 0.865, focus=(0.55, 0.36))
    l = lum(a)
    c = grade(a, 0.14, 0.84, 1.25, 2.0)
    d = l - blur(l, 5)
    bloom = step(0.06, 0.2, l - blur(l, 60))
    h = np.clip(0.5 + d * 3.5, 0, 1) + bloom * 0.35 + 0.06 * weave(230)
    return Paint(c, h, 3.0, 0.3 - 0.1 * bloom + 0.1 * noise(61, 10, 1.0), 0, 0, bloom * 0.6)


@art
def vanitas():
    """Vanitas: der Schädel unter altem Firnis mit feinen Sprüngen"""
    a = tile('vanitas', 0.13, 0.03, 0.84, focus=(0.56, 0.58))
    l = lum(a)
    c = grade(a, 0.015, 0.82, 0.82, 1.35)
    crack = 1 - step(0.0, 0.0011, cells(71, 60, 30, 0.95)[1])
    crack *= step(0.35, 0.65, noise(72, 3, 1.6)) * 0.8
    c = c * (1 - 0.35 * crack[..., None])
    h = blur(np.clip(l - blur(l, 14), -0.2, 0.3), 1.2) * 1.8 - crack * 0.35
    return Paint(c, h, 2.4, 0.17 + 0.5 * crack + 0.08 * noise(73, 8, 1.2), 0, 0, 0)


@art
def irises():
    """Goldene Schwertlilien: Blattgold, darauf Blüten aus Lapislazuli und Blätter aus Malachit"""
    a = tile('irises', 0.175, 0.037, 0.762, focus=(0.42, 0.55), folds=(0.1785, 0.3395, 0.5, 0.6605, 0.8205))
    l = lum(a)
    warm = a[..., 0] - a[..., 2]
    plant = 1 - step(0.1, 0.24, warm - 0.35 * np.clip(0.5 - l, 0, 1))
    plant = step(0.3, 0.7, blur(plant, 0.9))
    blue = step(-0.02, 0.1, a[..., 2] - a[..., 1]) * plant
    gc, gh, gr = leaf(81, 8)
    lap = ramp(np.clip(l * 1.6 - 0.1, 0, 1), [(0, 0x050B2E), (0.35, 0x16329C), (0.7, 0x3F74E8), (1, 0xE4F0FF)])
    mal = ramp(np.clip(l * 1.7 - 0.25, 0, 1), [(0, 0x06301F), (0.5, 0x15824E), (1, 0x9BE3A4)])
    c = mix(gc, mix(mal, lap, blue), plant)
    c = c * (1 - 0.45 * np.clip(blur(plant, 5) - plant, 0, 1))[..., None]
    h = gh * 0.4 * (1 - plant) + blur(plant, 2.2) * 0.9 + np.clip(l - blur(l, 4), -0.1, 0.1) * 3 * plant
    return Paint(c, h, 3.0, mix(gr, 0.2, plant), 1 - plant, 0, blue * 0.3)


@art
def dragon():
    """Tuschedrache: Goldstaub auf schwarzem Lack, wie eine Schreibdose aus Kyōto"""
    a = tile('dragon', 0.185, 0.09, 0.74, focus=(0.34, 0.46), folds=(0.177, 0.3385, 0.5, 0.661, 0.822))
    l = lum(a)
    d = l - blur(l, 46)
    lines = np.clip((l - blur(l, 2.5)) * 6, -1, 1)
    g = step(0.012, 0.075, d + 0.06 * lines) * (0.72 + 0.28 * lines)
    g = np.clip(g * (0.55 + 0.75 * step(0.3, 0.7, noise(91, 30, 0.5))), 0, 1) ** 1.3
    gold = ramp(np.clip(0.3 + 0.5 * noise(92, 5, 1.4) + 0.3 * lines, 0, 1), [(0, 0x8A4B12), (0.4, 0xD69A35), (0.75, 0xFBD782), (1, 0xFFF3CB)])
    lac = ramp(noise(93, 1, 2.2, 7), [(0, 0x030203), (0.6, 0x0C0405), (1, 0x1C0608)])
    return Paint(mix(lac, gold, g), blur(g, 1.0) * 0.8 + 0.2 * lines * g, 2.6, mix(np.full((H, W), 0.12, np.float32), 0.3, g), g, 0, 0)


@art
def lion():
    """Löwentanz: Wandschirm in Goldgrund, Fell und Päonien erhaben aufgetragen"""
    a = tile('lion', 0.145, 0.093, 0.8, focus=(0.3, 0.52), folds=(0.1785, 0.3405, 0.4995, 0.6555, 0.8145))
    l = lum(a)
    hu, s, v = hsv(blur(a, 1.2))
    gold = step(0.055, 0.085, hu) * (1 - step(0.14, 0.18, hu)) * step(0.33, 0.45, s) * step(0.36, 0.5, v)
    gold *= 1 - step(0.02, 0.06, blur(np.abs(l - blur(l, 4)), 6))
    gold = step(0.35, 0.7, blur(gold, 4))
    gc, gh, gr = leaf(101, 9)
    c = grade(a, 0.05, 0.8, 0.9, 1.45)
    c = mix(c, gc * np.clip(0.55 + l * 0.75, 0, 1.15)[..., None], gold)
    d = l - blur(l, 5)
    h = gh * 0.35 * gold + (1 - gold) * (0.35 + d * 2.4)
    return Paint(c, h, 3.0, mix(np.full((H, W), 0.3, np.float32), gr, gold), gold, 0, 0)


@art
def durer():
    """Ritter, Tod und Teufel: der Kupferstich zurück ins Metall graviert, in brünierten Stahl"""
    a = tile('durer', 0.075, 0.24, 0.855, 110, focus=(0.55, 0.3))
    l = lum(a)
    big = blur(l, 7)
    s = np.clip(0.5 + (l - blur(l, 3.2)) * 3.6 + (big - 0.26) * 1.9, 0, 1)
    s = step(0.12, 0.8, s)
    st = ramp(np.clip(s * 0.85 + 0.15 * noise(111, 3, 1.6, ax=0.2), 0, 1), [(0, 0x0B0B0E), (0.25, 0x55565E), (0.55, 0xB4B5BD), (1, 0xF4F1EA)])
    warm = step(0.45, 0.75, noise(112, 1.5, 2.2))
    st = st * mix(np.array([1, 1, 1], np.float32), np.array([1.05, 0.93, 0.78], np.float32), warm)
    return Paint(st, blur(s, 0.7), 3.6, 0.62 - 0.4 * s + 0.05 * noise(113, 40, 0.5), 0.25 + 0.75 * step(0.15, 0.5, s))


@art
def unicorn():
    """Einhornwald: tausend Blüten, gewirkt aus Wolle, Seide und Goldfaden"""
    a = tile('unicorn', 0.05, 0.365, 0.9, focus=(0.42, 0.42))
    l = lum(a)
    c = grade(a, 0.05, 0.78, 0.9, 1.4)
    rib = (0.5 + 0.5 * np.sin(V * 2 * np.pi * 210)).astype(np.float32)
    thr = (0.5 + 0.5 * np.sin(U * 2 * np.pi * 150 + 3.1 * np.sin(np.floor(V * 210) * 2.4))).astype(np.float32)
    d = l - blur(l, 5)
    gold = step(0.05, 0.16, (a[..., 0] + a[..., 1]) / 2 - a[..., 2]) * step(0.42, 0.6, l)
    c = c * (0.86 + 0.2 * rib)[..., None]
    h = rib * 0.28 + thr * 0.12 + np.clip(0.5 + d * 2.5, 0, 1) * 0.8
    return Paint(c, h, 2.0, 0.78 - 0.34 * gold, gold * 0.55)


@art
def thief():
    """Erdbeerdieb: der berühmte Stoff von 1883, auf Metall als bunter Schmelz"""
    a = tile('thief', 0.0665, 0.147, 0.8735 * 2098 / 2048 * 0.985, 50, stretch=1.115, focus=(0.35, 0.3))
    l = lum(a)
    c = grade(a, 0.07, 0.86, 0.95, 1.5)
    base = step(0.0, 0.12, a[..., 2] - a[..., 0]) * (1 - step(0.28, 0.4, l))
    h = blur(1 - base, 1.6) * 0.7 + (l - blur(l, 4)) * 1.2
    return Paint(c, h, 2.4, mix(np.full((H, W), 0.26, np.float32), 0.4, base), base * 0.35)


@art
def honey():
    """Geißblatt: Leinen von William Morris, von Hand bedruckt"""
    a = tile('honey', 0.045, 0.2, 0.9, focus=(0.5, 0.5))
    l = lum(a)
    c = grade(a, 0.1, 0.85, 1.0, 1.5)
    wv = weave(250)
    return Paint(c * (0.9 + 0.14 * wv)[..., None], wv * 0.35 + np.clip(0.5 + (l - blur(l, 5)) * 2, 0, 1) * 0.6, 1.8, 0.74 - 0.1 * step(0.5, 0.75, l))


if __name__ == '__main__':
    from paint import lit

    args = sys.argv[1:]
    show = args.pop(args.index('--schau') + 1) if '--schau' in args else None
    args = [a for a in args if a != '--schau']
    if not args:
        sys.exit(__doc__)
    DIR = args.pop(0)
    out = os.path.join(ROOT, 'apps', 'web', 'public', 'assets', 'paint')
    for name in args or P:
        p = P[name]()
        p.save(os.path.join(out, name + '.webp'), 66 if name == 'durer' else 76)
        if show:
            Image.fromarray((lit(p) * 255).astype(np.uint8)).save(os.path.join(show, name + '.jpg'), quality=90)
        print(f"{name:10} {os.path.getsize(os.path.join(out, name + '.webp')) / 1e6:.2f} MB", flush=True)
