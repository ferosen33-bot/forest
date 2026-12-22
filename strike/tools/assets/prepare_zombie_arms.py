#!/usr/bin/env python3
"""
Bereitet die Ego-Arme der Zombies auf: „ZOMBIE HAND“ von Colin.Greenall (CC-BY 4.0, siehe CREDITS.md)
https://sketchfab.com/3d-models/zombie-hand-66ca5bfb6aeb421a8cbccd6db0ae1458

    python3 prepare_zombie_arms.py <Ordner mit scene.gltf, scene.bin, textures/>

Das Original ist ein einzelner, starrer Arm ohne Skelett. Änderungen:
- Skelett mit denselben Knochennamen wie fparms.gltf.json eingesetzt (Gelenke entlang der Mittellinien der Finger),
  Hautgewichte berechnet; die Bind-Pose behält die gekrümmten Finger des Originals;
- Ellbogen gestreckt, Unter- und Oberarm verlängert (der Unterarm war kürzer als die Hand), auf Meter gebracht;
- rechter Arm = Spiegelbild des linken;
- Texturen auf 2048/1024 px, Haut fahler und grünlicher, Blut an Fingern und Unterarm ergänzt.
"""
import base64
import heapq
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
SRC = sys.argv[1]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'apps/web/public/assets/characters')
g = json.load(open(os.path.join(SRC, 'scene.gltf')))
raw = open(os.path.join(SRC, 'scene.bin'), 'rb').read()


