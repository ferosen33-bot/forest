import * as THREE from 'three';
import { assetUrl, track } from './assets';
import { AMBIENT_TIME } from './ambient';

/**
 * Gezeichnete Lacke für Waffen, Handschuhe und Kleidung. Ein Lackbild (tools/skins/paint.py) enthält drei Flächen
 * untereinander: Farbe | Relief und Rauheit | Metall, Leuchten, Schiller. Beim Laden werden daraus zwei Ebenen einer
 * Array-Textur (nur eine Textureinheit): Farbe + Metall und Relief + Rauheit + Leuchten.
 *
 * Aufgetragen wird es ohne UV-Koordinaten in der Ruhehaltung des Modells: von der Seite, von oben und von vorn, je nach
 * Neigung der Fläche. Die linke Seite ist gespiegelt aufgetragen, damit Schrift auf beiden Seiten lesbar bleibt.
 */

interface PaintLook {
  /** Höhe der Kachel auf der Waffe (Anteil der Waffenlänge) und auf Stoff (Meter) */
  gun: number;
  cloth: number;
  /** Schiller nach Blickwinkel, 0 … 1 */
  film: number;
  /** Stärke des Leuchtens */
  glow: number;
}
const look = (gun: number, cloth: number, film = 0, glow = 0): PaintLook => ({ gun, cloth, film, glow });
const LOOKS: Record<string, PaintLook> = {
  digital: look(0.42, 0.7),
  walnut: look(0.42, 0.5),
  leather: look(0.4, 0.2),
  dune: look(0.42, 0.8),
  temper: look(0.5, 0.6),
  seigaiha: look(0.36, 0.55),
  twill: look(0.3, 0.16),
  leaves: look(0.34, 0.5),
  damascus: look(0.42, 0.5),
  serpent: look(0.4, 0.26, 0.4),
  sakura: look(0.5, 0.7, 0.08),
  baroque: look(0.32, 0.17),
  koi: look(0.44, 0.7, 0.12),
  knurl: look(0.4, 0.5),
  nylon: look(0.3, 0.3),
  circuit: look(0.44, 0.5, 0, 2.4),
  halftone: look(0.5, 0.7),
  graffiti: look(0.46, 0.8),
  weave: look(0.4, 0.42, 0, 2.6),
  nebula: look(0.46, 0.3, 0.1, 1.3),
  prisma: look(0.36, 0.5, 0.9, 0.3),
  hazard: look(0.42, 0.45),
  frost: look(0.44, 0.5, 0.3),
  kintsugi: look(0.44, 0.5),
  magma: look(0.44, 0.24, 0, 2.6),
  opal: look(0.4, 0.4, 0.9, 0.15),
  prototype: look(0.4, 0.6, 0, 2.2),
};

const FULL_W = 2048;
const BANDS = 8;

interface Loaded {
  tex: { value: THREE.DataArrayTexture };
  on: { value: number };
  load: Promise<void> | null;
  used: number;
}
const blank = new THREE.DataArrayTexture(new Uint8Array([90, 95, 100, 0, 128, 128, 128, 0]), 1, 1, 2);
blank.needsUpdate = true;
const cache = new Map<string, Loaded>();
/** So viele Lacke bleiben in voller Auflösung geladen (je 16 MB); beim Stöbern verschwinden die ältesten wieder */
const KEEP = 12;
let clock = 0;

/**
 * Platz eines Lacks. Materialien behalten ihn dauerhaft; bis das Bild da ist, bleibt die Fläche, wie sie war.
 * `full` = eigene Waffe und Vorschau, sonst halbe Auflösung.
 */
