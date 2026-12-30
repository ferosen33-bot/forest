#!/usr/bin/env python3
"""
Verlustfrei kleinere JPEGs: schreibt die Bilder unter apps/web/public/assets mit `jpegtran` neu (bessere Huffman-Tabellen,
progressiv). Kein Bildpunkt ändert sich; das prüft das Skript nach jedem Bild. Erfasst einzelne Dateien und Bilder, die in
`.gltf.json` stecken. Braucht jpegtran (libjpeg-turbo) und Pillow.

    python3 -I tools/assets/optimize_jpegs.py [--ab KB]     Vorgabe: nur, was mindestens 8 KB spart
"""
import base64, io, json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

PUB = Path(__file__).resolve().parents[2] / "apps/web/public/assets"
MIN = (int(sys.argv[sys.argv.index("--ab") + 1]) if "--ab" in sys.argv else 8) * 1024


def small(d: bytes):
    """Kleinere Fassung oder None"""
    z = subprocess.run(["jpegtran", "-copy", "icc", "-optimize", "-progressive"], input=d, capture_output=True, check=True).stdout
    if len(d) - len(z) < MIN:
        return None
    a, b = Image.open(io.BytesIO(d)), Image.open(io.BytesIO(z))
    if a.size != b.size or a.mode != b.mode or a.tobytes() != b.tobytes():
        raise SystemExit("jpegtran hat Bildpunkte verändert")
    return z


def one(p: Path):
    if p.suffix == ".jpg":
        d = p.read_bytes()
        z = small(d)
        if z:
            p.write_bytes(z)
            return p.name, len(d) - len(z)
        return None
    j = json.loads(p.read_text())
    uri = j["buffers"][0].get("uri", "")
    if not uri.startswith("data:"):
        return None
    head, body = uri.split(",", 1)
    buf, views = base64.b64decode(body), j.get("bufferViews", [])
    pics = {im["bufferView"] for im in j.get("images", []) if "bufferView" in im}
    data, gain = [], 0
    for i, v in enumerate(views):
        d = buf[v.get("byteOffset", 0) : v.get("byteOffset", 0) + v["byteLength"]]
        z = small(d) if i in pics and d[:2] == b"\xff\xd8" else None
        gain += len(d) - len(z) if z else 0
        data.append(z or d)
    if not gain:
        return None
    out = bytearray()
    for v, d in zip(views, data):
        out += b"\0" * (-len(out) % 4)
        v["byteOffset"], v["byteLength"] = len(out), len(d)
        out += d
    out += b"\0" * (-len(out) % 4)
    j["buffers"][0] = {**j["buffers"][0], "byteLength": len(out), "uri": head + "," + base64.b64encode(out).decode()}
    p.write_text(json.dumps(j, separators=(",", ":"), ensure_ascii=False))
    return p.name, gain


files = [*PUB.rglob("*.jpg"), *PUB.rglob("*.gltf.json")]
with ThreadPoolExecutor(3) as ex:
    done = [r for r in ex.map(one, files) if r]
for name, n in sorted(done, key=lambda r: -r[1]):
    print(f"{n / 1024:7.0f} KB  {name}")
print(f"{len(done)} Dateien, {sum(n for _, n in done) / 1e6:.2f} MB gespart")
