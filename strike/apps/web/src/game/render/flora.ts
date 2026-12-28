import { domeHeight, hash32, type MapDef } from '@strike/shared';
import type { HousePart } from './gardenFace';
import type { TreeSpot } from './trees';

/**
 * Regenwald-Pflanzen auf Terrarium (props/flora.gltf.json aus tools/assets/convert_garden.mjs): Unterholz auf den Inseln,
 * hohe Pflanzen auf Fels und Dächern unter der Kuppel, Ranken an Wänden, Bewuchs der Pflanzkübel und Hecken.
 *
 * Pflanzen haben keine Kollision. Wo Spieler hinkommen, bleiben sie deshalb unter `LOW` Metern: Niemand soll hinter Laub
 * verschwinden, durch das Kugeln fliegen. Hohes steht nur dort, wo keiner hinkommt.
 */
export const LOW = 1.1;
/** Größe im Modell: Halbmesser und Höhe (m) */
export const PLANTS = {
  palm_1: [1.8, 5.0], palm_2: [2.2, 7.0], palm_3: [1.6, 5.7],
  banana_1: [1.4, 2.7], banana_2: [1.4, 2.8],
  monstera_1: [1.7, 2.5], monstera_2: [1.6, 2.8], monstera_3: [1.7, 2.4], monstera_4: [1.9, 2.4],
  fern_1: [0.9, 0.69], fern_2: [0.95, 0.71], fern_3: [0.95, 0.69],
  taro: [1.0, 1.15], alocasia: [0.8, 1.35], bromeliad: [0.23, 0.42],
  ivy: [1.0, 2.4],
  lettuce: [0.18, 0.2],
  salad: [0.18, 0.2],
} as const satisfies Record<string, readonly [number, number]>;
export type PlantId = keyof typeof PLANTS;

const FERNS: PlantId[] = ['fern_1', 'fern_2', 'fern_3'];
const TALL: PlantId[] = ['palm_1', 'palm_3', 'banana_1', 'banana_2', 'monstera_1', 'monstera_2', 'monstera_3', 'monstera_4'];

/** Salatsorten (multipliziert mit der grünen Textur) */
const LETTUCE = [0xffffff, 0x9cc49a, [0.8, 0.13, 4.5], 0xf4ffd0] as const;

