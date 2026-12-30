import * as THREE from 'three';
import { hash32, type Brush, type MaterialId, type ThemeId } from '@strike/shared';
import { EDGES, exposedEdges, SolidIndex } from './bevel';
import { PHOTO_TEXTURES } from './assetManifest.gen';

/**
 * Wandverkleidungen je Umgebung (nur Optik, Kollision und Durchschuss bleiben beim Material der Map).
 *
 * Jede Wand besteht aus zwei Schichten: der Oberfläche (Putz, Trapezblech, Ziegel, Schalbeton) in einer Farbe je
 * Gebäude und dem Untergrund (Mauerwerk, Rost, rissiger Beton), der an Schadstellen durchkommt – unten, an freien
 * Ecken und unter der Dachkante öfter als in der Fläche. Dazu bei einem Teil der Gebäude ein Farbband im Erdgeschoss.
 * Hier stehen Auswahl und Werte je Fläche; gemischt wird im Shader (`textures.ts`, W_LAYER).
 */

export type UnderKey = 'under_brick_tan' | 'under_brick_old' | 'under_rust' | 'under_crack';

export interface WallSkin {
  /** Foto-Textur der Oberfläche */
  tex: string;
  /** Untergrund an Schadstellen */
  under?: UnderKey;
  /** weiche Übergänge ohne Bruchkante (Rost) */
  soft?: boolean;
  /** Zielfarben der Oberfläche (sRGB), je Gebäude eine */
  palette: number[];
  /** Stärke der Schäden: von … bis, je Gebäude */
  damage: [number, number];
  /** Farbband im Erdgeschoss: Anteil der Gebäude und Farben (sRGB) */
  band?: { chance: number; palette: number[] };
  /** Relief der Oberfläche */
  normal?: number;
  /** Lack/Putz auf Blech: nicht metallisch rechnen */
  dielectric?: boolean;
}

const DESERT_BAND = [0x6f8f98, 0x8c5a44, 0x5c7f78, 0xa4774c, 0x7d8a6a];
const NEON_BAND = [0x2e3d52, 0x4a2c48, 0x23474c, 0x51402c];

