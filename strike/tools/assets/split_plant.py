#!/usr/bin/env python3
"""Löst eine Pflanze aus props/flora.gltf.json in eine eigene kleine Datei: split_plant.py <pflanze> <ziel>

Für Karten, die nur eine einzige Sorte brauchen (Salat im Gewächshaus auf Frostline) und dafür nicht die Bilder aller
17 Pflanzen laden sollen. Netz, Bild und Laubmaske bleiben Byte für Byte gleich.
"""
import base64
import json
import pathlib
import sys

PROPS = pathlib.Path(__file__).resolve().parents[2] / 'apps/web/public/assets/props'
SIZE = {5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}


def main(plant: str, target: str) -> None:
    d = json.loads((PROPS / 'flora.gltf.json').read_text())
    raw = base64.b64decode(d['buffers'][0]['uri'].split(',', 1)[1])
    node = next(n for n in d['nodes'] if n['name'] == plant)
    mesh = d['meshes'][node['mesh']]
    out = bytearray()
    views, accessors, images, textures, materials = [], [], [], [], []
    seen: dict = {}

    def view(index: int, start: int = 0, length: int | None = None) -> int:
        key = (index, start, length)
        if key not in seen:
            v = dict(d['bufferViews'][index])
            a = v.get('byteOffset', 0) + start
            n = v['byteLength'] if length is None else length
            out.extend(b'\0' * (-len(out) % 4))
            v.update(buffer=0, byteOffset=len(out), byteLength=n)
            out.extend(raw[a:a + n])
            seen[key] = len(views)
            views.append(v)
        return seen[key]

    def accessor(index: int) -> int:
        a = dict(d['accessors'][index])
        if d['bufferViews'][a['bufferView']].get('byteStride'):
            a['bufferView'] = view(a['bufferView'])  # verschränkte Ecken: ganzer Block gehört zu dieser Pflanze
        else:
            a['bufferView'] = view(a['bufferView'], a.get('byteOffset', 0), a['count'] * SIZE[a['componentType']])
            a['byteOffset'] = 0
        accessors.append(a)
        return len(accessors) - 1

    def material(index: int) -> int:
        m = json.loads(json.dumps(d['materials'][index]))
        if 'alphaView' in m.get('extras', {}):
            m['extras']['alphaView'] = view(m['extras']['alphaView'])
        for slot in (m.get('pbrMetallicRoughness', {}).get('baseColorTexture'), m.get('normalTexture')):
            if not slot:
                continue
            t = dict(d['textures'][slot['index']])
            i = dict(d['images'][t['source']])
            i['bufferView'] = view(i['bufferView'])
            images.append(i)
            t['source'] = len(images) - 1
            textures.append(t)
            slot['index'] = len(textures) - 1
        materials.append(m)
        return len(materials) - 1

    prims = []
    for p in mesh['primitives']:
        q = dict(p, attributes={k: accessor(v) for k, v in p['attributes'].items()}, indices=accessor(p['indices']), material=material(p['material']))
        prims.append(q)
    g = {
        'asset': d['asset'],
        'extensionsUsed': d.get('extensionsUsed', []),
        'extensionsRequired': d.get('extensionsRequired', []),
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [dict(node, mesh=0)],
        'meshes': [{'name': plant, 'primitives': prims}],
        'materials': materials,
        'textures': textures,
        'samplers': d['samplers'],
        'images': images,
        'accessors': accessors,
        'bufferViews': views,
        'buffers': [{'byteLength': len(out), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(out).decode()}],
    }
    path = PROPS / f'{target}.gltf.json'
    path.write_text(json.dumps(g, separators=(',', ':')))
    print(path.name, round(path.stat().st_size / 1024), 'KB')


if __name__ == '__main__':
    main(*sys.argv[1:3])
