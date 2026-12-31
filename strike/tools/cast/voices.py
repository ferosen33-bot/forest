#!/usr/bin/env python3
"""
Stimmen der Leute von SIGNAL BAY und der Radiostimme STATIC.

Alle Stimmen sind künstlich erzeugt, mit Piper aus frei nutzbaren Modellen (Datensätze CC0): „Thorsten-Voice“ (neutral und
emotional) und „Kerstin“. Jede Person bekommt eine eigene Tonhöhe, Sprechweise und einen eigenen Klang (Maske, Helm, Funk).
Modelle in <src_dir>/model ablegen (https://huggingface.co/rhasspy/piper-voices):
  thorsten.onnx(.json)  de/de_DE/thorsten/high
  emo.onnx(.json)       de/de_DE/thorsten_emotional/medium
  kerstin.onnx(.json)   de/de_DE/kerstin/low

Aufruf:  npx tsx tools/cast/lines.mts > lines.json && python3 -I tools/cast/voices.py <src_dir> lines.json
         (benötigt piper-tts, faster-whisper, numpy, ffmpeg)
Jede Zeile wird mehrmals erzeugt; eine Spracherkennung wählt die Aufnahme, die auch mit fertigem Klang am besten verstanden wird.
Ausgabe: apps/web/public/assets/sounds/cast.mp3 und apps/web/src/game/audio/castVoice.gen.ts
"""
import difflib
import hashlib
import json
import multiprocessing
import os
import re
import subprocess
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SR = 48000
MASK = 'highpass=f=130,lowpass=f=2600:p=2,equalizer=f=750:t=q:w=1.2:g=6,equalizer=f=1900:t=q:w=2:g=5'
# Person → Modell, Sprecher (nur emo: 0 amüsiert, 2 angewidert, 4 neutral, 5 müde, 6 überrascht, 7 flüsternd), Tonhöhe in
# Halbtönen (verschiebt auch den Klang der Stimme), Länge, Pause zwischen Sätzen (s), Klang
WHO = {
    'rauschen': ('thorsten', None, -0.6, 1.06, 0.42, 'radio'),
    'kamin': ('emo', 4, -1.8, 1.02, 0.25, MASK),
    'antenne': ('kerstin', None, 1.6, 0.94, 0.2, 'highpass=f=200,lowpass=f=6500,equalizer=f=2500:t=q:w=1:g=3'),
    'wespe': ('emo', 6, 2.0, 0.8, 0.06, 'highpass=f=150,lowpass=f=5200,equalizer=f=1500:t=q:w=1.4:g=3'),
    'elster': ('emo', 0, 0.8, 1.0, 0.28, 'highpass=f=140,equalizer=f=3200:t=q:w=1:g=3'),
    'uhu': ('emo', 7, -1.2, 1.08, 0.45, 'highpass=f=120,equalizer=f=4200:t=q:w=1:g=2'),
    'amboss': ('thorsten', None, -2.8, 1.03, 0.3, 'highpass=f=80,equalizer=f=160:t=q:w=1:g=3'),
    'prisma': ('kerstin', None, -0.2, 1.04, 0.3, 'highpass=f=160,equalizer=f=2800:t=q:w=1:g=3'),
    'bollwerk': ('thorsten', None, -4.2, 1.16, 0.55, 'highpass=f=70,aecho=0.8:0.6:11|17:0.45|0.3,lowpass=f=4200,equalizer=f=1100:t=q:w=1.5:g=4'),
    'kutter': ('emo', 5, -2.4, 0.98, 0.32, 'highpass=f=90,equalizer=f=220:t=q:w=1:g=3'),
    'hydrant': ('emo', 4, 1.0, 0.98, 0.25, 'highpass=f=150,lowpass=f=4200,equalizer=f=1200:t=q:w=1.2:g=4'),
    'polar': ('emo', 0, -2.2, 0.97, 0.25, 'highpass=f=80,equalizer=f=180:t=q:w=1:g=3'),
    'rune': ('kerstin', None, -2.0, 1.12, 0.4, 'highpass=f=100,equalizer=f=240:t=q:w=1:g=3'),
}

