import * as THREE from 'three';
import { hash32, type Brush, type MapDef, type MaterialId, type ThemeId } from '@strike/shared';
import { matScale, surfaceMaterial } from './textures';
import { oneArm } from './armMap';
import { loadTexture } from './assets';
import { declash } from './declash';
import { roofReach } from './roofs';
import { insideRoom } from './gardenRooms';
import { gardenFace, gardenWallFace, type HousePart } from './gardenFace';
import { LINING, TALL } from './roomWalls';
import { ROOM_LOOKS } from './walls';
import { signGeometry, signMaterial } from './signs';
import { PANE_GLSL, type PanePlane } from './glass';

/**
 * Fassaden-Details für die Gebäudeblöcke der Maps: Fenster (mit Läden/Gittern/Licht), Türen, Rolltore,
 * Fallrohre, Sockel, Gesimse und Holzbalken.
 *
 * - Reine Optik: Nichts davon kollidiert. Damit daraus keine „unsichtbaren Wände“ oder Clipping-Fallen werden,
 *   steht alles unterhalb von Kopfhöhe höchstens 20 cm vor der Wand (siehe test/facades.test.ts).
 * - Platziert wird nur, wo vor der Wand wirklich freier Raum ist (Abtastung gegen alle Brushes, Rampen, Türen
 *   und die Map-Grenzen) – also nie in Nachbargebäude hinein und nie auf verdeckten Wandstücken.
 * - Die Planung (`facadeBoxes`) ist eine reine Funktion der Map-Daten und damit deterministisch und testbar;
 *   `buildFacades` macht daraus wenige zusammengefasste Meshes (ein Draw Call je Material).
 */

export type FacadeMat = 'wood' | 'paint' | 'concrete' | 'metal_dark' | 'metal' | 'glass' | 'clear' | 'lit' | 'room' | 'roll' | 'sandstone' | 'sandstone_dark' | 'plaster' | 'concrete_dark' | 'brick' | 'snow';
export type FacadeKind = 'plinth' | 'window' | 'door' | 'roll' | 'pipe' | 'ledge' | 'beam' | 'sign' | 'cornice' | 'roof' | 'led' | 'fin' | 'balcony' | 'canopy' | 'interior';

export interface FacadeBox {
  min: [number, number, number];
  max: [number, number, number];
  mat: FacadeMat;
  color: [number, number, number];
  kind: FacadeKind;
  /** Bodenhöhe vor der Wand (für die Kopfhöhen-Regel) */
  ground: number;
  /** Abstand der Vorderkante zur Wand */
  depth: number;
  /** Seite zur Wand (wird nicht gezeichnet): 0..5 = +x,-x,+y,-y,+z,-z */
  back: number;
}

type Style = 'med' | 'ind' | 'urban' | 'station' | 'garden';
const STYLE: Record<ThemeId, Style> = { desert: 'med', ruins: 'med', industrial: 'ind', training: 'ind', neon: 'urban', outbreak: 'urban', arctic: 'urban', garden: 'garden', harbor: 'urban', ocean: 'ind' };
const WALL_MATS = new Set<MaterialId>(['sandstone', 'sandstone_dark', 'plaster', 'plaster_white', 'concrete', 'concrete_dark', 'brick', 'metal', 'metal_dark', 'larch']);

/** Bauweise einer Map: normal aus dem Theme, bei `look: 'station'` Blechmodule einer Polarstation */
const styleOf = (map: MapDef): Style => (map.look === 'station' ? 'station' : STYLE[map.theme]);
/** Wellblech-Module gelten nur bei der Polarstation als Wand (sonst sind es Container) */
const STATION_MATS = new Set<MaterialId>([...WALL_MATS, 'container_red', 'container_blue', 'container_green', 'container_yellow']);

/** Orte vor einer Wand: halbe Breite, Höhe und Tiefe des Bereichs, den sie verdecken */
const PLACE_WALLS: Partial<Record<string, readonly [number, number, number]>> = {
  freighter: [19.2, 14, 2],
  furnace: [2.8, 8, 1.6],
  trackboard: [1.8, 0.8, 0.4],
  situation: [2.1, 1.2, 0.4],
  bunkerdoor: [4.8, 7, 1.2],
  cinema: [5.6, 10.6, 2.8],
  clinic: [4.8, 5.6, 2.4],
  fairbooth: [2.6, 4, 1.7],
  metromap: [1.2, 1.2, 0.4],
  stationfront: [7.3, 10, 2.2],
  evacboard: [1.6, 1.2, 0.4],
};

const WALL_DECOR = new Set(['ac_unit', 'awning', 'banner', 'neon_sign', 'lantern', 'light_strip', 'vent', 'pipe', 'cable', 'antenna', 'cafefront']);

/** Höchste erlaubte Ausladung unterhalb von Kopfhöhe (Boden + 2,2 m). */
export const FACADE_MAX_LOW_DEPTH = 0.2;
export const FACADE_HEAD_HEIGHT = 2.2;
/**
 * Unterkante der Vordächer über dem Boden: höher als jeder Kopf im Sprung (Augenhöhe 1,75 m + Sprung ≈ 1 m + Kopf),
 * damit niemand optisch durch das (kollisionsfreie) Glas springt.
 */
export const CANOPY_MIN_HEIGHT = 3.1;

type RGB = [number, number, number];
const PAINT: RGB[] = [
  [0.22, 0.5, 0.52], // Türkis
  [0.22, 0.38, 0.6], // Blau
  [0.32, 0.46, 0.27], // Grün
  [0.56, 0.27, 0.21], // Rostrot
  [0.86, 0.8, 0.66], // Creme
];
const ROLL: RGB[] = [
  [0.62, 0.64, 0.66],
  [0.42, 0.5, 0.6],
  [0.45, 0.55, 0.42],
  [0.78, 0.66, 0.3],
];
const WHITE: RGB = [1, 1, 1];

export interface Face {
  axis: 'x' | 'z';
  sign: 1 | -1;
  plane: number;
  u0: number;
  u1: number;
  base: number;
  top: number;
}

/** Räumliche Abfrage gegen die Kollisionswelt (Raster-Buckets für Tempo). */
export class Solids {
  private readonly cell = 8;
  private readonly buckets = new Map<number, Brush[]>();
  constructor(
    readonly map: MapDef,
    list: Brush[],
  ) {
    for (const b of list) {
      const i0 = Math.floor(b.min.x / this.cell),
        i1 = Math.floor(b.max.x / this.cell);
      const j0 = Math.floor(b.min.z / this.cell),
        j1 = Math.floor(b.max.z / this.cell);
      for (let i = i0; i <= i1; i++)
        for (let j = j0; j <= j1; j++) {
          const k = i * 4096 + j;
          let l = this.buckets.get(k);
          if (!l) this.buckets.set(k, (l = []));
          l.push(b);
        }
    }
  }
  private near(x: number, z: number) {
    return this.buckets.get(Math.floor(x / this.cell) * 4096 + Math.floor(z / this.cell)) ?? [];
  }
  /** Punkt liegt in einem festen Körper (oder über/in einer Rampe → konservativ „belegt“). */
  solid(x: number, y: number, z: number): boolean {
    const e = 0.004;
    for (const b of this.near(x, z)) if (x > b.min.x + e && x < b.max.x - e && y > b.min.y + e && y < b.max.y - e && z > b.min.z + e && z < b.max.z - e) return true;
    for (const r of this.map.ramps) if (x > r.min.x - 0.2 && x < r.max.x + 0.2 && z > r.min.z - 0.2 && z < r.max.z + 0.2 && y < r.max.y + 2.5) return true;
    return false;
  }
  inBounds(x: number, z: number) {
    const B = this.map.bounds;
    return x > B.min.x + 0.2 && x < B.max.x - 0.2 && z > B.min.z + 0.2 && z < B.max.z - 0.2;
  }
  /** Tiefster Körper über diesem Punkt (die Decke darüber) */
  above(x: number, y: number, z: number): Brush | null {
    let r: Brush | null = null;
    for (const b of this.near(x, z)) if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && b.min.y > y && (!r || b.min.y < r.min.y)) r = b;
    return r;
  }
  /** Oberkante des höchsten Bodens unter (x,z), der nicht höher als maxY liegt. */
  ground(x: number, z: number, maxY: number): number {
    let g = -Infinity;
    for (const b of this.near(x, z)) if (x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z && b.max.y <= maxY + 0.02 && b.max.y > g) g = b.max.y;
    return g;
  }
}

/** Wandstück für Wand-Decals: `a`/`b` sind die Endpunkte am Boden auf der Wandfläche, `n` die Außennormale. */
export interface FacadeSpot {
  kind: 'free' | 'door';
  a: [number, number, number];
  b: [number, number, number];
  n: [number, number, number];
  ground: number;
  top: number;
  seed: number;
}

/** Schriftfeld eines Ladenschilds (Viereck vor der Schildtafel, Motiv aus dem Schild-Atlas, siehe signs.ts). */
export interface SignQuad {
  c: [number, number, number];
  /** halbe Breite (nach „rechts“ aus Sicht des Betrachters) / halbe Höhe */
  u: [number, number, number];
  v: [number, number, number];
  n: [number, number, number];
  cell: number;
  /** leuchtet (Neon bei Nacht) */
  lit: boolean;
}

/** Texte der Ladenschilder je Gruppe (alle erfunden). Reihenfolge = Feld im Schild-Atlas. */
export const SIGN_TEXTS = {
  neon: ['RAMEN', 'KARAOKE', 'BAR 99', 'PFANDHAUS', 'KIOSK 24', 'NUDELBAR', 'TATTOO', 'SPIELHALLE'],
  outbreak: ['APOTHEKE', 'BÄCKEREI', 'WÄSCHEREI', 'ELEKTRO', 'FRISEUR', 'METZGEREI', 'REISEBÜRO', 'CAFÉ'],
  arctic: ['LAGER 3', 'WERKSTATT', 'LABOR B', 'FUNKRAUM', 'KANTINE', 'GENERATOR', 'TECHNIK', 'SANITÄT'],
  med: ['SOUK', 'TEEHAUS', 'GEWÜRZE', 'BAZAR', 'SCHNEIDER', 'BÄCKER', 'TEPPICHE', 'BARBIER'],
  garden: ['TROPENHAUS', 'SAATGUT', 'LABOR 2', 'KEIMRAUM', 'ALGENWERK', 'TECHNIK', 'KANTINE', 'WERKSTATT'],
  ind: ['TOR 1', 'TOR 2', 'TOR 3', 'TOR 4', 'HALLE 5', 'VERSAND', 'LAGER', 'WERKSTATT'],
} as const;
export type SignGroup = keyof typeof SIGN_TEXTS;
export const SIGN_GROUPS = Object.keys(SIGN_TEXTS) as SignGroup[];
/**
 * Near-Future-Lichtbänder je Theme: [Akzent, Grundlicht]. Werte über 1 leuchten (Bloom).
 * Akzent orientiert sich an den Teamfarben (RAVEN-Orange, AEGIS-Cyan).
 */
const LED: Record<ThemeId, [RGB, RGB]> = {
  desert: [[1.7, 0.72, 0.28], [1.35, 1.28, 1.15]],
  ruins: [[1.7, 0.72, 0.28], [1.3, 1.25, 1.15]],
  industrial: [[0.35, 1.25, 1.7], [1.25, 1.3, 1.35]],
  training: [[0.35, 1.25, 1.7], [1.3, 1.3, 1.3]],
  neon: [[1.6, 0.35, 1.35], [0.35, 1.25, 1.7]],
  outbreak: [[1.6, 0.3, 0.2], [1.1, 1.15, 1.2]],
  arctic: [[0.4, 1.2, 1.75], [1.3, 1.35, 1.45]],
  garden: [[0.45, 1.6, 0.75], [1.3, 1.35, 1.3]],
  harbor: [[1.7, 0.75, 0.25], [0.25, 1.3, 1.6]],
  ocean: [[1.7, 0.6, 0.15], [1.4, 1.1, 0.7]],
};

/**
 * Near-Future-Optik: Wandmaterialien je Theme optisch neu zuordnen (nur Darstellung, Kollision und
 * Durchschuss bleiben beim Map-Material). Es wird nur auf ähnlich harte Materialien umgestellt
 * (Sandstein 0.85 / Ziegel 0.9 → Beton 0.95), damit das Aussehen weiter zur Durchschlagskraft passt.
 */
export const NF_WALL: Partial<Record<ThemeId, Partial<Record<MaterialId, { mat: MaterialId; tint: number }>>>> = {
  desert: { sandstone: { mat: 'concrete', tint: 0xf4e8d6 }, sandstone_dark: { mat: 'concrete', tint: 0xdccbb2 } },
  industrial: { brick: { mat: 'concrete_dark', tint: 0xc8c8cc } },
  neon: { brick: { mat: 'concrete_dark', tint: 0xb8aec4 } },
};
export function nfWall(theme: ThemeId, mat: MaterialId): MaterialId {
  return NF_WALL[theme]?.[mat]?.mat ?? mat;
}

const SIGN_GROUP: Record<ThemeId, SignGroup> = { desert: 'med', ruins: 'med', industrial: 'ind', training: 'ind', neon: 'neon', outbreak: 'outbreak', arctic: 'arctic', garden: 'garden', harbor: 'garden', ocean: 'ind' };
/** Hintergrundfarbe der Schildtafel je Gruppe (passend zum Atlas) */
export const SIGN_BG: Record<SignGroup, RGB[]> = {
  neon: [[0.05, 0.055, 0.07]],
  outbreak: [[0.55, 0.2, 0.16], [0.2, 0.32, 0.45], [0.22, 0.4, 0.3], [0.75, 0.68, 0.5]],
  arctic: [[0.92, 0.93, 0.94]],
  med: [[0.16, 0.42, 0.42], [0.55, 0.36, 0.16], [0.2, 0.36, 0.2], [0.42, 0.18, 0.16]],
  garden: [[0.93, 0.95, 0.92], [0.12, 0.34, 0.26]],
  ind: [[0.85, 0.65, 0.13]],
};
export const signCell = (g: SignGroup, i: number) => SIGN_GROUPS.indexOf(g) * 8 + (i % 8);

/**
 * Bauteile, die in eine quer stehende Wand, Brüstung oder Decke ragen (Treppenhäuser, Galerien), enden an deren
 * Oberfläche: abgeschnitten wird auf der Achse, auf der am wenigsten verloren geht.
 */
function trimToSolids(boxes: FacadeBox[], solids: Pick<Brush, 'min' | 'max'>[]): FacadeBox[] {
  const e = 0.002,
    cell = 8;
  const grid = new Map<number, number[]>();
  const key = (i: number, j: number) => (i + 64) * 4096 + j + 64;
  solids.forEach((s, n) => {
    for (let i = Math.floor(s.min.x / cell); i <= Math.floor(s.max.x / cell); i++)
      for (let j = Math.floor(s.min.z / cell); j <= Math.floor(s.max.z / cell); j++) {
        const k = key(i, j);
        grid.get(k)?.push(n) ?? grid.set(k, [n]);
      }
  });
  const res: FacadeBox[] = [];
  next: for (const b of boxes) {
    const min = [...b.min] as FacadeBox['min'],
      max = [...b.max] as FacadeBox['max'];
    let cut = false;
    for (let i = Math.floor(b.min[0] / cell); i <= Math.floor(b.max[0] / cell); i++)
      for (let j = Math.floor(b.min[2] / cell); j <= Math.floor(b.max[2] / cell); j++)
        for (const n of grid.get(key(i, j)) ?? []) {
          const lo = [solids[n].min.x, solids[n].min.y, solids[n].min.z],
            hi = [solids[n].max.x, solids[n].max.y, solids[n].max.z];
          if (![0, 1, 2].every((a) => min[a] + e < hi[a] && max[a] - e > lo[a])) continue;
          let best = 0,
            axis = 0,
            low = false;
          for (const a of [0, 1, 2]) {
            const len = max[a] - min[a];
            if ((hi[a] - min[a]) / len < 1 - best) (best = 1 - (hi[a] - min[a]) / len), (axis = a), (low = true);
            if ((max[a] - lo[a]) / len < 1 - best) (best = 1 - (max[a] - lo[a]) / len), (axis = a), (low = false);
          }
          if (best <= 0) continue next; // steckt ganz drin
          if (low) min[axis] = hi[axis];
          else max[axis] = lo[axis];
          if (max[axis] - min[axis] < 0.02) continue next;
          cut = true;
        }
    res.push(cut ? { ...b, min, max } : b);
  }
  return res;
}