def acc(i):
    a = g['accessors'][i]
    v = g['bufferViews'][a['bufferView']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    t = {5126: np.float32, 5123: np.uint16, 5125: np.uint32}[a['componentType']]
    o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    st = v.get('byteStride') or n * t().nbytes
    return np.stack([np.frombuffer(raw, t, n, o + k * st) for k in range(a['count'])]).copy()


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


prim = g['meshes'][0]['primitives'][0]
A = prim['attributes']
P, N, UV = (acc(A[k]).astype(np.float64) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0'))
F = acc(prim['indices']).reshape(-1, 3).astype(np.int64)
M = np.eye(4)
for n in g['nodes']:
    if 'matrix' in n:
        M = M @ np.array(n['matrix']).reshape(4, 4).T
# In Millimeter des Originals; 180° um Z gedreht: Arm hängt nach −Y, Handfläche −X, Daumen +Z (linker Arm)
FLIP = np.array([-1.0, -1.0, 1.0])
key = {}
pid = np.array([key.setdefault(tuple(np.round(p, 5)), len(key)) for p in P])
P = (np.c_[P, np.ones(len(P))] @ M.T)[:, :3] * 1000 * FLIP
R3 = M[:3, :3] / np.cbrt(np.linalg.det(M[:3, :3]))
N = (N @ R3.T) * FLIP

# ------------------------------------------------------------------ Verschweißtes Netz, Zusammenhang, Wege
nw = len(key)
Q = np.zeros((nw, 3))
Q[pid] = P
f = pid[F]
adj = [{} for _ in range(nw)]
for t in f:
    for a, b in ((0, 1), (1, 2), (2, 0)):
        a, b = int(t[a]), int(t[b])
        if a != b:
            adj[a][b] = adj[b][a] = float(np.linalg.norm(Q[a] - Q[b]))
part = -np.ones(nw, int)
for i in range(nw):
    if part[i] < 0:
        part[i] = i
        st = [i]
        while st:
            for v in adj[st.pop()]:
                if part[v] < 0:
                    part[v] = i
                    st.append(v)
ids, cnt = np.unique(part, return_counts=True)
main = part == ids[cnt.argmax()]  # der Rest sind die fünf Fingernägel


def dist(start):
    D = np.full(nw, np.inf)
    D[start] = 0
    h = [(0.0, start)]
    while h:
        d, u = heapq.heappop(h)
        if d > D[u]:
            continue
        for v, w in adj[u].items():
            if d + w < D[v]:
                D[v] = d + w
                heapq.heappush(h, (d + w, v))
    return D


# ------------------------------------------------------------------ Gelenke (abgelesen an den Mittellinien der Finger)
FJ = {
    'index': [(-18.2, -65.2, 10.4), (-18.1, -76.0, 11.5), (-19.7, -81.2, 11.1)],
    'middle': [(-16.6, -65.0, 7.2), (-15.4, -75.5, 6.3), (-19.1, -80.9, 4.7)],
    'ring': [(-16.0, -64.8, 4.0), (-13.6, -73.5, 1.6), (-16.8, -77.8, 0.0)],
    'pinky': [(-16.3, -63.4, 1.2), (-14.5, -69.1, -3.6), (-16.4, -71.5, -4.5)],
    'thumb': [(-16.0, -50.5, 10.5), (-21.8, -59.9, 13.5), (-26.2, -63.4, 16.0)],
}
TIP = {'index': (-20.2, -85.2, 10.4), 'middle': (-22.5, -85.1, 3.1), 'ring': (-21.7, -79.5, -0.1), 'pinky': (-19.6, -72.6, -3.9), 'thumb': (-32.6, -67.3, 15.6)}
# Weg von der Kuppe bis zur Schwimmhaut: alles davor gehört eindeutig zu diesem Finger
WEB = {'index': 16.5, 'middle': 19.0, 'ring': 18.0, 'pinky': 12.5, 'thumb': 15.0}
ELBOW = np.array([-8.9, -14.0, 0.5])
WRIST = np.array([-13.0, -46.5, 5.8])
UPPER = np.array([-3.5, 16.0, 3.6])

BONES = ['upperarm', 'lowerarm', 'twist', 'hand'] + [f'{n}_0{k}' for n in FJ for k in (1, 2, 3)]
nb = len(BONES)
FN = list(FJ)

# ------------------------------------------------------------------ Hautgewichte
own = -np.ones(nw, int)
best = np.full(nw, np.inf)
for i, n in enumerate(FN):
    s = np.where(main)[0][np.argmin(np.linalg.norm(Q[main] - TIP[n], axis=1))]
    d = dist(int(s))
    m = (d < WEB[n]) & (d < best)
    own[m], best[m] = i, d[m]

Wt = np.zeros((nw, nb))
lat = np.zeros((nw, 5))
along = np.zeros((nw, 5))
for i, n in enumerate(FN):
    a, b = np.array(FJ[n][0]), np.array(FJ[n][1])
    u = (b - a) / np.linalg.norm(b - a)
    along[:, i] = (Q - a) @ u
    lat[:, i] = np.linalg.norm(Q - a - np.outer(along[:, i], u), axis=1)
soft = np.exp(-np.square(lat[:, :4]) / 9.0)
soft /= soft.sum(1, keepdims=True) + 1e-12
share = np.zeros((nw, 5))
share[:, :4] = soft * np.stack([ss(-2.5, 3.5, along[:, i]) for i in range(4)], 1)
# Daumenballen: um die Achse Daumenwurzel → Grundgelenk
th = ss(-1.0, 7.0, along[:, 4]) * (1 - ss(4.0, 8.5, lat[:, 4]))
share[:, :4] *= (1 - th)[:, None]
share[:, 4] = th
for i in range(5):
    m = own == i
    # innerhalb des Fingers nur dieser; am Grundgelenk weich in die Hand übergehend
    w = ss(-2.5, 3.5, along[m, i]) if i < 4 else np.maximum(th[m], ss(-1.0, 5.0, along[m, i]))
    share[m] = 0
    share[m, i] = w
arm = 1 - share.sum(1)
to_hand = ss(WRIST[1] + 3.5, WRIST[1] - 3.5, Q[:, 1])
to_twist = np.clip((ELBOW[1] - 3 - Q[:, 1]) / (ELBOW[1] - 3 - (WRIST[1] + 4)), 0, 1)
to_low = ss(ELBOW[1] + 5, ELBOW[1] - 5, Q[:, 1])
share *= to_hand[:, None]
arm = 1 - share.sum(1)
Wt[:, 3] = arm * to_hand
Wt[:, 2] = arm * (1 - to_hand) * to_twist * to_low
Wt[:, 1] = arm * (1 - to_hand) * (1 - to_twist) * to_low
Wt[:, 0] = arm * (1 - to_hand) * (1 - to_low)
for i, n in enumerate(FN):
    j = [np.array(x, float) for x in (*FJ[n], TIP[n])]
    # Grenze zwischen zwei Gliedern: Ebene durch das Gelenk, senkrecht zur Winkelhalbierenden
    def cut(k, r):
        d0, d1 = j[k] - j[k - 1], j[k + 1] - j[k]
        h = d0 / np.linalg.norm(d0) + d1 / np.linalg.norm(d1)
        return ss(-r, r, (Q - j[k]) @ (h / np.linalg.norm(h)))

    c1, c2 = cut(1, 1.7), cut(2, 1.4)
    c1, c2 = np.where(own == i, c1, 0), np.where(own == i, c2, 0)
    c2 = np.minimum(c2, c1)
    o = 4 + i * 3
    Wt[:, o], Wt[:, o + 1], Wt[:, o + 2] = share[:, i] * (1 - c1), share[:, i] * (c1 - c2), share[:, i] * c2
# leicht glätten (Schwimmhäute, Übergang Daumenballen)
nbr = [np.fromiter(a, int) for a in adj]
for _ in range(4):
    Wt = np.stack([Wt[i] if not len(nbr[i]) else Wt[i] * 0.5 + Wt[nbr[i]].mean(0) * 0.5 for i in range(nw)])
# Nägel bewegen sich starr mit dem Endglied
for c in ids:
    if c == ids[cnt.argmax()]:
        continue
    m = part == c
    k = np.argmin([np.linalg.norm(Q[m].mean(0) - TIP[n]) for n in FN])
    Wt[m] = 0
    Wt[m, 4 + k * 3 + 2] = 1
Wt /= Wt.sum(1, keepdims=True)

# ------------------------------------------------------------------ Ellbogen strecken: Ober- und Unterarm auf −Y drehen
DOWN = np.array([0.0, -1.0, 0.0])


def align(d):
    d = d / np.linalg.norm(d)
    v, c = np.cross(d, DOWN), d @ DOWN
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


RU, RL = align(ELBOW - UPPER), align(WRIST - ELBOW)
t = to_low[pid][:, None]
rel = P - ELBOW
P2 = (rel @ RU.T) * (1 - t) + (rel @ RL.T) * t
N2 = (N @ RU.T) * (1 - t) + (N @ RL.T) * t
mvj = lambda p: (np.array(p, float) - ELBOW) @ RL.T
wr = mvj(WRIST)
pos = {'lowerarm': np.zeros(3), 'hand': wr}
for n in FN:
    for k in range(3):
        pos[f'{n}_0{k + 1}'] = mvj(FJ[n][k])

# ------------------------------------------------------------------ Verlängern und auf Meter bringen
STRETCH, K = 1.55, 0.0047
Y1, Y0 = wr[1] + 9.0, wr[1] + 1.0  # Übergang knapp über dem Handgelenk
ys = np.linspace(-90, 60, 6001)
fac = 1 + (STRETCH - 1) * ss(Y0, Y1, ys)
acc_y = np.concatenate([[0], np.cumsum((fac[1:] + fac[:-1]) / 2 * np.diff(ys))])
acc_y += wr[1] - np.interp(wr[1], ys, acc_y)
my = lambda y: np.interp(y, ys, acc_y)
N2[:, 1] /= np.interp(P2[:, 1], ys, fac)
P2[:, 1] = my(P2[:, 1])
N2 /= np.linalg.norm(N2, axis=1, keepdims=True)
for k in pos:
    pos[k] = np.array([pos[k][0], my(pos[k][1]), pos[k][2]])
P2 *= K
pos = {k: v * K for k, v in pos.items()}
fore = np.linalg.norm(pos['hand'] - pos['lowerarm'])
pos['upperarm'] = pos['lowerarm'] + np.array([0, 0.27, 0])
pos['twist'] = pos['lowerarm'] * 0.15 + pos['hand'] * 0.85
# Schulterbreite wie bei den Handschuh-Armen
SHIFT = np.array([0.25, 0, 0])
P2 += SHIFT
pos = {k: v + SHIFT for k, v in pos.items()}
parent = {'upperarm': None, 'lowerarm': 'upperarm', 'twist': 'lowerarm', 'hand': 'twist'}
for n in FN:
    for k in (1, 2, 3):
        parent[f'{n}_0{k}'] = 'hand' if k == 1 else f'{n}_0{k - 1}'
print('Unterarm %.3f m, Hand bis Mittelfingerkuppe %.3f m, Handgelenk → Knöchel %.3f m' % (fore, abs(P2[:, 1].min() - pos['hand'][1]), np.linalg.norm(pos['middle_01'] - pos['hand'])))

W = Wt[pid]
order = np.argsort(-W, axis=1)[:, :4]
w4 = np.take_along_axis(W, order, 1)
w4 /= w4.sum(1, keepdims=True)
w8 = np.floor(w4 * 255 + 0.5).astype(int)
w8[:, 0] += 255 - w8.sum(1)

# ------------------------------------------------------------------ glTF schreiben
buf = bytearray()
views, accs = [], []


def add(arr, ctype, typ, target=None, minmax=False, norm=False):
    while len(buf) % 4:
        buf.append(0)
    b = arr.tobytes()
    views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(b), **({'target': target} if target else {})})
    buf.extend(b)
    a = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': len(arr), 'type': typ}
    if norm:
        a['normalized'] = True
    if minmax:
        a['min'], a['max'] = arr.min(0).tolist(), arr.max(0).tolist()
    accs.append(a)
    return len(accs) - 1


