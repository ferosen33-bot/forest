#!/usr/bin/env python3
"""
Waffen mit handgemachten Ego-Animationen (Sketchfab, CC BY 4.0, siehe CREDITS.md) in das Format des Spiels umwandeln.

Eingabe: je Waffe ein Ordner mit dem glTF-Archiv von Sketchfab (scene.gltf, scene.bin, Texturen in Originalgröße).
Ausgabe: public/assets/weapons/<id>.gltf.json (Länge 1, Lauf nach −Z, Ursprung am Griff, bewegliche Teile als eigene
Knoten, Knoten „muzzle“) mit den Bewegungen in asset.extras.fp + Puffer, dazu <id>_0/_1/_2.jpg (Farbe, Normalen, ORM);
characters/fphands.gltf.json mit den Armen und ihren Texturen je Team.

Die meisten Vorlagen benutzen dasselbe Armskelett (A). Bewegungen anderer Skelette desselben Künstlers (B, C, D) werden
Glied für Glied auf A übertragen; Fingerspitzen landen danach wieder genau dort, wo sie in der Vorlage waren.

  python3 -I tools/assets/convert_fp.py <quellordner> [id … | arms]
"""
import base64, io, json, os, re, struct, sys
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../apps/web/public/assets')
FPS = 30
# Handgelenk → mittlerer Knöchel: 12,114 Einheiten im Skelett A = 9,45 cm. Damit ist eine AK 86 cm lang.
UNIT = 0.0945 / 12.114
POS = 160.0  # Wertebereich der Positionen (Einheiten) in int16

# ---------------------------------------------------------------------------------------------------------------------
# glTF lesen

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def quat_m(q):
    x, y, z, w = q
    s = 2 / (x * x + y * y + z * z + w * w)
    return np.array([
        [1 - s * (y * y + z * z), s * (x * y - z * w), s * (x * z + y * w)],
        [s * (x * y + z * w), 1 - s * (x * x + z * z), s * (y * z - x * w)],
        [s * (x * z - y * w), s * (y * z + x * w), 1 - s * (x * x + y * y)]])


def mat_q(R):
    t = np.trace(R)
    if t > 0:
        r = np.sqrt(1 + t) * 2
        q = [(R[2, 1] - R[1, 2]) / r, (R[0, 2] - R[2, 0]) / r, (R[1, 0] - R[0, 1]) / r, r / 4]
    else:
        i = int(np.argmax(np.diag(R)))
        j, k = (i + 1) % 3, (i + 2) % 3
        r = np.sqrt(1 + R[i, i] - R[j, j] - R[k, k]) * 2
        q = [0.0] * 4
        q[i], q[j], q[k], q[3] = r / 4, (R[j, i] + R[i, j]) / r, (R[k, i] + R[i, k]) / r, (R[k, j] - R[j, k]) / r
    q = np.array(q)
    return q / np.linalg.norm(q)


def axis_rot(a, ang):
    a = a / np.linalg.norm(a)
    return quat_m([*(a * np.sin(ang / 2)), np.cos(ang / 2)])


unit = lambda v: v / np.linalg.norm(v)
rot = lambda M: M[:3, :3] / np.linalg.norm(M[:3, :3], axis=0)


def basis(x, y):
    """rechtshändige Basis: erste Achse x, zweite y senkrecht dazu"""
    x = unit(x)
    y = unit(y - x * (x @ y))
    return np.stack([x, y, np.cross(x, y)], 1)


def mat(R, p):
    M = np.eye(4)
    M[:3, :3], M[:3, 3] = R, p
    return M


