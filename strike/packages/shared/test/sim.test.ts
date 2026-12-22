import { beforeEach, describe, expect, it } from 'vitest';
import { anglesFromDir, BombMode, ECONOMY, eyeHeight, Simulation, type SimEvent, type SimPlayer } from '../src';
import { arm, BTN, cmd, drive, resetSeqs } from './simhelpers';

beforeEach(() => resetSeqs());

function liveDuel() {
  const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', skipWarmup: true });
  const a = sim.addPlayer({ name: 'Shooter', team: 1 });
  const v = sim.addPlayer({ name: 'Victim', team: 2 });
  // Freie Linie in Mid (westliche Fahrspur; auf der östlichen parkt ein Transporter, siehe parkVehicles)
  sim.spawnPlayer(a, { pos: { x: -2, y: 0, z: 14 }, yaw: 0 });
  sim.spawnPlayer(v, { pos: { x: -2, y: 0, z: 0 }, yaw: Math.PI });
  arm(a, 'ak');
  const mode = sim.mode as BombMode;
  mode.phase = 'live';
  mode.phaseEnd = sim.time + 100;
  mode.roundStart = sim.time;
  return { sim, a, v, mode };
}

function aimAt(_sim: Simulation, from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }) {
  return anglesFromDir({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z });
}

describe('Trefferregistrierung', () => {
  it('Kopfschuss mit dem Ravager tötet (servervalidiert)', () => {
    const { sim, a, v } = liveDuel();
    drive(sim, 5);
    const eye = sim.eyePos(a);
    const ang = aimAt(sim, eye, { x: -2, y: v.move.pos.y + 1.66, z: -0.02 });
    sim.queueCmd(a.id, cmd(sim, a, BTN.ATTACK, ang.yaw, ang.pitch));
    sim.step();
    const evs = sim.takeEvents();
    const kill = evs.find((e): e is Extract<SimEvent, { e: 'kill' }> => e.e === 'kill');
    expect(kill?.hs).toBe(true);
    // Trefferpunkt liegt auf dem Kopf, auf der Seite des Schützen
    const hit = evs.find((e): e is Extract<SimEvent, { e: 'hit' }> => e.e === 'hit')!;
    const head = { x: v.move.pos.x, y: v.move.pos.y + 1.66, z: v.move.pos.z };
    expect(Math.hypot(hit.x - head.x, hit.y - head.y, hit.z - head.z)).toBeLessThan(0.25);
    expect(Math.hypot(hit.x - eye.x, hit.z - eye.z)).toBeLessThan(Math.hypot(head.x - eye.x, head.z - eye.z));
    expect(hit.c).toBeUndefined();
    expect(v.alive).toBe(false);
    expect(a.stats.kills).toBe(1);
  });

  it('Wand blockiert den Schuss (keine Treffer durch dicke Gebäude)', () => {
    const { sim, a, v } = liveDuel();
    sim.spawnPlayer(v, { pos: { x: 20, y: 0, z: 0 }, yaw: 0 }); // hinter Gebäudeblock
    drive(sim, 3);
    const eye = sim.eyePos(a);
    const ang = aimAt(sim, eye, { x: 20, y: 1.66, z: 0 });
    sim.queueCmd(a.id, cmd(sim, a, BTN.ATTACK, ang.yaw, ang.pitch));
    sim.step();
    expect(v.hp).toBe(100);
  });

  it('Lag Compensation: Schuss auf die vom Client gesehene (vergangene) Position trifft', () => {
    for (const rewind of [false, true]) {
      resetSeqs();
      const { sim, a, v } = liveDuel();
      drive(sim, 10);
      const seen = sim.tick - 1;
      const seenPos = { ...v.move.pos };
      // Opfer bewegt sich in 8 Ticks (125 ms) 2 m zur Seite
      for (let i = 0; i < 8; i++) {
        v.move.pos.x += 0.25;
        sim.step();
      }
      const ang = aimAt(sim, sim.eyePos(a), { x: seenPos.x, y: seenPos.y + 1.2, z: seenPos.z });
      sim.queueCmd(a.id, cmd(sim, a, BTN.ATTACK, ang.yaw, ang.pitch, rewind ? seen : sim.tick - 1));
      sim.step();
      if (rewind) expect(v.hp).toBeLessThan(100);
      else expect(v.hp).toBe(100);
    }
  });

  it('Rückspulen ist auf maxRewind begrenzt (kein „Schuss in die ferne Vergangenheit“)', () => {
    const { sim, v } = liveDuel();
    drive(sim, 5);
    const old = sim.tick - 1;
    const oldX = v.move.pos.x;
    for (let i = 0; i < 64; i++) {
      v.move.pos.x = oldX + 4;
      sim.step();
    }
    const pose = sim.poseAt(v.id, old)!;
    expect(pose.x).toBeCloseTo(oldX + 4, 3);
  });

  it('Speedhack-Schutz: Kommandoflut wird gedrosselt', () => {
    const { sim, a } = liveDuel();
    const start = { ...a.move.pos };
    // 640 Kommandos (10 s Bewegung) auf einmal, aber nur 64 Ticks Zeit
    for (let i = 0; i < 640; i++) sim.queueCmd(a.id, cmd(sim, a, BTN.FORWARD, 0, 0));
    for (let i = 0; i < 64; i++) sim.step();
    const dist = Math.hypot(a.move.pos.x - start.x, a.move.pos.z - start.z);
    expect(dist).toBeLessThan(7.5);
  });
});

