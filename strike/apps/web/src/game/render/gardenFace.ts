import { hash32, type Brush } from '@strike/shared';
import type { Face, FacadeBox, FacadeKind, FacadeMat, FacadeSpot } from './facades';

type RGB = [number, number, number];
type P3 = [number, number, number];

/**
 * Häuser auf Terrarium: Der Forschungsgarten hat eigene Bauten statt der Stadthäuser der anderen Karten. Jeder Baukörper
 * gehört zu einer von vier Arten – Rundbogenhaus mit Bullaugen, Haus mit bepflanzter Wand, Glashaus im weißen Stahlraster,
 * Lärchenhaus mit Bullaugen. Ecken sind rund, auf hohen Dächern sitzen Glastonnen.
 *
 * Hier entstehen die Quader (Scheiben, Rahmen, Bänke) und eine Liste runder Teile (`HousePart`), die gardenHouses.ts
 * zeichnet. Wie bei allen Fassaden: höchstens 20 cm vor der Wand, keine Kollision.
 */
export interface HousePart {
  /** `arch`: Blende mit Rundbogen · `round`: Blende mit Bullauge · `green`: bepflanzte Wand · `bow`: runde Ecke · `vault`: Glastonne auf dem Dach */
  kind: 'arch' | 'round' | 'green' | 'bow' | 'vault';
  /** Mitte der Unterkante auf der Wand (`bow`, `vault`: Mitte der Grundfläche) */
  at: P3;
  /** Außennormale; bei `vault` die Achse der Tonne */
  n: P3;
  w: number;
  h: number;
  /** `vault`: Länge */
  l?: number;
  seed: number;
}

export type HouseType = 'bogen' | 'gruen' | 'glas' | 'holz';
export function houseType(b: Pick<Brush, 'mat' | 'min' | 'max'>): HouseType {
  if (b.mat === 'larch') return 'holz';
  if (b.mat === 'concrete') return 'glas';
  return hash32(Math.round(b.min.x * 10), Math.round(b.min.z * 10), 61) % 20 < 9 ? 'bogen' : 'gruen';
}

/** Halbmesser der runden Ecken und wie weit ihre Achse hinter der Hauskante liegt: steht 19 cm vor, deckt die Kante ab */
export const BOW = { r: 0.68, d: 0.49 } as const;

/** Werkzeuge des Fassadenplaners (facades.ts), Koordinaten auf der Wandfläche: u quer, v hoch, w nach außen */
export interface FaceTools {
  box(f: Face, ua: number, ub: number, va: number, vb: number, wa: number, wb: number, mat: FacadeMat, color: RGB, kind: FacadeKind): void;
  pt(f: Face, u: number, v: number, w: number): P3;
  clear(f: Face, ua: number, ub: number, va: number, vb: number, depth: number): boolean;
  backed(f: Face, ua: number, ub: number, va: number, vb: number): boolean;
  freeRuns(f: Face, va: number, vb: number, depth: number, step?: number): [number, number][];
  groundOf(f: Face, x: number, z: number): number;
  /** Boden, auf den sich die folgenden Teile beziehen */
  setGround(g: number): void;
  ceilingAt(f: Face, u: number, g: number): number | null;
  interiorAt(f: Face, ua: number, ub: number, g: number, ceil: number, segs: [number, number][], free: boolean, door: readonly [number, number, number] | null, seed: number): void;
  doorAt(f: Face, uc: number, g: number, seed: number, lamp?: boolean): readonly [number, number, number] | null;
  rollAt(f: Face, uc: number, g: number, w: number, seed: number): readonly [number, number, number] | null;
  signAt(f: Face, uc: number, w: number, va: number, seed: number): boolean;
  solid(x: number, y: number, z: number): boolean;
  inBounds(x: number, z: number): boolean;
  deckAt(x: number, z: number, maxY: number): number;
  spots: FacadeSpot[];
  houses: HousePart[];
  led: [RGB, RGB];
  out: FacadeBox[];
}

