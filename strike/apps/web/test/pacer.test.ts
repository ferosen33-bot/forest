import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { breather, frameLoop } from '../src/game/pacer';

describe('Pause zwischen sehr langsamen Bildern', () => {
  it('normale Bildraten und einzelne Ruckler laufen ohne Pause', () => {
    for (const fps of [240, 144, 60, 30, 20]) expect(breather(1000 / fps, 1000 / fps)).toBe(0);
    expect(breather(7, 400)).toBe(0);
    expect(breather(400, 7)).toBe(0);
  });

  it('dauerhaft langsam: ein Achtel der Bildzeit, höchstens 60 ms', () => {
    expect(breather(100, 100)).toBe(13);
    expect(breather(250, 250)).toBe(31);
    expect(breather(900, 900)).toBe(60);
  });

  describe('Bildschleife', () => {
    let queue: FrameRequestCallback[] = [];
    let now = 1000;
    /** Der Browser zeichnet: `ms` nach dem vorigen Bild */
    const browserFrame = (ms: number) => {
      now += ms;
      const q = queue;
      queue = [];
      for (const f of q) f(now);
    };
    beforeEach(() => {
      vi.useFakeTimers();
      queue = [];
      vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => queue.push(f));
      vi.stubGlobal('cancelAnimationFrame', () => (queue = []));
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });

    it('schnell: das nächste Bild ist sofort angefordert', () => {
      let n = 0;
      const stop = frameLoop(() => n++, () => true);
      for (let i = 0; i < 20; i++) browserFrame(7);
      expect(n).toBe(20);
      stop();
      browserFrame(7);
      expect(n).toBe(20);
    });

    it('ein fehlgeschlagenes Bild hält nichts an; erst wenn eine Sekunde lang keins gelingt, steht das Spiel', () => {
      const fails: boolean[] = [];
      let bad = false;
      let n = 0;
      const stop = frameLoop(
        () => {
          if (bad) throw new Error('x');
          n++;
        },
        () => false,
        (_e, stuck) => fails.push(stuck),
      );
      const run = (ms: number, frames: number) => Array.from({ length: frames }, () => browserFrame(ms));
      bad = true;
      run(10, 20);
      expect(fails).toEqual([false]); // gemeldet, aber noch keine Sekunde
      bad = false;
      run(10, 5);
      expect(n).toBe(5);
      bad = true;
      run(10, 102);
      expect(fails).toEqual([false, false, true]);
      stop();
      // Ohne Abnehmer bleibt es ein gewöhnlicher Fehler
      frameLoop(() => {
        throw new Error('laut');
      }, () => false);
      expect(() => browserFrame(10)).toThrow('laut');
    });

    it('langsam: erst nach der Pause, aber nur solange nötig; Anhalten in der Pause fordert kein Bild mehr an', () => {
      let n = 0;
      let air = true;
      const stop = frameLoop(() => n++, () => air);
      browserFrame(200);
      browserFrame(200);
      browserFrame(200); // zweites langsames Bild in Folge
      expect(queue).toHaveLength(0);
      vi.advanceTimersByTime(24);
      expect(queue).toHaveLength(0);
      vi.advanceTimersByTime(2);
      expect(queue).toHaveLength(1);
      // Verbindung steht: keine Pause mehr, egal wie langsam
      air = false;
      browserFrame(200);
      expect(n).toBe(4);
      expect(queue).toHaveLength(1);
      air = true;
      browserFrame(200);
      expect(queue).toHaveLength(0);
      stop();
      vi.advanceTimersByTime(500);
      expect(queue).toHaveLength(0);
    });

    it('ein Fehler in einem Bild hält das Spiel nicht an', () => {
      let n = 0;
      const stop = frameLoop(() => {
        if (++n === 1) throw new Error('Probe');
      }, () => true);
      expect(() => browserFrame(7)).toThrow('Probe');
      browserFrame(7);
      expect(n).toBe(2);
      stop();
    });
  });
});
