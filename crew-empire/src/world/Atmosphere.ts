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
  /** echte Spiegelung (Mirror.ts): Bild, Abbildung Welt→Bild, an/aus, Höhe der Spiegelebene */
  reflMap: { value: null as THREE.Texture | null },
  reflMat: { value: new THREE.Matrix4() },
  reflOn: { value: 0 },
  reflY: { value: 0 },
  /** Zeit (s) und aktuelle Regenstärke für Kräuseln in Pfützen und Perlen auf Autos */
  time: { value: 0 },
  rain: { value: 0 },
  /** Draufsicht der Vordächer um die Kamera (Höhe der Abdeckung, 0 = offen): darunter bleibt es trocken */
  dryMap: { value: null as THREE.Texture | null },
  dryOrigin: { value: new THREE.Vector2(0, 0) },
  drySize: { value: 1 },
  /** Schräglage des Regens: waagerechter Versatz je Meter Fall (Regenschatten unter Dächern) */
  drySlant: { value: new THREE.Vector2(0, 0) },
  /** Wind: Richtung (x, z) und Stärke 0..1 – Palmen biegen sich, Regen fällt schräg */
  wind: { value: new THREE.Vector3(1, 0, 0.15) },
};

let installed = false;
{
  const z = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  z.needsUpdate = true;
  ATMOS.reflMap.value = z;
  ATMOS.dryMap.value = z;
}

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
  uniform sampler2D atmosRefl;
  uniform mat4 atmosReflMat;
  uniform float atmosReflOn;
  uniform float atmosReflY;
  uniform float atmosTime;
  uniform float atmosRain;
  uniform sampler2D atmosDry;
  uniform vec2 atmosDryOrigin;
  uniform float atmosDrySize;
  uniform vec2 atmosDrySlant;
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
  #ifdef HAS_WET_MIRROR
    // Pfützen und nasser Asphalt: echtes Spiegelbild (scharf in Pfützen, verwischt auf nassem Belag),
    // bei Regen gekräuselt. Nur nahe der Spiegelebene, sonst passt das Bild nicht.
    if (atmosReflOn > 0.5 && wetMirror > 0.01) {
      float wetNear = 1.0 - smoothstep(0.35, 1.4, abs(vFogWorld.y - atmosReflY));
      if (wetNear > 0.0) {
        vec2 rip = vec2(wetNoise(vFogWorld.xz * 2.3 + atmosTime * 1.7), wetNoise(vFogWorld.xz * 2.3 - atmosTime * 1.3 + 5.0)) - 0.5;
        vec4 rp = atmosReflMat * vec4(vFogWorld + vec3(rip.x, 0.0, rip.y) * (0.04 + atmosRain * 0.14), 1.0);
        vec2 ruv = rp.xy / rp.w;
        vec3 refl = textureLod(atmosRefl, ruv, mix(4.5, 0.3, wetPud)).rgb;
        vec3 wetV = normalize(cameraPosition - vFogWorld);
        float wetF = 0.04 + 0.96 * pow(1.0 - clamp(wetV.y, 0.0, 1.0), 5.0);
        wetF = mix(wetF, max(wetF, 0.4), wetPud);
        vec2 wetE = smoothstep(0.0, 0.04, ruv) * smoothstep(1.0, 0.96, ruv);
        float wetK = wetMirror * wetNear * clamp(wetF * 1.4, 0.0, 1.0) * wetE.x * wetE.y * step(0.0, rp.w);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, refl, wetK);
      }
    }
  #endif
  #ifndef FOG_ADDITIVE
    // Blitz: alles kurz kalt-weiß aufgehellt (draußen)
    gl_FragColor.rgb += (gl_FragColor.rgb * 0.5 + vec3(0.025, 0.03, 0.045)) * atmosFlash * vec3(0.85, 0.9, 1.1);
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
  #if !defined(WET_CAR) && !defined(WET_SKIN)
    #define HAS_WET_MIRROR
    float wetMirror = 0.0;
    float wetPud = 0.0;
  #endif
  if (atmosWet > 0.001) {
    // unter Vordächern, Markisen und Haltestellen bleibt es trocken
    // schräger Regen: der Schatten eines Dachs liegt windabwärts versetzt (je höher das Dach, desto weiter)
    vec2 dryUv0 = (vFogWorld.xz - atmosDryOrigin) / atmosDrySize + 0.5;
    vec2 dslant = atmosDrySlant / atmosDrySize;
    float dryGuess = max(texture2D(atmosDry, dryUv0 + dslant * 3.0).r * 32.0, texture2D(atmosDry, dryUv0).r * 32.0);
    vec2 dryUv = dryUv0 + dslant * max(dryGuess - vFogWorld.y, 0.0);
    float dryTop = texture2D(atmosDry, dryUv).r * 32.0;
    float dry = step(0.05, dryTop) * (1.0 - smoothstep(dryTop - 0.3, dryTop - 0.05, vFogWorld.y));
    float wk = atmosWet * (1.0 - dry);
    vec3 wetUpV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    float wetUp = smoothstep(0.6, 0.92, dot(normal, wetUpV));
  #if defined(WET_CAR)
    // Lack und Glas: Wasserperlen (kleine Buckel im Glanzlicht), insgesamt glatter und etwas dunkler
    vec2 bp = (vFogWorld.xz + vec2(vFogWorld.y * 0.7, -vFogWorld.y * 0.4)) * 11.0;
    float b0 = wetNoise(bp), bx = wetNoise(bp + vec2(0.35, 0.0)), bz = wetNoise(bp + vec2(0.0, 0.35));
    float bead = smoothstep(0.62, 0.8, b0) * wk;
    normal = normalize(normal + (viewMatrix * vec4(b0 - bx, 0.0, b0 - bz, 0.0)).xyz * bead * 3.5);
    roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.45, wk);
    diffuseColor.rgb *= 1.0 - 0.12 * wk;
  #elif defined(WET_SKIN)
    // Haut, Haare, Kleidung: dunkler und leicht glänzend (nass)
    diffuseColor.rgb *= 1.0 - 0.2 * wk;
    roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.62, wk);
  #else
    float wetN = wetNoise(vFogWorld.xz * 0.21) * 0.65 + wetNoise(vFogWorld.xz * 0.9 + 7.0) * 0.35;
    float puddle = smoothstep(0.52 - wk * 0.12, 0.62 - wk * 0.1, wetN) * wetUp;
    float damp = wk * (0.45 + 0.55 * wetUp);
    diffuseColor.rgb *= 1.0 - 0.32 * damp - 0.25 * puddle * wk;
    roughnessFactor = mix(roughnessFactor, mix(0.3, 0.035, puddle), wk * wetUp);
    roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.7, wk * (1.0 - wetUp));
    metalnessFactor *= 1.0 - puddle * wk;
    wetMirror = wk * wetUp * (0.22 + 0.78 * puddle);
    wetPud = puddle;
  #endif
  }
