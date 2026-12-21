import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { CAR_PARTS, HELI_PARTS, getMap } from '@strike/shared';

/**
 * Rettungshubschrauber (ZE Outbreak): Die Kollision (HELI_PARTS in packages/shared) muss zu den Maßen des Modells
 * passen, die tools/assets/convert_vehicle.mjs in asset.extras schreibt – sonst entstünden unsichtbare Wände oder
 * Teile, durch die man hindurchläuft.
 */
const file = path.resolve(__dirname, '../public/assets/props/heli.gltf.json');
const extras = JSON.parse(fs.readFileSync(file, 'utf8')).asset.extras as {
  cabin: { hx: number; h: number; z0: number; z1: number };
  boom: { hx: number; y0: number; y1: number; z0: number; z1: number };
  fin: { hx: number; y0: number; y1: number; z0: number; z1: number };
  rotor: { x: number; y: number; z: number; radius: number };
};

describe('Rettungshubschrauber', () => {
  it('Kollision entspricht den Modellmaßen (Kabine, Heckausleger, Leitwerk)', () => {
    const [cabin, boom, fin] = HELI_PARTS;
    expect(cabin).toEqual({ hx: extras.cabin.hx, y0: 0, y1: extras.cabin.h, z0: extras.cabin.z0, z1: extras.cabin.z1 });
    expect(boom).toEqual(extras.boom);
    expect(fin).toEqual(extras.fin);
  });

  it('ze_outbreak: drei Kollisionskörper am Hubschrauber, Rotor stößt nirgends an', () => {
    const map = getMap('ze_outbreak');
    const d = map.decor.find((x) => x.kind === 'vehicle')!;
    expect(d).toBeTruthy();
    const yaw = d.yaw ?? 0;
    const proxies = map.brushes.filter((b) => b.style === 'proxy' && b.mat === 'metal_dark' && Math.hypot((b.min.x + b.max.x) / 2 - d.pos.x, (b.min.z + b.max.z) / 2 - d.pos.z) < 8);
    expect(proxies.length).toBe(3);
    // Kabine: Grundfläche gedreht um yaw
    const c = proxies.find((b) => b.min.y === d.pos.y)!;
    const along = Math.abs(Math.sin(yaw)) > 0.5 ? 'x' : 'z';
    expect(c.max[along] - c.min[along]).toBeCloseTo(extras.cabin.z1 - extras.cabin.z0, 3);
    // Rotorkreis (Höhe der Blätter) frei von festen Körpern
    const rc = { x: d.pos.x + extras.rotor.x * Math.cos(yaw) + extras.rotor.z * Math.sin(yaw), z: d.pos.z - extras.rotor.x * Math.sin(yaw) + extras.rotor.z * Math.cos(yaw) };
    const y = d.pos.y + extras.rotor.y + 0.05;
    const solids = map.brushes.filter((b) => !b.noCollide && b.style !== 'proxy');
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      for (const r of [extras.rotor.radius * 0.5, extras.rotor.radius]) {
        const x = rc.x + Math.cos(a) * r,
          z = rc.z + Math.sin(a) * r;
        const hit = solids.find((b) => x > b.min.x && x < b.max.x && y > b.min.y && y < b.max.y && z > b.min.z && z < b.max.z);
        expect(hit, `Rotor trifft ${hit?.mat} bei ${x.toFixed(1)},${z.toFixed(1)}`).toBeUndefined();
      }
    }
  });
});

/**
 * Geparkte Autos: Die Kollisionskörper (CAR_PARTS) dürfen nirgends höher oder breiter sein als das Modell an
 * dieser Stelle (sonst unsichtbare Wand) und müssen das Modell abdecken (sonst schießt/läuft man durch Blech).
 * Grundlage ist das Profil, das convert_props.mjs aus den Dreiecken des Modells in asset.extras schreibt.
 */
