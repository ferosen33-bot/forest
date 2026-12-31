#!/usr/bin/env python3
"""
Lädt die CC0-Assets für PROJECT STRIKE herunter und bereitet sie für den Browser auf.

Quellen (alle CC0 / Public Domain):
  - Texturen + HDRI-Himmel: Poly Haven (https://polyhaven.com), API api.polyhaven.com
  - Schusssounds: „The Free Firearm Sound Library“ (via OpenGameArt) – Aufbereitung: prepare_sounds.py

Ergebnis landet in apps/web/public/assets/. Die fertigen Dateien sind eingecheckt; das Skript dient der
Nachvollziehbarkeit (und zum erneuten Erzeugen in anderer Auflösung).

Aufruf:  python3 tools/assets/fetch_assets.py [textures] [hdri]
Benötigt: Python 3.10+, numpy, Pillow, Internetzugang.
"""
import io
import base64
import json
import os
import struct
import sys
import urllib.request
import zipfile

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'apps', 'web', 'public', 'assets')
CACHE = os.environ.get('STRIKE_ASSET_CACHE', os.path.join(ROOT, '.asset-cache'))
UA = {'User-Agent': 'project-strike-asset-fetch/1.0'}

# MaterialId -> Poly-Haven-Textur. Kachelgröße in Metern kommt aus den Metadaten (dimensions, mm).
TEXTURES = {
    'sandstone': 'seaworn_sandstone_brick',
    'sandstone_dark': 'old_sandstone_02',
    'plaster': 'plastered_wall_03',
    'plaster_white': 'white_stucco_02',
    'concrete': 'ambientcg:Concrete044D',
    'concrete_dark': 'concrete_floor_worn_02',
    'asphalt': 'asphalt_02',
    'tile': 'large_floor_tiles_02',
    'brick': 'red_brick',
    'wood': 'weathered_brown_planks',
    'crate': 'brown_planks_03',
    # Trittbleche: Rahmen, Rohre und Träger aus Stahl zeichnet der Shader selbst (textures.ts, W_STEEL)
    'metal': 'ambientcg:DiamondPlate002',
    'metal_dark': 'ambientcg:DiamondPlate008C',
    'container': 'corrugated_iron_02',
    'snow': 'snow_01',
    'dirt': 'brown_mud_dry',
    'sand': 'sand_01',
    'rubber': 'rubber_tiles',
    'pavement': 'concrete_pavement',
    # Terrarium: bemooster Fels und Waldboden unter der Glaskuppel, Lärchenschalung der Häuser
    'basalt': 'mossy_rock',
    'forest': 'forrest_ground_01',
    'larch': 'wooden_planks',
    # Innenräume im Terrarium: heller Terrazzo, Eichenfurnier für Lamellen, Decken und Möbel
    'terrazzo': 'terrazzo_tiles',
    'oak': 'oak_veneer_01',
    # Wandverkleidungen (themes/walls.ts): Putz, Trapezblech, Fabrikziegel, Schalbeton
    'wall_plaster': 'painted_plaster_wall',
    'wall_sheet': 'box_profile_metal_sheet',
    'wall_brick': 'factory_brick',
    'wall_board': 'concrete_layers_02',
    # Schotter im Gleisbett (zoneDecor.ts)
    'ballast': 'ambientcg:Gravel022',
}

# Lackierte Vorlagen, die je Gebäude eingefärbt werden: Farbe herausrechnen, nur die Helligkeit bleibt
NEUTRAL = {'wall_sheet'}

# Dunkle Vorlagen, die hell werden: Farbe herausrechnen, Streuung der Helligkeit (Körnung) um den Zielwert behalten
BRIGHT = {'terrazzo': (168, 0.95, (1.0, 0.99, 0.95))}
# Größer verlegt als fotografiert: Platten 50 statt 25 cm, Körner entsprechend gröber
STRETCH = {'terrazzo': 2}

# Vorlagen mit deutlicher Zeichnung statt fast einfarbiger Flächen. Die mittlere Farbe ist fest vorgegeben: Darauf sind Anstriche,
# Farbstimmung und gebackenes Licht der Maps abgestimmt. (Mittelwert, Kontrast, Anteil der großen Flecken – die fallen beim Kacheln auf)
RICH = {
    'plaster': ((157, 140, 120), 1.25, 0.55),
    'plaster_white': ((141, 135, 122), 1.7, 0.5),
    'concrete': ((140, 133, 111), 0.95, 0.28),
    'concrete_dark': ((85, 86, 84), 1.8, 0.5),
    'ballast': ((124, 117, 108), 0.95, 0.4),
    'wall_plaster': ((170, 162, 159), 2.6, 0.6),
}
# ambientCG nennt nicht bei jeder Vorlage ein Maß: Kachelgröße in Metern
ACG_TILE = {'Concrete044D': 2.6, 'DiamondPlate002': 1.2, 'DiamondPlate008C': 1.2, 'Gravel022': 2.0}

