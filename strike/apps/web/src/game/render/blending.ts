import * as THREE from 'three';

/**
 * Mischarten für Durchsichtiges. Der Alphawert des Bildes sagt der zeitlichen Kantenglättung (taa.ts), wo sich etwas
 * bewegt, das sie nicht vorhersehen kann: über 1 zählt das neue Bild mehr. `AdditiveBlending` erhöht ihn von allein –
 * richtig für Leuchtspuren, Funken und Regen, falsch für alles, was leuchtet und stehen bleibt.
 */

/** Leuchten, das an seinem Platz bleibt (Lichtflecken, Hologramme, Lichtkegel): wird geglättet wie eine Wand */
export const STEADY_GLOW = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

/** Bewegte Teilchen mit normalem Mischen (Splitter, Staub, Schnee): das neue Bild zählt */
export const MOVING = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

// Undurchsichtiges schreibt seinen Alphawert direkt: mit dem Schalter MOVING um die Hälfte erhöht
export const MOVING_ALPHA = 1.5;
THREE.ShaderChunk.opaque_fragment += `\n#if defined( MOVING ) && defined( OPAQUE )\n\tgl_FragColor.a = ${MOVING_ALPHA.toFixed(1)};\n#endif\n`;

// Großes, das sich langsam dreht (Riesenrad): nur aus der Nähe, sonst flimmern dünne Streben in der Ferne
THREE.ShaderChunk.opaque_fragment += `\n#if defined( MOVING_NEAR ) && defined( OPAQUE ) && defined( STANDARD )\n\tgl_FragColor.a = mix( ${MOVING_ALPHA.toFixed(1)}, 1.0, smoothstep( 18.0, 50.0, length( vViewPosition ) ) );\n#endif\n`;

/** Festes, das sich bewegt (Figuren, Waffen, Bombe). Nach `clone()` erneut aufrufen: three verwirft die Schalter dabei. */
export function moving<T extends THREE.Material>(m: T): T {
  m.defines = { ...m.defines, MOVING: '' };
  return m;
}
