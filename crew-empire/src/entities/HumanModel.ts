// Echte Figur aus dem GLB-Modell: Skelett + Motion-Capture-artige Animationen (Gehen, Joggen,
// Sprinten, Schlagen, Treffer, K.O., Aufstehen). Kleidung sind eigene Meshes (Garments.ts), die
// am selben Skelett hängen. Darunter färbt der Shader den Körper passend ein (Haut auf den Hautton,
// unter der Kleidung in Stofffarbe – so blitzt bei starken Posen nie nackte Haut durch).
// Frisuren, Bart, Mützen und Brille hängen am Kopfknochen.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { lodGeometry } from '../world/Simplify';
import { Models, type BodyAsset, type BodyType } from '../world/Models';
import type { CharacterRig, Outfit, RigPose } from './CharacterModel';
import { bottomKindOf, garmentGeometryAsync, garmentMaterial, shortSleevesOf, topKindOf } from './Garments';
import { ATMOS, atmosUniforms } from '../world/Atmosphere';
import { sunglassesGeometry, sunglassesMaterials } from './Sunglasses';
import { eyeColorOf, eyeMaterial } from './Eyes';
import { capGeometry, capMaterials } from './Cap';
import { chainGeometry, earringGeometry, goldJewelry, jewelryMaterials, jewelryOf } from './Jewelry';
import { measureWrist, watchGeometry, watchMaterials, wearsWatch, type WristFit } from './Watch';

// Mittlere Hautfarbe der Textur (linear) → Umfärben auf den gewünschten Hautton

// Kleidungsgrenzen aus der Ruhelage (T-Pose, Meter): Arme liegen entlang x, Beine unter der Taille.
// uL1 = (Taille, Halsansatz, Knöchel, Hosenende), uL2 = (Schulter-x, Ärmelende-x, Handgelenk-x, -)
const MASKS = /* glsl */ `
  uniform vec4 uL1;
  uniform vec4 uL2;
  // x = Oberteil, y = Hose, z = Schuhe, w = Saum (0..1, für dunklere Ränder)
  vec4 clothMasks(vec3 r) {
    float ax = abs(r.x);
    float arm = step(uL2.x, ax) * step(uL1.x + 0.22, r.y);
    // Kragen: vorne etwas tiefer, Hals bleibt frei
    float neckLine = uL1.y - 0.028 * smoothstep(-0.03, 0.07, r.z) * (1.0 - smoothstep(0.03, 0.11, ax)) + smoothstep(0.05, 0.14, ax) * 0.05;
    float torso = (1.0 - arm) * step(uL1.x, r.y) * step(r.y, neckLine);
    float sleeve = arm * step(ax, uL2.y);
    float top = max(torso, sleeve);
    float legs = (1.0 - arm) * step(r.y, uL1.x) * step(uL1.w, r.y);
    float shoe = step(r.y, uL1.z);
    legs *= 1.0 - shoe;
    float hem = 0.0;
    hem = max(hem, torso * (1.0 - smoothstep(0.0, 0.022, r.y - uL1.x)));
    hem = max(hem, sleeve * (1.0 - smoothstep(0.0, 0.018, uL2.y - ax)));
    hem = max(hem, torso * (1.0 - smoothstep(0.0, 0.012, neckLine - r.y)));
    hem = max(hem, legs * (1.0 - smoothstep(0.0, 0.035, uL1.x - r.y)) * 1.3);
    hem = max(hem, legs * (1.0 - smoothstep(0.0, 0.02, r.y - uL1.w)));
    return vec4(top, legs, shoe, min(hem, 1.0));
  }
`;
const vertexHead = /* glsl */ `
  attribute vec3 rest;
  uniform vec4 uFlags;
  uniform float uInflate;
  uniform float uShrink;
  varying vec3 vRest;
  ${MASKS}
`;
const vertexBody = /* glsl */ `
  #include <begin_vertex>
  vRest = rest;
  {
    vec4 cm = clothMasks(rest);
    // Stoff trägt etwas auf: Jacke mehr als Shirt
    transformed += objectNormal * uInflate * (cm.x * (0.007 + uFlags.z * 0.012) + cm.y * 0.006);
    // unter echten Schuhen den Fuß etwas einziehen, damit keine Zehen durchstechen
    transformed -= objectNormal * uShrink * cm.z * 0.016;
  }
`;
const fragHead = /* glsl */ `
  uniform vec3 uSkin;
  uniform vec4 uLip;
  uniform vec3 uTop;
  uniform vec3 uPants;
  uniform vec3 uShoes;
  uniform vec3 uBelt;
  uniform vec4 uFlags;
  varying vec3 vRest;
  ${MASKS}
  float clothM = 0.0;
  float vTop = 0.0;
  float vShoe = 0.0;
  float lipM = 0.0;
  float sHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  float sNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(sHash(i), sHash(i + vec3(1, 0, 0)), f.x), mix(sHash(i + vec3(0, 1, 0)), sHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(sHash(i + vec3(0, 0, 1)), sHash(i + vec3(1, 0, 1)), f.x), mix(sHash(i + vec3(0, 1, 1)), sHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
`;
const fragMap = /* glsl */ `
  #include <map_fragment>
  {
    vec4 cm = clothMasks(vRest);
    vTop = cm.x;
    vShoe = cm.z;
    clothM = clamp(cm.x + cm.y + cm.z, 0.0, 1.0);
    float lum = 0.21;
    #ifdef USE_MAP
      lum = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    #endif
    // nur grobe Schattierung der Textur übernehmen – keine Muskeln auf den Stoff malen
    float shade = clamp(lum / 0.21, 0.9, 1.06);
    // feine Stoff-Unruhe
    shade *= 0.965 + 0.07 * fract(sin(dot(floor(vMapUv * 420.0), vec2(12.9898, 78.233))) * 43758.5453);
    vec3 cloth = uTop * cm.x + uPants * cm.y + uShoes * cm.z;
    // Säume und Bund etwas dunkler, Gürtel an der Hose
    float belt = cm.y * (1.0 - smoothstep(0.0, 0.035, uL1.x - vRest.y));
    cloth = mix(cloth * (1.0 - 0.28 * cm.w), uBelt, belt * 0.85);
    // Lippen (liegen in der Textur bei UV ≈ 0.185/0.263): etwas satter und später glänzender
    #ifdef USE_MAP
      vec2 ld = (vMapUv - uLip.xy) / uLip.zw;
      float lr = (sampledDiffuseColor.r - 1.35 * sampledDiffuseColor.g) / (sampledDiffuseColor.r + 0.003);
      lipM = (1.0 - smoothstep(0.7, 1.0, dot(ld, ld))) * smoothstep(0.55, 0.66, lr) * (1.0 - clothM);
      diffuseColor.rgb *= mix(vec3(1.0), vec3(1.06, 0.9, 0.9), lipM);
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb * uSkin, cloth * shade, clothM);
  }
`;
const fragRough = /* glsl */ `
  #include <roughnessmap_fragment>
  {
    float leather = uFlags.z * vTop;
    float rCloth = mix(0.9, 0.48, leather);
    rCloth = mix(rCloth, 0.5, vShoe);
    // Haut: leicht seidiger Glanz statt Gummi-Matt, mit feiner Unruhe (Poren)
    float pore = fract(sin(dot(floor(vRest * 700.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float rSkin = 0.52 + pore * 0.12;
    roughnessFactor = mix(mix(rSkin, 0.3, lipM), rCloth, clothM);
  }
`;
// Haut wirkt lebendig: weiches Streulicht an Kanten (Ohren, Nase, Wangen leuchten im Gegenlicht leicht rötlich)
// und ein warmer Schimmer in den Schatten statt totem Grau (vereinfachte Subsurface-Streuung)
const fragSkinLight = /* glsl */ `
  {
    float skinM = 1.0 - clothM;
    vec3 vdir = normalize(vViewPosition);
    float rim = pow(1.0 - clamp(dot(normal, vdir), 0.0, 1.0), 3.0);
    // proportional zum einfallenden Licht → nachts kein Leuchten
    vec3 lit = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
    outgoingLight += skinM * lit * vec3(1.0, 0.42, 0.3) * (0.1 + rim * 0.55);
  }
  #include <opaque_fragment>
`;
const fragMetal = /* glsl */ `
  #include <metalnessmap_fragment>
  metalnessFactor *= 1.0 - clothM;
`;
const fragNormal = /* glsl */ `
  #ifdef USE_NORMALMAP_TANGENTSPACE
    vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
    mapN.xy *= normalScale * mix(1.0, 0.06, clothM);
    normal = normalize(tbn * mapN);
  #else
    #include <normal_fragment_maps>
  #endif
  {
    // Haut-Mikrorelief: feine Unruhe und Poren als Bump (nur nah – weiter weg ausgeblendet, sonst flimmert es)
    vec3 q = vRest * 900.0;
    float pit = smoothstep(0.62, 0.92, sNoise(q * 1.9 + 7.0));
    float H = (sNoise(q) * 0.5 + sNoise(q * 2.6) * 0.3 - pit * 0.8) * 0.000035;
    float fw = length(fwidth(vRest)) * 900.0;
    H *= (1.0 - clothM) * (1.0 - smoothstep(0.4, 1.3, fw)) * (1.0 - lipM * 0.7);
    vec3 sp = -vViewPosition;
    vec3 dpx = dFdx(sp), dpy = dFdy(sp);
    vec2 dH = vec2(dFdx(H) / max(length(dpx), 1e-6), dFdy(H) / max(length(dpy), 1e-6));
    vec3 sx = normalize(dpx), sy = normalize(dpy);
    vec3 R1 = cross(sy, normal), R2 = cross(normal, sx);
    float det = dot(sx, R1) * faceDirection;
    normal = normalize(abs(det) * normal - sign(det) * (dH.x * R1 + dH.y * R2));
  }
`;