/** Plant alle Fassaden-Boxen einer Map (rein, deterministisch). */
export function facadeBoxes(map: MapDef): FacadeBox[] {
  return facadePlan(map).boxes;
}

/** Fassaden-Boxen plus freie Wandstücke (für Wand-Decals). */
/** Lichthof einer Innenwand-Leuchte auf der Wand (Mitte, halbe Achsen u/v, Farbe) – gezeichnet in nightGlow.ts */
export interface FacadeHalo {
  /** Höhe der Leuchte im Lichthof (−1 unten … 1 oben): dort ist die Wand am hellsten */
  lamp?: number;
  /** Lichtleiste statt einzelner Leuchte */
  line?: boolean;
  c: [number, number, number];
  u: [number, number, number];
  v: [number, number, number];
  color: RGB;
}

export function facadePlan(map: MapDef): { boxes: FacadeBox[]; spots: FacadeSpot[]; signs: SignQuad[]; halos: FacadeHalo[]; vents: [number, number, number][]; houses: HousePart[] } {
  const spots: FacadeSpot[] = [];
  const signs: SignQuad[] = [];
  const halos: FacadeHalo[] = [];
  const signGroup = SIGN_GROUP[map.theme];
  const style = styleOf(map);
  const urban = style === 'urban' || style === 'garden';
  /** runde Teile der Häuser auf Terrarium (gardenHouses.ts) */
  const houses: HousePart[] = [];
  const wallMats = style === 'station' ? STATION_MATS : WALL_MATS;
  const solidList = map.brushes.filter((b) => !b.noCollide && b.max.x - b.min.x > 1e-3 && b.max.y - b.min.y > 1e-3 && b.max.z - b.min.z > 1e-3);
  // Wandmontierte Deko (Klimageräte, Schilder, Markisen, Rohre, Kabel …) als Hindernis, damit nichts überlappt
  const deco: Brush[] = [];
  for (const d of map.decor) {
    if (d.kind === 'rug' && d.size && d.size.y > 0.5) {
      // Wandteppich (Position = Unterkante)
      const r = d.size.x / 2 + 0.1;
      deco.push({ min: { x: d.pos.x - r, y: d.pos.y - 0.1, z: d.pos.z - r }, max: { x: d.pos.x + r, y: d.pos.y + d.size.y + 0.1, z: d.pos.z + r }, mat: 'clip' });
      continue;
    }
    if (d.kind === 'metrohall') {
      // Vorhalle verkleidet die Hauswand bis unter ihr Schild
      deco.push({ min: { x: d.pos.x - 8.5, y: d.pos.y - 0.2, z: d.pos.z - 1.8 }, max: { x: d.pos.x + 8.5, y: d.pos.y + 4.6, z: d.pos.z + 1.7 }, mat: 'clip' });
      continue;
    }
    const keep = PLACE_WALLS[d.kind];
    if (keep) {
      // Ort verdeckt die Wand hinter sich: dort keine Fenster, Türen oder Rohre
      const [w, h, z] = keep,
        q = Math.abs(Math.sin(d.yaw ?? 0)) > 0.5;
      deco.push({
        min: { x: d.pos.x - (q ? z : w), y: d.pos.y - 0.2, z: d.pos.z - (q ? w : z) },
        max: { x: d.pos.x + (q ? z : w), y: d.pos.y + h, z: d.pos.z + (q ? w : z) },
        mat: 'clip',
      });
      continue;
    }
    if (!WALL_DECOR.has(d.kind)) continue;
    const s = d.size ?? { x: 1.2, y: 1.2, z: 1.2 };
    const r = Math.max(s.x, s.z) / 2 + 0.35;
    const a = d.pos,
      b = d.to ?? d.pos;
    deco.push({
      min: { x: Math.min(a.x, b.x) - r, y: Math.min(a.y, b.y) - s.y / 2 - 0.35, z: Math.min(a.z, b.z) - r },
      max: { x: Math.max(a.x, b.x) + r, y: Math.max(a.y, b.y) + s.y / 2 + 0.35, z: Math.max(a.z, b.z) + r },
      mat: 'clip',
    });
  }
  const W = new Solids(map, [...solidList, ...map.dynamics, ...deco]);
  const reach = roofReach(map);
  const out: FacadeBox[] = [];
  const night = map.theme === 'neon';
  const dusk = map.theme === 'outbreak';

  const pt = (f: Face, u: number, v: number, w: number): [number, number, number] => (f.axis === 'x' ? [f.plane + f.sign * w, v, u] : [u, v, f.plane + f.sign * w]);
  const back = (f: Face) => (f.axis === 'x' ? (f.sign > 0 ? 1 : 0) : f.sign > 0 ? 5 : 4);
  let g0 = 0;
  const box = (f: Face, ua: number, ub: number, va: number, vb: number, wa: number, wb: number, mat: FacadeMat, color: RGB, kind: FacadeKind) => {
    const a = pt(f, ua, va, wa),
      b = pt(f, ub, vb, wb);
    out.push({
      min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
      max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
      mat,
      color,
      kind,
      ground: g0,
      depth: wb,
      // Rückseite liegt an der Wand oder auf einem anderen Bauteil → unsichtbar, nicht zeichnen
      back: wa <= 0.05 ? back(f) : -1,
    });
  };
  /** Boden vor der Wand; steht dort ein Baukörper mit Obergeschoss, dessen untersten freien Fußboden */
  const groundOf = (f: Face, px: number, pz: number) => {
    let g = W.ground(px, pz, f.base + 1.2);
    if (!Number.isFinite(g) || g < f.base - 0.05) g = f.base;
    if (!W.solid(px, g + 1, pz)) return g;
    let up = Infinity;
    for (const r of map.floors) if (r.y > g + 1 && r.y < up && r.y < f.top - 2 && px > r.x0 && px < r.x1 && pz > r.z0 && pz < r.z1 && !W.solid(px, r.y + 1, pz)) up = r.y;
    return Number.isFinite(up) ? up : g;
  };
  /** Rechteck vor der Wand frei (Raster-Abtastung in zwei Tiefen)? */
  const clear = (f: Face, ua: number, ub: number, va: number, vb: number, depth: number) => {
    if (ua < f.u0 + 0.05 || ub > f.u1 - 0.05 || va < f.base - 1e-3 || vb > f.top - 0.15) return false;
    const nu = Math.max(2, Math.ceil((ub - ua) / 0.45) + 1),
      nv = Math.max(2, Math.ceil((vb - va) / 0.5) + 1);
    for (const w of [0.03, depth + 0.05])
      for (let i = 0; i < nu; i++)
        for (let j = 0; j < nv; j++) {
          const u = ua + ((ub - ua) * i) / (nu - 1),
            v = va + ((vb - va) * j) / (nv - 1);
          const [x, y, z] = pt(f, u, v, w);
          if (!W.inBounds(x, z) || W.solid(x, y, z)) return false;
        }
    return true;
  };

  // ---------------------------------------------------------------- Bauteile
  const windowAt = (f: Face, uc: number, sill: number, wW: number, wH: number, seed: number, ground: boolean) => {
    const ua = uc - wW / 2,
      ub = uc + wW / 2,
      va = sill,
      vb = sill + wH;
    const r = (seed % 1000) / 1000;
    // Near-Future: schlanke Metallrahmen; Holzrahmen und Fensterläden nur noch in den Ruinen
    const old = map.theme === 'ruins';
    const frameMat: FacadeMat = old ? 'wood' : urban && map.theme !== 'neon' ? 'paint' : 'metal_dark';
    const frameCol: RGB = old ? [0.55, 0.42, 0.32] : frameMat === 'paint' ? [0.9, 0.9, 0.88] : WHITE;
    const shutterMode = old ? (r < 0.4 ? 'open' : r < 0.75 ? 'closed' : 'none') : 'none';
    const needW = shutterMode === 'open' ? wW / 2 + 0.06 : 0;
    if (!clear(f, ua - 0.12 - needW, ub + 0.12 + needW, va - 0.1, vb + 0.18, ground ? 0.12 : 0.14)) return false;
    const paint = PAINT[(seed >>> 10) % PAINT.length];
    // Laibung/Sturz und Fensterbank
    const sillMat: FacadeMat = style === 'med' ? 'paint' : 'concrete';
    const sillCol: RGB = style === 'med' ? [0.92, 0.89, 0.82] : WHITE;
    box(f, ua - 0.1, ub + 0.1, va - 0.07, va, 0, 0.12, sillMat, sillCol, 'window');
    // Laibung: Sturz und seitliche Gewände stehen 12–13 cm vor, die Scheibe sitzt dadurch sichtbar in der Wand
    const rd = ground ? 0.12 : 0.13;
    box(f, ua - 0.12, ub + 0.12, vb, vb + 0.14, 0, rd, sillMat, sillCol, 'window');
    if (shutterMode !== 'open') {
      box(f, ua - 0.12, ua - 0.07, va, vb, 0, rd, sillMat, sillCol, 'window');
      box(f, ub + 0.07, ub + 0.12, va, vb, 0, rd, sillMat, sillCol, 'window');
    }
    // Rahmen
    const t = 0.07;
    box(f, ua - t, ua, va, vb, 0, 0.07, frameMat, frameCol, 'window');
    box(f, ub, ub + t, va, vb, 0, 0.07, frameMat, frameCol, 'window');
    box(f, ua, ub, vb - t, vb, 0, 0.07, frameMat, frameCol, 'window');
    box(f, ua, ub, va, va + t * 0.6, 0, 0.07, frameMat, frameCol, 'window');
    // Scheibe: dunkles Glas oder beleuchtetes Zimmer
    const litP = night ? 0.45 : dusk ? 0.18 : 0;
    const lit = !ground && ((seed >>> 4) % 100) / 100 < litP;
    if (shutterMode !== 'closed') {
      if (lit) {
        const k = (seed >>> 14) % 3;
        const c: RGB = k === 0 ? [1.2, 0.86, 0.5] : k === 1 ? [0.62, 0.86, 1.15] : [1.0, 0.66, 0.92];
        box(f, ua, ub, va + t * 0.6, vb - t, 0, 0.012, 'room', c, 'window');
      } else {
        const s = 0.9 + ((seed >>> 6) % 20) / 100;
        box(f, ua, ub, va + t * 0.6, vb - t, 0, 0.012, 'glass', [s, s, s], 'window');
      }
      // Sprossen
      if (style === 'ind') {
        for (let k = 1; k < 3; k++) {
          const u = ua + ((ub - ua) * k) / 3;
          box(f, u - 0.025, u + 0.025, va, vb, 0, 0.04, frameMat, frameCol, 'window');
        }
        const v = (va + vb) / 2;
        box(f, ua, ub, v - 0.025, v + 0.025, 0, 0.04, frameMat, frameCol, 'window');
      } else {
        const u = (ua + ub) / 2;
        box(f, u - 0.025, u + 0.025, va, vb, 0, 0.04, frameMat, frameCol, 'window');
        if (urban) box(f, ua, ub, vb - (vb - va) * 0.3 - 0.02, vb - (vb - va) * 0.3 + 0.02, 0, 0.04, frameMat, frameCol, 'window');
      }
    }
    // Läden (Lamellen) – geschlossen vor der Scheibe oder aufgeklappt daneben
    const louver = (a: number, b: number) => {
      box(f, a, b, va, vb, 0, 0.025, 'paint', [paint[0] * 0.75, paint[1] * 0.75, paint[2] * 0.75], 'window');
      const n = Math.max(4, Math.round((vb - va) / 0.2));
      for (let k = 0; k < n; k++) {
        const v = va + 0.05 + ((vb - va - 0.1) * (k + 0.5)) / n;
        box(f, a + 0.03, b - 0.03, v - 0.035, v + 0.035, 0.025, 0.045, 'paint', paint, 'window');
      }
      box(f, a, a + 0.04, va, vb, 0.025, 0.05, 'paint', paint, 'window');
      box(f, b - 0.04, b, va, vb, 0.025, 0.05, 'paint', paint, 'window');
    };
    if (shutterMode === 'closed') {
      louver(ua, uc - 0.005);
      louver(uc + 0.005, ub);
    } else if (shutterMode === 'open') {
      louver(ua - 0.07 - wW / 2, ua - 0.07);
      louver(ub + 0.07, ub + 0.07 + wW / 2);
    }
    // Gitter vor Erdgeschossfenstern (Stadt/Industrie)
    if (ground && style !== 'med' && (seed >>> 22) % 3 === 0) {
      for (let k = 1; k < 6; k++) {
        const u = ua + ((ub - ua) * k) / 6;
        box(f, u - 0.012, u + 0.012, va, vb, 0.08, 0.105, 'metal_dark', WHITE, 'window');
      }
      box(f, ua, ub, va + 0.08, va + 0.11, 0.07, 0.11, 'metal_dark', WHITE, 'window');
      box(f, ua, ub, vb - 0.11, vb - 0.08, 0.07, 0.11, 'metal_dark', WHITE, 'window');
    }
    return true;
  };

  const doorAt = (f: Face, uc: number, g: number, seed: number, lamp = true) => {
    const double = (seed % 10) < 3;
    const dW = double ? 1.7 : 1.1,
      dH = double ? 2.45 : 2.2;
    const ua = uc - dW / 2,
      ub = uc + dW / 2;
    if (!clear(f, ua - 0.18, ub + 0.18, g + 0.02, g + dH + 0.2, 0.1)) return null;
    const wood = style === 'med' || (seed >>> 8) % 3 === 0;
    const pc = PAINT[(seed >>> 12) % (PAINT.length - 1)];
    // Stahltüren: lackiert (gedeckte Farben), Holztüren: Holz oder bunt gestrichen (Wüste)
    const steel = ROLL[(seed >>> 12) % ROLL.length];
    const panelMat: FacadeMat = wood ? (style === 'med' && (seed >>> 5) % 2 === 0 ? 'paint' : 'wood') : 'paint';
    const panelCol: RGB = !wood ? [steel[0] * 0.7, steel[1] * 0.7, steel[2] * 0.7] : panelMat === 'paint' ? pc : [0.58, 0.44, 0.32];
    const frameMat: FacadeMat = style === 'med' ? 'paint' : 'metal_dark';
    const frameCol: RGB = style === 'med' ? [0.74, 0.66, 0.55] : WHITE;
    // Zarge + Sturz
    box(f, ua - 0.14, ua, g, g + dH, 0, 0.08, frameMat, frameCol, 'door');
    box(f, ub, ub + 0.14, g, g + dH, 0, 0.08, frameMat, frameCol, 'door');
    box(f, ua - 0.14, ub + 0.14, g + dH, g + dH + 0.18, 0, 0.08, frameMat, frameCol, 'door');
    // Blatt(er) mit Füllungen
    const leaves = double ? [[ua, uc - 0.01], [uc + 0.01, ub]] : [[ua, ub]];
    for (const [a, b] of leaves) {
      box(f, a, b, g, g + dH, 0, 0.03, panelMat, panelCol, 'door');
      const dark: RGB = [panelCol[0] * 0.82, panelCol[1] * 0.82, panelCol[2] * 0.82];
      box(f, a + 0.12, b - 0.12, g + 0.22, g + dH * 0.42, 0.03, 0.045, panelMat, dark, 'door');
      box(f, a + 0.12, b - 0.12, g + dH * 0.5, g + dH - 0.18, 0.03, 0.045, panelMat, dark, 'door');
    }
    // Griff
    const hu = double ? uc - 0.12 : ub - 0.16;
    box(f, hu - 0.02, hu + 0.02, g + 0.98, g + 1.12, 0.03, 0.07, 'metal', WHITE, 'door');
    // Haustüren (ohne Ladenschild): oft mit Oberlicht und Glas-Vordach, die Lampe sitzt dann als Lichtleiste im Vordach
    const fa = g + dH + 0.18,
      fb = g + 2.86;
    const entrance = lamp && (seed >>> 14) % 100 < 70 && fb - fa > 0.18 && clear(f, ua - 0.14, ub + 0.14, fa, fb + 0.02, 0.1) && canopyAt(f, ua - 0.14, ub + 0.14, g, seed);
    if (entrance) {
      // Oberlicht: Glas mit Rahmen und Sprossen zwischen Türsturz und Vordach
      box(f, ua - 0.14, ua, fa, fb, 0, 0.08, frameMat, frameCol, 'door');
      box(f, ub, ub + 0.14, fa, fb, 0, 0.08, frameMat, frameCol, 'door');
      box(f, ua - 0.14, ub + 0.14, fb - 0.06, fb, 0, 0.08, frameMat, frameCol, 'door');
      box(f, ua, ub, fa, fb - 0.06, 0, 0.015, (night || dusk) && (seed >>> 3) % 2 ? 'room' : 'glass', [0.95, 0.95, 0.95], 'door');
      for (const u of double ? [uc] : [ua + (ub - ua) / 3, ua + ((ub - ua) * 2) / 3]) box(f, u - 0.02, u + 0.02, fa, fb - 0.06, 0, 0.04, frameMat, frameCol, 'door');
    } else if (lamp && (night || dusk)) box(f, uc - 0.12, uc + 0.12, g + dH + 0.32, g + dH + 0.46, 0, 0.12, 'lit', [1.6, 1.3, 0.8], 'door');
    return [ua - 0.14, ub + 0.14, g + dH + 0.18] as const;
  };

  const rollAt = (f: Face, uc: number, g: number, wR: number, seed: number) => {
    const hR = style === 'ind' ? 3.1 : 2.6;
    const ua = uc - wR / 2,
      ub = uc + wR / 2;
    if (!clear(f, ua - 0.12, ub + 0.12, g + 0.02, g + hR + 0.45, 0.3)) return null;
    const c = ROLL[(seed >>> 6) % ROLL.length];
    box(f, ua, ub, g, g + hR, 0, 0.04, 'roll', c, 'roll');
    box(f, ua - 0.1, ua, g, g + hR, 0, 0.08, 'metal_dark', WHITE, 'roll');
    box(f, ub, ub + 0.1, g, g + hR, 0, 0.08, 'metal_dark', WHITE, 'roll');
    box(f, ua - 0.12, ub + 0.12, g + hR, g + hR + 0.4, 0, 0.28, 'paint', [0.5, 0.52, 0.53], 'roll');
    box(f, ua, ub, g, g + 0.08, 0.04, 0.07, 'metal_dark', WHITE, 'roll');
    // Warnstreifen-Ersatz: dunkle Bodenleiste; Industrie-Tore bekommen eine gelbe Kante
    if (style === 'ind') box(f, ua - 0.12, ub + 0.12, g + hR + 0.4, g + hR + 0.48, 0, 0.29, 'paint', [0.85, 0.66, 0.15], 'roll');
    return [ua - 0.12, ub + 0.12, g + hR + (style === 'ind' ? 0.48 : 0.4)] as const;
  };

  /** Ladenschild: Tafel (Box) + Schriftfeld; Seitenverhältnis 4:1 wie die Felder im Schild-Atlas. */
  const signAt = (f: Face, uc: number, w: number, va: number, seed: number) => {
    const h = w / 4,
      d = 0.08;
    const ua = uc - w / 2,
      ub = uc + w / 2;
    if (!clear(f, ua - 0.05, ub + 0.05, va - 0.02, va + h + 0.05, d)) return false;
    const bgs = SIGN_BG[signGroup];
    const bg = bgs[(seed >>> 3) % bgs.length];
    box(f, ua, ub, va, va + h, 0, d, signGroup === 'neon' ? 'metal_dark' : 'paint', bg, 'sign');
    const n: [number, number, number] = f.axis === 'x' ? [f.sign, 0, 0] : [0, 0, f.sign];
    const t: [number, number, number] = [n[2], 0, -n[0]];
    signs.push({
      c: pt(f, uc, va + h / 2, d + 0.004),
      u: [(t[0] * w * 0.96) / 2, 0, (t[2] * w * 0.96) / 2],
      v: [0, (h * 0.92) / 2, 0],
      n,
      cell: signCell(signGroup, hash32(seed, Math.round(uc * 10), 4099)),
      lit: signGroup === 'neon',
    });
    return true;
  };
  /** Zusammenhängende Abschnitte einer Fläche, vor denen ein Band (va..vb, Tiefe) frei ist – auch bis zur Dachkante. */
  const freeRuns = (f: Face, va: number, vb: number, depth: number, step = 0.5): [number, number][] => {
    const runs: [number, number][] = [];
    let start = -1;
    const n = Math.max(2, Math.ceil((f.u1 - f.u0 - 0.1) / step) + 1);
    const ok = (u: number) => {
      for (const w of [0.03, depth + 0.05])
        for (const v of [va + 0.01, (va + vb) / 2, vb - 0.01]) {
          const [x, y, z] = pt(f, u, v, w);
          if (!W.inBounds(x, z) || W.solid(x, y, z)) return false;
        }
      return true;
    };
    for (let i = 0; i < n; i++) {
      const u = f.u0 + 0.05 + ((f.u1 - f.u0 - 0.1) * i) / (n - 1);
      const good = ok(u);
      if (good && start < 0) start = u;
      if ((!good || i === n - 1) && start >= 0) {
        const end = good ? u : u - (f.u1 - f.u0 - 0.1) / (n - 1);
        if (end - start > 0.6) runs.push([start, end]);
        start = -1;
      }
    }
    return runs;
  };

  /** Quader vor der Wand vollständig frei (dichte Abtastung, auch in der Tiefe)? */
  const freeVol = (f: Face, ua: number, ub: number, va: number, vb: number, wa: number, wb: number) => {
    if (ua < f.u0 + 0.05 || ub > f.u1 - 0.05) return false;
    const n = (a: number, b: number) => Math.max(2, Math.ceil((b - a) / 0.3) + 1);
    const nu = n(ua, ub),
      nv = n(va, vb),
      nw = n(wa, wb);
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++)
        for (let k = 0; k < nw; k++) {
          const [x, y, z] = pt(f, ua + ((ub - ua) * i) / (nu - 1), va + ((vb - va) * j) / (nv - 1), wa + ((wb - wa) * k) / (nw - 1));
          if (!W.inBounds(x, z) || W.solid(x, y, z)) return false;
        }
    return true;
  };

  /** Hinter dem Rechteck steht durchgehend Wand (das Bauteil hängt nicht über eine Wandkante hinaus). */
  const backed = (f: Face, ua: number, ub: number, va: number, vb: number) => {
    for (const u of [ua + 0.02, (ua + ub) / 2, ub - 0.02])
      for (const v of [va + 0.02, (va + vb) / 2, vb - 0.02]) {
        const [x, y, z] = pt(f, u, v, -0.1);
        if (!W.solid(x, y, z)) return false;
      }
    return true;
  };

  /**
   * Glas-Vordach über einer Haustür: Scheibe in Stahlrahmen, zwei Kragträger obenauf, Wandschiene.
   * Höher als jeder springende Kopf (CANOPY_MIN_HEIGHT) und durchsichtig – verdeckt also niemanden.
   */
  const canopyAt = (f: Face, ua: number, ub: number, g: number, seed: number) => {
    const D = style === 'med' ? 0.95 : 1.1;
    const v = g + 3.25;
    const a = ua - 0.25,
      c = ub + 0.25;
    if (!backed(f, a, c, v - 0.06, v + 0.09) || !freeVol(f, a - 0.05, c + 0.05, v - 0.1, v + 0.12, 0.02, D + 0.1)) return false;
    const fm: FacadeMat = 'metal_dark';
    const fc: RGB = style === 'med' ? [0.62, 0.56, 0.5] : [0.55, 0.58, 0.62];
    const tint: RGB = (seed >>> 9) % 3 === 0 ? [0.75, 0.9, 0.95] : [0.9, 0.95, 1.0];
    box(f, a, c, v - 0.06, v + 0.04, 0, 0.06, fm, fc, 'canopy');
    box(f, a + 0.03, c - 0.03, v, v + 0.02, 0.06, D - 0.04, 'clear', tint, 'canopy');
    box(f, a, c, v - 0.03, v + 0.03, D - 0.04, D, fm, fc, 'canopy');
    box(f, a, a + 0.03, v - 0.03, v + 0.03, 0.06, D - 0.04, fm, fc, 'canopy');
    box(f, c - 0.03, c, v - 0.03, v + 0.03, 0.06, D - 0.04, fm, fc, 'canopy');
    for (const u of [a + 0.25, c - 0.25]) box(f, u - 0.025, u + 0.025, v + 0.02, v + 0.09, 0.06, D - 0.04, fm, fc, 'canopy');
    // Lichtleiste unter der Vorderkante (Nacht/Dämmerung)
    if (night || dusk) box(f, a + 0.06, c - 0.06, v - 0.05, v - 0.03, D - 0.05, D - 0.01, 'lit', [1.6, 1.3, 0.8], 'canopy');
    return true;
  };

  /**
   * Balkon vor einer Obergeschoss-Tür: Bodenplatte, Brüstung (Stadt: Glas oder Stabgeländer, Wüste: gemauert mit
   * Konsolen). Nur oberhalb jeder Spieler-Augenhöhe der Map (reach.maxEye): Jede Sichtlinie zwischen zwei Spielern
   * verläuft darunter, der kollisionsfreie Balkon kann also niemanden verdecken.
   */
  const balconyFits = (f: Face, ua: number, ub: number, fl: number, D: number) => fl - 0.55 >= reach.maxEye + 0.05 && backed(f, ua, ub, fl - 0.55, fl + 1.0) && freeVol(f, ua - 0.05, ub + 0.05, fl - 0.55, fl + 1.08, 0.02, D + 0.1);
  const balconyAt = (f: Face, ua: number, ub: number, fl: number, D: number, seed: number, led: RGB) => {
    if (style === 'med') {
      const wc: RGB = [0.93, 0.88, 0.78];
      box(f, ua, ub, fl - 0.18, fl, 0, D, 'paint', wc, 'balcony');
      box(f, ua, ub, fl, fl + 0.9, D - 0.12, D, 'paint', wc, 'balcony');
      box(f, ua, ua + 0.12, fl, fl + 0.9, 0, D - 0.12, 'paint', wc, 'balcony');
      box(f, ub - 0.12, ub, fl, fl + 0.9, 0, D - 0.12, 'paint', wc, 'balcony');
      const cc: RGB = [0.97, 0.94, 0.88];
      box(f, ua - 0.03, ub + 0.03, fl + 0.9, fl + 0.96, D - 0.15, D + 0.03, 'paint', cc, 'balcony');
      box(f, ua - 0.03, ua + 0.15, fl + 0.9, fl + 0.96, 0, D - 0.15, 'paint', cc, 'balcony');
      box(f, ub - 0.15, ub + 0.03, fl + 0.9, fl + 0.96, 0, D - 0.15, 'paint', cc, 'balcony');
      // Konsolen unter der Platte: zwei gestufte Kragsteine
      for (const u of [ua + 0.3, ub - 0.3]) {
        box(f, u - 0.08, u + 0.08, fl - 0.36, fl - 0.18, 0, D * 0.7, 'paint', wc, 'balcony');
        box(f, u - 0.08, u + 0.08, fl - 0.54, fl - 0.36, 0, D * 0.35, 'paint', wc, 'balcony');
      }
      return;
    }
    const mc: RGB = [0.5, 0.53, 0.58];
    box(f, ua, ub, fl - 0.2, fl, 0, D, 'concrete', WHITE, 'balcony');
    // Handlauf vorn und an den Seiten, Eckpfosten
    box(f, ua, ub, fl + 0.95, fl + 1.0, D - 0.07, D, 'metal_dark', mc, 'balcony');
    box(f, ua, ua + 0.05, fl + 0.95, fl + 1.0, 0, D - 0.07, 'metal_dark', mc, 'balcony');
    box(f, ub - 0.05, ub, fl + 0.95, fl + 1.0, 0, D - 0.07, 'metal_dark', mc, 'balcony');
    for (const u of [ua + 0.025, ub - 0.025]) box(f, u - 0.025, u + 0.025, fl, fl + 0.95, D - 0.06, D - 0.01, 'metal_dark', mc, 'balcony');
    if ((seed >>> 5) % 100 < 55) {
      // Glasbrüstung
      const tint: RGB = [0.85, 0.95, 1.0];
      box(f, ua + 0.05, ub - 0.05, fl + 0.06, fl + 0.92, D - 0.05, D - 0.03, 'clear', tint, 'balcony');
      box(f, ua + 0.01, ua + 0.03, fl + 0.06, fl + 0.92, 0.04, D - 0.06, 'clear', tint, 'balcony');
      box(f, ub - 0.03, ub - 0.01, fl + 0.06, fl + 0.92, 0.04, D - 0.06, 'clear', tint, 'balcony');
    } else {
      // Stabgeländer mit Fußleiste
      for (let u = ua + 0.14; u < ub - 0.1; u += 0.13) box(f, u - 0.01, u + 0.01, fl, fl + 0.95, D - 0.05, D - 0.03, 'metal_dark', mc, 'balcony');
      for (let w = 0.14; w < D - 0.1; w += 0.13)
        for (const u of [ua + 0.025, ub - 0.025]) box(f, u - 0.01, u + 0.01, fl, fl + 0.95, w - 0.01, w + 0.01, 'metal_dark', mc, 'balcony');
      box(f, ua, ub, fl, fl + 0.08, D - 0.06, D - 0.02, 'metal_dark', mc, 'balcony');
    }
    // Lichtleiste unter der Plattenkante (Nacht/Dämmerung)
    if ((night || dusk) && (seed >>> 11) % 100 < 60) box(f, ua + 0.08, ub - 0.08, fl - 0.23, fl - 0.2, D - 0.12, D - 0.05, 'lit', led, 'balcony');
  };

  /** Decke über dem Raum vor der Wand (1 m davor, ab 2,7 m über dem Boden bis 14 m): Unterkante oder null (im Freien) */
  const ceilingAt = (f: Face, u: number, g: number): number | null => {
    const [x, , z] = pt(f, u, 0, 1.0);
    for (let y = g + 2.7; y < g + 14; y += 0.25) if (W.solid(x, y, z)) return y;
    return null;
  };
  /** Decke eines Raums mit Innenputz (roomWalls.ts) vor dieser Stelle der Wand; unter Blech und Gitter ist man draußen */
  const lidAt = (f: Face, u: number, g: number): number | null => {
    if (!LINING[map.theme]) return null;
    const [x, , z] = pt(f, u, 0, 0.6);
    const b = W.above(x, g + 1.9, z);
    return b && b.min.y < g + TALL && !b.mat.startsWith('metal') ? b.min.y : null;
  };
  /** Innenwand: Anstrich-Sockel mit Linie, Kabeltrasse unter der Decke, Wandgeräte in freien Achsen, Fluchtwegschild über Türen */
  const interiorAt = (f: Face, ua: number, ub: number, g: number, ceil: number, segs: [number, number][], free: boolean, door: readonly [number, number, number] | null, seed: number) => {
    const ind = style === 'ind';
    const dado: RGB = ind ? [0.42, 0.5, 0.46] : night ? [0.36, 0.44, 0.58] : [0.62, 0.6, 0.56];
    const stripe: RGB = ind ? [0.95, 0.75, 0.15] : night ? [0.3, 0.85, 0.95] : [0.85, 0.82, 0.76];
    for (const [a, c] of segs) {
      const a1 = Math.max(a, f.u0 + 0.05),
        c1 = Math.min(c, f.u1 - 0.05);
      if (c1 - a1 < 0.1) continue;
      // Räume mit eigenem Anstrich haben ihr Band schon auf der Wand (roomWalls.ts)
      if (!(ROOM_LOOKS[map.theme] && ceil < g + TALL) && clear(f, a1, c1, g, g + 0.95, 0.03)) {
        box(f, a1, c1, g, g + 0.12, 0, 0.03, 'paint', [dado[0] * 0.55, dado[1] * 0.55, dado[2] * 0.55], 'interior');
        box(f, a1, c1, g + 0.12, g + 0.9, 0, 0.012, 'paint', dado, 'interior');
        box(f, a1, c1, g + 0.9, g + 0.95, 0, 0.016, 'paint', stripe, 'interior');
      }
    }
    // Kabeltrasse (Gitterrinne) unter der Decke, nur deutlich über Kopfhöhe
    const ty = ceil - 0.38;
    const ta = Math.max(ua, f.u0 + 0.08),
      tb = Math.min(ub, f.u1 - 0.08);
    if (ty > g + FACADE_HEAD_HEIGHT + 0.5 && tb - ta > 0.4 && clear(f, ta, tb, ty - 0.06, ty + 0.12, 0.34)) {
      const mc: RGB = [0.62, 0.64, 0.66];
      box(f, ta, tb, ty - 0.02, ty, 0.04, 0.32, 'metal', mc, 'interior');
      box(f, ta, tb, ty, ty + 0.08, 0.3, 0.32, 'metal', mc, 'interior');
      box(f, ta, tb, ty, ty + 0.06, 0.04, 0.06, 'metal', mc, 'interior');
      // Kabelbündel in der Rinne
      box(f, ta, tb, ty, ty + 0.05, 0.08, 0.26, 'metal_dark', [0.18, 0.18, 0.2], 'interior');
      for (let u = ta + 0.3; u < tb - 0.1; u += 1.5) box(f, u - 0.02, u + 0.02, ty - 0.06, ty + 0.12, 0, 0.32, 'metal_dark', [0.45, 0.46, 0.48], 'interior');
      // Nacht-Stadt: Lichtleiste unter der Rinne (Wandfluter)
      if (night) {
        box(f, ta, tb, ty - 0.05, ty - 0.02, 0.06, 0.1, 'lit', stripe, 'interior');
        halos.push({ c: pt(f, (ta + tb) / 2, ty - 0.55, 0.025), u: f.axis === 'x' ? [0, 0, (tb - ta) / 2 + 0.3] : [(tb - ta) / 2 + 0.3, 0, 0], v: [0, 0.75, 0], color: [stripe[0] * 0.16, stripe[1] * 0.16, stripe[2] * 0.16], lamp: 0.51 / 0.75, line: true });
      }
    }
    // Wandleuchte (Schiffsarmatur) über Kopfhöhe in jeder zweiten Achse
    const ly = Math.min(g + 2.75, ceil - 0.6);
    const lu = (ua + ub) / 2 + 0.6;
    if ((seed >>> 4) % 2 === 0 && ly > g + FACADE_HEAD_HEIGHT + 0.25 && clear(f, lu - 0.2, lu + 0.2, ly - 0.14, ly + 0.14, 0.16)) {
      box(f, lu - 0.18, lu + 0.18, ly - 0.12, ly + 0.12, 0, 0.06, 'metal_dark', [0.3, 0.31, 0.33], 'interior');
      box(f, lu - 0.15, lu + 0.15, ly - 0.09, ly + 0.09, 0.06, 0.13, 'lit', night ? [0.75, 0.95, 1.2] : [1.25, 1.12, 0.9], 'interior');
      for (const v of [ly - 0.03, ly + 0.03]) box(f, lu - 0.16, lu + 0.16, v - 0.008, v + 0.008, 0.13, 0.14, 'metal_dark', [0.25, 0.25, 0.27], 'interior');
      // Lichtkegel auf der Wand (nach unten breiter)
      const hc: RGB = night ? [0.13, 0.17, 0.22] : [0.2, 0.17, 0.125];
      // am hellsten an der Leuchte, darüber schnell, nach unten langsam auslaufend bis kurz über den Sockel
      const hv = Math.min(1.35, (ly - g - 0.4) / 2 + 0.25);
      halos.push({ c: pt(f, lu, ly + 0.45 - hv, 0.025), u: f.axis === 'x' ? [0, 0, 0.95] : [0.95, 0, 0], v: [0, hv, 0], color: hc, lamp: (hv - 0.45) / hv });
    }
    const uc = (ua + ub) / 2;
    if (door && clear(f, uc - 0.2, uc + 0.2, door[2] + 0.12, door[2] + 0.34, 0.06)) {
      const dc = (door[0] + door[1]) / 2;
      if (clear(f, dc - 0.2, dc + 0.2, door[2] + 0.12, door[2] + 0.34, 0.06)) {
        box(f, dc - 0.2, dc + 0.2, door[2] + 0.12, door[2] + 0.34, 0, 0.04, 'metal_dark', [0.85, 0.85, 0.85], 'interior');
        box(f, dc - 0.18, dc + 0.18, door[2] + 0.14, door[2] + 0.32, 0.04, 0.05, 'lit', [0.25, 1.4, 0.55], 'interior');
      }
    }
    if (!free) return;
    const r = seed % 100;
    if (r < 30) {
      // Verteilerkasten mit Leerrohr nach oben
      const u = uc + (((seed >>> 8) % 100) / 100 - 0.5) * 0.8;
      if (clear(f, u - 0.32, u + 0.32, g + 1.15, g + 2.0, 0.16)) {
        box(f, u - 0.3, u + 0.3, g + 1.2, g + 1.95, 0, 0.15, 'metal', [0.78, 0.8, 0.8], 'interior');
        box(f, u - 0.28, u + 0.28, g + 1.22, g + 1.93, 0.15, 0.16, 'metal_dark', [0.62, 0.64, 0.66], 'interior');
        box(f, u + 0.18, u + 0.24, g + 1.5, g + 1.62, 0.15, 0.18, 'paint', [0.9, 0.75, 0.1], 'interior');
        const top = Math.min(ceil - 0.05, ty > g + 2.7 ? ty - 0.02 : ceil - 0.05);
        if (clear(f, u - 0.03, u + 0.03, g + 1.95, top, 0.06)) box(f, u - 0.025, u + 0.025, g + 1.95, top, 0.02, 0.07, 'metal', [0.7, 0.72, 0.72], 'interior');
      }
    } else if (r < 48) {
      // Feuerlöscher-Schrank mit Schild darüber
      if (clear(f, uc - 0.26, uc + 0.26, g + 0.75, g + 1.95, 0.14)) {
        box(f, uc - 0.24, uc + 0.24, g + 0.8, g + 1.55, 0, 0.13, 'paint', [0.78, 0.08, 0.06], 'interior');
        box(f, uc - 0.2, uc + 0.2, g + 0.86, g + 1.49, 0.13, 0.135, 'glass', [0.9, 0.9, 0.9], 'interior');
        box(f, uc - 0.15, uc + 0.15, g + 1.65, g + 1.9, 0, 0.012, 'paint', [0.85, 0.1, 0.08], 'interior');
        box(f, uc - 0.12, uc + 0.12, g + 1.68, g + 1.87, 0.012, 0.016, 'paint', [0.95, 0.95, 0.92], 'interior');
      }
    } else if (r < 58) {
      // Brandmelder (roter Handtaster)
      if (clear(f, uc - 0.1, uc + 0.1, g + 1.3, g + 1.55, 0.08)) {
        box(f, uc - 0.08, uc + 0.08, g + 1.33, g + 1.51, 0, 0.06, 'paint', [0.8, 0.07, 0.05], 'interior');
        box(f, uc - 0.05, uc + 0.05, g + 1.37, g + 1.47, 0.06, 0.065, 'paint', [0.95, 0.95, 0.92], 'interior');
      }
    }
  };

  // ---------------------------------------------------------------- Polarstation
  /**
   * Blechmodul: dunkler Sockel, helle Stoßleisten, weißes Geschossband, kleine Bullaugen mit Schneehaube, schwere
   * Luken, Rolltore, isolierte Rohre über Kopfhöhe, Leitern und Lüftungshauben. Innenräume wie überall (interiorAt).
   */
  const stationFace = (f: Face, fh: number) => {
    const L = f.u1 - f.u0;
    const nb = Math.max(1, Math.round(L / 2.8));
    const bw = L / nb;
    const white: RGB = [0.92, 0.93, 0.94];
    const orange: RGB = [0.86, 0.36, 0.08];
    const dark: RGB = [0.2, 0.22, 0.25];
    const snow: RGB = [1.0, 1.0, 1.0];
    const piped = (fh >>> 9) % 100 < 45;
    const ladderBay = L > 5 && (fh >>> 15) % 100 < 45 ? 1 + ((fh >>> 5) % Math.max(1, nb - 1)) : -1;
    let gFace = f.base;
    for (let i = 0; i < nb; i++) {
      const ua = f.u0 + i * bw,
        ub = ua + bw,
        uc = (ua + ub) / 2;
      const [px, , pz] = pt(f, uc, 0, 0.4);
      const g = groundOf(f, px, pz);
      g0 = gFace = g;
      const bh = hash32(fh, i, 5);
      const r = (bh % 1000) / 1000;
      const a1 = Math.max(ua, f.u0 + 0.05),
        b1 = Math.min(ub, f.u1 - 0.05);
      const walk = clear(f, ua + 0.15, ub - 0.15, g + 0.05, g + 2.1, 0.3);
      const ceil = ceilingAt(f, uc, g);
      let gap: readonly [number, number, number] | null = null;
      let win = false;
      const portAt = (sill: number, w: number, h: number, seed: number, low: boolean) => {
        const pa = uc - w / 2,
          pb = uc + w / 2;
        if (!clear(f, pa - 0.14, pb + 0.14, sill - 0.14, sill + h + 0.2, 0.16)) return false;
        const lit = (seed >>> 4) % 100 < 55;
        // Rahmen mit abgeschrägten Ecken: vier Leisten und vier kurze Eckstücke
        const t = 0.1,
          d = 0.1;
        box(f, pa - t, pb + t, sill - t, sill, 0, d, 'paint', white, 'window');
        box(f, pa - t, pb + t, sill + h, sill + h + t, 0, d, 'paint', white, 'window');
        box(f, pa - t, pa, sill, sill + h, 0, d, 'paint', white, 'window');
        box(f, pb, pb + t, sill, sill + h, 0, d, 'paint', white, 'window');
        for (const [ca, cb] of [[pa, pa + 0.09], [pb - 0.09, pb]] as const) for (const [va, vb] of [[sill, sill + 0.09], [sill + h - 0.09, sill + h]] as const) box(f, ca, cb, va, vb, 0, d * 0.8, 'paint', white, 'window');
        box(f, pa, pb, sill, sill + h, 0, 0.012, lit ? 'room' : 'glass', lit ? ((seed >>> 14) % 3 ? [1.25, 0.88, 0.5] : [0.75, 0.95, 1.15]) : [1, 1, 1], 'window');
        if (w > 1.2) box(f, uc - 0.03, uc + 0.03, sill, sill + h, 0, 0.05, 'metal_dark', dark, 'window');
        // Wetterblende mit Schneehaube
        const vd = low ? 0.15 : 0.24;
        box(f, pa - t - 0.04, pb + t + 0.04, sill + h + t, sill + h + t + 0.04, 0, vd, 'metal_dark', dark, 'window');
        box(f, pa - t, pb + t, sill + h + t + 0.04, sill + h + t + 0.09, 0, vd - 0.03, 'snow', snow, 'window');
        return true;
      };
      if (walk && ceil === null) {
        if (r < 0.2) {
          // Luke: orange Stahltür in dunkler Zarge mit Sichtfenster, Handrad und Leuchte
          const dW = 1.15,
            dH = 2.12;
          const da = uc - dW / 2,
            db = uc + dW / 2;
          if (clear(f, da - 0.2, db + 0.2, g + 0.02, g + dH + 0.62, 0.17)) {
            box(f, da - 0.16, da, g, g + dH, 0, 0.12, 'metal_dark', dark, 'door');
            box(f, db, db + 0.16, g, g + dH, 0, 0.12, 'metal_dark', dark, 'door');
            box(f, da - 0.16, db + 0.16, g + dH, g + dH + 0.16, 0, 0.12, 'metal_dark', dark, 'door');
            box(f, da, db, g, g + 0.14, 0, 0.1, 'metal_dark', dark, 'door');
            box(f, da, db, g + 0.14, g + dH, 0, 0.05, 'paint', orange, 'door');
            const k: RGB = [orange[0] * 0.75, orange[1] * 0.75, orange[2] * 0.75];
            box(f, da + 0.1, db - 0.1, g + 0.26, g + 0.92, 0.05, 0.07, 'paint', k, 'door');
            box(f, da + 0.28, db - 0.28, g + 1.42, g + 1.86, 0.05, 0.075, 'metal_dark', dark, 'door');
            box(f, da + 0.33, db - 0.33, g + 1.47, g + 1.81, 0.075, 0.08, 'glass', WHITE, 'door');
            for (const v of [0.55, 1.15, 1.75]) box(f, da - 0.05, da + 0.1, g + v, g + v + 0.1, 0.05, 0.14, 'metal', WHITE, 'door');
            box(f, db - 0.3, db - 0.08, g + 1.08, g + 1.12, 0.05, 0.13, 'metal', WHITE, 'door');
            box(f, db - 0.21, db - 0.17, g + 0.99, g + 1.21, 0.05, 0.13, 'metal', WHITE, 'door');
            box(f, uc - 0.16, uc + 0.16, g + dH + 0.26, g + dH + 0.38, 0, 0.13, 'lit', [1.7, 0.75, 0.25], 'door');
            gap = [da - 0.16, db + 0.16, g + dH + 0.42];
          }
        } else if (r < 0.34 && bw >= 2.6) gap = rollAt(f, uc, g, Math.min(2.4, bw - 0.4), bh);
        else if (r < 0.74) win = portAt(g + 1.25, (bh >>> 9) & 1 ? 0.8 : 1.5, 0.7, bh, true);
        if (gap && (bh >>> 16) % 100 < 75) signAt(f, uc, Math.min(bw - 0.4, 2.2), gap[2] + 0.06, bh);
        else if (!gap && !win && (bh >>> 12) % 100 < 40) {
          // Verteilerkasten mit Kabelrohr nach oben
          if (clear(f, uc - 0.4, uc + 0.4, g + 0.9, g + 2.6, 0.19)) {
            box(f, uc - 0.36, uc + 0.36, g + 1.0, g + 1.9, 0, 0.18, 'metal', [0.8, 0.82, 0.84], 'interior');
            box(f, uc - 0.32, uc + 0.32, g + 1.04, g + 1.86, 0.18, 0.19, 'paint', [0.92, 0.76, 0.12], 'interior');
            box(f, uc - 0.03, uc + 0.03, g + 1.9, g + 2.6, 0.02, 0.08, 'metal_dark', dark, 'interior');
          }
        }
      }
      if (walk && ceil !== null) {
        if (r < 0.16) gap = doorAt(f, uc, g, bh);
        const segs: [number, number][] = gap ? [[ua, gap[0]], [gap[1], ub]] : [[ua, ub]];
        interiorAt(f, ua, ub, g, ceil, segs, !gap, gap, hash32(bh, 31));
        continue;
      }
      {
        // freie Wandstücke und Luken für Modulnummern (decals.ts)
        const n: [number, number, number] = f.axis === 'x' ? [f.sign, 0, 0] : [0, 0, f.sign];
        if (gap) spots.push({ kind: 'door', a: pt(f, gap[0], g, 0), b: pt(f, gap[1], g, 0), n, ground: g, top: f.top, seed: bh });
        else if (walk && !win) spots.push({ kind: 'free', a: pt(f, ua + 0.2, g, 0), b: pt(f, ub - 0.2, g, 0), n, ground: g, top: f.top, seed: bh });
      }
      // Sockel (Stelzen-Schürze) und weiße Linie darüber
      const segs: [number, number][] = gap ? [[a1, gap[0]], [gap[1], b1]] : [[a1, b1]];
      for (const [a, c] of segs)
        if (c - a > 0.1 && clear(f, a, c, g, g + 0.62, 0.05)) {
          box(f, a, c, g, g + 0.5, 0, 0.045, 'metal_dark', [0.3, 0.32, 0.35], 'plinth');
          box(f, a, c, g + 0.5, g + 0.58, 0, 0.03, 'paint', white, 'plinth');
        }
      // Stoßleiste zwischen den Modulen
      if (i > 0 && clear(f, ua - 0.06, ua + 0.06, g + 0.6, f.top - 0.32, 0.07)) box(f, ua - 0.05, ua + 0.05, g + 0.58, f.top - 0.32, 0, 0.055, 'paint', white, 'fin');
      // Geschossband
      if (f.top > g + 4 && clear(f, a1, b1, g + 3.05, g + 3.4, 0.06)) box(f, a1, b1, g + 3.1, g + 3.34, 0, 0.05, 'paint', white, 'ledge');
      // Obergeschoss-Bullaugen, Lüftungshauben
      for (let k = 1; k <= 2; k++) {
        const sill = g + 1.0 + k * 3.1;
        if (sill + 1.3 > f.top) break;
        const ws = hash32(bh, k, 9);
        if (ws % 100 < 58) portAt(sill, (ws >>> 9) & 1 ? 0.8 : 1.5, 0.75, ws, false);
        else if (ws % 100 < 74 && clear(f, uc - 0.45, uc + 0.45, sill, sill + 0.7, 0.35)) {
          box(f, uc - 0.4, uc + 0.4, sill + 0.05, sill + 0.65, 0, 0.32, 'metal', [0.82, 0.84, 0.86], 'interior');
          for (let v = sill + 0.12; v < sill + 0.6; v += 0.11) box(f, uc - 0.36, uc + 0.36, v, v + 0.05, 0.32, 0.34, 'metal_dark', dark, 'interior');
          box(f, uc - 0.4, uc + 0.4, sill + 0.65, sill + 0.71, 0, 0.3, 'snow', snow, 'interior');
        }
      }
      // isolierte Versorgungsrohre mit Schellen über Kopfhöhe
      if (piped && clear(f, a1, b1, g + 2.62, g + 3.0, 0.32) && !gap) {
        for (const [v, rr, c] of [
          [2.88, 0.1, [0.78, 0.8, 0.83]],
          [2.68, 0.06, orange],
        ] as const)
          box(f, a1, b1, g + v - rr, g + v + rr, 0.06, 0.06 + rr * 2, c === orange ? 'paint' : 'metal', c as RGB, 'pipe');
        box(f, uc - 0.04, uc + 0.04, g + 2.58, g + 3.02, 0, 0.29, 'metal_dark', dark, 'pipe');
      }
      // Leiter zum Dach
      if (i === ladderBay && !gap && !win) {
        const vb = f.top - 0.1;
        if (clear(f, ua + 0.2, ua + 0.75, g + 0.4, vb - 0.06, 0.2)) {
          for (const u of [ua + 0.24, ua + 0.68]) box(f, u - 0.025, u + 0.025, g + 0.45, vb, 0.03, 0.18, 'metal', [0.9, 0.78, 0.2], 'pipe');
          for (let v = g + 0.6; v < vb - 0.1; v += 0.3) box(f, ua + 0.24, ua + 0.68, v - 0.015, v + 0.015, 0.06, 0.17, 'metal', [0.75, 0.77, 0.8], 'pipe');
        }
      }
    }
    // Dachkante: weiße Attika mit dicker Schneelippe, an manchen Seiten Positionslichter
    g0 = gFace;
    for (const [a, c] of freeRuns(f, f.top - 0.32, f.top, 0.17)) {
      box(f, a, c, f.top - 0.32, f.top - 0.1, 0, 0.09, 'paint', white, 'cornice');
      box(f, a, c, f.top - 0.1, f.top, 0, 0.15, 'snow', snow, 'cornice');
      if ((fh >>> 19) % 100 < 45) for (let u = a + 0.6; u < c - 0.3; u += 5.6) box(f, u - 0.07, u + 0.07, f.top - 0.29, f.top - 0.15, 0.07, 0.15, 'lit', [1.8, 0.35, 0.18], 'interior');
    }
  };

  const tools = { box, pt, clear, backed, freeRuns, groundOf, setGround: (g: number) => void (g0 = g), ceilingAt, interiorAt, doorAt, rollAt, signAt, solid: W.solid.bind(W), inBounds: W.inBounds.bind(W), deckAt: W.ground.bind(W), spots, houses, led: LED[map.theme], out };
  // ---------------------------------------------------------------- Flächen durchgehen
  for (const b of map.brushes) {
    if (b.style || b.noCollide || !wallMats.has(b.mat)) continue;
    const h = b.max.y - b.min.y,
      wx = b.max.x - b.min.x,
      wz = b.max.z - b.min.z;
    if (h < (style === 'garden' ? 2.2 : 3) || Math.min(wx, wz) < 1.5) continue;
    const faces: Face[] = [
      { axis: 'x', sign: 1, plane: b.max.x, u0: b.min.z, u1: b.max.z, base: b.min.y, top: b.max.y },
      { axis: 'x', sign: -1, plane: b.min.x, u0: b.min.z, u1: b.max.z, base: b.min.y, top: b.max.y },
      { axis: 'z', sign: 1, plane: b.max.z, u0: b.min.x, u1: b.max.x, base: b.min.y, top: b.max.y },
      { axis: 'z', sign: -1, plane: b.min.z, u0: b.min.x, u1: b.max.x, base: b.min.y, top: b.max.y },
    ];
    for (const f of faces) {
      const L = f.u1 - f.u0;
      if (L < 2.4) continue;
      const fh = hash32(Math.round(f.plane * 10), Math.round(f.u0 * 10), f.axis === 'x' ? 11 + f.sign : 23 + f.sign);
      if (style === 'station') {
        stationFace(f, fh);
        continue;
      }
      if (style === 'garden') {
        gardenFace(tools, f, fh, b);
        continue;
      }
      const bayW = style === 'ind' ? 3.6 : 3;
      const nb = Math.max(1, Math.round(L / bayW));
      const bw = L / nb;
      const beams = style === 'med' && fh % 100 < 35;
      const pipeSide = style !== 'med' && (fh >>> 7) % 100 < 45 ? (fh >>> 3) & 1 : -1;
      const ledge = urban ? (fh >>> 11) % 100 < 70 : style === 'med' && (fh >>> 11) % 100 < 55;
      // Near-Future: Glasfassaden-Bänder, Stahl-Lisenen und Geschoss-Lichtband (je Fläche per Zufall, deterministisch)
      const curtain = style !== 'ind' && L >= 8 && f.top - f.base >= 6.5 && (fh >>> 13) % 100 < 35;
      const fins = style !== 'ind' && f.top - f.base >= 5.5 && (fh >>> 23) % 100 < 45;
      const band = f.top - f.base >= 5 && (fh >>> 25) % 100 < 40;
      const ledPal = LED[map.theme];
      const ledCol = (fh >>> 17) % 100 < 40 ? ledPal[0] : ledPal[1];
      for (let i = 0; i < nb; i++) {
        const ua = f.u0 + i * bw,
          ub = ua + bw,
          uc = (ua + ub) / 2;
        const [px, , pz] = pt(f, uc, 0, 0.4);
        const g = groundOf(f, px, pz);
        g0 = g;
        const bh = hash32(fh, i, 5);
        const r = (bh % 1000) / 1000;
        const walk = clear(f, ua + 0.15, ub - 0.15, g + 0.05, g + 2.1, 0.3);
        const upstairs = g > f.base + 2; // Innenwand im Obergeschoss: keine Rolltore
        let gap: readonly [number, number, number] | null = null;
        let signed = false;
        if (walk) {
          let win = false,
            door = false;
          // Läden: Schild über Tür bzw. Rolltor (Wahrscheinlichkeit je Stil)
          const shopR = ((bh >>> 16) % 100) / 100;
          const shopDoor = shopR < (style === 'med' ? 0.4 : urban ? 0.45 : 0);
          const shopRoll = shopR < (style === 'ind' ? 0.5 : 0.8);
          const sw = Math.min(bw - 0.4, 2.8);
          if (style === 'med') {
            if (r < 0.22) door = !!(gap = doorAt(f, uc, g, bh, !shopDoor));
            else if (r < 0.62) win = windowAt(f, uc, g + 1.05, 1.0, 1.3, bh, true);
          } else if (style === 'ind') {
            if (r < 0.32 && bw >= 3.2 && !upstairs) gap = rollAt(f, uc, g, Math.min(3.2, bw - 0.6), bh);
            else if (r < 0.48) door = !!(gap = doorAt(f, uc, g, bh));
            else if (r < 0.82) win = windowAt(f, uc, g + 1.15, 2.1, 1.3, bh, true);
          } else {
            if (r < 0.2) door = !!(gap = doorAt(f, uc, g, bh, !shopDoor));
            else if (r < 0.38 && bw >= 2.8 && !upstairs) gap = rollAt(f, uc, g, Math.min(2.6, bw - 0.5), bh);
            else if (r < 0.85) win = windowAt(f, uc, g + 1.0, 1.15, 1.4, bh, true);
          }
          if (gap && sw >= 1.6) {
            if (door && shopDoor) signed = signAt(f, uc, sw, gap[2] + 0.14, bh);
            else if (!door && shopRoll) signed = signAt(f, uc, sw, gap[2] + 0.12, bh);
          }
          // freie Wandstücke und Türen merken (Plakate, Graffiti, Hausnummern; siehe decals.ts)
          const spot = (kind: FacadeSpot['kind'], u0: number, u1: number) => {
            const n: [number, number, number] = f.axis === 'x' ? [f.sign, 0, 0] : [0, 0, f.sign];
            spots.push({ kind, a: pt(f, u0, g, 0), b: pt(f, u1, g, 0), n, ground: g, top: f.top, seed: bh });
          };
          if (!gap && !win) spot('free', Math.max(ua + 0.25, f.u0 + 0.6), Math.min(ub - 0.25, f.u1 - 0.6));
          else if (door && gap) spot('door', gap[0], gap[1]);
          // Sockel (um Türen/Tore herum ausgespart)
          const pc: RGB = style === 'med' ? [0.62, 0.55, 0.46] : [0.7, 0.7, 0.7];
          const pm: FacadeMat = style === 'med' ? 'paint' : 'concrete';
          const ph = style === 'med' ? 0.5 : 0.4;
          const segs: [number, number][] = gap ? [[ua, gap[0]], [gap[1], ub]] : [[ua, ub]];
          const ceil = ceilingAt(f, uc, g);
          if (ceil !== null) interiorAt(f, ua, ub, g, ceil, segs, !gap && !win, door ? gap : null, hash32(bh, 31));
          else
            for (const [a, c] of segs) if (c - a > 0.1 && clear(f, Math.max(a, f.u0 + 0.05), Math.min(c, f.u1 - 0.05), g, g + ph, 0.03)) box(f, Math.max(a, f.u0 + 0.05), Math.min(c, f.u1 - 0.05), g, g + ph, 0, 0.025, pm, pc, 'plinth');
        }
        // Obergeschosse
        const maxUp = urban ? 3 : style === 'med' ? 2 : 1;
        // Balkon-Achse: übereinanderliegende Balkone in derselben Achse (Stadt und Wüste)
        const bD = style === 'med' ? 0.95 : 1.15;
        const bwid = Math.min(bw - 0.6, style === 'med' ? 2.2 : 2.8);
        const bA = uc - bwid / 2,
          bB = uc + bwid / 2;
        const balAxis = style !== 'ind' && !curtain && bwid >= 1.9 && bA >= f.u0 + 0.6 && bB <= f.u1 - 0.6 && hash32(bh, 77) % 100 < (style === 'med' ? 35 : 40);
        // Halle über zwei Geschosse: an den Innenwänden gibt es keine Wohnungsfenster und Gesimse
        const lid = lidAt(f, uc, g);
        const hall = lid !== null && lid > g + 5.5;
        for (let k = 1; k <= maxUp; k++) {
          let fl = g + k * 3.2;
          if (hall && fl < lid) continue;
          // Galerie oder Deck vor der Wand: Fenster auf Höhe dieses Bodens ausrichten
          const deck = W.ground(px, pz, fl + 1.6);
          if (deck > g + 2 && Math.abs(deck - fl) < 1.6) fl = deck;
          const sill = fl + 1.0;
          if (balAxis && fl + 2.6 < f.top - 0.6 && balconyFits(f, bA, bB, fl, bD)) {
            const ws = hash32(bh, k, 9);
            if (windowAt(f, uc, fl + 0.08, style === 'med' ? 0.95 : 1.1, 2.1, ws, false)) {
              balconyAt(f, bA, bB, fl, bD, ws, ledCol);
              continue;
            }
          }
          const wH = style === 'ind' ? 1.4 : 1.35;
          if (sill + wH + 0.5 > f.top) break;
          if (curtain) {
            // durchgehendes Glasband über die ganze Achse statt Einzelfenster
            const va = sill - 0.3,
              vb = Math.min(sill + wH + 0.4, f.top - 0.75);
            const ca = Math.max(ua, f.u0 + 0.1),
              cb = Math.min(ub, f.u1 - 0.1);
            if (vb - va > 1 && clear(f, ca, cb, va - 0.07, vb + 0.07, 0.08)) {
              const cs = hash32(bh, k, 13);
              const lit = (night || dusk) && cs % 100 < (night ? 40 : 15);
              const tint: RGB = map.theme === 'desert' || map.theme === 'ruins' ? [1.05, 0.95, 0.85] : [0.85, 0.95, 1.1];
              box(f, ca, cb, va, vb, 0, 0.02, lit ? 'room' : 'glass', lit ? [0.78, 0.86, 1.0] : tint, 'window');
              const mc: RGB = [0.55, 0.58, 0.62];
              box(f, ca, cb, va - 0.06, va, 0, 0.07, 'metal_dark', mc, 'window');
              box(f, ca, cb, vb, vb + 0.06, 0, 0.07, 'metal_dark', mc, 'window');
              for (const u of [ca + 0.03, (ca + cb) / 2, ...(i === nb - 1 ? [cb - 0.03] : [])]) box(f, u - 0.03, u + 0.03, va, vb, 0, 0.06, 'metal_dark', mc, 'window');
              continue;
            }
          }
          windowAt(f, uc, sill, style === 'ind' ? 2.4 : style === 'med' ? 0.95 : 1.15, wH, hash32(bh, k, 9), false);
        }
        // Stahl-Lisene an der Achsgrenze (Obergeschosse)
        if (fins && !hall && i > 0) {
          const va = g + 3.3,
            vb = f.top - 0.65;
          if (vb - va > 1.2 && clear(f, ua - 0.05, ua + 0.05, va, vb, 0.14)) box(f, ua - 0.04, ua + 0.04, va, vb, 0, 0.13, 'metal_dark', [0.5, 0.53, 0.58], 'fin');
        }
        // Geschoss-Lichtband zwischen Erd- und Obergeschoss
        if (band) {
          const ba = Math.max(ua, f.u0 + 0.08),
            bb = Math.min(ub, f.u1 - 0.08);
          if (clear(f, ba, bb, g + 2.9, g + 2.96, 0.06)) box(f, ba, bb, g + 2.91, g + 2.95, 0, 0.04, 'lit', ledCol, 'led');
        }
        // Gesims zwischen Erdgeschoss und 1. OG
        const la = Math.max(ua, f.u0 + 0.06),
          lb = Math.min(ub, f.u1 - 0.06);
        const room = lid !== null;
        if (ledge && !room && urban && f.top >= g + 5 && clear(f, la, lb, g + 3.0, g + 3.2, 0.1)) box(f, la, lb, g + 3.02, g + 3.18, 0, 0.08, 'concrete', WHITE, 'ledge');
        // Wüste: schlankes, hell gestrichenes Geschossband (nicht hinter einem Ladenschild)
        if (ledge && style === 'med' && !signed && f.top >= g + 5 && clear(f, la, lb, g + 3.0, g + 3.18, 0.07)) box(f, la, lb, g + 3.02, g + 3.16, 0, 0.05, 'paint', [0.9, 0.85, 0.74], 'ledge');
        // Holzbalken-Köpfe unter der Dachkante (Wüste)
        if (beams && f.top - g >= 3.5) {
          const v = f.top - 0.55;
          for (let u = ua + 0.5; u < ub - 0.3; u += 1.0)
            if (clear(f, u - 0.09, u + 0.09, v, v + 0.17, 0.32)) box(f, u - 0.09, u + 0.09, v, v + 0.17, 0, 0.32, 'wood', [0.62, 0.48, 0.36], 'beam');
        }
      }
      // Eck-Lisenen: flacher Pfeiler in der Wandoberfläche an echten Gebäudeecken, vom Boden bis unter das Dachgesims
      const wm = WALL_FMAT[b.mat];
      if (wm && f.top - f.base >= 3.5 && L >= 4 && (fh >>> 27) % 100 < 80) {
        const pw = style === 'ind' ? 0.46 : 0.38,
          pd = 0.05;
        const k = style === 'med' ? 0.84 : style === 'ind' ? 0.78 : 0.88;
        for (const end of [0, 1]) {
          const uEdge = end ? f.u1 : f.u0;
          const dir = end ? -1 : 1;
          const ua = end ? f.u1 - pw : f.u0 - pd,
            ub = end ? f.u1 + pd : f.u0 + pw;
          const [px, , pz] = pt(f, uEdge + dir * pw * 0.5, 0, 0.4);
          const g = groundOf(f, px, pz);
          g0 = g;
          const vb = f.top - (urban ? 0.5 : style === 'med' ? 0.3 : 0.24);
          if (vb - g < 2.5) continue;
          // echte Ecke: hinter der Kante geht die Wand nicht weiter (kein anschließender Block in derselben Flucht)
          const corner = [g + 1.2, (g + vb) / 2, vb - 0.3].every((v) => {
            const [x, y, z] = pt(f, uEdge - dir * 0.12, v, -0.12);
            return !W.solid(x, y, z);
          });
          if (!corner) continue;
          let free = true;
          for (const w of [0.02, pd + 0.04])
            for (let j = 0, n = Math.ceil((vb - g) / 0.5); j <= n && free; j++)
              for (const u of [ua + 0.01, (ua + ub) / 2, ub - 0.01]) {
                const v = g + 0.05 + ((vb - g - 0.06) * j) / n;
                const [x, y, z] = pt(f, u, v, w);
                if (!W.inBounds(x, z) || W.solid(x, y, z)) {
                  free = false;
                  break;
                }
              }
          if (!free) continue;
          box(f, ua, ub, g, vb, 0, pd, wm, [k, k, k * 0.97], 'fin');
          // Überstand um die Ecke: Rückseite kann sichtbar sein
          out[out.length - 1].back = -1;
        }
      }
      // Fallrohr an einem Ende der Fläche
      if (pipeSide >= 0 && f.top - f.base >= 3.5) {
        const u = pipeSide ? f.u1 - 0.3 : f.u0 + 0.3;
        const [px, , pz] = pt(f, u, 0, 0.4);
        const g = groundOf(f, px, pz);
        g0 = g;
        const vt = f.top - 0.25;
        if (clear(f, u - 0.08, u + 0.08, g, vt, 0.2)) {
          box(f, u - 0.05, u + 0.05, g + 0.25, vt, 0.03, 0.13, 'metal_dark', [0.8, 0.82, 0.84], 'pipe');
          box(f, u - 0.05, u + 0.05, g + 0.05, g + 0.25, 0.03, 0.19, 'metal_dark', [0.8, 0.82, 0.84], 'pipe');
          for (let v = g + 1.2; v < vt - 0.3; v += 1.6) box(f, u - 0.07, u + 0.07, v, v + 0.04, 0, 0.14, 'metal_dark', WHITE, 'pipe');
          box(f, u - 0.12, u + 0.12, vt - 0.12, vt, 0, 0.16, 'metal_dark', [0.8, 0.82, 0.84], 'pipe');
        }
      }
      // Dachgesims: Band unter der Dachkante, nur wo die Fläche frei bis oben reicht (kein Anbau davor)
      if (f.top - f.base >= 3.5) {
        g0 = f.base;
        const topV = f.top;
        if (urban)
          for (const [a, c] of freeRuns(f, topV - 0.45, topV, 0.17)) {
            box(f, a, c, topV - 0.45, topV - 0.32, 0, 0.06, 'concrete', WHITE, 'cornice');
            box(f, a, c, topV - 0.32, topV, 0, 0.16, 'concrete', WHITE, 'cornice');
          }
        else if (style === 'med')
          for (const [a, c] of freeRuns(f, topV - 0.28, topV, 0.1)) box(f, a, c, topV - 0.28, topV, 0, 0.08, 'paint', [0.9, 0.84, 0.72], 'cornice');
        else for (const [a, c] of freeRuns(f, topV - 0.22, topV, 0.06)) box(f, a, c, topV - 0.22, topV, 0, 0.05, 'metal_dark', [0.85, 0.86, 0.88], 'cornice');
      }
      // Near-Future: Lichtband unter der Dachkante und vertikale Lichtkante an einer Gebäudeecke
      if (f.top - f.base >= 3.5) {
        g0 = f.base;
        const ledV = urban ? f.top - 0.5 : style === 'med' ? f.top - 0.34 : f.top - 0.28;
        if ((fh >>> 19) % 100 < 80)
          for (const [a, c] of freeRuns(f, ledV - 0.05, ledV, 0.07)) if (c - a > 1.2) box(f, a + 0.1, c - 0.1, ledV - 0.045, ledV, 0, 0.045, 'lit', ledCol, 'led');
        if ((fh >>> 21) % 100 < 35) {
          const u = (fh >>> 2) & 1 ? f.u1 - 0.14 : f.u0 + 0.14;
          const [px, , pz] = pt(f, u, 0, 0.4);
          const g = groundOf(f, px, pz);
          g0 = g;
          const va = g + 2.4,
            vb = ledV - 0.15;
          if (vb - va > 1.5 && clear(f, u - 0.05, u + 0.05, va, vb, 0.07)) box(f, u - 0.03, u + 0.03, va, vb, 0, 0.045, 'lit', ledPal[0], 'led');
        }
      }
    }
  }
  // ---------------------------------------------------------------- freistehende dünne Mauern (Durchgänge, Hofmauern)
  // Sockel, Pfeilervorlagen an den Enden und alle ~3 m, Abschlussband oben; freie Felder als Plakat-/Graffiti-Flächen.
  // Stürze über Öffnungen (schweben über dem Boden) bekommen nur das Abschlussband.
  for (const b of map.brushes) {
    if (b.style || b.noCollide || !WALL_MATS.has(b.mat)) continue;
    const h = b.max.y - b.min.y,
      wx = b.max.x - b.min.x,
      wz = b.max.z - b.min.z;
    if (h < 2 || Math.min(wx, wz) >= 1.5 || Math.max(wx, wz) < 1.2) continue;
    const ax: 'x' | 'z' = wx < wz ? 'x' : 'z';
    const faces: Face[] =
      ax === 'x'
        ? [
            { axis: 'x', sign: 1, plane: b.max.x, u0: b.min.z, u1: b.max.z, base: b.min.y, top: b.max.y },
            { axis: 'x', sign: -1, plane: b.min.x, u0: b.min.z, u1: b.max.z, base: b.min.y, top: b.max.y },
          ]
        : [
            { axis: 'z', sign: 1, plane: b.max.z, u0: b.min.x, u1: b.max.x, base: b.min.y, top: b.max.y },
            { axis: 'z', sign: -1, plane: b.min.z, u0: b.min.x, u1: b.max.x, base: b.min.y, top: b.max.y },
          ];
    for (const f of faces) {
      const L = f.u1 - f.u0;
      const uc = (f.u0 + f.u1) / 2;
      const [px, , pz] = pt(f, uc, 0, 0.4);
      const gr = W.ground(px, pz, f.base + 1.2);
      const lintel = Number.isFinite(gr) && f.base > gr + 0.3;
      const g = !Number.isFinite(gr) || gr < f.base - 0.05 || lintel ? f.base : gr;
      g0 = g;
      const fh = hash32(Math.round(f.plane * 10), Math.round(f.u0 * 10), f.axis === 'x' ? 41 + f.sign : 53 + f.sign);
      const cop: RGB = style === 'med' ? [0.9, 0.84, 0.72] : [0.78, 0.78, 0.78];
      const copM: FacadeMat = style === 'med' ? 'paint' : 'concrete';
      // Zimmerwand (Decke gleich über der Wand): Innenputz statt Mauergliederung wie im Freien
      const room = [0.2, 0.5, 0.8].every((k) => lidAt(f, f.u0 + L * k, Number.isFinite(gr) ? gr : f.base) !== null);
      // Abschlussband oben (über Kopfhöhe, darf etwas weiter vorstehen)
      if (!room && f.top - g >= 2.6) for (const [a, c] of freeRuns(f, f.top - 0.22, f.top, 0.08)) box(f, a, c, f.top - 0.22, f.top, 0, 0.06, copM, cop, 'cornice');
      if (style === 'garden' && !room) gardenWallFace(tools, f, Number.isFinite(gr) ? gr : f.base, fh);
      if (lintel || f.top - g < 2.4) continue;
      // Sockel
      const pc: RGB = style === 'med' ? [0.62, 0.55, 0.46] : [0.7, 0.7, 0.7];
      const pm: FacadeMat = style === 'med' ? 'paint' : 'concrete';
      if (!room) for (const [a, c] of freeRuns(f, g, g + 0.4, 0.03)) box(f, a, c, g, g + 0.4, 0, 0.025, pm, pc, 'plinth');
      // Pfeilervorlagen: an beiden Enden und gleichmäßig dazwischen
      const n = Math.max(1, Math.round(L / 3));
      const pw = 0.32;
      const vt = f.top - (f.top - g >= 2.6 ? 0.22 : 0);
      const fins: number[] = [];
      for (let i = 0; i <= n; i++) {
        const u = Math.min(f.u1 - pw / 2 - 0.05, Math.max(f.u0 + pw / 2 + 0.05, f.u0 + (L * i) / n));
        if (clear(f, u - pw / 2, u + pw / 2, g + 0.4, vt, 0.08)) {
          if (!room) box(f, u - pw / 2, u + pw / 2, g + 0.4, vt, 0, 0.05, copM, pc, 'fin');
          fins.push(u);
        }
      }
      // Felder zwischen den Vorlagen: Plakate, Graffiti, Flecken (Decal-System)
      for (let i = 0; i + 1 < fins.length; i++) {
        const a = fins[i] + pw / 2 + 0.25,
          c = fins[i + 1] - pw / 2 - 0.25;
        if (c - a < 1) continue;
        const n3: [number, number, number] = f.axis === 'x' ? [f.sign, 0, 0] : [0, 0, f.sign];
        spots.push({ kind: 'free', a: pt(f, a, g, 0), b: pt(f, c, g, 0), n: n3, ground: g, top: f.top, seed: hash32(fh, i, 7) });
      }
    }
  }
  /** Öffnungen der Lüftungsrohre auf den Dächern (Dampf in ambient.ts) */
  const vents: [number, number, number][] = [];
  roofDressing(map, style, W, out, reach, vents, houses);
  // Ausgebaute Innenräume (gardenRooms.ts): keine Türen, Fenster, Rolltore und Kabel der Straßenseite
  if (map.floors.some((f) => f.room)) {
    const free = (p: readonly number[]) => !insideRoom(map, p);
    const drop = <T>(l: T[], at: (o: T) => readonly number[]) => l.splice(0, l.length, ...l.filter((o) => free(at(o))));
    drop(out, (b) => b.min.map((v, i) => (v + b.max[i]) / 2));
    drop(spots, (s) => s.a.map((v, i) => (v + s.b[i]) / 2 + s.n[i] * 0.1 + (i === 1 ? 1 : 0)));
    drop(signs, (s) => s.c);
    drop(halos, (h) => h.c);
    drop(vents, (v) => v);
    drop(houses, (h) => [h.at[0] + h.n[0] * 0.1, h.at[1] + h.h / 2, h.at[2] + h.n[2] * 0.1]);
  }
  return { boxes: trimToSolids(out, [...solidList, ...map.dynamics]), spots, signs, halos, vents, houses };
}

