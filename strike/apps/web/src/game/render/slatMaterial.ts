import * as THREE from 'three';

/** Teilung, Breite und Tiefe der Holzleisten (m) */
export const SLAT = { pitch: 0.125, width: 0.07, depth: 0.045 };

/**
 * Leistenwand auf einer glatten Fläche: Der Shader verfolgt den Blick in die Rille (Vorderseite, Flanke oder Filz am
 * Grund). Als einzelne Quader sind die Leisten ab wenigen Metern schmaler als ein Bildpunkt und erzeugen wandernde
 * Muster (Moiré); hier geht das Muster mit der Entfernung rechnerisch in seinen Mittelwert über.
 * uv in 2-m-Einheiten (PlaceKit.box), Farbe je Ecke = Holz.
 */
export function slatMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSw;\nvarying vec2 vSuv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSw = (modelMatrix * vec4(position, 1.0)).xyz;\nvSuv = uv * 2.0;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSw;
varying vec2 vSuv;
const float SP = ${SLAT.pitch.toFixed(4)}, SW = ${SLAT.width.toFixed(4)}, SD = ${SLAT.depth.toFixed(4)};
const vec3 FELT = vec3(0.012, 0.014, 0.017);
float sHash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float sNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), f.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Holz der Leiste i an der Stelle x (quer, m) und y (Höhe, m); fine blendet die Maserung mit der Entfernung aus
vec3 sWood(vec3 base, float i, float x, float y, float fine) {
  float h = sHash(vec2(i, 5.3));
  float g = sNoise(vec2(x * 210.0 + sin(y * 1.7 + h * 40.0) * 1.3, y * 1.6 + h * 90.0)) * 0.6 + sNoise(vec2(x * 520.0, y * 5.0 + h * 31.0)) * 0.4;
  return base * (1.0 - 0.26 * h) * mix(1.0, 0.62 + 0.76 * g, fine);
}
vec3 sSlat(vec3 base, float u, float y, float a, float fine) {
  float i = floor(u / SP), q = u - i * SP;
  if (q < SW) {
    float edge = min(q, SW - q);
    return sWood(base, i, q, y, fine) * (1.0 + 0.35 * (1.0 - smoothstep(0.0, 0.004, edge)));
  }
  float dist = a > 0.0 ? SP - q : q - SW, deep = dist / max(abs(a), 1e-4);
  if (deep < SD) return sWood(base, i + (a > 0.0 ? 1.0 : 0.0), deep, y, fine) * mix(0.62, 0.2, deep / SD);
  return FELT;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 dx = dFdx(vSw), dy = dFdy(vSw);
  float ux = dFdx(vSuv.x), uy = dFdy(vSuv.x), vx = dFdx(vSuv.y), vy = dFdy(vSuv.y);
  vec3 t = (dx * vy - dy * vx) * sign(ux * vy - uy * vx), n = normalize(cross(dx, dy)), v = normalize(vSw - cameraPosition);
  float a = dot(v, normalize(t)) / max(abs(dot(v, n)), 0.06);
  float w = abs(ux) + abs(uy), fine = 1.0 - smoothstep(0.0015, 0.006, w);
  vec3 near = vec3(0.0);
  for (int k = 0; k < 6; k++) near += sSlat(diffuseColor.rgb, vSuv.x + w * ((float(k) + 0.5) / 6.0 - 0.5), vSuv.y, a, fine);
  float side = min(abs(a) * SD, SP - SW) / SP, front = SW / SP;
  vec3 far = diffuseColor.rgb * 0.87 * (front * 1.04 + side * 0.41) + FELT * (1.0 - front - side);
  diffuseColor.rgb = mix(near / 6.0, far, smoothstep(SP * 0.3, SP * 0.85, w));
}`,
      );
  };
  m.customProgramCacheKey = () => 'slats1';
  return m;
}