function outfitMaterial(src: THREE.MeshStandardMaterial, o: Outfit, asset: BodyAsset, garments: boolean): THREE.MeshStandardMaterial {
  const L = asset.lines;
  // mit echter Kleidung darüber trägt die Unterlage nicht auf
  const inflate = garments ? 0 : 1 / asset.meshScale;
  const m = src.clone();
  m.side = THREE.FrontSide;
  const lin = (hex: string) => new THREE.Color(hex);
  const skin = lin(o.skin);
  const uniforms = {
    uSkin: { value: new THREE.Color(skin.r / asset.skinRef.r, skin.g / asset.skinRef.g, skin.b / asset.skinRef.b) },
    uLip: { value: asset.lipUv },
    uTop: { value: lin(o.jacket) },
    uPants: { value: lin(o.pants) },
    uShoes: { value: lin(o.shoes) },
    uFlags: { value: new THREE.Vector4(o.shortSleeves ? 1 : 0, o.shorts ? 1 : 0, o.jacketLeather ? 1 : 0, 0) },
    uInflate: { value: inflate },
    uShrink: { value: garments ? 1 / asset.meshScale : 0 },
    uBelt: { value: lin(o.jacketLeather ? '#2a1d14' : '#141414') },
    uL1: { value: new THREE.Vector4(L.waist, L.neck, L.ankle, o.shorts ? L.knee + 0.07 : L.ankle - 0.01) },
    uL2: { value: new THREE.Vector4(L.shoulder, o.shortSleeves ? L.shoulder + (L.elbow - L.shoulder) * 0.5 : L.wrist, L.wrist, 0) },
  };
  m.userData.wet = 'skin';
  m.onBeforeCompile = (shader) => {
    atmosUniforms(shader, m);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = vertexHead + shader.vertexShader.replace('#include <begin_vertex>', vertexBody);
    shader.fragmentShader = fragHead + shader.fragmentShader
      .replace('#include <map_fragment>', fragMap)
      .replace('#include <roughnessmap_fragment>', fragRough)
      .replace('#include <metalnessmap_fragment>', fragMetal)
      .replace('#include <normal_fragment_maps>', fragNormal)
      .replace('#include <opaque_fragment>', fragSkinLight);
  };
  m.customProgramCacheKey = () => 'human-outfit-3';
  m.userData.u = uniforms;
  return m;
}

// Glanzband im Haar (Kajiya-Kay): Haare glänzen quer zur Strähne – es entsteht der typische Lichtring
// um den Kopf. Zwei Glanzlichter: ein weißes, scharfes und ein breiteres in Haarfarbe (Licht im Haar).
// Strähnen laufen grob vom Scheitel nach unten; im Schatten (Gebäude) verschwindet der Glanz.
const HAIR_SHEEN = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
  {
    vec3 T = vHairUp - normal * dot(vHairUp, normal);
    T = length(T) > 1e-3 ? normalize(T) : vec3(0.0, 1.0, 0.0);
    vec3 V = normalize(vViewPosition);
    vec3 L = directionalLights[0].direction;
    vec3 Hh = normalize(L + V);
    vec3 T1 = normalize(T + normal * (0.1 + (hA - 0.5) * 0.3));
    vec3 T2 = normalize(T - normal * 0.16);
    float d1 = dot(T1, Hh), d2 = dot(T2, Hh);
    float s1 = pow(sqrt(max(0.0, 1.0 - d1 * d1)), 110.0);
    float s2 = pow(sqrt(max(0.0, 1.0 - d2 * d2)), 26.0);
    float nl = max(dot(normal, L), 0.0);
    float expect = dot(diffuseColor.rgb * directionalLights[0].color, vec3(0.333)) * nl * RECIPROCAL_PI;
    float lit = clamp(dot(reflectedLight.directDiffuse, vec3(0.333)) / max(expect, 1e-4), 0.0, 1.0) * smoothstep(0.0, 0.3, nl);
    vec3 tint = clamp(diffuseColor.rgb * 2.5, 0.0, 1.0);
    outgoingLight += directionalLights[0].color * lit * (s1 * 0.05 + s2 * 0.06 * tint) * (0.5 + 0.9 * hB);
  }
  #endif
