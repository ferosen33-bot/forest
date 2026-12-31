import * as THREE from 'three';
import { cloudNoise } from '../stormSky';

/**
 * Räumliche Wolken der Insel. Gerechnet wird Strahl für Strahl durch eine Wolkenschicht (1,3 bis 2,9 km hoch, dazu dünne
 * Schleier in 8 km), aber nicht in jedem Bild neu: Ein Rundumbild entsteht kachelweise über einige Sekunden, danach löst
 * es weich das vorige ab. Dazwischen schiebt der Himmel (islandSky.ts) die Wolken mit dem Wind weiter.
 *
 * Gespeichert sind keine Farben, sondern Anteile: r = Licht der Sonne oder des Monds, g = Licht des Himmels,
 * a = Durchblick. Gefärbt wird erst beim Zeichnen, deshalb folgt das Abendrot der Uhr ohne neue Rechnung.
 */

/** Höhe je Bildzeile: unten am Horizont feiner als im Zenit */
export const CLOUD_MAP_GLSL = /* glsl */ `
const float CL_POW = 1.35;
vec2 cloudUv(vec3 d) { return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, pow(clamp(asin(clamp(d.y, 0.0, 1.0)) / 1.5707963, 0.0, 1.0), 1.0 / CL_POW)); }
const float CL_R = 2500.0;
float cloudShell(vec3 d, float h) { float b = CL_R * d.y; return sqrt(b * b + 2.0 * CL_R * h + h * h) - b; }`;

/** km je Sekunde, nach Südosten */
export const WIND: [number, number] = [0.0052, 0.0031];
/** nach so vielen km wiederholt sich das Muster */
const PERIOD = 52;

/** Kacheln je Rundumbild */
const TX = 16,
  TY = 8;

const SHAPE = 96;
const FULL = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Kachelbares Raumrauschen: r = Grundform (Perlin mit Worley), g = feine Blasen */
const NOISE = /* glsl */ `
precision highp float;
varying vec2 vUv; uniform float uZ;
uint uh(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; return v.x ^ (v.x >> 15u); }
vec3 h3(vec3 p, float n) { uvec3 q = uvec3(mod(p, n)) + uvec3(uint(n) * 7u, 3u, 11u); uint a = uh(q), b = uh(q.yzx + 17u), c = uh(q.zxy + 41u); return vec3(a & 0xffffu, b & 0xffffu, c & 0xffffu) / 65535.0; }
float worley(vec3 p, float n) {
  p *= n; vec3 i = floor(p), f = p - i; float m = 1.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec3 o = vec3(x, y, z); vec3 q = o + h3(i + o, n) - f; m = min(m, dot(q, q)); }
  return 1.0 - sqrt(m);
}
float perlin(vec3 p, float n) {
  p *= n; vec3 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float v[8];
  for (int k = 0; k < 8; k++) { vec3 o = vec3(k & 1, (k >> 1) & 1, k >> 2); v[k] = dot(h3(i + o, n) * 2.0 - 1.0, f - o); }
  return mix(mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y), mix(mix(v[4], v[5], u.x), mix(v[6], v[7], u.x), u.y), u.z);
}
void main() {
  vec3 p = vec3(vUv, uZ);
  float pf = 0.0, a = 1.0, n = 4.0;
  for (int k = 0; k < 5; k++, a *= 0.55, n *= 2.0) pf += a * perlin(p, n);
  pf = clamp(pf * 0.62 + 0.5, 0.0, 1.0);
  float w1 = worley(p, 4.0) * 0.625 + worley(p, 8.0) * 0.25 + worley(p, 16.0) * 0.125;
  float w2 = worley(p, 6.0) * 0.55 + worley(p, 12.0) * 0.3 + worley(p, 24.0) * 0.15;
  gl_FragColor = vec4(clamp((pf - (1.0 - w1)) / w1 * 0.75 + w1 * 0.25, 0.0, 1.0), w2, 0.0, 1.0);
}`;

