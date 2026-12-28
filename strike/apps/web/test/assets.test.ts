import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { WEAPONS } from '@strike/shared';

const dir = path.resolve(__dirname, '../public/assets/weapons');

interface Gltf {
  nodes: { name?: string; translation?: number[] }[];
  images?: { uri?: string }[];
  buffers: { uri?: string }[];
  materials?: { normalTexture?: unknown }[];
  meshes: { primitives: { attributes: Record<string, number> }[] }[];
}

/** Prüft die ausgelieferten Waffenmodelle (Ausgabe von tools/assets/convert_fp.py und convert_guns_textured.mjs). */
describe('Waffenmodelle', () => {
  const ids = WEAPONS.filter((w) => w.id !== 'claws').map((w) => w.id);
  for (const id of ids) {
    it(`${id}: Mündungspunkt, eingebetteter Puffer, vorhandene Texturen`, () => {
      const j = JSON.parse(fs.readFileSync(path.join(dir, `${id}.gltf.json`), 'utf8')) as Gltf;
      const mz = j.nodes.find((n) => n.name === 'muzzle');
      expect(mz, 'Knoten „muzzle“ fehlt').toBeTruthy();
      // Lauf zeigt nach −Z, Länge 1: die Mündung liegt deutlich vor dem Griff
      if (!['knife', 'frag', 'flash', 'smoke', 'fire'].includes(id)) expect(mz!.translation?.[2] ?? 0).toBeLessThan(-0.3);
      expect(j.buffers[0].uri?.startsWith('data:')).toBe(true);
      for (const img of j.images ?? []) expect(fs.existsSync(path.join(dir, img.uri!)), img.uri).toBe(true);
      // Tangenten-Attribute verursachten NaN-Bildfehler (siehe convert_guns_textured.mjs)
      for (const m of j.meshes) for (const p of m.primitives) expect(p.attributes.TANGENT).toBeUndefined();
    });
  }
});

/** Prop-Modelle der Maps (Ausgabe von tools/assets/convert_props.mjs), siehe render/props.ts */
describe('Prop-Modelle', () => {
  const propDir = path.resolve(__dirname, '../public/assets/props');
  const src = fs.readFileSync(path.resolve(__dirname, '../src/game/render/props.ts'), 'utf8');
  const ids = [...src.match(/PROP_IDS = \[([^\]]+)\]/)![1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  it('Liste der Props gefunden', () => expect(ids.length).toBeGreaterThanOrEqual(5));
  for (const id of ids) {
    it(`${id}: Maße, eingebetteter Puffer, vorhandene Texturen`, () => {
      const j = JSON.parse(fs.readFileSync(path.join(propDir, `${id}.gltf.json`), 'utf8')) as Gltf & { asset: { extras?: { size?: number[] } } };
      const size = j.asset.extras?.size;
      expect(size?.length).toBe(3);
      for (const v of size!) expect(v).toBeGreaterThan(0.1);
      expect(j.buffers[0].uri?.startsWith('data:')).toBe(true);
      // Textur als Einzeldatei oder im Puffer (tools/assets/embed_textures.mjs) – dann muss dort wirklich ein Bild liegen
      const bin = Buffer.from(j.buffers[0].uri!.split(',')[1], 'base64');
      for (const img of (j.images ?? []) as { uri?: string; bufferView?: number }[]) {
        if (img.uri) {
          expect(fs.existsSync(path.join(propDir, img.uri)), img.uri).toBe(true);
          continue;
        }
        const v = (j as unknown as { bufferViews: { byteOffset?: number; byteLength: number }[] }).bufferViews[img.bufferView!];
        const at = v.byteOffset ?? 0;
        expect(at + v.byteLength).toBeLessThanOrEqual(bin.length);
        const sig = bin.subarray(at, at + 2).toString('hex');
        expect(['ffd8', '8950', '5249'], id).toContain(sig); // JPEG bzw. PNG
        if (sig === 'ffd8') expect(bin.subarray(at, at + v.byteLength).includes(Buffer.from([0xff, 0xd9]))).toBe(true);
      }
      for (const m of j.meshes) for (const p of m.primitives) expect(p.attributes.TANGENT).toBeUndefined();
    });
  }
});