`;
const hairMats = new Map<string, THREE.MeshStandardMaterial>();
function hairMaterial(src: THREE.MeshStandardMaterial, color: string): THREE.MeshStandardMaterial {
  const key = `${src.uuid}|${color}`;
  let m = hairMats.get(key);
  if (!m) {
    m = src.clone();
    // Haartextur ist grau (≈0.28 linear) → Farbe so skalieren, dass der Ton stimmt
    m.color = new THREE.Color(color).multiplyScalar(2.4);
    m.roughness = 0.5;
    m.side = THREE.FrontSide;
    // Strähnen: feine Streifen in Laufrichtung der Haare mit wechselnder Helligkeit und Glanz
    m.userData.wet = 'skin';
    m.onBeforeCompile = (shader) => {
      atmosUniforms(shader, m);
      shader.vertexShader = 'varying vec3 vHairP;\nvarying vec3 vHairUp;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vHairP = position;\n  vHairUp = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));');
      shader.fragmentShader = 'varying vec3 vHairP;\nvarying vec3 vHairUp;\nfloat hairH(float x) { return fract(sin(x * 0.37 + 1.7) * 43758.5453); }\n' + shader.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
  float hs = vHairP.x * 2400.0 + sin(vHairP.z * 60.0 + vHairP.y * 25.0) * 6.0;
  float hA = hairH(floor(hs)), hB = hairH(floor(hs * 0.31) + 17.0);
  float strand = 0.72 + 0.22 * hA + 0.16 * hB;
  diffuseColor.rgb *= strand;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor + (hA - 0.5) * 0.22, 0.4, 0.85);`)
        .replace('#include <opaque_fragment>', HAIR_SHEEN + '\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'hair-strands-2';
    hairMats.set(key, m);
  }
  return m;
}
/** Haarkarten (MakeHuman): Strähnen kommen aus der Textur (Alpha-Maske), dazu der Haar-Glanz */
function cardHairMaterial(src: THREE.MeshStandardMaterial, color: string): THREE.MeshStandardMaterial {
  const key = `card|${src.uuid}|${color}`;
  let m = hairMats.get(key);
  if (!m) {
    m = src.clone();
    m.color = new THREE.Color(color).multiplyScalar(2.2);
    m.roughness = 0.55;
    m.side = THREE.DoubleSide;
    m.alphaTest = 0.4;
    m.transparent = false;
    m.userData.wet = 'skin';
    m.onBeforeCompile = (shader) => {
      atmosUniforms(shader, m);
      shader.vertexShader = 'varying vec3 vHairUp;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vHairUp = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));');
      shader.fragmentShader = 'varying vec3 vHairUp;\nfloat hA = 0.5, hB = 0.5;\n' + shader.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
  hA = clamp(dot(diffuseColor.rgb, vec3(0.333)) / max(dot(diffuse, vec3(0.333)), 1e-3) * 1.6, 0.0, 1.0);`)
        .replace('#include <opaque_fragment>', HAIR_SHEEN + '\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'hair-cards-1';
    hairMats.set(key, m);
  }
  return m;
}
/** Bart: mehrere Fell-Lagen über der Haut; je Lage bleiben nur einzelne Haarpunkte stehen (Dichte zum Rand hin weniger) */
function beardMaterial(color: string): THREE.MeshStandardMaterial {
  const key = `beard2|${color}`;
  let m = hairMats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(1.35), roughness: 0.85, metalness: 0 });
    m.userData.wet = 'skin';
    m.onBeforeCompile = (shader) => {
      atmosUniforms(shader, m);
      shader.vertexShader = 'attribute vec4 color;\nvarying vec3 vBP;\nvarying vec2 vBD;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBP = position; vBD = color.xy;');
      shader.fragmentShader = `varying vec3 vBP;
varying vec2 vBD;
float bH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float bN(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bH(i), bH(i + vec3(1,0,0)), f.x), mix(bH(i + vec3(0,1,0)), bH(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(bH(i + vec3(0,0,1)), bH(i + vec3(1,0,1)), f.x), mix(bH(i + vec3(0,1,1)), bH(i + vec3(1,1,1)), f.x), f.y), f.z);
}
` + shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  {
    float h = vBD.y, dens = vBD.x;
    // feine Haarpunkte (≈0,6 mm), aus der Ferne weicher, damit nichts flimmert
    vec3 q = vBP * 1600.0;
    float far = clamp(fwidth(q.x) * 0.6, 0.0, 1.0);
    float n = mix(bN(q) * 0.7 + bN(q * 2.7 + 5.0) * 0.3, 0.42 + 0.35 * bN(vBP * 420.0 + 3.0), far);
    float thr = 0.22 + 0.5 * h + (1.0 - dens) * 0.75;
    if (n < thr) discard;
    // unten dunkler (Schatten zwischen den Haaren), Spitzen heller
    diffuseColor.rgb *= 0.45 + 0.75 * h + 0.25 * (n - thr);
  }`);
    };
    m.customProgramCacheKey = () => 'beard-fur-3';
    hairMats.set(key, m);
  }
  return m;
}
const accMats = new Map<string, THREE.MeshStandardMaterial>();
function accMaterial(color: string, rough = 0.8, metal = 0): THREE.MeshStandardMaterial {
  const key = `${color}|${rough}|${metal}`;
  let m = accMats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    accMats.set(key, m);
  }
  return m;
}

/** Frisur je Stil und Körper: kurze Schale als Ansatz (keine Kopfhaut zwischen den Strähnen), darüber Haarkarten */
const CARD_HAIR: Record<string, [string, string]> = {
  short: ['HairMH_short02_m', 'HairMH_short03_f'],
  long: ['HairMH_long01_f', 'HairMH_long01_f'],
  bun: ['HairMH_ponytail01_f', 'HairMH_ponytail01_f'],
  curly: ['HairMH_afro01_m', 'HairMH_afro01_m'],
  bob: ['HairMH_bob02_f', 'HairMH_bob02_f'],
};
function hairFor(style: string, body: BodyType): string[] {
  const cap = body === 'm' ? 'Hair_Buzzed' : 'Hair_BuzzedFemale';
  const card = CARD_HAIR[style];
  return card ? [cap, card[body === 'm' ? 0 : 1]] : [cap];
}

const LOCO = ['Idle', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'] as const;
/** Emotes mit eigener Schleifen-Animation (Hände hoch / Handschellen: Arme werden gezielt ausgerichtet) */
const POSE_CLIPS: Partial<Record<RigPose, string>> = {
  drive: 'Driving_Loop', ride: 'Sitting_Idle_Loop', lie: 'LayToIdle',
  dance: 'Dance_Loop', sit: 'Sitting_Idle_Loop', fold: 'Idle_FoldArms_Loop', phone: 'Idle_TalkingPhone_Loop',
  crouch: 'Crouch_Idle_Loop', talk: 'Idle_Talking_Loop', no: 'Idle_No_Loop', handsup: 'Idle_Loop', cuffed: 'Idle_Loop',
  wave: 'Idle_Loop', point: 'Idle_Loop', salute: 'Idle_Loop', cheer: 'Idle_Loop', facepalm: 'Idle_Loop', yes: 'Yes',
};
/** Armrichtungen im Figurenraum (+z vorne, +x links der Figur): [Oberarm, Unterarm] je Seite.
 *  `wave` = Unterarm schwingt um die Blickachse (Ausschlag in rad, Tempo in rad/s). */
type ArmAim = [THREE.Vector3, THREE.Vector3];
interface ArmPose { l?: ArmAim; r?: ArmAim; wave?: [number, number] }
const dirv = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
/** beide Arme gespiegelt (Angabe für links) */
const both = (up: THREE.Vector3, low: THREE.Vector3): ArmPose => ({ l: [up, low], r: [dirv(-up.x, up.y, up.z), dirv(-low.x, low.y, low.z)] });
const ARM_POSES: Partial<Record<RigPose, ArmPose>> = {
  handsup: both(dirv(0.62, 0.74, 0.12), dirv(0.06, 1, 0.08)),
  cuffed: both(dirv(0.2, -0.88, -0.42), dirv(-0.62, -0.22, -0.75)),
  cheer: { ...both(dirv(0.32, 0.94, 0.1), dirv(0.1, 1, 0.05)), wave: [0.3, 11] },
  wave: { r: [dirv(-0.82, 0.48, 0.22), dirv(-0.15, 1, 0.12)], wave: [0.5, 8] },
  point: { r: [dirv(-0.14, 0.1, 1), dirv(-0.06, 0.14, 1)] },
  salute: { r: [dirv(-0.86, 0.12, 0.5), dirv(0.72, 0.68, 0.05)] },
  facepalm: { r: [dirv(-0.18, -0.42, 0.89), dirv(0.28, 0.94, -0.12)] },
};
/** Zielen: Pistole (rechter Arm gestreckt, links stützt) und lange Waffen (Kolben an der Schulter) */
const AIM_ONE: ArmPose = { r: [dirv(-0.16, 0.06, 1), dirv(-0.04, 0.05, 1)], l: [dirv(-0.42, -0.02, 0.9), dirv(-0.62, 0.06, 0.78)] };
const AIM_TWO: ArmPose = { r: [dirv(-0.3, -0.62, 0.72), dirv(0.18, 0.12, 1)], l: [dirv(-0.24, -0.22, 0.95), dirv(-0.3, 0.08, 1)] };
/** Schlägerschwung: Ausholen über der rechten Schulter → Treffpunkt vorn → Durchschwingen nach links */
const SWING_KEYS: { t: number; p: ArmPose }[] = [
  { t: 0, p: { r: [dirv(-0.62, 0.05, 0.25), dirv(0.05, 0.92, -0.38)], l: [dirv(-0.3, -0.35, 0.85), dirv(-0.55, 0.72, 0.1)] } },
  { t: 0.32, p: { r: [dirv(-0.7, 0.2, 0.05), dirv(-0.1, 0.85, -0.5)], l: [dirv(-0.42, -0.2, 0.85), dirv(-0.62, 0.68, -0.1)] } },
  { t: 0.55, p: { r: [dirv(-0.15, -0.3, 0.94), dirv(0.15, -0.02, 1)], l: [dirv(0.12, -0.32, 0.94), dirv(-0.12, -0.04, 1)] } },
  { t: 1, p: { r: [dirv(0.48, -0.3, 0.82), dirv(0.94, 0.12, 0.1)], l: [dirv(0.62, -0.42, 0.5), dirv(0.85, 0.2, -0.38)] } },
];
const SWING_TIME = 0.5;
/** Schirm halten: Oberarm hängt leicht nach vorn, Unterarm schräg nach oben vor die Brust */
const UMBRELLA: ArmPose = { r: [dirv(-0.2, -0.82, 0.36), dirv(0.12, 0.72, 0.62)] };
let umbrellaGeo: { shaft: THREE.BufferGeometry; canopy: THREE.BufferGeometry; dark: THREE.MeshStandardMaterial } | null = null;
function umbrellaParts() {
  if (umbrellaGeo) return umbrellaGeo;
  const shaft = mergeGeometries([
    new THREE.CylinderGeometry(0.011, 0.011, 1.02, 6).translate(0, 0.45, 0),
    new THREE.TorusGeometry(0.035, 0.012, 5, 8, Math.PI).rotateZ(Math.PI).translate(0.035, -0.06, 0),
    new THREE.CylinderGeometry(0.016, 0.016, 0.1, 6).translate(0, -0.03, 0),
    new THREE.ConeGeometry(0.012, 0.09, 6).translate(0, 1.0, 0),
  ])!;
  // Bespannung: achteckiger, leicht gewölbter Schirm mit Rippen-Falten
  const canopy = new THREE.ConeGeometry(0.6, 0.24, 8, 2, true).translate(0, 0.86, 0);
  const pos = canopy.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    const r = Math.hypot(x, z);
    pos.setY(i, y + Math.sin(Math.min(1, r / 0.6) * Math.PI) * 0.05);
  }
  canopy.computeVertexNormals();
  umbrellaGeo = { shaft, canopy, dark: new THREE.MeshStandardMaterial({ color: '#1a1a1c', roughness: 0.4, metalness: 0.6 }) };
  return umbrellaGeo;
}
const _wq = new THREE.Quaternion(), _wz = new THREE.Vector3(0, 0, 1);
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _wu = new THREE.Vector3(), _wf = new THREE.Vector3(), _wx = new THREE.Vector3(), _wy = new THREE.Vector3(), _wm = new THREE.Matrix4();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _qr = new THREE.Quaternion();

