#!/usr/bin/env python3
"""
Funksprüche der Mitspieler und Musik von PROJECT STRIKE.

Stimme: künstlich erzeugt mit Piper aus den frei nutzbaren Modellen „Thorsten-Voice“ (Sprecher Thorsten Müller,
Datensatz CC0, https://github.com/thorstenMueller/Thorsten-Voice). Modelle in <src_dir>/model ablegen:
  thorsten.onnx(.json)  https://huggingface.co/rhasspy/piper-voices  de/de_DE/thorsten/high
  emo.onnx(.json)       https://huggingface.co/rhasspy/piper-voices  de/de_DE/thorsten_emotional/medium
Musik (CC0): „Dark Sci-Fi Audio Pack“ von SRG774, https://opengameart.org/content/dark-sci-fi-audio-pack
  ogg.zip entpackt nach <src_dir>/music/pack mit Vorsatz z_ (z_title.ogg, z_victory.ogg, z_transmission.ogg)

Aufruf:  python3 -I tools/assets/prepare_radio.py <src_dir> [--neu]     (benötigt piper-tts, faster-whisper, numpy, ffmpeg)
--neu erzeugt nur Sprüche, die im Manifest noch fehlen, und hängt sie ohne Neukodierung an die vorhandenen Aufnahmen an.
Jeder Spruch wird mehrmals erzeugt; eine Spracherkennung wählt die Aufnahme, die auch mit Funkklang am besten verstanden wird.
Ausgabe: apps/web/public/assets/sounds/radio_{a,b}.mp3, music_*.mp3 und apps/web/src/game/audio/radioManifest.gen.ts
"""
import difflib
import json
import multiprocessing
import os
import re
import subprocess
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'apps/web/public/assets/sounds')
GEN = os.path.join(ROOT, 'apps/web/src/game/audio/radioManifest.gen.ts')
SR = 48000
VOICE_SR = 22050  # Ausgabe der Sprachsynthese

# Kennung → Varianten (die Kennungen stehen als RadioId in packages/shared/src/protocol.ts)
LINES = {
    'reload': ['Ich lade nach!', 'Muss nachladen!', 'Magazin leer, ich lade nach!'],
    'frag': ['Achtung, Granate!', 'Ich werfe eine Granate!'],
    'flash': ['Achtung, Blendgranate!', 'Nicht hinsehen, Blendgranate!'],
    'smoke': ['Ich werfe Rauch!', 'Rauchgranate ist unterwegs!'],
    'fire': ['Achtung, Brandgranate!', 'Ich lege Feuer!'],
    'enemy': ['Gegner gesichtet!', 'Feindkontakt!', 'Da vorne ist einer!'],
    'enemyA': ['Gegner bei Alpha!', 'Sie kommen über Alpha!'],
    'enemyB': ['Gegner bei Bravo!', 'Sie kommen über Bravo!'],
    'goA': ['Wir gehen auf Alpha.', 'Alle zu Punkt Alpha!'],
    'goB': ['Wir gehen auf Bravo.', 'Alle zu Punkt Bravo!'],
    'go': ['Los geht es!', 'Vorwärts, wir bleiben zusammen!'],
    'plant': ['Ich lege die Bombe, gebt mir Deckung!'],
    'plantedA': ['Die Bombe liegt bei Alpha!', 'Bombe scharf, Punkt Alpha!'],
    'plantedB': ['Die Bombe liegt bei Bravo!', 'Bombe scharf, Punkt Bravo!'],
    'defuse': ['Ich entschärfe, gebt mir Deckung!'],
    'bombDown': ['Die Bombe liegt am Boden!'],
    'bombUp': ['Ich habe die Bombe.'],
    'kill': ['Gegner ausgeschaltet!', 'Ziel erledigt!', 'Ich hab ihn erwischt!'],
    'manDown': ['Wir haben einen verloren!', 'Mann am Boden!'],
    'hurt': ['Ich bin getroffen!', 'Brauche Unterstützung!'],
    'last': ['Nur noch einer übrig!'],
    'win': ['Gute Arbeit, Team!', 'Sauber gemacht!'],
    'lose': ['Das holen wir uns zurück.', 'Verdammt!'],
    'zRun': ['Lauft weiter!', 'Nicht stehen bleiben!'],
    'zMany': ['Es werden immer mehr!', 'Sie kommen von hinten!'],
    'zHold': ['Stellung halten!', 'Haltet sie auf!'],
    # Funkmenü (von Hand ausgelöst) und Antworten der Bots
    'help': ['Ich brauche Hilfe!', 'Brauche sofort Unterstützung!'],
    'cover': ['Gebt mir Deckung!'],
    'back': ['Rückzug, sofort zurück!', 'Alle zurück!'],
    'hold': ['Position halten!', 'Bleibt, wo ihr seid!'],
    'follow': ['Folgt mir!', 'Mir nach!'],
    'clear': ['Hier ist niemand.', 'Bereich ist sicher.'],
    'yes': ['Verstanden!', 'Alles klar!'],
    'no': ['Negativ, geht nicht!'],
    'nice': ['Guter Schuss!', 'Stark gemacht!'],
    # Absprachen der Bots: Kauf, Angriffsplan, Waffe retten, Waffe abgeben
    'save': ['Wir sparen diese Runde.', 'Kein Geld ausgeben, wir sparen.'],
    'force': ['Kauft alles, was geht!', 'Wir kaufen trotzdem!'],
    'execute': ['Erst Rauch, dann alle zusammen rein!', 'Wartet auf den Rauch!'],
    'fakeA': ['Wir täuschen Alpha nur an!', 'Ablenkung bei Punkt Alpha!'],
    'fakeB': ['Wir täuschen Bravo nur an!', 'Ablenkung bei Punkt Bravo!'],
    'rush': ['Schnell rein, nicht stehen bleiben!', 'Wir überrennen sie!'],
    'keep': ['Das wird nichts, rettet eure Waffen!', 'Zu riskant, ich rette meine Waffe!'],
    'gift': ['Hier, nimm die Waffe!', 'Die Waffe ist für dich!'],
}
CALM = {'goA', 'goB', 'bombUp', 'win', 'lose', 'clear', 'yes', 'no', 'nice', 'save', 'gift'}

