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
  /** Nässe nach Regen 0..1: Flächen werden dunkler und glänzen, auf dem Boden bilden sich Pfützen */
  wet: { value: 0 },
  /** Blitz: kurzer kalter Lichtschein auf allem 0..1 */
  flash: { value: 0 },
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
  uniform float atmosWet;
  uniform float atmosFlash;
  float wetHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float wetNoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(wetHash(i), wetHash(i + vec2(1, 0)), u.x), mix(wetHash(i + vec2(0, 1)), wetHash(i + vec2(1, 1)), u.x), u.y);
  }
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
  #ifndef FOG_ADDITIVE
    // Blitz: alles kurz kalt-weiß aufgehellt (draußen)
    gl_FragColor.rgb += (gl_FragColor.rgb * 1.6 + vec3(0.03, 0.035, 0.05)) * atmosFlash * vec3(0.85, 0.9, 1.1);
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

  // Nässe: vor der Lichtberechnung der PBR-Materialien. Nach oben zeigende Flächen werden zu
  // spiegelnden Pfützen (Rauheit fast 0, die Umgebung spiegelt sich: Himmel, nachts Neon), Wände nur dunkler.
  C.lights_physical_fragment = /* glsl */ `
#ifdef USE_FOG
  if (atmosWet > 0.001) {
    vec3 wetUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    float wetUp = smoothstep(0.6, 0.92, dot(normal, wetUpV));
    float wetN = wetNoise(vFogWorld.xz * 0.21) * 0.65 + wetNoise(vFogWorld.xz * 0.9 + 7.0) * 0.35;
    float puddle = smoothstep(0.52 - atmosWet * 0.12, 0.62 - atmosWet * 0.1, wetN) * wetUp;
    float damp = atmosWet * (0.45 + 0.55 * wetUp);
    diffuseColor.rgb *= 1.0 - 0.32 * damp - 0.25 * puddle * atmosWet;
    roughnessFactor = mix(roughnessFactor, mix(0.3, 0.035, puddle), atmosWet * wetUp);
    roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.7, atmosWet * (1.0 - wetUp));
    metalnessFactor *= 1.0 - puddle * atmosWet;
  }
#endif
` + C.lights_physical_fragment;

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
  shader.uniforms.atmosWet = ATMOS.wet;
  shader.uniforms.atmosFlash = ATMOS.flash;
}