/** Knochen so drehen, dass er (zum Kindknochen hin) in Weltrichtung `dir` zeigt; `w` = Überblendung */
function aimBone(bone: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3, w: number): void {
  const from = child.getWorldPosition(_v1).sub(bone.getWorldPosition(_v2)).normalize();
  const rot = _q1.setFromUnitVectors(from, dir);
  const world = _q2.multiplyQuaternions(rot, bone.getWorldQuaternion(_q2));
  const local = bone.parent!.getWorldQuaternion(_q3).invert().multiply(world);
  bone.quaternion.slerp(local, w);
  bone.updateMatrixWorld(true);
}

/** Blick heben (Bogenmaß): Anteil Nacken und Kopf */
const NECK_LIFT = 0.1, HEAD_LIFT = 0.12;
const IDLES = ['Idle_Loop', 'Idle_Loop', 'Idle_Loop', 'Idle_Loop', 'Idle_FoldArms_Loop', 'Idle_TalkingPhone_Loop', 'Idle_Talking_Loop'];

export class HumanModel implements CharacterRig {
  /** Kamera-Position (vom Spiel jedes Bild gesetzt) – weit entfernte Figuren animieren seltener */
  static readonly viewer = new THREE.Vector3(0, 1e5, 0);
  private animAcc = 0;
  private animTick = 0;
  /** Detailstufe: weit weg = vereinfachter Körper, Kleidung aufgemalt statt als eigenes Mesh */
  private lodFar = false;
  private bodyMesh: THREE.SkinnedMesh | null = null;
  private bodyFull: THREE.BufferGeometry | null = null;
  private garmentMesh: THREE.SkinnedMesh | null = null;
  private small: THREE.Object3D[] = [];
  private hairMeshes: { mesh: THREE.Mesh; full: THREE.BufferGeometry; lod: boolean }[] = [];
  private underlay: { painted: [number, number, number, THREE.Color]; dressed: [number, number, number, THREE.Color] } | null = null;
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private mixer: THREE.AnimationMixer;
  private loco: THREE.AnimationAction[] = [];
  private locoW = [1, 0, 0, 0];
  private oneShot: { a: THREE.AnimationAction; t: number; dur: number } | null = null;
  private ko: THREE.AnimationAction | null = null;
  private koW = 0;
  private knockedOut = false;
  private getUp: { a: THREE.AnimationAction; t: number; dur: number } | null = null;
  private punchSide = 1;
  private pose: RigPose = 'none';
  private bones: { pelvis: THREE.Object3D; head: THREE.Object3D } | null = null;
  private poseAct: THREE.AnimationAction | null = null;
  private poseW = 0;
  private poseOld: { a: THREE.AnimationAction; w: number } | null = null;
  private arms: { l: THREE.Object3D[]; r: THREE.Object3D[] } | null = null;
  private neckHead: [THREE.Object3D, THREE.Object3D] | null = null;
  private fingers: Record<'l' | 'r', { bone: THREE.Object3D; rest: THREE.Quaternion; k: number }[]> = { l: [], r: [] };
  private armW = 0;
  private armPose: ArmPose | null = null;
  private weapon: THREE.Object3D | null = null;
  private umbrella: THREE.Group | null = null;
  private twoHanded = false;
  private aiming = false;
  /** Schlägerschwung: Fortschritt 0..1 (≥ 1 = aus) */
  private swingT = 1;
  private swingPose: ArmPose = { r: [new THREE.Vector3(), new THREE.Vector3()], l: [new THREE.Vector3(), new THREE.Vector3()] };
  private asset: BodyAsset;
  private materials: THREE.Material[] = [];
  private extraGeos: THREE.BufferGeometry[] = [];
  private disposed = false;

  constructor(o: Outfit) {
    const bodyType: BodyType = o.body ?? 'm';
    const asset = this.asset = Models.bodies[bodyType]!;
    const inst = SkeletonUtils.clone(asset.gltf.scene);
    this.root.add(this.body);
    this.body.add(inst);
    const build = o.build ?? 1;
    const height = o.height ?? 1;
    this.body.scale.set(build * (bodyType === 'f' ? 0.98 : 1), height, build);

    // Kleidung: Art des Oberteils/der Hose; die Körper-Unterlage bekommt passende Farben
    const topKind = topKindOf(o), bottom = bottomKindOf(o), short = shortSleevesOf(o, topKind);
    const shirt = o.shirt ?? (new THREE.Color(o.jacket).getHSL({ h: 0, s: 0, l: 0 }).l < 0.3 ? '#e9e5dd' : '#1b1b1d');
    // bis die Kleidung genäht ist (Worker, meist wenige Millisekunden), zeigt die Unterlage das Outfit aufgemalt
    const painted: Outfit = { ...o, jacketLeather: topKind === 'jacket', shortSleeves: short, shorts: bottom === 'shorts' };
    let bodyMesh: THREE.SkinnedMesh | null = null;
    inst.traverse((obj) => {
      const mesh = obj as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh && mesh.geometry.attributes.cloth) bodyMesh = mesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = true;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mesh.geometry.attributes.cloth) {
        mesh.material = outfitMaterial(mat, painted, asset, false);
        this.materials.push(mesh.material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      } else if (/brow/i.test(mesh.name) || /hair/i.test(mat.name)) {
        mesh.material = hairMaterial(mat, darker(o.hair));
        mesh.castShadow = false;
        this.small.push(mesh);
      } else {
        mesh.castShadow = false;
        if (/eye/i.test(mesh.name) || /eye/i.test(mat.name)) {
          mesh.material = eyeMaterial(mat, eyeColorOf(o));
          this.small.push(mesh);
        }
      }
    });

