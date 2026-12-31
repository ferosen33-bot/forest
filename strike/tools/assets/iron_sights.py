"""
Klappvisier (Kimme und Korn) für Waffen mit Schiene, aus einfachen Körpern mit gebrochenen Kanten gebaut.
Maße in cm; Ursprung: Mitte der Schiene, Oberkante. Lauf nach −Z, oben +Y.
"""
import numpy as np


class Body:
    def __init__(s):
        s.P, s.N, s.I = [], [], []

    def poly(s, pts, nor=None):
        """ebene Fläche (gegen den Uhrzeigersinn von außen); `nor` für weiche Rundungen"""
        pts = np.asarray(pts, float)
        n = np.cross(pts[1] - pts[0], pts[2] - pts[0])
        l = np.linalg.norm(n)
        if l < 1e-9:
            n = np.cross(pts[2] - pts[0], pts[-1] - pts[0])
            l = np.linalg.norm(n)
            if l < 1e-9:
                return
        o = sum(len(p) for p in s.P)
        s.P.append(pts)
        s.N.append(np.tile(n / l, (len(pts), 1)) if nor is None else np.asarray(nor, float))
        s.I += [[o, o + i, o + i + 1] for i in range(1, len(pts) - 1)]

    def plate(s, side, x, width, bevel=0.05):
        """Umriss von der Seite [(z, y) …], ausgedehnt quer zur Waffe, Kanten gebrochen"""
        q = np.asarray(side, float)
        area = np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1])
        if area < 0:
            q = q[::-1]
        c = q.mean(0)
        # nach innen versetzter Umriss für die Fase
        d = np.roll(q, -1, 0) - q
        n = np.c_[d[:, 1], -d[:, 0]] / np.linalg.norm(d, axis=1)[:, None]
        m = n + np.roll(n, 1, 0)
        inn = q - m / (1 + (n * np.roll(n, 1, 0)).sum(1))[:, None] * bevel
        at = lambda r, xx: np.c_[np.full(len(r), xx), r[:, 1], r[:, 0]]
        h = width / 2
        # (z, y) gegen den Uhrzeigersinn ist von +X aus im Uhrzeigersinn
        s.poly(at(inn, x + h)[::-1])
        s.poly(at(inn, x - h))
        a, b, e, f = at(q, x + h - bevel), at(q, x - h + bevel), at(inn, x + h), at(inn, x - h)
        for i in range(len(q)):
            j = (i + 1) % len(q)
            s.poly([a[i], a[j], b[j], b[i]])
            s.poly([a[i], e[i], e[j], a[j]])
            s.poly([b[i], b[j], f[j], f[i]])

    def lathe(s, center, axis, ring, seg=24):
        """Drehkörper: Profil [(Länge entlang der Achse, Radius) …] um `axis` (0 = x, 1 = y, 2 = z)"""
        ax = np.eye(3)[axis]
        u, v = np.eye(3)[(axis + 1) % 3], np.eye(3)[(axis + 2) % 3]
        r = np.asarray(ring, float)
        c = np.asarray(center, float)
        w = np.linspace(0, 2 * np.pi, seg + 1)
        dirs = np.cos(w)[:, None] * u + np.sin(w)[:, None] * v
        for (l0, r0), (l1, r1) in zip(r[:-1], r[1:]):
            t = np.array([l1 - l0, r1 - r0])
            k = np.linalg.norm(t)
            if k < 1e-9:
                continue
            na, nr = -t[1] / k, t[0] / k
            for i in range(seg):
                a, b = dirs[i], dirs[i + 1]
                q = [c + ax * l0 + a * r0, c + ax * l0 + b * r0, c + ax * l1 + b * r1, c + ax * l1 + a * r1]
                nn = [ax * na + a * nr, ax * na + b * nr, ax * na + b * nr, ax * na + a * nr]
                g = np.cross(q[1] - q[0], q[2] - q[0]) + np.cross(q[2] - q[0], q[3] - q[0])
                if g @ (nn[0] + nn[1]) < 0:
                    q, nn = q[::-1], nn[::-1]
                s.poly(q, nn)

    def done(s, z, y, k):
        P = np.concatenate(s.P) * k + [0, y, z]
        return P, np.concatenate(s.N), np.array(s.I, np.uint32).reshape(-1)


