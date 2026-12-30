import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SimEvent, Team } from '@strike/shared';
import { MUSIC, RADIO_TEXT, RADIO_VOICES } from '../src/game/audio/radioManifest.gen';
import { visibleTo } from '../src/net/friends';

describe('Funk und Musik', () => {
  it('jede Stimme hat jeden Spruch, Abschnitte überschneiden sich nicht', () => {
    for (const v of RADIO_VOICES) {
      expect(Object.keys(v.lines)).toEqual(Object.keys(RADIO_TEXT));
      let end = 0;
      for (const [id, parts] of Object.entries(v.lines)) {
        expect(parts.length).toBe(RADIO_TEXT[id as keyof typeof RADIO_TEXT].length);
        for (const [start, len] of parts) {
          expect(start).toBeGreaterThanOrEqual(end);
          expect(len).toBeGreaterThan(0.3);
          expect(len).toBeLessThan(3.5);
          end = start + len;
        }
      }
    }
  });

  it('Dateien sind vorhanden', () => {
    for (const f of [...RADIO_VOICES.map((v) => v.file), ...Object.values(MUSIC).map((m) => m.file)]) expect(fs.statSync(path.resolve(__dirname, '../public/assets', f)).size).toBeGreaterThan(20000);
  });

  it('Gegner bekommen den Funk nicht', () => {
    const e: SimEvent = { e: 'radio', p: 1, m: 'goA', v: 0 };
    const side = (id: number) => ([1, 2, 3].includes(id) ? { team: (id === 3 ? 2 : 1) as Team } : undefined);
    expect([1, 2, 3, 99].map((me) => visibleTo(e, me, side))).toEqual([true, true, false, false]);
  });
});