// ------------------------------------------------------------------ Dächer: Brüstungen und Aufbauten

/** Wandmaterial → Fassaden-Material (Brüstung in derselben Oberfläche wie die Wand darunter). */
const WALL_FMAT: Partial<Record<MaterialId, FacadeMat>> = {
  sandstone: 'sandstone',
  sandstone_dark: 'sandstone_dark',
  plaster: 'plaster',
  plaster_white: 'paint',
  concrete: 'concrete',
  concrete_dark: 'concrete_dark',
  brick: 'brick',
  metal: 'metal',
  metal_dark: 'metal_dark',
};

type RoofItem = 'ac' | 'tank' | 'vent' | 'antenna' | 'hatch' | 'skylight' | 'fan';
/** Grundfläche (x, z) und Höhe der Dachaufbauten */
const ROOF_ITEM: Record<RoofItem, [number, number, number]> = {
  tank: [1.3, 1.3, 1.65],
  ac: [1.15, 0.85, 0.95],
  vent: [0.5, 0.5, 0.85],
  antenna: [0.9, 0.9, 3.2],
  hatch: [1, 1, 0.3],
  skylight: [2.4, 1.4, 0.55],
  fan: [1.4, 1.4, 0.8],
};
const ROOF_ITEMS: Record<Style, RoofItem[]> = {
  urban: ['ac', 'ac', 'vent', 'tank', 'antenna', 'hatch', 'skylight', 'vent'],
  ind: ['fan', 'fan', 'vent', 'skylight', 'skylight', 'ac', 'vent', 'hatch'],
  med: ['tank', 'tank', 'antenna', 'hatch', 'vent', 'ac'],
  station: ['vent', 'ac', 'antenna', 'tank', 'vent', 'hatch', 'antenna'],
  garden: ['skylight', 'hatch', 'vent', 'skylight', 'ac'],
};

