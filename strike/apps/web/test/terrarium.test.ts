import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CONTROLS, getMap } from '@strike/shared';
import { ControlsFx } from '../src/game/render/controlsFx';
import { MonoTrain } from '../src/game/render/monoTrain';
import { atlasTheme } from '../src/game/render/placeTextures';
import { PlaceKit } from '../src/game/render/placeKit';

// Die Bögen mit Schildern malt der Browser; hier zählt nur die Geometrie: ein Canvas ohne Ausgabe
const noop = () => undefined;
const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 1 }) : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop: noop }) : noop), set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }), createElementNS: () => ({ addEventListener: noop, removeEventListener: noop }) });

const map = getMap('terrarium');
const kit = () => new PlaceKit(atlasTheme(map.theme), 'high', 1);

/** Umrisse der vier Blätter eines Schotts entlang der Öffnung */
function leaves(fx: ControlsFx, i: number): [number, number][] {
  const g = map.gates![i];
  fx.group.updateMatrixWorld(true);
  return fx.group.children
    .filter((o) => {
      if (o instanceof THREE.Mesh) return false; // Leuchten
      let moving = false;
      o.traverse((c) => (moving ||= !!c.userData.dynamic));
      const b = new THREE.Box3().setFromObject(o);
      return moving && (g.axis === 'x' ? Math.abs((b.min.z + b.max.z) / 2 - g.c) < 0.3 && b.min.x > g.a0 - 3 && b.max.x < g.a1 + 3 : Math.abs((b.min.x + b.max.x) / 2 - g.c) < 0.3 && b.min.z > g.a0 - 3 && b.max.z < g.a1 + 3);
    })
    .map((o) => {
      const b = new THREE.Box3().setFromObject(o);
      return g.axis === 'x' ? [b.min.x, b.max.x] : [b.min.z, b.max.z];
    });
}

describe('Terrarium: Schotts und Magnetbahn im Bild', () => {
  it('Flügel lassen offen den Durchgang frei, schließen ihn zu lückenlos und fahren in der Zeit der Regeln', () => {
    const fx = new ControlsFx(map, kit);
    map.gates!.forEach((g, i) => {
      const mid = (g.a0 + g.a1) / 2;
      expect(leaves(fx, i)).toHaveLength(4);
      for (const [a, b] of leaves(fx, i)) expect(b < g.a0 + 0.12 || a > g.a1 - 0.12, g.id).toBe(true);
      const ct = map.gates!.map((_, k) => (k === i ? CONTROLS.steps + 16 : 0));
      fx.sync(map.gates!.map((_, k) => (k === i ? 3 + 16 : 0)));
      // halber Weg: Zwischenstellung, nicht gesprungen
      for (let t = 0; t < 0.3; t += 1 / 60) fx.update(t, 1 / 60, 0);
      const half = leaves(fx, i);
      expect(half.some(([a, b]) => a < g.a0 + 0.2 && b > g.a0 + 0.2 && b < mid - 0.3), g.id).toBe(true);
      fx.sync(ct);
      for (let t = 0; t < CONTROLS.steps * CONTROLS.slide.stepTime + 0.3; t += 1 / 60) fx.update(t, 1 / 60, 0);
      const shut = leaves(fx, i).sort((a, b) => a[0] - b[0]);
      let edge = g.a0 + 0.06;
      for (const [a, b] of shut) {
        expect(a, g.id).toBeLessThanOrEqual(edge + 0.02);
        edge = Math.max(edge, b);
      }
      expect(edge, g.id).toBeGreaterThan(g.a1 - 0.06);
      // neue Runde: springt sofort auf
      fx.sync(undefined);
      fx.update(9, 1 / 60, 0);
      for (const [a, b] of leaves(fx, i)) expect(b < g.a0 + 0.12 || a > g.a1 - 0.12, g.id).toBe(true);
    });
  });

  it('Magnetbahn fährt frei über alles hinweg, abwechselnd in beide Richtungen, und ist nur während der Fahrt zu hören', () => {
    const t = MonoTrain.of(map, kit)!;
    t.group.visible = true;
    t.group.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(t.group);
    const lim = map.bounds;
    const rail = map.decor.find((d) => d.kind === 'monorail')!;
    for (const s of map.brushes) {
      if (s.min.x < rail.pos.x && s.max.x > rail.pos.x && s.max.z - s.min.z > 100) continue; // der Fahrweg selbst: der Wagen umgreift ihn
      const hit = s.max.x > b.min.x + 0.05 && s.min.x < b.max.x - 0.05 && s.max.y > b.min.y + 0.05 && s.min.y < b.max.y - 0.05;
      const inside = s.max.z > lim.min.z && s.min.z < lim.max.z;
      expect(hit && inside && !s.noCollide, `${s.mat} ${JSON.stringify([s.min, s.max])}`).toBe(false);
    }
    const at = (s: number) => {
      t.update(s);
      return { on: t.group.visible, off: t.emitter.off, z: t.group.position.z };
    };
    expect(at(2).z).toBeLessThan(at(4).z);
    expect(at(46).z).toBeGreaterThan(at(48).z);
    for (let s = 0; s < 88; s += 0.5) expect(at(s).off).toBe(!at(s).on);
    expect(at(43).on).toBe(false);
  });
});
