/**
 * Feines vorberechnetes Licht auf Wänden, Böden und Decken (rein, ohne three.js).
 *
 * Jede achsparallele Fläche der Map ist in Kacheln von 2 × 2 m mit 14 × 14 Messpunkten geteilt. Gespeichert ist das
 * Verhältnis zum groben Lichtvolumen an derselben Stelle: 1 heißt „das Volumen stimmt“. Fehlt eine Kachel, ändert sich
 * also nichts. Der Shader findet die Kachel über Ort und Richtung der Fläche (Tabelle je 2-m-Zelle und Richtung, bis zu
 * zwei Ebenen hintereinander), die Netze der Map brauchen dafür keine eigenen Bildkoordinaten. Auch Leisten, Fugen und
 * Aufkleber dicht vor einer Wand bekommen so das Licht dieser Wand.
 */
export const TILE = 2;
/** Messpunkte je Kachel und Richtung; dazu je Seite ein Randpunkt für weiches Auslesen */
export const TILE_TEX = 14;
export const TILE_PITCH = 16;
/** Kantenlänge einer Ebene der Array-Textur, 16 × 16 Kacheln */
export const TILE_LAYER = 256;
export const TILES_PER_LAYER = (TILE_LAYER / TILE_PITCH) ** 2;
/** Werte je Tabelleneintrag: Nummer der Kachel + 1 (0 = keine) und Tiefe der Ebene in der Zelle */
export const TILE_SLOTS = 2;
/** Die Zelle wird mit diesem Abstand vor der Fläche bestimmt, sonst entschieden Rundungsfehler an Zellgrenzen */
export const TILE_FRONT = 0.5;
/** So weit (m) darf ein Bauteil vor oder hinter der Ebene liegen und bekommt noch ihr Licht */
export const TILE_NEAR = 0.3;

export interface TileTable {
  /** Zellen in x, y, z */
  dim: [number, number, number];
  /** Kachel + 1 */
  tile: Uint16Array;
  /** Tiefe in Zellen (0…1, durch Doppeleinträge auch etwas darüber hinaus) */
  depth: Float32Array;
  count: number;
}

export const tileDim = (g: { nx: number; ny: number; nz: number }, cellY: number): [number, number, number] => [Math.ceil(g.nx / TILE), Math.ceil((g.ny * cellY) / TILE), Math.ceil(g.nz / TILE)];

/** Eintrag für eine Zelle und Richtung (axis 0…2, vorn = Normale zeigt in positive Richtung) */
export const tileSlot = (dim: readonly number[], x: number, y: number, z: number, axis: number, front: boolean) => (((y * dim[2] + z) * dim[0] + x) * 6 + axis * 2 + (front ? 1 : 0)) * TILE_SLOTS;

/** Verhältnis ↔ Byte: um 1 herum in Schritten von 1,6 %, nach unten feiner, nach oben offen */
export const packRatio = (r: number) => Math.round(Math.min(1, Math.max(0, r / (1 + r))) * 255);
export const unpackRatio = (v: number) => {
  const x = Math.min(0.96, v / 255);
  return x / (1 - x);
};

/** Tabelle als Bytes: nur belegte Einträge, als Abstand zum vorigen (LEB128), Kachelnummer und Tiefe */
export function encodeTable(t: TileTable): Uint8Array {
  const out: number[] = [];
  const leb = (v: number) => {
    for (; v > 127; v >>>= 7) out.push((v & 127) | 128);
    out.push(v);
  };
  leb(t.count);
  let last = 0;
  for (let i = 0; i < t.tile.length; i++) {
    if (!t.tile[i]) continue;
    leb(i - last);
    last = i;
    leb(t.tile[i]);
    out.push(Math.round((t.depth[i] + 0.5) * 127));
  }
  return Uint8Array.from(out);
}
export function decodeTable(b: Uint8Array, dim: [number, number, number]): TileTable {
  const n = dim[0] * dim[1] * dim[2] * 6 * TILE_SLOTS;
  const t: TileTable = { dim, tile: new Uint16Array(n), depth: new Float32Array(n), count: 0 };
  let o = 0;
  const leb = () => {
    let v = 0,
      s = 0;
    for (; b[o] & 128; s += 7) v |= (b[o++] & 127) << s;
    return v | (b[o++] << s);
  };
  t.count = leb();
  for (let i = 0; o < b.length; ) {
    i += leb();
    if (i >= n) throw new Error('Lichtkacheln: Tabelle passt nicht zur Map');
    t.tile[i] = leb();
    t.depth[i] = b[o++] / 127 - 0.5;
  }
  return t;
}
