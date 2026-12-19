import { describe, expect, it } from 'vitest';
import { BombMode, Simulation, type SimEvent, type SimPlayer, type Simulation as Sim } from '@strike/shared';
import { AIM, AimMonitor } from '../src/anticheat';
import { eventVisibleTo } from '../src/rooms/MatchRoom';

/** Minimal-Simulation für die Aim-Analyse: zwei Spieler, steuerbare Sichtbarkeit und Zeit. */
function fake() {
  const mk = (id: number, team: 1 | 2): SimPlayer => ({ id, team, alive: true, bot: false, name: `P${id}`, userId: `u${id}`, yaw: 0, pitch: 0 }) as unknown as SimPlayer;
  const a = mk(1, 1);
  const v = mk(2, 2);
  const players = new Map<number, SimPlayer>([
    [1, a],
    [2, v],
  ]);
  let sees = false;
  const sim = {
    players,
    time: 0,
    vis: { seesDirectly: () => sees, allows: () => sees },
    // Schütze bei (0, 0, 0) mit Blick nach −z, Gegner 10 m davor; Wände gibt es keine
    eyePos: (p: SimPlayer) => (p.id === 1 ? { x: 0, y: 1.6, z: 0 } : { x: 0, y: 1.6, z: -10 }),
    world: { lineOfSight: () => true },
  } as unknown as Sim;
  const mon = new AimMonitor(sim);
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) {
      (sim as { time: number }).time += 1 / 64;
      mon.sample();
    }
  };
  return {
    a,
    v,
    sim,
    mon,
    tick,
    setSees: (x: boolean) => (sees = x),
  };
}

/**
 * Simuliert Gefechte: Gegner taucht auf, nach `reaction` s trifft der Schütze (Kopf mit Wahrscheinlichkeit hs).
 * `snap` = Maus ruhig, dann in 3 Ticks 25° auf das Ziel.
 */
function duels(n: number, o: { reaction: number; hs: number; snap: boolean }) {
  const f = fake();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    f.setSees(false);
    f.a.yaw = o.snap ? (-25 * Math.PI) / 180 : 0;
    f.tick(60); // nicht sichtbar → Sichtphase endet; Maus ruht
    f.setSees(true);
    const steps = Math.max(1, Math.round(o.reaction * 64));
    for (let k = 0; k < steps; k++) {
      // Mensch: ständig kleine Korrekturen; Snap: still, dann 3 große Schritte direkt vor dem Schuss
      if (o.snap) f.a.yaw += k >= steps - 3 ? (25 * Math.PI) / 180 / 3 : 0;
      else f.a.yaw += ((rnd() - 0.3) * 4 * Math.PI) / 180;
      f.tick();
    }
    f.mon.onHit(f.a, f.v, rnd() < o.hs ? 'head' : 'chest', true, 'ak');
  }
  return f.mon.report(1)!;
}

