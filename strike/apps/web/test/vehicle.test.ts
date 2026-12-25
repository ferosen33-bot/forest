import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { CAR_PARTS, COVER_PARTS, HELI_PARTS, PLACE_KINDS, getMap, isCoverProp, type CoverPropKind } from '@strike/shared';
import { PART_OF, propsFor } from '../src/game/render/props';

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

  it.each(['ze_outbreak', 'ze_whiteout', 'frostline'])('%s: drei Kollisionskörper am Hubschrauber, Rotor stößt nirgends an', (id) => {
    const map = getMap(id);
    const d = map.decor.find((x) => x.kind === 'vehicle' && (x.text === 'heli' || x.text === 'parked'))!;
    expect(d).toBeTruthy();
    // Auf den Zombie-Maps landet er erst im Finale: Seine Körper entstehen mit dem Ereignis (`late`)
    const bodies = d.ev ? map.late!.filter((b) => b.part === d.ev) : map.brushes;
    if (d.ev) expect(map.ze!.events!.find((e) => e.id === d.ev)).toMatchObject({ kind: 'heli', at: d.pos });
    const yaw = d.yaw ?? 0;
    const proxies = bodies.filter((b) => b.style === 'proxy' && b.mat === 'metal_dark' && Math.hypot((b.min.x + b.max.x) / 2 - d.pos.x, (b.min.z + b.max.z) / 2 - d.pos.z) < 8);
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
describe('Große Deckungen: Kollision folgt dem Modell', () => {
  for (const kind of ['car_sedan', 'van', 'covered_car', 'ambulance', 'snowmobile', 'railtank', 'wagon', 'coach', 'tent', 'boxtruck'] as const) {
    const ex = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../public/assets/props/${kind}.gltf.json`), 'utf8')).asset.extras as {
      size: [number, number, number];
      profile: { top: number[]; half: number[] };
    };
    const N = ex.profile.top.length;
    const len = ex.size[2];
    const binZ = (i: number) => [-len / 2 + (i * len) / N, -len / 2 + ((i + 1) * len) / N];
    const parts = COVER_PARTS[kind];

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
        // nur dünne Teile: Abspannseile des Zelts vor und hinter dem Zeltkörper, Kupplung des Güterwagens
        if ((kind === 'tent' && (b < -3.25 || a > 2.55)) || (kind === 'wagon' && a > 3.3)) continue;
        const top = Math.max(0, ...parts.filter((p) => p.z0 <= b && p.z1 >= a).map((p) => p.y1));
        expect(ex.profile.top[i] - top, `${kind} Abschnitt ${i}`).toBeLessThanOrEqual(0.25);
      }
    });
  }

  it('Tanks, Aggregat, Reifen, Müllsäcke: Körper bleiben innerhalb der Modellmaße', () => {
    const size = (id: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, `../public/assets/props/${id}.gltf.json`), 'utf8')).asset.extras.size as number[];
    for (const kind of ['tank', 'tankpair', 'generator', 'forklift', 'palletjack'] as const) {
      const [sx, sy, sz] = size(kind);
      for (const p of COVER_PARTS[kind]) {
        expect(p.hx, kind).toBeLessThanOrEqual(sx / 2 + 0.01);
        expect(p.y1, kind).toBeLessThanOrEqual(sy);
        expect(Math.max(-p.z0, p.z1), kind).toBeLessThanOrEqual(sz / 2 + 0.01);
      }
    }
    // Stapel: fünf bzw. drei liegende Reifen
    const tyre = size('tyre');
    expect(COVER_PARTS.tyres[0].y1).toBeLessThanOrEqual(tyre[2] * 5 + 0.01);
    expect(COVER_PARTS.tyres[1].y1).toBeLessThanOrEqual(tyre[2] * 3 + 0.01);
    for (const p of COVER_PARTS.tyres) expect(p.hx).toBeLessThanOrEqual(tyre[0] / 2 + 0.01);
    // Paletten: sechs leere übereinander bzw. eine unter der Ladung
    const pallet = size('pallet');
    for (const k of ['pallets', 'pallet_load'] as const) for (const p of COVER_PARTS[k]) expect(p.hx, k).toBeLessThanOrEqual(pallet[0] / 2 + 0.01);
    expect(COVER_PARTS.pallets[0].y1).toBeLessThanOrEqual(pallet[1] * 6 + 0.01);
    expect(COVER_PARTS.trashbags[0].y1).toBeLessThanOrEqual(size('trashbag')[1]);
  });

  it('Orte auf Ironworks und Frostline: Körper bleiben innerhalb der Modellmaße', () => {
    const size = (id: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, `../public/assets/props/${id}.gltf.json`), 'utf8')).asset.extras.size as number[];
    // lift: Höhe, um die das Modell auf seinem gezeichneten Untergestell steht; darunter gelten die Maße des Gestells
    for (const [kind, lift] of [['fisher', 0.5], ['press', 0], ['lathe', 0.48], ['anchor', 0], ['cranehook', 0], ['bunk', 0], ['mammoth', 1.05], ['submarine', 0.55], ['oldgen', 0], ['microscope', 0]] as const) {
      const [sx, sy, sz] = size(kind);
      for (const p of COVER_PARTS[kind]) {
        expect(p.y1, kind).toBeLessThanOrEqual(lift + sy + 0.001);
        if (p.y0 < lift) continue;
        expect(Math.abs(p.x ?? 0) + p.hx, kind).toBeLessThanOrEqual(sx / 2 + 0.01);
        expect(Math.max(-p.z0, p.z1), kind).toBeLessThanOrEqual(sz / 2 + 0.01);
      }
    }
  });

  it('Orte der Zombie-Maps: Körper bleiben innerhalb der Modellmaße', () => {
    // Das Wrack behält den Ursprung in der Rumpfmitte, deshalb zählt die Spannweite aller Körper zusammen
    for (const kind of ['tram', 'metrocar', 'carousel', 'steamloco', 'watertower', 'wreck', 'wreckwing'] as const) {
      const [sx, sy, sz] = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../public/assets/props/${kind}.gltf.json`), 'utf8')).asset.extras.size as number[];
      const P = COVER_PARTS[kind];
      expect(Math.max(...P.map((p) => (p.x ?? 0) + p.hx)) - Math.min(...P.map((p) => (p.x ?? 0) - p.hx)), kind).toBeLessThanOrEqual(sx + 0.02);
      expect(Math.max(...P.map((p) => p.z1)) - Math.min(...P.map((p) => p.z0)), kind).toBeLessThanOrEqual(sz + 0.02);
      expect(Math.max(...P.map((p) => p.y1)), kind).toBeLessThanOrEqual(sy + 0.01);
    }
  });

  it('Zombie-Maps: Deckungen stecken nicht in anderen Körpern, nur benötigte Modelle werden geladen', () => {
    for (const id of ['ze_outbreak', 'ze_lasttrain', 'ze_whiteout']) {
      const map = getMap(id);
      const covers = map.decor.filter((d) => isCoverProp(d.kind) && d.kind !== 'trashbags');
      expect(covers.length, id).toBeGreaterThanOrEqual(8);
      for (const d of covers) {
        expect(Math.abs(Math.sin(2 * (d.yaw ?? 0))), `${id} ${d.kind}`).toBeLessThan(1e-9);
        const parts = COVER_PARTS[d.kind as CoverPropKind];
        const c = Math.round(Math.cos(d.yaw ?? 0)),
          s = Math.round(Math.sin(d.yaw ?? 0));
        for (const p of parts) {
          const ends = [(p.x ?? 0) - p.hx, (p.x ?? 0) + p.hx].flatMap((x) => [p.z0, p.z1].map((z) => [x, z]));
          const xs = ends.map(([x, z]) => d.pos.x + x * c + z * s);
          const zs = ends.map(([x, z]) => d.pos.z - x * s + z * c);
          const a = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), y0: d.pos.y + p.y0, y1: d.pos.y + p.y1 };
          const own = map.brushes.some((b) => b.style === 'proxy' && Math.abs(b.min.x - a.x0) < 1e-6 && Math.abs(b.max.x - a.x1) < 1e-6 && Math.abs(b.min.z - a.z0) < 1e-6 && Math.abs(b.max.y - a.y1) < 1e-6);
          expect(own, `${id} ${d.kind} bei ${d.pos.x},${d.pos.z}: Kollision fehlt`).toBe(true);
          for (const b of map.brushes) {
            if (b.noCollide || b.style === 'proxy' || b.max.y < 0.2) continue;
            const e = 0.02;
            const hit = b.min.x < a.x1 - e && b.max.x > a.x0 + e && b.min.z < a.z1 - e && b.max.z > a.z0 + e && b.min.y < a.y1 - e && b.max.y > a.y0 + e;
            expect(hit, `${id}: ${b.mat} ${b.style ?? ''} (${b.min.x},${b.min.z}..${b.max.x},${b.max.z}) in ${d.kind} bei ${d.pos.x},${d.pos.z}`).toBe(false);
          }
        }
        // gezeichnete Orte (places.ts) brauchen kein Modell
        if (!(PLACE_KINDS as readonly string[]).includes(d.kind)) expect(propsFor(map)).toContain(PART_OF[d.kind] ?? d.kind);
      }
    }
    expect(propsFor(getMap('dustfront'))).not.toContain('railtank');
    for (const id of ['steamloco', 'wreck', 'tram']) expect(propsFor(getMap('dustfront'))).not.toContain(id);
  });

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
