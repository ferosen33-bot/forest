#!/usr/bin/env python3
"""Böden für das Gelände: Poly-Haven-Materialien (CC0) → assets/land/<schicht>_{c.webp,n.jpg,m.jpg}

  python3 -I tools/assets/convert_ground.py <Ordner mit <id>/{diff,nor,arm,disp}.jpg> [schicht …]

c = Farbe 4096², n = Normale (OpenGL) 4096², m = 2048²: R Verschattung, G Rauheit, B Höhe (0 tief … 1 hoch, je Schicht
auf den vollen Bereich gezogen; danach entscheidet sich, welche Schicht am Übergang oben liegt).
"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = os.path.join(ROOT, 'apps', 'web', 'public', 'assets', 'land')
# Schicht: Vorlage, Farbabgleich (trockener Strandsand ist heller als die feuchten Aufnahmen)
LAYERS = {
    'sand': ('sand_03', (1.74, 1.7, 1.62)),
    'damp': ('damp_beach_sand', (1.34, 1.33, 1.3)),
    'grass': ('forrest_ground_01', (0.8, 0.9, 0.7)),
    'path': ('grass_path_3', (1.2, 1.14, 1.06)),
    'rock': ('rock_face_03', (1.0, 1.02, 1.03)),
    'petals': ('flower_scattered_dirt', (1.02, 1.12, 1.1)),
}


def make(src, name):
    uid, k = LAYERS[name]
    d = os.path.join(src, uid)
    # Multiplizieren im linearen Raum, die hellsten Stellen laufen weich aus
    v = np.arange(256) / 255
    lin = np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
    c = np.asarray(Image.open(os.path.join(d, 'diff.jpg')).convert('RGB'))
    out = np.empty_like(c)
    for i in range(3):
        g = lin * k[i] ** 2.2
        g = np.where(g > 0.7, 0.7 + 0.3 * (1 - np.exp(-(g - 0.7) / 0.3)), g)
        s = np.where(g <= 0.0031308, g * 12.92, 1.055 * np.maximum(g, 1e-9) ** (1 / 2.4) - 0.055)
        out[..., i] = np.clip(s * 255 + 0.5, 0, 255).astype(np.uint8)[c[..., i]]
    Image.fromarray(out).save(os.path.join(OUT, f'{name}_c.webp'), quality=86, method=5)
    Image.open(os.path.join(d, 'nor.jpg')).convert('RGB').save(os.path.join(OUT, f'{name}_n.jpg'), quality=86, subsampling=0, optimize=True)
    size = (2048, 2048)
    arm = np.asarray(Image.open(os.path.join(d, 'arm.jpg')).convert('RGB').resize(size, Image.LANCZOS))
    h = np.asarray(Image.open(os.path.join(d, 'disp.jpg')).convert('L').resize(size, Image.LANCZOS)).astype(np.float32)
    lo, hi = np.percentile(h, [1, 99])
    h = np.clip((h - lo) / max(hi - lo, 1) * 255, 0, 255).astype(np.uint8)
    Image.fromarray(np.dstack([arm[..., 0], arm[..., 1], h])).save(os.path.join(OUT, f'{name}_m.jpg'), quality=88, subsampling=0, optimize=True)
    return name, [int(x) for x in out[::16, ::16].reshape(-1, 3).mean(0)], sum(os.path.getsize(os.path.join(OUT, f'{name}_{f}')) for f in ('c.webp', 'n.jpg', 'm.jpg')) >> 10


if __name__ == '__main__':
    src, *ids = sys.argv[1:]
    os.makedirs(OUT, exist_ok=True)
    with ProcessPoolExecutor(3) as ex:
        for r in ex.map(make, [src] * len(ids or LAYERS), ids or list(LAYERS)):
            print(*r)
