import * as THREE from 'three';
import { STEADY_GLOW } from './blending';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash32, type Brush, type MapDef, type MaterialId, type ThemeId } from '@strike/shared';
import { Solids } from './facades';
import { whiteColor } from './surfaceDetail';
import { MAT_SPECS, matScale, surfaceMaterial } from './textures';

/**
 * Umgebungs-Details, die jede Map automatisch bekommt (reine Optik, keine Kollision):
 *
 * - Kontaktschatten: dunkler Verlauf am Fuß jeder Wand, jedes Blocks, jeder Kiste – auf dem Boden und unten an der
 *   Wand. Ersetzt die fehlende Umgebungsverdeckung dort, wo SSAO nicht reicht oder abgeschaltet ist, und nimmt den
 *   „schwebenden“ Eindruck. Ein Mesh, ein Draw Call.
 * - Innenräume unter Dachplatten: Deckenträger, Lüftungskanal und Lichtpaneele mit Lichtkegel auf dem Boden.
 *   Alles liegt über Sprunghöhe (Kopf ≤ 2,4 m), damit nichts sichtbar wird, das Kugeln aufhalten müsste.
 *
 * `planDressing` ist rein und deterministisch (getestet in test/dressing.test.ts).
 */

/** Ohne Kontaktschatten: durchsichtig, leuchtend, Gitter/Zäune, Hilfsflächen */
const NO_AO = new Set<MaterialId>(['glass', 'metal_grate', 'clip', 'neon_pink', 'neon_cyan', 'neon_amber']);
const AO_STRENGTH: Record<ThemeId, number> = { desert: 0.5, ruins: 0.5, industrial: 0.55, training: 0.45, neon: 0.58, outbreak: 0.55, arctic: 0.42, garden: 0.46, harbor: 0.4, ocean: 0.5 };
/** Altstadt aus Lehm und Putz: Balkendecken aus Holz statt Stahlträgern */
const WOOD_BEAMS = new Set<ThemeId>(['desert', 'ruins']);

/** Bildkoordinaten in Metern, die Maserung läuft entlang der längsten Seite; dazu weiße Eckfarben (die Materialien der Karte erwarten sie, sonst wird die Fläche schwarz) */
export function meterUv(g: THREE.BufferGeometry, scale: number) {
  const p = g.getAttribute('position') as THREE.BufferAttribute,
    n = g.getAttribute('normal') as THREE.BufferAttribute;
  g.computeBoundingBox();
  const s = g.boundingBox!.getSize(new THREE.Vector3()).toArray(),
    long = s.indexOf(Math.max(...s));
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const a = [n.getX(i), n.getY(i), n.getZ(i)].map(Math.abs),
      c = [p.getX(i), p.getY(i), p.getZ(i)],
      face = a.indexOf(Math.max(...a));
    const [u, v] = [0, 1, 2].filter((k) => k !== face).sort((x, y) => Number(y === long) - Number(x === long));
    uv[i * 2] = c[u] / scale;
    uv[i * 2 + 1] = c[v] / scale;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  whiteColor(g);
}

export const PANEL_COLOR: Record<ThemeId, number> = {
  desert: 0xffe2b8,
  ruins: 0xffe2b8,
  industrial: 0xfff1d6,
  training: 0xf2f6ff,
  neon: 0xbfeeff,
  outbreak: 0xd8ffd0,
  arctic: 0xe8f4ff,
  garden: 0xf4fff0,
  harbor: 0xfff2e0,
  ocean: 0xffe2b4,
};

/** Höchste Lage eines Brush-Fußes, für den Kontaktschatten erzeugt werden (Dächer der Blöcke liegen höher). */
const MAX_BASE = 4.2;
/** Kopf beim Springen ≈ 1,8 m + 0,6 m – Deckeneinbauten bleiben darüber */
const HEAD_CLEAR = 2.55;

