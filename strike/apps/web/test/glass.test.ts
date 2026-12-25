import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CollisionWorld, getMap, type MapDef } from '@strike/shared';
import { fracture, MapGlass, planeOf, polyArea, type PanePlane } from '../src/game/render/glass';
import { facadeGeometry, type FacadePane } from '../src/game/render/facades';

const front: PanePlane = { o: new THREE.Vector3(0, 1, 0), u: new THREE.Vector3(1, 0, 0), n: new THREE.Vector3(0, 0, 1), w: 2, h: 1.5 };
const ground: MapDef = { ...getMap('training'), panes: undefined };
const make = (map: MapDef, facades: FacadePane[], fronts: PanePlane[] = []) => {
  const log: { broken: boolean; size: number }[] = [];
  const world = new CollisionWorld(map);
  const g = new MapGlass(map, facades, fronts, world, { hit: (_a, _n, broken, size) => log.push({ broken, size }) }, 'high');
  return { g, log, world };
};
const attrOf = (g: MapGlass) => (g.group.getObjectByName('panes') as THREE.Mesh).geometry.getAttribute('pane');

describe('Bruchstücke', () => {
  it('decken die ganze Scheibe lückenlos ab, egal wo die Kugel trifft', () => {
    for (const [w, h] of [[1.8, 1.25], [2, 3], [0.6, 1.2]])
      for (const [u, v] of [[0.5, 0.5], [0.02, 0.02], [0.97, 0.4]])
        for (const coarse of [false, true]) {
          const parts = fracture(w, h, u * w, v * h, 7, coarse);
          const area = parts.reduce((s, p) => s + polyArea(p), 0);
          expect(area).toBeCloseTo(w * h, 2);
          for (const p of parts) for (const [x, y] of p) expect(x >= -1e-6 && x <= w + 1e-6 && y >= -1e-6 && y <= h + 1e-6).toBe(true);
          expect(parts.length).toBeGreaterThan(coarse ? 10 : 25);
          expect(parts.length).toBeLessThan(220);
        }
  });

  it('kleine Stücke am Einschlag, große am Rand', () => {
    const near: number[] = [],
      far: number[] = [];
    for (const p of fracture(2, 2, 1, 1, 3)) {
      const c = p.reduce(([x, y], q) => [x + q[0] / p.length, y + q[1] / p.length], [0, 0]);
      (Math.hypot(c[0] - 1, c[1] - 1) < 0.25 ? near : far).push(polyArea(p));
    }
    const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
    expect(avg(far)).toBeGreaterThan(avg(near) * 4);
  });
});

describe('Scheiben mit Spielregeln', () => {
  const map = getMap('frostline');
  const i = map.panes!.findIndex((z) => z.min.y < 1);
  const p = planeOf(map.panes![i]);
  const at = p.o.clone().addScaledVector(p.u, p.w / 2).add(new THREE.Vector3(0, 1, 0));
  const ev = (s: 1 | 2) => ({ e: 'glass' as const, i, s, x: at.x, y: at.y, z: at.z, d: [p.n.x, 0, p.n.z] as [number, number, number] });

  it('Riss, Bruch mit Scherben am Boden, neue Runde', () => {
    const { g, log } = make(map, []);
    g.event(ev(1), 1);
    expect(attrOf(g).getX(i * 4)).toBe(1);
    g.event(ev(2), 2);
    expect(attrOf(g).getX(i * 4)).toBe(2);
    expect(log.map((l) => l.broken)).toEqual([false, true]);
    // doppelte Meldung wirft keine zweiten Scherben
    g.event(ev(2), 2.1);
    expect(log.length).toBe(2);
    g.update(3);
    const land = at.clone().addScaledVector(p.n, 0.6);
    expect(g.underfoot({ x: land.x, y: 0, z: land.z }, 4)).toBe(true);
    expect(g.underfoot({ x: land.x + 8, y: 0, z: land.z }, 4)).toBe(false);
    g.reset();
    g.sync(undefined, 10);
    expect(attrOf(g).getX(i * 4)).toBe(0);
    expect(g.underfoot({ x: land.x, y: 0, z: land.z }, 11)).toBe(false);
    // danach kann sie wieder brechen
    g.event(ev(2), 12);
    expect(log.length).toBe(3);
  });

  it('eine Meldung vor ihrem Snapshot wird nicht zurückgenommen; Beitritt mitten in der Runde zeigt offene Fenster', () => {
    const { g } = make(map, []);
    g.event(ev(2), 5);
    g.sync(undefined, 5.05);
    expect(g.state[i]).toBe(2);
    const late = make(map, []);
    late.g.sync('0'.repeat(i) + '2', 1);
    expect(late.g.state[i]).toBe(2);
    expect(attrOf(late.g).getX(i * 4)).toBe(2);
    expect(late.log).toEqual([]);
  });
});

