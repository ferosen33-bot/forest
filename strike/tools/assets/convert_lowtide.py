#!/usr/bin/env python3
"""
Oberflächen der Bauten auf LOWTIDE aus Poly-Haven-Aufnahmen (CC0): verwittertes Holz, abblätternde Farbe, Altholz, Wellblech.

  python3 -I tools/assets/convert_lowtide.py <Quellordner> [lack]

Dazu `lack`: Eisen, das zu oft überstrichen wurde. Glatter Lack (green_metal_rust, entfärbt, damit ihn die Vertexfarbe
tönt) und darunter Rost (rusty_metal_04), der in Schuppen durchkommt; der blaue Kanal der Mischkarte sagt, wo.

Farbe und Relief bleiben in 4K, die Mischkarte (r = Verschattung, g = Rauheit, b = Metall) in 2K. Gibt je Oberfläche die
mittlere Farbe (linear) aus, beim Wellblech dazu Wellenabstand und -lage für die Geometrie.
"""
import os, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image, ImageFilter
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

def lack(_=None):
    N = 4096
    im = lambda d, n, m='RGB': np.asarray(Image.open(os.path.join(src, d, n + '.jpg')).convert(m).resize((N, N), Image.LANCZOS)).astype(np.float32) / 255
    def blur(a, r):
        # Kacheln laufen über den Rand: vor dem Weichzeichnen umlaufend erweitern
        p = min(N // 2, int(r * 3) + 1)
        q = Image.fromarray((np.clip(np.pad(a, p, mode='wrap'), 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))
        return np.asarray(q)[p:-p, p:-p].astype(np.float32) / 255
    paint, rust = im('green_metal_rust', 'diff'), im('rusty_metal_04', 'diff')
    lum = paint @ np.float32([0.25, 0.6, 0.15])
    lum = lum / np.median(lum)
    # Rost in der Aufnahme: deutlich mehr Rot als Blau
    red = np.clip((rust[..., 0] - rust[..., 2] - 0.1) * 9, 0, 1)
    # nur stellenweise: dort, wo die Aufnahme ohnehin großflächig rostet
    wide = 0.6 * blur(red, 26) + 0.4 * blur(red, 80)
    lim = np.quantile(wide, 0.90)
    chip = np.clip((red * 0.75 + (wide - lim) * 6 - 0.35) * 4, 0, 1) * np.clip((wide - lim + 0.05) * 14, 0, 1)
    chip = blur(chip, 0.8)
    chip = np.clip((chip - 0.3) * 2.6, 0, 1)
    rim = np.clip(blur(chip, 5) * 2.2, 0, 1) * (1 - chip)  # angehobene, verfärbte Kante
    # Rostfahnen: das Wasser zieht die Farbe nach unten
    run = chip.copy()
    for k in range(7):
        run = np.maximum(run, np.roll(run, 2 ** k, 0) * (0.985 ** (2 ** k)))
    run = np.clip(blur(run * (0.55 + 0.45 * im('rusty_metal_04', 'arm')[..., 1]), 2.5), 0, 1) * (1 - chip)
    base = np.clip(0.9 * lum, 0.3, 1.0)[..., None] * (1 - 0.32 * rim[..., None] * np.float32([0.5, 0.85, 1.0])) * (1 - 0.5 * run[..., None] * np.float32([0.22, 0.6, 0.95]))
    col = base * (1 - chip[..., None]) + np.clip(rust * 1.05, 0, 1) * chip[..., None]
    Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).save(f'{OUT}/lack_c.webp', quality=90, method=4)
    nP, nR = im('green_metal_rust', 'nor') * 2 - 1, im('rusty_metal_04', 'nor') * 2 - 1
    h = blur(chip, 1.6)
    gx = (np.roll(h, 1, 1) - np.roll(h, -1, 1)) * -2.2
    gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 2.2
    n = nP * (1 - chip[..., None]) + nR * chip[..., None]
    n[..., 0] += gx
    n[..., 1] += gy
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).save(f'{OUT}/lack_n.jpg', quality=91, subsampling=0)
    aP, aR = im('green_metal_rust', 'arm'), im('rusty_metal_04', 'arm')
    m = aP * (1 - chip[..., None]) + aR * chip[..., None]
    m[..., 1] = np.clip(m[..., 1] + 0.08 * (1 - chip), 0.2, 1)
    m[..., 2] = chip
    Image.fromarray((m * 255).astype(np.uint8)).resize((2048, 2048), Image.LANCZOS).save(f'{OUT}/lack_m.jpg', quality=88)
    lin = lambda a: [round(float(v), 3) for v in (a ** 2.2).mean((0, 1))]
    return f'lack: {N} px, Rost auf {chip.mean() * 100:.0f} % der Fläche, Lack linear {lin(base)}, Farbe sRGB {[round(float(v) * 255) for v in col.mean((0, 1))]}, Mischkarte {[round(float(v) * 255) for v in m.mean((0, 1))]}'

if len(sys.argv) > 2 and sys.argv[2] == 'lack':
    print(lack())
    sys.exit()
with ThreadPoolExecutor(4) as ex:
    for s in ex.map(one, SPEC.items()):
        print(s)
print(lack())