export interface AoQuad {
  /** 4 Eckpunkte (gegen den Uhrzeigersinn von oben/außen gesehen), Stärke je Ecke, UV je Ecke */
  p: [number, number, number][];
  a: [number, number, number, number];
  uv: [number, number][];
}

export interface CeilingPlan {
  /** Unterkante der Dachplatte, Boden darunter */
  y: number;
  floor: number;
  beams: { min: [number, number, number]; max: [number, number, number] }[];
  ducts: { a: [number, number, number]; b: [number, number, number]; r: number }[];
  panels: { c: [number, number, number]; along: 'x' | 'z' }[];
}

export interface DressingPlan {
  ao: AoQuad[];
  ceilings: CeilingPlan[];
}

// UV-Bereiche im Verlaufs-Atlas (links: linearer Verlauf, rechts: Eckverlauf)
const LIN_U = [0.06, 0.44] as const;
const RAD_U0 = 0.5;

function aoCandidates(map: MapDef): Brush[] {
  return map.brushes.filter((b) => {
    if (b.noCollide || b.shootThrough || b.style === 'proxy' || NO_AO.has(b.mat)) return false;
    if (MAT_SPECS[b.mat]?.transparent || MAT_SPECS[b.mat]?.emissive) return false;
    const h = b.max.y - b.min.y;
    if (h < 0.25 || b.min.y > MAX_BASE) return false;
    return b.max.x - b.min.x > 0.08 && b.max.z - b.min.z > 0.08;
  });
}

