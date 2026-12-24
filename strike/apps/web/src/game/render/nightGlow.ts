import * as THREE from 'three';
import { STEADY_GLOW } from './blending';
import { hash32, type Brush, type MapDef } from '@strike/shared';
import { Solids, type FacadeBox, type FacadeHalo, type SignQuad } from './facades';

/**
 * Nacht-Atmosphäre (nur Optik, keine Kollision, keine Lichtquellen):
 * - farbige Lichtpfützen auf dem Boden unter Neonschildern, Leuchtschildern, Laternen, Punktlichtern,
 *   Türlampen und tief hängenden Lichtbändern – wie Licht auf nassem Asphalt, fleckig statt gleichmäßig;
 * - Lichthof auf der Wand hinter den Neonschildern.
 * Alles in einem Mesh mit additiver Mischung (ein Draw Call), Nebel dämpft entfernte Flecken.
 * Die Planung (`planGlow`) ist eine reine Funktion der Map-Daten und damit testbar.
 */

export interface GlowQuad {
  /** Mitte, halbe Achse u und v (Weltkoordinaten) */
  c: [number, number, number];
  u: [number, number, number];
  v: [number, number, number];
  color: [number, number, number];
  kind: 'pool' | 'halo';
  /** siehe FacadeHalo */
  lamp?: number;
  line?: boolean;
  /** Bodenflecken: nur diese Stücke werden gezeichnet (Boden vorhanden, von der Lampe aus erreichbar) */
  parts?: GlowPart[];
}

/** Stück eines Bodenflecks in dessen Achsen (−1 … 1), Höhe und Helligkeit an den Ecken (−−, +−, ++, −+) */
export interface GlowPart {
  a0: number;
  b0: number;
  a1: number;
  b1: number;
  y: number;
  k: [number, number, number, number];
}

const LIFT = 0.025;
/** So viel höher oder tiefer (Bordstein, Stufe) darf der Boden liegen; darunter hört der Fleck auf. */
const STEP = 0.3;

/**
 * Schneidet einen Bodenfleck auf den Boden zu, den das Licht erreicht. Ohne das ragt er als leuchtende Scheibe über
 * Galeriekanten und Treppenlöcher hinaus und scheint durch Wände in den Nachbarraum.
 */
