import { describe, expect, it } from 'vitest';
import { BombMode, Simulation, type ModeId } from '../src';
import { arm } from './simhelpers';

const setup = (mode: ModeId) => {
  const sim = new Simulation({ mode, mapId: 'dustfront', seed: 5, skipWarmup: true });
  const [a, b, c, d] = [1, 1, 1, 2].map((team, i) => sim.addPlayer({ name: `S${i}`, team: team as 1 | 2 }));
  if (sim.mode instanceof BombMode) sim.mode.startMatch();
  sim.step();
  const mates = (p = a) => sim.snapshotFor(p.id, sim.sharedSnapshot()).me!.mates;
  const kill = (p: typeof a) => sim.applyDamage(p, 500, d.id, null, 'ak', 'chest', false);
  return { sim, a, b, c, d, mates, kill };
};

describe('Angaben fürs Zuschauen', () => {
  it('bekommt nur, wer tot ist – und nur über lebende Mitspieler', () => {
    const { a, b, c, d, mates, kill } = setup('casual');
    arm(b);
    b.gun.slots[1]!.mag = 11;
    b.armor = 63.4;
    b.helmet = true;
    expect(mates()).toBeUndefined();
    kill(a);
    expect(a.alive).toBe(false);
    expect(mates()!.map((m) => m[0]).sort()).toEqual([b.id, c.id].sort());
    expect(mates()!.find((m) => m[0] === b.id)!.slice(1, 6)).toEqual([11, b.gun.slots[1]!.reserve, 63, 1, -1]);
    // der Gegner lebt und erfährt nichts
    expect(mates(d)).toBeUndefined();
    kill(b);
    expect(mates()!.map((m) => m[0])).toEqual([c.id]);
    kill(c);
    expect(mates()).toEqual([]);
  });

  it('Jeder gegen jeden: niemand sieht durch fremde Augen', () => {
    const { a, kill, mates } = setup('deathmatch');
    kill(a);
    expect(a.alive).toBe(false);
    expect(mates()).toBeUndefined();
  });
});
