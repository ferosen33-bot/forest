import * as THREE from 'three';
import { track } from './assets';
import { getImage } from './download';

/**
 * Oberfläche für Bauteile ohne eigenes Bild (Kästen, Rohre, Stände, Geländer, Lampen …). Bisher waren sie glatt einfarbig.
 * Ein kleines Blatt mit sechs Oberflächen aus freien Fotos (`detail/a.webp`, `b.webp`, siehe CREDITS.md) liefert
 * Helligkeit, Rauheit und Relief; die Farbe bleibt die des Teils. Welche Oberfläche passt, entscheidet der Shader je Teil
 * nach Rauheit, Metall und Farbe. Gelegt wird sie nach der Lage der Fläche, UVs braucht es keine.
 */
export const DETAIL_KINDS = ['lack', 'putz', 'holz', 'stoff', 'metall', 'kunststoff'] as const;
export type DetailKind = (typeof DETAIL_KINDS)[number];
/** Kantenlänge einer Kachel in Metern (Lack und Metall auch in textures.ts, W_STEEL) */
const TILE = [1.3, 1.9, 1.5, 0.42, 1.1, 1.2];
const N = 512,
  COLS = 2;

const neutral = () => {
  const t = new THREE.DataArrayTexture(new Uint8Array(DETAIL_KINDS.length * 4).fill(128), 1, 1, DETAIL_KINDS.length);
  t.needsUpdate = true;
  return t;
};
export const DETAIL_SHEET: { value: THREE.DataArrayTexture } = { value: neutral() };
let loading: Promise<void> | null = null;

/** Bildpunkte beider Blätter zu einer Schichttextur: R Helligkeit, G Rauheit, B/A Relief */
export function weave(a: Uint8ClampedArray, b: Uint8ClampedArray, n: number, cols: number, layers: number): Uint8Array {
  const out = new Uint8Array(n * n * layers * 4),
    w = n * cols;
  for (let l = 0; l < layers; l++) {
    const x0 = (l % cols) * n,
      y0 = Math.floor(l / cols) * n;
    for (let y = 0; y < n; y++) {
      let i = ((y0 + y) * w + x0) * 4,
        o = (l * n + y) * n * 4;
      for (let x = 0; x < n; x++, i += 4, o += 4) {
        out[o] = a[i];
        out[o + 1] = a[i + 1];
        out[o + 2] = b[i];
        out[o + 3] = b[i + 1];
      }
    }
  }
  return out;
}

/** Lädt das Blatt (einmal; der Ladebildschirm wartet darauf) */
export function preloadSurfaceDetail(): Promise<void> {
  return (loading ??= track(
    Promise.all(['detail/a.webp', 'detail/b.webp'].map((f) => getImage(f))).then(([a, b]) => {
      const rows = DETAIL_KINDS.length / COLS;
      const px = (i: HTMLImageElement) => {
        const c = document.createElement('canvas');
        c.width = N * COLS;
        c.height = N * rows;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(i, 0, 0);
        return g.getImageData(0, 0, c.width, c.height).data;
      };
      const t = new THREE.DataArrayTexture(weave(px(a), px(b), N, COLS, DETAIL_KINDS.length), N, N, DETAIL_KINDS.length);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 4;
      t.needsUpdate = true;
      DETAIL_SHEET.value.dispose();
      DETAIL_SHEET.value = t;
    }),
    'detail',
  ).catch(() => void (loading = null)));
}

