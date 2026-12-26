import * as THREE from 'three';
import { moving } from './blending';
import { SKIN_BY_ID, type SkinDef } from '@strike/shared';
import { loadPaint, paintGun } from './paints';

/**
 * Waffen-Skins: Das Muster wird im Shader über die vorhandene Textur gelegt (Objektraum, kein UV-Bedarf).
 * Die Helligkeit der Originaltextur bleibt als Detail erhalten (Kanten, Gravuren, Abnutzung); deutlich dunklere
 * Teile (Fugen, Gummi, Lauf) bleiben unverändert, damit die Waffe als Metall erkennbar bleibt.
 */

const PATTERN_ID: Record<NonNullable<SkinDef['pattern']>, number> = { camo: 0, carbon: 1, lines: 2, stripes: 3, oxide: 4, hex: 5, topo: 6, facet: 7 };

const GLSL_HEAD = /* glsl */ `
varying vec3 vSkinPos;
uniform vec3 uSkinA;
uniform vec3 uSkinB;
uniform vec3 uSkinC;
uniform float uSkinPat;
uniform float uSkinScale;
uniform float uSkinRough;
uniform float uSkinMetal;
uniform float uSkinTone;
float skH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float skN(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(skH(i), skH(i + vec3(1,0,0)), f.x), mix(skH(i + vec3(0,1,0)), skH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(skH(i + vec3(0,0,1)), skH(i + vec3(1,0,1)), f.x), mix(skH(i + vec3(0,1,1)), skH(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float skF(vec3 p) { return 0.55 * skN(p) + 0.3 * skN(p * 2.03 + 7.1) + 0.15 * skN(p * 4.07 + 3.3); }
// Liefert Farbe (rgb) und Leuchtanteil (a)
vec4 skinPattern(vec3 p) {
  int pat = int(uSkinPat + 0.5);
  if (pat == 0) { // Flecktarn
    float n1 = skF(p * 5.0), n2 = skF(p * 5.0 + 17.3);
    vec3 c = mix(uSkinA, uSkinB, smoothstep(0.52, 0.56, n1));
    c = mix(c, uSkinC, smoothstep(0.6, 0.64, n2));
    return vec4(c, 0.0);
  }
  if (pat == 1) { // Kohlefaser-Köper
    vec2 q = vec2(p.z * 70.0, (p.y + p.x) * 70.0);
    float cell = mod(floor(q.x) + floor(q.y), 2.0);
    float s = cell > 0.5 ? fract(q.x) : fract(q.y);
    float sheen = 0.5 + 0.5 * sin(s * 3.14159);
    return vec4(mix(uSkinC, uSkinB, sheen * (0.6 + 0.4 * cell)), 0.0);
  }
  if (pat == 2) { // Leiterbahnen entlang des Laufs
    vec2 g = vec2(p.z * 4.0, p.y * 22.0 + p.x * 9.0);
    vec2 cell = floor(g);
    float on = step(0.32, skH(vec3(cell, 3.0)));
    float line = on * (1.0 - smoothstep(0.05, 0.11, abs(fract(g.y) - 0.5)));
    // Enden der Bahn als Lötpunkte
    float fx = fract(g.x);
    float node = on * (1.0 - smoothstep(0.1, 0.16, length(vec2(min(fx, 1.0 - fx) * 5.5, fract(g.y) - 0.5))));
    line *= smoothstep(0.02, 0.08, fx) * smoothstep(0.02, 0.08, 1.0 - fx);
    float glow = clamp(line + node, 0.0, 1.0);
    return vec4(mix(uSkinA, uSkinB, glow), glow);
  }
  if (pat == 3) { // Tigerstreifen
    float s = sin(p.z * 26.0 + skF(p * 4.0) * 7.0 + p.y * 9.0);
    vec3 c = mix(uSkinA, uSkinC, skF(p * 3.0));
    return vec4(mix(c, uSkinB, smoothstep(0.45, 0.6, s)), 0.0);
  }
  if (pat == 4) { // Patina
    vec3 c = mix(uSkinA, uSkinC, smoothstep(0.35, 0.75, skF(p * 7.0)));
    return vec4(mix(c, uSkinB, smoothstep(0.58, 0.68, skF(p * 3.0 + 5.0))), 0.0);
  }
  if (pat == 6) { // Höhenlinien
    float h = skF(p * 2.6 + 3.7) * 11.0;
    float w = fwidth(h);
    float d = abs(fract(h) - 0.5);
    float line = 1.0 - smoothstep(0.05, 0.05 + max(0.06, w * 1.5), 0.5 - d);
    line *= 1.0 - smoothstep(0.5, 1.2, w); // aus der Ferne ruhig statt flimmernd
    vec3 c = mix(uSkinA, uSkinC, clamp(floor(h) / 11.0 * 1.6 - 0.2, 0.0, 1.0));
    return vec4(mix(c, uSkinB, line), line * 0.6);
  }
  if (pat == 7) { // Facetten: gekippte Ebenen schneiden sich zu unregelmäßigen Dreiecken
    vec3 q = p * 9.0;
    float a = floor(dot(q, vec3(0.31, 0.9, 1.0)));
    float b = floor(dot(q, vec3(-0.42, 1.25, -0.72)));
    float c3 = floor(dot(q, vec3(0.7, -0.35, 0.86)));
    float t = skH(vec3(a, b, c3));
    vec3 c = t < 0.5 ? mix(uSkinA, uSkinB, t * 2.0) : mix(uSkinB, uSkinC, (t - 0.5) * 1.3);
    return vec4(c, 0.0);
  }
  // Wabe (Sechseck-Gitter auf Lauf-/Höhenachse)
  vec2 q = vec2(p.z, p.y) * 18.0;
  vec2 r = vec2(1.0, 1.7320508);
  vec2 h = r * 0.5;
  vec2 a = mod(q, r) - h;
  vec2 b = mod(q - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b;
  vec2 ag = abs(gv);
  float d = 0.5 - max(dot(ag, normalize(vec2(1.0, 1.7320508))), ag.x);
  float edge = 1.0 - smoothstep(0.015, 0.04, d);
  vec3 c = mix(uSkinA, uSkinC, skN(vec3(floor(q * 0.5), 1.0)) * 0.6);
  return vec4(mix(c, uSkinB, edge), edge * 0.35);
}
`;