describe('Bombenmodus', () => {
  function match(rounds?: object) {
    const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', skipWarmup: true, round: rounds });
    const t1 = sim.addPlayer({ name: 'T1', team: 1 });
    const t2 = sim.addPlayer({ name: 'T2', team: 1 });
    const c1 = sim.addPlayer({ name: 'C1', team: 2 });
    const c2 = sim.addPlayer({ name: 'C2', team: 2 });
    (sim.mode as BombMode).startMatch();
    return { sim, mode: sim.mode as BombMode, t1, t2, c1, c2 };
  }

  it('Rundenablauf: Kaufphase → Runde → Eliminierung → Wirtschaft', () => {
    const { sim, mode, t1, t2 } = match();
    expect(mode.phase).toBe('freeze');
    expect(mode.round).toBe(1);
    drive(sim, Math.ceil(mode.rules.freezeTime * 64) + 2);
    expect(mode.phase).toBe('live');
    sim.applyDamage(t1, 200, 0, null, 'test', 'chest', false);
    sim.applyDamage(t2, 200, 0, null, 'test', 'chest', false);
    sim.step();
    expect(mode.phase).toBe('roundend');
    expect(mode.score[2]).toBe(1);
    const c = [...sim.players.values()].find((p) => p.team === 2)!;
    expect(c.money).toBe(ECONOMY.startMoney + ECONOMY.winReward);
    expect(t1.money).toBe(ECONOMY.startMoney + ECONOMY.lossStreak[0]);
    drive(sim, Math.ceil(mode.rules.roundEndTime * 64) + 2);
    expect(mode.phase).toBe('freeze');
    expect(mode.round).toBe(2);
    expect(t1.alive).toBe(true);
  });

  it('Bombe legen und entschärfen', () => {
    const { sim, mode, t1, t2, c1 } = match();
    const carrier = t1.hasBomb ? t1 : t2;
    drive(sim, Math.ceil(mode.rules.freezeTime * 64) + 2);
    sim.spawnPlayer(carrier, { pos: { x: 45, y: 1.2, z: -34 }, yaw: 0 }, true);
    carrier.hasBomb = true;
    drive(sim, Math.ceil(mode.rules.plantTime * 64) + 3, [[carrier, () => BTN.USE]]);
    expect(mode.phase).toBe('planted');
    expect(mode.bomb.site).toBe('A');
    sim.spawnPlayer(c1, { pos: { x: 45.5, y: 1.2, z: -34 }, yaw: 0 }, true);
    drive(sim, Math.ceil(mode.rules.defuseTime * 64) + 3, [[c1, () => BTN.USE]]);
    expect(mode.phase).toBe('roundend');
    expect(mode.lastReason).toBe('Bombe entschärft');
    expect(mode.score[2]).toBe(1);
  });

  it('Bombe explodiert nach Ablauf des Timers', () => {
    const { sim, mode, t1, t2 } = match({ bombTimer: 2 });
    const carrier = t1.hasBomb ? t1 : t2;
    drive(sim, Math.ceil(mode.rules.freezeTime * 64) + 2);
    sim.spawnPlayer(carrier, { pos: { x: -45, y: 0, z: -36 }, yaw: 0 }, true);
    carrier.hasBomb = true;
    drive(sim, Math.ceil(mode.rules.plantTime * 64) + 3, [[carrier, () => BTN.USE]]);
    expect(mode.bomb.site).toBe('B');
    drive(sim, 2 * 64 + 5);
    expect(mode.lastReason).toBe('Bombe detoniert');
    expect(mode.score[1]).toBe(1);
  });

  describe('Bester Spieler der Runde', () => {
    /** 3 gegen 3, Runde läuft */
    function live() {
      const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', skipWarmup: true });
      const add = (team: 1 | 2) => [0, 1, 2].map((i) => sim.addPlayer({ name: `${team}-${i}`, team }));
      const a = add(1),
        d = add(2);
      const mode = sim.mode as BombMode;
      mode.startMatch();
      drive(sim, Math.ceil(mode.rules.freezeTime * 64) + 2);
      const evs: SimEvent[] = [];
      const step = () => {
        sim.step();
        evs.push(...sim.events);
      };
      const kill = (v: SimPlayer, by: SimPlayer) => {
        sim.applyDamage(v, 200, 0, by, 'ak', 'chest', false);
        evs.push(...sim.events);
        step();
      };
      return { sim, mode, a, d, evs, kill, step };
    }

    it('Ass: alle Gegner allein ausgeschaltet', () => {
      const { mode, a, d, evs, kill } = live();
      d.forEach((v) => kill(v, a[1]));
      expect(mode.mvp).toMatchObject({ p: a[1].id, why: 'ace', k: 3, n: 3, d: 300 });
      expect(a[1].stats.mvps).toBe(1);
      expect(evs.find((e) => e.e === 'round' && e.phase === 'roundend')).toMatchObject({ mvp: { p: a[1].id } });
    });

    it('Als Letzter gegen zwei gewonnen: gemeldet und bester Spieler', () => {
      const { mode, a, d, evs, kill } = live();
      kill(d[0], a[0]);
      kill(a[0], d[1]);
      expect(evs.some((e) => e.e === 'clutch')).toBe(false);
      kill(a[1], d[1]);
      expect(evs.filter((e) => e.e === 'clutch')).toContainEqual({ e: 'clutch', p: a[2].id, n: 2 });
      kill(d[1], a[2]);
      kill(d[2], a[2]);
      expect(mode.mvp).toMatchObject({ p: a[2].id, why: 'clutch', n: 2, k: 2 });
    });

    it('Gleich viele Abschüsse: mehr Schaden entscheidet; ohne jeden Beitrag niemand', () => {
      const { sim, mode, a, d, kill } = live();
      sim.applyDamage(d[2], 60, 0, a[1], 'ak', 'chest', false);
      kill(d[0], a[0]);
      kill(d[1], a[1]);
      kill(d[2], a[2]);
      expect(mode.mvp).toMatchObject({ p: a[1].id, why: 'kills', k: 1 });
      const r = live();
      r.mode.endRound(2, 'Zeit abgelaufen');
      expect(r.mode.mvp).toBeNull();
      expect([...r.sim.players.values()].every((p) => p.stats.mvps === 0)).toBe(true);
    });
  });

  it('Legen nur im Bombenplatz', () => {
    const { sim, mode, t1, t2 } = match();
    const carrier = t1.hasBomb ? t1 : t2;
    drive(sim, Math.ceil(mode.rules.freezeTime * 64) + 2);
    sim.spawnPlayer(carrier, { pos: { x: 0, y: 0, z: 0 }, yaw: 0 }, true);
    carrier.hasBomb = true;
    drive(sim, 5 * 64, [[carrier, () => BTN.USE]]);
    expect(mode.phase).toBe('live');
  });

  it('Halbzeit tauscht die Seiten, Matchende nach Gewinnrunden', () => {
    const { sim, mode, t1, c1 } = match({ roundsPerHalf: 1, roundsToWin: 2, freezeTime: 0.1, roundEndTime: 0.1, halftimeTime: 0.1 });
    let ended = 0;
    sim.onMatchEnd = () => ended++;
    drive(sim, 10);
    mode.endRound(2, 'test');
    drive(sim, 20);
    expect(mode.phase === 'halftime' || mode.phase === 'freeze').toBe(true);
    expect(t1.team).toBe(2);
    expect(c1.team).toBe(1);
    // Punktestand wandert mit den Spielern: alter CT-Sieg zählt jetzt für Team 1
    expect(mode.score[1]).toBe(1);
    drive(sim, 20);
    mode.endRound(1, 'test');
    expect(mode.phase).toBe('matchend');
    expect(ended).toBe(1);
  });

  it('Verlängerung (Ranked): Gleichstand → Startgeld 12 500, Seitenwechsel zur Hälfte, Sieg mit Vorsprung', () => {
    const fast = { freezeTime: 0.1, roundEndTime: 0.1, halftimeTime: 0.1 };
    const { sim, mode, t1, c1 } = match({ ...fast, roundsPerHalf: 2, roundsToWin: 3, overtime: true, overtimeRounds: 1, overtimeMax: 1 });
    let winner = -1;
    sim.onMatchEnd = (w) => (winner = w);
    // Runde gewinnen lassen und bis zur nächsten Kaufphase weiterlaufen
    const win = (pl: typeof t1) => {
      drive(sim, 10);
      mode.endRound(pl.team as 1 | 2, 'test');
      drive(sim, 40);
    };
    win(t1);
    win(c1); // 1:1 → Halbzeit
    expect(t1.team).toBe(2);
    win(t1);
    expect(mode.roundInfo(t1).matchPoint).toBe(t1.team); // 2:1 für t1 – nächster Sieg entscheidet
    win(c1); // 2:2 → Verlängerung statt Ende
    expect(mode.phase).not.toBe('matchend');
    expect(mode.overtime).toBe(1);
    expect(winner).toBe(-1);
    expect(t1.money).toBe(12500);
    expect(c1.money).toBe(12500);
    expect(mode.roundInfo(t1).overtime).toBe(1);
    // Keine Seitenwechsel zu Beginn der Verlängerung: t1 bleibt auf Seite 2
    expect(t1.team).toBe(2);
    win(t1); // 3:2, Hälfte der Verlängerung → Seitenwechsel
    expect(t1.team).toBe(1);
    expect(mode.score[t1.team as 1 | 2]).toBe(3);
    expect(t1.money).toBe(12500);
    drive(sim, 10);
    mode.endRound(t1.team as 1 | 2, 'test'); // 4:2
    expect(mode.phase).toBe('matchend');
    expect(winner).toBe(t1.team);
  });

  it('Verlängerung: nach overtimeMax Gleichstand endet das Match unentschieden; ohne overtime sofort', () => {
    const fast = { freezeTime: 0.1, roundEndTime: 0.1, halftimeTime: 0.1 };
    for (const overtime of [true, false]) {
      const { sim, mode, t1, c1 } = match({ ...fast, roundsPerHalf: 1, roundsToWin: 2, overtime, overtimeRounds: 1, overtimeMax: 1 });
      let winner = -1;
      sim.onMatchEnd = (w) => (winner = w);
      const win = (pl: typeof t1) => {
        drive(sim, 10);
        mode.endRound(pl.team as 1 | 2, 'test');
        drive(sim, 40);
      };
      win(t1);
      win(c1); // 1:1
      if (overtime) {
        expect(mode.overtime).toBe(1);
        win(t1);
        win(c1); // 2:2 nach der einzigen Verlängerung
      }
      expect(mode.phase).toBe('matchend');
      expect(winner).toBe(0);
    }
  });

  it('Verbindungsabbruch des Bombenträgers lässt die Bombe fallen', () => {
    const { sim, mode, t1, t2 } = match();
    const carrier = t1.hasBomb ? t1 : t2;
    sim.removePlayer(carrier.id);
    expect(mode.bomb.state).toBe(1);
  });

  it('Kaufen: Geld, Teamrestriktion, Kaufzone', () => {
    const { sim, t1, c1 } = match();
    expect(sim.buy(t1.id, 'm4')).toBe(false);
    expect(sim.buy(t1.id, 'kevlar')).toBe(true);
    expect(t1.money).toBe(ECONOMY.startMoney - 650);
    expect(sim.buy(t1.id, 'ak')).toBe(false); // zu teuer
    expect(sim.buy(c1.id, 'defuser')).toBe(true);
    sim.spawnPlayer(c1, { pos: { x: 0, y: 0, z: 0 }, yaw: 0 }, true);
    expect(sim.buy(c1.id, 'flash')).toBe(false); // außerhalb der Kaufzone
  });

  it('Friendly Fire im Ranked reduziert, im Casual aus', () => {
    const r = new Simulation({ mode: 'competitive', mapId: 'dustfront', skipWarmup: true });
    const a = r.addPlayer({ name: 'a', team: 1 });
    const b = r.addPlayer({ name: 'b', team: 1 });
    r.addPlayer({ name: 'c', team: 2 });
    (r.mode as BombMode).phase = 'live';
    r.applyDamage(b, 30, 0, a, 'ak', 'chest', false);
    expect(b.hp).toBe(90);
    const c = new Simulation({ mode: 'casual', mapId: 'dustfront', skipWarmup: true });
    const x = c.addPlayer({ name: 'x', team: 1 });
    const y = c.addPlayer({ name: 'y', team: 1 });
    (c.mode as BombMode).phase = 'live';
    c.applyDamage(y, 30, 0, x, 'ak', 'chest', false);
    expect(y.hp).toBe(100);
  });
});

