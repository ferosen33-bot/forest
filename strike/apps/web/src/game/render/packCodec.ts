import { fromText } from './bytes';

/**
 * Pakete für den fertigen Build: mehrere Modelle in einer JSON-Datei, geschrieben von `build/pack.ts`, gelesen von
 * `packs.ts`. Warum: Der Ablageort der Offline-Fassung nimmt höchstens 512 Dateien an, und die glTF-Dateien in `public/`
 * tragen ihre Daten als Base64-Text (ein Drittel mehr Umfang).
 *
 * Geometrie wird je Abschnitt umsortiert (Differenz zum vorigen Eckpunkt, dann nach Bytestelle getrennt) und mit Deflate
 * gepackt; kleine Bilder hängen dahinter, mit Deflate nur, wo es Platz spart. Beides steht als dichter Text in der JSON-Datei (`bytes.ts`). Entpackt entsteht derselbe Puffer wie in der glTF-Datei.
 */
export interface PackedModel {
  /** glTF ohne Puffer; seine Ansichten zeigen in Geometrie + Bilder */
  gltf: unknown;
  /** Länge der entpackten Geometrie */
  size: number;
  /** Abschnitte in Reihenfolge: Bytes je Wert (0 = unverändert), Werte je Eckpunkt, Länge in Bytes */
  views: [cs: number, per: number, len: number][];
  /** Geometrie: gefiltert, Deflate (zlib), dichter Text (`bytes.ts`) */
  geo: string;
  /** Bilder, aneinandergehängt, dichter Text */
  img: string;
  /** Länge der Bilder, wenn sie mit Deflate gepackt sind */
  imgSize?: number;
}
export type Pack = Record<string, PackedModel>;

type Ints = Uint8Array | Uint16Array | Uint32Array;
const ints = (cs: number, b: ArrayBufferLike, off: number, len: number): Ints => (cs === 1 ? new Uint8Array(b, off, len) : cs === 2 ? new Uint16Array(b, off, len / 2) : new Uint32Array(b, off, len / 4));

/** Packrichtung von `unfilter` (nur im Build und in Tests benutzt); `src` muss auf 4 Bytes ausgerichtet sein */
export function filter(src: Uint8Array, cs: number, per: number, out: Uint8Array, at: number) {
  if (!cs) return out.set(src, at);
  const v = ints(cs, src.buffer, src.byteOffset, src.byteLength), n = v.length, sh = 32 - cs * 8;
  let i = 0;
  for (let c = 0; c < per; c++) {
    let prev = 0;
    for (let k = c; k < n; k += per, i++) {
      // Differenz mit Vorzeichen in der Breite des Werts, dann Zickzack: kleine Beträge → kleine Zahlen
      const d = ((v[k] - prev) << sh) >> sh, z = (d << 1) ^ (d >> 31);
      prev = v[k];
      for (let b = 0; b < cs; b++) out[at + b * n + i] = z >>> (b * 8);
    }
  }
}

/** Stellt einen Abschnitt wieder her: `len` Bytes aus `src` ab `at` nach `dst` ab derselben Stelle */
export function unfilter(src: Uint8Array, at: number, len: number, cs: number, per: number, dst: Uint8Array) {
  if (!cs) return dst.set(src.subarray(at, at + len), at);
  const v = ints(cs, dst.buffer, dst.byteOffset + at, len), n = v.length;
  let i = at;
  for (let c = 0; c < per; c++) {
    let prev = 0;
    for (let k = c; k < n; k += per, i++) {
      const z = cs === 1 ? src[i] : cs === 2 ? src[i] | (src[i + n] << 8) : src[i] | (src[i + n] << 8) | (src[i + 2 * n] << 16) | (src[i + 3 * n] << 24);
      v[k] = prev = (prev + ((z >>> 1) ^ -(z & 1))) | 0;
      if (cs < 4) prev = v[k];
    }
  }
}

/** Zerlegung einzelner Daten: Bytes je Wert, Werte je Punkt, Länge entpackt */
export type Cut = [cs: number, per: number, len: number];

/** Einzelne Daten einer JSON-Datei (Himmelslicht, Bergketten). Ohne `cut` steht der Text so da wie in `public/` */
export async function readBytes(text: string, cut?: Cut): Promise<Uint8Array<ArrayBuffer>> {
  if (!cut) return fromText(text);
  const [cs, per, len] = cut, raw = await inflate(fromText(text), len), out = new Uint8Array(len);
  unfilter(raw, 0, len, cs, per, out);
  return out;
}

async function inflate(z: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array> {
  const r = new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const out = new Uint8Array(size);
  for (let at = 0; ; ) {
    const { done, value } = await r.read();
    if (done) {
      if (at !== size) throw new Error(`Paket beschädigt: ${at} statt ${size} Bytes`);
      return out;
    }
    out.set(value, at);
    at += value.length;
  }
}

/** Geometrie und Bilder eines Modells, so wie sie im Puffer der glTF-Datei lägen */
export async function unpackModel(m: PackedModel): Promise<Uint8Array<ArrayBuffer>> {
  const img = m.imgSize ? await inflate(fromText(m.img), m.imgSize) : fromText(m.img), out = new Uint8Array(m.size + img.length);
  if (m.size) {
    const raw = await inflate(fromText(m.geo), m.size);
    let at = 0;
    for (const [cs, per, len] of m.views) {
      unfilter(raw, at, len, cs, per, out);
      at += len;
    }
  }
  out.set(img, m.size);
  return out;
}
