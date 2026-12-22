import { describe, expect, it } from 'vitest';
import { BTN, PF, Simulation, actionOf, type PlayerSnap } from '../src';

function setup() {
  const sim = new Simulation({ mode: 'practice', mapId: 'training', skipWarmup: true });
  const p = sim.addPlayer({ name: 'A', team: 1 });
  let seq = 0;
  const step = (n: number, buttons = 0, sw = 0) => {
    const seen: ReturnType<typeof actionOf>[] = [];
    for (let i = 0; i < n; i++) {
      sim.queueCmd(p.id, { seq: ++seq, buttons, yaw: 0, pitch: 0, sw: i === 0 ? sw : 0, viewTick: sim.tick } as never);
      sim.step();
      const row = sim.playerSnaps().find((r: PlayerSnap) => r[0] === p.id)!;
      seen.push(actionOf(row[7]));
    }
    return seen;
  };
  step(70); // Spawn und Feuersperre danach abwarten
  return { sim, p, step };
}
const NONE = { pin: 0, thrown: 0, melee: 0 };
/** Wie oft beginnt etwas? */
const starts = (s: number[]) => s.filter((v, i) => v && !s[i - 1]).length;

describe('Armbewegungen im Snapshot', () => {
  it('Granate: Stift gezogen, solange gehalten, danach geworfen', () => {
    for (const [btn, kind] of [[BTN.ATTACK, 1], [BTN.ATTACK2, 2]] as const) {
      const { p, step } = setup();
      p.gun.grenades = ['frag'];
      step(64, 0, 4);
      expect(step(1)[0]).toEqual(NONE);
      const held = step(40, btn);
      expect(held.at(-1)).toEqual({ pin: kind, thrown: 0, melee: 0 });
      const after = step(64);
      expect(after[0]).toEqual({ pin: 0, thrown: kind, melee: 0 });
      expect(after.at(-1)).toEqual(NONE);
      expect(starts(after.map((a) => a.thrown))).toBe(1);
    }
  });

  it('Messer: jeder Hieb erscheint einzeln, der Stich ist als solcher erkennbar', () => {
    const { sim, step } = setup();
    step(64, 0, 3);
    const cuts = step(Math.round(2 * 64), BTN.ATTACK);
    expect(starts(cuts.map((a) => a.melee))).toBe(5); // alle 0,45 s
    expect(Math.max(...cuts.map((a) => a.melee))).toBe(1);
    step(64);
    expect(Math.max(...step(20, BTN.ATTACK2).map((a) => a.melee))).toBe(2);
    expect(sim.playerSnaps()[0][7] & PF.FIRING).toBe(0);
  });
});
