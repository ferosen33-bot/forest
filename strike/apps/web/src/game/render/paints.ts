import * as THREE from 'three';
import { PAINT_VARIANTS, paintFileOf, type PaintTint } from '@strike/shared';
import { track } from './assets';
import { getBlob } from './download';
import { AMBIENT_TIME } from './ambient';

/**
 * Lacke für Waffen, Handschuhe und Kleidung, gezeichnet (tools/skins/paint.py, storm.py) oder nach gemeinfreien
 * Kunstwerken (art.py). Ein Lackbild enthält oben die Farbe, darunter Relief und Rauheit sowie Metall, Leuchten, Schiller:
 * nebeneinander in halber Auflösung, bei feinen Stoffen in voller untereinander. Beim Laden werden daraus zwei Ebenen
 * einer Array-Textur (nur eine Textureinheit): Farbe + Metall und Relief + Rauheit + Leuchten.
 *
 * Aufgetragen wird es ohne UV-Koordinaten in der Ruhehaltung des Modells: von der Seite, von oben und von vorn, je nach
 * Neigung der Fläche. Die linke Seite ist gespiegelt aufgetragen, damit Schrift auf beiden Seiten lesbar bleibt.
 */

interface PaintLook {
  /** Höhe der Kachel auf der Waffe (Anteil der Waffenlänge) und auf Stoff (Meter) */
  gun: number;
  cloth: number;
  /** Schiller nach Blickwinkel, 0 … 1; negativ: nur auf hellen Stellen, die kein Metall sind */
  film: number;
  /** Stärke des Leuchtens */
  glow: number;
  /** Leuchten in Bewegung: Tiefe 0 … 1, Tempo, Wellen über die Waffe */
  pulse?: [number, number, number];
  /** Metallflocken im Lack, 0 … 1: glitzern beim Drehen */
  flake?: number;
}
const look = (gun: number, cloth: number, film = 0, glow = 0, more: Partial<PaintLook> = {}): PaintLook => ({ gun, cloth, film, glow, ...more });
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
  // Galeriekiste: gemeinfreie Kunstwerke (art.py)
  wave: look(0.22, 0.7, -0.7),
  fuji: look(0.25, 0.7, -0.5),
  cypress: look(0.28, 0.7),
  lilies: look(0.28, 0.6, -0.8),
  vanitas: look(0.15, 0.6),
  irises: look(0.24, 0.32),
  dragon: look(0.24, 0.6),
  lion: look(0.25, 0.7),
  durer: look(0.3, 0.6),
  unicorn: look(0.3, 0.75),
  thief: look(0.25, 0.42),
  honey: look(0.28, 0.5),
  // Sturmkiste (storm.py)
  splinter: look(0.36, 0.8),
  forged: look(0.28, 0.3),
  racer: look(0.4, 0.16),
  tartan: look(0.3, 0.3),
  contour: look(0.34, 0.6),
  pour: look(0.34, 0.6, 0, 0, { flake: 0.05 }),
  clockwork: look(0.29, 0.5),
  flames: look(0.42, 0.7, 0, 0, { flake: 0.13 }),
  neontiger: look(0.32, 0.6, 0, 1.7, { pulse: [0.3, 1.6, 10] }),
  lightning: look(0.3, 0.24, 0, 2.6, { pulse: [0.55, 6.5, 13] }),
  aurora: look(0.28, 0.7, 0, 1.5, { pulse: [0.4, 0.9, 14] }),
  raden: look(0.28, 0.3, -0.85),
  synth: look(0.29, 0.7, 0, 1.3, { pulse: [0.2, 1.3, 5] }),
  jelly: look(0.21, 0.5, 0, 2.0, { pulse: [0.4, 1.4, 8] }),
};
const lookOf = (id: string): PaintLook => LOOKS[paintFileOf(id)] ?? look(0.42, 0.5);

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
    paintFile(id),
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

/** Datei eines Lacks; Farbvarianten teilen sich eine */
export const paintFile = (id: string) => `paint/${paintFileOf(id)}.webp`;

