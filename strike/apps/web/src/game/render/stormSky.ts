import * as THREE from 'three';
import type { ThemeDef } from './themes';
import { AMBIENT_TIME } from './ambient';
import { FLASH_U } from './stormFlash';

/**
 * Himmel der Sturmnacht: eine tief hängende, ziehende Wolkendecke, gerechnet statt fotografiert, damit sie sich bewegt,
 * vom Blitz von innen aufleuchtet und über der Gasfackel orange glüht. Ein Standbild davon (ohne Blitz) spiegelt sich im
 * Meer und liefert das Umgebungslicht.
 */

const N = 256;
let cloudTex: THREE.DataTexture | null = null;
/** Zwei kachelbare Wolkenfelder (r: weich, g: zerrissen) aus Wertrauschen mit umlaufendem Gitter */
export function cloudNoise(): THREE.DataTexture {
  if (cloudTex) return cloudTex;
  const rnd = (x: number, y: number, k: number) => {
    let h = (x * 374761393 + y * 668265263 + k * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const value = (x: number, y: number, cells: number, k: number) => {
    const u = (x / N) * cells,
      v = (y / N) * cells,
      i = Math.floor(u),
      j = Math.floor(v),
      s = (t: number) => t * t * t * (t * (t * 6 - 15) + 10),
      fu = s(u - i),
      fv = s(v - j),
      g = (a: number, b: number) => rnd(a % cells, b % cells, k);
    return (g(i, j) * (1 - fu) + g(i + 1, j) * fu) * (1 - fv) + (g(i, j + 1) * (1 - fu) + g(i + 1, j + 1) * fu) * fv;
  };
  const px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let a = 0,
        b = 0,
        w = 0;
      for (let o = 0, amp = 1, c = 4; o < 6; o++, amp *= 0.54, c *= 2) {
        a += amp * value(x, y, c, o);
        b += amp * (1 - Math.abs(2 * value(x, y, c, o + 11) - 1));
        w += amp;
      }
      const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
      px.set([c((a / w - 0.5) * 1.9 + 0.5), c((b / w - 0.62) * 1.9 + 0.5), 0, 255], (y * N + x) * 4);
    }
  const t = new THREE.DataTexture(px, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return (cloudTex = t);
}

export const STORM_SKY_GLSL = /* glsl */ `
uniform sampler2D tCloud;
uniform vec4 uFlash;
uniform vec3 uFlare; // Richtung zur Gasfackel
uniform vec3 uTopC, uLowC;
vec3 stormSky(vec3 d, float t) {
  float h = max(d.y, 0.0);
  vec2 p = d.xz / (h + 0.17);
  vec2 wind = vec2(0.86, 0.51) * t;
  float a = texture2D(tCloud, p * 0.043 + wind * 0.0021).r;
  float b = texture2D(tCloud, p * 0.117 + wind * 0.0056 + a * 0.10).g;
  float c = texture2D(tCloud, p * 0.31 + wind * 0.0105 + b * 0.05).r;
  float m = a * 0.52 + b * 0.31 + c * 0.17;
  // Beleuchtung von der Fackel: Vergleich mit der Dichte ein Stück weiter zur Flamme hin
  vec2 toF = normalize(uFlare.xz);
  float a2 = texture2D(tCloud, (p + toF * 0.55) * 0.043 + wind * 0.0021).r;
  float b2 = texture2D(tCloud, (p + toF * 0.2) * 0.117 + wind * 0.0056 + a * 0.10).g;
  float rim = clamp((a - a2) * 2.6 + (b - b2) * 1.5, -1.0, 1.0);
  float thick = smoothstep(0.3, 0.72, m);
  float far = exp(-h * 5.5);
  vec3 col = mix(uLowC * 1.05, uTopC, smoothstep(0.0, 0.5, h)) * mix(1.75, 0.55, thick);
  col *= 1.0 + 0.35 * rim;
  // Lichthof der Fackel in den Wolken
  float g = max(dot(d, uFlare), 0.0);
  col += vec3(1.0, 0.42, 0.13) * (0.035 * pow(g, 3.0) + 0.16 * pow(g, 14.0)) * (0.45 + 0.75 * thick + 0.5 * rim);
  // Blitz: hell um den Einschlag, schwach in der ganzen Decke
  float f = max(dot(normalize(vec3(d.x, max(d.y, 0.02), d.z)), uFlash.xyz), 0.0);
  col += vec3(0.62, 0.74, 1.0) * uFlash.w * (0.10 + 0.5 * pow(f, 5.0) + 2.4 * pow(f, 40.0)) * mix(1.35, 0.3, smoothstep(0.35, 0.75, m + 0.14 * rim));
  // Regenschleier und Gischt über dem Horizont
  float veil = texture2D(tCloud, vec2(atan(d.z, d.x) * 1.9 + t * 0.006, h * 0.35)).r;
  col = mix(col, uLowC * (0.8 + 0.5 * veil) * (1.0 + 3.0 * uFlash.w * (0.3 + f)), far * 0.85);
  return col;
}`;

function skyMaterial(theme: ThemeDef, flare: THREE.Vector3, live: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      tCloud: { value: cloudNoise() },
      uFlash: live ? FLASH_U : { value: { x: 0, y: 1, z: 0, w: 0 } },
      uFlare: { value: flare.clone().normalize() },
      uTopC: { value: new THREE.Color(theme.skyTop) },
      uLowC: { value: new THREE.Color(theme.skyHorizon) },
      uT: live ? AMBIENT_TIME : { value: 0 },
    },
    vertexShader: /* glsl */ `varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `varying vec3 vDir; uniform float uT; ${STORM_SKY_GLSL}
void main() {
  gl_FragColor = vec4(stormSky(normalize(vDir), uT), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

/** Sichtbarer Himmel (heißt „sky“ wie alle anderen, wird mit der Karte entfernt) */
export function createStormSky(theme: ThemeDef, flare: THREE.Vector3): THREE.Mesh {
  const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 48, 24), skyMaterial(theme, flare, true));
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.name = 'sky';
  return sky;
}

/** Standbild: Rundumbild mit Unschärfestufen für die Spiegelung im Meer und gefiltertes Umgebungslicht */
export function bakeStormSky(renderer: THREE.WebGLRenderer, theme: ThemeDef, flare: THREE.Vector3): { env: THREE.Texture; panorama: THREE.WebGLRenderTarget } {
  const scene = new THREE.Scene(),
    sky = new THREE.Mesh(new THREE.SphereGeometry(80, 48, 24), skyMaterial(theme, flare, false));
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer),
    env = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  const panorama = new THREE.WebGLRenderTarget(1024, 512, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
  const src = sky.material as THREE.ShaderMaterial;
  const flat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: src.uniforms,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `varying vec2 vUv; ${STORM_SKY_GLSL}
void main() {
  float a = (vUv.x - 0.5) * 6.2831853, e = (vUv.y - 0.5) * 3.14159265;
  gl_FragColor = vec4(stormSky(vec3(cos(e) * cos(a), sin(e), cos(e) * sin(a)), 0.0), 1.0);
}`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), flat),
    s2 = new THREE.Scene();
  quad.frustumCulled = false;
  s2.add(quad);
  const keep = renderer.getRenderTarget(),
    tm = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(panorama);
  renderer.render(s2, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
  renderer.setRenderTarget(keep);
  renderer.toneMapping = tm;
  for (const m of [sky, quad]) (m.geometry.dispose(), (m.material as THREE.Material).dispose());
  return { env, panorama };
}
