import { describe, expect, it } from 'vitest';
import { getMap, MAPS } from '@strike/shared';
import { LITTER_HEIGHT, planGround } from '../src/game/render/ground';

/**
 * Bodendetails (reine Optik): Bewuchs, Pfützen und Schneeverwehungen dürfen weder in Wänden stecken noch über
 * Kopf ragen oder Türen verdecken; sie sind deterministisch (gleiches Bild für alle Spieler).
 */
describe('Bodendetails', () => {
  const ids = MAPS.map((m) => m.id);
  for (const id of ids) {
    it(`${id}: deterministisch, nichts in festen Körpern`, () => {
      const map = getMap(id);
      const a = planGround(map, 1);
      const b = planGround(map, 1);
      expect(b).toEqual(a);
      const solid = map.brushes.filter((x) => !x.noCollide && x.mat !== 'clip');
      const inside = (x: number, y: number, z: number) => solid.some((s) => x > s.min.x && x < s.max.x && y > s.min.y && y < s.max.y && z > s.min.z && z < s.max.z);
      for (const g of a.grass) {
        expect(g.h).toBeLessThanOrEqual(0.45);
        expect(inside(g.x, g.y + 0.05, g.z), `Gras in Wand bei ${g.x.toFixed(1)},${g.z.toFixed(1)}`).toBe(false);
      }
      for (const p of a.puddles) expect(inside(p.x, p.y + 0.05, p.z)).toBe(false);
      for (const l of a.litter) {
        expect(LITTER_HEIGHT[l.kind] * l.s).toBeLessThanOrEqual(0.09);
        // Grundfläche (Mitte und ±0,15 m) frei: kein Teil steckt in einer Wand oder Kiste
        for (const [ox, oz] of [[0, 0], [0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15]])
          expect(inside(l.x + ox, l.y + 0.02, l.z + oz), `Kleinkram in Körper bei ${l.x.toFixed(1)},${l.z.toFixed(1)}`).toBe(false);
      }
      for (const d of a.drifts) {
        expect(d.h).toBeLessThanOrEqual(0.42);
        for (const dd of map.dynamics) {
          const mx = (d.a[0] + d.b[0]) / 2,
            mz = (d.a[1] + d.b[1]) / 2;
          const near = mx > dd.min.x - 1 && mx < dd.max.x + 1 && mz > dd.min.z - 1 && mz < dd.max.z + 1;
          expect(near, `Verwehung vor Tür ${dd.id}`).toBe(false);
        }
      }
    });
  }

  it('Thema bestimmt die Details: Schnee nur auf FROSTLINE, Pfützen auf NEON, Gras in der Wüste', () => {
    const frost = planGround(getMap('frostline'));
    const neon = planGround(getMap('neon'));
    const dust = planGround(getMap('dustfront'));
    expect(frost.drifts.length).toBeGreaterThan(10);
    expect(neon.drifts.length).toBe(0);
    expect(dust.drifts.length).toBe(0);
    expect(neon.puddles.length).toBeGreaterThan(5);
    expect(dust.puddles.length).toBe(0);
    expect(dust.grass.length).toBeGreaterThan(100);
  });

  it('Kleinkram: auf jeder Spiel-Map vorhanden, Sorten passend zum Thema', () => {
    for (const id of ['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium', 'ze_outbreak']) expect(planGround(getMap(id)).litter.length, id).toBeGreaterThan(80);
    const kinds = (id: string) => new Set(planGround(getMap(id)).litter.map((l) => l.kind));
    expect(kinds('neon').has('can')).toBe(true);
    expect(kinds('dustfront').has('stone')).toBe(true);
    expect(planGround(getMap('training')).litter.length).toBe(0);
  });

  it('weniger Details bei niedriger Effektstufe', () => {
    const map = getMap('ze_outbreak');
    expect(planGround(map, 0.3).grass.length).toBeLessThan(planGround(map, 1).grass.length);
    expect(planGround(map, 0.6).litter.length).toBeLessThan(planGround(map, 1).litter.length);
    expect(planGround(map, 0.3).litter.length).toBe(0);
  });
});
