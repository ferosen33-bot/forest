// Großkarte: ein gemeinsames Straßenraster (alle 58 m eine Straßenlinie) über das ganze Land.
// Straßen gibt es nur in den Städten und auf den Landstraßen dazwischen (Kanten-Maske).
// Solara Bay liegt im Osten am Meer, Palmvale im Nordwesten im Grünen, Sierra Rosa im Südwesten in der Wüste.
// Reine Daten + Logik ohne Grafik → testbar.
import type { Dir } from './RoadGraph';

/** Abstand der Rasterlinien (Block 44 m + Straße 14 m) – wie in Solara Bay */
export const PITCH = 58;
/** Solaras erste Straßenlinie (x und z) */
const SOLARA_FIRST = -145;
/** Index der ersten Solara-Linie im großen Raster */
export const SOLARA_I0 = 20;
export const SOLARA_K0 = 12;
export const NX = 26;
export const NZ = 27;

export const lineX = (i: number): number => SOLARA_FIRST + (i - SOLARA_I0) * PITCH;
export const lineZ = (k: number): number => SOLARA_FIRST + (k - SOLARA_K0) * PITCH;
export const XS: number[] = Array.from({ length: NX }, (_, i) => lineX(i));
export const ZS: number[] = Array.from({ length: NZ }, (_, k) => lineZ(k));

export type TownStyle = 'city' | 'suburb' | 'desert';

export interface TownDef {
  id: string;
  name: string;
  style: TownStyle;
  /** Rasterlinien (einschließlich): Blöcke liegen zwischen i0..i1 und k0..k1 */
  i0: number; i1: number; k0: number; k1: number;
  /** kurze Beschreibung für die Karte */
  info: string;
}

export const TOWNS: TownDef[] = [
  { id: 'solara', name: 'Solara Bay', style: 'city', i0: 20, i1: 25, k0: 12, k1: 17, info: 'Großstadt am Meer' },
  { id: 'palmvale', name: 'Palmvale', style: 'suburb', i0: 3, i1: 6, k0: 3, k1: 6, info: 'Kleinstadt im Grünen' },
  { id: 'sierra', name: 'Sierra Rosa', style: 'desert', i0: 6, i1: 10, k0: 21, k1: 24, info: 'Wüstenstadt' },
];

export interface Highway {
  name: string;
  /** Eckpunkte als Rasterknoten [i, k]; dazwischen gerade entlang einer Linie */
  pts: [number, number][];
}

export const HIGHWAYS: Highway[] = [
  // Solara (Westrand, Mitte) → nach Westen → hoch nach Palmvale
  { name: 'Route 1', pts: [[20, 14], [6, 14], [6, 6]] },
  // Solara (Südrand) → nach Westen → runter nach Sierra Rosa
  { name: 'Route 2', pts: [[20, 17], [10, 17], [10, 21]] },
  // Nord-Süd-Verbindung Palmvale ↔ Sierra Rosa (kreuzt Route 1)
  { name: 'Route 3', pts: [[6, 14], [6, 21]] },
  // Küstenstraße: von Solaras Ocean Drive an der Küste entlang nach Norden und nach Westen bis Palmvale
  { name: 'Küstenstraße', pts: [[25, 12], [25, 3], [6, 3]] },
];

/** Knoten-Schlüssel */
const key = (i: number, k: number) => i * 1000 + k;
const STEP: readonly [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Alle befahrbaren Kanten (in beide Richtungen) */
export class RoadMask {
  private edges = new Set<number>();
  /** Knoten auf Landstraßen außerhalb der Städte (für Tempo und Grafik) */
  readonly rural = new Set<number>();

  constructor(towns = TOWNS, highways = HIGHWAYS) {
    for (const t of towns) {
      for (let i = t.i0; i <= t.i1; i++) for (let k = t.k0; k <= t.k1; k++) {
        if (i < t.i1) this.link(i, k, 0);
        if (k < t.k1) this.link(i, k, 1);
      }
    }
    for (const h of highways) {
      for (let s = 0; s + 1 < h.pts.length; s++) {
        let [i, k] = h.pts[s];
        const [ti, tk] = h.pts[s + 1];
        const d: Dir = ti > i ? 0 : tk > k ? 1 : ti < i ? 2 : 3;
        while (i !== ti || k !== tk) {
          this.link(i, k, d);
          if (!townAt(i, k, towns)) this.rural.add(key(i, k));
          i += STEP[d][0]; k += STEP[d][1];
        }
        if (!townAt(i, k, towns)) this.rural.add(key(i, k));
      }
    }
  }

  private link(i: number, k: number, d: Dir): void {
    const ni = i + STEP[d][0], nk = k + STEP[d][1];
    this.edges.add(key(i, k) * 4 + d);
    this.edges.add(key(ni, nk) * 4 + ((d + 2) % 4));
  }

  has(i: number, k: number, d: Dir): boolean {
    return this.edges.has(key(i, k) * 4 + d);
  }

  /**
   * Stoppschild für Autos, die in Richtung d auf den Knoten (i, k) zufahren – nur außerhalb von
   * Solara Bay (dort regeln Ampeln). Kreuzung mit vier Armen: alle halten; Einmündung: nur, wer nicht
   * geradeaus weiterfahren kann.
   */
  stop(i: number, k: number, d: Dir): boolean {
    if (townAt(i, k)?.id === 'solara') return false;
    if (!this.has(i, k, ((d + 2) % 4) as Dir)) return false;
    let deg = 0;
    for (let dd = 0; dd < 4; dd++) if (this.has(i, k, dd as Dir)) deg++;
    if (deg === 4) return true;
    return deg === 3 && !this.has(i, k, d);
  }

  /** Allweg-Stopp: Kreuzung, an der alle Zufahrten ein Stoppschild haben */
  allWayStop(i: number, k: number): boolean {
    if (townAt(i, k)?.id === 'solara') return false;
    let deg = 0;
    for (let dd = 0; dd < 4; dd++) if (this.has(i, k, dd as Dir)) deg++;
    return deg === 4;
  }

  isRural(i: number, k: number): boolean {
    return this.rural.has(key(i, k));
  }

  /** Jede Kante einmal: [i, k, d] mit d = 0 (Osten) oder 1 (Süden) */
  segments(): [number, number, 0 | 1][] {
    const out: [number, number, 0 | 1][] = [];
    for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) {
      if (this.has(i, k, 0)) out.push([i, k, 0]);
      if (this.has(i, k, 1)) out.push([i, k, 1]);
    }
    return out;
  }
}

export function townAt(i: number, k: number, towns = TOWNS): TownDef | null {
  for (const t of towns) if (i >= t.i0 && i <= t.i1 && k >= t.k0 && k <= t.k1) return t;
  return null;
}

/** Stadt, in deren Gebiet (mit Rand) ein Weltpunkt liegt */
export function townOfPoint(x: number, z: number, margin = 30, towns = TOWNS): TownDef | null {
  for (const t of towns) {
    if (x >= lineX(t.i0) - margin && x <= lineX(t.i1) + margin && z >= lineZ(t.k0) - margin && z <= lineZ(t.k1) + margin) return t;
  }
  return null;
}

/** Ausdehnung des Landes (ohne Meer) */
export const WORLD = {
  minX: lineX(0) - 120,
  maxX: 200, // Küste
  minZ: lineZ(0) - 120,
  maxZ: lineZ(NZ - 1) + 120,
};
