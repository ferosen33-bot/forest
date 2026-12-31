import { describe, expect, it } from 'vitest';
import { CollisionWorld, GROUND, horizontalSpeed, MapBuilder, MAX_SLOPE, MOVEMENT, Terrain, worldBounds, type RayHit, type TerrainDef } from '../src';
import { grounded, input, run } from './helpers';

/** Gelände 80 × 80 m ab (−100, −40): Mulde, sanfter Hügel, Steilwand bei x = −40 */
function land(f: (x: number, z: number) => number, cell = 1): TerrainDef {
  const nx = 80 / cell + 1,
    nz = 80 / cell + 1,
    h = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h[j * nx + i] = f(-100 + i * cell, -40 + j * cell);
  return { x0: -100, z0: -40, nx, nz, cell, h, ground: new Uint8Array(nx * nz).fill(GROUND.grass) };
}
const hills = land((x, z) => 6 * Math.exp(-((x + 70) ** 2 + z ** 2) / 220) + 0.3 * Math.sin(x * 0.6) * Math.cos(z * 0.5));
const world = (terrain: TerrainDef, brushes?: (b: MapBuilder) => void) => {
  const b = new MapBuilder({ id: 't', name: 't', subtitle: '', mode: 'training', theme: 'training', half: 20 });
  b.box(-20, -1, -20, 20, 0, 20, 'concrete');
  brushes?.(b);
  b.def.terrain = terrain;
  return new CollisionWorld(b.def);
};
const WEST = Math.PI / 2;
const EAST = -Math.PI / 2;
const dir = (x: number, y: number, z: number) => {
  const l = Math.hypot(x, y, z);
  return { x: x / l, y: y / l, z: z / l };
};

