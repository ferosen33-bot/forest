import { describe, expect, it } from 'vitest';
import { itemOf } from '@strike/shared';
import { FRAMED, WINDOW_FIGURES, WINDOW_GUNS } from '../src/game/render/hubShow';
import { SHEET } from '../src/ui/itemSheet';

describe('Ausstellung im Arsenal', () => {
  it('jedes Wandbild zeigt einen echten Gegenstand mit Vorschaubild, keines doppelt', () => {
    expect(FRAMED).toHaveLength(18);
    expect(new Set(FRAMED.map((f) => f.item.id)).size).toBe(18);
    for (const f of FRAMED) expect(SHEET, f.item.id).toContain(f.item.id);
  });
  it('Schaufenster nennen nur vorhandene Lacke, Kleidung und Handschuhe', () => {
    for (const [, , skin] of WINDOW_GUNS) expect(itemOf(skin)?.kind, skin).toBe('skin');
    for (const [, , , outfit, glove] of WINDOW_FIGURES) expect([itemOf(outfit)?.kind, itemOf(glove)?.kind]).toEqual(['outfit', 'glove']);
  });
});
