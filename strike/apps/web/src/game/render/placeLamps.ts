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
/** Zombie-Karten */
const ZOMBIE: Partial<Record<Decor['kind'], Local[]>> = {
  carousel: [0, 1, 2, 3, 4, 5].map((i) => [Math.sin(i * 1.047) * 2.4, 4.3, Math.cos(i * 1.047) * 2.4, 0xffc070, 2.2, 10, DOWN] as const),
  ferris: [
    [0, 3.2, 2.6, 0xffc070, 2.4, 11],
    [0, 10, 2.4, 0xffb060, 3, 16, FRONT],
    [-5.2, 6, 1.4, 0xffb060, 1.8, 12, FRONT],
    [5.2, 6, 1.4, 0xffb060, 1.8, 12, FRONT],
    [3.55, 1.9, 3.6, 0xffdca8, 1, 5, FRONT],
  ],
  fairgate: [-1, 1].flatMap((s) => [-3, 0, 3].map((x) => [x, 5.4, s * 0.7, 0xffa050, 2.2, 11, [0, -0.4, s]] as const)),
  fairbooth: [
    [-1.1, 2.5, 0.8, 0xffc880, 2, 7],
    [1.1, 2.5, 0.8, 0xffc880, 2, 7],
    [0, 3.4, 1.6, 0xffb868, 1.4, 8, FRONT],
  ],
  ticketbooth: [[0, 1.9, 0.9, 0xffdca8, 1.2, 6, FRONT]],
  tram: [-3, 0, 3].map((z) => [0, 2.4, z, 0xffdca8, 1.2, 6] as const),
  metrocar: [-4, 0, 4].map((z) => [0, 2.7, z, 0xe8f4ff, 1.6, 7] as const),
  stationsign: [[0, 0, 0.3, 0xbcd4ff, 0.8, 6, FRONT], [0, 0, -0.3, 0xbcd4ff, 0.8, 6, [0, 0, -1]]],
  decon: [
    [0, 2.2, -1.6, 0xd8f4ff, 2, 7, DOWN],
    [0, 2.2, 1.6, 0xd8f4ff, 2, 7, DOWN],
    [0, 3.1, 3.2, 0xffc040, 1.2, 6, FRONT],
    [0, 3.1, -3.2, 0xffc040, 1.2, 6, [0, 0, -1]],
  ],
  cinema: [
    ...[-3.3, 0, 3.3].map((x) => [x, 3.3, 1.5, 0xffd898, 2.8, 10, DOWN] as const),
    ...[-3, 0, 3].map((x) => [x, 3.9, 2.8, 0xfff0d0, 2, 11, FRONT] as const),
    [-4.9, 7.2, 1, 0xff5070, 2, 12],
  ],
  clinic: [
    [-2, 3, 1.2, 0xe8f8ff, 1.6, 8, DOWN],
    [2, 3, 1.2, 0xe8f8ff, 1.6, 8, DOWN],
    [0, 3.8, 2.4, 0xff5040, 2, 10, FRONT],
  ],
  canopy: [-4.5, -1.5, 1.5, 4.5].map((x) => [x, 3.9, 0, 0xffd9a0, 2.4, 10, DOWN] as const),
  stationfront: [
    ...[-4.9, 0, 4.9].map((x) => [x, 2.2, 0.7, 0xffc880, 2.2, 9, FRONT] as const),
    ...[-1.8, 1.8].map((x) => [x, 3.5, 1.2, 0xffd9a0, 1.8, 8, DOWN] as const),
    [0, 7.9, 0.9, 0xfff0d0, 1.4, 9, FRONT],
  ],
  depboard: [[0, 0, 0.4, 0xffd070, 0.9, 6, FRONT], [0, 0, -0.4, 0xffd070, 0.9, 6, [0, 0, -1]]],
  signalbridge: [
    ...[-6, 0, 6].map((x) => [x, 6.1, 0, 0xffe6b8, 2.6, 13, DOWN] as const),
    [-4, 6.6, -0.8, 0xff3020, 1.6, 9, [0, 0, -1]],
    [4, 6.6, 0.8, 0xff3020, 1.6, 9, FRONT],
  ],
  steamloco: [
    [0, 1.6, 11.2, 0xfff0c8, 2.6, 13, FRONT],
    [0, 2.4, -2.2, 0xff7a24, 1.6, 6],
  ],
  switchgear: [[0, 1.6, 0.6, 0xffb060, 1.0, 5, FRONT]],
  genset: [[-2.85, 1.7, 0.9, 0x90ffc0, 0.6, 4, FRONT], [0.7, 2.6, 0, 0xffb060, 1.4, 7]],
  snowcat: [[0, 2.7, 1.9, 0xfff0d0, 2, 11, FRONT]],
};
/** Ironworks und Frostline */
const NORTH: Partial<Record<Decor['kind'], Local[]>> = {
  furnace: [
    [0, 1.3, 1.5, 0xff8a30, 5, 13, FRONT],
    [0, 0.5, 1.9, 0xff6a1a, 2.4, 7],
  ],
  ladle: [
    [0, 3.0, -0.8, 0xff7a24, 4.2, 12],
    [0, 1.5, 0.95, 0xff5a18, 1.6, 5],
  ],
  workgate: [-4.5, -1.5, 1.5, 4.5].flatMap((x) => [0.8, -0.8].map((z) => [x, 6.5, z, 0xffd9a0, 1.8, 10, DOWN] as const)),
  containerbar: [
    [-1.6, 2.1, 0.2, 0xffb060, 2.4, 6],
    [0.6, 2.1, 0.2, 0xffb060, 2.4, 6],
    [-0.8, 2.2, 1.6, 0xffc070, 2, 7],
    [-0.8, 2.95, 1.4, 0xffa850, 1.4, 8, FRONT],
  ],
  shunter: [[0, 1.45, 4.5, 0xfff0c8, 1.6, 9, FRONT]],
  gatebooth: [[0, 1.8, 0.9, 0xffe0a8, 0.9, 5, FRONT]],
  controldesk: [[0, 1.2, 0.2, 0xffc890, 0.8, 4, FRONT]],
  trackboard: [[0, 0, 0.2, 0xc8ffd8, 0.8, 5, FRONT]],
  // Frostline
  growrack: [[0, 1.9, 0.55, 0xff50d0, 2, 7, FRONT], [0, 0.75, 0.55, 0xff50d0, 1.4, 6, FRONT]],
  growbed: [-1.2, 1.2].map((z) => [0, 2.5, z, 0xff60d8, 4, 9, DOWN] as const),
  icecores: [1.15, -1.15].flatMap((z) => [-1.6, 1.6].map((x) => [x, 1.3, z, 0x70d8ff, 1.5, 6, [0, 0, Math.sign(z)]] as const)),
  labbench: [[-0.55, 1.3, 0.8, 0xa8e8ff, 0.5, 4, FRONT]],
  mammoth: [
    [0.7, 1.25, 0.9, 0xffe2b8, 1.8, 8],
    [-0.7, 1.25, -2.2, 0xffe2b8, 1.8, 8],
  ],
  derrick: [[0, 3.05, 0, 0xffe0b0, 2.4, 9, DOWN]],
  igloo: [[0.2, 0.5, 2.6, 0xffa048, 1.2, 4]],
  bunkerdoor: [
    [2.2, 4.95, 1.3, 0xeaf6ff, 3.4, 12, DOWN],
    [-2.2, 4.95, 1.3, 0xeaf6ff, 3.4, 12, DOWN],
    [3.95, 4.5, 1.3, 0xff4a24, 1.2, 6, FRONT],
    [-3.95, 4.5, 1.3, 0xff4a24, 1.2, 6, FRONT],
  ],
  polarbar: [
    [-1, 1.9, 0.4, 0xffc890, 1.8, 6],
    [1, 1.9, 0.4, 0xffc890, 1.8, 6],
    [0, 1.5, -0.5, 0x60d0ff, 1.6, 5, FRONT],
    [0, 2.5, 0.95, 0x60c8ff, 1, 6, FRONT],
  ],
  radarconsole: [[0, 1.15, 0.3, 0x70ffb0, 1, 5, FRONT]],
  situation: [[0, 0, 0.25, 0x60d0f0, 1.1, 6, FRONT]],
};

