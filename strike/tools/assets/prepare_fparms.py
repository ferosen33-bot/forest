#!/usr/bin/env python3
"""
Bereitet die Ego-Arme auf: „Gloves for fps game“ von bobeer (CC-BY 4.0, siehe CREDITS.md)
https://sketchfab.com/3d-models/gloves-for-fps-game-3b321da343714e9597e3e86af8a0a7a6

    python3 prepare_fparms.py <Ordner mit scene.gltf, scene.bin, textures/>

Änderungen gegenüber dem Original:
- nur der linke Arm wird übernommen, der rechte ist sein exaktes Spiegelbild (gleiche Griffposen für beide Hände);
- Skelett neu benannt und auf Meter gebracht, Knochen in der Bind-Pose achsparallel; Handgelenk an die anatomisch
  richtige Stelle verlegt (vorher knickte die Hand mitten im Handballen), Unterarm mit eigenem Drehknochen, der die
  Handdrehung gleichmäßig über den Ärmel verteilt;
- Netz einmal unterteilt (gekrümmt, nach Vertexnormalen), damit die Umrisse des Ärmels rund sind;
- Texturen auf 2048/1024 px, Stoff- und Handschuhfarben je Team umgefärbt.
"""
import base64
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC = sys.argv[1]
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'apps/web/public/assets/characters')

g = json.load(open(os.path.join(SRC, 'scene.gltf')))
raw = open(os.path.join(SRC, 'scene.bin'), 'rb').read()


def acc(i):
    a = g['accessors'][i]
    v = g['bufferViews'][a['bufferView']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    t = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a['componentType']]
    o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    st = v.get('byteStride') or n * t().nbytes
    return np.stack([np.frombuffer(raw, t, n, o + k * st) for k in range(a['count'])]).copy()


skin = g['skins'][0]
src_names = [g['nodes'][j]['name'] for j in skin['joints']]
ibm = acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
jpos = {n: np.linalg.inv(m)[:3, 3] for n, m in zip(src_names, ibm)}

