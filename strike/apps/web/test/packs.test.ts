import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BIG, packBytes, packModel, type Gltf } from '../build/packModel';
import { filter, readBytes, unfilter, unpackModel } from '../src/game/render/packCodec';

const PUB = join(__dirname, '../public/assets');
const read = (path: string) => JSON.parse(readFileSync(join(PUB, path), 'utf8')) as Gltf;
const bytes = (j: Gltf) => new Uint8Array(Buffer.from(j.buffers![0].uri!.split(',', 2)[1], 'base64'));
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as const;
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Werte eines Accessors, unabhängig von der Anordnung im Puffer */
function values(j: Gltf, buf: Uint8Array, i: number): number[] {
  const a = j.accessors![i], bv = j.bufferViews![a.bufferView!], T = TYPES[a.componentType as keyof typeof TYPES], w = WIDTH[a.type];
  const from = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0), step = bv.byteStride ?? w * T.BYTES_PER_ELEMENT, out: number[] = [];
  for (let k = 0; k < a.count; k++) out.push(...new T(buf.slice(from + k * step, from + k * step + w * T.BYTES_PER_ELEMENT).buffer));
  return out;
}

describe('Pakete im fertigen Build', () => {
  it('Umsortieren ist verlustfrei, auch bei krummen Längen und großen Sprüngen', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 0x7fffffff);
    for (const cs of [0, 1, 2, 4])
      for (const per of [1, 2, 3, 4, 7])
        for (const len of [4, 64, 1000]) {
          const src = Uint8Array.from({ length: len }, () => rnd() >>> 8), packed = new Uint8Array(len + 8), back = new Uint8Array(len + 8);
          filter(src, cs, per, packed, 4);
          unfilter(packed, 4, len, cs, per, back);
          expect([...back.subarray(4, 4 + len)], `${cs}/${per}/${len}`).toEqual([...src]);
        }
  });

  it('Himmelslicht und Bergketten: Byte für Byte gleich und gut halb so groß', async () => {
    const files = [...readdirSync(join(PUB, 'sky')).filter((f) => f.endsWith('_env.json')).map((f) => [`sky/${f}`, 'data', 1, 4]), ...readdirSync(join(PUB, 'backdrop')).filter((f) => f.endsWith('.json')).map((f) => [`backdrop/${f}`, 'heights', 2, 1])] as [string, string, number, number][];
    // elf: der Himmel der Insel ist seit dem Tag-Nacht-Wechsel gerechnet und hat keine Datei mehr
    expect(files.length).toBeGreaterThanOrEqual(11);
    for (const [f, k, cs, per] of files) {
      const text = (read(f) as unknown as Record<string, string>)[k],
        was = await readBytes(text),
        packed = packBytes(was, cs, per),
        now = await readBytes(packed.text, packed.cut);
      expect(Buffer.compare(Buffer.from(now), Buffer.from(was)), f).toBe(0);
      expect(packed.text.length, f).toBeLessThan(text.length * 0.65);
    }
  });

  // PACKS_ALL=1 prüft alle Modelle (rund 20 s), sonst je Bauart eines
  const all = ['characters', 'props', 'weapons'].flatMap((d) => readdirSync(join(PUB, d)).filter((f) => f.endsWith('.gltf.json')).map((f) => `${d}/${f}`));
  const some = ['characters/fig_aegis2.gltf.json', 'characters/anims.gltf.json', 'weapons/ak.gltf.json', 'props/steamloco.gltf.json', 'props/crate_wood.gltf.json', 'props/acacia.gltf.json'];
  for (const path of process.env.PACKS_ALL ? all : some)
    it(`${path}: entpackt dieselben Netze, Bewegungen und Bilder`, async () => {
      const dir = path.slice(0, path.lastIndexOf('/') + 1), old = read(path), oldBin = bytes(old), j = read(path), pics = new Map<string, Uint8Array>();
      const m = packModel(j, {
        take: (uri) => (dir === 'weapons/' ? null : new Uint8Array(readFileSync(join(PUB, dir + uri)))),
        put: (n, d) => (pics.set(`t${n}.jpg`, d), `t${n}.jpg`),
      });
      const bin = await unpackModel(JSON.parse(JSON.stringify(m)));
      expect(bin.length).toBe(j.buffers![0].byteLength);
      const kind = new Map<number, string>();
      for (const me of old.meshes ?? []) for (const p of me.primitives) for (const [k, v] of Object.entries(p.attributes)) kind.set(v, k);
      (old.accessors ?? []).forEach((a, i) => {
        const was = values(old, oldBin, i), now = values(j, bin, i), name = kind.get(i) ?? '';
        const float = a.componentType === 5126;
        // sichtbar darf nichts anders sein: Lage auf 1/100 mm, Normalen auf 0,1°, Gewichte/Indizes/Bewegungen genau
        const tol = /^(NORMAL|TANGENT)/.test(name) ? (float ? 0.0006 : a.componentType === 5122 ? 32 : 0) : float && /^(POSITION|TEXCOORD)/.test(name) ? 0.00001 : 0;
        expect(now.length).toBe(was.length);
        let worst = 0;
        for (let k = 0; k < was.length; k++) worst = Math.max(worst, Math.abs(was[k] - now[k]));
        expect(worst, `${name || 'Index/Bewegung'} ${i}`).toBeLessThanOrEqual(tol);
      });
      // Bilder: Byte für Byte gleich, große ausgelagert, kleine im Puffer
      (old.images ?? []).forEach((im, i) => {
        const bv = im.bufferView !== undefined ? old.bufferViews![im.bufferView] : null;
        const was = bv ? oldBin.slice(bv.byteOffset ?? 0, (bv.byteOffset ?? 0) + bv.byteLength) : new Uint8Array(readFileSync(join(PUB, dir + im.uri)));
        const neu = j.images![i], v = neu.bufferView !== undefined ? j.bufferViews![neu.bufferView] : null;
        const now = v ? bin.slice(v.byteOffset, v.byteOffset! + v.byteLength) : pics.get(neu.uri!) ?? new Uint8Array(readFileSync(join(PUB, dir + neu.uri)));
        expect(Buffer.compare(Buffer.from(now), Buffer.from(was)), `Bild ${i}`).toBe(0);
        if (bv) expect(!!v).toBe(was.length < BIG);
      });
      // Masken und Bewegungen der Ich-Ansicht liegen in Ansichten ohne Accessor
      const used = new Set([...(old.accessors ?? []).map((a) => a.bufferView), ...(old.images ?? []).map((x) => x.bufferView)]);
      (old.bufferViews ?? []).forEach((v, i) => {
        if (used.has(i)) return;
        const n = j.bufferViews![i];
        expect(Buffer.compare(Buffer.from(bin.slice(n.byteOffset, n.byteOffset! + n.byteLength)), Buffer.from(oldBin.slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)))).toBe(0);
      });
    });
});
