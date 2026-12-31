"""
Musik des Spiels: zuschneiden, auf gleiche Lautheit bringen und als MP3 mit fester Datenrate ablegen.

Quelle: ein Ordner mit den Originaldateien (<id>.mp3, Herkunft und Lizenz stehen in PIECES und in CREDITS.md).
Aufruf:  python3 -I tools/assets/prepare_music.py <quellordner>
Ausgabe: apps/web/public/assets/music/<id>.mp3 und apps/web/src/game/audio/musicManifest.gen.ts

Der Client packt nie ein ganzes Stück aus (4 Minuten wären 90 MB), sondern reiht kurze Abschnitte aneinander. Dafür muss
jeder MP3-Rahmen gleich groß sein und für sich stehen: 48 kHz, 128 kbit/s = 384 Byte je 24 ms, ohne Bit-Reservoir.
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'apps', 'web')
OUT = os.path.join(ROOT, 'public', 'assets', 'music')
GEN = os.path.join(ROOT, 'src', 'game', 'audio', 'musicManifest.gen.ts')
LUFS = -18.0
FRAME = 384

HOLIZNA = 'HoliznaCC0'
BUCKLEY = 'Scott Buckley'
CC0, BY = 'CC0 1.0', 'CC BY 4.0'
SB = 'https://www.scottbuckley.com.au/library/'
FMA = 'https://freemusicarchive.org/music/'
# id: (Titel, Künstler, Lizenz, von, bis, Einblenden, Ausblenden, Lautheit dazu, auch im Tester, Fundort)
PIECES = {
    # Titelbild: 16 s Aufbau, dann setzt der Schlag ein
    'neon': ('Neon', BUCKLEY, BY, 16.0, None, 2.0, 0, 0, True, SB + 'neon/'),
    # Insel am Tag
    'backtothesea': ('Back To The Sea', 'Shaloza', CC0, 0, None, 0, 0, 0, True, FMA + 'shaloza/tropical-house/back-to-the-sea-1/'),
    'blueskies': ('Blue Skies', HOLIZNA, CC0, 0, None, 0, 0, 0, True, FMA + 'holiznacc0/lazy-summer-lofi-1/blue-skiesmp3/'),
    'maalhos': ('Maalhos', 'Shaloza', CC0, 0, None, 0, 0, 0, False, FMA + 'shaloza/tropical-house/maalhos/'),
    'rooftops': ('Roof Tops', HOLIZNA, CC0, 0, None, 0, 0, 0, False, FMA + 'holiznacc0/summer-air-lo-fi/roof-tops/'),
    # Insel in der Nacht
    'citylights': ('City Lights', HOLIZNA, CC0, 0, None, 0, 0, 0, False, FMA + 'holiznacc0/be-happy-with-who-you-are/city-lights-1/'),
    'oceanmemory': ('Ocean Memory', HOLIZNA, CC0, 0, None, 0, 0, 0, True, FMA + 'holiznacc0/ocean-memory-lo-fi-chill/ocean-memory/'),
    'longday': ('The Last Long Day', HOLIZNA, CC0, 0, None, 0, 0, 0, True, FMA + 'holiznacc0/summer-air-lo-fi/the-last-long-day/'),
    'lostcity': ('Lost In The City', HOLIZNA, CC0, 0, None, 0, 0, 0, False, FMA + 'holiznacc0/lost/lost-in-the-city/'),
    # Harbor Bar (Musikbox)
    'bustedjazz': ('Busted Jazz', HOLIZNA, CC0, 0, None, 0, 0, 0, True, FMA + 'holiznacc0/lo-fi-and-chill/busted-jazz/'),
    'jazz3': ('3 (Jazz)', HOLIZNA, CC0, 0, None, 0, 0, 0, True, FMA + 'holiznacc0/busted-guitar-jazz/3-jazz/'),
    'ghostsurf': ('Ghost Surf Rock', 'Loyalty Freak Music', CC0, 0, None, 0, 0, 0, False, FMA + 'Loyalty_Freak_Music/WITCHY_BATTY_SPOOKY_HALLOWEEN_IN_SEPTEMBER_/Ghost_Surf_Rock/'),
    'makefunk': ('Make Funk', HOLIZNA, CC0, 0, None, 0, 0, 0, False, FMA + 'holiznacc0/bassic/make-funk/'),
    'electricdreams': ('Electric Dreams', BUCKLEY, BY, 0, None, 0, 0, 0, False, SB + 'electric-dreams/'),
    'unwind': ('Unwind', HOLIZNA, CC0, 0, None, 0, 0, 0, False, FMA + 'holiznacc0/kick-it-laid-back-hiphop/unwind/'),
    # Szenen
    'simulacra': ('Simulacra', BUCKLEY, BY, 44.0, 70.0, 0.4, 6.0, 1.5, True, SB + 'simulacra/'),
    'victorlux': ('Victor Lux', BUCKLEY, BY, 160.0, None, 0.6, 0, 1.5, True, SB + 'victor-lux/'),
    'undertow': ('Undertow', BUCKLEY, BY, 0, 44.0, 0, 9.0, 0, True, SB + 'undertow/'),
    'juggernaut': ('Juggernaut', BUCKLEY, BY, 126.0, None, 1.0, 0, 0, True, SB + 'juggernaut/'),
}


def run(*a):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', *a], capture_output=True)
    if r.returncode:
        sys.exit(r.stderr.decode()[-800:])
    return r.stderr.decode()


def loudness(path, trim):
    s = run('-i', path, '-af', f'{trim},ebur128=peak=true', '-f', 'null', '-').split('Summary')[-1]
    return float(re.search(r'I:\s+(-?[\d.]+)', s)[1]), float(re.search(r'Peak:\s+(-?[\d.]+)', s)[1])


def length(path):
    return float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout)


def end_of_sound(path):
    """Stille am Ende abschneiden (unter -50 dB)"""
    n = length(path)
    s = run('-i', path, '-af', 'silencedetect=n=-50dB:d=0.4', '-f', 'null', '-')
    t = [float(x) for x in re.findall(r'silence_start: ([\d.]+)', s)]
    return min(n, t[-1] + 0.3) if t and t[-1] > n - 12 else n


def main():
    src = sys.argv[1]
    only = set(sys.argv[2:])
    os.makedirs(OUT, exist_ok=True)
    man = {}
    for k, (title, artist, lic, a, b, fin, fout, extra, tester, url) in PIECES.items():
        path, out = os.path.join(src, k + '.mp3'), os.path.join(OUT, k + '.mp3')
        if not only or k in only:
            b = b or end_of_sound(path)
            trim = f'atrim={a}:{b},asetpts=PTS-STARTPTS'
            if fin:
                trim += f',afade=t=in:d={fin}'
            if fout:
                trim += f',afade=t=out:st={b - a - fout}:d={fout}'
            i, peak = loudness(path, trim)
            gain = min(LUFS + extra - i, -1.0 - peak)
            run('-y', '-i', path, '-map', '0:a', '-map_metadata', '-1', '-af', f'{trim},volume={gain:.2f}dB', '-ar', '48000', '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '128k',
                '-reservoir', '0', '-write_xing', '0', '-id3v2_version', '0', '-f', 'mp3', out)
        data = open(out, 'rb').read()
        assert len(data) % FRAME == 0 and all(data[o] == 0xFF and data[o + 1] & 0xE0 == 0xE0 for o in range(0, len(data), FRAME)), k
        s = len(data) // FRAME * 0.024
        man[k] = {'title': title, 'artist': artist, 'license': lic, 'url': url, 's': round(s, 3), **({'tester': True} if tester else {})}
        print(f'{k:16s} {s:6.1f} s  {len(data) / 1e6:5.2f} MB  {title} – {artist}', flush=True)
    for f in os.listdir(OUT):
        if f[:-4] not in PIECES:
            os.remove(os.path.join(OUT, f))
    with open(GEN, 'w', encoding='utf-8') as f:
        f.write('// Erzeugt von tools/assets/prepare_music.py – nicht von Hand ändern\n')
        f.write('export interface Piece {\n  title: string;\n  artist: string;\n  license: string;\n  url: string;\n  /** Länge in s */\n  s: number;\n  /** Liegt auch der gepackten Fassung zum Ausprobieren bei */\n  tester?: true;\n}\n')
        f.write('export const PIECES = {\n' + ''.join(f'  {k}: {json.dumps(v, ensure_ascii=False)},\n' for k, v in man.items()) + '} satisfies Record<string, Piece>;\n')
        f.write('export type PieceId = keyof typeof PIECES;\n')


main()
