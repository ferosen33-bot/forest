import { BOMB_MAPS, Simulation, ZOMBIE_MAPS } from '@strike/shared';

/**
 * Jede Map einmal kurz mit Bots laufen lassen. Beim ersten Match auf einer Map entstehen Wegenetz und Tabellen, und der Code ist noch
 * nicht übersetzt: gemessen 150–320 ms Stillstand für alle anderen Matches im selben Prozess. Beim Start stört das niemanden.
 */
export function warmUp(ticks = 64) {
  for (const mapId of [...BOMB_MAPS, ...ZOMBIE_MAPS]) {
    const zombie = (ZOMBIE_MAPS as readonly string[]).includes(mapId);
    const sim = new Simulation({ mode: zombie ? 'zombie' : 'casual', mapId, seed: 1, botSkill: 0.55 });
    for (let i = 0; i < 10; i++) sim.addBot(sim.autoTeam());
    for (let i = 0; i < ticks; i++) sim.step();
  }
}