/**
 * Brüstungen entlang freier Dachkanten und Dachaufbauten (Klimageräte, Wassertanks, Lüfter, Antennen, Luken,
 * Oberlichter). Nur auf Dächern, die laut roofReach kein Spieler erreicht und die höher als jedes Spielerauge
 * liegen: Die Teile haben keine Kollision, stehen aber oberhalb jeder Sichtlinie zwischen zwei Spielern.
 */
function roofDressing(map: MapDef, style: Style, W: Solids, out: FacadeBox[], allowed: ReturnType<typeof roofReach>, vents: [number, number, number][] = [], houses: HousePart[] = []) {
  const B = map.bounds;
  const add = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: FacadeMat, color: RGB, ground: number, back = -1) =>
    out.push({
      min: [Math.max(x0, B.min.x), y0, Math.max(z0, B.min.z)],
      max: [Math.min(x1, B.max.x), y1, Math.min(z1, B.max.z)],
      mat,
      color,
      kind: 'roof',
      ground,
      depth: 0,
      back,
    });
  const free = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        for (let k = 0; k < 3; k++) {
          const x = x0 + 0.02 + ((x1 - x0 - 0.04) * i) / 2,
            y = y0 + 0.02 + ((y1 - y0 - 0.04) * j) / 2,
            z = z0 + 0.02 + ((z1 - z0 - 0.04) * k) / 2;
          if (!W.inBounds(x, z) || W.solid(x, y, z)) return false;
        }
    return true;
  };
  const pH = style === 'ind' ? 0.45 : style === 'med' ? 0.8 : 0.7;
  const t = style === 'ind' ? 0.12 : 0.25;
  const capMat: FacadeMat = style === 'ind' ? 'metal_dark' : style === 'med' ? 'paint' : 'concrete';
  const capCol: RGB = style === 'med' ? [0.92, 0.86, 0.74] : style === 'ind' ? [0.8, 0.82, 0.84] : [0.95, 0.95, 0.95];
  const items = ROOF_ITEMS[style];

  for (const b of map.brushes) {
    if (b.style || b.noCollide || b.id || !WALL_MATS.has(b.mat)) continue;
    const wx = b.max.x - b.min.x,
      wz = b.max.z - b.min.z,
      top = b.max.y;
    if (Math.min(wx, wz) < 2.5 || !allowed(b)) continue;
    const wallMat = WALL_FMAT[nfWall(map.theme, b.mat)] ?? 'concrete';
    const tc = new THREE.Color(b.tint ?? 0xffffff);
    const nfT = NF_WALL[map.theme]?.[b.mat]?.tint;
    if (nfT !== undefined) tc.multiply(new THREE.Color(nfT));
    const hv = hash32(Math.round(b.min.x * 10), Math.round(b.min.z * 10), Math.round(b.max.y * 10));
    const v = 0.9 + ((hv % 1000) / 1000) * 0.16;
    const wallCol: RGB = [tc.r * v, tc.g * v, tc.b * v];

    // ---- Terrarium: Glastonne über die ganze Dachfläche statt Brüstung und Geräten
    if (style === 'garden') {
      const span = Math.min(wx, wz),
        len = Math.max(wx, wz),
        rise = Math.min(3.4, span * 0.36);
      const free3 = free(b.min.x + 0.3, top + 0.4, b.min.z + 0.3, b.max.x - 0.3, top + rise + 0.3, b.max.z - 0.3);
      if (free3 && span >= 3.5 && hv % 100 < 62) {
        const along: [number, number, number] = wx >= wz ? [1, 0, 0] : [0, 0, 1];
        houses.push({ kind: 'vault', at: [(b.min.x + b.max.x) / 2, top + 0.35, (b.min.z + b.max.z) / 2], n: along, w: span - 0.3, h: rise, l: len - 0.3, seed: hv });
        continue;
      }
    }

    // ---- Brüstung: je Kante die Abschnitte, an denen das Dach wirklich endet (außen frei, innen frei)
    const edges = [
      { axis: 'x' as const, at: b.max.x, s: 1, a: b.min.z, c: b.max.z },
      { axis: 'x' as const, at: b.min.x, s: -1, a: b.min.z, c: b.max.z },
      { axis: 'z' as const, at: b.max.z, s: 1, a: b.min.x + t, c: b.max.x - t },
      { axis: 'z' as const, at: b.min.z, s: -1, a: b.min.x + t, c: b.max.x - t },
    ];
    for (const e of edges) {
      const P = (along: number, off: number): [number, number] => (e.axis === 'x' ? [e.at + e.s * off, along] : [along, e.at + e.s * off]);
      const good = (u: number) => {
        const [ox, oz] = P(u, 0.15),
          [ix, iz] = P(u, -t / 2);
        // außen: innerhalb der Map, kein weiterführendes Dach / keine höhere Wand; innen: Platz für die Brüstung
        if (!W.inBounds(ox, oz)) return false;
        for (const y of [top - 0.05, top + 0.2, top + pH * 0.5, top + pH, top + pH + 0.06]) if (W.solid(ox, y, oz)) return false;
        const [cx, cz] = P(u, 0.03);
        for (const y of [top + pH * 0.5, top + pH + 0.06]) if (W.solid(cx, y, cz)) return false;
        return !W.solid(ix, top + 0.05, iz) && !W.solid(ix, top + pH - 0.05, iz);
      };
      const n = Math.max(2, Math.ceil((e.c - e.a) / 0.5) + 1);
      let start = -1;
      for (let i = 0; i < n; i++) {
        const u = e.a + ((e.c - e.a) * i) / (n - 1);
        const ok = good(u);
        if (ok && start < 0) start = u;
        if ((!ok || i === n - 1) && start >= 0) {
          const end = ok ? u : u - (e.c - e.a) / (n - 1);
          if (end - start > 0.8) {
            const lo = start,
              hi = end;
            const [px0, pz0] = P(lo, 0),
              [px1, pz1] = P(hi, -t);
            add(Math.min(px0, px1), top, Math.min(pz0, pz1), Math.max(px0, px1), top + pH, Math.max(pz0, pz1), wallMat, wallCol, top, 3);
            // Abdeckung, außen und innen 4 cm überstehend
            const [cx0, cz0] = P(lo, 0.04),
              [cx1, cz1] = P(hi, -t - 0.04);
            add(Math.min(cx0, cx1), top + pH, Math.min(cz0, cz1), Math.max(cx0, cx1), top + pH + 0.07, Math.max(cz0, cz1), capMat, capCol, top + pH);
          }
          start = -1;
        }
      }
    }

    // ---- Aufbauten
    const inset = 0.7 + t;
    const ix0 = b.min.x + inset,
      ix1 = b.max.x - inset,
      iz0 = b.min.z + inset,
      iz1 = b.max.z - inset;
    if (ix1 - ix0 < 1 || iz1 - iz0 < 1) continue;
    const want = Math.max(1, Math.min(8, Math.round((wx * wz) / 30)));
    const placed: [number, number, number, number][] = [];
    for (let k = 0, got = 0; k < want * 6 && got < want; k++) {
      const h = hash32(Math.round(b.min.x * 7) + k * 131, Math.round(b.min.z * 7) - k * 17, Math.round(top * 13) + 977);
      const kind = items[h % items.length];
      let [sx, sz, sy] = ROOF_ITEM[kind];
      if ((h >>> 8) & 1) [sx, sz] = [sz, sx];
      if (sx > ix1 - ix0 || sz > iz1 - iz0) continue;
      const fx = ((h >>> 10) % 1000) / 999,
        fz = ((h >>> 20) % 1000) / 999;
      const x0 = ix0 + (ix1 - ix0 - sx) * fx,
        z0 = iz0 + (iz1 - iz0 - sz) * fz;
      const x1 = x0 + sx,
        z1 = z0 + sz;
      if (placed.some((p) => x0 < p[2] + 0.6 && x1 > p[0] - 0.6 && z0 < p[3] + 0.6 && z1 > p[1] - 0.6)) continue;
      // Abstand zu vorhandener Deko (Radar, Antennen, Kabel …)
      if (map.decor.some((d) => d.pos.x > x0 - 2 && d.pos.x < x1 + 2 && d.pos.z > z0 - 2 && d.pos.z < z1 + 2 && d.pos.y > top - 3 && d.pos.y < top + 8)) continue;
      if (!free(x0, top + 0.03, z0, x1, top + sy, z1)) continue;
      placed.push([x0, z0, x1, z1]);
      got++;
      roofItem(kind, x0, z0, x1, z1, top, sy, h, add);
      if (kind === 'vent') vents.push([(x0 + x1) / 2, top + sy, (z0 + z1) / 2]);
    }
  }
}