# Name → (Datei, Start s, Länge s, Einblenden, Ausblenden, Tempo, Schleifen-Überblendung oder 0, Kanäle, kbit/s, LUFS-Ziel dB RMS)
MUSIC = {
    'menu': ('z_title.ogg', 0.0, 94.0, 0, 0, 1.0, 4.0, 2, 192, -21.0),
    'win': ('z_victory.ogg', 0.0, 5.4, 0.01, 1.6, 1.0, 0, 2, 192, -17.0),
    'lose': ('z_transmission.ogg', 6.6, 5.4, 0.25, 2.6, 0.84, 0, 2, 192, -19.0),
}


def encode(x, sr, name, kbps, ch=1):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(sr), '-ac', str(ch), '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', os.path.join(OUT, name)],
                       input=x.astype(np.float32).tobytes())
    if p.returncode:
        raise SystemExit('ffmpeg')
    print(name, os.path.getsize(os.path.join(OUT, name)) // 1024, 'KB')


def filt(x, af, sr=SR):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(sr), '-ac', '1', '-i', '-', '-af', af, '-f', 'f32le', '-ar', str(sr), '-ac', '1', '-'],
                       input=x.astype(np.float32).tobytes(), capture_output=True)
    return np.frombuffer(r.stdout, np.float32).copy()


def up(x):
    """Sprachsynthese auf die Ausgaberate bringen"""
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(VOICE_SR), '-ac', '1', '-i', '-', '-af', f'aresample={SR}:filter_size=64:cutoff=0.97', '-f', 'f32le', '-'],
                       input=x.astype(np.float32).tobytes(), capture_output=True)
    return np.frombuffer(r.stdout, np.float32).astype(np.float64)


def trim(x, thr=0.012):
    i = np.nonzero(np.abs(x) > thr * np.abs(x).max() / 0.5)[0]
    return x[max(0, i[0] - 430): i[-1] + 1950]