function clipPool(W: Solids, L: Solids, solids: readonly Brush[], q: GlowQuad, from: [number, number, number]): GlowPart[] {
  const ra = Math.hypot(q.u[0], q.u[2]),
    rb = Math.hypot(q.v[0], q.v[2]);
  const y0 = q.c[1] - LIFT;
  const at = (a: number, b: number): [number, number] => [q.c[0] + q.u[0] * a + q.v[0] * b, q.c[2] + q.u[2] * a + q.v[2] * b];
  // Schnittlinien: gleichmäßig, dazu alle Kanten von Böden und Wänden (nur wenn der Fleck an den Achsen liegt)
  const cutsA = new Set<number>(),
    cutsB = new Set<number>();
  const grid = (cuts: Set<number>, r: number, step: number) => {
    const n = Math.max(2, Math.ceil((2 * r) / step));
    for (let i = 0; i <= n; i++) cuts.add(-1 + (2 * i) / n);
  };
  const ux = Math.abs(q.u[0]) > 1e-4,
    uz = Math.abs(q.u[2]) > 1e-4;
  const straight = ux !== uz;
  grid(cutsA, ra, straight ? 0.6 : 0.25);
  grid(cutsB, rb, straight ? 0.6 : 0.25);
  if (straight) {
    const ex = ux ? ra : rb,
      ez = ux ? rb : ra;
    for (const s of solids) {
      if (s.max.x < q.c[0] - ex || s.min.x > q.c[0] + ex || s.max.z < q.c[2] - ez || s.min.z > q.c[2] + ez || s.max.y < y0 - STEP || s.min.y > y0 + 2) continue;
      for (const x of [s.min.x, s.max.x]) (ux ? cutsA : cutsB).add((x - q.c[0]) / (ux ? q.u[0] : q.v[0]));
      for (const z of [s.min.z, s.max.z]) (ux ? cutsB : cutsA).add((z - q.c[2]) / (ux ? q.v[2] : q.u[2]));
    }
  }
  const sorted = (cuts: Set<number>, r: number) => {
    const l = [...cuts].filter((v) => v > -1 && v < 1).sort((x, y) => x - y);
    const o = [-1];
    for (const v of l) if ((v - o[o.length - 1]) * r > 0.012) o.push(v);
    o.push(1);
    return o;
  };
  const A = sorted(cutsA, ra),
    B = sorted(cutsB, rb);
  // Sicht von der Lampe in Augenhöhe: Wände halten das Licht auf, Kisten und Geländer nicht
  const eye = y0 + Math.min(1.9, Math.max(0.4, from[1] - y0 - 0.1));
  const seen = (x: number, z: number) => {
    const dx = x - from[0],
      dz = z - from[2],
      n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.12));
    for (let i = 1; i <= n; i++) if (L.solid(from[0] + (dx * i) / n, eye, from[2] + (dz * i) / n)) return 0;
    return 1;
  };
  const rows: (GlowPart | null)[][] = [];
  for (let j = 0; j + 1 < B.length; j++) {
    const row: (GlowPart | null)[] = [];
    for (let i = 0; i + 1 < A.length; i++) {
      const [a0, a1, b0, b1] = [A[i], A[i + 1], B[j], B[j + 1]];
      const am = (a0 + a1) / 2,
        bm = (b0 + b1) / 2;
      row.push(null);
      // die Ecken des Rechtecks sind ohnehin schwarz (runder Fleck)
      if (Math.hypot(Math.max(0, Math.abs(am) - (a1 - a0) / 2), Math.max(0, Math.abs(bm) - (b1 - b0) / 2)) >= 1) continue;
      const [x, z] = at(am, bm);
      const g = W.ground(x, z, y0 + STEP),
        y = Number.isFinite(g) ? g : 0;
      if (Math.abs(y - y0) > STEP || W.solid(x, y + 0.06, z)) continue;
      // Sicht an den Ecken, knapp innerhalb des Stücks gemessen (sonst auf der Wandfläche mehrdeutig)
      const ia = Math.min(0.04 / ra, (a1 - a0) / 3),
        ib = Math.min(0.04 / rb, (b1 - b0) / 3);
      const k = [
        [a0 + ia, b0 + ib],
        [a1 - ia, b0 + ib],
        [a1 - ia, b1 - ib],
        [a0 + ia, b1 - ib],
      ].map(([a, b]) => seen(...at(a, b))) as GlowPart['k'];
      if (k.some((v) => v > 0)) row[i] = { a0, b0, a1, b1, y: y + LIFT, k };
    }
    rows.push(row);
  }
  // gleichmäßig beleuchtete Stücke zu großen Rechtecken zusammenfassen
  const full = (p: GlowPart | null, y: number) => p !== null && p.y === y && p.k.every((v) => v === 1);
  const out: GlowPart[] = [];
  for (let j = 0; j < rows.length; j++)
    for (let i = 0; i < rows[j].length; i++) {
      const p = rows[j][i];
      if (!p) continue;
      if (!full(p, p.y)) {
        out.push(p);
        continue;
      }
      let i1 = i;
      while (i1 + 1 < rows[j].length && full(rows[j][i1 + 1], p.y)) i1++;
      let j1 = j;
      while (j1 + 1 < rows.length && rows[j1 + 1].slice(i, i1 + 1).every((c) => full(c, p.y))) j1++;
      out.push({ ...p, a1: rows[j][i1]!.a1, b1: rows[j1][i]!.b1 });
      for (let n = j; n <= j1; n++) rows[n].fill(null, i, i1 + 1);
    }
  return out;
}

const rgb = (hex: number, k: number): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r * k, c.g * k, c.b * k];
};

/** Farben der Leuchtschilder (Schild-Atlas „neon“) im Wechsel */
const SIGN_TINT = [0xff2fa0, 0x29e6ff, 0xffb02e, 0x7cff6b];

/** Außennormale eines Fassaden-Bauteils aus der Seite, die an der Wand liegt (0..5 = +x,-x,+y,-y,+z,-z). */
function outward(back: number): [number, number] | null {
  switch (back) {
    case 0:
      return [-1, 0];
    case 1:
      return [1, 0];
    case 4:
      return [0, -1];
    case 5:
      return [0, 1];
    default:
      return null;
  }
}

