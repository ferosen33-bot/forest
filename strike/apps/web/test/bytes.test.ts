import { describe, expect, it } from 'vitest';
import { fromText, toDense } from '../src/game/render/bytes';

describe('Bytes als Text', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 48271) % 0x7fffffff) >>> 8;
  it('dicht: jede Länge kommt unverändert zurück, auch durch JSON', () => {
    for (let n = 0; n < 200; n++) {
      const d = Uint8Array.from({ length: n }, rnd), s = toDense(d);
      expect([...fromText(JSON.parse(JSON.stringify(s)))], `Länge ${n}`).toEqual([...d]);
    }
    for (const v of [0, 255]) expect(fromText(toDense(new Uint8Array(1000).fill(v))).every((x) => x === v)).toBe(true);
  });
  it('dicht: nur Zeichen, die JSON nicht maskiert, und unter 1,24 Zeichen je Byte', () => {
    const s = toDense(Uint8Array.from({ length: 50_000 }, rnd));
    expect(JSON.stringify(s).length).toBe(s.length + 2);
    expect(s).toMatch(/^~\w+~[ -~]*$/);
    expect(s).not.toMatch(/["\\<&]/);
    expect(s.length / 50_000).toBeLessThan(1.24);
  });
  it('liest weiter Base64 und meldet abgeschnittene Daten', () => {
    expect([...fromText(Buffer.from([1, 2, 250]).toString('base64'))]).toEqual([1, 2, 250]);
    expect(() => fromText(toDense(new Uint8Array(100)).slice(0, -2))).toThrow(/Länge/);
  });
});
