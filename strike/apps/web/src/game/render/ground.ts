import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash32, type Brush, type MapDef, type ThemeId } from '@strike/shared';
import { Solids } from './facades';
import { roomAt } from './gardenRooms';
import { snowAttributes } from './snow';
import { MAT_SPECS, surfaceMaterial } from './textures';

/**
 * Bodendetails, die jede Map automatisch bekommt (reine Optik, keine Kollision):
 *
 * - Bewuchs: Gras-/Unkrautbüschel am Fuß von Wänden und an Bordsteinkanten, Farbe und Dichte je Map-Thema
 *   (trockenes Gras in der Wüste, Unkraut in Industrie/Stadt, wild wuchernd in ZE Outbreak). Höchstens 0,45 m hoch:
 *   verdeckt niemanden, den man nicht treffen könnte. Wiegt im Wind (Vertex-Shader, ein Draw Call).
 * - Pfützen: unregelmäßige, spiegelnde Wasserflächen mit nassem Rand auf freiem, ebenem Boden unter freiem Himmel
 *   (Regen-Städte NEON/Outbreak, wenige in IRONWORKS). Die Pfützen-Deko der Maps wird ebenso gezeichnet.
 * - Schneeverwehungen (FROSTLINE): flache Schneekeile an Hauswänden, an der Wand höchstens 0,42 m hoch, nicht vor Türen.
 * - Kleinkram: Papier, Laub, Steinchen, Dosen – vom Wind in Ecken und an Wandfüße getragen, vereinzelt auch auf freier
 *   Fläche. Alles flach (höchstens 9 cm), keine Kollision, verdeckt nichts.
 *
 * `planGround` ist rein und deterministisch (getestet in test/ground.test.ts).
 */

interface GroundStyle {
  /** Wahrscheinlichkeit eines Büschels je Meter Wandfuß/Bordstein */
  grass: number;
  base: number;
  tip: number;
  height: [number, number];
  /** Pfützen je 100 m² freier Bodenfläche (Rasterproben) */
  puddles: number;
  drifts: boolean;
  /** Kleinkram je Meter Wandfuß und Mischung der Sorten (Gewichte) */
  litter: number;
  mix: Partial<Record<LitterKind, number>>;
  /** Laubfarben (Grundtöne) */
  leaf: number[];
}

export type LitterKind = 'paper' | 'ball' | 'leaf' | 'stone' | 'can';
/** Höhe über dem Boden je Sorte (bei Maßstab 1) – für Tests und als Obergrenze */
export const LITTER_HEIGHT: Record<LitterKind, number> = { paper: 0.02, ball: 0.075, leaf: 0.012, stone: 0.045, can: 0.068 };

const STYLES: Record<ThemeId, GroundStyle> = {
  ocean: { grass: 0, base: 0, tip: 0, height: [0, 0], puddles: 0.9, drifts: false, litter: 0, mix: {}, leaf: [] },
  desert: { grass: 0.22, base: 0x6b5a32, tip: 0xc9b277, height: [0.22, 0.4], puddles: 0, drifts: false, litter: 0.55, mix: { stone: 5, leaf: 3, paper: 2, ball: 1, can: 1 }, leaf: [0x8a6a3a, 0xa88450, 0x6e5530] },
  ruins: { grass: 0.3, base: 0x5b5a30, tip: 0xb5a868, height: [0.22, 0.42], puddles: 0, drifts: false, litter: 0.6, mix: { stone: 5, leaf: 4, paper: 1, ball: 1 }, leaf: [0x7d6a3a, 0x94783e, 0x5e5a2e] },
  industrial: { grass: 0.18, base: 0x34401f, tip: 0x7d8a45, height: [0.18, 0.36], puddles: 0.06, drifts: false, litter: 0.7, mix: { stone: 4, paper: 3, leaf: 3, ball: 2, can: 2 }, leaf: [0x6b4a24, 0x8c5a22, 0x4e4a26] },
  neon: { grass: 0.12, base: 0x1f3320, tip: 0x557a3c, height: [0.16, 0.3], puddles: 0.35, drifts: false, litter: 0.8, mix: { paper: 5, ball: 3, can: 3, leaf: 2, stone: 1 }, leaf: [0x4a3a1e, 0x5c4622, 0x3a3a1c] },
  outbreak: { grass: 0.45, base: 0x2c3b1c, tip: 0x7a8c40, height: [0.25, 0.45], puddles: 0.2, drifts: false, litter: 1.1, mix: { paper: 5, leaf: 5, ball: 3, can: 3, stone: 2 }, leaf: [0x6b4a24, 0x8a5a26, 0x4a4a22] },
  arctic: { grass: 0.05, base: 0x4c4636, tip: 0x9a8f6c, height: [0.15, 0.28], puddles: 0, drifts: true, litter: 0.25, mix: { stone: 4, leaf: 2, paper: 1, can: 1 }, leaf: [0x5a4426, 0x6e5230, 0x4a3c24] },
  harbor: { grass: 0, base: 0x2c4a1c, tip: 0x86a848, height: [0.18, 0.36], puddles: 0, drifts: false, litter: 0, mix: { leaf: 1 }, leaf: [0x6f7f2c] },
  garden: { grass: 0.4, base: 0x2c4a1c, tip: 0x86a848, height: [0.18, 0.36], puddles: 0.1, drifts: false, litter: 0.35, mix: { leaf: 7, stone: 3 }, leaf: [0x6f7f2c, 0x8f7a34, 0x4e6a28] },
  training: { grass: 0, base: 0, tip: 0, height: [0, 0], puddles: 0, drifts: false, litter: 0, mix: {}, leaf: [] },
};