# Untergrund unter Schadstellen (zweite Schicht im Wand-Shader): Farbe + ein gepacktes Bild (Normale x/y, Rauheit)
LAYERS = {
    'under_brick_tan': 'brick_wall_02',
    'under_brick_old': 'red_brick_plaster_patch_02',
    'under_rust': 'rust_coarse_01',
    'under_crack': 'cracked_concrete_wall',
}

# Thema -> Poly-Haven-HDRI (Himmel)
HDRIS = {
    'desert': 'kloofendal_48d_partly_cloudy_puresky',
    'industrial': 'kloofendal_38d_partly_cloudy_puresky',
    'neon': 'rogland_clear_night',
    'arctic': 'rustig_koppie_puresky',
    'storm': 'kloofendal_overcast_puresky',
    'training': 'autumn_field_puresky',
    'outbreak': 'belfast_sunset_puresky',
    'ruins': 'overcast_soil_puresky',
    'garden': 'sunflowers_puresky',
    # Insel: nur der Sonnenstand zählt noch (themes.ts), ihr Himmel ist gerechnet (render/island/); die Bilder nicht mit einchecken
    'harbor': 'kloppenheim_06_puresky',
}
# Azimut der Sonne (Bogenmaß): Himmel so gedreht, dass gut die Hälfte der Laufwege in der Sonne liegt
SUN_AZIMUTH = {'industrial': 1.05, 'arctic': 1.22, 'garden': 0.95, 'harbor': -2.62}


# Himmel, die man lange und frei sieht, in doppelter Auflösung
SKY_WIDTH = {'harbor': 4096}


def get(url: str) -> bytes:
    os.makedirs(CACHE, exist_ok=True)
    key = os.path.join(CACHE, url.split('/')[-1].split('?file=')[-1].split('?')[0])
    if os.path.exists(key) and os.path.getsize(key) > 0:
        with open(key, 'rb') as f:
            return f.read()
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=300) as r:
        data = r.read()
    with open(key, 'wb') as f:
        f.write(data)
    return data