export const WALL_SKINS: Partial<Record<ThemeId, Partial<Record<MaterialId, WallSkin>>>> = {
  desert: {
    sandstone: { tex: 'wall_plaster', under: 'under_brick_tan', palette: [0xdcc096, 0xd3b083, 0xe3cfa8, 0xc99a70], damage: [0.35, 1], band: { chance: 0.5, palette: DESERT_BAND } },
    plaster: { tex: 'wall_plaster', under: 'under_brick_tan', palette: [0xd9a98a, 0xe2c9a0, 0xcfa27c, 0xdcb7a0, 0xd9cba6], damage: [0.25, 0.9], band: { chance: 0.6, palette: DESERT_BAND } },
    plaster_white: { tex: 'wall_plaster', under: 'under_brick_tan', palette: [0xe9e0cc, 0xe2dccd, 0xdde0d6, 0xece2c8], damage: [0.2, 0.9], band: { chance: 0.6, palette: DESERT_BAND } },
  },
  industrial: {
    metal: { tex: 'wall_sheet', under: 'under_rust', soft: true, dielectric: true, normal: 1.3, palette: [0x7f98a8, 0x9ba7a9, 0x5b7f93, 0xb3aa90, 0x6f8a80], damage: [0.2, 0.9] },
    metal_dark: { tex: 'wall_sheet', under: 'under_rust', soft: true, dielectric: true, normal: 1.3, palette: [0x4d5f6b, 0x5d6c60, 0x6d5748, 0x46525c], damage: [0.35, 1] },
    brick: { tex: 'wall_brick', under: 'under_crack', palette: [0xa06f55, 0x8f6450, 0xa87e62], damage: [0, 0.35], normal: 1.2 },
    concrete: { tex: 'wall_board', under: 'under_crack', palette: [0xaaa79d, 0x9da19f, 0xb5ab98], damage: [0.1, 0.6], band: { chance: 0.45, palette: [0xb98f2e, 0x41687c, 0x7c3a2e, 0x4f6354] } },
  },
  neon: {
    brick: { tex: 'wall_brick', under: 'under_crack', palette: [0x6e4a44, 0x5a4a52, 0x7a5a4c], damage: [0, 0.3], normal: 1.2 },
    concrete_dark: { tex: 'wall_board', under: 'under_crack', palette: [0x565566, 0x4a5260, 0x625a66], damage: [0.1, 0.5], band: { chance: 0.35, palette: NEON_BAND } },
    concrete: { tex: 'wall_plaster', under: 'under_brick_old', palette: [0x7a7884, 0x6c7680, 0x86797c], damage: [0.2, 0.8], band: { chance: 0.55, palette: NEON_BAND } },
    plaster: { tex: 'wall_plaster', under: 'under_brick_old', palette: [0x716b7e, 0x7d6872, 0x64777d, 0x8a7461], damage: [0.3, 1], band: { chance: 0.5, palette: NEON_BAND } },
  },
  arctic: {
    // Polar-Siedlung: farbige Blechfassaden gegen das Weiß
    metal: { tex: 'wall_sheet', under: 'under_rust', soft: true, dielectric: true, normal: 1.3, palette: [0x94372b, 0x2f6480, 0xa9b1b4, 0xae7a2c, 0x45705f], damage: [0.1, 0.6] },
    concrete: { tex: 'wall_plaster', under: 'under_crack', palette: [0xaeb0aa, 0x9aa6aa, 0xb8ad97, 0x86999f], damage: [0.15, 0.7], band: { chance: 0.6, palette: [0x35596e, 0x8a3f33, 0x4c5c63, 0x9a7434] } },
    concrete_dark: { tex: 'wall_board', under: 'under_crack', palette: [0x7d8486, 0x6f787c, 0x89857a], damage: [0.1, 0.6] },
  },
  garden: {
    // Forschungsgarten: heller, gepflegter Putz mit Farbbändern, Schalbeton
    plaster_white: { tex: 'wall_plaster', under: 'under_crack', palette: [0xe9e8de, 0xdfe3d8, 0xe8e0cf, 0xd5ddd4], damage: [0, 0.28], band: { chance: 0.6, palette: [0x4d7a62, 0x3d6b70, 0x8b9a5c, 0xb9854a] } },
    concrete: { tex: 'wall_board', under: 'under_crack', palette: [0xb8b8ae, 0xabb0a8, 0xc0b9a9], damage: [0, 0.3] },
  },
  training: {
    // Übungsgelände: heller Putz mit Farbbändern, dazwischen Sichtbeton
    concrete: { tex: 'wall_plaster', under: 'under_crack', palette: [0xc2bfb3, 0xb09a80, 0xa5b0ac], damage: [0.1, 0.5], band: { chance: 0.7, palette: [0x3a6480, 0x97603a, 0x5a6e60] } },
    concrete_dark: { tex: 'wall_board', under: 'under_crack', palette: [0x969a9b, 0x6d8290, 0xa88f78], damage: [0.1, 0.5] },
  },
  outbreak: {
    brick: { tex: 'wall_brick', under: 'under_crack', palette: [0x96664e, 0x86604e], damage: [0.1, 0.5], normal: 1.2 },
    plaster: { tex: 'wall_plaster', under: 'under_brick_old', palette: [0xa8907a, 0x9a8a7c, 0xb09a7c], damage: [0.5, 1] },
    concrete: { tex: 'wall_board', under: 'under_crack', palette: [0x9a948a, 0x8b8a86], damage: [0.3, 0.8] },
    concrete_dark: { tex: 'wall_board', under: 'under_crack', palette: [0x7f7c76, 0x74787a, 0x85796e], damage: [0.3, 0.8] },
  },
};

/** Innenanstrich je Umgebung: hell, damit Räume freundlich wirken und man Gegner vor der Wand erkennt */
const INDOOR: Partial<Record<ThemeId, number[]>> = {
  desert: [0xe4d8c0, 0xd9cdb8, 0xdcd3c4],
  industrial: [0xb6bab8, 0xc2bdb0, 0xa9b2b4],
  neon: [0xb3aeb8, 0xa4b4b8, 0xbcaea2],
  arctic: [0xcfd2d0, 0xc8c4b8, 0xbfc9cc],
  outbreak: [0xb4ab9c, 0xa8a69e],
  garden: [0xe2e5dc, 0xd8dfd6, 0xe4dfd2],
};

/** Meter pro Kachel der Verkleidung */
export const skinScale = (s: WallSkin) => PHOTO_TEXTURES[s.tex].tile[0];

/** Faktor, der den Mittelwert der Textur auf die Zielfarbe bringt (linear gerechnet) */
function paint(target: number, avg: readonly [number, number, number]): THREE.Color {
  const t = new THREE.Color(target);
  const a = new THREE.Color().setRGB(avg[0] / 255, avg[1] / 255, avg[2] / 255, THREE.SRGBColorSpace);
  return new THREE.Color(t.r / a.r, t.g / a.g, t.b / a.b);
}

