// Scheinwerfer und Rückleuchten mit Innenleben statt einfarbiger Flächen:
// Scheinwerfer = Chrom-Reflektor hinter klarem Glas, runde Projektorlinsen mit Chromring,
// LED-Tagfahrlicht als Leiste entlang Unter- und Außenkante (auch tagsüber an).
// Rückleuchten = dunkelrotes Glas, leuchtender Rahmen ("C"), LED-Lamellen innen,
// weißes Rückfahrlicht; beim Bremsen deutlich heller.
// Lage im Leuchtengehäuse: pro Seite aus der Bounding Box berechnet (Attribut lampUv, Meter).
import * as THREE from 'three';
import { atmosUniforms } from '../world/Atmosphere';

export const LAMP_UNIFORMS = { uLampNight: { value: 1 } };

/** Koordinaten im Leuchtengehäuse (Meter, innen→außen und unten→oben) je Fahrzeugseite */
export function ensureLampUv(g: THREE.BufferGeometry): void {
  if (g.getAttribute('lampUv')) return;
  const pos = g.getAttribute('position');
  const n = pos.count;
  if (!n) return;
  const box = [
    { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
    { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
  ];
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const b = box[x < 0 ? 0 : 1];
    const ax = Math.abs(x);
    b.minX = Math.min(b.minX, ax); b.maxX = Math.max(b.maxX, ax);
    b.minY = Math.min(b.minY, y); b.maxY = Math.max(b.maxY, y);
  }
  const uv = new Float32Array(n * 2);
  const size = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const b = box[x < 0 ? 0 : 1];
    uv[i * 2] = Math.abs(x) - b.minX;
    uv[i * 2 + 1] = y - b.minY;
    size[i * 2] = Math.max(0.01, b.maxX - b.minX);
    size[i * 2 + 1] = Math.max(0.01, b.maxY - b.minY);
  }
  g.setAttribute('lampUv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('lampSize', new THREE.BufferAttribute(size, 2));
}

const VERT_DECL = 'attribute vec2 lampUv;\nattribute vec2 lampSize;\nvarying vec2 vLampUv;\nvarying vec2 vLampSize;';
const FRAG_DECL = 'varying vec2 vLampUv;\nvarying vec2 vLampSize;\nuniform float uLampNight;';

function inject(mat: THREE.MeshStandardMaterial, key: string, extraDecl: string, body: string, uniforms: Record<string, { value: unknown }>): void {
  mat.onBeforeCompile = (shader) => {
    atmosUniforms(shader, mat);
    Object.assign(shader.uniforms, LAMP_UNIFORMS, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLampUv = lampUv;\nvLampSize = lampSize;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_DECL}\n${extraDecl}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${body}`);
  };
  mat.customProgramCacheKey = () => key;
}

let head: THREE.MeshStandardMaterial | null = null;

export function headlightMaterial(): THREE.MeshStandardMaterial {
  if (head) return head;
  head = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 1, roughness: 0.12, envMapIntensity: 1.6 });
  inject(head, 'car-head', '', /* glsl */ `
    {
      vec2 p = vLampUv, S = vLampSize;
      // Chrom-Reflektor mit feinen Facetten
      float facet = 0.82 + 0.18 * step(0.5, fract(p.x * 55.0 + p.y * 18.0));
      vec3 base = vec3(0.55) * facet;
      vec3 emit = vec3(0.0);
      // Projektorlinsen (eine bei schmalen, zwei bei breiten Leuchten)
      float r = clamp(min(S.y * 0.3, S.x * 0.16), 0.018, 0.05);
      float cy = S.y * 0.55;
      float nL = S.x > 0.22 ? 2.0 : 1.0;
      float lens = 0.0, ring = 0.0;
      for (int k = 0; k < 2; k++) {
        if (float(k) >= nL) break;
        float cx = nL > 1.5 ? S.x * (0.3 + 0.32 * float(k)) : S.x * 0.45;
        float d = length(p - vec2(cx, cy));
        lens = max(lens, 1.0 - smoothstep(r * 0.92, r, d));
        ring = max(ring, (1.0 - smoothstep(r * 1.3, r * 1.38, d)) * smoothstep(r * 0.95, r * 1.02, d));
      }
      base = mix(base, vec3(0.9), ring);
      // Linse: tagsüber dunkles Glas mit hellem Kern, nachts sehr hell
      base = mix(base, vec3(0.05), lens);
      emit += vec3(1.0, 0.98, 0.92) * lens * (0.25 + 7.0 * uLampNight);
      // LED-Tagfahrlicht: Leiste unten und außen (L-Form), immer an
      float drlB = (1.0 - smoothstep(0.012, 0.02, abs(p.y - S.y * 0.14))) * step(S.x * 0.12, p.x);
      float drlO = (1.0 - smoothstep(0.012, 0.02, abs(p.x - S.x * 0.9))) * step(S.y * 0.14, p.y) * step(p.y, S.y * 0.8);
      float drl = max(drlB, drlO);
      emit += vec3(0.9, 0.95, 1.0) * drl * (2.2 + 1.5 * uLampNight);
      // Blinker: bernsteinfarbener Streifen innen
      float blink = step(p.x, S.x * 0.08) * step(S.y * 0.25, p.y) * step(p.y, S.y * 0.75);
      base = mix(base, vec3(0.9, 0.55, 0.1), blink * 0.8);
      diffuseColor.rgb = base;
      metalnessFactor = mix(0.95, 0.0, max(lens, drl));
      roughnessFactor = mix(0.12, 0.05, lens);
      totalEmissiveRadiance = emit;
    }
  `, {});
  return head;
}

/** Rückleuchte (eigenes Material je Auto, wegen Bremslicht) */
export function tailMaterial(): THREE.MeshStandardMaterial {
  const uTail = { value: new THREE.Vector2(1, 0) };
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.2, roughness: 0.1, envMapIntensity: 1.4 });
  m.userData.uTail = uTail;
  inject(m, 'car-tail', 'uniform vec2 uTail;', /* glsl */ `
    {
      vec2 p = vLampUv, S = vLampSize;
      float edge = min(min(p.x, S.x - p.x), min(p.y, S.y - p.y));
      // leuchtender Rahmen (innen 1–3 cm vom Rand)
      float frame = smoothstep(0.008, 0.014, edge) * (1.0 - smoothstep(0.026, 0.034, edge));
      // LED-Lamellen im Inneren
      float bars = step(0.034, edge) * step(0.5, fract(p.y / 0.024));
      // Rückfahrlicht: weißes Feld innen
      float rev = step(p.x, S.x * 0.22) * step(S.y * 0.35, p.y) * step(p.y, S.y * 0.7) * step(0.034, edge);
      vec3 glass = vec3(0.22, 0.015, 0.02);
      diffuseColor.rgb = mix(mix(glass, vec3(0.35, 0.02, 0.03), bars), vec3(0.75), rev);
      float level = uTail.x * (0.35 + 1.1 * uLampNight) + uTail.y * 4.5;
      totalEmissiveRadiance = vec3(1.0, 0.04, 0.035) * (frame * 1.6 + bars * 0.55 + (1.0 - rev) * 0.12) * level;
      metalnessFactor = 0.15;
      roughnessFactor = 0.08;
    }
  `, { uTail });
  return m;
}

export function setTailBrake(m: THREE.Material, braking: boolean): void {
  const u = (m.userData as { uTail?: { value: THREE.Vector2 } }).uTail;
  if (u) u.value.set(1, braking ? 1 : 0);
}
