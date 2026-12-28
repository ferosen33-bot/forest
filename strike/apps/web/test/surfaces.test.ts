import { existsSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getMap, MAPS, type Brush, type MaterialId } from '@strike/shared';
import { PHOTO_TEXTURES } from '../src/game/render/assetManifest.gen';
import { SolidIndex } from '../src/game/render/bevel';
import { coverKit, hescoDetails, hescoGeometry, kiosk, KioskLights, ledBlock, powerUnit, type BoxFn } from '../src/game/render/covers';
import { DRIFT_MAX, driftField } from '../src/game/render/drift';
import { coverKind, GeoBuf } from '../src/game/render/mapRenderer';
import { rainHeightField } from '../src/game/render/rain';
import { snowPile } from '../src/game/render/snow';
import { isWall, planWall, WALL_SKINS } from '../src/game/render/walls';

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MaterialId = 'plaster', o: Partial<Brush> = {}): Brush => ({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, mat, ...o });
const asset = (f: string) => existsSync(new URL(`../public/assets/textures/${f}`, import.meta.url));

describe('Wandverkleidungen', () => {
  it('jede Verkleidung und jeder Untergrund liegt als Datei vor', () => {
    for (const skins of Object.values(WALL_SKINS))
      for (const s of Object.values(skins ?? {})) {
        expect(PHOTO_TEXTURES[s.tex], s.tex).toBeDefined();
        for (const e of ['col.webp', 'nrm.jpg', 'arm.jpg']) expect(asset(`${s.tex}_${e}`), `${s.tex}_${e}`).toBe(true);
        if (s.under) for (const e of ['col.webp', 'nr.jpg']) expect(asset(`${s.under}_${e}`), `${s.under}_${e}`).toBe(true);
      }
  });

  it('Wandstücke in einer Flucht gehören zusammen, verschiedene Gebäude unterscheiden sich', () => {
    const skin = WALL_SKINS.desert!.plaster!;
    const a = box(0, 0, 0, 4, 3, 0.3),
      b = box(5.5, 0, 0, 9, 3, 0.3),
      lintel = box(4, 2.3, 0, 5.5, 3, 0.3);
    const ix = new SolidIndex([a, b, lintel]);
    const [pa, pb, pl] = [a, b, lintel].map((x) => planWall(x, skin, ix, 'desert'));
    expect(pa.color.getHex()).toBe(pb.color.getHex());
    expect(pa.faces[2].seed).toBe(pl.faces[2].seed);
    const seen = new Set<number>();
    for (let i = 0; i < 30; i++) seen.add(planWall(box(i * 20, 0, 0, i * 20 + 10, 8, 10), skin, ix, 'desert').base.getHex());
    expect(seen.size).toBeGreaterThan(2);
  });

  it('nur frei stehende Ecken gelten als Kante, drinnen gibt es weniger Schäden und kein Farbband', () => {
    const skin = { ...WALL_SKINS.desert!.plaster!, band: { chance: 1, palette: [0x6f8f98] } };
    const wall = box(0, 0, 0, 6, 3, 0.3),
      side = box(6, 0, -4, 6.3, 3, 0.3),
      roof = box(0, 3, -4, 6.3, 3.3, 0.3),
      floor = box(-20, -0.2, -20, 20, 0, 20, 'concrete');
    const p = planWall(wall, skin, new SolidIndex([wall, side, roof, floor]), 'desert');
    const out = p.faces[2],
      inn = p.faces[3];
    expect(out.open[0]).toBe(true); // linke Ecke steht frei
    expect(out.open[1]).toBe(false); // rechts schließt die Seitenwand an
    expect([out.inside, inn.inside]).toEqual([false, true]);
    expect(out.band).toBeGreaterThan(1);
    expect(inn.band).toBe(0);
    expect(inn.damage).toBeLessThan(out.damage);
    expect(out.floor).toBe(0);
  });

  it('Rahmen, Stufen und Deckplatten bekommen keine Verkleidung', () => {
    expect(isWall(box(0, 0, 0, 8, 3, 0.3))).toBe(true);
    expect(isWall(box(0, 0, 0, 12, 9, 10))).toBe(true);
    expect(isWall(box(0, 0, 0, 0.12, 2, 0.4))).toBe(false);
    expect(isWall(box(0, 3, 0, 8, 3.3, 8))).toBe(false);
    expect(isWall(box(0, 0, 0, 2, 1, 2, 'plaster', { style: 'stairs' }))).toBe(false);
  });
});

describe('Zweite Bodenschicht', () => {
  it('Abstand wächst von der Wand weg, unter Dächern liegt die Karte auf Dachhöhe', () => {
    const map = { ...getMap('dustfront'), ramps: [], bounds: { min: { x: -10, y: 0, z: -10 }, max: { x: 10, y: 10, z: 10 } } };
    map.brushes = [box(-10, -0.2, -10, 10, 0, 10, 'concrete'), box(-10, 0, -10, -4, 5, 10), box(4, 0, -3, 9, 3, 3), box(0, 0, 6, 1, 0.12, 9)];
    const h = rainHeightField(map);
    const f = driftField(h);
    const at = (x: number, z: number) => Math.floor((z + 10) / h.cell) * h.nx + Math.floor((x + 10) / h.cell);
    expect(f.dist[at(-3.75, 0)]).toBeLessThan(0.5);
    expect(f.dist[at(-2.25, 0)]).toBeGreaterThan(f.dist[at(-3.25, 0)]);
    expect(f.dist[at(0.25, 7.25)]).toBeGreaterThan(2.5); // Bordstein ist keine Wand
    expect(f.dist[at(-0.25, -5.25)]).toBeLessThanOrEqual(DRIFT_MAX);
    expect(f.level[at(6.25, 0.25)]).toBeCloseTo(3); // unter dem Dach: Schicht nur oben drauf
    expect(f.level[at(0.25, 0.25)]).toBeCloseTo(0);
  });
});