export function planDressing(map: MapDef, detail = 1): DressingPlan {
  const solids = new Solids(
    map,
    map.brushes.filter((b) => !b.noCollide && b.mat !== 'clip' && b.style !== 'proxy'),
  );
  const ao: AoQuad[] = [];
  const k = AO_STRENGTH[map.theme] ?? 0.5;

  for (const b of aoCandidates(map)) {
    const h = b.max.y - b.min.y;
    const w = Math.min(0.85, Math.max(0.28, 0.2 + 0.14 * h));
    // 4 Seiten: Startpunkt, Richtung (entlang), Außennormale, Länge
    const sides: { x0: number; z0: number; dx: number; dz: number; nx: number; nz: number; len: number }[] = [
      { x0: b.min.x, z0: b.min.z, dx: 1, dz: 0, nx: 0, nz: -1, len: b.max.x - b.min.x },
      { x0: b.max.x, z0: b.min.z, dx: 0, dz: 1, nx: 1, nz: 0, len: b.max.z - b.min.z },
      { x0: b.max.x, z0: b.max.z, dx: -1, dz: 0, nx: 0, nz: 1, len: b.max.x - b.min.x },
      { x0: b.min.x, z0: b.max.z, dx: 0, dz: -1, nx: -1, nz: 0, len: b.max.z - b.min.z },
    ];
    // Bodenhöhe je Seitenende (für die Eckstücke): -Infinity = kein Streifen
    const endY: number[][] = sides.map(() => [-Infinity, -Infinity]);
    sides.forEach((s, si) => {
      const n = Math.max(1, Math.ceil(s.len / 2.5));
      const step = s.len / n;
      for (let i = 0; i < n; i++) {
        const u0 = i * step,
          u1 = (i + 1) * step;
        const mu = (u0 + u1) / 2;
        const ox = s.x0 + s.dx * mu + s.nx * 0.25,
          oz = s.z0 + s.dz * mu + s.nz * 0.25;
        let g = solids.ground(ox, oz, b.min.y + 0.45);
        if (!Number.isFinite(g)) {
          if (b.min.y > 0.05 || !solids.inBounds(ox, oz)) continue;
          g = 0;
        }
        // Körper endet über dem Boden (Brüstung, Vordach, Galerie): kein Schatten auf der Straße darunter
        if (b.min.y - g > 0.3) continue;
        // vergraben, oder direkt angrenzender Körper (Wand an Wand) → nichts zu sehen
        if (b.max.y - g < 0.2 || solids.solid(ox, g + 0.3, oz) || solids.solid(ox, g + 1.2, oz)) continue;
        const y = g + 0.012;
        const ax = s.x0 + s.dx * u0,
          az = s.z0 + s.dz * u0,
          bx = s.x0 + s.dx * u1,
          bz = s.z0 + s.dz * u1;
        // Boden: am Fuß dunkel, nach außen auslaufend
        ao.push({
          p: [
            [ax, y, az],
            [ax + s.nx * w, y, az + s.nz * w],
            [bx + s.nx * w, y, bz + s.nz * w],
            [bx, y, bz],
          ],
          a: [k, k, k, k],
          uv: [
            [LIN_U[0], 0],
            [LIN_U[0], 1],
            [LIN_U[1], 1],
            [LIN_U[1], 0],
          ],
        });
        if (i === 0) endY[si][0] = y;
        if (i === n - 1) endY[si][1] = y;
        // Wand: unten dunkler, nach oben auslaufend (nur bei Wänden/Blöcken, nicht bei flachen Kanten)
        const top = b.max.y - g;
        if (top >= 0.6) {
          const hw = Math.min(0.9, top * 0.45);
          const e = 0.008;
          ao.push({
            p: [
              [bx + s.nx * e, g, bz + s.nz * e],
              [bx + s.nx * e, g + hw, bz + s.nz * e],
              [ax + s.nx * e, g + hw, az + s.nz * e],
              [ax + s.nx * e, g, az + s.nz * e],
            ],
            a: [k * 0.7, k * 0.7, k * 0.7, k * 0.7],
            uv: [
              [LIN_U[1], 0],
              [LIN_U[1], 1],
              [LIN_U[0], 1],
              [LIN_U[0], 0],
            ],
          });
        }
      }
    });
    // Ecken: Viertelkreis-Verlauf, wenn beide angrenzenden Seiten einen Streifen auf gleicher Höhe haben
    for (let si = 0; si < 4; si++) {
      const s = sides[si],
        nxt = sides[(si + 1) % 4];
      const y = endY[si][1];
      if (!Number.isFinite(y) || Math.abs(endY[(si + 1) % 4][0] - y) > 0.01) continue;
      const cx = nxt.x0,
        cz = nxt.z0;
      ao.push({
        p: [
          [cx, y, cz],
          [cx + s.nx * w, y, cz + s.nz * w],
          [cx + s.nx * w + nxt.nx * w, y, cz + s.nz * w + nxt.nz * w],
          [cx + nxt.nx * w, y, cz + nxt.nz * w],
        ],
        a: [k, k, k, k],
        uv: [
          [RAD_U0, 0],
          [RAD_U0, 1],
          [1, 1],
          [1, 0],
        ],
      });
    }
  }

  // ---------------------------------------------------------------- Innenräume unter Dachplatten
  const ceilings: CeilingPlan[] = [];
  if (detail > 0.2)
    for (const r of map.brushes) {
      const th = r.max.y - r.min.y;
      const wx = r.max.x - r.min.x,
        wz = r.max.z - r.min.z;
      if (r.noCollide || r.style === 'proxy' || Math.abs(th - 0.6) > 0.05 || r.min.y < 2.8 || wx * wz < 12 || Math.min(wx, wz) < 3) continue;
      const cx = (r.min.x + r.max.x) / 2,
        cz = (r.min.z + r.max.z) / 2;
      let floor = solids.ground(cx, cz, r.min.y - 1);
      if (!Number.isFinite(floor)) floor = 0;
      const H = r.min.y - floor;
      if (H < 2.9) continue;
      const open = (x: number, z: number) => !solids.solid(x, r.min.y - 0.3, z) && !solids.solid(x, floor + 1.2, z);
      const plan: CeilingPlan = { y: r.min.y, floor, beams: [], ducts: [], panels: [] };
      const alongX = wx >= wz; // Längsrichtung
      const longLen = alongX ? wx : wz;
      const shortLen = alongX ? wz : wx;
      // Querträger alle ~3,2 m (nur wenn die Decke hoch genug ist)
      const beamH = 0.22;
      const smooth = map.floors.some((f) => f.smooth && Math.abs(f.y - floor) < 0.2 && cx > f.x0 && cx < f.x1 && cz > f.z0 && cz < f.z1);
      if (!smooth && r.min.y - beamH - floor >= HEAD_CLEAR + 0.3) {
        const nb = Math.max(1, Math.floor(longLen / 3.2));
        for (let i = 1; i <= nb; i++) {
          const t = (alongX ? r.min.x : r.min.z) + (longLen * i) / (nb + 1);
          const mx = alongX ? t : cx,
            mz = alongX ? cz : t;
          if (!open(mx, mz)) continue;
          plan.beams.push(
            alongX
              ? { min: [t - 0.08, r.min.y - beamH, r.min.z], max: [t + 0.08, r.min.y, r.max.z] }
              : { min: [r.min.x, r.min.y - beamH, t - 0.08], max: [r.max.x, r.min.y, t + 0.08] },
          );
        }
      }
      // Lüftungskanal in Längsrichtung, seitlich versetzt
      const dr = 0.2;
      if (!smooth && r.min.y - 0.12 - 2 * dr - floor >= HEAD_CLEAR + 0.25 && shortLen >= 4) {
        const off = (alongX ? r.min.z : r.min.x) + shortLen * (hash32(Math.round(cx * 10), Math.round(cz * 10)) % 2 ? 0.28 : 0.72);
        const y = r.min.y - 0.12 - dr;
        const inset = 0.6;
        const a: [number, number, number] = alongX ? [r.min.x + inset, y, off] : [off, y, r.min.z + inset];
        const bb: [number, number, number] = alongX ? [r.max.x - inset, y, off] : [off, y, r.max.z - inset];
        // Vor dem Wellenkasten eines Rolltors endet das Rohr
        const k = alongX ? 0 : 2,
          mid = (a[k] + bb[k]) / 2;
        for (const g of map.gates ?? []) {
          if (g.kind !== 'roll' || (g.axis === 'z') !== alongX || off < g.a0 - 0.7 || off > g.a1 + 0.7 || g.y1 > y + dr || g.y1 + 0.75 < y - dr) continue;
          if (g.c < mid) a[k] = Math.max(a[k], g.c + 0.95);
          else bb[k] = Math.min(bb[k], g.c - 0.95);
        }
        if (bb[k] - a[k] > 1.5 && open((a[0] + bb[0]) / 2, (a[2] + bb[2]) / 2)) plan.ducts.push({ a, b: bb, r: dr });
      }
      // Lichtpaneele im Raster (Abstand ~4,5 m), nur über freier Fläche
      const sx = Math.max(1, Math.round(wx / 4.5)),
        sz = Math.max(1, Math.round(wz / 4.5));
      for (let i = 0; i < sx; i++)
        for (let j = 0; j < sz; j++) {
          const x = r.min.x + (wx * (i + 0.5)) / sx,
            z = r.min.z + (wz * (j + 0.5)) / sz;
          if (!open(x, z)) continue;
          plan.panels.push({ c: [x, r.min.y - 0.04, z], along: alongX ? 'z' : 'x' });
        }
      if (plan.beams.length || plan.ducts.length || plan.panels.length) ceilings.push(plan);
    }
  return { ao, ceilings };
}