const VERT_HEAD = /* glsl */ `
attribute float grain;
uniform vec3 uSdTint;
uniform vec3 uSdMat;
varying vec3 vSdP;
varying vec3 vSdN;
flat varying vec2 vSdL;
float sdKind(vec3 c) {
  if (uSdMat.z >= 0.0) return uSdMat.z;
  float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  if (uSdMat.y > 0.6) return 4.0;
  // Brauntöne: Holz
  if (uSdMat.x > 0.35 && c.r > c.g && c.g > c.b && lum < 0.36 && lum > 0.012 && (c.r - c.b) > 0.45 * c.r && c.g > 0.36 * c.r && c.g < 0.8 * c.r) return 2.0;
  if (uSdMat.y > 0.15) return 0.0;
  if (uSdMat.x < 0.3) return 5.0;
  // helle, unbunte Teile sind verputzt oder gegossen, dunkle und bunte lackiert
  return lum > 0.3 && hi - lo < 0.28 * hi ? 1.0 : 0.0;
}`;
const VERT = /* glsl */ `
{
  vec3 sdS = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)), sdC = uSdTint, sdO = vec3(0.0);
#if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
  sdC *= color.rgb;
#endif
#ifdef USE_INSTANCING
  sdS *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  sdO = fract(instanceMatrix[3].xzy * 0.37) * 3.0;
#endif
#ifdef USE_INSTANCING_COLOR
  sdC *= instanceColor.rgb;
#endif
  vSdP = position * sdS + sdO;
  vSdN = objectNormal / max(sdS, vec3(1e-4));
  vSdL = vec2(sdKind(sdC), grain);
}`;
const FRAG_HEAD = /* glsl */ `
uniform mediump sampler2DArray uSdMap;
varying vec3 vSdP;
varying vec3 vSdN;
flat varying vec2 vSdL;
vec4 sdT = vec4(0.5);
vec2 sdDx, sdDy;
const float SD_TILE[${TILE.length}] = float[${TILE.length}](${TILE.map((v) => v.toFixed(2)).join(', ')});
// Fläche nach ihrer Lage: Maserung und Bürstung laufen entlang der längsten Kante des Teils
vec2 sdPick(vec3 p, vec3 n) {
  if (n.y > max(n.x, n.z)) return vSdL.y > 1.5 ? p.zx : p.xz;
  vec2 q = n.x > n.z ? p.zy : p.xy;
  return vSdL.y > 0.5 && vSdL.y < 1.5 ? q.yx : q;
}`;
const FRAG_COLOR = /* glsl */ `
{
  vec3 sdA = abs(vSdN);
  int sdK = int(vSdL.x + 0.5);
  float sdM = 1.0 / SD_TILE[sdK];
  vec2 sdUv = sdPick(vSdP, sdA) * sdM;
  // Ableitungen der Lage, nicht der gewählten Koordinate: sonst flimmert die Kante zwischen zwei Flächen
  sdDx = sdPick(dFdx(vSdP), sdA) * sdM;
  sdDy = sdPick(dFdy(vSdP), sdA) * sdM;
  sdT = textureGrad(uSdMap, vec3(sdUv, vSdL.x), sdDx, sdDy);
  // dieselbe Oberfläche viermal größer: große Flächen wirken sonst gleichmäßig
  vec2 sdBig = textureGrad(uSdMap, vec3(sdUv.yx * 0.23 + 0.37, vSdL.x == 3.0 ? 1.0 : vSdL.x == 2.0 ? 0.0 : vSdL.x), sdDx.yx * 0.23, sdDy.yx * 0.23).rg;
  float sdV = sdT.r * 2.0 - 1.0;
  // auf hellen Flächen fällt jede Wolke auf: weiße Stützen und Dächer sollen gestrichen aussehen, nicht fleckig
  float sdCalm = mix(1.0, 0.35, smoothstep(0.3, 0.65, dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))));
  if (sdK == 0) {
    // Lack: Kratzer legen helleres Metall frei
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.5 + 0.16, clamp((sdV - 0.09) * 1.7, 0.0, 0.75));
    diffuseColor.rgb *= 1.0 + min(sdV, 0.09) * 1.3;
  } else diffuseColor.rgb *= max(0.0, 1.0 + sdV * 1.1 * sdCalm);
  diffuseColor.rgb *= 1.0 + (sdBig.r + sdBig.g - 1.0) * 0.55 * sdCalm;
}`;
const FRAG_ROUGH = /* glsl */ `
roughnessFactor = clamp(roughnessFactor + (sdT.g * 2.0 - 1.0) * mix(0.12, 0.5, min(roughnessFactor * 1.6, 1.0)), 0.045, 1.0);`;
const FRAG_NORMAL = /* glsl */ `
{
  vec3 sdQ0 = dFdx(-vViewPosition), sdQ1 = dFdy(-vViewPosition);
  vec3 sdP1 = cross(sdQ1, normal), sdP0 = cross(normal, sdQ0);
  vec3 sdTa = sdP1 * sdDx.x + sdP0 * sdDy.x, sdBi = sdP1 * sdDx.y + sdP0 * sdDy.y;
  float sdDet = max(dot(sdTa, sdTa), dot(sdBi, sdBi));
  vec2 sdN2 = (sdT.ba * 2.0 - 1.0) * 1.6;
  if (sdDet > 0.0) normal = normalize(normal + (sdTa * sdN2.x + sdBi * sdN2.y) * inversesqrt(sdDet));
}`;

