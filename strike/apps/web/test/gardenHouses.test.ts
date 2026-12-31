import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { CollisionWorld, MAPS, NavGrid, getMap, placeName, type DecorKind } from '@strike/shared';
import { siteRoutes } from '../../../packages/shared/src/sim/routes';
import { FACADE_MAX_LOW_DEPTH, facadePlan } from '../src/game/render/facades';
import { drawHouses } from '../src/game/render/gardenHouses';
import { atlasTheme } from '../src/game/render/placeTextures';
import { PlaceKit } from '../src/game/render/placeKit';
import { drawPlace } from '../src/game/render/places';
import { planSpray } from '../src/game/render/waterSpray';

const map = getMap('terrarium');
const kit = (detail = 1) => new PlaceKit(atlasTheme(map.theme), 'low', detail);
/** Eckpunkte alles Gezeichneten, noch ohne Materialien (die brauchen einen Browser) */
const points = (k: PlaceKit): THREE.Vector3[] =>
  [...(k as unknown as { lists: Map<string, THREE.BufferGeometry[]> }).lists.values()].flat().flatMap((g) => {
    const p = g.getAttribute('position');
    return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
  });

describe('Häuser auf Terrarium', () => {
  let plan: ReturnType<typeof facadePlan>;
  beforeAll(() => void (plan = facadePlan(map)));

  it('nur Terrarium hat Bogenfenster, Bullaugen, Pflanzwände, runde Ecken und Glastonnen – davon aber reichlich', () => {
    for (const { id } of MAPS) if (id !== 'terrarium') expect(facadePlan(getMap(id)).houses, id).toEqual([]);
    const n = (kind: string) => plan.houses.filter((h) => h.kind === kind).length;
    expect(n('arch')).toBeGreaterThan(40);
    expect(n('round')).toBeGreaterThan(80);
    expect(n('green')).toBeGreaterThan(30);
    expect(n('bow')).toBeGreaterThan(4);
    expect(n('vault')).toBeGreaterThan(15);
  });

  it('hinter jeder Blende sitzt eine Scheibe in Größe der Öffnung', () => {
    const glass = plan.boxes.filter((b) => b.mat === 'glass');
    for (const h of plan.houses) {
      if (h.kind !== 'arch' && h.kind !== 'round') continue;
      const c = [h.at[0], h.at[1] + h.h / 2, h.at[2]];
      const hit = glass.some((b) => c.every((v, i) => v > b.min[i] - 0.05 && v < b.max[i] + 0.05) && b.max[1] - b.min[1] > h.h - 0.1);
      expect(hit, `${h.kind} ${c.map((v) => v.toFixed(1)).join(' ')}`).toBe(true);
    }
  });

  it('alle Punkte sind gültige Zahlen', () => {
    for (const detail of [0.35, 1]) {
      const k = kit(detail);
      drawHouses(k, plan.houses);
      expect(points(k).every((p) => Number.isFinite(p.x + p.y + p.z))).toBe(true);
    }
  });

  it('in Körperhöhe steht nichts weiter vor als bei den Fassaden der anderen Karten', () => {
    for (const kind of ['arch', 'round', 'green', 'bow'] as const) {
      const h = plan.houses.find((x) => x.kind === kind)!;
      const k = kit();
      drawHouses(k, [h]);
      let out = 0;
      for (const p of points(k)) if (p.y < h.at[1] + 2.1) out = Math.max(out, (p.x - h.at[0]) * h.n[0] + (p.z - h.at[2]) * h.n[2]);
      // runde Ecke: Achse liegt hinter der Hauskante
      expect(out - (kind === 'bow' ? 0.49 : 0), kind).toBeLessThanOrEqual(FACADE_MAX_LOW_DEPTH + 0.015);
    }
  });
});

describe('Gewächshäuser auf Terrarium', () => {
  it('Tröge, Felsen und Stamm sehen so groß aus, wie sie Spieler aufhalten (keine unsichtbaren Wände)', () => {
    const kinds: DecorKind[] = ['palmbed', 'boulder', 'trunk'];
    for (const d of map.decor) {
      if (!kinds.includes(d.kind)) continue;
      const k = kit();
      drawPlace(k, d);
      const b = new THREE.Box3().setFromPoints(points(k)),
        s = d.size!;
      const name = `${d.kind} ${d.pos.x} ${d.pos.z}`;
      expect(b.max.y - d.pos.y, name).toBeGreaterThan(s.y - 0.12);
      expect(b.max.y - d.pos.y, name).toBeLessThan(s.y + 0.12);
      for (const [lo, hi, c, w] of [[b.min.x, b.max.x, d.pos.x, s.x], [b.min.z, b.max.z, d.pos.z, s.z]]) {
        expect(c - lo, name).toBeGreaterThan(w / 2 - 0.2);
        expect(hi - c, name).toBeGreaterThan(w / 2 - 0.2);
        expect(Math.max(c - lo, hi - c), name).toBeLessThan(w / 2 + 0.4);
      }
    }
  });

  it('Angriffswege führen auch durch Palmenhaus und Wüstenhaus an der Kuppel vorbei', () => {
    const w = new CollisionWorld(map);
    for (const d of map.dynamics) w.setEnabled(d.id, false);
    const nav = new NavGrid(map, w);
    const names = (si: number) => siteRoutes(map, nav, si).map((r) => new Set(r.way.map((p) => placeName(map, p))));
    expect(names(0).some((s) => s.has('Palm House') && !s.has('Rainforest'))).toBe(true);
    expect(names(1).some((s) => s.has('Desert House') && !s.has('Rainforest'))).toBe(true);
  });
});

describe('Spritzer der Wasserfälle', () => {
  it('starten am Wasserfall, mit gültigen Werten; andere Karten haben keine', () => {
    expect(planSpray(getMap('dustfront'), 1).n).toBe(0);
    const p = planSpray(map, 1),
      falls = map.decor.filter((d) => d.kind === 'waterfall');
    expect(p.n).toBeGreaterThan(300);
    expect([...p.origin, ...p.vel, ...p.kind].every(Number.isFinite)).toBe(true);
    for (let i = 0; i < p.n; i++) {
      const [x, y, z] = p.origin.slice(i * 3, i * 3 + 3);
      expect(falls.some((d) => Math.hypot(x - d.pos.x, z - d.pos.z) < d.size!.x / 2 + 1.2 && y < d.pos.y + 0.1 && y > d.pos.y - d.size!.y - 0.1)).toBe(true);
      expect(p.vel[i * 4 + 3]).toBeGreaterThan(0);
    }
  });
});