export interface GrassTuft {
  x: number;
  y: number;
  z: number;
  h: number;
  rot: number;
  /** Helligkeitsvariation 0..1 */
  shade: number;
}
export interface Puddle {
  x: number;
  y: number;
  z: number;
  r: number;
  /** Streckung (Ellipse) und Drehung */
  sx: number;
  rot: number;
  seed: number;
}
export interface Drift {
  /** Endpunkte am Wandfuß, Außennormale, Höhe an der Wand, Tiefe */
  a: [number, number];
  b: [number, number];
  n: [number, number];
  y: number;
  h: number;
  d: number;
  seed: number;
}
export interface Litter {
  kind: LitterKind;
  x: number;
  y: number;
  z: number;
  rot: number;
  /** Maßstab 0,7..1,15 */
  s: number;
  /** Farbwahl/Helligkeit 0..1 */
  shade: number;
}
export interface GroundPlan {
  grass: GrassTuft[];
  puddles: Puddle[];
  drifts: Drift[];
  litter: Litter[];
}

const rnd = (...k: number[]) => (hash32(...k) % 10007) / 10007;

/** Feste, sichtbare Körper, an deren Fuß etwas wachsen/liegen kann (keine Hilfsflächen, kein Glas, keine Proxys) */
function solidsOf(map: MapDef): Brush[] {
  return map.brushes.filter((b) => !b.noCollide && b.mat !== 'clip');
}

/** Dächer/Decken (Körper, deren Unterkante über Kopfhöhe liegt) in einem 8-m-Raster */
class Roofs {
  private readonly buckets = new Map<number, Brush[]>();
  constructor(list: Brush[]) {
    for (const b of list) {
      if (b.min.y <= 1.5) continue;
      for (let i = Math.floor(b.min.x / 8); i <= Math.floor(b.max.x / 8); i++)
        for (let j = Math.floor(b.min.z / 8); j <= Math.floor(b.max.z / 8); j++) {
          const k = i * 4096 + j;
          let l = this.buckets.get(k);
          if (!l) this.buckets.set(k, (l = []));
          l.push(b);
        }
    }
  }
  /** Liegt über (x,y,z) innerhalb von `up` Metern ein Dach/eine Decke? */
  over(x: number, y: number, z: number, up = 12) {
    for (const b of this.buckets.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8)) ?? [])
      if (b.min.y > y + 1.8 && b.min.y < y + up && x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z) return true;
    return false;
  }
}

/** Ebener, freier Boden auf Höhe y bei (x,z)? */
function freeFloor(s: Solids, x: number, y: number, z: number) {
  if (!s.inBounds(x, z)) return false;
  if (s.solid(x, y + 0.06, z) || s.solid(x, y + 0.5, z)) return false;
  // 6 cm Abstand zu jeder Wand (sonst ragen Büschel an Innenecken in die Nachbarwand)
  for (const [ox, oz] of [[0.06, 0], [-0.06, 0], [0, 0.06], [0, -0.06]]) if (s.solid(x + ox, y + 0.06, z + oz)) return false;
  return Math.abs(s.ground(x, z, y + 0.05) - y) < 0.03;
}

