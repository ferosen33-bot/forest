import * as THREE from 'three';
import { track } from '../assets';
import { getImage, getJson } from '../download';
import { readBytes } from '../packCodec';
import { CLOUD_MAP_GLSL, IslandClouds, WIND, type CloudQuality } from './clouds';
import { MIE_G, SKY_H, SKY_W, skyTable, SUN_ELS, sunLayer } from './atmosphere';
import { starMatrix, sunColor, type DayState } from './dayCycle';

/**
 * Himmel der Insel über den ganzen Tag (dayCycle.ts): gerechnete Luft (atmosphere.ts), Sonne, Mond, 9.000 echte Sterne,
 * Milchstraße und räumliche Wolken (clouds.ts). Aus demselben Himmel entsteht alle paar Sekunden ein kleines Rundumbild:
 * Es spiegelt sich im Meer, färbt den Dunst und liefert das Umgebungslicht.
 */

const AIR_GLSL = /* glsl */ `
uniform highp sampler2DArray tAir; // je Sonnenstand eine Ebene Luft, danach dieselben für den Dunst
uniform vec4 uAirSun, uAirMoon; // Ebene a, Ebene b, Anteil b, Helligkeit
uniform vec3 uSun, uMoon;
uniform float uLamps;
vec3 airFrom(vec3 d, vec3 s, vec4 w) {
  float az = acos(clamp(dot(normalize(d.xz + 1e-6), normalize(s.xz + 1e-6)), -1.0, 1.0)) / 3.14159265;
  vec2 uv = (vec2(az, sqrt(asin(clamp(d.y, 0.0, 1.0)) / 1.5707963)) * vec2(${SKY_W - 1}.0, ${SKY_H - 1}.0) + 0.5) / vec2(${SKY_W}.0, ${SKY_H}.0);
  vec3 air = mix(textureLod(tAir, vec3(uv, w.x), 0.0).rgb, textureLod(tAir, vec3(uv, w.y), 0.0).rgb, w.z);
  vec3 mie = mix(textureLod(tAir, vec3(uv, w.x + ${SUN_ELS.length}.0), 0.0).rgb, textureLod(tAir, vec3(uv, w.y + ${SUN_ELS.length}.0), 0.0).rgb, w.z);
  const float G = ${MIE_G};
  float c = dot(d, s);
  return (air + mie * 0.1193662 * (1.0 - G * G) * (1.0 + c * c) / ((2.0 + G * G) * pow(1.0 + G * G - 2.0 * G * c, 1.5))) * w.w;
}
vec3 skyBase(vec3 d) {
  vec3 q = normalize(vec3(d.x, max(d.y, 0.0), d.z));
  vec3 col = airFrom(q, uSun, uAirSun);
  if (uAirMoon.w > 0.0) col += airFrom(q, uMoon, uAirMoon) * vec3(0.72, 0.92, 1.28);
  // Lichtglocke der Stadt im Osten
  float city = smoothstep(-0.55, 0.75, dot(normalize(q.xz + 1e-6), vec2(0.885, -0.466)));
  return col + uLamps * vec3(1.0, 0.56, 0.3) * (0.004 + 0.034 * city) * exp(-q.y * 7.0);
}`;

const CLOUDS_GLSL = /* glsl */ `
${CLOUD_MAP_GLSL}
uniform sampler2D tCl0, tCl1;
uniform float uClMix;
uniform vec4 uDrift; // Weg des Winds seit den beiden Aufnahmen, km
uniform vec3 uClSun0, uClSun1, uClAmb;
vec4 cloudLayer(sampler2D t, vec3 d, vec2 drift, vec3 sun) {
  vec3 p = d * cloudShell(d, 2.0);
  p.xz -= drift;
  vec4 c = textureLod(t, cloudUv(normalize(p)), 0.0);
  return vec4(c.r * sun + c.g * uClAmb, c.a);
}
// rgb = Licht der Wolken, a = Durchblick
vec4 cloudsAt(vec3 d) {
  if (d.y <= 0.0) return vec4(0.0, 0.0, 0.0, 1.0);
  return mix(cloudLayer(tCl0, d, uDrift.xy, uClSun0), cloudLayer(tCl1, d, uDrift.zw, uClSun1), uClMix);
}`;

