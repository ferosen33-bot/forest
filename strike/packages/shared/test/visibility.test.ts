import { describe, expect, it } from 'vitest';
import { BombMode, MapBuilder, MOVEMENT, Simulation, VisibilityFilter, type SimPlayer } from '../src';
import { CollisionWorld } from '../src/world/collision';
import { eyeHeight, newMoveState } from '../src/movement';

/**
 * Sucht eine Wand (in x-Richtung durchquert): hoch, breit genug in z, beide Seiten frei.
 * Die Ergebnis-Punkte a/c liegen links/rechts davon; b ist der Brush.
 */
function findWall(sim: Simulation) {
  for (const b of sim.map.brushes) {
    const sx = b.max.x - b.min.x,
      sz = b.max.z - b.min.z,
      sy = b.max.y - b.min.y;
    if (sx < 0.3 || sx > 14 || sz < 6 || sy < 3) continue;
    const y = b.min.y;
    const cz = (b.min.z + b.max.z) / 2;
    const a = { x: b.min.x - 2.5, y, z: cz };
    const c = { x: b.max.x + 2.5, y, z: cz };
    const eyeA = { ...a, y: y + 1.6 },
      eyeC = { ...c, y: y + 1.6 };
    if (!sim.world.lineOfSight(eyeA, { ...eyeA, x: eyeA.x - 8 }) || !sim.world.lineOfSight(eyeC, { ...eyeC, x: eyeC.x + 8 })) continue;
    // Boden unter beiden Punkten (kein Abgrund)
    if (!sim.world.raycast({ ...eyeA }, { x: 0, y: -1, z: 0 }, 2) || !sim.world.raycast({ ...eyeC }, { x: 0, y: -1, z: 0 }, 2)) continue;
    if (sim.world.lineOfSight(eyeA, eyeC)) continue;
    if (sim.world.lineOfSight({ ...eyeA, z: eyeA.z + 0.7 }, { ...eyeC, z: eyeC.z + 0.7 })) continue;
    if (sim.world.lineOfSight({ ...eyeA, z: eyeA.z - 0.7 }, { ...eyeC, z: eyeC.z - 0.7 })) continue;
    return { a, c, b };
  }
  throw new Error('keine passende Wand gefunden');
}

function setup() {
  const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', skipWarmup: true, visibilityFilter: true });
  const t = sim.addPlayer({ name: 'T', team: 1 });
  const c = sim.addPlayer({ name: 'C', team: 2 });
  (sim.mode as BombMode).startMatch();
  for (const p of [t, c]) {
    p.alive = true;
    p.move.vel = { x: 0, y: 0, z: 0 };
  }
  return { sim, t, c };
}

const place = (p: SimPlayer, v: { x: number; y: number; z: number }) => {
  p.move.pos = { ...v };
  p.move.vel = { x: 0, y: 0, z: 0 };
};

function snapIds(sim: Simulation, viewer: SimPlayer) {
  sim.takeEvents();
  const shared = sim.sharedSnapshot();
  return sim.snapshotFor(viewer.id, shared).pl.map((r) => r[0]);
}