export function planGlow(map: MapDef, facade: { boxes: readonly FacadeBox[]; signs: readonly SignQuad[]; halos?: readonly FacadeHalo[] }, night = true): GlowQuad[] {
  const out: GlowQuad[] = [];
  // Lichthöfe der Innenwand-Leuchten (auch auf Tag-Maps: Hallen, Unterführungen)
  for (const h of facade.halos ?? []) out.push({ c: h.c, u: h.u, v: h.v, color: [h.color[0], h.color[1], h.color[2]], kind: 'halo', lamp: h.lamp, line: h.line });
  if (!night) return out;
  const solids = map.brushes.filter((b) => !b.noCollide && b.max.x - b.min.x > 1e-3 && b.max.y - b.min.y > 1e-3 && b.max.z - b.min.z > 1e-3);
  const W = new Solids(map, solids),
    L = new Solids({ ...map, ramps: [] }, solids);
  const groundAt = (x: number, z: number, y: number) => {
    const g = W.ground(x, z, y);
    return Number.isFinite(g) ? g : 0;
  };
  /** Bodenhöhe des Flecks: die häufigste in seiner Fläche, sonst läge er oben auf Möbeln, die gerade in der Mitte stehen */
  const level = (x: number, z: number, y: number, r: number) => {
    const n = new Map<number, number>();
    for (let i = -4; i <= 4; i++)
      for (let j = -4; j <= 4; j++) {
        if (i * i + j * j > 16) continue;
        const h = Math.round(groundAt(x + (i * r) / 5, z + (j * r) / 5, y) * 1000) / 1000;
        n.set(h, (n.get(h) ?? 0) + 1);
      }
    const mid = Math.round(groundAt(x, z, y) * 1000) / 1000;
    let best = mid;
    for (const [h, k] of n) if (k > (n.get(best) ?? 0) || (k === n.get(best) && h !== mid && h < best && best !== mid)) best = h;
    return best;
  };
  /** Bodenfleck: Ellipse mit Halbachsen ra (entlang n) und rb (quer); `reach` = Abstand der Mitte von der Lampe */
  const pool = (x: number, z: number, yFrom: number, n: [number, number], ra: number, rb: number, color: [number, number, number], reach = 0) => {
    if (!W.inBounds(x, z)) return;
    const y = level(x, z, yFrom, Math.min(ra, rb)) + LIFT;
    const q: GlowQuad = { c: [x, y, z], u: [n[0] * ra, 0, n[1] * ra], v: [-n[1] * rb, 0, n[0] * rb], color, kind: 'pool' };
    const back = Math.max(0, reach - 0.15);
    q.parts = clipPool(W, L, solids, q, [x - n[0] * back, yFrom, z - n[1] * back]);
    if (q.parts.length) out.push(q);
  };

  // Neonschilder (Deko): Fleck davor auf dem Boden, Lichthof auf der Wand dahinter
  for (const d of map.decor) {
    if (d.kind === 'neon_sign') {
      const yaw = d.yaw ?? 0;
      const n: [number, number] = [Math.sin(yaw), Math.cos(yaw)];
      const w = d.size?.x || 3,
        h = d.size?.y || 1;
      const col = d.color ?? 0xff3ea8;
      const reach = Math.min(5, 1.6 + d.pos.y * 0.35);
      pool(d.pos.x + n[0] * reach, d.pos.z + n[1] * reach, d.pos.y - 0.5, n, reach + 0.6, w * 0.55 + 1.4, rgb(col, 0.55), reach);
      out.push({
        c: [d.pos.x - n[0] * 0.015, d.pos.y, d.pos.z - n[1] * 0.015],
        u: [n[1] * (w * 1.15), 0, -n[0] * (w * 1.15)],
        v: [0, h * 1.9, 0],
        color: rgb(col, 0.32),
        kind: 'halo',
      });
    } else if (d.kind === 'lantern') {
      const r = 1.9;
      pool(d.pos.x, d.pos.z, d.pos.y - 0.3, [1, 0], r, r, rgb(d.color ?? 0xff4a3a, 0.45));
    }
  }
  // Punktlichter: runder Fleck darunter, Größe nach Reichweite
  for (const l of map.lights) {
    const r = Math.min(6, l.distance * 0.38);
    pool(l.pos.x, l.pos.z, l.pos.y - 0.2, [1, 0], r, r, rgb(l.color, Math.min(0.36, 0.045 * l.intensity)));
  }
  // Leuchtschilder über Läden
  for (const s of facade.signs) {
    if (!s.lit) continue;
    const n: [number, number] = [s.n[0], s.n[2]];
    const halfW = Math.hypot(s.u[0], s.u[2]);
    const reach = 1.8;
    pool(s.c[0] + n[0] * reach, s.c[2] + n[1] * reach, s.c[1] - 0.5, n, reach + 0.4, halfW + 1.1, rgb(SIGN_TINT[s.cell % SIGN_TINT.length], 0.4), reach);
  }
  // Türlampen und tief hängende Lichtbänder
  for (const b of facade.boxes) {
    if (b.mat !== 'lit') continue;
    const n = outward(b.back);
    if (!n) continue;
    const cx = (b.min[0] + b.max[0]) / 2,
      cz = (b.min[2] + b.max[2]) / 2;
    const hgt = b.min[1] - b.ground;
    const col: [number, number, number] = [b.color[0], b.color[1], b.color[2]];
    if (b.kind === 'door') {
      const r = 1.7;
      pool(cx + n[0] * 1.2, cz + n[1] * 1.2, b.min[1], n, r, r * 1.1, [col[0] * 0.13, col[1] * 0.11, col[2] * 0.08], 1.2);
    } else if (b.kind === 'led' && hgt < 3.4) {
      const len = Math.abs(n[0]) > 0 ? b.max[2] - b.min[2] : b.max[0] - b.min[0];
      if (len < 1) continue;
      const reach = 1.1;
      pool(cx + n[0] * reach, cz + n[1] * reach, b.min[1], n, reach + 0.3, len / 2 + 0.5, [col[0] * 0.16, col[1] * 0.16, col[2] * 0.16], reach);
    }
  }
  // deterministische leichte Streuung der Helligkeit (Fleck für Fleck)
  for (let i = 0; i < out.length; i++) {
    const k = 0.85 + (hash32(i, Math.round(out[i].c[0] * 10), Math.round(out[i].c[2] * 10)) % 30) / 100;
    out[i].color = [out[i].color[0] * k, out[i].color[1] * k, out[i].color[2] * k];
  }
  return out;
}

