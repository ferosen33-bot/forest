#!/usr/bin/env python3
"""
Speichert die Farbbilder der Modelle (Waffen, Figuren, Props) als WebP statt JPEG: rund 40 % kleiner, Abweichung
unter der Sichtgrenze (die Ausgabe nennt je Ordner den schlechtesten Wert in dB). Normalen, Rauheit und Masken bleiben
JPEG, weil WebP die Farbkanäle immer halbiert. Bilder, die schon WebP sind oder kaum kleiner würden, bleiben, wie sie sind.
Nach den anderen Werkzeugen ausführen (convert_fp.py, prepare_zombie_arms.py, prepare_figures.py und convert_*.mjs schreiben JPEG).

    python3 tools/assets/webp_colors.py [Ordner …]      (Standard: characters weapons props)
"""
import base64, glob, io, json, os, sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../apps/web/public/assets')
QUALITY = {'weapons': 90, 'characters': 87, 'props': 84}
# lose Farbbilder ohne Modelldatei: Ich-Ansicht (fphands.ts, zombieArms.ts) und Figuren (rig.ts)
LOOSE = ['fphands_*.jpg', 'zombiearms_col.jpg', 'fig_*_col.jpg']


def webp(data: bytes, q: int):
    img = Image.open(io.BytesIO(data)).convert('RGB')
    out = io.BytesIO()
    img.save(out, 'WEBP', quality=q, method=6)
    a, b = np.asarray(img, np.float32), np.asarray(Image.open(out).convert('RGB'), np.float32)
    return out.getvalue(), float(10 * np.log10(255**2 / max(1e-9, ((a - b) ** 2).mean())))


def model(args):
    folder, path = args
    j = json.load(open(path))
    base = {j['textures'][t['index']]['source'] for m in j.get('materials', []) if (t := m.get('pbrMetallicRoughness', {}).get('baseColorTexture'))}
    # Dasselbe Bild darf nicht zugleich Normalen oder Rauheit liefern
    for m in j.get('materials', []):
        for t in (m.get('normalTexture'), m.get('occlusionTexture'), m.get('pbrMetallicRoughness', {}).get('metallicRoughnessTexture')):
            if t:
                base.discard(j['textures'][t['index']]['source'])
    views, bin_ = j.get('bufferViews', []), None
    new, saved, worst, shared = {}, 0, 99.0, set()
    for i in sorted(base):
        im = j['images'][i]
        if 'uri' in im:
            if not im['uri'].endswith('.jpg'):
                continue
            # eigene Datei, manchmal von mehreren Modellen benutzt: erst nach dem Durchlauf umwandeln (siehe files())
            shared.add(im['uri'])
            continue
        else:
            bin_ = bin_ or base64.b64decode(j['buffers'][0]['uri'].split(',', 1)[1])
            v = views[im['bufferView']]
            data = bin_[v.get('byteOffset', 0) : v.get('byteOffset', 0) + v['byteLength']]
        if data[:2] != b'\xff\xd8':
            continue
        out, db = webp(data, QUALITY[folder])
        if len(out) > len(data) * 0.85:
            continue
        saved, worst = saved + len(data) - len(out), min(worst, db)
        im['mimeType'] = 'image/webp'
        new[im['bufferView']] = out
    if new:
        buf = bytearray()
        for k, v in enumerate(views):
            o = v.get('byteOffset', 0)
            d = new.get(k, bin_[o : o + v['byteLength']])
            v['byteOffset'], v['byteLength'] = len(buf), len(d)
            buf += d + b'\0' * (-len(d) % 4)
        j['buffers'][0]['byteLength'] = len(buf)
        j['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(bytes(buf)).decode()
        json.dump(j, open(path, 'w'), separators=(',', ':'), ensure_ascii=False)
    return saved, worst, 1 if new else 0, shared


def loose(args):
    folder, path = args
    data = open(path, 'rb').read()
    out, db = webp(data, QUALITY[folder])
    # Waffenbilder nennt weaponModels.ts beim Namen: dort immer WebP
    if folder != 'weapons' and len(out) > len(data) * 0.85:
        return 0, 99.0, 0
    os.remove(path)
    open(path[:-3] + 'webp', 'wb').write(out)
    return len(data) - len(out), db, 1


if __name__ == '__main__':
    for folder in sys.argv[1:] or list(QUALITY):
        here = os.path.join(ROOT, folder)
        paths = sorted(glob.glob(here + '/*.gltf.json'))
        with ProcessPoolExecutor(3) as pool:
            res = list(pool.map(model, [(folder, p) for p in paths]))
            files = {os.path.join(here, u) for r in res for u in r[3]}
            if folder == 'characters':
                files |= {p for g in LOOSE for p in glob.glob(os.path.join(here, g)) if not p.endswith(('_n.jpg', '_orm.jpg'))}
            res += list(pool.map(loose, [(folder, p) for p in sorted(files)]))
        # Verweise auf umgewandelte Dateien nachziehen
        for p in paths:
            j, hit = json.load(open(p)), False
            for im in j.get('images', []):
                u = im.get('uri', '')
                if u.endswith('.jpg') and not os.path.exists(os.path.join(here, u)):
                    im['uri'], im['mimeType'], hit = u[:-3] + 'webp', 'image/webp', True
            if hit:
                json.dump(j, open(p, 'w'), separators=(',', ':'), ensure_ascii=False)
        print(f'{folder}: {sum(r[2] for r in res)} Dateien, {sum(r[0] for r in res) / 1e6:.1f} MB kleiner, schlechtestes Bild {min(r[1] for r in res):.1f} dB')
