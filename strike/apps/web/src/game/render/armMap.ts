import * as THREE from 'three';

/**
 * Verschattung, Rauheit und Metall liegen bei uns in einem Bild (R, G, B). three.js bindet es dreimal und liest es dreimal.
 * Unter Windows darf eine Fläche nur 16 Texturen benutzen, und der Boden lag genau an dieser Grenze: Eine weitere hätte
 * gereicht, damit die Grafikkarte ihn gar nicht mehr zeichnet. Mit `oneArm` wird das Bild einmal gebunden und einmal gelesen.
 */
export const MAX_TEXTURES = 16;

export function installOneArm() {
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  if (C.metalnessmap_fragment.includes('ARM_ONE')) return;
  C.metalnessmap_fragment = swap(C.metalnessmap_fragment, /vec4 texelMetalness = (.*);/, 'vec4 texelMetalness = ', 'texelRoughness');
  C.aomap_fragment = C.aomap_fragment
    .replace('#ifdef USE_AOMAP', '#ifdef USE_AOMAP\n\n#ifdef ARM_ONE\n\tfloat armShade = texelRoughness.r;\n#else\n\tfloat armShade = texture2D( aoMap, vAoMapUv ).r;\n#endif')
    .replace('( texture2D( aoMap, vAoMapUv ).r - 1.0 )', '( armShade - 1.0 )');
}
const swap = (src: string, find: RegExp, head: string, other: string) => src.replace(find, (_all, old: string) => `\n#ifdef ARM_ONE\n\t${head}${other};\n#else\n\t${head}${old};\n#endif\n`);

/** Kennzeichnet ein Material, dessen Verschattung, Rauheit und Metall aus demselben Bild kommen */
export function oneArm<M extends THREE.MeshStandardMaterial>(m: M): M {
  const r = m.roughnessMap;
  if (r && (m.metalnessMap === r || m.aoMap === r) && (!m.metalnessMap || m.metalnessMap === r) && (!m.aoMap || m.aoMap === r)) m.defines = { ...m.defines, ARM_ONE: '' };
  return m;
}
