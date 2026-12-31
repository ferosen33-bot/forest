#!/usr/bin/env python3
"""
Spielfiguren aus fertigen Sketchfab-Modellen (CC-BY, siehe CREDITS.md) auf unser Skelett bringen.

Die Modelle kommen mit fremden Skeletten (Character Creator, Mixamo) und fremder Ruhehaltung. Hier wird jede Ecke
in die Ruhehaltung unseres Skeletts (body_male.gltf.json) umgerechnet: je Knochen Drehung auf unsere Knochenrichtung,
Streckung auf unsere Knochenlänge und Verschiebung auf unser Gelenk, gemischt nach den Originalgewichten. Danach passen
alle vorhandenen Animationen, Griffe und Trefferzonen unverändert.

Erzeugt in apps/web/public/assets/characters/:
  fig_<name>.gltf.json    ein Netz („Body“) und eine Fernstufe („BodyLod“) mit gemeinsamen Ecken, gebunden an unsere Knochen
  fig_<name>_{col,nrm,orm}.jpg   alle Materialien in einem Atlas, umgefärbt auf die Teamfarben (alpha: nur Haare)

Modelle ohne Skelett (Zombies) erhalten von Hand abgelesene Gelenke und die Gewichte unseres Grundkörpers.

Aufruf (aus strike/): python3 -I tools/assets/prepare_figures.py <Ordner mit <uid>/x/scene.gltf> [figur …]
Benötigt numpy, Pillow, node (meshoptimizer).
"""
import base64
import io
import json
import os
import re
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../apps/web/public/assets/characters')
Image.MAX_IMAGE_PIXELS = None
COMP = {5120: np.int8, 5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
FINGERS = ('thumb', 'index', 'middle', 'ring', 'pinky')


def uid(prefix, root):
    return next(os.path.join(root, d, 'x') for d in sorted(os.listdir(root)) if d.startswith(prefix))


class Gltf:
    def __init__(self, path):
        self.g = json.load(open(path))
        self.dir = os.path.dirname(path)
        self.bufs = []
        for b in self.g['buffers']:
            u = b['uri']
            self.bufs.append(base64.b64decode(u.split(',', 1)[1]) if u.startswith('data:') else open(os.path.join(self.dir, u), 'rb').read())
        N = self.nodes = self.g['nodes']
        self.par = {c: i for i, n in enumerate(N) for c in n.get('children', [])}
        self._w = {}

    def acc(self, i):
        a = self.g['accessors'][i]
        v = self.g['bufferViews'][a['bufferView']]
        t = np.dtype(COMP[a['componentType']])
        n = NC[a['type']]
        st = v.get('byteStride') or t.itemsize * n
        raw = np.frombuffer(self.bufs[v['buffer']], np.uint8, offset=v.get('byteOffset', 0) + a.get('byteOffset', 0))
        x = np.lib.stride_tricks.as_strided(raw, (a['count'], t.itemsize * n), (st, 1)).copy().view(t).reshape(a['count'], n)
        return x.astype(np.float32) / np.iinfo(t).max if a.get('normalized') else x

    def world(self, i):
        if i not in self._w:
            n = self.nodes[i]
            if 'matrix' in n:
                M = np.array(n['matrix'], float).reshape(4, 4).T
            else:
                x, y, z, w = n.get('rotation', [0, 0, 0, 1])
                M = np.eye(4)
                M[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(n.get('scale', [1, 1, 1]))
                M[:3, 3] = n.get('translation', [0, 0, 0])
            self._w[i] = (self.world(self.par[i]) if i in self.par else np.eye(4)) @ M
        return self._w[i]


# ---------------------------------------------------------------- Zielskelett

class Target:
    def __init__(self):
        T = Gltf(os.path.join(OUT, 'body_male.gltf.json'))
        s = T.g['skins'][0]
        self.names = [T.nodes[j]['name'] for j in s['joints']]
        ibm = T.acc(s['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float)
        self.ibm = ibm
        W = np.stack([T.world(j) for j in s['joints']])
        self.pos = {n: W[i][:3, 3] for i, n in enumerate(self.names)}
        # Netzraum → Welt in Ruhehaltung (für alle Knochen gleich)
        self.toMesh = np.linalg.inv(W[0] @ ibm[0])


# Kindknochen, der die Richtung vorgibt
def child_of(n):
    if n[-2:] in ('_l', '_r'):
        b, s = n[:-2], n[-2:]
        m = {'clavicle': 'upperarm', 'upperarm': 'lowerarm', 'lowerarm': 'hand', 'hand': 'middle_01', 'thigh': 'calf', 'calf': 'foot', 'foot': 'ball'}
        if b in m:
            return m[b] + s
        f = re.match(r'(\w+)_0([12])$', b)
        return f'{f[1]}_0{int(f[2]) + 1}{s}' if f else None
    return {'pelvis': 'spine_01', 'spine_01': 'spine_02', 'spine_02': 'spine_03', 'spine_03': 'neck_01', 'neck_01': 'Head'}.get(n)


ORDER = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head']
PARENT = {'spine_01': 'pelvis', 'spine_02': 'spine_01', 'spine_03': 'spine_02', 'neck_01': 'spine_03', 'Head': 'neck_01'}
for _s in ('_l', '_r'):
    for _b, _p in (('clavicle', 'spine_03'), ('upperarm', 'clavicle'), ('lowerarm', 'upperarm'), ('hand', 'lowerarm'), ('thigh', 'pelvis'), ('calf', 'thigh'), ('foot', 'calf'), ('ball', 'foot')):
        ORDER.append(_b + _s)
        PARENT[_b + _s] = _p if _p in ('spine_03', 'pelvis') else _p + _s
    for _f in FINGERS:
        for _k in (1, 2, 3):
            ORDER.append(f'{_f}_0{_k}{_s}')
            PARENT[f'{_f}_0{_k}{_s}'] = 'hand' + _s if _k == 1 else f'{_f}_0{_k - 1}{_s}'


# „Polish soldier“: durchnummerierte Knochen ohne sprechende Namen
NUMBERED = {0: 'pelvis', 1: 'pelvis', 2: 'spine_02', 3: 'spine_03', 4: 'neck_01', 5: 'Head'}
for _s, _leg, _arm, _fin in (('_l', 7, 6, (16, 17, 18, 19)), ('_r', 10, 35, (40, 41, 42, 43))):
    NUMBERED.update({_leg: 'thigh' + _s, _leg + 1: 'calf' + _s, _leg + 2: 'foot' + _s})
    _c = (6, 13, 14, 15) if _s == '_l' else (35, 36, 37, 38)
    NUMBERED.update(zip(_c, ('clavicle' + _s, 'upperarm' + _s, 'lowerarm' + _s, 'hand' + _s)))
    _t = (16, 17, 18) if _s == '_l' else (39, 40, 41)
    NUMBERED.update(zip(_t, ('hand' + _s, 'thumb_02' + _s, 'thumb_03' + _s)))
    _m = 19 if _s == '_l' else 42
    for _i, _f in enumerate(FINGERS[1:]):
        NUMBERED[_m + _i] = 'hand' + _s
        for _k in (1, 2, 3):
            NUMBERED[_m + 4 * _k + _i] = f'{_f}_0{_k}{_s}'


def logical(name):
    """Fremder Knochenname → unser Knochen"""
    m = re.match(r'Bone(?:\.(\d+))?_(?!.*(?:Left|Right))', name)
    if m:
        return NUMBERED[int(m[1] or 0)]
    n = re.sub(r'_0*\d+$', '', name)
    m = re.search(r'CC_Base_(?:([LR])_)?(\w+)', n)
    if m:
        s = {'L': '_l', 'R': '_r', None: ''}[m[1]]
        b = m[2]
        for pat, out in (('Hip|Pelvis', 'pelvis'), ('Waist', 'spine_01'), ('Spine01', 'spine_02'), ('Spine02', 'spine_03'), ('Neck', 'neck_01')):
            if re.match(pat, b):
                return out
        if s:
            for pat, out in (('Clavicle', 'clavicle'), ('Upperarm', 'upperarm'), ('Forearm|Elbow', 'lowerarm'), ('Hand', 'hand'), ('Thigh', 'thigh'), ('Calf|Knee', 'calf'), ('Foot', 'foot')):
                if re.match(pat, b):
                    return out + s
            f = re.match(r'(Thumb|Index|Mid|Ring|Pinky)([123])$', b)
            if f:
                return f"{'middle' if f[1] == 'Mid' else f[1].lower()}_0{f[2]}{s}"
            if 'Toe' in b:
                return 'ball' + s
            if re.match('Breast|Rib', b):
                return 'spine_03'
        return 'Head'
    m = re.match(r'(Left|Right)_(Elbow|Knee)', name)
    if m:
        return ('lowerarm' if m[2] == 'Elbow' else 'calf') + ('_l' if m[1] == 'Left' else '_r')
    m = re.match(r'mixamorig:?(Left|Right)?(\w*)', n)
    if m:
        s = {'Left': '_l', 'Right': '_r', None: ''}[m[1]]
        b = m[2]
        f = re.match(r'Hand(Thumb|Index|Middle|Ring|Pinky)([1-4])', b)
        if f:
            return f'{f[1].lower()}_0{min(3, int(f[2]))}{s}'
        t = {'Hips': 'pelvis', 'Spine': 'spine_01', 'Spine1': 'spine_02', 'Spine2': 'spine_03', 'Neck': 'neck_01', 'Shoulder': 'clavicle', 'Arm': 'upperarm', 'ForeArm': 'lowerarm', 'Hand': 'hand', 'UpLeg': 'thigh', 'Leg': 'calf', 'Foot': 'foot'}
        if b in t:
            return t[b] + s
        return 'ball' + s if b.startswith('Toe') else 'Head'
    return 'pelvis'


def unit(v):
    return v / max(1e-9, np.linalg.norm(v))


def minrot(a, b):
    """kürzeste Drehung a → b"""
    a, b = unit(a), unit(b)
    v = np.cross(a, b)
    c = float(a @ b)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c) if c > -0.9999 else np.diag([1.0, -1, -1])


def bone_maps(src, T, floor):
    """Je Knochen (Matrix 3×3, Drehung, Quellpunkt, Zielpunkt)"""
    s = T.pos['Head'][1] / (src['Head'][1] - floor)
    R = {}
    out = {}
    for n in ORDER:
        if n not in src:
            R[n] = R[PARENT[n]]
            continue
        pr = R.get(PARENT.get(n), np.eye(3))
        c = child_of(n)
        torso = n in ORDER[:6] or n.startswith('clavicle')
        k = 1.0
        if n == 'Head' or c not in src or n.startswith(('foot', 'ball')):
            r = np.eye(3) if n.startswith(('foot', 'ball')) or n == 'Head' else pr
            d = None
        else:
            ds, dt = src[c] - src[n], T.pos[c] - T.pos[n]
            d = unit(ds)
            k = np.linalg.norm(dt) / (np.linalg.norm(ds) * s)
            if torso:
                r = np.eye(3)
                d = None
            elif n.startswith('hand') and 'index_01' + n[-2:] in src:
                e = n[-2:]
                fr = lambda P: (lambda x, y: np.stack([x, unit(np.cross(unit(np.cross(x, y)), x)), unit(np.cross(x, y))], 1))(unit(P['middle_01' + e] - P[n]), P['index_01' + e] - P['pinky_01' + e])
                r = fr(T.pos) @ fr(src).T
                k = min(1.08, max(0.92, k))
            else:
                r = minrot(pr @ ds, dt) @ pr
            if n.split('_')[0] in FINGERS:
                k = min(1.15, max(0.85, k))
        A = np.eye(3) * s
        if d is not None:
            A = A + s * (k - 1) * np.outer(d, d)
        tgt = T.pos[n].copy()
        if n.startswith(('foot', 'ball')):
            tgt[1] = s * (src[n][1] - floor)  # Sohle bleibt auf dem Boden
        R[n] = r
        out[n] = (r @ A, r, src[n], tgt)
    return s, out


# ---------------------------------------------------------------- Figuren

def grade(im, tint=None, k=0.0, gain=1.0, gamma=1.0, contrast=1.0):
    """k Anteil Umfärbung auf tint (Helligkeit bleibt), danach Aufhellung und Kontrast um die mittlere Helligkeit"""
    a = np.asarray(im.convert('RGB'), np.float32) / 255
    if tint is not None:
        t = np.array([(tint >> 16) & 255, (tint >> 8) & 255, tint & 255], np.float32) / 255
        w = np.array([0.3, 0.59, 0.11], np.float32)
        a = a * (1 - k) + (a @ w)[..., None] * (t / (t @ w)) * k
    a = np.clip(a * gain, 0, 1) ** gamma
    if contrast != 1:
        lum = a @ np.array([0.3, 0.59, 0.11], np.float32)
        a = a * (np.maximum(lum, 1e-3) / max(1e-3, float(np.median(lum[lum > 0.02])))).clip(0.2, 5)[..., None] ** (contrast - 1)
        a = a.clip(0, 1)
    return Image.fromarray((a * 255 + 0.5).astype(np.uint8))


KRAWALL = [(0, 0), (0.13, 0), (0.2, -0.3), (0.27, 0.42), (0.36, -0.98), (0.46, 0.94), (0.55, -0.72), (0.63, 0.86), (0.71, -0.36), (0.78, 0.2), (0.85, 0), (1, 0)]
DEAD_AIR = [(0, 0), (0.12, 0), (0.16, -0.34), (0.205, 0.26), (0.24, 0), (1, 0)]


def patch(color, kind):
    """Eigenes Team-Abzeichen auf dunklem Stoff"""
    im = Image.new('RGB', (512, 512), (22, 25, 30))
    d = ImageDraw.Draw(im)
    c = ((color >> 16) & 255, (color >> 8) & 255, color & 255)
    for y in range(0, 512, 6):
        d.line([(0, y), (512, y)], fill=(27, 30, 36))
    d.rectangle([14, 14, 497, 497], outline=c, width=14)
    # dieselben Linienzüge wie apps/web/src/game/render/teamSign.ts
    line = DEAD_AIR if kind == 'flat' else KRAWALL
    amp = 175 if kind == 'flat' else 190
    d.line([(34 + x * 444, 256 + y * amp) for x, y in line], fill=c, width=30 if kind == 'flat' else 34, joint='curve')
    return im


SOLDIER, FIGHTER, HAZMAT, ZMAN, ZWOMAN, MUTANT = '850593a8', 'ef698ce3', '49b3b430', 'f40dda49', 'ce037bf3', '795f6432'
SWAT, GASMASK = 'f6923917', 'fb96a663'
RECON, HEAVY, VISOR, DESERT, RIDER, RIDER_SKIN = '358b4fb0', '5999a2d0', '469cb9a1', '98e14319', '342501b0', 'da288adb'
FIREMAN, EXPLORER, HUNTRESS = '042691a0', 'edea9d07', 'f9fc06b8'

# Eigenheiten einzelner Quellen: Achsen (Netzraum → Y oben, +Z vorn), Gelenke, die im Original anders sitzen,
# starr an einem Knochen hängende Teile (Helm, Maske)
SOURCES = {
    SWAT: {'joints': {'spine_02': None, 'spine_03': (-0.02, 1.232, -0.001)}},
    GASMASK: {
        'axes': np.array([[1.0, 0, 0], [0, 0, 1], [0, -1, 0]]),
        'joints': {'pelvis': (0, -0.26, 0.29)},
        'rigid': (r'pol (helmet|gas mask|filter)|n e h', 'Head'),
    },
    DESERT: {'axes': np.array([[1.0, 0, 0], [0, 0, 1], [0, -1, 0]]), 'joints': {'pelvis': (0, -0.29, 0.35)}},
    # Körper ohne Kopf: Höhe nicht auf 1,8 m ziehen
    HEAVY: {'height': None},
    # Einzelstücke: (Muster, Mittelpunkt im Original, Maßstab, Lage in unserem Raum), fest am Kopf
    VISOR: {'placed': ('.', (0, 1.57, 0.055), 1.2, (0, 1.702, 0.015))},
    RIDER: {'placed': ('_Head_0|Material.001', (-4.94, 207.4, 0.3), 0.0078, (0, 1.703, 0.005))},
    # Körpermitte (x, Sohle, z) und Höhe im Original, wo Gepäck oder Speer den Umriss verschieben; ohne: Materialien, die wegfallen
    FIREMAN: {'frame': (-0.9, -1.0, 0.0, 194.0)},
    EXPLORER: {'frame': (0.0, -1.73, 0.645, 3.87)},
    # Kopf im Original zur Seite gedreht (Grad)
    HUNTRESS: {'frame': (0.0, 0.0, 0.0, 1.81), 'without': r'^(Tools|Luggage|Mask)$', 'turned': 36},
}


def landmarks(shoulder, elbow, wrist, middle, hip, knee, ankle, ball, neck=(0, 1.5, -0.02), head=(0, 1.58, 0), right=None):
    """Gelenke eines Modells ohne Skelett, auf 1,8 m Höhe bezogen (linke Seite = +X). right: eigene Werte der rechten
    Seite (x nach außen positiv), wenn die Haltung nicht spiegelgleich ist"""
    p = {'pelvis': (0, hip[1] + 0.02, hip[2]), 'spine_01': (0, 1.06, 0), 'spine_02': (0, 1.17, 0), 'spine_03': (0, 1.29, 0), 'neck_01': neck, 'Head': head}
    for n, v in (('clavicle', (0.03, shoulder[1] + 0.03, 0)), ('upperarm', shoulder), ('lowerarm', elbow), ('hand', wrist), ('middle_01', middle), ('thigh', hip), ('calf', knee), ('foot', ankle), ('ball', ball)):
        p[n + '_l'] = v
        p[n + '_r'] = (-v[0], v[1], v[2])
    for n, v in zip(('upperarm', 'lowerarm', 'hand', 'middle_01', 'thigh', 'calf', 'foot', 'ball'), right or ()):
        p[n + '_r'] = (-v[0], v[1], v[2])
    return {k: np.array(v, float) for k, v in p.items()}


LANDMARKS = {
    ZMAN: landmarks((0.19, 1.43, -0.05), (0.43, 1.41, -0.06), (0.69, 1.405, -0.055), (0.80, 1.39, -0.05), (0.09, 0.93, 0), (0.09, 0.5, -0.02), (0.095, 0.09, -0.06), (0.1, 0.02, 0.07)),
    ZWOMAN: landmarks((0.15, 1.43, -0.05), (0.39, 1.43, -0.06), (0.66, 1.425, -0.06), (0.76, 1.41, -0.05), (0.09, 0.95, -0.01), (0.085, 0.5, -0.04), (0.09, 0.09, -0.07), (0.09, 0.02, 0.05)),
    RECON: landmarks((0.165, 1.41, -0.035), (0.31, 1.2, -0.01), (0.435, 1.04, 0.115), (0.475, 0.965, 0.165), (0.1, 0.95, 0), (0.125, 0.5, 0.0), (0.145, 0.09, -0.02), (0.16, 0.02, 0.1), (0, 1.5, -0.03), (0, 1.58, 0.0)),
    HEAVY: landmarks((0.19, 1.46, -0.03), (0.355, 1.25, -0.01), (0.475, 1.085, 0.12), (0.52, 1.01, 0.19), (0.105, 0.97, 0), (0.13, 0.53, 0.01), (0.155, 0.1, -0.02), (0.17, 0.02, 0.12), (0, 1.55, -0.03), (0, 1.635, 0)),
    MUTANT: landmarks((0.22, 1.42, -0.06), (0.42, 1.22, -0.06), (0.62, 1.09, 0.02), (0.68, 1.02, 0.05), (0.11, 0.93, 0), (0.165, 0.5, -0.02), (0.17, 0.09, -0.07), (0.2, 0.02, 0.07)),
    FIREMAN: landmarks((0.185, 1.37, 0.01), (0.30, 1.155, 0.065), (0.38, 0.97, 0.125), (0.395, 0.895, 0.14), (0.1, 0.89, 0.01), (0.13, 0.48, 0.05), (0.15, 0.09, 0.0), (0.17, 0.02, 0.13), (0, 1.44, -0.03), (0, 1.52, -0.01),
                       ((0.165, 1.37, -0.06), (0.235, 1.155, -0.155), (0.30, 0.94, -0.155), (0.325, 0.865, -0.115), (0.1, 0.89, -0.01), (0.12, 0.48, -0.04), (0.13, 0.09, -0.1), (0.17, 0.02, 0.02))),
    EXPLORER: landmarks((0.185, 1.405, -0.015), (0.33, 1.225, -0.045), (0.435, 1.065, 0.005), (0.485, 0.975, 0.045), (0.1, 0.91, 0.03), (0.125, 0.49, 0.055), (0.135, 0.09, -0.02), (0.15, 0.02, 0.12), (0, 1.475, 0.0), (0, 1.56, 0.005)),
    HUNTRESS: landmarks((0.165, 1.42, -0.085), (0.25, 1.17, -0.12), (0.325, 0.94, -0.065), (0.345, 0.86, -0.02), (0.1, 0.93, -0.04), (0.12, 0.5, -0.07), (0.13, 0.09, -0.14), (0.15, 0.02, 0.0), (0, 1.51, -0.04), (0.01, 1.595, -0.01),
                        ((0.175, 1.42, -0.03), (0.275, 1.17, -0.045), (0.385, 0.97, 0.1), (0.4, 0.9, 0.19), (0.1, 0.93, -0.02), (0.145, 0.5, -0.01), (0.16, 0.09, -0.05), (0.16, 0.02, 0.09))),
}


def even(im, k, r=60):
    """Eingebackene Schatten großer Flächen zurücknehmen (k = Anteil), feine Falten bleiben"""
    a = np.asarray(im.convert('RGB'), np.float32)
    lum = a.max(-1)
    H = lum.shape[0]
    used = (np.asarray(Image.fromarray(np.clip(lum * 4, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(H / 200)), np.float32) > 24).astype(np.float32)
    bl = lambda x: np.asarray(Image.fromarray(x.clip(0, 255).astype(np.uint8)).resize((512, 512), Image.BOX).filter(ImageFilter.GaussianBlur(512 / r)).resize(lum.shape[::-1], Image.BILINEAR), np.float32)
    m = bl(lum * used) / np.maximum(0.05, bl(used * 255) / 255)
    ref = float(np.median(m[used > 0]))
    return Image.fromarray((a * (np.clip(ref / np.maximum(4, m), 1, 6) ** k)[..., None]).clip(0, 255).astype(np.uint8))


def capped(im, top):
    """Helle Striche (aufgemalte Abnutzung, Nähte, Schrift) höchstens so hell wie `top`"""
    a = np.asarray(im.convert('RGB'), np.float32)
    return Image.fromarray((a * np.minimum(1, top / np.maximum(1, a.max(-1, keepdims=True)))).astype(np.uint8))


def padded(im, tris, masks):
    """Fläche außerhalb der benutzten Netzinseln mit den Randfarben füllen, sonst scheint sie in der Ferne an den Nähten durch.
    tris: Netzkoordinaten der Dreiecke (n × 3 × 2)"""
    im = im.convert('RGB')
    if im.width > 2048:
        im = im.resize((2048, 2048 * im.height // im.width), Image.LANCZOS)
    W, H = im.size
    if im.size not in masks:
        mask = Image.new('L', im.size, 0)
        d = ImageDraw.Draw(mask)
        for t in (tris * [W, H] - 0.5).reshape(-1, 6).tolist():
            d.polygon(t, fill=255)
        masks[im.size] = mask.filter(ImageFilter.MinFilter(3))
    a, w = np.asarray(im, np.float32), (np.asarray(masks[im.size]) > 0).astype(np.float32)[..., None]
    levels = [(a * w, w)]
    while min(levels[-1][0].shape[:2]) > 1:
        half = lambda x: (x[::2, ::2] + x[1::2, ::2] + x[::2, 1::2] + x[1::2, 1::2]) / 4
        levels.append(tuple(half(x) for x in levels[-1]))
    fill = levels[-1][0] / np.maximum(1e-6, levels[-1][1])
    for c, k in reversed(levels[:-1]):
        fill = np.where(k > 0, c / np.maximum(1e-6, k), fill.repeat(2, 0).repeat(2, 1))
    return Image.fromarray(np.where(w > 0, a, fill).clip(0, 255).astype(np.uint8))


def zoned(im, zones):
    """Farbzonen einer Sammeltextur: (Maske oder Kasten in Anteilen, grade-Einstellungen), spätere überdecken frühere.
    Masken: 'all', 'warm' (Tarnstoff, Leder), 'dark' (Weste), 'violet' (Linsen)"""
    src = np.asarray(im.convert('RGB'), np.float32)
    H, W = src.shape[:2]
    out = src.copy()
    soft = np.asarray(im.convert('RGB').filter(ImageFilter.GaussianBlur(H / 340)), np.float32)
    for where, o in zones:
        box, kind = (where if isinstance(where, tuple) else (0, 0, 1, 1)), (where if isinstance(where, str) else 'all')
        if len(box) == 5:
            box, kind = box[:4], box[4]
        r = (slice(int(box[1] * H), int(box[3] * H)), slice(int(box[0] * W), int(box[2] * W)))
        q = soft[r]
        warm = np.clip((q[..., 0] - q[..., 2] - 9) / 8, 0, 1)
        k = {'all': np.ones_like(warm), 'warm': warm, 'dark': 1 - warm, 'violet': np.clip((q[..., 2] - q[..., 1] - 18) / 20, 0, 1),
             'light': np.clip((q.max(-1) - 120) / 60, 0, 1), 'olive': np.clip((q[..., 1] - q[..., 2] - 10) / 10, 0, 1)}[kind][..., None]
        c = np.asarray(grade(Image.fromarray(src[r].astype(np.uint8)), **o), np.float32)
        out[r] = out[r] * (1 - k) + c * k
    return Image.fromarray(out.clip(0, 255).astype(np.uint8))


def blank(im, boxes, ref):
    """Aufschriften mit einem benachbarten Stück Stoff überdecken (Anteile 0..1)"""
    im = im.convert('RGB')
    W, H = im.size
    col = tuple(int(x) for x in np.asarray(im.crop((int(ref[0] * W), int(ref[1] * H), int(ref[2] * W), int(ref[3] * H)))).reshape(-1, 3).mean(0))
    d = ImageDraw.Draw(im)
    for b in boxes:
        d.rectangle([int(b[0] * W), int(b[1] * H), int(b[2] * W), int(b[3] * H)], fill=col)
    return im


def badges(col, src, boxes):
    """Hoheitszeichen (rot-weiß) → zwei Streifen in Teamfarbe und Schwarz"""
    a, b = np.asarray(col.convert('RGB'), np.float32).copy(), np.asarray(src.convert('RGB'), np.float32)
    H, W = a.shape[:2]
    for x0, y0, x1, y1 in boxes:
        r = (slice(int(y0 * H), int(y1 * H)), slice(int(x0 * W), int(x1 * W)))
        q = b[r]
        red = np.clip((q[..., 0] - q[..., 1] - 30) / 25, 0, 1)[..., None]
        white = (np.clip((q.min(-1) - 118) / 18, 0, 1))[..., None]
        shade = (q.max(-1) / 150).clip(0.6, 1.15)[..., None]
        a[r] = a[r] * (1 - red) + np.array([226, 104, 24]) * shade * red
        a[r] = a[r] * (1 - white) + np.array([34, 31, 28]) * white
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def unlettered(im):
    """rote Schriftzüge durch den Stoff daneben ersetzen (Orange bleibt)"""
    a = np.asarray(im.convert('RGB'), np.float32)
    H = a.shape[0]
    m = ((a[..., 0] > 45) & (a[..., 0] > 1.9 * a[..., 1]) & (a[..., 0] - a[..., 2] > 22) & (a[..., 1] < 90)).astype(np.uint8) * 255
    k = np.asarray(Image.fromarray(m).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(H / 1600)), np.float32)[..., None] / 255
    bl = lambda x: np.asarray(Image.fromarray(x.clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(H / 70)), np.float32)
    keep = 1 - k
    fill = bl(a * keep) / np.maximum(0.04, bl(np.repeat(keep, 3, 2) * 255) / 255)
    return Image.fromarray((a * keep + fill * k).clip(0, 255).astype(np.uint8))


def lettering(im, box, text, color, mirrored=False):
    """Aufschrift der Vorlage übermalen und durch die eigene ersetzen"""
    im = im.convert('RGB')
    W, H = im.size
    b = [int(box[0] * W), int(box[1] * H), int(box[2] * W), int(box[3] * H)]
    d = ImageDraw.Draw(im)
    d.rectangle(b, fill=(16, 18, 22))
    if text:
        w, h = b[2] - b[0], b[3] - b[1]
        t = Image.new('L', (w, h), 0)
        path = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
        f = ImageFont.truetype(path, int(h * 0.86))
        f = ImageFont.truetype(path, int(h * 0.86 * min(1, 0.94 * w / f.getlength(text))))
        ImageDraw.Draw(t).text((w / 2, h / 2), text, 255, f, anchor='mm')
        if mirrored:
            t = t.transpose(Image.FLIP_LEFT_RIGHT)
        im.paste(((color >> 16) & 255, (color >> 8) & 255, color & 255), (b[0], b[1]), t)
    return im


def orange_stripes(im):
    """blaue Streifen am Ärmel → Teamfarbe"""
    a = np.asarray(im.convert('RGB'), np.float32)
    H, W = a.shape[:2]
    m = np.zeros((H, W), bool)
    for x0, y0, x1, y1 in ((0.07, 0.205, 0.13, 0.27), (0.07, 0.32, 0.135, 0.375)):
        b = (slice(int(y0 * H), int(y1 * H)), slice(int(x0 * W), int(x1 * W)))
        g = np.asarray(Image.fromarray((np.clip(a[b][..., 2] - a[b][..., 1] + 30, 0, 60) * 4).astype(np.uint8)).filter(ImageFilter.GaussianBlur(H / 400)), np.float32) / 4 - 30
        m[b] = g > 0
    k = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(H / 1024)), np.float32)[..., None] / 255
    return Image.fromarray((a * (1 - k) + np.array([232, 112, 30], np.float32) * k).astype(np.uint8))


def painted_over(im, boxes, grow=5):
    """Schriftzüge und Zeichen auf Stoff: was sich hell vom Stoff im Kasten abhebt, durch den Stoff daneben ersetzen"""
    a = np.asarray(im.convert('RGB'), np.float32).copy()
    H, W = a.shape[:2]
    for x0, y0, x1, y1 in boxes:
        r = (slice(int(y0 * H), int(y1 * H)), slice(int(x0 * W), int(x1 * W)))
        q = a[r]
        lum = q @ np.array([0.3, 0.59, 0.11], np.float32)
        m = ((lum > np.median(lum) + 18) * 255).astype(np.uint8)
        m = np.asarray(Image.fromarray(m).filter(ImageFilter.MaxFilter(grow * 2 + 1)).filter(ImageFilter.GaussianBlur(1.5)), np.float32)[..., None] / 255
        bl = lambda z: np.asarray(Image.fromarray(z.clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(H / 90)), np.float32)
        keep = 1 - m
        fill = bl(q * keep) / np.maximum(0.03, bl(np.repeat(keep, 3, 2) * 255) / 255)
        rng = np.random.default_rng(5)
        a[r] = q * keep + fill * (1 + rng.normal(0, 0.09, lum.shape)[..., None]) * m
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))


def smoothed(im, boxes):
    """Kästen einebnen: grob weichgezeichnet, mit weichem Rand"""
    im = im.convert('RGB')
    W, H = im.size
    for x0, y0, x1, y1 in boxes:
        b = (int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H))
        c = im.crop(b)
        m = Image.new('L', c.size, 0)
        e = max(2, min(c.size) // 14)
        m.paste(255, (e, e, c.width - e, c.height - e))
        im.paste(c.filter(ImageFilter.GaussianBlur(min(c.size) / 5)), b[:2], m.filter(ImageFilter.GaussianBlur(e / 2)))
    return im


def bled(im, alpha):
    """Haarstreifen: Farbe der Strähnen über ihren Rand hinausziehen, sonst scheint der weiße Grund als Saum durch"""
    im, alpha = im.convert('RGB').resize((1024, 1024), Image.BOX), alpha.resize((1024, 1024), Image.BOX)
    a, k = np.asarray(im, np.float32), (np.asarray(alpha, np.float32)[..., None] / 255) ** 2
    mean = (a * k).sum((0, 1)) / k.sum()
    out, w = a * k, k.copy()
    for r in (2, 8, 32):
        bl = lambda z: np.asarray(Image.fromarray(z.clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32)
        kk = np.repeat(k, 3, 2)
        f = bl(a * k)
        g = bl(kk * 255) / 255
        out += f * (1 - w) * 0.98
        w = np.maximum(w, w + (1 - w) * g[..., :1] * 0.98)
    return Image.fromarray(((out + mean * 0.05) / (w + 0.05)).clip(0, 255).astype(np.uint8))


def apart(P, tri, w, armpit):
    """Hängende Ärmel neben einem Mantel: unterhalb der Achsel hängen sie nur über die Schulter zusammen. Ärmel folgen dort
    allein dem Arm, der Mantel nie"""
    w = w.copy()
    inv = weld(P, 1e-5)
    t = tri[(P[tri][..., 1] < armpit).all(1)]
    lab = components(inv.max() + 1, np.concatenate([inv[t][:, :2], inv[t][:, 1:]]))[inv]
    low = P[:, 1] < armpit
    n = np.bincount(lab[low], minlength=len(P))
    low &= n[lab] > 20  # einzelne Ecken am Schnitt behalten ihre Gewichte
    far = np.bincount(lab[low], np.abs(P[low, 0]), len(P)) / np.maximum(1, n)
    flat = np.abs(np.bincount(lab[low], P[low, 0], len(P)) / np.maximum(1, n)) > 0.2
    sleeve = low & flat[lab] & (far[lab] > 0.2)
    arm = np.array([bool(re.match('upperarm|lowerarm|hand|' + '|'.join(FINGERS), b)) for b in ORDER])
    for m, keep, spare in ((sleeve, arm, None), (low & ~sleeve, ~arm, 'spine_01')):
        w[np.ix_(m, ~keep)] = 0
        lost = m & (w.sum(1) < 1e-6)
        for v in np.nonzero(lost)[0]:
            w[v, ORDER.index(spare or ('lowerarm_l' if P[v, 0] > 0 else 'lowerarm_r'))] = 1
    print(f'  Ärmel: {sleeve.sum()} Ecken, Mantel: {(low & ~sleeve).sum()}')
    return w / w.sum(1, keepdims=True)


def shortened(P, top, k):
    """Mantel unterhalb von `top` stauchen: der Saum mit seinem Muster bleibt, die Beine werden frei"""
    P = P.copy()
    m = P[:, 1] < top
    P[m, 1] = top - (top - P[m, 1]) * k
    return P


def skirt(P, tri, w, top, hem, share=0.8, above=None):
    """Mantelschöße: unterhalb der Hüfte weich zwischen beiden Oberschenkeln geteilt, am Bund noch am Becken. share: wie weit
    der Saum den Beinen folgt; above: nur Einzelteile, die ganz über dieser Höhe liegen (Schurz über der Hose)"""
    w = w.copy()
    arm = [i for i, b in enumerate(ORDER) if re.match('upperarm|lowerarm|hand|' + '|'.join(FINGERS), b)]
    m = (P[:, 1] < top) & (w[:, arm].sum(1) < 0.5)  # die Ärmelsäume hängen genauso tief
    if above is not None:
        inv = weld(P, 1e-5)
        lab = components(inv.max() + 1, np.concatenate([inv[tri][:, :2], inv[tri][:, 1:]]))[inv]
        m &= ~np.isin(lab, np.unique(lab[P[:, 1] < above]))
    a = share * np.clip((top - P[m, 1]) / (top - hem), 0, 1)
    s = np.clip(P[m, 0] / 0.3 + 0.5, 0, 1)
    s = s * s * (3 - 2 * s)
    f = np.clip((top - P[m, 1]) / 0.08, 0, 1)[:, None]  # weicher Übergang zu den Gewichten darüber
    v = np.zeros((m.sum(), w.shape[1]))
    v[:, ORDER.index('pelvis')] = 1 - a
    v[:, ORDER.index('thigh_l')] = a * s
    v[:, ORDER.index('thigh_r')] = a * (1 - s)
    w[m] = w[m] * (1 - f) + v * f
    return w


# Teil: (Quelle, Netz-Muster, Einstellungen). cell = Kantenlänge im 2048er-Atlas
FIGS = {
    'aegis': {
        'lods': (40000, 9000),
        'wide': 2,
        'parts': [
            (SWAT, r'^Object_0$', dict(cell=2048, ao=0.6, floor=(33, 35, 40), covered=0.07, refine=(0.035, 0.022), zones=[
                ('warm', dict(tint=0x5a6d86, k=0.84, gain=0.95, contrast=1.2)),
                ('dark', dict(tint=0x242a33, k=0.6, gain=0.95)),
                ((0.28, 0.25, 0.51, 0.43), dict(tint=0x343b45, k=0.8, gain=1.15)),
                ((0.8, 0.72, 1.0, 1.0), dict(tint=0x2c2f35, k=0.88, gain=0.6))])),
            (SWAT, r'^Object_1$', dict(cell=1024, zones=[
                ('all', dict(tint=0x3a4656, k=0.8, gain=0.85)),
                ((0.0, 0.0, 0.4, 0.5), dict(tint=0x272c34, k=0.7, gain=0.9)),
                ((0.58, 0.0, 1.0, 0.48, 'warm'), dict()),
                ((0.0, 0.49, 0.505, 1.0), dict(tint=0x2a2e35, k=0.88, gain=0.55)),
                ((0.0, 0.49, 0.505, 1.0, 'violet'), dict(tint=0x38b6ff, k=1.0, gain=1.9))])),
            ('decal', (-0.055, 0.055, 1.37, 1.48), dict(cell=256, patch=('flat', 0x35c4ff))),
            ('decal', (-0.04, 0.04, 1.345, 1.425), dict(cell=256, patch=('flat', 0x35c4ff), front=True)),
        ],
    },
    'raven': {
        'lods': (36000, 9000),
        'wide': 2,
        'parts': [
            (GASMASK, r'^pol jaket$', dict(cell=2048, floor=(58, 47, 34), covered=0.06, even=0.5, tint=0xa38460, k=0.62, gain=1.25, contrast=1.05, flags=((0.145, 0.62, 0.182, 0.666), (0.896, 0.725, 0.932, 0.77)))),
            (GASMASK, r'^pol pants$', dict(cell=1024, floor=(50, 41, 30), even=0.75, tint=0x9a7c58, k=0.62, gain=1.05, contrast=1.05)),
            (GASMASK, r'^pol bproof$', dict(cell=1024, floor=(30, 25, 19), blank=([(0.762, 0.882, 0.812, 0.922)], (0.70, 0.80, 0.75, 0.83)), zones=[('light', dict(tint=0x54432f, k=1.0, gain=0.45))], tint=0x54432f, k=0.6, gain=1.2)),
            (GASMASK, r'^pol helmet', dict(cell=512, tint=0x6d5a3e, k=0.55, gain=1.25)),
            (GASMASK, r'^n e h', dict(cell=512, tint=0x7a6444, k=0.55, gain=1.1)),
            (GASMASK, r'^pol head$', dict(cell=256, tint=0x2c2824, k=0.6, gain=1.0)),
            (GASMASK, r'^pol gas mask_0$', dict(cell=512, tint=0x2f2c2a, k=0.5, gain=1.25)),
            (GASMASK, r'^pol gas mask_1$', dict(cell=256, flat=(12, 10, 8), rough=0.08, metal=0.4)),
            (GASMASK, r'^pol filter', dict(cell=256, tint=0x3a3630, k=0.5, gain=1.2)),
            (GASMASK, r'^pol hand$', dict(cell=512, tint=0x4a3a28, k=0.6, gain=1.5)),
            (GASMASK, r'^magb', dict(cell=512, tint=0x8c7048, k=0.6, gain=1.5)),
            (GASMASK, r'^boot', dict(cell=512, tint=0x5a4028, k=0.7, gain=1.5)),
            ('decal', (-0.05, 0.05, 1.35, 1.45), dict(cell=256, patch=('loud', 0xff7a1a))),
        ],
    },
    # Weitere Figuren je Team: gleiche Teamfarben, anderer Helm, andere Weste, anderes Gesicht. Texturen in der Datei
    'aegis2': {
        'lods': (36000, 9000),
        'wide': 2,
        'embed': True,
        'parts': [
            (SOLDIER, r'Kitel', dict(cell=1024, covered=0.06, tint=0x3a4d66, k=0.7, gain=0.95)),
            (SOLDIER, r'Pants', dict(cell=1024, tint=0x36475d, k=0.7, gain=0.85)),
            (SOLDIER, r'Plate', dict(cell=1024, tint=0x2a323c, k=0.75, gain=0.7)),
            (SOLDIER, r'Pouches', dict(cell=1024, tint=0x2c343f, k=0.7, gain=0.72)),
            (SOLDIER, r'Plane_020.*Helmet', dict(cell=1024, tint=0x3b4b60, k=0.6, gain=0.95, blank=([(0.0, 0.8, 0.14, 1.0), (0.0, 0.725, 0.1, 0.79), (0.89, 0.56, 1.0, 0.7)], (0.5, 0.5, 0.75, 0.75)))),
            (SOLDIER, r'HeadMasked', dict(cell=1024, tint=0x2a3038, k=0.9, gain=0.8, skin=True)),
            (SOLDIER, r'Gloves', dict(cell=512, tint=0x23272d, k=0.8, gain=1.0)),
            (SOLDIER, r'Boots', dict(cell=512, tint=0x24272c, k=0.8, gain=0.75)),
            (SOLDIER, r'SunGlusses', dict(cell=256, flat=(10, 14, 20), rough=0.12, metal=0.3)),
            ('decal', (-0.055, 0.055, 1.37, 1.48), dict(cell=256, patch=('flat', 0x35c4ff))),
            ('decal', (-0.04, 0.04, 1.345, 1.425), dict(cell=256, patch=('flat', 0x35c4ff), front=True)),
        ],
    },
    'aegis3': {
        'lods': (40000, 9000),
        'wide': 2,
        'embed': True,
        'parts': [
            (RECON, r'^Object_(18|19)$', dict(cell=2048, pad=True, cap=62, zones=[('all', dict(tint=0x41536c, k=0.75, gain=1.75))], paste=[((0.785, 0.64, 0.985, 0.79), 'flat', 0x35c4ff)])),
            (RECON, r'^Object_9$', dict(cell=1024, pad=True, cap=34, shine=0.0, dry=0.3, zones=[('all', dict(tint=0x3a4759, k=0.8, gain=1.5))])),
            (RECON, r'^Object_(12|13)$', dict(cell=256, tint=0x2b323c, k=0.7)),
            (RECON, r'^Object_6$', dict(cell=512, tint=0x2b323c, k=0.7, gain=1.3)),
            (RECON, r'^Object_7$', dict(cell=256, flat=(26, 30, 37), rough=0.7, metal=0.1)),
            (RECON, r'^Object_11$', dict(cell=256, flat=(26, 30, 37), rough=0.7, metal=0.1)),
            (RECON, r'^Object_(1|10)$', dict(cell=256, tint=0x2b323c, k=0.7)),
            (RECON, r'^Object_16$', dict(cell=256)),
            (RECON, r'^Object_15$', dict(cell=512, pad=True, cap=70, zones=[('all', dict(tint=0x2a2f37, k=0.8, gain=0.55))])),
            (RECON, r'^Object_20$', dict(cell=256, gain=1.6)),
            (RECON, r'^Object_(21|22)$', dict(cell=1024, pad=True, shine=0.2, zones=[('all', dict(tint=0x38475b, k=0.8, gain=0.75))])),
            (RECON, r'^Object_(23|24)$', dict(cell=256, gain=1.6)),
            (RECON, r'^Object_5$', dict(cell=256, flat=(40, 170, 225), rough=0.08, metal=0.6)),
            (SOLDIER, r'Gloves', dict(cell=512, tint=0x2b3038, k=0.85, gain=1.15)),
            ('decal', (-0.05, 0.05, 1.33, 1.43), dict(cell=256, patch=('flat', 0x35c4ff))),
        ],
    },
    'aegis4': {
        'lods': (40000, 9000),
        'wide': 2,
        'embed': True,
        'parts': [
            (HEAVY, r'^defaultMaterial(#[12])?$', dict(cell=1024, torso=True, text=[((0.03, 0.615, 0.247, 0.687), 'DEAD AIR', 0x35c4ff, True)], tint=0x3b5270, k=0.6, gain=1.35)),
            (HEAVY, r'^defaultMaterial#3$', dict(cell=512, tint=0x33455c, k=0.6, gain=1.1)),
            (HEAVY, r'^defaultMaterial#[56]$', dict(cell=1024, gain=1.5)),
            (VISOR, r'.', dict(cell=1024, zones=[('olive', dict(tint=0x40536e, k=0.95, gain=0.85)), ('light', dict(tint=0x35c4ff, k=0.9, gain=0.8))])),
            (GASMASK, r'^pol head$', dict(cell=256, tint=0x202428, k=0.8, gain=0.6, grow=(0.9, 0.0, 0.0))),
            (SOLDIER, r'Gloves', dict(cell=512, tint=0x2b3038, k=0.85, gain=1.15)),
        ],
    },
    'raven2': {
        'lods': (36000, 9000),
        'wide': 2,
        'embed': True,
        'parts': [
            (FIGHTER, r'^Mil_Suit_R5(\.00[12])?_Mil', dict(cell=2048, covered=0.06, refine=(0.035,), tint=0xa8855a, k=0.85, gain=1.25, stripes=True)),
            (FIGHTER, r'Gloves', dict(cell=2048, tint=0xa8855a, k=0.85, gain=1.25, stripes=True)),
            (FIGHTER, r'^3$', dict(cell=1024, tint=0x624c32, k=0.85, gain=1.25)),
            (FIGHTER, r'Puches', dict(cell=1024, tint=0x6a5236, k=0.85, gain=1.25)),
            (FIGHTER, r'Pads_(Leg|Hands)', dict(cell=512, tint=0x6e5538, k=0.85, gain=0.95)),
            (FIGHTER, r'^[12]$', dict(cell=1024, tint=0x4b4434, k=0.75, gain=0.75, skin=True)),
            (FIGHTER, r'Cap_', dict(cell=512, tint=0x6a5638, k=0.6, gain=1.0)),
            (FIGHTER, r'^4$', dict(cell=512, headset=True)),
            ('decal', (-0.055, 0.055, 1.33, 1.44), dict(cell=256, patch=('loud', 0xff7a1a))),
        ],
    },
    'raven3': {
        'lods': (40000, 9000),
        'wide': 2,
        'embed': True,
        'parts': [
            (DESERT, r'#[12]$', dict(cell=2048, floor=(52, 42, 29), blank=([(0.17, 0.738, 0.213, 0.79)], (0.172, 0.78, 0.2, 0.79)), cut=((0.034, -0.032, 0.11), (0.128, 0.06, 0.15)), tint=0xa07c50, k=0.5, gain=0.84)),
            (DESERT, r'^[^#]*$', dict(cell=256, flat=(190, 78, 12), rough=0.08, metal=0.7)),
            ('decal', (-0.05, 0.05, 1.36, 1.46), dict(cell=256, patch=('loud', 0xff7a1a))),
        ],
    },
    'raven4': {
        'lods': (30000, 8000),
        'wide': 2,
        'embed': True,
        'parts': [
            (RIDER, r'_jumpsuit_0', dict(cell=2048, look=(RIDER_SKIN, 'Jumpsuit'), unlettered=True, covered=0.06, refine=(0.035, 0.022), zones=[('dark', dict(tint=0x86643f, k=0.95, gain=4.2))])),
            (RIDER, r'Poly_plate_0', dict(cell=1024, zones=[('all', dict(tint=0x7a5c3a, k=0.9, gain=1.7))])),
            (RIDER, r'ShoulderPads', dict(cell=512, zones=[('all', dict(tint=0x7a5c3a, k=0.9, gain=1.7))])),
            (RIDER, r'_Head_0', dict(cell=1024, look=(RIDER_SKIN, 'Head'), blank=([(0.0, 0.52, 0.5, 0.8), (0.63, 0.0, 0.82, 0.16)], (0.2, 0.84, 0.45, 0.95)), zones=[('dark', dict(tint=0x4a3c2c, k=0.8, gain=1.5))])),
            (RIDER, r'Material.001', dict(cell=256, flat=(232, 96, 14), rough=0.08, metal=0.6)),
            (RIDER, r'_boots_0', dict(cell=512, tint=0x5a4028, k=0.8, gain=1.6)),
            (FIGHTER, r'Gloves', dict(cell=512, tint=0x5b452c, k=0.7, gain=0.9)),
            ('decal', (-0.055, 0.055, 1.33, 1.44), dict(cell=256, patch=('loud', 0xff7a1a))),
        ],
    },
    'survivor': {
        'lods': (22000, 6000),
        'parts': [
            (SOLDIER, r'Kitel', dict(cell=1024, tint=0x75503c, k=0.75, gain=1.15)),
            (SOLDIER, r'Pants', dict(cell=1024, tint=0x4c5668, k=0.7, gain=1.15)),
            (SOLDIER, r'Pouches', dict(cell=1024, tint=0x6b5a3e, k=0.7, gain=1.15, only=r'014\.0(09|10|11|12|13|18)')),
            (SOLDIER, r'HeadMasked', dict(cell=512, tint=0x7c7a6c, k=0.8, gain=0.9, skin=True)),
            (SOLDIER, r'Gloves', dict(cell=512, tint=0x4b3a28, k=0.8, gain=1.2)),
            (SOLDIER, r'Boots', dict(cell=512, tint=0x6a4c30, k=0.7, gain=0.95)),
            (FIGHTER, r'Cap_', dict(cell=512, tint=0x4b4a40, k=0.7, gain=0.8, grow=(1.2, 0.0, 0.012))),
        ],
    },
    # Feuerwehrmann mit Atemschutz
    'survivor2': {
        'lods': (36000, 8000),
        'wide': 2,
        'embed': True,
        'nrm': 88,
        'nrmw': 2560,
        'parts': [
            (FIREMAN, r'^6$', dict(cell=1024, overpaint=[(0.838, 0.38, 0.916, 0.51), (0.094, 0.15, 0.113, 0.215), (0.335, 0.275, 0.392, 0.332), (0.335, 0.55, 0.392, 0.61)])),
            (FIREMAN, r'^0$', dict(cell=1024, overpaint=[(0.225, 0.34, 0.345, 0.468), (0.765, 0.235, 0.8, 0.275)], gain=1.4)),
            (FIREMAN, r'^1$', dict(cell=1024, torso=True, overpaint=[(0.465, 0.555, 0.53, 0.61)])),
            (FIREMAN, r'^2$', dict(cell=1024, torso=True, overpaint=[(0.25, 0.8, 0.285, 0.87)], glass=(70, 78, 84))),
            (FIREMAN, r'^3$', dict(cell=1024, drop=(0.2, 1.06), overpaint=[(0.74, 0.31, 0.86, 0.36), (0.664, 0.845, 0.75, 0.9)])),
            (FIREMAN, r'^4$', dict(cell=1024, torso=True, glass=(14, 19, 25))),
            (FIREMAN, r'^7$', dict(cell=512, overpaint=[(0.225, 0.385, 0.29, 0.46), (0.22, 0.55, 0.3, 0.62), (0.4, 0.48, 0.5, 0.57)], cap=120)),
            (FIREMAN, r'^5$', dict(cell=256)),
            (SOLDIER, r'Gloves', dict(cell=512, tint=0x8f8a3a, k=0.7, gain=1.3)),
        ],
    },
    # Polarforscher im Parka mit Fellkapuze
    'survivor3': {
        'lods': (36000, 8000),
        'wide': 2,
        'embed': True,
        'nrm': 78,
        'parts': [
            (EXPLORER, r'^Jacket(Neck)?_LP|^Eyes_LP', dict(cell=2048, ao=0.65, gain=1.2, floor=(58, 47, 35), blank=([(0.432, 0.402, 0.472, 0.442)], (0.5, 0.405, 0.54, 0.445)))),
            (EXPLORER, r'^(Trousers|Hat|Boots|ButtonTies|Eyelets)_LP', dict(cell=1024, ao=0.5, gain=1.15)),
            (EXPLORER, r'^(Head|CollarBase|Harness)_LP', dict(cell=1024, ao=0.5)),
            (EXPLORER, r'^Fur_LP', dict(cell=1024, alpha=1.5, bleed=True, tint=0x8f7d66, k=0.6, gain=0.75, dry=0.7)),
            (EXPLORER, r'^Facial', dict(cell=512, alpha=1.9, bleed=True)),
            (SOLDIER, r'Gloves', dict(cell=512, tint=0x7a4f2c, k=0.85, gain=1.1, floor=(66, 44, 26))),
        ],
    },
    # Jägerin im Fellmantel
    'survivor4': {
        'lods': (36000, 8000),
        'wide': 2,
        'embed': True,
        'nrm': 88,
        'nrmw': 2560,
        'parts': [
            (HUNTRESS, r'^Object_3$', dict(cell=2048, apart=1.24, skirt=(0.98, 0.3), shorten=(0.9, 0.6))),
            (HUNTRESS, r'^Object_12$', dict(cell=1024, alpha=1.0, gain=0.9)),
            (HUNTRESS, r'^Object_11$', dict(cell=1024, low=0.36, torso=True, skirt=(1.0, 0.55, 0.45, 0.45), gain=1.15)),
            (HUNTRESS, r'^Object_5$', dict(cell=1024, alpha=0.75, bleed=True, bone='spine_03', tint=0xa8967e, k=0.5, gain=0.62, dry=0.6)),
            (HUNTRESS, r'^Object_7$', dict(cell=512, alpha=1.2, bleed=True)),
            (HUNTRESS, r'^Object_2$', dict(cell=512, front=-0.08)),
            (HUNTRESS, r'^Object_0$', dict(cell=256, torso=True, drop=(0.27, 0.99))),
            (HUNTRESS, r'^Object_10$', dict(cell=512)),
            (SOLDIER, r'Gloves', dict(cell=256, tint=0x54382a, k=0.85, gain=1.1)),
        ],
    },
    'hazmat': {
        'lods': (15000, 5000),
        'parts': [
            (HAZMAT, r'HazMatsuit', dict(cell=1024, alpha=1.0, gain=0.8, dry=0.35)),
            (HAZMAT, r'ZombieHead', dict(cell=1024)),
        ],
        'eyes': (0.032, 1.655, 0.1),
    },
    'zman': {
        'lods': (17000, 5000),
        'parts': [
            (ZMAN, r'Object_3', dict(cell=1024, dry=0.45)),
            (ZMAN, r'Object_1', dict(cell=1024, gain=1.15, dry=0.8)),
            (ZMAN, r'Object_0', dict(cell=1024, gain=1.15, dry=0.8)),
            (ZMAN, r'Object_2', dict(cell=512, alpha=1.0, bone='Head', gain=2.4, dry=0.5)),
        ],
        'eyes': (0.031, 1.672, 0.112),
    },
    'zwoman': {
        'lods': (17000, 5000),
        'parts': [
            (ZWOMAN, r'Object_3', dict(cell=1024, dry=0.45)),
            (ZWOMAN, r'Object_1', dict(cell=1024, gain=0.9, dry=0.8)),
            (ZWOMAN, r'Object_2', dict(cell=1024, gain=1.15, dry=0.8)),
            (ZWOMAN, r'Object_0', dict(cell=512, alpha=1.0, bone='Head', gain=2.4, dry=0.5)),
        ],
        'eyes': (0.031, 1.667, 0.09),
    },
    # Das Original ist unbekleidet: es trägt die zerrissene Hose von zman, darunter entfällt der Körper
    'mutant': {
        'lods': (20000, 6000),
        'parts': [
            (MUTANT, r'male_zbrush', dict(cell=1024, hide=(0.16, 0.99), dry=0.35)),
            (ZMAN, r'Object_0', dict(cell=1024, gain=0.8, dry=0.8, inflate=0.034)),
        ],
        'eyes': (0.031, 1.665, 0.115),
        'eye_src': MUTANT,
    },
}


def weld(P, tol):
    _, inv = np.unique(np.round(P / tol).astype(np.int64), axis=0, return_inverse=True)
    return inv.ravel()


def components(n, E):
    """Zusammenhängende Teile: kleinste Nummer entlang der Kanten ausbreiten"""
    lab = np.arange(n)
    while True:
        old = lab.copy()
        m = np.minimum(lab[E[:, 0]], lab[E[:, 1]])
        np.minimum.at(lab, E[:, 0], m)
        np.minimum.at(lab, E[:, 1], m)
        lab = lab[lab]
        if (lab == old).all():
            return lab


def uncovered(P, I, reach, rings=1, need=4):
    """Flächen, die ganz unter einer anderen Lage liegen (Jacke unter der Weste), entfallen: sie drücken sich sonst bei
    gehobenem Arm durch. Verdeckt = `need` von 5 Strahlen nach außen (gerade und schräg) treffen kurz darüber eine nach außen zeigende
    Fläche. Ein Rand von `rings` Dreiecken bleibt stehen."""
    A, E1, E2 = P[I[:, 0]], P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]
    N = np.cross(E1, E2)
    N /= np.maximum(1e-12, np.linalg.norm(N, axis=1, keepdims=True))
    C = A + (E1 + E2) / 3
    up = np.array([0.0, 1, 0])
    side = np.cross(N, up)
    side /= np.maximum(1e-9, np.linalg.norm(side, axis=1, keepdims=True))
    dirs = [N, N + 0.5 * up, N - 0.5 * up, N + 0.5 * side, N - 0.5 * side]
    hits = np.zeros(len(I), int)
    g = np.floor(C / (reach * 2.5)).astype(int)
    order = np.lexsort((g[:, 0], g[:, 2], g[:, 1]))
    big = np.linalg.norm(P[I] - C[:, None], axis=2).max(1)
    for a in range(0, len(I), 150):
        t = order[a:a + 150]
        lo, hi = C[t].min(0) - reach, C[t].max(0) + reach
        near = np.nonzero(((C > lo - big[:, None]) & (C < hi + big[:, None])).all(1))[0]
        O = C[t] + N[t] * reach * 0.02
        for D in dirs:
            d = D[t] / np.linalg.norm(D[t], axis=1, keepdims=True)
            h = np.cross(d[:, None], E2[None, near])
            det = (E1[None, near] * h).sum(-1)
            det = np.where(np.abs(det) < 1e-14, 1e-14, det)
            s = O[:, None] - A[None, near]
            u = (s * h).sum(-1) / det
            q = np.cross(s, E1[None, near])
            v = (d[:, None] * q).sum(-1) / det
            w = (E2[None, near] * q).sum(-1) / det
            hits[t] += ((u >= 0) & (v >= 0) & (u + v <= 1) & (w > 0) & (w < reach) & ((d @ N[near].T) > 0.2)).any(1)
    hidden = hits >= need
    inv = weld(P, reach * 0.002)
    for _ in range(rings):
        free = np.zeros(inv.max() + 1, bool)
        free[inv[I[~hidden]].ravel()] = True
        hidden &= ~free[inv[I]].any(1)
    return ~hidden


def refine(P, N, U, W, I, longest, bulge=0.55):
    """Kanten über `longest` halbieren und nach den Normalen wölben: runde Ärmel und Hosenbeine statt Kanten"""
    inv = weld(P, longest * 1e-3)
    m = inv.max() + 1
    n = np.zeros((m, 3))
    np.add.at(n, inv, N)
    n /= np.maximum(1e-9, np.linalg.norm(n, axis=1, keepdims=True))
    ed = np.stack([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]], 1)
    L = np.linalg.norm(P[ed[..., 0]] - P[ed[..., 1]], axis=-1)
    split = L > longest
    key = np.sort(ed, -1)
    k1 = key[..., 0].astype(np.int64) * len(P) + key[..., 1]
    uk, at = np.unique(k1[split], return_inverse=True)
    a, b = uk // len(P), uk % len(P)
    mid = (P[a] + P[b]) / 2
    na, nb = n[inv[a]], n[inv[b]]
    flat = np.clip(((na * nb).sum(1) - 0.2) / 0.5, 0, 1)[:, None]  # an harten Kanten nicht wölben
    pr = mid - (((mid - P[a]) * na).sum(1)[:, None] * na + ((mid - P[b]) * nb).sum(1)[:, None] * nb) / 2
    q = mid + (pr - mid) * bulge * flat
    nn = N[a] + N[b]
    nn /= np.maximum(1e-9, np.linalg.norm(nn, axis=1, keepdims=True))
    new = np.full(split.shape, -1)
    new[split] = len(P) + at.ravel()
    T = []
    c = split.sum(1)
    T.append(I[c == 0])
    for r in range(3):
        o = [r, (r + 1) % 3, (r + 2) % 3]
        i, e = I[:, o], new[:, o]
        s1 = (c == 1) & split[:, r]
        T += [np.stack([i[s1, 0], e[s1, 0], i[s1, 2]], 1), np.stack([e[s1, 0], i[s1, 1], i[s1, 2]], 1)]
        s2 = (c == 2) & ~split[:, r]  # Kante r bleibt, die beiden anderen werden geteilt
        T += [np.stack([i[s2, 2], e[s2, 2], e[s2, 1]], 1), np.stack([e[s2, 2], i[s2, 0], i[s2, 1]], 1), np.stack([e[s2, 2], i[s2, 1], e[s2, 1]], 1)]
    f = c == 3
    T += [np.stack([I[f, 0], new[f, 0], new[f, 2]], 1), np.stack([new[f, 0], I[f, 1], new[f, 1]], 1), np.stack([new[f, 2], new[f, 1], I[f, 2]], 1), new[f]]
    return np.concatenate([P, q]), np.concatenate([N, nn]), np.concatenate([U, (U[a] + U[b]) / 2]), np.concatenate([W, (W[a] + W[b]) / 2]), np.concatenate(T)


