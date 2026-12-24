import type { Decor } from '@strike/shared';

/** Leuchtende Teile der unverwechselbaren Orte (places.ts) als Lampen für das vorberechnete Licht (tools/gi) */
export interface PlaceLamp {
  /** Weltposition */
  p: [number, number, number];
  color: number;
  k: number;
  dist: number;
  /** Hauptrichtung (Welt); ohne: rundum */
  n?: [number, number, number];
}
/** lokal: x, y, z, Farbe, Stärke, Reichweite, Richtung */
type Local = readonly [number, number, number, number, number, number, (readonly [number, number, number])?];
const FRONT = [0, 0, 1] as const,
  DOWN = [0, -1, 0] as const;
const shop = (color: number, k = 2.6): Local[] => [
  [-1.6, 1.7, 0.45, color, k, 9, FRONT],
  [0.4, 1.7, 0.45, color, k, 9, FRONT],
  [0, 2.9, 0.5, color, k * 0.7, 9, FRONT],
];
const NIGHT: Partial<Record<Decor['kind'], Local[]>> = {
  shop_laundry: shop(0xbfeaff),
  shop_flowers: shop(0xffd0e0),
  shop_records: shop(0xb07aff, 1.8),
  shop_pharmacy: shop(0xc8ffdc),
  metrohall: [-6, -2, 2, 6].map((x) => [x, 3.25, 0, 0xeaf4ff, 3, 10, DOWN] as const),
  yatai: [
    [0, 2.05, 0.1, 0xffb060, 2, 6],
    [0, 1.9, 0.9, 0xff6a3a, 1.2, 6],
  ],
  ramenbar: [-4, 0, 4].flatMap((x) => [[x, 2.15, 0.2, 0xffa860, 2.2, 7] as const, [x, 2.55, 1.2, 0xffe0b0, 1.4, 7, FRONT] as const]),
  toro: [[0, 1.45, 0, 0xffc070, 1, 5]],
  claw: [[0, 1.5, 0.7, 0xff9ad0, 0.8, 5, FRONT]],
  marketgate: [[0, 3.2, 0.5, 0xff5a3a, 1.5, 8], [0, 3.2, -0.5, 0xff5a3a, 1.5, 8]],
  backbar: [[0, 1.4, 0.5, 0xff8ac0, 1.6, 6, FRONT]],
};
const DAY: Partial<Record<Decor['kind'], Local[]>> = {
  gasroof: [-2.2, 2.2].flatMap((x) => [-2.9, 0, 2.9].map((z) => [x, 4.05, z, 0xfff2dc, 1.6, 9, DOWN] as const)),
  shop_fuel: shop(0xfff0d8, 1.4),
  mlantern: [[0, 0.2, 0, 0xffb860, 1.4, 6]],
  kiln: [[0, 0.3, 1.3, 0xff6a1a, 1.6, 5, FRONT]],
};

export function placeLamps(d: Decor): PlaceLamp[] {
  if (d.kind === 'garland' && d.to) {
    const out: PlaceLamp[] = [];
    const len = Math.hypot(d.to.x - d.pos.x, d.to.z - d.pos.z),
      n = Math.max(2, Math.round(len / 4));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      out.push({ p: [d.pos.x + (d.to.x - d.pos.x) * t, d.pos.y - 0.8 - 0.5 * (1 - (2 * t - 1) ** 2), d.pos.z + (d.to.z - d.pos.z) * t], color: 0xff8a50, k: 1.9, dist: 9 });
    }
    return out;
  }
  const list = NIGHT[d.kind] ?? DAY[d.kind];
  if (!list) return [];
  const c = Math.cos(d.yaw ?? 0),
    s = Math.sin(d.yaw ?? 0);
  return list.map(([x, y, z, color, k, dist, n]) => ({
    p: [d.pos.x + x * c + z * s, d.pos.y + y, d.pos.z - x * s + z * c],
    color,
    k,
    dist,
    n: n && [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c],
  }));
}
