#!/usr/bin/env python3
"""
Bereitet die Umgebungsatmo (Ambience) von PROJECT STRIKE aus CC0-Aufnahmen von OpenGameArt auf.

Quellen (alle CC0, siehe CREDITS.md) – Dateien in <src_dir> mit diesen Namen ablegen
(Leerzeichen im Original-Dateinamen durch _ ersetzt):
  amb_outdoor1_loop.ogg        https://opengameart.org/content/amb-outside-1                (kresiek-the-furry)
  birds-isaiah658_0.ogg        https://opengameart.org/content/ambient-bird-sounds          (isaiah658)
  busy_cyberworld.ogg          https://opengameart.org/content/scifi-city-ambient-loop      (TinyWorlds)
  gatve_Varniu_2.ogg           https://opengameart.org/content/high-traffic-road-sounds     (IgnasD)
  wind_bg2.wav                 https://opengameart.org/content/mild-wind-background-noise   (bashar3a,
                               Original-Name "wind background noise 2.wav")
  siren_0.mp3                  https://opengameart.org/content/sirens-and-alarm-noise       (aquinn)
  Seagull_Ambient_{1,3..7}.wav https://opengameart.org/content/solo-seagull-sound-effects   (rango-mango)
  dark/dark_ambiences/ambience-{1..5}.wav
                               https://opengameart.org/content/dark-ambiences (ogrebane, Archiv dark_ambiences.zip)
  sfx_zonec_largefanloop.wav   https://opengameart.org/content/sound-effect-large-fan-loop  (Kresiek The Furry)
  loop_generator_1.mp3         https://opengameart.org/content/generator-loop               (YCbCr)
  fire.wav                     https://opengameart.org/content/fireplace-sound-loop         (StarNinjas)
  steam/steam hisses - Marker #{1..5}.wav
                               https://opengameart.org/content/steam-release-sounds (bart, Archiv steam_hisses.zip)

Aufruf:  python3 -I tools/assets/prepare_ambience.py <src_dir>
Ausgabe: apps/web/public/assets/sounds/amb_*.mp3 und apps/web/src/game/audio/ambienceManifest.gen.ts

Flächen („Beds“): Ausschnitt → Hoch-/Tiefpass → Pegel auf gleiche Lautheit (RMS) → nahtlose Schleife durch
Überblendung von Ende und Anfang (gleiche Leistung). Damit die Schleife auch dann nahtlos bleibt, wenn ein
Browser beim MP3-Dekodieren die Encoder-Verzögerung nicht entfernt, enthält die Datei vor und hinter der
Schleife je 0,5 s ihrer eigenen periodischen Fortsetzung; das Spiel spielt nur loopStart..loopEnd.
Einzelgeräusche (Möwen, ferne Sirene, dunkle Drones) als Sprite mit fester Slot-Länge wie prepare_sounds.py.
Benötigt ffmpeg (mit libmp3lame) und numpy.
"""
import json
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'apps/web/public/assets/sounds')
GEN = os.path.join(ROOT, 'apps/web/src/game/audio/ambienceManifest.gen.ts')
SR = 48000
PAD = 0.5  # s periodische Fortsetzung vor/nach der Schleife
XF = 2.0  # s Überblendung an der Schleifennaht

# name -> (Datei, Start s, Länge s, Hochpass Hz, Tiefpass Hz oder None[, Überblendung s])
# fan/motor sind Schleifen für Klangquellen an Map-Objekten (Klimageräte, Radar, Hubschrauber, Feuer).
BEDS = {
    'outdoor': ('amb_outdoor1_loop.ogg', 0.0, 26.0, 60, None),
    'birds': ('birds-isaiah658_0.ogg', 0.5, 26.0, 900, None),
    'hum': ('busy_cyberworld.ogg', 0.0, 26.0, 50, 11000),
    'traffic': ('gatve_Varniu_2.ogg', 2.0, 40.0, 45, 7000),
    'wind': ('wind_bg2.wav', 0.0, 40.0, 35, 16000),
    'fan': ('sfx_zonec_largefanloop.wav', 1.0, 20.0, 40, 14000),
    'motor': ('loop_generator_1.mp3', 0.1, 4.2, 30, 10000, 1.0),
    'fire': ('fire.wav', 0.5, 24.0, 140, None),
}
BED_RMS_DB = -21.0

# Sprite -> (Slot-Länge s, [(Datei, Start, Ende|None)], Hochpass, Tiefpass, Spitzenpegel dBFS)
SPRITES = {
    'gull': (4.0, [('Seagull_Ambient_%d.wav' % i, 0.0, None) for i in (1, 3, 4, 5, 6, 7)], 320, None, -3.0),
    'siren': (5.0, None, 200, 6000, -4.0),  # Segmente werden automatisch erkannt
    'drone': (4.8, [('dark/dark_ambiences/ambience-%d.wav' % i, 0.0, None) for i in (1, 2, 3, 4, 5)], 30, 9000, -3.0),
    'steam': (1.9, [('steam/steam hisses - Marker #%d.wav' % i, 0.0, None) for i in (1, 2, 3, 4, 5)], 150, None, -4.0),
}


def load(path, start=0.0, dur=None):
    cmd = ['ffmpeg', '-v', 'error', '-ss', str(start)]
    if dur is not None:
        cmd += ['-t', str(dur)]
    cmd += ['-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']
    b = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(b, np.float32).astype(np.float64)