def smooth_shoulders(P, I, W, centers, radius, rounds=14):
    """Harte Gewichtsgrenzen am Ärmelansatz glätten, sonst knickt der Stoff bei gehobenem Arm zu Ecken"""
    f = np.max([np.clip(1.6 * (1 - np.linalg.norm(P - c, axis=1) / radius), 0, 1) for c in centers], 0)
    if f.max() == 0:
        return W
    inv = weld(P, radius * 1e-4)
    n = inv.max() + 1
    cnt = np.bincount(inv, minlength=n)[:, None]
    w = np.zeros((n, W.shape[1]))
    np.add.at(w, inv, W)
    w /= cnt
    k = np.zeros(n)
    k[inv] = f
    E = inv[np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]])]
    E = np.unique(np.sort(E[E[:, 0] != E[:, 1]], 1), axis=0)
    deg = np.maximum(1, np.bincount(E.ravel(), minlength=n))[:, None]
    for _ in range(rounds):
        a = np.zeros_like(w)
        np.add.at(a, E[:, 0], w[E[:, 1]])
        np.add.at(a, E[:, 1], w[E[:, 0]])
        w += 0.6 * k[:, None] * (a / deg - w) * (np.bincount(E.ravel(), minlength=n) > 0)[:, None]
    return w[inv]