type AddBox = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: FacadeMat, color: RGB, ground: number, back?: number) => void;

/** Ein Dachaufbau aus wenigen Boxen (steht auf dem Dach: Unterseite nicht gezeichnet). */
function roofItem(kind: RoofItem, x0: number, z0: number, x1: number, z1: number, y: number, h: number, seed: number, add: AddBox) {
  const cx = (x0 + x1) / 2,
    cz = (z0 + z1) / 2;
  const grey: RGB = [0.78, 0.79, 0.8];
  const dark: RGB = [0.55, 0.56, 0.58];
  switch (kind) {
    case 'ac': {
      // Sockelrahmen, Gehäuse, Lüfterabdeckung oben, Lamellen an einer Seite
      add(x0, y, z0, x1, y + 0.12, z1, 'metal_dark', dark, y, 3);
      add(x0 + 0.04, y + 0.12, z0 + 0.04, x1 - 0.04, y + h - 0.05, z1 - 0.04, 'metal', grey, y + 0.12, 3);
      const r = Math.min(x1 - x0, z1 - z0) * 0.36;
      add(cx - r, y + h - 0.05, cz - r, cx + r, y + h, cz + r, 'metal_dark', [0.3, 0.3, 0.32], y + h - 0.05, 3);
      for (let v = y + 0.25; v < y + h - 0.15; v += 0.12) add(x0 + 0.1, v, z0 + 0.01, x1 - 0.1, v + 0.04, z0 + 0.04, 'metal_dark', dark, y);
      break;
    }
    case 'tank': {
      // Stelzen, Plattform, Tank mit Spannbändern, Deckel
      const legH = 0.45;
      for (const [lx, lz] of [[x0 + 0.1, z0 + 0.1], [x1 - 0.18, z0 + 0.1], [x0 + 0.1, z1 - 0.18], [x1 - 0.18, z1 - 0.18]] as const)
        add(lx, y, lz, lx + 0.08, y + legH, lz + 0.08, 'metal_dark', dark, y, 3);
      add(x0, y + legH, z0, x1, y + legH + 0.06, z1, 'metal_dark', dark, y);
      const col: RGB = (seed >>> 4) & 1 ? [0.9, 0.9, 0.86] : [0.35, 0.42, 0.5];
      add(x0 + 0.06, y + legH + 0.06, z0 + 0.06, x1 - 0.06, y + h - 0.08, z1 - 0.06, 'paint', col, y + legH + 0.06, 3);
      for (const v of [y + legH + 0.35, y + h - 0.4]) add(x0 + 0.04, v, z0 + 0.04, x1 - 0.04, v + 0.05, z1 - 0.04, 'metal_dark', dark, y);
      add(cx - 0.25, y + h - 0.08, cz - 0.25, cx + 0.25, y + h, cz + 0.25, 'metal_dark', dark, y + h - 0.08, 3);
      break;
    }
    case 'vent': {
      // Lüftungsrohr mit Hutze
      add(cx - 0.16, y, cz - 0.16, cx + 0.16, y + h - 0.2, cz + 0.16, 'metal', grey, y, 3);
      add(x0, y + h - 0.2, z0, x1, y + h - 0.12, z1, 'metal', grey, y);
      add(x0 + 0.06, y + h - 0.12, z0 + 0.06, x1 - 0.06, y + h, z1 - 0.06, 'metal_dark', dark, y + h - 0.12, 3);
      break;
    }
    case 'antenna': {
      // Mast mit Fuß, Querstreben, Spitze
      add(cx - 0.2, y, cz - 0.2, cx + 0.2, y + 0.08, cz + 0.2, 'metal_dark', dark, y, 3);
      add(cx - 0.035, y + 0.08, cz - 0.035, cx + 0.035, y + h, cz + 0.035, 'metal_dark', dark, y + 0.08, 3);
      for (const [v, r] of [[0.55, 0.45], [0.72, 0.32], [0.86, 0.2]] as const) {
        if ((seed >>> 5) & 1) add(cx - r, y + h * v, cz - 0.015, cx + r, y + h * v + 0.03, cz + 0.015, 'metal_dark', dark, y);
        else add(cx - 0.015, y + h * v, cz - r, cx + 0.015, y + h * v + 0.03, cz + r, 'metal_dark', dark, y);
      }
      break;
    }
    case 'hatch': {
      add(x0, y, z0, x1, y + h - 0.05, z1, 'concrete', [0.85, 0.85, 0.85], y, 3);
      add(x0 + 0.06, y + h - 0.05, z0 + 0.06, x1 - 0.06, y + h, z1 - 0.06, 'metal_dark', dark, y + h - 0.05, 3);
      break;
    }
    case 'skylight': {
      // Aufkantung und Glasfläche mit Sprossen
      add(x0, y, z0, x1, y + h - 0.08, z1, 'concrete', [0.85, 0.85, 0.85], y, 3);
      add(x0 + 0.08, y + h - 0.08, z0 + 0.08, x1 - 0.08, y + h - 0.02, z1 - 0.08, 'glass', WHITE, y + h - 0.08, 3);
      const alongX = x1 - x0 >= z1 - z0;
      const n = Math.max(1, Math.round((alongX ? x1 - x0 : z1 - z0) / 0.8));
      for (let i = 1; i < n; i++) {
        const f = i / n;
        if (alongX) add(x0 + (x1 - x0) * f - 0.025, y + h - 0.08, z0 + 0.08, x0 + (x1 - x0) * f + 0.025, y + h, z1 - 0.08, 'metal_dark', dark, y + h - 0.08, 3);
        else add(x0 + 0.08, y + h - 0.08, z0 + (z1 - z0) * f - 0.025, x1 - 0.08, y + h, z0 + (z1 - z0) * f + 0.025, 'metal_dark', dark, y + h - 0.08, 3);
      }
      break;
    }
    case 'fan': {
      // Dachventilator: Sockel, Gehäuse, dunkles Gitter
      add(x0 + 0.1, y, z0 + 0.1, x1 - 0.1, y + 0.3, z1 - 0.1, 'metal_dark', dark, y, 3);
      add(x0, y + 0.3, z0, x1, y + h - 0.06, z1, 'metal', grey, y + 0.3);
      add(x0 + 0.12, y + h - 0.06, z0 + 0.12, x1 - 0.12, y + h, z1 - 0.12, 'metal_dark', [0.25, 0.25, 0.27], y + h - 0.06, 3);
      break;
    }
  }
}