// ------------------------------------------------------------------ Darstellung

export interface DressingStats {
  aoQuads: number;
  ceilings: number;
  panels: number;
}

export function buildDressing(map: MapDef, textures: 'low' | 'high', detail: number) {
  const plan = planDressing(map, detail);
  const group = new THREE.Group();
  group.name = 'dressing';
  const disposables: { dispose(): void }[] = [];

  // Kontaktschatten: Verlauf im Shader berechnet, Stärke je Ecke (Vertex-Alpha)
  if (plan.ao.length) {
    const n = plan.ao.length;
    const pos = new Float32Array(n * 12),
      col = new Float32Array(n * 16),
      uv = new Float32Array(n * 8);
    const idx: number[] = [];
    plan.ao.forEach((q, i) => {
      for (let v = 0; v < 4; v++) {
        pos.set(q.p[v], i * 12 + v * 3);
        col.set([0, 0, 0, q.a[v]], i * 16 + v * 4);
        uv.set(q.uv[v], i * 8 + v * 2);
      }
      const o = i * 4;
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    // Multiplikativ abdunkeln (Ziel × (1 − Stärke × Verlauf)): unabhängig von Licht, Farbe und Tonemapping
    const mat = new THREE.ShaderMaterial({
      uniforms: { uK: { value: 1 } },
      vertexShader: `
        #include <common>
        #include <logdepthbuf_pars_vertex>
        attribute vec4 color;
        varying vec2 vUv;
        varying float vK;
        void main() {
          vUv = uv;
          vK = color.a;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <logdepthbuf_pars_fragment>
        varying vec2 vUv;
        varying float vK;
        uniform float uK;
        void main() {
          #include <logdepthbuf_fragment>
          // Verlauf analytisch: u < 0.5 linear über v (Streifen), sonst Viertelkreis um die Ecke (RAD_U0, 0)
          float d = vUv.x < ${RAD_U0.toFixed(2)} ? vUv.y : length(vec2((vUv.x - ${RAD_U0.toFixed(2)}) / ${(1 - RAD_U0).toFixed(2)}, vUv.y));
          float m = pow(max(0.0, 1.0 - d), 1.7) * vK * uK;
          // im linearen Puffer: Faktor so wählen, dass die Abdunklung nach der sRGB-Ausgabe wahrnehmbar (1 − m) ist
          gl_FragColor = vec4(vec3(pow(1.0 - m, 2.2)), 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
    });
    mat.name = 'contactShadow';
    const m = new THREE.Mesh(g, mat);
    m.name = 'contactShadows';
    m.renderOrder = 1;
    m.matrixAutoUpdate = false;
    m.userData.noShadow = true;
    group.add(m);
    disposables.push(g, mat);
  }

  // Deckeneinbauten
  const beamGeos: THREE.BufferGeometry[] = [],
    ductGeos: THREE.BufferGeometry[] = [],
    housingGeos: THREE.BufferGeometry[] = [],
    panelGeos: THREE.BufferGeometry[] = [],
    poolGeos: THREE.BufferGeometry[] = [];
  let panels = 0;
  for (const c of plan.ceilings) {
    for (const bm of c.beams) {
      const [x0, y0, z0] = bm.min,
        [x1, y1, z1] = bm.max;
      // I-Träger: Steg + unterer Flansch (Holzbalken: nur der Balken)
      beamGeos.push(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
      if (WOOD_BEAMS.has(map.theme)) continue;
      const fx = x1 - x0 < z1 - z0 ? 0.28 : x1 - x0,
        fz = x1 - x0 < z1 - z0 ? z1 - z0 : 0.28;
      beamGeos.push(new THREE.BoxGeometry(fx, 0.04, fz).translate((x0 + x1) / 2, y0 + 0.02, (z0 + z1) / 2));
    }
    for (const d of c.ducts) {
      const len = Math.hypot(d.b[0] - d.a[0], d.b[2] - d.a[2]);
      const alongX = Math.abs(d.b[0] - d.a[0]) > Math.abs(d.b[2] - d.a[2]);
      const cyl = new THREE.CylinderGeometry(d.r, d.r, len, 14, 1, true);
      cyl.rotateZ(Math.PI / 2);
      if (!alongX) cyl.rotateY(Math.PI / 2);
      cyl.translate((d.a[0] + d.b[0]) / 2, d.a[1], (d.a[2] + d.b[2]) / 2);
      ductGeos.push(cyl);
      // Rohrschellen + Abhänger alle 2 m
      const nC = Math.max(1, Math.floor(len / 2));
      for (let i = 0; i <= nC; i++) {
        const t = i / nC;
        const x = d.a[0] + (d.b[0] - d.a[0]) * t,
          z = d.a[2] + (d.b[2] - d.a[2]) * t;
        const ring = new THREE.TorusGeometry(d.r + 0.012, 0.018, 4, 14);
        if (alongX) ring.rotateY(Math.PI / 2);
        ring.translate(x, d.a[1], z);
        housingGeos.push(ring);
        housingGeos.push(new THREE.BoxGeometry(0.03, c.y - d.a[1] - d.r, 0.03).translate(x, (c.y + d.a[1] + d.r) / 2, z));
      }
    }
    for (const p of c.panels) {
      const [x, y, z] = p.c;
      const lx = p.along === 'x' ? 1.3 : 0.34,
        lz = p.along === 'x' ? 0.34 : 1.3;
      housingGeos.push(new THREE.BoxGeometry(lx + 0.08, 0.06, lz + 0.08).translate(x, y - 0.0, z));
      panelGeos.push(new THREE.PlaneGeometry(lx, lz).rotateX(Math.PI / 2).translate(x, y - 0.037, z));
      // Lichtfleck auf dem Boden
      const pl = Math.min(4.2, (c.y - c.floor) * 1.05);
      const pool = new THREE.PlaneGeometry(p.along === 'x' ? pl * 1.25 : pl, p.along === 'x' ? pl : pl * 1.25).rotateX(-Math.PI / 2);
      poolGeos.push(pool.translate(x, c.floor + 0.016, z));
      panels++;
    }
  }
  const addMerged = (geos: THREE.BufferGeometry[], mat: THREE.Material, name: string, opts: { shadow?: boolean; order?: number } = {}) => {
    if (!geos.length) return;
    const g = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)), false);
    for (const x of geos) x.dispose();
    if (!g) return;
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.castShadow = !!opts.shadow;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    if (opts.order) m.renderOrder = opts.order;
    if (!opts.shadow) m.userData.noShadow = true;
    group.add(m);
    disposables.push(g);
  };
  const beamMat = WOOD_BEAMS.has(map.theme) ? 'wood' : 'metal_dark';
  for (const g of beamGeos) meterUv(g, matScale(beamMat));
  for (const g of ductGeos) meterUv(g, matScale('metal'));
  addMerged(beamGeos, surfaceMaterial(beamMat, textures), 'ceilingBeams');
  addMerged(ductGeos, surfaceMaterial('metal', textures), 'ceilingDucts');
  const housing = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.5, metalness: 0.5 });
  disposables.push(housing);
  addMerged(housingGeos, housing, 'ceilingHousings');
  const pc = PANEL_COLOR[map.theme] ?? 0xffffff;
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: pc, emissiveIntensity: 3.2, roughness: 0.4, side: THREE.DoubleSide });
  panelMat.name = 'ceilingPanel';
  disposables.push(panelMat);
  addMerged(panelGeos, panelMat, 'ceilingPanels');
  // Lichtkegel: additiv, schwach (kein echtes Licht – das Lichtbudget bleibt für Map-Lichter)
  const poolMat = new THREE.ShaderMaterial({
    uniforms: { tint: { value: new THREE.Color(pc).multiplyScalar(map.theme === 'neon' ? 0.32 : 0.2) } },
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    // weicher runder Fleck, im Shader berechnet (keine Textur nötig)
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 tint;
      varying vec2 vUv;
      void main() {
        #include <logdepthbuf_fragment>
        float d = length((vUv - 0.5) * 2.0);
        gl_FragColor = vec4(tint * pow(max(0.0, 1.0 - d), 1.8), 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    ...STEADY_GLOW,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  poolMat.name = 'lightPool';
  disposables.push(poolMat);
  addMerged(poolGeos, poolMat, 'lightPools', { order: 1 });

  const stats: DressingStats = { aoQuads: plan.ao.length, ceilings: plan.ceilings.length, panels };
  return { group, disposables, stats };
}
