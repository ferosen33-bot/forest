import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getMap, HUB_MAP, MAPS, Terrain } from '@strike/shared';
import { decodeGi, encodeGi, floorAt, fromFile, GI_CELL, GI_CELL_Y, giEval, giFloors, giHash, giSize, type GiData, type GiFile } from '../src/game/render/gi/format';

const file = (id: string) => new URL(`../public/assets/gi/${id}.json`, import.meta.url);
const bytes = (id: string) => fromFile(JSON.parse(readFileSync(file(id), 'utf8')) as GiFile);
const load = (id: string) => decodeGi(bytes(id));

/** Helligkeit im Messpunkt, der einer Stelle am nächsten liegt */
function lum(g: GiData, x: number, y: number, z: number): number {
  const i = (Math.floor((y - g.min[1]) / GI_CELL_Y) * g.nz + Math.floor((z - g.min[2]) / GI_CELL)) * g.nx + Math.floor((x - g.min[0]) / GI_CELL);
  expect(g.valid[i]).toBe(1);
  return g.e[0][i] * 0.2126 + g.e[1][i] * 0.7152 + g.e[2][i] * 0.0722;
}

/** Alle Orte mit gebackenem Licht: Match-Karten und die Insel */
const PLACES = [...MAPS, HUB_MAP];

describe('Lichtvolumen', () => {
  it.each(PLACES.map((m) => m.id))('%s: Datei ist vorhanden und passt zur aktuellen Map (sonst: npx tsx tools/gi/bake.ts)', (id) => {
    expect(existsSync(file(id))).toBe(true);
    const map = getMap(id),
      g = load(id);
    expect(g.hash).toBe(giHash(map));
    expect({ nx: g.nx, ny: g.ny, nz: g.nz, min: g.min }).toEqual(giSize(map));
    // Die Insel trägt das Licht des ganzen Tages in sieben Anteilen (gi/day.ts)
    expect(statSync(file(id)).size).toBeLessThan(map.hub ? 30e6 : 1.8e6);
  });

  it('kein freier Messpunkt ist schwarz, ungültig oder überstrahlt', () => {
    for (const m of PLACES) {
      const g = load(m.id);
      let low = Infinity,
        high = 0;
      for (let i = 0; i < g.valid.length; i++) {
        if (!g.valid[i]) continue;
        const l = g.e[0][i] * 0.2126 + g.e[1][i] * 0.7152 + g.e[2][i] * 0.0722;
        low = Math.min(low, l);
        high = Math.max(high, l);
      }
      expect(low, m.id).toBeGreaterThan(0.03);
      expect(high, m.id).toBeLessThan(25);
    }
  });

  it('Insel: das Raster folgt dem Gelände, auf der Stadtinsel liegt es bei null', () => {
    const map = getMap('hub'),
      g = giSize(map),
      floor = giFloors(map)!,
      land = new Terrain(map.terrain!),
      at = (x: number, z: number) => floorAt({ ...g, floor }, (x - g.min[0]) / GI_CELL - 0.5, (z - g.min[2]) / GI_CELL - 0.5);
    expect(giFloors(getMap('dustfront'))).toBeNull();
    expect(at(0, 0)).toBe(0);
    expect(at(map.bounds.min.x + 1, 20)).toBe(0);
    // Kuppe, Wiese, Strand: höchstens eine halbe Rasterhöhe neben der Oberfläche
    for (const [x, z] of [[-146.4, 1.6], [-139.5, 10], [-120, 30], [-95, 67], [-104.6, 43.4]]) expect(Math.abs(at(x, z) - land.height(x, z)), `${x} ${z}`).toBeLessThan(GI_CELL_Y / 2);
    // draußen auf See der Wasserspiegel
    expect(at(-198, 128)).toBeCloseTo(map.hub!.sea, 2);
  });

  it('Dustfront: im Tunnel ist es dunkler als auf dem offenen Platz', () => {
    const g = load('dustfront');
    expect(lum(g, -38.5, 1.7, 27.5)).toBeLessThan(lum(g, 47.5, 1.7, -30.5));
  });

  it('Kodierung: Werte überstehen das Speichern mit kleinem Fehler', () => {
    const nx = 5,
      ny = 3,
      nz = 4,
      n = nx * ny * nz;
    const f = (k: number) => Float32Array.from({ length: n }, (_, i) => 0.05 + ((i * 7 + k * 13) % 23) / 8);
    const d = (k: number) => Float32Array.from({ length: n }, (_, i) => (((i * 5 + k * 3) % 19) - 9) / 12);
    const src: GiData = { nx, ny, nz, min: [-2, 0, -2], hash: 4000000000, valid: Uint8Array.from({ length: n }, (_, i) => (i % 5 ? 1 : 0)), e: [f(0), f(1), f(2)], d: [[d(0), d(1), d(2)], [d(3), d(4), d(5)], [d(6), d(7), d(8)]] };
    const out = decodeGi(encodeGi(src));
    expect(out.hash).toBe(src.hash);
    expect([...out.valid]).toEqual([...src.valid]);
    for (let c = 0; c < 3; c++)
      for (let i = 0; i < n; i++) {
        expect(Math.abs(out.e[c][i] / src.e[c][i] - 1)).toBeLessThan(0.02);
        for (let a = 0; a < 3; a++) expect(Math.abs(out.d[a][c][i] - src.d[a][c][i])).toBeLessThan(0.005);
      }
  });

  it('Kodierung: fremde oder abgeschnittene Dateien werden abgelehnt', () => {
    expect(() => decodeGi(new TextEncoder().encode('<!doctype html><html></html>'))).toThrow();
    const ok = bytes('training');
    expect(() => decodeGi(ok.subarray(0, ok.length / 2))).toThrow();
  });

  it('Auswertung: nie negativ, gleichmäßiges Licht bleibt gleich, gerichtetes Licht trifft die zugewandte Fläche', () => {
    expect(giEval(2, [0, 0, 0], [0, 1, 0])).toBeCloseTo(2);
    // Licht fast nur von oben: Einstrahlung oben = 4 × Mittel, unten nahezu 0
    expect(giEval(1, [0, 0.999, 0], [0, 1, 0])).toBeCloseTo(4, 1);
    expect(giEval(1, [0, 0.999, 0], [0, -1, 0])).toBeLessThan(0.01);
    for (let i = 0; i < 200; i++) {
      const a = i * 2.4,
        y = 1 - (2 * (i + 0.5)) / 200,
        r = Math.sqrt(1 - y * y);
      expect(giEval(1, [0.3, 0.5, -0.2], [Math.cos(a) * r, y, Math.sin(a) * r])).toBeGreaterThanOrEqual(0);
    }
  });
});
