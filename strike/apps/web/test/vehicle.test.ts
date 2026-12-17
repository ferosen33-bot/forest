import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { HELI_PARTS, getMap } from '@strike/shared';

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
