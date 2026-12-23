import * as THREE from 'three';
import { hash32, type MapDef } from '@strike/shared';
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
  const W = new Solids(map, solids);
  const groundAt = (x: number, z: number, y: number) => {
    const g = W.ground(x, z, y);
    return Number.isFinite(g) ? g : 0;
  };
  /** Bodenfleck: Ellipse mit Halbachsen ra (entlang n) und rb (quer) */
  const pool = (x: number, z: number, yFrom: number, n: [number, number], ra: number, rb: number, color: [number, number, number]) => {
    if (!W.inBounds(x, z)) return;
    const y = groundAt(x, z, yFrom) + 0.025;
    out.push({ c: [x, y, z], u: [n[0] * ra, 0, n[1] * ra], v: [-n[1] * rb, 0, n[0] * rb], color, kind: 'pool' });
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
      pool(d.pos.x + n[0] * reach, d.pos.z + n[1] * reach, d.pos.y - 0.5, n, reach + 0.6, w * 0.55 + 1.4, rgb(col, 0.55));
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
    pool(s.c[0] + n[0] * reach, s.c[2] + n[1] * reach, s.c[1] - 0.5, n, reach + 0.4, halfW + 1.1, rgb(SIGN_TINT[s.cell % SIGN_TINT.length], 0.4));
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
      pool(cx + n[0] * 1.2, cz + n[1] * 1.2, b.min[1], n, r, r * 1.1, [col[0] * 0.13, col[1] * 0.11, col[2] * 0.08]);
    } else if (b.kind === 'led' && hgt < 3.4) {
      const len = Math.abs(n[0]) > 0 ? b.max[2] - b.min[2] : b.max[0] - b.min[0];
      if (len < 1) continue;
      const reach = 1.1;
      pool(cx + n[0] * reach, cz + n[1] * reach, b.min[1], n, reach + 0.3, len / 2 + 0.5, [col[0] * 0.16, col[1] * 0.16, col[2] * 0.16]);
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
  for (const q of quads) {
    const base = pos.length / 3;
    const corners: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (const [a, b] of corners) {
      pos.push(q.c[0] + q.u[0] * a + q.v[0] * b, q.c[1] + q.u[1] * a + q.v[1] * b, q.c[2] + q.u[2] * a + q.v[2] * b);
      uv.push((a + 1) / 2, (b + 1) / 2);
      col.push(...q.color);
      // > 0 Bodenfleck, 0 runder Lichthof, < 0 Licht einer Wandleuchte (−1 − Höhe) bzw. Lichtleiste (−4 − Höhe)
      wet.push(q.kind === 'pool' ? 1 : q.lamp === undefined ? 0 : (q.line ? -4 : -1) - q.lamp);
    }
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
    blending: THREE.AdditiveBlending,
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