# Englische Namen in Lautschrift: Die Modelle kennen nur deutsche Aussprache. Der angezeigte Text bleibt, wie er ist
SAY = {'Static': 'Stättick', 'KRAWALL': 'Krawall', 'DEAD AIR': 'Dedd Ähr', 'Dead Air': 'Dedd Ähr', 'Jitter': 'Dschitter', 'Magpie': 'Mäggpai'}


def spoken(text):
    return re.sub('|'.join(SAY), lambda m: SAY[m[0]], text)


def run(x, af, rate=SR):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(rate), '-ac', '1', '-i', '-', '-af', af, '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-'], input=x.astype(np.float32).tobytes(), capture_output=True, check=True)
    return np.frombuffer(r.stdout, np.float32).astype(np.float64)


def trim(x, thr=0.012):
    i = np.nonzero(np.abs(x) > thr * np.abs(x).max() / 0.5)[0]
    return x[max(0, i[0] - 500): i[-1] + 2600]


def station(x, rng):
    """Mittelwelle: schmales Band, Röhrensättigung, Rauschen und Netzbrummen darunter, vorn der Zweiklang des Senders"""
    x = run(x / np.abs(x).max() * 0.8, 'highpass=f=190:p=2,lowpass=f=4300:p=2,acompressor=threshold=0.09:ratio=4:attack=4:release=120:makeup=3,equalizer=f=1700:t=q:w=1:g=4')
    x = np.tanh(x / np.abs(x).max() * 1.7) / np.tanh(1.7)
    pre, post = int(0.62 * SR), int(0.35 * SR)
    n = pre + len(x) + post
    y = np.zeros(n)
    y[pre:pre + len(x)] = x * 0.9
    t = np.arange(n) / SR
    for at, f in ((0.03, 622.25), (0.25, 830.6)):
        q = np.clip(t - at, 0, None)
        y += np.where(t > at, np.exp(-q * 7) * np.minimum(1, q * 90), 0) * (np.sin(2 * np.pi * f * q) + 0.3 * np.sin(4 * np.pi * f * q)) * 0.3
    hiss = run(rng.standard_normal(n) * 0.2, 'highpass=f=500,lowpass=f=4600')[:n]
    hiss = np.pad(hiss, (0, n - len(hiss))) / np.abs(hiss).max()
    fade = np.minimum(1, np.minimum(t / 0.12, (t[-1] - t) / 0.3))
    y += (hiss * (0.03 + 0.012 * np.sin(t * 2.3)) + 0.012 * np.sin(2 * np.pi * 100 * t)) * fade
    return y, pre


def clarity(ear, y, text):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-ar', '16000', '-f', 'f32le', '-'], input=np.concatenate([np.zeros(SR // 4), y, np.zeros(SR // 4)]).astype(np.float32).tobytes(), capture_output=True)
    got = ' '.join(q.text for q in ear.transcribe(np.frombuffer(r.stdout, np.float32), language='de', beam_size=2)[0]).strip()
    norm = lambda s: re.sub(r'[^a-zäöüß ]', '', s.lower()).strip()
    return max(difflib.SequenceMatcher(None, norm(t), norm(got)).ratio() for t in (text, spoken(text))), got