function glowTexture() {
  const N = 128;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const dx = (x + 0.5) / N - 0.5,
        dy = (y + 0.5) / N - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      const f = Math.pow(1 - r * r, 2.2);
      const v = Math.round(f * 255);
      const i = (y * N + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Ein Mesh für alle Flecken; Bodenflecken bekommen in Weltkoordinaten eine fleckige „Nässe“-Struktur. */
export function buildGlow(quads: readonly GlowQuad[]): THREE.Mesh | null {
  if (!quads.length) return null;
  const pos: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    wet: number[] = [],
    idx: number[] = [];
  const whole: GlowPart = { a0: -1, b0: -1, a1: 1, b1: 1, y: 0, k: [1, 1, 1, 1] };
  for (const q of quads)
    for (const p of q.parts ?? [whole]) {
      const base = pos.length / 3;
      const corners: [number, number][] = [
        [p.a0, p.b0],
        [p.a1, p.b0],
        [p.a1, p.b1],
        [p.a0, p.b1],
      ];
      corners.forEach(([a, b], i) => {
        pos.push(q.c[0] + q.u[0] * a + q.v[0] * b, q.parts ? p.y : q.c[1] + q.u[1] * a + q.v[1] * b, q.c[2] + q.u[2] * a + q.v[2] * b);
        uv.push((a + 1) / 2, (b + 1) / 2);
        col.push(q.color[0] * p.k[i], q.color[1] * p.k[i], q.color[2] * p.k[i]);
        // > 0 Bodenfleck, 0 runder Lichthof, < 0 Licht einer Wandleuchte (−1 − Höhe) bzw. Lichtleiste (−4 − Höhe)
        wet.push(q.kind === 'pool' ? 1 : q.lamp === undefined ? 0 : (q.line ? -4 : -1) - q.lamp);
      });
      // Bodenflecken nach oben sichtbar, Lichthöfe zur Wand-Außenseite (Reihenfolge so, dass die Vorderseite stimmt)
      idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wet', new THREE.Float32BufferAttribute(wet, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new THREE.MeshBasicMaterial({
    name: 'nightGlow',
    map: glowTexture(),
    vertexColors: true,
    transparent: true,
    ...STEADY_GLOW,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float wet;\nvarying float vWet;\nvarying vec3 vGPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWet = wet;\nvGPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vWet; varying vec3 vGPos;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 x) { vec2 i = floor(x); vec2 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y); }`,
      )
      .replace(
        '#include <map_fragment>',
        `if (vWet < -0.001) {
  // Abstand zur Leuchte: darüber eng, darunter weit; an der Leiste nur in der Höhe
  bool strip = vWet < -2.5;
  float h0 = -vWet - (strip ? 4.0 : 1.0);
  vec2 p = vMapUv * 2.0 - 1.0;
  float dv = p.y > h0 ? (p.y - h0) / (1.0 - h0) : (h0 - p.y) / (1.0 + h0);
  float r = min(1.0, strip ? dv : length(vec2(p.x, dv)));
  float f = (1.0 / (1.0 + 7.0 * r * r) - 0.125) / 0.875;
  if (strip) f *= smoothstep(1.0, 0.9, abs(p.x));
  diffuseColor.rgb *= f;
} else {
#include <map_fragment>
}
float gWet = 0.35 + 0.65 * smoothstep(0.3, 0.75, gNoise(vGPos.xz * 0.55) * 0.65 + gNoise(vGPos.xz * 2.1 + 5.0) * 0.35);
diffuseColor.rgb *= mix(1.0, gWet, max(vWet, 0.0));`,
      )
      // additiv: Nebel dämpft statt einzufärben
      .replace(
        '#include <fog_fragment>',
        `#ifdef USE_FOG
#ifdef FOG_EXP2
  gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
#else
  gl_FragColor.rgb *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
#endif
#endif`,
      );
  };
  m.customProgramCacheKey = () => 'nightGlow2';
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'nightGlow';
  mesh.renderOrder = 3;
  mesh.matrixAutoUpdate = false;
  mesh.userData.noShadow = true;
  return mesh;
}
