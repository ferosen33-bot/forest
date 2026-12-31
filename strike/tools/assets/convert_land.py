#!/usr/bin/env python3
"""
Natur für LOWTIDE (Felsen, Bäume, Farne, Büsche, Blumen, Strandgut) aus Poly-Haven-Modellen (CC0) ins Spielformat:
Ursprung unten mittig, Meter, Dreiecke auf Spielmaß verringert, Texturen in voller Größe neben der Datei.

  python3 -I tools/assets/convert_land.py <Quellordner> [ids …]

Quellordner: je Modell ein Ordner mit <name>.gltf, .bin und textures/ (Poly Haven, „gltf“ in 4K) sowie bei Laub die
Maske als alpha.jpg. Für Felsen entstehen dazu die Kollisionskörper (packages/shared/src/maps/rocks.gen.ts).
"""
import base64, io, json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '../..')
OUT = os.path.join(ROOT, 'apps/web/public/assets/props')

# tris: Zielzahl je Material (Teil des Materialnamens → Zahl); split: jeder Knoten bleibt eine eigene Pflanze
SPEC = {
    'cliff_a': dict(src='namaqualand_cliff_02', tris=24000, rock=10),
    'cliff_b': dict(src='namaqualand_cliff_01', tris=15000, rock=5),
    'boulder_a': dict(src='namaqualand_boulder_03', tris=7000, rock=1),
    'boulder_b': dict(src='namaqualand_boulder_04', tris=6500, rock=1),
    'boulder_c': dict(src='namaqualand_boulder_02', tris=6500, rock=1),
    'boulder_d': dict(src='namaqualand_boulder_06', tris=2600, rock=1, tex=2048),
    'boulder_e': dict(src='namaqualand_boulder_05', tris=2600, rock=1, tex=2048),
    'stump': dict(src='tree_stump_01', tris=5000, tex=2048),
    'driftwood': dict(src='dry_branches_medium_01', split=1, tex=2048, tris=2600),
    'firepit': dict(src='stone_fire_pit', tex=2048),
    'uke': dict(src='Ukulele_01', tex=2048, tris=6000),
    'handlamp': dict(src='wooden_lantern_01', tex=2048, drop='glass', tris=6000),
    'seamark': dict(src='lateral_sea_marker', tex=2048, tris=9000),
    'fieldradio': dict(src='vintage_radio_transceiver', tex=2048, tris=22000),
    'fern_wild': dict(src='fern_02', split=1, leaf='.', tex=4096, tris=1100),
    'shrub_wild': dict(src='shrub_02', split=1, leaf='.', tex=4096, tris=3200),
    'gazania': dict(src='flower_gazania', split=1, leaf='.', tex=4096, tris=1500),
    'jacaranda': dict(src='jacaranda_tree', cards=dict(mat='leaves', every=2, scale=1.2, nx=3), twigs=dict(mat='branches', min=60, small=5000, tris=15000), tris=9000, bloom=0.6),
    'islandtree': dict(src='island_tree_02', cards=dict(mat='leaves', every=2, scale=1.4, nx=2), twigs=dict(mat='branches', min=1, small=0, tris=9000), tris=5000),
}
T = {5126: '<f4', 5125: '<u4', 5123: '<u2', 5121: 'u1', 5120: 'i1', 5122: '<i2'}
C = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


class Src:
    def __init__(s, d, name):
        s.d = d
        s.j = json.load(open(os.path.join(d, name + '.gltf')))
        s.b = [open(os.path.join(d, os.path.normpath(b['uri'])), 'rb').read() for b in s.j['buffers']]

    def acc(s, i):
        a = s.j['accessors'][i]
        v = s.j['bufferViews'][a['bufferView']]
        t, c = np.dtype(T[a['componentType']]), C[a['type']]
        o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        assert not v.get('byteStride') or v['byteStride'] == t.itemsize * c
        return np.frombuffer(s.b[v.get('buffer', 0)], t, a['count'] * c, o).reshape(a['count'], c)

    def image(s, mat, kind):
        m = s.j['materials'][mat]
        p = m.get('pbrMetallicRoughness', {})
        t = {'diff': p.get('baseColorTexture'), 'nor': m.get('normalTexture'), 'arm': p.get('metallicRoughnessTexture')}[kind]
        if t is None:
            return None
        return Image.open(os.path.join(s.d, os.path.normpath(s.j['images'][s.j['textures'][t['index']]['source']]['uri']))).convert('RGB')

    def parts(s):
        """(Knoten, Materialnummer, P, N, U, F) in Metern; die Sammeldateien stehen nur verschoben, nie gedreht"""
        for n in s.j['nodes']:
            if 'mesh' not in n:
                continue
            q = n.get('rotation', [0, 0, 0, 1])
            for p in s.j['meshes'][n['mesh']]['primitives']:
                a = p['attributes']
                P, N = s.acc(a['POSITION']).astype('f8'), s.acc(a['NORMAL']).astype('f8')
                if abs(q[3]) < 0.99999:
                    x, y, z, w = q
                    R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
                    P, N = P * n.get('scale', [1, 1, 1]) @ R.T, N @ R.T
                else:
                    P = P * n.get('scale', [1, 1, 1])
                yield n.get('name', ''), p['material'], P + n.get('translation', [0, 0, 0]), N, s.acc(a['TEXCOORD_0']).astype('f8'), s.acc(p['indices'])[:, 0].reshape(-1, 3).astype('i8')


