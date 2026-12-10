import { describe, expect, it } from 'vitest';
import { RoadGraph } from '../world/RoadGraph';
import { buildTrack, formatTime, RACE_CPS } from './Race';
import { drillSpeed, lootFor, shareOf } from './Robbery';
import type { RobSpot } from '../world/City';

const centers = [-300, -225, -150, -75, 0, 75, 150, 225, 300];

describe('Straßenrennen', () => {
  it('baut bei gleicher Saat bei allen dieselbe Strecke', () => {
    const g = new RoadGraph(centers);
    const a = buildTrack(g, 10, -5, 12345);
    const b = buildTrack(new RoadGraph(centers), 10.004, -5.003, 12345);
    expect(a).toEqual(b);
    expect(a).toHaveLength(RACE_CPS);
    expect(buildTrack(g, 10, -5, 999)).not.toEqual(a);
  });

  it('liegt auf Kreuzungen, Schritte zwischen Punkten folgen Straßen', () => {
    const g = new RoadGraph(centers);
    for (let seed = 1; seed < 40; seed++) {
      const t = buildTrack(g, 0, 0, seed);
      let prev = { x: 0, z: 0 };
      for (const p of t) {
        expect(centers).toContain(p.x);
        expect(centers).toContain(p.z);
        // nur entlang einer Achse (eine Straße), nie diagonal
        expect(p.x === prev.x || p.z === prev.z).toBe(true);
        prev = p;
      }
      // kaum Wiederholungen
      expect(new Set(t.map((p) => `${p.x},${p.z}`)).size).toBeGreaterThanOrEqual(RACE_CPS - 2);
    }
  });

  it('formatiert Zeiten', () => {
    expect(formatTime(83_400)).toBe('1:23,4');
    expect(formatTime(5_000)).toBe('0:05,0');
  });
});

describe('Ladenüberfall', () => {
  it('Beute bleibt im Rahmen des Ladens', () => {
    const spot: RobSpot = { id: 'r0', name: 'Test', x: 0, z: 0, nx: 0, nz: 1, loot: [300, 600] };
    expect(lootFor(spot, 0)).toBe(300);
    expect(lootFor(spot, 1)).toBe(600);
    expect(lootFor(spot, 5)).toBe(600);
    expect(lootFor(spot, 0.5) % 10).toBe(0);
  });
});

describe('Bankraub', () => {
  it('Helfer und Crew machen den Tresor schneller, mit Obergrenze', () => {
    expect(drillSpeed(0, 0)).toBe(1);
    expect(drillSpeed(1, 0)).toBeCloseTo(1.6);
    expect(drillSpeed(10, 10)).toBeCloseTo(1 + 1.8 + 1);
  });
  it('teilt die Beute gerecht (auf 10 $)', () => {
    expect(shareOf(6000, 3)).toBe(2000);
    expect(shareOf(5000, 3)).toBe(1670);
    expect(shareOf(5000, 0)).toBe(5000);
  });
});