    if (bodyMesh) {
      const bm = bodyMesh as THREE.SkinnedMesh;
      this.bodyMesh = bm;
      this.bodyFull = bm.geometry;
      void garmentGeometryAsync(asset, bodyType, topKind, short, bottom).then((geo) => {
        if (this.disposed) return;
        const gm = new THREE.SkinnedMesh(geo, garmentMaterial(o, topKind, bottom, asset));
        gm.position.copy(bm.position);
        gm.quaternion.copy(bm.quaternion);
        gm.scale.copy(bm.scale);
        gm.castShadow = true;
        gm.receiveShadow = true;
        gm.name = 'garments';
        bm.parent!.add(gm);
        gm.bind(bm.skeleton, bm.bindMatrix);
        this.materials.push(gm.material as THREE.Material);
        // Unterlage: trägt nicht mehr auf, Füße eingezogen, unter der Jacke das Shirt
        this.garmentMesh = gm;
        const u = (bm.material as THREE.MeshStandardMaterial).userData.u;
        if (u) {
          const painted: [number, number, number, THREE.Color] = [u.uInflate.value, u.uShrink.value, u.uFlags.value.z, u.uTop.value.clone()];
          u.uInflate.value = 0;
          u.uShrink.value = 1 / asset.meshScale;
          u.uFlags.value.z = 0;
          if (topKind === 'jacket') u.uTop.value.set(shirt);
          this.underlay = { painted, dressed: [u.uInflate.value, u.uShrink.value, u.uFlags.value.z, u.uTop.value.clone()] };
        }
        if (this.lodFar) { this.lodFar = false; this.setLod(true); }
      });
    }