const DOME_VERT = /* glsl */ `varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const DOME_FRAG = /* glsl */ `
varying vec3 vDir;
${AIR_GLSL}
${CLOUDS_GLSL}
uniform vec3 uSunDisc;
uniform float uStars, uNight, uMoonUp;
uniform mat3 uSky; // Welt → Sternkatalog
uniform sampler2D tMilky, tMoon;
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec3 d = normalize(vDir);
  vec3 col = skyBase(d);
  float low = smoothstep(-0.01, 0.12, d.y);
  // Milchstraße: Karte des ganzen Himmels, Rektaszension wächst nach links
  if (uStars > 0.0 && d.y > -0.02) {
    vec3 c = uSky * d;
    vec3 m = textureLod(tMilky, vec2(0.5 - atan(c.y, c.x) * 0.15915494, asin(clamp(c.z, -1.0, 1.0)) * 0.31830989 + 0.5), 0.0).rgb;
    m = max(m - 0.035, 0.0);
    col += m * m * vec3(0.95, 1.0, 1.12) * 0.30 * uStars * low;
  }
  // Mond: Vorderseite als flache Scheibe mit eigenem Licht, dazu ein weiter Schein
  float mc = dot(d, uMoon);
  if (mc > 0.9 && uMoonUp > 0.0) {
    const float RAD = 0.0185;
    vec3 rt = normalize(cross(vec3(0.0, 1.0, 0.0), uMoon)), up = cross(uMoon, rt);
    vec2 q = vec2(-dot(d, rt), dot(d, up)) / RAD;
    q = mat2(0.88, 0.47, -0.47, 0.88) * q;
    float r = length(q), aa = fwidth(r) + 1e-4, disc = smoothstep(1.0 + aa, 1.0 - aa, r);
    vec3 face = texture2D(tMoon, q * 0.495 + 0.5).rgb;
    vec3 warm = mix(vec3(1.0, 0.72, 0.45), vec3(1.0, 0.97, 0.92), smoothstep(0.02, 0.35, uMoon.y));
    col = mix(col, col * mix(1.0, 0.25, uNight) + face * face * warm * mix(0.55, 2.1, uNight), disc * uMoonUp);
    float x = acos(min(mc, 1.0)) / RAD;
    col += warm * uNight * uMoonUp * (1.0 - disc) * (0.085 / (1.0 + x * x * 0.32) + 0.012 * exp(-x * 0.12));
  }
  // Sonnenscheibe: heller Kern mit dunklerem Rand; am Horizont plattgedrückt
  float s = acos(clamp(dot(d, uSun), -1.0, 1.0));
  if (s < 0.2) {
    float disc = smoothstep(0.0098, 0.0082, s);
    col += uSunDisc * (disc * (0.55 + 0.45 * sqrt(max(0.0, 1.0 - s * s / 0.000096))) + 0.0045 / (0.3 + s * s * 2600.0)) * smoothstep(-0.012, 0.004, d.y);
  }
  vec4 c = cloudsAt(d);
  col = col * c.a + c.rgb;
  // feines Korn: verhindert Stufen in den weiten Verläufen
  col *= 1.0 + (hash12(gl_FragCoord.xy) - 0.5) * 0.012;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const STAR_VERT = /* glsl */ `
attribute vec4 star; // Farbe, Helligkeit
uniform mat3 uSkyInv;
uniform float uStars, uT, uPx;
varying vec3 vC;
${CLOUDS_GLSL}
void main() {
  vec3 d = uSkyInv * position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(d * 500.0, 1.0);
  gl_Position = d.y < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : p.xyww;
  // Luft: am Horizont schwächer, dafür stärkeres Funkeln
  float air = smoothstep(0.0, 0.35, d.y), seed = fract(position.x * 91.7 + position.y * 37.3);
  float tw = 1.0 + (0.45 - 0.33 * air) * sin(uT * (5.0 + seed * 7.0) + seed * 60.0) * sin(uT * (2.3 + seed * 3.1) + seed * 17.0);
  float b = star.w * uStars * (0.15 + 0.85 * air) * tw * pow(cloudsAt(d).a, 2.0);
  // schwache Sterne bleiben ein Bildpunkt und werden dunkler, helle bekommen einen kleinen Hof
  float size = clamp(1.5 * pow(b, 0.32), 1.0, 4.2) * uPx;
  gl_PointSize = size;
  vC = star.rgb * b * 1.35 / max(1.0, pow(size / uPx, 1.6));
}`;
const STAR_FRAG = /* glsl */ `
varying vec3 vC;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float f = exp(-dot(q, q) * 2.6);
  gl_FragColor = vec4(vC * f, 1.0);
}`;

