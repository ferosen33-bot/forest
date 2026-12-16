#!/usr/bin/env python3
"""
Spielfiguren aus Quaternius' „Universal Base Characters“ + „Universal Animation Library 1/2“ (alle CC0).

Erzeugt in apps/web/public/assets/characters/:
  body_<male|female>.gltf.json   Skelett + Körper/Augen/Brauen (nur POSITION/NORMAL/UV/JOINTS/WEIGHTS)
  anims.gltf.json                ausgewählte Animationen (nur Rotationen + Becken-Translation, keine Finger
                                 außer in Waffenposen), Laufgeschwindigkeiten aus den Root-Motion-Varianten
  <body>_<variant>.jpg           Grundfarbe 1024² je Team: Kleidung wird prozedural auf die Haut-Textur gemalt
                                 (3D-Rauschen → nahtloses Tarnmuster), Gesicht/Haut bleibt das Original
  eye.jpg                        Augen-Textur (verkleinert)
  <body>_normal.jpg              Normal-Map: Haut = Original, Kleidung = Stoff-Falten aus 3D-Rauschen

Die Kleidungsbereiche werden über die Skin-Gewichte (welcher Knochen bewegt den Texel) plus Höhe/Lage im
Ruhepose-Raum bestimmt; dazu werden alle Dreiecke im UV-Raum gerastert.

Aufruf (aus strike/):
  python3 -I tools/assets/prepare_characters.py <UBC-Ordner "Universal Base Characters[Standard]">
      <UAL1-Ordner "Universal Animation Library[Standard]"> <UAL2-Ordner "Universal Animation Library 2[Standard]">
Benötigt: numpy, Pillow.
"""
import base64
import json
import os
import struct
import sys

import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../apps/web/public/assets/characters')
TEX = 1024

# Animationen: (Datei 1|2, Quellname, Zielname, Finger behalten)
CLIPS = [
    (1, 'Idle_Loop', 'idle', False),
    (1, 'Walk_Loop', 'walk', False),
    (1, 'Jog_Fwd_Loop', 'run', False),
    (1, 'Crouch_Idle_Loop', 'crouch', False),
    (1, 'Crouch_Fwd_Loop', 'crouchWalk', False),
    (1, 'Jump_Loop', 'jump', False),
    (1, 'Death01', 'death', False),
    (1, 'Pistol_Aim_Neutral', 'aim', True),
    (1, 'Pistol_Aim_Up', 'aimUp', True),
    (1, 'Pistol_Aim_Down', 'aimDown', True),
    (1, 'Pistol_Reload', 'reload', True),
    (1, 'Fixing_Kneeling', 'plant', True),
    (1, 'Punch_Cross', 'melee', True),
    (2, 'Hit_Knockback', 'death2', False),
    (2, 'OverhandThrow', 'throw', True),
    (2, 'Zombie_Idle_Loop', 'zIdle', False),
    (2, 'Zombie_Walk_Fwd_Loop', 'zWalk', False),
    (2, 'Zombie_Scratch', 'zAttack', False),
]
SPEED_CLIPS = {'walk': 'Walk_Loop', 'run': 'Jog_Fwd_Loop', 'crouchWalk': 'Crouch_Fwd_Loop', 'zWalk': 'Zombie_Walk_Fwd_Loop'}

FINGERS = ('index', 'middle', 'pinky', 'ring', 'thumb')

# ---------------------------------------------------------------- glTF lesen

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def load_gltf(path):
    if path.endswith('.glb'):
        b = open(path, 'rb').read()
        jl = struct.unpack('<I', b[12:16])[0]
        g = json.loads(b[20:20 + jl])
        bl = struct.unpack('<I', b[20 + jl:24 + jl])[0]
        return g, [b[28 + jl:28 + jl + bl]]
    g = json.load(open(path))
    d = os.path.dirname(path)
    return g, [open(os.path.join(d, bf['uri']), 'rb').read() for bf in g['buffers']]