def single(P, N, U, F):
    """Manche Vorlagen enthalten jede Fläche zweimal an derselben Stelle; dann lässt sich nichts verringern"""
    _, w = np.unique(P.astype('f4'), axis=0, return_inverse=True)
    _, first = np.unique(np.sort(w.ravel()[F], 1), axis=0, return_index=True)
    return (P, N, U, F) if len(first) > 0.6 * len(F) else used(P, N, U, F[np.sort(first)])


def simplify(P, N, U, F, target):
    P, N, U, F = single(P, N, U, F)
    if len(F) <= target:
        return P, N, U, F
    with tempfile.TemporaryDirectory() as d:
        P.astype('<f4').tofile(d + '/pos.bin')
        # gleiche Orte mit derselben Kante zusammenfassen: sonst reißt die Naht der Texturkarte auf
        np.hstack([N, U]).astype('<f4').tofile(d + '/attr.bin')
        F.astype('<u4').tofile(d + '/idx.bin')
        subprocess.run(['node', os.path.join(HERE, 'simplify_mesh.mjs'), d, '5', str(target)], check=True, stdout=subprocess.DEVNULL)
        F = np.fromfile(d + '/lod0.bin', '<u4').reshape(-1, 3).astype('i8')
    return used(P, N, U, F)


def used(P, N, U, F):
    k, inv = np.unique(F.ravel(), return_inverse=True)
    return P[k], N[k], U[k], inv.reshape(-1, 3)


def islands(P, F):
    """Nummer des zusammenhängenden Stücks je Dreieck"""
    _, w = np.unique(np.round(P * 2e4).astype('i8'), axis=0, return_inverse=True)
    G = w.ravel()[F]
    lab = np.arange(G.max() + 1)
    while True:
        new = lab.copy()
        np.minimum.at(new, G.ravel(), np.repeat(lab[G].min(1), 3))
        new = new[new]
        if (new == lab).all():
            return np.unique(lab[G[:, 0]], return_inverse=True)[1]
        lab = new


