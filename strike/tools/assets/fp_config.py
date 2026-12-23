"""
Einstellungen für convert_fp.py. Je Waffe: Ordner der Quelle, Skelett der Vorlage, Bilder je Bewegung
(30/s, mehrere Abschnitte werden aneinandergehängt) und Zeitpunkte für Ton und Logik (Magazin raus, rein, Verschluss).
"""
import numpy as np


def semi_auto(parts, order, clips, L, gun, unit):
    """Lancer: Vorlage ist ein Repetierer; beim Schuss läuft der Verschluss hier von selbst zurück"""
    for m in ('bolt', 'bullet'):
        a, b = clips['fire']
        for i in range(a, b + 1):
            D = np.eye(4)
            if m == 'bolt':
                D[2, 3] = [0, 0.9, 1, 0.55, 0.12, 0, 0, 0, 0, 0, 0][i - a] * 8 / L
            parts[m][i] = D


def moon_clip(parts, order, clips, L, gun, unit):
    """Basilisk: die leeren Hülsen fallen heraus, danach kommen alle sechs Patronen auf einmal (Vorlage: einzeln)"""
    a, b = clips['reload']
    cut = next(i for i in range(a, b + 1) if order[i][2] == 1)
    out = next(i for i in range(a, b + 1) if order[i][0] == 39)
    names = [f'bullet{k}' for k in range(1, 7)]
    cyl = parts['cylinder']
    for k, m in enumerate(names):
        M0 = gun[out] @ parts[m][out]
        # Mitte der Patrone, um die sie sich beim Fallen dreht (Waffenraum, Trommel sitzt vor dem Griff)
        c = (M0 @ [0, 0.2, -0.26, 1])[:3]
        back = M0[:3, 2] / np.linalg.norm(M0[:3, 2])
        for i in range(out, cut):
            t = (order[i][0] - 39) / 30
            w = np.array([3 + k, 2 - k * 1.1, 4 - k]) * t * 1.6
            a1, n = np.linalg.norm(w) or 1e-9, w / (np.linalg.norm(w) or 1)
            K = np.array([[0, -n[2], n[1]], [n[2], 0, -n[0]], [-n[1], n[0], 0]])
            R = np.eye(3) + np.sin(a1) * K + (1 - np.cos(a1)) * K @ K
            T = np.eye(4)
            T[:3, :3] = R
            T[:3, 3] = c - R @ c + (back * (0.7 + 0.06 * k) + np.array([0.12 * (k - 2.5) / 2.5, 0, 0])) * t / unit - np.array([0, 4.9 * t * t / unit, 0])
            parts[m][i] = np.linalg.inv(gun[i]) @ T @ M0
    rel = [np.linalg.inv(cyl[i]) @ np.stack([parts[m][i] for m in names]) for i in range(cut, b + 1)]
    lead = max(range(6), key=lambda k: max(np.linalg.norm(r[k][:3, 3]) for r in rel))
    for i in range(cut, b + 1):
        for m in names:
            parts[m][i] = cyl[i] @ rel[i - cut][lead]


def olive_stock(base, orm):
    """Lancer: Holzschaft als olivgrüner Kunststoff, Messingbeschläge brüniert (Patrone bleibt Messing)"""
    from PIL import Image
    a = np.asarray(base).astype(np.float32) / 255
    mx, mn = a.max(2), a.min(2)
    sat = (mx - mn) / np.maximum(mx, 1e-3)
    w = np.clip((sat - 0.3) / 0.15, 0, 1) * (a[..., 0] >= a[..., 2])
    h, b = w.shape
    w[int(h * 0.265):int(h * 0.405), int(b * 0.81):int(b * 0.935)] = 0
    lum = a @ np.array([0.299, 0.587, 0.114], np.float32)
    brass = np.clip((mx - 0.5) / 0.1, 0, 1)
    # Maserung stark abschwächen, Kanten und Schmutz bleiben
    grain = np.clip(0.75 + 0.25 * lum / 0.27, 0.35, 1.3)
    wood = np.array([0.215, 0.225, 0.165], np.float32) * grain[..., None]
    steel = np.array([0.2, 0.205, 0.215], np.float32) * np.clip(lum / 0.55, 0.4, 1.3)[..., None]
    new = wood * (1 - brass[..., None]) + steel * brass[..., None]
    a = a * (1 - w[..., None]) + new * w[..., None]
    return Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)), orm


