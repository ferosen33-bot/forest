import { describe, expect, it } from 'vitest';
import { type BombMode, BTN, Simulation } from '../src';

/** Bot-gegen-Bot-Match laufen lassen und Ereignisse sammeln (deterministisch über den Seed). */
function runBots(mapId: string, seed: number, rounds: number) {
  const sim = new Simulation({ mode: 'casual', mapId, seed, botSkill: 0.55, skipWarmup: true });
  for (let i = 0; i < 10; i++) sim.addBot(i % 2 ? 1 : 2);
  const kills: { aTeam: number; vTeam: number; hs: boolean; w: string }[] = [];
  const results: { winner: number; reason: string }[] = [];
  let ended = 0;
  let carrierAtLive = 0;
  let phase = '';
  for (let t = 0; t < 64 * 60 * 15 && ended < rounds; t++) {
    sim.step();
    for (const e of sim.takeEvents()) {
      if (e.e === 'kill') kills.push({ aTeam: sim.players.get(e.a)?.team ?? 0, vTeam: sim.players.get(e.v)?.team ?? 0, hs: !!e.hs, w: e.w });
      // Die letzte Runde eines Matches meldet sich als „matchend“ (nach einem 8:0 schon nach acht Runden)
      if (e.e === 'round' && (e.phase === 'roundend' || e.phase === 'matchend')) {
        ended++;
        results.push({ winner: e.winner ?? 0, reason: e.reason ?? '' });
      }
    }
    const ph = sim.mode.roundInfo(null).phase;
    if (ph === 'live' && phase !== 'live' && [...sim.players.values()].some((p) => p.hasBomb)) carrierAtLive++;
    phase = ph;
  }
  return { kills, ended, carrierAtLive, results };
}

describe('Bots: Spielablauf', () => {
  it('Bombe wird auch vergeben, wenn alle Angreifer erst nach Matchbeginn beitreten', () => {
    const r = runBots('dustfront', 3, 2);
    expect(r.ended).toBe(2);
    expect(r.carrierAtLive).toBe(2);
  });

  it('Angreifer-Bots verlassen den Explosionsradius ihrer gelegten Bombe', () => {
    let ownBombDeaths = 0;
    let rounds = 0;
    for (const seed of [3, 11]) {
      const r = runBots('dustfront', seed, 4);
      rounds += r.ended;
      ownBombDeaths += r.kills.filter((k) => k.w === 'bomb' && k.vTeam === 1).length;
    }
    expect(rounds).toBe(8);
    expect(ownBombDeaths).toBe(0);
  });

  it('Bots zielen meist auf den Oberkörper: Kopfschussanteil unter 45 %, beide Teams treffen', () => {
    const all: { aTeam: number; hs: boolean; w: string }[] = [];
    for (const map of ['dustfront', 'ironworks']) all.push(...runBots(map, 7, 4).kills.filter((k) => k.w !== 'bomb'));
    expect(all.length).toBeGreaterThan(20);
    const hs = all.filter((k) => k.hs).length / all.length;
    expect(hs).toBeLessThan(0.45);
    expect(all.some((k) => k.aTeam === 1)).toBe(true);
    expect(all.some((k) => k.aTeam === 2)).toBe(true);
  }, 120000);
});

