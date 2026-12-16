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
        n = shots(os.path.join(lib, near), 0.85)
        f = shots(os.path.join(lib, far), 1.5)
        if not n or not f:
            raise SystemExit(f'keine Schüsse gefunden: {gid}')
        e1, s1 = sprite(f'gun_{gid}_near', n, 0.85, 112)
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
