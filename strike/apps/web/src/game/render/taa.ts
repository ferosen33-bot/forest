import * as THREE from 'three';
import { Pass } from 'postprocessing';

/**
 * Zeitliche Kantenglättung: Jedes Bild wird um einen Bruchteil eines Bildpunkts versetzt gezeichnet und mit den
 * vorherigen verrechnet. Über acht Bilder entstehen so acht Proben je Bildpunkt zum Preis von einer, und auch das
 * Flimmern feiner Muster (Gitter, Kabel, Laub, Glanzlichter) verschwindet, das reine Kantenfilter nicht erreichen.
 *
 * Wo ein Bildpunkt vorher lag, folgt aus Tiefe und Kamerabewegung. Was sich selbst bewegt, wäre damit falsch
 * zugeordnet; dagegen helfen zwei Dinge: Alte Farben zählen nur, soweit sie zur heutigen Umgebung des Bildpunkts
 * passen, und Leuchtspuren, Funken, Regen und Figuren melden sich über den Alphakanal (> 1), siehe blending.ts.
 * Die Waffe in der Hand kommt erst danach ins Bild und bleibt unberührt.
 */
export const TAA = {
  /** kleinster Anteil des neuen Bildes: stehend, in Bewegung (dort höher, sonst wird das Bild beim Drehen weich) */
  blend: 0.07,
  blendMoving: 0.18,
  /** erlaubte Abweichung alter Farben von der Umgebung (Standardabweichungen): stehend, in Bewegung */
  still: 3,
  moving: 1.25,
  /** Nachschärfen gegen die leichte Weichheit */
  sharpen: 0.45,
  phases: 8,
  /** Schärfe des Lesefilters für das neue Bild (größer = schmaler) */
  kernel: 4,
  /** Wie viel einer unpassenden alten Farbe im Stand bleibt (je Bild) */
  trust: 0.8,
  /** Stauchung heller Werte beim Mitteln: mehr = ruhiger, weniger = dünne Leuchtbänder behalten ihren Schein */
  squeeze: 0.25,
};

/** Halton-Folge: verteilt die Versätze gleichmäßig über den Bildpunkt */
export function halton(i: number, base: number) {
  let f = 1,
    r = 0;
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    f /= base;
    r += f * (n % base);
  }
  return r;
}

/** Versatz des Bildes `n` in Bildpunkten, je Achse in [-0,5; 0,5), im Mittel null */
export function jitterAt(n: number, phases = TAA.phases): [number, number] {
  let mx = 0,
    my = 0;
  for (let i = 1; i <= phases; i++) {
    mx += halton(i, 2) / phases;
    my += halton(i, 3) / phases;
  }
  const k = (n % phases) + 1;
  return [halton(k, 2) - mx, halton(k, 3) - my];
}

const vert = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

