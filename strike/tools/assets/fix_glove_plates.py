"""
Knöchelplatten der Handschuhe (fig_raven3): Die Platte hing nur an den Fingern und schwebte bei geschlossener Faust
neben der Hand. Sie dreht sich jetzt nur halb mit den Fingern, die andere Hälfte trägt der Handrücken.

  python3 -I tools/assets/fix_glove_plates.py apps/web/public/assets/characters/fig_raven3.gltf.json

Nur einmal nötig (ändert die Hautgewichte in der Datei); mehrfaches Ausführen ändert nichts mehr.
"""
import base64, json, sys
import numpy as np

path = sys.argv[1]
g = json.load(open(path))
buf = bytearray(base64.b64decode(g['buffers'][0]['uri'].split(',')[1]))
at = g['meshes'][0]['primitives'][0]['attributes']


def view(name, dtype, n):
    a = g['accessors'][at[name]]
    v = g['bufferViews'][a['bufferView']]
    return np.frombuffer(buf, dtype, a['count'] * n, v['byteOffset']).reshape(-1, n)


P, J, W = view('POSITION', 'f4', 3), view('JOINTS_0', 'u1', 4), view('WEIGHTS_0', 'u1', 4)
# Hand, Grundgelenke Zeige-, Mittel-, Ring- und kleiner Finger je Seite (Reihenfolge der Knochen im Skelett)
SIDES = {1: (10, (11, 15, 19, 23)), -1: (34, (35, 39, 43, 47))}
total = 0
for sign, (hand, fingers) in SIDES.items():
    on = (np.isin(J, fingers) * W).sum(1)
    # Platte: hängt vollständig an den Grundgelenken und liegt auf dem Handrücken
    hit = (on >= 253) & (P[:, 1] > 1.452) & (np.abs(P[:, 0] * sign - 0.7915) < 0.021)
    J[hit] = (hand, fingers[1], fingers[2], fingers[0])
    W[hit] = (140, 45, 40, 30)
    total += int(hit.sum())
print('Ecken geändert:', total)
g['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(bytes(buf)).decode()
json.dump(g, open(path, 'w'), separators=(',', ':'), ensure_ascii=False)
