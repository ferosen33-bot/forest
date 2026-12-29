import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAPS, getMap, type Decor } from '@strike/shared';
import { BUILD, type Ctx } from '../src/game/render/hubBuild';
import { atlasTheme } from '../src/game/render/placeTextures';
import { PlaceKit } from '../src/game/render/placeKit';
import { drawPlace } from '../src/game/render/places';

/**
 * Zwei verschiedene Oberflächen in genau derselben Ebene flackern: Die Grafikkarte entscheidet je Bild neu, welche vorn
 * liegt (so geschehen bei Erde und Betonkern der Pflanzbeete auf der Insel). Hier wird jeder Ort gebaut und jeder Quader
 * mit jedem verglichen. Verdeckte Stellen zählen nicht.
 */
interface Box {
  look: string;
  min: number[];
  max: number[];
}
class Recorder extends PlaceKit {
  signs: { name: string; x: number; y: number; z: number; w: number; h: number; back: boolean }[] = [];
  get boxes(): Box[] {
    return this.solids;
  }
  override sign(...a: Parameters<PlaceKit['sign']>) {
    const [, name, x, y, z, w, h, , yaw = 0, tilt = 0] = a;
    if (!tilt && (yaw === 0 || Math.abs(yaw - Math.PI) < 1e-6)) this.signs.push({ name, x, y, z, w, h, back: yaw !== 0 });
    super.sign(...a);
  }
  override shift(x: number, y: number, z: number) {
    for (const s of this.signs) (s.x -= x), (s.y -= y), (s.z -= z);
    return super.shift(x, y, z);
  }
  /** Schilder, deren Mitte in einem Quader steckt oder keinen halben Millimeter davor liegt */
  buried() {
    return this.signs.filter((s) => this.solids.some((b) => Math.abs(s.x - (b.min[0] + b.max[0]) / 2) < (b.max[0] - b.min[0]) / 2 && s.y > b.min[1] && s.y < b.max[1] && (s.back ? s.z > b.min[2] - 0.0005 && s.z < b.max[2] : s.z < b.max[2] + 0.0005 && s.z > b.min[2]))).map((s) => `Schild ${s.name} z ${s.z.toFixed(4)}${s.back ? ' (hinten)' : ''}`);
  }
}

const SAME = 0.0012;
/** kleinste Fläche, die auffällt (m²) */
const SEEN = 0.012;
const inside = (b: Box, p: number[]) => p.every((v, i) => v > b.min[i] && v < b.max[i]);

function clashes(boxes: Box[]): { area: number; text: string }[] {
  const out: { area: number; text: string }[] = [];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i],
        b = boxes[j];
      if (a.look === b.look) continue;
      for (let ax = 0; ax < 3; ax++) {
        const u = (ax + 1) % 3,
          v = (ax + 2) % 3;
        const lo = [Math.max(a.min[u], b.min[u]), Math.max(a.min[v], b.min[v])],
          hi = [Math.min(a.max[u], b.max[u]), Math.min(a.max[v], b.max[v])];
        const area = Math.max(0, hi[0] - lo[0]) * Math.max(0, hi[1] - lo[1]);
        if (area < SEEN) continue;
        for (const s of [1, -1]) {
          const pa = s > 0 ? a.max[ax] : a.min[ax],
            pb = s > 0 ? b.max[ax] : b.min[ax];
          if (Math.abs(pa - pb) > SAME || (ax === 1 && s < 0 && pa < 0.3)) continue; // Unterseiten am Boden sieht niemand
          let open = 0;
          for (let n = 0; n < 49; n++) {
            const p = [0, 0, 0];
            p[ax] = Math.max(pa * s, pb * s) * s + s * 0.0015;
            p[u] = lo[0] + ((n % 7) + 0.5) * ((hi[0] - lo[0]) / 7);
            p[v] = lo[1] + (Math.floor(n / 7) + 0.5) * ((hi[1] - lo[1]) / 7);
            if (!boxes.some((c) => inside(c, p))) open++;
          }
          if ((open / 49) * area < SEEN) continue;
          out.push({ area: (open / 49) * area, text: `${a.look} / ${b.look} ${s > 0 ? '+' : '-'}${'xyz'[ax]} bei ${pa.toFixed(3)}, ${((open / 49) * area).toFixed(3)} m²` });
        }
      }
    }
  return out.sort((p, q) => q.area - p.area);
}

/** Schriftbogen ohne Leinwand */
const ink = { text: () => ({ aspect: 3, cell: {} }), cell: () => ({}) } as unknown as Ctx['ink'];

describe('Keine zwei Oberflächen in derselben Ebene', () => {
  it('Bauten der Insel', () => {
    const map = getMap('hub'),
      bad = new Map<string, string>();
    for (const p of map.hub!.pieces) {
      const k = new Recorder(atlasTheme(map.theme), 'high', 1);
      BUILD[p.kind]?.({ k, ink, quads: [], detail: 1, at: new THREE.Matrix4() }, p);
      for (const c of clashes(k.boxes).slice(0, 6)) bad.set(`${p.kind} ${c.text}`, '');
    }
    expect([...bad.keys()]).toEqual([]);
  });
  for (const { id } of MAPS)
    it(`Orte auf ${id}`, () => {
      const map = getMap(id),
        bad = new Set<string>(),
        seen = new Set<string>();
      for (const d of map.decor as Decor[]) {
        const key = `${d.kind} ${JSON.stringify(d.size ?? '')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const k = new Recorder(atlasTheme(map.theme), 'high', 1);
        drawPlace(k, d);
        for (const c of clashes(k.boxes).slice(0, 4)) bad.add(`${d.kind} ${c.text}`);
        for (const b of k.buried()) bad.add(`${d.kind} ${b}`);
      }
      expect([...bad]).toEqual([]);
    });
});
