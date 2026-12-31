import * as THREE from 'three';

/**
 * Packt fertig geladene Texturen auf der Grafikkarte in ein Blockformat (BC7 für Farbe, BC5 für Normalen): ein Byte je
 * Bildpunkt statt vier. Eine 2048er-Textur belegt damit so viel Speicher wie vorher eine 1024er, und die Grafikkarte liest
 * sie schneller. Gepackt wird beim Laden; die Dateien bleiben gewöhnliche JPEG-Bilder.
 *
 * Ablauf je Textur: three.js lädt sie samt Verkleinerungsstufen hoch, ein Shader rechnet jede Stufe in 4×4-Blöcke um, das
 * Ergebnis geht über einen Puffer auf der Grafikkarte in die neue Textur, die alte wird frei. three.js merkt davon nichts:
 * Es behält dasselbe Texturobjekt, nur der Griff dahinter ist ein anderer.
 */

type Kind = 'color' | 'normal';
const waiting = new Map<THREE.Texture, Kind>();
/** Bilder, die zu einer Map gehören (Flächen, Gegenstände): Auf der nächsten braucht sie die Grafikkarte nur, wenn sie dort vorkommen */
const local = new Set<THREE.Texture>();
const wanted = new Set<THREE.Texture>();

/** Textur zum Packen anmelden (Bilder ohne Transparenz). `ofMap` = nur packen, wenn die laufende Map sie benutzt */
export function packLater(t: THREE.Texture, kind: Kind, ofMap = false) {
  waiting.set(t, waiting.get(t) === 'color' ? 'color' : kind);
  if (ofMap) local.add(t);
}
/** Schichttexturen (Böden des Geländes): die Bilder warten hier, bis feststeht, ob die Grafikkarte sie gepackt nimmt */
interface Stack {
  images: HTMLImageElement[];
  kind: Kind;
}
const stacks = new Map<THREE.DataArrayTexture, Stack>();
/** Ohne gepackte Formate ist jede Schicht höchstens so groß */
const STACK_PLAIN = 1024;
export const packStack = (t: THREE.DataArrayTexture, images: HTMLImageElement[], kind: Kind) => void stacks.set(t, { images, kind });
/** Eine neue Map wird aufgebaut */
export const packNewMap = () => wanted.clear();
/** Die laufende Map benutzt diese Textur */
export const packWanted = (t: THREE.Texture) => void wanted.add(t);
/** Alle Bilder eines Materials anmelden */
export function packMaterial(m: THREE.Material | THREE.Material[], ofMap = false) {
  for (const x of Array.isArray(m) ? m : [m]) {
    if (x.transparent || x.alphaTest > 0) continue;
    for (const [k, t] of Object.entries(x)) if ((t as THREE.Texture | null)?.isTexture && k !== 'envMap' && k !== 'alphaMap') packLater(t as THREE.Texture, k === 'normalMap' ? 'normal' : 'color', ofMap);
  }
}
export function packModel(o: THREE.Object3D, ofMap = false) {
  o.traverse((c) => (c as THREE.Mesh).isMesh && packMaterial((c as THREE.Mesh).material, ofMap));
}
/** Alle Texturen, die an Materialien dieser Szene hängen */
function texturesIn(scene: THREE.Object3D): Set<THREE.Texture> {
  const out = new Set<THREE.Texture>();
  scene.traverse((c) => {
    const m = (c as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (m) for (const x of Array.isArray(m) ? m : [m]) for (const t of [...Object.values(x), ...((x.userData.tex as THREE.Texture[] | undefined) ?? [])]) if ((t as THREE.Texture | null)?.isTexture) out.add(t as THREE.Texture);
  });
  return out;
}

/** BC5 speichert nur x und y: Die dritte Achse wird überall ausgerechnet (bei Einheitsvektoren dasselbe Ergebnis) */
export function installPackedNormals() {
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  C.normal_fragment_maps = C.normal_fragment_maps.replace('#if defined( USE_PACKED_NORMALMAP )', '#if 1');
}

const VERT = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D src;
uniform int lod;
uniform ivec2 size;
uniform int mode; // 0 Farbe linear, 1 Farbe sRGB, 2 Normale
out uvec4 o;
vec3 px[16];
// Bits werden ohne veränderliche Feldnummern zusammengesetzt: Unter Windows übersetzt sich der Shader sonst sehr langsam
uvec2 half5(vec3 sel) {
  float lo = 255.0, hi = 0.0;
  for (int i = 0; i < 16; i++) { float v = dot(px[i], sel); lo = min(lo, v); hi = max(hi, v); }
  lo = floor(lo + 0.5); hi = floor(hi + 0.5);
  float l = max(hi - lo, 1.0);
  uint a = 0u, b = 0u;
  for (int i = 0; i < 8; i++) {
    int k = int(clamp((dot(px[i], sel) - lo) / l, 0.0, 1.0) * 7.0 + 0.5), m = int(clamp((dot(px[i + 8], sel) - lo) / l, 0.0, 1.0) * 7.0 + 0.5);
    a |= uint(k == 7 ? 0 : k == 0 ? 1 : 8 - k) << uint(i * 3);
    b |= uint(m == 7 ? 0 : m == 0 ? 1 : 8 - m) << uint(i * 3);
  }
  if (hi <= lo) a = b = 0u;
  return uvec2(uint(hi) | uint(lo) << 8u | a << 16u, a >> 16u | b << 8u);
}
// 4-Bit-Gewichte von BC7: 0 4 9 13 17 21 26 30 34 38 43 47 51 55 60 64
float weight(int i) { return floor(float(i) * 64.0 / 15.0 + 0.5) / 64.0; }
int pick(vec3 p, vec3 a, vec3 d, float l) { return int(clamp(dot(p - a, d) / l, 0.0, 1.0) * 15.0 + 0.5); }
// Endpunkt: 7 Bit je Farbe plus ein gemeinsames letztes Bit
uvec4 ends(vec3 e) {
  vec3 q0 = clamp(floor(e * 0.5 + 0.5), 0.0, 127.0), q1 = clamp(floor((e - 1.0) * 0.5 + 0.5), 0.0, 127.0);
  vec3 d0 = q0 * 2.0 - e, d1 = q1 * 2.0 + 1.0 - e;
  return dot(d0, d0) <= dot(d1, d1) ? uvec4(uvec3(q0), 0u) : uvec4(uvec3(q1), 1u);
}
uvec4 color7() {
  vec3 mean = vec3(0.0);
  for (int i = 0; i < 16; i++) mean += px[i];
  mean /= 16.0;
  mat3 cov = mat3(0.0);
  for (int i = 0; i < 16; i++) { vec3 d = px[i] - mean; cov += outerProduct(d, d); }
  // Hauptrichtung der 16 Farben
  vec3 ax = cov[0][0] > cov[1][1] ? (cov[0][0] > cov[2][2] ? cov[0] : cov[2]) : (cov[1][1] > cov[2][2] ? cov[1] : cov[2]);
  for (int i = 0; i < 6; i++) { float m = max(max(abs(ax.x), abs(ax.y)), abs(ax.z)); if (m < 1e-4) break; ax = cov * (ax / m); }
  float al = length(ax);
  vec3 a = mean, b = mean;
  if (al > 1e-4) {
    ax /= al;
    float lo = 1e9, hi = -1e9;
    for (int i = 0; i < 16; i++) { float t = dot(px[i] - mean, ax); lo = min(lo, t); hi = max(hi, t); }
    a = clamp(mean + ax * lo, 0.0, 255.0);
    b = clamp(mean + ax * hi, 0.0, 255.0);
    // Endpunkte zweimal nach kleinsten Quadraten nachstellen
    for (int k = 0; k < 2; k++) {
      vec3 d = b - a;
      float l = dot(d, d);
      if (l < 0.25) break;
      float aa = 0.0, ab = 0.0, bb = 0.0;
      vec3 xa = vec3(0.0), xb = vec3(0.0);
      for (int i = 0; i < 16; i++) {
        float w = weight(pick(px[i], a, d, l)), v = 1.0 - w;
        aa += v * v; ab += v * w; bb += w * w;
        xa += v * px[i]; xb += w * px[i];
      }
      float det = aa * bb - ab * ab;
      if (abs(det) < 1e-3) break;
      a = clamp((bb * xa - ab * xb) / det, 0.0, 255.0);
      b = clamp((aa * xb - ab * xa) / det, 0.0, 255.0);
    }
  }
  uvec4 qa = ends(a), qb = ends(b);
  vec3 ra = vec3(qa.rgb * 2u + qa.a), d = vec3(qb.rgb * 2u + qb.a) - ra;
  float l = max(dot(d, d), 1e-3);
  // Der erste Bildpunkt hat nur drei Bit: notfalls Endpunkte tauschen
  bool sw = pick(px[0], ra, d, l) > 7;
  uint lo = 0u, hi = 0u;
  for (int i = 0; i < 8; i++) {
    int k = pick(px[i], ra, d, l), m = pick(px[i + 8], ra, d, l);
    lo |= uint(sw ? 15 - k : k) << uint(i == 0 ? 1 : i * 4);
    hi |= uint(sw ? 15 - m : m) << uint(i * 4);
  }
  if (sw) { uvec4 t = qa; qa = qb; qb = t; }
  // Modus 6: 7 Bit Kennung, je 7 Bit r/g/b/a für beide Enden, zwei letzte Bits, 63 Bit Mischwerte
  return uvec4(
    64u | qa.r << 7u | qb.r << 14u | qa.g << 21u | qb.g << 28u,
    qb.g >> 4u | qa.b << 3u | qb.b << 10u | 127u << 17u | 127u << 24u | qa.a << 31u,
    qb.a | lo,
    hi
  );
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * 4;
  for (int i = 0; i < 16; i++) {
    vec3 c = texelFetch(src, min(at + ivec2(i & 3, i >> 2), size - 1), lod).rgb;
    if (mode == 1) c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    px[i] = c * 255.0;
  }
  o = mode == 2 ? uvec4(half5(vec3(1.0, 0.0, 0.0)), half5(vec3(0.0, 1.0, 0.0))) : color7();
}`;

interface Formats {
  bc7: number;
  bc7s: number;
  bc5: number;
}
/** Kennzahlen des letzten Durchlaufs (Leistungsanzeige, Messungen) */
export interface PackStats {
  count: number;
  before: number;
  after: number;
  ms: number;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;
/** Zeichnet der Prozessor statt einer Grafikkarte? */
export const isSoftware = (gpu: string) => SOFTWARE.test(gpu);
/** Zum Messen ohne Grafikkarte: `?pack` packt trotzdem, `?hd` lädt die volle Auflösung ungepackt */
const forced = (what: 'pack' | 'hd') => typeof location !== 'undefined' && new URLSearchParams(location.search).has(what);

/** Kann diese Grafikkarte gepackte Texturen lesen? */
export function packFormats(gl: WebGL2RenderingContext): Formats | null {
  const b = gl.getExtension('EXT_texture_compression_bptc') as { COMPRESSED_RGBA_BPTC_UNORM_EXT: number; COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT: number } | null;
  const r = gl.getExtension('EXT_texture_compression_rgtc') as { COMPRESSED_RED_GREEN_RGTC2_EXT: number } | null;
  return b && r ? { bc7: b.COMPRESSED_RGBA_BPTC_UNORM_EXT, bc7s: b.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT, bc5: r.COMPRESSED_RED_GREEN_RGTC2_EXT } : null;
}

export class TexPacker {
  private gl: WebGL2RenderingContext;
  private fmt: Formats | null;
  private prog: WebGLProgram | null = null;
  private u: Record<'src' | 'lod' | 'size' | 'mode', WebGLUniformLocation | null> | null = null;
  private done = new WeakSet<THREE.Texture>();
  readonly stats: PackStats = { count: 0, before: 0, after: 0, ms: 0 };

  constructor(
    private r: THREE.WebGLRenderer,
    gpu = '',
  ) {
    this.gl = r.getContext() as WebGL2RenderingContext;
    // Ohne echte Grafikkarte rechnet der Prozessor: Das Packen dauerte dort länger, als es bringt
    this.fmt = isSoftware(gpu) && !forced('pack') ? null : packFormats(this.gl);
  }
  /** Lohnt sich die volle Texturauflösung? Ungepackt bräuchte sie viermal so viel Speicher */
  get able() {
    return this.fmt !== null || forced('hd');
  }

  /**
   * Packt alles Angemeldete, das fertig geladen ist; gibt zwischendurch Zeit ab, damit der Ladebildschirm weiterläuft.
   * Bilder früherer Maps bleiben liegen, wenn sie in `scene` nicht vorkommen.
   */
  async run(alive: () => boolean = () => true, scene?: THREE.Object3D): Promise<void> {
    for (const [t, s] of [...stacks]) {
      if (!alive()) return;
      stacks.delete(t);
      const a = performance.now();
      if (!(await this.stack(t, s, alive))) this.plain(t, s.images);
      this.stats.ms += performance.now() - a;
    }
    if (!this.fmt) return;
    const here = scene ? texturesIn(scene) : null;
    const todo = [...waiting].filter(([t]) => !this.done.has(t) && this.ready(t) && (!here || !local.has(t) || wanted.has(t) || here.has(t)));
    // Texturobjekte mit demselben Bild teilen sich in three.js eine Textur auf der Grafikkarte: gemeinsam umstellen
    const groups = new Map<unknown, [THREE.Texture, Kind][]>();
    for (const e of todo) groups.set(e[0].source, [...(groups.get(e[0].source) ?? []), e]);
    let t0 = performance.now();
    for (const g of groups.values()) {
      if (!alive()) return;
      const a = performance.now();
      this.pack(g);
      this.stats.ms += performance.now() - a;
      if (performance.now() - t0 > 12) {
        await new Promise((x) => setTimeout(x));
        t0 = performance.now();
      }
    }
  }

  private ready(t: THREE.Texture) {
    const i = t.image as { width?: number; height?: number; complete?: boolean } | null;
    const w = i?.width ?? 0,
      h = i?.height ?? 0;
    return t.version > 0 && i?.complete !== false && w >= 256 && h >= 256 && w % 4 === 0 && h % 4 === 0 && t.generateMipmaps && t.format === THREE.RGBAFormat && t.type === THREE.UnsignedByteType;
  }

  private pack(group: [THREE.Texture, Kind][]) {
    const gl = this.gl,
      props = this.r.properties;
    const fresh = new Map<WebGLTexture, WebGLTexture>();
    const kind: Kind = group.every(([, k]) => k === 'normal') ? 'normal' : 'color';
    for (const [t] of group) this.r.initTexture(t);
    for (const [t] of group) {
      const p = props.get(t) as { __webglTexture?: WebGLTexture };
      const old = p.__webglTexture;
      if (!old) continue;
      const { width, height } = t.image as { width: number; height: number };
      let neu = fresh.get(old);
      if (!neu) {
        const made = this.encode(old, width, height, kind === 'normal' ? 2 : t.colorSpace === THREE.SRGBColorSpace ? 1 : 0);
        if (!made) continue;
        fresh.set(old, (neu = made));
      }
      p.__webglTexture = neu;
      this.done.add(t);
      // Nach dem Freigeben lädt three.js das Originalbild neu hoch, es darf dann wieder gepackt werden
      const forget = () => (this.done.delete(t), t.removeEventListener('dispose', forget));
      t.addEventListener('dispose', forget);
    }
    for (const old of fresh.keys()) gl.deleteTexture(old);
    this.r.resetState();
  }

  /** Alle Schichten einzeln hochladen, packen und in eine gemeinsame Textur legen */
  private async stack(t: THREE.DataArrayTexture, s: Stack, alive: () => boolean): Promise<boolean> {
    const gl = this.gl,
      f = this.fmt,
      props = this.r.properties,
      { width: w, height: h } = s.images[0];
    if (!f || !this.program() || s.images.some((i) => i.width !== w || i.height !== h)) return false;
    const mode = s.kind === 'normal' ? 2 : t.colorSpace === THREE.SRGBColorSpace ? 1 : 0,
      format = [f.bc7, f.bc7s, f.bc5][mode],
      levels = Math.floor(Math.log2(Math.max(w, h))) + 1,
      an = gl.getExtension('EXT_texture_filter_anisotropic');
    const neu = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, neu);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, format, w, h, s.images.length);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
    this.r.resetState();
    for (let i = 0; i < s.images.length; i++) {
      const one = new THREE.Texture(s.images[i]);
      one.colorSpace = t.colorSpace;
      one.flipY = false;
      one.needsUpdate = true;
      this.r.initTexture(one);
      const src = (props.get(one) as { __webglTexture: WebGLTexture }).__webglTexture;
      this.blocks(src, w, h, mode, gl.TEXTURE_2D_ARRAY, neu, (l, lw, lh, bytes) => gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, i, lw, lh, 1, format, bytes, 0));
      this.r.resetState();
      one.dispose();
      await new Promise((x) => setTimeout(x));
      if (!alive()) {
        gl.deleteTexture(neu);
        stacks.set(t, s); // beim nächsten Laden dieser Karte
        return true;
      }
    }
    this.r.initTexture(t);
    const p = props.get(t) as { __webglTexture?: WebGLTexture };
    if (p.__webglTexture) gl.deleteTexture(p.__webglTexture);
    p.__webglTexture = neu;
    this.r.resetState();
    this.stats.count++;
    return true;
  }

  /** Ohne gepackte Formate: verkleinerte Bilder als gewöhnliche Schichttextur */
  private plain(t: THREE.DataArrayTexture, images: HTMLImageElement[]) {
    const n = Math.min(images[0].width, forced('hd') ? 2048 : STACK_PLAIN),
      px = new Uint8Array(n * n * 4 * images.length),
      c = document.createElement('canvas');
    c.width = c.height = n;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.imageSmoothingQuality = 'high';
    images.forEach((im, i) => {
      x.drawImage(im, 0, 0, n, n);
      px.set(x.getImageData(0, 0, n, n).data, i * n * n * 4);
    });
    t.dispose();
    t.image = { data: px, width: n, height: n, depth: images.length };
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
  }

  private program() {
    const gl = this.gl;
    if (this.prog) return this.prog;
    const p = gl.createProgram()!;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, FRAG],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn('[texturen] Packen nicht möglich:', gl.getProgramInfoLog(p));
      this.fmt = null;
      return null;
    }
    this.u = { src: gl.getUniformLocation(p, 'src'), lod: gl.getUniformLocation(p, 'lod'), size: gl.getUniformLocation(p, 'size'), mode: gl.getUniformLocation(p, 'mode') };
    return (this.prog = p);
  }

  private encode(old: WebGLTexture, w: number, h: number, mode: 0 | 1 | 2): WebGLTexture | null {
    const gl = this.gl,
      f = this.fmt;
    const prog = f && this.program();
    if (!f || !prog) return null;
    const format = [f.bc7, f.bc7s, f.bc5][mode];
    const levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
    const an = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, old);
    const keep = [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].map((k) => [k, gl.getTexParameter(gl.TEXTURE_2D, k) as number]);
    if (an) keep.push([an.TEXTURE_MAX_ANISOTROPY_EXT, gl.getTexParameter(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT) as number]);
    const neu = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, neu);
    gl.texStorage2D(gl.TEXTURE_2D, levels, format, w, h);
    for (const [k, v] of keep) gl.texParameterf(gl.TEXTURE_2D, k, v);

    this.blocks(old, w, h, mode, gl.TEXTURE_2D, neu, (l, lw, lh, bytes) => gl.compressedTexSubImage2D(gl.TEXTURE_2D, l, 0, 0, lw, lh, format, bytes, 0));
    this.stats.count++;
    return neu;
  }

  /** Rechnet jede Verkleinerungsstufe von `old` in Blöcke um; `put` legt sie aus dem gebundenen Puffer in `neu` ab */
  private blocks(old: WebGLTexture, w: number, h: number, mode: 0 | 1 | 2, target2: number, neu: WebGLTexture, put: (level: number, w: number, h: number, bytes: number) => void) {
    const gl = this.gl,
      levels = Math.floor(Math.log2(Math.max(w, h))) + 1,
      prog = this.prog!;
    const bw = Math.ceil(w / 4),
      bh = Math.ceil(h / 4);
    const target = gl.createTexture()!,
      fb = gl.createFramebuffer()!,
      buf = gl.createBuffer()!,
      vao = gl.createVertexArray()!;
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, bw, bh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, bw * bh * 16, gl.STREAM_COPY);
    for (const c of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(c);
    gl.colorMask(true, true, true, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.u!.src, 0);
    gl.uniform1i(this.u!.mode, mode);
    let bytes = 0;
    for (let l = 0; l < levels; l++) {
      const lw = Math.max(1, w >> l),
        lh = Math.max(1, h >> l),
        cw = Math.ceil(lw / 4),
        ch = Math.ceil(lh / 4);
      gl.bindTexture(gl.TEXTURE_2D, old);
      gl.viewport(0, 0, cw, ch);
      gl.uniform1i(this.u!.lod, l);
      gl.uniform2i(this.u!.size, lw, lh);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buf);
      gl.readPixels(0, 0, cw, ch, gl.RGBA_INTEGER, gl.UNSIGNED_INT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buf);
      gl.bindTexture(target2, neu);
      put(l, lw, lh, cw * ch * 16);
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      bytes += cw * ch * 16;
      this.stats.before += lw * lh * 4;
    }
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(target);
    gl.deleteBuffer(buf);
    gl.deleteVertexArray(vao);
    this.stats.after += bytes;
  }

  dispose() {
    if (this.prog) this.gl.deleteProgram(this.prog);
    this.prog = null;
  }
}