/** Farbton drehen, Sättigung und Verstärkung von Rot, Grün, Blau ändern (sRGB-Werte, Rechnung wie der CSS-Filter hue-rotate) */
function recolor(px: Uint32Array, [deg, sat, ...gain]: PaintTint) {
  const c = Math.cos((deg * Math.PI) / 180) * sat,
    s = Math.sin((deg * Math.PI) / 180) * sat;
  const L = [0.213, 0.715, 0.072],
    S = [
      [-0.213, -0.715, 0.928],
      [0.143, 0.14, -0.283],
      [-0.787, 0.715, 0.072],
    ];
  const m = S.flatMap((row, i) => row.map((q, j) => (L[j] + c * ((i === j ? 1 : 0) - L[j]) + s * q) * gain[i] * 256));
  const cut = (v: number) => (v < 0 ? 0 : v > 65535 ? 255 : v >> 8);
  for (let i = 0; i < px.length; i++) {
    const r = px[i] & 255,
      g = (px[i] >> 8) & 255,
      b = (px[i] >> 16) & 255;
    px[i] = cut(m[0] * r + m[1] * g + m[2] * b) | (cut(m[3] * r + m[4] * g + m[5] * b) << 8) | (cut(m[6] * r + m[7] * g + m[8] * b) << 16);
  }
}