def acc(g, bufs, i):
    a = g['accessors'][i]
    bv = g['bufferViews'][a['bufferView']]
    dt = np.dtype(COMP[a['componentType']])
    n = NCOMP[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', 0)
    buf = bufs[bv['buffer']]
    if stride and stride != dt.itemsize * n:
        raw = np.frombuffer(buf, dtype=np.uint8, count=stride * (a['count'] - 1) + dt.itemsize * n, offset=off)
        out = np.empty((a['count'], n), dtype=dt)
        for k in range(a['count']):
            out[k] = np.frombuffer(raw[k * stride:k * stride + dt.itemsize * n].tobytes(), dtype=dt)
        arr = out
    else:
        arr = np.frombuffer(buf, dtype=dt, count=a['count'] * n, offset=off).reshape(a['count'], n)
    if a.get('normalized'):
        arr = arr.astype(np.float32) / np.iinfo(dt).max
    return arr


# ---------------------------------------------------------------- glTF schreiben


class Writer:
    def __init__(self):
        self.g = {'asset': {'version': '2.0', 'generator': 'strike prepare_characters.py'}, 'buffers': [], 'bufferViews': [], 'accessors': []}
        self.bin = bytearray()

    def add(self, arr, typ, comp, target=None, normalized=False, minmax=False):
        arr = np.ascontiguousarray(arr)
        while len(self.bin) % 4:
            self.bin.append(0)
        bv = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': arr.nbytes}
        if target:
            bv['target'] = target
        self.bin += arr.tobytes()
        self.g['bufferViews'].append(bv)
        a = {'bufferView': len(self.g['bufferViews']) - 1, 'componentType': comp, 'count': int(arr.shape[0]), 'type': typ}
        if normalized:
            a['normalized'] = True
        if minmax:
            a['min'] = [float(v) for v in arr.min(axis=0)]
            a['max'] = [float(v) for v in arr.max(axis=0)]
        self.g['accessors'].append(a)
        return len(self.g['accessors']) - 1

    def save(self, path):
        while len(self.bin) % 4:
            self.bin.append(0)
        self.g['buffers'] = [{'byteLength': len(self.bin), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(bytes(self.bin)).decode()}]
        with open(path, 'w') as f:
            json.dump(self.g, f, separators=(',', ':'))
        print(f'  {os.path.basename(path)}: {os.path.getsize(path) // 1024} KB')


# ---------------------------------------------------------------- Körper


def convert_body(src, out_name):
    g, bufs = load_gltf(src)
    w = Writer()
    skin = g['skins'][0]
    joints = skin['joints']
    # Knoten: Armature-Wurzel, Skelett, Mesh-Knoten
    scene_root = g['scenes'][0]['nodes'][0]
    keep = []

    def walk(i):
        keep.append(i)
        for c in g['nodes'][i].get('children', []):
            walk(c)

    walk(scene_root)
    remap = {old: new for new, old in enumerate(keep)}
    nodes = []
    meshes = []
    mats = []
    body = None
    for old in keep:
        n = g['nodes'][old]
        nn = {k: n[k] for k in ('name', 'translation', 'rotation', 'scale') if k in n}
        if 'children' in n:
            nn['children'] = [remap[c] for c in n['children']]
        if 'mesh' in n:
            m = g['meshes'][n['mesh']]
            prim = m['primitives'][0]
            at = prim['attributes']
            pos = acc(g, bufs, at['POSITION']).astype(np.float32)
            nor = acc(g, bufs, at['NORMAL']).astype(np.float32)
            uv = acc(g, bufs, at['TEXCOORD_0']).astype(np.float32)
            jo = acc(g, bufs, at['JOINTS_0']).astype(np.uint8)
            we = acc(g, bufs, at['WEIGHTS_0']).astype(np.float32)
            we = we / np.maximum(we.sum(axis=1, keepdims=True), 1e-6)
            wq = np.round(we * 255).astype(np.int32)
            wq[np.arange(len(wq)), wq.argmax(axis=1)] += 255 - wq.sum(axis=1)
            idx = acc(g, bufs, prim['indices']).reshape(-1).astype(np.uint16)
            matname = g['materials'][prim['material']]['name']
            kind = 'Body' if 'Superhero' in matname else 'Eyes' if 'Eye' in matname else 'Brows'
            mats.append({'name': kind, 'pbrMetallicRoughness': {'metallicFactor': 0, 'roughnessFactor': 0.8}})
            meshes.append({'name': kind, 'primitives': [{
                'attributes': {
                    'POSITION': w.add(pos, 'VEC3', 5126, 34962, minmax=True),
                    'NORMAL': w.add(nor, 'VEC3', 5126, 34962),
                    'TEXCOORD_0': w.add(uv, 'VEC2', 5126, 34962),
                    'JOINTS_0': w.add(jo, 'VEC4', 5121, 34962),
                    'WEIGHTS_0': w.add(wq.astype(np.uint8), 'VEC4', 5121, 34962, normalized=True),
                },
                'indices': w.add(idx, 'SCALAR', 5123, 34963),
                'material': len(mats) - 1,
            }]})
            nn['mesh'] = len(meshes) - 1
            nn['skin'] = 0
            nn['name'] = kind
            if kind == 'Body':
                body = (pos, uv, jo, we, idx.astype(np.int64))
        nodes.append(nn)
    ibm = acc(g, bufs, skin['inverseBindMatrices']).astype(np.float32)
    w.g['nodes'] = nodes
    w.g['meshes'] = meshes
    w.g['materials'] = mats
    w.g['skins'] = [{'joints': [remap[j] for j in joints], 'inverseBindMatrices': w.add(ibm, 'MAT4', 5126)}]
    w.g['scenes'] = [{'nodes': [0]}]
    w.g['scene'] = 0
    w.save(os.path.join(OUT, out_name))
    joint_names = [g['nodes'][j]['name'] for j in joints]
    # Augenhöhe aus dem Augen-Mesh
    eye = None
    for m in g['meshes']:
        p = m['primitives'][0]
        if 'Eye' in g['materials'][p['material']]['name']:
            a = g['accessors'][p['attributes']['POSITION']]
            eye = [(a['min'][i] + a['max'][i]) / 2 for i in range(3)]
    return body, joint_names, eye


# ---------------------------------------------------------------- Animationen


def convert_anims(ual1, ual2):
    files = {1: os.path.join(ual1, 'Unreal-Godot/UAL1_Standard.glb'), 2: os.path.join(ual2, 'Unreal-Godot/UAL2_Standard.glb')}
    rmfiles = {1: os.path.join(ual1, 'Unreal-Godot/UAL1_Standard_RM.glb'), 2: os.path.join(ual2, 'Unreal-Godot/UAL2_Standard_RM.glb')}
    loaded = {k: load_gltf(v) for k, v in files.items()}
    w = Writer()
    names = []
    name_idx = {}

    def node(name):
        if name not in name_idx:
            name_idx[name] = len(names)
            names.append(name)
        return name_idx[name]

    anims = []
    rest_pelvis = None
    for fi, src, dst, fingers in CLIPS:
        g, bufs = loaded[fi]
        a = next(x for x in g['animations'] if x['name'] == src)
        samplers = []
        channels = []
        for ch in a['channels']:
            nname = g['nodes'][ch['target']['node']]['name']
            path = ch['target']['path']
            if path == 'scale' or (path == 'translation' and nname != 'pelvis'):
                continue
            if not fingers and nname.startswith(FINGERS):
                continue
            if nname.endswith('_leaf_l') or nname.endswith('_leaf_r') or 'leaf' in nname:
                continue
            s = a['samplers'][ch['sampler']]
            t = acc(g, bufs, s['input']).reshape(-1).astype(np.float32)
            v = acc(g, bufs, s['output']).astype(np.float32)
            if path == 'rotation':
                # Vorzeichen-Kontinuität der Quaternionen
                for k in range(1, len(v)):
                    if np.dot(v[k], v[k - 1]) < 0:
                        v[k] = -v[k]
            if len(t) > 1 and np.abs(v - v[0]).max() < 2e-4:
                t, v = t[:1], v[:1]
            ti = w.add(t.reshape(-1, 1), 'SCALAR', 5126, minmax=True)
            vi = w.add(v, 'VEC4' if path == 'rotation' else 'VEC3', 5126)
            samplers.append({'input': ti, 'output': vi, 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': node(nname), 'path': path}})
        anims.append({'name': dst, 'samplers': samplers, 'channels': channels})
        if rest_pelvis is None:
            pn = next(n for n in g['nodes'] if n['name'] == 'pelvis')
            rest_pelvis = pn['translation']
    # Laufgeschwindigkeit (m/s) aus Root-Motion
    speeds = {}
    for fi in (1, 2):
        g, bufs = load_gltf(rmfiles[fi])
        for dst, src in SPEED_CLIPS.items():
            a = next((x for x in g['animations'] if x['name'] == src), None)
            if not a:
                continue
            for ch in a['channels']:
                if g['nodes'][ch['target']['node']]['name'] == 'root' and ch['target']['path'] == 'translation':
                    s = a['samplers'][ch['sampler']]
                    t = acc(g, bufs, s['input']).reshape(-1)
                    v = acc(g, bufs, s['output'])
                    d = v[-1] - v[0]
                    speeds[dst] = round(float(np.hypot(d[0], d[2]) / max(1e-3, t[-1] - t[0])), 3)
    w.g['nodes'] = [{'name': n} for n in names]
    w.g['scenes'] = [{'nodes': list(range(len(names)))}]
    w.g['scene'] = 0
    w.g['animations'] = anims
    w.g['extras'] = {'speeds': speeds, 'restPelvis': rest_pelvis}
    w.save(os.path.join(OUT, 'anims.gltf.json'))
    print('  Geschwindigkeiten:', speeds)


# ---------------------------------------------------------------- Texturen

GROUPS = ['head', 'torso', 'arms', 'hands', 'hips', 'legs', 'feet']


def bone_group(name):
    if name in ('Head', 'neck_01'):
        return 0
    if name.startswith(('spine', 'clavicle')):
        return 1
    if name.startswith(('upperarm', 'lowerarm')):
        return 2
    if name.startswith(('hand',) + FINGERS):
        return 3
    if name.startswith(('pelvis', 'thigh', 'root')):
        return 4
    if name.startswith('calf'):
        return 5
    return 6  # foot, ball


def rasterize(body, joint_names):
    """Je Texel: Gruppe (−1 = leer) und interpolierte Ruhepose-Position."""
    pos, uv, jo, we, idx = body
    ng = len(GROUPS)
    gmap = np.array([bone_group(n) for n in joint_names])
    vg = np.zeros((len(pos), ng), np.float32)
    for k in range(4):
        np.add.at(vg, (np.arange(len(pos)), gmap[jo[:, k]]), we[:, k])
    lab = np.full((TEX, TEX), -1, np.int8)
    P = np.zeros((TEX, TEX, 3), np.float32)
    px = uv * TEX - 0.5
    tris = idx.reshape(-1, 3)
    for tri in tris:
        a, b, c = px[tri]
        x0, x1 = int(np.floor(min(a[0], b[0], c[0]))), int(np.ceil(max(a[0], b[0], c[0])))
        y0, y1 = int(np.floor(min(a[1], b[1], c[1]))), int(np.ceil(max(a[1], b[1], c[1])))
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, TEX - 1), min(y1, TEX - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-9:
            continue
        l0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        l1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        l2 = 1 - l0 - l1
        m = (l0 >= -0.02) & (l1 >= -0.02) & (l2 >= -0.02)
        if not m.any():
            continue
        L = np.stack([l0[m], l1[m], l2[m]], 1)
        gw = L @ vg[tri]
        P[ys[m], xs[m]] = L @ pos[tri]
        lab[ys[m], xs[m]] = gw.argmax(1)
    # Ränder auffüllen (gegen Nähte durch Mipmapping)
    for _ in range(6):
        empty = lab < 0
        if not empty.any():
            break
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sl = np.roll(np.roll(lab, dy, 0), dx, 1)
            sp = np.roll(np.roll(P, dy, 0), dx, 1)
            f = empty & (sl >= 0)
            lab[f] = sl[f]
            P[f] = sp[f]
            empty = lab < 0
    return lab, P


def _hash(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 144665) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0


def vnoise(p, seed=0):
    """Wert-Rauschen 3D (trilinear, geglättet) für ein Array (..., 3)."""
    f = np.floor(p).astype(np.int64)
    t = p - f
    t = t * t * (3 - 2 * t)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                h = _hash(f[..., 0] + dx, f[..., 1] + dy, f[..., 2] + dz, seed)
                wx = t[..., 0] if dx else 1 - t[..., 0]
                wy = t[..., 1] if dy else 1 - t[..., 1]
                wz = t[..., 2] if dz else 1 - t[..., 2]
                out = out + h * wx * wy * wz
    return out


def fbm(p, octaves=4, seed=0):
    s, a, tot = 0.0, 1.0, 0.0
    for o in range(octaves):
        s = s + vnoise(p * (2 ** o), seed + o * 17) * a
        tot += a
        a *= 0.5
    return s / tot


def hexc(h):
    return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], np.float32) / 255.0


def srgb2lin(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin2srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


VARIANTS = {
    # Angreifer: Wüsten-Tarnmuster, Sturmhaube, beige Handschuhe
    'raven': dict(jacket=[0xb5a07a, 0x8c7651, 0x6b6447, 0x4e4434], pants=[0xa89472, 0x80704f, 0x625c42, 0x4a4032], camo=True,
                  boots=0x3b2e22, gloves=0xa08a68, hood=0x1e1d1b, face='hood'),
    # Verteidiger: dunkle Einsatzuniform, Gesicht frei (Helm/Brille kommen als Ausrüstung)
    'aegis': dict(jacket=[0x3a4656], pants=[0x2c3440], camo=False, boots=0x15171a, gloves=0x1a1c1f, hood=None, face='skin'),
    # Überlebende (Zombie-Modus): Feldjacke + Jeans
    'survivor': dict(jacket=[0x5a6442], pants=[0x37465e], camo=False, boots=0x4a3424, gloves=None, hood=None, face='skin'),
    # Zombies: zerrissene Alltagskleidung, fahle Haut, Blut
    'zombie': dict(jacket=[0x6e665a], pants=[0x41495a], camo=False, boots=0x2a2622, gloves=None, hood=None, face='zombie'),
}


def paint(body_name, lab, P, eye, skin_img, normal_img):
    H = TEX
    skin = np.asarray(skin_img.resize((H, H), Image.LANCZOS).convert('RGB'), np.float32) / 255.0
    nrm = np.asarray(normal_img.resize((H, H), Image.LANCZOS).convert('RGB'), np.float32) / 255.0 * 2 - 1
    y = P[..., 1]
    x = P[..., 0]
    z = P[..., 2]
    is_head = lab == 0
    collar_y = eye[1] - 0.2
    jacket = (lab == 1) | (lab == 2) | (is_head & (y < collar_y))
    pants = (lab == 4) | (lab == 5)
    boots = ((lab == 5) & (y < 0.27)) | (lab == 6)
    pants &= ~boots
    hands = lab == 3
    head = is_head & ~jacket
    # Augenpartie (für Sturmhaube)
    eyes_open = head & (np.abs(y - eye[1]) < 0.028) & (z > eye[2] - 0.05) & (np.abs(x) < 0.085)

    # Stoff-Höhenfeld: Falten (anisotrop) + Gewebe
    wr = fbm(P * np.array([9, 34, 9]), 3, 5) - 0.5
    fold = fbm(P * np.array([4, 11, 4]), 3, 9) - 0.5
    weave = vnoise(P * 380, 3) - 0.5
    height = wr * 0.6 + fold * 0.9 + weave * 0.08
    occl = np.clip(0.5 + fold * 1.4, 0, 1)  # Faltenschatten

    cloth = jacket | pants | boots
    # Normal-Map
    gy, gx = np.gradient(height * 7.0)
    cn = np.stack([-gx, gy, np.ones_like(gx)], -1)
    keep = 0.25
    cn[..., :2] += nrm[..., :2] * keep
    cn /= np.linalg.norm(cn, axis=-1, keepdims=True)
    out_n = nrm.copy()
    out_n[cloth] = cn[cloth]
    # Handschuhe: flacheres Original
    gl = hands.copy()
    out_n[gl, :2] *= 0.5
    out_n /= np.linalg.norm(out_n, axis=-1, keepdims=True)
    Image.fromarray(np.uint8(np.clip((out_n + 1) / 2, 0, 1) * 255)).save(os.path.join(OUT, f'{body_name}_normal.jpg'), quality=90)

    skin_lin = srgb2lin(skin)
    for vname, V in VARIANTS.items():
        col = skin_lin.copy()

        def fabric(cols, camo, seed):
            cl = np.array([srgb2lin(hexc(c)) for c in cols])
            if camo and len(cl) > 1:
                n1 = fbm(P * 7.0, 3, seed)
                n2 = fbm(P * 9.0 + 3.1, 3, seed + 40)
                n3 = fbm(P * 12.0 + 7.7, 2, seed + 80)
                c = np.broadcast_to(cl[0], P.shape).copy()
                c[n1 > 0.53] = cl[1]
                c[n2 > 0.58] = cl[2]
                c[(n3 > 0.62) & (n1 < 0.5)] = cl[3]
            else:
                c = np.broadcast_to(cl[0], P.shape).copy()
                c *= (0.9 + 0.2 * fbm(P * 3.0, 2, seed + 7))[..., None]
            c *= (0.92 + 0.16 * (weave[..., None] + 0.5))
            c *= (0.72 + 0.38 * occl[..., None])
            return c

        jc = fabric(V['jacket'], V['camo'], 11)
        pc = fabric(V['pants'], V['camo'], 23)
        col[jacket] = jc[jacket]
        col[pants] = pc[pants]
        bc = srgb2lin(hexc(V['boots'])) * (0.8 + 0.4 * fbm(P * 20, 2, 31))[..., None]
        # Sohle dunkler
        bc[y < 0.035] *= 0.35
        col[boots] = bc[boots]
        if V['gloves'] is not None:
            gc = srgb2lin(hexc(V['gloves'])) * (0.85 + 0.3 * fbm(P * 25, 2, 41))[..., None]
            col[hands] = gc[hands]
        # Gürtellinie
        belt = (lab == 4) & (np.abs(y - (eye[1] - 0.66)) < 0.022)
        col[belt] = srgb2lin(hexc(0x1c1a18))
        if V['face'] == 'hood':
            hc = srgb2lin(hexc(V['hood'])) * (0.85 + 0.3 * fbm(P * 30, 2, 51))[..., None] * (0.92 + 0.16 * (weave[..., None] + 0.5))
            m = head & ~eyes_open
            col[m] = hc[m]
            # Übergang an der Augenöffnung abdunkeln
            rim = head & eyes_open & (np.abs(y - eye[1]) > 0.02)
            col[rim] *= 0.6
        if V['face'] == 'zombie':
            sk = col.copy()
            lum = (sk[..., 0] * 0.3 + sk[..., 1] * 0.59 + sk[..., 2] * 0.11)[..., None]
            tint = srgb2lin(hexc(0x8e9a78))
            zs = lum * tint * 2.1
            veins = fbm(P * 40, 3, 61)
            zs *= (0.85 + 0.3 * veins)[..., None]
            skin_m = ~(jacket | pants | boots)
            col[skin_m] = zs[skin_m]
            # zerrissene Kleidung: Löcher zeigen Haut
            tear = fbm(P * 10, 3, 71)
            holes = (jacket | pants) & (tear > 0.64)
            col[holes] = zs[holes]
            frayed = (jacket | pants) & (tear > 0.6) & (tear <= 0.64)
            col[frayed] *= 0.45
            # Blut / Schmutz
            blood = fbm(P * 6 + 2.5, 4, 81)
            bm = (blood > 0.6) & ((lab == 1) | (lab == 3) | head | (lab == 2))
            bcol = srgb2lin(hexc(0x4a0805))
            col[bm] = col[bm] * 0.3 + bcol * 0.7
            dirt = fbm(P * 15, 3, 91)
            col *= (0.75 + 0.35 * dirt)[..., None]
        img = lin2srgb(col)
        Image.fromarray(np.uint8(img * 255 + 0.5)).save(os.path.join(OUT, f'{body_name}_{vname}.jpg'), quality=86)
        print(f'  {body_name}_{vname}.jpg: {os.path.getsize(os.path.join(OUT, f"{body_name}_{vname}.jpg")) // 1024} KB')


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(1)
    ubc, ual1, ual2 = sys.argv[1:4]
    os.makedirs(OUT, exist_ok=True)
    gdir = os.path.join(ubc, 'Base Characters/Godot - UE')
    tdir = os.path.join(ubc, 'Base Characters/Textures')
    Image.open(os.path.join(tdir, 'T_Eye_Brown.png')).convert('RGB').resize((128, 128), Image.LANCZOS).save(os.path.join(OUT, 'eye.jpg'), quality=88)
    print('Animationen …')
    convert_anims(ual1, ual2)
    for name, src, base, nrm in (
        ('male', 'Superhero_Male_FullBody.gltf', 'T_Superhero_Male_Dark.png', 'T_Superhero_Male_Normal.png'),
        ('female', 'Superhero_Female_FullBody.gltf', 'T_Superhero_Female_Dark_BaseColor.png', 'T_Superhero_Female_Normal.png'),
    ):
        print(f'Körper {name} …')
        body, jn, eye = convert_body(os.path.join(gdir, src), f'body_{name}.gltf.json')
        lab, P = rasterize(body, jn)
        # Normal-Maps im OpenGL-Format (glTF): Ordner „Normals Unity - Godot“
        paint(name, lab, P, eye, Image.open(os.path.join(tdir, base)), Image.open(os.path.join(tdir, 'Normals Unity - Godot', nrm)))


if __name__ == '__main__':
    main()