// ------------------------------------------------------------------ Darstellung

/** Fensterscheibe einer Hauswand, die zerbrechen kann (glass.ts): vier Ecken ab `start` im Attribut `pane` */
export interface FacadePane {
  plane: PanePlane;
  attr: THREE.BufferAttribute;
  start: number;
}
/** Abschnitte eines Glasbands bzw. Geschosse – gleiche Teilung wie im Zimmer-Shader */
const paneCells = (w: number, h: number) => [Math.max(1, Math.floor(w / 2 + 0.513)), Math.max(1, Math.floor(h / 3.2 + 0.513))];

class Buf {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  /** nur bei `local`: Breite/Höhe der Fläche in Metern und eine feste Nummer 0..255 (für den Zimmer-Shader) */
  size: number[] = [];
  /** nur bei `local`: Scheiben an der Vorderseite */
  panes: { start: number; plane: PanePlane }[] = [];
  constructor(
    readonly scale: number,
    readonly rotUv: boolean,
    /** UVs je Fläche 0..1 (von außen gesehen links unten → rechts oben) statt aus Weltkoordinaten */
    readonly local = false,
  ) {}
  face(p: number[][], n: [number, number, number], c: RGB, ua: number, va: number) {
    // p: 4 Ecken (von außen gesehen: links unten, rechts unten, rechts oben, links oben); UVs aus Weltkoordinaten
    const base = this.pos.length / 3;
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    const w = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]),
      h = Math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]);
    const no = this.local ? hash32(Math.round(p[0][0] * 100), Math.round(p[0][1] * 100), Math.round(p[0][2] * 100)) % 256 : 0;
    p.forEach((q, i) => {
      this.pos.push(q[0], q[1], q[2]);
      this.nor.push(n[0], n[1], n[2]);
      if (this.local) {
        this.uv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0);
        this.size.push(w, h, no);
      } else {
        const u = q[ua] / this.scale,
          v = q[va] / this.scale;
        if (this.rotUv) this.uv.push(v, u);
        else this.uv.push(u, v);
      }
      this.col.push(c[0], c[1], c[2]);
    });
  }
  /** Vorderseite eines Fensters: je Abschnitt ein eigenes Viereck, damit jede Scheibe für sich zerbricht */
  private pane(p: number[][], n: [number, number, number], c: RGB) {
    const w = Math.hypot(p[1][0] - p[0][0], p[1][2] - p[0][2]),
      h = p[3][1] - p[0][1];
    const [nu, nv] = paneCells(w, h);
    const no = hash32(Math.round(p[0][0] * 100), Math.round(p[0][1] * 100), Math.round(p[0][2] * 100)) % 256;
    const at = (a: number, b: number) => [p[0][0] + (p[1][0] - p[0][0]) * a, p[0][1] + h * b, p[0][2] + (p[1][2] - p[0][2]) * a];
    const u = new THREE.Vector3(p[1][0] - p[0][0], 0, p[1][2] - p[0][2]).normalize();
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        const base = this.pos.length / 3;
        this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        for (const [a, b] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]]) {
          this.pos.push(...at(a / nu, b / nv));
          this.nor.push(...n);
          this.uv.push(a / nu, b / nv);
          this.size.push(w, h, no);
          this.col.push(...c);
        }
        this.panes.push({ start: base, plane: { o: new THREE.Vector3(...(at(i / nu, j / nv) as RGB)), u, n: new THREE.Vector3(...n), w: w / nu, h: h / nv } });
      }
  }
  box(b: FacadeBox) {
    const [x0, y0, z0] = b.min,
      [x1, y1, z1] = b.max,
      c = b.color;
    // Fenster: hinter der Scheibe ist Wand, also gibt es genau eine Vorderseite
    if (this.local && b.back >= 0 && b.back !== 2 && b.back !== 3) {
      const F = ([
        [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]],
        [[[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]],
        null,
        null,
        [[[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]],
        [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]],
      ] as ([number[][], RGB] | null)[])[b.back]!;
      this.pane(F[0], F[1], c);
      return;
    }
    if (b.back !== 0) this.face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], c, 2, 1);
    if (b.back !== 1) this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], c, 2, 1);
    this.face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], c, 0, 2);
    if (y0 > b.ground + 0.01) this.face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], c, 0, 2);
    if (b.back !== 4) this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], c, 0, 1);
    if (b.back !== 5) this.face([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], c, 0, 1);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.local) {
      g.setAttribute('rsize', new THREE.Float32BufferAttribute(this.size, 3));
      g.setAttribute('pane', new THREE.BufferAttribute(new Float32Array((this.pos.length / 3) * 4), 4).setUsage(THREE.DynamicDrawUsage));
    }
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const SURF: Partial<Record<FacadeMat, MaterialId>> = {
  wood: 'wood',
  paint: 'plaster_white',
  concrete: 'concrete',
  metal_dark: 'metal_dark',
  metal: 'metal',
  sandstone: 'sandstone',
  sandstone_dark: 'sandstone_dark',
  plaster: 'plaster',
  concrete_dark: 'concrete_dark',
  brick: 'brick',
  snow: 'snow',
};
let glassMat: THREE.MeshStandardMaterial | null = null;
let clearMat: THREE.MeshStandardMaterial | null = null;
let litMat: THREE.MeshBasicMaterial | null = null;
const rollMats = new Map<string, THREE.MeshStandardMaterial>();

