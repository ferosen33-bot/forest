import { describe, expect, it } from 'vitest';
import { Simulation } from '../src';

/** Bot-gegen-Bot-Match laufen lassen und Ereignisse sammeln (deterministisch über den Seed). */
function runBots(mapId: string, seed: number, rounds: number) {
  const sim = new Simulation({ mode: 'casual', mapId, seed, botSkill: 0.55, skipWarmup: true });
  for (let i = 0; i < 10; i++) sim.addBot(i % 2 ? 1 : 2);
  const kills: { aTeam: number; vTeam: number; hs: boolean; w: string }[] = [];
  let ended = 0;
  let carrierAtLive = 0;
  let phase = '';
  for (let t = 0; t < 64 * 60 * 15 && ended < rounds; t++) {
    sim.step();
    for (const e of sim.takeEvents()) {
      if (e.e === 'kill') kills.push({ aTeam: sim.players.get(e.a)?.team ?? 0, vTeam: sim.players.get(e.v)?.team ?? 0, hs: !!e.hs, w: e.w });
      if (e.e === 'round' && e.phase === 'roundend') ended++;
    }
    const ph = sim.mode.roundInfo(null).phase;
    if (ph === 'live' && phase !== 'live' && [...sim.players.values()].some((p) => p.hasBomb)) carrierAtLive++;
    phase = ph;
  }
  return { kills, ended, carrierAtLive };
}

describe('Bots: Spielablauf', () => {
  it('Bombe wird auch vergeben, wenn alle Angreifer erst nach Matchbeginn beitreten', () => {
    const r = runBots('dustfront', 3, 2);
    expect(r.ended).toBe(2);
    expect(r.carrierAtLive).toBe(2);
  });

  it('Angreifer-Bots verlassen den Explosionsradius ihrer gelegten Bombe', () => {
    let ownBombDeaths = 0;
    let rounds = 0;
    for (const seed of [3, 11]) {
      const r = runBots('dustfront', seed, 4);
      rounds += r.ended;
      ownBombDeaths += r.kills.filter((k) => k.w === 'bomb' && k.vTeam === 1).length;
    }
    expect(rounds).toBe(8);
    expect(ownBombDeaths).toBe(0);
  });

  it('Bots zielen meist auf den Oberkörper: Kopfschussanteil unter 45 %, beide Teams treffen', () => {
    const all: { aTeam: number; hs: boolean; w: string }[] = [];
    for (const map of ['dustfront', 'ironworks']) all.push(...runBots(map, 7, 4).kills.filter((k) => k.w !== 'bomb'));
    expect(all.length).toBeGreaterThan(20);
    const hs = all.filter((k) => k.hs).length / all.length;
    expect(hs).toBeLessThan(0.45);
    expect(all.some((k) => k.aTeam === 1)).toBe(true);
    expect(all.some((k) => k.aTeam === 2)).toBe(true);
  });
});