def dark_lens(base, orm):
    """Swift Scout: orange Linsenscheiben im Atlas wie vergütetes Glas dunkel färben"""
    from PIL import Image
    a = np.asarray(base).copy()
    h, w = a.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    for u, v in ((0.525, 0.075), (0.858, 0.175)):
        d = np.hypot(x / w - u, y / h - v)
        sel = (d < 0.036) & (a[..., 0] > a[..., 2].astype(int) + 30)
        a[sel] = np.round(np.array([18, 50, 58]) * (0.7 + 0.6 * (d[sel] / 0.036))[:, None])
    return Image.fromarray(a), orm


def brushed_steel(base, orm):
    """Vector .45: spiegelblanker Stahl wirkt im Spiel wie Chrom → matt gebürstet und etwas dunkler"""
    from PIL import Image
    o = np.asarray(orm).astype(np.float32).copy()
    metal = np.asarray(Image.fromarray(o[..., 2].astype(np.uint8)).resize(base.size), np.float32)[..., None] / 255
    o[..., 1] = np.clip(128 + o[..., 1] * 0.5, 0, 255)
    b = np.asarray(base).astype(np.float32) * (1 - 0.38 * metal)
    return Image.fromarray(np.round(b).astype(np.uint8)), Image.fromarray(np.round(o).astype(np.uint8))