describe('Bots: Bewegung', () => {
  it.each(['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium'])('%s: Bots springen nicht grundlos und bleiben nicht an Kanten hängen', (mapId) => {
    const sim = new Simulation({ mode: 'casual', mapId, seed: 3, botSkill: 0.55, skipWarmup: true });
    for (let i = 0; i < 10; i++) sim.addBot(i % 2 ? 1 : 2);
    const keys = new Map<number, number>();
    let jumps = 0;
    const process = sim.processCmd.bind(sim);
    sim.processCmd = (p, cmd) => {
      keys.set(p.id, cmd.buttons);
      if (cmd.buttons & BTN.JUMP) jumps++;
      process(p, cmd);
    };
    const run = new Map<number, number>();
    let stalled = 0,
      alive = 0;
    for (let t = 0; t < 64 * 120; t++) {
      sim.step();
      for (const p of sim.players.values()) {
        if (!p.alive || !sim.mode.canMove(p)) {
          run.set(p.id, 0);
          continue;
        }
        alive++;
        const pushes = (keys.get(p.id) ?? 0) & (BTN.FORWARD | BTN.BACK | BTN.LEFT | BTN.RIGHT) && Math.hypot(p.move.vel.x, p.move.vel.z) < 0.4;
        const n = pushes ? (run.get(p.id) ?? 0) + 1 : 0;
        run.set(p.id, n);
        if (n > 16) stalled++; // drückt seit über einer Viertelsekunde, ohne voranzukommen
      }
    }
    // Früher sprangen alle zehn Bots beim Rundenstart gleichzeitig und danach gut zweimal je Minute (über 20 Sprünge in dieser Zeit)
    expect(jumps).toBeLessThanOrEqual(3);
    expect(stalled / 64 / (alive / 64 / 60)).toBeLessThan(1);
  });
});

describe('Bots: Seitenbalance', () => {
  it('Angreifer gewinnen nicht fast alles; Verteidiger halten und holen gelegte Plätze gemeinsam zurück', () => {
    const res: { winner: number; reason: string }[] = [];
    // Je Map zwei Matches: Bei nur 24 Runden entscheidet oft der Zufall eines einzelnen Matches (Geldvorsprung) über die Grenze
    for (const map of ['dustfront', 'ironworks', 'frostline']) for (const seed of [11, 12]) res.push(...runBots(map, seed, 8).results);
    expect(res.length).toBe(48);
    const att = res.filter((r) => r.winner === 1).length / res.length;
    // vorher (gemessen): 79–100 % je Map; Ziel ist eine offene Seite, keine exakte Quote
    expect(att).toBeGreaterThan(0.25);
    expect(att).toBeLessThan(0.75);
    expect(res.filter((r) => r.reason === 'Bombe entschärft').length).toBeGreaterThan(0);
  }, 180000);
});