describe('Geparkte Autos', () => {
  for (const kind of ['car_sedan', 'van'] as const) {
    const ex = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../public/assets/props/${kind}.gltf.json`), 'utf8')).asset.extras as {
      size: [number, number, number];
      profile: { top: number[]; half: number[] };
    };
    const N = ex.profile.top.length;
    const len = ex.size[2];
    const binZ = (i: number) => [-len / 2 + (i * len) / N, -len / 2 + ((i + 1) * len) / N];
    const parts = CAR_PARTS[kind];

    it(`${kind}: Körper ragen nicht über das Modell hinaus`, () => {
      for (const p of parts) {
        expect(p.z0).toBeGreaterThanOrEqual(-len / 2 - 0.01);
        expect(p.z1).toBeLessThanOrEqual(len / 2 + 0.01);
        expect(p.hx).toBeLessThanOrEqual(ex.size[0] / 2);
        let top = 0,
          half = 0;
        for (let i = 0; i < N; i++) {
          const [a, b] = binZ(i);
          if (b <= p.z0 + 1e-6 || a >= p.z1 - 1e-6) continue;
          top = Math.max(top, ex.profile.top[i]);
          half = Math.max(half, ex.profile.half[i]);
        }
        expect(p.y1, `${kind} Teil z ${p.z0}..${p.z1}`).toBeLessThanOrEqual(top + 0.05);
        expect(p.hx).toBeLessThanOrEqual(half + 0.02);
      }
    });

    it(`${kind}: Modell ist überall abgedeckt (höchstens 0,25 m Luft nach oben)`, () => {
      for (let i = 0; i < N; i++) {
        const [a, b] = binZ(i);
        const m = (a + b) / 2;
        const top = Math.max(0, ...parts.filter((p) => p.z0 <= m && p.z1 >= m).map((p) => p.y1));
        expect(ex.profile.top[i] - top, `${kind} Abschnitt ${i}`).toBeLessThanOrEqual(0.25);
      }
    });
  }

  it('Bomben-Maps: Autos stehen auf der Straße, frei von Spawns, Bombenplätzen und anderen Körpern', () => {
    let total = 0;
    for (const id of ['dustfront', 'frostline', 'neon']) {
      const map = getMap(id);
      const cars = map.decor.filter((d) => d.kind === 'car_sedan' || d.kind === 'van');
      expect(cars.length, id).toBeGreaterThanOrEqual(2);
      total += cars.length;
      for (const d of cars) {
        expect(d.pos.y).toBe(0);
        // Drehung nur in 90°-Schritten (Kollision achsparallel)
        expect(Math.abs(Math.sin(2 * (d.yaw ?? 0)))).toBeLessThan(1e-9);
        for (const s of [...map.spawns[1], ...map.spawns[2]]) expect(Math.hypot(s.pos.x - d.pos.x, s.pos.z - d.pos.z)).toBeGreaterThanOrEqual(9);
        const mine = map.brushes.filter((b) => b.style === 'proxy' && b.mat === 'metal' && Math.hypot((b.min.x + b.max.x) / 2 - d.pos.x, (b.min.z + b.max.z) / 2 - d.pos.z) < 3.2);
        expect(mine.length).toBeGreaterThanOrEqual(CAR_PARTS[d.kind as 'car_sedan' | 'van'].length);
        for (const s of map.bombsites) {
          const inside = d.pos.x > s.zone.min.x && d.pos.x < s.zone.max.x && d.pos.z > s.zone.min.z && d.pos.z < s.zone.max.z;
          expect(inside).toBe(false);
        }
        // keine andere feste Geometrie (außer flachen Gehwegen) im Fahrzeug
        const others = map.brushes.filter((b) => !b.noCollide && b.max.y > 0.3 && !mine.includes(b));
        for (const p of mine)
          for (const b of others) {
            const overlap = b.min.x < p.max.x && b.max.x > p.min.x && b.min.y < p.max.y && b.max.y > p.min.y && b.min.z < p.max.z && b.max.z > p.min.z;
            expect(overlap, `${id}: ${b.mat} in Auto bei ${d.pos.x},${d.pos.z}`).toBe(false);
          }
      }
    }
    expect(total).toBeGreaterThanOrEqual(8);
  });
});