nodes, joints, inv, meshes, roots = [], [], [], [], []
uvi = add(UV.astype(np.float32), 5126, 'VEC2', 34962)
wi = add(w8.astype(np.uint8), 5121, 'VEC4', 34962, norm=True)
for side, sx in (('l', 1.0), ('r', -1.0)):
    mir = np.array([sx, 1, 1])
    base = len(nodes)
    for b in BONES:
        p = pos[b] * mir
        q = pos[parent[b]] * mir if parent[b] else np.zeros(3)
        nodes.append({'name': f'{b}_{side}', 'translation': [round(float(x), 6) for x in p - q]})
        joints.append(len(nodes) - 1)
        m = np.eye(4, dtype=np.float32)
        m[:3, 3] = -p
        inv.append(m.T)
    for i, b in enumerate(BONES):
        if parent[b]:
            nodes[base + BONES.index(parent[b])].setdefault('children', []).append(base + i)
    roots.append(base)
    tri = F if sx > 0 else F[:, ::-1]
    meshes.append({'name': f'arm_{side}', 'primitives': [{
        'attributes': {
            'POSITION': add((P2 * mir).astype(np.float32), 5126, 'VEC3', 34962, True),
            'NORMAL': add((N2 * mir).astype(np.float32), 5126, 'VEC3', 34962),
            'TEXCOORD_0': uvi,
            'JOINTS_0': add((order + base).astype(np.uint8), 5121, 'VEC4', 34962),
            'WEIGHTS_0': wi,
        },
        'indices': add(tri.reshape(-1).astype(np.uint16), 5123, 'SCALAR', 34963),
    }]})