/** Anstrich eines Raums: Wand, Sockelband darunter und die Leisten dazwischen */
export interface RoomLook {
  wall: number;
  band: number;
  /** Farbe von Fuß- und Wandleiste */
  trim: number;
  /** Oberkante des Bands über dem Boden (m) */
  high: number;
}
/**
 * Jeder Raum hat eigene Farben, damit man sich an ihm orientieren kann („der türkise Raum“). Die Wand bleibt mittelhell:
 * Davor muss man Gegner erkennen. Nur das Band am Boden ist kräftig.
 */
export const ROOM_LOOKS: Partial<Record<ThemeId, readonly RoomLook[]>> = {
  desert: [
    { wall: 0xe6dac2, band: 0x4c7f80, trim: 0x5a4030, high: 1.2 },
    { wall: 0xdab884, band: 0x7a4a3a, trim: 0x4a2c20, high: 1.05 },
    { wall: 0xaec4c0, band: 0x40637a, trim: 0x6b4a34, high: 1.35 },
    { wall: 0xd9ab94, band: 0x8c5244, trim: 0x5a3426, high: 1.2 },
    { wall: 0xc2c5a6, band: 0x64745a, trim: 0x4d3b2a, high: 1.05 },
    { wall: 0xe6d6ac, band: 0x4d6f64, trim: 0x5a4030, high: 1.35 },
  ],
  neon: [
    { wall: 0xc4aab4, band: 0x6b3f58, trim: 0x2a2028, high: 1.05 },
    { wall: 0xcdb994, band: 0x86503a, trim: 0x33241c, high: 1.2 },
    { wall: 0xb2accb, band: 0x4c4780, trim: 0x23222e, high: 1.35 },
    { wall: 0xa9b99f, band: 0x486a50, trim: 0x232b26, high: 1.05 },
    { wall: 0xa3b8b8, band: 0x35606a, trim: 0x20262e, high: 1.2 },
  ],
  arctic: [
    { wall: 0xcdd8d8, band: 0x447088, trim: 0x34424a, high: 1.2 },
    { wall: 0xdccfb0, band: 0xa9694a, trim: 0x47403a, high: 1.05 },
    { wall: 0xb4cbb6, band: 0x4a7060, trim: 0x36423c, high: 1.35 },
    { wall: 0xdccb98, band: 0x7c4c42, trim: 0x463a34, high: 1.05 },
    { wall: 0xb9c9dd, band: 0x506088, trim: 0x363e4c, high: 1.2 },
  ],
  outbreak: [
    { wall: 0xa9b89e, band: 0x4f6c54, trim: 0x353a34, high: 1.35 },
    { wall: 0xc6a97e, band: 0x70432f, trim: 0x3e2c22, high: 1.05 },
    { wall: 0x9db2bc, band: 0x3b5a6e, trim: 0x33393e, high: 1.2 },
    { wall: 0xc09a86, band: 0x7a3a34, trim: 0x40302a, high: 1.2 },
  ],
};

/** Vertexfarbe, die den Innenputz auf diese Farbe bringt */
export const roomTone = (target: number) => paint(target, PHOTO_TEXTURES.wall_plaster.avg);

/** Anstrich des k-ten Raums; ohne eigene Farben die neutrale Innenfarbe ohne Band */
export function roomPaint(theme: ThemeId, k: number): { color: THREE.Color; bandColor: THREE.Color; look: RoomLook | null } {
  const looks = ROOM_LOOKS[theme],
    avg = PHOTO_TEXTURES.wall_plaster.avg;
  if (!looks) {
    const l = INDOOR[theme] ?? [0xc0bcb4];
    return { color: paint(l[k % l.length], avg), bandColor: new THREE.Color(1, 1, 1), look: null };
  }
  const look = looks[k % looks.length],
    w = new THREE.Color(look.wall),
    b = new THREE.Color(look.band);
  return { color: paint(look.wall, avg), bandColor: new THREE.Color(b.r / w.r, b.g / w.g, b.b / w.b), look };
}

/** Senkrechte Bauteile: ganze Gebäudeblöcke und Wandstücke – keine Rahmen, Decken, Stufen oder Deko */
export function isWall(b: Brush): boolean {
  if (b.style && b.style !== 'plain') return false;
  const w = b.max.x - b.min.x,
    h = b.max.y - b.min.y,
    d = b.max.z - b.min.z;
  const t = Math.min(w, d);
  if (t < 0.17) return false;
  return t <= 0.7 ? h >= 0.25 && Math.max(w, d) >= 0.25 : h >= 0.5;
}

/** Werte einer Wandseite für den Shader */
export interface WallFace {
  seed: number;
  damage: number;
  /** Höhe des Farbbands über dem Boden davor, 0 = keins */
  band: number;
  /** Boden vor der Wand */
  floor: number;
  inside: boolean;
  /** ausgebauter Innenraum: sauber gestrichen, keine Flecken und Schäden */
  tidy?: boolean;
  /** frei stehende Kanten dieser Seite: linke/rechte Kante (entlang der Wand-Achse min/max) und Oberkante */
  open: [boolean, boolean, boolean];
}