GUNS = {
    'p9': {
        'tex': 'Mat_0', 'drop': ['muzzlebreak'], 'rename': {'clip': 'mag'}, 'child': {'bullet': 'mag'}, 'rest': 225,
        'clips': {'idle': (225, 225), 'fire': (225, 234), 'fireLast': (0, 9), 'reload': (9, 64), 'empty': (65, 130), 'draw': (143, 177), 'ambient': (179, 204)},
        'ev': {'reload': {'out': 17, 'in': 41}, 'empty': {'out': 73, 'in': 97, 'bolt': 118}},
        # einhändige Vorlage: linke Hand stützt wie bei der Vector; Bilder, in denen sie loslässt und wieder zugreift
        'support': 'vector45', 'free': {'reload': ((0, 7), (40, 54)), 'empty': ((0, 7), (52, 64)), 'draw': (None, (12, 28))},
    },
    'vector45': {
        'tex': 'talon', 'recolor': brushed_steel, 'drop': ['bullet2'], 'rename': {'clip': 'mag'}, 'child': {'bullet': 'mag'},
        'clips': {'idle': (0, 0), 'fire': (0, 13), 'fireLast': (86, 98), 'reload': (98, 150), 'draw': (161, 193), 'ambient': (194, 220)},
        'ev': {'reload': {'out': 109, 'in': 135, 'bolt': 138}},
    },
    'magnum': {
        'tex': 'revolver', 'rename': {'release': 'crane'}, 'fix': moon_clip,
        'child': {'ejector': 'crane', 'cylinder': 'crane'},
        'clips': {'idle': (0, 0), 'fire': (0, 13), 'reload': [(14, 47), (167, 188), (194, 222)], 'draw': (234, 268), 'ambient': (269, 295)},
        'ev': {'reload': {'open': 26, 'out': 38, 'in': 179, 'bolt': 203}},
    },
    'wasp': {
        'tex': 'smg9', 'glass': {'lens': 'clear'}, 'child': {'bullet': 'mag'},
        'clips': {'idle': (0, 0), 'fire': (0, 6), 'reload': (78, 131), 'empty': (6, 77), 'draw': (142, 177), 'ambient': (179, 203)},
        'ev': {'reload': {'out': 91, 'in': 114}, 'empty': {'out': 19, 'in': 42, 'bolt': 60}},
    },
    'mako': {
        'tex': 'smg45', 'rename': {'clip': 'mag'}, 'child': {'bullet': 'mag'},
        'clips': {'idle': (0, 0), 'fire': (0, 6), 'reload': (81, 129), 'empty': (8, 81), 'draw': (140, 176), 'ambient': (188, 210)},
        'ev': {'reload': {'out': 94, 'in': 112}, 'empty': {'out': 21, 'in': 39, 'bolt': 57}},
    },
    'ak': {
        'tex': 'ak74', 'child': {'bullet': 'mag'},
        'clips': {'idle': (0, 0), 'fire': (0, 7), 'reload': (98, 152), 'empty': (8, 97), 'draw': (163, 198), 'ambient': (202, 218)},
        'ev': {'reload': {'out': 112, 'in': 137}, 'empty': {'out': 22, 'in': 47, 'bolt': 70}},
    },
    'm4': {
        'tex': 'carbine', 'glass': {'lens': 'clear'}, 'rename': {'clip': 'mag'}, 'child': {'bullet': 'mag', 'handle2': 'handle'},
        'clips': {'idle': (0, 0), 'fire': (0, 7), 'reload': (9, 68), 'empty': (69, 134), 'draw': (143, 177), 'ambient': (180, 202)},
        'ev': {'reload': {'out': 23, 'in': 44}, 'empty': {'out': 83, 'in': 104, 'bolt': 115}},
    },
    'falcon': {
        'dir': 'heavy', 'rig': 'B', 'tex': 'heavyrifle', 'child': {'bullet': 'mag'},
        'clips': {'idle': (0, 0), 'fire': (0, 9), 'reload': (93, 152), 'empty': (10, 93), 'draw': (164, 209), 'ambient': (210, 238)},
        'ev': {'reload': {'out': 110, 'in': 131}, 'empty': {'out': 26, 'in': 47, 'bolt': 66}},
    },
    'marksman': {
        'rig': 'B', 'tex': 'sniper', 'drop': ['projector'], 'glass': {'glass': 'lens'}, 'child': {'bullet': 'mag'}, 'fix': semi_auto, 'recolor': olive_stock,
        'clips': {'idle': (0, 0), 'fire': (0, 10), 'reload': [(60, 104), (12, 60)], 'draw': (114, 164), 'ambient': (164, 185)},
        'ev': {'reload': {'out': 70, 'in': 88, 'bolt': 25}},
    },
    'awm': {
        'rig': 'B', 'tex': 'sniper', 'drop': ['scoperender', 'reticle'], 'glass': {'lens': 'lens'}, 'child': {'bullet': 'mag', 'bolt': 'boltback'},
        'clips': {'idle': (0, 0), 'fire': (0, 10), 'cycle': (11, 60), 'reload': [(61, 115), (12, 60)], 'draw': (125, 142), 'ambient': (146, 162)},
        'ev': {'cycle': {'bolt': 22}, 'reload': {'out': 75, 'in': 96, 'bolt': 22}},
    },
    'scout': {
        'tex': 'sniper', 'recolor': dark_lens, 'drop': ['silencer'], 'glass': {'glass': 'lens'}, 'rename': {'clip': 'mag'}, 'child': {'bullet': 'mag', 'bolt': 'boltrear'},
        'clips': {'idle': (0, 0), 'fire': (0, 10), 'cycle': (10, 48), 'reload': [(49, 97), (10, 48)], 'draw': (109, 147), 'ambient': (152, 176)},
        'ev': {'cycle': {'bolt': 22}, 'reload': {'out': 64, 'in': 80, 'bolt': 22}},
    },
    'breacher': {
        'rig': 'C', 'tex': 'shotgun',
        'clips': {'idle': (0, 0), 'fire': (0, 12), 'cycle': (12, 25), 'start': (26, 36), 'shell': (36, 48), 'end': (49, 71), 'draw': (82, 102), 'ambient': (103, 123)},
        'ev': {'cycle': {'bolt': 14}, 'shell': {'in': 45}},
    },
    'tempest': {
        'tex': 'shotgun',
        'clips': {'idle': (0, 0), 'fire': (0, 13), 'start': (34, 47), 'shell': (47, 60), 'end': (61, 88), 'draw': (101, 127), 'ambient': (130, 158)},
        'ev': {'shell': {'in': 56}},
    },
    'knife': {
        'tex': 'knife', 'base': 'knife', 'axes': [[1, 0, 0], [0, 0, 1], [0, -1, 0]],
        'clips': {'idle': (0, 0), 'ambient': (0, 40), 'slash': (61, 80), 'slash2': (41, 60), 'stab': (81, 102), 'draw': (136, 145)},
    },
}

# Granaten: Höhe (m); Modelle aus convert_guns_textured.mjs
GRENADES = {
    'frag': {'size': 0.095},
    'flash': {'size': 0.13},
    'smoke': {'size': 0.136},
    'fire': {'size': 0.136},
}

ARMS = {
    # Texturen: „ak“ schlichte Handschuhe, „knife“ Handschuhe mit Nähten, „vector45“ bloße Hände
    'looks': {
        'raven': {'from': 'knife', 'sleeve': '#66573d', 'glove': '#37322b', 'split': [0.44, 0.5]},
        'aegis': {'from': 'knife', 'sleeve': '#27303e', 'glove': '#222529', 'split': [0.44, 0.5]},
        'survivor': {'from': 'vector45', 'sleeve': '#4b5040', 'glove': None, 'split': [0.47, 0.5]},
    },
    'maps': {'gloves': 'knife', 'bare': 'vector45'},
}