const MARCH = /* glsl */ `
precision highp float;
precision highp sampler3D;
varying vec2 vUv;
uniform sampler3D tShape;
uniform sampler2D tCloud;
uniform vec3 uL;
uniform vec2 uWind, uCover, uSize;
uniform float uSeed;
${CLOUD_MAP_GLSL}
const float LO = 1.3, HI = 2.9;
float remap(float v, float a, float b) { return clamp((v - a) / (b - a), 0.0, 1.0); }
float density(vec3 p, bool fine) {
  float h = (p.y + dot(p.xz, p.xz) / (2.0 * CL_R) - LO) / (HI - LO);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec2 q = p.xz - uWind;
  vec4 w = textureLod(tCloud, q / 26.0 + 0.37, 0.0), w2 = textureLod(tCloud, q / 13.0 + 0.11, 0.0);
  float cov = smoothstep(1.0 - uCover.x - 0.16, 1.0 - uCover.x + 0.3, w.r * 0.65 + w2.g * 0.35);
  if (cov <= 0.0) return 0.0;
  // kleine Wolken bleiben flach, große türmen sich auf
  float top = mix(0.32, 0.98, cov * (0.55 + 0.45 * w2.r));
  float prof = smoothstep(0.0, 0.045, h) * smoothstep(top, top * 0.3, h);
  vec3 r = vec3(q.x, p.y, q.y);
  float s = textureLod(tShape, r / 6.5, 0.0).r * 0.72 + textureLod(tShape, r / 2.6, 0.0).g * 0.28;
  float d = remap(s * prof, 1.0 - cov * 0.8, 1.0);
  if (d <= 0.0) return 0.0;
  if (fine) {
    float e = textureLod(tShape, r / 1.04, 0.0).g * 0.62 + textureLod(tShape, r / 0.346666667, 0.0).g * 0.38;
    d = remap(d, mix(e, 1.0 - e, clamp(h * 5.0, 0.0, 1.0)) * 0.55, 1.0);
  }
  return d * mix(0.7, 1.3, h);
}
float hg(float c, float g) { return (1.0 - g * g) / (4.0 * 3.14159265 * pow(1.0 + g * g - 2.0 * g * c, 1.5)); }
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  float a = (uv.x - 0.5) * 6.2831853, e = pow(uv.y, CL_POW) * 1.5707963;
  vec3 d = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a));
  float t0 = cloudShell(d, LO), t1 = min(cloudShell(d, HI), t0 + 22.0);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uSeed);
  float c = dot(d, uL), Tr = 1.0, S = 0.0, A = 0.0, far = 0.0, W = 0.0;
  // Streuung nach vorn (Silberrand gegen die Sonne) und ein wenig zurück; dazu gleichmäßig verteiltes Licht aus der Tiefe
  float ph = mix(hg(c, -0.18), hg(c, 0.72), 0.62) * 12.566, soft = mix(1.0, hg(c, 0.35) * 12.566, 0.5);
  // Leere Luft in großen Schritten, in der Wolke in kleinen, die mit der Entfernung wachsen
  float big = max(0.16, (t1 - t0) / 70.0), t = t0 + jit * big;
  int miss = -1;
  for (int i = 0; i < STEPS; i++) {
    if (t > t1) break;
    vec3 p = d * t;
    if (miss < 0) {
      if (density(p, false) > 0.0) { t = max(t0, t - big) + jit * 0.03; miss = 0; }
      else t += big;
      continue;
    }
    float dt = (0.028 + 0.0045 * t) * FINE, n = density(p, true);
    if (n > 0.001) {
      miss = 0;
      float tau = 0.0, s = 0.03;
      for (int k = 0; k < 6; k++) { p += uL * s; tau += density(p, k < 3) * s; s *= 1.75; }
      tau *= SIG;
      float ex = n * SIG * dt, k = 1.0 - exp(-ex), h = clamp((d.y * t + dot(d.xz, d.xz) * t * t / (2.0 * CL_R) - LO) / (HI - LO), 0.0, 1.0);
      float powder = 1.0 - 0.6 * exp(-n * 9.0);
      S += Tr * k * (exp(-tau) * ph * 0.55 * powder + exp(-tau * 0.18) * soft * 0.42 + exp(-tau * 0.035) * 0.14);
      A += Tr * k * (0.32 + 0.68 * h);
      far += Tr * k * t; W += Tr * k;
      Tr *= 1.0 - k;
      if (Tr < 0.012) { Tr = 0.0; break; }
    } else if (++miss > 7) miss = -1;
    t += dt;
  }
  // Schleierwolken: vom Höhenwind zu Fahnen gezogen
  vec2 q = d.xz * cloudShell(d, 8.0) - uWind * 1.6;
  vec2 r = mat2(0.86, 0.51, -0.51, 0.86) * q;
  float wide = textureLod(tCloud, q / 104.0, 0.0).r, st = textureLod(tCloud, vec2(r.x / 52.0, r.y / 13.0) + wide * 0.12, 0.0).g, fi = textureLod(tCloud, vec2(r.x / 13.0, r.y / 2.6) + st * 0.1, 0.0).r;
  float ci = smoothstep(1.02 - uCover.y * 0.75, 1.45, wide + st * 0.62 + fi * 0.22) * 0.62;
  S += Tr * ci * (0.55 * soft + 0.35 * ph * 0.4);
  A += Tr * ci * 0.7;
  float hiFar = 30.0;
  far += Tr * ci * hiFar; W += Tr * ci;
  Tr *= 1.0 - ci;
  // Ferne: Dunst nimmt den Wolken über dem Horizont die Kraft
  float air = exp(-pow((W > 0.0 ? far / W : 0.0) / 34.0, 1.6)) * smoothstep(0.0, 0.03, d.y);
  gl_FragColor = vec4(S * air, A * air, 0.0, mix(1.0, Tr, air));
}`;