function paintTexture(id: string, full: boolean): Loaded {
  const key = `${id}:${full}`;
  let p = cache.get(key);
  if (!p) cache.set(key, (p = { tex: { value: blank }, on: { value: 0 }, load: null, used: 0 }));
  p.used = ++clock;
  if (p.load) return p;
  const slot = p;
  slot.load = track(
    build(id, full ? FULL_W : FULL_W / 2).then((t) => {
      slot.tex.value = t;
      slot.on.value = 1;
      if (full) trim();
    }),
    `paint/${id}.webp`,
  ).catch(() => void (slot.load = null)); // beim nächsten Mal noch einmal versuchen
  return p;
}
function trim() {
  const big = [...cache].filter(([k, p]) => k.endsWith(':true') && p.on.value).sort((a, b) => a[1].used - b[1].used);
  for (const [, p] of big.slice(0, Math.max(0, big.length - KEEP))) {
    p.tex.value.dispose();
    p.tex.value = blank;
    p.on.value = 0;
    p.load = null;
  }
}
/** Lädt einen Lack (auch erneut, falls er verdrängt wurde) und meldet sich, sobald er zu sehen ist */
export const loadPaint = (id: string, full: boolean): Promise<void> => paintTexture(id, full).load ?? Promise.resolve();

async function build(id: string, w: number): Promise<THREE.DataArrayTexture> {
  const r = await fetch(assetUrl(`paint/${id}.webp`));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const h = w / 2;
  const opts: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  const img = await createImageBitmap(await r.blob(), w === FULL_W ? opts : { ...opts, resizeWidth: w, resizeHeight: h * 3, resizeQuality: 'medium' });
  const out = new Uint8Array(w * h * 8);
  const band = h / BANDS;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = band;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const read = (y: number) => {
    g.drawImage(img, 0, y, w, band, 0, 0, w, band);
    return new Uint32Array(g.getImageData(0, 0, w, band).data.buffer);
  };
  // In Streifen, damit im laufenden Spiel kein Bild hängen bleibt. Ein Bildpunkt = ein Wort: R | G<<8 | B<<16 | A<<24
  const o = new Uint32Array(out.buffer);
  for (let b = 0; b < BANDS; b++) {
    const y = b * band,
      a = read(y),
      n = read(h + y),
      m = read(2 * h + y);
    const at0 = y * w,
      at1 = h * w + y * w;
    for (let i = 0; i < a.length; i++) {
      const x = m[i];
      o[at0 + i] = (a[i] & 0xffffff) | ((x & 255) << 24);
      o[at1 + i] = (n[i] & 0xffffff) | ((x & 0xff00) << 16);
    }
    await new Promise((done) => setTimeout(done));
  }
  img.close();
  const t = new THREE.DataArrayTexture(out, w, h, 2);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/**
 * Gemeinsamer Kopf: `pkAt` merkt sich Lage und Ableitungen, `pkTake` liest einen Lack (Ableitungen stehen schon fest,
 * deshalb darf das hinter einer Verzweigung stehen). Drei Richtungen; meist zählt nur eine, die übrigen kosten nichts.
 */
const PAINT_HEAD = /* glsl */ `
uniform float uPaintT;
vec4 pkCol, pkDat;
vec3 pkBend, pkP, pkDx, pkDy, pkEx, pkEy, pkF;
float pkM = 0.0, pkFilm = 0.0, pkGlow = 0.0;
void pkAt(vec3 p, vec3 eye) {
  pkP = p; pkDx = dFdx(p); pkDy = dFdy(p); pkEx = dFdx(eye); pkEy = dFdy(eye);
  // Neigung der Fläche in der Ruhehaltung, auch bei gebeugten Figuren
  vec3 f = abs(cross(pkDx, pkDy));
  f = pow(f / max(max(f.x, max(f.y, f.z)), 1e-12), vec3(6.0));
  f = max(f / (f.x + f.y + f.z) - 0.04, 0.0);
  pkF = f / (f.x + f.y + f.z);
}
// k: Kacheln je Einheit, Schiller, Leuchten, Relief
void pkTake(mediump sampler2DArray T, vec4 k, vec3 n) {
  pkCol = pkDat = vec4(0.0); pkBend = vec3(0.0);
  float s = pkP.x > 0.0 ? -1.0 : 1.0;
  vec3 r1 = cross(pkEy, n), r0 = cross(n, pkEx);
  for (int i = 0; i < 3; i++) {
    float w = i == 0 ? pkF.x : i == 1 ? pkF.y : pkF.z;
    if (w <= 0.0) continue;
    // Seite, oben, vorn; die linke Seite gespiegelt. Kachel ist doppelt so breit wie hoch
    vec2 u, a, c;
    if (i == 0) { u = vec2(s * pkP.z, -pkP.y); a = vec2(s * pkDx.z, -pkDx.y); c = vec2(s * pkDy.z, -pkDy.y); }
    else if (i == 1) { u = vec2(s * pkP.z, -s * pkP.x); a = vec2(s * pkDx.z, -s * pkDx.x); c = vec2(s * pkDy.z, -s * pkDy.x); }
    else { u = vec2(pkP.x, -pkP.y); a = vec2(pkDx.x, -pkDx.y); c = vec2(pkDy.x, -pkDy.y); }
    u *= k.x * vec2(0.5, 1.0); vec2 da = a * k.x * vec2(0.5, 1.0), dc = c * k.x * vec2(0.5, 1.0);
    vec4 d = textureGrad(T, vec3(u, 1.0), da, dc);
    pkCol += w * textureGrad(T, vec3(u, 0.0), da, dc);
    pkDat += w * d;
    // Relief: Achsen der Kachel auf der sichtbaren Fläche
    vec3 tu = r1 * a.x + r0 * c.x, tv = r1 * a.y + r0 * c.y;
    pkBend += w * (tu * (d.x - 0.502) + tv * (d.y - 0.502)) / sqrt(max(max(dot(tu, tu), dot(tv, tv)), 1e-24));
  }
  pkBend *= 2.0 * k.w;
  pkCol.rgb *= pkCol.rgb * (pkCol.rgb * 0.305306011 + 0.682171111) + 0.012522878; // sRGB → linear
  pkFilm = k.y; pkGlow = k.z;
}
vec3 pkHue(float h) { return 0.5 + 0.5 * cos(6.2831853 * (h + vec3(0.0, 0.67, 0.33))); }
`;

/** `take`: GLSL, das `pkTake` aufruft, `pkM` (Deckung) setzt und in `diffuseColor` mischt */
function paintFragment(src: string, uniforms: string, take: string) {
  return src
    .replace('#include <common>', `#include <common>\n${uniforms}\n${PAINT_HEAD}`)
    .replace('#include <map_fragment>', `#include <map_fragment>\n\t{\n\t\tvec3 pkN = normalize(vNormal);\n${take}\n\t}`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = mix(roughnessFactor, max(pkDat.b, 0.13), pkM);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n\tmetalnessFactor = mix(metalnessFactor, pkCol.a, pkM);')
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
	if (pkM > 0.0) {
		normal = normalize(normal + pkBend * pkM);
		float pkV = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
		vec3 pkI = pkHue(pkV * 1.15 + dot(pkCol.rgb, vec3(0.6)) + pkP.z * 0.8);
		diffuseColor.rgb = mix(diffuseColor.rgb, (diffuseColor.rgb * 0.45 + 0.42) * pkI, pkFilm * pkM * (0.35 + 0.65 * (1.0 - pkV)));
		totalEmissiveRadiance += pkCol.rgb * pkDat.a * pkM * pkGlow * (0.86 + 0.14 * sin(uPaintT * 1.7 + pkP.z * 9.0));
	}`,
    );
}

const LUMA = 'dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))';

/**
 * Lack auf einer Waffe: deckt Lack und Metall, lässt Gummi, Fugen und Visiere stehen. `unit` = Größe einer
 * Modelleinheit in Waffenlängen, `tone` = übliche Helligkeit der Waffentextur.
 */
export function paintGun(m: THREE.MeshStandardMaterial, paint: string, unit: number, tone: number, full: boolean) {
  const p = paintTexture(paint, full);
  const l = LOOKS[paint] ?? look(0.42, 0.5);
  const uniforms = { uPaint: p.tex, uPaintOn: p.on, uPaintK: { value: new THREE.Vector4(unit / l.gun, l.film, l.glow, 1) }, uPaintT: AMBIENT_TIME, uPaintTone: { value: tone } };
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPaintP;').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvPaintP = position;');
    sh.fragmentShader = paintFragment(
      sh.fragmentShader,
      'varying vec3 vPaintP;\nuniform mediump sampler2DArray uPaint;\nuniform float uPaintOn, uPaintTone;\nuniform vec4 uPaintK;',
      `pkAt(vPaintP, -vViewPosition);
		pkTake(uPaint, uPaintK, pkN);
		float pkL = ${LUMA};
		pkM = smoothstep(uPaintTone * 0.12, uPaintTone * 0.6, pkL) * uPaintOn;
		diffuseColor.rgb = mix(diffuseColor.rgb, pkCol.rgb * clamp(pow(pkL / uPaintTone, 0.3), 0.6, 1.15), pkM);`,
    );
  };
  const prevKey = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|paint2`;
}

/** Lacke von Handschuhen und Kleidung (Namen der Lackbilder, nicht der Gegenstände) */
export interface WearPaint {
  glove?: string;
  outfit?: string;
  full: boolean;
}

/** Lacke beim Anziehen anfordern, nicht erst beim Übersetzen des Shaders */
export const loadWear = (w: WearPaint) => Promise.all([w.glove, w.outfit].map((p) => p && loadPaint(p, w.full)));

/**
 * Handschuhe und Kleidung auf Armen oder Figuren, als Ergänzung im eigenen `onBeforeCompile` des Materials.
 * `mask`: GLSL-Ausdruck vec2(Handschuh, Stoff) im Fragment-Shader, `pos`: Ruhehaltung, `unit`: Meter je Einheit.
 * Falten und Nähte bleiben über die Helligkeit der alten Textur und deren Relief sichtbar.
 */
export function paintWear(sh: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }, wear: WearPaint, pos: string, mask: string, unit: number, tone: [number, number]) {
  const uniform = (id: string | undefined, n: 'G' | 'O') => {
    const p = id ? paintTexture(id, wear.full) : null;
    const l = (id && LOOKS[id]) || look(0.42, 0.5);
    return { [`uWear${n}`]: p?.tex ?? { value: blank }, [`uWearOn${n}`]: p?.on ?? { value: 0 }, [`uWearK${n}`]: { value: new THREE.Vector4(unit / l.cloth, l.film, l.glow, 0.85) } };
  };
  Object.assign(sh.uniforms, uniform(wear.glove, 'G'), uniform(wear.outfit, 'O'), { uPaintT: AMBIENT_TIME, uWearTone: { value: new THREE.Vector2(...tone) } });
  sh.fragmentShader = paintFragment(
    sh.fragmentShader,
    'uniform mediump sampler2DArray uWearG, uWearO;\nuniform float uWearOnG, uWearOnO;\nuniform vec4 uWearKG, uWearKO;\nuniform vec2 uWearTone;',
    `vec2 pkW = clamp(${mask}, 0.0, 1.0) * vec2(uWearOnG, uWearOnO);
		pkAt(${pos}, -vViewPosition);
		float pkL = ${LUMA}, pkTone = 0.0;
		if (pkW.x > pkW.y) { pkTake(uWearG, uWearKG, pkN); pkM = pkW.x; pkTone = uWearTone.x; }
		else if (pkW.y > 0.0) { pkTake(uWearO, uWearKO, pkN); pkM = pkW.y; pkTone = uWearTone.y; }
		if (pkM > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, pkCol.rgb * clamp(pow(pkL / pkTone, 0.45), 0.35, 1.3), pkM);`,
  );
}