def unique(d, name):
    """gleichnamige Netze einer Vorlage durchnummerieren"""
    k, n = name, 1
    while k in d:
        k, n = f'{name}#{n}', n + 1
    return k


def normals_of(G, p):
    if 'NORMAL' in p['attributes']:
        return G.acc(p['attributes']['NORMAL']).astype(float)
    P = G.acc(p['attributes']['POSITION']).astype(float)
    I = G.acc(p['indices']).reshape(-1, 3).astype(np.int64)
    f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
    n = np.zeros_like(P)
    for c in range(3):
        np.add.at(n, I[:, c], f)
    return n


def unrigged(G, prefix, T):
    """Modell ohne Skelett: Gelenke aus LANDMARKS, Gewichte vom nächstliegenden Punkt unseres Grundkörpers"""
    meshes, verts = {}, {}
    cfg = SOURCES.get(prefix, {})
    for i, n in enumerate(G.nodes):
        if 'mesh' in n and G.g['meshes'][n['mesh']]['primitives'][0].get('mode', 4) == 4:
            m = G.g['meshes'][n['mesh']]
            p = m['primitives'][0]
            if cfg.get('without') and re.search(cfg['without'], G.g['materials'][p['material']]['name']):
                continue
            M = G.world(i)
            name = unique(meshes, m['name'])
            meshes[name] = p
            nm = normals_of(G, p) @ np.linalg.inv(M[:3, :3])
            verts[name] = [G.acc(p['attributes']['POSITION']) @ M[:3, :3].T + M[:3, 3], nm / np.maximum(1e-9, np.linalg.norm(nm, axis=1, keepdims=True))]
    A = np.concatenate([v[0] for v in verts.values()])
    lo, hi = A.min(0), A.max(0)
    grow = 1.8 / (hi[1] - lo[1]) if cfg.get('height', 1.8) else 1.0
    mid = [(lo[0] + hi[0]) / 2, lo[1], 0]
    if 'frame' in cfg:
        mid, grow = cfg['frame'][:3], 1.8 / cfg['frame'][3]
    for v in verts.values():
        v[0] = (v[0] - mid) * grow
    pos = LANDMARKS[prefix]
    scale, maps = bone_maps(pos, T, 0.0)
    for b, k in (('neck_01', 0.5), ('Head', 1.0)):
        if cfg.get('turned'):
            c, q = np.cos(np.radians(cfg['turned'] * k)), np.sin(np.radians(cfg['turned'] * k))
            Y = np.array([[c, 0, -q], [0, 1, 0], [q, 0, c]])
            A, R, ps, pt = maps[b]
            maps[b] = (Y @ A, Y @ R, ps, pt)
    # Grundkörper in die Haltung dieses Modells bringen
    B = Gltf(os.path.join(OUT, 'body_male.gltf.json'))
    b = next(m for m in B.g['meshes'] if m['name'] == 'Body')['primitives'][0]['attributes']
    bp = B.acc(b['POSITION']).astype(float)
    inv = np.linalg.inv(T.toMesh)
    bp = bp @ inv[:3, :3].T + inv[:3, 3]
    idx = {n: i for i, n in enumerate(ORDER)}

    def here(n):
        while n not in idx or n not in maps:
            n = PARENT.get(n) or ('pelvis' if n == 'root' else 'ball' + n[-2:] if n.startswith('ball') else 'hand' + n[-2:])
        return idx[n]
    lut = np.array([here(n) for n in T.names])
    bw = np.zeros((len(bp), len(ORDER)))
    J, W = B.acc(b['JOINTS_0']).astype(int), B.acc(b['WEIGHTS_0']).astype(float)
    for c in range(4):
        np.add.at(bw, (np.arange(len(bp)), lut[J[:, c]]), W[:, c])
    q = np.zeros_like(bp)
    for n, (A, R, ps, pt) in maps.items():
        q += bw[:, idx[n]][:, None] * ((bp - pt) @ np.linalg.inv(A).T + ps)
    weights = {}
    for k, (P, _) in verts.items():
        w = np.zeros((len(P), len(ORDER)))
        for a in range(0, len(P), 1500):
            d = ((P[a:a + 1500, None] - q[None]) ** 2).sum(-1)
            near = np.argpartition(d, 8, 1)[:, :8]
            f = 1 / (np.take_along_axis(d, near, 1) + 1e-5)
            w[a:a + 1500] = (bw[near] * (f / f.sum(1, keepdims=True))[..., None]).sum(1)
        # Hosenbeine: Seite nach zusammenhängendem Stoff unterhalb des Schritts, kein Einfluss des anderen Beins
        I = G.acc(meshes[k]['indices']).reshape(-1, 3).astype(np.int64)
        inv = weld(P, 1e-4)
        T3 = inv[I[(P[I][..., 1] < 0.8).all(1)]]
        x = np.where(P[:, 1] < 0.8, 0.0, P[:, 0])
        if len(T3):
            lab = components(inv.max() + 1, np.concatenate([T3[:, :2], T3[:, 1:]]))[inv]
            low = P[:, 1] < 0.8
            mx = np.bincount(lab[low], P[low, 0], len(P)) / np.maximum(1, np.bincount(lab[low], minlength=len(P)))
            x[low] = np.where(np.abs(mx[lab[low]]) > 0.03, mx[lab[low]], P[low, 0])
        for side, sg in (('_l', 1), ('_r', -1)):
            other = (sg * x < -0.004).astype(float)
            for b in ('thigh', 'calf', 'foot', 'ball'):
                i0, i1 = idx[b + side], idx[b + ('_r' if side == '_l' else '_l')]
                w[:, i1] += w[:, i0] * other
                w[:, i0] *= 1 - other
        weights[k] = w
    return dict(G=G, meshes=meshes, maps=maps, scale=scale, pos=pos, verts=verts, weights=weights)


