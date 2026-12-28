import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIGURES } from '../src/game/render/rig';

/** Figurendateien aus tools/assets/prepare_figures.py: passen sie auf das gemeinsame Skelett und die Trefferzonen? */
const DIR = path.resolve(__dirname, '../public/assets/characters');
const NAMES = [...FIGURES];
const ARR = { 5120: Int8Array, 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as const;
const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as const;

function load(file: string) {
  const g = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
  const bin = Buffer.from(g.buffers[0].uri.split(',')[1], 'base64');
  const acc = (i: number) => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView];
    const T = ARR[a.componentType as keyof typeof ARR], n = N[a.type as keyof typeof N];
    const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return new T(bin.buffer.slice(bin.byteOffset + at, bin.byteOffset + at + a.count * n * T.BYTES_PER_ELEMENT));
  };
  return { g, acc };
}
const body = load('body_male.gltf.json');
const joints: string[] = body.g.skins[0].joints.map((j: number) => body.g.nodes[j].name);

describe('Figuren', () => {
  it.each(NAMES)('%s: Gewichte, Knochen, Größe und Fernstufe', (name) => {
    const { g, acc } = load(`fig_${name}.gltf.json`);
    const [near, far] = g.meshes.map((m: { primitives: { attributes: Record<string, number>; indices: number }[] }) => m.primitives[0]);
    const pos = acc(near.attributes.POSITION), J = acc(near.attributes.JOINTS_0), W = acc(near.attributes.WEIGHTS_0);
    const count = pos.length / 3;
    let bad = 0;
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += W[i * 4 + k];
        if (J[i * 4 + k] >= joints.length) bad++;
      }
      if (sum !== 255) bad++;
    }
    expect(bad).toBe(0);
    const tris = (p: { indices: number }) => acc(p.indices).length / 3;
    expect(tris(near)).toBeLessThanOrEqual(40000);
    expect(tris(far)).toBeLessThanOrEqual(9000);
    expect(far.attributes).toEqual(near.attributes); // gemeinsame Ecken
    for (const p of [near, far]) expect(Array.from(acc(p.indices)).reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(count);
    // Höhe: Körpergröße des Spielers (1,8 m) ± Schuhe/Helm. Netzraum ist gegen die Welt gedreht: die kleinste Achse ist die Tiefe (Taschen und Platten tragen auf)
    const ref = body.g.meshes.find((m: { name: string }) => m.name === 'Body').primitives[0].attributes.POSITION;
    const size = (a: { min: number[]; max: number[] }) => a.max.map((v, i) => v - a.min[i]);
    const A = size(g.accessors[near.attributes.POSITION]), B = size(body.g.accessors[ref]);
    for (let i = 0; i < 3; i++) expect(Math.abs(A[i] / B[i] - 1), `Achse ${i}`).toBeLessThan(i === B.indexOf(Math.min(...B)) ? 1.2 : 0.08);
    if (g.images) {
      // Texturen in der Datei: Farbe, Normalen und Verdeckung/Rauheit/Metall am Material
      const m = g.materials[0];
      expect(new Set([m.pbrMetallicRoughness.baseColorTexture.index, m.normalTexture.index, m.pbrMetallicRoughness.metallicRoughnessTexture.index]).size).toBe(3);
      // Farbe darf WebP sein (webp_colors.py), Normalen und Rauheit nicht: WebP halbiert die Farbkanäle
      const at = (t: { index: number }) => g.images[g.textures[t.index].source].mimeType;
      expect(['image/jpeg', 'image/webp']).toContain(at(m.pbrMetallicRoughness.baseColorTexture));
      expect([at(m.normalTexture), at(m.pbrMetallicRoughness.metallicRoughnessTexture)]).toEqual(['image/jpeg', 'image/jpeg']);
    } else
      for (const k of ['col', 'nrm', 'orm']) expect(fs.existsSync(path.join(DIR, `fig_${name}_${k}.${k === 'col' ? 'webp' : 'jpg'}`))).toBe(true);
  }, 20000);

  it('alle Fingerglieder sind vorhanden', () => {
    for (const s of ['l', 'r']) for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) for (const k of [1, 2, 3]) expect(joints).toContain(`${f}_0${k}_${s}`);
  });
});