describe('Aim-Analyse', () => {
  it('menschliche Werte (Reaktion ~250 ms, 40 % Kopf) werden nicht markiert', () => {
    const r = duels(30, { reaction: 0.25, hs: 0.4, snap: false });
    expect(r.reactionMedianMs).toBeGreaterThan(200);
    expect(r.score).toBeLessThan(AIM.flagScore);
  });

  it('Aimbot-artige Werte (Reaktion ~60 ms, 95 % Kopf, Snaps) werden markiert', () => {
    const r = duels(30, { reaction: 0.06, hs: 0.95, snap: true });
    expect(r.reactionMedianMs).toBeLessThan(100);
    expect(r.hsRate).toBeGreaterThan(0.85);
    expect(r.snapRate).toBeGreaterThan(0.8);
    expect(r.score).toBeGreaterThanOrEqual(AIM.flagScore);
  });

  it('zu wenige Daten → kein Urteil', () => {
    const r = duels(4, { reaction: 0.05, hs: 1, snap: true });
    expect(r.hsRate).toBeNull();
    expect(r.score).toBe(0);
  });

  it('Granaten, Messer und Teamtreffer zählen nicht; Bots werden nicht erfasst', () => {
    const f = fake();
    f.mon.onHit(f.a, f.v, 'head', true, 'frag');
    f.mon.onHit(f.a, f.v, 'head', true, 'knife');
    expect(f.mon.report(1)).toBeNull();
    (f.a as { bot: boolean }).bot = true;
    f.mon.onHit(f.a, f.v, 'head', true, 'ak');
    expect(f.mon.report(1)).toBeNull();
  });

  it('Bot-Match mit Sichtbarkeitsfilter: Bots (menschenähnlich eingestellt) erreichen die Schwelle nicht', () => {
    const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', skipWarmup: true, visibilityFilter: true, seed: 11 });
    for (let i = 0; i < 5; i++) sim.addBot(1);
    for (let i = 0; i < 5; i++) sim.addBot(2);
    (sim.mode as BombMode).startMatch();
    // Für diese Messung Bots wie Menschen erfassen. Bots steuern sich über p.bot – daher nur während
    // der Erfassung kurz umschalten.
    const mon = new AimMonitor(sim);
    const asHuman = <T,>(fn: () => T) => {
      for (const p of sim.players.values()) (p as { bot: boolean }).bot = false;
      try {
        return fn();
      } finally {
        for (const p of sim.players.values()) (p as { bot: boolean }).bot = true;
      }
    };
    sim.onPlayerHit = (a, v, r, k, w) => asHuman(() => mon.onHit(a, v, r, k, w));
    for (let i = 0; i < 64 * 60 * 6; i++) {
      sim.step();
      if (i % 2 === 0) {
        sim.takeEvents();
        sim.sharedSnapshot();
      }
      asHuman(() => mon.sample());
    }
    const reps = asHuman(() => mon.reports());
    const pooled = mon.pooledReport()!;
    const max = Math.max(...reps.map((r) => r.score));
    console.log(
      `Bot-Match 6 min: ${pooled.kills} Kills, zusammengefasst: Kopf ${((pooled.hsRate ?? 0) * 100).toFixed(0)} %, Reaktion (Median) ${pooled.reactionMedianMs} ms aus ${pooled.samples.reactions}, Snap ${((pooled.snapRate ?? 0) * 100).toFixed(0)} %, blind ${((pooled.blindRate ?? 0) * 100).toFixed(0)} % → Wert ${pooled.score}; max. je Bot ${max}`,
    );
    expect(pooled.kills).toBeGreaterThan(15);
    expect(pooled.samples.reactions).toBeGreaterThan(8);
    // Auch zusammengefasst (genug Daten für alle Kennzahlen) bleiben die menschenähnlich eingestellten Bots unter der Schwelle
    expect(pooled.score).toBeLessThan(AIM.flagScore);
    expect(max).toBeLessThan(AIM.flagScore);
  }, 60000);
});

describe('Geräusch-Filter je Empfänger', () => {
  it('Schritte von Gegnern außerhalb der Hörweite werden nicht zugestellt', () => {
    const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', skipWarmup: true, visibilityFilter: true });
    const t = sim.addPlayer({ name: 'T', team: 1 });
    const c = sim.addPlayer({ name: 'C', team: 2 });
    const m = sim.addPlayer({ name: 'M', team: 1 });
    t.alive = c.alive = m.alive = true;
    t.move.pos = { x: 0, y: 0, z: 0 };
    c.move.pos = { x: 200, y: 0, z: 0 };
    sim.time += 5;
    sim.vis!.update();
    const step = (p: SimPlayer, x: number): SimEvent => ({ e: 'snd', s: 'step', x, y: 0, z: 0, p: p.id });
    expect(eventVisibleTo(step(c, 200), t, sim.players, sim.vis)).toBe(false);
    expect(eventVisibleTo(step(c, 20), t, sim.players, sim.vis)).toBe(true);
    // Mitspieler hört man immer, Bomben-Piepen ebenfalls; ohne Filter alles wie bisher
    expect(eventVisibleTo(step(m, 200), t, sim.players, sim.vis)).toBe(true);
    expect(eventVisibleTo({ e: 'snd', s: 'beep', x: 200, y: 0, z: 0 }, t, sim.players, sim.vis)).toBe(true);
    expect(eventVisibleTo(step(c, 200), t, sim.players, null)).toBe(true);
  });
});
