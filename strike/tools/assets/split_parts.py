#!/usr/bin/env python3
"""
Trennt bewegliche Teile (Magazin, Schlitten, Verschluss, Pumpgriff) der konvertierten Waffenmodelle in eigene Knoten.

Die Modelle bestehen aus losen Einzelteilen (zusammenhängende Dreiecke). Jedes gesuchte Teil steht hier mit Dreieckszahl
und Mittelpunkt (Waffenraum, Länge 1). Es werden nur die Indizes umsortiert: Punkte, Normalen, UVs und Texturen bleiben
gemeinsam, die Datei wächst nicht. Nach convert_guns_textured.mjs ausführen (Revolver: dort über `parts` gelöst).

  python3 tools/assets/split_parts.py [id …]
"""
import base64, json, pathlib, sys
import numpy as np

DIR = pathlib.Path(__file__).resolve().parents[2] / 'apps/web/public/assets/weapons'
TYPES = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4', 5122: '<i2', 5120: 'i1'}
NORM = {5121: 255, 5123: 65535, 5122: 32767, 5120: 127, 5126: 1}

PARTS = {
    'p9': {
        'mag': [(644, 0.009, -0.068, -0.041)],
        'slide': [(1234, 0.008, 0.269, -0.293), (126, 0.053, 0.3, -0.167), (112, 0.008, 0.365, 0.074), (64, 0.008, 0.372, -0.72)],
    },
    'vector45': {
        'slide': [(863, 0.005, 0.263, -0.358), (96, 0.007, 0.299, -0.794), (76, 0.003, 0.354, -0.045), (52, 0.005, 0.214, -0.792), (18, 0.006, 0.35, -0.749)],
    },
    'wasp': {
        'mag': [(1660, -0.005, -0.277, -0.006)],
        'bolt': [(1252, -0.003, 0.4, -0.348)],
    },
    'mako': {
        'mag': [(532, 0.0, -0.061, -0.281)],
    },
    'ak': {
        'mag': [(2046, -0.01, -0.015, -0.205)],
        'bolt': [(208, 0.011, 0.141, -0.17)],
    },
    'm4': {
        'mag': [(621, -0.001, -0.036, -0.159)],
        'bolt': [(188, 0.0, 0.122, 0.014), (44, -0.018, 0.12, 0.003)],
    },
    'falcon': {
        'mag': [(1860, 0.0, -0.044, 0.186)],
        'bolt': [(724, 0.0, 0.153, -0.177)],
    },
    'marksman': {
        'mag': [(530, 0.001, -0.07, -0.126), (390, 0.001, -0.022, -0.123), (118, -0.003, 0.022, -0.126), (118, 0.006, 0.011, -0.126), (20, 0.002, -0.074, -0.12), (20, 0.002, -0.071, -0.148)],
        'bolt': [(356, -0.029, 0.09, -0.073)],
    },
    'awm': {
        'mag': [(972, -0.002, -0.032, -0.105)],
        'bolt': [(720, 0.017, 0.03, -0.048)],
    },
    'scout': {
        'bolt': [(1540, 0.009, 0.074, -0.014), (732, -0.007, 0.08, -0.012), (432, 0.013, 0.068, -0.014), (124, -0.001, 0.072, -0.043)],
    },
    'breacher': {
        'pump': [(3178, -0.007, 0.002, -0.453)],
    },
    'tempest': {
        'bolt': [(744, 0.001, 0.079, -0.198), (406, 0.015, 0.072, -0.214)],
    },
}


def read_positions(j, buf, prim):
    a = j['accessors'][prim['attributes']['POSITION']]
    v = j['bufferViews'][a['bufferView']]
    ty = TYPES[a['componentType']]
    st = v.get('byteStride') or 3 * np.dtype(ty).itemsize
    o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    p = np.stack([np.frombuffer(buf, ty, 3, o + i * st) for i in range(a['count'])]).astype(float)
    return p / (NORM[a['componentType']] if a.get('normalized') else 1)