const done = new WeakSet<THREE.Material>();

/** Legt die Oberfläche auf ein Material (`kind` fest vorgegeben oder je Teil nach Farbe und Glanz) */
export function surfaceDetail<M extends THREE.MeshStandardMaterial>(m: M, kind?: DetailKind): M {
  if (done.has(m)) return m;
  done.add(m);
  m.userData.detail = true;
  const before = m.onBeforeCompile.bind(m),
    key = m.customProgramCacheKey.bind(m);
  const fixed = kind ? DETAIL_KINDS.indexOf(kind) : -1;
  m.onBeforeCompile = (sh, r) => {
    before(sh, r);
    sh.uniforms.uSdMap = DETAIL_SHEET;
    sh.uniforms.uSdTint = { value: m.color };
    sh.uniforms.uSdMat = { value: new THREE.Vector3(m.roughness, m.metalness, fixed) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${FRAG_ROUGH}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_NORMAL}`);
  };
  m.customProgramCacheKey = () => `${key()}|detail`;
  m.needsUpdate = true;
  return m;
}

/**
 * Bildpunkte je Meter, mit denen das Farbbild auf dem Modell landet. Große Fahrzeuge und Bauwerke haben oft nur 30–100,
 * Wände und Böden rund 700 bis 1000 – aus der Nähe wirken solche Modelle verwaschen.
 */
export function texelDensity(g: THREE.BufferGeometry, m: THREE.MeshStandardMaterial, matrix: THREE.Matrix4): number {
  const img = m.map?.image as { width?: number; height?: number } | undefined,
    p = g.getAttribute('position'),
    t = g.getAttribute('uv'),
    ix = g.index;
  if (!img?.width || !img.height || !p || !t) return 0;
  const n = Math.floor((ix ? ix.count : p.count) / 3),
    step = Math.max(1, Math.floor(n / 1500));
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  let area = 0,
    uv = 0;
  for (let i = 0; i < n; i += step) {
    const k = [0, 1, 2].map((q) => (ix ? ix.getX(i * 3 + q) : i * 3 + q));
    k.forEach((q, j) => v[j].fromBufferAttribute(p as THREE.BufferAttribute, q).applyMatrix4(matrix));
    const [x0, y0, x1, y1, x2, y2] = k.flatMap((q) => [t.getX(q), t.getY(q)]);
    uv += Math.abs((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0));
    area += v[1].sub(v[0]).cross(v[2].sub(v[0])).length();
  }
  return area ? Math.sqrt((uv * Math.abs(m.map!.repeat.x * m.map!.repeat.y) * img.width * img.height) / area) : 0;
}

const FINE_COLOR = /* glsl */ `
{
  vec3 sdA = abs(vSdN);
  float sdM = 1.0 / SD_TILE[int(vSdL.x + 0.5)];
  vec2 sdUv = sdPick(vSdP, sdA) * sdM;
  sdDx = sdPick(dFdx(vSdP), sdA) * sdM;
  sdDy = sdPick(dFdy(vSdP), sdA) * sdM;
  sdT = textureGrad(uSdMap, vec3(sdUv, vSdL.x), sdDx, sdDy);
  diffuseColor.rgb *= max(0.0, 1.0 + clamp(sdT.r * 2.0 - 1.0, -0.6, 0.35) * uSdFine);
}`;
const FINE_ROUGH = /* glsl */ `
roughnessFactor = clamp(roughnessFactor + (sdT.g * 2.0 - 1.0) * 0.4 * uSdFine, 0.045, 1.0);`;

/** Feine Oberfläche über dem eigenen Bild: füllt aus der Nähe die Schärfe auf, die dem Bild fehlt (`k` 0–1) */
export function fineDetail<M extends THREE.MeshStandardMaterial>(m: M, kind: DetailKind, k: number): M {
  if (done.has(m)) return m;
  done.add(m);
  const before = m.onBeforeCompile.bind(m),
    key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    before(sh, r);
    sh.uniforms.uSdMap = DETAIL_SHEET;
    sh.uniforms.uSdTint = { value: m.color };
    sh.uniforms.uSdMat = { value: new THREE.Vector3(m.roughness, m.metalness, DETAIL_KINDS.indexOf(kind)) };
    sh.uniforms.uSdFine = { value: k };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${VERT_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_HEAD}\nuniform float uSdFine;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FINE_COLOR}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${FINE_ROUGH}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_NORMAL.replace('* 1.6;', '* 1.3 * uSdFine;')}`);
  };
  m.customProgramCacheKey = () => `${key()}|fine`;
  m.needsUpdate = true;
  void preloadSurfaceDetail();
  return m;
}