def put_at(P, cfg):
    _, c, k, at = cfg
    return (P - np.array(c)) * k + np.array(at)


def loose(G, prefix, T):
    """Vorlage aus Einzelstücken (Helm): schon in unserem Raum, hängt fest am Kopf"""
    meshes, verts, weights = {}, {}, {}
    for i, n in enumerate(G.nodes):
        if 'mesh' in n:
            m = G.g['meshes'][n['mesh']]
            p, M = m['primitives'][0], G.world(i)
            name = unique(meshes, m['name'])
            meshes[name] = p
            nm = normals_of(G, p) @ np.linalg.inv(M[:3, :3])
            P = G.acc(p['attributes']['POSITION']) @ M[:3, :3].T + M[:3, 3]
            verts[name] = (put_at(P, SOURCES[prefix]['placed']), nm / np.maximum(1e-9, np.linalg.norm(nm, axis=1, keepdims=True)))
            weights[name] = np.zeros((len(P), len(ORDER)))
            weights[name][:, ORDER.index('Head')] = 1
    E, z = np.eye(3), np.zeros(3)
    return dict(G=G, meshes=meshes, maps={'Head': (E, E, z, z)}, scale=1.0, pos=T.pos, verts=verts, weights=weights)


def load_source(prefix, root, T):
    G = Gltf(os.path.join(uid(prefix, root), 'scene.gltf'))
    if prefix in LANDMARKS:
        return unrigged(G, prefix, T)
    if not G.g.get('skins'):
        return loose(G, prefix, T)
    s = G.g['skins'][0]
    B = np.linalg.inv(G.acc(s['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float))
    names = [G.nodes[j]['name'] for j in s['joints']]
    lj = [logical(n) for n in names]
    cfg = SOURCES.get(prefix, {})
    if prefix == SWAT:  # nur zwei Wirbel: der obere trägt Brust und Schultern
        lj = ['spine_03' if l == 'spine_02' else l for l in lj]
    X = np.eye(4)
    X[:3, :3] = cfg.get('axes', np.eye(3))
    pos = {}
    for k, l in enumerate(lj):
        p = (X @ B[k])[:3, 3]
        if l not in pos and np.abs(p).sum() > 1e-9 and not re.search(r'Pads|ShareBone|_end|_End', names[k]):
            pos[l] = p
    meshes = {}
    for i, n in enumerate(G.nodes):
        if 'mesh' in n and 'skin' in n:
            m = G.g['meshes'][n['mesh']]
            meshes[unique(meshes, m['name'])] = m['primitives'][0]
    verts, weights = {}, {}

    def turned(p, M):
        A = p['attributes']
        n = G.acc(A['NORMAL']) @ np.linalg.inv(M[:3, :3])
        return G.acc(A['POSITION']) @ M[:3, :3].T + M[:3, 3], n / np.maximum(1e-9, np.linalg.norm(n, axis=1, keepdims=True))
    if 'axes' in cfg:
        for k, p in meshes.items():
            verts[k] = turned(p, X)
    if 'rigid' in cfg:
        pat, bone = cfg['rigid']
        j = lj.index(bone)
        for i, n in enumerate(G.nodes):
            if 'mesh' in n and 'skin' not in n and re.search(pat, n['name']):
                name, p = n['name'], G.g['meshes'][n['mesh']]['primitives'][0]
                meshes[name] = p
                verts[name] = turned(p, X @ B[j] @ np.linalg.inv(G.world(s['joints'][j])) @ G.world(i))
                weights[name] = np.zeros((len(verts[name][0]), len(ORDER)))
                weights[name][:, ORDER.index(bone)] = 1
    for b, v in cfg.get('joints', {}).items():
        pos.pop(b, None)
        if v is not None:
            pos[b] = np.array(v, float)
    foot = '.' if prefix == DESERT else r'Boots|R5\.002|HazMatsuit|^boot|^Object_0$'
    floor = min(float((verts[k][0] if k in verts else G.acc(p['attributes']['POSITION']))[:, 1].min()) for k, p in meshes.items() if re.search(foot, k))
    scale, maps = bone_maps(pos, T, floor)
    if 'placed' in cfg:
        # Maske, die im Original neben der Figur liegt: in unserem Raum an den Kopf setzen
        A, R, ps, pt = maps['Head']
        for k, p in meshes.items():
            if re.search(cfg['placed'][0], k):
                P, nm = (G.acc(p['attributes'][a]).astype(float) for a in ('POSITION', 'NORMAL'))
                verts[k] = ((put_at(P, cfg['placed']) - pt) @ np.linalg.inv(A).T + ps, nm @ R)
                weights[k] = np.zeros((len(P), len(ORDER)))
                weights[k][:, ORDER.index('Head')] = 1
    return dict(G=G, lj=lj, meshes=meshes, maps=maps, scale=scale, pos=pos, verts=verts, weights=weights)


def weights_of(S, n, J, W):
    """Gewichte je Ecke und logischem Knochen"""
    lj = S['lj']
    acc = np.zeros((n, len(ORDER)), np.float64)
    idx = {b: i for i, b in enumerate(ORDER)}
    lut = np.array([idx[l] for l in lj])
    for c in range(4):
        np.add.at(acc, (np.arange(n), lut[J[:, c]]), W[:, c])
    # Knochen ohne eigene Lage (z. B. fehlende Finger) auf den Elternknochen
    for b in reversed(ORDER):
        if b not in S['maps']:
            acc[:, idx[PARENT[b]]] += acc[:, idx[b]]
            acc[:, idx[b]] = 0
    return acc / np.maximum(1e-9, acc.sum(1, keepdims=True))


def blend(S, P, N, acc):
    """Ecken in unsere Ruhehaltung"""
    idx = {b: i for i, b in enumerate(ORDER)}
    n = len(P)
    o = np.zeros((n, 3))
    q = np.zeros((n, 3))
    for b, (A, R, ps, pt) in S['maps'].items():
        w = acc[:, idx[b]][:, None]
        o += w * ((P - ps) @ A.T + pt)
        q += w * (N @ R.T)
    return o, q / np.maximum(1e-9, np.linalg.norm(q, axis=1, keepdims=True)), acc


def tex(G, t):
    if t is None:
        return None
    im = Image.open(os.path.join(G.dir, G.g['images'][G.g['textures'][t['index']]['source']]['uri']))
    return im.convert('RGB') if im.mode != 'RGB' else im


def decal(P, I, W, box, front, n=6):
    """Aufnäher auf Rücken oder Brust: Raster von außen auf die Oberfläche gelegt, bewegt sich mit ihr"""
    if front:
        q, uv, t, w = decal(P * [-1, 1, -1], I, W, box, False)
        return q * [-1, 1, -1], uv, t, w
    x0, x1, y0, y1 = box
    A, B, C = P[I[:, 0]], P[I[:, 1]], P[I[:, 2]]
    q, uv, w = [], [], []
    for j in range(n + 1):
        for i in range(n + 1):
            x, y = x1 + (x0 - x1) * i / n, y1 + (y0 - y1) * j / n
            d = (B[:, 1] - C[:, 1]) * (A[:, 0] - C[:, 0]) + (C[:, 0] - B[:, 0]) * (A[:, 1] - C[:, 1])
            d = np.where(np.abs(d) < 1e-12, 1e-12, d)
            u = ((B[:, 1] - C[:, 1]) * (x - C[:, 0]) + (C[:, 0] - B[:, 0]) * (y - C[:, 1])) / d
            v = ((C[:, 1] - A[:, 1]) * (x - C[:, 0]) + (A[:, 0] - C[:, 0]) * (y - C[:, 1])) / d
            hit = (u >= 0) & (v >= 0) & (u + v <= 1)
            z = np.where(hit, u * A[:, 2] + v * B[:, 2] + (1 - u - v) * C[:, 2], np.inf)
            k = int(z.argmin())
            z = z[k]
            assert np.isfinite(z)
            w.append(np.array([u[k], v[k], 1 - u[k] - v[k]]) @ W[I[k]])
            q.append((x, y, z)), uv.append((i / n, j / n))
    q = np.array(q)
    q[:, 2] = q[:, 2].min() * 0.35 + q[:, 2] * 0.65 - 0.006
    t = []
    for j in range(n):
        for i in range(n):
            a = j * (n + 1) + i
            t += [(a, a + 1, a + n + 2), (a, a + n + 2, a + n + 1)]
    t = np.array(t)
    nz = np.cross(q[t[0, 1]] - q[t[0, 0]], q[t[0, 2]] - q[t[0, 0]])[2]
    return q, np.array(uv), (t if nz < 0 else t[:, ::-1]), np.array(w)


def build(name, root, T, cache):
    F = FIGS[name]
    # Atlas: 2048 hoch, auf Wunsch doppelt so breit
    SIZE = 2048
    WIDE = SIZE * F.get('wide', 1)
    DIM = np.array([WIDE, SIZE])
    # Zellen: große zuerst, zeilenweise (Vierer-Raster)
    cells = {}
    free = [(x, 0, SIZE) for x in range(0, WIDE, SIZE)]
    parts = F['parts']
    atlas = {k: Image.new('RGB', (WIDE, SIZE), c) for k, c in (('col', (60, 60, 60)), ('nrm', (128, 128, 255)), ('orm', (255, 200, 0)), ('alpha', (255, 255, 255)))}
    has_alpha = any(o.get('alpha') for _, _, o in parts)
    P_, N_, U_, W_, I_ = [], [], [], [], []
    base = 0
    # gleiche Quelltextur → gleiche Zelle
    keyof = {}
    for i, (sp, pat, o) in enumerate(parts):
        if sp == 'decal':
            keyof[i] = (sp, 0, True, [])
            continue
        S = cache.setdefault(sp, None) or load_source(sp, root, T)
        cache[sp] = S
        prims = [(k, p) for k, p in S['meshes'].items() if re.search(pat, k) and (not o.get('only') or re.search(o['only'], k))]
        assert prims, (name, pat)
        keyof[i] = (sp, prims[0][1]['material'], False, prims)
    sizes = {}
    for i, (sp, pat, o) in enumerate(parts):
        sizes.setdefault(keyof[i][:3], o['cell'])
    for key, size in sorted(sizes.items(), key=lambda e: -e[1]):
        free.sort(key=lambda f: (f[2], f[1], f[0]))
        x, y, s = next(f for f in free if f[2] >= size)
        free.remove((x, y, s))
        while s > size:
            s //= 2
            free += [(x + s, y, s), (x, y + s, s), (x + s, y + s, s)]
        cells[key] = (x, y, s)
    done = set()
    for i, (sp, pat, o) in enumerate(parts):
        if sp == 'decal':
            x, y, s = cells[keyof[i][:3]]
            atlas['col'].paste(patch(o['patch'][1], o['patch'][0]).resize((s, s), Image.LANCZOS), (x, y))
            atlas['orm'].paste((255, 217, 0), (x, y, x + s, y + s))
            q, uv, tri, w = decal(np.concatenate(P_), np.concatenate(I_), np.concatenate(W_), pat, o.get('front'))
            P_.append(q), N_.append(np.tile([0.0, 0, 1 if o.get('front') else -1], (len(q), 1))), U_.append((np.array([x, y]) + s * (0.01 + uv * 0.98)) / DIM), W_.append(w), I_.append(tri + base)
            base += len(q)
            continue
        S = cache[sp]
        G = S['G']
        key, prims = keyof[i][:3], keyof[i][3]
        # benutzter UV-Bereich über alle Netze dieser Zelle
        uvs = [G.acc(p['attributes']['TEXCOORD_0']).astype(float) for k in keyof if keyof[k][:3] == key for _, p in keyof[k][3]]
        lo = np.maximum(0, np.min([u.min(0) for u in uvs], 0) - 0.004)
        hi = np.minimum(1, np.max([u.max(0) for u in uvs], 0) + 0.004)
        x, y, s = cells[key]
        if key not in done:
            done.add(key)
            m = G.g['materials'][key[1]]
            pbr = m.get('pbrMetallicRoughness', {})
            bg = None
            if o.get('flat'):
                col = Image.new('RGB', (64, 64), o['flat'])
                bg = (o['metal'], o['rough'])
            else:
                col = tex(G, pbr.get('baseColorTexture'))
                if o.get('look'):
                    # gleiches Netz, anderes Farbbild (zweite Fassung derselben Vorlage)
                    H2 = Gltf(os.path.join(uid(o['look'][0], root), 'scene.gltf'))
                    m2 = next(z for z in H2.g['materials'] if z['name'] == o['look'][1])
                    col = tex(H2, m2['pbrMetallicRoughness']['baseColorTexture'])
                if col is None:
                    col = Image.new('RGB', (64, 64), (150, 150, 150))
                if o.get('unlettered'):
                    col = unlettered(col)
                if o.get('overpaint'):
                    col = painted_over(col, o['overpaint'])
                for t in o.get('text', ()):
                    col = lettering(col, *t)
                for b, kind, c in o.get('paste', ()):
                    W0, H0 = col.size
                    e = [int(b[0] * W0), int(b[1] * H0), int(b[2] * W0), int(b[3] * H0)]
                    col = col.convert('RGB')
                    col.paste(patch(c, kind).resize((e[2] - e[0], e[3] - e[1]), Image.LANCZOS), (e[0], e[1]))
                if o.get('blank'):
                    col = blank(col, *o['blank'])
                if o.get('stripes'):
                    # hellgelbes Unterhemd zu gedecktem Braun
                    a = np.asarray(col.convert('RGB'), np.float32)
                    k = np.clip((a[..., 0] / np.maximum(1, a[..., 2]) - 1.35) / 0.3, 0, 1) * np.clip((a[..., 0] - 95) / 40, 0, 1)
                    H, W0 = k.shape
                    k[: int(H * 0.62), int(W0 * 0.24):] = 0
                    col = Image.fromarray((a * (1 - k[..., None] * np.array([0.5, 0.47, 0.38]))).astype(np.uint8))
                if o.get('cap'):
                    col = capped(col, o['cap'])
                if o.get('even'):
                    col = even(col, o['even'])
                if o.get('zones'):
                    col = zoned(col, o['zones'])
                src = col
                if o.get('tint') is not None or o.get('gain'):
                    col = grade(col, o.get('tint'), o.get('k', 0), o.get('gain', 1), 1.0, o.get('contrast', 1.0))
                if o.get('floor'):
                    # schwarz gebackener Stoff unter anderen Lagen: mindestens diese Farbe
                    a = np.asarray(col.convert('RGB'), np.float32)
                    f = np.array(o['floor'], np.float32)
                    k = np.clip(1 - a.max(-1) / f.max(), 0, 1)[..., None]
                    col = Image.fromarray((a * (1 - k) + f * k).clip(0, 255).astype(np.uint8))
                if o.get('flags'):
                    col = badges(col, src, o['flags'])
                if o.get('skin'):
                    # Hautpartien (rötlich, hell) behalten ihre Farbe
                    a = np.asarray(src.convert('RGB'), np.float32)
                    k = np.clip((a[..., 0] - a[..., 1] - 18) / 22, 0, 1) * np.clip((a[..., 0] - 90) / 50, 0, 1)
                    k = np.asarray(Image.fromarray((k * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3)), np.float32)[..., None] / 255
                    col = Image.fromarray((np.asarray(col, np.float32) * (1 - k) + a * k).astype(np.uint8))
                if o.get('stripes'):
                    st = orange_stripes(src)
                    a, b0, c0 = (np.asarray(z.convert('RGB'), np.float32) for z in (st, src, col))
                    d = (np.abs(a - b0).sum(-1, keepdims=True) > 6)
                    col = Image.fromarray(np.where(d, a, c0).astype(np.uint8))
            nrm = tex(G, m.get('normalTexture')) if not o.get('flat') else None
            mr = tex(G, pbr.get('metallicRoughnessTexture')) if bg is None else None

            tris = np.concatenate([G.acc(p['attributes']['TEXCOORD_0']).astype(float)[G.acc(p['indices']).reshape(-1, 3).astype(np.int64)] for _, p in prims]) if o.get('pad') else None
            masks = {}

            alpha = None
            if o.get('alpha') or o.get('glass'):
                alpha = Image.open(os.path.join(G.dir, G.g['images'][G.g['textures'][pbr['baseColorTexture']['index']]['source']]['uri'])).getchannel('A')
            if o.get('bleed'):
                col = bled(col, alpha)
            if o.get('glass'):
                # durchsichtige Scheiben (Atemmaske, Lampe): dunkles, spiegelndes Glas
                pane = alpha.point(lambda v: 255 if v < 90 else 0)
                col = col.convert('RGB')
                col.paste(o['glass'], (0, 0) + col.size, pane.resize(col.size))

            def put(kind, im):
                if tris is not None and kind != 'alpha':
                    im = padded(im, tris, masks)
                W, H = im.size
                box = (lo[0] * W, lo[1] * H, hi[0] * W, hi[1] * H)
                atlas[kind].paste(im.resize((s, s), Image.LANCZOS, box=box), (x, y))
            put('col', col)
            if o.get('alpha'):
                a = alpha.point(lambda v: min(255, int(v * o['alpha'])))
                put('alpha', Image.merge('RGB', (a, a, a)))
            if nrm:
                if o.get('overpaint'):
                    # Schriftzüge sind auch in Normalen und Rauheit eingeprägt
                    nrm = smoothed(nrm, o['overpaint'])
                    mr = smoothed(mr, o['overpaint'])
                put('nrm', nrm)
            if mr:
                a = np.asarray(mr).copy()
                occ = m.get('occlusionTexture')
                if not occ or occ['index'] != pbr['metallicRoughnessTexture']['index']:
                    a[..., 0] = 255
                elif o.get('ao'):
                    # gebackene Verdeckung nie ganz schwarz: sie gilt nur für die Ruhehaltung
                    a[..., 0] = 255 * o['ao'] + a[..., 0].astype(float) * (1 - o['ao'])
                a[..., 1] = np.clip(a[..., 1] * pbr.get('roughnessFactor', 1), 60, 255)
                a[..., 2] = a[..., 2] * pbr.get('metallicFactor', 1) * o.get('shine', 1)
                if o.get('bleed'):
                    a[..., 0], a[..., 2] = 255, 0
                if o.get('dry'):
                    # nasser Glanz der Vorlage: Rauheit Richtung 1 anheben
                    a[..., 1] = 255 - (255 - a[..., 1].astype(float)) * (1 - o['dry'])
                a = Image.fromarray(a)
                if o.get('glass'):
                    a.paste((255, 18, 90), (0, 0) + a.size, pane.resize(a.size))
                put('orm', a)
            elif bg:
                atlas['orm'].paste((255, int(bg[1] * 255), int(bg[0] * 255)), (x, y, x + s, y + s))
            else:
                atlas['orm'].paste((255, int(255 * min(0.9, pbr.get('roughnessFactor', 0.85))), 0), (x, y, x + s, y + s))
        for k, p in prims:
            A = p['attributes']
            P, Nn = S['verts'][k] if k in S.get('verts', {}) else (G.acc(A['POSITION']).astype(float), G.acc(A['NORMAL']).astype(float))
            uv = G.acc(A['TEXCOORD_0']).astype(float)
            if o.get('headset'):
                # Headset liegt im Original über dem Kopf: Ohrmuscheln auf Ohrhöhe setzen, Bügel leicht nach hinten
                h = S['pos']['Head']
                u = (S['pos']['Head'][1] - S['pos']['pelvis'][1]) / 0.62  # etwa 1 m in Quelleinheiten
                c = (P.min(0) + P.max(0)) / 2
                P = (P - c) * np.array([0.86, 0.9, 0.9])
                P += np.array([h[0], h[1] + 0.145 * u, h[2] + 0.055 * u])
            if k in S.get('weights', {}):
                w = S['weights'][k]
                if o.get('bone'):
                    w = np.zeros_like(w)
                    w[:, ORDER.index(o['bone'])] = 1
            else:
                w = weights_of(S, len(P), G.acc(A['JOINTS_0']).astype(int), G.acc(A['WEIGHTS_0']).astype(float))
            lost = w.sum(1) < 1e-6
            if lost.any():
                # Ecken ohne Gewichte (kommt in Vorlagen vor): wie die nächste gebundene Ecke
                ok = np.nonzero(~lost)[0]
                w = w.copy()
                for v in np.nonzero(lost)[0]:
                    w[v] = w[ok[((P[ok] - P[v]) ** 2).sum(1).argmin()]]
            if o.get('torso'):
                # Taschen und Gurte am Rumpf: kein Zug von Armen und Händen, die in der Vorlage daneben hängen
                w = w.copy()
                w[:, [i for i, b in enumerate(ORDER) if re.match('upperarm|lowerarm|hand|' + '|'.join(FINGERS), b)]] = 0
                lost = w.sum(1) < 1e-6
                w[lost, ORDER.index('spine_01')] = 1
                w /= w.sum(1, keepdims=True)
            tri = G.acc(p['indices']).reshape(-1, 3).astype(np.int64)
            if o.get('drop'):
                # Handschuhe der Vorlage: alles weiter außen und tiefer als hier angegeben
                gone = ((np.abs(P[tri][..., 0]) > o['drop'][0]) & (P[tri][..., 1] < o['drop'][1])).all(1)
                print(f'  {k}: {gone.sum()} von {len(gone)} Dreiecken entfernt')
                tri = tri[~gone]
            if o.get('front'):
                # Pullover unter dem Mantel: nur die Vorderseite bis zu dieser Tiefe, der Rücken drückt sich sonst durch
                tri = tri[(P[tri][..., 2] > o['front']).any(1)]
            if o.get('low'):
                # Einzelteile, die ganz unter dieser Höhe liegen (Fransen am Mantelsaum), entfernen
                inv = weld(P, 1e-5)
                t = inv[tri]
                lab = components(inv.max() + 1, np.concatenate([t[:, :2], t[:, 1:]]))[t[:, 0]]
                up = np.unique(lab[(P[tri][..., 1] > o['low']).any(1)])
                print(f'  {k}: {(~np.isin(lab, up)).sum()} von {len(lab)} Dreiecken entfernt')
                tri = tri[np.isin(lab, up)]
            if o.get('apart'):
                w = apart(P, tri, w, o['apart'])
            if o.get('skirt'):
                w = skirt(P, tri, w, *o['skirt'])
            if o.get('shorten'):
                P = shortened(P, *o['shorten'])
            if o.get('cut'):
                # fremdes Abzeichen: Teile, die ganz in diesem Kasten (Netzraum) liegen, entfernen
                inv = weld(P, 1e-5 / S['scale'])
                t = inv[tri]
                lab = components(inv.max() + 1, np.concatenate([t[:, :2], t[:, 1:]]))[t[:, 0]]
                out = ((P[tri] < o['cut'][0]) | (P[tri] > o['cut'][1])).any((1, 2))
                gone = ~np.isin(lab, np.unique(lab[out]))
                print(f'  {k}: {gone.sum()} Dreiecke entfernt')
                tri = tri[~gone]
            if o.get('covered'):
                keep = uncovered(P, tri, o['covered'])
                print(f'  {k}: {(~keep).sum()} von {len(keep)} Dreiecken verdeckt')
                tri = tri[keep]
            for L in o.get('refine', ()):
                P, Nn, uv, w, tri = refine(P, Nn, uv, w, tri, L)
            if not o.get('bone'):
                w = smooth_shoulders(P, tri, w, [S['pos']['upperarm_l'], S['pos']['upperarm_r']], 0.24 / S['scale'])
            q, nn, acc = blend(S, P, Nn, w)
            if o.get('grow'):
                # Kappe eines anderen Kopfes: um den Kopfmittelpunkt vergrößern
                c = np.array([0, 1.7, 0.0])
                q = (q - c) * o['grow'][0] + c + np.array([0, o['grow'][1], -o['grow'][2]])
            if o.get('inflate'):
                q = q + nn * o['inflate']
            if o.get('flat'):
                uv = np.full_like(uv, 0.5)
            else:
                uv = (np.clip(uv, lo, hi) - lo) / (hi - lo)
            pad = 1.5 / s
            uv = (np.array([x, y]) + s * (pad + uv * (1 - 2 * pad))) / DIM
            idx = tri
            if o.get('hide'):
                y3 = q[idx][..., 1]
                arm = np.abs(q[idx][..., 0]).min(1) > 0.3
                idx = idx[arm | (y3.max(1) < o['hide'][0]) | (y3.min(1) > o['hide'][1])]
            P_.append(q), N_.append(nn), U_.append(uv), W_.append(acc), I_.append(idx + base)
            base += len(q)
    P, N, U, W, I = np.concatenate(P_), np.concatenate(N_), np.concatenate(U_), np.concatenate(W_), np.concatenate(I_)
    print(f'{name}: {len(I)} Dreiecke, {len(P)} Ecken, Höhe {P[:, 1].min():.3f}–{P[:, 1].max():.3f}, Breite {P[:, 0].min():.2f}–{P[:, 0].max():.2f}')
    with tempfile.TemporaryDirectory() as d:
        P.astype('<f4').tofile(d + '/pos.bin')
        np.concatenate([N, U * 2], 1).astype('<f4').tofile(d + '/attr.bin')
        I.astype('<u4').tofile(d + '/idx.bin')
        subprocess.run(['node', os.path.join(HERE, 'simplify_mesh.mjs'), d, '5', *map(str, F['lods'])], check=True)
        L = [np.fromfile(f'{d}/lod{i}.bin', '<u4') for i in range(2)]
    used, inv = np.unique(L[0], return_inverse=True)
    re_ = np.full(len(P), -1)
    re_[used] = np.arange(len(used))
    L = [re_[x].astype(np.uint16 if len(used) < 65536 else np.uint32) for x in L]
    P, N, U, W = P[used], N[used], U[used], W[used]
    top = np.argsort(-W, 1)[:, :4]
    w4 = np.take_along_axis(W, top, 1)
    w4 /= w4.sum(1, keepdims=True)
    w8 = np.round(w4 * 255).astype(int)
    w8[:, 0] += 255 - w8.sum(1)
    jl = np.array([T.names.index(b) for b in ORDER])
    j8 = np.where(w8 > 0, jl[top], 0)
    M = T.toMesh
    Pm = P @ M[:3, :3].T + M[:3, 3]
    Nm = N @ (M[:3, :3] / np.cbrt(abs(np.linalg.det(M[:3, :3])))).T
    Nm /= np.maximum(1e-9, np.linalg.norm(Nm, axis=1, keepdims=True))
    extras = {}
    if F.get('eyes'):
        # Augenpunkte (1,8-m-Quellraum) in unseren Modellraum: der Kopf wird nur verschoben und skaliert
        S = cache[F.get('eye_src', parts[0][0])]
        A, _, ps, pt = S['maps']['Head']
        e = np.array(F['eyes'])
        extras['eyes'] = [np.round((np.array([sx * e[0], e[1], e[2]]) - ps) @ A.T + pt, 4).tolist() for sx in (1, -1)]
    if not has_alpha:
        del atlas['alpha']
    inside = {}
    for k, im in atlas.items():
        im = im.resize((WIDE // 2, SIZE // 2), Image.LANCZOS) if k == 'orm' or (k == 'alpha' and not F.get('embed')) else im
        if k == 'nrm' and F.get('nrmw'):  # Breite des Reliefbilds, wenn das volle Format nur Platz kostet
            im = im.resize((F['nrmw'], F['nrmw'] * SIZE // WIDE), Image.LANCZOS)
        f = io.BytesIO()
        im.save(f, 'JPEG', quality={'col': 86, 'nrm': F.get('nrm', 86), 'orm': 82, 'alpha': 82}[k], subsampling=0 if k == 'nrm' else 2, optimize=True)
        if F.get('embed'):
            inside[k] = f.getvalue()
        else:
            open(os.path.join(OUT, f'fig_{name}_{k}.jpg'), 'wb').write(f.getvalue())
    write(f'fig_{name}.gltf.json', Pm, Nm, U, j8, w8, L, extras, inside)


def write(fn, P, N, U, J, W, L, extras, images=None):
    buf = bytearray()
    views, accs = [], []

    def add(a, typ, comp, target, norm=False, mm=False):
        while len(buf) % 4:
            buf.append(0)
        views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': a.nbytes, 'target': target})
        buf.extend(a.tobytes())
        e = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(a), 'type': typ}
        if norm:
            e['normalized'] = True
        if mm:
            e['min'], e['max'] = a.min(0).tolist(), a.max(0).tolist()
        accs.append(e)
        return len(accs) - 1
    n8 = np.zeros((len(N), 4), np.int8)
    n8[:, :3] = np.round(N * 127)
    att = {
        'POSITION': add(P.astype('<f4'), 'VEC3', 5126, 34962, mm=True),
        'TEXCOORD_0': add(np.round(np.clip(U, 0, 1) * 65535).astype('<u2'), 'VEC2', 5123, 34962, True),
        'JOINTS_0': add(J.astype(np.uint8), 'VEC4', 5121, 34962),
        'WEIGHTS_0': add(W.astype(np.uint8), 'VEC4', 5121, 34962, True),
    }
    # Normalen als vec3/int8 mit Füllbyte
    views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': n8.nbytes, 'byteStride': 4, 'target': 34962})
    buf.extend(n8.tobytes())
    accs.append({'bufferView': len(views) - 1, 'componentType': 5120, 'count': len(n8), 'type': 'VEC3', 'normalized': True})
    att['NORMAL'] = len(accs) - 1
    ix = [add(l.reshape(-1, 1), 'SCALAR', 5123 if l.dtype == np.uint16 else 5125, 34963) for l in L]
    img = {}
    for k, b in (images or {}).items():
        while len(buf) % 4:
            buf.append(0)
        views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(b)})
        buf.extend(b)
        img[k] = len(views) - 1
    g = {
        'asset': {'version': '2.0', 'generator': 'strike prepare_figures.py'},
        'buffers': [{'byteLength': len(buf), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(bytes(buf)).decode()}],
        'bufferViews': views, 'accessors': accs,
        'meshes': [{'name': n, 'primitives': [{'attributes': att, 'indices': i}]} for n, i in zip(('Body', 'BodyLod'), ix)],
        'nodes': [{'name': 'Body', 'mesh': 0}, {'name': 'BodyLod', 'mesh': 1}], 'scenes': [{'nodes': [0, 1], 'extras': extras}], 'scene': 0,
    }
    if img:
        # Texturen in der Datei: eine Datei je Figur
        at = {k: {'index': i} for i, k in enumerate(img)}
        g['images'] = [{'bufferView': v, 'mimeType': 'image/jpeg'} for v in img.values()]
        g['textures'] = [{'source': i} for i in range(len(img))]
        # Ausschnitt der Haare: glTF kennt dafür kein eigenes Bild, er reist als Leuchtbild mit (rig.ts nimmt ihn dort heraus)
        cut = {'emissiveTexture': at['alpha']} if 'alpha' in at else {}
        g['materials'] = [{**cut, 'pbrMetallicRoughness': {'baseColorTexture': at['col'], 'metallicRoughnessTexture': at['orm']}, 'normalTexture': at['nrm'], 'occlusionTexture': at['orm']}]
        for m in g['meshes']:
            m['primitives'][0]['material'] = 0
    json.dump(g, open(os.path.join(OUT, fn), 'w'), separators=(',', ':'))


if __name__ == '__main__':
    root = sys.argv[1]
    T = Target()
    cache = {}
    for f in sys.argv[2:] or FIGS:
        build(f, root, T, cache)
