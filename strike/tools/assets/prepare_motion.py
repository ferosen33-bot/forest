#!/usr/bin/env python3
"""
Bewegungsaufnahmen (Motion Capture) → apps/web/public/assets/characters/motion.gltf.json

  python3 -I tools/assets/prepare_motion.py <Ordner 100STYLE> <Ordner ACCAD> [--bild <Ordner>] [name …]

Quellen (siehe CREDITS.md):
  - 100STYLE, Ian Mason, Sebastian Starke, Taku Komura (CC BY 4.0): <Ordner>/<Stil>_<Art>.bvh und Frame_Cuts.csv
  - Open Motion Project, ACCAD / The Ohio State University (CC BY 3.0): <Ordner>/<Datei>.bvh

Aus jeder Aufnahme wird ein sauberer Zyklus geschnitten:
  - Takt: Phase 0 = linker Fuß ganz vorn (in Laufrichtung), 0,5 = rechter Fuß ganz vorn. Alle Zyklen haben denselben
    Takt und lassen sich deshalb ohne Verheddern überblenden, auch zwischen den beiden Sammlungen.
  - Laufrichtung genau auf den Sollwinkel gedreht, Vortrieb herausgerechnet, Ende nahtlos an den Anfang gezogen.
  - Auf das Skelett der Figuren umgerechnet: Jeder Knochen zeigt in dieselbe Richtung wie im Original.
Einzelbewegungen (Sprung, Schläge) werden nur geschnitten und umgerechnet.
"""
import base64, csv, json, os, re, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../apps/web/public/assets/characters')
N = 32  # Stützstellen je Zyklus

# ------------------------------------------------------------------ Quaternionen (x, y, z, w)


def qm(a, b):
    x1, y1, z1, w1 = np.moveaxis(np.asarray(a), -1, 0)
    x2, y2, z2, w2 = np.moveaxis(np.asarray(b), -1, 0)
    return np.stack([w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2, w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2], -1)


def qi(q):
    return np.asarray(q) * np.array([-1, -1, -1, 1.0])


def qr(q, v):
    q = np.asarray(q)
    v = np.broadcast_to(v, q.shape[:-1] + (3,))
    t = 2 * np.cross(q[..., :3], v)
    return v + q[..., 3:] * t + np.cross(q[..., :3], t)


def qfrom(a, b):
    a = a / np.linalg.norm(a)
    b = b / np.linalg.norm(b)
    q = np.append(np.cross(a, b), 1 + a @ b)
    return q / np.linalg.norm(q)


def qy(rad):
    rad = np.asarray(rad, float)
    z = np.zeros_like(rad)
    return np.stack([z, np.sin(rad / 2), z, np.cos(rad / 2)], -1)


def norm(q):
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def smooth_sign(q):
    q = q.copy()
    for k in range(1, len(q)):
        s = (q[k] * q[k - 1]).sum(-1) < 0
        q[k][s] *= -1
    return q


# ------------------------------------------------------------------ BVH


def bvh(path):
    head, body = open(path).read().split('MOTION')
    names, par, off, chan, stack, cur = [], [], [], [], [], -1
    for line in head.split('\n'):
        t = line.split()
        if not t:
            continue
        if t[0] in ('ROOT', 'JOINT'):
            names.append(t[1])
            par.append(stack[-1] if stack else -1)
            off.append([0, 0, 0])
            chan.append([])
            cur = len(names) - 1
        elif t[0] == 'End':
            cur = -9
        elif t[0] == '{':
            stack.append(cur)
        elif t[0] == '}':
            stack.pop()
        elif t[0] == 'OFFSET' and cur >= 0:
            off[cur] = [float(x) for x in t[1:4]]
        elif t[0] == 'CHANNELS':
            chan[cur] = t[2:]
    rows = body.strip().split('\n')
    ft = float(re.search(r'([\d.]+)\s*$', rows[1]).group(1))
    D = np.array([[float(x) for x in r.split()] for r in rows[2:] if r.strip()])
    F, k = len(D), 0
    loc = np.zeros((F, len(names), 4))
    pos = np.zeros((F, 3))
    for j, cs in enumerate(chan):
        q = np.tile([0.0, 0, 0, 1], (F, 1))
        for c in cs:
            ax = 'XYZ'.index(c[0])
            if c.endswith('position'):
                pos[:, ax] = D[:, k]
            else:
                r = np.zeros((F, 4))
                r[:, ax] = np.sin(np.radians(D[:, k]) / 2)
                r[:, 3] = np.cos(np.radians(D[:, k]) / 2)
                q = qm(q, r)
            k += 1
        loc[:, j] = q
    P, Q = np.zeros((F, len(names), 3)), np.zeros((F, len(names), 4))
    for j, p in enumerate(par):
        if p < 0:
            P[:, j], Q[:, j] = pos, loc[:, j]
        else:
            P[:, j] = P[:, p] + qr(Q[:, p], np.array(off[j]))
            Q[:, j] = qm(Q[:, p], loc[:, j])
    tip = P[:, [par.index(j) if j in par else j for j in range(len(names))]]  # erstes Kind = Richtung des Knochens
    return {'n': {n: i for i, n in enumerate(names)}, 'P': P / 100, 'Q': Q, 'tip': tip / 100, 'ft': ft, 'off': np.array(off) / 100, 'par': par}