/** Kommt für die Oberfläche in Frage: undurchsichtig, ohne eigenes Bild und nicht selbst leuchtend */
export function isBare(m: THREE.Material): m is THREE.MeshStandardMaterial {
  const s = m as THREE.MeshStandardMaterial;
  if (!s.isMeshStandardMaterial || s.transparent || s.name === 'facadeGlass' || s.userData.smooth) return false;
  if (s.map || s.normalMap || s.bumpMap || s.roughnessMap || s.metalnessMap || s.emissiveMap) return false;
  return s.emissive.r + s.emissive.g + s.emissive.b < 0.05;
}

/** Halme, Blätter und Papierfetzen sind zu klein und zu dünn für ein Oberflächenbild */
const THIN = /^(grass|litter_)/;

/** Gibt allen Teilen ohne eigenes Bild unter `root` eine Oberfläche; Anzahl der Materialien zurück */
export function dressBare(root: THREE.Object3D): number {
  const found = new Set<THREE.Material>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as THREE.SkinnedMesh).isSkinnedMesh || THIN.test(m.name)) return;
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) if (isBare(x)) found.add(surfaceDetail(x));
  });
  if (found.size) void preloadSurfaceDetail();
  return found.size;
}

/** Merkt sich je Eckpunkt die längste Kante des Teils (0 x, 1 y, 2 z) – vor dem Zusammenfassen, in der Lage der Map */
export function grainOf(g: THREE.BufferGeometry) {
  g.computeBoundingBox();
  const s = g.boundingBox!.getSize(new THREE.Vector3());
  const a = s.y >= s.x && s.y >= s.z ? 1 : s.x >= s.z ? 0 : 2,
    n = g.getAttribute('position').count,
    // vier Bytes je Eckpunkt: ungerade Abstände müsste der Treiber umkopieren
    d = new Uint8Array(n * 4);
  if (a) for (let i = 0; i < d.length; i += 4) d[i] = a;
  g.setAttribute('grain', new THREE.BufferAttribute(d, 4));
}

/** Weiße Eckfarben (1, 1, 1) für Körper, deren Material Eckfarben erwartet */
export function whiteColor(g: THREE.BufferGeometry) {
  if (!g.getAttribute('color')) g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(g.getAttribute('position').count * 3).fill(255), 3, true));
}

/**
 * Sicherheitsnetz: Fehlt einem Körper die Eckfarbe, die sein Material erwartet, liefert die Grafikkarte (0, 0, 0) –
 * die Fläche ist dann schwarz, egal welches Foto darauf liegt. Rohre, Träger und Warnstreifen waren deshalb schwarz.
 * Gibt die Zahl der ergänzten Körper zurück.
 */
export function fillColors(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.getAttribute('position') || m.geometry.getAttribute('color')) return;
    if (!(Array.isArray(m.material) ? m.material : [m.material]).some((x) => x.vertexColors)) return;
    whiteColor(m.geometry);
    n++;
  });
  return n;
}
