import { describe, expect, it } from 'vitest';
import { BombMode, RADIO, Simulation, type SimEvent } from '../src';
import { drive } from './simhelpers';

type Call = Extract<SimEvent, { e: 'radio' }> & { t: number; team: number };

function botMatch(seconds: number, seed: number) {
  const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', skipWarmup: true, botSkill: 0.6, seed });
  for (let i = 0; i < 10; i++) sim.addBot(((i % 2) + 1) as 1 | 2);
  (sim.mode as BombMode).startMatch();
  const calls: Call[] = [];
  for (let i = 0; i < 64 * seconds; i++) {
    sim.step();
    for (const e of sim.takeEvents()) if (e.e === 'radio') calls.push({ ...e, t: sim.time, team: sim.players.get(e.p)!.team });
  }
  return { sim, calls };
}

describe('Funksprüche', () => {
  it('Bot-Match: Teams melden sich, aber nie durcheinander', () => {
    const { calls } = botMatch(100, 3);
    expect(calls.length).toBeGreaterThan(5);
    expect(calls.length).toBeLessThan(80);
    expect(calls.some((c) => c.m === 'goA' || c.m === 'goB')).toBe(true);
    for (const team of [1, 2]) {
      const t = calls.filter((c) => c.team === team).map((c) => c.t);
      for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBeGreaterThanOrEqual(RADIO.channelGap / 2 - 0.02);
    }
  });

  it('Tote funken nicht, Wartendes verfällt', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', skipWarmup: true });
    const a = sim.addPlayer({ name: 'A', team: 1 });
    sim.addPlayer({ name: 'B', team: 2 });
    (sim.mode as BombMode).startMatch();
    drive(sim, 64);
    sim.takeEvents();
    sim.radio.say(a, 'plant', 0.5);
    a.alive = false;
    drive(sim, 64 * 2);
    expect(sim.takeEvents().filter((e) => e.e === 'radio')).toEqual([]);
  });

  it('Gleicher Inhalt wird im Team nicht sofort wiederholt', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', skipWarmup: true });
    const a = sim.addPlayer({ name: 'A', team: 1 });
    const b = sim.addPlayer({ name: 'B', team: 1 });
    sim.addPlayer({ name: 'C', team: 2 });
    (sim.mode as BombMode).startMatch();
    sim.radio.say(a, 'defuse');
    sim.radio.say(b, 'defuse');
    drive(sim, 64 * 6);
    expect(sim.takeEvents().filter((e) => e.e === 'radio' && e.m === 'defuse')).toHaveLength(1);
  });
});
