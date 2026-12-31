"""
Gras für LOWTIDE aus zwei gescannten Gräsern von Poly Haven (CC0: grass_medium_01, grass_medium_02):
ein gemeinsames Bild mit Büscheln, Rispen und einzelnen Halmen, dazu die Maße für den Zeichner.

  python3 -I tools/assets/convert_meadow.py <Ordner mit den Poly-Haven-Modellen>

Ergebnis: apps/web/public/assets/land/meadow_{c.webp,a.jpg} und apps/web/src/game/render/island/meadow.gen.ts
"""
import json, os, sys
import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../apps/web/public/assets/land')
GEN = os.path.join(HERE, '../../apps/web/src/game/render/island/meadow.gen.ts')
W, H = 4096, 2048
# Ausschnitte im 4K-Original: x0, y0, x1, y1 (unten am Wurzelansatz abgeschnitten), Maßstab im Zielbild
PARTS = {
    'tuft': ('grass_medium_01', 1.0, [(810, 3036, 2035, 3588), (2400, 3096, 3230, 3498), (110, 3560, 828, 4002), (970, 3640, 2050, 4032), (2360, 3530, 3240, 4070)]),
    'seed': ('grass_medium_01', 0.62, [(1960, 1258, 2384, 2456), (2790, 1180, 2892, 2286), (3830, 912, 4070, 2276)]),
    'blade': ('grass_medium_02', 0.5, [(116, 60, 720, 3950), (600, 668, 1232, 3982), (3508, 88, 4020, 4090), (2736, 696, 3400, 3660), (1470, 944, 1674, 2974)]),
    'dry': ('grass_medium_02', 0.5, [(1834, 224, 2514, 3124), (3250, 1064, 3486, 2540), (2250, 1828, 2594, 3292)]),
}


def spread(c, a, n=24):
    """Farbe über den Rand hinaus ziehen, damit kleine Bildstufen keinen dunklen Saum bekommen"""
    c, w = c.astype('f4') * a[..., None], a.astype('f4')
    lv = [(c, w)]
    while min(lv[-1][1].shape) > 4:
        p, q = lv[-1]
        h, k = p.shape[0] // 2 * 2, p.shape[1] // 2 * 2
        lv.append((sum(p[i:h:2, j:k:2] for i in (0, 1) for j in (0, 1)), sum(q[i:h:2, j:k:2] for i in (0, 1) for j in (0, 1))))
    out = lv[-1][0] / np.maximum(lv[-1][1], 1e-4)[..., None]
    for p, q in reversed(lv[:-1]):
        up = np.repeat(np.repeat(out, 2, 0), 2, 1)
        up = np.pad(up, ((0, max(0, p.shape[0] - up.shape[0])), (0, max(0, p.shape[1] - up.shape[1])), (0, 0)), 'edge')[: p.shape[0], : p.shape[1]]
        k = np.clip(q, 0, 1)[..., None]
        out = np.where(q[..., None] > 1e-4, p / np.maximum(q, 1e-4)[..., None], up) * k + up * (1 - k)
    return np.clip(out, 0, 255).astype('u1')


def main():
    src = sys.argv[1]
    im = {}
    for i in ('grass_medium_01', 'grass_medium_02'):
        im[i] = (Image.open(f'{src}/{i}/textures/{i}_diff_4k.jpg').convert('RGB'), Image.open(f'{src}/{i}/alpha.jpg').convert('L'))
    crops = []
    for kind, (i, k, boxes) in PARTS.items():
        for b in boxes:
            s = (round((b[2] - b[0]) * k), round((b[3] - b[1]) * k))
            crops.append((kind, im[i][0].crop(b).resize(s, Image.LANCZOS), im[i][1].crop(b).resize(s, Image.LANCZOS)))
    # jedes Teil an die höchste freie Stelle, hohe zuerst
    col, alp = Image.new('RGB', (W, H)), Image.new('L', (W, H))
    rects = {k: [] for k in PARTS}
    sky = np.zeros(W, int)
    for kind, c, a in sorted(crops, key=lambda t: -t[1].height):
        x = min(range(0, W - c.width - 12, 4), key=lambda q: (sky[q : q + c.width + 12].max(), q))
        y = int(sky[x : x + c.width + 12].max())
        sky[x : x + c.width + 12] = y + c.height + 12
        assert y + c.height <= H, (kind, x, y, c.size)
        col.paste(c, (x, y)), alp.paste(a, (x, y))
        rects[kind].append([round(x / W, 5), round(y / H, 5), round((x + c.width) / W, 5), round((y + c.height) / H, 5), round(c.width / c.height, 3)])
    A = np.asarray(alp).astype('f4') / 255
    A = np.clip((A - 0.12) / 0.8, 0, 1)
    C = spread(np.asarray(col), A)
    Image.fromarray(C).save(f'{OUT}/meadow_c.webp', quality=88, method=6)
    Image.fromarray((A * 255).astype('u1')).save(f'{OUT}/meadow_a.jpg', quality=90, optimize=True)
    with open(GEN, 'w') as f:
        f.write('/** Ausschnitte in land/meadow_c.webp (tools/assets/convert_meadow.py): u0, v0 (oben), u1, v1 (unten, Wurzel), Breite/Höhe */\n')
        f.write('export const MEADOW: Record<' + ' | '.join(f"'{k}'" for k in rects) + ', readonly (readonly [number, number, number, number, number])[]> = ' + json.dumps(rects, separators=(', ', ': ')).replace('"', '') + ';\n')
    for k in rects:
        print(k, len(rects[k]))
    print('Mittel der Büschel', (np.asarray(col)[A > 0.5]).mean(0).round())


if __name__ == '__main__':
    main()
