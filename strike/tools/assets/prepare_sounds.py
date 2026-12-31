#!/usr/bin/env python3
"""
Klänge von PROJECT STRIKE: aus frei lizenzierten Aufnahmen geschnitten, geschichtet und gemastert.

Aufruf:  python3 -I tools/assets/prepare_sounds.py <schüsse> <mechanik> <fsd> [nur,diese,gruppen]
  <schüsse>   entpackter Ordner „Prepared SFX Library“ (The Free Firearm Sound Library, CC0, 96 kHz/24 Bit Stereo)
  <mechanik>  Ordner mit den Nachlade- und Schrittpaketen (Unterordner je Paket, siehe CREDITS.md)
  <fsd>       Ordner mit einzelnen Aufnahmen aus FSD50K als <nummer>.wav (Liste mit Urhebern: CREDITS.md);
              Bezug: https://huggingface.co/datasets/Fhrozen/FSD50k  clips/{dev,eval}/<nummer>.wav

Ausgabe: apps/web/public/assets/sounds/*.mp3 (48 kHz, 256 kbit/s Stereo bzw. 160–192 kbit/s Mono) und
         apps/web/src/game/audio/soundManifest.gen.ts. Mehrere Klänge liegen als Sprites in einer Datei.

Schüsse (eigen): Nahaufnahme (Knall, Stereo) + dieselbe Aufnahme tiefer gestimmt und tiefpassgefiltert (Körper)
  + Mitteldistanz-Aufnahme derselben Waffe mit ihrem echten Nachhall (bis 2 s) + Verschluss aus einer
  Metall-Aufnahme → sanfte Sättigung, Limiter mit Vorausschau (−1 dBFS), gleiche Lautheit je Waffenklasse.
Rein errechnet sind nur: Bombe (Piepser), Menü- und Treffertöne, Überschall-Knall und Hallräume.
Filter sind minimalphasig (kein Vorschwingen vor dem Knall). Benötigt ffmpeg (libmp3lame) und numpy.
"""
import json
import multiprocessing as mp
import os
import subprocess
import sys

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'apps/web/public/assets/sounds')
GEN = os.path.join(ROOT, 'apps/web/src/game/audio/soundManifest.gen.ts')
SR = 48000
LIB = OGA = FSD = ''


# ------------------------------------------------------------------ Signalverarbeitung (Felder: Proben × Kanäle)

def load(path, ch=2):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', str(ch), '-af', f'aresample={SR}:filter_size=64:cutoff=0.97', '-f', 'f32le', '-'], capture_output=True, check=True)
    x = np.frombuffer(r.stdout, np.float32).reshape(-1, ch).astype(np.float64)
    return x - x.mean(0)


def fsd(i, a=0.0, b=None, ch=1):
    x = load(os.path.join(FSD, f'{i}.wav'), ch)
    return x[int(a * SR):int(b * SR) if b else None].copy()


def pad(x, n):
    return x[:n] if len(x) >= n else np.concatenate([x, np.zeros((n - len(x), x.shape[1]))])


def st(x):
    return x if x.shape[1] == 2 else np.repeat(x, 2, 1)


def mono(x):
    return x.mean(1, keepdims=True)


def db(v):
    return 10 ** (v / 20)