export function planGround(map: MapDef, detail = 1): GroundPlan {
  const st = STYLES[map.theme];
  const list = solidsOf(map);
  const s = new Solids(map, list);
  const roofs = new Roofs(list);
  /** Boden vor einem Wandfuß: höchstens 0,3 m über dem Fuß (Gehweg), sonst null */
  const floorAt = (x: number, z: number, y: number) => {
    const g = s.ground(x, z, y + 0.3);
    return g >= y - 0.02 && freeFloor(s, x, g, z) && !roofs.over(x, g, z) ? g : null;
  };
  const grass: GrassTuft[] = [];
  const puddles: Puddle[] = [];
  const drifts: Drift[] = [];
  const grates = map.brushes.filter((b) => b.mat === 'metal_grate');
  const litter: Litter[] = [];
  const mixKeys = Object.keys(st.mix) as LitterKind[];
  const mixSum = mixKeys.reduce((a, k) => a + (st.mix[k] ?? 0), 0);
  const pickKind = (r: number): LitterKind => {
    let acc = 0;
    for (const k of mixKeys) if ((acc += (st.mix[k] ?? 0) / mixSum) >= r) return k;
    return mixKeys[mixKeys.length - 1];
  };
  /** Kleinkram nur auf freiem, ebenem Boden; die ganze Grundfläche (±0,15 m) muss frei sein */
  const putLitter = (k: number[], x: number, z: number, y0: number, roofOk: boolean) => {
    const g = s.ground(x, z, y0 + 0.3);
    if (g === -Infinity || g < y0 - 0.02 || !freeFloor(s, x, g, z) || (!roofOk && roofs.over(x, g, z)) || roomAt(map, x, g + 0.5, z)) return;
    for (const [ox, oz] of [[0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15]]) if (!freeFloor(s, x + ox, g, z + oz)) return;
    const kind = pickKind(rnd(...k, 61));
    litter.push({ kind, x, y: g, z, rot: rnd(...k, 62) * Math.PI * 2, s: 0.7 + rnd(...k, 63) * 0.45, shade: rnd(...k, 64) });
  };
  const doors = map.dynamics;
  const nearDoor = (x: number, z: number, m: number) => doors.some((d) => x > d.min.x - m && x < d.max.x + m && z > d.min.z - m && z < d.max.z + m);

  // Kanten am Boden: Wandfüße (hohe Körper) und Bordsteine (flache Körper bis 0,25 m)
  type Edge = { a: [number, number]; b: [number, number]; n: [number, number]; y: number; curb: boolean };
  const edges: Edge[] = [];
  for (const b of list) {
    if (b.style === 'proxy' || MAT_SPECS[b.mat]?.transparent || MAT_SPECS[b.mat]?.emissive) continue;
    const h = b.max.y - b.min.y;
    if (b.min.y > 4.5 || h < 0.08) continue;
    const curb = h < 0.25;
    // Bordstein: Grasbüschel stehen auf dem Boden davor (Fuß des Körpers); Wand: ebenso
    const y = b.min.y;
    edges.push(
      { a: [b.min.x, b.min.z], b: [b.max.x, b.min.z], n: [0, -1], y, curb },
      { a: [b.max.x, b.max.z], b: [b.min.x, b.max.z], n: [0, 1], y, curb },
      { a: [b.min.x, b.max.z], b: [b.min.x, b.min.z], n: [-1, 0], y, curb },
      { a: [b.max.x, b.min.z], b: [b.max.x, b.max.z], n: [1, 0], y, curb },
    );
  }

  const gMax = Math.round(2600 * detail);
  // Kleinkram erst ab mittlerer Effektstufe (niedrige Stufe: schwache Hardware)
  const lMax = detail >= 0.5 ? Math.round(3000 * detail) : 0;
  for (const e of edges) {
    const len = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]);
    if (len < 0.5) continue;
    const dx = (e.b[0] - e.a[0]) / len,
      dz = (e.b[1] - e.a[1]) / len;
    // Bewuchs
    if (st.grass > 0)
      for (let t = 0.4; t < len - 0.3; t += 1) {
        const k = [Math.round(e.a[0] * 10), Math.round(e.a[1] * 10), Math.round(t * 10), e.n[0] * 3 + e.n[1]];
        if (rnd(...k, 1) > st.grass * detail) continue;
        const n = 1 + (hash32(...k, 2) % 3);
        for (let i = 0; i < n; i++) {
          const tt = t + (rnd(...k, 3 + i) - 0.5) * 0.8,
            off = 0.08 + rnd(...k, 9 + i) * (e.curb ? 0.25 : 0.4);
          const x = e.a[0] + dx * tt + e.n[0] * off,
            z = e.a[1] + dz * tt + e.n[1] * off;
          const fy = floorAt(x, z, e.y);
          // nichts wächst auf Brücken, Balkonen und Galerien (darunter ist Luft)
          if (fy === null || (fy > 1.5 && !s.solid(x, fy - 0.8, z))) continue;
          if (grass.length >= gMax) break;
          grass.push({ x, y: fy, z, h: st.height[0] + rnd(...k, 20 + i) * (st.height[1] - st.height[0]), rot: rnd(...k, 30 + i) * Math.PI * 2, shade: rnd(...k, 40 + i) });
        }
      }
    // Kleinkram am Wandfuß: in Häufchen (2–5 Teile), an Wänden dichter als an Bordsteinen; unter Dächern seltener
    if (st.litter > 0)
      for (let t = 0.3; t < len - 0.2; t += 0.8) {
        const k = [Math.round(e.a[0] * 10), Math.round(e.a[1] * 10), Math.round(t * 10), e.n[0] * 3 + e.n[1], 7];
        const p = st.litter * detail * (e.curb ? 0.35 : 1) * 0.8;
        if (rnd(...k, 1) > p) continue;
        // in Ecken (Kantenende) sammelt sich mehr
        const corner = t < 1.2 || t > len - 1.2;
        const n = 1 + (hash32(...k, 2) % (corner ? 5 : 3));
        for (let i = 0; i < n && litter.length < lMax; i++) {
          const tt = t + (rnd(...k, 3 + i) - 0.5) * 0.9,
            off = 0.12 + Math.pow(rnd(...k, 9 + i), 1.8) * 0.9;
          if (tt < 0.15 || tt > len - 0.15) continue;
          putLitter([...k, i], e.a[0] + dx * tt + e.n[0] * off, e.a[1] + dz * tt + e.n[1] * off, e.y, rnd(...k, 20 + i) < 0.3);
        }
      }
    // Schneeverwehungen: nur an Wänden (nicht an Bordsteinen), Stücke von 2–6 m, frei vor der Wand
    if (st.drifts && !e.curb && len >= 2) {
      let t = 0;
      while (t < len - 1.5) {
        const k = [Math.round(e.a[0] * 10), Math.round(e.a[1] * 10), Math.round(t * 10), e.n[0] * 3 + e.n[1]];
        const segLen = Math.min(len - t, 2 + rnd(...k, 50) * 4);
        const gap = 0.5 + rnd(...k, 51) * 3;
        if (rnd(...k, 52) < 0.6 * Math.max(0.4, detail)) {
          const d = 0.8 + rnd(...k, 53) * 0.6;
          let ok = true;
          let fy0: number | null = null;
          for (let u = 0.2; u <= segLen - 0.2 && ok; u += 0.5)
            for (const v of [0.12, d * 0.5, d]) {
              const x = e.a[0] + dx * (t + u) + e.n[0] * v,
                z = e.a[1] + dz * (t + u) + e.n[1] * v;
              const fy = floorAt(x, z, e.y);
              if (fy0 === null) fy0 = fy;
              // durchgehend gleiche Bodenhöhe (keine Verwehung über Gehwegkanten), nicht vor Türen
              // … und nicht auf Gitterrosten (Brücken, Balkone)
              if (fy === null || Math.abs(fy - (fy0 ?? fy)) > 0.03 || nearDoor(x, z, 1.2) || (fy > 1 && grates.some((q) => Math.abs(q.max.y - fy) < 0.05 && x > q.min.x && x < q.max.x && z > q.min.z && z < q.max.z))) {
                ok = false;
                break;
              }
            }
          if (ok)
            drifts.push({
              a: [e.a[0] + dx * t, e.a[1] + dz * t],
              b: [e.a[0] + dx * (t + segLen), e.a[1] + dz * (t + segLen)],
              n: e.n,
              y: fy0 ?? e.y,
              h: 0.25 + rnd(...k, 54) * 0.17,
              d,
              seed: hash32(...k, 55),
            });
        }
        t += segLen + gap;
      }
    }
  }

  const B = map.bounds;
  // Vereinzelter Kleinkram auf freier Fläche (Raster 2,5 m)
  if (st.litter > 0)
    for (let z = B.min.z + 1; z < B.max.z - 1; z += 2.5)
      for (let x = B.min.x + 1; x < B.max.x - 1; x += 2.5) {
        const k = [Math.round(x * 10), Math.round(z * 10), 91];
        if (rnd(...k) > st.litter * detail * 0.12 || litter.length >= lMax) continue;
        const px = x + (rnd(...k, 1) - 0.5) * 2.4,
          pz = z + (rnd(...k, 2) - 0.5) * 2.4;
        putLitter(k, px, pz, s.ground(px, pz, 30), true);
      }
  // Pfützen: Raster über die Map, nur auf weitem freiem Boden
  const want = (st.puddles * detail) / 100;
  const pMax = Math.round(60 * detail);
  if (want > 0)
    for (let z = B.min.z + 2; z < B.max.z - 2; z += 3)
      for (let x = B.min.x + 2; x < B.max.x - 2; x += 3) {
        if (puddles.length >= pMax) break;
        const k = [Math.round(x), Math.round(z), 77];
        if (rnd(...k) > want * 9) continue;
        const px = x + (rnd(...k, 1) - 0.5) * 2,
          pz = z + (rnd(...k, 2) - 0.5) * 2;
        const y = s.ground(px, pz, 0.05);
        if (y === -Infinity || Math.abs(y) > 0.05) continue;
        const r = 0.7 + rnd(...k, 3) * 1.3;
        let ok = freeFloor(s, px, y, pz) && !roofs.over(px, y, pz);
        for (let i = 0; i < 8 && ok; i++) {
          const a = (i / 8) * Math.PI * 2;
          ok = freeFloor(s, px + Math.cos(a) * (r * 1.5 + 0.3), y, pz + Math.sin(a) * (r * 1.5 + 0.3));
        }
        if (!ok || puddles.some((p) => Math.hypot(p.x - px, p.z - pz) < p.r * 1.5 + r * 1.5 + 2)) continue;
        puddles.push({ x: px, y, z: pz, r, sx: 1 + rnd(...k, 4) * 0.8, rot: rnd(...k, 5) * Math.PI, seed: hash32(...k, 6) });
      }
  // Pfützen aus der Map-Deko (feste Stellen)
  for (const d of map.decor)
    if (d.kind === 'puddle') {
      const r = (d.size?.x || 3) / 2;
      puddles.push({ x: d.pos.x, y: d.pos.y - 0.015, z: d.pos.z, r, sx: (d.size?.x || 3) / (d.size?.z || 2), rot: d.yaw ?? 0, seed: hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 5) });
    }
  return { grass, puddles, drifts, litter };
}

