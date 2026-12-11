import { beforeEach, describe, expect, it } from 'vitest';
import { anglesFromDir, Simulation, ZombieMode, ZOMBIE } from '../src';
import { BTN, cmd, drive, resetSeqs } from './simhelpers';

beforeEach(() => resetSeqs());

describe('Zombie Escape', () => {
  it('Countdown → Mutterzombie → Klauentreffer infiziert', () => {
    const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak' });
    const ps = [0, 1, 2, 3, 4].map((i) => sim.addPlayer({ name: `P${i}` }));
    const mode = sim.mode as ZombieMode;
    expect(mode.phase).toBe('countdown');
    expect(ps.every((p) => p.team === 1 && p.alive)).toBe(true);
    drive(sim, ZOMBIE.infectCountdown * 64 + 2);
    expect(mode.phase).toBe('live');
    const zombies = ps.filter((p) => p.team === 2);
    expect(zombies.length).toBe(1);
    const z = zombies[0];
    expect(z.zclass).toBe(1);
    expect(z.hp).toBeGreaterThan(1000);
    const h = ps.find((p) => p.team === 1)!;
    h.armor = 0;
    // Zombie direkt vor den Menschen stellen und zuschlagen
    sim.spawnPlayer(z, { pos: { x: h.move.pos.x + 1.2, y: h.move.pos.y, z: h.move.pos.z }, yaw: 0 }, true);
    z.gun.drawEnd = 0;
    z.gun.nextFire = 0;
    const eye = sim.eyePos(z);
    const ang = anglesFromDir({ x: h.move.pos.x - eye.x, y: h.move.pos.y + 1.2 - eye.y, z: h.move.pos.z - eye.z });
    sim.queueCmd(z.id, cmd(sim, z, BTN.ATTACK, ang.yaw, ang.pitch));
    sim.step();
    expect(h.team).toBe(2);
    expect(h.zclass).toBe(2);
    expect(h.alive).toBe(true);
  });

  it('NPC-Horde spawnt und verfolgt Überlebende; Abschnitte öffnen Tore', () => {
    const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak' });
    const p = sim.addPlayer({ name: 'Solo' });
    const mode = sim.mode as ZombieMode;
    drive(sim, ZOMBIE.infectCountdown * 64 + 2);
    expect(p.team).toBe(1); // allein: keine Mutterzombies, nur Horde
    expect(sim.world.isEnabled('gate1')).toBe(true);
    // Mensch in die erste Triggerzone setzen
    sim.spawnPlayer(p, { pos: { x: 30, y: 0, z: 58 }, yaw: 0 }, true);
    p.hp = 1e9; // für den Test praktisch unverwundbar
    drive(sim, 26 * 64);
    expect(mode.npcs.length).toBeGreaterThan(3);
    expect(sim.world.isEnabled('gate1')).toBe(false);
    expect(mode.stage).toBe(1);
  });
});