    // Kopfschmuck am Kopfknochen (Geometrie im Figurenraum → in Knochenraum umrechnen)
    const headBone = inst.getObjectByName('Head')!;
    const pelvisBone = inst.getObjectByName('pelvis');
    if (pelvisBone) this.bones = { pelvis: pelvisBone, head: headBone };
    const toHead = asset.headRest.clone().invert();
    const attach = (geo: THREE.BufferGeometry, mat: THREE.Material, model = new THREE.Matrix4(), shadow = true) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.multiplyMatrices(toHead, model);
      mesh.castShadow = shadow;
      headBone.add(mesh);
      return mesh;
    };
    const hb = asset.head;
    const hc = hb.getCenter(new THREE.Vector3());
    const hs = hb.getSize(new THREE.Vector3());
    const style = o.hairStyle ?? 'short';
    const covered = o.headwear === 'cap' || o.headwear === 'beanie' || o.headwear === 'police';
    let hairNames = hairFor(style, bodyType);
    // unter Cap/Mütze nur kurzes Haar, damit nichts durch den Stoff sticht (lange Haare hängen heraus)
    if (covered && !(bodyType === 'f' && style === 'long')) hairNames = hairFor('buzz', bodyType);
    if (o.beard && bodyType === 'm') hairNames = [...hairNames, 'Hair_Beard'];
    let hairTop = hb.max.y;
    for (const n of hairNames) {
      const h = Models.hair.get(n);
      if (!h) continue;
      // Bart am ganzen Kopf ausrichten, Frisuren am Schädel (Gesichtsform spielt für sie keine Rolle)
      const beard = n === 'Hair_Beard';
      const nb = Models.bodies[h.native]!;
      const nh = beard ? nb.head : nb.skull;
      const own = beard ? hb : asset.skull;
      const fit = fitMatrix(nh, own, nh.min.distanceTo(own.min) + nh.max.distanceTo(own.max) > 0.004);
      const hm = attach(h.geo, beard ? beardMaterial(o.hair) : n.startsWith('HairMH_') ? cardHairMaterial(h.material, o.hair) : hairMaterial(h.material, o.hair), fit);
      // Bart-Lagen und Haarkarten nicht vereinfachen (Fern-Stufe würde Strähnen und Lagen zerreißen)
      this.hairMeshes.push({ mesh: hm, full: h.geo, lod: !beard && !n.startsWith('HairMH_') });
      if (n !== 'Hair_Beard') hairTop = Math.max(hairTop, h.geo.boundingBox!.clone().applyMatrix4(fit).max.y);
    }

    // Kopf als Ellipsoid: Halbachsen aus der Kopfbox (Nase/Kinn etwas abgezogen)
    const rx = hs.x * 0.5, rz = hs.z * 0.46;
    const accent = o.accent;
    const top = Math.max(hb.max.y, hairTop - 0.012);
    if (o.headwear === 'cap') {
      const h = 0.085;
      const parts = capGeometry(rx * 1.16, rz * 1.12, h);
      this.extraGeos.push(parts.crown, parts.brim, parts.button, parts.strap);
      const cm = capMaterials(accent, rx * 1.16, h);
      const at = new THREE.Matrix4().makeTranslation(hc.x, top - h * 0.92, hc.z - 0.006);
      attach(parts.crown, cm.cloth, at);
      attach(parts.brim, cm.brim, at);
      attach(parts.button, cm.cloth, at, false);
      this.small.push(attach(parts.strap, cm.strap, at, false));
    } else if (o.headwear === 'police') {
      const ry = o.headwear === 'police' ? 0.07 : 0.085;
      const cy = top - ry * 0.92;
      const dome = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(rx * 1.16, ry, rz * 1.12);
      this.extraGeos.push(dome);
      const col = o.headwear === 'police' ? '#141c2c' : accent;
      attach(dome, accMaterial(col, 0.75), new THREE.Matrix4().makeTranslation(hc.x, cy, hc.z - 0.006));
      const brim = new THREE.CylinderGeometry(1, 1, 0.01, 20, 1, false, -Math.PI / 2, Math.PI).scale(rx * 1.05, 1, rz * 0.62);
      this.extraGeos.push(brim);
      const bm = new THREE.Matrix4().makeTranslation(hc.x, cy + 0.006, hc.z + rz * 0.95).multiply(new THREE.Matrix4().makeRotationX(0.12));
      attach(brim, accMaterial(o.headwear === 'police' ? '#0a0a0a' : col, 0.6), bm);
      if (o.headwear === 'police') {
        const crown = new THREE.CylinderGeometry(1.06, 1, 0.045, 24).scale(rx * 1.18, 1, rz * 1.14);
        const band = new THREE.CylinderGeometry(1.005, 1.005, 0.022, 24, 1, true).scale(rx * 1.18, 1, rz * 1.14);
        this.extraGeos.push(crown, band);
        attach(crown, accMaterial('#141c2c', 0.7), new THREE.Matrix4().makeTranslation(hc.x, cy + 0.045, hc.z - 0.006));
        attach(band, accMaterial('#c9a24a', 0.35, 0.8), new THREE.Matrix4().makeTranslation(hc.x, cy + 0.032, hc.z - 0.006), false);
      }
    } else if (o.headwear === 'beanie') {
      const ry = 0.11;
      const g = new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(rx * 1.18, ry, rz * 1.15);
      this.extraGeos.push(g);
      attach(g, accMaterial(accent, 0.95), new THREE.Matrix4().makeTranslation(hc.x, top - ry * 0.95, hc.z - 0.01));
    } else if (o.headwear === 'bandana') {
      const g = new THREE.TorusGeometry(1, 0.13, 8, 28).rotateX(Math.PI / 2).scale(rx * 1.06, 0.12, rz * 1.1);
      this.extraGeos.push(g);
      attach(g, accMaterial(accent, 0.85), new THREE.Matrix4().makeTranslation(hc.x, asset.eyes.y + 0.045, hc.z - 0.008));
    }
    if (o.glasses) {
      const gl = sunglassesGeometry(bodyType, hb, asset.eyes);
      const gm = sunglassesMaterials();
      this.small.push(attach(gl.frame, gm.frame, undefined, false), attach(gl.lens, gm.lens, undefined, false));
    }

    // Armbanduhr links – nur sichtbar, wenn der Unterarm frei ist (kurze Ärmel)
    if (wearsWatch(o) && short && this.bodyFull) {
      const w = watchFor(bodyType, asset, this.bodyFull, o.jacketLeather === true || hashOf(o.shoes) % 2 === 0);
      const fore = inst.getObjectByName('lowerarm_l');
      if (w && fore) {
        const toFore = w.rest.clone().invert();
        const wm = watchMaterials();
        for (const [g, m] of [[w.geo.metal, wm.steel], [w.geo.band, wm.leather], [w.geo.dial, wm.dial]] as const) {
          if (!g) continue;
          const mesh = new THREE.Mesh(g, m);
          mesh.matrixAutoUpdate = false;
          mesh.matrix.copy(toFore);
          mesh.castShadow = false;
          fore.add(mesh);
          this.small.push(mesh);
        }
      }
    }

    // Schmuck: Kette an der Brust, Ohrringe am Kopf
    const jw = jewelryOf(o);
    if (jw !== 'none' && this.bodyFull) {
      const restA = this.bodyFull.getAttribute('rest') as THREE.BufferAttribute | undefined;
      const jm = jewelryMaterials()[goldJewelry(o) ? 'gold' : 'silver'];
      if (restA && (jw === 'chain' || jw === 'both')) {
        const chest = inst.getObjectByName('spine_03');
        const key = `chain|${bodyType}`;
        if (!jewelCache.has(key)) jewelCache.set(key, chainGeometry(restA.array as Float32Array, asset.lines.neck, bodyType === 'm' ? 0.026 : 0.012));
        const g = jewelCache.get(key);
        const src = asset.gltf.scene.getObjectByName('spine_03');
        if (g && chest && src) {
          asset.gltf.scene.updateMatrixWorld(true);
          const mesh = new THREE.Mesh(g, jm);
          mesh.matrixAutoUpdate = false;
          mesh.matrix.copy(src.matrixWorld).invert();
          mesh.castShadow = false;
          chest.add(mesh);
          this.small.push(mesh);
        }
      }
      if (restA && (jw === 'earrings' || jw === 'both')) {
        const key = `ear|${bodyType}`;
        if (!jewelCache.has(key)) jewelCache.set(key, earringGeometry(restA.array as Float32Array, hb, asset.eyes, bodyType === 'f'));
        const g = jewelCache.get(key);
        if (g) this.small.push(attach(g, jm, undefined, false));
      }
    }

    const arm = (side: 'l' | 'r') => ['upperarm_', 'lowerarm_', 'hand_'].map((n) => inst.getObjectByName(n + side)).filter((b): b is THREE.Object3D => !!b);
    const al = arm('l'), ar = arm('r');
    if (al.length === 3 && ar.length === 3) this.arms = { l: al, r: ar };
    // Nacken/Kopf (Blick geradeaus) und Finger (lockere Hand statt Faust) für die Nachkorrektur
    const neck = inst.getObjectByName('neck_01');
    if (neck) this.neckHead = [neck, headBone];
    for (const side of ['l', 'r'] as const) {
      for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) for (const j of ['01', '02', '03']) {
        const b = inst.getObjectByName(`${f}_${j}_${side}`);
        if (b) this.fingers[side].push({ bone: b, rest: b.quaternion.clone(), k: f === 'thumb' ? 0.4 : j === '01' ? 0.6 : 0.75 });
      }
    }

    // Animationen
    this.mixer = new THREE.AnimationMixer(inst);
    const idle = IDLES[Math.floor(Math.random() * IDLES.length)];
    for (const n of LOCO) {
      const clip = asset.clips.get(n === 'Idle' ? idle : n) ?? asset.clips.get('Idle_Loop')!;
      const a = this.mixer.clipAction(clip);
      a.play();
      a.time = Math.random() * clip.duration;
      a.setEffectiveWeight(n === 'Idle' ? 1 : 0);
      this.loco.push(a);
    }
    this.update(0, 0);
  }

  /** Detailstufe umschalten (mit Hysterese im Aufrufer) */
  private setLod(far: boolean): void {
    if (far === this.lodFar) return;
    this.lodFar = far;
    for (const s of this.small) s.visible = !far;
    if (this.bodyMesh && this.bodyFull) {
      const low = far ? lodGeometry(this.bodyFull, 0.22, 0.02) : null;
      this.bodyMesh.geometry = low ?? this.bodyFull;
    }
    if (this.garmentMesh) this.garmentMesh.visible = !far;
    for (const h of this.hairMeshes) h.mesh.geometry = (far && h.lod ? lodGeometry(h.full, 0.3, 0.03) : null) ?? h.full;
    const u = (this.bodyMesh?.material as THREE.MeshStandardMaterial | undefined)?.userData.u;
    if (u && this.underlay) {
      const [inf, shr, fz, top] = far ? this.underlay.painted : this.underlay.dressed;
      u.uInflate.value = inf;
      u.uShrink.value = shr;
      u.uFlags.value.z = fz;
      u.uTop.value.copy(top);
    }
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }

  dispose(): void {
    this.disposed = true;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
    for (const m of this.materials) m.dispose();
    for (const g of this.extraGeos) g.dispose();
  }

  private play(name: string, fade = 0.08): { a: THREE.AnimationAction; t: number; dur: number } | null {
    const clip = this.asset.clips.get(name);
    if (!clip) return null;
    const a = this.mixer.clipAction(clip);
    a.reset();
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    a.play();
    void fade;
    return { a, t: 0, dur: clip.duration };
  }

  punch(): void {
    if (this.knockedOut) return;
    this.punchSide = -this.punchSide;
    const name = this.punchSide > 0 ? 'Punch_Cross' : Math.random() < 0.3 ? 'Melee_Hook' : 'Punch_Jab';
    this.stopOneShot();
    this.oneShot = this.play(name);
    if (this.oneShot) this.oneShot.a.timeScale = 1.35;
  }

  /** Schlag mit dem Baseballschläger: Oberkörper dreht mit (Haken), Arme folgen dem Schwung */
  swing(): void {
    if (this.knockedOut) return;
    this.stopOneShot();
    this.oneShot = this.play('Melee_Hook');
    if (this.oneShot) this.oneShot.a.timeScale = 1.1;
    this.swingT = 0;
  }

  private updateSwing(dt: number): void {
    this.swingT = Math.min(1, this.swingT + dt / SWING_TIME);
    const t = this.swingT;
    let i = 0;
    while (i < SWING_KEYS.length - 2 && t > SWING_KEYS[i + 1].t) i++;
    const a = SWING_KEYS[i], b = SWING_KEYS[i + 1];
    let k = THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);
    k = k * k * (3 - 2 * k);
    for (const side of ['l', 'r'] as const) {
      for (let j = 0; j < 2; j++) this.swingPose[side]![j].copy(a.p[side]![j]).lerp(b.p[side]![j], k).normalize();
    }
  }

  hit(): void {
    if (this.knockedOut || (this.oneShot && this.oneShot.t < 0.2)) return;
    this.stopOneShot();
    this.oneShot = this.play(Math.random() < 0.5 ? 'Hit_Chest' : 'Hit_Head');
  }

  setKnockedOut(v: boolean): void {
    if (v === this.knockedOut) return;
    this.knockedOut = v;
    if (v) {
      this.stopOneShot();
      this.getUp?.a.stop();
      this.getUp = null;
      const p = this.play('Death01');
      this.ko = p?.a ?? null;
      this.koW = 0;
    } else {
      this.getUp = this.play('LayToIdle');
      if (this.getUp) this.getUp.a.timeScale = 1.4;
    }
  }

  seatBones(): { pelvis: THREE.Object3D; head: THREE.Object3D } | null {
    return this.bones;
  }

  setWeapon(obj: THREE.Object3D | null, twoHanded: boolean): void {
    this.weapon?.removeFromParent();
    this.weapon = obj;
    this.twoHanded = twoHanded;
    if (obj) this.root.add(obj);
  }

  setAim(on: boolean): void {
    this.aiming = on;
  }

  /** Waffe in die rechte Hand legen: Lauf entlang des Unterarms, Oberseite nach oben (hängt der Arm, nach vorn) */
  private placeWeapon(): void {
    const w = this.weapon!;
    if (!this.arms) { w.visible = false; return; }
    const [, la, hand] = this.arms.r;
    hand.updateWorldMatrix(true, false);
    const hp = this.root.worldToLocal(hand.getWorldPosition(_v1));
    const lp = this.root.worldToLocal(la.getWorldPosition(_v2));
    const z = _v3.subVectors(hp, lp).normalize();
    const up = _wu.set(0, 1, 0).addScaledVector(_wf.set(0, 0, 1), Math.max(0, -z.y) * 2.2);
    const x = _wx.crossVectors(up, z);
    if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
    x.normalize();
    const y = _wy.crossVectors(z, x);
    _wm.makeBasis(x, y, z);
    w.quaternion.setFromRotationMatrix(_wm);
    w.position.copy(hp).addScaledVector(z, 0.075).addScaledVector(y, -0.01);
  }

  setPose(p: RigPose): void {
    if (p === this.pose) return;
    this.pose = p;
    if (this.poseAct) {
      if (this.poseOld) this.poseOld.a.stop();
      this.poseOld = { a: this.poseAct, w: this.poseW };
    }
    this.poseAct = null;
    this.poseW = 0;
    const name = POSE_CLIPS[p];
    const clip = name ? this.asset.clips.get(name) : undefined;
    if (clip) {
      // eigene Aktion (nicht die Bewegungs-Schleife), damit sich die Gewichte nicht stören
      const a = this.mixer.clipAction(clip.clone());
      a.reset();
      a.setLoop(THREE.LoopRepeat, Infinity);
      a.setEffectiveWeight(0);
      a.play();
      // Liegen: erstes Bild von „Aufstehen aus dem Liegen“ festhalten
      if (p === 'lie') { a.time = 0; a.timeScale = 0; }
      this.poseAct = a;
    }
    if (ARM_POSES[p]) this.armPose = ARM_POSES[p]!;
  }

  private stopOneShot(): void {
    if (this.oneShot) {
      this.oneShot.a.stop();
      this.oneShot = null;
    }
  }

  /** @param speed aktuelle Geschwindigkeit in m/s */
  update(dt: number, speed: number): void {
    // Zielgewichte: Stehen / Gehen / Joggen / Sprinten
    const target = [0, 0, 0, 0];
    if (speed < 0.2) target[0] = 1;
    else if (speed < 2.6) target[1] = 1;
    else if (speed < 5.8) target[2] = 1;
    else target[3] = 1;
    const k = Math.min(1, dt * 7);
    for (let i = 0; i < 4; i++) this.locoW[i] += (target[i] - this.locoW[i]) * k;
    this.loco[1].timeScale = THREE.MathUtils.clamp(speed / 1.45, 0.6, 1.6);
    this.loco[2].timeScale = THREE.MathUtils.clamp(speed / 3.9, 0.75, 1.5);
    this.loco[3].timeScale = THREE.MathUtils.clamp(speed / 6.8, 0.8, 1.35);

    // Einmal-Animationen (Schlag, Treffer) überblenden den Bewegungsablauf
    let over = 0;
    if (this.oneShot) {
      const o = this.oneShot;
      o.t += dt * o.a.timeScale;
      const fadeIn = Math.min(1, o.t / 0.06);
      const fadeOut = Math.min(1, (o.dur - o.t) / 0.15);
      over = Math.max(0, Math.min(fadeIn, fadeOut));
      o.a.setEffectiveWeight(over);
      if (o.t >= o.dur) this.stopOneShot();
    }
    // K.O.: Umfallen, liegen bleiben; danach Aufstehen
    if (this.ko) {
      this.koW += ((this.knockedOut ? 1 : 0) - this.koW) * Math.min(1, dt * (this.knockedOut ? 10 : 6));
      if (!this.knockedOut && this.getUp) this.koW = 0;
      this.ko.setEffectiveWeight(this.koW);
      if (!this.knockedOut && this.koW < 0.01 && !this.getUp) {
        this.ko.stop();
        this.ko = null;
      }
    }
    let up = 0;
    if (this.getUp) {
      const g = this.getUp;
      g.t += dt * g.a.timeScale;
      up = Math.min(1, (g.dur - g.t) / 0.3);
      g.a.setEffectiveWeight(Math.max(0, up));
      if (g.t >= g.dur) {
        g.a.stop();
        this.getUp = null;
        this.ko?.stop();
        this.ko = null;
      }
    }
    // Emote: im Stand voll, beim Laufen ausgeblendet (Hände hoch/Handschellen gelten auch beim Gehen)
    const still = speed < 0.4 && !this.knockedOut && !this.getUp;
    const pk = Math.min(1, dt * 5);
    if (this.poseAct) {
      this.poseW += ((still ? 1 : 0) - this.poseW) * pk;
      this.poseAct.setEffectiveWeight(this.poseW * (1 - over));
    }
    if (this.poseOld) {
      this.poseOld.w -= pk * Math.max(0.2, this.poseOld.w);
      this.poseOld.a.setEffectiveWeight(Math.max(0, this.poseOld.w));
      if (this.poseOld.w <= 0.01) { this.poseOld.a.stop(); this.mixer.uncacheAction(this.poseOld.a.getClip()); this.poseOld = null; }
    }
    const swinging = this.swingT < 1 && !this.knockedOut;
    if (swinging) this.updateSwing(dt);
    const aimNow = (this.aiming && !this.knockedOut && !!this.weapon) || swinging;
    if (swinging) this.armPose = this.swingPose;
    else if (aimNow) this.armPose = this.twoHanded ? AIM_TWO : AIM_ONE;
    else if (ARM_POSES[this.pose]) this.armPose = ARM_POSES[this.pose]!;
    const brolly = !!this.umbrella && !this.weapon && !this.knockedOut && this.pose === 'none';
    if (brolly && !aimNow && !swinging) this.armPose = UMBRELLA;
    if (this.umbrella) this.umbrella.visible = brolly;
    const armOn = (aimNow || !!ARM_POSES[this.pose] || brolly) && !this.knockedOut;
    this.armW += ((armOn ? (swinging && this.swingT > 0.85 ? 0.4 : 1) : 0) - this.armW) * Math.min(1, dt * (swinging ? 22 : aimNow ? 14 : 5));
    const busy = Math.max(over, this.ko ? this.koW : 0, this.getUp ? Math.max(0, up) : 0, this.poseAct ? this.poseW : 0, this.poseOld ? this.poseOld.w : 0);
    for (let i = 0; i < 4; i++) {
      const w = this.locoW[i] * (1 - busy);
      this.loco[i].setEffectiveWeight(w);
      this.loco[i].enabled = w > 0.002 || i === 0;
    }
    // Animations-Detailstufe: nah jedes Bild, mittel jedes 2., fern jedes 4., sehr fern und unsichtbar jedes 8.
    const e = this.root.matrixWorld.elements;
    const v = HumanModel.viewer;
    const d2 = (e[12] - v.x) ** 2 + (e[14] - v.z) ** 2;
    const step = !this.root.parent?.visible || !this.root.visible ? 8 : d2 < 22 * 22 ? 1 : d2 < 48 * 48 ? 2 : d2 < 80 * 80 ? 4 : 8;
    this.setLod(this.lodFar ? d2 > 22 * 22 : d2 > 27 * 27);
    this.animAcc += dt;
    const mixed = ++this.animTick >= step;
    if (mixed) {
      this.mixer.update(this.animAcc);
      this.animAcc = 0;
      this.animTick = 0;
      // Nachkorrektur nur in der Nähe (dort sieht man Gesicht und Hände) und im normalen Bewegungsablauf
      const calm = (1 - busy) * (1 - this.armW) * (this.knockedOut ? 0 : 1);
      if (step === 1 && calm > 0.01) this.relax(calm, !!this.weapon, this.twoHanded);
    }
    if (this.arms && this.armPose && this.armW > 0.01 && (mixed || this.armW < 0.99 || aimNow) && this.root.parent?.visible !== false) this.applyArms();
    if (this.weapon && this.root.visible) this.placeWeapon();
    if (brolly && this.arms && this.root.visible) {
      // Griff in der Hand, Schirm senkrecht (leicht nach vorn gegen den Regen)
      const hand = this.arms.r[2];
      this.umbrella!.position.copy(this.root.worldToLocal(hand.getWorldPosition(_v1)));
      // Wind: Schirm gegen den Wind neigen und in Böen wackeln
      const w = ATMOS.wind.value;
      if (w.z > 0.2) {
        const k = (w.z - 0.2) * 0.55;
        const t = performance.now() / 1000 + this.root.id;
        const wob = 1 + 0.35 * Math.sin(t * 3.1) * Math.sin(t * 1.3);
        // Weltrichtung → Richtung im Körper (nur Drehung um die Hochachse)
        this.root.getWorldQuaternion(_q1);
        _v1.set(-w.x, 0, -w.y).applyQuaternion(_q1.invert());
        this.umbrella!.rotation.set(0.12 + _v1.z * k * wob, 0, -_v1.x * k * wob);
      } else this.umbrella!.rotation.set(0.12, 0, 0);
    }
  }

  setUmbrella(color: string | null): void {
    if (!color) {
      if (this.umbrella) { this.umbrella.removeFromParent(); ((this.umbrella.children[1] as THREE.Mesh).material as THREE.Material).dispose(); }
      this.umbrella = null;
      return;
    }
    if (this.umbrella) return;
    const p = umbrellaParts();
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(p.shaft, p.dark);
    const clothMat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, side: THREE.DoubleSide });
    clothMat.userData.wet = 'car'; // Regenperlen auf dem Stoff
    const cloth = new THREE.Mesh(p.canopy, clothMat);
    cloth.castShadow = true;
    g.add(shaft, cloth);
    g.rotation.x = 0.12;
    this.root.add(g);
    this.umbrella = g;
  }

  /** Kopf etwas anheben (die Stehanimation lässt den Blick nach unten sinken) und Finger lockern (Faust → leicht gekrümmt) */
  private relax(w: number, armed: boolean, twoHanded: boolean): void {
    if (this.neckHead) {
      // um die Querachse der Figur: Nacken und Kopf teilen sich die Drehung
      const [neck, head] = this.neckHead;
      neck.parent!.updateWorldMatrix(true, false);
      this.root.matrixWorld.decompose(_v1, _q1, _v2);
      const across = _v3.set(1, 0, 0).applyQuaternion(_q1);
      for (const [b, ang] of [[neck, NECK_LIFT], [head, HEAD_LIFT]] as const) {
        b.parent!.matrixWorld.decompose(_v1, _qr, _v2);
        _v1.copy(across).applyQuaternion(_qr.invert()).normalize();
        b.quaternion.premultiply(_q2.setFromAxisAngle(_v1, -ang * w));
        b.updateMatrixWorld(true);
      }
    }
    for (const side of ['l', 'r'] as const) {
      // Hand an der Waffe bleibt geschlossen
      if (armed && (side === 'r' || twoHanded)) continue;
      for (const f of this.fingers[side]) f.bone.quaternion.slerp(f.rest, f.k * w);
    }
  }

  /** Arme nach der Animation in die Emote-Haltung drehen (Hände hoch, Hände auf dem Rücken) */
  private applyArms(): void {
    const pose = this.armPose!;
    this.root.updateMatrixWorld(true);
    _qr.setFromRotationMatrix(this.root.matrixWorld);
    const sw = pose.wave ? Math.sin(performance.now() / 1000 * pose.wave[1]) * pose.wave[0] : 0;
    for (const side of ['l', 'r'] as const) {
      const aim = pose[side];
      if (!aim) continue;
      const [ua, la, hand] = this.arms![side];
      aimBone(ua, la, _v3.copy(aim[0]).applyQuaternion(_qr), this.armW);
      _v3.copy(aim[1]);
      if (sw) _v3.applyQuaternion(_wq.setFromAxisAngle(_wz, side === 'r' ? sw : -sw));
      aimBone(la, hand, _v3.applyQuaternion(_qr), this.armW);
    }
  }
}