// ------------------------------------------------------------------ Geometrie

/** Ein Büschel aus 9 Halmen, Höhe 1 (wird je Instanz skaliert), Farbe als Verlauf Fuß → Spitze in `color`. */
function tuftGeometry(base: THREE.Color, tip: THREE.Color) {
  const pos: number[] = [],
    col: number[] = [],
    idx: number[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + (i % 3) * 0.4;
    const lean = 0.18 + (i % 4) * 0.07;
    const hgt = 0.65 + ((i * 7) % 5) * 0.09;
    const w = 0.028;
    const r0 = 0.03 + (i % 2) * 0.03;
    const ox = Math.cos(a) * r0,
      oz = Math.sin(a) * r0;
    const px = -Math.sin(a),
      pz = Math.cos(a);
    const v0 = pos.length / 3;
    for (let s = 0; s <= 2; s++) {
      const f = s / 2;
      const ww = w * (1 - f * 0.85);
      const bend = lean * f * f;
      const cx = ox + Math.cos(a) * bend,
        cz = oz + Math.sin(a) * bend;
      pos.push(cx - px * ww, hgt * f, cz - pz * ww, cx + px * ww, hgt * f, cz + pz * ww);
      const c = base.clone().lerp(tip, f);
      col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    pos.push(ox + Math.cos(a) * lean * 1.25, hgt * 1.08, oz + Math.sin(a) * lean * 1.25);
    col.push(tip.r, tip.g, tip.b);
    idx.push(v0, v0 + 1, v0 + 3, v0, v0 + 3, v0 + 2, v0 + 2, v0 + 3, v0 + 5, v0 + 2, v0 + 5, v0 + 4, v0 + 4, v0 + 5, v0 + 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Normalen nach oben kippen: Halme wirken von allen Seiten gleich hell (keine schwarzen Rückseiten)
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) {
    const v = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).multiplyScalar(0.4).add(new THREE.Vector3(0, 1, 0)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

/** Unregelmäßiger Umriss (Kreis mit Störung), flach in XZ */
function blobGeometry(p: Puddle, scale: number, y: number, seg = 28) {
  const pos: number[] = [p.x, y, p.z];
  const idx: number[] = [];
  const ph = [rnd(p.seed, 1) * 6.28, rnd(p.seed, 2) * 6.28, rnd(p.seed, 3) * 6.28];
  const c = Math.cos(p.rot),
    s = Math.sin(p.rot);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const k = 1 + 0.22 * Math.sin(a * 2 + ph[0]) + 0.13 * Math.sin(a * 3 + ph[1]) + 0.08 * Math.sin(a * 5 + ph[2]);
    const lx = Math.cos(a) * p.r * p.sx * k * scale,
      lz = Math.sin(a) * p.r * k * scale;
    pos.push(p.x + lx * c - lz * s, y, p.z + lx * s + lz * c);
    idx.push(0, 1 + ((i + 1) % seg), 1 + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

/** Schneekeil an der Wand: Höhe fällt nach außen ab, Enden laufen aus, leichte Wellen */
function driftGeometry(d: Drift) {
  const len = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
  const dx = (d.b[0] - d.a[0]) / len,
    dz = (d.b[1] - d.a[1]) / len;
  const nu = Math.max(8, Math.round(len / 0.22)),
    nv = 9;
  const pos: number[] = [],
    idx: number[] = [];
  for (let i = 0; i <= nu; i++) {
    const u = i / nu;
    const taper = Math.sin(Math.PI * u) ** 0.6;
    const s = d.seed % 7;
    const wav = 1 + 0.15 * Math.sin(u * 9 + s);
    // unregelmäßiger Auslauf statt gerader Kante
    const spill = 1 + 0.16 * Math.sin(u * len * 2.1 + s) + 0.1 * Math.sin(u * len * 5.3 + s * 2);
    for (let j = 0; j <= nv; j++) {
      const v = j / nv;
      const lump = 0.03 * Math.sin(u * len * 7 + v * 9 + s) * Math.sin(v * 13 + s) * (1 - v);
      const h = Math.max(0, d.h * taper * (wav * (1 - v) ** 1.7 + lump));
      const depth = d.d * (0.6 + 0.4 * taper) * spill;
      // 2 cm in die Wand hinein beginnen (keine Lücke am Wandfuß)
      const off = -0.02 + depth * v;
      pos.push(d.a[0] + dx * u * len + d.n[0] * off, d.y + h + (j === nv ? -0.01 : 0.004), d.a[1] + dz * u * len + d.n[1] * off);
    }
  }
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j,
        b = a + nv + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Dreiecksreihenfolge kann je nach Kantenrichtung nach unten zeigen → Normalen nach oben ausrichten
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  let flip = false;
  for (let i = 0; i < n.count; i++) if (n.getY(i) < -0.01) flip = true;
  if (flip) {
    const ix = g.getIndex()!;
    for (let i = 0; i < ix.count; i += 3) {
      const t = ix.getX(i + 1);
      ix.setX(i + 1, ix.getX(i + 2));
      ix.setX(i + 2, t);
    }
    g.computeVertexNormals();
  }
  return snowAttributes(g);
}

/** Kleinkram-Formen, je mit Fuß auf y = 0 und Farbe aus der Instanzfarbe */
function litterGeometry(kind: LitterKind): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  switch (kind) {
    case 'paper': {
      // Blatt mit Knick: zwei Dreiecke je Hälfte, Mittelfalz leicht angehoben, Ecken aufgebogen
      const w = 0.21,
        d = 0.28;
      const v = [
        [-w / 2, 0.012, -d / 2], [0, 0.004, -d / 2], [w / 2, 0.016, -d / 2],
        [-w / 2, 0.002, 0], [0, 0.014, 0], [w / 2, 0.003, 0],
        [-w / 2, 0.006, d / 2], [0, 0.003, d / 2], [w / 2, 0.02, d / 2],
      ];
      const idx = [0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5, 3, 6, 4, 4, 6, 7, 4, 7, 5, 5, 7, 8];
      g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
      g.setIndex(idx);
      g = g.toNonIndexed();
      break;
    }
    case 'ball': {
      g = new THREE.IcosahedronGeometry(0.04, 0);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const f = 0.75 + ((hash32(Math.round(p.getX(i) * 1000), Math.round(p.getY(i) * 1000), Math.round(p.getZ(i) * 1000)) % 100) / 100) * 0.5;
        p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.85, p.getZ(i) * f);
      }
      g.translate(0, 0.032, 0);
      break;
    }
    case 'leaf': {
      // Rautenblatt mit hochgebogenen Spitzen
      const v = [[0, 0.01, -0.08], [-0.045, 0.002, 0], [0, 0.004, 0], [0.045, 0.002, 0], [0, 0.012, 0.08]];
      g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
      g.setIndex([0, 1, 2, 0, 2, 3, 1, 4, 2, 2, 4, 3]);
      g = g.toNonIndexed();
      break;
    }
    case 'stone': {
      g = new THREE.DodecahedronGeometry(0.04, 0);
      g.scale(1, 0.55, 0.8);
      g.translate(0, 0.012, 0);
      break;
    }
    case 'can': {
      // liegende Dose, leicht eingedrückt
      g = new THREE.CylinderGeometry(0.033, 0.033, 0.12, 10, 1);
      g.rotateZ(Math.PI / 2);
      g.scale(1, 0.85, 1);
      g.translate(0, 0.028, 0);
      break;
    }
  }
  g.computeVertexNormals();
  return g;
}

export interface GroundStats {
  grass: number;
  puddles: number;
  drifts: number;
  litter: number;
}

export function buildGround(map: MapDef, detail: number) {
  const plan = planGround(map, detail);
  const group = new THREE.Group();
  group.name = 'ground';
  const disposables: { dispose(): void }[] = [];
  const animate: ((t: number) => void)[] = [];
  const st = STYLES[map.theme];

  if (plan.grass.length) {
    const geo = tuftGeometry(new THREE.Color(st.base), new THREE.Color(st.tip));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
    const time = { value: 0 };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uWind = time;
      sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 ip = instanceMatrix[3].xyz;
        #else
          vec3 ip = vec3(0.0);
        #endif
        float sway = sin(uWind * 1.6 + ip.x * 0.7 + ip.z * 0.45) + 0.4 * sin(uWind * 3.1 + ip.z * 1.3);
        transformed.xz += vec2(0.07, 0.04) * sway * transformed.y * transformed.y;`,
      );
    };
    mat.customProgramCacheKey = () => 'grass-wind';
    const im = new THREE.InstancedMesh(geo, mat, plan.grass.length);
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      c = new THREE.Color();
    plan.grass.forEach((g, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), g.rot);
      const w = 0.8 + g.shade * 0.6;
      m.compose(new THREE.Vector3(g.x, g.y, g.z), q, new THREE.Vector3(w * g.h * 1.6, g.h, w * g.h * 1.6));
      im.setMatrixAt(i, m);
      im.setColorAt(i, c.setScalar(0.75 + g.shade * 0.4));
    });
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.receiveShadow = true;
    im.castShadow = false;
    im.name = 'grass';
    im.userData.dynamic = true;
    group.add(im);
    disposables.push(geo, mat);
    animate.push((t) => (time.value = t));
  }

  if (plan.puddles.length) {
    const wet = mergeGeometries(plan.puddles.map((p) => blobGeometry(p, 1.35, p.y + 0.008)));
    const water = mergeGeometries(plan.puddles.map((p) => blobGeometry(p, 1, p.y + 0.012)));
    // Nasser Rand: dunkler, halbtransparenter Saum; Wasser: fast glatt, spiegelt Himmel und Lichter
    const wetMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.5, transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const night = map.theme === 'neon';
    // Nachts: schwacher Abglanz des Himmels plus ein Hauch Neon-Dunst, damit die Pfütze nicht wie ein Loch wirkt
    // Die Umgebungs-Spiegelung zeigt nur den Himmel, nicht die Straße: bei flachem Blick wurde daraus eine
    // gleichmäßig farbige Fläche. Deshalb: dunkles, teils durchsichtiges Wasser (Boden scheint durch), wenig
    // Himmelsspiegelung – Glanzpunkte kommen von Sonne und Lampen.
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x07080a,
      roughness: night ? 0.12 : 0.06,
      metalness: 0,
      envMapIntensity: night ? 0.07 : 0.45,
      transparent: true,
      opacity: night ? 0.72 : 0.6,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    for (const [g, mm, name] of [
      [wet, wetMat, 'puddleWet'],
      [water, waterMat, 'puddles'],
    ] as const) {
      const mesh = new THREE.Mesh(g, mm);
      mesh.name = name;
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      // envMapIntensity wirkt nur mit eigener envMap (bei scene.environment gilt scene.environmentIntensity):
      // Umgebung beim ersten Zeichnen übernehmen, damit nächtliche Pfützen nicht hell spiegeln
      mesh.onBeforeRender = (_r, scene) => {
        if (!mm.envMap && scene.environment?.isTexture) {
          mm.envMap = scene.environment;
          mm.needsUpdate = true;
        }
      };
      group.add(mesh);
      disposables.push(g, mm);
    }
  }

  if (plan.drifts.length) {
    const g = mergeGeometries(plan.drifts.map(driftGeometry));
    // gleiches Material wie der Boden (geteilt): die Verwehung geht ohne Farbkante in den Schnee über
    const mesh = new THREE.Mesh(g, surfaceMaterial('snow', detail >= 1 ? 'high' : 'low'));
    mesh.name = 'snowDrifts';
    mesh.receiveShadow = true;
    group.add(mesh);
    disposables.push(g);
  }
  if (plan.litter.length) {
    const kinds = [...new Set(plan.litter.map((l) => l.kind))];
    const leafCols = st.leaf.map((c) => new THREE.Color(c));
    const paperCols = [new THREE.Color(0.56, 0.54, 0.49), new THREE.Color(0.46, 0.45, 0.42), new THREE.Color(0.44, 0.33, 0.21), new THREE.Color(0.6, 0.57, 0.48)];
    const canCols = [0xb3261e, 0x2a5db0, 0xc8ccd0, 0x2f8a3a, 0xd9a21b].map((c) => new THREE.Color(c));
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      c = new THREE.Color(),
      up = new THREE.Vector3(0, 1, 0);
    for (const kind of kinds) {
      const list = plan.litter.filter((l) => l.kind === kind);
      const geo = litterGeometry(kind);
      const mat =
        kind === 'can'
          ? new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.7 })
          : new THREE.MeshStandardMaterial({ roughness: kind === 'stone' ? 0.9 : 0.85, side: kind === 'paper' || kind === 'leaf' ? THREE.DoubleSide : THREE.FrontSide, flatShading: kind === 'stone' || kind === 'ball' });
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((l, i) => {
        q.setFromAxisAngle(up, l.rot);
        const sc = kind === 'stone' ? l.s * 1.15 : l.s;
        m.compose(new THREE.Vector3(l.x, l.y, l.z), q, new THREE.Vector3(sc, sc, sc));
        im.setMatrixAt(i, m);
        // Papier: verschmutztes Weiß, Zeitungsgrau oder Karton – nie reines Weiß (leuchtete sonst in der Sonne)
        if (kind === 'paper' || kind === 'ball') c.copy(paperCols[Math.floor(l.shade * paperCols.length) % paperCols.length]).multiplyScalar(0.8 + ((l.shade * 5) % 1) * 0.25);
        else if (kind === 'leaf') c.copy(leafCols[Math.floor(l.shade * leafCols.length) % leafCols.length]).multiplyScalar(0.8 + (l.shade * 7) % 0.4);
        else if (kind === 'can') c.copy(canCols[Math.floor(l.shade * canCols.length) % canCols.length]);
        else c.setRGB(0.42, 0.4, 0.37).multiplyScalar(0.75 + l.shade * 0.5);
        im.setColorAt(i, c);
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.receiveShadow = true;
      im.castShadow = false;
      im.name = 'litter_' + kind;
      group.add(im);
      disposables.push(geo, mat);
    }
  }
  const stats: GroundStats = { grass: plan.grass.length, puddles: plan.puddles.length, drifts: plan.drifts.length, litter: plan.litter.length };
  return { group, disposables, animate, stats };
}
