import { describe, expect, it } from 'vitest';
import { type BombMode, type BotBrain, giveWeapon, planAttack, Pressure, shouldSave, Simulation, teamBuy, UTILITY, WEAPON_BY_ID, type SimPlayer } from '../src';

const ctx = { need: 3350, loss: 1900, pistol: false, last: false };
const team = (...money: number[]) => money.map((m) => ({ money: m, armed: false }));

function match(mapId: string, seed: number, mode: 'casual' | 'competitive' = 'casual') {
  const sim = new Simulation({ mode, mapId, seed, botSkill: 0.55, skipWarmup: true });
  for (let i = 0; i < 10; i++) sim.addBot(i % 2 ? 1 : 2);
  return { sim, mode: sim.mode as BombMode };
}
/** laufen lassen, bis die Bedingung gilt (höchstens `max` Sekunden) */
function until(sim: Simulation, max: number, f: () => boolean) {
  for (let i = 0; i < max * 64; i++) {
    sim.step();
    if (f()) return true;
  }
  return false;
}
const bots = (sim: Simulation, t: number) => [...sim.players.values()].filter((p) => p.team === t);

describe('Teamspiel: gemeinsamer Einkauf', () => {
  it('voll kaufen, wenn es für die meisten reicht; sonst sparen oder kaufen, was geht', () => {
    expect(teamBuy(team(800, 800, 800, 800, 800), { ...ctx, pistol: true })).toBe('pistol');
    expect(teamBuy(team(4000, 4000, 4000, 1000, 1000), ctx)).toBe('full');
    // nächste Runde reicht es für alle → jetzt sparen
    expect(teamBuy(team(1900, 1900, 1900, 1900, 1900), ctx)).toBe('save');
    // auch nächste Runde nicht → Geld jetzt nutzen
    expect(teamBuy(team(900, 900, 900, 900, 900), ctx)).toBe('force');
    // vor dem Seitenwechsel oder bei Matchball des Gegners nützt Gespartes nichts
    expect(teamBuy(team(1900, 1900, 1900, 1900, 1900), { ...ctx, last: true })).toBe('force');
    // wer sein Gewehr gerettet hat, zählt mit
    expect(teamBuy([...team(300, 300), ...[0, 0, 0].map(() => ({ money: 300, armed: true }))], ctx)).toBe('full');
  });

  it('in einer Sparrunde kauft kein Bot ein Gewehr, in einer Vollkaufrunde haben alle eins', () => {
    for (const [money, plan] of [
      [2000, 'save'],
      [6000, 'full'],
    ] as const) {
      const { sim, mode } = match('dustfront', 5);
      mode.score = { 1: 1, 2: 1 };
      mode.lossStreak = { 1: 1, 2: 1 };
      for (const p of sim.players.values()) (p.money = money), (p.alive = false);
      mode.startRound();
      expect(mode.buyPlan).toEqual({ 1: plan, 2: plan });
      sim.takeEvents();
      expect(until(sim, 12, () => mode.phase === 'live')).toBe(true);
      for (const p of sim.players.values()) {
        expect(!!p.gun.slots[1]).toBe(plan === 'full');
        // Gespartes reicht nächste Runde für Gewehr und Weste
        if (plan === 'save') expect(p.money + mode.lossBonus(p.team as 1 | 2)).toBeGreaterThanOrEqual(WEAPON_BY_ID[p.team === 1 ? 'ak' : 'm4'].price + 650);
      }
      expect(sim.takeEvents().some((e) => e.e === 'radio' && e.m === 'save')).toBe(plan === 'save');
    }
  });

  it('Rauch und Blendgranaten sind im Team verteilt', () => {
    for (const t of [1, 2] as const) for (const k of ['smoke', 'flash'] as const) expect(UTILITY[t].filter((u) => u.slice(0, 2).includes(k)).length).toBeGreaterThanOrEqual(2);
    for (const t of [1, 2] as const) for (const u of UTILITY[t]) expect(u.length).toBeLessThanOrEqual(4);
  });

  it('wer viel hat, kauft einem Mitspieler ohne Geld ein Gewehr – Menschen zuerst –, und der hebt es auf', () => {
    const { sim, mode } = match('dustfront', 5);
    const human = sim.addPlayer({ name: 'Mensch', userId: 'm', team: 1 })!;
    mode.score = { 1: 1, 2: 1 };
    for (const p of sim.players.values()) (p.money = p === human ? 200 : 9000), (p.alive = false);
    mode.startRound();
    sim.takeEvents();
    const gifts: number[] = [];
    until(sim, 9, () => {
      for (const e of sim.takeEvents()) if (e.e === 'buy' && e.ok && e.item === '>ak') gifts.push(e.p);
      return mode.phase === 'live';
    });
    expect(gifts.length).toBe(1);
    const gun = sim.drops!.list.find((d) => d.weapon.id === 'ak')!;
    expect(Math.hypot(gun.pos.x - human.move.pos.x, gun.pos.z - human.move.pos.z)).toBeLessThan(12);
    // Ein Bot ohne Waffe holt sich ein Gewehr, das neben ihm liegt
    const bot = bots(sim, 2)[0];
    bot.gun.slots[1] = null;
    gun.pos = { x: bot.move.pos.x + 3, y: bot.move.pos.y + 0.1, z: bot.move.pos.z };
    gun.resting = true;
    expect(until(sim, 4, () => bot.gun.slots[1]?.id === 'ak')).toBe(true);
  });
});

