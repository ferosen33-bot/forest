import * as THREE from 'three';
import type { Brush } from '@strike/shared';

/**
 * Gitterroste, durch die man hindurchsieht (Kellerdeck, Laufstege und Treppen der Bohrinsel). Statt Tausender Stäbe oder
 * einer Lochtextur, die in der Ferne flimmert, rechnet der Shader aus, welcher Anteil des Bildpunkts von Tragstäben
 * verdeckt ist: senkrecht darunter das Meer, von flach wirkt derselbe Rost fast geschlossen – wie in echt.
 */
const BAR = { gap: 0.034, thick: 0.0045, deep: 0.03, rod: 0.1, rodThick: 0.007 };

const PARS = /* glsl */ `
varying vec3 vGp, vGn;
varying float vGa;
// Anteil einer Reihe von Stäben (Dicke + scheinbare Breite durch den Blickwinkel), über den Bildpunkt gemittelt
float barInt(float x, float q) { return floor(x) * q + min(fract(x), q); }
float bars(float u, float slant, float gap, float thick, float deep) {
  float k = slant * deep / gap, q = min(thick / gap + abs(k), 1.0);
  float x = u / gap + max(k, 0.0), w = clamp(fwidth(u) / gap, 0.02, 64.0);
  return clamp((barInt(x + w * 0.5, q) - barInt(x - w * 0.5, q)) / w, 0.0, 1.0);
}`;

export function grateMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ name: 'grate', color: 0x7f898c, roughness: 0.52, metalness: 0.55, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexColors: true });
  m.userData.smooth = true;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float along;\nvarying vec3 vGp, vGn;\nvarying float vGa;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGp = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvGn = objectNormal;\nvGa = along;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${PARS}`).replace(
      '#include <map_fragment>',
      /* glsl */ `#include <map_fragment>
if (abs(vGn.y) > 0.5) {
  vec3 gv = normalize(cameraPosition - vGp);
  float gy = max(abs(gv.y), 0.04);
  vec2 gu = vGa > 0.5 ? vGp.zx : vGp.xz, gs = (vGa > 0.5 ? gv.zx : gv.xz) / gy;
  float g1 = bars(gu.x, gs.x, ${BAR.gap.toFixed(4)}, ${BAR.thick.toFixed(4)}, ${BAR.deep.toFixed(4)});
  float g2 = bars(gu.y, gs.y, ${BAR.rod.toFixed(4)}, ${BAR.rodThick.toFixed(4)}, 0.008);
  diffuseColor.a *= 1.0 - (1.0 - g1) * (1.0 - g2);
  // was man flach sieht, sind die dunkleren Seiten der Stäbe
  diffuseColor.rgb *= mix(1.0, 0.5, clamp(abs(gs.x) * 0.7, 0.0, 1.0));
}`,
    );
  };
  m.customProgramCacheKey = () => 'grate';
  return m;
}

/** Ein Netz für alle Roste; Tragstäbe laufen über die kurze Seite, die gelbe Trittkante liegt an Stufen */
export function grateGeometry(list: readonly Brush[]): THREE.BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [],
    along: number[] = [];
  const quad = (p: number[][], n: number[], a: number, k = 1) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[i]);
      nor.push(...n);
      col.push(k, k, k);
      along.push(a);
    }
  };
  for (const b of list) {
    const { x: x0, y: y0, z: z0 } = b.min,
      { x: x1, y: y1, z: z1 } = b.max,
      w = x1 - x0,
      d = z1 - z0,
      // Tragstäbe über die kurze Seite: Muster läuft entlang der langen
      a = w >= d ? 0 : 1;
    quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], a);
    const e = Math.max(y0, y1 - 0.06);
    // Einfassung ringsum als geschlossener Stab
    quad([[x0, e, z1], [x1, e, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], a, 0.8);
    quad([[x1, e, z0], [x0, e, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], a, 0.8);
    quad([[x1, e, z1], [x1, e, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], a, 0.8);
    quad([[x0, e, z0], [x0, e, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], a, 0.8);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
  return g;
}
