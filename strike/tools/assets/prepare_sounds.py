#!/usr/bin/env python3
"""
Bereitet die Sound-Effekte von PROJECT STRIKE aus frei lizenzierten (CC0) Aufnahmen auf.

Quellen (siehe CREDITS.md):
  - "The Free Firearm Sound Library" (Prepared SFX Library), CC0 – echte Schussaufnahmen,
    https://opengameart.org/content/the-free-firearm-sound-library
  - Diverse CC0-Pakete von OpenGameArt (Nachladen, Schritte) – Pfade unten in SRC2.

Aufruf:
  python3 -I tools/assets/prepare_sounds.py <firearm_library_dir> <oga_dir>

  <firearm_library_dir>  = entpackter Ordner "Prepared SFX Library"
  <oga_dir>              = Ordner mit den entpackten OpenGameArt-Paketen (Unterordner je Seite)

Ausgabe: apps/web/public/assets/sounds/*.mp3 (mono, 44.1 kHz) und
         apps/web/src/game/audio/soundManifest.gen.ts (Sprite-Tabelle).

Mehrere Varianten eines Klangs werden als „Sprite“ in EINE Datei gelegt (feste Slot-Länge);
das Spiel wählt zufällig eine Variante. Benötigt ffmpeg (mit libmp3lame) und numpy.

Schuss-Sounddesign (design_near/design_far): Die Nahaufnahmen der Bibliothek sind sehr trocken und
dünn (Messung: <1 % Energie unter 120 Hz, ~70 % bei 400–1500 Hz, nach ~10 ms praktisch still). Daher wird
jede Probe geschichtet wie in Spiele-Sounddesign üblich:
  Aufnahme (EQ: Hochpass, weniger „Pappe“ bei 700 Hz, mehr Präsenz bei 3 kHz)
  + Tiefton-„Punch“ (abfallender Sinus) + gefiltertes Rausch-„Boom“ (Körper)
  + Überschall-Knall (kurzes Hochton-Rauschen; stärker bei Gewehren)
  + die zeitgleiche Mitteldistanz-Aufnahme derselben Waffe (natürlicher Raum/Echo)
  + kurzer Slapback und Rauschnachhall
  → Sättigung (tanh) und Spitzenpegel-Normalisierung (weniger Crest-Faktor = mehr Druck).
Alle Filter sind nullphasige FFT-EQs (nur numpy).
"""
import json
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'apps/web/public/assets/sounds')
GEN = os.path.join(ROOT, 'apps/web/src/game/audio/soundManifest.gen.ts')
SR = 44100

# Waffe -> (Nah-Datei, Mittel-Distanz-Datei) aus der Free Firearm Sound Library
GUNS = {
    'p9': ('Walther PPQ/X_39P.wav', 'Walther PPQ/X_31P.wav'),
    'vector45': ('1911/A_42P.wav', '1911/A_34P.wav'),
    'magnum': ('Smith & Wesson 642/V_27P.wav', 'Smith & Wesson 642/V_22P.wav'),
    'wasp': ('Carl Gustav M45/G_31P.wav', 'Carl Gustav M45/G_20P.wav'),
    'mako': ('PPSh/P_30P.wav', 'PPSh/P_16P.wav'),
    'breacher': ('Mossberg/N_30P.wav', 'Mossberg/N_26P.wav'),
    'tempest': ('Nova/O_21P.wav', 'Nova/O_17P.wav'),
    'ak': ('AK-47/C_28P.wav', 'AK-47/C_31P.wav'),
    'm4': ('AR-15/D_32P.wav', 'AR-15/D_24P.wav'),
    'falcon': ('SKS/U_14P.wav', 'SKS/U_19P.wav'),
    'marksman': ('Savage 10 .300 Blackout/T_27P.wav', 'Savage 10 .300 Blackout/T_17P.wav'),
    'awm': ('1917/B_24P.wav', '1917/B_16P.wav'),
    'scout': ('Tikka/W_29P.wav', 'Tikka/W_24P.wav'),
}

# Waffe -> Klasse für das Sounddesign
CAT = {'p9': 'pistol', 'vector45': 'pistol', 'magnum': 'pistol', 'wasp': 'smg', 'mako': 'smg', 'breacher': 'shotgun', 'tempest': 'shotgun',
       'ak': 'rifle', 'm4': 'rifle', 'falcon': 'rifle', 'marksman': 'sniper', 'awm': 'sniper', 'scout': 'sniper'}
