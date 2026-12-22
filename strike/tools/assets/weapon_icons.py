#!/usr/bin/env python3
"""Waffen-Symbole für Kill-Feed, Waffenleiste und Kaufmenü aus den 3D-Modellen des Spiels.

Seitenansicht (Lauf nach rechts) als weißes Bild mit Alphakanal: volle Deckung = Fläche, dünne Kerben an
Kanten zwischen Bauteilen. Die Farbe bestimmt das Stylesheet (CSS-Maske).
Aufruf: python3 -I tools/assets/weapon_icons.py   (schreibt nach apps/web/src/assets/icons)
"""
import base64
import json
import pathlib
import numpy as np
from PIL import Image, ImageFilter

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / 'apps/web/public/assets/weapons'
OUT = ROOT / 'apps/web/src/assets/icons'
SS = 4  # Überabtastung
MAXW, MAXH = 220, 72
TYPES = {5120: ('i1', 127), 5121: ('u1', 255), 5122: ('<i2', 32767), 5123: ('<u2', 65535), 5125: ('<u4', 1), 5126: ('<f4', 1)}
N = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def accessor(d, blob, i):
    a = d['accessors'][i]
    v = d['bufferViews'][a['bufferView']]
    t, m = TYPES[a['componentType']]
    n = N[a['type']]
    size = np.dtype(t).itemsize * n
    stride = v.get('byteStride') or size
    off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    raw = np.frombuffer(blob, 'u1', count=stride * (a['count'] - 1) + size, offset=off)
    rows = np.lib.stride_tricks.as_strided(raw, (a['count'], size), (stride, 1)).copy()
    out = rows.view(t).reshape(a['count'], n)
    return np.maximum(out / m, -1.0) if a.get('normalized') else out


def quat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def triangles(path):
    d = json.loads(path.read_text())
    blob = base64.b64decode(d['buffers'][0]['uri'].split(',', 1)[1])
    tris = []

    def walk(i, M):
        n = d['nodes'][i]
        L = np.eye(4)
        if 'matrix' in n:
            L = np.array(n['matrix']).reshape(4, 4).T
        else:
            L[:3, :3] = quat(n.get('rotation', [0, 0, 0, 1])) * np.array(n.get('scale', [1, 1, 1]))
            L[:3, 3] = n.get('translation', [0, 0, 0])
        M = M @ L
        if 'mesh' in n:
            for p in d['meshes'][n['mesh']]['primitives']:
                pos = accessor(d, blob, p['attributes']['POSITION']).astype(float)
                pos = pos @ M[:3, :3].T + M[:3, 3]
                idx = accessor(d, blob, p['indices']).reshape(-1).astype(int) if 'indices' in p else np.arange(len(pos))
                tris.append(pos[idx].reshape(-1, 3, 3))
        for c in n.get('children', []):
            walk(c, M)

    for r in d['scenes'][d.get('scene', 0)]['nodes']:
        walk(r, np.eye(4))
    return np.concatenate(tris)


def render(tri, upright):
    # Seitenansicht: Lauf (−z) nach rechts, y nach oben, Blick entlang −x; Granaten stehen aufrecht
    P = np.stack([-tri[..., 2], tri[..., 1], tri[..., 0]], -1)
    lo, hi = P.reshape(-1, 3).min(0), P.reshape(-1, 3).max(0)
    w, h = hi[0] - lo[0], hi[1] - lo[1]
    s = min(MAXW / w, MAXH / h) * SS
    W, H = int(np.ceil(w * s)) + 8 * SS, int(np.ceil(h * s)) + 8 * SS
    X = (P[..., 0] - lo[0]) * s + 4 * SS
    Y = H - ((P[..., 1] - lo[1]) * s + 4 * SS)
    Z = P[..., 2] * s
    zb = np.full((H, W), -1e9)
    nb = np.zeros((H, W, 3))
    e1, e2 = P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]
    nor = np.cross(e1, e2)
    ln = np.linalg.norm(nor, axis=1)
    keep = ln > 1e-12
    nor[keep] /= ln[keep, None]
    nor *= np.where(nor[:, 2:3] < 0, -1, 1)
    for t in np.nonzero(keep)[0]:
        x, y, z = X[t], Y[t], Z[t]
        x0, x1 = max(0, int(x.min())), min(W - 1, int(x.max()) + 1)
        y0, y1 = max(0, int(y.min())), min(H - 1, int(y.max()) + 1)
        det = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
        if abs(det) < 1e-9 or x1 < x0 or y1 < y0:
            continue
        gy, gx = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        a = ((y[1] - y[2]) * (gx - x[2]) + (x[2] - x[1]) * (gy - y[2])) / det
        b = ((y[2] - y[0]) * (gx - x[2]) + (x[0] - x[2]) * (gy - y[2])) / det
        c = 1 - a - b
        m = (a >= -1e-3) & (b >= -1e-3) & (c >= -1e-3)
        if not m.any():
            continue
        zz = a * z[0] + b * z[1] + c * z[2]
        sub = zb[y0:y1 + 1, x0:x1 + 1]
        m &= zz > sub
        sub[m] = zz[m]
        nb[y0:y1 + 1, x0:x1 + 1][m] = nor[t]
    solid = zb > -1e8
    # Kerben: Sprung in der Tiefe oder deutlicher Knick der Oberfläche innerhalb der Fläche
    edge = np.zeros((H, W), bool)
    for dy, dx in ((0, 2), (2, 0)):
        a = (slice(0, H - dy), slice(0, W - dx))
        b = (slice(dy, H), slice(dx, W))
        both = solid[a] & solid[b]
        jump = np.abs(zb[a] - zb[b]) > 0.012 * max(w, h) * s
        bend = (nb[a] * nb[b]).sum(-1) < 0.62
        edge[a] |= both & (jump | bend)
    e = Image.fromarray((edge * 255).astype('u1')).filter(ImageFilter.MaxFilter(3))
    e = np.asarray(e, float) / 255
    # helle Oberseiten, etwas dunklere Unterseiten geben Form
    shade = np.clip(0.86 + 0.16 * nb[..., 1], 0.68, 1)
    alpha = solid * np.where(e > 0.5, 0.42, shade)
    im = Image.fromarray((alpha * 255).astype('u1')).resize((W // SS, H // SS), Image.LANCZOS)
    im = im.crop(im.getbbox())
    out = Image.new('LA', im.size, 255)
    out.putalpha(im)
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for f in sorted(SRC.glob('*.gltf.json')):
        name = f.name.split('.')[0]
        im = render(triangles(f), name in ('frag', 'flash', 'smoke', 'fire'))
        im.save(OUT / f'{name}.png', optimize=True)
        print(name, im.size, (OUT / f'{name}.png').stat().st_size, 'B')


main()
