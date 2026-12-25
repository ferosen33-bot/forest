import * as THREE from 'three';
import { AMBIENT_TIME } from './ambient';
import { MOVING } from './blending';

/**
 * Bewegte und durchsichtige Oberflächen von Terrarium: fallendes Wasser, Becken, Algenlösung, Kuppelglas. Die Zeit kommt
 * aus AMBIENT_TIME, die CPU rechnet pro Bild nichts.
 */
export const GARDEN_MATS = ['fall', 'pool', 'algae', 'dome'] as const;
export type GardenMat = (typeof GARDEN_MATS)[number];
export const isGardenMat = (id: string): id is GardenMat => (GARDEN_MATS as readonly string[]).includes(id);

const NOISE = `
// mod: nach langer Spielzeit reicht sonst die Genauigkeit nicht mehr, das Wasser bekäme starre Streifen
float gHash(vec2 p) { p = mod(p, 289.0); p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

/** Eigener Teil des Fragment-Shaders: `color` ersetzt die Grundfarbe, `normal` verändert die Normale, `glow` leuchtet */
function patch(m: THREE.MeshStandardMaterial, key: string, part: { color?: string; normal?: string; glow?: string }) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uGardenT = AMBIENT_TIME;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGw;\nvarying vec2 vGuv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGw = (modelMatrix * vec4(position, 1.0)).xyz;\nvGuv = uv;');
    let f = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uGardenT;\nvarying vec3 vGw;\nvarying vec2 vGuv;${NOISE}`);
    if (part.color) f = f.replace('#include <color_fragment>', part.color);
    if (part.normal) f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${part.normal}`);
    if (part.glow) f = f.replace('#include <emissivemap_fragment>', part.glow);
    sh.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `garden:${key}:6`;
  return m;
}

export function gardenMaterial(id: GardenMat): THREE.MeshStandardMaterial {
  switch (id) {
    case 'fall':
      // uv: x = Meter quer, y = Meter ab der Kante; Farbe: r = Lage quer 0…1, g = Schicht 0 (hinten) … 1 (vorn), b = Anteil
      // der Fallhöhe. Das Muster läuft in Fallzeit statt in Metern: Es wird wie echtes Wasser nach unten hin schneller und länger.
      return patch(
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0, transparent: true, ...MOVING, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.1 }),
        'fall',
        {
          color: `
float fy = max(0.0, vGuv.y - 0.7), ft = (sqrt(1.7 + 19.6 * fy) - 1.3) / 9.8 + min(vGuv.y, 0.7) * 0.5;
float lay = vColor.g, fv = (ft - uGardenT) * (3.4 + 0.5 * lay) + lay * 17.0, fu = vGuv.x + lay * 7.3;
fu += (gNoise(vec2(fu * 1.4, fv * 0.6)) - 0.5) * 0.16 * vColor.b;
float s0 = gNoise(vec2(fu * 3.1, fv * 0.45)), s1 = gNoise(vec2(fu * 9.0, fv * 1.1 + 9.0)), s2 = gNoise(vec2(fu * 27.0, fv * 2.3 + 4.0));
float strand = s0 * 0.46 + s1 * 0.34 + s2 * 0.2;
float spray = gNoise(vec2(fu * 46.0, fv * 9.0));
float side = smoothstep(0.0, 0.05 + 0.16 * s0, vColor.r) * smoothstep(0.0, 0.05 + 0.16 * s1, 1.0 - vColor.r);
float tear = smoothstep(0.25, 1.0, vColor.b);
float dense = smoothstep(0.24 + 0.16 * lay + 0.08 * tear, 0.72 + 0.06 * lay, strand + (spray - 0.5) * (0.1 + 0.28 * tear));
float foot = smoothstep(0.84, 1.0, vColor.b);
vec3 deep = mix(vec3(0.16, 0.3, 0.29), vec3(0.42, 0.56, 0.55), s0);
diffuseColor.rgb = mix(deep, vec3(0.9, 0.95, 0.95), clamp(dense * (0.55 + 0.4 * tear) + foot * 0.7, 0.0, 1.0));
diffuseColor.a = side * clamp((0.42 - 0.4 * lay) * (1.0 - 0.45 * tear) + (0.72 - 0.12 * lay) * dense + foot * 0.25, 0.0, 0.95) * smoothstep(0.0, 0.02, vColor.b);`,
          normal: `{
  float e = 0.03;
  float gx = gNoise(vec2((fu + e) * 9.0, fv * 1.1 + 9.0)) - gNoise(vec2((fu - e) * 9.0, fv * 1.1 + 9.0)) + 1.5 * (gNoise(vec2((fu + e) * 3.1, fv * 0.45)) - gNoise(vec2((fu - e) * 3.1, fv * 0.45)));
  normal = normalize(normal + vec3(-gx * 1.7, (spray - 0.5) * 0.4, 0.0));
}`,
          // von hinten (Höhlengang) scheint das Tageslicht durch, dünne Stellen heller
          glow: `if (!gl_FrontFacing) totalEmissiveRadiance += vec3(0.5, 0.6, 0.6) * (0.3 + 0.6 * dense);`,
        },
      );
    case 'pool':
      // Farbe: r = Schaum am Fuß eines Wasserfalls, g = Abstand vom Aufschlag / 8 m (Ringwellen laufen nach außen)
      return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0, transparent: true, depthWrite: false, envMapIntensity: 1.35 }), 'pool', {
        color: `
