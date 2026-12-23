import { describe, expect, it } from 'vitest';
import { BombMode, ORDER_LIMIT, orderMenu, ORDERS, placeName, RADIO, Simulation, type SimEvent } from '../src';
import { drive } from './simhelpers';

type Call = Extract<SimEvent, { e: 'radio' }> & { t: number; team: number };

function botMatch(seconds: number, seed: number) {
  const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', skipWarmup: true, botSkill: 0.6, seed });
  for (let i = 0; i < 10; i++) sim.addBot(((i % 2) + 1) as 1 | 2);
  (sim.mode as BombMode).startMatch();
  const calls: Call[] = [];
  for (let i = 0; i < 64 * seconds; i++) {
    sim.step();
    for (const e of sim.takeEvents()) if (e.e === 'radio') calls.push({ ...e, t: sim.time, team: sim.players.get(e.p)!.team });
  }
  return { sim, calls };
}

describe('Funksprüche', () => {
  it('Bot-Match: Teams melden sich, aber nie durcheinander', () => {
    const { calls } = botMatch(100, 3);
    expect(calls.length).toBeGreaterThan(5);
    expect(calls.length).toBeLessThan(80);
    expect(calls.some((c) => c.m === 'goA' || c.m === 'goB')).toBe(true);
    for (const team of [1, 2]) {
      const t = calls.filter((c) => c.team === team).map((c) => c.t);
      for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBeGreaterThanOrEqual(RADIO.channelGap / 2 - 0.02);
    }
  });

  it('Sichtmeldungen, liegende Bombe und Hilferufe nennen den Ort', () => {
    const { sim, calls } = botMatch(100, 3);
    const places = new Set(sim.map.callouts.map((c) => c.name));
    const seen = calls.filter((c) => c.m === 'enemy' || c.m === 'enemyA' || c.m === 'enemyB');
    expect(seen.length).toBeGreaterThan(0);
    // fast der ganze Boden der Map gehört zu einem benannten Ort
    expect(seen.filter((c) => c.at && places.has(c.at)).length / seen.length).toBe(1);
    for (const c of calls) if (c.at) expect(places.has(c.at)).toBe(true);
    // „Lade nach“ oder „Einer weniger“ brauchen keinen Ort
    expect(calls.some((c) => (c.m === 'reload' || c.m === 'kill') && c.at)).toBe(false);

    const s2 = new Simulation({ mode: 'casual', mapId: 'dustfront', skipWarmup: true });
    const p = s2.addPlayer({ name: 'A', team: 1 });
    s2.takeEvents();
    expect(s2.order(p.id, 'help')).toBeNull();
    const help = s2.takeEvents().find((e) => e.e === 'radio') as Call;
    expect(help.at).toBe(placeName(s2.map, p.move.pos));
    expect(places.has(help.at!)).toBe(true);
  });

  it('Tote funken nicht, Wartendes verfällt', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', skipWarmup: true });
    const a = sim.addPlayer({ name: 'A', team: 1 });
    sim.addPlayer({ name: 'B', team: 2 });
    (sim.mode as BombMode).startMatch();
    drive(sim, 64);
    sim.takeEvents();
    sim.radio.say(a, 'plant', 0.5);
    a.alive = false;
    drive(sim, 64 * 2);
    expect(sim.takeEvents().filter((e) => e.e === 'radio')).toEqual([]);
  });

  it('Gleicher Inhalt wird im Team nicht sofort wiederholt', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', skipWarmup: true });
    const a = sim.addPlayer({ name: 'A', team: 1 });
    const b = sim.addPlayer({ name: 'B', team: 1 });
    sim.addPlayer({ name: 'C', team: 2 });
    (sim.mode as BombMode).startMatch();
    sim.radio.say(a, 'defuse');
    sim.radio.say(b, 'defuse');
    drive(sim, 64 * 6);
    expect(sim.takeEvents().filter((e) => e.e === 'radio' && e.m === 'defuse')).toHaveLength(1);
  });
});

