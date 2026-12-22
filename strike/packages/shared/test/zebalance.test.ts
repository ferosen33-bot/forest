import fs from 'node:fs';
import { describe, it } from 'vitest';
import { Simulation, ZOMBIE_MAPS, ZombieMode } from '../src';

/**
 * Messwerkzeug, kein Test: ZE_STATS=<Datei> ZE_MAP=<map> ZE_N=<Bots> ZE_SEEDS=<n> npx vitest run zebalance
 * Reine Bot-Gruppen spielen volle Matches (4 Runden); ausgegeben werden Sieger, Etappe, Dauer und Todesursachen.
 */
describe.runIf(process.env.ZE_STATS)('Zombie Escape: Messung', () => {
  const maps = process.env.ZE_MAP ? [process.env.ZE_MAP] : [...ZOMBIE_MAPS];
  const sizes = (process.env.ZE_N ?? '8').split(',').map(Number);
  it.each(maps.flatMap((m) => sizes.map((n) => [m, n] as const)))(
    '%s %d',
    (map, n) => {
      let won = 0,
        rounds = 0,
        saved = 0;
      const lines: string[] = [];
      const lostAt: Record<string, number> = {};
      const cause: Record<string, number> = {};
      for (let seed = 1; seed <= +(process.env.ZE_SEEDS ?? 4); seed++) {
        const sim = new Simulation({ mode: 'zombie', mapId: map, seed: seed * 17, botSkill: 0.55 });
        for (let i = 0; i < n; i++) sim.addBot(1);
        const m = sim.mode as ZombieMode;
        let t0 = sim.time,
          prev = m.phase as string;
        let trail = '';
        while (!m.finished && sim.time < 2200) {
          sim.step();
          for (const e of sim.takeEvents()) if (e.e === 'infect') {
            const k = e.a ? 'Klaue' : m.phase === 'live' && sim.time - t0 > 0.2 ? 'Horde' : 'Mutter';
            if (k !== 'Mutter') cause[`${k}@${m.stage}${m.stageStarted ? 'h' : 'w'}`] = (cause[`${k}@${m.stage}${m.stageStarted ? 'h' : 'w'}`] ?? 0) + 1;
          }
          if (m.phase === prev) continue;
          if (m.phase === 'live') t0 = sim.time;
          if (m.phase === 'roundend') {
            rounds++;
            const alive = sim.teamCount(1, true);
            if (m.lastWinner === 1) (won++), (saved += alive);
            else {
              const k = `${m.stage}${m.stageStarted ? 'h' : 'w'}${m.lastReason.startsWith('Niemand') ? '-nichtDa' : ''}`;
              lostAt[k] = (lostAt[k] ?? 0) + 1;
            }
            trail += ` ${m.lastWinner === 1 ? 'Ü' : 'Z'}${m.stage}(${(sim.time - t0).toFixed(0)}s,${m.mutation})`;
          }
          prev = m.phase;
        }
        lines.push(`  seed${seed}:${trail}`);
      }
      const srt = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(' ');
      fs.appendFileSync(process.env.ZE_STATS!, `${map} n=${n}: Überlebende ${won}/${rounds}, gerettet ${(saved / Math.max(1, won)).toFixed(1)} | verloren in ${srt(lostAt)} | ${srt(cause)}\n${lines.join('\n')}\n`);
    },
    600000,
  );
});