let roomMat: THREE.MeshBasicMaterial | undefined;
/**
 * Fenster mit echter Raumtiefe (nur Shader, keine Geometrie): Der Sichtstrahl wird hinter der Scheibe in einem
 * gedachten Raum weiterverfolgt („Interior Mapping“) und trifft Vorhang, Möbel, Seitenwände, Boden, Decke oder Rückwand.
 * Breite Glasbänder werden in Büro-Abschnitte von ~2 m geteilt, hohe Flächen in Geschosse. Jeder Raum hat eigene Farben,
 * Tiefe, Möbel, Bilder, Vorhänge oder Jalousien.
 */
const ROOM_VERTEX = (sh: { vertexShader: string }) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 rsize;\nattribute vec4 pane;\nvarying vec4 vPane;\nvarying vec2 vRUv;\nvarying vec3 vRSize;\nvarying vec3 vRView;\nvarying vec3 vRNormal;')
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
vRUv = uv; vRSize = rsize; vPane = pane;
vec3 rN = normalize(mat3(modelMatrix) * normal);
vec3 rP = (modelMatrix * vec4(transformed, 1.0)).xyz;
vRView = rP - cameraPosition; vRNormal = rN;`,
    );
};
const ROOM_GLSL = /* glsl */ `
${PANE_GLSL}
varying vec4 vPane;
varying vec2 vRUv; varying vec3 vRSize; varying vec3 vRView; varying vec3 vRNormal;
// Risse und Bruch der Scheibe an dieser Stelle (glass.ts)
vec3 roomPane() {
  vec2 cells = max(vec2(1.0), floor(vRSize.xy / vec2(2.0, 3.2) + 0.513)), size = vRSize.xy / cells;
  float px = max(length(fwidth(vRUv * vRSize.xy)) * 0.7, 1e-5);
  return paneMarks(vRUv * vRSize.xy - min(floor(vRUv * cells), cells - 1.0) * size, size, vPane, px);
}
float rHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
// Farbe hinter der Scheibe. lampOn: 1 = Zimmerlicht, 0 = nur Tageslicht von draußen. Liefert auch die Raumnummer-Streuung.
vec3 roomColor(float lampOn, out vec4 rnd) {
  float cells = max(1.0, floor(vRSize.x / 2.0 + 0.513)), floors = max(1.0, floor(vRSize.y / 3.2 + 0.513));
  float ci = min(floor(vRUv.x * cells), cells - 1.0), fi = min(floor(vRUv.y * floors), floors - 1.0);
  vec2 cell = vec2(vRSize.x / cells, vRSize.y / floors);
  vec2 p = vec2(vRUv.x * vRSize.x - ci * cell.x, vRUv.y * vRSize.y - fi * cell.y);
  vec3 seed = vec3(floor(vRSize.z + 0.5), fi * 13.0, ci * 7.0) + vec3(3.0, 5.0, 11.0);
  rnd = vec4(rHash(seed), rHash(seed + 17.0), rHash(seed + 41.0), rHash(seed + 73.0));
  vec3 n = normalize(vRNormal), v = normalize(vRView);
  vec3 d = vec3(dot(v, vec3(n.z, 0.0, -n.x)), v.y, max(0.02, -dot(v, n)));
  // Raum ist etwas größer als das Fenster: seitlich, unter der Brüstung, über dem Sturz
  float side = 0.25 + 0.5 * rnd.x, below = cell.y > 2.4 ? 0.05 : 0.85, above = 0.35, depth = 2.6 + 2.4 * rnd.y;
  vec3 lo = vec3(-side, -below, 0.0), hi = vec3(cell.x + side, cell.y + above, depth);
  vec3 o = vec3(p, 0.0);
  // Beträge statt Vorzeichen: bei genau waagerechtem Blick darf t nie negativ werden (exp() liefe sonst über → schwarzes Bild)
  float tx = (d.x > 0.0 ? hi.x - o.x : o.x - lo.x) / max(abs(d.x), 1e-4);
  float ty = (d.y > 0.0 ? hi.y - o.y : o.y - lo.y) / max(abs(d.y), 1e-4);
  float tz = depth / d.z;
  int hitFace = tz <= tx && tz <= ty ? 0 : ty <= tx ? 1 : 2; // Rückwand, Boden/Decke, Seitenwand
  float t = hitFace == 0 ? tz : hitFace == 1 ? ty : tx;
  vec3 h = o + d * t;
  float w = hi.x - lo.x, u = (h.x - lo.x) / w;
  vec3 wall = mix(vec3(0.62, 0.55, 0.45), mix(vec3(0.45, 0.55, 0.58), vec3(0.62, 0.42, 0.34), step(0.5, rnd.z)), 0.75 * rnd.w);
  vec3 c = wall;
  float ao = 1.0;
  if (hitFace == 0) {
    // Rückwand: Tür oder Bild oder Regal, Sockelleiste
    float hy = h.y - lo.y;
    float a = abs(u - (0.25 + 0.5 * rnd.w)) * w;
    if (rnd.x < 0.35) c = mix(c, vec3(0.26, 0.18, 0.12), step(a, 0.45) * step(hy, 2.05));
    else if (rnd.x < 0.7) { float pic = step(a, 0.42) * step(abs(hy - 1.65), 0.3); c = mix(c, mix(vec3(0.12), vec3(rnd.y, 0.4, rnd.z), step(a, 0.36) * step(abs(hy - 1.65), 0.24)), pic); }
    else { float sh = step(a, 0.7) * step(hy, 2.0); float row = fract(hy / 0.38); vec3 book = mix(vec3(0.42, 0.24, 0.16), vec3(0.2, 0.3, 0.42), mix(rHash(seed + floor(h.x * 14.0) + floor(hy / 0.38) * 9.0), 0.5, smoothstep(0.02, 0.05, length(fwidth(vRUv * vRSize.xy))))); c = mix(c, row < 0.12 ? vec3(0.3, 0.2, 0.13) : book, sh); }
    c *= 1.0 - 0.45 * step(hy, 0.09);
    ao = smoothstep(0.0, 0.5, min(u, 1.0 - u) * w) * 0.35 + 0.65;
  } else if (hitFace == 1) {
    if (d.y > 0.0) {
      c = vec3(0.74);
      vec2 l = vec2(h.x - (lo.x + hi.x) * 0.5, h.z - depth * 0.5);
      c = mix(c, vec3(3.2), lampOn * step(max(abs(l.x) * 0.5, abs(l.y) * 2.2), 0.3));
    } else {
      float pl = floor(h.x * 6.0);
      c = mix(vec3(0.32, 0.21, 0.13), vec3(0.4, 0.38, 0.36), step(0.6, rnd.w)) * (0.8 + 0.3 * rHash(seed + pl));
      vec2 rg = abs(vec2(h.x - (lo.x + hi.x) * 0.5, h.z - depth * 0.5));
      c = mix(c, vec3(0.45, 0.16, 0.12) * (0.7 + 0.6 * rnd.z), step(rg.x, w * 0.28) * step(rg.y, 0.7) * step(0.4, rnd.y));
    }
    ao = 0.8;
  } else c *= 0.82;
  // Möbel: zwei Ebenen im Raum mit Umrissen (Schrank, Tisch, Sofa, Topfpflanze)
  float hz = h.z;
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    float z = depth * (0.42 + 0.33 * fk) , tf = z / d.z;
    if (tf < t) {
      vec3 q = o + d * tf;
      float r1 = rHash(seed + 5.0 + fk * 11.0), r2 = rHash(seed + 6.0 + fk * 23.0);
      float cx = lo.x + w * (0.18 + 0.64 * r1), qy = q.y - lo.y, qx = abs(q.x - cx);
      float in1 = 0.0; vec3 fc = mix(vec3(0.2, 0.13, 0.08), vec3(0.3, 0.32, 0.36), r2);
      if (r2 < 0.3) in1 = step(qx, 0.45) * step(qy, 1.75);
      else if (r2 < 0.55) in1 = max(step(qx, 0.7) * step(abs(qy - 0.74), 0.035), step(abs(qx - 0.62), 0.03) * step(qy, 0.74));
      else if (r2 < 0.8) in1 = max(step(qx, 0.85) * step(qy, 0.45), step(qx, 0.85) * step(qy, 0.82) * step(0.72, qx + 0.3 * fk));
      else { in1 = max(step(qx, 0.16) * step(qy, 0.4), step(length(vec2(q.x - cx, (qy - 0.95) * 0.8)), 0.34 + 0.08 * sin(atan(qy - 0.95, q.x - cx) * 9.0))); fc = qy > 0.42 ? vec3(0.1, 0.22, 0.08) : vec3(0.45, 0.24, 0.15); }
      if (in1 > 0.5) { c = fc; ao = 0.9; hz = z; t = tf; }
    }
  }
  // Tageslicht fällt mit der Tiefe ab; mit Zimmerlicht bleibt der Raum gleichmäßig hell
  c *= ao * mix(0.07 + 0.93 * exp(-hz * 0.75), 0.75 + 0.25 * smoothstep(lo.y, hi.y, h.y), lampOn);
  // Vorhänge oder Jalousie dicht hinter der Scheibe; feine Muster laufen mit der Entfernung in ihren Mittelwert (kein Flimmern)
  float px = max(length(fwidth(vRUv * vRSize.xy)), 1e-5), fine = smoothstep(0.012, 0.035, px);
  vec3 q = o + d * (0.07 / d.z);
  float edge = min(q.x, cell.x - q.x);
  if (rnd.w < 0.42) {
    float cw = cell.x * (0.12 + 0.2 * rnd.z) + 0.02 * sin(q.y * 3.0);
    vec3 cloth = mix(vec3(0.78, 0.74, 0.66), mix(vec3(0.55, 0.24, 0.17), vec3(0.3, 0.4, 0.5), step(0.5, rnd.y)), step(0.45, rnd.x));
    c = mix(c, cloth * (0.62 + 0.3 * (1.0 - smoothstep(0.02, 0.06, px)) * sin(q.x * 62.0 + 1.5 * sin(q.x * 17.0))), smoothstep(cw + 0.012, cw - 0.012, edge) * 0.96);
  } else if (rnd.w > 0.74) {
    float down = cell.y * (1.0 - (0.25 + 0.6 * rnd.x));
    float s = mix(smoothstep(0.32, 0.42, abs(fract(q.y / 0.05) - 0.5) * 2.0), 0.63, fine);
    c = mix(c, vec3(0.7, 0.69, 0.65) * (0.75 + 0.25 * s), step(down, q.y) * (0.35 + 0.65 * s));
  }
  return clamp(c, 0.0, 4.0);
}`;

/** Beleuchtete Räume bei Nacht und Dämmerung (selbst leuchtend) */
function roomMaterial() {
  const m = new THREE.MeshBasicMaterial({ name: 'facadeRoom', color: 0xffffff, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    ROOM_VERTEX(sh);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${ROOM_GLSL}`).replace(
      '#include <color_fragment>',
      `#include <color_fragment>
{
  vec4 rr;
  vec3 room = roomColor(1.0, rr);
  // breite Glasbänder: nur ein Teil der Büros ist beleuchtet
  float on = vRSize.x > 3.0 || vRSize.y > 4.8 ? step(0.45, rHash(vec3(rr.x * 91.0, rr.y * 37.0, rr.z * 53.0))) : 1.0;
  vec3 temp = mix(vec3(1.0, 0.82, 0.62), vec3(0.78, 0.9, 1.08), step(0.6, rr.z));
  vec3 lit = diffuseColor.rgb * mix(vec3(1.0), temp, 0.35) * room * mix(0.7, 1.35, rr.y);
  vec3 gm = roomPane();
  diffuseColor.rgb = mix(vec3(0.012, 0.014, 0.02) + 0.03 * room, lit, on) * (1.0 + 0.25 * gm.x) + (0.03 + 0.5 * dot(lit, vec3(0.33)) * on) * (gm.y + gm.z);
}`,
    );
  };
  m.customProgramCacheKey = () => 'facadeRoom4';
  return m;
}