# thump=(f0, f1, Abklingzeit, Pegel)  boom=(Grenzfrequenz, Abklingzeit, Pegel)  crack=(Abklingzeit, Pegel)  tail=(T60, Pegel)
DESIGN = {
    'pistol': dict(thump=(135, 55, 0.07, 0.55), boom=(240, 0.10, 0.35), crack=(0.008, 0.22), tail=(0.5, 0.05), far=0.32, slot=0.85),
    'smg': dict(thump=(125, 52, 0.06, 0.5), boom=(230, 0.08, 0.3), crack=(0.008, 0.22), tail=(0.45, 0.045), far=0.28, slot=0.75),
    'rifle': dict(thump=(108, 45, 0.10, 0.72), boom=(210, 0.13, 0.45), crack=(0.012, 0.4), tail=(0.65, 0.06), far=0.38, slot=0.85),
    'shotgun': dict(thump=(92, 38, 0.15, 0.95), boom=(190, 0.22, 0.62), crack=(0.012, 0.25), tail=(0.85, 0.07), far=0.42, slot=1.1),
    'sniper': dict(thump=(82, 34, 0.2, 1.0), boom=(170, 0.26, 0.65), crack=(0.016, 0.5), tail=(1.0, 0.08), far=0.48, slot=1.2),
}

# Einzelklänge: name -> (Datei relativ zu oga_dir, Start s, Ende s) ; Ende None = bis Dateiende
CLIPS = {
    'rifle_out': ('gun-reload-sounds/assaultriflereload1_0.wav', 0.2, 0.95),
    'rifle_in': ('gun-reload-sound-effects/clipload1.wav', 0.0, None),
    'rifle_bolt': ('gun-reload-sounds/assaultriflereload1_0.wav', 0.98, None),
    'pistol_out': ('handgun-reload-sound-effect/reload.wav', 0.55, 1.0),
    'pistol_in': ('handgun-reload-sound-effect/reload.wav', 1.0, None),
    'shell': ('shotgun-reload-sound-effects/shotgunsounds_x/ShotgunSounds/Subsequent Shells.mp3', 0.62, 1.2),
    'rack': ('shotgun-reload-sound-effects/shotgunsounds_x/ShotgunSounds/Rack.mp3', 0.55, None),
    'bolt': ('2-gun-reloads/gun_reload_-_starninjas_x/gun_reload.1.ogg', 0.18, None),
    'draw': ('equipment-clicks-ii/equipmentclicks.wav', 2.0, 2.65),
    'dry': ('gun-reload-sound-effects/clipload2.wav', 0.04, None),
}

# Schritte: Oberfläche -> Liste von Dateien (bis zu 6 Varianten)
FANT = 'fantozzis-footsteps-grasssand-stone/Fantozzi-footsteps_x/Fantozzi-footsteps/flac/'
SNOW = '42-snow-and-gravel-footsteps/corsica_s-walking_in_snow_x/Corsica_S-Walking_in_Snow/'
METAL = 'metal-footsteps-on-concrete/metal_steps_48k24b_x/'
STEPS = {
    'stone': [FANT + f'Fantozzi-Stone{s}{i}.flac' for s in 'LR' for i in (1, 2, 3)],
    'dirt': [FANT + f'Fantozzi-Sand{s}{i}.flac' for s in 'LR' for i in (1, 2, 3)],
    'snow': [SNOW + f'Corsica_S-Walking_on_snow_covered_gravel_{i:02d}.flac' for i in (2, 4, 6, 9, 12, 15)],
    'metal': [METAL + f'metal_steps_{i:02d}.wav' for i in (1, 4, 7, 10, 13, 16)],
    'wood': [f'footsteps-0/{n}' for n in ('01-footstep.ogg', '02-footstep.ogg', '03-footstep.ogg', '04-footstep.ogg', '05-footstep.ogg', '06-footstep.ogg')],
}


def load(path: str) -> np.ndarray:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def fade(x: np.ndarray, fin=0.002, fout=0.25) -> np.ndarray:
    n = len(x)
    a = max(1, int(SR * fin))
    x[:a] *= np.linspace(0, 1, a)
    b = max(1, int(n * fout))
    x[n - b:] *= np.linspace(1, 0, b) ** 2
    return x


def normalize(x: np.ndarray, peak=0.89) -> np.ndarray:
    m = np.abs(x).max()
    return x * (peak / m) if m > 0 else x