prim = next(m for m in g['meshes'] if m['name'].startswith('Lplam'))['primitives'][0]
A = prim['attributes']
P, N, UV = (acc(A[k]).astype(np.float64) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0'))
JO, WE = acc(A['JOINTS_0']), acc(A['WEIGHTS_0']).astype(np.float64)
F = acc(prim['indices']).reshape(-1, 3).astype(np.int64)

# ------------------------------------------------------------------ Skelett
BONES = ['upperarm', 'lowerarm', 'twist', 'hand']
SRC_OF = {'upperarm': 'joint_00', 'lowerarm': 'joint2_01', 'twist': 'joint3_03'}
FINGERS = {
    'index': ['joint5_05', 'joint18_04', 'joint19_07'],
    'middle': ['joint6_08', 'joint7_09', 'joint8_010'],
    'ring': ['joint10_012', 'joint11_013', 'joint12_014'],
    'pinky': ['joint14_016', 'joint15_017', 'joint16_018'],
    'thumb': ['joint21_020', 'joint22_021', 'joint23_022'],
}
TIPS = {'index': 'joint20_06', 'middle': 'joint9_011', 'ring': 'joint13_015', 'pinky': 'joint17_019'}
bone_pos = {b: jpos[s] for b, s in SRC_OF.items()}
wrist_y = -30.0
bone_pos['hand'] = np.array([jpos['joint3_03'][0], wrist_y, jpos['joint3_03'][2]])
# Arm genau gestreckt auf einer Linie (Ellbogen lag 1 cm daneben): macht IK und Drehknochen exakt
for b in ('upperarm', 'lowerarm', 'twist'):
    bone_pos[b] = np.array([bone_pos['hand'][0], bone_pos[b][1], bone_pos['hand'][2]])
parent = {'upperarm': None, 'lowerarm': 'upperarm', 'twist': 'lowerarm', 'hand': 'twist'}
remap = {'joint_00': 'upperarm'}
for f, js in FINGERS.items():
    for k, j in enumerate(js):
        b = f'{f}_0{k + 1}'
        BONES.append(b)
        bone_pos[b] = jpos[j]
        parent[b] = 'hand' if k == 0 else f'{f}_0{k}'
        remap[j] = b
    if f in TIPS:
        remap[TIPS[f]] = f'{f}_03'

nb = len(BONES)
W = np.zeros((len(P), nb))
for v in range(len(P)):
    for k in range(4):
        w = WE[v, k]
        if w <= 0:
            continue
        n = src_names[JO[v, k]]
        # Unterarm, Handgelenk, Mittelhand: gemeinsam gesammelt und unten neu aufgeteilt
        W[v, BONES.index(remap.get(n, 'lowerarm'))] += w
W /= W.sum(1, keepdims=True)


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


y = P[:, 1]
mass = W[:, 1].copy()
to_hand = ss(-28.6, -32.2, y)
to_twist = np.clip((y + 3.0) / (-24.0 + 3.0), 0, 1)  # Drehung linear vom Ellbogen bis zum Bündchen
W[:, 3] += mass * to_hand
W[:, 2] = mass * (1 - to_hand) * to_twist
W[:, 1] = mass * (1 - to_hand) * (1 - to_twist)

# ------------------------------------------------------------------ Unterteilung (rissfrei: je Ortskante ein Mittelpunkt)
key = {}
pid = np.array([key.setdefault(tuple(np.round(p, 3)), len(key)) for p in P])
pn = np.zeros((len(key), 3))
np.add.at(pn, pid, N)
pn /= np.maximum(np.linalg.norm(pn, axis=1, keepdims=True), 1e-9)
P, N, UV, W = list(P), list(N), list(UV), list(W)
mid = {}


def midpoint(a, b):
    k = (min(a, b), max(a, b))
    if k in mid:
        return mid[k]
    pa, pb, na, nb_ = P[a], P[b], pn[pid[a]], pn[pid[b]]
    m = (pa + pb) / 2
    # Phong-Tessellierung; an harten Kanten (Normalen gehen weit auseinander) abgeschwächt
    d = (np.dot(pa - m, na) * na + np.dot(pb - m, nb_) * nb_) / 2
    m = m + d * 0.75 * float(ss(0.2, 0.7, np.dot(na, nb_)))
    n = N[a] + N[b]
    P.append(m)
    N.append(n / max(np.linalg.norm(n), 1e-9))
    UV.append((UV[a] + UV[b]) / 2)
    W.append((W[a] + W[b]) / 2)
    mid[k] = len(P) - 1
    return mid[k]


F2 = []
for a, b, c in F:
    ab, bc, ca = midpoint(a, b), midpoint(b, c), midpoint(c, a)
    F2 += [(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)]
F2 = np.array(F2)
P, N, UV, W = (np.array(x) for x in (P, N, UV, W))
order = np.argsort(-W, axis=1)[:, :4]
w4 = np.take_along_axis(W, order, 1)
w4 /= w4.sum(1, keepdims=True)
# Oberes Ende des Oberarms (offene Ärmelkante) bleibt erhalten: liegt immer außerhalb des Bildes

# ------------------------------------------------------------------ glTF schreiben
CM = 0.01
buf = bytearray()
views, accs = [], []


def add(arr, ctype, typ, target=None, minmax=False):
    while len(buf) % 4:
        buf.append(0)
    b = arr.tobytes()
    views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(b), **({'target': target} if target else {})})
    buf.extend(b)
    a = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': len(arr), 'type': typ}
    if minmax:
        a['min'], a['max'] = arr.min(0).tolist(), arr.max(0).tolist()
    accs.append(a)
    return len(accs) - 1


nodes, joints, inv = [], [], []
meshes = []
roots = []
for side, sx in (('l', 1.0), ('r', -1.0)):
    M = np.array([sx, 1, 1])
    base = len(nodes)
    for b in BONES:
        p = bone_pos[b] * M * CM
        q = bone_pos[parent[b]] * M * CM if parent[b] else np.zeros(3)
        nodes.append({'name': f'{b}_{side}', 'translation': [round(float(x), 6) for x in p - q]})
        joints.append(base + len(inv) % nb)
        m = np.eye(4, dtype=np.float32)
        m[:3, 3] = -p
        inv.append(m.T)
    for i, b in enumerate(BONES):
        if parent[b]:
            nodes[base + BONES.index(parent[b])].setdefault('children', []).append(base + i)
    roots.append(base)
    f = F2 if sx > 0 else F2[:, ::-1]
    meshes.append({
        'name': f'arm_{side}',
        'primitives': [{
            'attributes': {
                'POSITION': add((P * M * CM).astype(np.float32), 5126, 'VEC3', 34962, True),
                'NORMAL': add((N * M).astype(np.float32), 5126, 'VEC3', 34962),
                'TEXCOORD_0': add(UV.astype(np.float32), 5126, 'VEC2', 34962),
                'JOINTS_0': add((order + base).astype(np.uint8), 5121, 'VEC4', 34962),
                'WEIGHTS_0': add(w4.astype(np.float32), 5126, 'VEC4', 34962),
            },
            'indices': add(f.reshape(-1).astype(np.uint16), 5123, 'SCALAR', 34963),
        }],
    })
