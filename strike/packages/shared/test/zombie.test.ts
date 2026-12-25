import { beforeEach, describe, expect, it } from 'vitest';
import { anglesFromDir, hordeFactor, Simulation, ZE_MUTATIONS, ZOMBIE_MAPS, ZombieMode, ZOMBIE, type SimEvent } from '../src';
import { BTN, cmd, drive, resetSeqs } from './simhelpers';

beforeEach(() => resetSeqs());

describe('Zombie Escape', () => {
  it('Hordenfaktor: fester Wert oder gleitend von kleinen zu großen Gruppen', () => {
    expect(hordeFactor(undefined, 9)).toBe(1);
    expect(hordeFactor(1.28, 3)).toBe(1.28);
    expect([2, 6, 10, 14, 20].map((n) => +hordeFactor([1, 0.8], n).toFixed(3))).toEqual([1, 1, 0.9, 0.8, 0.8]);
  });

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
    // Westen-Konter: der Zombie taumelt kurz
    expect(mode.canFire(z)).toBe(false);
    drive(sim, Math.ceil(ZOMBIE.vestStagger * 64) + 2);
    expect(mode.canFire(z)).toBe(true);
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
    // allein: Horde bewusst klein (feste Anteile × ZOMBIE.smallGroupMin), aber sie kommt
    // allein: Horde bewusst klein (feste Anteile × smallGroupMin, dazu 0,9 für Outbreak ⇒ 2–3 zugleich), aber sie kommt
    expect(mode.npcs.length).toBeGreaterThanOrEqual(2);
    expect(sim.world.isEnabled('gate1')).toBe(false);
    expect(mode.stage).toBe(1);
  });

  it('Abschussliste nennt die Waffe, mit der ein Hordenzombie fiel', () => {
    const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak' });
    const p = sim.addPlayer({ name: 'Solo' });
    const mode = sim.mode as ZombieMode;
    drive(sim, ZOMBIE.infectCountdown * 64 + 2);
    sim.spawnPlayer(p, { pos: { x: 30, y: 0, z: 58 }, yaw: 0 }, true);
    p.hp = 1e9;
    drive(sim, 26 * 64);
    sim.takeEvents();
    const [a, b] = mode.npcs.filter((n) => n.alive);
    sim.npcExplosion!({ x: a.move.pos.x, y: a.move.pos.y + 1, z: a.move.pos.z }, 0.5, 1e6, p);
    sim.npcBurn!((q) => q === b.move.pos, 1e6, p);
    const kills = sim.takeEvents().filter((e) => e.e === 'kill' && e.npc);
    expect(kills.map((k) => k.e === 'kill' && k.w)).toEqual(['frag', 'fire']);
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

  it('Atempause nach dem Halten, Zombie-Spawns erst ab Abschnittsbeginn', () => {
    const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak' });
    const p = sim.addPlayer({ name: 'Solo' });
    const mode = sim.mode as ZombieMode;
    const priv = mode as unknown as { zombieSpawn(): { pos: { x: number; z: number } } };
    drive(sim, ZOMBIE.infectCountdown * 64 + 2);
    const stages = sim.map.ze!.stages;
    // Marktplatz (Abschnitt 3) direkt ansteuern und halten
    mode.stage = 2;
    sim.spawnPlayer(p, { pos: { x: 2, y: 0, z: -56 }, yaw: 0 }, true);
    p.hp = 1e9;
    drive(sim, 2);
    expect(mode.stageStarted).toBe(true);
    drive(sim, (stages[2].action as { seconds: number }).seconds * 64);
    expect(mode.stage).toBe(3);
    expect(sim.world.isEnabled('gate3')).toBe(false);
    // Atempause: keine neuen Horden-Zombies
    const aliveAt = mode.npcs.filter((n) => n.alive).length;
    const before = new Set(mode.npcs.map((n) => n.id));
    drive(sim, (ZOMBIE.calmAfterHold - 1) * 64);
    expect(mode.npcs.filter((n) => !before.has(n.id)).length).toBe(0);
    expect(mode.npcs.filter((n) => n.alive).length).toBeLessThanOrEqual(aliveAt);
    // Vor Beginn des Finales respawnen Infizierte noch an den Punkten des vorigen Abschnitts
    const at = (sp: { pos: { x: number; z: number } }[]) => (q: { pos: { x: number; z: number } }) => sp.some((s) => s.pos.x === q.pos.x && s.pos.z === q.pos.z);
    expect(at(stages[2].zombieSpawns!)(priv.zombieSpawn())).toBe(true);
    // Finale: Brücke erreicht
    sim.spawnPlayer(p, { pos: { x: -50, y: 0, z: -58 }, yaw: 0 }, true);
    p.hp = 1e9;
    drive(sim, 2);
    expect(mode.stageStarted).toBe(true);
    expect(at(stages[3].zombieSpawns!)(priv.zombieSpawn())).toBe(true);
  });

  it('Schleusentor: schließt nach Beginn des Finales mit Vorwarnung', () => {
    for (const mapId of ['ze_lasttrain', 'ze_whiteout']) {
      const sim = new Simulation({ mode: 'zombie', mapId });
      const p = sim.addPlayer({ name: 'Solo' });
      const mode = sim.mode as ZombieMode;
      drive(sim, ZOMBIE.infectCountdown * 64 + 2);
      const stages = sim.map.ze!.stages;
      const { door, after } = stages[3].seal!;
      mode.stage = 2;
      (mode as unknown as { completeStage(s: unknown, o: string[]): void }).completeStage(stages[2], [door]);
      expect(sim.world.isEnabled(door), mapId).toBe(false);
      const t = stages[3].trigger;
      sim.spawnPlayer(p, { pos: { x: (t.min.x + t.max.x) / 2, y: mapId === 'ze_whiteout' ? 2 : 0, z: t.max.z - 3 }, yaw: 0 }, true);
      p.hp = 1e9;
      sim.takeEvents();
      drive(sim, 2);
      expect((sim.takeEvents() as SimEvent[]).some((e) => e.e === 'msg' && e.text.includes(`schließt in ${after} Sekunden`)), mapId).toBe(true);
      expect(sim.world.isEnabled(door), mapId).toBe(false);
      drive(sim, after * 64 + 4);
      expect(sim.world.isEnabled(door), mapId).toBe(true);
    }
  });

  it('Bot-Überlebende weichen nahen Zombies aus, statt stehen zu bleiben', () => {
    const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak', seed: 2 });
    const ps = [0, 1].map((i) => sim.addPlayer({ name: `P${i}` }));
    drive(sim, ZOMBIE.infectCountdown * 64 + 2);
    const z = ps.find((p) => p.team === 2)!;
    const h = ps.find((p) => p.team === 1)!;
    sim.spawnPlayer(h, { pos: { x: 0, y: 0, z: 59 }, yaw: 0 }, true);
    sim.spawnPlayer(z, { pos: { x: 3, y: 0, z: 59 }, yaw: 0 }, true);
    drive(sim, 30); // Bedrohungsfeld aktualisiert sich alle 0,4 s
    const g = sim.botGoal!(h)!;
    expect(g.direct).toBe(true);
    const d0 = Math.hypot(h.move.pos.x - z.move.pos.x, h.move.pos.z - z.move.pos.z);
    expect(Math.hypot(g.pos!.x - z.move.pos.x, g.pos!.z - z.move.pos.z)).toBeGreaterThan(d0 + 1.5);
    // ohne Bedrohung: Ziel ist der nächste Abschnitt (Pfad, kein Direktziel)
    sim.spawnPlayer(z, { pos: { x: -60, y: 0, z: 60 }, yaw: 0 }, true);
    drive(sim, 30);
    expect(sim.botGoal!(h)!.direct).toBeFalsy();
  });

  it('Kleine Gruppen: Horde fällt kleiner aus (feste Anteile mit der Startgröße abgeschwächt)', () => {
    // Gleiche Runde zweimal: einmal mit Abschwächung, einmal ohne (smallGroupMin = 1)
    const peak = (min: number) => {
      const z = ZOMBIE as unknown as { smallGroupMin: number };
      const keep = z.smallGroupMin;
      z.smallGroupMin = min;
      try {
        const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak', seed: 5, botSkill: 0.6 });
        for (let i = 0; i < 3; i++) sim.addBot(1);
        const mode = sim.mode as ZombieMode;
        let max = 0;
        for (let t = 0; t < 64 * 70; t++) {
          sim.step();
          sim.takeEvents();
          max = Math.max(max, mode.npcs.filter((n) => n.alive).length);
        }
        return max;
      } finally {
        z.smallGroupMin = keep;
      }
    };
    expect(ZOMBIE.smallGroupFull).toBeGreaterThan(3);
    expect(peak(ZOMBIE.smallGroupMin)).toBeLessThan(peak(1));
  });

  it.each(ZOMBIE_MAPS.map((id) => [id]))('%s: Bot-Überlebende finden in jedem Abschnitt einen Weg zum Ziel (auch zur Evakuierung)', (id) => {
    const sim = new Simulation({ mode: 'zombie', mapId: id, seed: 4 });
    const bot = sim.addBot(1);
    drive(sim, 21 * 64);
    const mode = sim.mode as unknown as { stage: number; stageStarted: boolean; goalCache: Map<number, unknown>; routeAt: number };
    const stages = sim.map.ze!.stages;
    expect(stages[stages.length - 1].action.kind).toBe('evac');
    for (let i = 0; i < stages.length; i++) {
      mode.stage = i;
      mode.stageStarted = stages[i].action.kind === 'evac';
      mode.goalCache.clear();
      mode.routeAt = -99;
      const goal = sim.botGoal!(bot)!;
      expect(goal.pos, stages[i].id).toBeTruthy();
      expect(sim.nav.nearest(goal.pos!, 6), `${id} ${stages[i].id}`).toBeGreaterThanOrEqual(0);
    }
  });

  it('Der Rundenverlauf hängt vom Startwert ab (nicht jede erste Runde gleich)', () => {
    const mothers = new Set<number>();
    for (let seed = 1; seed <= 12; seed++) {
      const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak', seed });
      for (let i = 0; i < 8; i++) sim.addBot(1);
      drive(sim, 21 * 64);
      for (const p of sim.players.values()) if (p.team === 2) mothers.add(p.id);
    }
    expect(mothers.size).toBeGreaterThan(2);
  });
});