describe('Bots', () => {
  it('Bots bewegen sich, schießen und eine Runde endet (Bot-Match)', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', skipWarmup: true, botSkill: 0.7, round: { freezeTime: 1 } });
    for (let i = 0; i < 3; i++) sim.addBot(1);
    for (let i = 0; i < 3; i++) sim.addBot(2);
    (sim.mode as BombMode).startMatch();
    const start = [...sim.players.values()].map((p) => ({ ...p.move.pos }));
    let shots = 0;
    for (let i = 0; i < 64 * 115 && (sim.mode as BombMode).round < 2; i++) {
      sim.step();
      shots += sim.takeEvents().filter((e) => e.e === 'shot').length;
    }
    const moved = [...sim.players.values()].filter((p, i) => Math.hypot(p.move.pos.x - start[i].x, p.move.pos.z - start[i].z) > 5).length;
    expect(moved).toBeGreaterThan(0);
    expect(shots).toBeGreaterThan(0);
    expect((sim.mode as BombMode).score[1] + (sim.mode as BombMode).score[2]).toBeGreaterThanOrEqual(1);
    for (const p of sim.players.values()) expect(p.name.startsWith('BOT ')).toBe(true);
  });
});

describe('Spieler-Augenhöhe', () => {
  it('Augenhöhe passt zur Kopf-Hitbox', () => {
    expect(eyeHeight(0)).toBeCloseTo(1.64, 2);
  });
});
