#!/usr/bin/env python3
"""
Oberflächen der Bauten auf LOWTIDE aus Poly-Haven-Aufnahmen (CC0): verwittertes Holz, abblätternde Farbe, Altholz, Wellblech.

  python3 -I tools/assets/convert_lowtide.py <Quellordner>

Farbe und Relief bleiben in 4K, die Mischkarte (r = Verschattung, g = Rauheit, b = Metall) in 2K. Gibt je Oberfläche die
mittlere Farbe (linear) aus, beim Wellblech dazu Wellenabstand und -lage für die Geometrie.
"""
import os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
src = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../apps/web/public/assets/land')
SPEC = {'drift': 'rough_wood', 'teal': 'blue_painted_planks', 'scrap': 'worn_planks', 'tin': 'worn_corrugated_iron'}

def one(q):
    i, name = q
    d = os.path.join(src, name)
    im = lambda n: Image.open(os.path.join(d, n + '.jpg')).convert('RGB')
    c = im('diff')
    c.save(f'{OUT}/{i}_c.webp', quality=90, method=4)
    im('nor').save(f'{OUT}/{i}_n.jpg', quality=91, subsampling=0)
    im('arm').resize((2048, 2048), Image.LANCZOS).save(f'{OUT}/{i}_m.jpg', quality=88)
    a = (np.asarray(c.resize((256, 256), Image.BOX)) / 255.0) ** 2.2
    s = f"{i}: {c.size[0]} px, Mittel linear {[round(float(v), 3) for v in a.mean((0, 1))]}, sRGB {[round(float(v) ** (1 / 2.2) * 255) for v in a.mean((0, 1))]}"
    if i == 'tin':
        h = np.asarray(Image.open(os.path.join(d, 'disp.jpg')).convert('L').resize((2048, 2048), Image.BOX)).astype(float).mean(0)
        f = np.fft.rfft(h - h.mean())
        k = int(np.abs(f[8:80]).argmax()) + 8
        s += f', {k} Wellen je Bild, Phase {float(np.angle(f[k])):.2f}'
    return s

with ThreadPoolExecutor(4) as ex:
    for s in ex.map(one, SPEC.items()):
        print(s)
