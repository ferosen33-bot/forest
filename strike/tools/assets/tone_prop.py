#!/usr/bin/env python3
"""
Nimmt eingebranntes Licht aus dem Farbbild eines gescannten Modells: Alles, was heller als `knee` ist, wird auf den Ton
des Steins zurückgestaucht und bekommt eine feine Körnung (die Pharaonenstatue wurde im Museum unter Strahlern
aufgenommen und wirkte draußen wie verschneit). Nach convert_props.mjs und webp_colors.py einmal ausführen.

    python3 -I tools/assets/tone_prop.py pharaoh
"""
import base64, io, json, os, sys

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../apps/web/public/assets/props')
# Modell: (Knick, Rest darüber, Sättigung, Farbstich, Körnung)
TONE = {'pharaoh': (46, 0.2, 0.45, (1.04, 1.0, 0.95), 0.13)}

for name in sys.argv[1:]:
    knee, rest, sat, tint, grain = TONE[name]
    path = os.path.join(ROOT, name + '.gltf.json')
    j = json.load(open(path))
    if j['asset'].get('extras', {}).get('toned'):
        raise SystemExit(f'{name}: schon bearbeitet')
    raw = base64.b64decode(j['buffers'][0]['uri'].split(',', 1)[1])
    base = j['images'][j['textures'][j['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']]['bufferView']
    part = lambda v: raw[v.get('byteOffset', 0) : v.get('byteOffset', 0) + v['byteLength']]
    a = np.asarray(Image.open(io.BytesIO(part(j['bufferViews'][base]))).convert('RGB'), np.float32)
    lum = a @ np.array([0.3, 0.59, 0.11], np.float32)
    want = np.where(lum > knee, knee + (lum - knee) * rest, lum)
    rng = np.random.default_rng(7)
    # einfarbige Felder (ungenutzt) bleiben glatt, sonst kostet die Körnung dort nur Platz
    flat = np.asarray(Image.fromarray(lum.astype(np.uint8)).filter(ImageFilter.MaxFilter(5)), np.float32) - np.asarray(Image.fromarray(lum.astype(np.uint8)).filter(ImageFilter.MinFilter(5)), np.float32) < 4
    want *= 1 + np.where(flat, 0, grain) * (rng.standard_normal(lum.shape) * 0.6 + np.kron(rng.standard_normal((lum.shape[0] // 4, lum.shape[1] // 4)), np.ones((4, 4))) * 0.5)
    c = lum[..., None] + (a - lum[..., None]) * sat
    out = np.clip(c * (want / np.maximum(lum, 1))[..., None] * np.array(tint), 0, 255).astype(np.uint8)
    f = io.BytesIO()
    Image.fromarray(out).save(f, 'WEBP', quality=84, method=6)
    buf = bytearray()
    for i, v in enumerate(j['bufferViews']):
        buf += b'\0' * (-len(buf) % 4)
        d = f.getvalue() if i == base else part(v)
        v['byteOffset'], v['byteLength'] = len(buf), len(d)
        buf += d
    j['buffers'][0] = {'byteLength': len(buf), 'uri': 'data:application/octet-stream;base64,' + base64.b64encode(buf).decode()}
    j['asset'].setdefault('extras', {})['toned'] = True
    json.dump(j, open(path, 'w'), separators=(',', ':'))
    print(name, os.path.getsize(path) // 1024, 'KB')