def radio(x, rng):
    """Digitales Headset-Funkgerät: breites Sprechband, Kompression, etwas Sättigung, Tastenklick vorn, kurze Rauschfahne hinten"""
    x = filt(x / np.abs(x).max() * 0.8, 'highpass=f=170:p=2,acompressor=threshold=0.1:ratio=3:attack=4:release=90:makeup=2.5,equalizer=f=420:t=q:w=1:g=-3,equalizer=f=2700:t=q:w=0.8:g=5,equalizer=f=6000:t=q:w=1:g=3,lowpass=f=8500:p=2')
    x = np.tanh(x / np.abs(x).max() * 1.15) / np.tanh(1.15)
    pre, post = int(0.05 * SR), int(0.13 * SR)
    n = filt(rng.standard_normal(len(x) + pre + post) * 0.3, 'highpass=f=900,lowpass=f=7000')[: len(x) + pre + post]
    y = np.zeros(len(n))
    y[pre:pre + len(x)] = x
    env = np.full(len(n), 0.010)
    env[-post:] = 0.15 * np.exp(-np.linspace(0, 3.5, post))
    env[:pre] = np.linspace(0.01, 0.06, pre)
    y = y + n / np.abs(n).max() * env
    k = np.arange(200)
    click = np.exp(-k / 30) * np.sin(k * 0.41) * 0.3
    y[:200] += click
    y[-post:-post + 200] += click * 0.7
    y[-130:] *= np.linspace(1, 0, 130)
    y = np.tanh(y * 1.05)
    return y / np.sqrt(np.mean(y[pre:pre + len(x)] ** 2)) * 0.17