describe('Teamspiel: Angriffspläne', () => {
  const squad = (nades: string[][], over: Partial<SimPlayer> = {}) => nades.map((g, i) => ({ id: i + 1, bot: true, team: 1, alive: true, skill: 0.6, hasBomb: i === 0, gun: { grenades: g, slots: {} }, ...over }) as unknown as SimPlayer);
  const full = squad([['smoke', 'flash'], ['flash'], ['smoke'], ['flash', 'fire'], ['frag']]);
  const kinds = (ps: SimPlayer[], buy: Parameters<typeof planAttack>[3] = 'full', called = false) => {
    const n: Record<string, number> = {};
    for (let r = 1; r <= 400; r++) {
      const p = planAttack(7, r, ps, buy, r % 2, 2, called);
      n[p.kind] = (n[p.kind] ?? 0) + 1;
      if (p.kind === 'fake') {
        expect(p.fakeSite).not.toBe(p.site);
        expect(p.fakers.length).toBeGreaterThan(0);
        // Der Bombenträger täuscht nie, und für den echten Angriff bleiben mindestens drei
        expect(p.fakers).not.toContain(1);
        expect(ps.length - p.fakers.length).toBeGreaterThanOrEqual(3);
      }
    }
    return n;
  };

  it('jede Runde neu ausgelost: Finte, abgesprochener Angriff, Überfall, gewöhnlicher Angriff', () => {
    const n = kinds(full);
    for (const k of ['default', 'execute', 'fake', 'rush']) expect(n[k]).toBeGreaterThan(20);
  });

  it('ohne Granaten, ohne Geld oder nach der Ansage eines Spielers gibt es keine Finte', () => {
    expect(kinds(squad([[], [], [], [], []])).execute).toBeUndefined();
    expect(kinds(squad([[], [], [], [], []])).fake).toBeUndefined();
    expect(kinds(full, 'save').fake).toBeUndefined();
    expect(kinds(full, 'full', true).fake).toBeUndefined();
    // Anfänger-Bots spielen ohne Absprachen
    expect(Object.keys(kinds(squad([['smoke'], ['flash'], ['smoke'], ['flash'], []], { skill: 0.1 })))).toEqual(['default']);
  });

  it('die Ansage eines Spielers während der Runde bricht die Finte ab', () => {
    const { sim, mode } = match('dustfront', 5);
    const human = sim.addPlayer({ name: 'Mensch', userId: 'm', team: 1 })!;
    until(sim, 12, () => mode.phase === 'live');
    human.alive = true;
    mode.plan = { round: mode.round, kind: 'fake', site: 0, fakeSite: 1, fakers: [2], fakedAt: -1 };
    expect(mode.onOrder(human, 'goB')).toBe(true);
    expect(mode.plan).toMatchObject({ kind: 'default', site: 1, fakers: [] });
    expect(mode.attackSite()).toBe(1);
  });

  it('Wurfstellen: Rauch und Blendgranate kommen von dort wirklich an; gesucht wird in kleinen Schritten', async () => {
    const { lineups, siteRoutes, simulateThrow, planThrow } = { ...(await import('../src/sim/lineups')), ...(await import('../src/sim/routes')), ...(await import('../src/sim/botNades')) };
    for (const map of ['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium']) {
      const { sim, mode } = match(map, 3);
      expect(lineups(sim, 0, 0)).toBe(null); // noch nichts berechnet
      const all = () => sim.map.bombsites.flatMap((_, si) => siteRoutes(sim.map, sim.nav, si).map((_r, ri) => lineups(sim, si, ri)));
      expect(until(sim, 100, () => all().every((l) => l !== null))).toBe(true);
      const ways = all().map((l) => l!);
      for (const l of ways.flat()) {
        const eye = { x: l.from.x, y: l.from.y + 1.62, z: l.from.z };
        const plan = planThrow(sim.world, eye, l.target, l.kind, 4)!;
        const land = simulateThrow(sim.world, eye, l.kind, plan.yaw, plan.pitch, plan.lob);
        expect(Math.hypot(land.x - l.target.x, land.z - l.target.z)).toBeLessThan(4);
      }
      // auf den meisten Wegen gibt es beides
      expect(ways.filter((w) => w.some((l) => l.kind === 'smoke') && w.some((l) => l.kind === 'flash')).length / ways.length).toBeGreaterThan(0.6);
      expect(mode.round).toBeGreaterThan(0);
    }
  }, 60000);

  it('im Match: Rauch und Blendgranate landen nacheinander am selben Platz, bei Finten fliegt etwas am falschen', () => {
    let exec = 0,
      together = 0,
      fakes = 0,
      lured = 0;
    // Drei unabhängige Matches je sechs volle Einkaufsrunden
    for (const [map, seed] of [
      ['frostline', 1],
      ['ironworks', 2],
      ['dustfront', 7],
    ] as const) {
      const { sim, mode } = match(map, seed);
      for (let r = 0; r < 6; r++) {
        for (const p of sim.players.values()) (p.money = 9000), (p.alive = false);
        mode.score = { 1: 1, 2: 1 };
        mode.startRound();
        expect(until(sim, 12, () => mode.phase === 'live')).toBe(true);
        const plan = mode.plan!;
        const land: { k: string; site: number; t: number }[] = [];
        const note = mode.pressure.note.bind(mode.pressure);
        mode.pressure.note = (site, at, kind) => (land.push({ k: kind, site, t: at }), note(site, at, kind));
        until(sim, 60, () => mode.phase !== 'live');
        const at = (k: string, s: number) => land.filter((l) => l.k === k && l.site === s);
        if (plan.kind === 'execute') {
          exec++;
          if (at('smoke', plan.site).some((s) => at('flash', plan.site).some((f) => f.t > s.t && f.t - s.t < 8))) together++;
        }
        if (plan.kind === 'fake') {
          fakes++;
          if (land.some((l) => l.site === plan.fakeSite)) lured++;
        }
      }
    }
    expect(exec).toBeGreaterThan(0);
    expect(fakes).toBeGreaterThan(0);
    expect(together).toBeGreaterThan(0);
    expect(lured).toBeGreaterThan(0);
  }, 120000);
});

