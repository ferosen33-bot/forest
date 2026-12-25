import { describe, expect, it } from 'vitest';
import { CollisionWorld, NavGrid, getMap } from '@strike/shared';
import { BENCH_MAPS, Benchmark, benchPath, benchText, loadStats } from '../src/game/benchmark';

describe('Leistungstest', () => {
  for (const id of BENCH_MAPS) {
    it(`${id}: Kamerafahrt läuft über begehbare Wege, ohne durch Wände zu fahren`, () => {
      const map = getMap(id);
      const world = new CollisionWorld(map);
      const nav = new NavGrid(map, world);
      const path = benchPath(map, nav, world);
      expect(path.length).toBeGreaterThan(50);
      let len = 0;
      let blocked = 0;
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i];
        const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        expect(d).toBeLessThan(3);
        len += d;
        if (!world.lineOfSight(a, b)) blocked++;
      }
      // Fahrt deckt Spawns und Plätze ab, Sicht zwischen Nachbarpunkten fast immer frei (Treppenkanten ausgenommen)
      expect(len).toBeGreaterThan(80);
      expect(blocked / path.length).toBeLessThan(0.02);
      const b = new Benchmark(path);
      expect(b.duration).toBeGreaterThanOrEqual(30);
      expect(b.duration).toBeLessThanOrEqual(60);
    });
  }

  it('misst nur die eigentliche Fahrt und berechnet FPS, 1 % low und p99 korrekt', () => {
    const path = Array.from({ length: 100 }, (_, i) => ({ x: i, y: 1.7, z: 0 }));
    const b = new Benchmark(path, 1, 10);
    // Aufwärmen: Bilder zählen nicht
    while (b.phase === 'warmup') {
      b.record(500, 1, 1, 1);
      b.pose(0.05);
    }
    expect(b.phase).toBe('run');
    // 99 Bilder à 10 ms, 1 Bild à 100 ms
    let n = 0;
    while (b.phase === 'run') {
      b.record(n % 100 === 99 ? 100 : 10, 200, 1000, 1);
      b.pose(0.01);
      n++;
    }
    const r = b.result({ map: 'TEST', gpu: 'x', viewport: '1×1', profile: 'p' });
    expect(r.frames).toBe(n);
    expect(r.maxMs).toBe(100);
    expect(r.low1Fps).toBeLessThan(15);
    expect(r.avgFps).toBeGreaterThan(80);
    expect(r.avgCalls).toBe(200);
    expect(benchText(r)).toContain('1 % low');
    expect(benchText(r)).not.toContain('Laden'); // ältere gespeicherte Ergebnisse haben keine Ladewerte
  });

  it('nennt Ladezeit, Umfang und den Anteil aus dem Zwischenspeicher', () => {
    const l = loadStats(12340, [
      { transferSize: 3_000_300, encodedBodySize: 3_000_000 },
      { transferSize: 0, encodedBodySize: 1_500_000 },
      { transferSize: 0, encodedBodySize: 0 }, // blob:, ohne Umfang
    ]);
    expect(l).toEqual({ seconds: 12.3, files: 2, mb: 4.5, cachedMb: 1.5 });
  });
});
