"""Werkzeuge für die Lackbilder der Skins: nahtlose Muster, Vektorzeichnung mit Umlauf, Höhe → Normale.

Hier entsteht alles aus Formeln und Zufallszahlen mit festem Startwert. Lacke nach gemeinfreien Kunstwerken: art.py.
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 2048, 1024
U, V = np.meshgrid((np.arange(W) + 0.5) / H, (np.arange(H) + 0.5) / H)
U, V = U.astype(np.float32), V.astype(np.float32)


def rgb(h):
    return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], np.float32) / 255


def mix(a, b, t):
    t = np.asarray(t, np.float32)
    if np.ndim(t) == 2 and (np.ndim(a) in (1, 3) or np.ndim(b) in (1, 3)):
        t = t[..., None]
    return a * (1 - t) + b * t


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def flat(c):
    return np.broadcast_to(rgb(c) if isinstance(c, int) else np.asarray(c, np.float32), (H, W, 3)).copy()


def ramp(t, stops):
    """Farbverlauf: stops = [(Stelle, 0xRRGGBB), …]"""
    xs = [s for s, _ in stops]
    cs = np.stack([rgb(c) for _, c in stops])
    return np.stack([np.interp(t, xs, cs[:, k]) for k in range(3)], -1).astype(np.float32)


_fx, _fy = np.meshgrid(np.fft.rfftfreq(W) * W / 2, np.fft.fftfreq(H) * H)


def noise(seed, lo=2.0, slope=1.8, hi=1e9, ax=1.0, ay=1.0):
    """Nahtloses Rauschen, gleichverteilt 0..1. lo/hi: Schwingungen je Kachelhöhe; ax/ay > 1 dehnt in dieser Richtung"""
    r = np.random.default_rng(seed)
    f = np.hypot(_fx * ax, _fy * ay)
    amp = np.where((f >= lo) & (f <= hi), np.maximum(f, 1e-6) ** -slope, 0)
    n = np.fft.irfft2(np.fft.rfft2(r.standard_normal((H, W))) * amp, (H, W))
    n = (n - n.mean()) / n.std()
    return (0.5 * (1 + np.tanh(n * 0.8))).astype(np.float32)


def blur(a, r, ry=None):
    ry = r if ry is None else ry
    fx, fy = np.meshgrid(np.fft.rfftfreq(W), np.fft.fftfreq(H))
    g = np.exp(-2 * np.pi**2 * ((fx * r) ** 2 + (fy * ry) ** 2))
    if a.ndim == 3:
        return np.stack([blur(a[..., k], r, ry) for k in range(a.shape[2])], -1)
    return np.fft.irfft2(np.fft.rfft2(a) * g, (H, W)).astype(np.float32)


def sample(a, dx, dy):
    """Bild an verschobener Stelle lesen (dx/dy in Pixeln, Umlauf, bilinear)"""
    X, Y = np.arange(W)[None] + dx, np.arange(H)[:, None] + dy
    x0, y0 = np.floor(X).astype(int), np.floor(Y).astype(int)
    fx, fy = (X - x0).astype(np.float32), (Y - y0).astype(np.float32)
    if a.ndim == 3:
        fx, fy = fx[..., None], fy[..., None]
    g = lambda i, j: a[(y0 + j) % H, (x0 + i) % W]
    return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy


def cells(seed, nx, ny, jitter=0.9, warp=None):
    """Voronoi mit Umlauf: (Abstand zum Punkt, Abstand zum Rand, Zufallswert der Zelle), Längen in Kachelhöhen"""
    r = np.random.default_rng(seed)
    px = (np.arange(nx)[None] + 0.5 + (r.random((ny, nx)) - 0.5) * jitter) * 2 / nx
    py = (np.arange(ny)[:, None] + 0.5 + (r.random((ny, nx)) - 0.5) * jitter) / ny
    val = r.random((ny, nx)).astype(np.float32)
    x, y = (U, V) if warp is None else (U + warp[0], V + warp[1])
    ix, iy = np.floor(x * nx / 2).astype(int), np.floor(y * ny).astype(int)
    near = [(i, j) for i in (-2, -1, 0, 1, 2) for j in (-2, -1, 0, 1, 2)]

    def off(i, j):
        cx, cy = ix + i, iy + j
        kx, ky = cx % nx, cy % ny
        return px[ky, kx] + (cx - kx) * 2 / nx - x, py[ky, kx] + (cy - ky) / ny - y, val[ky, kx]

    d1 = np.full((H, W), 9, np.float32)
    bx, by, idv = np.zeros_like(d1), np.zeros_like(d1), np.zeros_like(d1)
    for i, j in near:
        dx, dy, v = off(i, j)
        d = np.hypot(dx, dy)
        m = d < d1
        d1, bx, by, idv = np.where(m, d, d1), np.where(m, dx, bx), np.where(m, dy, by), np.where(m, v, idv)
    edge = np.full((H, W), 9, np.float32)
    for i, j in near:
        dx, dy, _ = off(i, j)
        ex, ey = dx - bx, dy - by
        L = np.hypot(ex, ey)
        e = np.where(L > 1e-5, ((bx + dx) * ex + (by + dy) * ey) / (2 * np.maximum(L, 1e-5)), 9)
        edge = np.minimum(edge, e)
    return d1, edge.astype(np.float32), idv


def normal(h, k):
    """Steigung einer Höhe (Umlauf); k = Stärke"""
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    s = 1 / np.sqrt(dx * dx + dy * dy + 1)
    return -dx * s, -dy * s


class Draw:
    """Deckungsmaske in doppelter Auflösung; alles, was über den Rand ragt, erscheint gegenüber"""

    S = 2

    def __init__(self):
        self.im = Image.new('L', (W * self.S, H * self.S), 0)
        self.d = ImageDraw.Draw(self.im)

    def _wrap(self, pts):
        s = self.S
        p = np.asarray(pts, float) * H * s
        x0, y0, x1, y1 = *p.min(0) - 40, *p.max(0) + 40
        for ox in (-W * s, 0, W * s):
            for oy in (-H * s, 0, H * s):
                if x1 + ox > 0 and x0 + ox < W * s and y1 + oy > 0 and y0 + oy < H * s:
                    yield [tuple(q) for q in p + (ox, oy)]

    def poly(self, pts, v=255):
        for q in self._wrap(pts):
            self.d.polygon(q, fill=v)

    def line(self, pts, w, v=255):
        """w: Breite in Kachelhöhen, eine Zahl oder je Punkt eine"""
        s = self.S * H
        ws = np.broadcast_to(np.asarray(w, float), (len(pts),)) * s
        for q in self._wrap(pts):
            for a, b, wa, wb in zip(q, q[1:], ws, ws[1:]):
                self.d.line([a, b], fill=v, width=max(1, int(round((wa + wb) / 2))))
            for a, wa in zip(q, ws):
                if wa > 2.5:
                    self.d.ellipse([a[0] - wa / 2, a[1] - wa / 2, a[0] + wa / 2, a[1] + wa / 2], fill=v)

    def disc(self, x, y, r, v=255):
        for (q,) in self._wrap([(x, y)]) if r * H * self.S < 40 else self._big(x, y):
            e = r * H * self.S
            self.d.ellipse([q[0] - e, q[1] - e, q[0] + e, q[1] + e], fill=v)

    def _big(self, x, y):
        s = self.S * H
        for ox in (-2, 0, 2):
            for oy in (-1, 0, 1):
                yield (((x + ox) * s, (y + oy) * s),)

    def text(self, x, y, t, size, font, v=255, rot=0):
        s = self.S * H
        f = ImageFont.truetype(font, int(size * s))
        b = f.getbbox(t)
        im = Image.new('L', (b[2] + 8, b[3] + 8), 0)
        ImageDraw.Draw(im).text((4, 4), t, font=f, fill=v)
        if rot:
            im = im.rotate(rot, expand=True, resample=Image.BICUBIC)
        self.im.paste(v, (int(x * s), int(y * s)), im)

    def get(self):
        return np.asarray(self.im.resize((W, H), Image.LANCZOS), np.float32) / 255


def bezier(p, n=24):
    p = np.asarray(p, float)
    t = np.linspace(0, 1, n)[:, None]
    if len(p) == 3:
        return (1 - t) ** 2 * p[0] + 2 * t * (1 - t) * p[1] + t * t * p[2]
    return (1 - t) ** 3 * p[0] + 3 * t * (1 - t) ** 2 * p[1] + 3 * t * t * (1 - t) * p[2] + t**3 * p[3]


def curve(pts, n=12):
    """Glatte Linie durch alle Punkte (Catmull-Rom)"""
    p = np.asarray(pts, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        t = np.linspace(0, 1, n, endpoint=False)[:, None]
        a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3))
    return np.vstack([*out, p[-2:-1]])


class Paint:
    """Fertiges Lackbild: Farbe (sRGB), Höhe → Normale, Rauheit, Metall, Leuchten, Schiller"""

    def __init__(self, color, height=None, bump=1.0, rough=0.5, metal=0.0, glow=0.0, film=0.0):
        full = lambda a: np.broadcast_to(np.asarray(a, np.float32), (H, W))
        self.color = np.clip(color, 0, 1)
        self.n = normal(height, bump) if height is not None else (np.zeros((H, W)), np.zeros((H, W)))
        self.rough, self.metal, self.glow, self.film = (np.clip(full(a), 0, 1) for a in (rough, metal, glow, film))

    def shift(self, x, y):
        """Punkt (x, y) an den Ursprung der Kachel schieben"""
        roll = lambda a: np.roll(a, (-int(y * H), -int(x * H)), (0, 1))
        self.color, self.n = roll(self.color), tuple(roll(a) for a in self.n)
        self.rough, self.metal, self.glow, self.film = (roll(a) for a in (self.rough, self.metal, self.glow, self.film))

    def save(self, path, quality=82, fine=False):
        """Oben die Farbe, darunter nebeneinander in halber Auflösung: Normale xy, Rauheit | Metall, Leuchten, Schiller.

        `fine`: drei volle Bilder untereinander, für Stoffe und Leder, deren Reiz im feinen Relief liegt."""
        nx, ny = self.n
        rel, dat = np.stack([nx * 0.5 + 0.5, ny * 0.5 + 0.5, self.rough], -1), np.stack([self.metal, self.glow, self.film], -1)
        if fine:
            im = np.concatenate([self.color, rel, dat], 0)
        else:
            half = lambda a: a.reshape(H // 2, 2, W // 2, 2, 3).mean((1, 3))
            # Mitteln macht das Relief flacher: auf die alte Stärke zurückbringen
            low = half(rel)
            tilt = lambda a: float(np.sqrt(((a[..., :2] - 0.5) ** 2).mean()) + 1e-6)
            gain = min(1.35, tilt(rel) / tilt(low))
            low[..., :2] = (low[..., :2] - 0.5) * gain + 0.5
            im = np.concatenate([self.color, np.concatenate([low, half(dat)], 1)], 0)
        Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, 'WEBP', quality=quality, method=6)


def dither(seed, k=1 / 255):
    return ((np.random.default_rng(seed).random((H, W)) - 0.5) * k).astype(np.float32)