describe('Fenster der Hauswände', () => {
  it('erster Treffer reißt, zweiter bricht, danach geht es ins Zimmer; daneben bleibt es Putz', () => {
    const { g, log } = make(ground, [], [front]);
    const n = { x: 0, y: 0, z: 1 };
    const hit = (x: number, y: number, z = 0) => g.wallHit({ x, y, z }, n, 1);
    expect(hit(1, 0.5)).toBe(false);
    expect(hit(2.2, 1.5)).toBe(false);
    expect(hit(1, 1.5, 0.4)).toBe(false);
    expect(g.wallHit({ x: 1, y: 1.5, z: 0 }, { x: 0, y: 0, z: -1 }, 1)).toBe(false);
    expect([hit(1, 1.5), hit(1.1, 1.6), hit(1, 1.5)]).toEqual([true, true, true]);
    expect(log.map((l) => l.broken)).toEqual([false, true]);
    expect(attrOf(g).getX(0)).toBe(2);
    g.reset();
    expect(attrOf(g).getX(0)).toBe(0);
    expect(hit(1, 1.5)).toBe(true);
    expect(log.length).toBe(3);
  });

  it('Druckwelle: verteilt auf mehrere Bilder, nur in Reichweite und mit Sicht', () => {
    const row = Array.from({ length: 12 }, (_, k): PanePlane => ({ ...front, o: new THREE.Vector3(k * 2.1 - 12, 1, 0) }));
    const { g, log } = make(ground, [], row);
    g.blast({ x: -11, y: 1.5, z: 1.5 }, 7, () => 1);
    expect(log.length).toBe(0);
    g.update(1);
    expect(log.length).toBeGreaterThan(0);
    expect(log.length).toBeLessThanOrEqual(3);
    for (let k = 0; k < 10; k++) g.update(1);
    expect(log.length).toBeGreaterThanOrEqual(3);
    expect(log.length).toBeLessThan(6);
  });

  it.each(['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium'])('%s: Einschlag auf der Wand findet das gezeichnete Fenster', (id) => {
    const map = getMap(id);
    const f = facadeGeometry(map, 1);
    expect(f.panes.length).toBeGreaterThan(300);
    const { g, world } = make(map, f.panes);
    let seen = 0,
      glass = 0;
    for (let k = 0; k < f.panes.length; k += 5) {
      const p = f.panes[k].plane;
      const c = p.o.clone().addScaledVector(p.u, p.w / 2).add(new THREE.Vector3(0, p.h / 2, 0)).addScaledVector(p.n, 0.6);
      const h = world.raycast(c, { x: -p.n.x, y: 0, z: -p.n.z }, 1.2);
      if (!h) continue;
      seen++;
      if (g.wallHit({ x: c.x - p.n.x * h.t, y: c.y, z: c.z - p.n.z * h.t }, { x: h.nx, y: h.ny, z: h.nz }, 1)) glass++;
    }
    expect(seen).toBeGreaterThan(50);
    expect(glass / seen).toBeGreaterThan(0.95);
    for (const [, x] of f.parts) x.dispose();
  }, 30000);
});