export interface CloudQuality {
  width: number;
  height: number;
  steps: number;
  /** Schrittweite in der Wolke, 1 = fein */
  fine: number;
  /** Sekunden für einen Durchgang */
  cycle: number;
}

export class IslandClouds {
  /** zwei fertige Rundumbilder (alt, neu) und eines in Arbeit */
  private rt: THREE.WebGLRenderTarget[];
  private shape: THREE.WebGL3DRenderTarget;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  private quad: THREE.Mesh;
  private tile = 0;
  private readonly tiles: number;
  private seed = 0;
  /** Weltzeit der drei Bilder in Sekunden und ob sie vom Mond beleuchtet sind */
  readonly shot = [0, 1, 2].map(() => ({ t: 0, moon: false }));
  /** 0 = nur altes, 1 = nur neues Bild */
  mix = 1;

  constructor(
    private r: THREE.WebGLRenderer,
    readonly q: CloudQuality,
  ) {
    const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping } as const;
    this.rt = [0, 1, 2].map(() => new THREE.WebGLRenderTarget(q.width, q.height, o));
    this.shape = new THREE.WebGL3DRenderTarget(SHAPE, SHAPE, SHAPE, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const T = this.shape.texture;
    T.wrapS = T.wrapT = T.wrapR = THREE.RepeatWrapping;
    this.mat = new THREE.ShaderMaterial({
      name: 'islandClouds',
      vertexShader: FULL,
      fragmentShader: MARCH,
      defines: { STEPS: q.steps, SIG: '42.0', FINE: q.fine.toFixed(2) },
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tShape: { value: T },
        tCloud: { value: cloudNoise() },
        uL: { value: new THREE.Vector3(0, 1, 0) },
        uWind: { value: new THREE.Vector2() },
        uCover: { value: new THREE.Vector2() },
        uSize: { value: new THREE.Vector2(q.width, q.height) },
        uSeed: { value: 0 },
      },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.tiles = TX * TY;
    this.makeShape();
  }

  get prev() {
    return this.rt[0].texture;
  }
  get next() {
    return this.rt[1].texture;
  }

  private keep(f: () => void) {
    const r = this.r,
      t = r.getRenderTarget(),
      face = r.getActiveCubeFace(),
      mip = r.getActiveMipmapLevel(),
      tm = r.toneMapping,
      ac = r.autoClear;
    r.toneMapping = THREE.NoToneMapping;
    r.autoClear = false;
    f();
    r.autoClear = ac;
    r.toneMapping = tm;
    r.setRenderTarget(t, face, mip);
  }

  private makeShape() {
    const m = new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader: NOISE, depthTest: false, depthWrite: false, uniforms: { uZ: { value: 0 } } });
    this.quad.material = m;
    this.keep(() => {
      for (let z = 0; z < SHAPE; z++) {
        m.uniforms.uZ.value = (z + 0.5) / SHAPE;
        this.r.setRenderTarget(this.shape, z);
        this.r.render(this.scene, this.cam);
      }
    });
    this.quad.material = this.mat;
    m.dispose();
  }

  private begin(t: number, dir: readonly number[], moon: boolean, cover: { low: number; high: number }) {
    const u = this.mat.uniforms;
    this.shot[2] = { t, moon };
    // am Horizont streift das Licht: knapp darüber halten, sonst läge jede Wolke im Schatten der nächsten
    (u.uL.value as THREE.Vector3).set(dir[0], Math.max(dir[1], 0.035), dir[2]).normalize();
    (u.uWind.value as THREE.Vector2).set((t * WIND[0]) % PERIOD, (t * WIND[1]) % PERIOD);
    (u.uCover.value as THREE.Vector2).set(cover.low, cover.high);
    u.uSeed.value = (this.seed = (this.seed + 0.61803399) % 1);
    this.tile = 0;
  }

  private draw(n: number) {
    const T = this.rt[2],
      w = this.q.width / TX,
      h = this.q.height / TY;
    this.keep(() => {
      T.scissorTest = true;
      for (; n > 0 && this.tile < this.tiles; n--, this.tile++) {
        T.scissor.set((this.tile % TX) * w, Math.floor(this.tile / TX) * h, w, h);
        this.r.setRenderTarget(T);
        this.r.render(this.scene, this.cam);
      }
    });
  }

  private swap() {
    this.rt.push(this.rt.shift()!);
    this.shot.push(this.shot.shift()!);
    // Reihenfolge nach dem Drehen: alt = bisher neues, neu = eben fertiges, Arbeit = bisher altes
    this.mix = 0;
  }

  /** Alles auf einmal (beim Laden oder nach einem Zeitsprung) */
  fill(t: number, dir: readonly number[], moon: boolean, cover: { low: number; high: number }) {
    this.begin(t, dir, moon, cover);
    this.draw(this.tiles);
    this.swap();
    this.mix = 1;
    this.begin(t, dir, moon, cover);
  }

  /** Ein Stück weiterrechnen; `t` Weltzeit in Sekunden, `dt` seit dem letzten Bild */
  tick(t: number, dt: number, dir: readonly number[], moon: boolean, cover: { low: number; high: number }) {
    const part = Math.min(0.25, dt / this.q.cycle);
    this.mix = Math.min(1, this.mix + part);
    const due = Math.ceil(this.mix * this.tiles) - this.tile;
    if (due > 0) this.draw(due);
    if (this.tile >= this.tiles && this.mix >= 1) {
      this.swap();
      this.begin(t, dir, moon, cover);
    }
  }

  dispose() {
    for (const x of this.rt) x.dispose();
    this.shape.dispose();
    this.mat.dispose();
    this.quad.geometry.dispose();
  }
}
