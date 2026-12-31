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


def belt(parts, order, clips, L, G, unit):
    """Gurt: Sobald der leere Kasten ab ist, fliegen die Patronen der Vorlage einzeln durch die Luft. Bis der neue Kasten
    da ist (beide sind dann außerhalb des Bildes), bleiben sie so am Kasten hängen, wie sie zuletzt lagen."""
    a = clips['reload'][0]
    last, new = a + 64, a + 73
    box = parts['mag']
    for m, D in parts.items():
        if m.startswith('bullet'):
            for i in range(last + 1, new):
                D[i] = box[i] @ np.linalg.inv(box[last]) @ D[last]


def closed(part):
    """Nachladen mit Patrone im Lauf: Der Verschluss bleibt zu (in der Vorlage springt er mit dem Magazin auf)"""
    def fix(parts, order, clips, L, gun, unit):
        a, b = clips['reload']
        parts[part][a:b + 1] = np.eye(4)
    return fix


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
    'merlin': {
        'tex': 'beretta', 'drop': ['shell', 'shell_1', 'bullet_2'], 'child': {'bullet': 'mag'}, 'fix': closed('slide'),
        'clips': {'idle': (0, 0), 'fire': (0, 11), 'fireLast': (83, 94), 'reload': [(12, 51), (57, 82)], 'empty': (95, 175), 'draw': (187, 233), 'ambient': (234, 264)},
        'ev': {'reload': {'out': 23, 'in': 48}, 'empty': {'out': 104, 'in': 125, 'bolt': 152}},
    },
    'harrier': {
        'dip': {'empty': (20, 8, 12)},
        'rig': 'B', 'tex': 'pistol1', 'rename': {'clip': 'mag'}, 'child': {'bullet': 'mag'}, 'fix': closed('bolt'),
        'clips': {'idle': (0, 0), 'fire': (0, 9), 'fireLast': (57, 66), 'reload': (10, 55), 'empty': (67, 125), 'draw': (199, 214), 'ambient': (167, 195)},
        'ev': {'reload': {'out': 18, 'in': 39}, 'empty': {'out': 73, 'in': 94, 'bolt': 115}},
        # wie beim P9: linke Hand stützt, beim Nachladen ist sie frei
        'support': 'vector45', 'free': {'reload': ((0, 7), (31, 44)), 'empty': ((0, 6), (50, 58)), 'draw': (None, (4, 15))},
    },
    'wasp': {
        'tex': 'smg9', 'drop': ['scope', 'lens'], 'sights': [(6.2, 11.21, 0.85, 'rear'), (-24.4, 11.21, 0.85, 'front')], 'child': {'bullet': 'mag'},
        'clips': {'idle': (0, 0), 'fire': (0, 6), 'reload': (78, 131), 'empty': (6, 77), 'draw': (142, 177), 'ambient': (179, 203)},
        'ev': {'reload': {'out': 91, 'in': 114}, 'empty': {'out': 19, 'in': 42, 'bolt': 60}},
    },
    'hornet': {
        'rig': 'B', 'tex': 'material', 'child': {'bullet': 'mag'},
        'clips': {'idle': (0, 0), 'fire': (0, 7), 'reload': (88, 150), 'empty': (8, 87), 'draw': (163, 206), 'ambient': (207, 235)},
        'ev': {'reload': {'out': 107, 'in': 128}, 'empty': {'out': 27, 'in': 48, 'bolt': 72}},
    },
    'bastion': {
        'tex': 'material', 'child': {}, 'fix': belt,
        'clips': {'idle': (0, 0), 'fire': (0, 11), 'reload': (13, 184), 'draw': (195, 218), 'ambient': (218, 250)},
        'ev': {'reload': {'open': 59, 'out': 74, 'in': 99, 'close': 129, 'bolt': 168}},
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
        'tex': 'carbine', 'drop': ['scope', 'lens'], 'sights': [(-1.0, 14.16, 1.0, 'rear'), (-32.6, 14.17, 1.0, 'front')], 'rename': {'clip': 'mag'}, 'child': {'bullet': 'mag', 'handle2': 'handle'},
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
        'tex': 'sniper', 'lens_uv': [((0.525, 0.075), 0.04), ((0.858, 0.175), 0.04)], 'drop': ['silencer'], 'glass': {'glass': 'lens'}, 'rename': {'clip': 'mag'}, 'child': {'bullet': 'mag', 'bolt': 'boltrear'},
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