ib = add(np.stack(inv).reshape(-1, 16).astype(np.float32), 5126, 'MAT4')
nodes.append({'name': 'mesh_l', 'mesh': 0, 'skin': 0})
nodes.append({'name': 'mesh_r', 'mesh': 1, 'skin': 0})
nodes.append({'name': 'zombiearms', 'children': [*roots, len(nodes) - 2, len(nodes) - 1]})
out = {
    'asset': {'version': '2.0', 'generator': 'prepare_zombie_arms.py', 'copyright': 'Colin.Greenall (Sketchfab), CC-BY 4.0'},
    'scene': 0,
    'scenes': [{'nodes': [len(nodes) - 1]}],
    'nodes': nodes,
    'meshes': meshes,
    'skins': [{'joints': joints, 'inverseBindMatrices': ib}],
    'accessors': accs,
    'bufferViews': views,
    'buffers': [{'byteLength': len(buf), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(bytes(buf)).decode()}],
}
json.dump(out, open(os.path.join(OUT, 'zombiearms.gltf.json'), 'w'), separators=(',', ':'))
print('Vertices je Arm', len(P), 'Dreiecke je Arm', len(F))

# ------------------------------------------------------------------ Texturen
R = 2048
tex = lambda n, s: Image.open(os.path.join(SRC, 'textures', n)).convert('RGB').resize((s, s), Image.LANCZOS)
# Lage im Raum je Texel (für Blut, das unabhängig von UV-Nähten verläuft)
POS = np.zeros((R, R, 3), np.float32)
hit = np.zeros((R, R), bool)
for t in F:
    uv = (UV[t] % 1.0) * R
    if np.ptp(uv, axis=0).max() > R / 2:
        continue
    x0, y0 = np.floor(uv.min(0)).astype(int) - 1
    x1, y1 = np.ceil(uv.max(0)).astype(int) + 1
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, R - 1), min(y1, R - 1)
    X, Y = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
    (ax, ay), (bx, by), (cx, cy) = uv
    det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if abs(det) < 1e-9:
        continue
    a = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / det
    b = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / det
    c = 1 - a - b
    m = (a > -0.25) & (b > -0.25) & (c > -0.25)
    v = a[..., None] * P2[t[0]] + b[..., None] * P2[t[1]] + c[..., None] * P2[t[2]]
    POS[y0:y1 + 1, x0:x1 + 1][m] = v[m]
    hit[y0:y1 + 1, x0:x1 + 1] |= m

