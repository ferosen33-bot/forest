/** Eigenes Programm: Spielstand aus der Steam-Cloud übernehmen und zurückschreiben */
import { describe, expect, it, vi } from 'vitest';
import { exporter, importSave } from '../src/desktop';

const memory = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init));
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('Spielstand', () => {
  it('ein neuerer Stand vom anderen Rechner ersetzt den hiesigen, ein älterer nicht', () => {
    const s = memory({ a: 'hier', 'strike.save.at': '1000' });
    expect(importSave(null, s)).toBe(false);
    expect(importSave({ at: 900, data: { a: 'alt' } }, s)).toBe(false);
    expect(importSave({ at: 1000, data: { a: 'gleich' } }, s)).toBe(false);
    expect(s.m.get('a')).toBe('hier');
    expect(importSave({ at: 2000, data: { a: 'neu', b: 'dazu' } }, s)).toBe(true);
    expect([s.m.get('a'), s.m.get('b')]).toEqual(['neu', 'dazu']);
    expect(importSave({ at: 2000, data: { a: 'nochmal' } }, s)).toBe(false);
    // erster Start auf einem neuen Rechner
    const fresh = memory();
    expect(importSave({ at: 5, data: { a: 'x' } }, fresh)).toBe(true);
  });

  it('geschrieben wird nur bei Änderungen und nur, was dazugehört', () => {
    const s = memory({ a: '1', geheim: 'token' });
    const save = vi.fn();
    const write = exporter(['a', 'b'], s, save, '{}');
    write();
    write();
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].data).toEqual({ a: '1' });
    s.setItem('b', '2');
    write();
    expect(save).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(save.mock.calls)).not.toContain('token');
    // der eigene Stand kommt beim nächsten Start nicht als „fremder“ zurück
    expect(importSave(save.mock.calls[1][0], s)).toBe(false);
  });
});