describe('Bots: Granaten', () => {
  it('Wurfplanung trifft das Ziel mit der echten Granatenphysik', async () => {
    const { planThrow, simulateThrow } = await import('../src/sim/botNades');
    const { getMap, CollisionWorld } = await import('../src');
    const map = getMap('dustfront');
    const world = new CollisionWorld(map);
    const sp = map.spawns[1][0].pos;
    const eye = { x: sp.x, y: sp.y + 1.62, z: sp.z };
    let found = 0;
    for (const [dx, dz] of [[0, -14], [12, 0], [-10, 8], [6, 16]]) {
      const target = { x: sp.x + dx, y: sp.y, z: sp.z + dz };
      const plan = planThrow(world, eye, target, 'smoke', 3.5);
      if (!plan) continue;
      found++;
      // deterministisch: dieselbe Simulation landet am selben Punkt
      const again = simulateThrow(world, eye, 'smoke', plan.yaw, plan.pitch, plan.lob);
      expect(Math.hypot(again.x - plan.land.x, again.z - plan.land.z)).toBeLessThan(1e-9);
      expect(Math.hypot(plan.land.x - target.x, plan.land.z - target.z)).toBeLessThanOrEqual(3.5);
    }
    expect(found).toBeGreaterThan(0);
  });

  it('Bots werfen im Match alle vier Granatenarten, ohne das eigene Team zu treffen', async () => {
    const { BotBrain } = await import('../src/sim/bots');
    let ended = 0;
    const detonated: Record<string, number> = {};
    let fragTick = -1,
      fragTeam = 0,
      ownFragDmg = 0,
      enemyFragDmg = 0,
      ownFire = 0,
      enemyFire = 0;
    // unabhängige Matches, bis die Stichprobe reicht: ein einzelner Verlauf enthält nicht sicher jede Granatenart mit Treffer
    for (const seed of [7, 3, 5, 9, 11, 12]) {
    if (ended >= 20 && enemyFire && enemyFragDmg && ['smoke', 'flash', 'frag', 'fire'].every((k) => detonated[k])) break;
    const sim = new Simulation({ mode: 'competitive', mapId: 'ironworks', seed, botSkill: 0.6, skipWarmup: true });
    for (let i = 0; i < 10; i++) sim.addBot(i % 2 ? 1 : 2);
    const until = ended + 5;
    fragTick = -1;
    for (let t = 0; t < 64 * 60 * 15 && ended < until; t++) {
      const prev = sim.grenades.map((g) => ({ kind: g.kind, team: g.team, x: g.pos.x, z: g.pos.z }));
      sim.step();
      for (const e of sim.takeEvents()) {
        if (e.e === 'round' && e.phase === 'roundend') ended++;
        if (e.e === 'nade') {
          detonated[e.k] = (detonated[e.k] ?? 0) + 1;
          if (e.k === 'frag') {
            const g = prev.filter((q) => q.kind === 'frag').sort((a, b) => Math.hypot(a.x - e.x, a.z - e.z) - Math.hypot(b.x - e.x, b.z - e.z))[0];
            fragTick = sim.tick;
            fragTeam = g?.team ?? 0;
          }
        }
        if (e.e === 'hit' && e.c === 4) sim.players.get(e.a)?.team === sim.players.get(e.v)?.team ? (ownFire += e.d) : (enemyFire += e.d);
        if (e.e === 'hit' && e.c === 2 && sim.tick === fragTick) {
          const v = sim.players.get(e.v);
          if (v) v.team === fragTeam ? (ownFragDmg += e.d) : (enemyFragDmg += e.d);
        }
      }
    }
    }
    expect(ended % 5).toBe(0);
    expect(detonated.smoke ?? 0).toBeGreaterThan(0);
    expect(detonated.flash ?? 0).toBeGreaterThan(0);
    expect(detonated.frag ?? 0).toBeGreaterThan(0);
    expect(detonated.fire ?? 0).toBeGreaterThan(0);
    // Feuer: der Werfer und (bei Eigenbeschuss) Mitspieler laufen nicht reihenweise hinein.
    // Gemessen über je 256 Runden: 1,0 Schaden je Runde am eigenen Team, ohne Ausweichen (`fireStep`) 11,6
    expect(enemyFire).toBeGreaterThan(0);
    expect(ownFire / ended).toBeLessThan(5);
    // Wettkampf mit Eigenbeschuss: eigene Splitter dürfen das eigene Team (inkl. Werfer) nicht nennenswert treffen
    // (bis 20 Schadenspunkte über alle Runden sind Streuung bei kleiner Stichprobe)
    expect(ownFragDmg).toBeLessThanOrEqual(Math.max(20, enemyFragDmg * 0.25));
    expect(BotBrain.useGrenades).toBe(true);
  }, 120000);

  it('Angriffsplatz je Match neu ausgelost: beide Plätze gleich oft, kein fester Ablauf nach Rundennummer', () => {
    const plans = new Set<string>();
    let b = 0,
      n = 0;
    const sim = (seed: number) => new Simulation({ mode: 'casual', mapId: 'dustfront', seed, skipWarmup: true }).mode as BombMode;
    for (let seed = 1; seed <= 40; seed++) {
      const mode = sim(seed);
      let plan = '';
      for (mode.round = 1; mode.round <= 14; mode.round++) {
        plan += mode.attackSite();
        b += mode.attackSite();
        n++;
      }
      plans.add(plan);
    }
    expect(plans.size).toBeGreaterThan(38);
    expect(b / n).toBeGreaterThan(0.42);
    expect(b / n).toBeLessThan(0.58);
  });
});