describe('Teamspiel: Verteidiger', () => {
  it('Granaten am Platz zählen als Zeichen für einen Angriff und verfallen', () => {
    const p = new Pressure();
    p.note(1, 10, 'smoke');
    p.note(1, 11, 'flash');
    p.note(0, 11, 'smoke');
    expect(p.read(12)).toEqual({ site: 1, n: 2 });
    expect(p.last('flash', 1, 0)).toBe(11);
    expect(p.last('flash', 0, 0)).toBe(-1);
    expect(p.read(12 + Pressure.HOLD)).toEqual({ site: -1, n: 0 });
  });

  it('Bombe nicht mehr zu schaffen: Waffe retten – aber nicht mit Mensch im Team, ohne Gewehr oder in der letzten Runde', () => {
    const o = { left: 30, reach: 5, defuse: 5, mates: 3, foes: 5, gun: 2900, last: false, brave: false };
    expect(shouldSave(o)).toBe(true);
    expect(shouldSave({ ...o, foes: 4 })).toBe(false);
    expect(shouldSave({ ...o, brave: true })).toBe(false);
    expect(shouldSave({ ...o, gun: 0 })).toBe(false);
    expect(shouldSave({ ...o, last: true })).toBe(false);
    // Zeit reicht nicht mehr: auch Mutige gehen
    expect(shouldSave({ ...o, foes: 1, left: 9, brave: true })).toBe(true);
  });

  it('ein Verteidiger allein gegen vier behält sein Gewehr über die Explosion hinaus', () => {
    let kept = 0;
    for (const seed of [1, 2, 3, 4]) {
      const { sim, mode } = match('dustfront', seed);
      until(sim, 12, () => mode.phase === 'live');
      mode.score = { 1: 2, 2: 2 };
      const [a, ...rest] = bots(sim, 2);
      for (const p of rest) p.alive = false;
      giveWeapon(a.gun, 'm4');
      const site = sim.map.bombsites[0].zone;
      const pos = { x: (site.min.x + site.max.x) / 2, y: site.min.y, z: (site.min.z + site.max.z) / 2 };
      const carrier = [...sim.players.values()].find((p) => p.hasBomb);
      if (carrier) carrier.hasBomb = false;
      mode.bomb = { state: 2, pos, carrier: 0, timer: 25, site: 'A', defuser: 0, progress: 0 };
      mode.phase = 'planted';
      mode.phaseEnd = sim.time + 25;
      until(sim, 28, () => mode.phase !== 'planted');
      if (a.alive && a.gun.slots[1]?.id === 'm4') kept++;
      expect((a.brain as BotBrain).thrown.filter((t) => t.kind === 'smoke' && Math.hypot(t.target.x - pos.x, t.target.z - pos.z) < 1).length).toBeLessThanOrEqual(1);
    }
    expect(kept).toBeGreaterThanOrEqual(2);
  }, 60000);

  it('jeder ausgeschaltete Angreifer bringt allen Verteidigern etwas Geld', () => {
    const { sim, mode } = match('dustfront', 3);
    until(sim, 12, () => mode.phase === 'live');
    const [k, m] = bots(sim, 2),
      v = bots(sim, 1)[0];
    const before = [k.money, m.money];
    mode.onKill(k, v);
    expect(m.money - before[1]).toBe(50);
    expect(k.money - before[0]).toBeGreaterThan(300);
    // umgekehrt nicht
    const a = bots(sim, 1).map((p) => p.money);
    mode.onKill(bots(sim, 1)[1], m);
    expect(bots(sim, 1)[2].money).toBe(a[2]);
  });
});
