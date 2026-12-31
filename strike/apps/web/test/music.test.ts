import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clockText, daylight, ISLAND_HOUR_MS, islandDay, islandHour, isNight } from '@strike/shared';
import { FRAME_BYTES, FRAME_S, GAP, onAir, order, PROGRAMS, type ProgramId } from '../src/game/audio/music';
import { PIECES, type PieceId } from '../src/game/audio/musicManifest.gen';

const DIR = join(import.meta.dirname, '../public/assets/music');
const ids = Object.keys(PIECES) as PieceId[];

describe('Musikdateien', () => {
  it('jedes Stück liegt da, nichts Überzähliges', () => {
    expect(readdirSync(DIR).sort()).toEqual(ids.map((id) => `${id}.mp3`).sort());
  });
  it('besteht aus gleich großen Rahmen, die für sich stehen (sonst knackt es zwischen den Abschnitten)', () => {
    for (const id of ids) {
      const b = readFileSync(join(DIR, `${id}.mp3`));
      expect(b.length % FRAME_BYTES, id).toBe(0);
      expect((b.length / FRAME_BYTES) * FRAME_S).toBeCloseTo(PIECES[id].s, 2);
      for (let o = 0; o < b.length; o += FRAME_BYTES) {
        // 48 kHz, 128 kbit/s, Layer III; main_data_begin = 0: kein Rahmen greift auf den vorigen zurück
        if (b[o] !== 0xff || (b[o + 1] & 0xfe) !== 0xfa || b[o + 2] >> 1 !== (0x94 >> 1) || b[o + 4] !== 0 || b[o + 5] >> 7 !== 0) throw new Error(`${id}: Rahmen ${o / FRAME_BYTES}`);
      }
    }
  });
  it('nur Lizenzen, die ein verkauftes Spiel erlauben, und jede Quelle steht in CREDITS.md', () => {
    const credits = readFileSync(join(import.meta.dirname, '../../../CREDITS.md'), 'utf8');
    for (const id of ids) {
      expect(['CC0 1.0', 'CC BY 4.0']).toContain(PIECES[id].license);
      expect(credits).toContain(PIECES[id].url);
    }
    expect(existsSync(join(DIR, 'music_menu.mp3'))).toBe(false);
  });
  it('im Tester bleibt jedes Programm bei mindestens zwei Stücken', () => {
    for (const l of Object.values(PROGRAMS)) expect(l.filter((id) => 'tester' in PIECES[id]).length).toBeGreaterThanOrEqual(2);
  });
});

describe('Programm des Inselradios', () => {
  it('spielt jedes Stück einmal je Durchlauf und nie zweimal dasselbe hintereinander', () => {
    for (const k of Object.keys(PROGRAMS) as ProgramId[]) {
      let last: PieceId | null = null;
      for (let r = 1000; r < 1400; r++) {
        const o = order(PROGRAMS[k], r);
        expect([...o].sort()).toEqual([...PROGRAMS[k]].sort());
        expect(o[0]).not.toBe(last);
        last = o[o.length - 1];
      }
    }
  });
  it('läuft ohne Sprung weiter: dieselbe Uhr, dieselbe Stelle', () => {
    const t0 = Date.UTC(2027, 0, 3, 18);
    let prev = onAir(PROGRAMS.bar, t0);
    for (let s = 1; s < 5000; s++) {
      const n = onAir(PROGRAMS.bar, t0 + s * 1000);
      if (n.id === prev.id && n.at > prev.at) expect(n.at - prev.at).toBeCloseTo(1, 5);
      else {
        expect(prev.at + 1).toBeGreaterThanOrEqual(PIECES[prev.id].s + GAP - 1e-6);
        expect(n.at).toBeLessThan(1.001);
      }
      prev = n;
    }
  });
});

describe('Inseluhr', () => {
  it('ein Inseltag dauert 48 Minuten und beginnt um 00:00', () => {
    expect(islandHour(0)).toBe(0);
    expect(islandHour(ISLAND_HOUR_MS * 7.5)).toBeCloseTo(7.5);
    expect(islandDay(48 * 60_000 - 1)).toBe(0);
    expect(islandDay(48 * 60_000)).toBe(1);
    expect(clockText(islandHour(ISLAND_HOUR_MS * 21.75))).toBe('21:45');
  });
  it('mittags hell, nachts dunkel, dazwischen ohne Sprung; beides kommt in einer Stunde Spielzeit vor', () => {
    expect(daylight(13)).toBe(1);
    expect(daylight(1)).toBe(0);
    for (let h = 0; h < 24; h += 0.05) expect(Math.abs(daylight(h + 0.05) - daylight(h))).toBeLessThan(0.06);
    const night = Array.from({ length: 240 }, (_, i) => isNight(i / 10)).filter(Boolean).length / 240;
    expect(night).toBeGreaterThan(0.35);
    expect(night).toBeLessThan(0.45);
  });
});