def cards(P, U, F, every, scale, nx):
    """Jeder n-te Wedel, dafür größer, als gebogene Karte aus nx × 2 Ecken statt rund vierzig Dreiecken"""
    lab = islands(P, F)
    order = np.argsort(lab, kind='stable')
    cut = np.flatnonzero(np.diff(lab[order])) + 1
    crown = np.array([np.median(P[:, 0]), np.percentile(P[:, 1], 25), np.median(P[:, 2])])
    oP, oN, oU, oF = [], [], [], []
    rng = np.random.default_rng(7)
    groups = np.split(order, cut)
    for g in (groups[i] for i in np.sort(rng.permutation(len(groups))[: len(groups) // every])):
        v = np.unique(F[g])
        p, u = P[v], U[v]
        c = u.mean(0)
        _, _, A = np.linalg.svd(u - c, full_matrices=False)
        st = (u - c) @ A.T
        lo, hi = st.min(0), st.max(0)
        mid, half = (lo + hi) / 2, np.maximum((hi - lo) / 2, 1e-6)
        q = (st - mid) / half
        M = np.column_stack([np.ones(len(q)), q, q[:, 0] ** 2])
        K, *_ = np.linalg.lstsq(M, p, rcond=None)
        s = np.linspace(-1, 1, nx)
        grid = np.array([[a, b] for a in s for b in (-1, 1)])
        at = np.column_stack([np.ones(len(grid)), grid, grid[:, 0] ** 2]) @ K
        # um die Stelle vergrößern, die dem Stamm am nächsten ist: dort hängt der Wedel am Zweig
        root = at[np.argmin(((at - crown) ** 2).sum(1))]
        at = root + (at - root) * scale
        n = np.cross(at[2] - at[0], at[1] - at[0])
        n /= np.linalg.norm(n) + 1e-9
        out = at - crown
        out /= np.linalg.norm(out, axis=1, keepdims=True) + 1e-9
        if n @ out.mean(0) < 0:
            n = -n
        nn = out * 0.75 + n * 0.45 + [0, 0.25, 0]
        base = sum(map(len, oP))
        oP.append(at), oU.append((grid * half + mid) @ A + c), oN.append(nn / np.linalg.norm(nn, axis=1, keepdims=True))
        for i in range(nx - 1):
            a = base + i * 2
            oF += [[a, a + 1, a + 2], [a + 2, a + 1, a + 3]]
    return np.vstack(oP), np.vstack(oN), np.vstack(oU), np.array(oF)


def twigs(P, N, U, F, small, tris, **k):
    lab = islands(P, F)
    n = np.bincount(lab)
    big = n[lab] > k['min']
    a = simplify(*used(P, N, U, F[big]), tris)
    if not small or big.all():
        return a
    ids = np.flatnonzero(n <= k['min'])
    keep = np.isin(lab, np.random.default_rng(3).permutation(ids)[: small // 8])
    b = simplify(*used(P, N, U, F[keep]), small)
    return np.vstack([a[0], b[0]]), np.vstack([a[1], b[1]]), np.vstack([a[2], b[2]]), np.vstack([a[3], b[3] + len(a[0])])


def bleed(im, mask):
    """Farbe über den Rand der Blätter hinaus ziehen, damit kleine Bildstufen keinen schwarzen Saum bekommen"""
    a = np.asarray(mask.resize(im.size), 'f4')[..., None] / 255
    c = np.asarray(im, 'f4') * a
    level = [(c, a)]
    while level[-1][0].shape[0] > 1:
        c, a = level[-1]
        level.append(tuple((x[::2, ::2] + x[1::2, ::2] + x[::2, 1::2] + x[1::2, 1::2]) / 4 for x in (c, a)))
    up = level[-1][0] / np.maximum(level[-1][1], 1e-5)
    for c, a in level[-2::-1]:
        k = np.clip(a * 1.5, 0, 1)
        up = np.repeat(np.repeat(up, 2, 0), 2, 1) * (1 - k) + c / np.maximum(a, 1e-5) * k
    return Image.fromarray(np.clip(up, 0, 255).astype('u1'))


def blossom(im):
    """Blütenfarbe eines Jacaranda aus der Helligkeit der Blätter: Zeichnung und Schatten bleiben erhalten"""
    a = np.asarray(im, 'f4') / 255
    y = (a @ [0.3, 0.6, 0.1])[..., None]
    y = np.clip(y / max(1e-3, np.percentile(y[y > 0.02], 92)), 0, 1.25)
    dark, light = np.array([0.24, 0.13, 0.42]), np.array([0.79, 0.63, 0.98])
    return Image.fromarray(np.clip((dark + (light - dark) * y) * 255 * (0.35 + 0.65 * np.minimum(1, y * 1.4)), 0, 255).astype('u1'))


class Gltf:
    def __init__(s, id):
        s.id, s.bin, s.n = id, bytearray(), 0
        s.j = dict(asset=dict(version='2.0', generator='convert_land.py'), scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], materials=[], textures=[], images=[], samplers=[dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497)], accessors=[], bufferViews=[], extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'])

    def view(s, raw, target, stride=None):
        while len(s.bin) % 4:
            s.bin.append(0)
        s.j['bufferViews'].append(dict(buffer=0, byteOffset=len(s.bin), byteLength=len(raw), target=target, **({'byteStride': stride} if stride else {})))
        s.bin += raw
        return len(s.j['bufferViews']) - 1

    def acc(s, a, ct, typ, target, **k):
        s.j['accessors'].append(dict(bufferView=s.view(a.tobytes(), target, a.strides[0] if target == 34962 else None), componentType=ct, count=len(a), type=typ, **k))
        return len(s.j['accessors']) - 1

    def tex(s, im, kind, size):
        im = im.resize((size, size), Image.LANCZOS) if im.width > size else im
        name = f'{s.id}_{s.n}.' + ('webp' if kind == 'diff' else 'jpg')
        s.n += 1
        if kind == 'diff':
            im.save(os.path.join(OUT, name), quality=86, method=6)
        else:
            im.save(os.path.join(OUT, name), quality=88 if kind == 'nor' else 82, subsampling=0 if kind == 'nor' else 2, optimize=True)
        s.j['images'].append(dict(uri=name, mimeType='image/webp' if kind == 'diff' else 'image/jpeg'))
        s.j['textures'].append(dict(sampler=0, source=len(s.j['images']) - 1))
        return dict(index=len(s.j['textures']) - 1)

    def mesh(s, name, prims):
        out = []
        for P, N, U, F, mat in prims:
            U = U - np.floor(U.min(0))
            n = np.zeros((len(N), 4), 'i1')
            n[:, :3] = np.round(N / np.maximum(1e-9, np.linalg.norm(N, axis=1, keepdims=True)) * 127)
            p = np.ascontiguousarray(P, '<f4')
            idx = F.astype('<u2' if len(P) < 65536 else '<u4').ravel()
            out.append(dict(attributes=dict(POSITION=s.acc(p, 5126, 'VEC3', 34962, min=p.min(0).tolist(), max=p.max(0).tolist()), NORMAL=s.acc(n, 5120, 'VEC3', 34962, normalized=True), TEXCOORD_0=s.acc(np.ascontiguousarray(U, '<f4'), 5126, 'VEC2', 34962)), indices=s.acc(idx, 5123 if idx.dtype == '<u2' else 5125, 'SCALAR', 34963), material=mat))
        s.j['meshes'].append(dict(primitives=out))
        s.j['nodes'].append(dict(mesh=len(s.j['meshes']) - 1, name=name))
        s.j['scenes'][0]['nodes'].append(len(s.j['nodes']) - 1)

    def save(s, size):
        s.j['asset']['extras'] = dict(size=[round(float(v), 3) for v in size])
        s.j['buffers'] = [dict(byteLength=len(s.bin), uri='data:application/octet-stream;base64,' + base64.b64encode(s.bin).decode())]
        json.dump(s.j, open(os.path.join(OUT, s.id + '.gltf.json'), 'w'), separators=(',', ':'))


def rock_boxes(P):
    """Kollision eines Felsens: drei Schichten, jede längs in zwei Kästen – etwas kleiner als der Stein"""
    h, out = P[:, 1].max(), []
    ax = 0 if np.ptp(P[:, 0]) > np.ptp(P[:, 2]) else 2
    for y0, y1 in ((0, 0.36), (0.36, 0.7), (0.7, 0.94)):
        L = P[(P[:, 1] >= h * y0 - 0.02) & (P[:, 1] <= h * y1 + 0.02)]
        m = np.median(L[:, ax])
        for S in (L[L[:, ax] <= m], L[L[:, ax] >= m]):
            lo, hi = np.percentile(S, 7, axis=0), np.percentile(S, 93, axis=0)
            out.append([round(float(v), 2) for v in (lo[0], 0 if y0 == 0 else h * y0, lo[2], hi[0], h * y1, hi[2])])
    return out


def cliff_boxes(P, n):
    """Kollision einer Felswand (Scan nur von vorn, Rückseite steckt im Hang): Säulen mit drei Schichten bis zur Vorderkante"""
    h, x0, x1, back, out = P[:, 1].max(), P[:, 0].min(), P[:, 0].max(), P[:, 2].min(), []
    for i in range(n):
        a, b = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
        C = P[(P[:, 0] >= a) & (P[:, 0] <= b)]
        top = np.percentile(C[:, 1], 96)
        for y0, y1 in ((0, 0.36), (0.36, 0.7), (0.7, 1)):
            L = C[(C[:, 1] >= top * y0) & (C[:, 1] <= top * y1)]
            if len(L) > 8 and (z := np.percentile(L[:, 2], 70)) - back > 0.4:
                out.append([round(float(v), 2) for v in (a, 0 if y0 == 0 else top * y0, back, b, top * y1, z)])
    return out


def main():
    src, only = sys.argv[1], sys.argv[2:]
    gen = os.path.join(ROOT, 'packages/shared/src/maps/rocks.gen.ts')
    rocks = json.loads(open(gen).read().split('= ', 1)[1].rsplit(' as const', 1)[0]) if os.path.exists(gen) else {}
    for id, c in SPEC.items():
        if only and id not in only:
            continue
        S = Src(os.path.join(src, c['src']), c['src'])
        for f in os.listdir(OUT):
            if f.startswith(id + '_') and f.rsplit('.', 1)[0][len(id) + 1:].isdigit():
                os.remove(os.path.join(OUT, f))
        G = Gltf(id)
        size = c.get('tex', 4096)
        mats, groups = {}, {}

        def material(m, leaf, bloom=False):
            key = (m, bloom)
            if key not in mats:
                diff = S.image(m, 'diff')
                d = dict(name=S.j['materials'][m]['name'] + ('_bloom' if bloom else ''), pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=1))
                if leaf:
                    a = Image.open(os.path.join(S.d, 'alpha.jpg')).convert('L')
                    name = f'{id}_a.jpg'
                    a.resize((2048, 2048), Image.LANCZOS).save(os.path.join(OUT, name), quality=88, optimize=True)
                    diff = bleed(diff, a)
                    if bloom:
                        diff = blossom(diff)
                    d['extras'], d['doubleSided'], d['pbrMetallicRoughness']['roughnessFactor'] = dict(alpha=name, **(dict(card=2 * c['cards']['nx']) if 'cards' in c else {})), True, 0.75
                d['pbrMetallicRoughness']['baseColorTexture'] = G.tex(diff, 'diff', size)
                if S.image(m, 'nor') and not (leaf and 'cards' in c):
                    d['normalTexture'] = G.tex(S.image(m, 'nor'), 'nor', size)
                if S.image(m, 'arm') and not leaf:
                    d['pbrMetallicRoughness']['metallicRoughnessTexture'] = t = G.tex(S.image(m, 'arm'), 'arm', min(size, 2048))
                    d['occlusionTexture'] = dict(t)
                    d['pbrMetallicRoughness']['metallicFactor'] = 1 if id in ('fieldradio', 'handlamp', 'uke') else 0
                G.j['materials'].append(d)
                mats[key] = len(G.j['materials']) - 1
            return mats[key]

        for node, m, P, N, U, F in S.parts():
            name = S.j['materials'][m]['name']
            if c.get('drop') and c['drop'] in name:
                continue
            leaf = False
            if 'cards' in c and c['cards']['mat'] in name:
                k = c['cards']
                P, N, U, F = cards(P, U, F, k['every'], k['scale'], k['nx'])
                leaf = True
                if c.get('bloom'):
                    # Blüten sitzen außen und oben, das Grün schaut von innen und unten durch
                    q = F.reshape(-1, 2 * (k['nx'] - 1) * 3)
                    mid = P[q].mean(1)
                    top = np.argsort(np.argsort((mid[:, 1] - P[:, 1].min()) / np.ptp(P[:, 1]) + np.hypot(mid[:, 0], mid[:, 2]) / 14 + np.random.default_rng(5).normal(0, 0.22, len(mid)))) > len(mid) * (1 - c['bloom'])
                    groups.setdefault(id, []).append((*used(P, N, U, q[top].reshape(-1, 3)), material(m, True, True)))
                    P, N, U, F = used(P, N, U, q[~top].reshape(-1, 3))
            elif 'twigs' in c and c['twigs']['mat'] in name:
                P, N, U, F = twigs(P, N, U, F, **{k: v for k, v in c['twigs'].items() if k != 'mat'})
            else:
                leaf = 'leaf' in c
                if c.get('tris'):
                    share = 1 if c.get('split') or 'cards' in c else len(F) / sum(len(q[5]) for q in S.parts() if not c.get('drop') or c['drop'] not in S.j['materials'][q[1]]['name'])
                    P, N, U, F = simplify(P, N, U, F, max(60, int(c['tris'] * share)))
            groups.setdefault(node.replace('_LOD0', '').rsplit('_', 1)[-1] if c.get('split') else id, []).append((P, N, U, F, material(m, leaf)))
        box = None
        for name, prims in groups.items():
            A = np.vstack([p[0] for p in prims])
            low = A[A[:, 1] < A[:, 1].min() + 0.12 * np.ptp(A[:, 1])] if 'cards' in c else A
            base = np.array([(low[:, 0].min() + low[:, 0].max()) / 2, 0 if 'cards' in c or 'leaf' in c else A[:, 1].min(), (low[:, 2].min() + low[:, 2].max()) / 2])
            prims = [(p[0] - base, *p[1:]) for p in prims]
            G.mesh(name, prims)
            A = np.vstack([p[0] for p in prims])
            box = np.ptp(A, axis=0) if box is None else np.maximum(box, np.ptp(A, axis=0))
            if c.get('rock'):
                rocks[id] = dict(size=[round(float(v), 2) for v in np.ptp(A, axis=0)], boxes=rock_boxes(A) if c['rock'] == 1 else cliff_boxes(A, c['rock']))
            print(id, name, 'Dreiecke', [len(p[3]) for p in prims], 'Maße', np.round(np.ptp(A, axis=0), 2))
        G.save(box)
    if not only or any(SPEC[i].get('rock') for i in only):
        with open(gen, 'w') as f:
            f.write('/** Kollision der Felsen (tools/assets/convert_land.py): Maße und Kästen x0, y0, z0, x1, y1, z1 in m */\nexport const ROCKS = ' + json.dumps(rocks, separators=(', ', ': ')) + ' as const;\n')


if __name__ == '__main__':
    main()