export function planFlora(map: MapDef, detail: number, houses: readonly HousePart[] = []): TreeSpot[] {
  const out: TreeSpot[] = [];
  const thick = detail >= 0.5 ? 1 : 0.5;
  const rnd = (...k: number[]) => (hash32(...(k.map((v) => Math.round(v * 10)) as [number, number, number])) % 10000) / 10000;
  const put = (p: PlantId, x: number, y: number, z: number, yaw: number, scale: number, o: Partial<TreeSpot> = {}) =>
    out.push({ id: p === 'salad' ? p : `flora/${p}`, x, y, z, yaw, scale, area: Math.hypot(x, z) < 27 ? 'dome' : x < 0 ? 'west' : 'ost', ...o });
  /** auf Höhe `max` begrenzt */
  const low = (p: PlantId, x: number, y: number, z: number, seed: number, max: number) => put(p, x, y, z, seed * 6.28, Math.min(1.15, max / PLANTS[p][1]) * (0.8 + 0.2 * rnd(x, z, 5)));

  const trunks = map.decor.filter((d) => d.kind === 'jungletree');
  map.decor.forEach((d, n) => {
    const { x, y, z } = d.pos,
      w = d.size?.x ?? 0,
      l = d.size?.z ?? 0;
    switch (d.kind) {
      case 'fernbed': {
        // Unterholz im versetzten Raster, um die Stämme frei
        const step = 0.95 / Math.sqrt(thick);
        for (let i = 0; i * step < w; i++)
          for (let j = 0; j * step < l; j++) {
            const px = x - w / 2 + 0.35 + Math.min(w - 0.7, (i + 0.25 + 0.5 * rnd(n, i, j)) * step),
              pz = z - l / 2 + 0.35 + Math.min(l - 0.7, (j + 0.25 + 0.5 * rnd(n, i, j + 50)) * step),
              r = rnd(px, pz, 3);
            const near = Math.min(...trunks.map((t) => Math.hypot(t.pos.x - px, t.pos.z - pz)));
            if (near < 1.15) continue;
            const p: PlantId = r < 0.62 ? FERNS[Math.floor(r * 4.83)] : r < 0.76 ? 'taro' : r < 0.9 ? 'alocasia' : 'bromeliad';
            low(p, px, y - 0.02, pz, rnd(px, pz, 4), p === 'bromeliad' ? 0.5 : LOW - 0.15);
          }
        break;
      }
      case 'jungletree':
        // Bromelien und Farne auf dem Stamm, über Kopfhöhe
        for (let i = 0; i < 6; i++) {
          const a = i * 1.9 + rnd(n, i, 1),
            h = 2.6 + i * 0.75,
            r = 0.56 - 0.03 * i;
          put(i % 3 === 2 ? 'fern_1' : 'bromeliad', x + Math.sin(a) * r, y + h, z + Math.cos(a) * r, a, i % 3 === 2 ? 0.5 : 0.95, { tilt: 0.75 });
        }
        break;
      case 'basalt': {
        const h = d.size!.y,
          top = y + h;
        if (y < 0.5 && h < 3) {
          // Stufen: nur kleine Farne in den Ecken zum Fels hin
          const sx = Math.sign(-x) || 1,
            sz = Math.sign(-z) || 1;
          low('fern_2', x + sx * (w / 2 - 0.25), top - 0.04, z + sz * (l / 2 - 0.35), rnd(n, 1), 0.42);
          put('bromeliad', x - sx * (w / 2 - 0.3), top - 0.02, z - sz * (l / 2 - 0.3), rnd(n, 2) * 6, 0.7);
          break;
        }
        const count = Math.round((w * l) / 4.2);
        for (let i = 0; i < count; i++) {
          const px = x + (rnd(n, i, 6) - 0.5) * (w - 1.2),
            pz = z + (rnd(n, i, 7) - 0.5) * (l - 1.2);
          // Lippe des Wasserfalls bleibt frei
          if (Math.abs(px) < 2.6 && pz > 2.2) continue;
          put(TALL[Math.floor(rnd(n, i, 8) * TALL.length)], px, top - 0.25, pz, rnd(n, i, 9) * 6.28, 0.7 + 0.35 * rnd(n, i, 10));
        }
        // Farne neigen sich über die Kante
        const edge = Math.round((w + l) * 0.9 * thick);
        for (let i = 0; i < edge; i++) {
          const along = (rnd(n, i, 11) - 0.5) * 0.9,
            s = i % 2 ? 1 : -1,
            byX = i % 4 < 2;
          const px = byX ? x + along * w : x + s * (w / 2 - 0.2),
            pz = byX ? z + s * (l / 2 - 0.2) : z + along * l;
          if (Math.abs(px) < 2.5 && pz > 3.5) continue;
          put(FERNS[i % 3], px, top - 0.35, pz, byX ? (s > 0 ? 0 : Math.PI) : s > 0 ? Math.PI / 2 : -Math.PI / 2, 0.75 + 0.4 * rnd(n, i, 12), { tilt: 0.45 });
        }
        break;
      }
      case 'pond':
        for (const [px, pz] of [[x + 0.5, z + 0.8], [x + 0.9, d.to!.z - 0.5], [d.to!.x - 0.5, z + 1.1], [d.to!.x - 1.1, d.to!.z - 0.45]]) low('taro', px, 0.02, pz, rnd(px, pz), 1.0);
        break;
      case 'vines': {
        // Ranken nebeneinander, die Länge streckt das Modell
        const yaw = d.yaw ?? 0,
          h = d.size!.y,
          c = Math.max(1, Math.round((w / 1.15) * thick));
        for (let i = 0; i < c; i++) {
          const u = -w / 2 + (w * (i + 0.5)) / c + (rnd(n, i, 13) - 0.5) * 0.3,
            len = h * (0.6 + 0.4 * rnd(n, i, 14)),
            sc = 0.8 + 0.25 * rnd(n, i, 15);
          put('ivy', x + Math.cos(yaw) * u, y + 0.12, z - Math.sin(yaw) * u, yaw, sc, { tall: len / (PLANTS.ivy[1] * sc) });
        }
        break;
      }
      case 'greenwall': {
        const h = d.size!.y;
        const yaw = d.yaw ?? 0,
          [c, q] = [Math.cos(yaw), Math.sin(yaw)];
        for (const s of [-1, 1])
          for (let i = 0; i < Math.round(w / 0.9); i++) {
            const u = -w / 2 + 0.45 + i * 0.9,
              o = s * (l / 2 - 0.2);
            put('ivy', x + c * u + q * o, y + h + 0.02, z - q * u + c * o, yaw + (s > 0 ? 0 : Math.PI), 0.72, { tall: (h - 0.55) / (PLANTS.ivy[1] * 0.72) });
          }
        break;
      }
      case 'growrack':
      case 'growbed': {
        // Gewächshaus auf Frostline: dasselbe Salatmodell als eigene kleine Datei (tools/assets/split_plant.py)
        const c = Math.cos(d.yaw ?? 0),
          s = Math.sin(d.yaw ?? 0),
          bed = d.kind === 'growbed';
        for (let l = 0; l < (bed ? 1 : 3); l++)
          for (let j = 0; j < (bed ? 3 : 2); j++)
            for (let i = 0, N = Math.round((bed ? 13 : 8) * (thick < 1 ? 0.6 : 1)); i < N; i++) {
              const t = ((i + 0.5) / N - 0.5) * (bed ? 3.8 : 2.44) + (rnd(n, i, j + l * 9) - 0.5) * 0.04,
                r = (bed ? -0.34 : -0.16) + j * (bed ? 0.34 : 0.33);
              const [u, w] = bed ? [r, t] : [t, r];
              put('salad', x + u * c + w * s, y + (bed ? 0.72 : 0.38 + l * 0.68), z - u * s + w * c, rnd(n, i, j + l * 7) * 6.28, (bed ? 1.05 : 0.82) + 0.3 * rnd(n, i, j + l * 5), { tint: LETTUCE[(bed ? j + n : l + n) % 4] });
            }
        break;
      }
      case 'hydrorack':
      case 'hydrobed': {
        // Salat in Reihen: grün, dunkelgrün, rot und hellgrün, je Rinne eine Sorte
        const c = Math.cos(d.yaw ?? 0),
          s = Math.sin(d.yaw ?? 0);
        const row = (y0: number, lz: number, kind: number, half: number) => {
          const count = Math.round(((half * 2) / 0.29) * (thick < 1 ? 0.6 : 1));
          for (let i = 0; i < count; i++) {
            const u = -half + ((i + 0.5) / count) * half * 2,
              w = lz + (rnd(n, i, y0 * 9 + lz) - 0.5) * 0.05;
            put('lettuce', x + u * c + w * s, y + y0, z - u * s + w * c, rnd(n, i, y0 * 7 + lz) * 6.28, 1.02 + 0.28 * rnd(n, i, y0 * 5 + lz), { tint: LETTUCE[kind % 4] });
          }
        };
        if (d.kind === 'hydrobed') for (let r = 0; r < 4; r++) row(1.0, -0.51 + r * 0.34, r < 2 ? n % 2 : 2 + (n % 2), 2.35);
        else for (let l = 0; l < 3; l++) for (const q of [-1, 1]) row(0.385 + l * 0.75, q * 0.29, n + l + (q > 0 ? 2 : 0), 2.38);
        break;
      }
      case 'planterbig': {
        const palm = (['palm_1', 'palm_3', 'palm_2'] as const)[n % 3];
        put(palm, x, y + 0.55, z, rnd(n, 16) * 6.28, 0.92);
        for (let i = 0; i < 8; i++) {
          const a = i * 0.785 + 0.3 * rnd(n, i, 17),
            r = 0.72 + 0.18 * rnd(n, i, 18);
          low(i % 4 === 3 ? 'bromeliad' : FERNS[i % 3], x + Math.sin(a) * r, y + 0.55, z + Math.cos(a) * r, rnd(n, i, 19), 0.46);
        }
        break;
      }
      case 'palmbed': {
        // Palmenhaus: zwei bis drei Palmen je Trog bis unter das Glas, am Rand Farne und Bromelien
        const h = d.size!.y,
          c = Math.max(2, Math.round(w / 1.6));
        for (let i = 0; i < c; i++) {
          const p = (['palm_1', 'banana_1', 'palm_3', 'banana_2'] as const)[(n + i) % 4];
          put(p, x - w / 2 + (w * (i + 0.5)) / c, y + h - 0.08, z + (i % 2 ? 0.35 : -0.35), rnd(n, i, 26) * 6.28, p.startsWith('palm') ? 0.95 : 1.1);
        }
        for (let i = 0; i < w * 3.4 * thick; i++) {
          const s = i % 2 ? 1 : -1;
          low(i % 5 === 4 ? 'bromeliad' : FERNS[i % 3], x - w / 2 + 0.35 + rnd(n, i, 27) * (w - 0.7), y + h - 0.08, z + s * (l / 2 - 0.4), rnd(n, i, 28), 0.5);
        }
        break;
      }
      case 'trunk':
        for (let i = 0; i < w * 1.6; i++) low(i % 3 === 2 ? 'bromeliad' : FERNS[i % 3], x - w / 2 + 0.3 + rnd(n, i, 29) * (w - 0.6), y + d.size!.y - 0.1, z + (rnd(n, i, 30) - 0.5) * 0.5, rnd(n, i, 31), 0.34);
        break;
      case 'planttub': {
        // Kübel in Raumecken: hoch, aber schlank
        const p = (['monstera_3', 'banana_1', 'monstera_1', 'alocasia'] as const)[n % 4];
        put(p, x, y + 0.45, z, rnd(n, 24) * 6.28, p === 'alocasia' ? 1.1 : 0.62);
        break;
      }
      case 'vitrine':
        for (const [i, u] of [-0.56, 0, 0.56].entries()) put((['fern_2', 'bromeliad', 'fern_1'] as const)[i], x + u * Math.cos(d.yaw ?? 0), y + 0.86, z - u * Math.sin(d.yaw ?? 0), rnd(n, i, 25) * 6.28, i === 1 ? 0.75 : 0.26);
        break;
      case 'glassdome': {
        // Pflanzen auf den Dächern, die unter der Kuppel liegen: ein grüner Ring rund um den Regenwald
        const R = d.size!.x,
          D = { r: R, y: d.pos.y, h: d.size!.y };
        const roof = (px: number, pz: number) => {
          let top = 0;
          for (const b of map.brushes) if (!b.noCollide && b.mat !== 'glass' && b.mat !== 'clip' && px > b.min.x - 0.1 && px < b.max.x + 0.1 && pz > b.min.z - 0.1 && pz < b.max.z + 0.1) top = Math.max(top, b.max.y);
          return top;
        };
        const rings: [number, number][] = [[24.2, 40], [21.6, 34], [18.6, 26]];
        for (const [r, c] of rings)
          for (let i = 0; i < c * thick; i++) {
            const a = (i / (c * thick)) * Math.PI * 2 + rnd(i, r, 20) * 0.1,
              px = Math.sin(a) * r,
              pz = Math.cos(a) * r,
              top = roof(px, pz);
            if (top < 6.5 || top > 10) continue;
            const room = domeHeight(r + 0.6, D) - top;
            const p = TALL[Math.floor(rnd(i, r, 21) * TALL.length)],
              s = Math.min(1.1, (room - 0.3) / PLANTS[p][1], (R - 0.6 - r) / (PLANTS[p][0] * 0.55));
            if (s < 0.35) put(FERNS[i % 3], px, top - 0.03, pz, a, 1.1);
            else put(p, px, top - 0.05, pz, rnd(i, r, 22) * 6.28, s * (0.85 + 0.15 * rnd(i, r, 23)));
          }
        break;
      }
    }
  });
  // Bepflanzte Hauswände: Efeu und Farne im Wechsel vor dem Laubtuch, flach an der Wand
  houses.forEach((p, n) => {
    if (p.kind !== 'green') return;
    const yaw = Math.atan2(p.n[0], p.n[2]),
      [c, s] = [Math.cos(yaw), Math.sin(yaw)],
      at = (u: number, v: number, o: number): [number, number, number] => [p.at[0] + c * u + s * o, p.at[1] + v, p.at[2] - s * u + c * o];
    const cols = Math.max(1, Math.round((p.w / 1.15) * thick)),
      rows = Math.max(1, Math.round(p.h / 2));
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const [px, py, pz] = at(-p.w / 2 + (p.w * (i + 0.5)) / cols, p.h * (1 - j / rows) + 0.02, 0.06);
        put('ivy', px, py, pz, yaw, 0.74, { tall: (p.h / rows + 0.1) / (PLANTS.ivy[1] * 0.74), ...(rnd(n, i, j + 32) < 0.3 ? { tint: 0xd8f0a8 } : {}) });
      }
  });
  return out;
}