def clarity(model, y, text):
    """Wie gut eine Spracherkennung den Spruch versteht (0..1)"""
    z = np.concatenate([np.zeros(SR // 4), y, np.zeros(SR // 4)])
    r = subprocess.run(['ffmpeg', '-v', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-ar', '16000', '-f', 'f32le', '-'], input=z.astype(np.float32).tobytes(), capture_output=True)
    got = ' '.join(q.text for q in model.transcribe(np.frombuffer(r.stdout, np.float32), language='de', beam_size=3)[0])
    norm = lambda s: re.sub(r'[^a-zäöüß ]', '', s.lower().replace('bravo', 'brawo')).strip()
    return difflib.SequenceMatcher(None, norm(text), norm(got)).ratio(), got.strip()


def voice_set(job):
    from faster_whisper import WhisperModel
    from piper_tts import PiperVoice, SynthesisConfig
    src, v, keys = job
    model = PiperVoice.load(os.path.join(src, 'model', 'thorsten.onnx' if v == 'a' else 'emo.onnx'))
    ear = WhisperModel('small', device='cpu', compute_type='int8', cpu_threads=2)

    def cfg(calm):
        if v == 'a':
            return SynthesisConfig(length_scale=1.02 if calm else 0.96, noise_scale=0.7, noise_w_scale=0.7)
        # Sprecher 1 = wütend/gepresst, 4 = neutral
        return SynthesisConfig(speaker_id=4 if calm else 1, length_scale=1.02 if calm else 1.0, noise_scale=0.5, noise_w_scale=0.33)

    rng = np.random.default_rng(5)
    pos, parts, table = 0, [], {}
    for key, texts in LINES.items():
        if key not in keys:
            continue
        table[key] = []
        for t in texts:
            best = (-1.0, '', None)
            for k in range(6):
                # ab dem dritten Versuch die neutrale Sprechweise zulassen
                x = np.concatenate([c.audio_float_array for c in model.synthesize(t, syn_config=cfg(key in CALM or k >= 3))])
                y = radio(trim(up(np.asarray(x, np.float64))), rng)
                c, got = clarity(ear, y, t)
                if c > best[0]:
                    best = (c, got, y)
                if c > 0.95:
                    break
            if best[0] < 0.85:
                print(f'  undeutlich {v} {key} {best[0]:.2f}: {t} => {best[1]}', flush=True)
            y = best[2]
            table[key].append([round(pos / SR, 3), round(len(y) / SR, 3)])
            gap = np.zeros(int(0.12 * SR))
            parts += [y, gap]
            pos += len(y) + len(gap)
    pcm = np.concatenate(parts)
    if len(keys) == len(LINES):
        encode(pcm, SR, f'radio_{v}.mp3', 128)
    else:
        at = append(pcm, f'radio_{v}.mp3')
        table = {k: [[round(a + at, 3), n] for a, n in x] for k, x in table.items()}
    return v, {'file': f'sounds/radio_{v}.mp3', 'lines': table}


def decode(path):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True)
    return np.frombuffer(r.stdout, np.float32)


def append(pcm, name):
    """Hängt eine Aufnahme an eine vorhandene MP3 an (Datenstrom kopiert, nicht neu kodiert) und liefert ihren Beginn in s"""
    old, new, lst, out = os.path.join(OUT, name), os.path.join(OUT, 'neu_' + name), os.path.join(OUT, name + '.txt'), os.path.join(OUT, 'ganz_' + name)
    encode(pcm, SR, 'neu_' + name, 128)
    with open(lst, 'w') as f:
        f.write(f"file '{old}'\nfile '{new}'\n")
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', out], check=True)
    # Kodierer-Vorlauf an der Nahtstelle: den tatsächlichen Beginn im Ergebnis suchen statt rechnen
    y, near = decode(out), len(decode(old))
    lo, m = near - SR // 5, SR * 2
    part = y[lo:lo + m + SR // 2]
    n = len(part) + m
    c = np.fft.irfft(np.fft.rfft(part, n) * np.conj(np.fft.rfft(pcm[:m].astype(np.float32), n)), n)[: SR // 2]
    at = (lo + int(np.argmax(c))) / SR
    os.replace(out, old)
    os.remove(new)
    os.remove(lst)
    return at


def voices(src, had):
    with multiprocessing.get_context('spawn').Pool(2) as pool:
        got = dict(pool.map(voice_set, [(src, v, [k for k in LINES if k not in had.get(v, {})]) for v in 'ab']))
    for v, s in got.items():
        lines = {**had.get(v, {}), **s['lines']}
        s['lines'] = {k: lines[k] for k in LINES}
    return got


def known():
    """Vorhandene Abschnitte je Stimme und die Musikangaben aus dem Manifest"""
    t = open(GEN, encoding='utf-8').read()
    out = {}
    for v, body in re.findall(r'radio_([ab])\.mp3",\s*lines: \{\n(.*?)\n    \},', t, re.S):
        out[v] = {k: json.loads(a) for k, a in re.findall(r'^\s+(\w+): (\[.*\]),$', body, re.M)}
    return out, json.loads(re.search(r'export const MUSIC[^=]*= (\{.*\});', t).group(1))


def music(src):
    out = {}
    sr = 44100
    for name, (f, start, length, fin, fout, tempo, xf, ch, kbps, rms) in MUSIC.items():
        r = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(start), '-t', str(length), '-i', os.path.join(src, 'music/pack', f), '-af', f'asetrate=44100*{tempo},aresample=44100', '-ac', str(ch), '-ar', str(sr), '-f', 'f32le', '-'], capture_output=True)
        x = np.frombuffer(r.stdout, np.float32).reshape(-1, ch).astype(np.float64)
        if xf:
            n = int(xf * sr)
            t = np.linspace(0, np.pi / 2, n)[:, None]
            body = x[:-n].copy()
            body[:n] = x[:n] * np.sin(t) + x[-n:] * np.cos(t)
            pad = int(0.25 * sr)
            x = np.concatenate([body[-pad:], body, body[:pad]])
        if fin:
            n = int(fin * sr)
            x[:n] *= np.linspace(0, 1, n)[:, None]
        if fout:
            n = int(fout * sr)
            x[-n:] *= (np.linspace(1, 0, n) ** 1.6)[:, None]
        x *= 10 ** (rms / 20) / np.sqrt(np.mean(x ** 2))
        x /= max(1, np.abs(x).max() / 0.95)
        encode(x, sr, f'music_{name}.mp3', kbps, ch)
        out[name] = {'file': f'sounds/music_{name}.mp3', **({'loop': [0.25, round(len(x) / sr - 0.25, 3)]} if xf else {})}
    return out


def main():
    src = sys.argv[1]
    had, m = known() if '--neu' in sys.argv else ({}, None)
    v = voices(src, had)
    m = m or music(src)
    js = json.dumps
    with open(GEN, 'w') as f:
        f.write('// Automatisch erzeugt von tools/assets/prepare_radio.py – nicht von Hand bearbeiten.\n')
        f.write("import type { RadioId } from '@strike/shared';\n")
        f.write('/** [Start s, Länge s] je Variante */\nexport type RadioLines = Record<RadioId, [number, number][]>;\n')
        f.write('export const RADIO_VOICES: { file: string; lines: RadioLines }[] = [\n')
        for s in v.values():
            f.write(f"  {{\n    file: {js(s['file'])},\n    lines: {{\n")
            for k, a in s['lines'].items():
                f.write(f'      {k}: {js(a)},\n')
            f.write('    },\n  },\n')
        f.write('];\n')
        f.write('/** Text der Varianten (Untertitel) */\nexport const RADIO_TEXT: Record<RadioId, string[]> = {\n')
        for k, a in LINES.items():
            f.write(f'  {k}: {js(a, ensure_ascii=False)},\n')
        f.write('};\n')
        f.write(f"export const MUSIC: Record<{' | '.join(js(k) for k in m)}, {{ file: string; loop?: [number, number] }}> = {js(m)};\n")


if __name__ == '__main__':
    main()