MAP100 = {'pelvis': 'Hips', 'spine_01': 'Chest', 'spine_02': 'Chest3', 'spine_03': 'Chest4', 'neck_01': 'Neck', 'Head': 'Head'}
MAPACC = {'pelvis': 'Hips', 'spine_01': 'ToSpine', 'spine_02': 'Spine', 'spine_03': 'Spine1', 'neck_01': 'Neck', 'Head': 'Head'}
for s, S in (('l', 'Left'), ('r', 'Right')):
    MAP100.update({f'clavicle_{s}': S + 'Collar', f'upperarm_{s}': S + 'Shoulder', f'lowerarm_{s}': S + 'Elbow', f'hand_{s}': S + 'Wrist', f'thigh_{s}': S + 'Hip', f'calf_{s}': S + 'Knee', f'foot_{s}': S + 'Ankle', f'ball_{s}': S + 'Toe'})
    MAPACC.update({f'clavicle_{s}': S + 'Shoulder', f'upperarm_{s}': S + 'Arm', f'lowerarm_{s}': S + 'ForeArm', f'hand_{s}': S + 'Hand', f'thigh_{s}': S + 'UpLeg', f'calf_{s}': S + 'Leg', f'foot_{s}': S + 'Foot', f'ball_{s}': S + 'ToeBase'})
AIMED = [f'{b}_{s}' for s in 'lr' for b in ('upperarm', 'lowerarm', 'thigh', 'calf')]
NEXT = {'upperarm': 'lowerarm', 'lowerarm': 'hand', 'thigh': 'calf', 'calf': 'foot'}

# ------------------------------------------------------------------ Skelett der Figuren


class Target:
    def __init__(self):
        g = json.load(open(os.path.join(OUT, 'body_male.gltf.json')))
        nodes = g['nodes']
        par = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
        self.bones, self.par, self.t, self.r = [], [], [], []
        idx = {}

        def add(i):
            idx[i] = len(self.bones)
            n = nodes[i]
            self.bones.append(n['name'])
            self.par.append(idx.get(par.get(i), -1))
            self.t.append(n.get('translation', [0, 0, 0]))
            self.r.append(n.get('rotation', [0, 0, 0, 1]))
            for c in n.get('children', []):
                add(c)

        add(next(i for i, n in enumerate(nodes) if n['name'] == 'root'))
        self.t, self.r = np.array(self.t, float), norm(np.array(self.r, float))
        self.i = {n: k for k, n in enumerate(self.bones)}
        self.P, self.Q = self.fk({}, None)

    def fk(self, local, pelvis):
        """Weltlage aller Knochen; local = {Knochen: (F,4)}, pelvis = (F,3) in Knochen-Koordinaten"""
        F = len(next(iter(local.values()))) if local else 1
        P, Q = np.zeros((F, len(self.bones), 3)), np.zeros((F, len(self.bones), 4))
        for k, n in enumerate(self.bones):
            q = local.get(n, np.tile(self.r[k], (F, 1)))
            t = pelvis if n == 'pelvis' and pelvis is not None else np.tile(self.t[k], (F, 1))
            p = self.par[k]
            if p < 0:
                P[:, k], Q[:, k] = t, q
            else:
                P[:, k] = P[:, p] + qr(Q[:, p], t)
                Q[:, k] = qm(Q[:, p], q)
        return P, Q


T = Target()


