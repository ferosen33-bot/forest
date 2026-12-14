import { describe, expect, it } from 'vitest';
import { cleanText, hears, MAX_SHOT, parseChat, PROTO, roomKey, sanitizeState } from './Protocol';
import { SnapBuffer } from './Interp';

const base = () => ({
  v: PROTO, n: 'Mia', o: { skin: '#aa8866' }, job: 'police', t: 1000, p: [1, 0, 2, 0.5, 3],
  hp: 0.8, ko: false, pose: 'none', w: 0, car: null, ride: null, in: false, ev: [],
});

describe('Protokoll', () => {
  it('nimmt gültige Zustände an', () => {
    const s = sanitizeState(base())!;
    expect(s.n).toBe('Mia');
    expect(s.job).toBe('police');
    expect(s.o.skin).toBe('#aa8866');
    expect(s.o.jacket).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('verwirft fremde Versionen und kaputte Positionen', () => {
    expect(sanitizeState({ ...base(), v: 99 })).toBeNull();
    expect(sanitizeState({ ...base(), p: [1, 2] })).toBeNull();
    expect(sanitizeState('hallo')).toBeNull();
  });

  it('Wohnungsräume: Schlüssel, alte Clients, kaputte Werte, Innenraum-Koordinaten', () => {
    expect(roomKey('abc', 'motel')).toBe('motel:abc');
    expect(sanitizeState({ ...base(), in: roomKey('abc', 'loft') })!.in).toBe('loft:abc');
    expect(sanitizeState({ ...base(), in: true })!.in).toBe('?');
    expect(sanitizeState({ ...base(), in: '<b>' })!.in).toBe('?');
    expect(sanitizeState(base())!.in).toBe('');
    // Innenräume liegen bei z ≈ -2600 und dürfen nicht abgeschnitten werden
    expect(sanitizeState({ ...base(), p: [1, 0, -2598, 0, 0] })!.p[2]).toBe(-2598);
  });

  it('Boombox und neue Gesten', () => {
    expect(sanitizeState({ ...base(), bx: [1.5, 0, -2600] })!.bx).toEqual([1.5, 0, -2600]);
    expect(sanitizeState({ ...base(), bx: [1, 2] })!.bx).toBeNull();
    expect(sanitizeState({ ...base(), bx: ['x', 0, 0] })!.bx).toBeNull();
    expect(sanitizeState(base())!.bx).toBeNull();
    expect(sanitizeState({ ...base(), pose: 'wave' })!.pose).toBe('wave');
    expect(sanitizeState({ ...base(), pose: 'moonwalk' })!.pose).toBe('none');
    expect(parseChat('/winken')).toEqual({ kind: 'emote', pose: 'wave' });
    expect(parseChat('/e jubeln')).toEqual({ kind: 'emote', pose: 'cheer' });
  });

  it('Waffe und Schüsse: alte Clients, Grenzen, Schaden gedeckelt', () => {
    expect(sanitizeState(base())!.wp).toBe(0);
    expect(sanitizeState(base())!.sh).toBeNull();
    expect(sanitizeState({ ...base(), wp: 2 })!.wp).toBe(2);
    expect(sanitizeState({ ...base(), wp: 77 })!.wp).toBe(5);
    expect(sanitizeState({ ...base(), wp: 'pistol' })!.wp).toBe(0);
    expect(sanitizeState({ ...base(), sh: [12, 3.5, -4] })!.sh).toEqual([12, 3.5, -4]);
    expect(sanitizeState({ ...base(), sh: [99999, 0, 0] })!.sh![0]).toBe(9999);
    expect(sanitizeState({ ...base(), sh: [1, 'x', 0] })!.sh).toBeNull();
    const ev = sanitizeState({ ...base(), ev: [{ i: 1, k: 'act', to: 'p2', a: 'shot', n: 99999 }] })!.ev[0];
    expect(ev).toEqual({ i: 1, k: 'act', to: 'p2', a: 'shot', n: MAX_SHOT });
  });

  it('begrenzt Werte und säubert Text', () => {
    const s = sanitizeState({
      ...base(), n: '<b>Böse</b>​‮Name-der-viel-zu-lang-ist', job: 'admin', hp: 7, w: 99,
      p: [1e9, NaN, -1e9, 0, 0], o: { skin: 'red', headwear: 'crown', build: 9 },
      car: { k: 'tank', c: '#fff' },
      ev: [
        { i: 1, k: 'chat', ch: 'say', tx: 'Hi\u0000 du', x: 0, z: 0 },
        { i: 2, k: 'chat', ch: 'admin', tx: 'x', x: 0, z: 0 },
        { i: 3, k: 'act', to: 'peer 1', a: 'cash', n: 5 },
        { i: 4, k: 'act', to: 'p1', a: 'cash', n: 1e9 },
        { i: 5, k: 'act', to: 'p1', a: 'hit', n: 500 },
      ],
    })!;
    expect(s.n.length).toBeLessThanOrEqual(20);
    expect(s.n).not.toMatch(/[​‮]/);
    expect(s.job).toBe('civ');
    expect(s.hp).toBe(1);
    expect(s.w).toBe(5);
    expect(s.p[0]).toBe(3000);
    expect(s.p[1]).toBe(0);
    expect(s.o.skin).toBe('#c68e5f');
    expect(s.o.headwear).toBe('none');
    expect(s.o.build).toBe(1.2);
    expect(s.car).toBeNull();
    expect(s.ev.map((e) => e.i)).toEqual([1, 4, 5]);
    expect(s.ev[0].k === 'chat' && s.ev[0].tx).toBe('Hi du');
    expect(s.ev[1].k === 'act' && s.ev[1].n).toBe(10000);
    expect(s.ev[2].k === 'act' && s.ev[2].n).toBe(30);
  });

  it('cleanText kürzt nach Zeichen, nicht nach Bytes', () => {
    expect(cleanText('😀😀😀', 2)).toBe('😀😀');
    expect(cleanText('  a \n  b  ', 10)).toBe('a b');
  });
});

describe('Chat-Befehle', () => {
  it('versteht RP-Befehle', () => {
    expect(parseChat('Hallo')).toEqual({ kind: 'chat', ch: 'say', tx: 'Hallo' });
    expect(parseChat('/me zieht die Jacke an')).toEqual({ kind: 'chat', ch: 'me', tx: 'zieht die Jacke an' });
    expect(parseChat('/do Die Tür ist offen')).toEqual({ kind: 'chat', ch: 'do', tx: 'Die Tür ist offen' });
    expect(parseChat('/ooc brb')).toEqual({ kind: 'chat', ch: 'ooc', tx: 'brb' });
    expect(parseChat('/funk 10-4')).toEqual({ kind: 'chat', ch: 'radio', tx: '10-4' });
    expect(parseChat('/notruf Unfall am Strand')).toEqual({ kind: 'chat', ch: 'call', tx: 'Unfall am Strand' });
    expect(parseChat('/e tanzen')).toEqual({ kind: 'emote', pose: 'dance' });
    expect(parseChat('/hände')).toEqual({ kind: 'emote', pose: 'handsup' });
    expect(parseChat('/me')?.kind).toBe('error');
    expect(parseChat('/quatsch')?.kind).toBe('error');
    expect(parseChat('   ')).toBeNull();
  });

  it('würfelt im Bereich', () => {
    for (let i = 0; i < 50; i++) {
      const c = parseChat('/würfel 20');
      expect(c?.kind).toBe('chat');
      const [v, s] = (c as { tx: string }).tx.split('/').map(Number);
      expect(s).toBe(20);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(20);
    }
  });

  it('Hörweite und Funk', () => {
    expect(hears('say', 'civ', 'civ', 15)).toBe(true);
    expect(hears('say', 'civ', 'civ', 25)).toBe(false);
    expect(hears('shout', 'civ', 'civ', 45)).toBe(true);
    expect(hears('ooc', 'civ', 'civ', 900)).toBe(true);
    expect(hears('radio', 'police', 'police', 900)).toBe(true);
    expect(hears('radio', 'medic', 'police', 1)).toBe(false);
    expect(hears('radio', 'civ', 'civ', 1)).toBe(false);
    expect(hears('call', 'medic', 'civ', 900)).toBe(true);
    expect(hears('call', 'mech', 'civ', 1)).toBe(false);
  });
});

describe('Glättung', () => {
  it('blendet zwischen Zuständen über und hält Abstand zur Gegenwart', () => {
    const b = new SnapBuffer();
    // Sender schickt alle 100 ms, Netz braucht 50 ms
    for (let k = 0; k <= 10; k++) b.push(1000 + k * 100, 5050 + k * 100, k, 0, 0, 0, 10);
    const out = { t: 0, x: 0, y: 0, z: 0, h: 0, s: 0 };
    // jetzt = 6050 (letzter Empfang), angezeigt wird 140 ms früher → x = 8,6
    b.sample(6050, out);
    expect(out.x).toBeCloseTo(8.6, 5);
  });

  it('dreht über den kürzesten Weg', () => {
    const b = new SnapBuffer();
    b.push(0, 0, 0, 0, 0, 3.1, 0);
    b.push(100, 100, 0, 0, 0, -3.1, 0);
    const out = { t: 0, x: 0, y: 0, z: 0, h: 0, s: 0 };
    b.sample(190, out);
    expect(Math.abs(Math.abs(out.h) - Math.PI)).toBeLessThan(0.1);
  });

  it('ignoriert veraltete Pakete und rechnet kurz weiter', () => {
    const b = new SnapBuffer();
    b.push(0, 0, 0, 0, 0, 0, 5);
    b.push(100, 100, 1, 0, 0, 0, 5);
    b.push(50, 120, 99, 0, 0, 0, 5);
    const out = { t: 0, x: 0, y: 0, z: 0, h: 0, s: 0 };
    b.sample(340, out); // 100 ms über den letzten hinaus
    expect(out.x).toBeCloseTo(2, 5);
    b.sample(5000, out); // lange nichts → bleibt stehen
    expect(out.x).toBeCloseTo(3.5, 5);
    expect(out.s).toBe(0);
  });
  it('prüft Welt-Ereignisse (Überfall, Rennen)', () => {
    const s = sanitizeState({ ...base(), ev: [
      { i: 1, k: 'w', w: 'rob', s: 'r3', n: 0, x: 10, z: 20 },
      { i: 2, k: 'w', w: 'raceFin', s: '', n: 83400.4, x: 0, z: 0 },
      { i: 3, k: 'w', w: 'hack', s: 'x', n: 1, x: 0, z: 0 },
      { i: 4, k: 'w', w: 'rob', s: '<script>', n: 0, x: 0, z: 0 },
      { i: 5, k: 'w', w: 'robEnd', s: 'r1', n: 1e12, x: 1e9, z: 0 },
    ] })!;
    expect(s.ev.map((e) => e.i)).toEqual([1, 2, 5]);
    const fin = s.ev[1];
    expect(fin.k === 'w' && fin.n).toBe(83400);
    const end = s.ev[2];
    expect(end.k === 'w' && end.n).toBe(1e7);
    expect(end.k === 'w' && end.x).toBe(3000);
  });

  it('kennt /rennen', () => {
    expect(parseChat('/rennen')).toEqual({ kind: 'race', start: false });
    expect(parseChat('/rennen start')).toEqual({ kind: 'race', start: true });
  });
});