def onsets(x: np.ndarray, th=0.3, gap=1.2):
    """Einsatzzeitpunkte einzelner Schüsse (Proben), Mindestabstand gap Sekunden."""
    fr = 441
    env = np.abs(x[: len(x) // fr * fr]).reshape(-1, fr).max(1)
    mx = env.max()
    res = []
    for i in range(1, len(env)):
        if env[i] > th * mx and env[i - 1] <= th * mx:
            t = i * fr
            if not res or t - res[-1] > gap * SR:
                res.append(t)
    return res


def shots(path: str, slot: float, count=3):
    x = load(path)
    out = []
    for o in onsets(x):
        a = max(0, o - int(0.004 * SR))
        seg = x[a : a + int(slot * SR)].copy()
        if len(seg) < int(slot * SR):
            seg = np.pad(seg, (0, int(slot * SR) - len(seg)))
        # nur Proben mit deutlichem Pegel übernehmen
        if np.abs(seg).max() < 0.25 * np.abs(x).max():
            continue
        out.append(normalize(fade(seg, fout=0.45)))
        if len(out) >= count:
            break
    return out


def eq(x: np.ndarray, pts) -> np.ndarray:
    """Nullphasiger EQ: pts = [(Hz, dB), …], dazwischen linear über log(f) interpoliert."""
    n = 1 << int(np.ceil(np.log2(len(x) * 2)))
    X = np.fft.rfft(x, n)
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 1.0)
    fs, db = zip(*pts)
    g = np.interp(np.log10(f), np.log10(fs), db)
    return np.fft.irfft(X * 10 ** (g / 20), n)[: len(x)].astype(np.float32)


def env_exp(n: int, decay: float, attack=0.0005) -> np.ndarray:
    t = np.arange(n) / SR
    return (1 - np.exp(-t / attack)) * np.exp(-t / decay)


def design_near(near: np.ndarray, far: np.ndarray, cat: str, seed: int) -> np.ndarray:
    D = DESIGN[cat]
    n = int(D['slot'] * SR)
    rng = np.random.default_rng(seed)
    x = np.zeros(n, np.float32)
    rec = np.pad(near, (0, max(0, n - len(near))))[:n]
    rec = eq(rec, [(20, -40), (55, -12), (90, 0), (400, 0), (700, -2.5), (1500, 0), (3000, 3), (8000, 2), (18000, -4)])
    x += normalize(rec, 1.0)
    t = np.arange(n) / SR
    f0, f1, dec, g = D['thump']
    fr = f1 + (f0 - f1) * np.exp(-t / 0.035)
    x += 0.3 * g * np.sin(2 * np.pi * np.cumsum(fr) / SR) * env_exp(n, dec, 0.001)
    fc, dec, g = D['boom']
    boom = eq(rng.standard_normal(n).astype(np.float32), [(20, -30), (40, 0), (fc, 0), (fc * 2.5, -30), (20000, -60)])
    x += 0.4 * g * normalize(boom * env_exp(n, dec, 0.001), 1.0)
    dec, g = D['crack']
    crack = eq(rng.standard_normal(n).astype(np.float32), [(20, -60), (1500, -30), (3500, 0), (9000, 0), (18000, -12)])
    x += g * normalize(crack * env_exp(n, dec, 0.0002), 1.0)
    fa = np.pad(far, (0, max(0, n - len(far))))[:n]
    fa = eq(fa, [(20, -30), (60, 0), (5000, 0), (9000, -12), (20000, -40)])
    x += 1.3 * D['far'] * normalize(fa, 1.0)
    # Slapback (Reflexion ~85 ms) und Nachhall
    d = int(0.085 * SR)
    x[d:] += 0.12 * eq(rec, [(20, -30), (200, 0), (1800, 0), (5000, -24)])[: n - d]
    t60, g = D['tail']
    room = eq(rng.standard_normal(n).astype(np.float32), [(20, -30), (120, 0), (2500, 0), (7000, -24), (20000, -50)])
    room *= 10 ** (-3 * t / t60) * (1 - np.exp(-t / 0.02))
    x += g * normalize(room, 1.0)
    # Sättigung + Pegel
    x = normalize(x, 1.0)
    x = np.tanh(2.4 * x) / np.tanh(2.4)
    return normalize(fade(x, fin=0.0005, fout=0.35), 0.95)


def design_far(far: np.ndarray, cat: str, seed: int, slot: float) -> np.ndarray:
    D = DESIGN[cat]
    n = int(slot * SR)
    rng = np.random.default_rng(seed + 1000)
    x = np.pad(far, (0, max(0, n - len(far))))[:n]
    x = normalize(eq(x, [(20, -30), (50, 0), (150, 3), (1000, 0), (6000, -3), (16000, -18)]), 1.0)
    fc, dec, g = D['boom']
    boom = eq(rng.standard_normal(n).astype(np.float32), [(20, -30), (35, 0), (fc * 0.8, 0), (fc * 2, -30), (20000, -60)])
    x += g * 0.6 * normalize(boom * env_exp(n, dec * 1.8, 0.004), 1.0)
    x = normalize(x, 1.0)
    x = np.tanh(1.6 * x) / np.tanh(1.6)
    return normalize(fade(x, fin=0.001, fout=0.4), 0.9)


def encode(name: str, x: np.ndarray, kbps=96):
    os.makedirs(OUT, exist_ok=True)
    dst = os.path.join(OUT, name + '.mp3')
    pcm = np.clip(x, -1, 1).astype(np.float32).tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', dst], input=pcm, check=True)
    return os.path.getsize(dst)


def sprite(name: str, variants, slot: float, kbps=96):
    n = int(slot * SR)
    buf = np.concatenate([np.pad(v[:n], (0, max(0, n - len(v)))) for v in variants])
    size = encode(name, buf, kbps)
    return {'file': f'sounds/{name}.mp3', 'slot': slot, 'count': len(variants)}, size


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    lib, oga = sys.argv[1], sys.argv[2]
    man = {'guns': {}, 'clips': {}, 'steps': {}}
    total = 0
    for gid, (near, far) in GUNS.items():
        cat = CAT[gid]
        slot = DESIGN[cat]['slot']
        n = shots(os.path.join(lib, near), slot)
        f = shots(os.path.join(lib, far), 1.5)
        if not n or not f:
            raise SystemExit(f'keine Schüsse gefunden: {gid}')
        n = [design_near(v, f[i % len(f)], cat, i) for i, v in enumerate(n)]
        f = [design_far(v, cat, i, 1.5) for i, v in enumerate(f)]
        e1, s1 = sprite(f'gun_{gid}_near', n, slot, 112)
        e2, s2 = sprite(f'gun_{gid}_far', f, 1.5, 80)
        man['guns'][gid] = {'near': e1, 'far': e2}
        total += s1 + s2
        print(f'{gid:9s} near {len(n)} far {len(f)}  {(s1 + s2) / 1024:.0f} KB')
    for cid, (path, a, b) in CLIPS.items():
        x = load(os.path.join(oga, path))
        seg = x[int(a * SR) : (int(b * SR) if b else len(x))].copy()
        # Vorlauf bis kurz vor das Hauptereignis entfernen (damit das Timing zur Animation passt)
        on = np.argmax(np.abs(seg) > 0.3 * np.abs(seg).max())
        seg = normalize(fade(seg[max(0, on - int(0.03 * SR)) :], fin=0.01, fout=0.2), 0.8)
        e, s = sprite(f'fx_{cid}', [seg], len(seg) / SR)
        man['clips'][cid] = e
        total += s
        print(f'{cid:10s} {len(seg) / SR:.2f}s {s / 1024:.0f} KB')
    for surf, files in STEPS.items():
        vs = []
        for p in files:
            x = load(os.path.join(oga, p))
            on = np.argmax(np.abs(x) > 0.08 * np.abs(x).max())
            seg = x[max(0, on - int(0.002 * SR)) : on + int(0.42 * SR)].copy()
            vs.append(normalize(fade(seg, fout=0.4), 0.8))
        e, s = sprite(f'step_{surf}', vs, 0.42, 64)
        man['steps'][surf] = e
        total += s
        print(f'step {surf:6s} {len(vs)} {s / 1024:.0f} KB')
    print(f'gesamt {total / 1024:.0f} KB')
    with open(GEN, 'w') as fh:
        fh.write('// Automatisch erzeugt von tools/assets/prepare_sounds.py – nicht von Hand bearbeiten.\n')
        fh.write('export interface SoundSprite { file: string; slot: number; count: number }\n')
        fh.write('export const SOUND_MANIFEST: {\n  guns: Record<string, { near: SoundSprite; far: SoundSprite }>;\n')
        fh.write('  clips: Record<string, SoundSprite>;\n  steps: Record<string, SoundSprite>;\n} = ')
        fh.write(json.dumps(man, indent=2))
        fh.write(';\n')


if __name__ == '__main__':
    main()