def api(path: str):
    req = urllib.request.Request(f'https://api.polyhaven.com/{path}', headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def save_jpg(img: Image.Image, path: str, size: int, q: int, full_color=False):
    img = img.convert('RGB')
    if img.width != size:
        img = img.resize((size, size), Image.LANCZOS)
    img.save(path, 'JPEG', quality=q, optimize=True, progressive=True, subsampling=0 if full_color else 2)


# Mindestens rund 700 Bildpunkte je Meter: 2048, sobald eine Kachel mehr als 1,3 m misst (selten gebrauchte ausgenommen).
# Im Spiel belegt das gepackt nicht mehr Grafikspeicher als 1024 ungepackt (render/texPack.ts).
RARE = {'ballast', 'rubber'}
# Laub, Schnee, Asphalt: lauter feines Rauschen, das JPEG teuer speichert und in dem die gröbere Stufe nicht auffällt
NOISY = {'asphalt', 'forest', 'snow'}


def edge(name: str, tile_m: float) -> int:
    return 2048 if tile_m >= 1.3 and name not in RARE else 1024


def save_color(img: Image.Image, path: str, size: int):
    """Farbbilder als WebP: kleiner als JPEG und näher an der Vorlage (gemessen: 33–34 statt 31–33 dB)"""
    img = img.convert('RGB')
    if img.width != size:
        img = img.resize((size, size), Image.LANCZOS)
    img.save(path, 'WEBP', quality=75, method=6)


def save_normal(rgb: np.ndarray, path: str, size: int, third: np.ndarray | None = None, q: int | None = None):
    """Normale: nur x und y zählen (z rechnet der Shader aus), im dritten Kanal liegt nichts oder die Rauheit.
    Volle Farbauflösung, sonst verwischt JPEG gerade die beiden Kanäle, auf die es ankommt."""
    rgb = rgb.copy()
    rgb[..., 2] = 128 if third is None else third
    save_jpg(Image.fromarray(rgb), path, size, q or (80 if size > 1024 else 86), full_color=True)


def rich(img: Image.Image, mean, k: float, blotch: float) -> Image.Image:
    a = np.asarray(img.convert('RGB')).astype(np.float32)
    v = a / a.reshape(-1, 3).mean(0) - 1
    n = v.shape[0]
    fy, fx = np.fft.fftfreq(n)[:, None] * n, np.fft.fftfreq(v.shape[1])[None] * v.shape[1]
    r = np.hypot(fx, fy)
    w = np.where(r < 0.5, 0, np.clip(blotch + (1 - blotch) * (r - 1) / 4, blotch, 1))
    v = np.stack([np.real(np.fft.ifft2(np.fft.fft2(v[..., c]) * w)) for c in range(3)], -1)
    y = v @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    # einzelne auffällige Punkte dämpfen: Sie wiederholen sich mit jeder Kachel
    top = 4 * y.std()
    flat = np.tanh(y / top) * top
    v = flat[..., None] * k + (v - y[..., None]) * 0.6
    return Image.fromarray(np.clip(np.array(mean, np.float32) * (1 + v), 0, 255).astype(np.uint8))


def ambientcg(name: str):
    """Farbe, Normale (GL), Verschattung/Rauheit/Metall und Angaben einer Vorlage von ambientCG (CC0)"""
    z = zipfile.ZipFile(io.BytesIO(get(f'https://ambientcg.com/get?file={name}_2K-JPG.zip')))
    names = {n.rsplit('_', 1)[-1].split('.')[0]: n for n in z.namelist() if n.endswith('.jpg')}
    read = lambda k: Image.open(io.BytesIO(z.read(names[k])))
    rough = np.asarray(read('Roughness').convert('L'))
    ao = np.asarray(read('AmbientOcclusion').convert('L')) if 'AmbientOcclusion' in names else np.full_like(rough, 255)
    metal = np.asarray(read('Metalness').convert('L')) if 'Metalness' in names else np.zeros_like(rough)
    size = ACG_TILE[name] * 1000
    return read('Color'), read('NormalGL'), Image.fromarray(np.stack([ao, rough, metal], -1)), {'dimensions': [size, size], 'authors': {'ambientCG': 'All'}}


def textures(only=None):
    out = os.path.join(OUT, 'textures')
    os.makedirs(out, exist_ok=True)
    meta = {}
    if only:
        # Nur einzelne Materialien neu holen, übrige Metadaten behalten
        with open(os.path.join(out, 'textures.json')) as f:
            meta = json.load(f)
    for mat, ph in TEXTURES.items():
        if only and mat not in only:
            continue
        if ph.startswith('ambientcg:'):
            diff, nor, arm, info = ambientcg(ph.split(':')[1])
        else:
            files = api(f'files/{ph}')
            info = api(f'info/{ph}')
            diff, nor, arm = (Image.open(io.BytesIO(get(files[k]['2k']['jpg']['url']))) for k in ('Diffuse', 'nor_gl', 'arm'))
        dims = info.get('dimensions') or [2000, 2000]
        size = edge(mat, dims[0] / 1000)
        if mat in RICH:
            diff = rich(diff, *RICH[mat])
        if mat in NEUTRAL:
            a = np.asarray(diff.convert('RGB')).astype(np.float32).max(-1)
            a = np.clip(a / max(1.0, float(np.percentile(a, 60))) * 168, 0, 255).astype(np.uint8)
            diff = Image.fromarray(np.stack([a, a, a], -1))
        if mat in BRIGHT:
            mid, k, tint = BRIGHT[mat]
            a = np.asarray(diff.convert('RGB')).astype(np.float32)
            y = a.mean(-1, keepdims=True)
            a = mid + (y - np.median(y)) * k + (a - y) * 0.12
            diff = Image.fromarray(np.clip(a * np.array(tint), 0, 255).astype(np.uint8))
        save_color(diff, os.path.join(out, f'{mat}_col.webp'), size)
        save_normal(np.asarray(nor.convert('RGB')), os.path.join(out, f'{mat}_nrm.jpg'), size, q=72 if mat in NOISY else None)
        save_jpg(arm, os.path.join(out, f'{mat}_arm.jpg'), size // 2, 85)
        # Grundfarbe (Mittelwert) – für Vertex-Tönung/Fallback
        avg = np.asarray(diff.convert('RGB').resize((32, 32))).reshape(-1, 3).mean(0)
        meta[mat] = {'source': ph, 'tile': [round(d / 1000 * STRETCH.get(mat, 1), 2) for d in dims[:2]], 'avg': [int(x) for x in avg], 'authors': info.get('authors', {})}
        print('textur', mat, ph, meta[mat]['tile'])
    for name, ph in LAYERS.items():
        if only and name not in only:
            continue
        files = api(f'files/{ph}')
        info = api(f'info/{ph}')
        dims = info.get('dimensions') or [2000, 2000]
        size = edge(name, dims[0] / 1000)
        diff = Image.open(io.BytesIO(get(files['Diffuse']['2k']['jpg']['url'])))
        nor = np.asarray(Image.open(io.BytesIO(get(files['nor_gl']['2k']['jpg']['url']))).convert('RGB'))
        arm = np.asarray(Image.open(io.BytesIO(get(files['arm']['2k']['jpg']['url']))).convert('RGB').resize(nor.shape[1::-1], Image.LANCZOS))
        save_color(diff, os.path.join(out, f'{name}_col.webp'), size)
        save_normal(nor, os.path.join(out, f'{name}_nr.jpg'), size, arm[..., 1])
        avg = np.asarray(diff.convert('RGB').resize((32, 32))).reshape(-1, 3).mean(0)
        meta[name] = {'source': ph, 'tile': [round(dims[0] / 1000, 2), round(dims[1] / 1000, 2)], 'avg': [int(x) for x in avg], 'authors': info.get('authors', {})}
        print('untergrund', name, ph, meta[name]['tile'])
    with open(os.path.join(out, 'textures.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    write_manifest()


# ---------------------------------------------------------------- HDRI (Radiance .hdr lesen/schreiben)

def read_hdr(data: bytes) -> np.ndarray:
    pos = 0
    lines = []
    while True:
        end = data.index(b'\n', pos)
        line = data[pos:end]
        pos = end + 1
        if line.startswith(b'-Y') or line.startswith(b'+Y'):
            parts = line.split()
            h, w = int(parts[1]), int(parts[3])
            break
        lines.append(line)
    img = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        if data[pos] == 2 and data[pos + 1] == 2:
            pos += 4
            for c in range(4):
                x = 0
                while x < w:
                    n = data[pos]
                    pos += 1
                    if n > 128:
                        n -= 128
                        img[y, x:x + n, c] = data[pos]
                        pos += 1
                    else:
                        img[y, x:x + n, c] = np.frombuffer(data, np.uint8, n, pos)
                        pos += n
                    x += n
        else:
            img[y] = np.frombuffer(data, np.uint8, w * 4, pos).reshape(w, 4)
            pos += w * 4
    e = img[..., 3].astype(np.int32)
    f = np.where(e > 0, np.ldexp(1.0, e - 136), 0.0)
    return img[..., :3].astype(np.float32) * f[..., None]


def rgbe(rgb: np.ndarray) -> np.ndarray:
    h, w, _ = rgb.shape
    m = rgb.max(-1)
    mant, ex = np.frexp(m)
    scale = np.where(m > 1e-32, mant * 256.0 / np.maximum(m, 1e-32), 0)
    out = np.zeros((h, w, 4), np.uint8)
    out[..., :3] = np.clip(rgb * scale[..., None], 0, 255).astype(np.uint8)
    out[..., 3] = np.where(m > 1e-32, ex + 128, 0).astype(np.uint8)
    return out


def write_env_json(rgb: np.ndarray, path: str):
    """Umgebungslicht als RGBE-Bytes (wie Radiance .hdr, unkomprimiert) in JSON/Base64 –
    JSON lässt sich überall ausliefern (auch dort, wo .hdr nicht erlaubt ist)."""
    h, w, _ = rgb.shape
    data = base64.b64encode(rgbe(rgb).tobytes()).decode()
    with open(path, 'w') as f:
        json.dump({'format': 'rgbe', 'width': w, 'height': h, 'data': data}, f)


def aces(x):
    a, b, c, d, e = 2.51, 0.03, 2.43, 0.59, 0.14
    return np.clip((x * (a * x + b)) / (x * (c * x + d) + e), 0, 1)


def hdris(only=None):
    out = os.path.join(OUT, 'sky')
    os.makedirs(out, exist_ok=True)
    meta = {}
    if only:
        with open(os.path.join(out, 'sky.json')) as f:
            meta = json.load(f)
    for theme, ph in HDRIS.items():
        if only and theme not in only:
            continue
        files = api(f'files/{ph}')
        info = api(f'info/{ph}')
        width = SKY_WIDTH.get(theme, 2048)
        rgb = read_hdr(get(files['hdri'][f'{width // 1024}k']['hdr']['url']))
        if theme in SUN_AZIMUTH:
            l0 = rgb[: rgb.shape[0] // 2].sum(-1)
            x0 = int(np.unravel_index(int(np.argmax(l0)), l0.shape)[1])
            rgb = np.roll(rgb, int(round((SUN_AZIMUTH[theme] / (2 * np.pi) + 0.5) * rgb.shape[1])) - x0, axis=1)
        # Hintergrund: 2048x1024 (SKY_WIDTH), Belichtung so, dass der Median des Himmels (obere Hälfte) ~0.45 erreicht
        top = rgb[: rgb.shape[0] // 2]
        lum = (top * [0.2126, 0.7152, 0.0722]).sum(-1)
        exposure = 0.18 / max(1e-4, float(np.median(lum)))
        exposure = float(np.clip(exposure, 0.2, 40))
        ldr = aces(rgb * exposure) ** (1 / 2.2)
        Image.fromarray((ldr * 255).astype(np.uint8)).resize((width, width // 2), Image.LANCZOS).save(os.path.join(out, f'{theme}.jpg'), 'JPEG', quality=84, optimize=True, progressive=True)
        # Umgebungslicht: 256x128 RGBE (lineare Werte, gleiche Belichtung wie der Hintergrund)
        hh, ww = rgb.shape[:2]
        fy, fx = hh // 128, ww // 256
        env = rgb[: fy * 128, : fx * 256].reshape(128, fy, 256, fx, 3).mean((1, 3)) * exposure
        write_env_json(env.astype(np.float32), os.path.join(out, f'{theme}_env.json'))
        # Sonnenrichtung: hellster Bereich der (geglätteten) oberen Hälfte
        lumE = (env[:64] * [0.2126, 0.7152, 0.0722]).sum(-1)
        y, x = np.unravel_index(int(np.argmax(lumE)), lumE.shape)
        peak = float(lumE[y, x] / max(1e-6, np.median(lumE)))
        u = (x + 0.5) / 256
        v = (y + 0.5) / 128
        phi = (u - 0.5) * 2 * np.pi  # Azimut im Equirect-Bild (three.js-Konvention)
        theta = (0.5 - v) * np.pi  # Elevation
        meta[theme] = {'source': ph, 'exposure': round(exposure, 3), 'sun': [round(float(phi), 3), round(float(theta), 3)], 'sunPeak': round(peak, 1), 'authors': info.get('authors', {})}
        print('himmel', theme, ph, round(exposure, 3))
    with open(os.path.join(out, 'sky.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    write_manifest()


def write_manifest():
    """Erzeugt apps/web/src/game/render/assetManifest.gen.ts aus textures.json und sky.json."""
    def load(p):
        try:
            with open(os.path.join(OUT, p)) as f:
                return json.load(f)
        except FileNotFoundError:
            return {}
    tex = load('textures/textures.json')
    sky = load('sky/sky.json')
    lines = ['// Automatisch erzeugt von tools/assets/fetch_assets.py – nicht von Hand ändern.', '']
    lines.append('/** Foto-Texturen (Poly Haven und ambientCG, CC0): Kachelgröße in Metern [u, v], mittlere Farbe (sRGB 0–255) */')
    lines.append('export const PHOTO_TEXTURES: Record<string, { source: string; tile: [number, number]; avg: [number, number, number] }> = {')
    for k, v in tex.items():
        lines.append(f"  {k}: {{ source: '{v['source']}', tile: [{v['tile'][0]}, {v['tile'][1]}], avg: [{v['avg'][0]}, {v['avg'][1]}, {v['avg'][2]}] }},")
    lines.append('};')
    lines.append('')
    lines.append('/** HDRI-Himmel (Poly Haven, CC0): Sonne als [Azimut, Elevation] im Bogenmaß, sunPeak = Helligkeit relativ zum Median */')
    lines.append('export const SKIES: Record<string, { source: string; sun: [number, number]; sunPeak: number }> = {')
    for k, v in sky.items():
        lines.append(f"  {k}: {{ source: '{v['source']}', sun: [{v['sun'][0]}, {v['sun'][1]}], sunPeak: {v['sunPeak']} }},")
    lines.append('};')
    with open(os.path.join(ROOT, 'apps', 'web', 'src', 'game', 'render', 'assetManifest.gen.ts'), 'w') as f:
        f.write('\n'.join(lines) + '\n')


if __name__ == '__main__':
    what = sys.argv[1:] or ['textures', 'hdri']
    if 'textures' in what:
        textures(only=[w.split('=', 1)[1] for w in what if w.startswith('only=')] or None)
    if 'hdri' in what:
        hdris(only=[w.split('=', 1)[1] for w in what if w.startswith('only=')] or None)