/** Terrarium */
const GARDEN: Partial<Record<Decor['kind'], Local[]>> = {
  growlight: [-1.7, 0, 1.7].map((x) => [x, -0.05, 0, 0xff62d0, 3.4, 11, DOWN] as const),
  algaetower: [0, 1, 2, 3].flatMap((i) => [1.6, 3.6].map((y) => [Math.sin(i * 1.571) * 1.4, y, Math.cos(i * 1.571) * 1.4, 0x9cff50, 1.5, 7, [Math.sin(i * 1.571), 0, Math.cos(i * 1.571)]] as const)),
  algaerow: [-1.5, 1.5].flatMap((x) => [-1, 1].map((s) => [x, 1.5, s * 0.6, 0x9cff50, 1.5, 6.5, [0, 0, s]] as const)),
  hydrorack: [-1.5, 1.5].flatMap((x) => [-1, 1].flatMap((s) => [[x, 0.85, s * 0.5, 0xff62d0, 1, 5, [0, 0, s]] as const, [x, 1.65, s * 0.5, 0xff86dc, 1, 5, [0, 0, s]] as const])),
  infodesk: [-1.2, 1.2].map((x) => [x, 0.5, 0.6, 0x9dffc8, 0.7, 4, FRONT] as const),
  seedshelf: [[0, 2.2, 0.5, 0xd8fff0, 1.5, 6, FRONT]],
  glowcaps: [[0, 0.75, 0.35, 0x86ffd6, 1.7, 6, FRONT]],
  seeddoor: [[0, 0, 0.3, 0xffc25a, 1.3, 6, FRONT]],
  pendant: [[0, 0.02, 0, 0xffcf96, 1.5, 6, DOWN]],
  ringlamp: [0, 1, 2, 3, 4, 5].map((i) => [Math.sin(i * 1.047) * 1.9, -0.08, Math.cos(i * 1.047) * 1.9, 0xffe6c4, 0.8, 8, DOWN] as const),
  cafeback: [-1.5, 0, 1.5].map((x) => [x, 1.8, 0.2, 0xffd6a0, 0.9, 5, FRONT] as const),
  labcabinet: [[0, 1.6, 0.35, 0xe8fff4, 0.4, 4, FRONT]],
  monotrain: [-6, 0, 6].flatMap((x) => [-1, 1].map((s) => [x, 2.1, s * 1.45, 0xeafff6, 1.3, 7, [0, 0, s]] as const)),
};