vec2 pq = vGw.xz; float pt = uGardenT;
float churn = gNoise(pq * 5.0 + vec2(pt * 0.9, -pt * 0.7)) * 0.6 + gNoise(pq * 13.0 - vec2(pt * 1.3, pt)) * 0.4;
float foam = smoothstep(0.62, 0.95, vColor.r * 0.95 + churn * 0.42);
diffuseColor.rgb = mix(vec3(0.035, 0.085, 0.07), vec3(0.85, 0.9, 0.88), foam);
diffuseColor.a = mix(0.66, 0.92, foam);`,
        normal: `{
  float e = 0.09;
  vec2 a = pq * 2.6 + vec2(pt * 0.55, pt * 0.3), b = pq * 6.4 - vec2(pt * 0.8, pt * 1.1);
  float k = 0.16 + vColor.r * 0.7;
  vec2 g = vec2(gNoise(a + vec2(e, 0.0)) - gNoise(a - vec2(e, 0.0)), gNoise(a + vec2(0.0, e)) - gNoise(a - vec2(0.0, e))) + 0.7 * vec2(gNoise(b + vec2(e, 0.0)) - gNoise(b - vec2(e, 0.0)), gNoise(b + vec2(0.0, e)) - gNoise(b - vec2(0.0, e)));
  float ring = vColor.g * 8.0, amp = 0.2 * exp(-ring * 0.55);
  float wave = cos(ring * 11.0 - pt * 8.5 + 2.0 * gNoise(pq * 1.6)) * amp;
  vec2 away = vec2(dFdx(ring), dFdy(ring));
  normal = normalize(normal + (viewMatrix * vec4(g.x, 0.0, g.y, 0.0)).xyz * k * 2.2 + vec3(away / max(length(away), 1e-5), 0.0) * wave);
}`,
      });
    case 'algae':
      // Glasrohr voll leuchtender Algen: Farbe = Leuchten, uv in Metern, Blasen steigen auf
      return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.07, metalness: 0, envMapIntensity: 1.2 }), 'algae', {
        color: `vec3 lum = vColor.rgb;\ndiffuseColor.rgb = lum * 0.05;`,
        glow: `{
  // Zur Seite hin sieht man durch weniger Lösung und mehr Glas: dunkler Rand, heller Kern
  float face = pow(clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 1.7);
  vec2 q = vec2(vGuv.x * 24.0, vGuv.y * 11.0);
  float col = floor(q.x), ph = gHash(vec2(col, 3.7));
  q.y -= uGardenT * (2.2 + ph * 3.0) + ph * 7.0;
  vec2 c = fract(q) - 0.5;
  c += (vec2(gHash(vec2(col, floor(q.y))), gHash(vec2(col + 3.0, floor(q.y)))) - 0.5) * 0.5;
  float size = 0.05 + 0.17 * gHash(vec2(col + 5.0, floor(q.y)));
  float bubble = smoothstep(size, size * 0.5, length(c * vec2(1.0, 24.0 / 11.0))) * step(0.72, gHash(vec2(col + 11.0, floor(q.y) + 2.0)));
  float cloud = gNoise(vec2(vGuv.x * 3.2 + uGardenT * 0.05, vGuv.y * 1.5 - uGardenT * 0.24)) * 0.62 + gNoise(vec2(vGuv.x * 7.5, vGuv.y * 3.4 - uGardenT * 0.5)) * 0.38;
  cloud = 0.22 + 1.05 * smoothstep(0.18, 0.85, cloud);
  totalEmissiveRadiance += lum * vec3(0.75, 0.62, 1.0) * (0.1 + 0.72 * face) * cloud + (lum * 0.8 + 0.12) * bubble * 0.5 * face;
}`,
      });
    case 'dome':
      return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, envMapIntensity: 1.1 });
  }
}