const FLAT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
/** Rundumbild ohne Sterne, Mond und Sonnenscheibe: Die machen die Lichtquellen selbst */
const PANO = /* glsl */ `
varying vec2 vUv;
${AIR_GLSL}
${CLOUDS_GLSL}
uniform vec3 uBelow;
void main() {
  float a = (vUv.x - 0.5) * 6.2831853, e = (vUv.y - 0.5) * 3.14159265;
  vec3 d = vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a));
  vec3 col = skyBase(d);
  vec4 c = cloudsAt(d);
  col = col * c.a + c.rgb;
  // unter dem Horizont: Meer und Boden werfen nur einen Teil zurück
  col = mix(col, (skyBase(vec3(d.x, 0.35, d.z)) * 0.5 + 0.1 * (uAirSun.w + uAirMoon.w)) * uBelow, smoothstep(0.0, -0.09, d.y));
  gl_FragColor = vec4(min(col, vec3(60.0)), 1.0);
}`;

/** Sternfarbe aus dem Farbindex B−V */
function starColor(bv: number): [number, number, number] {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)),
    k = Math.min(1, Math.max(0, (t - 3000) / 9000));
  return [1.05 - 0.38 * k, 0.78 + 0.1 * k, 0.5 + 0.62 * k];
}

export interface SkyQuality extends CloudQuality {
  /** Breite des Rundumbilds für Meer und Umgebungslicht */
  pano: number;
  /** Sekunden zwischen zwei Rundumbildern */
  every: number;
}
export const SKY_QUALITY: Record<'high' | 'medium' | 'low' | 'still', SkyQuality> = {
  high: { width: 4096, height: 1024, steps: 190, fine: 1, cycle: 5, pano: 1024, every: 1.6 },
  medium: { width: 3072, height: 768, steps: 130, fine: 1.5, cycle: 7, pano: 512, every: 2.5 },
  low: { width: 1536, height: 384, steps: 80, fine: 2.4, cycle: 12, pano: 512, every: 5 },
  /** ohne Grafikkarte: einmal rechnen, dann erst wieder nach einem Zeitsprung */
  still: { width: 1024, height: 256, steps: 60, fine: 3, cycle: 1e9, pano: 512, every: 1e9 },
};

/**
 * Leuchthof der hellen Stellen: Ab welcher Helligkeit etwas strahlt, richtet sich nach dem Himmel. Mit fester Schwelle
 * strahlte mittags der halbe Himmel, und am Rand davon stünde ein sichtbarer Ring.
 */
export function skyBloom(s: DayState): { threshold: number; smoothing: number } {
  const e = s.sky.sun + s.sky.moon;
  return { threshold: Math.max(0.82, 0.55 + 2 * e), smoothing: 0.2 + 4.5 * e };
}

export class IslandSky {
  readonly group = new THREE.Group();
  readonly panorama: THREE.WebGLRenderTarget;
  /** Umgebungslicht bei Himmelshelligkeit 1; die Stärke setzt die Szene */
  env: THREE.Texture | null = null;
  /** Farbe am Horizont ringsum und mittlere Farbe des Himmels, beide mit Helligkeit */
  readonly horizon = new THREE.Color();
  readonly ambient = new THREE.Color();
  readonly clouds: IslandClouds;
  private envRt: THREE.WebGLCubeRenderTarget | null = null;
  private pmrem: THREE.PMREMGenerator;
  private u: Record<string, THREE.IUniform>;
  private flat: THREE.Mesh;
  private flatScene = new THREE.Scene();
  private flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private lastPano = -1e9;
  private lastH = NaN;
  private trash: { dispose(): void }[] = [];

  static async load(r: THREE.WebGLRenderer, q: SkyQuality): Promise<IslandSky> {
    return track(
      Promise.all([getJson<{ stars: string }>('sky/stars.json'), getImage('sky/milkyway.jpg'), getImage('sky/moon.jpg')]).then(async ([f, milky, moon]) => new IslandSky(r, q, await readBytes(f.stars), milky, moon)),
      'sky/island',
    );
  }