export function placeLamps(d: Decor): PlaceLamp[] {
  const bulbs = d.kind === 'festoon';
  if (d.kind === 'meltchannel' && d.to) {
    const at = (t: number): [number, number, number] => [d.pos.x + (d.to!.x - d.pos.x) * t, d.pos.y + 0.35, d.pos.z + (d.to!.z - d.pos.z) * t];
    return [0.15, 0.4, 0.65, 0.9].map((t) => ({ p: at(t), color: 0xff7a24, k: 1.5, dist: 6 }));
  }
  if ((d.kind === 'garland' || bulbs) && d.to) {
    const out: PlaceLamp[] = [];
    const drop = bulbs ? 0.3 : 0.8;
    const len = Math.hypot(d.to.x - d.pos.x, d.to.z - d.pos.z),
      n = Math.max(2, Math.round(len / 4));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      out.push({ p: [d.pos.x + (d.to.x - d.pos.x) * t, d.pos.y + (bulbs ? (d.to.y - d.pos.y) * t : 0) - drop - 0.5 * (1 - (2 * t - 1) ** 2), d.pos.z + (d.to.z - d.pos.z) * t], color: bulbs ? 0xffc070 : 0xff8a50, k: 1.9, dist: 9 });
    }
    return out;
  }
  const list = NIGHT[d.kind] ?? DAY[d.kind] ?? NORTH[d.kind] ?? GARDEN[d.kind] ?? ZOMBIE[d.kind];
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