class Source:
    """Aufnahme mit Bezugshaltung: 100STYLE steht ohne Drehungen in der T-Haltung, bei ACCAD dient eine Aufnahme im Stand"""

    def __init__(self, path, names, ref=None):
        self.d = bvh(path)
        self.names = names
        n = self.d['n']
        if ref is None:
            J = len(n)
            self.refQ = np.tile([0.0, 0, 0, 1], (J, 1))
            P = np.zeros((J, 3))
            for j, p in enumerate(self.d['par']):
                P[j] = self.d['off'][j] + (P[p] if p >= 0 else 0)
            self.refP = P - P[0]
        else:
            r = bvh(ref)
            m = len(r['P']) // 2
            P, Q = r['P'][m], r['Q'][m]
            h = qi(self.heading(P[None], r['n']))[0]
            self.refQ, self.refP = qm(np.tile(h, (len(n), 1)), Q), qr(np.tile(h, (len(n), 1)), P - P[0])

    def heading(self, P, n):
        side = P[:, n[self.names['thigh_l']]] - P[:, n[self.names['thigh_r']]] + P[:, n[self.names['upperarm_l']]] - P[:, n[self.names['upperarm_r']]]
        return qy(np.arctan2(-side[:, 2], side[:, 0]))

    def j(self, bone):
        return self.d['n'][self.names[bone]]

    def world(self, a, b):
        """Weltdrehungen der Zielknochen und Lage der Hüftmitte (Bilder a..b)"""
        P, Q = self.d['P'][a:b], self.d['Q'][a:b]
        out = {}
        for bone in self.names:
            j = self.j(bone)
            q = qm(Q[:, j], qi(self.refQ[j]))
            rest = T.Q[0, T.i[bone]]
            if bone in AIMED:
                nx = NEXT[bone[:-2]] + bone[-2:]
                src = self.refP[self.j(nx)] - self.refP[j]
                dst = T.P[0, T.i[nx]] - T.P[0, T.i[bone]]
                rest = qm(qfrom(dst, src), rest)
            out[bone] = qm(q, np.tile(rest, (len(q), 1)))
        if self.refQ.any() and 'ToSpine' in self.d['n']:
            self.hinge(out, P)
        mid = (P[:, self.j('thigh_l')] + P[:, self.j('thigh_r')]) / 2
        return out, mid

    def hinge(self, out, P):
        """ACCAD: Beugeebene des Ellbogens aus den Punkten (im Stand hängt der Arm, die Verdrehung ist dort nicht zu sehen)"""
        for s in 'lr':
            sh, el, ha = (P[:, self.j(f'{b}_{s}')] for b in ('upperarm', 'lowerarm', 'hand'))
            u, f = el - sh, ha - el
            ax = np.cross(u, f)
            ln = np.linalg.norm(ax, axis=1)
            for k in range(len(P)):
                if ln[k] < 0.012:
                    continue
                a = ax[k] / ln[k]
                for bone, d in ((f'upperarm_{s}', u[k]), (f'lowerarm_{s}', f[k])):
                    # Beugeachse der Figur: lokale X-Achse (Ruhe: Unterarm knickt um +X)
                    x = qr(out[bone][k], np.array([1.0, 0, 0]))
                    d = d / np.linalg.norm(d)
                    x -= d * (x @ d)
                    y = a - d * (a @ d)
                    out[bone][k] = qm(qfrom_axis(x, y, d), out[bone][k])

    @property
    def leg(self):
        r = self.refP
        return np.linalg.norm(r[self.j('thigh_l')] - r[self.j('calf_l')]) + np.linalg.norm(r[self.j('calf_l')] - r[self.j('foot_l')])


def qfrom_axis(x, y, d):
    """Drehung um d, die x auf y dreht"""
    x, y = x / np.linalg.norm(x), y / np.linalg.norm(y)
    a = np.arctan2(np.cross(x, y) @ d, x @ y)
    return np.append(d * np.sin(a / 2), np.cos(a / 2))


LEG = np.linalg.norm(T.P[0, T.i['thigh_l']] - T.P[0, T.i['calf_l']]) + np.linalg.norm(T.P[0, T.i['calf_l']] - T.P[0, T.i['foot_l']])
ANKLE = T.P[0, T.i['foot_l'], 1]
LOW = ['pelvis', 'spine_01', 'spine_02', 'spine_03'] + [f'{b}_{s}' for s in 'lr' for b in ('thigh', 'calf', 'foot', 'ball')]
UP = ['neck_01', 'Head'] + [f'{b}_{s}' for s in 'lr' for b in ('clavicle', 'upperarm', 'lowerarm', 'hand')]
BONES = LOW + UP


def to_local(world, mid, scale, floor):
    """Weltdrehungen → lokale Drehungen; Becken so legen, dass die Hüftgelenke der Aufnahme folgen"""
    F = len(mid)
    rootQ = np.tile(T.r[0], (F, 1))
    wq, loc = {'root': rootQ}, {}
    for n in T.bones[1:]:
        if n not in world:
            continue
        p = T.bones[T.par[T.i[n]]]
        loc[n] = norm(qm(qi(wq[p]), world[n]))
        wq[n] = world[n]
    m = mid * scale
    m[:, 1] += floor
    hip = (T.t[T.i['thigh_l']] + T.t[T.i['thigh_r']]) / 2
    pel = qr(qi(rootQ), m - qr(world['pelvis'], hip))
    return {k: smooth_sign(v) for k, v in loc.items()}, pel


# ------------------------------------------------------------------ Zyklen


def peaks(x, gap):
    out = []
    for k in np.argsort(-x):
        if 0 < k < len(x) - 1 and x[k] >= x[k - 1] and x[k] >= x[k + 1] and all(abs(k - o) >= gap for o in out):
            out.append(int(k))
    return sorted(k for k in out if x[k] > np.median(x))