const FRAME: RGB = [0.93, 0.95, 0.93],
  DARK: RGB = [0.34, 0.4, 0.37],
  STONE: RGB = [0.94, 0.94, 0.9],
  PANE: RGB = [0.9, 0.98, 0.98];

export function gardenFace(t: FaceTools, f: Face, fh: number, b: Brush) {
  const type = houseType(b),
    n: P3 = f.axis === 'x' ? [f.sign, 0, 0] : [0, 0, f.sign];
  const part = (kind: HousePart['kind'], u: number, v: number, w: number, h: number, seed: number) => t.houses.push({ kind, at: t.pt(f, u, v, 0), n, w, h, seed });
  const pane = (ua: number, ub: number, va: number, vb: number) => t.box(f, ua, ub, va, vb, 0, 0.012, 'glass', PANE, 'window');
  const bar = (ua: number, ub: number, va: number, vb: number, wb = 0.05, c = FRAME) => t.box(f, ua, ub, va, vb, 0, wb, c === DARK ? 'metal_dark' : 'paint', c, 'window');

  /** Fenster mit rundem Abschluss: Scheibe, Sprossen, Bank; die Blende mit dem Bogen zeichnet gardenHouses.ts */
  const archWindow = (uc: number, sill: number, w: number, h: number, seed: number) => {
    const ua = uc - w / 2,
      ub = uc + w / 2,
      spring = sill + h - w / 2;
    if (!t.clear(f, ua - 0.2, ub + 0.2, sill - 0.12, sill + h + 0.22, 0.13)) return false;
    pane(ua, ub, sill, sill + h);
    bar(uc - 0.022, uc + 0.022, sill, sill + h);
    bar(ua, ub, spring - 0.022, spring + 0.022);
    if (spring - sill > 1.1) bar(ua, ub, (sill + spring) / 2 - 0.018, (sill + spring) / 2 + 0.018);
    t.box(f, ua - 0.22, ub + 0.22, sill - 0.09, sill, 0, 0.17, 'concrete', STONE, 'window');
    part('arch', uc, sill, w, h, seed);
    return true;
  };
  const roundWindow = (uc: number, vc: number, r: number, seed: number) => {
    if (!t.clear(f, uc - r - 0.2, uc + r + 0.2, vc - r - 0.2, vc + r + 0.2, 0.13)) return false;
    pane(uc - r, uc + r, vc - r, vc + r);
    bar(uc - 0.02, uc + 0.02, vc - r, vc + r);
    bar(uc - r, uc + r, vc - 0.02, vc + 0.02);
    part('round', uc, vc - r, 2 * r, 2 * r, seed);
    return true;
  };
  const green = (ua: number, ub: number, va: number, vb: number, seed: number) => {
    if (ub - ua < 0.8 || !t.clear(f, ua - 0.06, ub + 0.06, va - 0.02, vb + 0.06, 0.18)) return false;
    part('green', (ua + ub) / 2, va, ub - ua, vb - va, seed);
    return true;
  };
  /** Feld einer Glasfassade: Scheibe im weißen Stahlraster */
  const glazing = (ua: number, ub: number, va: number, vb: number) => {
    const a = Math.max(ua, f.u0 + 0.1),
      c = Math.min(ub, f.u1 - 0.1);
    if (c - a < 0.7 || vb - va < 0.7 || !t.clear(f, a, c, va - 0.05, vb + 0.05, 0.11)) return false;
    pane(a, c, va, vb);
    const m = Math.max(1, Math.round((c - a) / 1.25));
    for (let i = 0; i <= m; i++) {
      const u = a + ((c - a) * i) / m;
      bar(Math.max(a, u - 0.03), Math.min(c, u + 0.03), va, vb, i % 2 && m > 1 ? 0.06 : 0.1);
    }
    bar(a, c, va - 0.05, va + 0.04, 0.12);
    bar(a, c, vb - 0.04, vb + 0.05, 0.12);
    if (vb - va > 2) bar(a, c, va + (vb - va) * 0.72 - 0.02, va + (vb - va) * 0.72 + 0.02, 0.05);
    return true;
  };

  // ------------------------------------------------------------------ runde Ecken
  // Fläche längs z legt die Ecken an, damit jede nur einmal entsteht
  const round = type !== 'holz' && f.top - f.base >= 4.5;
  const corner = (end: 0 | 1) => {
    const u = end ? f.u1 : f.u0,
      s = end ? -1 : 1;
    const outside = (v: number) => {
      const [x, y, z] = t.pt(f, u - s * 0.12, v, -0.12);
      return t.inBounds(x, z) && !t.solid(x, y, z);
    };
    const [px, , pz] = t.pt(f, u - s * 0.35, 0, 0.35);
    const g = t.groundOf(f, px, pz);
    if (f.top - g < 4 || !outside(g + 1) || !outside((g + f.top) / 2) || !outside(f.top - 0.3)) return null;
    // rundherum frei: auch auf der Nachbarseite nichts angebaut
    for (let v = g + 0.1; v < f.top; v += 0.5)
      for (const [du, w] of [[0.6, 0.24], [0.1, 0.24], [-0.24, 0.1], [-0.24, -0.6], [-0.16, 0.16]]) {
        const [x, y, z] = t.pt(f, u + s * du, v, w);
        if (!t.inBounds(x, z) || t.solid(x, y, z)) return null;
      }
    return g;
  };
  const bows = round ? ([corner(0), corner(1)] as const) : ([null, null] as const);
  if (f.axis === 'x')
    bows.forEach((g, end) => {
      if (g === null) return;
      const u = end ? f.u1 - BOW.d : f.u0 + BOW.d;
      t.houses.push({ kind: 'bow', at: t.pt(f, u, g, -BOW.d), n, w: BOW.r, h: f.top - g, seed: fh >>> (end + 2) });
    });
  const u0 = f.u0 + (bows[0] !== null ? 0.85 : 0.1),
    u1 = f.u1 - (bows[1] !== null ? 0.85 : 0.1);

  // ------------------------------------------------------------------ Achsen
  const W = u1 - u0;
  if (W < 1.6) return;
  const nb = Math.max(1, Math.round(W / (type === 'glas' ? 2.6 : 3.1))),
    bw = W / nb;
  const roundTop = (fh >>> 9) % 100 < 55; // obere Reihe: Bullaugen statt Bogenfenster
  for (let i = 0; i < nb; i++) {
    const ua = u0 + i * bw,
      ub = ua + bw,
      uc = (ua + ub) / 2;
    const [px, , pz] = t.pt(f, uc, 0, 0.4);
    const g = t.groundOf(f, px, pz);
    t.setGround(g);
    const bh0 = hash32(fh, i, 5);
    // Aufbau über einer Halle: nur ein Band aus Pflanzfeldern und Bullaugen, der Boden liegt weit darunter
    if (t.deckAt(px, pz, f.base + 1.2) < f.base - 1.5) {
      const va = f.base + 0.3,
        vb = Math.min(f.top - 0.7, va + 3);
      if (vb - va > 1.1 && (type === 'holz' || bh0 % 5 < 2 || !green(ua + 0.2, ub - 0.2, va, vb, bh0))) roundWindow(uc, (va + vb) / 2, Math.min(0.62, (vb - va) / 2 - 0.2), bh0);
      continue;
    }
    const bh = bh0,
      r = (bh % 1000) / 1000,
      upstairs = g > f.base + 2;
    const ceil = t.ceilingAt(f, uc, g);
    const walk = t.clear(f, ua + 0.1, ub - 0.1, g + 0.05, g + 2.1, 0.3);
    let tall = false; // Feld reicht über beide Geschosse
    if (walk && ceil !== null) t.interiorAt(f, ua, ub, g, ceil, [[ua, ub]], true, null, hash32(bh, 31));
    else if (walk) {
      let gap: readonly [number, number, number] | null = null,
        used = false;
      const door = () => {
        const fan = type === 'bogen' && bh % 10 >= 3; // einflügelig: halbrundes Oberlicht
        gap = t.doorAt(f, uc, g, bh, !fan);
        if (gap && fan) {
          const w = gap[1] - gap[0] - 0.02;
          if (t.clear(f, gap[0] - 0.1, gap[1] + 0.1, gap[2], gap[2] + w / 2 + 0.2, 0.13)) {
            pane(uc - w / 2, uc + w / 2, gap[2], gap[2] + w / 2);
            bar(uc - 0.02, uc + 0.02, gap[2], gap[2] + w / 2);
            part('arch', uc, gap[2], w, w / 2, bh);
          }
        }
        if (gap) {
          t.spots.push({ kind: 'door', a: t.pt(f, gap[0], g, 0), b: t.pt(f, gap[1], g, 0), n, ground: g, top: f.top, seed: bh });
          if (!fan && (bh >>> 16) % 100 < 40) t.signAt(f, uc, Math.min(bw - 0.4, 2.6), gap[2] + 0.14, bh);
        }
        return !!gap;
      };
      const roll = () => {
        if (upstairs || bw < 2.7) return false;
        gap = t.rollAt(f, uc, g, Math.min(2.5, bw - 0.4), bh);
        if (gap) t.signAt(f, uc, Math.min(bw - 0.4, 2.6), gap[2] + 0.12, bh);
        return !!gap;
      };
      const top = f.top - 0.95;
      if (type === 'glas') used = r < 0.18 ? door() : r < 0.3 ? roll() || glazing(ua + 0.02, ub - 0.02, g + 0.5, g + 2.95) : glazing(ua + 0.02, ub - 0.02, g + 0.5, g + 2.95);
      else if (type === 'gruen') {
        if (r < 0.2) used = door();
        else if (r < 0.72) {
          used = tall = top - g > 3.4 && green(ua + 0.18, ub - 0.18, g + 0.42, top, bh);
          used ||= green(ua + 0.18, ub - 0.18, g + 0.42, g + 2.95, bh);
        } else used = archWindow(uc, g + 0.85, 1.4, 2, bh);
      } else if (type === 'holz') used = r < 0.2 ? door() : r < 0.32 ? roll() : r < 0.75 ? roundWindow(uc, g + 1.75, 0.72, bh) : false;
      else used = r < 0.2 ? door() : r < 0.3 ? roll() : r < 0.82 ? archWindow(uc, g + 0.8, Math.min(1.5, bw - 1), 2.1, bh) : green(ua + 0.4, ub - 0.4, g + 0.42, g + 2.8, bh);
      if (!used) t.spots.push({ kind: 'free', a: t.pt(f, ua + 0.25, g, 0), b: t.pt(f, ub - 0.25, g, 0), n, ground: g, top: f.top, seed: bh });
      // Sockel
      const segs: [number, number][] = gap ? [[ua, gap[0]], [gap[1], ub]] : [[ua, ub]];
      for (const [a, c] of segs) if (c - a > 0.1 && t.clear(f, Math.max(a, f.u0 + 0.06), Math.min(c, f.u1 - 0.06), g, g + 0.38, 0.03)) t.box(f, a, c, g, g + 0.38, 0, 0.03, 'concrete', [0.72, 0.74, 0.7], 'plinth');
    }
    if (ceil !== null && ceil < g + 5.5) continue;
    // Obergeschosse
    if (!tall)
      for (let k = 1; k <= 3; k++) {
        let fl = g + k * 3.2;
        const deck = t.deckAt(px, pz, fl + 1.6);
        if (deck > g + 2 && Math.abs(deck - fl) < 1.6) fl = deck;
        const s = hash32(bh, k, 9),
          room = f.top - 0.7 - fl;
        if (room < 1.3) break;
        if (type === 'glas') {
          glazing(ua + 0.02, ub - 0.02, fl + 0.02, Math.min(fl + 2.85, f.top - 0.8));
          continue;
        }
        if (type === 'holz' || roundTop) roundWindow(uc, fl + Math.min(1.55, room / 2 + 0.1), Math.min(0.66, room / 2 - 0.25), s);
        else if (room > 2) archWindow(uc, fl + 0.55, 1.15, Math.min(1.75, room - 0.7), s);
        else roundWindow(uc, fl + room / 2 + 0.1, Math.min(0.6, room / 2 - 0.25), s);
      }
    // Lärchenhaus: senkrechte Lamellen an den Achsgrenzen
    if (type === 'holz' && i > 0 && f.top - g > 4.2 && t.clear(f, ua - 0.2, ua + 0.2, g + 3.1, f.top - 0.6, 0.16))
      for (const o of [-0.15, 0, 0.15]) t.box(f, ua + o - 0.025, ua + o + 0.025, g + 3.1, f.top - 0.6, 0, 0.14, 'wood', [0.86, 0.7, 0.52], 'fin');
  }

  // ------------------------------------------------------------------ Gesims
  if (f.top - f.base < 3.5) return;
  t.setGround(f.base);
  for (const [a, c] of t.freeRuns(f, f.top - 0.4, f.top, 0.17)) {
    t.box(f, a, c, f.top - 0.3, f.top, 0, 0.16, 'paint', FRAME, 'cornice');
    t.box(f, a, c, f.top - 0.4, f.top - 0.3, 0, 0.08, 'metal_dark', DARK, 'cornice');
    if ((fh >>> 19) % 100 < 40 && c - a > 1.2) t.box(f, a + 0.1, c - 0.1, f.top - 0.45, f.top - 0.405, 0, 0.05, 'lit', t.led[(fh >>> 17) % 3 ? 1 : 0], 'led');
  }
}

