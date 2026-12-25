import { describe, expect, it } from 'vitest';
import { lookOf, sanitizeLooks, Simulation, TEAM_LOOKS } from '../src';

const looksOf = (sim: Simulation, team: 1 | 2) => sim.roster().filter((r) => r.team === team).map((r) => r.lk);

describe('Aussehen im Team', () => {
  const full = () => {
    const sim = new Simulation({ mapId: 'dustfront', mode: 'casual', seed: 3, skipWarmup: true });
    const me = sim.addPlayer({ name: 'Ich', team: 1 });
    for (let i = 0; i < 4; i++) sim.addBot(1);
    for (let i = 0; i < 5; i++) sim.addBot(2);
    return { sim, me };
  };

  it('verteilt alle Figuren, bevor sich eine wiederholt', () => {
    const { sim } = full();
    for (const t of [1, 2] as const) expect(new Set(looksOf(sim, t)).size).toBe(TEAM_LOOKS);
  });

  it('Wunsch gilt sofort, ein Bot mit derselben Figur tauscht', () => {
    const { sim, me } = full();
    sim.setLooks(me, { 1: 2 });
    expect(me.look).toBe(2);
    expect(new Set(looksOf(sim, 1)).size).toBe(TEAM_LOOKS);
  });

  it('Seitenwechsel: Wunsch der neuen Seite, sonst unverändert', () => {
    const { sim, me } = full();
    sim.setLooks(me, { 1: 2, 2: 3 });
    const bots = [...sim.players.values()].filter((p) => p !== me);
    const before = bots.map((p) => p.look);
    for (const p of sim.players.values()) sim.swapTeam(p, p.team === 1 ? 2 : 1);
    expect([me.team, me.look]).toEqual([2, 3]);
    expect(bots.map((p) => p.look)).toEqual(before);
  });

  it('nimmt nur gültige Nummern an; alte Aufzeichnungen fallen auf die Spielernummer zurück', () => {
    expect(sanitizeLooks({ 1: 3, 2: 4 })).toEqual({ 1: 3 });
    expect(sanitizeLooks({ 1: -1, 2: 1.5 })).toEqual({});
    expect(sanitizeLooks('x')).toEqual({});
    expect(lookOf({ id: 6, lk: 1 }, 6)).toBe(1);
    expect(lookOf({ id: 6 }, 6)).toBe(6 % TEAM_LOOKS);
  });
});
