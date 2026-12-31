#!/usr/bin/env python3
"""
Legt die Porträts aus portraits.cjs in ein Bild: vier Spalten, drei Zeilen (KRAWALL, DEAD AIR, Überlebende; je Figur 1–4).
Der Kopf sitzt danach bei allen an derselben Stelle.

Aufruf:  python3 -I tools/cast/pack.py <ordner mit png>
Ausgabe: apps/web/public/assets/cast/people.webp
"""
import os
import sys

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
W, H = 460, 575
FIGS = [k + ('' if i == 0 else str(i + 1)) for k in ('raven', 'aegis', 'survivor') for i in range(4)]

sheet = Image.new('RGBA', (W * 4, H * 3))
for i, f in enumerate(FIGS):
    im = Image.open(os.path.join(sys.argv[1], f + '.png')).convert('RGBA')
    a = np.asarray(im)[..., 3] > 60
    rows = np.nonzero(a.any(1))[0]
    top = rows[0]
    # Kopfmitte: Schwerpunkt der ersten 130 Zeilen unter dem Scheitel
    head = a[top + 20: top + 150]
    cx = int((head * np.arange(a.shape[1])).sum() / head.sum())
    # Ausschnitt: 660 px breit, Scheitel 7 % unter der Oberkante
    w, h = 660, 825
    x, y = cx - w // 2, top - int(h * 0.07)
    big = Image.new('RGBA', (im.width + 2 * w, im.height + 2 * h))
    big.paste(im, (w, h))
    sheet.paste(big.crop((x + w, y + h, x + 2 * w, y + 2 * h)).resize((W, H), Image.LANCZOS), ((i % 4) * W, (i // 4) * H))
    print(f, 'Kopf', cx, top)
out = os.path.join(ROOT, 'apps/web/public/assets/cast/people.webp')
os.makedirs(os.path.dirname(out), exist_ok=True)
sheet.save(out, quality=84, alpha_quality=88, method=6)
print(sheet.size, os.path.getsize(out) // 1024, 'KB')