rng = np.random.default_rng(7)
LAT = rng.random((64, 64, 64)).astype(np.float32)


def noise(p):
    i = np.floor(p).astype(int)
    fr = (p - i).astype(np.float32)
    fr = fr * fr * (3 - 2 * fr)
    r = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (fr[..., 0] if dx else 1 - fr[..., 0]) * (fr[..., 1] if dy else 1 - fr[..., 1]) * (fr[..., 2] if dz else 1 - fr[..., 2])
                r = r + w * LAT[(i[..., 0] + dx) % 64, (i[..., 1] + dy) % 64, (i[..., 2] + dz) % 64]
    return r


def fbm(p, o=4):
    return sum(noise(p * 2**k + 17.3 * k) * 0.5 ** (k + 1) for k in range(o)) / (1 - 0.5**o)


col = np.asarray(tex('lambert1_baseColor.png', R)).astype(np.float32) / 255
lum = (col @ np.array([0.3, 0.59, 0.11], np.float32))[..., None]
# fahle, grau-grünliche Haut mit mehr Kontrast; Adern und Falten dunkel und bläulich
ref = float(np.median(lum[hit]))
tone = np.clip(lum / ref, 0, 1.6) ** 1.7
skin = (lum + (col - lum) * 0.6) / np.maximum(lum, 0.02) * tone * ref
skin = skin * np.array([0.70, 0.74, 0.63], np.float32)
vein = np.clip(1.0 - tone, 0, 1)
skin = skin * (1 - vein * 0.5) + np.array([0.10, 0.115, 0.14], np.float32) * vein * 0.5
# Totenflecken: großflächig, weich, violett-grau
blot = ss(0.45, 0.7, fbm(POS * 26))[..., None]
skin = skin * (1 - blot * 0.55) + skin * np.array([0.66, 0.52, 0.60], np.float32) * blot * 0.55
# Schmutz in feinen Poren
skin *= 1 - 0.28 * ss(0.5, 0.75, fbm(POS * 210 + 3))[..., None]
# Blut: von den Fingerkuppen her, zum Handrücken hin in Fetzen auslaufend; einzelne Rinnsale und Spritzer
hy = float(pos['hand'][1])
tip = np.clip((hy - 0.045 - POS[..., 1]) / 0.115, 0, 1.2)
n1, n2 = fbm(POS * 70 + 40, 5), fbm(POS * np.array([170, 26, 170], np.float32) + 5)
coat = ss(0.42, 0.72, tip * 0.75 + (n1 - 0.5) * 1.1 + (n2 - 0.5) * 0.5)
run = ss(0.655, 0.70, n2) * ss(hy + 0.17, hy - 0.02, POS[..., 1]) * 0.9
spray = ss(0.735, 0.76, noise(POS * 330 + 11)) * ss(0.5, 0.62, fbm(POS * 22 + 71)) * ss(hy + 0.2, hy, POS[..., 1])
blood = np.clip(np.maximum(np.maximum(coat, run), spray), 0, 1)
blood = np.asarray(Image.fromarray((blood * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.0))).astype(np.float32)[..., None] / 255
thick = ss(0.4, 0.65, fbm(POS * 120 + 9))[..., None]
bc = np.array([0.20, 0.020, 0.014], np.float32) * (1 - thick) + np.array([0.085, 0.010, 0.008], np.float32) * thick
# dünnes Blut lässt Falten und Haut durchscheinen
cover = blood * (0.72 + 0.24 * thick)
res = skin * (1 - cover) * (1 - blood * np.array([0.05, 0.55, 0.6], np.float32)) + bc * (0.45 + 0.9 * np.clip(tone, 0, 1.2)) * cover
Image.fromarray((np.clip(res, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, 'zombiearms_col.jpg'), quality=88, subsampling=0)
tex('lambert1_normal.png', R).save(os.path.join(OUT, 'zombiearms_normal.jpg'), quality=82, subsampling=0)
orm = np.asarray(tex('lambert1_metallicRoughness.png', R)).astype(np.float32) / 255
print('ORM-Mittel', orm[hit].mean(0).round(2))
rough = np.clip(orm[..., 1:2], 0.45, 0.9) * (1 - blood) + (0.42 + 0.2 * thick) * blood
o3 = np.concatenate([np.ones_like(rough), rough, np.zeros_like(rough)], -1)
Image.fromarray((o3 * 255 + 0.5).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(os.path.join(OUT, 'zombiearms_orm.jpg'), quality=86)