def fft_filter(x, hp=None, lp=None, order=2):
    """Nullphasiger FFT-Hoch-/Tiefpass (Butterworth-Betrag)."""
    n = len(x)
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    g = np.ones_like(f)
    if hp:
        g *= 1 / np.sqrt(1 + (hp / np.maximum(f, 1e-3)) ** (2 * order))
    if lp:
        g *= 1 / np.sqrt(1 + (f / lp) ** (2 * order))
    return np.fft.irfft(X * g, n)


def rms_db(x):
    return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)


def make_loop(x, length, xf_s=XF):
    """Schleife der Länge `length` Samples: Ende wird mit gleicher Leistung in den Anfang überblendet."""
    xf = int(xf_s * SR)
    assert len(x) >= length + xf, 'Quelle zu kurz für Schleife'
    t = np.linspace(0, 1, xf)
    fin, fout = np.sin(t * np.pi / 2), np.cos(t * np.pi / 2)
    y = x[:length].copy()
    y[:xf] = x[:xf] * fin + x[length:length + xf] * fout
    return y


def encode(y, name, kbps):
    path = os.path.join(OUT, name)
    pcm = np.clip(y, -1, 1).astype(np.float32).tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-',
                    '-codec:a', 'libmp3lame', '-b:a', '%dk' % kbps, path], input=pcm, check=True)
    return os.path.getsize(path)


def siren_segments(path):
    """Erkennt zusammenhängende laute Abschnitte (≥ 2 s) der Sirenen-Sammlung."""
    x = load(path)
    w = int(0.05 * SR)
    r = np.array([rms_db(x[i:i + w]) for i in range(0, len(x) - w, w)])
    on = r > -26
    segs, i = [], 0
    while i < len(on):
        if on[i]:
            j = i
            while j < len(on) and on[j]:
                j += 1
            if (j - i) * 0.05 >= 2.0:
                segs.append((i * 0.05, j * 0.05))
            i = j
        else:
            i += 1
    return segs


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(1)
    src = sys.argv[1]
    os.makedirs(OUT, exist_ok=True)
    manifest = {'beds': {}, 'sprites': {}}
    for name, spec in BEDS.items():
        fn, start, dur, hp, lp = spec[:5]
        xf = spec[5] if len(spec) > 5 else XF
        length = int(dur * SR)
        x = load(os.path.join(src, fn), start, dur + xf + 0.1)
        x = fft_filter(x, hp, lp)
        loop = make_loop(x, length, xf)
        loop *= 10 ** ((BED_RMS_DB - rms_db(loop)) / 20)
        peak = np.abs(loop).max()
        if peak > 0.95:
            loop *= 0.95 / peak
        pad = int(PAD * SR)
        reps = int(np.ceil(pad / length)) + 1  # kurze Schleifen: Vor-/Nachlauf aus mehreren Durchgängen
        tiled = np.tile(loop, reps)
        y = np.concatenate([tiled[-pad:], loop, tiled[:pad]])
        size = encode(y, 'amb_%s.mp3' % name, 160)
        manifest['beds'][name] = {'file': 'sounds/amb_%s.mp3' % name, 'loopStart': PAD, 'loopEnd': round(PAD + length / SR, 6)}
        print('bed %-8s %5.1f s  rms %.1f dB  %d KB' % (name, length / SR, rms_db(loop), size // 1024))
    for name, (slot, clips, hp, lp, peak_db) in SPRITES.items():
        if clips is None:
            segs = siren_segments(os.path.join(src, 'siren_0.mp3'))
            # die ersten vier verschiedenen Abschnitte, auf Slot-Länge gekürzt
            clips = [('siren_0.mp3', a, min(b, a + slot - 0.6)) for a, b in segs[:4]]
        n = int(slot * SR)
        out = np.zeros(n * len(clips))
        for k, (fn, a, b) in enumerate(clips):
            x = load(os.path.join(src, fn), a, None if b is None else b - a)
            x = fft_filter(x, hp, lp)[: n - int(0.05 * SR)]
            fi, fo = int(0.01 * SR), int(min(0.25, len(x) / SR / 4) * SR)
            x[:fi] *= np.linspace(0, 1, fi)
            x[-fo:] *= np.linspace(1, 0, fo)
            x *= 10 ** (peak_db / 20) / (np.abs(x).max() + 1e-12)
            out[k * n:k * n + len(x)] = x
        size = encode(out, 'amb_%s.mp3' % name, 160)
        manifest['sprites'][name] = {'file': 'sounds/amb_%s.mp3' % name, 'slot': slot, 'count': len(clips)}
        print('sprite %-6s %d × %.1f s  %d KB' % (name, len(clips), slot, size // 1024))
    with open(GEN, 'w') as f:
        f.write('// Automatisch erzeugt von tools/assets/prepare_ambience.py – nicht von Hand bearbeiten.\n')
        f.write("import type { SoundSprite } from './soundManifest.gen';\n")
        f.write('export interface AmbienceBed { file: string; loopStart: number; loopEnd: number }\n')
        f.write('export const AMBIENCE_MANIFEST: { beds: Record<string, AmbienceBed>; sprites: Record<string, SoundSprite> } = ')
        f.write(json.dumps(manifest, indent=2))
        f.write(';\n')
    print('->', GEN)


if __name__ == '__main__':
    main()
