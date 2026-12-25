import { describe, expect, it } from 'vitest';
import { getMap } from '@strike/shared';
import { facadePlan } from '../src/game/render/facades';
import { planDecals } from '../src/game/render/decals';
import { planAmbient, tallDecor } from '../src/game/render/ambient';

const inputs = (id: string) => {
  const m = getMap(id);
  const f = facadePlan(m);
  const manholes = planDecals(m, f.spots)
    .filter((d) => d.cell === 'manhole')
    .map((d) => d.c);
  return { m, manholes, vents: f.vents };
};

describe('Umgebungsbewegung (Dampf, Vögel)', () => {
  const maps = ['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium', 'ze_outbreak', 'ze_lasttrain', 'ze_whiteout', 'training'];

  it('deterministisch; Dampf nur an Kanaldeckeln und Dachlüftern, mit Obergrenzen', () => {
    for (const id of maps) {
      const { m, manholes, vents } = inputs(id);
      const a = planAmbient(m, manholes, vents, 1);
      expect(planAmbient(m, manholes, vents, 1)).toEqual(a);
      const key = (p: readonly number[]) => p.map((v) => v.toFixed(3)).join(',');
      const mh = new Set(manholes.map(key)),
        vs = new Set(vents.map(key));
      // Ausnahmen: die Dampflok auf Last Train dampft aus Schornstein und Zylindern, die Wasserfälle von Terrarium sprühen Gischt
      const loco = m.decor.find((d) => d.kind === 'steamloco');
      const falls = m.decor.filter((d) => d.kind === 'waterfall');
      const own = a.steam.filter((e) => (!!loco && Math.hypot(e.pos[0] - loco.pos.x, e.pos[2] - loco.pos.z) < 10) || falls.some((f) => Math.hypot(e.pos[0] - f.pos.x, e.pos[2] - f.pos.z) < 3));
      expect(own.length).toBe(loco ? 4 : falls.length * 3);
      a.steam = a.steam.filter((e) => !own.includes(e));
      for (const e of a.steam) expect(e.kind === 'manhole' ? mh.has(key(e.pos)) : vs.has(key(e.pos))).toBe(true);
      expect(a.steam.filter((e) => e.kind === 'manhole').length).toBeLessThanOrEqual(14);
      expect(a.steam.filter((e) => e.kind === 'vent').length).toBeLessThanOrEqual(12);
    }
  });

  it('je Thema: Neon dampft ohne Vögel, Wüste hat Vögel ohne Dampf, Training nichts', () => {
    const plan = (id: string) => {
      const { m, manholes, vents } = inputs(id);
      return planAmbient(m, manholes, vents, 1);
    };
    const neon = plan('neon'),
      dust = plan('dustfront'),
      train = plan('training'),
      iron = plan('ironworks');
    expect(neon.steam.length).toBeGreaterThan(10);
    expect(neon.flocks.length).toBe(0);
    expect(dust.steam.length).toBe(0);
    expect(dust.flocks.length).toBeGreaterThan(0);
    expect(iron.steam.length).toBeGreaterThan(10);
    expect(iron.flocks.length).toBeGreaterThan(0);
    expect(train.steam.length + train.flocks.length).toBe(0);
  });

  it('Vögel kreisen über den Dächern: kein sichtbares Bauteil reicht in die Flugbahn', () => {
    for (const id of maps) {
      const { m, manholes, vents } = inputs(id);
      for (const f of planAmbient(m, manholes, vents, 1).flocks) {
        // Radius schwankt im Shader um ±12 % und je Vogel 0,85–1,15; Höhe ±1,5 m Versatz, ±1,2 m Auf und Ab
        const rIn = f.r * 0.85 * 0.88 - f.span,
          rOut = f.r * 1.15 * 1.12 + f.span,
          low = f.c[1] - 1.5 - 1.2 - f.span;
        for (const b of m.brushes) {
          if (b.noCollide || b.mat === 'clip' || b.max.y < low) continue;
          // nächster und fernster Punkt der Grundfläche zum Kreismittelpunkt
          const nx = Math.max(b.min.x, Math.min(f.c[0], b.max.x)),
            nz = Math.max(b.min.z, Math.min(f.c[2], b.max.z));
          const near = Math.hypot(nx - f.c[0], nz - f.c[2]);
          const far = Math.hypot(Math.max(Math.abs(b.min.x - f.c[0]), Math.abs(b.max.x - f.c[0])), Math.max(Math.abs(b.min.z - f.c[2]), Math.abs(b.max.z - f.c[2])));
          const crosses = near <= rOut && far >= rIn;
          expect(crosses, `${id}: Bauteil bis ${b.max.y.toFixed(1)} m in der Flugbahn bei ${low.toFixed(1)} m`).toBe(false);
        }
        // Kräne, Antennen, Radar (Deko ohne Kollision)
        for (const o of tallDecor(m)) {
          if (o.top < low) continue;
          const dist = Math.hypot(o.x - f.c[0], o.z - f.c[2]);
          expect(Math.max(0, dist - o.r) <= rOut && dist + o.r >= rIn, `${id}: Deko bis ${o.top.toFixed(1)} m in der Flugbahn`).toBe(false);
        }
      }
    }
  });

  it('niedrige Detailstufe: keine Vögel, weniger Dampf', () => {
    const { m, manholes, vents } = inputs('ironworks');
    const hi = planAmbient(m, manholes, vents, 1),
      lo = planAmbient(m, manholes, vents, 0.3);
    expect(lo.flocks.length).toBe(0);
    expect(lo.steam.length).toBeLessThan(hi.steam.length);
  });
});