/** Fensterglas: spiegelt den Himmel (flach betrachtet stärker), dahinter ist der Raum im Tageslicht zu sehen */
function glassMaterial() {
  const m = new THREE.MeshStandardMaterial({ name: 'facadeGlass', color: 0xffffff, roughness: 0.05, metalness: 0, envMapIntensity: 1.25, vertexColors: true });
  m.onBeforeCompile = (sh) => {
    ROOM_VERTEX(sh);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROOM_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 gm = roomPane();\n{ vec4 rr; diffuseColor.rgb = diffuseColor.rgb * mix(0.3, 0.42, gm.x) * roomColor(0.0, rr) + 0.4 * gm.y + 0.6 * gm.z; }')
      // Zerbrochen: nichts spiegelt mehr, der Blick geht frei ins Zimmer.
      // Am Tag ist es drinnen viel dunkler als draußen; die Doppelscheibe spiegelt senkrecht rund 16 % (wärmegedämmtes Glas)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.16 * (1.0 - gm.x)); material.specularColorBlended = material.specularColor; material.specularF90 = 1.0 - gm.x;');
  };
  m.customProgramCacheKey = () => 'facadeGlass4';
  return m;
}

function material(m: FacadeMat, quality: 'low' | 'high'): THREE.Material {
  const s = SURF[m];
  if (s) return surfaceMaterial(s, quality);
  if (m === 'glass')
    return (glassMat ??= glassMaterial());
  // durchsichtiges Glas (Vordächer, Balkonbrüstungen)
  if (m === 'clear')
    return (clearMat ??= new THREE.MeshStandardMaterial({
      name: 'facadeClear',
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: 0.34,
      roughness: 0.06,
      metalness: 0.2,
      envMapIntensity: 1.4,
      depthWrite: false,
    }));
  if (m === 'lit') return (litMat ??= new THREE.MeshBasicMaterial({ name: 'facadeLit', color: 0xffffff, vertexColors: true }));
  if (m === 'room') return (roomMat ??= roomMaterial());
  // Rolltor: Wellblech-Textur (Container-Scan), quer gelegt
  let r = rollMats.get(quality);
  if (!r) {
    const an = quality === 'high' ? 8 : 4;
    const arm = loadTexture('textures/container_arm.jpg', false, an);
    r = new THREE.MeshStandardMaterial({
      name: 'facadeRoll',
      map: loadTexture('textures/container_col.webp', true, an),
      normalMap: loadTexture('textures/container_nrm.jpg', false, an),
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: arm,
      aoMap: arm,
      roughness: 1,
      metalness: 0.35,
      color: new THREE.Color(1.7, 1.7, 1.7),
      vertexColors: true,
    });
    rollMats.set(quality, oneArm(r));
  }
  return r;
}

/** Alle Bauteile einer Map, nach Material zusammengefasst, und ihre Fensterscheiben (ohne Materialien, auch für Tests) */
export function facadeGeometry(map: MapDef, detail: number) {
  const plan = facadePlan(map);
  let boxes = plan.boxes;
  // geringe Detailstufe: nur die großen Formen (keine Lamellen/Sprossen/Gitter)
  if (detail < 0.5) boxes = boxes.filter((b) => b.depth >= 0.03 || b.kind !== 'window' || b.mat === 'glass' || b.mat === 'lit' || b.mat === 'room');
  // Bauteile in derselben Ebene wie die Wand oder ein anderes Bauteil treten ein paar Millimeter hervor (sonst Flackern)
  const solid = map.brushes.filter((b) => b.mat !== 'clip' && b.style !== 'proxy').map((b) => ({ min: [b.min.x, b.min.y, b.min.z] as [number, number, number], max: [b.max.x, b.max.y, b.max.z] as [number, number, number] }));
  const sides = declash(boxes.map((b) => ({ min: b.min, max: b.max, look: `${b.mat}:${b.color}` })), 0.004, { grow: true, fixed: solid });
  boxes = boxes.map((b, i) => ({ ...b, min: sides[i].min, max: sides[i].max }));
  const bufs = new Map<FacadeMat, Buf>();
  for (const b of boxes) {
    let buf = bufs.get(b.mat);
    if (!buf) bufs.set(b.mat, (buf = new Buf(b.mat === 'roll' ? matScale('container_red') : SURF[b.mat] ? matScale(SURF[b.mat]!) : 1, b.mat === 'roll', b.mat === 'room' || b.mat === 'glass')));
    buf.box(b);
  }
  const parts: [FacadeMat, THREE.BufferGeometry][] = [];
  const panes: FacadePane[] = [];
  for (const [m, buf] of bufs) {
    if (!buf.pos.length) continue;
    const geo = buf.build();
    for (const p of buf.panes) panes.push({ ...p, attr: geo.getAttribute('pane') as THREE.BufferAttribute });
    parts.push([m, geo]);
  }
  return { plan, boxes: boxes.length, parts, panes };
}

/** Baut die Fassaden einer Map als wenige zusammengefasste Meshes. */
export function buildFacades(map: MapDef, quality: 'low' | 'high', detail: number): { group: THREE.Group; boxes: number; geometries: THREE.BufferGeometry[]; panes: FacadePane[]; spots: FacadeSpot[]; plan: ReturnType<typeof facadePlan> } {
  const group = new THREE.Group();
  group.name = 'facades';
  const { plan, boxes, parts, panes } = facadeGeometry(map, detail);
  const geometries: THREE.BufferGeometry[] = [];
  for (const [m, geo] of parts) {
    const mesh = new THREE.Mesh(geo, material(m, quality));
    mesh.name = `brushes:facade:${m}`;
    mesh.receiveShadow = m !== 'lit' && m !== 'room';
    mesh.castShadow = m !== 'lit' && m !== 'room' && m !== 'glass' && m !== 'clear';
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    geometries.push(geo);
  }
  // Schriftfelder der Ladenschilder (Schrift-Atlas, ein Draw Call je Art)
  for (const lit of [false, true]) {
    const quads = plan.signs.filter((q) => q.lit === lit);
    if (!quads.length) continue;
    const geo = signGeometry(quads);
    const mesh = new THREE.Mesh(geo, signMaterial(lit));
    mesh.name = `brushes:facade:sign${lit ? 'Lit' : ''}`;
    mesh.receiveShadow = !lit;
    mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    geometries.push(geo);
  }
  return { group, boxes, geometries, panes, spots: plan.spots, plan };
}