async function build(id: string, w: number): Promise<THREE.DataArrayTexture> {
  const file = await getBlob(paintFile(id));
  const h = w / 2;
  const opts: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  const img = await createImageBitmap(file, w === FULL_W ? opts : { ...opts, resizeWidth: w, resizeQuality: 'medium' });
  const fine = img.height > w;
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
  // Halbe Auflösung, links oder rechts unter der Farbe; eine Zeile mehr an jeder Seite, damit die Streifen lückenlos anschließen
  const readHalf = (x: number, b: number) => {
    const up = b > 0 ? 1 : 0,
      down = b < BANDS - 1 ? 1 : 0;
    g.drawImage(img, x, h + (b * band) / 2 - up, w / 2, band / 2 + up + down, 0, -2 * up, w, band + 2 * (up + down));
    return new Uint32Array(g.getImageData(0, 0, w, band).data.buffer);
  };
  const tint = PAINT_VARIANTS[id]?.tint;
  // In Streifen, damit im laufenden Spiel kein Bild hängen bleibt. Ein Bildpunkt = ein Wort: R | G<<8 | B<<16 | A<<24
  const o = new Uint32Array(out.buffer);
  for (let b = 0; b < BANDS; b++) {
    const y = b * band,
      a = read(y),
      n = fine ? read(h + y) : readHalf(0, b),
      m = fine ? read(2 * h + y) : readHalf(w / 2, b);
    if (tint) recolor(a, tint);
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
vec4 pkMore;
void pkAt(vec3 p, vec3 eye) {
  pkP = p; pkDx = dFdx(p); pkDy = dFdy(p); pkEx = dFdx(eye); pkEy = dFdy(eye);
  // Neigung der Fläche in der Ruhehaltung, auch bei gebeugten Figuren
  vec3 f = abs(cross(pkDx, pkDy));
  f = pow(f / max(max(f.x, max(f.y, f.z)), 1e-12), vec3(6.0));
  f = max(f / (f.x + f.y + f.z) - 0.04, 0.0);
  pkF = f / (f.x + f.y + f.z);
}
// k: Kacheln je Einheit, Schiller, Leuchten, Relief; e: Leuchten in Bewegung (Tiefe, Tempo, Wellen), Flocken
void pkTake(mediump sampler2DArray T, vec4 k, vec4 e, vec3 n) {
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
  pkFilm = k.y < 0.0 ? -k.y * smoothstep(0.25, 0.7, dot(pkCol.rgb, vec3(0.299, 0.587, 0.114))) * (1.0 - pkCol.a) : k.y;
  pkGlow = k.z; pkMore = e;
  if (e.w > 0.0) {
    // Flocken: jede kippt das Licht ein wenig anders; auf Entfernung verschwinden sie, bevor sie flimmern
    vec3 q = pkP * k.x * 300.0, d = max(abs(pkDx), abs(pkDy)) * k.x * 300.0;
    vec3 c = floor(q);
    vec3 r = fract(sin(vec3(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(269.5, 183.3, 246.1)), dot(c, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
    pkBend += (r - 0.5) * e.w * (1.0 - smoothstep(0.6, 1.4, max(d.x, max(d.y, d.z))));
  }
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
		totalEmissiveRadiance += pkCol.rgb * pkDat.a * pkM * pkGlow * max(1.0 - pkMore.x + pkMore.x * (0.6 * sin(uPaintT * pkMore.y + pkP.z * pkMore.z) + 0.4 * sin(uPaintT * pkMore.y * 2.7 + pkP.z * pkMore.z * 0.6 + pkP.y * 7.0)), 0.0);
	}`,
    );
}

/** Leuchten in Bewegung und Flocken als Uniform; `unit` = Größe einer Modelleinheit in Waffenlängen bzw. Metern */
const moreOf = (l: PaintLook, unit: number) => ({ value: new THREE.Vector4(...(l.pulse ?? [0.14, 1.7, 9]).map((v, i) => (i === 2 ? v * unit : v)) as [number, number, number], l.flake ?? 0) });

const LUMA = 'dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))';

/**
 * Lack auf einer Waffe: deckt Lack und Metall, lässt Gummi, Fugen und Visiere stehen. `unit` = Größe einer
 * Modelleinheit in Waffenlängen, `tone` = übliche Helligkeit der Waffentextur.
 */
export function paintGun(m: THREE.MeshStandardMaterial, paint: string, unit: number, tone: number, full: boolean) {
  const p = paintTexture(paint, full);
  const l = lookOf(paint);
  const uniforms = { uPaint: p.tex, uPaintOn: p.on, uPaintK: { value: new THREE.Vector4(unit / l.gun, l.film, l.glow, 1) }, uPaintE: moreOf(l, unit), uPaintT: AMBIENT_TIME, uPaintTone: { value: tone } };
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev?.call(m, sh, r);
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vPaintP;').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvPaintP = position;');
    sh.fragmentShader = paintFragment(
      sh.fragmentShader,
      'varying vec3 vPaintP;\nuniform mediump sampler2DArray uPaint;\nuniform float uPaintOn, uPaintTone;\nuniform vec4 uPaintK, uPaintE;',
      `pkAt(vPaintP, -vViewPosition);
		pkTake(uPaint, uPaintK, uPaintE, pkN);
		float pkL = ${LUMA};
		pkM = smoothstep(uPaintTone * 0.12, uPaintTone * 0.6, pkL) * uPaintOn;
		diffuseColor.rgb = mix(diffuseColor.rgb, pkCol.rgb * clamp(pow(pkL / uPaintTone, 0.3), 0.6, 1.15), pkM);`,
    );
  };
  const prevKey = m.customProgramCacheKey?.bind(m);
  m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|paint3`;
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
    const l = lookOf(id ?? '');
    return { [`uWear${n}`]: p?.tex ?? { value: blank }, [`uWearOn${n}`]: p?.on ?? { value: 0 }, [`uWearK${n}`]: { value: new THREE.Vector4(unit / l.cloth, l.film, l.glow, 0.85) }, [`uWearE${n}`]: moreOf(l, unit) };
  };
  Object.assign(sh.uniforms, uniform(wear.glove, 'G'), uniform(wear.outfit, 'O'), { uPaintT: AMBIENT_TIME, uWearTone: { value: new THREE.Vector2(...tone) } });
  sh.fragmentShader = paintFragment(
    sh.fragmentShader,
    'uniform mediump sampler2DArray uWearG, uWearO;\nuniform float uWearOnG, uWearOnO;\nuniform vec4 uWearKG, uWearKO, uWearEG, uWearEO;\nuniform vec2 uWearTone;',
    `vec2 pkW = clamp(${mask}, 0.0, 1.0) * vec2(uWearOnG, uWearOnO);
		pkAt(${pos}, -vViewPosition);
		float pkL = ${LUMA}, pkTone = 0.0;
		if (pkW.x > pkW.y) { pkTake(uWearG, uWearKG, uWearEG, pkN); pkM = pkW.x; pkTone = uWearTone.x; }
		else if (pkW.y > 0.0) { pkTake(uWearO, uWearKO, uWearEO, pkN); pkM = pkW.y; pkTone = uWearTone.y; }
		if (pkM > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, pkCol.rgb * clamp(pow(pkL / pkTone, 0.45), 0.35, 1.3), pkM);`,
  );
}