def box(x, k):
    k = max(1, int(k) | 1)
    p = np.pad(x, [(k // 2, k // 2)] + [(0, 0)] * (x.ndim - 1), 'edge')
    c = np.cumsum(np.insert(p, 0, 0, axis=0), axis=0)
    return (c[k:] - c[:-k]) / k


def sample(arr, t):
    i = np.clip(np.floor(t).astype(int), 0, len(arr) - 2)
    f = (t - i).reshape(-1, *[1] * (arr.ndim - 1))
    a, b = arr[i], arr[i + 1]
    if arr.shape[-1] == 4:
        b = np.where((a * b).sum(-1, keepdims=True) < 0, -b, b)
        return norm(a * (1 - f) + b * f)
    return a * (1 - f) + b * f


def cycles(src, a, b, angle, vmin, vmax, tol=14, every=1):
    """Alle brauchbaren Zyklen in den Bildern a..b: (Güte-Merkmale, Bildlage je Stützstelle, Drehung, Tempo)"""
    d, ft = src.d, src.d['ft']
    P = d['P'][a:b]
    mid = (P[:, src.j('thigh_l')] + P[:, src.j('thigh_r')]) / 2
    vel = box(np.gradient(mid, axis=0) / ft, 0.5 / ft)
    vel[:, 1] = 0
    sp = np.linalg.norm(vel, axis=1)
    u = vel / np.maximum(sp, 1e-6)[:, None]
    adv = {s: box(((P[:, src.j(f'foot_{s}')] - mid) * u).sum(1), 0.05 / ft) for s in 'lr'}
    x = adv['l'] - adv['l'].mean()
    lags = np.arange(int(0.4 / ft), min(len(x) - 2, int(2.0 / ft)))
    ac = np.array([(x[:-t] * x[t:]).mean() for t in lags])
    T0 = lags[ac.argmax()]
    L, R = peaks(adv['l'], 0.6 * T0), peaks(adv['r'], 0.6 * T0)
    H = src.heading(P, d['n'])
    out = []
    for i, j in zip(L[:-1], L[1:]):
        r = [k for k in R if i < k < j]
        if len(r) != 1 or not 0.7 * T0 < j - i < 1.35 * T0:
            continue
        v = (mid[j] - mid[i]) / ((j - i) * ft)
        speed = np.hypot(v[0], v[2])
        h = norm(H[i:j].mean(0) if (H[i:j] @ H[i] > 0).all() else smooth_sign(H[i:j][:, None])[:, 0].mean(0))
        lv = qr(qi(h), v)
        off = (np.degrees(np.arctan2(lv[0], lv[2])) - angle + 180) % 360 - 180
        if not vmin <= speed <= vmax or abs(off) > (tol if abs(angle) != 90 else max(tol, 60)):
            continue
        # Vortrieb zeigt danach genau in den Sollwinkel
        turn = qy(np.radians(angle) - np.arctan2(v[0], v[2]))
        tt = np.where(np.arange(N + 1) <= N / 2, i + (r[0] - i) * np.arange(N + 1) / (N / 2), r[0] + (j - r[0]) * (np.arange(N + 1) - N / 2) / (N / 2))
        rel = sample(P, tt) - sample(mid, tt)[:, None]
        out.append({'t': tt, 'turn': turn, 'v': v, 'speed': speed, 'dur': (j - i) * ft, 'at': mid[i], 'feat': qr(np.tile(turn, rel.shape[:2] + (1,)), rel).reshape(-1), 'off': off})
    return out


def loop(name, src, a, b, angle=0, vmin=0.0, vmax=9.0, take=5, mirror=False, tol=14, pick=None, upright=True):
    b = len(src.d['P']) if b is None else b
    C = cycles(src, a, b, angle, vmin, vmax, tol)
    if not C:
        raise SystemExit(f'{name}: kein Zyklus gefunden')
    F = np.array([c['feat'] for c in C])
    dist = np.linalg.norm(F[:, None] - F[None], axis=-1)
    # Zyklus, der den anderen am ähnlichsten ist, und seine nächsten Nachbarn
    med = int(np.argmin(np.sort(dist, axis=1)[:, : max(2, take + 1)].sum(1))) if pick is None else pick
    near = np.argsort(dist[med])[: min(take, len(C))]
    W, mid = src.world(a, b)
    qs, ps, speed, dur = [], [], 0, 0
    for k in near:
        c = C[k]
        turn = np.tile(c['turn'], (N + 1, 1))
        q = np.stack([qm(turn, sample(W[n], c['t'])) for n in BONES], 1)
        el = (c['t'] - c['t'][0])[:, None] * src.d['ft']
        m = sample(mid, c['t']) - c['at'] - c['v'] * el
        m = qr(turn, m)
        m[:, 1] += c['at'][1]
        m[:, [0, 2]] -= m[:-1, [0, 2]].mean(0)
        qs.append(q)
        ps.append(m)
        speed += c['speed'] / len(near)
        dur += c['dur'] / len(near)
    q = qs[0].copy()
    for o in qs[1:]:
        q += np.where((o * qs[0]).sum(-1, keepdims=True) < 0, -o, o)
    q = norm(q)
    m = np.mean(ps, 0)
    # Naht: Unterschied zwischen Ende und Anfang gleichmäßig verteilen
    w = (np.arange(N + 1) / N - 0.5)[:, None]
    m += (m[0] - m[-1]) * w
    end = np.where((q[-1] * q[0]).sum(-1, keepdims=True) < 0, -q[-1], q[-1])
    q = norm(q + (q[0] - end)[None] * w[..., None] * 1.0)
    scale = LEG / src.leg
    world = {n: q[:N, k] for k, n in enumerate(BONES)}
    m = m[:N]
    if upright:
        P0 = src.d['P'][a:b]
        lat = []
        for k in near:
            c = C[k]
            feet = np.mean([sample(P0, c['t'])[:, src.j(f'foot_{x}')] for x in 'lr'], 0) - sample(mid, c['t'])
            lat.append(qr(np.tile(c['turn'], (N + 1, 1)), feet)[:, :2].mean(0))
        x, y = np.mean(lat, 0)
        tilt = np.arctan2(x, -y)
        z = np.array([0, 0, np.sin(-tilt / 2), np.cos(-tilt / 2)])
        world = {n: qm(np.tile(z, (N, 1)), v) for n, v in world.items()}
        h = m[:, 1].mean()
        m = qr(np.tile(z, (N, 1)), m * np.array([1, 1, 1]))
        m[:, 0] -= m[:, 0].mean()
        m[:, 1] *= h / m[:, 1].mean()
        print(f"{'':10s} seitliche Neigung {np.degrees(tilt):+.0f}° herausgedreht")
    if mirror:
        world, m = flip(world, m)
        angle = -angle
        world = {n: np.roll(v, N // 2, 0) for n, v in world.items()}
        m = np.roll(m, N // 2, 0)
    loc, pel = to_local(world, m, scale, 0)
    P, _ = T.fk(loc, pel)
    foot = {s: P[:, T.i[f'foot_{s}']] for s in 'lr'}
    pel_shift = ANKLE - min(foot['l'][:, 1].min(), foot['r'][:, 1].min())
    pel = pel + qr(qi(T.r[0]), np.array([0, pel_shift, 0]))
    speed *= scale
    ang = np.radians(angle)
    u = np.array([np.sin(ang), 0, np.cos(ang)])
    dt = dur / N
    contact = {}
    for s in 'lr':
        ball = P[:, T.i[f'ball_{s}']]
        vf = ((np.roll(foot[s], -1, 0) - np.roll(foot[s], 1, 0)) / (2 * dt) @ u) + speed
        vb = ((np.roll(ball, -1, 0) - np.roll(ball, 1, 0)) / (2 * dt) @ u) + speed
        contact[s] = stance(np.minimum(np.abs(vf), np.abs(vb)) / max(speed, 0.6) + np.maximum(0, np.minimum(foot[s][:, 1] - foot[s][:, 1].min(), ball[:, 1] - ball[:, 1].min()) - 0.035) * 9, 0 if s == 'l' else N // 2)
    print(f"{name:10s} {len(C):3d} Zyklen, {len(near)} gemittelt, {speed:.2f} m/s, {dur:.2f} s, Winkel {angle:+d}, Boden l {contact['l']} r {contact['r']}, Hüfte {pel_shift + (m[:, 1] * scale).mean():.2f}")
    print(f"{'':10s} Drehung der Hüfte zur Laufrichtung {np.mean([C[k]['off'] for k in near]):+.0f}°")
    return {'q': loc, 'p': pel, 'speed': round(float(speed), 3), 'dur': round(float(dur), 3), 'angle': angle, 'contact': contact}


def stance(cost, start):
    """Zusammenhängende Standphase, in der der Fuß am Boden ruht (Phase von, bis)"""
    ok = cost < 0.55
    best = (0, 0)
    for k in range(N):
        if ok[k] and not ok[k - 1]:
            n = 0
            while n < N and ok[(k + n) % N]:
                n += 1
            if n > best[1]:
                best = (k, n)
    if best[1] == 0:
        best = (int(np.argmin(cost)), 1)
    return [round(best[0] / N, 3), round(((best[0] + best[1] - 1) % N) / N, 3)]


def flip(world, m):
    """Links und rechts vertauschen"""
    out = {}
    X = np.array([1, -1, -1, 1.0])  # Spiegelung an der YZ-Ebene
    for n in world:
        o = n[:-2] + ('_r' if n.endswith('_l') else '_l') if n[-2:] in ('_l', '_r') else n
        # Abweichung von der Ruhehaltung spiegeln
        d = qm(world[o], qi(T.Q[0, T.i[o]])[None]) * X
        out[n] = qm(d, T.Q[0, T.i[n]][None])
    return out, m * np.array([-1, 1, 1.0])


def once(name, src, t0, t1, n, face='start', still=True, travel=True):
    """Einzelbewegung von t0 bis t1 Sekunden mit n Stützstellen"""
    ft = src.d['ft']
    W, mid = src.world(0, len(src.d['P']))
    tt = np.linspace(t0 / ft, min(t1 / ft, len(mid) - 1.001), n)
    H = src.heading(src.d['P'], src.d['n'])
    if face == 'move':
        v = sample(mid, tt[-1:])[0] - sample(mid, tt[:1])[0]
        h = qy(np.arctan2(v[0], v[2]))
    else:
        h = H[int(tt[0])]
    turn = np.tile(qi(h), (n, 1))
    m = sample(mid, tt)
    base = m[0].copy()
    if travel:
        v = (m[-1] - m[0]) / (n - 1)
        m = m - v[None] * np.arange(n)[:, None] * np.array([1, 0, 1])
    m = qr(turn, m - base * np.array([1, 0, 1]))
    m[:, [0, 2]] -= m[:, [0, 2]].mean(0) if travel else m[0, [0, 2]]
    world = {b: qm(turn, sample(W[b], tt)) for b in BONES}
    scale = LEG / src.leg
    loc, pel = to_local(world, m, scale, 0)
    P, _ = T.fk(loc, pel)
    low = np.minimum(P[:, T.i['foot_l'], 1], P[:, T.i['foot_r'], 1])
    print(f'{name:10s} {t1 - t0:.2f} s, {n} Bilder, Knöchel {low.min():.2f}–{low.max():.2f}')
    return {'q': loc, 'p': pel + qr(qi(T.r[0]), np.array([0, ANKLE - low.min(), 0])), 'dur': round(t1 - t0, 3)}


def rest(name, src, a, b, dur, n):
    """Ruhige Stelle im Stand als nahtlose Schleife von dur Sekunden"""
    ft = src.d['ft']
    b = len(src.d['P']) if b is None else b
    k = int(dur / ft)
    over = int(0.5 / ft)
    P = src.d['P'][a:b] - src.d['P'][a:b, :1] * np.array([1, 0, 1])
    # Anfang und Ende sollen zueinander passen, die Füße still stehen
    best = min(range(0, len(P) - k - over, 5), key=lambda s: np.linalg.norm(P[s] - P[s + k], axis=1).mean() + 3 * sum(np.ptp(src.d['P'][a + s : a + s + k + over, src.j(f'foot_{x}')], axis=0).max() for x in 'lr'))
    s = a + best
    W, mid = src.world(s, s + k + over)
    turn = np.tile(qi(norm(src.heading(src.d['P'][s : s + k], src.d['n']).mean(0))), (n, 1))
    tt = np.arange(n) * k / n
    f = np.clip(1 - tt / over, 0, 1)
    f = (f * f * (3 - 2 * f))[:, None]

    def ring(x):
        y, z = sample(x, tt), sample(x, np.minimum(tt + k, len(x) - 1.001))
        if x.shape[-1] == 4:
            z = np.where((y * z).sum(-1, keepdims=True) < 0, -z, z)
        y = y * (1 - f) + z * f
        return norm(y) if x.shape[-1] == 4 else y

    world = {x: qm(turn, ring(W[x])) for x in BONES}
    m = ring(mid)
    foot = np.mean([src.d['P'][s : s + k, src.j(f'foot_{x}')].mean(0) for x in 'lr'], 0)
    m = qr(turn, m - foot * np.array([1, 0, 1]))
    loc, pel = to_local(world, m, LEG / src.leg, 0)
    Q, _ = T.fk(loc, pel)
    low = min(Q[:, T.i['foot_l'], 1].mean(), Q[:, T.i['foot_r'], 1].mean())
    print(f'{name:10s} Stand ab Bild {s}, Knöchel {low:.3f}')
    return {'q': loc, 'p': pel + qr(qi(T.r[0]), np.array([0, ANKLE - low, 0])), 'dur': dur}


# ------------------------------------------------------------------ Bildfolge zum Prüfen

LINES = [('pelvis', 'spine_03'), ('spine_03', 'neck_01'), ('neck_01', 'Head')] + [(f'{a}_{s}', f'{b}_{s}') for s in 'lr' for a, b in (('thigh', 'calf'), ('calf', 'foot'), ('foot', 'ball'), ('upperarm', 'lowerarm'), ('lowerarm', 'hand'), ('clavicle', 'upperarm'))] + [('pelvis', 'thigh_l'), ('pelvis', 'thigh_r')]


def draw(path, clips, view=1.2, cells=8, w=150, h=230):
    from PIL import Image, ImageDraw
    im = Image.new('RGB', (w * cells, h * len(clips)), (236, 238, 240))
    g = ImageDraw.Draw(im)
    for r, (name, c) in enumerate(clips):
        P, _ = T.fk(c['q'], c['p'])
        n = len(P)
        for k in range(cells):
            f = P[int(k * n / cells)]
            a = view if not isinstance(view, dict) else view.get(name, 1.2)
            x = f[:, 0] * np.cos(a) - f[:, 2] * np.sin(a)
            to = lambda i: (k * w + w / 2 + x[i] * 105, r * h + h - 22 - f[i, 1] * 105)
            g.line([(k * w, r * h + h - 22), (k * w + w, r * h + h - 22)], fill=(180, 180, 180))
            for p, q in LINES:
                col = (200, 60, 40) if p.endswith('_l') or q.endswith('_l') else (40, 80, 200) if p.endswith('_r') or q.endswith('_r') else (40, 40, 40)
                g.line([to(T.i[p]), to(T.i[q])], fill=col, width=4)
        g.text((4, r * h + 4), name, fill=(0, 0, 0))
    im.save(path)


# ------------------------------------------------------------------ Auswahl


def build(d100, dacc, only):
    cuts = {r['STYLE_NAME']: r for r in csv.DictReader(open(os.path.join(d100, 'Frame_Cuts.csv')))}
    seen = {}

    def st(name):
        if name not in seen:
            s, k = name.rsplit('_', 1)
            seen[name] = (Source(os.path.join(d100, name + '.bvh'), MAP100), int(cuts[s][k + '_START']), int(cuts[s][k + '_STOP']))
        return seen[name]

    def acc(name):
        if name not in seen:
            m = name.split('_')[0]
            seen[name] = (Source(os.path.join(dacc, name + '.bvh'), MAPACC, os.path.join(dacc, {'Male1': 'Male1_A1_Stand', 'Male2': 'Male2_A1_Stand'}[m] + '.bvh')), 0, None)
        return seen[name]

    jobs = {
        # Laufrichtungen der Soldaten: Gehen („Swat“), Rennen (ACCAD), Winkel: 0 vorwärts, +90 links, 180 rückwärts
        'walkF': lambda: loop('walkF', *st('Swat_FW'), 0, vmin=0.9),
        'walkB': lambda: loop('walkB', *st('Swat_BW'), 180, vmin=0.6),
        'walkL': lambda: loop('walkL', *st('Swat_SW'), 90, vmin=0.6),
        'walkR': lambda: loop('walkR', *st('Swat_SW'), -90, vmin=0.6),
        'runF': lambda: loop('runF', *acc('Male1_C03_Run'), 0, take=1, tol=40),
        'runB': lambda: loop('runB', *acc('Male1_C07_RunBack'), 180, take=2, tol=40, vmin=2),
        'runL': lambda: loop('runL', *st('Swat_SR'), 90, vmin=1.0),
        'runR': lambda: loop('runR', *st('Swat_SR'), -90, vmin=1.0),
    }
    # freie Hände (Messer, Granate, ohne Waffe), Stand mit Gewehr, Sprung
    jobs.update({
        'armsWalk': lambda: loop('armsWalk', *st('Neutral_FW'), 0, vmin=0.7),
        'stand': lambda: rest('stand', *st('Swat_ID'), 5.0, 32),
        'leap': lambda: once('leap', acc('Male1_C20_Run2Jump2Walk')[0], 1.03, 1.55, 16, face='move'),
        'hop': lambda: once('hop', st('TwoFootJump_FR')[0], 10.52, 10.95, 16, face='move'),
    })
    # Zombies: verschiedene Gangarten
    for n, s, v in (('zWalk1', 'Zombie_FW', 0.55), ('zWalk2', 'DragLeftLeg_FW', 0.6), ('zWalk3', 'Drunk_FW', 0.8), ('zWalk4', 'LimpRight_FW', 0.55)):
        jobs[n] = lambda n=n, s=s, v=v: loop(n, *st(s), 0, vmin=v, take=1 if s[:5] in ('Drunk', 'WildA') else 4, tol=30)
    for n, s, v in (('zRun1', 'Zombie_FR', 1.2), ('zRun2', 'WildArms_FR', 1.5), ('zRun3', 'Angry_FR', 2.3), ('zRun4', 'Drunk_FR', 1.5), ('zRun5', 'LimpRight_FR', 1.0)):
        jobs[n] = lambda n=n, s=s, v=v: loop(n, *st(s), 0, vmin=v, take=1 if s[:5] in ('Drunk', 'WildA') else 4, tol=30)
    jobs['zIdle1'] = lambda: rest('zIdle1', *st('Zombie_ID'), 5.0, 32)
    jobs['zIdle2'] = lambda: rest('zIdle2', *st('Drunk_ID'), 6.0, 40)
    # Schläge: 0,3 s Ausholen, Treffer, 0,45 s Auslaufen
    for n, s, at in (('zHit1', 'Male2_E6_HookRight', 1.07), ('zHit2', 'Male2_E5_HookLeft', 0.9), ('zHit3', 'Male2_E4_CrossRight', 0.63), ('zHit4', 'Male2_E8_UppercutRight', 0.57)):
        jobs[n] = lambda n=n, s=s, at=at: once(n, acc(s)[0], at - 0.3, at + 0.45, 24, travel=False)
    out = {}
    for n, f in jobs.items():
        if not only or n in only:
            out[n] = f()
    return out


ARMS = [f'{b}_{s}' for s in 'lr' for b in ('clavicle', 'upperarm', 'lowerarm', 'hand')]


def tracks(name, c):
    """Bahnen im Körperraum (x links, y oben, z vorn, Boden = 0): Becken, Füße, Knie, Brust; Arme und Kopf als Gelenkdrehungen"""
    P, Q = T.fk(c['q'], c['p'])
    at = lambda n: T.i[n]
    out = {}
    if name != 'armsWalk':
        mid = (P[:, at('thigh_l')] + P[:, at('thigh_r')]) / 2
        out['pelvis'] = (mid, Q[:, at('pelvis')])
        for s in 'lr':
            out[f'foot_{s}'] = (P[:, at(f'foot_{s}')], Q[:, at(f'foot_{s}')])
            out[f'knee_{s}'] = (P[:, at(f'calf_{s}')], None)
            out[f'ball_{s}'] = (None, c['q'][f'ball_{s}'])
    chest = smooth_sign(qm(Q[:, at('spine_03')], qi(T.Q[0, at('spine_03')])[None]))
    mean = norm(chest.mean(0))
    out['sway'] = (None, qm(chest, qi(mean)[None]))
    if name[0] == 'z':
        out['chest'] = (None, chest)
        for n in ('neck_01', 'Head'):
            out[n] = (None, c['q'][n])
    if name[0] == 'z' or name in ('armsWalk', 'runF', 'leap', 'hop'):
        for n in ARMS:
            out[n] = (None, c['q'][n])
    return out


def save(clips):
    """glTF ohne Netz: eine Animation je Bewegung, Werte als 16-Bit-Ganzzahlen"""
    from prepare_characters import Writer

    w, names, anims, meta, times = Writer(), [], [], {}, {}
    for name, c in clips.items():
        samplers, channels = [], []
        tr = tracks(name, c)
        n = len(next(v for v in tr['sway'] if v is not None))
        if n not in times:
            times[n] = w.add(np.arange(n, dtype=np.float32).reshape(-1, 1), 'SCALAR', 5126, minmax=True)
        for bone, (pos, rot) in tr.items():
            if bone not in names:
                names.append(bone)
            for path, v in (('translation', pos), ('rotation', rot)):
                if v is None:
                    continue
                v = smooth_sign(v) if path == 'rotation' else v
                assert np.abs(v).max() <= 1.2, (name, bone, np.abs(v).max())
                k = 1 if path == 'rotation' else 0.5
                a = np.clip(np.round(v * k * 32767), -32767, 32767).astype(np.int16)
                samplers.append({'input': times[n], 'output': w.add(a, 'VEC4' if path == 'rotation' else 'VEC3', 5122, normalized=True), 'interpolation': 'LINEAR'})
                channels.append({'sampler': len(samplers) - 1, 'target': {'node': names.index(bone), 'path': path}})
        anims.append({'name': name, 'samplers': samplers, 'channels': channels})
        meta[name] = {k: c[k] for k in ('speed', 'dur', 'angle', 'contact') if k in c}
    w.g['nodes'] = [{'name': n} for n in names]
    w.g['scenes'] = [{'nodes': list(range(len(names)))}]
    w.g['scene'] = 0
    w.g['animations'] = anims
    # Strecken stehen halbiert in der Datei (16 Bit reichen bis 1)
    w.g['extras'] = {'motion': meta, 'reach': 2}
    w.save(os.path.join(OUT, 'motion.gltf.json'))


if __name__ == '__main__':
    args = [a for a in sys.argv[1:]]
    sys.path.insert(0, HERE)
    pic = None
    if '--bild' in args:
        k = args.index('--bild')
        pic = args[k + 1]
        del args[k : k + 2]
    if len(args) < 2:
        print(__doc__)
        sys.exit(1)
    clips = build(args[0], args[1], args[2:])
    if not args[2:]:
        save(clips)
    if pic:
        draw(os.path.join(pic, 'motion_seite.png'), list(clips.items()), 1.5708)
        draw(os.path.join(pic, 'motion_vorn.png'), list(clips.items()), 0.0)
