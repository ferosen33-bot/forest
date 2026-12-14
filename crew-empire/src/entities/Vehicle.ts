// Fahrzeuge: Modell (prozedural, glänzender Lack mit Klarlack-Schicht) + Arcade-Fahrphysik
// mit Driften, Federung (Wanken/Nicken), lenkenden Vorderrädern, Bremslichtern und Blaulicht.
import { EMPTY_CRAWL, PLUS_BOOST } from '../game/Fuel';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { City } from '../world/City';
import { Models, toFloat } from '../world/Models';
import type { Character } from './Character';
import { contactShadowTexture, dashTexture, interiorGeometry, wheelGeometry, wheelLowGeometry, type RimStyle, type SeatLayout } from './CarParts';
import type { CharacterRig } from './CharacterModel';
import { cleanNormals, loopSubdivide } from './Subdivide';
import { bodyDetails, carAddOns, doorLayout, removeCoveredFloors, farBody, farWheels, plateGeometry, plateMaterial } from './CarDetails';
import { cutDriverDoor, type DoorParts } from './CarDoor';
import { ensureLampUv, headlightMaterial, LAMP_UNIFORMS, setTailBrake, tailMaterial } from './CarLights';
import { atmosUniforms } from '../world/Atmosphere';

export type VehicleKind = 'sedan' | 'sport' | 'suv' | 'taxi' | 'police' | 'van' | 'muscle';

export interface VehicleSpec {
  label: string;
  length: number;
  width: number;
  bodyH: number;
  cabinLen: number;
  cabinH: number;
  cabinZ: number;
  wheelR: number;
  maxSpeed: number; // m/s
  accel: number;
  grip: number;
  colors: string[];
}

export const SPECS: Record<VehicleKind, VehicleSpec> = {
  sedan: { label: 'Limousine', length: 4.75, width: 1.9, bodyH: 0.62, cabinLen: 2.4, cabinH: 0.58, cabinZ: -0.25, wheelR: 0.36, maxSpeed: 38, accel: 9, grip: 7,
    colors: ['#e8e8ea', '#0c0c0e', '#8d9095', '#6e0d14', '#0f2147', '#3a3d42', '#c9b79c'] },
  sport: { label: 'Sportwagen', length: 4.5, width: 2.0, bodyH: 0.52, cabinLen: 1.9, cabinH: 0.46, cabinZ: -0.35, wheelR: 0.37, maxSpeed: 55, accel: 15, grip: 8.5,
    colors: ['#ff2e63', '#08d9d6', '#ffffff', '#f9ed69', '#ff8a00', '#111111', '#b14aed'] },
  muscle: { label: 'Muscle Car', length: 4.9, width: 2.0, bodyH: 0.62, cabinLen: 2.0, cabinH: 0.5, cabinZ: -0.45, wheelR: 0.38, maxSpeed: 48, accel: 13, grip: 6,
    colors: ['#c1121f', '#003049', '#f77f00', '#111111', '#2a9d8f', '#ffffff'] },
  suv: { label: 'SUV', length: 4.4, width: 2.05, bodyH: 0.85, cabinLen: 2.9, cabinH: 0.7, cabinZ: -0.2, wheelR: 0.42, maxSpeed: 36, accel: 8.5, grip: 6.5,
    colors: ['#0c0c0e', '#e8e8ea', '#4a4e54', '#1e3a2a', '#5a4632'] },
  van: { label: 'Lieferwagen', length: 5.2, width: 2.1, bodyH: 1.0, cabinLen: 3.6, cabinH: 1.0, cabinZ: -0.55, wheelR: 0.4, maxSpeed: 30, accel: 6.5, grip: 5.5,
    colors: ['#f2f2f2', '#d9e4ec', '#f4d35e', '#7fb7be'] },
  taxi: { label: 'Taxi', length: 5.2, width: 1.9, bodyH: 0.62, cabinLen: 2.4, cabinH: 0.58, cabinZ: -0.25, wheelR: 0.36, maxSpeed: 38, accel: 9, grip: 7,
    colors: ['#ffc300'] },
  police: { label: 'Streifenwagen', length: 5.2, width: 1.95, bodyH: 0.64, cabinLen: 2.4, cabinH: 0.58, cabinZ: -0.25, wheelR: 0.37, maxSpeed: 50, accel: 13, grip: 8,
    colors: ['#f5f5f5'] },
};

// ---------------------------------------------------------------- Geteilte Ressourcen

export type Finish = 'gloss' | 'metallic' | 'matte' | 'chrome' | 'pearl';

/** Tuning eines Fahrzeugs (wird beim eigenen Auto gespeichert). */
export interface Tune {
  color: string;
  finish: Finish;
  /** Motor-Stufe 0..3 */
  engine: number;
  /** Reifen/Fahrwerk 0..2 */
  grip: number;
  /** Unterbodenbeleuchtung (Farbe) oder null */
  neon: string | null;
  /** Felgenfarbe oder null = Serie (Chrom) */
  rims: string | null;
  /** Scheibentönung 0..2 */
  tint: number;
  spoiler: boolean;
}

export function defaultTune(color: string): Tune {
  return { color, finish: 'gloss', engine: 0, grip: 0, neon: null, rims: null, tint: 0, spoiler: false };
}

const paintCache = new Map<string, THREE.MeshPhysicalMaterial>();
function paint(color: string, finish: Finish = 'gloss'): THREE.MeshPhysicalMaterial {
  const key = `${color}|${finish}`;
  let m = paintCache.get(key);
  if (!m) {
    // Unilack: farbige Grundschicht (kaum metallisch, sonst spiegelt das Blech die Umgebung fleckig wie Dellen)
    // unter einem spiegelglatten Klarlack, der nur zum Rand hin stark reflektiert (Fresnel)
    const p: THREE.MeshPhysicalMaterialParameters = { color, metalness: 0.08, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.035, envMapIntensity: 1.25 };
    if (finish === 'metallic') Object.assign(p, { metalness: 0.9, roughness: 0.22, clearcoatRoughness: 0.02, envMapIntensity: 1.9 });
    if (finish === 'matte') Object.assign(p, { metalness: 0.15, roughness: 0.78, clearcoat: 0, envMapIntensity: 0.6 });
    if (finish === 'chrome') Object.assign(p, { metalness: 1, roughness: 0.04, clearcoat: 1, envMapIntensity: 2.6 });
    if (finish === 'pearl') Object.assign(p, { metalness: 0.4, roughness: 0.2, iridescence: 1, iridescenceIOR: 1.6, sheen: 1, sheenColor: new THREE.Color('#ffffff'), envMapIntensity: 1.8 });
    m = new THREE.MeshPhysicalMaterial(p);
    m.userData.wet = 'car';
    // Sonnenspitzlicht im Klarlack begrenzen: realistischer kleiner Glanzpunkt statt überstrahlendem Fleck
    const flakes = finish === 'metallic' || finish === 'pearl';
    m.onBeforeCompile = (sh) => {
      atmosUniforms(sh, m);
      if (flakes) {
        // Metallic-Flitter unter dem Klarlack: winzige, zufällig gekippte Plättchen, die einzeln in der Sonne
        // aufblitzen. Nur aus der Nähe (Zellen größer als ein Pixel), sonst flimmert es.
        sh.vertexShader = 'varying vec3 vCP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vCP = position;');
        sh.fragmentShader = 'varying vec3 vCP;\nfloat fH(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }\n' + sh.fragmentShader
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 cell = floor(vCP * 650.0);
          vec3 rn = vec3(fH(cell), fH(cell + 11.3), fH(cell + 27.1)) * 2.0 - 1.0;
          float fw = length(fwidth(vCP)) * 650.0;
          // nur jedes ~6. Plättchen steht schräg genug, um aufzublitzen
          float on = step(0.84, fH(cell + 5.7));
          normal = normalize(normal + rn * 0.45 * on * (1.0 - smoothstep(0.3, 1.1, fw)));
        }`);
      }
      sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
        reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(${flakes ? '2.4' : '1.6'}));
        #ifdef USE_CLEARCOAT
          clearcoatSpecularDirect = min(clearcoatSpecularDirect, vec3(1.6));
        #endif`);
    };
    m.customProgramCacheKey = () => flakes ? 'car-paint-flakes' : 'car-paint-glint';
    paintCache.set(key, m);
  }
  return m;
}
const farPaintCache = new Map<string, THREE.MeshStandardMaterial>();
/** Lack für das zusammengefasste Fern-Netz (Vertex-Farben färben Scheiben und Zierteile dunkel) */
function farPaint(color: string): THREE.MeshStandardMaterial {
  let m = farPaintCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, vertexColors: true, metalness: 0.5, roughness: 0.3, envMapIntensity: 1.5 });
    farPaintCache.set(color, m);
  }
  return m;
}
const rimCache = new Map<string, THREE.MeshStandardMaterial>();
function rimMat(color: string): THREE.MeshStandardMaterial {
  let m = rimCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, metalness: 0.9, roughness: 0.25 });
    rimCache.set(color, m);
  }
  return m;
}
const tintMats = [
  null,
  new THREE.MeshPhysicalMaterial({ color: '#030405', metalness: 0.5, roughness: 0.03, envMapIntensity: 2.4 }),
  new THREE.MeshPhysicalMaterial({ color: '#000000', metalness: 0.75, roughness: 0.02, envMapIntensity: 2.8 }),
];
let neonTex: THREE.CanvasTexture | null = null;
function neonTexture(): THREE.CanvasTexture {
  if (!neonTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    // weicher Lichtfleck – wird auf die Autolänge gestreckt → Ellipse ohne harte Kanten
    const g = x.createRadialGradient(64, 64, 6, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.5)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    neonTex = new THREE.CanvasTexture(c);
    neonTex.colorSpace = THREE.SRGBColorSpace;
  }
  return neonTex;
}
let nightLevel = 1;
const neonMats = new Set<{ m: THREE.MeshBasicMaterial; c: THREE.Color }>();

