import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ARMS_LADDER, BOMB_MAPS, FRAG, FragMode, Simulation, WEAPON_BY_ID } from '../src';
import { drive } from './simhelpers';

const make = (mode: 'deathmatch' | 'armsrace', mapId = 'dustfront', seed = 1, fragLimit?: number) => new Simulation({ mode, mapId, botSkill: 0.55, seed, fragLimit });

function duel(mode: 'deathmatch' | 'armsrace', limit?: number) {
  const sim = make(mode, 'dustfront', 1, limit);
  const a = sim.addPlayer({ name: 'A', team: 1 });
  const b = sim.addPlayer({ name: 'B', team: 2 });
  drive(sim, 64 * (FRAG.start + 0.2));
  return { sim, m: sim.mode as FragMode, a, b };
}

describe('Deathmatch', () => {
  it('Abschuss zählt fürs Team, Opfer steigt nach kurzer Zeit mit seinen Waffen wieder ein', () => {
    const { sim, m, a, b } = duel('deathmatch');
    expect(m.phase).toBe('live');
    expect(sim.buy(b.id, 'awm')).toBe(true);
    sim.killPlayer(b, a, 'ak', false, false);
    expect(m.score).toEqual([1, 0]);
    expect(b.alive).toBe(false);
    drive(sim, 64 * (FRAG.respawn + 0.1));
    expect(b.alive).toBe(true);
    expect(b.gun.slots[1]?.id).toBe('awm');
    expect(b.hp).toBe(100);
  });

  it('Kaufen nur kurz nach dem Einstieg', () => {
    const { sim, b } = duel('deathmatch');
    drive(sim, 64 * FRAG.buyTime);
    expect(sim.buy(b.id, 'awm')).toBe(false);
  });

  it('Eigentreffer zählen nicht, bei erreichter Zahl endet das Match', () => {
    const { sim, m, a, b } = duel('deathmatch', 2);
    let won = -1;
    sim.onMatchEnd = (w) => (won = w);
    sim.killPlayer(a, a, 'frag', false, false);
    expect(m.score).toEqual([0, 0]);
    for (let i = 0; i < 2; i++) {
      drive(sim, 64 * 3);
      sim.killPlayer(a, b, 'm4', false, false);
    }
    expect(m.phase).toBe('roundend');
    expect(m.mvp?.p).toBe(b.id);
    drive(sim, 64 * (FRAG.end + 0.1));
    expect(won).toBe(2);
  });

  it.each([...BOMB_MAPS])('%s: genug Einstiegspunkte, auf freiem Boden und nie im Blick eines Gegners', (map) => {
    const sim = make('deathmatch', map);
    const m = sim.mode as FragMode;
    expect(m.points.length).toBeGreaterThanOrEqual(24);
    for (const s of m.points) expect(sim.world.hullOverlaps(s.pos.x, s.pos.y + 0.05, s.pos.z, 0.32, 1.8)).toBe(false);
    for (let i = 0; i < 10; i++) sim.addBot(((i % 2) + 1) as 1 | 2);
    drive(sim, 64 * 5);
    let seen = 0;
    const p = [...sim.players.values()][0];
    for (let i = 0; i < 40; i++) {
      const s = m.pickPoint(p);
      sim.time += 6;
      const eye = { x: s.pos.x, y: s.pos.y + 1.5, z: s.pos.z };
      for (const o of sim.players.values()) if (o.team === 2 && o.alive && sim.world.lineOfSight(eye, sim.eyePos(o)) && Math.hypot(o.move.pos.x - s.pos.x, o.move.pos.z - s.pos.z) < 60) seen++;
    }
    expect(seen).toBe(0);
  });
});

describe('Wettrüsten', () => {
  it('Leiter nutzt nur vorhandene Waffen und endet mit dem Messer', () => {
    for (const w of ARMS_LADDER) expect(WEAPON_BY_ID[w]).toBeTruthy();
    expect(new Set(ARMS_LADDER).size).toBe(ARMS_LADDER.length);
    expect(ARMS_LADDER[ARMS_LADDER.length - 1]).toBe('knife');
  });

  it('jeder Abschuss gibt sofort die nächste Waffe, das Messer am Ende den Sieg', () => {
    const { sim, m, a, b } = duel('armsrace');
    for (let i = 0; i < ARMS_LADDER.length; i++) {
      expect(m.phase).toBe('live');
      const w = ARMS_LADDER[i];
      if (w === 'knife') expect(a.gun.active).toBe(3);
      else expect(a.gun.slots[1]?.id ?? a.gun.slots[2]?.id).toBe(w);
      expect(sim.buy(a.id, 'awm')).toBe(false);
      sim.killPlayer(b, a, w, false, false);
      drive(sim, 64 * 3);
    }
    expect(m.phase).toBe('roundend');
    expect(m.winner).toBe(1);
  });

  it('fremde Waffe zählt nicht, Messer nimmt dem Opfer eine Stufe', () => {
    const { sim, m, a, b } = duel('armsrace');
    sim.killPlayer(b, a, 'frag', false, false);
    expect(m.level.get(a.id)).toBe(0);
    drive(sim, 64 * 3);
    sim.killPlayer(b, a, ARMS_LADDER[0], false, false);
    drive(sim, 64 * 3);
    expect(m.level.get(a.id)).toBe(1);
    sim.killPlayer(a, b, 'knife', false, false);
    expect([m.level.get(a.id), m.level.get(b.id)]).toEqual([0, 1]);
  });
});

describe('Bots', () => {
  it.each(['deathmatch', 'armsrace'] as const)('%s 5 gegen 5: es wird laufend gekämpft', (mode) => {
    const sim = make(mode, 'neon', 5);
    for (let i = 0; i < 10; i++) sim.addBot(((i % 2) + 1) as 1 | 2);
    drive(sim, 64 * 64);
    const kills = [...sim.players.values()].reduce((n, p) => n + p.stats.kills, 0);
    expect(kills).toBeGreaterThan(8);
  });
});

describe.runIf(process.env.FRAG_STATS)('Messung', () => {
  it.each([...BOMB_MAPS].flatMap((m) => (['deathmatch', 'armsrace'] as const).map((x) => [m, x] as const)))(
    '%s %s',
    (map, mode) => {
      const out: string[] = [];
      for (let seed = 1; seed <= 3; seed++) {
        const sim = make(mode, map, seed);
        for (let i = 0; i < 10; i++) sim.addBot(((i % 2) + 1) as 1 | 2);
        let end = 0;
        sim.onMatchEnd = () => (end = sim.time);
        let quick = 0;
        const born = new Map<number, number>();
        while (!end && sim.time < 800) {
          sim.step();
          for (const p of sim.players.values()) if (p.alive && !born.has(p.id)) born.set(p.id, sim.time);
          for (const e of sim.takeEvents())
            if (e.e === 'kill') {
              if (sim.time - (born.get(e.v) ?? 0) < 3) quick++;
              born.delete(e.v);
            }
        }
        const kills = [...sim.players.values()].reduce((n, p) => n + p.stats.kills, 0);
        out.push(`${map} ${mode} seed${seed}: ${sim.time.toFixed(0)}s score ${(sim.mode as FragMode).score} kills ${kills} quick ${quick} ${(sim.mode as FragMode).reason}`);
      }
      fs.appendFileSync(process.env.FRAG_STATS!, out.join('\n') + '\n');
    },
    300000,
  );
});
