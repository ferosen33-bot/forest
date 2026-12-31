#!/usr/bin/env python3
"""
Nachthimmel der Insel (apps/web/public/assets/sky/):
  stars.json       9.000 Sterne aus dem Yale Bright Star Catalog: Ort, Helligkeit, Farbe (6 Bytes je Stern)
  milkyway.jpg     Milchstraße (NASA/Goddard SVS, Deep Star Maps 2020)
  moon.jpg         Vorderseite des Mondes (NASA/Goddard SVS, CGI Moon Kit)
Aufruf: python3 -I tools/assets/prepare_island_sky.py <Ordner mit den Originalen>
Erwartet dort: bsc5.dat.gz, milkyway.exr, moon.tif
"""
import base64, gzip, json, math, os, subprocess, sys
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../apps/web/public/assets/sky')
SRC = sys.argv[1]
LUM = np.array([0.2126, 0.7152, 0.0722], np.float32)


def stars():
    out = bytearray()
    n = 0
    for line in gzip.open(os.path.join(SRC, 'bsc5.dat.gz'), 'rt', encoding='latin-1'):
        try:
            ra = (int(line[75:77]) + int(line[77:79]) / 60 + float(line[79:83]) / 3600) / 24
            de = (int(line[84:86]) + int(line[86:88]) / 60 + int(line[88:90]) / 3600) * (-1 if line[83] == '-' else 1)
            mag = float(line[102:107])
        except ValueError:
            continue  # Novae und Haufen ohne Ort
        bv = float(line[109:114]) if line[109:114].strip() else 0.6
        a, d = round(ra * 65535), round((de + 90) / 180 * 65535)
        out += bytes([a & 255, a >> 8, d & 255, d >> 8, max(0, min(255, round((mag + 2) * 25))), max(0, min(255, round((bv + 0.5) * 100)))])
        n += 1
    return n, bytes(out)


def pictures():
    mw = os.path.join(SRC, 'mw.raw')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', os.path.join(SRC, 'milkyway.exr'), '-vf', 'scale=2048:1024:flags=area', '-pix_fmt', 'gbrpf32le', '-f', 'rawvideo', mw], check=True)
    a = np.fromfile(mw, np.float32).reshape(3, 1024, 2048)[[2, 0, 1]].transpose(1, 2, 0)
    os.remove(mw)
    a = np.clip(a / np.percentile(a @ LUM, 99.7), 0, 1) ** (1 / 2.2)
    Image.fromarray((a * 255).astype(np.uint8)).save(os.path.join(OUT, 'milkyway.jpg'), quality=82, optimize=True, progressive=True)
    m = np.asarray(Image.open(os.path.join(SRC, 'moon.tif')).convert('RGB')).astype(np.float32) / 255
    N = 512
    y, x = np.mgrid[0:N, 0:N]
    u, v = (x + 0.5) / N * 2 - 1, 1 - (y + 0.5) / N * 2
    z = np.sqrt(np.clip(1 - u * u - v * v, 0, 1))
    lon, lat = np.arctan2(u, np.maximum(z, 1e-4)), np.arcsin(np.clip(v, -1, 1))
    mh, mw_ = m.shape[:2]
    px, py = (lon / (2 * math.pi) + 0.5) * mw_ - 0.5, (0.5 - lat / math.pi) * mh - 0.5
    x0, y0 = np.floor(px).astype(int), np.clip(np.floor(py).astype(int), 0, mh - 2)
    fx, fy = (px - x0)[..., None], np.clip(py - y0, 0, 1)[..., None]
    g = lambda i, j: m[y0 + j, (x0 + i) % mw_]
    d = (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy
    Image.fromarray((np.clip(d, 0, 1) * 255).astype(np.uint8)).save(os.path.join(OUT, 'moon.jpg'), quality=88, optimize=True)
    print('Mond', m.shape, os.path.getsize(os.path.join(OUT, 'moon.jpg')), 'Milchstraße', os.path.getsize(os.path.join(OUT, 'milkyway.jpg')))


if __name__ == '__main__':
    n, st = stars()
    json.dump({'stars': base64.b64encode(st).decode()}, open(os.path.join(OUT, 'stars.json'), 'w'))
    print('Sterne', n, 'stars.json', os.path.getsize(os.path.join(OUT, 'stars.json')))
    pictures()
