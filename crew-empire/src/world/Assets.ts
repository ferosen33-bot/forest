// Echte Foto-Texturen (PBR, Poly Haven, CC0) aus public/assets/tex/.
// Die Texturen werden im Hintergrund geladen; bis dahin bleibt die Fläche einfarbig.
// Dazu zwei Shader-Helfer:
//  - antiTile: bricht sichtbare Wiederholungen auf großen Flächen (Asphalt, Sand) auf
//  - addDetail: legt eine feine Putz-Struktur über die gemalten Fassaden (nur auf Wandflächen)
import * as THREE from 'three';
import { maxAnisotropy } from './Textures';

export interface PhotoPbr {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

const loader = new THREE.TextureLoader();
const cache = new Map<string, PhotoPbr>();

function load(url: string, srgb: boolean): THREE.Texture {
  const t = loader.load(url);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAnisotropy();
  return t;
}

/** Lädt z. B. `asphalt` → asphalt_col.webp, asphalt_nrm.webp, asphalt_rgh.webp. Gleiche Namen teilen sich die Texturen. */
export function photoPbr(name: string): PhotoPbr {
  let set = cache.get(name);
  if (!set) {
    const base = `${import.meta.env.BASE_URL}assets/tex/${name}`;
    set = { map: load(`${base}_col.webp`, true), normalMap: load(`${base}_nrm.webp`, false), roughnessMap: load(`${base}_rgh.webp`, false) };
    cache.set(name, set);
  }
  return set;
}

/** Eigener Satz mit eigener Kachelgröße (das Bild selbst kommt beim zweiten Mal aus dem Browser-Cache). */
export function photoPbrRepeat(name: string, rx: number, ry = rx): PhotoPbr {
  const base = `${import.meta.env.BASE_URL}assets/tex/${name}`;
  const set = { map: load(`${base}_col.webp`, true), normalMap: load(`${base}_nrm.webp`, false), roughnessMap: load(`${base}_rgh.webp`, false) };
  for (const t of [set.map, set.normalMap, set.roughnessMap]) t.repeat.set(rx, ry);
  return set;
}

const NOISE = /* glsl */ `
  float atHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float atNoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(atHash(i), atHash(i + vec2(1, 0)), u.x), mix(atHash(i + vec2(0, 1)), atHash(i + vec2(1, 1)), u.x), u.y);
  }
`;

/**
 * Gegen Kachelmuster: Die Farbtextur wird zusätzlich gedreht und skaliert gelesen und über ein
 * großflächiges Rauschen eingeblendet, dazu leichte Helligkeitswolken. Kostet zwei Texturzugriffe.
 */
export function antiTile(mat: THREE.MeshStandardMaterial, macro = 0.35): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${NOISE}`)
      .replace('#include <map_fragment>', /* glsl */ `
        #ifdef USE_MAP
          vec2 atUv = vMapUv;
          float atN = atNoise(atUv * 0.21 + 3.1);
          vec4 atA = texture2D(map, atUv);
          vec4 atB = texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * atUv * 0.73 + vec2(0.37, 0.61));
          vec4 sampledDiffuseColor = mix(atA, atB, smoothstep(0.3, 0.7, atN));
          float atM = atNoise(atUv * 0.043 + 11.0) * 0.6 + atNoise(atUv * 0.11 - 5.0) * 0.4;
          sampledDiffuseColor.rgb *= 1.0 - ${macro.toFixed(3)} * 0.5 + ${macro.toFixed(3)} * atM;
          diffuseColor *= sampledDiffuseColor;
        #endif
      `);
  };
  mat.customProgramCacheKey = () => `antitile${macro}`;
  mat.needsUpdate = true;
}

/**
 * Feine Oberflächenstruktur (Farbe + Normalen) über gemalte Fassaden. Wirkt nur dort, wo die
 * Rauheitskarte "rau" sagt (Wände), Glas bleibt glatt. `scale` = Wiederholungen pro Fassadenkachel.
 */
export function addDetail(mat: THREE.MeshStandardMaterial, detail: PhotoPbr, scale: number, strength = 0.5, normalStrength = 0.6): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    shader.uniforms.detailMap = { value: detail.map };
    shader.uniforms.detailNormal = { value: detail.normalMap };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D detailMap;\nuniform sampler2D detailNormal;\nfloat dtWall = 0.0;`)
      .replace('#include <map_fragment>', /* glsl */ `
        #include <map_fragment>
        #if defined(USE_MAP) && defined(USE_ROUGHNESSMAP)
          dtWall = smoothstep(0.45, 0.75, texture2D(roughnessMap, vRoughnessMapUv).g);
          vec3 dtCol = texture2D(detailMap, vMapUv * ${scale.toFixed(2)}).rgb;
          float dtLum = dot(dtCol, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb *= mix(1.0, clamp(dtLum / 0.42, 0.55, 1.4), ${strength.toFixed(3)} * dtWall);
        #endif
      `)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale;
          #ifdef USE_MAP
            vec3 dtN = texture2D(detailNormal, vMapUv * ${scale.toFixed(2)}).xyz * 2.0 - 1.0;
            mapN = normalize(vec3(mapN.xy + dtN.xy * ${normalStrength.toFixed(3)} * dtWall, mapN.z));
          #endif
          normal = normalize(tbn * mapN);
        #else
          #include <normal_fragment_maps>
        #endif
      `);
  };
  mat.customProgramCacheKey = () => `detail${scale}${strength}${normalStrength}`;
  mat.needsUpdate = true;
}