const M = {
  // leicht durchsichtig: Innenraum und Fahrer sind schemenhaft zu sehen
  glass: new THREE.MeshPhysicalMaterial({ color: '#141a22', metalness: 0.35, roughness: 0.05, envMapIntensity: 2.4, transparent: true, opacity: 0.72 }),
  interior: new THREE.MeshStandardMaterial({ color: '#1d1e21', roughness: 0.92 }),
  dash: new THREE.MeshStandardMaterial({ color: '#121315', roughness: 0.6, metalness: 0.2 }),
  person: new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 0.85 }),
  rimBed: new THREE.MeshStandardMaterial({ color: '#5c5f66', metalness: 0.9, roughness: 0.35 }),
  disc: new THREE.MeshStandardMaterial({ color: '#77777a', metalness: 0.85, roughness: 0.42 }),
  caliper: new THREE.MeshStandardMaterial({ color: '#2a2b2e', metalness: 0.4, roughness: 0.5 }),
  caliperRed: new THREE.MeshStandardMaterial({ color: '#b3121c', metalness: 0.3, roughness: 0.4 }),
  contact: new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  trim: new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.55, metalness: 0.3 }),
  rubber: new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.82 }),
  rim: new THREE.MeshStandardMaterial({ color: '#d0d0d4', metalness: 1, roughness: 0.2 }),
  head: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 3, 2.6) }),
  taxiSign: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.4, 0.6) }),
  policeBlack: new THREE.MeshPhysicalMaterial({ color: '#0d0f14', metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05 }),
  plate: new THREE.MeshStandardMaterial({ color: '#d8d8d8', roughness: 0.4, metalness: 0.3 }),
  grey: new THREE.MeshStandardMaterial({ color: '#3a3c40', roughness: 0.45, metalness: 0.6 }),
  /** Fugen (fast schwarz) und Türgriffe – Farbe kommt aus den Vertex-Farben */
  wiper: new THREE.MeshStandardMaterial({ color: '#0b0b0c', metalness: 0.3, roughness: 0.55 }),
  detail: new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.6, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
  chrome: new THREE.MeshStandardMaterial({ color: '#e4e4e8', metalness: 1, roughness: 0.1, side: THREE.DoubleSide, envMapIntensity: 1.6 }),
  /** Sitz-Mittelbahnen: Leder mit abgesteppten Kanälen */
  seatInsert: new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 0.62 }),
  /** Kombiinstrument und Bildschirm (leuchten selbst) */
  screen: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
  farWheel: new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, metalness: 0.55, roughness: 0.45 }),
};
// Nässe bei Regen: Außenhaut bekommt Perlen und Glanz statt Pfützen (Atmosphere.ts)
for (const k of ['glass', 'trim', 'rubber', 'rim', 'policeBlack', 'plate', 'grey', 'detail', 'chrome'] as const) M[k].userData.wet = 'car';
// Scheiben: Sonnenreflex begrenzen (sonst ein riesiger, überstrahlender Fleck auf der Heckscheibe),
// Spiegelung des Himmels bleibt
function softGlint(m: THREE.MeshPhysicalMaterial): void {
  m.onBeforeCompile = (sh) => {
    atmosUniforms(sh, m);
    sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
      reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(1.2));`);
  };
  m.customProgramCacheKey = () => 'car-glass-glint';
}
softGlint(M.glass);
for (const t of tintMats) if (t) softGlint(t);

M.seatInsert.onBeforeCompile = (sh) => {

  atmosUniforms(sh, M.seatInsert);
  sh.vertexShader = 'varying vec3 vSP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSP = position;');
  sh.fragmentShader = 'varying vec3 vSP;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  {
    // Kanäle quer zur Sitzrichtung mit Steppnaht, dazwischen leicht gewölbte Polster
    float ph = (vSP.y + vSP.z) * 15.0;
    float f = fract(ph);
    float seam = 1.0 - smoothstep(0.0, 0.06, min(f, 1.0 - f));
    float stitch = seam * step(0.5, fract((vSP.x) * 160.0));
    diffuseColor.rgb *= (1.0 - seam * 0.45) * (0.92 + 0.12 * sin(f * 3.14159)) + stitch * 0.5;
  }`);
};
M.seatInsert.customProgramCacheKey = () => 'car-seat';

// Scheibenwischer: drehen im Vertex-Shader um ihren Drehpunkt (Winkel je Auto in userData.wipe)
M.wiper.userData.wet = 'car';
M.wiper.userData.wipe = { value: 0 };
M.wiper.onBeforeCompile = function (this: THREE.Material, sh) {
  atmosUniforms(sh, this);
  sh.uniforms.uWipe = this.userData.wipe;
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
      attribute vec3 wPivot; attribute vec3 wAxis; uniform float uWipe;
      vec3 wRot(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }`)
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal = wRot(objectNormal, wAxis, uWipe);')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed = wPivot + wRot(transformed - wPivot, wAxis, uWipe);');
};
M.wiper.customProgramCacheKey = () => 'car-wiper';

// Fugen sind Spalte: keine Spiegelung (sonst leuchten sie bei flachem Blick weiß), Griffe glänzen weiter
M.detail.onBeforeCompile = (sh) => {
  atmosUniforms(sh, M.detail);
  sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
    { float gap = 1.0 - smoothstep(0.03, 0.15, vColor.g);
      reflectedLight.indirectSpecular *= 1.0 - gap; reflectedLight.directSpecular *= 1.0 - gap; }`);
};
M.detail.customProgramCacheKey = () => 'car-detail-gap';

// Reifen: Querlamellen im Profil, feine Ringe und ein satinierter Schriftring auf der Flanke
let tireTex: THREE.CanvasTexture | null = null;
/** erhabene Schrift auf der Reifenflanke (Hersteller, Profilname, Größe) – zweimal rundherum */
function tireTexture(): THREE.CanvasTexture {
  if (tireTex) return tireTex;
  const cv = document.createElement('canvas');
  cv.width = 2048; cv.height = 96;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#fff';
  g.textBaseline = 'alphabetic';
  g.font = 'bold 74px sans-serif';
  g.fillText('SOLARA', 40, 82);
  g.font = 'bold 46px sans-serif';
  g.fillText('TOURING  SPORT', 520, 72);
  g.fillText('245/40 R18  96W', 1180, 72);
  g.font = 'bold 30px sans-serif';
  g.fillText('TUBELESS  RADIAL  M+S', 1640, 64);
  tireTex = new THREE.CanvasTexture(cv);
  tireTex.anisotropy = 4;
  return tireTex;
}

let treadTex: THREE.Texture | null = null;
/** Laufflächen-Profil (Graustufen, 3× rundherum gekachelt), aus dem Poly-Haven-Scan „old_tyre“ zugeschnitten */
function treadTexture(): THREE.Texture {
  if (treadTex) return treadTex;
  treadTex = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}assets/tex/tread.webp`);
  treadTex.wrapS = THREE.RepeatWrapping;
  treadTex.colorSpace = THREE.NoColorSpace;
  treadTex.anisotropy = 4;
  return treadTex;
}

M.rubber.onBeforeCompile = (sh) => {

  atmosUniforms(sh, M.rubber);
  sh.uniforms.tireText = { value: tireTexture() };
  sh.uniforms.treadTex = { value: treadTexture() };
  sh.vertexShader = 'attribute float tsw;\nattribute float tlat;\nvarying float vTsw;\nvarying float vTlat;\nvarying vec3 vTP;\nvarying vec3 vTN;\n' + sh.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vTsw = tsw; vTlat = tlat; vTP = position; vTN = normal;');
  sh.fragmentShader = 'uniform sampler2D tireText;\nuniform sampler2D treadTex;\nvarying float vTsw;\nvarying float vTlat;\nvarying vec3 vTP;\nvarying vec3 vTN;\nfloat tireRough = 0.82;\n' + sh.fragmentShader
    .replace('#include <map_fragment>', `#include <map_fragment>
  {
    float ang = atan(vTP.z, vTP.y);
    float side = abs(vTN.x);
    float tread = 1.0 - smoothstep(0.35, 0.6, side);
    // Profil aus einem echten Reifen-Scan (Poly Haven „old_tyre“, CC0): dunkle Rillen = Profiltiefe
    vec2 tuv = vec2(ang / 6.2831853 * 3.0, clamp(vTlat * 0.5 + 0.5, 0.02, 0.98));
    float groove = 1.0 - smoothstep(0.16, 0.5, texture2D(treadTex, tuv).r);
    float sipe = tread * groove;
    float flank = smoothstep(0.55, 0.8, side) * step(0.03, vTsw) * step(vTsw, 1.02);
    float ring = 1.0 - smoothstep(0.0, 0.05, abs(fract(vTsw * 9.0) - 0.5) - 0.42);
    float band = smoothstep(0.38, 0.42, vTsw) * (1.0 - smoothstep(0.7, 0.74, vTsw));
    diffuseColor.rgb *= (1.0 - sipe * 0.6) * (1.0 - flank * ring * 0.35) * (1.0 + flank * band * 0.35);
    tireRough = mix(0.86, 0.95, sipe);
    tireRough = mix(tireRough, mix(0.72, 0.55, band), flank);
    // Schrift: läuft rundherum, auf beiden Seiten lesbar
    float u = fract(ang / 6.2831853 * 2.0);
    if (vTP.x > 0.0) u = 1.0 - u;
    float tv = (vTsw - 0.45) / 0.24;
    float txt = flank * step(0.0, tv) * step(tv, 1.0) * texture2D(tireText, vec2(u, clamp(tv, 0.0, 1.0))).r;
    diffuseColor.rgb *= 1.0 + txt * 1.6;
    tireRough = mix(tireRough, 0.62, txt);
  }`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = tireRough;');
};
M.rubber.customProgramCacheKey = () => 'car-tire-3';

// Kühlergrill und Lufteinlässe: Wabengitter (dunkle Löcher, matt-metallische Stege), passend zur Flächenlage projiziert
M.grey.onBeforeCompile = (sh) => {
  atmosUniforms(sh, M.grey);
  sh.vertexShader = 'varying vec3 vGP;\nvarying vec3 vGN;\n' + sh.vertexShader
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vGP = position; vGN = normal;');
  sh.fragmentShader = `varying vec3 vGP;