  private constructor(
    private r: THREE.WebGLRenderer,
    readonly q: SkyQuality,
    stars: Uint8Array,
    milky: HTMLImageElement | ImageBitmap,
    moon: HTMLImageElement | ImageBitmap,
  ) {
    const T = skyTable(),
      L = SUN_ELS.length,
      n = SKY_W * SKY_H * L,
      half = new Uint16Array(n * 2 * 4),
      H = THREE.DataUtils.toHalfFloat;
    [T.air, T.mie].forEach((a, k) => {
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < 3; c++) half[(k * n + i) * 4 + c] = H(Math.min(6e4, a[i * 3 + c]));
        half[(k * n + i) * 4 + 3] = 15360;
      }
    });
    const t = new THREE.DataArrayTexture(half, SKY_W, SKY_H, L * 2);
    t.type = THREE.HalfFloatType;
    t.format = THREE.RGBAFormat;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    this.clouds = new IslandClouds(r, q);
    this.pmrem = new THREE.PMREMGenerator(r);
    const pic = (img: HTMLImageElement | ImageBitmap, wrap: boolean) => {
      const x = new THREE.Texture(img);
      x.colorSpace = THREE.SRGBColorSpace;
      x.minFilter = wrap ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
      x.generateMipmaps = !wrap;
      if (wrap) x.wrapS = THREE.RepeatWrapping;
      x.anisotropy = 4;
      x.needsUpdate = true;
      this.trash.push(x);
      return x;
    };
    const u = (this.u = {
      tAir: { value: t },
      uAirSun: { value: new THREE.Vector4() },
      uAirMoon: { value: new THREE.Vector4() },
      uLamps: { value: 0 },
      tCl0: { value: this.clouds.prev },
      tCl1: { value: this.clouds.next },
      uClMix: { value: 1 },
      uDrift: { value: new THREE.Vector4() },
      uClSun0: { value: new THREE.Color() },
      uClSun1: { value: new THREE.Color() },
      uClAmb: { value: new THREE.Color() },
      uSun: { value: new THREE.Vector3(0, 1, 0) },
      uMoon: { value: new THREE.Vector3(0, 1, 0) },
      uSunDisc: { value: new THREE.Color() },
      uStars: { value: 0 },
      uNight: { value: 0 },
      uMoonUp: { value: 0 },
      uSky: { value: new THREE.Matrix3() },
      uSkyInv: { value: new THREE.Matrix3() },
      tMilky: { value: pic(milky, true) },
      tMoon: { value: pic(moon, false) },
      uT: { value: 0 },
      uPx: { value: 1 },
      uBelow: { value: new THREE.Color(0.36, 0.4, 0.42) },
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(800, 64, 32), new THREE.ShaderMaterial({ name: 'islandSky', side: THREE.BackSide, depthWrite: false, fog: false, uniforms: u, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG }));
    dome.frustumCulled = false;
    dome.renderOrder = -10;
    const g = new THREE.BufferGeometry(),
      N = stars.length / 6,
      pos = new Float32Array(N * 3),
      col = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      const o = i * 6,
        ra = ((stars[o] | (stars[o + 1] << 8)) / 65535) * Math.PI * 2,
        de = ((stars[o + 2] | (stars[o + 3] << 8)) / 65535 - 0.5) * Math.PI,
        mag = stars[o + 4] / 25 - 2;
      pos.set([Math.cos(de) * Math.cos(ra), Math.cos(de) * Math.sin(ra), Math.sin(de)], i * 3);
      col.set([...starColor(stars[o + 5] / 100 - 0.5), Math.pow(10, -0.4 * 0.78 * (mag - 2.6))], i * 4);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('star', new THREE.BufferAttribute(col, 4));
    const pts = new THREE.Points(g, new THREE.ShaderMaterial({ name: 'islandStars', transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, uniforms: u, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG }));
    pts.frustumCulled = false;
    pts.renderOrder = -9;
    this.stars = pts;
    this.group.name = 'sky';
    this.group.add(dome, pts);
    this.panorama = new THREE.WebGLRenderTarget(q.pano, q.pano / 2, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
    this.panorama.texture.mapping = THREE.EquirectangularReflectionMapping;
    const m = new THREE.ShaderMaterial({ name: 'islandPano', depthTest: false, depthWrite: false, uniforms: u, vertexShader: FLAT, fragmentShader: PANO });
    this.flat = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
    this.flat.frustumCulled = false;
    this.flatScene.add(this.flat);
    this.trash.push(dome.geometry, dome.material, g, pts.material, this.flat.geometry, m, t, this.panorama, this.pmrem, this.clouds);
  }
  private stars: THREE.Points;

  private paint(s: DayState, t: number) {
    const u = this.u,
      T = skyTable(),
      put = (v: THREE.Vector4, el: number, e: number, tint: readonly number[]) => {
        const [a, b, k] = sunLayer(el);
        v.set(a, b, k, e);
        const add = (t: readonly (readonly number[])[], out: THREE.Color) => {
          const [r, g, bl] = [0, 1, 2].map((c) => (t[a][c] * (1 - k) + t[b][c] * k) * e * tint[c]);
          out.r += r;
          out.g += g;
          out.b += bl;
        };
        add(T.horizon, this.horizon);
        add(T.ambient, this.ambient);
      };
    this.horizon.setRGB(0, 0, 0);
    this.ambient.setRGB(0, 0, 0);
    put(u.uAirSun.value as THREE.Vector4, s.sunEl, s.sky.sun, [1, 1, 1]);
    put(u.uAirMoon.value as THREE.Vector4, s.moonEl, s.stars > 0 ? s.sky.moon * s.stars : 0, [0.72, 0.92, 1.28]);
    u.uLamps.value = s.lamps;
    (u.uSun.value as THREE.Vector3).set(...s.sun);
    (u.uMoon.value as THREE.Vector3).set(...s.moon);
    const c = sunColor(Math.max(s.sunEl, 0.2)),
      disc = 30 * Math.min(1, Math.max(0, (s.sunEl + 1.2) / 2.5));
    (u.uSunDisc.value as THREE.Color).setRGB(c[0], c[1], c[2]).multiplyScalar(disc);
    u.uNight.value = s.stars;
    u.uStars.value = s.stars;
    u.uMoonUp.value = Math.min(1, Math.max(0, (s.moonEl + 0.5) / 3));
    const m = starMatrix(s.h);
    (u.uSkyInv.value as THREE.Matrix3).set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8]);
    (u.uSky.value as THREE.Matrix3).copy(u.uSkyInv.value as THREE.Matrix3).transpose();
    u.uT.value = t % 3600;
    u.uPx.value = Math.max(1, this.r.getPixelRatio());
    this.stars.visible = s.stars > 0.01;
    // Wolken stehen hoch: Sie sehen die Sonne noch, wenn sie unten schon weg ist, und glühen nach
    const hi = sunColor(Math.max(0.4, s.sunEl + 1.6)),
      sp = 1.12 * Math.min(1, Math.max(0, (s.sunEl + 5.5) / 6)) ** 1.5,
      mp = 0.06 * s.stars * Math.min(1, Math.max(0, s.moonEl / 10));
    const lit = (moon: boolean, out: THREE.Color) => (moon ? out.setRGB(0.62 * mp, 0.76 * mp, mp) : out.setRGB(hi[0] * sp, hi[1] * sp, hi[2] * sp));
    const [p, q] = this.clouds.shot;
    lit(p.moon, u.uClSun0.value as THREE.Color);
    lit(q.moon, u.uClSun1.value as THREE.Color);
    (u.uClAmb.value as THREE.Color).copy(this.ambient).multiplyScalar(0.36);
    u.tCl0.value = this.clouds.prev;
    u.tCl1.value = this.clouds.next;
    u.uClMix.value = this.clouds.mix;
    (u.uDrift.value as THREE.Vector4).set((t - p.t) * WIND[0], (t - p.t) * WIND[1], (t - q.t) * WIND[0], (t - q.t) * WIND[1]);
  }

  /** Einmal je Bild; `t` Weltzeit in Sekunden. Gibt an, ob Spiegelbild und Umgebungslicht neu sind */
  update(s: DayState, t: number, dt: number): boolean {
    const src = s.sunEl > -7 ? s.sun : s.moon,
      moon = src === s.moon,
      jump = !(Math.abs(((s.h - this.lastH + 36) % 24) - 12) <= 0.25);
    this.lastH = s.h;
    if (jump) this.clouds.fill(t, src, moon, s.clouds);
    else if (this.q.cycle < 1e6) this.clouds.tick(t, dt, src, moon, s.clouds);
    this.paint(s, t);
    if (!jump && t - this.lastPano < this.q.every) return false;
    this.lastPano = t;
    const r = this.r,
      keep = r.getRenderTarget(),
      tm = r.toneMapping;
    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(this.panorama);
    r.render(this.flatScene, this.flatCam);
    this.envRt = this.pmrem.fromEquirectangular(this.panorama.texture, this.envRt) as THREE.WebGLCubeRenderTarget;
    this.env = this.envRt.texture;
    this.envE = s.sky.sun + s.sky.moon;
    r.setRenderTarget(keep);
    r.toneMapping = tm;
    return true;
  }
  /** Himmelshelligkeit bei der letzten Aufnahme: damit bleibt das Umgebungslicht zwischen zwei Aufnahmen stufenlos */
  envE = 1;

  dispose() {
    this.group.removeFromParent();
    this.envRt?.dispose();
    for (const x of this.trash) x.dispose();
  }
}