const cache = new Map<string, THREE.Material>();

/** Gezeichneter Lack aus einer Kiste: Deckt Lack und Metall, lässt Gummi, Fugen und Visiere der Waffe stehen */
function paintedMaterial(src: THREE.Material, paint: string, scale: number, full: boolean): THREE.Material {
  const key = `${src.uuid}:${paint}:${scale.toFixed(3)}:${full}`;
  const hit = cache.get(key);
  void loadPaint(paint, full);
  if (hit) return hit;
  const m = moving(src.clone() as THREE.MeshStandardMaterial);
  paintGun(m, paint, scale, (src.userData.tone as number | undefined) ?? 0.12, full);
  m.name = `${src.name}+${paint}`;
  cache.set(key, m);
  return m;
}

function skinMaterial(src: THREE.Material, skin: SkinDef, scale: number, full: boolean): THREE.Material {
  if (skin.paint) return paintedMaterial(src, skin.paint, scale, full);
  const key = `${src.uuid}:${skin.id}:${scale.toFixed(3)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const m = moving(src.clone() as THREE.MeshStandardMaterial);
  const lin = (c: number) => new THREE.Color(c); // Color(hex) rechnet sRGB → linear (ColorManagement)
  const uniforms = {
    uSkinA: { value: lin(skin.colors[0]) },
    uSkinB: { value: lin(skin.colors[1]) },
    uSkinC: { value: lin(skin.colors[2]) },
    uSkinPat: { value: PATTERN_ID[skin.pattern ?? 'camo'] },
    uSkinScale: { value: scale },
    uSkinRough: { value: skin.rough ?? 0.5 },
    uSkinMetal: { value: skin.metal ?? 0 },
    // Grundhelligkeit der Waffe: auf dunklen Modellen greift das Muster früher
    uSkinTone: { value: (src.userData.tone as number | undefined) ?? 0.12 },
  };
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSkinPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvSkinPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL_HEAD}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
	float skLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
	float skMask = smoothstep(0.0, uSkinTone * 0.7, skLuma) * 0.94;
	vec4 skPat = skinPattern(vSkinPos * uSkinScale);
	float skDetail = clamp(pow(skLuma / uSkinTone, 0.35), 0.6, 1.35);
	diffuseColor.rgb = mix(diffuseColor.rgb, skPat.rgb * skDetail, skMask);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = mix(roughnessFactor, uSkinRough, skMask * 0.8);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n\tmetalnessFactor = mix(metalnessFactor, uSkinMetal, skMask * 0.8);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += uSkinB * skPat.a * skMask * 1.4;');
  };
  const prevKey = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|skin`;
  m.name = `${src.name}+${skin.id}`;
  cache.set(key, m);
  return m;
}

/**
 * Legt den Skin auf alle Meshes der Waffengruppe (Materialien werden geklont und zwischengespeichert).
 * `full`: Lack in voller Auflösung (eigene Waffe, Vorschau).
 * `scale`: Musterdichte; Modelle sind auf Länge 1 normiert, Ersatzmodelle in Metern (dann 1/Länge).
 */
export function applySkin(group: THREE.Object3D, skinId: string | undefined, full: boolean, scale = 1) {
  const skin = skinId ? SKIN_BY_ID[skinId] : undefined;
  if (!skin) return;
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.noSkin) return;
    const mat = mesh.material;
    // Linsen der Visiere bleiben Glas
    if (!Array.isArray(mat) && (mat.name === 'lens' || mat.name === 'clear')) return;
    if (Array.isArray(mat)) mesh.material = mat.map((x) => ((x as THREE.MeshStandardMaterial).isMeshStandardMaterial ? skinMaterial(x, skin, scale, full) : x));
    else if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) mesh.material = skinMaterial(mat, skin, scale, full);
  });
}