export interface WallPlan {
  /** Zielfarbe des Gebäudes (linear) */
  base: THREE.Color;
  /** Vertexfarbe: bringt die Textur auf die Zielfarbe */
  color: THREE.Color;
  /** Vertexfarbe der Seiten in Räumen */
  indoor: THREE.Color;
  bandColor: THREE.Color;
  /** Seiten +x, −x, +z, −z */
  faces: WallFace[];
}

const rnd = (...k: number[]) => (hash32(...(k as [number, number, number])) % 10000) / 10000;

export function planWall(b: Brush, skin: WallSkin, index: SolidIndex, theme: ThemeId): WallPlan {
  const w = b.max.x - b.min.x,
    d = b.max.z - b.min.z;
  const cx = (b.min.x + b.max.x) / 2,
    cz = (b.min.z + b.max.z) / 2;
  // Wandstücke in einer Flucht (um Fenster und Türen geteilt) gehören zusammen, Blöcke stehen für sich
  const thin = Math.min(w, d) <= 0.7;
  const alongX = w >= d;
  const id: [number, number, number] = thin
    ? [Math.round((alongX ? cz : cx) * 4) + (alongX ? 4000 : 9000), Math.round(index.runStart(b) * 2) + 500, 0]
    : [Math.round(b.min.x * 2) + 500, Math.round(b.min.z * 2) + 500, 7];
  const r = (k: number) => rnd(id[0], id[1], id[2] * 17 + k);
  const pick = (l: number[], k: number) => l[Math.floor(r(k) * l.length) % l.length];
  const avg = PHOTO_TEXTURES[skin.tex].avg;
  const color = paint(pick(skin.palette, 1), avg).multiplyScalar(0.94 + r(2) * 0.12);
  const hasBand = !!skin.band && r(3) < skin.band.chance;
  const bandColor = new THREE.Color(1, 1, 1);
  if (hasBand) {
    const base = new THREE.Color(pick(skin.palette, 1)),
      c = new THREE.Color(pick(skin.band!.palette, 4));
    bandColor.setRGB(c.r / base.r, c.g / base.g, c.b / base.b);
  }
  const damage = skin.damage[0] + (skin.damage[1] - skin.damage[0]) * r(5);
  const bandH = hasBand ? 1.05 + Math.round(r(6) * 3) * 0.15 : 0;
  const flags = exposedEdges(b, index);
  const edge = (a: number, bb: number, sa: number, sb: number) => flags[EDGES.findIndex((e) => e.a === a && e.b === bb && e.sa === sa && e.sb === sb)];
  const faces: WallFace[] = [];
  for (const [ax, s] of [
    [0, 1],
    [0, -1],
    [2, 1],
    [2, -1],
  ] as const) {
    const px = ax === 0 ? (s > 0 ? b.max.x : b.min.x) + s * 0.35 : cx,
      pz = ax === 2 ? (s > 0 ? b.max.z : b.min.z) + s * 0.35 : cz;
    const floor = index.floorBelow(px, b.min.y + 0.35, pz) ?? Math.min(b.min.y, 0);
    const inside = index.covered(px, Math.max(floor + 2, b.min.y + 0.2), pz, 9);
    faces.push({
      seed: 0.05 + r(8) * 0.95,
      damage: damage * (inside ? 0.45 : 1),
      band: inside ? 0 : bandH,
      floor,
      inside,
      open:
        ax === 0 ? [edge(0, 2, s, -1), edge(0, 2, s, 1), edge(0, 1, s, 1)] : [edge(0, 2, -1, s), edge(0, 2, 1, s), edge(1, 2, 1, s)],
    });
  }
  // Blech und Ziegel bleiben erkennbar und werden nur aufgehellt, Putz und Beton bekommen den Innenanstrich
  const base = new THREE.Color(pick(skin.palette, 1)),
    room = new THREE.Color(pick(INDOOR[theme] ?? skin.palette, 9));
  if (skin.tex === 'wall_sheet' || skin.tex === 'wall_brick') room.lerp(base, 0.55);
  const indoor = new THREE.Color(color.r * (room.r / base.r), color.g * (room.g / base.g), color.b * (room.b / base.b));
  // Rückstrahlung in der Vorberechnung: Mittel aus Außen- und Innenseite, wo es eine gibt
  const mean = base.clone().lerp(room, faces.filter((f) => f.inside).length / 4);
  return { base: mean, color, indoor, bandColor, faces };
}
