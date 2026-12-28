import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getJson, keepImage, retry } from '../src/game/render/download';

const answer = (status: number, body: unknown = {}) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
/** Zeit laufen lassen, bis `p` fertig ist */
async function finish<T>(p: Promise<T>): Promise<T> {
  let open = true;
  const q = p.finally(() => (open = false));
  q.catch(() => undefined);
  for (let i = 0; i < 4000 && open; i++) await vi.advanceTimersByTimeAsync(100);
  return q;
}

describe('Dateien laden', () => {
  it('ein Abriss und ein überlasteter Server werden wiederholt', async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(answer(503)).mockResolvedValueOnce(answer(429)).mockResolvedValue(answer(200, { a: 1 }));
    vi.stubGlobal('fetch', f);
    expect(await finish(getJson('x.json'))).toEqual({ a: 1 });
    expect(f).toHaveBeenCalledTimes(4);
  });
  it('auch ein Abriss mitten in der Datei', async () => {
    const half = { ok: true, status: 200, json: () => Promise.reject(new TypeError('network error')) } as unknown as Response;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(half).mockResolvedValue(answer(200, 7)));
    expect(await finish(getJson('x.json'))).toBe(7);
  });
  it('was es nicht gibt, wird nicht wiederholt', async () => {
    const f = vi.fn().mockResolvedValue(answer(404));
    vi.stubGlobal('fetch', f);
    await expect(finish(getJson('x.json'))).rejects.toThrow('HTTP 404');
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('gibt nach allen Versuchen auf und macht den Platz frei', async () => {
    const f = vi.fn().mockRejectedValue(new TypeError('weg'));
    vi.stubGlobal('fetch', f);
    await expect(finish(getJson('x.json'))).rejects.toThrow('weg');
    expect(f).toHaveBeenCalledTimes(6);
    expect(await finish(retry(async () => 1))).toBe(1);
  });
  it('höchstens 16 gleichzeitig, Klänge hinter Bildern', async () => {
    let now = 0,
      most = 0;
    const order: string[] = [];
    const job = (n: string) => async () => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 50));
      now--;
      order.push(n);
    };
    const all = [...Array(16)].map((_, i) => retry(job(`a${i}`)));
    all.push(...[...Array(16)].map(() => retry(job('klang'), { later: true })), ...[...Array(16)].map(() => retry(job('bild'))));
    await finish(Promise.all(all));
    expect(most).toBe(16);
    expect(order.slice(16, 32).every((n) => n === 'bild')).toBe(true);
    expect(order).toHaveLength(48);
  });
  it('ein hängender Versuch blockiert nicht für immer', async () => {
    let n = 0;
    expect(await finish(retry(() => (n++ ? Promise.resolve('da') : new Promise<string>(() => undefined)), { hung: 1000 }))).toBe('da');
  });
  it('ein Bild wird im Hintergrund weiter versucht, bis es da ist', async () => {
    let tries = 0;
    class Img {
      onload?: () => void;
      onerror?: () => void;
      set src(_: string) {
        const ok = ++tries > 8;
        setTimeout(() => (ok ? this.onload : this.onerror)?.(), 1);
      }
    }
    vi.stubGlobal('Image', Img);
    const missed = vi.fn();
    expect(await finish(keepImage('textures/pavement_col.webp', missed))).toBeInstanceOf(Img);
    expect(missed).toHaveBeenCalledTimes(1);
    expect(tries).toBe(9);
  });
});
