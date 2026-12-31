"""Programmsymbol aus dem Markenzeichen (gleiche Punkte wie BrandMark in apps/web/src/ui/brand.tsx).
python3 -I tools/store/icon.py  → desktop/app/icon.{ico,png}, apps/web/public/favicon.svg, desktop/steam/bilder/symbol-*"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
FRAME = [(14, 4), (50, 4), (60, 14), (60, 50), (50, 60), (14, 60), (4, 50), (4, 14)]
ORANGE = [(18, 46), (32, 16), (41, 16), (27, 46)]
CYAN = [(30, 50), (44, 20), (52, 20), (38, 50)]


def mark(px, solid=False):
    """solid: ohne durchsichtige Ecken (das kleine Symbol von Steam ist ein JPG)"""
    k = 8
    s = px * k / 64
    im = Image.new('RGBA', (px * k, px * k), (10, 14, 20, 255) if solid else (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    p = lambda pts: [(x * s, y * s) for x, y in pts]
    grow = lambda pts, f: [(32 + (x - 32) * f, 32 + (y - 32) * f) for x, y in pts]
    # Bei kleinen Größen braucht der Rahmen mehr Strichstärke, sonst verschwindet er
    w = 2.5 if px >= 48 else 4
    if not solid:
        d.polygon(p(grow(FRAME, 1.05)), fill=(238, 243, 248, 255))
        d.polygon(p(grow(FRAME, 1.05 - w / 28)), fill=(10, 14, 20, 255))
    f = 1.18 if px >= 48 else 1.3
    d.polygon(p(grow(ORANGE, f)), fill=(255, 106, 26, 255))
    d.polygon(p(grow(CYAN, f)), fill=(25, 211, 255, 255))
    return im.resize((px, px), Image.LANCZOS)


if __name__ == '__main__':
    app = os.path.join(ROOT, 'desktop', 'app')
    pics = os.path.join(ROOT, 'desktop', 'steam', 'bilder')
    os.makedirs(pics, exist_ok=True)
    sizes = [16, 24, 32, 48, 64, 128, 256]
    ims = [mark(s) for s in sizes]
    ims[-1].save(os.path.join(app, 'icon.ico'), sizes=[(s, s) for s in sizes], append_images=ims[:-1])
    ims[-1].save(os.path.join(app, 'icon.png'))
    mark(512).save(os.path.join(pics, 'symbol-512.png'))
    mark(184, True).convert('RGB').save(os.path.join(pics, 'symbol-184.jpg'), quality=95)
    pt = lambda pts: 'M' + ' L'.join(f'{x} {y}' for x, y in pts) + ' Z'
    with open(os.path.join(ROOT, 'apps/web/public/favicon.svg'), 'w') as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="{pt(FRAME)}" fill="#0a0e14" stroke="#eef3f8" stroke-width="3.5"/><path d="{pt(ORANGE)}" fill="#ff6a1a"/><path d="{pt(CYAN)}" fill="#19d3ff"/></svg>\n')
