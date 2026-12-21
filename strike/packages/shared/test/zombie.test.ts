import { beforeEach, describe, expect, it } from 'vitest';
import { anglesFromDir, Simulation, ZE_MUTATIONS, ZombieMode, ZOMBIE, type SimEvent } from '../src';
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
    // Mutterzombie erwacht am Zombie-Spawn, weit weg von den Überlebenden, und ist kurz erstarrt
    const h = ps.find((p) => p.team === 1)!;
    // (die Überlebenden stehen im Test noch am Start – im Spiel sind sie nach 20 s Countdown weiter vorn)
    expect(Math.hypot(z.move.pos.x - h.move.pos.x, z.move.pos.z - h.move.pos.z)).toBeGreaterThan(8);
    expect(mode.canMove(z)).toBe(false);
    expect(mode.canFire(z)).toBe(false);
    drive(sim, ZOMBIE.motherAwaken * 64 + 2);
    expect(mode.canMove(z)).toBe(true);
    // Schutzweste fängt den ersten Treffer ab
    expect(h.armor).toBe(100);
    (mode as unknown as { clawHit(a: unknown, b: unknown, d: number): void }).clawHit(z, h, 0);
    expect(h.team).toBe(1);
    expect(h.armor).toBe(0);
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
    // frisch Infizierte sind kurz in Verwandlung (keine Kettenansteckung im selben Moment)
    expect(mode.canFire(h)).toBe(false);
    drive(sim, ZOMBIE.turnSeconds * 64 + 2);
    expect(mode.canFire(h)).toBe(true);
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

  it('Zombie-Sprung (E): Satz nach vorn, danach Abklingzeit; Anzeige im Rundenstatus', () => {
    const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak', seed: 3 });
    const ps = [0, 1, 2].map((i) => sim.addPlayer({ name: `P${i}` }));
    const mode = sim.mode as ZombieMode;
    drive(sim, ZOMBIE.infectCountdown * 64 + 2);
    const z = ps.find((p) => p.team === 2)!;
    let best = 0;
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      sim.spawnPlayer(z, { pos: { x: 30, y: 0, z: 58 }, yaw }, true);
      z.leapReady = 0;
      drive(sim, 4);
      const x0 = z.move.pos.x,
        z0 = z.move.pos.z;
      drive(sim, 40, [[z, (i) => (i === 0 ? BTN.USE : 0)]]);
      best = Math.max(best, Math.hypot(z.move.pos.x - x0, z.move.pos.z - z0));
    }
    expect(best).toBeGreaterThan(3);
    // Abklingzeit: erneutes Drücken bewegt nicht
    const x1 = z.move.pos.x,
      z1 = z.move.pos.z;
    drive(sim, 30, [[z, () => BTN.USE]]);
    expect(Math.hypot(z.move.pos.x - x1, z.move.pos.z - z1)).toBeLessThan(0.5);
    const ri = mode.roundInfo(z);
    expect(ri.ze!.leap).toBeGreaterThan(ZOMBIE.leapCooldownMother - 1.5);
    expect(mode.roundInfo(ps.find((p) => p.team === 1)!).ze!.leap).toBeUndefined();
  });

  it('Letztes Gefecht: letzter Überlebender bekommt Lebenspunkte, Tempo (auch für die Vorhersage) und Schadensbonus', () => {
    const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak', seed: 5 });
    const ps = [0, 1, 2, 3, 4].map((i) => sim.addPlayer({ name: `P${i}` }));
    const mode = sim.mode as ZombieMode;
    drive(sim, ZOMBIE.infectCountdown * 64 + 2);
    const z = ps.find((p) => p.team === 2)!;
    const humans = ps.filter((p) => p.team === 1);
    for (const h of humans.slice(1)) (mode as unknown as { infect(v: unknown, by: unknown): void }).infect(h, z);
    drive(sim, 2);
    const last = humans[0];
    expect(mode.lastStand).toBe(last.id);
    expect(last.hp).toBe(ZOMBIE.lastStandHealth);
    expect(sim.snapshotFor(last.id, sim.sharedSnapshot()).me!.zs).toBeCloseTo(ZOMBIE.lastStandSpeed, 5);
    expect(mode.allowDamage(last, z)).toBe(ZOMBIE.lastStandDamage);
    expect(mode.allowDamage(humans[1], last)).toBe(0);
    expect(mode.roundInfo(z).ze).toMatchObject({ humans: 1, lastStand: last.id });
    // Wird er infiziert, endet das Gefecht
    (mode as unknown as { infect(v: unknown, by: unknown): void }).infect(last, z);
    expect(mode.lastStand).toBe(0);
    expect(last.speedBonus).toBe(1);
  });

  it('Mutationen: Runde 1 Standard, danach zufällig und nie zweimal hintereinander; Raserei/Nachschub wirken', () => {
    const sim = new Simulation({ mode: 'zombie', mapId: 'ze_lasttrain', seed: 11 });
    const ps = [0, 1, 2, 3].map((i) => sim.addPlayer({ name: `P${i}` }));
    const mode = sim.mode as ZombieMode;
    expect(mode.mutation).toBe('none');
    const seen: string[] = [];
    for (let r = 0; r < 12; r++) {
      const prev = mode.mutation;
      mode.startRound();
      expect(mode.mutation).not.toBe('none');
      expect(mode.mutation).not.toBe(prev);
      expect(ZE_MUTATIONS[mode.mutation]).toBeTruthy();
      seen.push(mode.mutation);
      if (mode.mutation === 'supply') expect(ps[0].gun.grenades).toContain('flash');
    }
    expect(new Set(seen).size).toBeGreaterThanOrEqual(4);
    // Raserei: Infizierte schneller, weniger Lebenspunkte
    mode.mutation = 'frenzy';
    (mode as unknown as { makeZombie(p: unknown, m: boolean): void }).makeZombie(ps[1], false);
    const frenzyHp = ps[1].maxHp;
    expect(ps[1].speedBonus).toBeCloseTo(1.12);
    mode.mutation = 'none';
    (mode as unknown as { makeZombie(p: unknown, m: boolean): void }).makeZombie(ps[2], false);
    expect(frenzyHp).toBeLessThan(ps[2].maxHp);
    expect(ps[2].speedBonus).toBe(1);
  });

  it('Checkpoint füllt auf (Heilung, Blendgranate); Rundenende nennt besten Verteidiger', () => {
    const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak' });
    const p = sim.addPlayer({ name: 'Solo' });
    const mode = sim.mode as ZombieMode;
    drive(sim, ZOMBIE.infectCountdown * 64 + 2);
    p.hp = 40;
    p.gun.grenades = [];
    sim.spawnPlayer(p, { pos: { x: 30, y: 0, z: 58 }, yaw: 0 }, true);
    p.hp = 40;
    drive(sim, 2);
    expect(p.hp).toBe(40 + ZOMBIE.checkpointHeal);
    expect(p.gun.grenades).toContain('flash');
    p.stats.damage += 777;
    const msgs: string[] = [];
    (mode as unknown as { endRound(w: number, r: string): void }).endRound(1, 'Test');
    for (const e of sim.takeEvents() as SimEvent[]) if (e.e === 'msg') msgs.push(e.text);
    expect(msgs.some((m) => m.includes('Bester Verteidiger: Solo (777 Schaden)'))).toBe(true);
  });
});
