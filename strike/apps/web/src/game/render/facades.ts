import * as THREE from 'three';
import { hash32, type Brush, type MapDef, type MaterialId, type ThemeId } from '@strike/shared';
import { matScale, surfaceMaterial } from './textures';
import { loadTexture } from './assets';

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

export type FacadeMat = 'wood' | 'paint' | 'concrete' | 'metal_dark' | 'metal' | 'glass' | 'lit' | 'roll';
export type FacadeKind = 'plinth' | 'window' | 'door' | 'roll' | 'pipe' | 'ledge' | 'beam';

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

type Style = 'med' | 'ind' | 'urban';
const STYLE: Record<ThemeId, Style> = { desert: 'med', ruins: 'med', industrial: 'ind', training: 'ind', neon: 'urban', outbreak: 'urban', arctic: 'urban' };
const WALL_MATS = new Set<MaterialId>(['sandstone', 'sandstone_dark', 'plaster', 'plaster_white', 'concrete', 'concrete_dark', 'brick', 'metal', 'metal_dark']);

const WALL_DECOR = new Set(['ac_unit', 'awning', 'banner', 'neon_sign', 'lantern', 'light_strip', 'vent', 'pipe', 'cable', 'antenna']);

/** Höchste erlaubte Ausladung unterhalb von Kopfhöhe (Boden + 2,2 m). */
export const FACADE_MAX_LOW_DEPTH = 0.2;
export const FACADE_HEAD_HEIGHT = 2.2;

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