/**
 * Dünne Außenwände vor Hallen und Räumen: über den Öffnungen stehen Pflanzfelder und Bullaugen statt nackter Putz.
 * `g` = Boden davor.
 */
export function gardenWallFace(t: FaceTools, f: Face, g: number, fh: number) {
  const n: P3 = f.axis === 'x' ? [f.sign, 0, 0] : [0, 0, f.sign],
    va = Math.max(f.base + 0.3, g + 3.35),
    vb = f.top - 0.4;
  if (vb - va < 1.5 || t.ceilingAt(f, (f.u0 + f.u1) / 2, g) !== null) return;
  const nb = Math.max(1, Math.round((f.u1 - f.u0) / 2.7)),
    bw = (f.u1 - f.u0) / nb;
  for (let i = 0; i < nb; i++) {
    const uc = f.u0 + (i + 0.5) * bw,
      s = hash32(fh, i, 71),
      w = Math.min(bw - 0.36, 2.4),
      top = Math.min(vb, va + 3);
    const [x, y, z] = t.pt(f, uc, (va + top) / 2, 0.6);
    if (w < 1 || t.solid(x, y, z)) continue;
    if (s % 3 && t.clear(f, uc - w / 2 - 0.06, uc + w / 2 + 0.06, va, top + 0.06, 0.18)) t.houses.push({ kind: 'green', at: t.pt(f, uc, va, 0), n, w, h: top - va, seed: s });
    else {
      const r = Math.min(0.6, (top - va) / 2 - 0.2),
        vc = (va + top) / 2;
      if (r < 0.4 || !t.clear(f, uc - r - 0.2, uc + r + 0.2, vc - r - 0.2, vc + r + 0.2, 0.13)) continue;
      t.setGround(g);
      t.box(f, uc - r, uc + r, vc - r, vc + r, 0, 0.012, 'glass', PANE, 'window');
      t.box(f, uc - 0.02, uc + 0.02, vc - r, vc + r, 0, 0.05, 'paint', FRAME, 'window');
      t.box(f, uc - r, uc + r, vc - 0.02, vc + 0.02, 0, 0.05, 'paint', FRAME, 'window');
      t.houses.push({ kind: 'round', at: t.pt(f, uc, vc - r, 0), n, w: 2 * r, h: 2 * r, seed: s });
    }
  }
}
