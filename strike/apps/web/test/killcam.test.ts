import { describe, expect, it } from 'vitest';
import type { PlayerSnap } from '@strike/shared';
import { KILLCAM, KillcamRecorder } from '../src/game/killcam';

const TR = 64;
const snap = (id: number, x: number, yaw = 0): PlayerSnap => [id, x, 0, 0, yaw, 0, 0, 1, 0, 0, 0];

/** 2 Ticks pro Snapshot; Gegner 7 sichtbar ab Tick `seenFrom`, Opfer 1 immer */
function record(r: KillcamRecorder, until: number, seenFrom: number, gap?: [number, number]) {
  for (let t = 0; t <= until; t += 2) {
    const pl = [snap(1, t / 100)];
    const hidden = gap && t >= gap[0] && t < gap[1];
    if (t >= seenFrom && !hidden) pl.push(snap(7, 10 + t / 10, t / 50));
    r.push(t, pl);
  }
}

describe('Killcam', () => {
  it('plant die letzten Sekunden vor dem Tod, solange der Gegner sichtbar war', () => {
    const r = new KillcamRecorder(TR);
    record(r, 600, 0);
    const p = r.plan(7, 1, 600)!;
    expect(p.from).toBe(600 - KILLCAM.beforeSec * TR);
    expect(p.to).toBe(600 + KILLCAM.afterSec * TR);
  });

  it('beginnt erst, wenn der Gegner durchgehend sichtbar ist; zu kurz sichtbar → keine Killcam', () => {
    const r = new KillcamRecorder(TR);
    record(r, 600, 0, [500, 540]);
    expect(r.plan(7, 1, 600)!.from).toBe(540);
    const r2 = new KillcamRecorder(TR);
    record(r2, 600, 580); // nur 20 Ticks (0,3 s) sichtbar
    expect(r2.plan(7, 1, 600)).toBeNull();
    expect(new KillcamRecorder(TR).plan(7, 1, 600)).toBeNull();
    expect(r.plan(1, 1, 600)).toBeNull(); // Selbstmord
    expect(r.plan(0, 1, 600)).toBeNull(); // Welt/Fall
  });

  it('interpoliert zwischen Snapshots und zeigt Lücken nicht', () => {
    const r = new KillcamRecorder(TR);
    record(r, 600, 0, [500, 540]);
    const s = r.sample(7, 401)!;
    expect(s.A[1]).toBeCloseTo(10 + 400 / 10);
    expect(s.B[1]).toBeCloseTo(10 + 402 / 10);
    expect(s.f).toBeCloseTo(0.5);
    expect(r.sample(7, 520)).toBeNull();
    expect(r.sample(99, 300)).toBeNull();
    expect(r.sample(7, 700)!.f).toBe(1); // nach dem letzten Snapshot: letzter Stand
  });

  it('bewahrt nur die letzten Sekunden auf; Zeitsprung zurück (neues Match) leert die Geschichte', () => {
    const r = new KillcamRecorder(TR);
    record(r, 2000, 0);
    expect(r.size).toBeLessThanOrEqual(KILLCAM.keepSec * TR / 2 + 1);
    expect(r.sample(7, 100)).toBeNull();
    r.push(10, [snap(1, 0)]);
    expect(r.size).toBe(1);
  });

  it('liefert Schüsse eines Zeitfensters für Leuchtspuren', () => {
    const r = new KillcamRecorder(TR);
    record(r, 600, 0);
    for (const t of [500, 520, 540]) r.pushShot({ t, p: 7, w: 3, o: [0, 1, 0], h: [[1, 1, 1]] });
    expect(r.shotsBetween(500, 540).map((s) => s.t)).toEqual([520, 540]);
    expect(r.idsBetween(0, 600).sort()).toEqual([1, 7]);
  });
});