def work(job):
    from faster_whisper import WhisperModel
    from piper_tts import PiperVoice, SynthesisConfig
    src, lines, seed = job
    ear = WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=1)
    rng, models, out = np.random.default_rng(seed), {}, []
    for key, who, text in lines:
        name, speaker, semi, length, pause, tone = WHO[who]
        # Unveränderte Zeilen kommen aus dem Zwischenspeicher
        kept = os.path.join(src, 'cast_cache', hashlib.sha1(repr((spoken(text), WHO[who], 2)).encode()).hexdigest() + '.npy')
        if os.path.exists(kept):
            out.append((key, np.load(kept)))
            continue
        if name not in models:
            models[name] = PiperVoice.load(os.path.join(src, 'model', name + '.onnx'))
        v = models[name]
        rate = v.config.sample_rate
        k = 2 ** (semi / 12)
        best = (-1.0, '', None)
        for _ in range(5):
            parts = []
            # Tonhöhe über die Abtastrate: tiefere Stimmen klingen dadurch auch größer. Das Tempo gleicht die Länge aus.
            for c in v.synthesize(spoken(text), syn_config=SynthesisConfig(speaker_id=speaker, length_scale=length * k, noise_scale=0.35 if name == 'kerstin' else 0.6, noise_w_scale=0.4 if name == 'kerstin' else 0.6)):
                parts += [c.audio_float_array, np.zeros(int(pause * rate * k))]
            x = trim(run(np.concatenate(parts[:-1]).astype(np.float64), f'asetrate={int(rate * k)},aresample={SR}:filter_size=64:cutoff=0.97', rate))
            if tone == 'radio':
                y, pre = station(x, rng)
            else:
                y, pre = run(x / np.abs(x).max() * 0.7, tone + ',acompressor=threshold=0.12:ratio=2.5:attack=5:release=120:makeup=2'), 0
                y[-1500:] *= np.linspace(1, 0, 1500)
            y = np.tanh(y / np.sqrt(np.mean(y[pre:] ** 2)) * 0.13 * 1.05)
            c, got = clarity(ear, y[pre:], text)
            if c > best[0]:
                best = (c, got, y)
            if c > 0.96:
                break
        print(f'{best[0]:.2f} {key}{"" if best[0] > 0.9 else ": " + text + " => " + best[1]}', flush=True)
        out.append((key, best[2].astype(np.float32)))
        os.makedirs(os.path.dirname(kept), exist_ok=True)
        np.save(kept, out[-1][1])
    return out


def main():
    src, path = sys.argv[1:3]
    lines = json.load(open(path, encoding='utf-8'))
    order = {l[0]: i for i, l in enumerate(lines)}
    # Lange zuerst verteilen, dann sind die vier Prozesse etwa gleichzeitig fertig
    lines.sort(key=lambda l: -len(l[2]))
    with multiprocessing.get_context('spawn').Pool(4) as pool:
        got = [x for r in pool.imap_unordered(work, [(src, lines[i::4], i + 1) for i in range(4)]) for x in r]
    got.sort(key=lambda x: order[x[0]])
    gap, pos, parts, table = np.zeros(int(0.1 * SR), np.float32), 0, [], {}
    for key, y in got:
        table[key] = [round(pos / SR, 3), round(len(y) / SR, 3)]
        parts += [y, gap]
        pos += len(y) + len(gap)
    # Feste Datenrate ohne Vorspann: Das Spiel schneidet sich je Zeile die passenden 24-ms-Rahmen heraus (audio/speech.ts)
    out = os.path.join(ROOT, 'apps/web/public/assets/sounds/cast.mp3')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '64k', '-write_xing', '0', '-id3v2_version', '0', out], input=np.concatenate(parts).tobytes(), check=True)
    with open(os.path.join(ROOT, 'apps/web/src/game/audio/castVoice.gen.ts'), 'w', encoding='utf-8') as f:
        f.write('/** Erzeugt von tools/cast/voices.py: Beginn und Länge jeder Zeile in sounds/cast.mp3 (s) */\nexport const CAST_VOICE: Record<string, readonly [number, number]> = {\n')
        f.write(''.join(f'  {k}: [{a}, {n}],\n' for k, (a, n) in table.items()) + '};\n')
    print(len(got), 'Zeilen', round(pos / SR), 's', os.path.getsize(out) // 1024, 'KB')


if __name__ == '__main__':
    main()
