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

  it('Zombie Escape: vier Überlebende, eigener Wunsch, Figur bleibt über eine Infektion hinweg', () => {
    const sim = new Simulation({ mapId: 'ze_outbreak', mode: 'zombie', seed: 3, skipWarmup: true });
    const me = sim.addPlayer({ name: 'Ich', team: 1 });
    for (let i = 0; i < 7; i++) sim.addBot(1);
    expect(Array.from({ length: TEAM_LOOKS }, (_, n) => looksOf(sim, 1).filter((l) => l === n).length)).toEqual([2, 2, 2, 2]);
    // Der Wunsch für KRAWALL gilt hier nicht, der für Überlebende schon – auch solange man infiziert ist
    const before = me.look;
    sim.setLooks(me, { 1: (before + 1) % TEAM_LOOKS });
    expect(me.look).toBe(before);
    me.team = 2;
    sim.setLooks(me, { 1: 0, 3: 3 });
    expect(me.look).toBe(3);
  });

  it('nimmt nur gültige Nummern an; alte Aufzeichnungen fallen auf die Spielernummer zurück', () => {
    expect(sanitizeLooks({ 1: 3, 2: 4, 3: 1, 4: 1 })).toEqual({ 1: 3, 3: 1 });
    expect(sanitizeLooks({ 1: -1, 2: 1.5 })).toEqual({});
    expect(sanitizeLooks('x')).toEqual({});
    expect(lookOf({ id: 6, lk: 1 }, 6)).toBe(1);
    expect(lookOf({ id: 6 }, 6)).toBe(6 % TEAM_LOOKS);
  });
});