def eq(x, *pts):
    """Minimalphasiger EQ: Stützpunkte (Hz, dB), dazwischen linear über log(f)."""
    n = 1 << int(np.ceil(np.log2(len(x) + 8192)))
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 1.0)
    fs, g = zip(*pts)
    mag = np.interp(np.log10(f), np.log10(fs), g) * np.log(10) / 20
    c = np.fft.irfft(mag, n)
    w = np.zeros(n)
    w[0] = w[n // 2] = 1
    w[1:n // 2] = 2
    H = np.exp(np.fft.rfft(c * w))
    return np.fft.irfft(np.fft.rfft(x, n, 0) * H[:, None], n, 0)[:len(x)]


def hp(x, f):
    return eq(x, (10, -48), (f * 0.35, -30), (f * 0.7, -6), (f, -1), (f * 1.3, 0), (24000, 0))


def lp(x, f):
    return eq(x, (10, 0), (f * 0.7, 0), (f, -3), (f * 2, -18), (f * 4, -40), (24000, -60))


def pitch(x, r):
    """Tonhöhe (und Länge) um den Faktor r ändern; r < 1 = tiefer und länger."""
    if abs(r - 1) < 1e-4:
        return x
    n = len(x)
    up = np.fft.irfft(np.fft.rfft(x, axis=0), n * 6, 0) * 6
    if r > 1:
        up = lp(up, SR / 12 / r * 0.95) if r > 1.02 else up
    p = np.arange(0, (n - 1) * 6, r * 6)
    i = p.astype(int)
    k = (p - i)[:, None]
    return up[i] * (1 - k) + up[np.minimum(i + 1, len(up) - 1)] * k


def conv(x, h):
    n = 1 << int(np.ceil(np.log2(len(x) + len(h))))
    return np.fft.irfft(np.fft.rfft(st(x), n, 0) * np.fft.rfft(st(h), n, 0), n, 0)[:len(x) + len(h) - 1]


def env(n, a, d):
    t = np.arange(n) / SR
    return ((1 - np.exp(-t / a)) * np.exp(-t / d))[:, None]


def fade(x, fin=0.001, fout=0.05):
    a, b = min(len(x), max(1, int(fin * SR))), min(len(x), max(1, int(fout * SR)))
    x = x.copy()
    x[:a] *= np.linspace(0, 1, a)[:, None]
    x[-b:] *= (0.5 + 0.5 * np.cos(np.linspace(0, np.pi, b)))[:, None]
    return x


def peak(x):
    return np.abs(x).max() + 1e-12


def norm(x, p=1.0):
    return x * (p / peak(x))


def add(dst, x, t=0.0, g=1.0):
    """x ab Zeitpunkt t (s) in dst mischen"""
    a = int(t * SR)
    n = min(len(x), len(dst) - a)
    if n > 0:
        dst[a:a + n] += (st(x) if dst.shape[1] == 2 else mono(x))[:n] * g
    return dst


def pan(x, p):
    """gleichmäßige Leistung; p = −1 (links) … 1 (rechts)"""
    a = (p + 1) * np.pi / 4
    return mono(x) * np.array([[np.cos(a), np.sin(a)]]) * np.sqrt(2)


def sat(x, drive):
    """Sättigung mit vierfacher Überabtastung (keine Spiegelfrequenzen), Spitze bleibt 1"""
    x = norm(x)
    n = len(x)
    up = np.fft.irfft(np.fft.rfft(x, axis=0), n * 4, 0) * 4
    y = np.tanh(drive * up) / np.tanh(drive)
    return np.fft.irfft(np.fft.rfft(y, axis=0)[:n // 2 + 1], n, 0) / 4


def comp(x, thr, ratio, att=0.004, rel=0.09):
    """Kompressor auf dem gemeinsamen Pegel beider Kanäle"""
    n = 48
    e = np.sqrt((pad(x, -(-len(x) // n) * n).reshape(-1, n, x.shape[1]) ** 2).mean((1, 2))) + 1e-9
    g = np.minimum(0, (thr - 20 * np.log10(e)) * (1 - 1 / ratio))
    s, y = 0.0, np.empty_like(g)
    ka, kr = np.exp(-n / SR / att), np.exp(-n / SR / rel)
    for i, v in enumerate(g):
        k = ka if v < s else kr
        s = v + (s - v) * k
        y[i] = s
    return x * db(np.interp(np.arange(len(x)), np.arange(len(y)) * n, y))[:, None]


def despike(x, over=2.0):
    """Klicks (fallende Hülsen, Verschluss) aus einem Nachhall nehmen: nichts ragt weit über den Median der Umgebung"""
    n = SR // 500
    e = np.sqrt((pad(x, -(-len(x) // n) * n).reshape(-1, n, x.shape[1]) ** 2).mean((1, 2))) + 1e-9
    w = 20
    q = np.concatenate([np.full(w, e[0]), e, np.full(w, e[-1])])
    med = np.array([np.median(q[i:i + 2 * w + 1]) for i in range(len(e))])
    g = np.minimum(1, over * med / e)
    g = np.minimum(np.minimum(g, np.roll(g, 1)), np.roll(g, -1))
    return x * np.interp(np.arange(len(x)), np.arange(len(g)) * n + n / 2, g)[:, None]


def limit(x, ceil=0.89, look=0.0015, rel=0.06):
    """Spitzenbegrenzer mit Vorausschau"""
    m = np.abs(x).max(1)
    L = int(look * SR)
    need = np.minimum(1, ceil / np.maximum(m, 1e-9))
    # gleitendes Minimum über das Vorausschau-Fenster
    w = need.copy()
    s = 1
    while s < 2 * L:
        w[:-s] = np.minimum(w[:-s], w[s:])
        s *= 2
    k = np.exp(-1 / (rel * SR))
    out, g = np.empty_like(w), 1.0
    idx = np.flatnonzero(w < 0.9999)
    if not len(idx):
        return x
    for i in range(len(w)):
        g = w[i] if w[i] < g else 1 - (1 - g) * k if w[i] > 1 - (1 - g) * k else w[i]
        out[i] = g
    c = np.cumsum(np.concatenate([np.full(L, out[0]), out]))
    sm = (c[L:] - c[:-L]) / L
    return np.clip(x * np.minimum(sm, need)[:, None], -ceil, ceil)


def loud(x, win=0.05):
    """Lautheit (dB): lautestes 50-ms-Fenster, gehörrichtig gewichtet (Tiefen weniger, Präsenz mehr)"""
    y = eq(st(x), (20, -30), (60, -12), (150, -3), (400, 0), (1500, 1), (3000, 4), (8000, 3), (16000, -4), (24000, -20))
    n = int(win * SR)
    c = np.cumsum(np.concatenate([np.zeros(1), (y ** 2).mean(1)]))
    if len(c) <= n:
        return 10 * np.log10(c[-1] / n + 1e-12)
    return 10 * np.log10((c[n:] - c[:-n]).max() / n + 1e-12)


def master(x, target, ceil=0.89):
    """auf Ziellautheit bringen und Spitzen begrenzen"""
    for _ in range(3):
        x = limit(x * db(target - loud(x)), ceil)
    return x


def noise(n, seed, ch=2):
    return np.random.default_rng(seed).standard_normal((n, ch))


def ir(kind, seed):
    """Stereo-Raumantwort: verstreute frühe Reflexionen (je Ohr andere) und frequenzabhängig ausklingende Fahne"""
    rng = np.random.default_rng(seed)
    P = {'street': (1.9, 16, (0.018, 0.30), 0.55, {125: 1.5, 500: 1.25, 2000: 0.8, 8000: 0.3}, 0.05),
         'field': (3.2, 12, (0.06, 0.7), 0.6, {125: 2.6, 500: 2.0, 2000: 1.0, 8000: 0.3}, 0.16),
         'room': (0.55, 14, (0.004, 0.05), 0.5, {125: 0.35, 500: 0.38, 2000: 0.32, 8000: 0.18}, 0.008)}[kind]
    T, ne, (e0, e1), eg, t60, on = P
    n = int(T * SR)
    h = np.zeros((n, 2))
    for _ in range(ne):
        t = e0 * (e1 / e0) ** rng.random()
        g = eg * (e0 / t) ** 0.6 * (0.5 + 0.5 * rng.random())
        p = rng.uniform(-0.9, 0.9)
        k = np.zeros((256, 1))
        k[0] = 1
        add(h, pan(lp(k, 9000 * (e0 / t) ** 0.45 + 900), p), t, g * rng.choice([-1, 1]))
    t = np.arange(n) / SR
    fs = sorted(t60)
    for i, f in enumerate(fs):
        lo = 40 if i == 0 else (fs[i - 1] * f) ** 0.5
        hi = 14000 if i == len(fs) - 1 else (f * fs[i + 1]) ** 0.5
        b = lp(hp(rng.standard_normal((n, 2)), lo), hi)
        b /= np.sqrt((b ** 2).mean())
        h += 0.022 * b * (10 ** (-3 * t / t60[f]) * (1 - np.exp(-t / on)))[:, None]
    return h


_IR = {}


def wet(x, kind, amount, seed=7):
    """Raum dazumischen; amount = Pegel der Raumantwort relativ zum trockenen Klang (dB, RMS)"""
    h = _IR.setdefault((kind, seed), ir(kind, seed))
    w = conv(x, h)
    y = pad(st(x), len(w))
    e = np.sqrt((x ** 2).sum() / x.shape[1])
    return y + w * (db(amount) * e / (np.sqrt((w ** 2).sum() / 2) + 1e-12))


def events(x, count, length, pre=0.004, th=0.25, gap=0.2, fout=0.4, by='peak'):
    """Einzelereignisse einer Aufnahme: die `count` deutlichsten, in zeitlicher Folge"""
    n = SR // 200
    real = len(x) + SR // 50
    x = np.concatenate([np.zeros((SR // 50, x.shape[1])), x, np.zeros((int(length * SR), x.shape[1]))])
    m = np.abs(hp(x, 60)).max(1)
    e = m[:len(m) // n * n].reshape(-1, n).max(1)
    on = []
    for i in range(1, len(e)):
        if e[i] > th * e.max() and e[i - 1] <= th * e.max() and (not on or (i - on[-1]) * n > gap * SR):
            on.append(i)
    L = int(length * SR)
    segs = []
    for i in on:
        a = max(0, i * n - int(pre * SR))
        s = x[a:a + L]
        if real - a > L * 0.6 or count == 1:
            segs.append((np.abs(s).max(), i, fade(pad(s, L), 0.0015, length * fout)))
    best = sorted(sorted(segs, key=lambda s: -s[0])[:count], key=lambda s: s[1]) if by == 'peak' else segs[:count]
    return [norm(hp(s, 45)) for _, _, s in best]


# ------------------------------------------------------------------ Ausgabe: Sprites

def encode(name, x, kbps):
    os.makedirs(OUT, exist_ok=True)
    dst = os.path.join(OUT, name + '.mp3')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(x.shape[1]), '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-compression_level', '0', dst],
                   input=x.astype(np.float32).tobytes(), check=True)
    return os.path.getsize(dst)


def pack(name, groups, ch, kbps):
    """groups: Klangname → Varianten; alle hintereinander in einer Datei, jeder Klang mit fester Slotlänge"""
    man, parts, at = {}, [], 0
    for key, vs in groups.items():
        slot = int(np.ceil(max(len(v) for v in vs) / SR * 50) / 50 * SR) + SR // 50
        man[key] = {'file': f'sounds/{name}.mp3', 'start': round(at / SR, 4), 'slot': round(slot / SR, 4), 'count': len(vs)}
        if key.endswith('_loop'):
            man[key]['loop'] = round(len(vs[0]) / SR - 0.2, 5)  # ohne die Ränder aus seamless()
        for v in vs:
            parts.append(pad(st(v) if ch == 2 else mono(v), slot))
            at += slot
    x = np.concatenate(parts)
    size = encode(name, x, kbps)
    print(f'{name:16s} {len(x) / SR:6.1f} s  {size / 1024:5.0f} KB  {ch} Kanal  Spitze {20 * np.log10(peak(x)):5.1f} dBFS', flush=True)
    return man


# ------------------------------------------------------------------ Schüsse

# Waffe → (Klasse, Nahaufnahme, Mitteldistanz, Tonhöhe, zusätzliche Schicht (Datei, Tonhöhe, Pegel))
GUNS = {
    'p9': ('pistol', 'Walther PPQ/X_39P', 'Walther PPQ/X_31P', 1.0, None),
    'merlin': ('pistol', 'Bersa/F_47P', 'Bersa/F_41P', 1.03, None),
    'vector45': ('pistol', '1911/A_42P', '1911/A_34P', 0.94, None),
    'harrier': ('cannon', 'Smith & Wesson 642/V_27P', 'Marlin 336/I_17P', 0.92, ('1911/A_42P', 0.8, -3)),
    'wasp': ('smg', 'Carl Gustav M45/G_31P', 'Carl Gustav M45/G_20P', 1.04, None),
    'mako': ('smg', 'PPSh/P_30P', 'PPSh/P_16P', 0.97, None),
    'hornet': ('smg', 'PPSh/P_34P', 'PPSh/P_22P', 1.09, None),
    'breacher': ('shotgun', 'Mossberg/N_30P', 'Mossberg/N_26P', 0.95, ('Model 12/K_22P', 0.9, -4)),
    'tempest': ('shotgun', 'Nova/O_21P', 'Nova/O_17P', 1.0, None),
    'bastion': ('lmg', 'Mosin Nagant/M_26P', 'AK-47/C_34P', 0.94, ('AK-47/C_29P', 0.88, -3)),
    'ak': ('rifle', 'AK-47/C_28P', 'AK-47/C_31P', 0.96, None),
    'm4': ('rifle', 'AR-15/D_32P', 'AR-15/D_24P', 1.0, None),
    'falcon': ('rifle', 'SKS/U_14P', 'SKS/U_19P', 1.03, None),
    'marksman': ('dmr', 'Savage 10 .300 Blackout/T_27P', 'Savage 10 .300 Blackout/T_17P', 0.95, ('Marlin 336/I_22P', 1.0, -5)),
    'awm': ('sniper', '1917/B_24P', '1917/B_16P', 0.9, ('Mosin Nagant/M_21P', 0.82, -2)),
    'scout': ('sniper', 'Tikka/W_29P', 'Tikka/W_24P', 1.0, None),
}
# body: Körper (dB, Tonhöhe, Dauer s) – sub: Tiefton (Hz Anfang, Ende, Dauer s, dB) – mid/tail: Raumaufnahme direkt und Nachhall (dB)
# mech: Verschlussgeräusch (Zeit s, dB) – loud: Ziellautheit – slot: Länge s
CLS = {
    'pistol': dict(body=(-10, 0.55, 0.05), sub=(165, 70, 0.028, -19), mid=-8, tail=-19, mech=(0.030, -14), loud=-15.0, slot=1.15, drive=1.7),
    'cannon': dict(body=(-6, 0.48, 0.08), sub=(130, 52, 0.045, -15), mid=-6, tail=-15, mech=(0.034, -13), loud=-12.5, slot=1.6, drive=2.0),
    'smg': dict(body=(-11, 0.55, 0.045), sub=(150, 66, 0.026, -20), mid=-8, tail=-21, mech=(0.026, -13), loud=-15.5, slot=1.0, drive=1.7),
    'rifle': dict(body=(-8, 0.5, 0.065), sub=(140, 56, 0.036, -17), mid=-6, tail=-18, mech=(0.030, -14), loud=-13.0, slot=1.35, drive=2.0),
    'lmg': dict(body=(-7, 0.48, 0.07), sub=(128, 50, 0.04, -15), mid=-6, tail=-17, mech=(0.036, -11), loud=-12.8, slot=1.45, drive=2.1),
    'dmr': dict(body=(-7, 0.5, 0.08), sub=(125, 50, 0.045, -15), mid=-6, tail=-15, mech=(0.036, -15), loud=-12.5, slot=1.6, drive=2.0),
    'shotgun': dict(body=(-5, 0.5, 0.10), sub=(110, 46, 0.055, -14), mid=-5, tail=-15, mech=None, loud=-12.0, slot=1.7, drive=2.1),
    'sniper': dict(body=(-5, 0.46, 0.11), sub=(108, 40, 0.065, -13), mid=-4, tail=-11, mech=None, loud=-11.0, slot=2.4, drive=2.2),
}


def shots(path, count, slot):
    """einzelne Schüsse einer Aufnahme (Anfang genau am Knall)"""
    x = load(os.path.join(LIB, path + '.wav'))
    n = SR // 1000
    m = np.abs(x).max(1)
    e = m[:len(m) // n * n].reshape(-1, n).max(1)
    out, last = [], -10 * SR
    for i in range(1, len(e)):
        if e[i] > 0.12 * e.max() and i * n - last > 1.1 * SR:
            last = i * n
            s = x[max(0, last - 48):last - 48 + int((slot + 0.2) * SR)]
            if np.abs(s).max() > 0.3 * e.max():
                out.append(norm(pad(s, int((slot + 0.2) * SR))))
    return out[:count]


def at_peak(x, th=0.45):
    """Vorlauf bis kurz vor die erste kräftige Flanke abschneiden (Schichten sitzen aufeinander)"""
    m = np.abs(x).max(1)
    i = int(np.argmax(m > th * m.max()))
    return x[max(0, i - 24):]


def bolt_layer():
    """Verschluss schlägt zurück und vor: Metallteile eines Gewehrs (FSD 198952)"""
    x = fsd(198952, ch=1)
    return hp(norm(x[int(3.462 * SR):int(3.60 * SR)]), 1300)


def gun(gid):
    cls, near, mid, rate, extra = GUNS[gid]
    C = CLS[cls]
    N = shots(near, 5, C['slot'])
    M = shots(mid, 4, C['slot'] + 0.5)
    X = shots(extra[0], 4, C['slot']) if extra else None
    bolt = bolt_layer()
    n = int(C['slot'] * SR)
    own = []
    count = max(4, min(5, len(N) + 2))
    for v in range(count):
        # aus wenigen Schüssen entstehen Varianten durch andere Kombination und minimale Verstimmung
        r = rate * (1 + (v - count / 2) * 0.007)
        a = pitch(at_peak(N[v % len(N)]), r)
        if v % 2:
            a = a[:, ::-1]
        crack = eq(a, (20, -30), (60, -9), (110, -1), (250, 1), (650, -4), (1100, 0), (2200, 5), (4500, 6), (9000, 5), (16000, 2), (24000, -6))
        crack = norm(crack)
        # Ausklang des Knalls verdichten (parallel): die ersten 80 ms bleiben breitbandig statt nur tief nachzuschwingen
        dense = hp(comp(crack, -34, 5, 0.0008, 0.05), 350)
        y = pad(crack, n)
        add(y, norm(dense) * env(len(dense), 0.002, 0.075), 0.0, db(-6))
        if X:
            add(y, norm(eq(pitch(at_peak(X[v % len(X)]), extra[1] * (1 + v * 0.004)), (20, -20), (70, 0), (900, -2), (3000, 1), (20000, 0))), 0.0004, db(extra[2]))
        g, br, bd = C['body']
        b = pitch(at_peak(N[(v + 1) % len(N)]), r * br)
        b = eq(mono(b), (20, -34), (60, -9), (105, -1), (180, 0), (420, 0), (800, -9), (1800, -26), (24000, -70))
        add(y, norm(b * env(len(b), 0.0008, bd)), 0.0006, db(g))
        f0, f1, d, g = C['sub']
        t = np.arange(int(0.5 * SR)) / SR
        s = np.sin(2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t / (d * 0.45))) / SR)[:, None] * env(len(t), 0.0015, d)
        add(y, s, 0.0008, db(g))
        # Raum: direkter Anteil leise, der echte Nachhall ab ~70 ms hochgeholt und verdichtet
        m = pitch(at_peak(M[v % len(M)], 0.6), r)
        if v % 3 == 1:
            m = m[:, ::-1]
        m = eq(m, (20, -40), (80, -9), (200, -1), (900, 0), (3000, 3), (8000, 2), (14000, -4), (24000, -20))
        t = np.arange(len(m)) / SR
        late = despike(m * (1 / (1 + np.exp(-(t - 0.04) / 0.008)))[:, None])
        late = comp(norm(late), -30, 2.6, 0.01, 0.25)
        add(y, m * (np.exp(-t / 0.03))[:, None] / peak(m), 0.0, db(C['mid']))
        add(y, norm(late), 0.0, db(C['tail'] + 6))
        y = pad(wet(y, 'street', -13, seed=11 + v), n)
        if C['mech']:
            at, g = C['mech']
            add(y, pan(pitch(bolt, 1.0 + (v % 3) * 0.05), 0.35), at, db(g))
        y = sat(y, C['drive']) * 0.55 + norm(y) * 0.45
        y = fade(master(y, C['loud']), 0.0002, 0.35)
        own.append(y)
    # Ferne: Mitteldistanz-Aufnahme, dumpfer, mit langem Echo der Umgebung
    far = []
    L = int((C['slot'] + 1.0) * SR)
    for v in range(3):
        m = pitch(at_peak(M[v % len(M)], 0.5), rate * (0.97 + 0.03 * v))
        m = eq(m, (20, -30), (50, -4), (90, 2), (300, 2), (1200, 0), (3500, -4), (8000, -14), (16000, -34), (24000, -50))
        y = pad(comp(norm(m), -26, 2.0, 0.008, 0.2), L)
        b = eq(mono(pitch(at_peak(N[v % len(N)]), rate * 0.42)), (20, -30), (45, 0), (170, 0), (380, -16), (900, -40), (24000, -70))
        add(y, norm(b * env(len(b), 0.004, C['body'][2] * 1.8)), 0.001, db(C['body'][0] - 4))
        y = pad(wet(norm(y), 'field', -7, seed=31 + v), L)
        far.append(fade(mono(master(y, C['loud'] - 2)), 0.0003, 0.6))
    a = pack(f'gun_{gid}_near', {'s': own}, 2, 256)['s']
    b = pack(f'gun_{gid}_far', {'s': far}, 1, 160)['s']
    return gid, {'near': a, 'far': b}


# ------------------------------------------------------------------ Mechanik: Nachladen, Ziehen, Hülsen, Messer

def oga(rel, a=0.0, b=None, ch=1):
    x = load(os.path.join(OGA, rel), ch)
    return x[int(a * SR):int(b * SR) if b else None].copy()


def foley(parts, target, room=-15, tail=0.12, pre=0.03):
    """
    Schichten (Klang, Zeit s, Pegel dB, Richtung) zu einem Stereoklang mit kleinem Raum;
    das Hauptereignis (Zeit 0) sitzt immer 30 ms nach dem Anfang, damit das Spiel es zeitgenau auslösen kann.
    """
    n = int(max((t + pre) * SR + len(x) for x, t, _, _ in parts) + tail * SR)
    y = np.zeros((n, 2))
    for x, t, g, p in parts:
        add(y, pan(norm(x), p), max(0, t + pre), db(g))
    y = pad(wet(hp(y, 55), 'room', room), n)
    return fade(master(y, target, 0.8), 0.001, min(0.2, n / SR * 0.35))


def grp_weapon():
    AR = 'gun-reload-sounds/assaultriflereload1_0.wav'
    GR = 'gun-reload-sounds/gunreload1.wav'
    SC = 'gun-reload-sounds/shotguncock_0.wav'
    HG = 'handgun-reload-sound-effect/reload.wav'
    SX = 'shotgun-reload-sound-effects/shotgunsounds_x/ShotgunSounds/'
    G1 = '2-gun-reloads/gun_reload_-_starninjas_x/gun_reload.1.ogg'
    # Metallteile eines Sturmgewehrs: Magazin einrasten, Ladehebel, Verschlussfang (FSD 198952)
    m4_in = fsd(198952, 1.33, 1.56)
    m4_pull = fsd(198952, 2.52, 2.86)
    m4_tap = fsd(198952, 3.455, 3.70)
    m4_rel = fsd(198952, 4.405, 4.80)
    clip1, clip2 = oga('gun-reload-sound-effects/clipload1.wav'), oga('gun-reload-sound-effects/clipload2.wav')
    cloth = eq(fsd(208689, 6.2, 7.2), (20, -30), (200, -4), (1200, 0), (9000, 3), (24000, 0))
    cloth2 = eq(fsd(208689, 11.2, 12.1), (20, -30), (200, -4), (1200, 0), (9000, 3), (24000, 0))
    sling = hp(fsd(405043, 5.85, 6.45), 700)
    sling2 = hp(fsd(405043, 3.9, 4.35), 700)
    thud = lp(oga(HG, 0.60, 0.82), 900)
    snap = fsd(318067)
    g = {}
    # Magazin raus: Knopf, Reibung, Zug – Magazin rein: Führung, Einrasten, Handballen
    g['rifle_out'] = [foley([(clip2[int(0.075 * SR):int(0.14 * SR)], 0, -3, 0.1), (oga(AR, 0.235, 0.46), 0.035, -2, 0), (cloth, 0.03, -20, -0.4), (sling, 0.10, -22, 0.3)], -21),
                      foley([(clip2[int(0.075 * SR):int(0.14 * SR)], 0, -3, 0.1), (oga(GR, 0.06, 0.34), -0.01, -3, 0), (cloth2, 0.05, -20, -0.4)], -21)]
    g['rifle_in'] = [foley([(m4_in, -0.085, 0, 0.05), (clip1[int(0.04 * SR):], -0.06, -8, 0), (thud, -0.004, -5, 0), (cloth2, -0.02, -22, -0.4)], -18),
                     foley([(m4_in, -0.085, -1, 0.05), (clip2[int(0.05 * SR):], -0.04, -4, 0), (thud, -0.004, -4, 0), (cloth, 0.0, -22, -0.4)], -18)]
    g['rifle_bolt'] = [foley([(oga(AR, 1.06, 1.24), 0, -4, 0.2), (m4_pull, 0.0, -6, 0.15), (m4_rel, 0.19, 0, 0.15), (oga(AR, 1.285, 1.55), 0.205, -6, 0.1)], -17)]
    g['pistol_out'] = [foley([(oga(HG, 0.09, 0.2), 0, -2, 0.1), (oga(HG, 0.58, 0.95), 0.03, -3, 0), (cloth, 0.04, -22, -0.3)], -21)]
    g['pistol_in'] = [foley([(oga(HG, 1.035, 1.18), -0.09, -5, 0), (m4_tap, -0.115, -4, 0), (thud, -0.004, -6, 0)], -19)]
    g['pistol_slide'] = [foley([(oga(HG, 1.195, 1.5), 0, 0, 0.1), (pitch(m4_pull, 1.25), 0.0, -9, 0.1)], -18)]
    shell = [oga(SX + 'Subsequent Shells.mp3', a, b) for a, b in ((0.65, 0.98), (0.69, 1.0), (0.74, 1.22), (0.88, 1.24))]
    tick = [fsd(145209, a, a + 0.26) for a in (1.16, 1.70, 2.24, 2.77)]
    g['shell'] = [foley([(a, -0.10, -1, 0), (b, -0.12, -4, 0.1), (cloth, -0.05, -26, -0.4)], -20) for a, b in zip(shell, tick)]
    g['rack'] = [foley([(oga(SX + 'Rack.mp3', 0.62, 1.12), 0, -2, 0.05), (oga(SC, 0.04), 0.04, -7, 0.1), (fsd(145209, 0.31, 0.62), 0.09, -7, 0)], -16)]
    g['bolt'] = [foley([(oga(G1, 0.26, 0.5), 0, -1, 0.2), (m4_tap, 0.0, -7, 0.2), (m4_pull, 0.17, -5, 0.15), (oga(G1, 0.58, 0.8), 0.36, -1, 0.2), (m4_in, 0.44, -8, 0.2)], -17)]
    g['dry'] = [foley([(clip2[int(0.075 * SR):int(0.13 * SR)], 0, 0, 0.1), (snap, 0, -10, 0.1)], -25)]
    g['draw'] = [foley([(cloth, 0, -3, -0.2), (sling, 0.05, -5, 0.2), (oga(HG, 0.62, 0.9), 0.17, -6, 0.1), (clip2[int(0.075 * SR):], 0.24, -7, 0.1)], -23),
                 foley([(cloth2, 0, -3, -0.2), (sling2, 0.03, -5, 0.2), (m4_tap, 0.16, -7, 0.1)], -23)]
    unsheath = fsd(387957, 6.60, 7.35)
    g['knife_draw'] = [foley([(hp(unsheath, 500), 0, 0, 0.1), (cloth, 0, -14, -0.2)], -22)]
    # Messerhieb: Luft (Stockschwünge), Treffer in Körper bzw. Wand
    sw = [fsd(i) for i in (59992, 59990, 60007, 60013)]
    g['knife_swing'] = [foley([(eq(pitch(s, 1.12 + 0.06 * k), (20, -40), (250, -12), (900, 0), (12000, 3), (24000, 0)), 0, 0, 0.3 - 0.2 * k), (cloth, 0.02, -20, -0.3)], -20) for k, s in enumerate(sw)]
    flesh = events(fsd(413292), 6, 0.22)
    wet1 = events(fsd(204026), 3, 0.35, gap=0.8)
    g['knife_hit'] = [foley([(flesh[k], 0, -1, 0), (hp(wet1[k % 3], 500), 0.004, -5, 0.1), (hp(fsd(400174, 0.0, 0.25), 900), 0.01, -9, 0)], -17) for k in range(3)]
    # Abzugsstift und Sicherungsbügel, Wurf
    g['pin'] = [foley([(hp(fsd(259553, 0.15, 0.42), 900), 0, 0, 0.1), (hp(sling2, 1500), 0.02, -9, 0), (clip2[int(0.045 * SR):int(0.09 * SR)], 0.0, -5, 0)], -22)]
    g['throw'] = [foley([(lp(pitch(sw[1], 0.72), 5200), 0, -1, 0.2), (cloth2, 0.0, -7, 0), (hp(fsd(259553, 0.42, 0.75), 1200), 0.09, -13, 0.4)], -22)]
    # Leere Hülsen auf hartem Boden
    nine = [fsd(i) for i in (159008, 159003, 159002, 159005, 159004, 159007)]
    rif = [fsd(i) for i in (158993, 158997, 158991, 158995)]
    g['casing'] = [foley([(hp(c, 700), 0.0, 0, p)], -29, -14) for c, p in zip(nine, (0.5, 0.3, 0.6, 0.2, 0.4, 0.7))]
    g['casing_rifle'] = [foley([(hp(pitch(c, r), 500), 0.0, 0, p)], -28, -14) for c, r, p in zip(rif, (1.0, 1.0, 0.86, 0.86), (0.5, 0.3, 0.6, 0.4))]
    hull = [norm(lp(pitch(fsd(i), 0.8), 3200)) for i in (406278, 406277)]
    g['casing_shell'] = [foley([(h, 0, -1, 0.4), (hp(pitch(nine[k], 0.62), 400), 0.0, -9, 0.4), (h, 0.13, -9, 0.45)], -27) for k, h in enumerate(hull)]
    # Ausrüstung beim Laufen, Springen (leise über den Schritten)
    gear = events(fsd(405043), 6, 0.42, th=0.12, gap=0.5)
    g['gear'] = [foley([(hp(s, 500), 0, -4, 0.2 * (-1) ** k), (cloth if k % 2 else cloth2, 0, -2, 0)], -30) for k, s in enumerate(gear)]
    return pack('fx_weapon', g, 2, 256)


# ------------------------------------------------------------------ Einschläge

def layer(parts, target, length, ceil=0.89):
    """mono: Schichten (Klang, Zeit, Pegel dB)"""
    y = np.zeros((int(length * SR), 1))
    for x, t, g in parts:
        add(y, norm(x), t, db(g))
    y = sat(y, 1.5) * 0.4 + norm(y) * 0.6
    return fade(master(y, target, ceil), 0.0003, length * 0.35)


def snapcrack(seed, f=2500, d=0.006):
    n = int(0.06 * SR)
    return hp(noise(n, seed, 1), f) * env(n, 0.00008, d)


def grp_impact():
    g = {}
    hammer = events(fsd(389692), 6, 0.30)
    fist = [fsd(369109), fsd(369073), fsd(369138)]
    ice = [fsd(426205), fsd(426204)]
    step = events(fsd(401346), 6, 0.35, gap=0.3)
    rock = [pitch(hp(x, 250), 0.72) for x in ice]
    g['stone'] = [layer([(snapcrack(k), 0, -2), (pitch(hammer[k], 0.8 + 0.07 * k), 0, 0), (lp(fist[k % 3], 1400), 0, -3), (rock[k % 2][int((0.10 + 0.17 * k) * SR):], 0.018, -9), (hp(step[k], 1800), 0.05, -17)], -16, 0.62) for k in range(5)]
    g['tile'] = [layer([(snapcrack(10 + k, 3500), 0, -2), (pitch(hammer[k], 1.15 + 0.08 * k), 0, 0), (hp(ice[k % 2][int(0.15 * k * SR):], 1500), 0.008, -6), (lp(fist[k % 3], 900), 0, -8)], -16, 0.6) for k in range(4)]
    steel = [fsd(i) for i in (386114, 386111, 386130, 386129, 386109)]
    thump = events(fsd(400866), 5, 0.5, gap=0.8)
    bhm = fsd(267893, 0.24, 1.2)
    g['metal'] = [layer([(snapcrack(20 + k, 3000), 0, -4), (pitch(steel[k], (1.0, 0.86, 1.12, 0.94, 1.05)[k]), 0, 0), (lp(thump[k % len(thump)], 2500), 0, -5), (pitch(bhm, 1 + 0.06 * k), 0, -8)], -16, 0.75) for k in range(5)]
    wood = [fsd(i) for i in (406270, 406271, 406272, 406275, 406276)]
    crack = [events(fsd(i), 1, 0.4)[0] for i in (352178, 352191, 278875, 352182, 354104)]
    g['wood'] = [layer([(snapcrack(30 + k, 2000), 0, -7), (pitch(wood[k], 0.82 + 0.05 * k), 0, 0), (crack[k], 0.0, -3), (lp(fist[k % 3], 700), 0, -6)], -16.5, 0.5) for k in range(5)]
    glass = [events(fsd(i), 1, 0.95, pre=0.003)[0] for i in (434446, 434437, 390721, 390706)]
    g['glass'] = [layer([(snapcrack(40 + k, 4000), 0, -5), (hp(s, 350), 0, 0)], -16.5, 0.95) for k, s in enumerate(glass)]
    # Fensterscheibe: springt (kleine Scheiben, kurz), zerbricht samt fallenden Scherben, Schritte auf Scherben
    panes = events(fsd(163364), 8, 0.42, gap=0.4, fout=0.6)
    g['glass_crack'] = [layer([(snapcrack(90 + k, 4500, 0.004), 0, -6), (hp(pitch(panes[i], 1.1 - 0.06 * k), 300), 0, 0)], -19, 0.42) for k, i in enumerate((1, 2, 3, 6))]
    g['glass_break'] = [layer([(snapcrack(95 + k, 3000, 0.008), 0, -3), (lp(thump[k % len(thump)], 900), 0, -9), (hp(fsd(i, a), 120), 0, 0)], -16, 2.6) for k, (i, a) in enumerate(((173621, 0), (173622, 0), (173614, 0.05), (173591, 0), (173604, 0.03)))]
    crunch = events(fsd(404923), 6, 0.34, gap=0.2, th=0.12, fout=0.6)
    g['glass_step'] = [layer([(hp(pitch(crunch[k], 1 + 0.05 * k), 700), 0, 0)], -27, 0.34) for k in range(min(5, len(crunch)))]
    burst = fsd(423106)
    dirt = events(fsd(403164), 6, 0.35, gap=0.3)
    g['dirt'] = [layer([(eq(pitch(burst, 0.9 + 0.08 * k), (20, -20), (80, 0), (1200, 0), (5000, -6), (24000, -20)), 0, 0), (dirt[k], 0.01, -5), (step[k], 0.045, -9)], -17, 0.55) for k in range(5)]
    snow = events(fsd(382275), 6, 0.3, gap=0.4)
    g['snow'] = [layer([(lp(pitch(burst, 0.8 + 0.08 * k), 1500), 0, 0), (hp(snow[k], 400), 0.004, -3)], -19, 0.45) for k in range(4)]
    # Treffer am Körper: Schlag, feuchter Anteil, Weste
    fl = events(fsd(413292), 8, 0.25)
    sp = events(fsd(204026), 3, 0.4, gap=0.8)
    vest = lp(pitch(events(fsd(391882), 1, 0.3)[0], 0.9), 3500)
    g['flesh'] = [layer([(pitch(fl[k], 0.86 + 0.05 * k), 0, 0), (sp[k % 3], 0.003, -6), (vest, 0.002, -10)], -17, 0.38) for k in range(5)]
    # Querschläger und vorbeifliegende Geschosse
    ric = [fsd(96630), fsd(96635), fsd(96636)]
    g['ricochet'] = [fade(master(hp(pitch(x, r), 300), -21), 0.002, 0.4) for x, r in zip(ric, (1.0, 0.95, 1.06))]
    fly = []
    air = [fsd(402262), fsd(422511), fsd(422506), fsd(60013)]
    for k in range(5):
        n = int(0.42 * SR)
        t = np.arange(n) / SR
        # Überschallknall (N-Welle) und Zischen, dessen Tonhöhe im Vorbeiflug fällt
        nw = np.zeros((n, 1))
        w = int((0.00035 + 0.00005 * k) * SR)
        nw[24:24 + w, 0] = np.linspace(1, -1, w)
        c = 0.055 + 0.01 * k
        f = 2600 + 2400 / (1 + np.exp((t - c) / 0.018))
        z = noise(n, 60 + k, 1)
        s = np.sin(2 * np.pi * np.cumsum(f + 260 * lp(z, 90)[:, 0] / 0.05) / SR)[:, None]
        hiss = (hp(z, 1800) * 0.5 + s * 0.35) * np.exp(-((t - c) / 0.045) ** 2)[:, None]
        y = np.zeros((n, 1))
        add(y, norm(hp(nw, 700)), 0.0, 0.9)
        add(y, norm(hiss), 0.0, 0.5)
        add(y, norm(hp(pitch(air[k % 4], 1.35), 700)), 0.02, 0.35)
        fly.append(fade(master(y, -18), 0.0003, 0.2))
    g['flyby'] = fly
    # Granate prallt auf: Blechkörper
    can = events(fsd(400866), 6, 0.4, gap=0.8)
    small = [fsd(i) for i in (386100, 386106)]
    g['bounce'] = [layer([(pitch(can[k % len(can)], 1.7 + 0.12 * k), 0, 0), (hp(pitch(small[k % 2], 1.3 + 0.1 * k), 900), 0, -8), (lp(fist[k % 3], 1100), 0, -7)], -20, 0.35) for k in range(4)]
    return pack('fx_impact', g, 1, 192)


# ------------------------------------------------------------------ Explosionen, Granaten, Bombe, Welt

def sub_boom(f0, f1, d, n):
    t = np.arange(n) / SR
    return np.sin(2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-t / (d * 0.35))) / SR)[:, None] * env(n, 0.002, d)


def blast(v, big):
    n = int((6.5 if big else 3.6) * SR)
    y = np.zeros((n, 2))
    r = 0.78 if big else 1.0
    mortar = fade(fsd(426161, ch=1), 0.0002, 0.8)
    sg = shots(('Mossberg/N_26P', 'Nova/O_17P', 'Mossberg/N_30P')[v], 1, 2.0)[0]
    fw = fade(fsd((402011, 402005, 402011)[v], 0.62 if v != 1 else 0.0), 0.0002, 0.9)
    xp = fsd(388329, 1.0)
    xp = fade(xp, 0.0002, min(1.5, len(xp) / SR * 0.7))
    # Druckstoß: tiefer gestimmter Schrotschuss + Mörser, darunter Tiefton
    add(y, norm(pitch(sg, 0.5 * r + 0.03 * v)), 0, 0.9)
    add(y, norm(pitch(mortar, 0.8 * r)), 0.002, 0.8)
    add(y, norm(pitch(fw, 0.75 * r)), 0.004, 0.6)
    add(y, norm(pitch(xp, 0.85 * r)), 0.01, 0.5)
    add(y, norm(snapcrack(70 + v, 1500, 0.02)), 0, 0.6)
    add(y, sub_boom(95, 30 if big else 36, 0.8 if big else 0.38, min(n, 2 * SR)), 0.003, 0.95)
    # rollendes Grollen
    t = np.arange(n) / SR
    rum = eq(noise(n, 80 + v), (15, -30), (30, 0), (90, 0), (260, -10), (900, -30), (24000, -70))
    add(y, norm(rum * (np.exp(-t / (1.5 if big else 0.7)) * (1 - np.exp(-t / 0.05)))[:, None]), 0, 0.55)
    # Trümmer regnen herab
    ice, gravel = fsd(426205), fsd(391882)
    rng = np.random.default_rng(90 + v)
    span = 3.4 if big else 1.9
    for k in range(90 if big else 48):
        u = rng.random()
        at = 0.18 + u * span
        src = ice if rng.random() < 0.6 else gravel
        d = 0.05 + 0.2 * rng.random()
        i = int(rng.random() * (len(src) - 0.35 * SR))
        s = fade(src[i:i + int(d * SR)], 0.002, d * 0.8)
        g = 0.16 * rng.random() ** 2 * np.exp(-1.6 * u)
        add(y, pan(norm(hp(pitch(s, 0.5 + rng.random() * 0.6), 180)), rng.uniform(-0.9, 0.9)), at, g)
    y = sat(eq(y, (20, -8), (45, 0), (200, 1), (700, -2), (3000, 1), (9000, 0), (24000, -8)), 2.6) * 0.7 + norm(y) * 0.3
    y = pad(wet(y, 'field', -9, seed=41 + v), n)
    return fade(master(comp(y, -14, 2.5, 0.006, 0.3), -9.5 if big else -10.5, 0.94), 0.0002, 1.6)


def beep(f, d, seed=0, second=None):
    """Piezo-Signalgeber: Grundton mit Obertönen, harter Einsatz, Gehäuseklang; durchdringend wie ein echter Zünder"""
    n = int((d + 0.10) * SR)
    t = np.arange(n) / SR
    gate = (np.clip(t / 0.0012, 0, 1) * np.where(t < d, 1, np.exp(-(t - d) / 0.012)))[:, None]
    y = np.zeros((n, 1))
    for fr, g in ((f, 1.0),) + (((second, 0.6),) if second else ()):
        for h, a in ((1, 1.0), (2, 0.30), (3, 0.38), (4, 0.10), (5, 0.12), (7, 0.05)):
            if fr * h < 20000:
                y[:, 0] += g * a * np.sin(2 * np.pi * fr * h * t + h)
    y *= gate
    click = hp(noise(int(0.004 * SR), 100 + seed, 1), 2500) * env(int(0.004 * SR), 0.0001, 0.001)
    return add(np.tanh(norm(y) * 1.6), click, 0, 0.3)


def grp_world():
    g = {}
    g['explosion'] = [blast(v, False) for v in range(3)]
    g['bomb_explosion'] = [blast(0, True)]
    sg = shots('Tikka/W_29P', 1, 1.2)[0]
    n = int(1.6 * SR)
    y = np.zeros((n, 2))
    add(y, norm(hp(pitch(sg, 1.15), 180)), 0, 1)
    add(y, norm(hp(fsd(402005), 300)), 0, 0.6)
    add(y, norm(snapcrack(120, 1200, 0.03)), 0, 0.9)
    t = np.arange(n) / SR
    add(y, norm((np.sin(2 * np.pi * 3150 * t) + 0.6 * np.sin(2 * np.pi * 4730 * t))[:, None] * env(n, 0.004, 0.35)), 0.004, 0.10)
    g['flashbang'] = [fade(master(pad(wet(sat(y, 2.2), 'street', -9), n), -10.5, 0.94), 0.0002, 0.7)]
    hiss = fsd(415287)
    n = int(4.5 * SR)
    pop = shots('Walther PPQ/X_31P', 1, 1.0)[0]
    y = np.zeros((n, 2))
    add(y, norm(lp(pitch(pop, 0.6), 2400)), 0, 1)
    h = eq(np.concatenate([fade(hiss, 0.05, 0.2)] * 1), (20, -50), (300, -14), (1200, 0), (9000, 0), (24000, -12))
    h2 = np.concatenate([h[int(0.7 * SR):], h[:int(0.7 * SR)]])
    hs = pad(np.concatenate([h, h2], 1), n)
    t = np.arange(n) / SR
    add(y, norm(hs) * ((1 - np.exp(-t / 0.05)) * np.exp(-t / 1.6))[:, None], 0.05, 0.42)
    g['smoke'] = [fade(master(pad(wet(y, 'street', -14), n), -18), 0.0005, 1.5)]
    # Brandgranate: Flasche zerspringt, Flammen schlagen auf; Löschen: Zischen
    bottle = events(fsd(434437), 1, 1.0)[0]
    fire = fsd(421881)
    whoosh = fsd(426207)
    n = int(2.4 * SR)
    y = np.zeros((n, 2))
    add(y, norm(hp(bottle, 300)), 0, 0.8)
    add(y, pan(norm(pitch(events(whoosh, 1, 1.4, pre=0.1)[0], 0.7)), -0.3), 0.03, 0.9)
    add(y, pan(norm(pitch(fire, 0.8)), 0.3), 0.05, 0.7)
    add(y, sub_boom(85, 40, 0.3, SR), 0.05, 0.6)
    g['ignite'] = [fade(master(pad(wet(y, 'street', -14), n), -14), 0.0005, 0.9)]
    n = int(1.9 * SR)
    t = np.arange(n) / SR
    g['fire_out'] = [fade(master(pad(hs[SR // 2:], n) * (np.exp(-t / 0.6) * (1 - np.exp(-t / 0.03)))[:, None], -20), 0.002, 0.6)]
    # Bombe: Piepser (ruhig/dringend), Zahlencode beim Legen, scharf, Entschärfen, letzte Sekunde
    def bp(x, target=-13.0, room=-15):
        x = np.concatenate([x, np.zeros((int(0.28 * SR), 1))])
        return fade(master(pad(wet(x, 'street', room, seed=51), len(x)), target, 0.8), 0.0003, 0.15)
    g['beep'] = [bp(beep(2093, 0.085))]
    g['beep_urgent'] = [bp(beep(2637, 0.075, 1, 2093))]
    key = [1318, 1568, 1760, 1318, 2093, 1568, 1760]
    btn = events(fsd(249931), 2, 0.12, gap=0.2)
    g['plant_key'] = [bp(add(pad(beep(f, 0.05, 3 + k), int(0.18 * SR)) * 0.55, norm(btn[k % 2]), 0, 0.8), -19, -20) for k, f in enumerate(key)]
    arm = np.zeros((int(1.0 * SR), 1))
    for k, (f, d) in enumerate(((1568, 0.09), (2093, 0.09), (2637, 0.32))):
        add(arm, beep(f, d, 20 + k), 0.12 * k)
    add(arm, norm(lp(events(fsd(400866), 1, 0.4)[0], 1800)), 0.0, 0.7)
    g['armed'] = [bp(arm, -13)]
    n = int(1.05 * SR)
    t = np.arange(n) / SR
    up = np.sin(2 * np.pi * np.cumsum(1400 * (3.2 ** (t / 1.05))) / SR)[:, None]
    trill = up * (0.35 + 0.65 * (np.sin(2 * np.pi * (14 + 22 * t) * t) > 0))[:, None] * np.clip(t / 0.05, 0, 1)[:, None]
    g['last_second'] = [bp(np.tanh(trill * 1.8), -13)]
    clips = hp(fsd(405043, 3.85, 4.65), 500)
    snip = [fsd(318067), events(fsd(249931), 1, 0.2)[0]]
    g['defuse'] = [foley([(clips, 0, -4, 0.1), (snip[0], 0.28, 0, 0), (snip[1], 0.52, -3, -0.1), (oga('gun-reload-sound-effects/clipload2.wav', 0.05), 0.70, -4, 0.1)], -18, -14, 0.2)]
    n = int(1.1 * SR)
    t = np.arange(n) / SR
    dn = np.sin(2 * np.pi * np.cumsum(260 + 1900 * np.exp(-t / 0.16)) / SR)[:, None] * env(n, 0.002, 0.24)
    y = add(np.tanh(dn * 1.4), norm(fsd(318067)), 0.0, 0.8)
    add(y, beep(1568, 0.07, 31), 0.42, 0.45)
    add(y, beep(2093, 0.16, 32), 0.52, 0.5)
    g['defused'] = [bp(y, -14)]
    # Ausrüstung aufnehmen
    g['pickup'] = [foley([(hp(fsd(405043, 5.2, 5.7), 500), 0, -3, 0), (oga('handgun-reload-sound-effect/reload.wav', 0.62, 0.92), 0.05, -3, 0.1)], -22)]
    # Tor und Sirene (Zombie Escape)
    motor = lp(hp(noise(int(2.6 * SR), 140), 45), 380)
    t = np.arange(len(motor)) / SR
    gate = np.clip(t / 0.25, 0, 1) * np.clip((2.4 - t) / 0.15, 0, 1)
    grind = np.sin(2 * np.pi * np.cumsum(52 + 5 * np.sin(2 * np.pi * 3.1 * t)) / SR)[:, None] + 0.6 * np.sign(np.sin(2 * np.pi * 104 * t))[:, None]
    y = np.zeros((int(3.4 * SR), 2))
    add(y, (norm(motor) + 0.35 * st(lp(grind, 900))) * gate[:, None], 0, 0.6)
    slab = events(fsd(400866), 5, 0.6, gap=0.8)
    for k in range(9):
        add(y, pan(pitch(slab[k % len(slab)], 0.9 + 0.05 * (k % 4)), 0.4 * (-1) ** k), 0.15 + 0.25 * k, 0.16)
    add(y, norm(pitch(fsd(386129), 0.4)), 2.42, 0.7)
    add(y, norm(pitch(slab[0], 0.55)), 2.42, 1.0)
    g['door'] = [fade(master(pad(wet(y, 'street', -10), len(y)), -14), 0.002, 0.6)]
    n = int(3.6 * SR)
    t = np.arange(n) / SR
    f = 520 + 330 * (0.5 - 0.5 * np.cos(2 * np.pi * t / 1.8))
    ph = 2 * np.pi * np.cumsum(f) / SR
    horn = np.tanh(2.2 * (np.sin(ph) + 0.45 * np.sin(2 * ph + 0.4) + 0.3 * np.sin(3 * ph)))[:, None]
    horn = eq(horn, (20, -40), (300, -8), (700, 0), (2600, 3), (6000, -8), (24000, -40)) * np.clip(np.minimum(t / 0.15, (3.55 - t) / 0.4), 0, 1)[:, None]
    g['alarm'] = [fade(master(pad(wet(horn, 'field', -6), n), -15), 0.005, 0.6)]
    return pack('fx_world', g, 2, 224)


# ------------------------------------------------------------------ Treffer- und Menütöne

def bell(f, d, partials, n):
    t = np.arange(n) / SR
    y = np.zeros(n)
    for r, a, k in partials:
        y += a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / (d * k))
    return (y * np.clip(t / 0.0008, 0, 1))[:, None]


def grp_ui():
    g = {}
    fl = events(fsd(413292), 8, 0.2)
    steel = [fsd(386130), fsd(386114), fsd(386129)]
    crunch = [fsd(362967, 0.13, 0.4), fsd(395423, 0.06, 0.4)]
    ding = fsd(427257, 0.295, 1.0)

    def ui(parts, target, length, room=-18):
        n = int(length * SR)
        y = np.zeros((n, 2))
        for x, t, a, p in parts:
            add(y, pan(norm(x), p), t, db(a))
        return fade(master(pad(wet(y, 'room', room), n), target, 0.85), 0.0004, length * 0.4)
    # Treffer: trockener, kurzer Schlag; Kopf: heller Helmtreffer mit Knirschen
    g['hit'] = [ui([(pitch(fl[k], 1.25), 0, 0, 0), (snapcrack(150 + k, 2500, 0.004), 0, -5, 0), (bell(1900 + 90 * k, 0.018, ((1, 1, 1), (2.7, 0.4, 0.6)), 4000), 0, -9, 0)], -20, 0.16) for k in range(4)]
    g['headshot'] = [ui([(hp(pitch(steel[k], (1.9, 1.7, 2.1)[k]), 1100), 0, 0, 0), (hp(ding, 2200), 0, -8, 0.1), (crunch[k % 2], 0.004, -6, 0), (fl[k], 0, -6, 0), (bell(2960, 0.09, ((1, 1, 1), (2.01, 0.5, 0.8), (3.9, 0.25, 0.5)), 24000), 0, -8, 0)], -16.5, 0.5) for k in range(3)]
    # Abschuss: tiefer Schlag und Zweiklang, je Abschuss der Runde eine Stufe höher (Pentatonik)
    kill = []
    for step in (0, 2, 4, 7, 12):
        f = 523.25 * 2 ** (step / 12)
        P = ((1, 1, 1), (2, 0.35, 0.7), (3.01, 0.12, 0.45), (5.4, 0.05, 0.2))
        kill.append(ui([(sub_boom(150, 48, 0.11, int(0.5 * SR)), 0, -2, 0), (fl[step % 5], 0, -4, 0), (bell(f, 0.22, P, SR), 0.045, -5, -0.25), (bell(f * 1.5, 0.30, P, SR), 0.115, -6, 0.25)], -17.5, 0.95, -13))
    g['kill'] = kill
    g['assist'] = [ui([(bell(784, 0.16, ((1, 1, 1), (2, 0.3, 0.6)), SR), 0, 0, 0)], -25, 0.5)]
    # Selbst getroffen: Schlag auf die Weste
    vest = pitch(events(fsd(391882), 1, 0.3)[0], 0.8)
    sp = events(fsd(204026), 3, 0.3, gap=0.8)
    g['hurt'] = [ui([(pitch(fl[k], 0.72), 0, 0, 0.1 * (-1) ** k), (lp(vest, 2600), 0, -7, 0), (sp[k], 0.004, -11, 0), (sub_boom(110, 55, 0.06, 9000), 0, -5, 0)], -18, 0.35) for k in range(3)]
    n = int(0.75 * SR)
    hb = np.zeros((n, 1))
    add(hb, sub_boom(78, 46, 0.075, 9600), 0, 1)
    add(hb, lp(pitch(fl[2], 0.45), 260) * 0.6, 0)
    add(hb, sub_boom(66, 42, 0.09, 9600), 0.24, 0.75)
    g['heartbeat'] = [fade(master(hb, -24, 0.85), 0.001, 0.2)]
    # Menü: kurze, trockene Klicks mit hellem Kern
    tick = events(fsd(249931), 2, 0.09, gap=0.2)
    soft = ((1, 1, 1), (2.0, 0.25, 0.5))
    g['hover'] = [ui([(hp(tick[0], 1200), 0, 0, 0), (bell(2350, 0.012, soft, 3000), 0, -4, 0)], -36, 0.08)]
    g['click'] = [ui([(tick[1], 0, 0, 0), (bell(1175, 0.03, soft, 9000), 0, -3, 0), (bell(1760, 0.03, soft, 9000), 0.018, -7, 0)], -28, 0.16)]
    g['error'] = [ui([(bell(233, 0.07, ((1, 1, 1), (2, 0.6, 0.8), (3, 0.5, 0.6), (5, 0.2, 0.4)), 12000), 0, 0, 0), (bell(220, 0.09, ((1, 1, 1), (2, 0.6, 0.8), (3, 0.5, 0.6), (5, 0.2, 0.4)), 12000), 0.10, 0, 0)], -25, 0.35)]
    g['buy'] = [ui([(hp(oga('handgun-reload-sound-effect/reload.wav', 0.62, 0.92), 400), 0, -1, 0), (hp(fsd(405043, 5.85, 6.2), 900), 0.03, -10, 0.2), (bell(1046.5, 0.05, soft, 12000), 0.02, -8, -0.2), (bell(1568, 0.07, soft, 12000), 0.075, -9, 0.2)], -23, 0.45)]
    pad_ = lambda f, d, det: sum(np.sin(2 * np.pi * f * (1 + det * k) * np.arange(int(1.6 * SR)) / SR + k) / (1 + abs(k)) for k in (-2, -1, 0, 1, 2))[:, None] * env(int(1.6 * SR), 0.03, d)
    g['round'] = [ui([(sub_boom(92, 46, 0.3, SR), 0, -3, 0), (pad_(220, 0.45, 0.004), 0, -4, -0.5), (pad_(329.6, 0.45, 0.004), 0, -6, 0.5), (bell(659.3, 0.35, soft, int(1.4 * SR)), 0.03, -9, 0)], -19, 1.5, -9)]
    rd = [(bell(880, 0.07, ((1, 1, 1), (2, 0.4, 0.7), (3, 0.15, 0.5)), 16000), 0.22 * k, 0, 0) for k in range(2)]
    g['ready'] = [ui(rd + [(bell(1318.5, 0.22, ((1, 1, 1), (2, 0.4, 0.7), (3, 0.15, 0.5)), 32000), 0.44, 1, 0)], -20, 1.1, -11)]
    return pack('fx_ui', g, 2, 224)


# ------------------------------------------------------------------ Zombies und Schmerzlaute

def grp_creature():
    def voice(x, r, target, length, dark=5200, drive=2.0):
        n = int(length * SR)
        x = pad(pitch(x, r), n)
        y = eq(sat(comp(norm(hp(x, 60)), -24, 3, 0.01, 0.15), drive), (20, -20), (70, 0), (300, 1), (1200, 0), (3000, 2), (dark, -4), (14000, -18), (24000, -30))
        low = lp(pitch(x, 0.5), 260)
        add(y, norm(low), 0, 0.35)
        return fade(master(y, target), 0.02, length * 0.3)
    g = {}
    bear = [fsd(i) for i in (416860, 416861, 416862)]
    beast = fsd(186673)
    cat = fsd(126731)
    br = fsd(426229)
    g['growl'] = [voice(bear[0], 1.18, -20, 1.9), voice(bear[1], 1.3, -20, 1.6), voice(bear[2], 1.2, -20, 1.25), voice(events(br, 1, 1.8, pre=0.05)[0], 0.8, -21, 1.7), voice(events(cat, 1, 1.8, pre=0.05)[0], 1.0, -21, 1.6)]
    g['growl_heavy'] = [voice(events(beast, 1, 1.9, pre=0.05)[0], 0.82, -17, 2.0), voice(bear[0], 0.78, -17, 2.2), voice(fsd(410343, 1.4, 3.6), 0.8, -17, 2.2)]
    swipe = [fsd(i) for i in (422511, 422506, 59990)]
    fl = events(fsd(413292), 6, 0.25)
    rip = fsd(400174)
    out = []
    for k in range(3):
        n = int(0.75 * SR)
        y = np.zeros((n, 1))
        add(y, norm(pitch(swipe[k], 0.85)), 0, 0.8)
        add(y, norm(pitch(fl[k], 0.75)), 0.09, 0.8)
        add(y, norm(pitch(rip, 0.8 + 0.1 * k)), 0.10, 0.4)
        add(y, norm(voice(bear[k], 1.5, -20, 0.7)), 0, 0.45)
        out.append(fade(master(y, -17), 0.002, 0.25))
    g['zattack'] = out
    die = fsd(169747)
    g['zdie'] = [voice(bear[1], 0.95, -19, 1.7), voice(events(die, 1, 1.6, pre=0.05)[0], 0.75, -20, 1.8)]
    # Körper fällt zu Boden: Ausrüstung und Aufprall
    bag = events(fsd(391882), 4, 0.4, gap=0.3)
    fist = [fsd(369109), fsd(369073)]
    g['bodyfall'] = [layer([(lp(pitch(bag[k], 0.7), 3000), 0, 0), (lp(pitch(fist[k % 2], 0.6), 420), 0, -1), (lp(bag[(k + 1) % 4], 4000), 0.17, -7), (hp(bag[k], 1500), 0.02, -15)], -20, 0.75) for k in range(3)]
    return pack('fx_creature', g, 1, 176)


# ------------------------------------------------------------------ Ereignisse der Fluchtroute (Zombie Escape)

def seamless(x, L, over=0.35):
    """Schleife der Länge L: Ende überblendet in den Anfang; davor und dahinter 0,1 s Umlauf als Rand für MP3"""
    n, k = int(L * SR), int(over * SR)
    y = x[:n].copy()
    w = np.linspace(0, np.pi / 2, k)[:, None]
    y[:k] = x[n:n + k] * np.cos(w) + y[:k] * np.sin(w)
    m = SR // 10
    return np.concatenate([y[-m:], y, y[:m]])


def musicbox():
    """Karussell-Orgel mit Spieluhr: eigener Walzer in a-Moll, über alte Lautsprecher"""
    q = 60 / 152
    N = {n: 440 * 2 ** ((i - 9) / 12) for i, n in enumerate(('C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'))}
    f = lambda s: N[s[:-1]] * 2.0 ** (int(s[-1]) - 4)
    tune = ('A5 C6 E6|D6 C6 B5|C6 B5 A5|E5 - -|F5 A5 C6|B5 A5 G#5|A5 B5 C6|B5 - E5|'
            'A5 C6 E6|F6 E6 D6|E6 D6 C6|A5 - B5|C6 - A5|B5 G#5 E5|A5 E5 C5|A4 - -').split('|')
    chord = 'Am E Am Am F E Am E Am Dm Am F Am E Am Am'.split()
    bass = {'Am': ('A3', 'C4', 'E4'), 'E': ('E3', 'B3', 'G#4'), 'F': ('F3', 'C4', 'A4'), 'Dm': ('D3', 'A3', 'F4')}
    L = len(tune) * 3 * q
    n = int((L + 3) * SR)
    y = np.zeros((n, 1))
    rng = np.random.default_rng(3)
    comb = ((1, 1, 1), (2.0, 0.22, 0.6), (3.01, 0.1, 0.4), (5.4, 0.16, 0.16), (8.9, 0.06, 0.08))
    def pipe(fr, d, g):
        m = int((d + 0.12) * SR)
        t = np.arange(m) / SR
        e = np.clip(t / 0.03, 0, 1) * np.clip((d + 0.1 - t) / 0.09, 0, 1)
        return (sum(a * np.sin(2 * np.pi * fr * h * t + 0.5 * np.sin(2 * np.pi * 5.3 * t)) for h, a in ((1, 1), (2, 0.5), (3, 0.28), (4, 0.16), (6, 0.08))) * e * g)[:, None]
    for i, bar in enumerate(tune):
        for b, note in enumerate(bar.split()):
            t = (i * 3 + b) * q + 0.012 * rng.random()
            if note != '-':
                add(y, bell(f(note), 0.5, comb, int(1.8 * SR)), t, 0.5)
                add(y, pipe(f(note) / 2, q * 0.85, 0.10), t)
            lo, m1, m2 = bass[chord[i]]
            if b == 0:
                add(y, pipe(f(lo), q * 0.8, 0.22), t)
            else:
                add(y, pipe(f(m1), q * 0.4, 0.085), t)
                add(y, pipe(f(m2), q * 0.4, 0.085), t)
    # leiert wie ein altes Laufwerk, klingt nach Trichterlautsprecher
    p = np.arange(n) + 26 * np.sin(2 * np.pi * np.arange(n) / SR / (L / 11))
    y = np.interp(p, np.arange(n), y[:, 0])[:, None]
    y = sat(eq(y, (20, -50), (260, -14), (520, 0), (1600, 3), (3400, 1), (6000, -10), (12000, -34), (24000, -60)), 1.5)
    m = int(L * SR)
    y[:n - m] += y[m:]
    y = y[:m]
    k = SR // 10
    y = master(y, -19, 0.8)
    return np.concatenate([y[-k:], y, y[:k]])


def grp_event():
    g = {}
    steel = [pitch(x, r) for x, r in zip(events(fsd(340583), 5, 0.8, gap=0.5, th=0.15), (0.42, 0.5, 0.36, 0.55, 0.46))]
    clank = events(fsd(340493), 8, 0.5, gap=0.35, th=0.15)
    clank = [clank[k % len(clank)] for k in range(8)]
    ice, gravel = fsd(426205), fsd(391882)
    chips = events(ice, 8, 0.4, gap=0.18, th=0.12)
    chips = [chips[k % len(chips)] for k in range(8)]
    glass = [fsd(434446), fsd(434437), fsd(390706)]
    chair, gate, bow = fsd(175410), fsd(399449), fsd(274085)
    splash = [fsd(316744, 0, 1.25), fsd(9508), fsd(404829), fsd(378262, 1.0, 2.4)]
    scrape = fsd(340606, 0.25, 1.7)

    def rubble(y, t0, span, count, seed, g0, lo=0.35, hi=0.9):
        rng = np.random.default_rng(seed)
        for _ in range(count):
            u, src = rng.random(), ice if rng.random() < 0.6 else gravel
            d = 0.08 + 0.28 * rng.random()
            i = int(rng.random() * (len(src) - 0.4 * SR))
            add(y, norm(hp(pitch(fade(src[i:i + int(d * SR)], 0.002, d * 0.8), lo + rng.random() * (hi - lo)), 110)), t0 + u * span, g0 * rng.random() ** 1.5 * (1 - 0.6 * u))

    def groan(x, r, n, seed):
        """tiefes Ächzen großer Stahlteile: gedehnte Quietscher mit wandernder Tonhöhe, dazu Körperschall"""
        z = pitch(x, r)
        z = pad(np.concatenate([z] * int(np.ceil(n / len(z)))), n)
        t = np.arange(n) / SR
        w = np.interp(np.arange(n) + 900 * np.sin(2 * np.pi * (0.7 + 0.2 * seed) * t), np.arange(n), z[:, 0])[:, None]
        return norm(add(norm(eq(w, (20, -30), (60, 0), (900, 2), (2600, 0), (7000, -12), (24000, -40))), norm(lp(pitch(w, 0.5), 240)), 0, 0.5))

    # Dampfpfeife der Lok: lang, und kurz–kurz–lang; Zischen des Dampfs darunter
    wh = fade(eq(fsd(71778, 0.38, 3.0), (20, -40), (250, -8), (500, 0), (4000, 2), (24000, -6)), 0.02, 0.25)
    hiss = eq(noise(int(4.6 * SR), 400, 1), (20, -60), (400, -20), (1800, 0), (9000, -2), (24000, -14))
    def whistle(parts, n, target=-13):
        y = np.zeros((int(n * SR), 1))
        for a, d in parts:
            add(y, fade(norm(wh)[:int(d * SR)], 0.02, 0.12), a, 1)
            m = int((d + 0.5) * SR)
            t = np.arange(m) / SR
            add(y, norm(hiss[:m]) * (np.clip(t / 0.03, 0, 1) * np.where(t < d, 1, np.exp(-(t - d) / 0.13)))[:, None], a, 0.10)
        return fade(master(mono(wet(y, 'field', -9)[:len(y)]), target, 0.85), 0.004, 0.9)
    g['steam_whistle'] = [whistle([(0.03, 2.5)], 4.6), whistle([(0.03, 0.42), (0.75, 0.42), (1.5, 2.3)], 4.6)]

    # Brücke: Ächzen (drei Fassungen), dann Bruch mit Trägern, Brocken und Aufschlag im Fluss
    def creak(k):
        n = int(2.4 * SR)
        y = np.zeros((n, 1))
        a = groan((chair, gate[int(2.0 * SR):], bow)[k], (0.42, 0.5, 0.33)[k], int(1.9 * SR), k)
        add(y, fade(a, 0.12, 0.8), 0.05, 0.8)
        add(y, norm(steel[k]), (0.0, 0.7, 0.35)[k], 0.7)
        rubble(y, 0.1, 1.8, 18, 410 + k, 0.35)
        return fade(master(mono(wet(y, 'street', -12)[:n]), -18, 0.85), 0.004, 0.7)
    g['bridge_creak'] = [creak(k) for k in range(3)]
    n = int(6.2 * SR)
    t = np.arange(n) / SR
    y = np.zeros((n, 1))
    add(y, norm(pitch(mono(blast(1, False)), 0.8)), 0, 0.55)
    for k, at in enumerate((0.0, 0.16, 0.42, 0.75, 1.0)):
        add(y, norm(pitch(steel[k], 0.8)), at, 0.9 - 0.1 * k)
    add(y, fade(groan(chair, 0.36, int(1.8 * SR), 1), 0.05, 1.0), 0.1, 0.5)
    rubble(y, 0.0, 3.6, 130, 420, 0.5, 0.28, 0.8)
    for k, at in enumerate((0.72, 0.95, 1.25, 1.6, 2.1)):
        add(y, norm(pitch(splash[k % 4], (0.42, 0.5, 0.36, 0.45, 0.55)[k])), at, (1.0, 0.8, 0.9, 0.6, 0.5)[k])
    add(y, norm(eq(noise(n, 421, 1), (15, -30), (30, 0), (110, 0), (300, -12), (900, -34), (24000, -70)) * (np.clip(t / 0.05, 0, 1) * np.exp(-t / 1.1))[:, None]), 0, 0.6)
    g['bridge_fall'] = [fade(master(mono(wet(y, 'field', -11)[:n]), -11.5), 0.001, 2.2)]

    # Kran: Seil reißt (Peitschen), Container schlägt auf
    def snap(k):
        n = int(1.1 * SR)
        y = np.zeros((n, 1))
        add(y, snapcrack(430 + k, 900, 0.03), 0, 0.9)
        add(y, norm(pitch(clank[k], 1.3)), 0.0, 0.8)
        t = np.arange(n) / SR
        add(y, (np.sin(2 * np.pi * np.cumsum(700 + 1500 * np.exp(-t / 0.05)) / SR) * np.exp(-t / 0.12))[:, None], 0.01, 0.35)
        add(y, norm(pitch(scrape, 1.4))[:int(0.5 * SR)], 0.02, 0.3)
        return fade(master(mono(wet(y, 'street', -10)[:n]), -14), 0.0003, 0.5)
    g['cable_snap'] = [snap(0), snap(1)]
    n = int(3.6 * SR)
    y = np.zeros((n, 1))
    add(y, sub_boom(70, 30, 0.45, SR * 2), 0, 1.0)
    for k, (at, a) in enumerate(((0, 1), (0.015, 0.9), (0.19, 0.6), (0.42, 0.35), (0.6, 0.2))):
        add(y, norm(pitch(steel[k], 0.62)), at, a)
    add(y, norm(pitch(gate[int(0.3 * SR):], 0.55)), 0.02, 0.55)
    add(y, fade(norm(pitch(scrape, 0.6)), 0.05, 0.8), 0.1, 0.25)
    rubble(y, 0.02, 1.5, 40, 440, 0.4)
    g['container_fall'] = [fade(master(mono(wet(y, 'street', -8)[:n]), -11), 0.0005, 1.2)]

    # Tor: Stahlplatten reißen heraus und fallen
    n = int(3.2 * SR)
    y = np.zeros((n, 1))
    add(y, norm(pitch(mono(blast(0, False)), 0.9)), 0, 0.5)
    for k in range(12):
        add(y, norm(pitch((steel[:4] + clank)[k], 0.8 + 0.05 * (k % 5))), (0, 0.01, 0.05, 0.3, 0.52, 0.7, 0.86, 1.0, 1.12, 1.3, 1.5, 1.8)[k], 1.0 if k < 3 else 0.65 - 0.03 * k)
    add(y, norm(pitch(scrape, 0.8)), 0.05, 0.4)
    g['gate_burst'] = [fade(master(mono(wet(y, 'street', -9)[:n]), -11.5), 0.0005, 1.0)]

    # Eis: Risse laufen, dann zerspringt der Block
    def crack(k):
        n = int(0.8 * SR)
        y = np.zeros((n, 1))
        for j in range(3):
            add(y, norm(pitch(chips[(k * 3 + j) % 8], 0.75 + 0.2 * j)), 0.02 + 0.13 * j * (1 + 0.3 * k), 0.9 - 0.2 * j)
        t = np.arange(n) / SR
        add(y, (np.sin(2 * np.pi * np.cumsum(420 + 2600 * np.exp(-t / 0.018)) / SR) * np.exp(-t / 0.07))[:, None], 0.02, 0.3)
        return fade(master(mono(wet(y, 'street', -12)[:n]), -17), 0.0005, 0.3)
    g['ice_crack'] = [crack(k) for k in range(3)]
    def shatter(k):
        n = int(2.2 * SR)
        y = np.zeros((n, 1))
        add(y, norm(hp(pitch(glass[k], 0.7), 200)), 0, 0.9)
        add(y, norm(hp(pitch(glass[2], 0.55), 150)), 0.03, 0.6)
        add(y, sub_boom(120, 48, 0.12, SR), 0, 0.7)
        for j in range(8):
            add(y, norm(pitch(chips[j], 0.6 + 0.07 * j)), 0.02 + 0.09 * j, 0.7 - 0.06 * j)
        rubble(y, 0.1, 1.2, 30, 450 + k, 0.3, 0.8, 1.5)
        return fade(master(mono(wet(y, 'street', -11)[:n]), -13.5), 0.0005, 0.9)
    g['ice_burst'] = [shatter(0), shatter(1)]

    # Sturmböe: breites Rauschen mit wandernden Pfeiftönen
    n = int(8.5 * SR)
    t = np.arange(n) / SR
    y = np.zeros((n, 1))
    for k, (f0, q, a) in enumerate(((260, 90, 1.0), (520, 120, 0.8), (950, 160, 0.45), (1700, 260, 0.2))):
        nz = noise(n, 460 + k, 1)
        f = np.fft.rfft(nz, axis=0)
        fr = np.fft.rfftfreq(n, 1 / SR)
        band = np.fft.irfft(f * np.exp(-0.5 * ((fr - f0) / q) ** 2)[:, None], n, 0)
        lfo = 0.55 + 0.45 * np.sin(2 * np.pi * (0.21 + 0.09 * k) * t + 1.7 * k)
        add(y, norm(band) * lfo[:, None], 0, a)
    add(y, norm(eq(noise(n, 470, 1), (20, -20), (60, 0), (400, -4), (3000, -14), (9000, -22), (24000, -40))), 0, 0.5)
    y *= (np.clip(t / 1.6, 0, 1) ** 1.5 * np.clip((8.5 - t) / 2.6, 0, 1))[:, None]
    g['gust'] = [fade(master(y, -17, 0.85), 0.1, 0.5)]

    # Schleifen: Kesselwagen auf dem Gleis, Musik des Karussells
    roll = fsd(95067)
    y = norm(eq(roll, (20, -12), (45, 0), (220, 3), (900, 0), (3000, -2), (8000, -8), (24000, -30)))
    n = int(4.0 * SR)
    joint = np.zeros((len(y), 1))
    for k in range(int(len(y) / SR / 0.5)):
        for d in (0.0, 0.09):
            add(joint, norm(lp(pitch(clank[k % 4], 0.5), 1800)), 0.5 * k + d, 0.5)
    g['rail_loop'] = [master(seamless(y[SR:SR + int(4.6 * SR)] + 0.9 * joint[SR:SR + int(4.6 * SR)], 4.0), -16, 0.85)]
    g['carousel_loop'] = [musicbox()]
    return pack('fx_event', g, 1, 160)


# ------------------------------------------------------------------ Schaltbare Anlagen (nur auf Maps mit Schaltern geladen)

def grp_controls():
    g = {}
    # Schotts: Hydraulik läuft an, fährt, läuft aus; Zuschlag aus Riegel, schwerem Stahl und tiefem Schlag
    n = int(1.7 * SR)
    lift, rail = fsd(118718)[int(0.42 * SR):int(2.1 * SR)], fsd(341328, 2.6, 4.6)
    t = np.arange(len(lift)) / SR
    y = np.zeros((n, 1))
    add(y, norm(eq(lift, (20, -30), (60, 0), (300, 2), (1500, -2), (5000, -9), (24000, -30))) * np.interp(t, (0, 0.09, 1.23, 1.45), (0, 1, 1, 0))[:, None], 0.02, 0.8)
    add(y, norm(hp(rail, 500)) * np.interp(np.arange(len(rail)) / SR, (0, 0.1, 1.2, 1.5), (0, 1, 0.8, 0))[:, None], 0.03, 0.45)
    steel = events(fsd(340583), 3, 0.8, gap=0.5, th=0.15)
    add(y, norm(lp(pitch(steel[1], 0.62), 1600)), 0.0, 0.55)
    g['gate_move'] = [fade(master(mono(wet(y, 'street', -13)[:n]), -17), 0.002, 0.25)]

    def shut(k):
        n = int(1.25 * SR)
        y = np.zeros((n, 1))
        add(y, norm(lp(pitch(steel[k], (0.44, 0.5)[k]), 3200)), 0, 1.0)
        add(y, norm(fsd(339369, 0.39, 1.4)), 0.0, 0.5)
        add(y, norm(events(fsd(399449), 1, 0.5, th=0.3)[0]), 0.07, 0.4)
        add(y, sub_boom(96, 42, 0.09, SR), 0, 0.8)
        return fade(master(mono(wet(y, 'street', -11)[:n]), -14), 0.0005, 0.6)
    g['gate_shut'] = [shut(0), shut(1)]
    btn = [fsd(405043, a, b) for a, b in ((5.2, 5.5), (5.85, 6.1))]
    g['switch'] = [foley([(btn[k], 0, 0, 0), (lp(pitch(btn[1 - k], 0.55), 1500), 0.002, -3, 0), (bell(1480, 0.05, ((1, 1, 1), (2, 0.3, 0.6)), 9000), 0.05, -13, 0)], -21) for k in range(2)]

    # Rolltor: Motor läuft an, Lamellen klappern gleichmäßig durch die Schiene; unten schlägt die Schlussleiste auf
    n = int(2.2 * SR)
    t = np.arange(n) / SR
    run = np.interp(t, (0, 0.07, 1.98, 2.12), (0, 1, 1, 0))[:, None]
    y = np.zeros((n, 1))
    rattle = fsd(101480, 1.82, 3.42)
    rattle = pad(np.concatenate([rattle[:int(1.1 * SR)], rattle[int(0.2 * SR):]]), n)
    add(y, norm(eq(rattle, (20, -40), (180, -14), (420, 0), (1500, 3), (6000, 3), (24000, -6))) * run, 0.02, 0.75)
    add(y, norm(eq(pad(fsd(414820, 2.45, 4.6), n), (20, -30), (70, 0), (400, 2), (2000, -4), (24000, -30))) * run, 0.0, 0.55)
    for k in range(17):
        add(y, norm(hp(pitch(steel[k % 3], 1.5), 900))[:int(0.09 * SR)] * np.linspace(1, 0, int(0.09 * SR))[:, None], 0.05 + k * 0.118 + 0.008 * (k * 7 % 3), 0.16)
    add(y, norm(lp(pitch(btn[0], 0.5), 1200)), 0.0, 0.5)
    g['roll_move'] = [fade(master(mono(wet(y, 'street', -13)[:n]), -17), 0.002, 0.15)]
    n = int(1.2 * SR)
    y = np.zeros((n, 1))
    add(y, norm(eq(fsd(101480, 3.54, 4.1), (20, -30), (90, 0), (500, 2), (3000, 2), (24000, -8))), 0, 1.0)
    add(y, norm(lp(pitch(steel[2], 0.55), 2600)), 0.0, 0.7)
    add(y, sub_boom(110, 48, 0.07, SR), 0, 0.6)
    g['roll_shut'] = [fade(master(mono(wet(y, 'street', -11)[:n]), -15), 0.0005, 0.5)]

    # Vorhang: Ringe laufen über die Stange, schwerer Stoff schleift nach
    def veil(k):
        n = int(1.05 * SR)
        y = np.zeros((n, 1))
        r = fsd(345102, 0.76, 1.56)
        add(y, norm(hp(pitch(r, (0.94, 1.06)[k]), 700)), 0.0, 0.5)
        c = eq(pitch(fsd(208689, (6.2, 11.2)[k], (7.2, 12.1)[k]), 0.72), (20, -30), (150, 0), (900, 2), (6000, -2), (24000, -14))
        add(y, norm(c)[:int(0.95 * SR)], 0.02, 0.8)
        add(y, norm(lp(fsd(367328, (3.1, 7.4)[k], (3.7, 8.0)[k]), 900)), 0.35, 0.5)
        return fade(master(mono(wet(y, 'room', -14)[:n]), -21), 0.004, 0.3)
    g['veil'] = [veil(0), veil(1)]

    # Schleuse: Ventilschlag, dann entweicht der Überdruck und läuft aus
    n = int(1.9 * SR)
    t = np.arange(n) / SR
    y = np.zeros((n, 1))
    add(y, norm(hp(fsd(388565, 0.03, 0.5), 900)) * np.interp(np.arange(int(0.47 * SR)) / SR, (0, 0.02, 0.3, 0.47), (0, 1, 0.8, 0))[:, None], 0.03, 0.9)
    h = norm(eq(fsd(388568, 0.05, 1.8), (20, -60), (600, -20), (2000, 0), (9000, 2), (24000, -4)))
    add(y, h * np.exp(-np.arange(len(h)) / SR / 0.42)[:, None], 0.05, 0.8)
    add(y, norm(lp(pitch(steel[0], 0.7), 1900)), 0.0, 0.6)
    g['airlock'] = [fade(master(mono(wet(y, 'room', -10)[:n]), -18), 0.001, 0.5)]

    # Hauptschalter: Hebel und Schütz schlagen um; aus: das Brummen der Röhren fällt ab, an: sie zünden flackernd
    lever = [fsd(249931, a, a + 0.25) for a in (0.70, 1.055)]
    n = int(1.7 * SR)
    t = np.arange(n) / SR

    def breaker(on):
        y = np.zeros((n, 1))
        add(y, norm(pitch(lever[on], 0.7)), 0, 0.8)
        add(y, norm(lp(pitch(steel[1], 0.6), 1700)), 0.012, 0.8)
        add(y, sub_boom(90, 45, 0.06, SR), 0.012, 0.5)
        if on:
            hum = np.interp(t, (0, 0.18, 0.9, 1.7), (0, 0.5, 0.7, 0))
            f = 100 * np.ones(n)
            for k, at in enumerate((0.16, 0.27, 0.31, 0.46, 0.62)):
                add(y, bell(3100 + 410 * (k * 3 % 5), 0.035, ((1, 1, 1), (1.51, 0.5, 0.7), (2.7, 0.3, 0.4)), int(0.2 * SR)), at, 0.12)
        else:
            hum = np.interp(t, (0, 0.03, 0.9), (0, 1, 0)) ** 1.6
            f = np.interp(t, (0, 0.05, 0.9), (100, 100, 38))
        ph = 2 * np.pi * np.cumsum(f) / SR
        add(y, (sum(a * np.sin(m * ph + m) for m, a in ((1, 1), (2, 0.7), (3, 0.5), (6, 0.2), (11, 0.08))) * hum)[:, None], 0.0, 0.16)
        return fade(master(mono(wet(y, 'street', -9)[:n]), -17), 0.0005, 0.5)
    g['breaker_off'], g['breaker_on'] = [breaker(0)], [breaker(1)]
    return pack('fx_controls', g, 1, 160)


# ------------------------------------------------------------------ Terrarium (wird nur auf dieser Map geladen)

def grp_garden():
    g = {}
    btn = [fsd(405043, a, b) for a, b in ((5.2, 5.5), (5.85, 6.1))]
    # Bewässerung: Ventil öffnet mit einem Stoß, dann feines Sprühen, das nach einigen Sekunden nachlässt
    def spray(k):
        n = int(6.4 * SR)
        t = np.arange(n) / SR
        y = np.zeros((n, 1))
        a = fsd(415287)[int((0.5 + 0.4 * k) * SR):]
        a = np.tile(a, (int(np.ceil(n / len(a))), 1))[:n]
        b = fsd(75972)[int(2 * k * SR):][:n]
        run = (np.clip(t / 0.05, 0, 1) * np.interp(t, (0, 0.25, 0.7, 4.2, 6.3), (1.0, 1.0, 0.55, 0.42, 0)))[:, None]
        add(y, norm(eq(a, (20, -40), (500, -18), (2000, -3), (6000, 0), (24000, -8))) * run, 0.03, 0.8)
        add(y, norm(hp(b, 400)) * run, 0.05, 0.5)
        add(y, norm(fsd(164685, 0.03, 0.24)), 0.0, 0.55)
        add(y, norm(lp(pitch(btn[0], 0.5), 900)), 0.0, 0.6)
        return fade(master(y, -21, 0.8), 0.001, 0.8)
    g['mist'] = [spray(0), spray(1)]

    # Schleifen: Magnetbahn (Fahrtwind einer Bahn ohne Gleisstöße, darunter Umrichter), Wasserfall, Regenwald
    L = 4.0
    m = int((L + 0.4) * SR)
    t = np.arange(m) / SR
    wind = norm(eq(fsd(380679, 6.0, 6.0 + L + 0.4), (20, -20), (70, 0), (400, 2), (1500, -2), (4000, -8), (24000, -30)))
    hum = sum(a * np.sin(2 * np.pi * f * t + p + 0.25 * np.sin(2 * np.pi * v * t)) for f, a, p, v in ((92, 1, 0, 0.5), (184, 0.6, 1, 0.75), (368, 0.35, 2, 1.0), (736, 0.16, 0.5, 1.25), (1110, 0.08, 1.4, 0.5)))[:, None]
    g['maglev_loop'] = [master(seamless(add(wind.copy(), norm(hum), 0, 0.5), L), -17, 0.85)]
    L = 11.0
    fall = norm(eq(fsd(395105, 1.0, 1.0 + L + 1.2), (20, -14), (80, 0), (300, 2), (2500, 0), (24000, -6)))
    b = fsd(250943, 2.0, 2.0 + L + 1.2)
    g['water_loop'] = [master(seamless(add(fall, norm(eq(b, (20, -20), (100, 0), (1200, 1), (24000, -10))), 0, 0.6), L, 1.0), -20, 0.8)]

    # Regenwald: Grillen, das hohe Zirpen aus der Amazonas-Aufnahme und ferne Vögel; einzelne Rufe extra
    L = 18.0
    m = int((L + 1.6) * SR)

    def tiled(x):
        # kurze Aufnahme mit weichen Übergängen auf die Länge der Schleife bringen
        k, y, at = int(0.8 * SR), np.zeros((m + len(x), 1)), 0
        w = np.linspace(0, np.pi / 2, k)[:, None]
        x = x.copy()
        x[:k] *= np.sin(w)
        x[-k:] *= np.cos(w)
        while at < m:
            y[at:at + len(x)] += x[:len(y) - at]
            at += len(x) - k
        return y[:m]
    y = 0.35 * norm(hp(tiled(fsd(34647, 0.1, 7.35)), 1500)) + 0.22 * norm(hp(tiled(fsd(13738, 2.7, 6.3)), 4200)) + 0.5 * norm(pad(hp(fsd(427085), 1300), m))
    g['jungle_loop'] = [master(seamless(y, L, 1.4), -25, 0.7)]

    def call(i, a, b, f):
        x = hp(hp(fsd(i, a, b), f), f)
        return fade(master(mono(wet(fade(x, 0.06, 0.15), 'field', -9)[:int((b - a + 0.5) * SR)]), -20, 0.8), 0.02, 0.4)
    g['jungle_call'] = [call(*c) for c in ((38573, 1.6, 4.55, 700), (13738, 1.05, 2.75, 900), (13738, 6.5, 8.1, 900), (100039, 1.55, 2.8, 500), (100039, 2.85, 4.3, 900), (100248, 3.7, 4.5, 500), (426953, 6.7, 8.1, 1200))]
    return pack('fx_garden', g, 1, 160)


# ------------------------------------------------------------------ Basis (Insel, wird nur dort geladen)

def grp_hub():
    g = {}
    # Meer an der Kaimauer: Plätschern im Hafen, darunter zwei Brandungsaufnahmen, die sich gegenseitig ablösen
    L = 15.0
    m = int((L + 1.6) * SR)
    lap = norm(eq(fsd(254130, 4.0, 4.0 + L + 1.6), (20, -24), (90, -6), (300, 0), (3000, 2), (9000, 0), (24000, -10)))
    surf = lambda i, a: norm(eq(fsd(i, a, a + L + 1.6), (20, -20), (80, -2), (500, 1), (4000, 0), (24000, -8)))
    y = 0.62 * lap[:m] + 0.4 * pad(surf(425073, 1.5), m) + 0.34 * np.roll(pad(surf(425072, 0.6), m), int(7.2 * SR), axis=0)
    g['sea_loop'] = [master(seamless(y, L, 1.4), -22, 0.7)]
    # Sprung ins Hafenbecken
    big, clean = fsd(378262, 1.0, 2.4), fsd(212143)
    def dive(rate, mix):
        n = int(1.9 * SR)
        y = np.zeros((n, 1))
        add(y, norm(pitch(clean, rate)), 0.0, 0.9)
        add(y, norm(lp(pitch(big, 0.7 * rate), 1800)), 0.01, mix)
        return fade(master(mono(wet(y, 'field', -16)[:n]), -17, 0.85), 0.001, 0.4)
    g['splash'] = [dive(1.0, 0.7), dive(0.86, 0.9), dive(1.12, 0.6)]
    return pack('fx_hub', g, 1, 160)


def grp_case():
    """Kiste öffnen: aufsetzen, drei Ringe rasten ein, Riegel, Deckel mit Druckluft, Fund je Seltenheit"""
    g = {}
    steel = events(fsd(340583), 3, 0.8, gap=0.5, th=0.15)
    btn = [fsd(405043, a, b) for a, b in ((5.2, 5.5), (5.85, 6.1))]
    tick = events(fsd(249931), 2, 0.09, gap=0.2)

    def mix(parts, target, length, room=-12, kind='room', tail=0.5):
        n = int(length * SR)
        y = np.zeros((n, 2))
        for x, t, a, p in parts:
            add(y, pan(norm(mono(x)[:, None] if x.ndim == 1 else x), p), t, db(a))
        return fade(master(pad(wet(y, kind, room), n), target, 0.85), 0.0005, length * tail)
    thud = norm(lp(pitch(steel[1], 0.42), 900))
    g['case_drop'] = [mix([(thud, 0, 0, 0), (norm(fsd(339369, 0.39, 1.2)), 0, -9, 0.1), (sub_boom(88, 38, 0.13, SR), 0, 1, 0), (btn[0], 0.05, -10, -0.3), (btn[1], 0.09, -12, 0.3)], -16, 1.1)]
    # Ring: Rasten laufen vorbei, dann sitzt er; jeder Ring eine Stufe höher
    def ring(k):
        f = (0.8, 0.95, 1.12)[k]
        P = ((1, 1, 1), (2.76, 0.4, 0.6), (5.4, 0.18, 0.4))
        parts = [(hp(pitch(tick[j % 2], f * (1.2 + 0.05 * j)), 700), 0.02 + 0.034 * j, -13 + 0.9 * j, -0.3 + 0.1 * j) for j in range(6)]
        parts = [(x, t, a, p) for x, t, a, p in parts]
        parts += [(pitch(btn[k % 2], 0.62 * f), 0.0, 0, 0), (lp(pitch(steel[k], 0.95 * f), 4200), 0.0, -7, 0), (sub_boom(140 * f, 70 * f, 0.05, 9600), 0, -4, 0), (bell(392 * (1, 1.3348, 1.7818)[k], 0.5, P, SR), 0.0, -13, 0)]
        return mix(parts, -19, 0.95)
    g['case_tick'] = [ring(k) for k in range(3)]
    g['case_lock'] = [mix([(pitch(btn[1], 0.5), 0, 0, -0.35), (pitch(btn[0], 0.5), 0.045, 0, 0.35), (lp(pitch(steel[2], 0.7), 2600), 0, -4, 0), (sub_boom(120, 48, 0.09, SR), 0, -1, 0)], -17, 0.9)]
    # Deckel: Druckluft entweicht, Hydraulik hebt an, tiefer Ton schwillt an
    n = int(1.5 * SR)
    t = np.arange(n) / SR
    hiss = eq(noise(n, 77), (20, -60), (900, -22), (3500, -2), (9000, 0), (16000, -8), (24000, -30)) * (np.clip(t / 0.012, 0, 1) * np.exp(-t / 0.24))[:, None]
    lift = norm(eq(pad(fsd(118718)[int(0.42 * SR):int(1.7 * SR)], n), (20, -30), (70, 0), (300, 1), (1500, -4), (5000, -14), (24000, -40))) * np.interp(t, (0, 0.1, 0.55, 0.9), (0, 1, 0.7, 0))[:, None]
    swell = sum(np.sin(2 * np.pi * f * t + f) * a for f, a in ((65.4, 1), (98, 0.7), (130.8, 0.4)))[:, None] * (np.interp(t, (0, 0.38, 0.5, 1.2), (0, 1, 0.8, 0)) ** 2)[:, None]
    g['case_lid'] = [mix([(hiss, 0, -3, 0), (lift, 0, -5, 0), (swell, 0, -3, 0), (pitch(steel[0], 0.6), 0, -9, 0.2)], -18, 1.45, -9, 'room', 0.4)]
    # Fund: je seltener, desto höher, voller und länger der Akkord; ab Legendär mit tiefem Schlag und Funkeln
    P = ((1, 1, 1), (2, 0.42, 0.7), (3.01, 0.16, 0.5), (4.2, 0.07, 0.35))
    chords = ((261.6, 392), (293.7, 440, 587.3), (329.6, 493.9, 659.3, 830.6), (349.2, 523.3, 698.5, 880, 1046.5), (392, 587.3, 784, 987.8, 1174.7, 1568))
    rng = np.random.default_rng(5)
    def fund(k):
        L = 1.3 + 0.42 * k
        n = int(L * SR)
        t = np.arange(n) / SR
        parts = [(bell(f, 0.32 + 0.13 * k, P, n), 0.055 * j, -3 - 1.2 * j, 0.5 * (-1) ** j) for j, f in enumerate(chords[k])]
        for j, f in enumerate(chords[k][:3]):
            s = sum(np.sin(2 * np.pi * f * (1 + d) * t + 9 * d + j) for d in (-0.004, 0, 0.0035))[:, None]
            parts.append((s * (np.clip(t / 0.12, 0, 1) * np.exp(-t / (0.3 + 0.17 * k)))[:, None], 0, -9 + k, 0.35 * (j - 1)))
        parts.append((sub_boom(96, 40, 0.12 + 0.05 * k, SR), 0, -9 + 2 * k, 0))
        for _ in range(k * 7):
            f = rng.choice(chords[k]) * rng.choice((4, 6, 8))
            parts.append((bell(min(f, 9500), 0.09, ((1, 1, 1),), 12000), 0.12 + rng.random() * L * 0.55, -20 - 5 * rng.random(), rng.uniform(-0.8, 0.8)))
        if k > 2:
            parts.append((hiss, 0, -13, 0))
        return mix(parts, -19 + 0.8 * k, L, -9, 'room', 0.55)
    g['case_find'] = [fund(k) for k in range(5)]
    return pack('fx_case', g, 2, 192)


# ------------------------------------------------------------------ Schritte

# ------------------------------------------------------------------ SPERRSTUNDE (wird nur in diesem Modus geladen)
def grp_curfew():
    g = {}
    steel = events(fsd(340583), 3, 0.8, gap=0.5, th=0.15)

    # Bohrer: Druckluftbohrmaschine in Stahl. Alle halbe Sekunde folgt der nächste Abschnitt, die Ränder blenden über
    n = int(0.62 * SR)
    ramp = np.sin(np.interp(np.arange(n) / SR, (0, 0.12, 0.5, 0.62), (0, 1, 1, 0)) * np.pi / 2)[:, None]
    run = fsd(386264, 0.4, 2.2)

    def drill(k):
        a = int((0.9 + 1.7 * k) * SR)
        y = norm(eq(fsd(386266)[a:a + n], (20, -40), (120, -6), (700, 2), (3000, 2), (9000, -1), (24000, -12)))
        add(y, norm(lp(run[int(0.25 * k * SR):][:n], 900)), 0, 0.5)
        return master(y, -16, 0.7) * ramp
    g['cf_drill'] = [drill(k) for k in range(4)]

    # Tresor geht auf: Riegel fahren zurück, Tür schwingt schwer auf, Restdruck entweicht
    def vault(k):
        n = int(1.9 * SR)
        y = np.zeros((n, 1))
        for j, at in enumerate((0.0, 0.11, 0.2)):
            add(y, norm(lp(pitch(steel[(j + k) % 3], 0.8 - 0.05 * j), 4200)), at, 0.6)
        add(y, norm(lp(pitch(steel[k], 0.42), 1500)), 0.42, 1.0)
        add(y, sub_boom(84, 36, 0.12, SR), 0.42, 0.8)
        add(y, norm(hp(fsd(341198, 0.19, 1.3), 180)) * np.exp(-np.arange(int(1.11 * SR)) / SR / 0.5)[:int(1.11 * SR), None], 0.3, 0.55)
        return fade(master(mono(wet(y, 'room', -9)[:n]), -14), 0.0005, 0.6)
    g['cf_vault'] = [vault(0), vault(1)]

    # Stromausfall: Schütze fallen nacheinander, das Summen der Stadt sackt weg, tiefer Schlag
    n = int(4.2 * SR)
    t = np.arange(n) / SR
    y = np.zeros((n, 2))
    lever = [fsd(249931, a, a + 0.25) for a in (0.70, 1.055)]
    for j, (at, p, v, q) in enumerate(((0.0, 0, 1.0, 0.55), (0.1, 0.1, 0.7, 0.6), (0.24, -0.5, 0.45, 0.7), (0.4, 0.5, 0.4, 0.66), (0.62, -0.8, 0.25, 0.8), (0.95, 0.8, 0.18, 0.75), (1.4, -0.3, 0.1, 0.85))):
        add(y, pan(norm(lp(pitch(lever[j % 2], q), 6000 * v + 900)), p), at, v)
        add(y, pan(norm(lp(pitch(steel[j % 3], q * 0.9), 2200 * v + 300)), p), at + 0.01, v * 0.8)
    f = np.interp(t, (0, 0.12, 2.6), (100, 98, 26))
    ph = 2 * np.pi * np.cumsum(f) / SR
    hum = np.interp(t, (0, 0.02, 0.15, 2.6), (0, 0.8, 1, 0)) ** 1.4
    add(y, (sum(a * np.sin(m * ph + m) for m, a in ((1, 1), (2, 0.8), (3, 0.5), (5, 0.25), (8, 0.12), (13, 0.06))) * hum)[:, None], 0.0, 0.3)
    add(y, sub_boom(70, 28, 0.3, int(1.6 * SR)), 0.02, 1.0)
    g['cf_power'] = [fade(master(wet(y, 'street', -7)[:n], -13), 0.0005, 1.4)]

    # Horn der Bahn: ein kurzer, ein langer Stoß; der lange aus der gehaltenen Mitte der Aufnahme
    h = hp(fsd(278176, 11.50, 12.47), 170)
    on, mid, off = h[:int(0.3 * SR)], h[int(0.3 * SR):int(0.8 * SR)], h[int(0.8 * SR):]
    hold, k = mid.copy(), int(0.12 * SR)
    w = np.linspace(0, np.pi / 2, k)[:, None]
    for _ in range(3):
        hold = np.concatenate([hold[:-k], hold[-k:] * np.cos(w) + mid[:k] * np.sin(w), mid[k:]])

    def blast_(body):
        return np.concatenate([on[:-k], on[-k:] * np.cos(w) + body[:k] * np.sin(w), body[k:-k], body[-k:] * np.cos(w) + off[:k] * np.sin(w), off[k:]])
    n = int(4.2 * SR)
    y = np.zeros((n, 1))
    add(y, fade(h[:int(0.42 * SR)], 0.002, 0.08), 0.0, 0.9)
    add(y, blast_(hold), 0.62, 1.0)
    g['cf_horn'] = [fade(master(mono(wet(norm(y), 'street', -5)[:n]), -14), 0.001, 0.9)]

    # Einfahrt (8 s): Rollen kommt näher, Bremsen quietschen, Druckluft entweicht, Türen gehen auf
    n = int(9.6 * SR)
    y = np.zeros((n, 1))
    come = fsd(341203, 10.6, 19.4)
    gain = np.interp(np.arange(len(come)) / SR, (0, 3, 6.5, 8.0, 8.8), (0.25, 0.8, 1.0, 0.7, 0))[:, None]
    add(y, norm(eq(come, (20, -30), (50, 0), (300, 3), (2500, 0), (9000, -3), (24000, -20))) * gain, 0, 1.0)
    add(y, norm(lp(come, 260)) * gain, 0, 0.6)
    add(y, norm(hp(fsd(388568), 300))[:int(1.3 * SR)], 7.7, 0.5)
    add(y, norm(hp(fsd(341198, 0.19, 1.6), 120)), 8.1, 0.8)
    g['cf_arrive'] = [fade(master(mono(wet(y, 'street', -14)[:n]), -14, 0.8), 0.25, 0.5)]

    # Abfahrt: Türen schlagen zu, Bremse löst, der Umrichter singt in Stufen hoch, das Rollen wird schneller
    n = int(8 * SR)
    t = np.arange(n) / SR
    y = np.zeros((n, 1))
    add(y, norm(hp(fsd(349136, 12.45, 13.2), 60)), 0, 0.9)
    add(y, norm(hp(fsd(388565, 0.0, 1.2), 400)), 0.35, 0.35)
    f0 = np.select([t < 1.9, t < 2.6, t < 3.4], [310 + 60 * (t - 0.6), 392 + 70 * (t - 1.9), 520 + 80 * (t - 2.6)], 640 + 120 * (t - 3.4))
    f0 = np.convolve(np.pad(f0, 960, 'edge'), np.ones(1921) / 1921, 'valid')
    ph = 2 * np.pi * np.cumsum(f0) / SR
    sing = sum(a * np.sin(m * ph + 0.3 * m) for m, a in ((0.5, 0.5), (1, 1), (2, 0.55), (3, 0.3), (4, 0.18), (6, 0.08)))
    add(y, lp((sing * np.interp(t, (0, 0.6, 1.0, 4, 8), (0, 0, 0.5, 0.8, 0.5)))[:, None], 3600), 0, 0.13)
    roll = fsd(341203, 5.0, 13.4)
    p = np.cumsum(np.interp(t, (0, 0.6, 8), (0.0, 0.35, 1.35)))
    r = np.interp(np.minimum(p, len(roll) - 1), np.arange(len(roll)), roll[:, 0])[:, None]
    add(y, norm(eq(r, (20, -30), (45, 2), (300, 3), (3000, 0), (24000, -20))) * np.interp(t, (0, 0.6, 5, 8), (0, 0.1, 1, 0.9))[:, None], 0, 0.8)
    g['cf_leave'] = [fade(master(mono(wet(y, 'street', -13)[:n]), -14, 0.8), 0.0005, 1.6)]

    # Taschenlampe: an und aus
    g['cf_light'] = [foley([(hp(c, 250), 0, 0, 0)], -23) for c in events(fsd(366897), 2, 0.16, gap=0.18, th=0.4)]
    # Beute einstecken: Scheine und Metall in den Rucksack
    cloth = [fsd(208689, a, a + 0.45) for a in (6.3, 11.3)]
    g['cf_loot'] = [foley([(lp(cloth[k], 7000), 0, 0, 0), (hp(pitch(steel[k], 1.9), 1800)[:int(0.22 * SR)], 0.05, -9, 0.1), (hp(pitch(steel[2 - k], 2.3), 2500)[:int(0.2 * SR)], 0.15, -13, -0.1)], -19) for k in range(2)]
    # ---- Fund, Bohren mit Timing, Werkzeuge, Ereignisse
    cel, glo = norm(fsd(413761, 0.0, 4.0)), norm(fsd(348911, 0.0, 2.2))   # Celesta cis' (277,2 Hz), Glockenspiel c5 (2095 Hz)
    tone = lambda f, d: pitch(cel, f / 277.2)[:int(d * SR)]
    star = lambda f, d: pitch(glo, f / 2095)[:int(d * SR)]
    coin = events(fsd(400113), 2, 0.2, gap=0.1)

    def mixed(parts, target, length, room=-13, kind='room', tail=0.4, ceil=0.85):
        n = int(length * SR)
        y = np.zeros((n, 1))
        for x, t, a in parts:
            add(y, norm(fade(mono(x), 0.0005, 0.02)), t, db(a))
        return fade(master(mono(wet(y, kind, room)[:n]), target, ceil), 0.0005, length * tail)

    # Fund je Seltenheit: die Folge steigt, wird länger und heller; ab Legendär tiefer Schlag, beim Nachtauge zwei Akkorde
    steps = ((440.0, 659.3), (440.0, 659.3, 880.0), (392.0, 587.3, 784.0, 987.8), (349.2, 523.3, 698.5, 880.0, 1046.5, 1396.9), (293.7, 440.0, 587.3, 740.0, 880.0, 1174.7, 1480.0, 1760.0))
    rng = np.random.default_rng(11)

    def find(k):
        L = (0.75, 1.0, 1.5, 2.3, 3.4)[k]
        gap = (0.07, 0.075, 0.08, 0.075, 0.07)[k]
        parts = [(tone(f, L), gap * j, -2 - 0.6 * j) for j, f in enumerate(steps[k])]
        parts += [(star(steps[k][-1] * 2, L), gap * len(steps[k]), -11 + k), (hp(coin[k % 2], 1500), 0.0, -13 + k)]
        if k >= 2:
            parts += [(star(rng.choice(steps[k]) * rng.choice((2, 4)), 0.5), 0.3 + rng.random() * L * 0.5, -17 - 5 * rng.random()) for _ in range(5 * k)]
        if k >= 3:
            parts += [(sub_boom(88, 38, 0.22, SR), 0, -3), (tone(steps[k][0] / 2, L), gap * 5, -6), (tone(steps[k][1] / 2, L), gap * 5, -8)]
        if k == 4:
            parts += [(tone(f, 2), 1.05 + 0.02 * j, -4 - j) for j, f in enumerate((370.0, 554.4, 740.0, 1108.7))] + [(sub_boom(70, 30, 0.5, 2 * SR), 1.05, -4)]
        return mixed(parts, -19 + 0.8 * k, L, -11, 'room', 0.5)
    for k in range(5):
        g[f'cf_find{k}'] = [find(k)]

    # Bohren: Treffer im Fenster klingt mit jedem perfekten Treffer eine Stufe höher; daneben verkantet der Bohrer
    ping = events(fsd(386113), 1, 0.4)[0]
    g['cf_perfect'] = [mixed([(tone(f, 0.55), 0, 0), (star(f * 2, 0.5), 0.02, -7), (hp(ping, 2500), 0, -13)], -18, 0.6, -14) for f in (659.3, 740.0, 880.0, 987.8, 1174.7)]
    g['cf_clank'] = [mixed([(pitch(ping, 0.62 - 0.08 * k), 0, 0), (lp(pitch(steel[k], 0.6), 3800), 0.012, -2), (norm(fsd(386266)[int(2.2 * SR):int(2.42 * SR)]) * np.linspace(1, 0, int(2.42 * SR) - int(2.2 * SR))[:, None], 0.0, -4)], -15, 0.62, -12) for k in range(2)]
    # Geheimfach: leises Klicken, dann eine fremde Tonleiter
    g['cf_secret'] = [mixed([(hp(pitch(steel[1], 1.5), 900), 0, -8)] + [(tone(f, 1.6), 0.14 + 0.085 * j, -1 - 0.7 * j) for j, f in enumerate((311.1, 392.0, 493.9, 622.3, 784.0, 987.8, 1244.5))] + [(star(2489, 1), 0.8, -10)], -17, 2.1, -8, 'room', 0.5)]
    # Abwurf schlägt auf: Beton bebt, Blech scheppert
    g['cf_thud'] = [mixed([(sub_boom(76, 26, 0.38, int(1.6 * SR)), 0, 0), (lp(pitch(steel[0], 0.36), 1600), 0, -1), (pitch(steel[2], 0.6), 0.03, -6), (pitch(steel[1], 0.75), 0.19, -11), (norm(lp(pitch(fsd(339369, 0.39, 1.2), 0.6), 2400)), 0, -4)], -12, 2.0, -6, 'street', 0.6)]
    # Sirene am Alarm-Tresor: zwei Sekunden, geht nahtlos in die nächsten über (alte Luftschutzsirene, kurz angeblasen)
    n = int(2.0 * SR)
    t = np.arange(n) / SR
    wail = norm(hp(pitch(fsd(262278, 4.0, 8.2), 1.0), 200))
    f = 430 + 230 * np.sin(np.pi * t / 2.0) ** 2
    ph = 2 * np.pi * np.cumsum(f) / SR
    horn = np.tanh(1.6 * (np.sin(ph) + 0.45 * np.sin(2 * ph + 0.4) + 0.25 * np.sin(3 * ph + 1.1)))[:, None]
    y = norm(eq(horn, (20, -40), (350, -4), (900, 3), (2600, 1), (6000, -14), (24000, -50))) * 0.8 + norm(wail[:n]) * 0.4
    e = np.interp(t, (0, 0.05, 1.86, 2.0), (0, 1, 1, 0))[:, None]
    g['cf_siren'] = [master(mono(wet(y * e, 'street', -10)[:n]), -14, 0.8) * np.interp(t, (0, 0.01, 1.9, 2.0), (0, 1, 1, 0))[:, None]]
    # Notstrom: Schütze ziehen an, das Summen kommt hoch
    n = int(2.6 * SR)
    t = np.arange(n) / SR
    f = np.interp(t, (0, 0.9, 2.6), (30, 99, 100))
    ph = 2 * np.pi * np.cumsum(f) / SR
    hum = (sum(a * np.sin(m * ph + m) for m, a in ((1, 1), (2, 0.8), (3, 0.5), (5, 0.25), (8, 0.12), (13, 0.06))) * np.interp(t, (0, 0.2, 0.9, 1.5, 2.6), (0, 0.4, 1, 0.5, 0)))[:, None]
    g['cf_restore'] = [mixed([(lp(pitch(lever[0], 0.6), 5000), 0, 0), (lp(pitch(lever[1], 0.7), 5000), 0.22, -3), (lp(pitch(lever[0], 0.85), 6000), 0.4, -5), (sub_boom(60, 30, 0.2, SR), 0, -2), (hum, 0, -5)], -15, 2.6, -8, 'street', 0.4)]
    # Rohrpost: Kapsel einlegen, Klappe zu, der Luftstrom reißt sie weg
    n = int(1.7 * SR)
    t = np.arange(n) / SR
    suck = norm(eq(noise(n, 31, 1), (20, -50), (200, -14), (700, 0), (2200, 3), (6000, -8), (24000, -40))) * np.interp(t, (0, 0.05, 0.25, 1.0, 1.7), (0, 0.9, 1, 0.35, 0))[:, None]
    run_ = norm(pitch(fsd(395342), 0.55))
    g['cf_tube'] = [mixed([(lp(pitch(steel[2], 0.9), 3600), 0, -5), (hp(fsd(341198, 0.19, 1.0), 200), 0.12, -4), (suck, 0.16, -5), (run_, 0.2, -1), (lp(pitch(steel[1], 0.7), 1500), 0.62, -12), (lp(pitch(steel[0], 0.6), 1100), 0.9, -17)], -16, 1.9, -9, 'room', 0.45)]
    # Spieluhr: eigene kleine Weise im Dreiertakt, zehn Sekunden, wird gegen Ende langsamer
    A = {'a': 880.0, 'h': 987.8, 'c': 1046.5, 'd': 1174.7, 'e': 1318.5, 'f': 1396.9, 'g': 1661.2, 'A': 1760.0, 'C': 2093.0, 'x': 0}
    y = np.zeros((int(10.4 * SR), 1))
    at = 0.0
    for j, c in enumerate('acAgec' 'dfAgdh' 'aceAec' 'fdhgxx' 'acAgec' 'dfCAfd' 'ecagha'):
        if A[c]:
            add(y, norm(pitch(cel, A[c] / 277.2)[:int(1.3 * SR)]), at, db(-1.5 if j % 3 == 0 else -6))
            add(y, norm(star(A[c] * 2, 0.8)), at, db(-15))
        if j % 6 == 0:
            add(y, norm(tone({0: 440.0, 6: 587.3, 12: 440.0, 18: 659.3, 24: 440.0, 30: 587.3, 36: 440.0}[j], 1.6)), at, db(-7))
        at += 0.205 + 0.0011 * max(0, j - 26) ** 1.6
    g['cf_box'] = [fade(master(mono(wet(hp(y, 420), 'room', -13)[:len(y)]), -18, 0.8), 0.001, 0.8)]
    # Adrenalin: Zischen, dann rast das Herz
    beat = lambda f: sub_boom(74 * f, 40 * f, 0.07, int(0.25 * SR))
    parts = [(hp(fsd(341198, 0.19, 0.7), 900), 0, -5), (hp(pitch(steel[0], 2.2), 2500)[:int(0.12 * SR)], 0, -9)]
    t0 = 0.3
    for j in range(9):
        parts += [(beat(1.0), t0, -1 - 0.8 * j), (beat(1.25), t0 + 0.12, -4 - 0.8 * j)]
        t0 += 0.42 - 0.012 * j
    g['cf_stim'] = [mixed(parts, -17, 3.6, -20, 'room', 0.4)]
    # Sonar: tiefer Ruf, zwei Echos
    n = int(1.1 * SR)
    call = bell(1174.7, 0.42, ((1, 1, 1), (2, 0.12, 0.4), (0.5, 0.35, 0.8)), n)
    g['cf_sonar'] = [mixed([(call, 0, 0), (lp(call, 2600), 0.42, -11), (lp(call, 1500), 0.84, -20), (sub_boom(150, 60, 0.08, 9600), 0, -8)], -18, 2.0, -9, 'street', 0.5)]
    # Thermit: zündet, faucht zwei Sekunden, Metall tropft
    n = int(2.5 * SR)
    t = np.arange(n) / SR
    burn = norm(pad(pitch(fsd(45650, 0.3, 4.5), 1.35), n)) * np.interp(t, (0, 0.06, 0.3, 1.9, 2.5), (0, 1, 0.75, 1, 0))[:, None]
    roar_ = norm(lp(noise(n, 9, 1), 420)) * np.interp(t, (0, 0.1, 1.9, 2.5), (0, 1, 0.9, 0))[:, None]
    g['cf_thermite'] = [mixed([(norm(fsd(341198, 0.19, 0.6)), 0, -3), (burn, 0, 0), (roar_, 0, -9), (sub_boom(90, 40, 0.15, SR), 0, -5)], -14, 2.6, -14, 'room', 0.25)]
    # Schrei der Infizierten: Raubtierbrüllen und Kehlstimme übereinander, eine Hälfte tiefer
    n = int(1.9 * SR)
    beast = fsd(410343, 1.42, 3.3)
    voice_ = fsd(345034, 4.62, 5.95)
    def cry(k):
        y = np.zeros((n, 1))
        add(y, norm(hp(pitch(beast, 1.18 + 0.1 * k), 160)), 0, 1.0)
        add(y, norm(pitch(beast, 0.74)), 0.02, 0.7)
        add(y, norm(hp(pitch(voice_, 1.5 + 0.12 * k), 500)), 0.05, 0.55)
        y = np.tanh(2.2 * norm(y)) * np.interp(np.arange(n) / SR, (0, 0.05, 1.1, 1.9), (0, 1, 0.8, 0))[:, None]
        return fade(master(mono(wet(y, 'street', -7)[:n]), -13, 0.85), 0.001, 0.6)
    g['cf_scream'] = [cry(0), cry(1)]
    # Ereignis beginnt: zwei tiefe Töne, die aufhorchen lassen · Aufstieg (Stufe, Rückkehr)
    g['cf_act'] = [mixed([(tone(220.0, 1.6), 0, 0), (tone(329.6, 1.6), 0.0, -3), (tone(311.1, 1.6), 0.26, -1), (tone(207.7, 1.6), 0.26, -1), (sub_boom(80, 40, 0.3, SR), 0, -2), (sub_boom(74, 36, 0.3, SR), 0.26, -3)], -18, 1.9, -9, 'room', 0.5)]
    g['cf_rise'] = [mixed([(tone(f, 1.4), 0.09 * j, -1) for j, f in enumerate((440.0, 554.4, 659.3, 880.0))] + [(sub_boom(100, 50, 0.2, SR), 0.27, -4), (star(3520, 0.9), 0.36, -12)], -18, 1.9, -10, 'room', 0.5)]
    return pack('fx_curfew', g, 1, 160)


def grp_shift():
    """LETZTE SCHICHT auf der Bohrinsel: Sturmsee, Gasflamme, Hubschrauber, Donner, Fangarme, Vorarbeiter, Verbesserungen"""
    g = {}
    steel = events(fsd(340583), 3, 0.8, gap=0.5, th=0.15)
    T = lambda n: np.arange(n) / SR
    shape = lambda n, *pts: np.interp(T(n), *zip(*pts))[:, None]

    def mixed(parts, target, length, room=-13, kind='street', tail=0.4, ceil=0.85):
        n = int(length * SR)
        y = np.zeros((n, 1))
        for x, t, a in parts:
            add(y, norm(fade(mono(x), 0.0005, 0.02)), t, db(a))
        return fade(master(mono(wet(y, kind, room)[:n]), target, ceil), 0.0005, length * tail)

    # ---- Schleifen: schwere See unter den Decks, Fackel, schwebender Hubschrauber
    L = 12.0
    big = fsd(82270, 6.0, 6.0 + L + 1.6)
    slap = pad(fsd(376799, 18.0, 23.5), int((L + 1.6) * SR))
    y = norm(eq(big, (20, -14), (60, 0), (300, 1), (4000, 0), (24000, -10))) + 0.55 * np.roll(norm(eq(slap, (20, -20), (90, 0), (5000, 0), (24000, -10))), int(3.1 * SR), axis=0) + 0.4 * norm(lp(pitch(big, 0.62)[:len(big)], 220))
    g['storm_loop'] = [master(seamless(y, L, 1.5), -19, 0.75)]
    L = 6.0
    chop = fsd(181071, 6.0, 6.0 + L + 1.2)
    g['heli_loop'] = [master(seamless(norm(eq(chop, (20, -20), (50, 2), (400, 0), (2500, 4), (24000, -10))), L, 0.9), -15, 0.8)]
    L = 5.0
    gas = pitch(fsd(45650, 0.3, 4.6), 0.6)[:int((L + 1.2) * SR)]
    n = len(gas)
    rush = norm(eq(noise(n, 21, 1), (20, -30), (50, 0), (140, 2), (420, -6), (2500, -16), (24000, -40))) * (0.8 + 0.2 * np.sin(2 * np.pi * 7.3 * T(n)) * np.sin(2 * np.pi * 1.9 * T(n)))[:, None]
    g['flare_loop'] = [master(seamless(norm(eq(gas, (20, -10), (120, 2), (1500, 0), (6000, -6), (24000, -30))) * 0.7 + rush, L, 0.9), -17, 0.75)]

    # ---- Donner: naher Einschlag (Riss, Schlag, Grollen) und fernes Rollen
    crack = lambda k: snapcrack(70 + k, 1900, 0.012)
    near = [fsd(243778, 1.08, 5.9), fsd(253953, 0.88, 5.7)]
    g['thunder_near'] = [mixed([(eq(near[k], (20, -6), (60, 2), (900, 3), (5000, 5), (24000, -4)), 0, 0), (crack(k), 0, -4), (crack(k + 2), 0.035, -8), (sub_boom(62, 24, 0.5, 2 * SR), 0.01, -3)], -11, 4.2, -10, 'field', 0.55, 0.89) for k in range(2)]
    far = [fsd(22033, 0.5, 7.1), fsd(432163, 0.38, 6.8)]
    g['thunder_far'] = [mixed([(lp(far[k], 900), 0, 0), (lp(pitch(far[1 - k], 0.7), 240), 0.2, -4)], -16, 5.6, -8, 'field', 0.6) for k in range(2)]

    # ---- Fangarme: Wasser reißt auf, etwas Riesiges stöhnt; Schlag auf Stahl; abgetrennt
    beast, dino, bull, deep = norm(fsd(326743, 0.38, 1.85)), norm(fsd(320345, 1.4, 5.0)), norm(fsd(202072, 0.6, 2.6)), norm(fsd(345731, 0.96, 1.6))
    gush = norm(fsd(378262, 1.0, 2.4))
    juicy = [fsd(361030, 0, 0.35), fsd(148972, 0, 0.5), fsd(234237, 2.5, 3.4), fsd(234237, 5.4, 6.2)]
    n = int(2.2 * SR)
    g['arm_rise'] = [mixed([(pitch(gush, 0.55), 0, 0), (lp(pitch(bull, 0.55), 900) * shape(len(pitch(bull, 0.55)), (0, 0.2), (0.6, 1), (3, 0.6)), 0.25, -3), (hp(gush, 1200), 0.1, -7), (noise(n, 40, 1) * shape(n, (0, 0), (0.15, 1), (2.2, 0)) * 0.2, 0.05, -15), (sub_boom(52, 26, 0.6, 2 * SR), 0.05, -4)], -14, 2.6, -8, 'field', 0.45)]
    g['arm_hit'] = [mixed([(sub_boom(80 - 8 * k, 28, 0.3, SR), 0, 0), (lp(pitch(steel[k], 0.34), 1500), 0, -1), (pitch(steel[2 - k], 0.55), 0.015, -7), (pitch(juicy[0], 0.62), 0, -3), (pitch(gush, 0.9), 0.03, -8), (lp(pitch(fsd(399453, 0.2, 2.4), 0.7), 1200), 0.1, -13)], -11, 1.7, -8, 'street', 0.5, 0.89) for k in range(2)]
    g['arm_cut'] = [mixed([(pitch(juicy[0], 0.7), 0, 0), (juicy[2], 0.05, -4), (np.tanh(1.8 * pitch(dino[int(1.7 * SR):], 0.9)), 0.03, -2), (lp(pitch(bull, 0.7), 1200), 0.05, -5), (pitch(gush, 0.6), 0.7, -5)], -13, 2.4, -8, 'field', 0.45)]

    # ---- Vorarbeiter: Brüllen aus Tier, Stier und tiefer Kehle
    def bellow(k):
        n = int(2.0 * SR)
        y = np.zeros((n, 1))
        add(y, norm(pitch(beast, 0.66 + 0.07 * k)), 0, 1.0)
        add(y, norm(lp(pitch(bull, 0.8 - 0.08 * k), 1500)), 0.02, 0.8)
        add(y, norm(pitch(dino[int(1.6 * SR):int(3.2 * SR)], 0.62)), 0.04, 0.6)
        add(y, norm(pitch(deep, 0.55)), 0.0, 0.5)
        y = np.tanh(2.0 * norm(y)) * shape(n, (0, 0), (0.05, 1), (1.2, 0.8), (2.0, 0))
        return fade(master(mono(wet(y, 'street', -7)[:n]), -12, 0.88), 0.001, 0.6)
    g['boss_roar'] = [bellow(0), bellow(1)]

    # ---- Säure: ausspucken, aufklatschen und zischen
    fizz = lambda d, s: hp(noise(int(d * SR), s, 1), 3500) * (0.4 + 0.6 * (np.random.default_rng(s).random((int(d * SR) // 240 + 1, 1)).repeat(240, 0)[:int(d * SR)]) ** 3)
    g['spit'] = [mixed([(pitch(juicy[1], 0.8 + 0.12 * k), 0, 0), (lp(pitch(deep, 1.3), 1800)[:int(0.35 * SR)], 0, -4)], -18, 0.5, -16, 'room', 0.4) for k in range(2)]
    g['splat'] = [mixed([(pitch(juicy[0], 0.85 + 0.15 * k), 0, 0), (juicy[3][int(0.2 * k * SR):], 0.05, -9), (fizz(0.9, 50 + k) * np.exp(-T(int(0.9 * SR)) / 0.4)[:, None], 0.03, -7)], -17, 1.0, -14, 'room', 0.5) for k in range(2)]

    # ---- Strom: Kettenblitz, Ansage eines Einschlags, Druckwelle, Feuerring
    arc = norm(hp(fsd(341609, 0.05, 0.9), 700))
    buzz = lambda n, f, s: np.sign(np.sin(2 * np.pi * f * T(n)))[:, None] * np.abs(noise(n, s, 1)) ** 0.5

    def zap(k):
        n = int(0.42 * SR)
        e = np.exp(-T(n) / 0.09)[:, None]
        return mixed([(snapcrack(90 + k, 2600, 0.004), 0, 0), (hp(buzz(n, 97 + 13 * k, 60 + k), 900) * e, 0, -4), (pitch(arc, 0.9 + 0.12 * k)[:n] * e, 0, -3), (sub_boom(140, 60, 0.05, 9600), 0, -7)], -15, 0.5, -13, 'room', 0.5)
    g['zap'] = [zap(k) for k in range(3)]
    n = int(1.6 * SR)
    rise = np.cumsum(np.interp(T(n), (0, 1.5, 1.6), (180, 920, 960))) / SR * 2 * np.pi
    g['bolt_warn'] = [fade(master(mono(wet((norm(pad(pitch(arc, 0.8), n)) * 0.0 + norm(hp(buzz(n, 100, 77), 800)) * 0.6 + 0.35 * np.sin(rise)[:, None]) * shape(n, (0, 0), (0.2, 0.35), (1.45, 1), (1.6, 0)), 'street', -12)[:n]), -19, 0.7), 0.005, 0.05)]
    g['wave_ring'] = [mixed([(sub_boom(120, 34, 0.22, SR), 0, 0), (lp(noise(int(0.6 * SR), 81, 1), 1200) * np.exp(-T(int(0.6 * SR)) / 0.16)[:, None], 0, -5), (hp(buzz(int(0.3 * SR), 88, 82), 700) * np.exp(-T(int(0.3 * SR)) / 0.08)[:, None], 0, -8)], -14, 1.1, -8, 'street', 0.5)]
    burst = pitch(fsd(45650, 0.3, 2.4), 1.1)
    g['fire_ring'] = [mixed([(burst * shape(len(burst), (0, 0), (0.05, 1), (0.5, 0.7), (1.2, 0)), 0, 0), (lp(noise(int(0.9 * SR), 83, 1), 500) * shape(int(0.9 * SR), (0, 0), (0.06, 1), (0.9, 0)), 0, -4), (sub_boom(90, 38, 0.2, SR), 0, -3)], -14, 1.2, -10, 'street', 0.5)]
    # Hand am Geländer: nasser Griff auf Rohr
    g['climb'] = [mixed([(lp(pitch(steel[k], 0.75), 2600), 0.02, 0), (pitch(juicy[1], 0.9 + 0.2 * k), 0, -4), (hp(gush, 1500)[:int(0.4 * SR)], 0.05, -12)], -18, 0.7, -12, 'street', 0.5) for k in range(2)]
    # Drohne: helles, trockenes Knallen
    g['drone_shot'] = [mixed([(snapcrack(120 + k, 3300, 0.003), 0, 0), (sub_boom(420, 160, 0.02, 4800), 0, -5), (hp(pitch(steel[k], 2.6), 3000)[:int(0.06 * SR)], 0.004, -12)], -19, 0.16, -18, 'room', 0.6) for k in range(2)]

    # ---- Oberfläche: Karten, Wahl je Seltenheit, Schichtsirene, geschafft, Boss, Einsatz, aufgeholfen
    cel, glo = norm(fsd(413761, 0.0, 4.0)), norm(fsd(348911, 0.0, 2.2))
    tone = lambda f, d: pitch(cel, f / 277.2)[:int(d * SR)]
    star = lambda f, d: pitch(glo, f / 2095)[:int(d * SR)]
    cloth = [fsd(208689, a, a + 0.3) for a in (6.3, 11.3)]
    whip = lambda s: hp(noise(int(0.14 * SR), s, 1), 1200) * shape(int(0.14 * SR), (0, 0), (0.06, 1), (0.14, 0))
    g['cards'] = [mixed([p for j in range(3) for p in ((whip(130 + j), 0.16 * j, -4), (lp(pitch(steel[j], 1.7), 5000)[:int(0.12 * SR)], 0.1 + 0.16 * j, -7), (tone((293.7, 440.0, 587.3)[j], 0.8), 0.1 + 0.16 * j, -5))], -19, 1.2, -14, 'room', 0.5)]
    steps = ((440.0, 659.3), (392.0, 587.3, 784.0, 987.8), (293.7, 440.0, 587.3, 740.0, 1174.7, 1480.0))
    g['pick'] = [mixed([(sub_boom(96, 44, 0.16, SR), 0, -3 + k), (pitch(steel[k], 0.9), 0, -11)] + [(tone(f, 1.5), 0.05 + 0.06 * j, -1 - 0.6 * j) for j, f in enumerate(steps[k])] + [(star(steps[k][-1] * 2, 1.2), 0.06 * len(steps[k]), -11 + 2 * k)], -18 + k, 1.7, -11, 'room', 0.5) for k in range(3)]
    n = int(2.6 * SR)
    f = np.interp(T(n), (0, 0.5, 2.0, 2.6), (170, 311, 311, 200))
    ph = 2 * np.pi * np.cumsum(f) / SR
    horn = np.tanh(2.2 * sum(a * np.sin(m * ph + 0.7 * m) + 0.5 * a * np.sin(1.006 * m * ph) for m, a in ((1, 1), (2, 0.7), (3, 0.5), (5, 0.25), (7, 0.12))))[:, None]
    g['shift_horn'] = [fade(master(mono(wet(eq(horn, (20, -40), (150, -2), (700, 3), (2500, 0), (6000, -14), (24000, -50)) * shape(n, (0, 0), (0.12, 1), (2.0, 1), (2.55, 0)), 'field', -3)[:n]), -16, 0.85), 0.001, 0.6)]
    g['shift_clear'] = [mixed([(sub_boom(80, 40, 0.3, SR), 0, -3)] + [(tone(f, 1.7), t, a) for f, t, a in ((220.0, 0, 0), (329.6, 0, -2), (440.0, 0.16, 0), (554.4, 0.32, 0), (659.3, 0.48, 0))] + [(star(2637, 1), 0.5, -12)], -18, 2.2, -9, 'room', 0.5)]
    g['boss_cue'] = [mixed([(sub_boom(58, 24, 0.8, 2 * SR), 0, 0), (sub_boom(58, 24, 0.8, 2 * SR), 0.62, -1), (lp(pitch(steel[0], 0.25), 700), 0, -3), (lp(pitch(steel[1], 0.23), 700), 0.62, -4), (lp(pitch(fsd(399453, 0.0, 3.2), 0.45), 700), 0.1, -7), (tone(116.5, 2.5), 0, -7), (tone(123.5, 2.5), 0.62, -7)], -14, 3.0, -6, 'street', 0.5)]
    g['task_cue'] = [mixed([(tone(587.3, 0.8), 0, 0), (tone(880.0, 0.8), 0.1, -1), (hp(pitch(steel[1], 1.2), 900), 0, -8)], -18, 1.0, -13, 'room', 0.5)]
    g['raise'] = [mixed([(lp(cloth[0], 6000), 0, -6), (sub_boom(70, 42, 0.08, SR // 3), 0.1, 0), (sub_boom(78, 46, 0.08, SR // 3), 0.42, 0), (tone(440.0, 1), 0.42, -4), (tone(659.3, 1), 0.5, -4)], -18, 1.4, -12, 'room', 0.5)]
    return pack('fx_shift', g, 1, 160)


def grp_step(surf):
    """je Untergrund acht Schritte: Aufnahme + tiefer Fersenanteil, einheitliche Lautheit"""
    F = 'fantozzis-footsteps-grasssand-stone/Fantozzi-footsteps_x/Fantozzi-footsteps/flac/Fantozzi-'
    SN = '42-snow-and-gravel-footsteps/corsica_s-walking_in_snow_x/Corsica_S-Walking_in_Snow/Corsica_S-Walking_on_snow_covered_gravel_'
    ME = 'metal-footsteps-on-concrete/metal_steps_48k24b_x/metal_steps_'
    L = 0.36
    one = lambda x: events(x, 1, L, th=0.2)[0]
    src = {
        'stone': lambda: [one(oga(F + f'Stone{s}{i}.flac')) for s in 'LR' for i in (1, 2, 3)] + [one(fsd(422756)), one(fsd(422762))],
        'tile': lambda: events(fsd(403167), 8, L, gap=0.35),
        'dirt': lambda: events(fsd(401346), 5, L, gap=0.3) + events(fsd(403164), 3, L, gap=0.3),
        'snow': lambda: [one(oga(SN + f'{i:02d}.flac')) for i in (2, 4, 6, 9, 12, 15)] + events(fsd(382275), 2, L, gap=0.4),
        'metal': lambda: [one(oga(ME + f'{i:02d}.wav')) for i in (1, 4, 7, 10, 13)] + [one(fsd(421134)), one(fsd(421147)), one(fsd(421141, 0.0, 0.5))],
        'wood': lambda: events(fsd(405112), 5, L, gap=0.6) + events(fsd(273407), 3, L, gap=0.3),
    }[surf]()
    # Klangfarbe: Stiefel, nicht Straßenschuh – Tiefmitten voller, Zischen gezügelt
    E = {'stone': ((20, -30), (70, 0), (180, 3), (500, 1), (2000, 0), (6000, 1), (24000, -4)),
         'tile': ((20, -30), (70, 0), (200, 2), (900, 0), (3500, 2), (9000, 0), (24000, -6)),
         'dirt': ((20, -30), (70, 0), (200, 3), (900, 0), (5000, -1), (24000, -6)),
         'snow': ((20, -30), (70, 0), (250, 3), (1200, 0), (6000, 0), (24000, -4)),
         'metal': ((20, -30), (70, -2), (200, 1), (700, 2), (2500, 5), (6000, 9), (12000, 6), (24000, -4)),
         'wood': ((20, -30), (60, -3), (160, 1), (500, 2), (2500, 7), (6000, 9), (12000, 4), (24000, -4))}[surf]
    heel = {'stone': -7, 'tile': -8, 'dirt': -8, 'snow': -11, 'metal': -11, 'wood': -9}[surf]
    # Holz und Blech allein sind fast nur Tiefton: auf kleinen Boxen und unter Schüssen unhörbar. Die Sohle liefert die Kante dazu
    sole = events(fsd(403167), 8, L, gap=0.35) if surf in ('wood', 'metal') else None
    out = []
    for k, x in enumerate(src[:8]):
        y = norm(eq(x, *E))
        if sole:
            add(y, norm(hp(pitch(sole[(k * 3) % 8], 0.86 + 0.03 * (k % 4)), 1100)), 0, db(-5 if surf == 'wood' else -10))
        add(y, sub_boom(120, 62, 0.028 if surf != 'wood' else 0.045, int(0.2 * SR)), 0.003, db(heel))
        out.append(fade(master(y, -20, 0.8), 0.001, 0.12))
    return surf, pack(f'step_{surf}', {'s': out}, 1, 160)['s']


def job(a):
    global LIB, OGA, FSD
    LIB, OGA, FSD, kind, arg = a
    return kind, {'gun': gun, 'step': grp_step}[kind](arg) if arg else {'weapon': grp_weapon, 'impact': grp_impact, 'world': grp_world, 'ui': grp_ui, 'creature': grp_creature, 'event': grp_event, 'controls': grp_controls, 'garden': grp_garden, 'hub': grp_hub, 'case': grp_case, 'curfew': grp_curfew, 'shift': grp_shift}[kind]()


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(1)
    paths = sys.argv[1:4]
    only = set(sys.argv[4].split(',')) if len(sys.argv) > 4 else None
    jobs = [(*paths, k, None) for k in ('world', 'weapon', 'impact', 'ui', 'creature', 'event', 'controls', 'garden', 'hub', 'case', 'curfew', 'shift')]
    jobs += [(*paths, 'gun', i) for i in GUNS] + [(*paths, 'step', s) for s in ('stone', 'tile', 'dirt', 'snow', 'metal', 'wood')]
    man = {'guns': {}, 'clips': {}, 'steps': {}}
    if only:
        jobs = [j for j in jobs if j[3] in only or j[4] in only]
        man = json.loads(open(GEN).read().split('} = ', 1)[1].rstrip().rstrip(';'))
    with mp.Pool(4) as pool:
        for kind, r in pool.imap_unordered(job, jobs):
            if kind == 'gun':
                man['guns'][r[0]] = r[1]
            elif kind == 'step':
                man['steps'][r[0]] = r[1]
            else:
                man['clips'].update(r)
    man['guns'] = {k: man['guns'][k] for k in GUNS}
    man['steps'] = dict(sorted(man['steps'].items()))
    man['clips'] = dict(sorted(man['clips'].items()))
    with open(GEN, 'w') as fh:
        fh.write('// Automatisch erzeugt von tools/assets/prepare_sounds.py – nicht von Hand bearbeiten.\n')
        fh.write('/** `count` Varianten zu je `slot` Sekunden, ab `start` in der Datei */\n')
        fh.write('export interface SoundSprite { file: string; start?: number; slot: number; count: number; /** Schleife: Länge ab 0,1 s nach `start` */ loop?: number }\n')
        fh.write('export const SOUND_MANIFEST: {\n  guns: Record<string, { near: SoundSprite; far: SoundSprite }>;\n')
        fh.write('  clips: Record<string, SoundSprite>;\n  steps: Record<string, SoundSprite>;\n} = ')
        fh.write(json.dumps(man, indent=2))
        fh.write(';\n')


if __name__ == '__main__':
    main()