const resolve = /* glsl */ `
precision highp float;
uniform sampler2D tCur;
uniform sampler2D tHist;
uniform highp sampler2D tDepth;
uniform mat4 reproj;
uniform vec2 texel;
uniform vec2 hTexel;
uniform vec2 jit;
uniform vec2 blend;
uniform vec2 gamma;
uniform float fresh;
uniform float kernel;
uniform float trust;
uniform float sq;
in vec2 vUv;
out vec4 o;
// Helles staucht sich zusammen: sonst bestimmt ein einziger greller Punkt den Rand
vec3 squeeze(vec3 c) { return c / (1.0 + sq * max(c.r, max(c.g, c.b))); }
vec3 toY(vec3 c) { return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25))); }
vec3 toRgb(vec3 y) { float t = y.x - y.z; return vec3(t + y.y, y.x + y.z, t - y.y); }
// Vergangenes Bild mit scharfer (kubischer) Filterung: zweilineares Lesen würde beim Drehen von Bild zu Bild weicher
vec4 history(vec2 uv) {
  vec2 p = uv / hTexel - 0.5, f = fract(p), c = (floor(p) + 0.5) * hTexel;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2, a = c - hTexel, b = c + hTexel * (w2 / w12), d = c + 2.0 * hTexel;
  vec4 s = texture(tHist, vec2(b.x, a.y)) * (w12.x * w0.y) + texture(tHist, vec2(a.x, b.y)) * (w0.x * w12.y)
    + texture(tHist, b) * (w12.x * w12.y) + texture(tHist, vec2(d.x, b.y)) * (w3.x * w12.y) + texture(tHist, vec2(b.x, d.y)) * (w12.x * w3.y);
  float sum = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return vec4(max(s.rgb / sum, 0.0), texture(tHist, uv).a);
}
float luma(vec2 uv) { return dot(texture(tHist, uv).rgb, vec3(0.25, 0.5, 0.25)); }
void main() {
  vec3 m1 = vec3(0.0), m2 = vec3(0.0), cur = vec3(0.0);
  float ws = 0.0, react = 0.0, near = 2.0;
  vec2 at = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 off = vec2(float(x), float(y));
    vec4 s = texture(tCur, vUv + off * texel);
    vec3 c = toY(squeeze(max(s.rgb, 0.0)));
    m1 += c; m2 += c * c;
    react = max(react, s.a - 1.0);
    vec2 q = off + jit;
    float w = exp(-kernel * dot(q, q));
    cur += c * w; ws += w;
    float d = texture(tDepth, vUv + off * texel).r;
    if (d < near) { near = d; at = off; }
  }
  cur /= ws; m1 /= 9.0;
  vec3 dev = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
  // Wo lag der vorderste Nachbar im letzten Bild?
  vec2 here = vUv + (at + jit) * texel;
  vec4 p = reproj * vec4(vec3(here, near) * 2.0 - 1.0, 1.0);
  vec2 vel = here - (p.xy / p.w * 0.5 + 0.5);
  vec2 uv = vUv - vel;
  bool lost = p.w <= 0.0 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)));
  vec4 h = history(uv);
  float n = lost ? 0.0 : h.a * (1.0 - fresh);
  react = clamp(react, 0.0, 1.0);
  float px = length(vel / texel);
  float move = smoothstep(0.02, 1.0, px);
  // Vertrauen in den Verlauf: wächst nur, wo nichts Bewegtes im Bild war (dort bleibt die Bilderzahl klein, siehe unten)
  float calm = (1.0 - max(move, react)) * smoothstep(4.0, 10.0, n);
  vec3 e = dev * mix(gamma.y, gamma.x, calm) + 1e-4;
  vec3 old = toY(h.rgb), dir = old - m1, r = abs(dir / e);
  float far = max(r.x, max(r.y, r.z));
  // Bewegtes zählt nur dort neu, wo sich wirklich etwas geändert hat: stehende Figuren bleiben ruhig und glatt
  float mark = react;
  react *= smoothstep(0.6, 1.4, far);
  // Im Stand darf Altes langsamer weichen: haarfeine Leuchtbänder trifft nicht jedes Bild
  // Ändert sich dagegen die ganze Fläche (Mündungsfeuer, Explosion, Schatten), zählt sofort das neue Bild
  if (far > 1.0) {
    vec2 t = 2.0 * hTexel;
    vec4 l = vec4(luma(uv + t), luma(uv - t), luma(uv + vec2(t.x, -t.y)), luma(uv + vec2(-t.x, t.y)));
    l = abs(l - m1.x);
    float area = min(min(l.x, l.y), min(l.z, l.w)) / (m1.x + 0.03);
    old = mix(m1 + dir / far, old, trust * calm * (1.0 - smoothstep(0.05, 0.2, area)));
  }
  float a = max(1.0 / (n + 1.0), mix(blend.x, blend.y, move));
  a = mix(a, 0.7, react);
  o = vec4(max(toRgb(mix(old, cur, a)), 0.0), min(n + 1.0, mix(32.0, 3.0, min(mark * 2.0, 1.0))));
}`;

const show = /* glsl */ `
precision highp float;
uniform sampler2D tNew;
uniform vec2 texel;
uniform float sharpen;
uniform float sq;
in vec2 vUv;
out vec4 o;
void main() {
  vec3 c = texture(tNew, vUv).rgb;
  vec3 a = texture(tNew, vUv + vec2(texel.x, 0.0)).rgb, b = texture(tNew, vUv - vec2(texel.x, 0.0)).rgb;
  vec3 d = texture(tNew, vUv + vec2(0.0, texel.y)).rgb, e = texture(tNew, vUv - vec2(0.0, texel.y)).rgb;
  // Schärfen nur innerhalb der Nachbarfarben, damit keine hellen Säume entstehen
  vec3 lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e)));
  c = clamp(c + (c - (a + b + d + e) * 0.25) * sharpen * 2.0, lo, hi);
  o = vec4(c / max(1.0 - sq * max(c.r, max(c.g, c.b)), 0.01), 1.0);
}`;

const target = (w: number, h: number) =>
  new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });

export class TaaPass extends Pass {
  /** Einstellwerte (zum Messen veränderbar) */
  readonly cfg = TAA;
  private readonly hist: THREE.WebGLRenderTarget[];
  /** Verlauf aus der vorigen Auflösung (dynamische Auflösung): gilt noch für das nächste Bild */
  private old: THREE.WebGLRenderTarget | null = null;
  private readonly mResolve: THREE.ShaderMaterial;
  private readonly mShow: THREE.ShaderMaterial;
  private n = 0;
  private fresh = true;
  private jx = 0;
  private jy = 0;
  private e8 = 0;
  private e9 = 0;
  private w = 1;
  private h = 1;
  private readonly vp = new THREE.Matrix4();
  private readonly prev = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3(1e9, 0, 0);
  private readonly dir = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor(depth: THREE.Texture) {
    super('TaaPass');
    this.needsSwap = true;
    this.hist = [target(1, 1), target(1, 1)];
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vert, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
    const texel = { value: new THREE.Vector2(1, 1) };
    this.mResolve = mat(resolve, {
      tCur: { value: null },
      tHist: { value: null },
      tDepth: { value: depth },
      reproj: { value: new THREE.Matrix4() },
      texel,
      hTexel: { value: new THREE.Vector2(1, 1) },
      jit: { value: new THREE.Vector2() },
      blend: { value: new THREE.Vector2(TAA.blend, TAA.blendMoving) },
      gamma: { value: new THREE.Vector2(TAA.still, TAA.moving) },
      fresh: { value: 1 },
      kernel: { value: TAA.kernel },
      trust: { value: TAA.trust },
      sq: { value: TAA.squeeze },
    });
    this.mShow = mat(show, { tNew: { value: null }, texel, sharpen: { value: TAA.sharpen }, sq: { value: TAA.squeeze } });
    this.fullscreenMaterial = this.mResolve;
  }

  /** Verlauf verwerfen (Kameraschnitt, neue Map) */
  reset() {
    this.fresh = true;
  }

  /** Vor dem Zeichnen: Kamera für dieses Bild um einen Bruchteil eines Bildpunkts versetzen */
  begin(cam: THREE.PerspectiveCamera) {
    cam.updateMatrixWorld();
    // Schnitt statt Bewegung: Das alte Bild zeigt etwas anderes
    cam.getWorldDirection(this.v);
    const cut = this.v.dot(this.dir) < 0.75;
    this.dir.copy(this.v);
    this.v.setFromMatrixPosition(cam.matrixWorld);
    if (cut || this.v.distanceToSquared(this.pos) > 4) this.fresh = true;
    this.pos.copy(this.v);
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const [x, y] = jitterAt(this.n);
    this.n = (this.n + 1) % TAA.phases;
    this.jx = x;
    this.jy = y;
    // direkt in der Projektion: `setViewOffset` würde das Seitenverhältnis auf ganze Bildpunkte runden (am Rand sichtbar)
    const e = cam.projectionMatrix.elements;
    this.e8 = e[8];
    this.e9 = e[9];
    e[8] += (2 * x) / this.w;
    e[9] += (2 * y) / this.h;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  end(cam: THREE.PerspectiveCamera) {
    const e = cam.projectionMatrix.elements;
    e[8] = this.e8;
    e[9] = this.e9;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  }

  override render(renderer: THREE.WebGLRenderer, input: THREE.WebGLRenderTarget, output: THREE.WebGLRenderTarget | null) {
    const u = this.mResolve.uniforms;
    u.tCur.value = input.texture;
    const past = this.old ?? this.hist[0];
    u.tHist.value = past.texture;
    (u.hTexel.value as THREE.Vector2).set(1 / past.width, 1 / past.height);
    (u.reproj.value as THREE.Matrix4).copy(this.vp).invert().premultiply(this.prev);
    (u.jit.value as THREE.Vector2).set(this.jx, this.jy);
    (u.blend.value as THREE.Vector2).set(TAA.blend, TAA.blendMoving);
    u.kernel.value = TAA.kernel;
    u.trust.value = TAA.trust;
    u.sq.value = this.mShow.uniforms.sq.value = TAA.squeeze;
    (u.gamma.value as THREE.Vector2).set(TAA.still, TAA.moving);
    u.fresh.value = this.fresh ? 1 : 0;
    this.fullscreenMaterial = this.mResolve;
    renderer.setRenderTarget(this.hist[1]);
    renderer.render(this.scene, this.camera);
    this.mShow.uniforms.tNew.value = this.hist[1].texture;
    this.mShow.uniforms.sharpen.value = TAA.sharpen;
    this.fullscreenMaterial = this.mShow;
    renderer.setRenderTarget(this.renderToScreen ? null : output);
    renderer.render(this.scene, this.camera);
    this.hist.reverse();
    this.prev.copy(this.vp);
    this.fresh = false;
    this.old?.dispose();
    this.old = null;
  }

  override setSize(width: number, height: number) {
    if (width === this.w && height === this.h) return;
    this.w = width;
    this.h = height;
    const [last, spare] = this.hist;
    spare.dispose();
    if (this.fresh || this.old) last.dispose();
    else this.old = last;
    this.hist[0] = target(width, height);
    this.hist[1] = target(width, height);
    (this.mResolve.uniforms.texel.value as THREE.Vector2).set(1 / width, 1 / height);
  }

  override dispose() {
    super.dispose();
    for (const t of this.hist) t.dispose();
    this.old?.dispose();
    this.mResolve.dispose();
    this.mShow.dispose();
  }
}