ib = add(np.stack(inv).reshape(-1, 16).astype(np.float32), 5126, 'MAT4')
nodes.append({'name': 'mesh_l', 'mesh': 0, 'skin': 0})
nodes.append({'name': 'mesh_r', 'mesh': 1, 'skin': 0})
nodes.append({'name': 'fparms', 'children': [*roots, len(nodes) - 2, len(nodes) - 1]})
out = {
    'asset': {'version': '2.0', 'generator': 'prepare_fparms.py', 'copyright': 'bobeer (Sketchfab), CC-BY 4.0'},
    'scene': 0,
    'scenes': [{'nodes': [len(nodes) - 1]}],
    'nodes': nodes,
    'meshes': meshes,
    'skins': [{'joints': joints, 'inverseBindMatrices': ib}],
    'accessors': accs,
    'bufferViews': views,
    'buffers': [{'byteLength': len(buf), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(bytes(buf)).decode()}],
}
json.dump(out, open(os.path.join(OUT, 'fparms.gltf.json'), 'w'), separators=(',', ':'))
print('Vertices je Arm', len(P), 'Dreiecke je Arm', len(F2))

# ------------------------------------------------------------------ Texturen
R = 2048
col = np.asarray(Image.open(os.path.join(SRC, 'textures/hands_baseColor.png')).convert('RGB').resize((R, R), Image.LANCZOS)).astype(np.float64) / 255
Image.open(os.path.join(SRC, 'textures/hands_normal.png')).convert('RGB').save(os.path.join(OUT, 'fparms_normal.jpg'), quality=80, subsampling=0)
Image.open(os.path.join(SRC, 'textures/hands_metallicRoughness.png')).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(os.path.join(OUT, 'fparms_orm.jpg'), quality=86)

# Stoffmaske: UV-Inseln (über Vertexindizes verbunden), die zu Ärmel und Bündchen gehören
nv = len(pid)
par = list(range(nv))


def find(a):
    while par[a] != a:
        par[a] = par[par[a]]
        a = par[a]
    return a


uvkey = {}
for i in range(nv):
    k = tuple(np.round(UV[i], 5))
    par[find(i)] = find(uvkey.setdefault(k, i))
for a, b, c in F:
    par[find(a)] = find(b)
    par[find(b)] = find(c)
comp = {}
for i in range(nv):
    comp.setdefault(find(i), []).append(i)
info = {r: (P[v][:, 1].min(), P[v][:, 1].max(), len(v)) for r, v in comp.items()}
cloth = {r for r, i in info.items() if i[0] > -29.5}
for r, i in info.items():
    print('UV-Insel', 'Stoff' if r in cloth else 'Handschuh', *(round(float(x), 1) for x in i))
im = Image.new('L', (R, R), 0)
dr = ImageDraw.Draw(im)
for t in F:
    if find(t[0]) in cloth:
        dr.polygon([tuple(UV[i] * R) for i in t], fill=255)
im = im.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(1.5))
mask = np.asarray(im).astype(np.float64)[..., None] / 255
lum = lambda c: (c @ np.array([0.3, 0.59, 0.11]))[..., None]
hx = lambda s: np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)]) / 255

# Die vier Farben des Original-Tarnmusters und ihr Ersatz je Team (Uniformfarben der Spielfiguren); Falten und Gewebe bleiben als Helligkeitsverhältnis
SRC_PAL = np.array([hx('6b5d4f'), hx('5d7a55'), hx('9a977f'), hx('37352f')])
PAL = {
    'raven': [hx('594d38'), hx('453d2b'), hx('a88b60'), hx('2d261b')],
    'aegis': [hx('49586b'), hx('323d4b'), hx('7c8da2'), hx('1f262f')],
}
smooth = np.asarray(Image.fromarray((col * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2))).astype(np.float64) / 255
d2 = ((smooth[:, :, None, :] - SRC_PAL) ** 2).sum(-1)
sw = np.exp(-d2 / 0.0035)
sw /= sw.sum(-1, keepdims=True) + 1e-12
ref = lum(sw @ SRC_PAL)
detail = np.clip(lum(col) / np.maximum(ref, 0.02), 0.45, 1.7)


def save(name, c):
    Image.fromarray((np.clip(c, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, name), quality=88, subsampling=0)


gl = lum(col)
glove = {
    # Raven: Coyote-Leder, Aegis: anthrazit mit kühlem Stich
    'raven': np.clip(gl + (col - gl) * 0.35, 0, 1) * np.array([1.05, 0.88, 0.68]),
    'aegis': (gl + (col - gl) * 0.12) * np.array([0.6, 0.64, 0.7]),
}
for team, pal in PAL.items():
    c = (sw @ np.array(pal)) * detail
    save(f'fparms_{team}.jpg', c * mask + glove[team] * (1 - mask))
save('fparms_survivor.jpg', col)
