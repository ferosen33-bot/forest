import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getMap, MAPS } from '@strike/shared';
import { fromText } from '../src/game/render/bytes';
import { decodeGi, fromFile, GI_CELL_Y, giHash, type GiData, type GiFile } from '../src/game/render/gi/format';
import { layoutTiles } from '../src/game/render/gi/lightTiles';
import { decodeTable, encodeTable, packRatio, TILE, TILE_FRONT, TILE_LAYER, TILE_SLOTS, TILES_PER_LAYER, tileDim, tileSlot, unpackRatio, type TileTable } from '../src/game/render/gi/tiles';
import { installGiShaders } from '../src/game/render/gi/volume';

const read = (id: string) => JSON.parse(readFileSync(new URL(`../public/assets/gi/${id}.json`, import.meta.url), 'utf8')) as GiFile;

/** Breite und Höhe aus dem Kopf eines JPEG */
function jpegSize(b: Uint8Array): [number, number] {
  expect([b[0], b[1]]).toEqual([0xff, 0xd8]);
  for (let i = 2; i < b.length; ) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xc2) return [(b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]];
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  throw new Error('kein Bild');
}

/** Sucht wie der Shader die Kachel zu einem Punkt auf einer Fläche */
function find(t: TileTable, g: GiData, p: [number, number, number], axis: number, sign: number): number {
  const q = p.map((v, k) => (v - g.min[k]) / TILE);
  q[axis] += (sign * TILE_FRONT) / TILE;
  const c = q.map(Math.floor);
  if (c.some((v, k) => v < 0 || v >= t.dim[k])) return 0;
  const e = tileSlot(t.dim, c[0], c[1], c[2], axis, sign > 0);
  let best = 0.3,
    tile = 0;
  for (let k = 0; k < TILE_SLOTS; k++) {
    const d = Math.abs(q[axis] - c[axis] - t.depth[e + k]) * TILE;
    if (t.tile[e + k] && d < best) (best = d), (tile = t.tile[e + k]);
  }
  return tile;
}

describe('Feines Licht auf Wänden und Böden', () => {
  it.each(MAPS.map((m) => m.id))('%s: passt zur Map, Tabelle und Bild gehören zusammen (sonst: npx tsx tools/gi/bake.ts)', (id) => {
    const f = read(id),
      map = getMap(id),
      g = decodeGi(fromFile(f));
    expect(f.lit).toBe(giHash(map));
    const t = decodeTable(fromText(f.tiles!), tileDim(g, GI_CELL_Y));
    let max = 0;
    for (const v of t.tile) max = Math.max(max, v);
    expect(max).toBe(t.count);
    expect(jpegSize(fromText(f.light!))).toEqual([TILE_LAYER, TILE_LAYER * Math.ceil(t.count / TILES_PER_LAYER)]);
    // fast jede größere Bodenfläche unter freien Messpunkten hat ihre Kachel
    let floors = 0,
      hit = 0;
    for (const b of map.brushes) {
      if (b.style === 'proxy' || b.id || b.mat === 'glass' || b.mat === 'clip' || b.mat === 'metal_grate' || b.shootThrough) continue;
      if (b.max.x - b.min.x < 4 || b.max.z - b.min.z < 4 || b.max.y - b.min.y < 0.02) continue;
      const p: [number, number, number] = [(b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2];
      const [x, y, z] = [Math.floor(p[0] - g.min[0]), Math.floor((p[1] + 0.8 - g.min[1]) / GI_CELL_Y), Math.floor(p[2] - g.min[2])];
      if (x < 0 || z < 0 || y < 0 || x >= g.nx || z >= g.nz || y >= g.ny || !g.valid[(y * g.nz + z) * g.nx + x]) continue;
      // unter einer Dachplatte oder einem Podest sieht man die Fläche nie
      if (map.brushes.some((o) => o !== b && p[0] >= o.min.x && p[0] <= o.max.x && p[2] >= o.min.z && p[2] <= o.max.z && o.min.y <= p[1] + 0.02 && o.max.y > p[1] + 0.02)) continue;
      floors++;
      if (find(t, g, p, 1, 1)) hit++;
    }
    expect(floors).toBeGreaterThan(3);
    expect(hit / floors).toBeGreaterThan(0.9);
  });

  it('Tabelle übersteht das Speichern; unbelegte Stellen bleiben leer', () => {
    const dim: [number, number, number] = [5, 3, 4],
      n = 5 * 3 * 4 * 6 * TILE_SLOTS;
    const t: TileTable = { dim, tile: new Uint16Array(n), depth: new Float32Array(n), count: 300 };
    for (let i = 3; i < n; i += 17) (t.tile[i] = ((i * 37) % 300) + 1), (t.depth[i] = ((i * 13) % 150) / 100 - 0.2);
    const o = decodeTable(encodeTable(t), dim);
    expect(o.count).toBe(300);
    expect(o.tile).toEqual(t.tile);
    for (let i = 0; i < n; i++) expect(Math.abs(o.depth[i] - t.depth[i])).toBeLessThan(0.005);
    expect(() => decodeTable(encodeTable(t), [2, 1, 1])).toThrow();
  });

  it('Verhältnis: 1 bleibt 1 (auf 1 %), der übliche Bereich auf 2 % genau', () => {
    expect(Math.abs(unpackRatio(packRatio(1)) - 1)).toBeLessThan(0.01);
    for (let r = 0.3; r < 3; r += 0.07) expect(Math.abs(unpackRatio(packRatio(r)) / r - 1)).toBeLessThan(0.02);
    expect(unpackRatio(255)).toBeLessThan(25);
  });

  it('Bilddaten: Maße und Tabelle vorn, Kacheln ab der gemeldeten Ebene', () => {
    const dim: [number, number, number] = [2, 1, 1],
      t: TileTable = { dim, tile: new Uint16Array(24), depth: new Float32Array(24), count: 2 };
    t.tile[5] = 513;
    t.depth[5] = 0.5;
    const rgba = new Uint8Array(TILE_LAYER * TILE_LAYER * 4).fill(77);
    const { data, layers } = layoutTiles(t, rgba);
    expect(layers).toBe(2);
    expect([...data.subarray(0, 4)]).toEqual([2, 1, 1, 1]);
    expect([...data.subarray(28, 31)]).toEqual([1, 2, 127]);
    expect(data[TILE_LAYER * TILE_LAYER * 4]).toBe(77);
  });

  it('alle Materialien teilen sich eine Textur; der Shader nutzt keine veränderlichen Vektor-Indizes', () => {
    installGiShaders();
    const u = THREE.ShaderLib.physical.uniforms as Record<string, THREE.IUniform>;
    expect((THREE.UniformsUtils.clone(u) as typeof u).lightTiles.value).toBe((THREE.UniformsUtils.clone(u) as typeof u).lightTiles.value);
    expect(THREE.ShaderChunk.lights_fragment_begin).toContain('giE *= giFineK');
    const src = THREE.ShaderChunk.lightprobes_pars_fragment;
    const fine = src.slice(src.indexOf('vec3 giFine('), src.indexOf('vec2 giPickAt('));
    expect(fine).not.toMatch(/\[ axis \]/);
  });
});
