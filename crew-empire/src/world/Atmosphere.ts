// Atmosphäre: ersetzt den flachen Standard-Nebel von three.js durch Dunst mit
// - Höhenabfall (am Boden dicht, Hochhausspitzen ragen heraus)
// - Sonnenstreuung (Gegenlicht leuchtet golden, wie über dem Meer bei Sonnenuntergang)
// Gilt für alle Materialien, weil die Shader-Bausteine global ausgetauscht werden.
import * as THREE from 'three';

/** Gemeinsame Werte, jedes Bild aus der Tageszeit gesetzt. */
export const ATMOS = {
  sunDir: { value: new THREE.Vector3(0, 1, 0) },
  sunColor: { value: new THREE.Color(0, 0, 0) },
  /** Höhe in Metern, auf der der Dunst auf ~37 % abgefallen ist */
  height: { value: 34 },
};

let installed = false;

export function installAtmosphere(): void {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  C.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif`;
  // Weltposition aus der Kamera-Position zurückrechnen: funktioniert für Meshes, Instanzen, Sprites und Punkte
  C.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vec3 fogRel = mvPosition.xyz - viewMatrix[3].xyz;
  vFogWorld = vec3(dot(viewMatrix[0].xyz, fogRel), dot(viewMatrix[1].xyz, fogRel), dot(viewMatrix[2].xyz, fogRel));
#endif`;
  C.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  uniform vec3 atmosSunDir;
  uniform vec3 atmosSunColor;
  uniform float atmosHeight;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  C.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogH = exp(- max(vFogWorld.y, 0.0) / max(atmosHeight, 1.0));
    float fogD = fogDensity * vFogDepth;
    float fogFactor = 1.0 - exp(- fogD * fogD * (0.3 + 0.7 * fogH));
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  #ifdef FOG_ADDITIVE
    // Leuchtende (additive) Flächen verblassen im Dunst, statt Dunstfarbe aufzuaddieren
    gl_FragColor.rgb *= 1.0 - fogFactor;
  #else
    vec3 fogView = normalize(vFogWorld - cameraPosition);
    float fogSun = max(dot(fogView, atmosSunDir), 0.0);
    vec3 fogCol = fogColor + atmosSunColor * (pow(fogSun, 6.0) * 0.8 + pow(fogSun, 40.0) * 1.2);
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
  #endif
#endif`;

  // Uniforms an jedes Material hängen, das Nebel nutzt (Materialien mit eigenem
  // onBeforeCompile bekommen sie nicht – dann bleibt nur die Sonnenstreuung weg).
  const proto = THREE.Material.prototype;
  proto.onBeforeCompile = function (this: THREE.Material, shader: THREE.WebGLProgramParametersWithUniforms) {
    atmosUniforms(shader);
    if (this.blending === THREE.AdditiveBlending) shader.fragmentShader = '#define FOG_ADDITIVE\n' + shader.fragmentShader;
  };
  // additive und normale Materialien dürfen sich kein Shader-Programm teilen
  proto.customProgramCacheKey = function (this: THREE.Material) {
    return this.onBeforeCompile.toString() + (this.blending === THREE.AdditiveBlending ? '|add' : '');
  };
}

/** Eigene onBeforeCompile-Hooks rufen das auf, damit die Atmosphäre auch dort wirkt. */
export function atmosUniforms(shader: { uniforms: Record<string, THREE.IUniform> }): void {
  shader.uniforms.atmosSunDir = ATMOS.sunDir;
  shader.uniforms.atmosSunColor = ATMOS.sunColor;
  shader.uniforms.atmosHeight = ATMOS.height;
}