describe('Sichtbarkeitsfilter (Anti-Wallhack)', () => {
  it('Gegner hinter einer Wand wird nicht übertragen, mit Sichtlinie schon', () => {
    const { sim, t, c } = setup();
    const w = findWall(sim);
    place(t, w.a);
    place(c, w.c);
    sim.time += 5; // Haltezeit aus vorherigen Ständen vermeiden
    expect(snapIds(sim, t)).not.toContain(c.id);
    expect(snapIds(sim, c)).not.toContain(t.id);
    // Eigene Position ist immer enthalten
    expect(snapIds(sim, t)).toContain(t.id);
    // c läuft um die Wand herum auf t's Seite
    place(c, { ...w.a, x: w.a.x - 6 });
    expect(sim.world.lineOfSight({ ...w.a, y: w.a.y + 1.6 }, { ...c.move.pos, y: c.move.pos.y + 1.6 })).toBe(true);
    expect(snapIds(sim, t)).toContain(c.id);
  });

  it('Haltezeit: nach Sichtverlust noch kurz übertragen, danach nicht mehr', () => {
    const { sim, t, c } = setup();
    const w = findWall(sim);
    place(t, w.a);
    place(c, { ...w.a, x: w.a.x - 6 });
    expect(snapIds(sim, t)).toContain(c.id);
    place(c, w.c);
    sim.time += 0.3;
    expect(snapIds(sim, t)).toContain(c.id);
    sim.time += 0.5;
    expect(snapIds(sim, t)).not.toContain(c.id);
  });

  it('Tote, Teammitglieder und hörbare Gegner werden übertragen', () => {
    const { sim, t, c } = setup();
    const w = findWall(sim);
    place(t, w.a);
    place(c, w.c);
    sim.time += 5;
    expect(snapIds(sim, t)).not.toContain(c.id);
    // Schritt-Geräusch von c in Hörweite → übertragen
    sim.events.push({ e: 'snd', s: 'step', x: c.move.pos.x, y: c.move.pos.y, z: c.move.pos.z, p: c.id });
    expect(snapIds(sim, t)).toContain(c.id);
    sim.time += 1;
    expect(snapIds(sim, t)).not.toContain(c.id);
    // Tote verraten nichts mehr → werden übertragen (Leiche)
    c.alive = false;
    expect(snapIds(sim, t)).toContain(c.id);
  });

  it('Vorlauf und Peek an einer freistehenden Testwand', () => {
    // Eigene kleine Testkarte: Boden + eine Wand (x 0..1, z −5..5, 4 m hoch)
    const mb = new MapBuilder({ id: 'vis-test', name: 'T', subtitle: '', mode: 'bomb', theme: 'industrial', half: 30 });
    mb.box(-30, -1, -30, 30, 0, 30, 'concrete');
    mb.box(0, 0, -5, 1, 4, 5, 'concrete');
    const world = new CollisionWorld(mb.def);
    const mk = (id: number, team: 1 | 2, x: number, z: number) => {
      const move = newMoveState({ x, y: 0, z });
      return { id, team, alive: true, move } as unknown as SimPlayer;
    };
    const t = mk(1, 1, -10, 6.5); // vor der Wand, seitlich mit freiem Blick an der Kante (z = 5) vorbei
    const c = mk(2, 2, 3, 4.2); // hinter der Wand, knapp innerhalb der Kante
    const players = new Map<number, SimPlayer>([
      [1, t],
      [2, c],
    ]);
    const vis = new VisibilityFilter({ players, world, time: 0 });
    const eye = (p: SimPlayer) => ({ x: p.move.pos.x, y: p.move.pos.y + eyeHeight(0), z: p.move.pos.z });
    expect(world.lineOfSight(eye(t), eye(c))).toBe(false);
    // Seitliche Zielpunkte (Schulter ragt über die Kante) bzw. Peek → schon jetzt übertragen
    expect(vis.canSee(t, c)).toBe(true);
    // Weiter hinter der Wand: verborgen …
    c.move.pos = { x: 3, y: 0, z: 3.3 };
    expect(vis.canSee(t, c)).toBe(false);
    // … außer er rennt gerade Richtung Kante (Vorlauf 0,25 s bei Laufgeschwindigkeit)
    c.move.vel = { x: 0, y: 0, z: MOVEMENT.runSpeed };
    expect(vis.canSee(t, c)).toBe(true);
    // Mitten hinter der Wand hilft auch der Vorlauf nicht
    c.move.pos = { x: 3, y: 0, z: -1 };
    c.move.vel = { x: 0, y: 0, z: 2 };
    expect(vis.canSee(t, c)).toBe(false);
    // Unter 4 m immer sichtbar
    c.move.pos = { x: 2, y: 0, z: 0 };
    t.move.pos = { x: -1.5, y: 0, z: 0 };
    expect(vis.canSee(t, c)).toBe(true);
  });

  it('Bombe: Verteidiger ohne Sicht auf den Träger erfahren weder Träger noch Lage', () => {
    const { sim, t, c } = setup();
    const w = findWall(sim);
    const mode = sim.mode as BombMode;
    t.hasBomb = true;
    mode.bomb.state = 0;
    mode.bomb.carrier = t.id;
    place(t, w.a);
    place(c, w.c);
    sim.time += 5;
    sim.takeEvents();
    const shared = sim.sharedSnapshot();
    const forC = sim.snapshotFor(c.id, shared).r.bomb!;
    expect(forC.h).toBe(1);
    expect(forC.carrier).toBe(0);
    expect([forC.x, forC.z]).toEqual([0, 0]);
    // Angreifer sehen ihren Träger natürlich
    expect(sim.snapshotFor(t.id, shared).r.bomb!.carrier).toBe(t.id);
    // Bombe liegt hinter der Wand → für Verteidiger verborgen; liegt sie im Blick → sichtbar
    mode.bomb.state = 1;
    mode.bomb.carrier = 0;
    t.hasBomb = false;
    mode.bomb.pos = { ...w.a };
    sim.tick++;
    expect(sim.snapshotFor(c.id, sim.sharedSnapshot()).r.bomb!.h).toBe(1);
    mode.bomb.pos = { ...w.c, x: w.c.x + 3 };
    sim.tick++;
    sim.time += 1;
    expect(sim.snapshotFor(c.id, sim.sharedSnapshot()).r.bomb!.h).toBeUndefined();
  });

  it('ohne Option (Offline/Client) bleibt alles wie bisher', () => {
    const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', skipWarmup: true });
    expect(sim.vis).toBeNull();
  });

  it('Rechenaufwand 5 gegen 5 je Snapshot (Messung)', () => {
    const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', skipWarmup: true, visibilityFilter: true, seed: 3 });
    for (let i = 0; i < 5; i++) sim.addBot(1);
    for (let i = 0; i < 5; i++) sim.addBot(2);
    (sim.mode as BombMode).startMatch();
    // Bots einige Sekunden laufen lassen, damit sie sich verteilen
    for (let i = 0; i < 64 * 20; i++) sim.step();
    const n = 200;
    const t0 = performance.now();
    let rays = 0;
    for (let i = 0; i < n; i++) {
      sim.time += 1; // Haltezeit ausschalten → volle Prüfung
      sim.vis!.update();
      rays += sim.vis!.rays;
    }
    const ms = (performance.now() - t0) / n;
    console.log(`Sichtbarkeit 5v5: ${ms.toFixed(3)} ms je Snapshot, ${(rays / n).toFixed(0)} Sichtlinien`);
    // 32 Snapshots/s: deutlich unter 1 ms halten (Tick-Budget 15,6 ms)
    expect(ms).toBeLessThan(2);
  });
});