describe('Funkmenü', () => {
  function match(mode: 'casual' | 'zombie' | 'competitive' = 'casual') {
    const sim = new Simulation({ mode, mapId: mode === 'zombie' ? 'ze_outbreak' : 'dustfront', skipWarmup: true, seed: 4, botSkill: 0.6 });
    const a = sim.addPlayer({ name: 'A', team: 1 });
    return { sim, a };
  }
  const radio = (sim: Simulation) => sim.takeEvents().filter((e): e is Extract<SimEvent, { e: 'radio' }> => e.e === 'radio');

  it('sendet sofort, prüft Auswahl, Leben und Häufigkeit', () => {
    const { sim, a } = match();
    sim.addPlayer({ name: 'B', team: 2 });
    (sim.mode as BombMode).startMatch();
    drive(sim, 64);
    sim.takeEvents();
    expect(sim.order(a.id, 'help')).toBeNull();
    expect(radio(sim)).toMatchObject([{ p: a.id, m: 'help', o: 1 }]);
    // sofort noch einmal: zu schnell
    expect(sim.order(a.id, 'yes')).toMatch(/warten/);
    // nicht im Menü (automatische Meldung bzw. Unsinn)
    drive(sim, 64 * 2);
    for (const id of ['win', 'plant', 'zRun', '__proto__', '']) expect(sim.order(a.id, id)).toMatch(/gibt es hier nicht/);
    let sent = 0;
    for (let i = 0; i < 12; i++) {
      if (sim.order(a.id, 'yes') === null) sent++;
      drive(sim, 80);
    }
    expect(sent).toBeLessThanOrEqual(ORDER_LIMIT.burst);
    drive(sim, 64 * ORDER_LIMIT.window);
    a.alive = false;
    expect(sim.order(a.id, 'yes')).toMatch(/lebst/);
    expect(sim.order(999, 'yes')).not.toBeNull();
  });

  it('jede Auswahl hat eine Beschriftung und passt auf die Tasten 1–9 und 0', () => {
    for (const m of ['competitive', 'casual', 'zombie', 'deathmatch', 'armsrace', 'practice'] as const) {
      const list = orderMenu(m);
      expect(list.length).toBeLessThanOrEqual(10);
      expect(new Set(list).size).toBe(list.length);
      for (const id of list) expect(ORDERS[id]?.label).toBeTruthy();
    }
  });

  it('Bots gehen auf den angesagten Platz, einer antwortet, nächste Runde gilt wieder das Los', () => {
    const { sim, a } = match();
    for (let i = 0; i < 4; i++) sim.addBot(1);
    for (let i = 0; i < 5; i++) sim.addBot(2);
    const mode = sim.mode as BombMode;
    mode.startMatch();
    drive(sim, 32);
    // Gegenteil des ausgelosten Platzes ansagen – schon in der Kaufphase möglich
    const other = mode.attackSite() === 0 ? 1 : 0;
    const name = sim.map.bombsites[other].name;
    sim.takeEvents();
    expect(sim.order(a.id, name === 'A' ? 'goA' : 'goB')).toBeNull();
    expect(mode.attackSite()).toBe(other);
    drive(sim, 64 * 4);
    const answers = radio(sim).filter((e) => e.m === 'yes');
    expect(answers.length).toBe(1);
    expect(sim.players.get(answers[0].p)!.bot).toBe(true);
    // neue Runde: wieder ausgelost
    mode.startRound();
    expect(mode.called[1]).toBeNull();

  });

  it('„Folgt mir“ holt die nächsten Bots zum Spieler', () => {
    const { sim, a } = match();
    const bots = Array.from({ length: 3 }, () => sim.addBot(1));
    sim.addPlayer({ name: 'G', team: 2 });
    const mode = sim.mode as BombMode;
    mode.startMatch();
    for (let i = 0; i < 64 * 60 && mode.phase !== 'live'; i++) sim.step();
    // der Spieler bleibt am Spawn stehen, die Bots laufen los
    drive(sim, 64 * 5);
    const d = () => bots.map((b) => Math.hypot(b.move.pos.x - a.move.pos.x, b.move.pos.z - a.move.pos.z));
    expect(Math.min(...d())).toBeGreaterThan(8);
    expect(sim.order(a.id, 'follow')).toBeNull();
    drive(sim, 64 * 9);
    expect(Math.max(...d())).toBeLessThan(6);
  });

  it('Rückzug und Halten steuern die Bots, in Zombie Escape bleibt es eine Meldung', () => {
    const { sim, a } = match();
    const bots = Array.from({ length: 3 }, () => sim.addBot(1));
    sim.addPlayer({ name: 'G', team: 2 });
    const mode = sim.mode as BombMode;
    mode.startMatch();
    for (let i = 0; i < 64 * 60 && mode.phase !== 'live'; i++) sim.step();
    drive(sim, 64 * 5);
    const d = (p: { move: { pos: { x: number; z: number } } }) => Math.min(...sim.map.spawns[1].map((s) => Math.hypot(s.pos.x - p.move.pos.x, s.pos.z - p.move.pos.z)));
    const away = bots.map(d);
    expect(Math.max(...away)).toBeGreaterThan(12);
    expect(sim.order(a.id, 'hold')).toBeNull();
    drive(sim, 32);
    const p0 = bots.map((b) => ({ ...b.move.pos }));
    drive(sim, 64 * 3);
    bots.forEach((b, i) => expect(Math.hypot(b.move.pos.x - p0[i].x, b.move.pos.z - p0[i].z)).toBeLessThan(0.6));
    expect(sim.order(a.id, 'back')).toBeNull();
    drive(sim, 64 * 4);
    bots.forEach((b, i) => expect(d(b)).toBeLessThan(Math.max(8, away[i])));

    const z = match('zombie');
    z.sim.addBot(1);
    drive(z.sim, 64);
    z.sim.takeEvents();
    expect(z.sim.order(z.a.id, 'zRun')).toBeNull();
    drive(z.sim, 64 * 2);
    expect(radio(z.sim).some((e) => e.m === 'yes')).toBe(false);
  });
});