#endif
` + C.lights_physical_fragment;

  // Uniforms an jedes Material hängen, das Nebel nutzt (Materialien mit eigenem
  // onBeforeCompile bekommen sie nicht – dann bleibt nur die Sonnenstreuung weg).
  const proto = THREE.Material.prototype;
  proto.onBeforeCompile = function (this: THREE.Material, shader: THREE.WebGLProgramParametersWithUniforms) {
    atmosUniforms(shader, this);
    if (this.blending === THREE.AdditiveBlending) shader.fragmentShader = '#define FOG_ADDITIVE\n' + shader.fragmentShader;
  };
  // additive und normale Materialien dürfen sich kein Shader-Programm teilen
  proto.customProgramCacheKey = function (this: THREE.Material) {
    return this.onBeforeCompile.toString() + (this.blending === THREE.AdditiveBlending ? '|add' : '') + (this.userData.wet ? '|' + this.userData.wet : '');
  };
}

/** Eigene onBeforeCompile-Hooks rufen das auf, damit die Atmosphäre auch dort wirkt. */
export function atmosUniforms(shader: { uniforms: Record<string, THREE.IUniform>; fragmentShader?: string }, mat?: THREE.Material): void {
  const wet = mat?.userData.wet as 'car' | 'skin' | undefined;
  if (wet && shader.fragmentShader && !shader.fragmentShader.startsWith('#define WET_')) {
    shader.fragmentShader = (wet === 'car' ? '#define WET_CAR\n' : '#define WET_SKIN\n') + shader.fragmentShader;
  }
  shader.uniforms.atmosRefl = ATMOS.reflMap;
  shader.uniforms.atmosReflMat = ATMOS.reflMat;
  shader.uniforms.atmosReflOn = ATMOS.reflOn;
  shader.uniforms.atmosReflY = ATMOS.reflY;
  shader.uniforms.atmosTime = ATMOS.time;
  shader.uniforms.atmosRain = ATMOS.rain;
  shader.uniforms.atmosDry = ATMOS.dryMap;
  shader.uniforms.atmosDryOrigin = ATMOS.dryOrigin;
  shader.uniforms.atmosDrySize = ATMOS.drySize;
  shader.uniforms.atmosDrySlant = ATMOS.drySlant;
  shader.uniforms.atmosSunDir = ATMOS.sunDir;
  shader.uniforms.atmosSunColor = ATMOS.sunColor;
  shader.uniforms.atmosHeight = ATMOS.height;
  shader.uniforms.atmosWet = ATMOS.wet;
  shader.uniforms.atmosFlash = ATMOS.flash;
}
