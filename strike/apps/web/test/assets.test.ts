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

/** Prüft die ausgelieferten Waffenmodelle (Ausgabe von tools/assets/convert_guns*.mjs). */
describe('Waffenmodelle', () => {
  const ids = WEAPONS.filter((w) => w.category !== 'grenade' && w.id !== 'claws').map((w) => w.id);
  for (const id of ids) {
    it(`${id}: Mündungspunkt, eingebetteter Puffer, vorhandene Texturen`, () => {
      const j = JSON.parse(fs.readFileSync(path.join(dir, `${id}.gltf.json`), 'utf8')) as Gltf;
      const mz = j.nodes.find((n) => n.name === 'muzzle');
      expect(mz, 'Knoten „muzzle“ fehlt').toBeTruthy();
      // Lauf zeigt nach −Z, Länge 1: die Mündung liegt deutlich vor dem Griff
      if (id !== 'knife') expect(mz!.translation?.[2] ?? 0).toBeLessThan(-0.3);
      expect(j.buffers[0].uri?.startsWith('data:')).toBe(true);
      for (const img of j.images ?? []) expect(fs.existsSync(path.join(dir, img.uri!)), img.uri).toBe(true);
      // Tangenten-Attribute verursachten NaN-Bildfehler (siehe convert_guns_textured.mjs)
      for (const m of j.meshes) for (const p of m.primitives) expect(p.attributes.TANGENT).toBeUndefined();
    });
  }
});