const jewelCache = new Map<string, THREE.BufferGeometry | null>();
const hashOf = (t: string) => { let h = 0; for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
const watchCache = new Map<string, { geo: ReturnType<typeof watchGeometry>; rest: THREE.Matrix4 } | null>();
/** Uhr-Geometrie je Körper und Armband (Handgelenk am Modell ausgemessen) */
function watchFor(body: BodyType, asset: BodyAsset, geo: THREE.BufferGeometry, steel: boolean) {
  const key = `${body}|${steel}`;
  if (watchCache.has(key)) return watchCache.get(key)!;
  let out: { geo: ReturnType<typeof watchGeometry>; rest: THREE.Matrix4 } | null = null;
  const scene = asset.gltf.scene;
  scene.updateMatrixWorld(true);
  const hand = scene.getObjectByName('hand_l'), fore = scene.getObjectByName('lowerarm_l');
  const rest = geo.getAttribute('rest') as THREE.BufferAttribute | undefined;
  if (hand && fore && rest) {
    const fit: WristFit | null = measureWrist(rest.array as Float32Array, new THREE.Vector3().setFromMatrixPosition(hand.matrixWorld), new THREE.Vector3().setFromMatrixPosition(fore.matrixWorld));
    if (fit) out = { geo: watchGeometry(fit, steel), rest: fore.matrixWorld.clone() };
  }
  watchCache.set(key, out);
  return out;
}

/** Augenbrauen/Bart etwas dunkler als das Haupthaar */
function darker(hex: string): string {
  return '#' + new THREE.Color(hex).multiplyScalar(0.75).getHexString();
}

/** Frisur eines anderen Körpers auf diesen Kopf anpassen (Skalieren + Verschieben). */
function fitMatrix(from: THREE.Box3, to: THREE.Box3, needed: boolean): THREE.Matrix4 {
  if (!needed) return new THREE.Matrix4();
  const fs = from.getSize(new THREE.Vector3());
  const ts = to.getSize(new THREE.Vector3());
  const s = new THREE.Vector3(ts.x / fs.x, ts.y / fs.y, ts.z / fs.z);
  const fc = from.getCenter(new THREE.Vector3());
  const tc = to.getCenter(new THREE.Vector3());
  return new THREE.Matrix4().makeTranslation(tc.x, tc.y, tc.z)
    .multiply(new THREE.Matrix4().makeScale(s.x * 1.02, s.y * 1.02, s.z * 1.02))
    .multiply(new THREE.Matrix4().makeTranslation(-fc.x, -fc.y, -fc.z));
}
