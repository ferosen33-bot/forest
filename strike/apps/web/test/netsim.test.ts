import { describe, expect, it } from 'vitest';
import { GAME, Simulation, type UserCmd } from '@strike/shared';
import { duel } from './netsim';

const run = (rtt: number, jitter: number, loss: number, naive = false) => duel({ rtt, jitter, loss }, { seconds: 120, seed: 5, weapon: 'm4', walk: true, naive });

describe('Schlechte Leitungen', () => {
  it('was auf dem Bildschirm sitzt, trifft auch auf dem Server (60 ms WLAN, 120 ms mit Paketverlust)', () => {
    const wlan = run(60, 20, 0.005),
      far = run(120, 10, 0.01);
    expect(wlan.hits / wlan.shots).toBeGreaterThan(0.97);
    expect(far.hits / far.shots).toBeGreaterThan(0.9);
    expect(wlan.corrections).toBe(0);
    expect(wlan.dropped + far.dropped).toBe(0);
    // Gegenprobe: ohne Zurückspulen gingen die meisten dieser Schüsse daneben
    const now = run(60, 20, 0.005, true);
    expect(now.hits / now.shots).toBeLessThan(0.5);
  });

  it('nach einer Stockung holt der Spieler auf und bleibt nicht dauerhaft zurück; schneller senden bringt nichts', () => {
    const sim = new Simulation({ mode: 'practice', mapId: 'training', seed: 1, botSkill: 0.5, skipWarmup: true });
    const p = sim.addPlayer({ name: 'A' });
    while (!p.alive) sim.step();
    let seq = 0;
    const cmd = (): UserCmd => ({ seq: seq++, buttons: 0, yaw: 0, pitch: 0, viewTick: 0, sw: 0 });
    for (let i = 0; i < 64; i++) (sim.queueCmd(p.id, cmd()), sim.step());
    // 20 Ticks kommt nichts an, dann alles auf einmal
    for (let i = 0; i < 20; i++) sim.step();
    for (let i = 0; i < 20; i++) sim.queueCmd(p.id, cmd());
    sim.step();
    expect(p.queue.length).toBeLessThanOrEqual(GAME.cmdBacklog);
    expect(p.lastSeq).toBeGreaterThanOrEqual(seq - 1 - GAME.cmdBacklog);
    // doppeltes Tempo über 10 s: höchstens eine Eingabe je Tick plus das Guthaben
    let done = 0;
    const s = sim as unknown as { processCmd(q: unknown, c: UserCmd): void };
    const real = s.processCmd.bind(sim);
    s.processCmd = (q, c) => (done++, real(q, c));
    for (let i = 0; i < 640; i++) (sim.queueCmd(p.id, cmd()), sim.queueCmd(p.id, cmd()), sim.step());
    expect(done).toBeLessThanOrEqual(640 + GAME.maxCmdBurst);
  });
});