describe('Gelände', () => {
  it('zählt zur Kartenfläche', () => {
    const b = worldBounds({ bounds: { min: { x: -20, y: -5, z: -20 }, max: { x: 20, y: 10, z: 20 } }, terrain: hills });
    expect([b.min.x, b.min.z, b.max.x, b.max.z]).toEqual([-100, -40, 20, 40]);
  });

  it('Höhe und Neigung stimmen mit den gezeichneten Dreiecken überein', () => {
    const t = new Terrain(hills);
    const at = (i: number, j: number) => hills.h[j * hills.nx + i];
    expect(t.height(-90, -30)).toBeCloseTo(at(10, 10), 5);
    expect(t.height(-89.75, -29.75)).toBeCloseTo(at(10, 10) * 0.5 + at(11, 10) * 0.25 + at(10, 11) * 0.25, 5);
    expect(t.height(-89.25, -29.25)).toBeCloseTo(at(11, 11) * 0.5 + at(11, 10) * 0.25 + at(10, 11) * 0.25, 5);
    expect(t.height(-101, 0)).toBe(-Infinity);
    const n = t.normal(-60.3, 7.2, { x: 0, y: 0, z: 0 });
    const e = 0.05;
    expect(n.x / n.y).toBeCloseTo(-(t.height(-60.3 + e, 7.2) - t.height(-60.3, 7.2)) / e, 3);
    expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 6);
  });

  it('läuft ruckfrei über den Hügel: volles Tempo, Füße immer auf dem Boden', () => {
    const w = world(hills),
      t = w.terrain!;
    const s = grounded(w, -96, 0.3, t.height(-96, 0.3));
    let slow = 0,
      off = 0,
      jump = 0,
      y = s.pos.y,
      top = -Infinity;
    for (let i = 0; i < 64 * 9; i++) {
      run(w, s, input({ forward: 1, yaw: EAST }), 1);
      if (s.pos.x > -23) break;
      if (i > 40 && horizontalSpeed(s) < MOVEMENT.runSpeed * 0.97) slow++;
      if (!s.onGround || Math.abs(s.pos.y - t.height(s.pos.x, s.pos.z)) > 1e-3) off++;
      jump = Math.max(jump, Math.abs(s.pos.y - y));
      y = s.pos.y;
      top = Math.max(top, y);
    }
    expect(s.pos.x).toBeGreaterThan(-60);
    expect(top).toBeGreaterThan(5.5);
    expect(slow).toBe(0);
    expect(off).toBe(0);
    expect(jump).toBeLessThan(0.1);
  });

  it('geht schräg am Hang entlang, ohne hängen zu bleiben', () => {
    const w = world(hills),
      t = w.terrain!;
    for (const yaw of [0.4, 1.1, 2.3, 3.7, 5.2]) {
      const s = grounded(w, -70, 0, t.height(-70, 0));
      run(w, s, input({ forward: 1, yaw }), 96);
      expect(horizontalSpeed(s)).toBeGreaterThan(MOVEMENT.runSpeed * 0.97);
      expect(s.pos.y).toBeCloseTo(t.height(s.pos.x, s.pos.z), 3);
    }
  });

  it('steile Wände halten auf – auch bei ganz langsamem Drücken', () => {
    const steep = land((x) => Math.max(0, Math.min(12, (-60 - x) * (MAX_SLOPE * 2.5))));
    const w = world(steep);
    for (const walk of [false, true]) {
      const s = grounded(w, -55, 0, 0);
      run(w, s, input({ forward: 1, yaw: WEST, walk, speedScale: walk ? 0.3 : 1 }), 64 * 8);
      expect(s.pos.y).toBeLessThan(0.3);
      expect(s.pos.x).toBeGreaterThan(-60.2);
    }
    // am Fuß der Wand entlang geht es weiter
    const s = grounded(w, -59.5, 0, 0);
    run(w, s, input({ forward: 1, side: 1, yaw: WEST }), 64);
    expect(s.pos.z).toBeLessThan(-1.5);
  });

  it('Sprung und Landung am Hang: kein Durchfallen, das Tempo bleibt', () => {
    const w = world(hills),
      t = w.terrain!;
    const s = grounded(w, -85, 0, t.height(-85, 0));
    let landed = 0,
      min = Infinity;
    for (let i = 0; i < 64 * 3; i++) {
      const [ev] = run(w, s, input({ forward: 1, yaw: EAST, jump: i % 50 === 20 }), 1);
      if (ev.landed) {
        landed++;
        min = Math.min(min, horizontalSpeed(s));
      }
      expect(s.pos.y).toBeGreaterThan(t.height(s.pos.x, s.pos.z) - 1e-3);
    }
    expect(landed).toBeGreaterThanOrEqual(3);
    expect(min).toBeGreaterThan(MOVEMENT.runSpeed * 0.6);
  });

  it('Übergang auf gebaute Fläche: Steg über dem Hang trägt', () => {
    const w = world(land((x) => (x + 40) * 0.1 - 2.5), (b) => b.box(-45, 0.1, -2, -20, 0.3, 2, 'wood'));
    const s = grounded(w, -21, 0, 0.3);
    run(w, s, input({ forward: 1, yaw: WEST }), 64 * 3);
    expect(s.pos.x).toBeLessThan(-30);
    expect(s.pos.y).toBeCloseTo(0.3, 3);
  });

  it('Strahlen treffen genau die Oberfläche, mit Untergrund und Neigung', () => {
    const w = world(hills),
      t = w.terrain!;
    let hits = 0;
    for (let k = 0; k < 400; k++) {
      const a = k * 2.399963,
        o = { x: -60 + 18 * Math.cos(a), y: 9 + (k % 5), z: 15 * Math.sin(a) },
        d = dir(Math.sin(k * 1.7), -0.12 - (k % 7) * 0.13, Math.cos(k * 2.1));
      const h = w.raycast(o, d, 200);
      // Vergleich: in kleinen Schritten gesucht
      let ref = Infinity;
      for (let q = 0; q < 200; q += 0.02) {
        const y = t.height(o.x + d.x * q, o.z + d.z * q);
        if (o.y + d.y * q < y) {
          ref = q;
          break;
        }
      }
      if (!h || h.solid >= 0) {
        expect(ref).toBe(Infinity);
        continue;
      }
      hits++;
      expect(Math.abs(h.t - ref)).toBeLessThan(0.08);
      expect(o.y + d.y * h.t).toBeCloseTo(t.height(o.x + d.x * h.t, o.z + d.z * h.t), 3);
      expect(h.mat).toBe('forest');
      expect(h.nx * d.x + h.ny * d.y + h.nz * d.z).toBeLessThan(0);
    }
    expect(hits).toBeGreaterThan(200);
  });

  it('Hügel versperrt die Sicht, darüber ist frei; Brushes davor gehen vor', () => {
    const w = world(hills, (b) => b.box(-60, 8, -1, -59, 12, 1, 'metal'));
    expect(w.lineOfSight({ x: -95, y: 2, z: 0 }, { x: -45, y: 2, z: 0 })).toBe(false);
    expect(w.lineOfSight({ x: -95, y: 7, z: 5 }, { x: -45, y: 7, z: 5 })).toBe(true);
    const h = w.raycast({ x: -59.5, y: 20, z: 0 }, { x: 0, y: -1, z: 0 }, 50) as RayHit;
    expect(h.mat).toBe('metal');
    expect(w.raycastAll({ x: -59.5, y: 20, z: 0 }, { x: 0, y: -1, z: 0 }, 50).map((q) => q.mat)).toEqual(['metal', 'forest']);
  });

  it('Kugeln (Granaten, Ball, Leichen) sinken nicht ein', () => {
    const w = world(hills),
      t = w.terrain!,
      n = { x: 0, y: 0, z: 0 };
    const p = { x: -66, y: t.height(-66, 3) - 0.1, z: 3 };
    expect(w.pushSphere(p, 0.12, n)).toBe(true);
    expect(p.y).toBeGreaterThan(t.height(p.x, p.z) + 0.08);
    expect(n.y).toBeGreaterThan(0.5);
  });
});