def clamp(b):
    """Fuß auf der Schiene mit Klemmschraube"""
    b.plate([(-1.15, -0.12), (1.15, -0.12), (1.15, 0.42), (0.95, 0.6), (-0.95, 0.6), (-1.15, 0.42)], 0, 2.2, 0.07)
    b.plate([(-0.95, -0.5), (0.95, -0.5), (0.95, 0.1), (-0.95, 0.1)], 1.02, 0.34, 0.06)
    b.plate([(-0.95, -0.5), (0.95, -0.5), (0.95, 0.1), (-0.95, 0.1)], -1.02, 0.34, 0.06)
    b.lathe([0, 0.02, 0.35], 0, [(-1.42, 0), (-1.42, 0.2), (-1.36, 0.26), (-1.1, 0.26)], 6)
    b.lathe([0, 0.02, 0.35], 0, [(1.1, 0.26), (1.36, 0.26), (1.42, 0.2), (1.42, 0.1), (1.34, 0.08), (1.34, 0)], 20)
    b.lathe([0, 0.62, 0.0], 0, [(-0.92, 0), (-0.92, 0.2), (-0.88, 0.24), (0.88, 0.24), (0.92, 0.2), (0.92, 0)], 18)


LINE = 1.72


def rear():
    """Kimme: Lochscheibe zwischen zwei Schutzbacken, seitlich das Stellrad"""
    b = Body()
    clamp(b)
    for x in (-0.66, 0.66):
        b.plate([(-0.42, 0.45), (0.42, 0.45), (0.36, 1.55), (0.2, 2.2), (-0.02, 2.36), (-0.22, 2.2), (-0.34, 1.5)], x, 0.2, 0.05)
    b.plate([(-0.14, 0.5), (0.14, 0.5), (0.14, 1.4), (-0.14, 1.4)], 0, 0.44, 0.04)
    b.lathe([0, LINE, 0], 2, [(-0.15, 0.2), (-0.15, 0.4), (-0.1, 0.45), (0.1, 0.45), (0.15, 0.4), (0.15, 0.2), (0.05, 0.13), (-0.05, 0.13), (-0.15, 0.2)], 28)
    b.lathe([0.98, 1.1, 0], 0, [(-0.24, 0.3), (0.02, 0.3), (0.08, 0.24), (0.08, 0)], 10)
    return b


def front():
    """Korn: schmaler Stift zwischen zwei Schutzflügeln"""
    b = Body()
    clamp(b)
    for x in (-0.66, 0.66):
        b.plate([(-0.6, 0.45), (0.6, 0.45), (0.46, 1.1), (0.34, 2.05), (0.1, 2.42), (-0.12, 2.42), (-0.3, 2.05), (-0.46, 1.1)], x, 0.2, 0.05)
    b.plate([(-0.5, 0.5), (0.5, 0.5), (0.4, 0.78), (-0.4, 0.78)], 0, 1.2, 0.05)
    b.lathe([0, 0.7, 0], 1, [(0, 0.24), (0.2, 0.24), (0.26, 0.17), (0.26, 0.09)], 14)
    b.plate([(-0.09, 0.8), (0.09, 0.8), (0.07, LINE), (-0.07, LINE)], 0, 0.15, 0.015)
    return b


def quiet_patch(base, normal, lum=(0.07, 0.2), size=48):
    """ruhige dunkle Metallstelle im Textur-Atlas: Mitte (u, v) und halbe Breite"""
    a = np.asarray(base.convert('L')).astype(np.float32) / 255
    n = np.asarray(normal).astype(np.float32)[..., :2] / 255
    h, w = a.shape
    best = None
    for y in range(size, h - size, size // 2):
        for x in range(size, w - size, size // 2):
            q = a[y - size // 2:y + size // 2, x - size // 2:x + size // 2]
            m = q.mean()
            if not lum[0] <= m <= lum[1]:
                continue
            k = n[y - size // 2:y + size // 2, x - size // 2:x + size // 2].reshape(-1, 2)
            score = q.std() + k.std(0).sum() * 2 + abs(k.mean(0) - 0.5).sum() * 3
            if best is None or score < best[0]:
                best = (score, x / w, y / h, size * 0.42 / w)
    return best[1:]


def build(spec, patch):
    """[(z, y, Größe, 'rear' | 'front') …] → Punkte (cm), Normalen, UV, Dreiecke"""
    P, N, I, off = [], [], [], 0
    for z, y, k, kind in spec:
        p, n, i = {'rear': rear, 'front': front}[kind]().done(z, y, k)
        P.append(p), N.append(n), I.append(i + off)
        off += len(p)
    P, N = np.concatenate(P), np.concatenate(N)
    u, v, r = patch
    # von der Seite bzw. von oben auf die Metallstelle gelegt; dort ist sie überall gleich ruhig
    ax = np.abs(N).argmax(1)
    q = np.where((ax == 0)[:, None], P[:, [2, 1]], np.where((ax == 1)[:, None], P[:, [0, 2]], P[:, [0, 1]]))
    tri = lambda t: 2 * np.abs(((t / 3.2) % 1) - 0.5) * 2 - 1
    UV = np.c_[u + tri(q[:, 0]) * r, v + tri(q[:, 1]) * r]
    return P, N, UV, np.concatenate(I)