varying vec3 vGN;
float grilleHole = 0.0;
float hexDist(vec2 p) {
  const vec2 s = vec2(1.0, 1.7320508);
  vec4 hC = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
  vec4 h = vec4(p - hC.xy * s, p - (hC.zw + 0.5) * s);
  vec2 q = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw;
  q = abs(q);
  return max(dot(q, s * 0.5), q.x);
}
` + sh.fragmentShader
    .replace('#include <map_fragment>', `#include <map_fragment>
  {
    vec3 an = abs(normalize(vGN));
    vec2 gp = an.z > max(an.x, an.y) ? vGP.xy : (an.x > an.y ? vGP.zy : vGP.xz);
    float d = hexDist(gp / 0.026);
    grilleHole = 1.0 - smoothstep(0.34, 0.4, d);
    float edge = smoothstep(0.38, 0.42, d) * (1.0 - smoothstep(0.46, 0.5, d));
    diffuseColor.rgb *= mix(1.0 + edge * 0.5, 0.06, grilleHole);
  }`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.95, grilleHole);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor *= 1.0 - grilleHole;');
};
M.grey.customProgramCacheKey = () => 'car-grille';


/** Unterteilungsstufe der Karosserie (0 = Original, 2 = sehr rund). Vor dem ersten Auto setzen. */
let carDetail = 2;
export function setCarDetail(level: number): void {
  carDetail = level;
}

/** Scheinwerfer an (nachts oder bei schlechtem Wetter) / aus – für alle Autos gemeinsam. */
export function setHeadlights(night: number, lights = night): void {
  M.head.color.setRGB(3, 3, 2.6).multiplyScalar(0.25 + lights * 0.9);
  LAMP_UNIFORMS.uLampNight.value = lights;
  nightLevel = lights;
  for (const n of neonMats) n.m.color.copy(n.c).multiplyScalar(0.5 + night * 2.5);
}

interface KindGeo {
  body: THREE.BufferGeometry;
  cabin: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
  lightsF: THREE.BufferGeometry;
  lightsR: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  stripe?: THREE.BufferGeometry;
}
const geoCache = new Map<VehicleKind, KindGeo>();

interface Section {
  /** Längsposition */
  z: number;
  /** halbe Breite unten / oben (oben schmaler = eingezogene Flanken) */
  wb: number;
  wt: number;
  yb: number;
  yt: number;
}

/**
 * Karosserie als „Loft“: abgerundete Querschnitte entlang der Fahrzeuglänge, verbunden zu einer
 * glatten Hülle mit geschlossenen Enden. So entstehen schräge Hauben, Scheiben und Flanken.
 */
function loft(sections: Section[], round = 0.35, seg = 4): THREE.BufferGeometry {
  const ring: [number, number][] = [];
  // Umriss gegen den Uhrzeigersinn (von vorn): unten rechts → oben rechts → oben links → unten links
  const corner = (cx: number, cy: number, a0: number) => {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      ring.push([cx + Math.cos(a), cy + Math.sin(a)]);
    }
  };
  corner(1, -1, -Math.PI / 2);
  corner(1, 1, 0);
  corner(-1, 1, Math.PI / 2);
  corner(-1, -1, Math.PI);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = ring.length;
  sections.forEach((sec, si) => {
    const h = sec.yt - sec.yb;
    const rr = Math.min(round, h * 0.45, sec.wt * 0.6);
    for (let k = 0; k < n; k++) {
      // Eckpunkte: Rechteck um den Radius eingerückt, dann Kreis drumherum
      const [ux, uy] = ring[k];
      const cx = Math.sign(ux) * ((uy > 0 ? sec.wt : sec.wb) - rr);
      const cy = uy > 0 ? sec.yt - rr : sec.yb + rr;
      const qx = ux - Math.sign(ux), qy = uy - Math.sign(uy);
      pos.push(cx + qx * rr, cy + qy * rr, sec.z);
      uv.push(k / n, si / (sections.length - 1));
    }
  });
  for (let si = 0; si < sections.length - 1; si++) {
    for (let k = 0; k < n; k++) {
      const a = si * n + k, b = si * n + ((k + 1) % n), c = (si + 1) * n + ((k + 1) % n), d = (si + 1) * n + k;
      idx.push(a, b, d, b, c, d);
    }
  }
  // Deckel vorne/hinten (eigene Punkte → harte Kante)
  for (const [si, flip] of [[0, true], [sections.length - 1, false]] as const) {
    const start = pos.length / 3;
    const sec = sections[si];
    pos.push(0, (sec.yb + sec.yt) / 2, sec.z);
    uv.push(0.5, 0.5);
    for (let k = 0; k < n; k++) {
      pos.push(pos[(si * n + k) * 3], pos[(si * n + k) * 3 + 1], pos[(si * n + k) * 3 + 2]);
      uv.push(0.5, 0.5);
    }
    for (let k = 0; k < n; k++) {
      const a = start + 1 + k, b = start + 1 + ((k + 1) % n);
      if (flip) idx.push(start, a, b);
      else idx.push(start, b, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Form-Parameter je Typ: Nase/Heck abgesenkt, Scheibenneigung, Dacheinzug */
const SHAPE: Record<VehicleKind, { nose: number; tail: number; rakeF: number; rakeR: number; tuck: number; boxy: number }> = {
  sedan: { nose: 0.3, tail: 0.18, rakeF: 0.7, rakeR: 0.55, tuck: 0.16, boxy: 0 },
  taxi: { nose: 0.3, tail: 0.18, rakeF: 0.7, rakeR: 0.55, tuck: 0.16, boxy: 0 },
  police: { nose: 0.3, tail: 0.18, rakeF: 0.7, rakeR: 0.55, tuck: 0.16, boxy: 0 },
  sport: { nose: 0.45, tail: 0.25, rakeF: 0.85, rakeR: 0.75, tuck: 0.2, boxy: 0 },
  muscle: { nose: 0.15, tail: 0.12, rakeF: 0.6, rakeR: 0.7, tuck: 0.14, boxy: 0.3 },
  suv: { nose: 0.2, tail: 0.06, rakeF: 0.55, rakeR: 0.2, tuck: 0.1, boxy: 0.6 },
  van: { nose: 0.25, tail: 0.0, rakeF: 0.55, rakeR: 0.05, tuck: 0.06, boxy: 1 },
};

function kindGeo(kind: VehicleKind): KindGeo {
  const cached = geoCache.get(kind);
  if (cached) return cached;
  const s = SPECS[kind];
  const sh = SHAPE[kind];
  const L = s.length, W = s.width, H = s.bodyH, r = s.wheelR;
  const baseY = r * 0.85;
  const hw = W / 2;
  const top = baseY + H;
  const zf = L / 2, zr = -L / 2;
  const roundBody = 0.16 + (1 - sh.boxy) * 0.1;
  // Unterkörper: Nase und Heck abgesenkt und schmaler, Flanken leicht gewölbt
  const body = loft([
    { z: zr, wb: hw * 0.9, wt: hw * 0.86, yb: baseY + 0.1, yt: top - H * sh.tail * 0.9 },
    { z: zr + 0.12, wb: hw * 0.98, wt: hw * 0.95, yb: baseY + 0.02, yt: top - H * sh.tail * 0.3 },
    { z: zr + L * 0.18, wb: hw, wt: hw * 0.97, yb: baseY, yt: top },
    { z: zf - L * 0.3, wb: hw, wt: hw * 0.97, yb: baseY, yt: top - H * sh.nose * 0.12 },
    { z: zf - 0.22, wb: hw * 0.97, wt: hw * 0.93, yb: baseY + 0.02, yt: top - H * sh.nose * 0.75 },
    { z: zf, wb: hw * 0.88, wt: hw * 0.82, yb: baseY + 0.1, yt: top - H * sh.nose },
  ], roundBody);
  // Fahrgastzelle (Glas): schräge Front- und Heckscheibe, Dach schmaler als die Schultern
  const cabinW = W * (kind === 'van' ? 0.96 : 0.86) / 2;
  const cz0 = s.cabinZ - s.cabinLen / 2, cz1 = s.cabinZ + s.cabinLen / 2;
  const ch = s.cabinH;
  const yb = top - 0.04;
  const rf = ch * (0.4 + sh.rakeF * 1.4), rr2 = ch * (0.3 + sh.rakeR * 1.3);
  const roofW = cabinW * (1 - sh.tuck);
  const cabin = loft([
    { z: cz0, wb: cabinW, wt: cabinW * 0.97, yb, yt: yb + 0.04 },
    { z: cz0 + rr2, wb: cabinW, wt: roofW, yb, yt: top + ch - 0.06 },
    { z: cz1 - rf, wb: cabinW, wt: roofW, yb, yt: top + ch - 0.06 },
    { z: cz1, wb: cabinW, wt: cabinW * 0.97, yb, yt: yb + 0.04 },
  ], 0.1);
  // Dach in Wagenfarbe auf dem Glas
  const roof = loft([
    { z: cz0 + rr2 * 0.92, wb: roofW + 0.01, wt: roofW * 0.95, yb: top + ch - 0.09, yt: top + ch - 0.03 },
    { z: cz1 - rf * 0.96, wb: roofW + 0.01, wt: roofW * 0.95, yb: top + ch - 0.09, yt: top + ch - 0.03 },
  ], 0.03, 2);
  const bodyAll = mergeGeometries([body, roof])!;
  const trimParts: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(W * 0.9, 0.16, 0.24).translate(0, baseY + 0.12, L / 2 - 0.06), // Stoßstange vorne
    new THREE.BoxGeometry(W * 0.9, 0.16, 0.24).translate(0, baseY + 0.12, -L / 2 + 0.06),
    new THREE.BoxGeometry(W * 0.5, 0.12, 0.1).translate(0, baseY + H * (1 - sh.nose) * 0.5, L / 2 - 0.02), // Kühlergrill
    new THREE.BoxGeometry(0.1, 0.08, 0.18).translate(W / 2 + 0.04, baseY + H + 0.05, s.cabinZ + s.cabinLen / 2 - 0.2), // Spiegel
    new THREE.BoxGeometry(0.1, 0.08, 0.18).translate(-W / 2 - 0.04, baseY + H + 0.05, s.cabinZ + s.cabinLen / 2 - 0.2),
    new THREE.BoxGeometry(W + 0.02, 0.08, L * 0.62).translate(0, baseY + 0.05, 0), // Schweller
  ];
  // dunkle Radkästen (Bogen über jedem Rad)
  const wzA = L / 2 - r - 0.35;
  for (const x of [-hw - 0.004, hw + 0.004]) {
    for (const z of [-wzA, wzA]) trimParts.push(new THREE.TorusGeometry(r * 1.13, 0.07, 6, 18, Math.PI).rotateY(Math.PI / 2).translate(x, r, z));
  }
  if (kind === 'sport') trimParts.push(new THREE.BoxGeometry(W * 0.9, 0.05, 0.35).translate(0, baseY + H + 0.28, -L / 2 + 0.25)); // Spoiler
  if (kind === 'muscle') trimParts.push(new THREE.BoxGeometry(W * 0.35, 0.08, 1.1).translate(0, baseY + H + 0.03, L / 2 - 0.8)); // Hutze
  const trim = mergeGeometries(trimParts)!;
  const lightsF = mergeGeometries([
    new THREE.BoxGeometry(0.44, 0.1, 0.2).translate(-W / 2 + 0.4, baseY + H * (1 - sh.nose) * 0.78, L / 2 - 0.06),
    new THREE.BoxGeometry(0.44, 0.1, 0.2).translate(W / 2 - 0.4, baseY + H * (1 - sh.nose) * 0.78, L / 2 - 0.06),
  ])!;
  const lightsR = mergeGeometries([
    new THREE.BoxGeometry(0.5, 0.1, 0.2).translate(-W / 2 + 0.4, baseY + H * (1 - sh.tail) * 0.8, -L / 2 + 0.06),
    new THREE.BoxGeometry(0.5, 0.1, 0.2).translate(W / 2 - 0.4, baseY + H * (1 - sh.tail) * 0.8, -L / 2 + 0.06),
  ])!;
  const wheel = new THREE.CylinderGeometry(r, r, 0.27, 22).rotateZ(Math.PI / 2);
  const rim = mergeGeometries([
    new THREE.CylinderGeometry(r * 0.6, r * 0.6, 0.29, 14).rotateZ(Math.PI / 2),
    new THREE.BoxGeometry(0.3, r * 1.0, 0.07),
    new THREE.BoxGeometry(0.3, 0.07, r * 1.0),
  ])!;
  let stripe: THREE.BufferGeometry | undefined;
  if (kind === 'police') {
    // dunkle Türen (zweifarbige Lackierung)
    stripe = new THREE.BoxGeometry(W + 0.02, H * 0.55, L * 0.42).translate(0, baseY + H * 0.42, -0.1);
  }
  const g = { body: bodyAll, cabin, trim, lightsF, lightsR, wheel, rim, stripe };
  geoCache.set(kind, g);
  return g;
}

// ---------------------------------------------------------------- Echte Modelle (GLB)

/** Welches Modell aus cars.glb für welchen Typ (bei mehreren: Variante nach Farbe) */
const MODEL_OF: Record<VehicleKind, string[]> = {
  sedan: ['NormalCar1', 'NormalCar2'], sport: ['SportsCar2'], muscle: ['SportsCar'], suv: ['SUV'], van: ['SUV'], taxi: ['Taxi'], police: ['Cop'],
};
/** Zusätzliche Streckung (Lieferwagen = höherer, längerer SUV) */
const STRETCH: Partial<Record<VehicleKind, [number, number, number]>> = { van: [1.06, 1.14, 1.1] };

type Role = 'paint' | 'glass' | 'trim' | 'grey' | 'head' | 'tail' | 'plate' | 'policeBlack' | 'sirenRed' | 'sirenBlue' | 'sirenWhite' | 'sign';
interface ModelWheel { center: THREE.Vector3; front: boolean; R: number; width: number }
interface ModelParts {
  parts: Partial<Record<Role, THREE.BufferGeometry>>;
  /** gleiche Teile ohne Unterteilung (für weit entfernte Autos) */
  far: Partial<Record<Role, THREE.BufferGeometry>>;
  wheels: ModelWheel[]; wheelR: number; deckY: number; roofY: number; rimStyle: RimStyle;
  /** Türfugen, Hauben-/Kofferraumfugen, Griffe, Tankdeckel (nur nah) */
  /** bewegliche Scheibenwischer (Drehpunkt und -achse je Ecke) */
  wipers?: THREE.BufferGeometry | null;
  details: THREE.BufferGeometry | null;
  /** Kennzeichen vorne/hinten mit Halter (nur nah) */
  plate: { plate: THREE.BufferGeometry; holder: THREE.BufferGeometry } | null;
  /** weit weg: Karosserie, Scheiben und Zierteile als ein Netz; alle Räder als ein Netz */
  farBody: THREE.BufferGeometry | null;
  farWheels: THREE.BufferGeometry | null;
  /** aufgehende Fahrertür (nur nah) */
  door: DoorParts | null;
  /** Antenne (Wagenfarbe) und Endrohre (Chrom), nur nah */
  fin: THREE.BufferGeometry | null;
  chrome: THREE.BufferGeometry | null;
}
/** Felgen-Design je Modell */
const RIM_OF: Record<string, RimStyle> = { SportsCar2: 'sport', SportsCar: 'five', NormalCar1: 'six', NormalCar2: 'mesh', SUV: 'six', Taxi: 'five', Cop: 'steel' };
/** Diese Teile werden unterteilt (rund), der Rest behält harte Facetten */
const SMOOTH_ROLES: Partial<Record<Role, number>> = { paint: 0, policeBlack: 0, glass: 0, trim: 1 };
const modelCache = new Map<string, ModelParts | null>();

function roleOf(mat: string, model: string): Role {
  if (mat === 'Windows') return 'glass';
  if (mat === 'Headlights') return 'head';
  if (mat === 'TailLights') return 'tail';
  if (mat === 'BlueLights') return 'sirenBlue';
  if (mat === 'WhiteLights') return 'sirenWhite';
  if (mat === 'Grey') return 'grey';
  if (mat === 'Trim') return 'trim';
  if (mat === 'TaxiSign') return 'sign';
  if (mat === 'Material.007') return 'plate';
  if (mat === 'Black') return model === 'Cop' ? 'policeBlack' : 'trim';
  return 'paint';
}

function modelParts(kind: VehicleKind, variant: string): ModelParts | null {
  const key = `${kind}|${variant}|${carDetail}`;
  if (modelCache.has(key)) return modelCache.get(key)!;
  const root = Models.cars?.scene.getObjectByName('Car_' + variant);
  if (!root) { modelCache.set(key, null); return null; }
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const s = SPECS[kind];
  // Fein modellierte Autos (Sketchfab) sind schon rund und in echter Größe: keine Unterteilung, kein Umskalieren
  const fine = !!root.userData.noSubdiv;
  // Maßstab: Modell-Länge → Länge laut Datenblatt
  const box = new THREE.Box3().setFromObject(root);
  const k = fine ? 1 : s.length / (box.max.z - box.min.z);
  const st = STRETCH[kind] ?? [1, 1, 1];
  const scale = new THREE.Matrix4().makeScale(k * st[0], k * st[1], k * st[2]);
  const byRole = new Map<Role, THREE.BufferGeometry[]>();
  const wheels: ModelWheel[] = [];
  const m4 = new THREE.Matrix4();
  for (const node of root.children) {
    const isWheel = /Wheel/.test(node.name);
    const tire: THREE.BufferGeometry[] = [];
    node.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = (mesh.material as THREE.Material).name;
      m4.multiplyMatrices(scale, inv).multiply(mesh.matrixWorld);
      const g = toFloat(mesh.geometry).applyMatrix4(m4);
      if (isWheel) { if (mat === 'Black') tire.push(g); return; }
      const push = (role: Role, geo: THREE.BufferGeometry) => {
        if (!byRole.has(role)) byRole.set(role, []);
        byRole.get(role)!.push(geo);
      };
      if (variant === 'Cop' && mat === 'TailLights') {
        // Rücklichter und roter Teil des Lichtbalkens teilen sich ein Material → nach Höhe trennen
        const [low, high] = splitByY(g, 1.0 * k * st[1]);
        push('tail', low);
        push('sirenRed', high);
        return;
      }
      push(roleOf(mat, variant), g);
    });
    if (isWheel && tire.length) {
      // Nur Lage und Größe der Räder übernehmen – die Räder selbst werden detailliert neu gebaut.
      // Die Hinterachse ist ein gemeinsamer Knoten → nach Seiten trennen.
      const t = mergeGeometries(tire)!;
      const box = new THREE.Box3().setFromBufferAttribute(t.attributes.position as THREE.BufferAttribute);
      const front = /Front/.test(node.name);
      const sides = box.min.x < 0 && box.max.x > 0 ? [splitByX(t, 0, false), splitByX(t, 0, true)] : [t];
      for (const sg of sides) {
        const b = new THREE.Box3().setFromBufferAttribute(sg.attributes.position as THREE.BufferAttribute);
        const c = b.getCenter(new THREE.Vector3());
        wheels.push({ center: c, front, R: (b.max.y - b.min.y) / 2, width: b.max.x - b.min.x });
      }
      t.dispose();
    }
  }
  const parts: ModelParts['parts'] = {};
  const far: ModelParts['far'] = {};
  const floorY = wheels.length ? Math.max(...wheels.map((w) => w.center.y + w.R * 0.8)) : s.wheelR * 1.8;
  for (const [role, list] of byRole) {
    let merged = mergeGeometries(list.map((g) => { g.deleteAttribute('uv'); return g; }))!;
    if (role === 'paint' || role === 'policeBlack') merged = removeCoveredFloors(merged, floorY);
    const extra = SMOOTH_ROLES[role];
    const lv = extra === undefined || fine ? 0 : Math.max(0, carDetail - extra);
    if (lv > 0) {
      const body = role === 'paint' || role === 'policeBlack';
      parts[role] = loopSubdivide(merged, lv, 42, body ? 8 : role === 'glass' ? 4 : 0, body ? 28 : role === 'glass' ? 10 : 0);
      far[role] = soft(merged);
    } else parts[role] = soft(merged);
  }
  // vorne links, vorne rechts, dann hinten (für die Lenkung)
  wheels.sort((a, b) => Number(b.front) - Number(a.front) || b.center.x - a.center.x);
  const wheelR = wheels.length ? Math.max(...wheels.map((w) => w.R)) : s.wheelR;
  // Höhe von Heckdeckel und Dach (Spoiler, Blaulicht)
  const paint = parts.paint ?? parts.policeBlack;
  let deckY = s.wheelR + s.bodyH, roofY = deckY + s.cabinH;
  if (paint) {
    const pos = paint.attributes.position;
    const zr = -s.length / 2;
    deckY = 0; roofY = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i), z = pos.getZ(i);
      if (z < zr + 0.45) deckY = Math.max(deckY, y);
      roofY = Math.max(roofY, y);
    }
  }
  // Fugen, Griffe und Kennzeichen direkt auf das sichtbare (unterteilte) Blech legen
  const blech = [parts.paint, parts.policeBlack].filter((g): g is THREE.BufferGeometry => !!g);
  const castBody = blech.length > 1 ? mergeGeometries(blech.map((g) => { const c = new THREE.BufferGeometry(); c.setAttribute('position', (g.index ? g.toNonIndexed() : g).getAttribute('position')); return c; }))! : blech[0];
  const hatch = variant === 'SUV';
  const twoDoor = kind === 'sport' || kind === 'muscle';
  let details = castBody ? bodyDetails(castBody, parts.glass, wheels, twoDoor, hatch) : null;
  const plate = castBody ? plateGeometry(castBody, wheels) : null;
  const pick = (r: Role) => far[r] ?? parts[r];
  const fb = farBody([
    [pick('paint')!, null], [pick('policeBlack')!, '#0d0f14'], [pick('glass')!, '#10151b'], [pick('trim')!, '#141416'], [pick('grey')!, '#3a3c40'],
  ]);
  const fw = farWheels(wheels.map((w) => { const low = wheelLowGeometry(w.R, w.width); return { tire: low.tire, rim: low.rim, center: w.center, left: w.center.x < 0 }; }));
  // Fahrertür ausschneiden (erst nach der Fern-Karosserie, die bleibt ganz)
  let door: DoorParts | null = null;
  const layout = castBody ? doorLayout(castBody, parts.glass, wheels, twoDoor) : null;
  // Wischer, Antenne, Endrohre
  let fin: THREE.BufferGeometry | null = null, chrome: THREE.BufferGeometry | null = null, wipers: THREE.BufferGeometry | null = null;
  if (layout && castBody) {
    const add = carAddOns(castBody, parts.glass, layout, { fin: kind !== 'police' && kind !== 'taxi', dual: kind === 'sport' || kind === 'muscle', rear: [parts.trim, parts.grey].filter((g): g is THREE.BufferGeometry => !!g) });
    fin = add.fin;
    chrome = add.chrome;
    wipers = add.wipers;
    if (add.dark) details = details ? mergeGeometries([details, add.dark]) : add.dark;
  }
  if (layout) {
    const rec: Record<string, THREE.BufferGeometry | undefined> = { paint: parts.paint, policeBlack: parts.policeBlack, glass: parts.glass, trim: parts.trim, grey: parts.grey, details: details ?? undefined };
    door = cutDriverDoor(rec, layout, ['paint', 'policeBlack']);
    if (door) {
      for (const r of ['paint', 'policeBlack', 'glass', 'trim', 'grey'] as const) if (rec[r]) parts[r] = rec[r];
      details = rec.details ?? null;
    }
  }
  const out: ModelParts = { parts, far, wheels, wheelR, deckY, roofY, rimStyle: RIM_OF[variant] ?? 'six', details, plate, farBody: fb, farWheels: fw, door, fin, chrome, wipers };
  modelCache.set(key, out);
  return out;
}

/** Dreiecke unter/über einer Höhe in zwei Geometrien aufteilen */
function splitByY(g: THREE.BufferGeometry, y: number): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const src = g.index ? g.toNonIndexed() : g;
  const pos = src.attributes.position;
  const lo: number[] = [], hi: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const cy = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const dst = cy > y ? hi : lo;
    for (let k = 0; k < 3; k++) dst.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
  }
  const mk = (a: number[]) => { const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return o; };
  return [mk(lo), mk(hi)];
}

/** Dreiecke links/rechts einer x-Ebene */
function splitByX(g: THREE.BufferGeometry, x: number, right: boolean): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  const pos = src.attributes.position;
  const out: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    if ((cx > x) !== right) continue;
    for (let k = 0; k < 3; k++) out.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  return o;
}

/** Facetten weicher machen, Kanten über ~38° bleiben hart */
function soft(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!g.attributes.position) return g;
  g.deleteAttribute('uv');
  const out = cleanNormals(toCreasedNormals(g, THREE.MathUtils.degToRad(38)));
  g.dispose();
  return out;
}

export interface DriveInput {
  throttle: number; // -1..1 (negativ = bremsen/rückwärts)
  steer: number; // -1..1 (positiv = rechts)
  handbrake: boolean;
}

const fwd = new THREE.Vector3();
const tmp = { x: 0, z: 0 };
const _sp = new THREE.Vector3(), _sh = new THREE.Vector3(), _sInv = new THREE.Matrix4();

/** Ein Sitzplatz: Anker im Innenraum (Becken-Punkt), Kopf-Obergrenze unterm Dach, wer dort sitzt */
interface SeatSlot {
  anchor: THREE.Group;
  headMax: number;
  ch: Character | null;
  rig: CharacterRig | null;
  /** wo die Figur vorher hing (Szene) – dorthin kommt sie beim Aussteigen zurück */
  home: THREE.Object3D | null;
  /** ausgerichtete Lage der Figur im Sitz (Ankerraum) */
  off: THREE.Vector3;
  /** Einsteigen: von der Tür auf den Sitz gleiten und dabei umdrehen */
  enter: { t: number; from: THREE.Vector3; yaw: number } | null;
}
const _sw = new THREE.Vector3();
const _sq = new THREE.Quaternion();
const _se = new THREE.Euler();
const ENTER_TIME = 0.6;

export class Vehicle {
  readonly group = new THREE.Group();
  private visual = new THREE.Group();
  private wheels: THREE.Group[] = [];
  private tailMat: THREE.MeshStandardMaterial;
  private sirenMats: THREE.MeshBasicMaterial[] = [];
  readonly spec: VehicleSpec;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  heading = 0;
  speed = 0;
  steer = 0;
  driver: Character | null = null;
  playerDriven = false;
  owned = false;
  /** Tankinhalt 0..1 (Straßenautos unterschiedlich voll) */
  fuel = 0.35 + Math.random() * 0.55;
  /** Anteil Super Plus im Tank (0..1) → etwas mehr Beschleunigung */
  plus = 0;
  /** Dienst-/Firmenwagen: Tank zahlt der Arbeitgeber (kein Verbrauch) */
  fleet = false;
  siren = false;
  /** 0..1, sinkt bei Unfällen */
  health = 1;
  color: string;
  /** Leistungswerte (Serie + Tuning) */
  maxSpeed: number;
  accel: number;
  grip: number;
  /** Index in state.ownedVehicles (nur eigene Autos) */
  ownedIndex = -1;
  private tuneData: Tune;
  private bodyMesh!: THREE.Mesh;
  private finMesh: THREE.Mesh | null = null;
  private glassMesh!: THREE.Mesh;
  private rimMeshes: THREE.Mesh[] = [];
  private driverMesh: THREE.Mesh | null = null;
  /** 0 Fahrer (links, +x), 1 Beifahrer, 2/3 hinten */
  private seatSlots: SeatSlot[] = [];
  /** Fahrertür: Drehpunkt am Scharnier, Lackteil (für Tuning), Kabinenauskleidung */
  private doorPivot: THREE.Group | null = null;
  private doorPaint: THREE.Mesh | null = null;
  private doorGlass: THREE.Mesh | null = null;
  private doorLining: THREE.Mesh | null = null;
  private doorSign = 1;
  /** 0 = zu, 1 = ganz offen */
  private doorT = 0;
  private doorHold = 0;
  private doorOpening = false;
  /** wird aufgerufen, wenn die Tür ins Schloss fällt */
  onDoorShut: (() => void) | null = null;
  /** Detailstufen: nahe = unterteilt + Detailräder, weit = Originalgeometrie */
  private farBodyMesh: THREE.Mesh | null = null;
  private nearOnly: THREE.Object3D[] = [];
  private farOnly: THREE.Object3D[] = [];
  private lodFar = false;
  /** Fährt jemand (KI-Verkehr)? Dann ist hinter der Scheibe ein Fahrer zu sehen. */
  occupied = false;
  /** Wischer: eigenes Material und Phase */
  private wiperMat: THREE.MeshStandardMaterial | null = null;
  private wipePhase = 0;
  private wipeAngle = 0;
  /** Regen für alle Wischer (setzt das Spiel) */
  static rain = 0;
  private neon: { mesh: THREE.Mesh; entry: { m: THREE.MeshBasicMaterial; c: THREE.Color } } | null = null;
  private spoiler: THREE.Group | null = null;
  private wheelSpin = 0;
  private roll = 0;
  private pitch = 0;
  private slopeP = 0;
  private slopeR = 0;
  private lastSpeed = 0;
  /** Querrutschen in m/s (Drift, Vollbremsung) – für Reifenquietschen und Rauch */
  slip = 0;
  private sirenT = 0;
  braking = false;
  /** Radradius (Modell) für die Drehung der Räder */
  private wheelR: number;
  /** Höhe des Heckdeckels (Spoiler) */
  private deckY: number;

  constructor(readonly kind: VehicleKind, color?: string) {
    this.spec = SPECS[kind];
    this.color = color ?? this.spec.colors[Math.floor(Math.random() * this.spec.colors.length)];
    this.maxSpeed = this.spec.maxSpeed;
    this.accel = this.spec.accel;
    this.grip = this.spec.grip;
    this.tuneData = defaultTune(this.color);
    this.wheelR = this.spec.wheelR;
    this.deckY = this.spec.wheelR * 0.85 + this.spec.bodyH;
    const mk = (geo: THREE.BufferGeometry, m: THREE.Material, shadow = false) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.castShadow = shadow;
      mesh.receiveShadow = shadow;
      this.visual.add(mesh);
      return mesh;
    };
    this.tailMat = tailMaterial();
    const variants = MODEL_OF[kind];
    let hash = 0;
    for (const ch of this.color) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
    const mp = Models.ready ? modelParts(kind, variants[Math.abs(hash) % variants.length]) : null;
    if (mp) this.buildFromModel(mp, mk);
    else this.buildProcedural(mk);
    this.group.add(this.visual);
    // weicher Kontaktschatten direkt unter dem Auto
    const cs = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), M.contact);
    if (!M.contact.map) { M.contact.map = contactShadowTexture(); M.contact.needsUpdate = true; }
    cs.scale.set(this.spec.width * 1.18, 1, this.spec.length * 1.06);
    cs.position.y = 0.02;
    cs.renderOrder = 1;
    this.group.add(cs);
    Vehicle.live.add(this);
  }

  /** Echtes Modell: Lack, Glas, Lichter je Material, Räder als eigene Knoten */
  private buildFromModel(mp: ModelParts, mk: (g: THREE.BufferGeometry, m: THREE.Material, shadow?: boolean) => THREE.Mesh): void {
    const P = mp.parts;
    this.wheelR = mp.wheelR;
    this.deckY = mp.deckY;
    const fixedPaint = this.kind === 'police' || this.kind === 'taxi';
    const near: THREE.Object3D[] = [];
    this.bodyMesh = mk(P.paint ?? new THREE.BufferGeometry(), paint(fixedPaint ? this.spec.colors[0] : this.color), true);
    this.glassMesh = mk(P.glass ?? new THREE.BufferGeometry(), M.glass, true);
    near.push(this.bodyMesh, this.glassMesh);
    if (P.trim) near.push(mk(P.trim, M.trim, true));
    if (P.grey) near.push(mk(P.grey, M.grey));
    if (P.plate) near.push(mk(P.plate, M.plate));
    if (P.policeBlack) near.push(mk(P.policeBlack, M.policeBlack, true));
    if (mp.details) near.push(mk(mp.details, M.detail));
    if (mp.fin) { this.finMesh = mk(mp.fin, this.bodyMesh.material as THREE.Material, true); near.push(this.finMesh); }
    if (mp.chrome) near.push(mk(mp.chrome, M.chrome));
    if (mp.wipers) {
      // eigenes Material je Auto (gleiches Programm): so hat jedes Auto seinen eigenen Wischer-Winkel
      this.wiperMat = M.wiper.clone();
      this.wiperMat.onBeforeCompile = M.wiper.onBeforeCompile;
      this.wiperMat.customProgramCacheKey = M.wiper.customProgramCacheKey;
      near.push(mk(mp.wipers, this.wiperMat));
    }
    if (mp.plate) near.push(mk(mp.plate.plate, plateMaterial(Math.floor(Math.random() * 32))), mk(mp.plate.holder, M.trim));
    if (P.head) { ensureLampUv(P.head); mk(P.head, headlightMaterial()); }
    if (P.tail) { ensureLampUv(P.tail); mk(P.tail, this.tailMat); }
    if (P.sign) near.push(mk(P.sign, M.taxiSign));
    if (P.sirenRed || P.sirenBlue) {
      for (const [g, col] of [[P.sirenRed, [3, 0.1, 0.15]], [P.sirenBlue, [0.1, 0.4, 4]]] as const) {
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(...col) });
        if (g) mk(g, m);
        this.sirenMats.push(m);
      }
      if (P.sirenWhite) mk(P.sirenWhite, M.head);
    }
    // Weit weg: alles Blech + Scheiben in einem Netz, alle Räder in einem Netz (spart ~10 Draw Calls je Auto)
    if (mp.farBody) {
      this.farBodyMesh = mk(mp.farBody, farPaint(fixedPaint ? this.spec.colors[0] : this.color), true);
      this.farBodyMesh.visible = false;
      this.farOnly.push(this.farBodyMesh);
    }
    if (mp.farWheels) {
      const fw = mk(mp.farWheels, M.farWheel);
      fw.visible = false;
      this.farOnly.push(fw);
    }
    if (mp.farBody) this.nearOnly.push(...near);
    // Detaillierte Räder: Reifen mit Profil, Alufelge, Bremsscheibe, Bremssattel
    const sporty = this.kind === 'sport' || this.kind === 'muscle';
    for (const w of mp.wheels) {
      const geo = wheelGeometry(mp.rimStyle, w.R, w.width);
      const pivot = new THREE.Group();
      pivot.position.copy(w.center);
      if (w.center.x < 0) pivot.scale.x = -1; // Außenseite zeigt immer nach außen
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(geo.tire, M.rubber);
      tire.castShadow = true;
      const rim = new THREE.Mesh(geo.rim, M.rim);
      this.rimMeshes.push(rim);
      const cal = new THREE.Mesh(geo.caliper, sporty ? M.caliperRed : M.caliper);
      spin.add(tire, rim, new THREE.Mesh(geo.barrel, M.rimBed), new THREE.Mesh(geo.disc, M.disc));
      pivot.add(spin, cal);
      this.group.add(pivot);
      this.wheels.push(pivot);
      // ohne zusammengefasste Fern-Räder bleiben die Räder immer sichtbar
      if (mp.farWheels) this.nearOnly.push(pivot);
    }
    // Fahrertür als eigenes, drehbares Teil
    if (mp.door) {
      const d = mp.door;
      const pivot = new THREE.Group();
      pivot.position.copy(d.hinge);
      const add = (g: THREE.BufferGeometry | undefined, m: THREE.Material, shadow: boolean) => {
        if (!g) return null;
        const mesh = new THREE.Mesh(g, m);
        mesh.castShadow = shadow;
        mesh.receiveShadow = shadow;
        pivot.add(mesh);
        return mesh;
      };
      this.doorPaint = add(d.door.paint, this.bodyMesh.material as THREE.Material, true);
      this.doorGlass = add(d.door.glass, M.glass, true);
      add(d.door.policeBlack, M.policeBlack, true);
      if (d.misc) add(d.misc, M.detail, false);
      this.visual.add(pivot);
      this.doorPivot = pivot;
      this.doorSign = d.openSign;
      if (d.lining) {
        this.doorLining = new THREE.Mesh(d.lining, M.interior);
        this.doorLining.visible = false;
        this.visual.add(this.doorLining);
      }
      if (mp.farBody) this.nearOnly.push(pivot);
    }
    // Innenraum hinter den Scheiben
    const gl = P.glass;
    if (gl) {
      gl.computeBoundingBox();
      const bb = gl.boundingBox!;
      const ig = interiorGeometry(this.kind + '|' + mp.rimStyle, { min: bb.min, max: bb.max });
      if (!M.screen.map) { M.screen.map = dashTexture(); M.screen.needsUpdate = true; }
      this.nearOnly.push(mk(ig.seats, M.interior), mk(ig.inserts, M.seatInsert), mk(ig.dash, M.dash), mk(ig.screens, M.screen));
      this.driverMesh = mk(ig.driver, M.person);
      this.driverMesh.visible = false;
      this.addSeats(ig.layout);
    }
  }

  private addSeats(l: SeatLayout): void {
    for (const [x, z] of [[l.sx, l.fz], [-l.sx, l.fz], [l.sx, l.rz], [-l.sx, l.rz]]) {
      const anchor = new THREE.Group();
      anchor.position.set(x, l.hipY, z);
      this.visual.add(anchor);
      // Kopfknochen sitzt ~0.2 m unter dem Scheitel, dazu etwas Luft zum Dachhimmel
      this.seatSlots.push({ anchor, headMax: l.roofY - l.hipY - 0.32, ch: null, rig: null, home: null, off: new THREE.Vector3(), enter: null });
    }
  }

  /** Anzahl Sitzplätze (0 = keine, z. B. Ersatzmodell ohne Innenraum) */
  get seatCount(): number {
    return this.seatSlots.length;
  }

  /** Auf welchem Sitz sitzt `ch`? (−1 = gar nicht) */
  seatOf(ch: Character): number {
    return this.seatSlots.findIndex((s) => s.ch === ch);
  }

  /** erster freier Sitz ab `from` (−1 = voll) */
  freeSeat(from = 1): number {
    for (let i = from; i < this.seatSlots.length; i++) if (!this.seatSlots[i].ch) return i;
    return -1;
  }

  /**
   * Figur sichtbar auf Sitz `i` setzen (Fahrer: Lenkrad-Animation, sonst Mitfahrer).
   * Wer dort schon sitzt, steigt aus. Gibt false zurück, wenn es den Sitz nicht gibt.
   */
  seat(i: number, ch: Character): boolean {
    const s = this.seatSlots[i];
    if (!s) return false;
    if (s.ch === ch) return true;
    if (s.ch) this.unseat(s.ch);
    if (ch.seatedIn) ch.seatedIn.unseat(ch);
    const root = ch.object;
    // stand die Figur sichtbar neben dem Auto? → vom Standort auf den Sitz gleiten statt springen
    s.enter = null;
    if (root.parent && root.visible) {
      root.getWorldPosition(_sw);
      if (_sw.distanceToSquared(this.position) < 25) {
        this.group.updateMatrixWorld(true);
        const yaw = Math.atan2(Math.sin(root.rotation.y - this.heading), Math.cos(root.rotation.y - this.heading));
        s.enter = { t: 0, from: s.anchor.worldToLocal(_sw.clone()), yaw };
      }
    }
    s.ch = ch;
    s.home = root.parent;
    s.anchor.add(root);
    s.off.set(0, 0, 0);
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    root.visible = true;
    ch.seatedIn = this;
    ch.setSeated(true);
    this.poseSeat(s, i);
    return true;
  }

  /** Figur steigt aus: hängt wieder in der Szene (an derselben Weltposition) */
  unseat(ch: Character): void {
    const s = this.seatSlots.find((q) => q.ch === ch);
    if (ch.seatedIn === this) ch.seatedIn = null;
    if (!s) return;
    const root = ch.object;
    const sat = !!s.rig?.seatBones();
    s.ch = null;
    s.rig = null;
    if (root.parent === s.anchor) {
      // zurück dorthin, wo die Figur vorher hing (Figuren aus einem Vorrat hingen nirgends → weg)
      const home = s.home;
      const shown = root.visible && !s.enter && sat;
      root.updateMatrixWorld(true);
      root.getWorldPosition(_sw);
      root.getWorldQuaternion(_sq);
      const yaw = _se.setFromQuaternion(_sq, 'YXZ').y;
      if (home) home.attach(root);
      else root.removeFromParent();
      root.rotation.set(0, root.rotation.y, 0);
      // sichtbar ausgestiegen → vom Sitz zur Tür gleiten (die Figur bewegt sich in Character.update)
      if (home && shown) ch.beginExit(_sw, yaw);
    }
    s.home = null;
    ch.setSeated(false);
    ch.model.setPose('none');
  }

  private poseSeat(s: SeatSlot, i: number): void {
    const rig = s.ch!.model;
    s.rig = rig;
    rig.setPose(i === 0 ? 'drive' : 'ride');
    // Ersatzfigur ohne Knochen kann nicht sitzen: dann lieber unsichtbar (Silhouette übernimmt)
    if (!rig.seatBones()) rig.root.visible = false;
  }

  /** Sitzende Figuren animieren und Becken/Kopf exakt auf Sitz und unter das Dach legen */
  private updateSeats(dt: number): void {
    for (let i = 0; i < this.seatSlots.length; i++) {
      const s = this.seatSlots[i];
      const ch = s.ch;
      if (!ch) continue;
      // Figur wurde entsorgt oder woanders hingehängt → Sitz freigeben
      if (ch.object.parent !== s.anchor) { s.ch = null; s.rig = null; if (ch.seatedIn === this) { ch.seatedIn = null; ch.setSeated(false); } continue; }
      if (ch.model !== s.rig) this.poseSeat(s, i); // neues Outfit = neues Modell
      const rig = ch.model;
      rig.update(dt, 0);
      const b = rig.seatBones();
      if (!b) continue;
      const root = rig.root;
      // in der Sitzlage messen: Becken auf den Sitz, Kopf unters Dach
      root.position.copy(s.off);
      root.rotation.set(0, 0, 0);
      root.updateMatrixWorld(true);
      _sInv.copy(s.anchor.matrixWorld).invert();
      _sp.setFromMatrixPosition(b.pelvis.matrixWorld).applyMatrix4(_sInv);
      _sh.setFromMatrixPosition(b.head.matrixWorld).applyMatrix4(_sInv);
      s.off.x -= _sp.x;
      s.off.z -= _sp.z;
      s.off.y -= Math.max(_sp.y, _sh.y - s.headMax);
      const e = s.enter;
      if (e) {
        e.t = Math.min(1, e.t + dt / ENTER_TIME);
        const k = e.t * e.t * (3 - 2 * e.t);
        // erst seitlich hinein, dann absenken (Kopf zieht unter dem Türrahmen durch)
        root.position.set(
          e.from.x + (s.off.x - e.from.x) * k,
          e.from.y + (s.off.y - e.from.y) * Math.min(1, k * 1.4),
          e.from.z + (s.off.z - e.from.z) * k,
        );
        root.rotation.y = e.yaw * (1 - k);
        if (e.t >= 1) s.enter = null;
      } else root.position.copy(s.off);
    }
  }

  /** Ersatz, falls die Modelle nicht geladen sind: Karosserie aus Querschnitten */
  private buildProcedural(mk: (g: THREE.BufferGeometry, m: THREE.Material, shadow?: boolean) => THREE.Mesh): void {
    const kind = this.kind;
    const g = kindGeo(kind);
    this.bodyMesh = mk(g.body, paint(this.color), true);
    this.glassMesh = mk(g.cabin, M.glass, true);
    mk(g.trim, M.trim);
    ensureLampUv(g.lightsF);
    ensureLampUv(g.lightsR);
    mk(g.lightsF, headlightMaterial());
    mk(g.lightsR, this.tailMat);
    if (g.stripe) mk(g.stripe, M.policeBlack);

    const s = this.spec;
    if (kind === 'taxi') {
      const sign = new THREE.Mesh(new RoundedBoxGeometry(0.7, 0.2, 0.32, 2, 0.05), M.taxiSign);
      sign.position.set(0, s.wheelR * 0.85 + s.bodyH + s.cabinH + 0.04, s.cabinZ);
      this.visual.add(sign);
    }
    if (kind === 'police') {
      const y = s.wheelR * 0.85 + s.bodyH + s.cabinH + 0.02;
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 0.3), M.trim);
      base.position.set(0, y, s.cabinZ);
      this.visual.add(base);
      for (const [x, col] of [[-0.32, [3, 0.1, 0.15]], [0.32, [0.1, 0.4, 4]]] as const) {
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(...col) });
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.26), m);
        bar.position.set(x, y + 0.09, s.cabinZ);
        this.visual.add(bar);
        this.sirenMats.push(m);
      }
    }

    const wx = s.width / 2 - 0.08;
    const wz = s.length / 2 - s.wheelR - 0.35;
    for (const [x, z] of [[-wx, wz], [wx, wz], [-wx, -wz], [wx, -wz]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, s.wheelR, z);
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(g.wheel, M.rubber);
      tire.castShadow = true;
      const rim = new THREE.Mesh(g.rim, M.rim);
      this.rimMeshes.push(rim);
      spin.add(tire, rim);
      pivot.add(spin);
      this.group.add(pivot);
      this.wheels.push(pivot);
    }
  }

  get object(): THREE.Object3D {
    return this.group;
  }

  get tune(): Tune {
    return { ...this.tuneData };
  }

  /** Tuning anwenden: Optik sofort, Leistung über maxSpeed/accel/grip. */
  applyTune(t: Tune): void {
    this.tuneData = { ...t };
    const s = this.spec;
    this.color = t.color;
    if (this.kind !== 'police' && this.kind !== 'taxi') this.bodyMesh.material = paint(t.color, t.finish);
    else this.bodyMesh.material = paint(this.spec.colors[0], t.finish);
    if (this.doorPaint) this.doorPaint.material = this.bodyMesh.material;
    if (this.finMesh) this.finMesh.material = this.bodyMesh.material;
    if (this.farBodyMesh) this.farBodyMesh.material = farPaint(this.kind !== 'police' && this.kind !== 'taxi' ? t.color : this.spec.colors[0]);
    for (const r of this.rimMeshes) r.material = t.rims ? rimMat(t.rims) : M.rim;
    this.glassMesh.material = tintMats[t.tint] ?? M.glass;
    if (this.doorGlass) this.doorGlass.material = this.glassMesh.material;
    this.maxSpeed = s.maxSpeed * (1 + 0.07 * t.engine);
    this.accel = s.accel * (1 + 0.16 * t.engine);
    this.grip = s.grip + 1.3 * t.grip;

    // Unterbodenbeleuchtung
    if (t.neon) {
      if (!this.neon) {
        const m = new THREE.MeshBasicMaterial({ map: neonTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.width + 1.6, s.length + 1.8).rotateX(-Math.PI / 2), m);
        mesh.position.y = 0.04;
        mesh.renderOrder = 2;
        this.group.add(mesh);
        const entry = { m, c: new THREE.Color() };
        neonMats.add(entry);
        this.neon = { mesh, entry };
      }
      this.neon.entry.c.set(t.neon);
      this.neon.entry.m.color.copy(this.neon.entry.c).multiplyScalar(0.5 + nightLevel * 2.5);
    } else if (this.neon) {
      this.neon.mesh.removeFromParent();
      this.neon.entry.m.dispose();
      neonMats.delete(this.neon.entry);
      this.neon = null;
    }

    // GT-Heckflügel in Wagenfarbe
    if (t.spoiler && !this.spoiler) {
      const g = new THREE.Group();
      const y = this.deckY - 0.02;
      const wing = new THREE.Mesh(new RoundedBoxGeometry(s.width * 0.95, 0.06, 0.42, 2, 0.02), M.trim);
      wing.position.set(0, y + 0.42, -s.length / 2 + 0.3);
      wing.castShadow = true;
      g.add(wing);
      for (const x of [-0.5, 0.5]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.14), M.trim);
        strut.position.set(x * s.width * 0.6, y + 0.21, -s.length / 2 + 0.32);
        g.add(strut);
      }
      this.visual.add(g);
      this.spoiler = g;
    } else if (!t.spoiler && this.spoiler) {
      this.spoiler.removeFromParent();
      this.spoiler = null;
    }
  }

  /** Alle lebenden Autos (für die Detailstufen) */
  private static live = new Set<Vehicle>();

  /** Detailstufen aller Autos nach Entfernung zur Kamera (jedes Bild vom Spiel aufgerufen) */
  static updateLods(viewer: THREE.Vector3): void {
    for (const v of Vehicle.live) v.setLod(v.position.distanceToSquared(viewer));
  }

  /** Detailstufe nach Entfernung zur Kamera (mit Hysterese gegen Flackern) */
  setLod(distSq: number): void {
    const far = this.lodFar ? distSq > 24 * 24 : distSq > 29 * 29;
    if (far === this.lodFar) return;
    this.lodFar = far;
    for (const o of this.nearOnly) o.visible = !far;
    for (const o of this.farOnly) o.visible = far;
  }

  /** Vorwärtsrichtung auf dem Boden */
  forward(out = fwd): THREE.Vector3 {
    return out.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  get kmh(): number {
    return Math.abs(this.speed) * 3.6;
  }

  /** Zwei Kollisionskreise (vorne/hinten) */
  circle(i: 0 | 1, out: { x: number; z: number }): { x: number; z: number } {
    const off = (i === 0 ? 1 : -1) * this.spec.length * 0.28;
    out.x = this.position.x + Math.sin(this.heading) * off;
    out.z = this.position.z + Math.cos(this.heading) * off;
    return out;
  }

  get radius(): number {
    return this.spec.width * 0.55;
  }

  /** Position der Fahrertür (zum Ein-/Aussteigen) */
  doorPosition(out = new THREE.Vector3()): THREE.Vector3 {
    const side = this.spec.width / 2 + 0.7;
    return out.set(this.position.x + Math.cos(this.heading) * side, this.position.y, this.position.z - Math.sin(this.heading) * side);
  }

  /** Fahrphysik. Gibt die Aufprallgeschwindigkeit zurück (0 = kein Unfall). */
  drive(dt: number, input: DriveInput, city: City): number {
    const s = this.spec;
    const f = this.forward();
    let impact = 0;

    // Gas / Bremse / Rückwärts
    const t = input.throttle;
    this.braking = false;
    if (t > 0.05) {
      if (this.speed < -0.5) { this.speed += 18 * t * dt; this.braking = true; }
      else {
        const k = 1 - Math.max(0, this.speed) / this.maxSpeed;
        this.speed += this.accel * (1 + PLUS_BOOST * this.plus) * t * (0.35 + 0.65 * k) * dt;
      }
    } else if (t < -0.05) {
      if (this.speed > 0.5) { this.speed += 22 * t * dt; this.braking = true; }
      else this.speed = Math.max(-9, this.speed + 6 * t * dt);
    }
    if (input.handbrake) {
      this.speed *= Math.max(0, 1 - dt * 1.2);
      this.braking = true;
    }
    // Roll- und Luftwiderstand
    this.speed -= this.speed * (0.18 + Math.abs(this.speed) * 0.006) * dt;
    // Hangabtrieb: bergauf langsamer, bergab schneller (slopeP < 0 heißt: vorne höher)
    if (Math.abs(this.slopeP) > 0.004) this.speed += 9.81 * Math.sin(this.slopeP) * 0.85 * dt;
    if (Math.abs(t) < 0.05 && Math.abs(this.speed) < 0.3) this.speed = 0;
    // leerer Tank: nur noch Kriechtempo (bis zur nächsten Zapfsäule)
    const vmax = this.fuel <= 0 && !this.fleet ? Math.min(this.maxSpeed, EMPTY_CRAWL) : this.maxSpeed;
    this.speed = THREE.MathUtils.clamp(this.speed, -Math.min(9, vmax), vmax);

    // Lenkung: bei hoher Geschwindigkeit weniger Einschlag
    const speedK = Math.min(1, Math.abs(this.speed) / this.maxSpeed);
    const maxSteer = 0.6 * (1 - speedK * 0.55);
    this.steer += (input.steer * maxSteer - this.steer) * Math.min(1, dt * 8);
    const wheelBase = s.length * 0.6;
    const yawRate = (this.speed / wheelBase) * Math.tan(this.steer) * (input.handbrake ? 1.5 : 1);
    this.heading -= yawRate * dt;

    // Haftung: Geschwindigkeitsvektor folgt der Fahrzeugrichtung (Handbremse = Drift)
    const grip = input.handbrake ? 1.6 : this.grip;
    this.forward(f);
    const target = f.clone().multiplyScalar(this.speed);
    this.velocity.lerp(target, 1 - Math.exp(-grip * dt));
    this.position.addScaledVector(this.velocity, dt);
    // Rutschen quer zur Fahrtrichtung (Drift) bzw. Vollbremsung → Reifenquietschen, Rauch
    const lat = Math.abs(this.velocity.x * f.z - this.velocity.z * f.x);
    this.slip = lat + (this.braking && t < -0.5 && Math.abs(this.speed) > 8 ? 4 : 0);

    impact = this.collide(city);

    // Federung: Wanken in Kurven, Nicken beim Bremsen/Beschleunigen
    const accel = (this.speed - this.lastSpeed) / Math.max(dt, 1e-3);
    this.lastSpeed = this.speed;
    this.roll += (THREE.MathUtils.clamp(yawRate * this.speed * 0.012, -0.08, 0.08) - this.roll) * Math.min(1, dt * 6);
    this.pitch += (THREE.MathUtils.clamp(-accel * 0.006, -0.06, 0.06) - this.pitch) * Math.min(1, dt * 6);
    return impact;
  }

  /** Kollision mit Gebäuden/Hindernissen über die zwei Kreise. */
  collide(city: City): number {
    let impact = 0;
    for (const i of [0, 1] as const) {
      const c = this.circle(i, tmp);
      const bx = c.x, bz = c.z;
      city.collision.resolve(c, this.radius);
      const dx = c.x - bx, dz = c.z - bz;
      if (dx !== 0 || dz !== 0) {
        this.position.x += dx;
        this.position.z += dz;
        const n = Math.hypot(dx, dz);
        const nx = dx / n, nz = dz / n;
        const vn = this.velocity.x * nx + this.velocity.z * nz;
        if (vn < 0) {
          impact = Math.max(impact, -vn);
          this.velocity.x -= vn * nx * 1.3;
          this.velocity.z -= vn * nz * 1.3;
          this.speed *= 0.55;
        }
      }
    }
    if (impact > 6) this.health = Math.max(0, this.health - impact * 0.008);
    return impact;
  }

  /** Optik aktualisieren (Räder, Federung, Lichter). */
  updateVisual(dt: number, city: City): void {
    if (this.wiperMat) this.updateWipers(dt);
    const gy = city.groundHeight(this.position.x, this.position.z);
    this.position.y += (gy - this.position.y) * Math.min(1, dt * 12);
    this.group.position.copy(this.position);
    this.group.rotation.y = this.heading;
    // Hangneigung: Höhe vorne/hinten und links/rechts (auf ebenem Boden 0)
    const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    const L = this.spec.length * 0.4, W = 0.8;
    const hf = city.groundHeight(this.position.x + sh * L, this.position.z + ch * L);
    const hb = city.groundHeight(this.position.x - sh * L, this.position.z - ch * L);
    const hr = city.groundHeight(this.position.x + ch * W, this.position.z - sh * W);
    const hl = city.groundHeight(this.position.x - ch * W, this.position.z + sh * W);
    const slopeP = hf === hb ? 0 : -Math.atan2(hf - hb, 2 * L);
    const slopeR = hr === hl ? 0 : Math.atan2(hr - hl, 2 * W);
    // in Städten gibt es nur Bordsteinkanten (≤ 0,2 m) – die nicht als Neigung zeigen
    const hilly = Math.max(hf, hb, hr, hl) > 0.25;
    this.slopeP += ((hilly ? slopeP : 0) - this.slopeP) * Math.min(1, dt * 8);
    this.slopeR += ((hilly ? slopeR : 0) - this.slopeR) * Math.min(1, dt * 8);
    this.visual.rotation.set(this.pitch + this.slopeP, 0, this.roll + this.slopeR);
    if (this.driverMesh) {
      const real = this.seatSlots[0]?.ch;
      this.driverMesh.visible = (this.occupied || !!this.driver || this.playerDriven) && !(real && real.model.seatBones());
    }
    if (this.seatSlots.length) this.updateSeats(dt);
    this.wheelSpin += (this.speed / this.wheelR) * dt;
    this.wheels.forEach((w, i) => {
      w.rotation.y = i < 2 ? -this.steer : 0;
      (w.children[0] as THREE.Group).rotation.x = this.wheelSpin;
    });
    setTailBrake(this.tailMat, this.braking);
    this.updateDoor(dt);
    if (this.sirenMats.length) {
      this.sirenT += dt;
      const on = this.siren ? Math.floor(this.sirenT * 6) % 2 : -1;
      this.sirenMats[0].color.setRGB(3, 0.1, 0.15).multiplyScalar(on === 0 ? 2.2 : on === 1 ? 0.15 : 0.4);
      this.sirenMats[1].color.setRGB(0.1, 0.4, 4).multiplyScalar(on === 1 ? 2.2 : on === 0 ? 0.15 : 0.4);
    }
  }

  /** Fahrertür öffnen und nach `hold` Sekunden wieder schließen */
  openDoor(hold = 0.5): void {
    if (!this.doorPivot) return;
    this.doorOpening = true;
    this.doorHold = hold;
  }

  /** Tür bewegt sich gerade oder steht offen */
  get doorActive(): boolean {
    return this.doorOpening || this.doorT > 0;
  }

  /** Scheibenwischer: bei Regen hin und her (schneller bei starkem Regen), dazwischen kurz Pause; sonst in Ruhelage */
  private updateWipers(dt: number): void {
    const driven = this.occupied || !!this.driver || this.playerDriven || Math.abs(this.speed) > 0.3;
    const r = Vehicle.rain;
    if (driven && r > 0.12) {
      this.wipePhase += dt * (0.55 + r * 0.9);
    } else if (this.wipePhase % 1 > 0.001) {
      // zur Ruhelage zurückwischen
      this.wipePhase = Math.min(Math.ceil(this.wipePhase), this.wipePhase + dt * 1.2);
    }
    const f = this.wipePhase % 1;
    // 0..0.8 hin und zurück, 0.8..1 Pause unten
    const t = Math.min(1, f / 0.8);
    const a = 1.45 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2));
    if (a !== this.wipeAngle) {
      this.wipeAngle = a;
      (this.wiperMat!.userData.wipe as { value: number }).value = a;
    }
  }

  updateDoor(dt: number): void {
    if (!this.doorPivot) return;
    const before = this.doorT;
    if (this.doorOpening) {
      this.doorT = Math.min(1, this.doorT + dt / 0.38);
      if (this.doorT >= 1) {
        this.doorHold -= dt;
        if (this.doorHold <= 0 || Math.abs(this.speed) > 1.5) this.doorOpening = false;
      }
    } else if (this.doorT > 0) {
      // zuschwingen: schneller werdend, am Ende ins Schloss
      this.doorT = Math.max(0, this.doorT - dt * (1.2 + 3.6 * (1 - this.doorT)) * (Math.abs(this.speed) > 1.5 ? 2 : 1));
      if (this.doorT === 0 && before > 0) this.onDoorShut?.();
    }
    if (this.doorT === before && this.doorT === 0) return;
    // Öffnen mit leichtem Überschwingen am Anschlag
    const u = this.doorT - 1;
    const ease = 1 + 1.6 * u * u * u + 0.6 * u * u;
    this.doorPivot.rotation.y = this.doorSign * 1.1 * ease;
    if (this.doorLining) this.doorLining.visible = this.doorT > 0.002 && !this.lodFar;
  }

  dispose(): void {
    for (const s of this.seatSlots) if (s.ch) this.unseat(s.ch);
    Vehicle.live.delete(this);
    this.group.removeFromParent();
    if (this.neon) { this.neon.entry.m.dispose(); neonMats.delete(this.neon.entry); }
    this.tailMat.dispose();
    this.sirenMats.forEach((m) => m.dispose());
  }
}

/** Auto ↔ Auto: Kreise auseinanderschieben und Geschwindigkeit abbauen. */
export function collideVehicles(vs: Vehicle[]): number {
  let maxImpact = 0;
  const a0 = { x: 0, z: 0 }, b0 = { x: 0, z: 0 };
  for (let i = 0; i < vs.length; i++) {
    const a = vs[i];
    for (let j = i + 1; j < vs.length; j++) {
      const b = vs[j];
      if (Math.abs(a.position.x - b.position.x) > 7 || Math.abs(a.position.z - b.position.z) > 7) continue;
      for (const ia of [0, 1] as const) {
        for (const ib of [0, 1] as const) {
          a.circle(ia, a0);
          b.circle(ib, b0);
          const dx = b0.x - a0.x, dz = b0.z - a0.z;
          const min = a.radius + b.radius;
          const d2 = dx * dx + dz * dz;
          if (d2 >= min * min || d2 < 1e-6) continue;
          const d = Math.sqrt(d2);
          const push = (min - d) * 0.5;
          const nx = dx / d, nz = dz / d;
          a.position.x -= nx * push; a.position.z -= nz * push;
          b.position.x += nx * push; b.position.z += nz * push;
          const rel = (b.velocity.x - a.velocity.x) * nx + (b.velocity.z - a.velocity.z) * nz;
          if (rel < 0) {
            maxImpact = Math.max(maxImpact, -rel);
            const imp = -rel * 0.6;
            a.velocity.x -= nx * imp; a.velocity.z -= nz * imp;
            b.velocity.x += nx * imp; b.velocity.z += nz * imp;
            a.speed *= 0.7;
            b.speed *= 0.7;
          }
        }
      }
    }
  }
  return maxImpact;
}
