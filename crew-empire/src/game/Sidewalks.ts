// Wegenetz der Passanten: Knoten sind die vier Ecken jedes Blocks auf dem Gehweg, genau auf der
// Linie der Zebrastreifen. Von einer Ecke geht es am Block entlang zur nächsten Ecke oder über
// den Zebrastreifen zur Ecke des Nachbarblocks (mit Warten an der Fußgängerampel).
// Reine Logik ohne Three.js-Abhängigkeit, damit sie getestet werden kann.

/** Abstand der Gehwegknoten von der Blockkante (= Lage der Zebrastreifen) */
export const CORNER_INSET = 1.8;
/** Wartepunkt vor der Bordsteinkante */
export const CURB_WAIT = 0.45;

export interface Corner {
  ix: number;
  iz: number;
  /** 0 = westliche/nördliche Seite des Blocks, 1 = östliche/südliche */
  sx: 0 | 1;
  sz: 0 | 1;
}

export interface Crossing {
  /** Kreuzungsindex (wie bei den Ampeln) */
  i: number;
  k: number;
  /** Gehrichtung: 0 = in x, 1 = in z (parallel zur Verkehrsachse mit gleichem Index) */
  axis: 0 | 1;
}

export interface Leg {
  to: Corner;
  crossing: Crossing | null;
}

export interface GridSpec {
  /** Mittellinien der Straßen in x (aufsteigend), Länge = Blöcke + 1 */
  centers: number[];
  /** Mittellinien in z (fehlt = wie `centers`, quadratisches Raster) */
  zs?: number[];
  road: number;
}

const zsOf = (g: GridSpec): number[] => g.zs ?? g.centers;

export function sameCorner(a: Corner, b: Corner): boolean {
  return a.ix === b.ix && a.iz === b.iz && a.sx === b.sx && a.sz === b.sz;
}

/** Weltposition (x, z) einer Gehwegecke */
export function cornerPos(c: Corner, g: GridSpec): [number, number] {
  const h = g.road / 2;
  const x = c.sx ? g.centers[c.ix + 1] - h - CORNER_INSET : g.centers[c.ix] + h + CORNER_INSET;
  const zs = zsOf(g);
  const z = c.sz ? zs[c.iz + 1] - h - CORNER_INSET : zs[c.iz] + h + CORNER_INSET;
  return [x, z];
}

/** Alle Wege, die von einer Ecke ausgehen */
export function legsFrom(c: Corner, g: GridSpec): Leg[] {
  const n = g.centers.length - 1, nz = zsOf(g).length - 1;
  const out: Leg[] = [
    { to: { ...c, sx: (1 - c.sx) as 0 | 1 }, crossing: null },
    { to: { ...c, sz: (1 - c.sz) as 0 | 1 }, crossing: null },
  ];
  const nix = c.ix + (c.sx ? 1 : -1);
  if (nix >= 0 && nix < n) out.push({ to: { ...c, ix: nix, sx: (1 - c.sx) as 0 | 1 }, crossing: { i: c.ix + c.sx, k: c.iz + c.sz, axis: 0 } });
  const niz = c.iz + (c.sz ? 1 : -1);
  if (niz >= 0 && niz < nz) out.push({ to: { ...c, iz: niz, sz: (1 - c.sz) as 0 | 1 }, crossing: { i: c.ix + c.sx, k: c.iz + c.sz, axis: 1 } });
  return out;
}

/**
 * Wartepunkt an der Bordsteinkante und Ankunftspunkt auf der anderen Seite für einen Übergang.
 * `lat` verschiebt quer zur Gehrichtung (positiv = weg von der Kreuzung), damit Wartende nebeneinander stehen.
 */
export function crossingPoints(from: Corner, leg: Leg, g: GridSpec, lat: number): [[number, number], [number, number]] {
  const [fx, fz] = cornerPos(from, g);
  const [tx, tz] = cornerPos(leg.to, g);
  const back = CORNER_INSET - CURB_WAIT;
  if (leg.crossing!.axis === 0) {
    const dir = Math.sign(tx - fx);
    const z = fz - (from.sz ? 1 : -1) * lat;
    return [[fx + dir * back, z], [tx - dir * back, z]];
  }
  const dir = Math.sign(tz - fz);
  const x = fx - (from.sx ? 1 : -1) * lat;
  return [[x, fz + dir * back], [x, tz - dir * back]];
}

/** Nächste Ecke zu einem Punkt */
export function nearestCorner(x: number, z: number, g: GridSpec): Corner {
  const n = g.centers.length - 1, nz = zsOf(g).length - 1;
  let best: Corner = { ix: 0, iz: 0, sx: 0, sz: 0 };
  let bd = Infinity;
  for (let ix = 0; ix < n; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      for (const sx of [0, 1] as const) {
        for (const sz of [0, 1] as const) {
          const c = { ix, iz, sx, sz };
          const [cx, cz] = cornerPos(c, g);
          const d = (cx - x) ** 2 + (cz - z) ** 2;
          if (d < bd) { bd = d; best = c; }
        }
      }
    }
  }
  return best;
}