def components(pos, tri):
    """Zusammenhängende Teile (Punkte gleicher Lage gelten als verbunden)"""
    _, w = np.unique(pos.round(5), axis=0, return_inverse=True)
    w = w.ravel()
    parent = list(range(w.max() + 1))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for a, b, c in w[tri]:
        parent[find(b)] = find(a)
        parent[find(c)] = find(a)
    root = np.array([find(x) for x in w[tri[:, 0]]])
    return np.unique(root, return_inverse=True)[1]


def split(gun):
    file = DIR / f'{gun}.gltf.json'
    j = json.loads(file.read_text())
    if any(n.get('name') in PARTS[gun] for n in j['nodes']):
        sys.exit(f'{gun}: schon getrennt – zuerst neu konvertieren')
    head, data = j['buffers'][0]['uri'].split(',', 1)
    buf = bytearray(base64.b64decode(data))
    # größtes Mesh = Waffenkörper
    ni = max((i for i, n in enumerate(j['nodes']) if 'mesh' in n), key=lambda i: j['accessors'][j['meshes'][j['nodes'][i]['mesh']]['primitives'][0]['indices']]['count'])
    node = j['nodes'][ni]
    prim = j['meshes'][node['mesh']]['primitives'][0]
    pos = read_positions(j, buf, prim) * np.array(node.get('scale', [1, 1, 1])) + np.array(node.get('translation', [0, 0, 0]))
    ia = j['accessors'][prim['indices']]
    iv = j['bufferViews'][ia['bufferView']]
    dt = np.dtype(TYPES[ia['componentType']])
    off = iv.get('byteOffset', 0) + ia.get('byteOffset', 0)
    tri = np.frombuffer(bytes(buf), dt, ia['count'], off).reshape(-1, 3)
    comp = components(pos, tri)
    label = np.zeros(len(tri), int)
    names = list(PARTS[gun])
    for k, name in enumerate(names, 1):
        for count, *center in PARTS[gun][name]:
            hits = []
            for c in range(comp.max() + 1):
                sel = comp == c
                if sel.sum() != count:
                    continue
                q = pos[np.unique(tri[sel])]
                if np.linalg.norm((q.min(0) + q.max(0)) / 2 - center) < 0.004:
                    hits.append(sel)
            if len(hits) != 1:
                sys.exit(f'{gun}/{name}: Teil mit {count} Dreiecken bei {center} {len(hits)}× gefunden')
            label[hits[0]] = k
    order = np.argsort(label, kind='stable')
    buf[off : off + ia['count'] * dt.itemsize] = tri[order].tobytes()
    ia.pop('min', None), ia.pop('max', None)
    start = int((label == 0).sum())
    total = ia['count']
    ia['count'] = start * 3
    parents = [n for n in j['nodes'] if ni in n.get('children', [])]
    for k, name in enumerate(names, 1):
        n = int((label == k).sum())
        j['accessors'].append({**ia, 'byteOffset': ia.get('byteOffset', 0) + start * 3 * dt.itemsize, 'count': n * 3})
        j['meshes'].append({'primitives': [{**prim, 'indices': len(j['accessors']) - 1}]})
        j['nodes'].append({**{a: node[a] for a in ('translation', 'rotation', 'scale') if a in node}, 'name': name, 'mesh': len(j['meshes']) - 1})
        (parents[0]['children'] if parents else j['scenes'][j.get('scene', 0)]['nodes']).append(len(j['nodes']) - 1)
        start += n
        print(gun, name, n, 'Dreiecke')
    assert start * 3 == total
    j['buffers'][0]['uri'] = head + ',' + base64.b64encode(bytes(buf)).decode()
    file.write_text(json.dumps(j, separators=(',', ':'), ensure_ascii=False))


for gun in sys.argv[1:] or PARTS:
    split(gun)
