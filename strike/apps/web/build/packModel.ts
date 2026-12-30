import { deflateSync } from 'node:zlib';
import { toDense } from '../src/game/render/bytes';
import { filter, type Cut, type PackedModel } from '../src/game/render/packCodec';

/** Größere Bilder werden eigene Dateien, weil Base64 sie um ein Drittel aufbläht; kleinere wandern ins Paket. */
export const BIG = 160 * 1024;

export interface Gltf {
  buffers?: { uri?: string; byteLength: number }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string }[];
  images?: { bufferView?: number; mimeType?: string; uri?: string }[];
  meshes?: { primitives: { indices?: number; attributes: Record<string, number> }[] }[];
}
const SIZE: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Rundet Nachkommastellen weg, die niemand sieht, aber Platz kosten: Lage auf 1/65536 m, Normalen auf 1/1024, UV auf 1/65536 */
export function snap(j: Gltf, buf: Uint8Array) {
  const done = new Set<number>();
  for (const m of j.meshes ?? [])
    for (const p of m.primitives)
      for (const [name, ai] of Object.entries(p.attributes)) {
        const a = j.accessors![ai], normal = /^(NORMAL|TANGENT)/.test(name);
        if (done.has(ai) || a.bufferView === undefined) continue;
        done.add(ai);
        const bv = j.bufferViews![a.bufferView], w = WIDTH[a.type], cs = SIZE[a.componentType];
        const from = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0), step = bv.byteStride ?? w * cs, dv = new DataView(buf.buffer, buf.byteOffset);
        for (let i = 0; i < a.count; i++)
          for (let c = 0; c < w; c++) {
            const o = from + i * step + c * cs;
            if (a.componentType === 5126 && (normal || /^(POSITION|TEXCOORD)/.test(name))) {
              const q = normal ? 1024 : 65536;
              dv.setFloat32(o, Math.round(dv.getFloat32(o, true) * q) / q, true);
            } else if (a.componentType === 5122 && normal) dv.setInt16(o, Math.max(-32736, Math.min(32736, Math.round(dv.getInt16(o, true) / 32) * 32)), true);
          }
      }
}

/** Zugriff auf Bilddateien neben dem Modell */
export interface Pictures {
  /** Inhalt einer Bilddatei, die ins Paket soll; null = bleibt eine eigene Datei */
  take(uri: string): Uint8Array | null;
  /** Legt ein ausgelagertes Bild neben dem Modell ab und nennt seinen Namen */
  put(n: number, image: Uint8Array): string;
}

/** Bildformat an den ersten Bytes (JPEG oder WebP), sonst leer */
export function imageType(d: Uint8Array): string {
  if (d[0] === 0xff && d[1] === 0xd8) return 'image/jpeg';
  return d[0] === 0x52 && d[1] === 0x49 && d[2] === 0x46 && d[3] === 0x46 && d[8] === 0x57 && d[9] === 0x45 ? 'image/webp' : '';
}

/** Packt einzelne Daten (Gegenstück zu `readBytes`): Differenz zum Nachbarn, Deflate, dichter Text */
export function packBytes(d: Uint8Array, cs: number, per: number): { text: string; cut: Cut } {
  const src = d.slice(), out = new Uint8Array(d.length); // Kopie: beginnt bei Byte 0, also ausgerichtet
  filter(src, cs, per, out, 0);
  return { text: toDense(deflateSync(out, { level: 9 })), cut: [cs, per, d.length] };
}

/** Packt ein Modell; verändert `j` */
export function packModel(j: Gltf, pics: Pictures): PackedModel {
  const src = new Uint8Array(Buffer.from(j.buffers![0].uri!.split(',', 2)[1], 'base64'));
  snap(j, src);
  const views = (j.bufferViews ??= []), geo: Uint8Array[] = [], imgs: Uint8Array[] = [], layout: PackedModel['views'] = [];
  let size = 0, imgSize = 0;
  const raw = new Map<number, Uint8Array>(views.map((v, i) => [i, src.slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)]));
  const picture = new Set<number>();
  // Bilder: große auslagern, kleine ans Ende des Puffers
  (j.images ?? []).forEach((im, i) => {
    if (im.uri) {
      const d = pics.take(im.uri);
      if (!d) return;
      raw.set(views.length, d);
      im.bufferView = views.length;
      im.mimeType = imageType(d);
      delete im.uri;
      views.push({ buffer: 0, byteLength: 0 });
    } else if (raw.get(im.bufferView!)!.length >= BIG) {
      if (!/^image\/(jpeg|webp)$/.test(im.mimeType ?? '')) throw new Error(`Bild ${i} ist ${im.mimeType}`);
      im.uri = pics.put(i, raw.get(im.bufferView!)!);
      raw.set(im.bufferView!, new Uint8Array(0));
      picture.add(im.bufferView!);
      delete im.bufferView;
      delete im.mimeType;
    }
    if (im.bufferView !== undefined) picture.add(im.bufferView);
  });
  views.forEach((v, i) => {
    const d = raw.get(i)!;
    if (picture.has(i) || imageType(d)) return; // auch lose Masken (extras.alphaView)
    const a = j.accessors?.find((x) => x.bufferView === i);
    const pad = new Uint8Array(Math.ceil(d.length / 4) * 4);
    pad.set(d);
    // beste Zerlegung ausprobieren; ohne Accessor (Bewegungen der Ich-Ansicht) ist die Breite unbekannt
    const tries: [number, number][] = [[0, 1]];
    if (a) tries.push([SIZE[a.componentType], (v.byteStride ?? SIZE[a.componentType] * WIDTH[a.type]) / SIZE[a.componentType]]);
    else for (const per of [1, 2, 3, 4, 7, 8]) tries.push([2, per]);
    let best = tries[0], len = Infinity, out = pad;
    for (const [cs, per] of tries) {
      const f = new Uint8Array(pad.length);
      filter(pad, cs, per, f, 0);
      const n = deflateSync(f, { level: 6 }).length;
      if (n < len) [best, len, out] = [[cs, per], n, f];
    }
    v.byteOffset = size;
    v.byteLength = d.length;
    layout.push([best[0], best[1], pad.length]);
    geo.push(out);
    size += pad.length;
  });
  views.forEach((v, i) => {
    const d = raw.get(i)!;
    if (!picture.has(i) && !imageType(d)) return;
    v.byteOffset = size + imgSize;
    v.byteLength = d.length;
    imgs.push(d);
    imgSize += d.length;
  });
  j.buffers = [{ byteLength: size + imgSize }];
  const img = Buffer.concat(imgs), small = deflateSync(img, { level: 9 }), dense = small.length < img.length * 0.99;
  return { gltf: j, size, views: layout, geo: toDense(deflateSync(Buffer.concat(geo), { level: 9 })), img: toDense(dense ? small : img), ...(dense && { imgSize: img.length }) };
}
