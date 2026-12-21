import { describe, expect, it } from 'vitest';
import { CollisionWorld, type Brush, type MaterialId } from '@strike/shared';
import { acousticsDiffer, occlusion, roomAcoustics } from '../src/game/audio/acoustics';

const V = (x: number, y: number, z: number) => ({ x, y, z });
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MaterialId = 'concrete'): Brush => ({ min: V(x0, y0, z0), max: V(x1, y1, z1), mat });
const world = (brushes: Brush[]) => new CollisionWorld({ bounds: { min: V(-60, -2, -60), max: V(60, 40, 60) }, brushes, ramps: [], dynamics: [] });

/** Geschlossener Raum (innen w × h × d) aus 6 Platten, Material wählbar */
function room(w: number, h: number, d: number, mat: MaterialId = 'concrete') {
  const t = 0.4;
  return [
    box(-w / 2 - t, -t, -d / 2 - t, w / 2 + t, 0, d / 2 + t, mat),
    box(-w / 2 - t, h, -d / 2 - t, w / 2 + t, h + t, d / 2 + t, mat),
    box(-w / 2 - t, 0, -d / 2 - t, -w / 2, h, d / 2 + t, mat),
    box(w / 2, 0, -d / 2 - t, w / 2 + t, h, d / 2 + t, mat),
    box(-w / 2, 0, -d / 2 - t, w / 2, h, -d / 2, mat),
    box(-w / 2, 0, d / 2, w / 2, h, d / 2 + t, mat),
  ];
}

describe('Raumakustik', () => {
  it('größerer Raum hallt länger, frühe Reflexionen kommen später', () => {
    const small = roomAcoustics(world(room(4, 3, 4)), V(0, 1.7, 0));
    const hall = roomAcoustics(world(room(30, 9, 30)), V(0, 1.7, 0));
    expect(hall.t60).toBeGreaterThan(small.t60 * 1.5);
    expect(hall.early[0][0]).toBeGreaterThan(small.early[0][0] * 3);
    expect(small.open).toBe(0);
  });

  it('Schnee schluckt: kürzer und dumpfer als Beton, Metall klingt heller', () => {
    const concrete = roomAcoustics(world(room(10, 4, 10)), V(0, 1.7, 0));
    const snow = roomAcoustics(world(room(10, 4, 10, 'snow')), V(0, 1.7, 0));
    const metal = roomAcoustics(world(room(10, 4, 10, 'metal')), V(0, 1.7, 0));
    expect(snow.t60).toBeLessThan(concrete.t60 * 0.6);
    expect(snow.bright).toBeLessThan(concrete.bright);
    expect(metal.bright).toBeGreaterThan(concrete.bright);
  });

  it('im Freien: offene Richtungen, kurzer Hall', () => {
    const r = roomAcoustics(world([box(-50, -1, -50, 50, 0, 50)]), V(0, 1.7, 0));
    expect(r.open).toBeGreaterThan(0.9);
    expect(r.t60).toBeLessThanOrEqual(0.3);
  });

  it('kleine Änderungen bauen den Hall nicht neu auf', () => {
    const a = roomAcoustics(world(room(10, 4, 10)), V(0, 1.7, 0));
    const b = roomAcoustics(world(room(10, 4, 10)), V(0.3, 1.7, 0.2));
    const c = roomAcoustics(world(room(30, 9, 30)), V(0, 1.7, 0));
    expect(acousticsDiffer(a, b)).toBe(false);
    expect(acousticsDiffer(a, c)).toBe(true);
    expect(acousticsDiffer(null, a)).toBe(true);
  });
});

describe('Verdeckung', () => {
  const floor = box(-50, -1, -50, 50, 0, 50);
  it('freie Linie: ungedämpft', () => {
    expect(occlusion(world([floor]), V(0, 1.7, 0), V(0, 1.7, 20)).kind).toBe('clear');
  });

  it('dicke Betonwand dämpft stärker als dünnes Blech', () => {
    // Wand ohne Umweg (bis an die Map-Grenzen, 30 m hoch)
    const conc = occlusion(world([floor, box(-60, 0, 9, 60, 30, 11, 'concrete')]), V(0, 1.7, 0), V(0, 1.7, 20));
    const tin = occlusion(world([floor, box(-60, 0, 9.9, 60, 30, 10.1, 'metal')]), V(0, 1.7, 0), V(0, 1.7, 20));
    expect(conc.kind).toBe('through');
    expect(tin.kind).toBe('through');
    expect(conc.lp).toBeLessThan(tin.lp);
    expect(conc.gain).toBeLessThan(tin.gain);
  });

  it('um eine Kante oder über eine Kiste: Beugung, nur leicht gedämpft', () => {
    // Pfeiler 2 m breit zwischen Quelle und Hörer
    const pillar = occlusion(world([floor, box(-1, 0, 9, 1, 30, 11)]), V(0, 1.7, 0), V(0, 1.7, 20));
    expect(pillar.kind).toBe('diffracted');
    // niedrige Mauer (1,5 m)
    const wall = occlusion(world([floor, box(-60, 0, 9, 60, 1.5, 11)]), V(0, 1.7, 0), V(0, 1.2, 20));
    expect(wall.kind).toBe('diffracted');
    const through = occlusion(world([floor, box(-60, 0, 9, 60, 30, 11)]), V(0, 1.7, 0), V(0, 1.7, 20));
    expect(pillar.lp).toBeGreaterThan(through.lp);
    expect(pillar.gain).toBeGreaterThan(through.gain);
  });

  it('Gitter dämpft kaum', () => {
    const o = occlusion(world([floor, { ...box(-60, 0, 9.95, 60, 30, 10.05, 'metal_grate'), shootThrough: true }]), V(0, 1.7, 0), V(0, 1.7, 20));
    expect(o.kind).toBe('clear');
    expect(o.gain).toBeGreaterThan(0.9);
  });
});
