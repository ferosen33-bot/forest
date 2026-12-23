import { describe, expect, it } from 'vitest';
import { BTN, emptyCmd, PF, Simulation, stepWeapon, TICK_DT, reloadBetween, type PlayerSnap } from '../src';

const row = (weapon: number, ...rl: number[]) => [1, 0, 0, 0, 0, 0, 0, PF.ALIVE, weapon, 100, 0, ...rl] as unknown as PlayerSnap;

describe('Nachladen im Snapshot', () => {
  it('nur während des Nachladens stehen Fortschritt und Patronenzahl in der Zeile', () => {
    const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', skipWarmup: true });
    const p = sim.addPlayer({ name: 'A', team: 1 });
    p.alive = true;
    const g = p.gun;
    const held = { id: 'ak', mag: 30, reserve: 90 };
    g.slots[1] = held;
    g.active = 1;
    const mine = () => sim.playerSnaps().find((r) => r[0] === p.id)!;
    expect(mine()).toHaveLength(11);
    const full = held.mag;
    const load = (mag: number, reserve = 90) => {
      Object.assign(held, { mag, reserve });
      Object.assign(g, { reloadEnd: 0, drawEnd: 0 });
      stepWeapon(g, { ...emptyCmd(0), buttons: BTN.RELOAD }, TICK_DT, { speed: 0, maxSpeed: 5, onGround: true, duck: 0 }, 1);
      g.time += 1.5;
    };
    load(0);
    const a = reloadBetween(mine(), mine(), 1)!;
    expect(a).toMatchObject({ empty: true, n: full });
    expect(a.r).toBeGreaterThan(0.5);
    expect(a.r).toBeLessThan(1);
    load(full - 3);
    expect(reloadBetween(mine(), mine(), 1)).toMatchObject({ empty: false, n: 3 });
    load(full - 3, 2);
    expect(reloadBetween(mine(), mine(), 1)).toMatchObject({ empty: false, n: 2 });
    g.reloadEnd = 0;
    expect(mine()).toHaveLength(11);
    expect(reloadBetween(mine(), mine(), 1)).toBeNull();
  });

  it('zwischen zwei Snapshots wird interpoliert, aber nicht rückwärts oder über einen Waffenwechsel', () => {
    expect(reloadBetween(row(1, 0.2, 30), row(1, 0.4, 30), 0.25)!.r).toBeCloseTo(0.25, 6);
    expect(reloadBetween(row(1, 0.9, 30), row(1, 0.1, -5), 0.75)).toEqual({ r: 0.1, empty: false, n: 5 });
    expect(reloadBetween(row(1, 0.9, 30), row(2, 0.95, 5), 0.25)!.r).toBe(0.9);
    expect(reloadBetween(row(1, 0.95, 30), row(1), 0.25)!.r).toBe(0.95);
    expect(reloadBetween(row(1, 0.95, 30), row(1), 0.75)).toBeNull();
  });
});