interface Face {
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

/** Plant alle Fassaden-Boxen einer Map (rein, deterministisch). */
export function facadeBoxes(map: MapDef): FacadeBox[] {
  return facadePlan(map).boxes;
}

/** Fassaden-Boxen plus freie Wandstücke (für Wand-Decals). */
export function facadePlan(map: MapDef): { boxes: FacadeBox[]; spots: FacadeSpot[] } {
  const spots: FacadeSpot[] = [];
  const style = STYLE[map.theme];
  const solidList = map.brushes.filter((b) => !b.noCollide && b.max.x - b.min.x > 1e-3 && b.max.y - b.min.y > 1e-3 && b.max.z - b.min.z > 1e-3);
  // Wandmontierte Deko (Klimageräte, Schilder, Markisen, Rohre, Kabel …) als Hindernis, damit nichts überlappt
  const deco: Brush[] = [];
  for (const d of map.decor) {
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
    const frameMat: FacadeMat = style === 'med' ? 'wood' : style === 'urban' && map.theme !== 'neon' ? 'paint' : 'metal_dark';
    const frameCol: RGB = style === 'med' ? [0.55, 0.42, 0.32] : frameMat === 'paint' ? [0.9, 0.9, 0.88] : WHITE;
    const shutterMode = style === 'med' ? (r < 0.4 ? 'open' : r < 0.75 ? 'closed' : 'none') : 'none';
    const needW = shutterMode === 'open' ? wW / 2 + 0.06 : 0;
    if (!clear(f, ua - 0.12 - needW, ub + 0.12 + needW, va - 0.1, vb + 0.18, ground ? 0.12 : 0.14)) return false;
    const paint = PAINT[(seed >>> 10) % PAINT.length];
    // Laibung/Sturz und Fensterbank
    const sillMat: FacadeMat = style === 'med' ? 'paint' : 'concrete';
    const sillCol: RGB = style === 'med' ? [0.92, 0.89, 0.82] : WHITE;
    box(f, ua - 0.1, ub + 0.1, va - 0.07, va, 0, 0.12, sillMat, sillCol, 'window');
    box(f, ua - 0.1, ub + 0.1, vb, vb + 0.14, 0, 0.05, sillMat, sillCol, 'window');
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
        const c: RGB = k === 0 ? [1.35, 0.98, 0.56] : k === 1 ? [0.62, 0.88, 1.25] : [1.1, 0.72, 1.0];
        box(f, ua, ub, va + t * 0.6, vb - t, 0, 0.012, 'lit', c, 'window');
      } else {
        const s = 0.85 + ((seed >>> 6) % 30) / 100;
        box(f, ua, ub, va + t * 0.6, vb - t, 0, 0.012, 'glass', [s, s, s], 'window');
        // Vorhang in manchen Fenstern
        if ((seed >>> 18) % 4 === 0) {
          const cc = PAINT[(seed >>> 20) % PAINT.length];
          box(f, ua + 0.02, ua + (ub - ua) * 0.38, va + t, vb - t - 0.02, 0, 0.022, 'paint', [cc[0] * 0.9 + 0.1, cc[1] * 0.9 + 0.1, cc[2] * 0.9 + 0.1], 'window');
        }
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
        if (style === 'urban') box(f, ua, ub, vb - (vb - va) * 0.3 - 0.02, vb - (vb - va) * 0.3 + 0.02, 0, 0.04, frameMat, frameCol, 'window');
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

  const doorAt = (f: Face, uc: number, g: number, seed: number) => {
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
    // Lampe über der Tür (Nacht/Dämmerung: leuchtend)
    if (night || dusk) box(f, uc - 0.12, uc + 0.12, g + dH + 0.32, g + dH + 0.46, 0, 0.12, 'lit', [1.6, 1.3, 0.8], 'door');
    return [ua - 0.14, ub + 0.14] as const;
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
    return [ua - 0.12, ub + 0.12] as const;
  };

  // ---------------------------------------------------------------- Flächen durchgehen
  for (const b of map.brushes) {
    if (b.style || b.noCollide || !WALL_MATS.has(b.mat)) continue;
    const h = b.max.y - b.min.y,
      wx = b.max.x - b.min.x,
      wz = b.max.z - b.min.z;
    if (h < 3 || Math.min(wx, wz) < 1.5) continue;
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
      const bayW = style === 'ind' ? 3.6 : 3;
      const nb = Math.max(1, Math.round(L / bayW));
      const bw = L / nb;
      const beams = style === 'med' && fh % 100 < 35;
      const pipeSide = style !== 'med' && (fh >>> 7) % 100 < 45 ? (fh >>> 3) & 1 : -1;
      const ledge = style === 'urban' && (fh >>> 11) % 100 < 70;
      for (let i = 0; i < nb; i++) {
        const ua = f.u0 + i * bw,
          ub = ua + bw,
          uc = (ua + ub) / 2;
        const [px, , pz] = pt(f, uc, 0, 0.4);
        let g = W.ground(px, pz, f.base + 1.2);
        if (!Number.isFinite(g) || g < f.base - 0.05) g = f.base;
        g0 = g;
        const bh = hash32(fh, i, 5);
        const r = (bh % 1000) / 1000;
        const walk = clear(f, ua + 0.15, ub - 0.15, g + 0.05, g + 2.1, 0.3);
        let gap: readonly [number, number] | null = null;
        if (walk) {
          let win = false,
            door = false;
          if (style === 'med') {
            if (r < 0.22) door = !!(gap = doorAt(f, uc, g, bh));
            else if (r < 0.62) win = windowAt(f, uc, g + 1.05, 1.0, 1.3, bh, true);
          } else if (style === 'ind') {
            if (r < 0.32 && bw >= 3.2) gap = rollAt(f, uc, g, Math.min(3.2, bw - 0.6), bh);
            else if (r < 0.48) door = !!(gap = doorAt(f, uc, g, bh));
            else if (r < 0.82) win = windowAt(f, uc, g + 1.15, 2.1, 1.3, bh, true);
          } else {
            if (r < 0.2) door = !!(gap = doorAt(f, uc, g, bh));
            else if (r < 0.38 && bw >= 2.8) gap = rollAt(f, uc, g, Math.min(2.6, bw - 0.5), bh);
            else if (r < 0.85) win = windowAt(f, uc, g + 1.0, 1.15, 1.4, bh, true);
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
          for (const [a, c] of segs) if (c - a > 0.1 && clear(f, Math.max(a, f.u0 + 0.05), Math.min(c, f.u1 - 0.05), g, g + ph, 0.03)) box(f, Math.max(a, f.u0 + 0.05), Math.min(c, f.u1 - 0.05), g, g + ph, 0, 0.025, pm, pc, 'plinth');
        }
        // Obergeschosse
        const maxUp = style === 'urban' ? 3 : 1;
        for (let k = 1; k <= maxUp; k++) {
          const sill = g + 1.0 + k * 3.2;
          const wH = style === 'ind' ? 1.4 : 1.35;
          if (sill + wH + 0.5 > f.top) break;
          windowAt(f, uc, sill, style === 'ind' ? 2.4 : style === 'med' ? 0.95 : 1.15, wH, hash32(bh, k, 9), false);
        }
        // Gesims zwischen Erdgeschoss und 1. OG
        const la = Math.max(ua, f.u0 + 0.06),
          lb = Math.min(ub, f.u1 - 0.06);
        if (ledge && f.top >= g + 5 && clear(f, la, lb, g + 3.0, g + 3.2, 0.1)) box(f, la, lb, g + 3.02, g + 3.18, 0, 0.08, 'concrete', WHITE, 'ledge');
        // Holzbalken-Köpfe unter der Dachkante (Wüste)
        if (beams && f.top - g >= 3.5) {
          const v = f.top - 0.55;
          for (let u = ua + 0.5; u < ub - 0.3; u += 1.0)
            if (clear(f, u - 0.09, u + 0.09, v, v + 0.17, 0.32)) box(f, u - 0.09, u + 0.09, v, v + 0.17, 0, 0.32, 'wood', [0.62, 0.48, 0.36], 'beam');
        }
      }
      // Fallrohr an einem Ende der Fläche
      if (pipeSide >= 0 && f.top - f.base >= 3.5) {
        const u = pipeSide ? f.u1 - 0.3 : f.u0 + 0.3;
        const [px, , pz] = pt(f, u, 0, 0.4);
        let g = W.ground(px, pz, f.base + 1.2);
        if (!Number.isFinite(g) || g < f.base - 0.05) g = f.base;
        g0 = g;
        const vt = f.top - 0.25;
        if (clear(f, u - 0.08, u + 0.08, g, vt, 0.2)) {
          box(f, u - 0.05, u + 0.05, g + 0.25, vt, 0.03, 0.13, 'metal_dark', [0.8, 0.82, 0.84], 'pipe');
          box(f, u - 0.05, u + 0.05, g + 0.05, g + 0.25, 0.03, 0.19, 'metal_dark', [0.8, 0.82, 0.84], 'pipe');
          for (let v = g + 1.2; v < vt - 0.3; v += 1.6) box(f, u - 0.07, u + 0.07, v, v + 0.04, 0, 0.14, 'metal_dark', WHITE, 'pipe');
          box(f, u - 0.12, u + 0.12, vt - 0.12, vt, 0, 0.16, 'metal_dark', [0.8, 0.82, 0.84], 'pipe');
        }
      }
    }
  }
  return { boxes: out, spots };
}

// ------------------------------------------------------------------ Darstellung

class Buf {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  constructor(
    readonly scale: number,
    readonly rotUv: boolean,
  ) {}
  face(p: number[][], n: [number, number, number], c: RGB, ua: number, va: number) {
    // p: 4 Ecken; UVs aus Weltkoordinaten
    const base = this.pos.length / 3;
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    for (const q of p) {
      this.pos.push(q[0], q[1], q[2]);
      this.nor.push(n[0], n[1], n[2]);
      const u = q[ua] / this.scale,
        v = q[va] / this.scale;
      if (this.rotUv) this.uv.push(v, u);
      else this.uv.push(u, v);
      this.col.push(c[0], c[1], c[2]);
    }
  }
  box(b: FacadeBox) {
    const [x0, y0, z0] = b.min,
      [x1, y1, z1] = b.max,
      c = b.color;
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
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const SURF: Partial<Record<FacadeMat, MaterialId>> = { wood: 'wood', paint: 'plaster_white', concrete: 'concrete', metal_dark: 'metal_dark', metal: 'metal' };
let glassMat: THREE.MeshStandardMaterial | null = null;
let litMat: THREE.MeshBasicMaterial | null = null;
const rollMats = new Map<string, THREE.MeshStandardMaterial>();

function material(m: FacadeMat, quality: 'low' | 'high'): THREE.Material {
  const s = SURF[m];
  if (s) return surfaceMaterial(s, quality);
  if (m === 'glass')
    return (glassMat ??= new THREE.MeshStandardMaterial({ name: 'facadeGlass', color: 0x161b1f, roughness: 0.12, metalness: 0.55, envMapIntensity: 1.1, vertexColors: true }));
  if (m === 'lit') return (litMat ??= new THREE.MeshBasicMaterial({ name: 'facadeLit', color: 0xffffff, vertexColors: true }));
  // Rolltor: Wellblech-Textur (Container-Scan), quer gelegt
  let r = rollMats.get(quality);
  if (!r) {
    const an = quality === 'high' ? 8 : 4;
    const arm = loadTexture('textures/container_arm.jpg', false, an);
    r = new THREE.MeshStandardMaterial({
      name: 'facadeRoll',
      map: loadTexture('textures/container_col.jpg', true, an),
      normalMap: loadTexture('textures/container_nrm.jpg', false, an),
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: arm,
      aoMap: arm,
      roughness: 1,
      metalness: 0.35,
      color: new THREE.Color(1.7, 1.7, 1.7),
      vertexColors: true,
    });
    rollMats.set(quality, r);
  }
  return r;
}

/** Baut die Fassaden einer Map als wenige zusammengefasste Meshes. */
export function buildFacades(map: MapDef, quality: 'low' | 'high', detail: number): { group: THREE.Group; boxes: number; geometries: THREE.BufferGeometry[]; spots: FacadeSpot[] } {
  const group = new THREE.Group();
  group.name = 'facades';
  const plan = facadePlan(map);
  let boxes = plan.boxes;
  // geringe Detailstufe: nur die großen Formen (keine Lamellen/Sprossen/Gitter)
  if (detail < 0.5) boxes = boxes.filter((b) => b.depth >= 0.03 || b.kind !== 'window' || b.mat === 'glass' || b.mat === 'lit');
  const bufs = new Map<FacadeMat, Buf>();
  for (const b of boxes) {
    let buf = bufs.get(b.mat);
    if (!buf) bufs.set(b.mat, (buf = new Buf(b.mat === 'roll' ? matScale('container_red') : SURF[b.mat] ? matScale(SURF[b.mat]!) : 1, b.mat === 'roll')));
    buf.box(b);
  }
  const geometries: THREE.BufferGeometry[] = [];
  for (const [m, buf] of bufs) {
    if (!buf.pos.length) continue;
    const geo = buf.build();
    const mesh = new THREE.Mesh(geo, material(m, quality));
    mesh.name = `brushes:facade:${m}`;
    mesh.receiveShadow = m !== 'lit';
    mesh.castShadow = m !== 'lit' && m !== 'glass';
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    geometries.push(geo);
  }
  return { group, boxes: boxes.length, geometries, spots: plan.spots };
}