describe('Deckungsmodelle', () => {
  const run = (b: Brush, theme: 'neon' | 'desert') => {
    const bb = new THREE.Box3();
    const bufs = new Map<string, GeoBuf>();
    const buf = (m: MaterialId) => bufs.get(m) ?? (bufs.set(m, new GeoBuf(1)), bufs.get(m)!);
    const put: BoxFn = (_m, x0, y0, z0, x1, y1, z1) => {
      expect(x1 >= x0 && y1 >= y0 && z1 >= z0).toBe(true);
      bb.expandByPoint(new THREE.Vector3(x0, y0, z0)).expandByPoint(new THREE.Vector3(x1, y1, z1));
    };
    if (b.style === 'kiosk') {
      const l = new KioskLights();
      for (const v of [0, 1]) kiosk(b, put, l, v);
      const g = l.build()!;
      g.computeBoundingBox();
      bb.union(g.boundingBox!);
      // Leuchtflächen zeigen nach außen
      const p = g.getAttribute('position'),
        n = g.getAttribute('normal');
      const c = new THREE.Vector3((b.min.x + b.max.x) / 2, 0, (b.min.z + b.max.z) / 2);
      for (let i = 0; i < p.count; i++) expect((p.getX(i) - c.x) * n.getX(i) + (p.getZ(i) - c.z) * n.getZ(i)).toBeGreaterThan(0);
    } else {
      const kit = coverKit(coverKind(b, [b])!, theme);
      if (kit === 'hesco') {
        const g = hescoGeometry(b, new THREE.Color(1, 1, 1));
        g.computeBoundingBox();
        bb.union(g.boundingBox!);
        const p = g.getAttribute('position'),
          n = g.getAttribute('normal');
        let outward = 0;
        for (let i = 0; i < p.count; i++) if ((p.getX(i) - (b.min.x + b.max.x) / 2) * n.getX(i) + (p.getZ(i) - (b.min.z + b.max.z) / 2) * n.getZ(i) > 0) outward++;
        expect(outward / p.count).toBeGreaterThan(0.95);
        hescoDetails(b, buf, put, 'sand');
        for (const q of bufs.values()) for (let i = 0; i < q.pos.length; i += 3) bb.expandByPoint(new THREE.Vector3(q.pos[i], q.pos[i + 1], q.pos[i + 2]));
      } else if (kit === 'ledBlock') ledBlock(b, put, theme);
      else powerUnit(b, put);
    }
    return bb;
  };
  const cases: [string, Brush, 'neon' | 'desert'][] = [
    ['Schüttkörbe niedrig', box(1, 1.2, 2, 4, 2.3, 5, 'sandstone'), 'desert'],
    ['Schüttkörbe hoch', box(0, 0, 0, 2, 2.2, 2, 'sandstone'), 'desert'],
    ['Lichtsperre', box(0, 0, 0, 3.6, 1.1, 1.8, 'concrete'), 'neon'],
    ['Schaltschrank', box(0, 0, 0, 3, 1.5, 2, 'metal_dark'), 'neon'],
    ['Kiosk quer', box(-6, 0, 1, -1.2, 2.7, 4, 'metal_dark', { style: 'kiosk' }), 'neon'],
    ['Kiosk längs', box(0, 0, 0, 2.8, 2.7, 4.6, 'metal_dark', { style: 'kiosk' }), 'neon'],
  ];
  it.each(cases)('%s füllt die Kollisionsbox und ragt nicht hinaus', (_n, b, theme) => {
    const bb = run(b, theme);
    for (const a of ['x', 'y', 'z'] as const) {
      expect(bb.min[a]).toBeGreaterThan(b.min[a] - 0.012);
      expect(bb.max[a]).toBeLessThan(b.max[a] + 0.032);
      expect(bb.min[a]).toBeLessThan(b.min[a] + 0.06);
      expect(bb.max[a]).toBeGreaterThan(b.max[a] - 0.06);
    }
  });

  it('Schneehaufen: Höhe und Breite wie die Kollision, Auslauf am Fuß unter Knöchelhöhe', () => {
    const size = { x: 4, y: 1, z: 2.2 };
    const g = snowPile(size, 12, new THREE.Vector3());
    const p = g.getAttribute('position');
    let top = 0;
    for (let i = 0; i < p.count; i++) {
      top = Math.max(top, p.getY(i));
      if (Math.abs(p.getX(i)) > size.x / 2 + 0.01 || Math.abs(p.getZ(i)) > size.z / 2 + 0.01) expect(p.getY(i)).toBeLessThan(0.12);
      expect(Math.abs(p.getX(i))).toBeLessThan(size.x / 2 + 0.3);
    }
    expect(top).toBeGreaterThan(0.88);
    expect(top).toBeLessThanOrEqual(size.y);
    for (const a of ['uv', 'color', 'wext']) expect(g.getAttribute(a).count).toBe(p.count);
  });

  it('auf jeder Bomben-Map gibt es erkennbare Deckungen statt schlichter Blöcke', () => {
    for (const m of MAPS) for (const b of getMap(m.id).brushes) if (b.style === 'kiosk') expect(getMap(m.id).theme).toBe('neon');
    expect(getMap('neon').brushes.filter((b) => b.style === 'kiosk')).toHaveLength(2);
  });
});
