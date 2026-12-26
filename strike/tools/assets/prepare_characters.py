#!/usr/bin/env python3
"""
Spielfiguren aus Quaternius' „Universal Base Characters“ + „Universal Animation Library 1/2“ (alle CC0).

Erzeugt in apps/web/public/assets/characters/:
  body_male.gltf.json   Skelett + Grundkörper (nur POSITION/NORMAL/UV/JOINTS/WEIGHTS); im Spiel dient er nur noch als
                        Skelett, sichtbar sind die Figuren aus prepare_figures.py
  emotes.gltf.json      Gesten der Basis (nur mit --gesten: erzeugt ausschließlich diese Datei)
  anims.gltf.json       ausgewählte Animationen (nur Rotationen + Becken-Translation, keine Finger außer in
                        Waffenposen), Laufgeschwindigkeiten aus den Root-Motion-Varianten

Aufruf (aus strike/):
  python3 -I tools/assets/prepare_characters.py <UBC-Ordner "Universal Base Characters[Standard]">
      <UAL1-Ordner "Universal Animation Library[Standard]"> <UAL2-Ordner "Universal Animation Library 2[Standard]">
Benötigt: numpy.
"""
import base64
import json
import os
import struct
import sys

import numpy as np

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../apps/web/public/assets/characters')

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
# Gesten der Basis: eigene Datei, die nur dort geladen wird
EMOTES = [
    (1, 'Dance_Loop', 'dance', True),
    (2, 'Idle_FoldArms_Loop', 'fold', True),
    (2, 'Yes', 'yes', True),
    (2, 'Idle_No_Loop', 'no', True),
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


def convert_anims(ual1, ual2, wanted=CLIPS, out='anims.gltf.json'):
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
    for fi, src, dst, fingers in wanted:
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
    w.save(os.path.join(OUT, out))
    print('  Geschwindigkeiten:', speeds)


# ---------------------------------------------------------------- Texturen

def main():
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(1)
    ubc, ual1, ual2 = sys.argv[1:4]
    os.makedirs(OUT, exist_ok=True)
    gdir = os.path.join(ubc, 'Base Characters/Godot - UE')
    print('Gesten …')
    convert_anims(ual1, ual2, EMOTES, 'emotes.gltf.json')
    if '--gesten' in sys.argv:
        return
    print('Animationen …')
    convert_anims(ual1, ual2)
    print('Skelett und Grundkörper …')
    convert_body(os.path.join(gdir, 'Superhero_Male_FullBody.gltf'), 'body_male.gltf.json')


if __name__ == '__main__':
    main()