class Src:
    def __init__(s, d):
        s.dir = d
        s.j = json.load(open(d + '/scene.gltf'))
        s.b = open(d + '/scene.bin', 'rb').read()
        s.N = s.j['nodes']
        s.par = {c: i for i, x in enumerate(s.N) for c in x.get('children', [])}
        a = s.j['animations'][0]
        s.ch = []
        for c in a['channels']:
            q = a['samplers'][c['sampler']]
            s.ch.append((c['target']['node'], c['target']['path'], s.acc(q['input'])[:, 0].astype(float), s.acc(q['output']).astype(float)))
        s.frames = int(round(max(c[2][-1] for c in s.ch) * FPS)) + 1
        s.root = s.node('_rootJoint')
        # Geschwister gleichen Namens bekommen Endungen (_01, _058 …)
        s.meshes = {s.N[s.par[i]]['name'].rsplit('_', 1)[0]: i for i, x in enumerate(s.N) if 'mesh' in x and 'skin' not in x}

    def node(s, k):
        hit = [i for i, x in enumerate(s.N) if re.fullmatch(re.escape(k) + r'(_\d+)?', x.get('name') or '')]
        if not hit:
            raise KeyError(f'{s.dir}: {k}')
        return hit[0]

    def acc(s, i):
        a = s.j['accessors'][i]
        v = s.j['bufferViews'][a['bufferView']]
        T, c = CT[a['componentType']], NC[a['type']]
        o, st = v.get('byteOffset', 0) + a.get('byteOffset', 0), v.get('byteStride') or T().itemsize * c
        if st == T().itemsize * c:
            r = np.frombuffer(s.b, T, a['count'] * c, o).reshape(-1, c)
        else:
            r = np.stack([np.frombuffer(s.b, T, c, o + k * st) for k in range(a['count'])])
        return r / np.iinfo(T).max if a.get('normalized') else r

    def world(s, f):
        """Matrizen aller Knoten im Raum des Skelettursprungs zum Bild f"""
        t = f / FPS
        L = []
        for x in s.N:
            if 'matrix' in x:
                M = np.array(x['matrix'], float).reshape(4, 4).T
                sc = np.linalg.norm(M[:3, :3], axis=0)
                L.append([M[:3, 3].copy(), mat_q(M[:3, :3] / sc), sc])
            else:
                L.append([np.array(x.get(k, d), float) for k, d in (('translation', [0, 0, 0]), ('rotation', [0, 0, 0, 1]), ('scale', [1, 1, 1]))])
        for n, p, T, V in s.ch:
            k = int(np.clip(np.searchsorted(T, t + 1e-6, side='right') - 1, 0, len(T) - 1))
            k2 = min(k + 1, len(T) - 1)
            w = 0 if k2 == k else float(np.clip((t - T[k]) / (T[k2] - T[k]), 0, 1))
            a, b = V[k], V[k2]
            if p == 'rotation':
                if a @ b < 0:
                    b = -b
                L[n][1] = unit(a * (1 - w) + b * w)
            else:
                L[n][0 if p == 'translation' else 2] = a * (1 - w) + b * w
        W = [None] * len(s.N)

        def get(i):
            if W[i] is None:
                M = mat(quat_m(L[i][1]) * L[i][2], L[i][0])
                W[i] = get(s.par[i]) @ M if i in s.par else M
            return W[i]
        Ri = np.linalg.inv(get(s.root))
        return [Ri @ get(i) for i in range(len(s.N))]

    def bind(s):
        sk = s.j['skins'][0]
        IB = s.acc(sk['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float)
        return {re.sub(r'_\d+$', '', s.N[j]['name']): np.linalg.inv(IB[k]) for k, j in enumerate(sk['joints'])}

    def skin(s):
        """Punkte, Gewichte der Arme"""
        m = next(x for x in s.N if 'skin' in x)
        p = s.j['meshes'][m['mesh']]['primitives'][0]
        A = {k: s.acc(v) for k, v in p['attributes'].items()}
        return A, s.acc(p['indices'])[:, 0].astype(np.uint32)

    def tex(s, name):
        return Image.open(f'{s.dir}/{name}.png').convert('RGB')


# ---------------------------------------------------------------------------------------------------------------------
# Skelett A und Übertragung

FING = ['point', 'middle', 'ring', 'pink', 'thumb']
JOINTS = [f'{s}_{j}' for s in 'LR' for j in ['arm', 'elbow', 'wrist', 'palm'] + [f'{f}{k}' for f in FING for k in (1, 2, 3)]]


def parent(j):
    s, n = j.split('_')
    if n == 'arm':
        return None
    if n == 'elbow':
        return f'{s}_arm'
    if n == 'wrist':
        return f'{s}_elbow'
    if n[-1] in '23':
        return f'{s}_{n[:-1]}{int(n[-1]) - 1}'
    return f'{s}_palm' if n[:4] in ('ring', 'pink') else f'{s}_wrist'


def palm_name(B, s):
    if f'{s}_palm' in B:
        return f'{s}_palm'
    # ohne eigenen Namen: links „palm“, rechts „palm_2“; Skelett C hat keinen Handballen-Knochen
    hit = [k for k in B if k.startswith('palm')]
    return f'{s}_wrist' if not hit else min(hit, key=len) if s == 'L' else max(hit, key=len)


def tips(A, bind, joints):
    """Länge des letzten Fingerglieds aus den Punkten, die daran hängen (Glieder zeigen nach −Z)"""
    P, J, W = A['POSITION'], A['JOINTS_0'], A['WEIGHTS_0']
    out = {}
    for s in 'LR':
        for f in FING:
            j = f'{s}_{f}3'
            k = joints.index(j)
            sel = ((J == k) * W).sum(1) > 0.6
            q = (np.c_[P[sel], np.ones(sel.sum())] @ np.linalg.inv(bind[j]).T)[:, :3]
            out[j] = float(-q[:, 2].min()) * 0.8
    return out


class RigMap:
    """Überträgt Haltungen des Skeletts `src` auf A"""

    def __init__(s, A, src):
        s.A, s.B = A['bind'], src.bind()
        s.names = {j: (palm_name(s.B, j[0]) if j.endswith('palm') else j) for j in JOINTS}
        hand = lambda X: np.linalg.norm(X['R_middle1'][:3, 3] - X['R_wrist'][:3, 3])
        s.k = hand(s.A) / hand(s.B)
        sk = src.j['skins'][0]
        attr, _ = src.skin()
        s.tipB = tips(attr, s.B, [re.sub(r'_\d+$', '', src.N[j]['name']) for j in sk['joints']])
        s.tipA = A['tips']
        s.off = {j: rot(s.B[s.names[j]]).T @ s.frame(s.B, j, s.names[j]) @ s.frame(s.A, j, j).T @ rot(s.A[j]) for j in JOINTS}
        s.src = src
        palms = [i for i, x in enumerate(src.N) if re.fullmatch(r'palm(_\d+)*', x.get('name') or '')]
        s.node = {j: palms['LR'.index(j[0])] if s.names[j].startswith('palm') else src.node(s.names[j]) for j in JOINTS}

    def frame(s, X, j, name):
        """anatomische Basis eines Gelenks in der Bind-Pose"""
        sd = j[0]
        p = lambda n: X[f'{sd}_{n}'][:3, 3]
        f, t = p('middle1') - p('wrist'), p('point1') - p('pink1')
        n = np.cross(f, t)
        if j.endswith(('wrist', 'palm')):
            return basis(f, t)
        d = -rot(X[name])[:, 2]  # Glied zeigt nach −Z
        return basis(d, t if j.endswith(('arm', 'elbow')) else n)

    def pose(s, W):
        A, k = s.A, s.k
        R = {j: rot(W[s.node[j]]) @ s.off[j] for j in JOINTS}
        P = {}
        at = lambda j: W[s.node[j]][:3, 3] * k
        for sd in 'LR':
            J = lambda n: f'{sd}_{n}'
            loc = lambda c, p: rot(A[J(p)]).T @ (A[J(c)][:3, 3] - A[J(p)][:3, 3])
            # Mitte der vier Knöchel zur Deckung bringen
            kn = [J(f + '1') for f in FING[:4]]
            mid = np.mean([at(j) for j in kn], 0)
            rel = np.mean([loc(f + '1', 'wrist') if f in ('point', 'middle') else loc('palm', 'wrist') + R[J('wrist')].T @ R[J('palm')] @ loc(f + '1', 'palm') for f in FING[:4]], 0)
            P[J('wrist')] = mid - R[J('wrist')] @ rel
            P[J('elbow')] = P[J('wrist')] - R[J('elbow')] @ loc('wrist', 'elbow')
            P[J('arm')] = P[J('elbow')] - R[J('arm')] @ loc('elbow', 'arm')
            P[J('palm')] = P[J('wrist')] + R[J('wrist')] @ loc('palm', 'wrist')
            for f in FING:
                pr = 'palm' if f in ('ring', 'pink') else 'wrist'
                j1, j2, j3 = (J(f'{f}{i}') for i in (1, 2, 3))
                P[j1] = P[J(pr)] + R[J(pr)] @ loc(f + '1', pr)
                l1, l2, l3 = loc(f + '2', f + '1'), loc(f + '3', f + '2'), np.array([0, 0, -s.tipA[j3]])
                goal = at(j3) + rot(W[s.node[j3]]) @ np.array([0, 0, -s.tipB[j3] * k])
                # Beugung nachstellen, bis die Fingerspitze wieder an ihrem Platz ist (Achse: quer zum Finger)
                hinge = unit(np.cross(R[j1] @ l1, R[J('wrist')] @ s.normal(sd)))
                r = [R[j1], R[j2], R[j3]]
                tip = lambda r: P[j1] + r[0] @ l1 + r[1] @ l2 + r[2] @ l3
                x = np.zeros(3)
                side = unit(np.cross(hinge, R[j1] @ l1))
                turn = lambda x: [axis_rot(side, x[2]) @ axis_rot(hinge, x[0]) @ r[0], axis_rot(side, x[2]) @ axis_rot(hinge, x[0] + x[1]) @ r[1], axis_rot(side, x[2]) @ axis_rot(hinge, x[0] + x[1] * 1.6) @ r[2]]
                for _ in range(12):
                    e = tip(turn(x)) - goal
                    Jm = np.stack([(tip(turn(x + np.eye(3)[i] * 1e-4)) - goal - e) / 1e-4 for i in range(3)], 1)
                    # gedämpft: kleine Abweichungen lieber stehen lassen als Finger verbiegen
                    dx = np.linalg.solve(Jm.T @ Jm + np.eye(3) * 0.4, -Jm.T @ e - x * 0.4)
                    x = np.clip(x + dx, -0.6, 0.6)
                R[j1], R[j2], R[j3] = turn(x)
                P[j2] = P[j1] + R[j1] @ l1
                P[j3] = P[j2] + R[j2] @ l2
        return {j: mat(R[j], P[j]) for j in JOINTS}

    def normal(s, sd):
        """Handflächennormale im Handgelenk von A"""
        p = lambda n: s.A[f'{sd}_{n}'][:3, 3]
        return rot(s.A[f'{sd}_wrist']).T @ np.cross(p('middle1') - p('wrist'), p('point1') - p('pink1'))


def rig_a(root):
    src = Src(f'{root}/ak')
    B = src.bind()
    attr, idx = src.skin()
    names = [re.sub(r'_\d+$', '', src.N[j]['name']) for j in src.j['skins'][0]['joints']]
    return {'bind': B, 'attr': attr, 'idx': idx, 'names': names, 'tips': tips(attr, B, names)}


# ---------------------------------------------------------------------------------------------------------------------
# glTF schreiben

class Out:
    def __init__(s):
        s.bin = b''
        s.j = {'asset': {'version': '2.0', 'generator': 'convert_fp.py'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
               'scene': 0, 'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [], 'accessors': [], 'bufferViews': [], 'materials': []}

    def view(s, raw, **k):
        s.bin += bytes(-len(s.bin) % 4)
        s.j['bufferViews'].append({'buffer': 0, 'byteOffset': len(s.bin), 'byteLength': len(raw), **k})
        s.bin += raw
        return len(s.j['bufferViews']) - 1

    def acc(s, a, typ, norm=False, stride=None, minmax=False):
        a = np.ascontiguousarray(a)
        c = NC[typ]
        raw = a
        k = {}
        if stride:
            pad = stride // a.itemsize - c
            raw = np.pad(a, ((0, 0), (0, pad)))
            k = {'byteStride': stride}
        d = {'bufferView': s.view(raw.tobytes(), **k), 'componentType': next(q for q, T in CT.items() if T == a.dtype.type), 'type': typ, 'count': len(a)}
        if norm:
            d['normalized'] = True
        if minmax:
            d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
        s.j['accessors'].append(d)
        return len(s.j['accessors']) - 1

    def node(s, top=True, **k):
        s.j['nodes'].append(k)
        i = len(s.j['nodes']) - 1
        if top:
            s.j['scenes'][0]['nodes'].append(i)
        return i

    def save(s, path):
        s.bin += bytes(-len(s.bin) % 4)
        s.j['buffers'] = [{'byteLength': len(s.bin), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(s.bin).decode()}]
        json.dump(s.j, open(path, 'w'), separators=(',', ':'))


def material(name, files):
    return {'name': name, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicRoughnessTexture': {'index': 2}},
            'normalTexture': {'index': 1}, 'occlusionTexture': {'index': 2}}, \
        {'images': [{'name': n, 'mimeType': 'image/jpeg', 'uri': f} for n, f in zip(('base', 'normal', 'orm'), files)],
         'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}], 'textures': [{'source': i, 'sampler': 0} for i in range(3)]}


# ---------------------------------------------------------------------------------------------------------------------
# Waffen

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fp_config import GRENADES, GUNS  # noqa: E402
from iron_sights import build, quiet_patch  # noqa: E402


def timeline(g):
    """Bilder der Vorlage in der Reihenfolge der Ausgabe; je Bewegung ein Abschnitt (Schnitte werden aneinandergehängt)"""
    order, clips = [], {}
    for name, r in g['clips'].items():
        r = [r] if isinstance(r, tuple) else r
        first = len(order)
        for i, (a, b) in enumerate(r):
            order += [(f, name, i) for f in range(a, b + 1)]
        clips[name] = [first, len(order) - 1]
    return order, clips


def curls(H, s, f, t):
    """Beugung der Finger in Grad (Zeige-, Mittel-, Ring-, kleiner Finger, Daumen; je 3), für die Hände der Figuren"""
    n = unit(np.cross(f, t) * (1 if s == 'L' else -1))  # aus der Handfläche heraus
    at = lambda j: H[f'{s}_{j}'][:3, 3]
    out = []
    for fn in FING:
        d = [unit(at(f'{fn}2') - at(f'{fn}1')), unit(at(f'{fn}3') - at(f'{fn}2')), -rot(H[f'{s}_{fn}3'])[:, 2]]
        if fn == 'thumb':
            h = unit(np.cross(d[0], d[2]) + 1e-6)
            x, y = d[0], np.cross(h, d[0])
        else:
            x, y = f, n
        # Richtung jedes Glieds in der Beugeebene; fortlaufend, damit auch die geschlossene Faust (über 180°) stimmt
        last = 0.0
        for v in d:
            w = np.degrees(np.arctan2(v @ y, v @ x))
            w += 360 * round((last + 40 - w) / 360)
            out.append(w - last)
            last = w
    out[12] = 0
    return np.clip([*out, 25, 0], -30, 110)


def frame(pose, G, parts, A):
    """Ein Bild: Arme, Waffe, Teile und die Hände der Figuren (relativ zur Waffe) als int16"""
    q16 = lambda R: np.round(mat_q(R) * 32767)
    p16 = lambda p, s: np.round(np.clip(np.asarray(p) / s, -1, 1) * 32767)
    row = []
    for j in JOINTS:
        pr = parent(j)
        row.append(q16(rot(np.linalg.inv(pose[pr]) @ pose[j] if pr else pose[j])))
    for s in 'LR':
        row.append(p16(pose[f'{s}_arm'][:3, 3], POS))
    row += [p16(G[:3, 3], POS), q16(rot(G))]
    for D in parts:
        row += [p16(D[:3, 3], 2), q16(rot(D))]
    Gi = np.linalg.inv(G)
    for s in 'RL':
        p = lambda x: (Gi @ [*pose[f'{s}_{x}'][:3, 3], 1])[:3]
        fd, th = unit(p('middle1') - p('wrist')), unit(p('point1') - p('pink1'))
        x = unit(np.cross(fd, th))
        Q = np.stack([x, fd, np.cross(x, fd)], 1)
        row += [p16(p('wrist'), 4), q16(Q), np.round(curls({j: Gi @ pose[j] for j in pose if j[0] == s}, s, fd, th) * 100)]
    return np.concatenate(row)


def convert(root, wid, A):
    g = GUNS[wid]
    src = Src(f'{root}/{g.get("dir", wid)}')
    rig = g.get('rig', 'A')
    rm = None if rig == 'A' else RigMap(A, src)
    k = rm.k if rm else 1.0
    S = np.diag([k, k, k, 1.0])
    order, clips = timeline(g)
    n = len(order)
    cache = {}

    def world(f):
        if f not in cache:
            W = src.world(f)
            cache[f] = (W, rm.pose(W) if rm else {j: W[src.node(j)] for j in JOINTS})
        return cache[f]
    drop = set(g.get('drop', []))
    names = {m: i for m, i in src.meshes.items() if m not in drop}
    bn = g.get('base', 'base')
    base = names[bn]
    W0, pose0 = world(g.get('rest', 0))
    # Punkte aller Teile im Raum der Waffe (Ruhelage)
    B0 = S @ W0[base]
    geo = {}
    glass = g.get('glass', {})
    for m, i in names.items():
        prs = src.j['meshes'][src.N[i]['mesh']]['primitives']
        P, N, U = (np.concatenate([src.acc(q['attributes'][a]) for q in prs]).astype(float) for a in ('POSITION', 'NORMAL', 'TEXCOORD_0'))
        off, I = 0, []
        for q in prs:
            I.append(src.acc(q['indices'])[:, 0].astype(np.uint32) + off)
            off += len(src.acc(q['attributes']['POSITION']))
        M = np.linalg.inv(B0) @ S @ W0[i]
        geo[m] = [(np.c_[P, np.ones(len(P))] @ M.T)[:, :3], N @ np.linalg.inv(M[:3, :3]), U, np.concatenate(I), glass.get(m)]
    # Linsen, die nur als Fläche im Textur-Atlas stecken, bekommen eigenes Glas
    for (u, v), r in g.get('lens_uv', []):
        for m in [m for m in geo if '#' not in m]:
            p, nn, uv, idx, gl = geo[m]
            t = idx.reshape(-1, 3)
            sel = (np.hypot(uv[t][..., 0] % 1 - u, uv[t][..., 1] % 1 - v) < r).all(1)
            if sel.any():
                geo[m][3] = t[~sel].reshape(-1)
                geo[f'{m}#{u}'] = [p, nn, uv, t[sel].reshape(-1), 'lens']
    # Achsen: Lauf nach −Z, oben +Y
    T = np.array(g['axes'], float).T if 'axes' in g else np.diag([-1.0, 1, -1])
    allp = np.concatenate([v[0] for v in geo.values()]) @ T
    L = np.ptp(allp[:, 2])
    # Ursprung am Griff: feste Lage zum rechten Handgelenk (wie bei allen Waffen des Spiels)
    wr = (np.linalg.inv(B0) @ [*pose0['R_wrist'][:3, 3], 1])[:3] @ T
    O = T @ np.array([g.get('mid', 0.0), wr[1] - 0.012 / UNIT, wr[2] - 0.064 / UNIT])
    C = mat(T * L, O)  # Waffenraum (Länge 1) → Raum des Waffenkörpers
    Ci = np.linalg.inv(C)
    if 'sights' in g:
        # Klappvisier auf der Schiene (statt des Leuchtpunktvisiers der Vorlage)
        cm = L * UNIT * 100
        p, nn, uv, idx = build(g['sights'], quiet_patch(src.tex(f'{g["tex"]}_baseColor'), src.tex(f'{g["tex"]}_normal')))
        geo['sights'] = [(np.c_[p / cm, np.ones(len(p))] @ C.T)[:, :3], nn @ T.T, uv, idx, None]
    # bewegliche Teile: Lage gegenüber der Ruhe, im Raum der Waffe
    parts = {}
    for m, i in names.items():
        if m == bn:
            continue
        inv0 = np.linalg.inv(S @ W0[i])
        parts[m] = np.array([np.linalg.inv(S @ world(f)[0][base] @ C) @ S @ world(f)[0][i] @ inv0 @ B0 @ C for f, _, _ in order])
    if 'fix' in g:
        g['fix'](parts, order, clips, L, np.array([S @ world(f)[0][base] @ C for f, _, _ in order]), UNIT)
    dips = dip(g, clips)
    for i, d in dips.items():
        # Hand und neues Magazin zusammen tiefer, im Raum der Kamera
        Gw = S @ world(order[i][0])[0][base] @ C
        for m in ('clip', 'mag', 'bullet'):
            if m in parts:
                parts[m][i] = np.linalg.inv(Gw) @ d @ Gw @ parts[m][i]
    moves = {m: max(np.abs(D[:, :3, 3]).max(), np.abs(D[:, :3, :3] - np.eye(3)).max() * 0.1) > 0.0015 for m, D in parts.items()}
    rename, child = g.get('rename', {}), {c: p for c, p in g.get('child', {}).items() if moves.get(c)}
    out = Out()
    P, N, U, I, off, keys = [], [], [], {}, 0, []
    for m, (p, nn, u, idx, gl) in geo.items():
        part = rename.get(m, m) if moves.get(m) else 'body'
        key = (part, gl or 'atlas')
        if key not in I:
            I[key] = []
            keys.append(key)
        P.append((np.c_[p, np.ones(len(p))] @ Ci.T)[:, :3])
        nn = nn @ T
        N.append(nn / np.maximum(1e-9, np.linalg.norm(nn, axis=1))[:, None])
        U.append(u)
        I[key].append(idx + off)
        off += len(p)
    P, N, U = np.concatenate(P), np.concatenate(N), np.concatenate(U)
    # doppelte Punkte zusammenfassen
    key = np.c_[np.round(P * 20000), np.round(N * 200), np.round(U * 8192)].astype(np.int32)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    P, N, U = P[first], N[first], U[first]
    aP = out.acc(P.astype(np.float32), 'VEC3', minmax=True)
    aN = out.acc(np.round(N * 32767).astype(np.int16), 'VEC3', norm=True, stride=8)
    aU = out.acc(U.astype(np.float32), 'VEC2')
    m0, tex = material('atlas', [f'{wid}_{i}.jpg' for i in range(3)])
    out.j['materials'].append(m0)
    out.j.update(tex)
    mats = ['atlas']
    for _, gl in keys:
        if gl not in mats:
            mats.append(gl)
            out.j['materials'].append(dict(name=gl, **GLASS[gl]))
    keys.sort(key=lambda k: (k[0] != 'body', k[1] != 'atlas'))
    node = {}
    for part, gl in keys:
        idx = inv.reshape(-1)[np.concatenate(I[(part, gl)])]
        idx = idx.astype(np.uint16 if len(P) < 65536 else np.uint32)[:, None]
        out.j['meshes'].append({'primitives': [{'attributes': {'POSITION': aP, 'NORMAL': aN, 'TEXCOORD_0': aU}, 'indices': out.acc(idx, 'SCALAR'), 'material': mats.index(gl)}]})
        nm = part if gl == 'atlas' else f'{part}_{gl}'
        node[nm] = out.node(top=part not in child and gl == 'atlas', name=nm, mesh=len(out.j['meshes']) - 1)
        if gl != 'atlas':
            out.j['nodes'][node[part]].setdefault('children', []).append(node[nm])
    for c, p in child.items():
        out.j['nodes'][node[p]].setdefault('children', []).append(node[c])
    end = P[P[:, 2] < P[:, 2].min() + 0.012]
    out.node(name='muzzle', translation=g.get('muzzle') or [0, float((end[:, 1].min() + end[:, 1].max()) / 2), float(P[:, 2].min())])
    # Bewegungen
    tr = [m for m in parts if moves[m]]
    tn = [rename.get(m, m) for m in tr]
    inside = {m: next(x for x in parts if rename.get(x, x) == child[m]) for m in tr if m in child}
    arm = support(root, g, order, clips, world) if 'support' in g else lambda i, p: p
    data = np.array([
        frame(moved(arm(i, world(f)[1]), 'L', dips.get(i, np.eye(4))), S @ world(f)[0][base] @ C, [np.linalg.inv(parts[inside[m]][i]) @ parts[m][i] if m in inside else parts[m][i] for m in tr], A)
        for i, (f, _, _) in enumerate(order)], np.int16)
    G0 = S @ W0[base] @ C
    ev = {}
    for name, e in g.get('ev', {}).items():
        fr = [f for f, c, _ in order if c == name]
        ev[name] = {x: round(fr.index(v) / (len(fr) - 1), 4) for x, v in e.items()}
    fp = {'fps': FPS, 'frames': n, 'stride': data.shape[1], 'pos': POS, 'unit': round(UNIT, 7), 'len': round(float(L), 4), 'parts': tn, 'clips': clips, 'ev': ev,
          'grip': [round(float(v), 3) for v in G0[:3, 3]], 'view': out.view(data.tobytes())}
    os.makedirs(f'{OUT}/weapons', exist_ok=True)
    textures(src, g, wid)
    out.j['asset']['extras'] = {'textured': True, 'tone': tone(P, U, inv.reshape(-1)[np.concatenate([np.concatenate(v) for (_, gl), v in I.items() if gl == 'atlas'])], wid), 'fp': fp}
    out.save(f'{OUT}/weapons/{wid}.gltf.json')
    print(f'{wid}: {L * UNIT * 100:.1f} cm, {sum(len(np.concatenate(v)) for v in I.values()) // 3} Dreiecke, {len(P)} Punkte, {n} Bilder, Teile {tn}, Skelett {rig} x{k:.3f}')


# Linsen: `clear` = Rotpunktvisier zum Durchsehen, `lens` = Zielfernrohr
GLASS = {
    'clear': {'pbrMetallicRoughness': {'baseColorFactor': [0.35, 0.5, 0.6, 0.16], 'metallicFactor': 0, 'roughnessFactor': 0.04}, 'alphaMode': 'BLEND', 'doubleSided': True},
    'lens': {'pbrMetallicRoughness': {'baseColorFactor': [0.012, 0.03, 0.035, 1], 'metallicFactor': 0.6, 'roughnessFactor': 0.07}, 'doubleSided': True},
}


def dip(g, clips):
    """Neues Magazin taucht in der Vorlage mitten im Bild auf: Hand und Magazin kommen stattdessen von unten herein.
    `dip`: Bewegung → (Bild des Wechsels, Dauer in Bildern, cm tiefer)"""
    out = {}
    for c, (at, n, cm) in g.get('dip', {}).items():
        a, b = clips[c]
        for i in range(a + at, min(b, a + at + n)):
            k = (i - a - at) / n
            out[i] = np.eye(4)
            out[i][1, 3] = -cm / 100 / UNIT * (1 - k * k * (3 - 2 * k))
    return out


def support(root, g, order, clips, world):
    """Zweite Hand an die Pistole: Griff der linken Hand von einer anderen Pistole, nur beim Nachladen ist sie frei"""
    other = Src(f"{root}/{g['support']}")
    W = other.world(0)
    v = {x: W[other.node(x)] for x in JOINTS}
    rel = {x: np.linalg.inv(v['R_wrist']) @ v[x] for x in JOINTS if x[0] == 'L'}
    ease = lambda x: (lambda t: t * t * (3 - 2 * t))(min(1.0, max(0.0, x)))
    free = g['free']

    def arm(i, p):
        c = order[i][1]
        a, b = clips[c]
        if c in free:
            off, on = free[c]
            w = max(1 - ease((i - a - off[0]) / (off[1] - off[0])) if off else 0.0, ease((i - a - on[0]) / (on[1] - on[0])))
        else:
            w = 1.0
        q = {**p, **{x: p['R_wrist'] @ m for x, m in rel.items()}}
        return blend(p, q, w, 'L')
    return arm


# ---------------------------------------------------------------------------------------------------------------------
# Granaten: vorhandene Modelle, Haltung aus Pistolengriff und Wurfbewegung zusammengesetzt

def local(pose):
    return {j: np.linalg.inv(pose[parent(j)]) @ pose[j] if parent(j) else pose[j] for j in JOINTS}


def fk(l):
    P = {}
    for j in JOINTS:
        P[j] = P[parent(j)] @ l[j] if parent(j) else l[j]
    return P


def slerp(A, B, k):
    a, b = mat_q(rot(A)), mat_q(rot(B))
    q = a * (1 - k) + (b if a @ b > 0 else -b) * k
    return mat(quat_m(q), A[:3, 3] * (1 - k) + B[:3, 3] * k)


def blend(p, q, k, side='LR'):
    """Haltungen mischen: Hand auf geradem Weg, Gelenke dahinter gedreht"""
    a, b = local(p), local(q)
    P = fk({j: slerp(a[j], b[j], k) if j[0] in side else a[j] for j in JOINTS})
    for s in side:
        T = slerp(p[f'{s}_wrist'], q[f'{s}_wrist'], k) @ np.linalg.inv(P[f'{s}_wrist'])
        P.update({j: T @ P[j] for j in JOINTS if j[0] == s})
    return P


def moved(pose, side, T):
    return {j: T @ pose[j] if j[0] == side else pose[j] for j in JOINTS}


def with_fingers(pose, other, side, joints=('thumb', 'point', 'middle', 'ring', 'pink')):
    a, b = local(pose), local(other)
    return fk({j: mat(rot(b[j]), a[j][:3, 3]) if j[0] == side and (j[2:-1] in joints or j[2:] == 'palm') else a[j] for j in JOINTS})


def in_palm(pose, s, at, L):
    """Gegenstand aufrecht in der Faust: `at` = aus der Handfläche heraus, Richtung Finger, Richtung Zeigefinger"""
    p = lambda x: pose[f'{s}_{x}'][:3, 3]
    f = unit(p('middle1') - p('wrist'))
    n = unit(np.cross(f, p('point1') - p('pink1'))) * (-1 if s == 'R' else 1)
    t = np.cross(n, f) * (-1 if s == 'R' else 1)
    return mat(np.stack([np.cross(t, -f), t, -f], 1) * L, p('wrist') + np.stack([n, f, t], 1) @ at)


def grenade(root, wid, A):
    c = GRENADES[wid]
    path = f'{OUT}/weapons/{wid}.gltf.json'
    j = json.load(open(path))
    old = j['asset'].get('extras', {}).get('fp')
    raw = base64.b64decode(j['buffers'][0]['uri'].split(',', 1)[1])
    if old:
        raw = raw[:j['bufferViews'][old['view']]['byteOffset']]
        j['bufferViews'] = j['bufferViews'][:old['view']]
    pistol, rifle = Src(f'{root}/p9'), Src(f'{root}/mako')
    pose = lambda src, f: (lambda W: {x: W[src.node(x)] for x in JOINTS})(src.world(f))
    src = Src(f'{root}/throw')
    rm = RigMap(A, src)
    throw = {f: rm.pose(src.world(f)) for f in range(2, 21)}
    L = c['size'] / UNIT
    ax = lambda a, d: axis_rot(np.array(a, float), np.radians(d))
    about = lambda p, R: mat(R, p - R @ p)
    # Ruhe: Unterarm wie an der Pistole, etwas nach außen gerollt, Finger um den Körper gelegt
    # (Zeigefinger krümmt sich wie der Mittelfinger, alle Finger etwas geöffnet für den dicken Körper)
    fist = pose(pistol, 225)
    a, b, o = local(fist), {}, local(throw[3])
    for x in JOINTS:
        if x[0] == 'R' and x[2:-1] in FING:
            like = x.replace('point', 'middle')
            turn = rot(local(A['bind'])[like]).T @ rot(a[like])
            b[x] = slerp(mat(rot(local(A['bind'])[x]) @ turn, a[x][:3, 3]), o[x], c.get('open', 0.35 if x[2:-1] != 'thumb' else 0.6))
    hold = fk({**a, **b})
    w = hold['R_wrist'][:3, 3]
    idle = moved(hold, 'R', mat(np.eye(3), np.array(c.get('hand', [-9, 9, 6])) - w) @ about(w, ax([0, 1, 0], c.get('yaw', 12)) @ ax([0, 0, 1], c.get('roll', -20)) @ ax([1, 0, 0], c.get('pitch', -12))))
    down = {'L': mat(ax([1, 0, 0], 25), [6, -26, -8]), 'R': mat(ax([1, 0, 0], 30), [-3, -24, -10])}
    lp = pose(rifle, 60)  # linke Hand zieht (Finger gekrümmt)
    body = in_palm(idle, 'R', np.array(c.get('at', [4.2, 9.6, 2.2])), L)
    grip = np.linalg.inv(idle['R_wrist']) @ body
    top = (body @ [0, 0.36, 0, 1])[:3]
    # Fingerspitzen der linken Hand an den Stift, dann nach links unten wegziehen
    tip = (lp['L_point3'][:3, 3] + lp['L_thumb3'][:3, 3]) / 2
    R = ax([0, 1, 0], c.get('lyaw', -30)) @ ax([0, 0, 1], c.get('lroll', 20))
    at_pin = moved({**idle, **{x: v for x, v in lp.items() if x[0] == 'L'}}, 'L', mat(np.eye(3), top + np.array([2.6, 0.6, -1.0]) - tip) @ about(tip, R))
    pulled = moved(at_pin, 'L', mat(ax([0, 1, 0], 14), [9, -7, -8]))
    rest = {**idle, **{x: v for x, v in moved(at_pin, 'L', down['L']).items() if x[0] == 'L'}}
    ease = lambda x: x * x * (3 - 2 * x)
    cock = {**throw[3], **{x: v for x, v in rest.items() if x[0] == 'L'}}
    seq, clips = [], {}

    def clip(name, P):
        clips[name] = [len(seq), len(seq) + len(P) - 1]
        seq.extend(P)
    clip('idle', [rest])
    low = moved(rest, 'R', down['R'])
    clip('draw', [blend(low, rest, 1 - (1 - x) ** 2.4, 'R') for x in np.linspace(0, 1, 14)])
    line = lambda n: [ease(x) for x in np.linspace(0, 1, n)[1:]]
    clip('hold', [rest] + [blend(rest, at_pin, x, 'L') for x in line(7)] + [blend(at_pin, pulled, x, 'L') for x in line(5)]
         + [blend(blend(pulled, rest, x, 'L'), cock, x, 'R') for x in line(9)])
    clip('throw', [{**throw[f], **{x: v for x, v in rest.items() if x[0] == 'L'}} for f in range(3, 21)])
    data = np.array([frame(P, P['R_wrist'] @ grip, [], A) for P in seq], np.int16).tobytes()
    raw += bytes(-len(raw) % 4)
    j['bufferViews'].append({'buffer': 0, 'byteOffset': len(raw), 'byteLength': len(data)})
    raw += data
    j['buffers'] = [{'byteLength': len(raw), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(raw).decode()}]
    j['asset'].setdefault('extras', {})['fp'] = {
        'fps': FPS, 'frames': len(seq), 'stride': len(data) // 2 // len(seq), 'pos': POS, 'unit': round(UNIT, 7), 'len': round(L, 4), 'parts': [], 'clips': clips, 'ev': {},
        'grip': [round(float(v), 3) for v in body[:3, 3]], 'view': len(j['bufferViews']) - 1}
    json.dump(j, open(path, 'w'), separators=(',', ':'))
    print(f'{wid}: {len(seq)} Bilder, {clips}')


def tone(P, U, idx, wid):
    """Grundhelligkeit der Oberfläche (linear, nach Fläche gewichteter Median): daran richten sich die Skins aus"""
    a = np.asarray(Image.open(f'{OUT}/weapons/{wid}_0.jpg').convert('RGB')).astype(np.float32) / 255
    lum = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4) @ [0.299, 0.587, 0.114]
    t = idx.reshape(-1, 3)
    area = np.linalg.norm(np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]), axis=1)
    uv = U[t].mean(1) % 1
    v = lum[np.minimum((uv[:, 1] * a.shape[0]).astype(int), a.shape[0] - 1), np.minimum((uv[:, 0] * a.shape[1]).astype(int), a.shape[1] - 1)]
    o = np.argsort(v)
    return round(float(v[o][np.searchsorted(np.cumsum(area[o]), area.sum() / 2)]), 4)


def textures(src, g, wid):
    if '--notex' in sys.argv:
        return
    t = g['tex']
    base, nor, orm = (src.tex(f'{t}_{x}') for x in ('baseColor', 'normal', 'metallicRoughness'))
    if 'recolor' in g:
        base, orm = g['recolor'](base, orm)
    base.save(f'{OUT}/weapons/{wid}_0.jpg', quality=87, subsampling=0, optimize=True)
    nor.save(f'{OUT}/weapons/{wid}_1.jpg', quality=88, subsampling=0, optimize=True)
    orm.resize((1024, 1024), Image.LANCZOS).save(f'{OUT}/weapons/{wid}_2.jpg', quality=88, subsampling=0, optimize=True)


# ---------------------------------------------------------------------------------------------------------------------
# Arme

def tint(im, sleeve, glove, split, gain=1.0):
    """Ärmel (untere Texturhälfte) und Handschuhe einfärben, Helligkeitszeichnung bleibt"""
    a = np.asarray(im).astype(np.float32) / 255
    lum = (a @ [0.299, 0.587, 0.114])[..., None]
    out = a.copy()
    y = np.arange(a.shape[0])[:, None, None] / a.shape[0]
    m = np.clip((y - split[0]) / (split[1] - split[0]), 0, 1)
    for col, w in ((sleeve, m), (glove, 1 - m)):
        if col is None:
            continue
        sel = (w > 0.5)[..., 0].repeat(a.shape[1], 1)
        mean = lum[sel].mean()
        c = np.array([int(col[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255
        out = out * (1 - w) + np.clip(c * (lum / mean) ** gain, 0, 1) * w
    return Image.fromarray((np.clip(out, 0, 1) * 255).astype(np.uint8))


def arms(root, A):
    out = Out()
    at, idx = A['attr'], A['idx']
    used = [A['names'].index(j) for j in JOINTS]
    remap = np.full(len(A['names']), -1)
    remap[used] = np.arange(len(used))
    J, W = at['JOINTS_0'].astype(int), at['WEIGHTS_0'].astype(float)
    # Endknochen ohne eigene Bewegung: Gewicht an das letzte Glied geben
    for k, nm in enumerate(A['names']):
        if remap[k] < 0:
            w = (W * (J == k)).sum()
            if w > 0:
                print('  Gewicht an', nm, round(float(w), 2))
    bad = remap[J] < 0
    W[bad] = 0
    J = np.where(bad, 0, remap[J])
    W /= W.sum(1, keepdims=True)
    w8 = np.floor(W * 255).astype(int)
    w8[np.arange(len(w8)), W.argmax(1)] += 255 - w8.sum(1)
    prim = {'attributes': {'POSITION': out.acc(at['POSITION'].astype(np.float32), 'VEC3', minmax=True), 'NORMAL': out.acc(np.round(at['NORMAL'] * 32767).astype(np.int16), 'VEC3', norm=True, stride=8),
                           'TEXCOORD_0': out.acc(at['TEXCOORD_0'].astype(np.float32), 'VEC2'), 'JOINTS_0': out.acc(J.astype(np.uint8), 'VEC4'), 'WEIGHTS_0': out.acc(w8.astype(np.uint8), 'VEC4', norm=True)},
            'indices': out.acc(idx.astype(np.uint16)[:, None], 'SCALAR'), 'material': 0}
    out.j['materials'].append({'name': 'arms'})
    out.j['meshes'].append({'primitives': [prim]})
    node = {}
    for j in JOINTS:
        pr = parent(j)
        l = np.linalg.inv(A['bind'][pr]) @ A['bind'][j] if pr else A['bind'][j]
        node[j] = out.node(top=pr is None, name=j, translation=l[:3, 3].tolist(), rotation=mat_q(rot(l)).tolist())
        if pr:
            out.j['nodes'][node[pr]].setdefault('children', []).append(node[j])
    ib = np.stack([np.linalg.inv(mat(rot(A['bind'][j]), A['bind'][j][:3, 3])).T for j in JOINTS]).reshape(-1, 16).astype(np.float32)
    out.j['skins'] = [{'joints': [node[j] for j in JOINTS], 'inverseBindMatrices': out.acc(ib, 'MAT4')}]
    out.node(name='hands', mesh=0, skin=0)
    out.j['asset']['extras'] = {'unit': UNIT, 'joints': JOINTS}
    C = f'{OUT}/characters'
    out.save(f'{C}/fphands.gltf.json')
    print(f'Arme: {len(idx) // 3} Dreiecke, {len(at["POSITION"])} Punkte')
    if '--notex' in sys.argv:
        return
    from fp_config import ARMS
    for look, c in ARMS['looks'].items():
        im = Src(f'{root}/{c["from"]}').tex('arms_baseColor')
        tint(im, c['sleeve'], c['glove'], c['split'], c.get('gain', 1.0)).save(f'{C}/fphands_{look}.jpg', quality=88, subsampling=0, optimize=True)
    for name, d in ARMS['maps'].items():
        s = Src(f'{root}/{d}')
        s.tex('arms_normal').save(f'{C}/fphands_{name}_n.jpg', quality=88, subsampling=0, optimize=True)
        s.tex('arms_metallicRoughness').resize((1024, 1024), Image.LANCZOS).save(f'{C}/fphands_{name}_orm.jpg', quality=88, subsampling=0, optimize=True)


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    A = rig_a(args[0])
    for w in args[1:] or ['arms', *GUNS, *GRENADES]:
        arms(args[0], A) if w == 'arms' else grenade(args[0], w, A) if w in GRENADES else convert(args[0], w, A)
