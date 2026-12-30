import * as THREE from 'three';
import { Pass } from 'postprocessing';
import { hash32, holeOpen, SMOKE, SMOKE_NX, SMOKE_NY, SMOKE_NZ, smokeFade, smokeFront, smokeLife, smokeTunnel, SmokeVolume, type CollisionWorld, type SmokeSnap, type ThemeId, type Vec3 } from '@strike/shared';

/**
 * Rauchwolken als echtes Volumen: Die Zellen kommen aus `SmokeVolume` (dieselbe Rechnung wie auf dem Server), hier
 * werden sie mit Strahlen abgetastet – halb aufgelöst, mit Sonne, Eigenschatten und feinem Rauschen am Rand – und
 * danach tiefenrichtig über das Bild gelegt. Dichte und Löcher sind auf allen Grafikstufen gleich, nur Auflösung und
 * Schrittweite ändern sich: Niemand kann über die Einstellungen durch Rauch sehen.
 */

const MAX_HOLES = SMOKE.maxHoles;
/** Wassernebel der Bewässerung: heller als Rauch, ein Hauch Grün vom Laub ringsum */
const MIST_TINT = new THREE.Color(1.22, 1.34, 1.27);

/** Umgebungslicht im Rauch und Anteil des Sonnenlichts je Map-Thema (lineare Farbwerte) */
const LIGHT: Record<ThemeId, { amb: [number, number, number]; sun: number }> = {
  ocean: { amb: [0.15, 0.17, 0.2], sun: 0.1 },
  desert: { amb: [0.34, 0.37, 0.42], sun: 0.1 },
  industrial: { amb: [0.29, 0.31, 0.34], sun: 0.1 },
  neon: { amb: [0.17, 0.175, 0.21], sun: 0.1 },
  arctic: { amb: [0.40, 0.44, 0.50], sun: 0.1 },
  garden: { amb: [0.33, 0.38, 0.38], sun: 0.1 },
  harbor: { amb: [0.36, 0.34, 0.36], sun: 0.1 },
  training: { amb: [0.32, 0.34, 0.38], sun: 0.1 },
  outbreak: { amb: [0.22, 0.18, 0.18], sun: 0.1 },
  ruins: { amb: [0.27, 0.29, 0.30], sun: 0.1 },
};

const vert = /* glsl */ `
out vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const frag = /* glsl */ `
precision highp sampler3D;
in vec3 vWorld;
out vec4 outColor;
uniform sampler3D tVol;
uniform sampler3D tNoise;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform vec3 boxMin, boxMax, origin, camDir, sunDir, sunCol, ambCol, fogCol;
uniform float camNear, camFar, edge, fade, time, stepLen, fogDensity;
uniform vec4 holeA[${MAX_HOLES}];
uniform vec4 holeB[${MAX_HOLES}];
uniform int holes;
const vec3 INV = vec3(${(1 / (SMOKE.cell * SMOKE_NX)).toFixed(8)}, ${(1 / (SMOKE.cell * SMOKE_NY)).toFixed(8)}, ${(1 / (SMOKE.cell * SMOKE_NZ)).toFixed(8)});
const vec3 HALF = vec3(${(0.5 / SMOKE_NX).toFixed(8)}, ${(0.5 / SMOKE_NY).toFixed(8)}, ${(0.5 / SMOKE_NZ).toFixed(8)});
float noise(vec3 p) {
  return texture(tNoise, p * 0.17 + vec3(time * 0.006, -time * 0.011, time * 0.004)).r * 0.62
       + texture(tNoise, p * 0.47 + vec3(-time * 0.013, -time * 0.02, time * 0.009)).r * 0.38;
}
float keep(vec3 p) {
  float k = 1.0;
  for (int i = 0; i < holes; i++) {
    vec3 a = holeA[i].xyz, d = holeB[i].xyz - a;
    float l2 = dot(d, d);
    float t = l2 > 0.0 ? clamp(dot(p - a, d) / l2, 0.0, 1.0) : 0.0;
    float r = holeA[i].w;
    k = min(k, 1.0 - holeB[i].w * (1.0 - smoothstep(r * ${SMOKE.holeSoft}, r, distance(a + d * t, p))));
  }
  return k;
}
void main() {
  vec3 dir = normalize(vWorld - cameraPosition);
  vec3 inv = 1.0 / dir;
  vec3 ta = (boxMin - cameraPosition) * inv, tb = (boxMax - cameraPosition) * inv;
  vec3 lo = min(ta, tb), hi = max(ta, tb);
  float t0 = max(max(lo.x, max(lo.y, lo.z)), 0.0);
  float t1 = min(hi.x, min(hi.y, hi.z));
  float z = texture(tDepth, gl_FragCoord.xy * texel).r;
  float viewZ = camNear * camFar / (camFar - z * (camFar - camNear));
  t1 = min(t1, z >= 0.999999 ? 1e6 : viewZ / dot(dir, camDir));
  if (t1 <= t0) discard;
  float len = t1 - t0;
  float n = clamp(ceil(len / stepLen), 1.0, 56.0);
  float ds = len / n;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float T = 1.0, first = -1.0;
  vec3 acc = vec3(0.0);
  // Vorwärtsstreuung: gegen die Sonne leuchten die Ränder
  float mu = dot(dir, sunDir);
  float phase = 0.75 + 0.45 * pow(max(mu, 0.0), 6.0) + 0.12 * mu * mu;
  for (float i = 0.0; i < n; i += 1.0) {
    float t = t0 + (i + jitter) * ds;
    vec3 p = cameraPosition + dir * t;
    vec2 s = texture(tVol, (p - origin) * INV + HALF).rg;
    if (s.r <= edge - 0.4) continue;
    float nz = noise(p);
    // Abtastort verwirbeln, sonst schimmert das 60-cm-Raster der Wolke durch
    s = texture(tVol, (p + (nz - 0.42) * vec3(0.72, 0.45, -0.72) - origin) * INV + HALF).rg;
    float d = smoothstep(edge - 0.32, edge + 0.02, s.r);
    if (d <= 0.004) continue;
    // Rauschen frisst nur den Rand an, innen bleibt es dicht
    d = smoothstep(nz * 0.62, nz * 0.62 + 0.3, d) * fade;
    if (holes > 0) d *= keep(p);
    if (d <= 0.004) continue;
    float a = 1.0 - exp(-${SMOKE.sigma.toFixed(2)} * d * ds);
    // kleine Schattierung aus dem Rauschen Richtung Sonne
    float relief = clamp(1.0 + (noise(p + sunDir * 0.45) - nz) * -3.0, 0.38, 1.6);
    float low = clamp((p.y - boxMin.y) / (boxMax.y - boxMin.y), 0.0, 1.0);
    vec3 col = sunCol * (s.g * phase * relief) + ambCol * mix(0.62, 1.05, low) * mix(0.82, 1.12, nz) * mix(1.0, relief, 0.35);
    if (first < 0.0) first = t;
    acc += T * a * col;
    T *= 1.0 - a;
    if (T < 0.012) { acc /= 1.0 - T; T = 0.0; break; }
  }
  float alpha = 1.0 - T;
  if (alpha <= 0.002) discard;
  float f = first * fogDensity;
  acc = mix(acc, fogCol * alpha, 1.0 - exp(-f * f));
  outColor = vec4(acc, alpha);
}`;

const quadVert = /* glsl */ `
out vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

/** Hochrechnen auf volle Auflösung: nur Nachbarn mit ähnlicher Tiefe zählen, damit Kanten von Figuren scharf bleiben */
const quadFrag = /* glsl */ `
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tSmoke;
uniform sampler2D tDepth;
uniform vec2 low;
uniform float camNear, camFar;
float lin(vec2 uv) { float z = texture(tDepth, uv).r; return camNear * camFar / (camFar - z * (camFar - camNear)); }
void main() {
  vec2 p = vUv * low - 0.5;
  vec2 b = floor(p), f = p - b;
  float z = lin(vUv);
  vec4 sum = vec4(0.0);
  float ws = 0.0;
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    vec2 o = vec2(float(x), float(y));
    vec2 uv = (b + o + 0.5) / low;
    vec2 w2 = mix(1.0 - f, f, o);
    float w = (w2.x * w2.y + 0.02) / (0.03 + abs(lin(uv) - z) / max(z, 0.5));
    sum += texture(tSmoke, uv) * w;
    ws += w;
  }
  outColor = sum / ws;
}`;

/** Kachelbares Wolkenrauschen (umgekehrtes Worley, zwei Größen) */
function cloudNoise(size = 32): THREE.Data3DTexture {
  const layer = (n: number, seed: number) => {
    const pts: [number, number, number][] = [];
    for (let i = 0; i < n * n * n; i++) pts.push([(hash32(i, seed, 1) % 1000) / 1000, (hash32(i, seed, 2) % 1000) / 1000, (hash32(i, seed, 3) % 1000) / 1000]);
    return (x: number, y: number, z: number) => {
      const fx = (x / size) * n,
        fy = (y / size) * n,
        fz = (z / size) * n;
      const ix = Math.floor(fx),
        iy = Math.floor(fy),
        iz = Math.floor(fz);
      let best = 9;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (let c = -1; c <= 1; c++) {
            const q = pts[((ix + a + n) % n) + ((iy + b + n) % n) * n + ((iz + c + n) % n) * n * n];
            const dx = ix + a + q[0] - fx,
              dy = iy + b + q[1] - fy,
              dz = iz + c + q[2] - fz;
            best = Math.min(best, dx * dx + dy * dy + dz * dz);
          }
      return Math.min(1, Math.sqrt(best));
    };
  };
  const big = layer(4, 11),
    small = layer(8, 23);
  const data = new Uint8Array(size * size * size);
  for (let z = 0, i = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data[i++] = Math.round(255 * Math.min(1, big(x, y, z) * 0.7 + small(x, y, z) * 0.4));
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RedFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

interface Cloud {
  id: number;
  vol: SmokeVolume;
  data: Uint8Array;
  tex: THREE.Data3DTexture;
  mesh: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>;
  born: number;
  until: number;
  seen: number;
  /** nächste Zelle, deren Licht noch zu rechnen ist */
  lit: number;
}

export class SmokeClouds {
  readonly clouds = new Map<number, Cloud>();
  readonly scene = new THREE.Scene();
  private readonly geo = new THREE.BoxGeometry(1, 1, 1);
  private readonly noiseTex = cloudNoise();
  private readonly sun = new THREE.Vector3(0, 1, 0);
  private readonly sunCol = new THREE.Color(1, 1, 1);
  private readonly amb = new THREE.Color(0.4, 0.4, 0.4);
  private readonly fog = { color: new THREE.Color(0.7, 0.7, 0.7), density: 0 };

  /** Helligkeit an einer Stelle im Verhältnis zum Freien und Farbton des Lichts dort (`tint`, Helligkeit 1); ohne Volumen null */
  lightAt: ((p: Vec3, tint: THREE.Color) => number) | null = null;

  /** Licht der Map: Sonne (Richtung zur Sonne, Lichtfarbe × Stärke) und Dunst */
  setLight(theme: ThemeId, sunDir: THREE.Vector3, sun: THREE.DirectionalLight | null, fog: THREE.Scene['fog']) {
    const L = LIGHT[theme];
    this.sun.copy(sunDir).normalize();
    this.sunCol.setRGB(0, 0, 0);
    if (sun) this.sunCol.copy(sun.color).multiplyScalar(sun.intensity * L.sun);
    this.amb.setRGB(...L.amb);
    if (fog instanceof THREE.FogExp2) {
      this.fog.color.copy(fog.color);
      this.fog.density = fog.density;
    }
  }

  get active() {
    return this.clouds.size > 0;
  }

  sync(list: readonly SmokeSnap[] | undefined, now: number, world: CollisionWorld | null) {
    for (const [id, x, y, z, left, mist] of list ?? []) {
      let c = this.clouds.get(id);
      if (!c) {
        if (!world) continue;
        c = this.make(id, new SmokeVolume(world, { x, y, z }), now - (smokeLife(mist) - left), !!mist);
        this.clouds.set(id, c);
      }
      c.until = now + left;
      c.seen = now;
    }
    for (const [id, c] of this.clouds) if (now - c.seen > 0.5) this.remove(id, c);
  }

  /**
   * Musterwolke, die nie gezeichnet wird: Mit ihr wird der Shader im Ladebildschirm übersetzt. Sie bleibt bis zum Ende der
   * Map bestehen – three.js verwirft einen Shader, sobald das letzte Material damit freigegeben ist, und müsste ihn sonst
   * bei jeder einzelnen Rauchgranate neu übersetzen.
   */
  private pattern: Cloud | null = null;
  readonly patternScene = new THREE.Scene();

  warm(world: CollisionWorld, p: Vec3, now: number) {
    this.pattern = this.make(-1, new SmokeVolume(world, { x: p.x, y: p.y + 0.1, z: p.z }), now);
    this.patternScene.add(this.pattern.mesh);
  }

  precompile(r: THREE.WebGLRenderer, camera: THREE.Camera) {
    r.initTexture(this.noiseTex);
    return r.compileAsync(this.patternScene, camera);
  }

  /** Splittergranate bei `p` */
  blast(p: Vec3, now: number) {
    for (const c of this.clouds.values()) c.vol.blast(p, now);
  }

  /** Schuss von `o` zu den Endpunkten `ends` */
  shot(o: Vec3, ends: readonly (readonly [number, number, number])[], def: { category: string }, now: number) {
    if (!this.clouds.size) return;
    const r = smokeTunnel(def);
    for (const c of this.clouds.values()) for (const [x, y, z] of ends) c.vol.shot(o, { x, y, z }, r, now);
  }

  /** Grundlicht der Wolke: draußen die Farbe des Themas, in Räumen dunkler und in der Farbe der Lampen */
  private ambientAt(p: Vec3): THREE.Color {
    const c = this.amb.clone();
    const tint = new THREE.Color();
    const level = this.lightAt?.({ x: p.x, y: p.y + 1, z: p.z }, tint);
    if (level === undefined) return c;
    const y = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
    return c.lerp(tint.multiplyScalar(y), 0.6).multiplyScalar(Math.min(1.15, 0.3 + 0.7 * level));
  }

  private make(id: number, vol: SmokeVolume, born: number, mist = false): Cloud {
    const data = new Uint8Array(vol.grid.length * 2);
    for (let i = 0; i < vol.grid.length; i++) {
      data[i * 2] = vol.grid[i];
      data[i * 2 + 1] = 160;
    }
    const tex = new THREE.Data3DTexture(data, SMOKE_NX, SMOKE_NY, SMOKE_NZ);
    tex.format = THREE.RGFormat;
    tex.type = THREE.UnsignedByteType;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    const min = new THREE.Vector3(vol.min.x, vol.min.y, vol.min.z),
      max = new THREE.Vector3(vol.max.x, vol.max.y, vol.max.z);
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: vert,
      fragmentShader: frag,
      // Rückseiten zeichnen: funktioniert auch, wenn die Kamera im Rauch steht
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        tVol: { value: tex },
        tNoise: { value: this.noiseTex },
        tDepth: { value: null },
        texel: { value: new THREE.Vector2(1, 1) },
        boxMin: { value: min },
        boxMax: { value: max },
        origin: { value: new THREE.Vector3(vol.origin.x, vol.origin.y, vol.origin.z) },
        camDir: { value: new THREE.Vector3() },
        camNear: { value: 0.1 },
        camFar: { value: 100 },
        sunDir: { value: this.sun },
        sunCol: { value: this.sunCol },
        ambCol: { value: mist ? this.ambientAt(vol.origin).multiply(MIST_TINT) : this.ambientAt(vol.origin) },
        fogCol: { value: this.fog.color },
        fogDensity: { value: 0 },
        edge: { value: 1 },
        fade: { value: 1 },
        time: { value: 0 },
        stepLen: { value: 0.25 },
        holeA: { value: Array.from({ length: MAX_HOLES }, () => new THREE.Vector4()) },
        holeB: { value: Array.from({ length: MAX_HOLES }, () => new THREE.Vector4()) },
        holes: { value: 0 },
      },
    });
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.position.copy(min).add(max).multiplyScalar(0.5);
    mesh.scale.copy(max).sub(min);
    mesh.updateMatrixWorld();
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = true;
    this.scene.add(mesh);
    return { id, vol, data, tex, mesh, born, until: born + smokeLife(mist), seen: born, lit: 0 };
  }

  /** Sonnenlicht je Zelle: verdeckt durch Häuser und durch den Rauch selbst. Stückweise, damit kein Bild stockt. */
  private light(c: Cloud, world: CollisionWorld | null, budget: number) {
    const g = c.vol.grid,
      XY = SMOKE_NX * SMOKE_NY,
      s = this.sun;
    const m = Math.max(Math.abs(s.x), Math.abs(s.y), Math.abs(s.z), 1e-3);
    const sx = s.x / m,
      sy = s.y / m,
      sz = s.z / m,
      seg = SMOKE.cell / m;
    let n = 0;
    for (; c.lit < g.length && n < budget; c.lit++) {
      const q = c.lit;
      if (!g[q]) continue;
      n++;
      const i = q % SMOKE_NX,
        j = Math.floor(q / SMOKE_NX) % SMOKE_NY,
        k = Math.floor(q / XY);
      let depth = 0;
      for (let t = 1; t < 12; t++) {
        const x = Math.round(i + sx * t),
          y = Math.round(j + sy * t),
          z = Math.round(k + sz * t);
        if (x < 0 || y < 0 || z < 0 || x >= SMOKE_NX || y >= SMOKE_NY || z >= SMOKE_NZ) break;
        if (g[x + y * SMOKE_NX + z * XY]) depth += seg;
      }
      const o = c.vol.origin;
      const p = { x: o.x + i * SMOKE.cell, y: o.y + j * SMOKE.cell, z: o.z + k * SMOKE.cell };
      const sunny = !world || world.lineOfSight(p, { x: p.x + s.x * 70, y: p.y + s.y * 70, z: p.z + s.z * 70 });
      c.data[q * 2 + 1] = sunny ? Math.round(255 * (0.12 + 0.88 * Math.exp(-0.55 * depth))) : 0;
    }
    if (c.lit < g.length) return;
    // leere Nachbarn übernehmen das Licht, sonst zieht die Filterung einen falschen Rand hinein
    const src = c.data.slice();
    for (let q = 0; q < g.length; q++) {
      if (g[q]) continue;
      let sum = 0,
        cnt = 0;
      for (const d of [1, -1, SMOKE_NX, -SMOKE_NX, XY, -XY]) {
        const r = q + d;
        if (r >= 0 && r < g.length && g[r]) {
          sum += src[r * 2 + 1];
          cnt++;
        }
      }
      c.data[q * 2 + 1] = cnt ? sum / cnt : 160;
    }
    c.tex.needsUpdate = true;
  }

  update(now: number, world: CollisionWorld | null) {
    for (const c of this.clouds.values()) {
      if (c.lit < c.vol.grid.length) this.light(c, world, 140);
      c.vol.prune(now);
      const u = c.mesh.material.uniforms;
      u.time.value = now % 1000;
      u.edge.value = 1 - 0.5 * smokeFront(now - c.born);
      u.fade.value = smokeFade(c.until - now);
      c.mesh.visible = u.fade.value > 0.002;
      let n = 0;
      for (const h of c.vol.holes) {
        const open = holeOpen(h, now);
        if (open <= 0 || n >= MAX_HOLES) continue;
        (u.holeA.value as THREE.Vector4[])[n].set(h.a.x, h.a.y, h.a.z, h.r);
        (u.holeB.value as THREE.Vector4[])[n].set(h.b.x, h.b.y, h.b.z, open);
        n++;
      }
      u.holes.value = n;
    }
  }

  /** Vor dem Zeichnen: Kamera, Tiefe und Schrittweite */
  prepare(camera: THREE.PerspectiveCamera, depth: THREE.Texture, w: number, h: number, stepLen: number) {
    const dir = camera.getWorldDirection(new THREE.Vector3());
    for (const c of this.clouds.values()) {
      const u = c.mesh.material.uniforms;
      u.tDepth.value = depth;
      u.texel.value.set(1 / w, 1 / h);
      u.camDir.value.copy(dir);
      u.camNear.value = camera.near;
      u.camFar.value = camera.far;
      u.stepLen.value = stepLen;
      u.fogDensity.value = this.fog.density;
    }
  }

  private remove(id: number, c: Cloud) {
    c.mesh.removeFromParent();
    c.mesh.material.dispose();
    c.tex.dispose();
    this.clouds.delete(id);
  }

  clear() {
    for (const [id, c] of this.clouds) this.remove(id, c);
  }

  dispose() {
    this.clear();
    if (this.pattern) this.remove(-1, this.pattern);
    this.pattern = null;
    this.geo.dispose();
    this.noiseTex.dispose();
  }
}

/** Zeichnet die Wolken klein und legt sie über das Bild (nach dem Umgebungsschatten, vor der Waffe in der Hand). */
export class SmokePass extends Pass {
  clouds: SmokeClouds | null = null;
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  private readonly quad: THREE.ShaderMaterial;
  private readonly factor: number;
  private readonly stepLen: number;

  constructor(
    private readonly depth: THREE.Texture,
    private readonly view: THREE.PerspectiveCamera,
    quality: 'low' | 'medium' | 'high',
  ) {
    super('SmokePass');
    this.needsSwap = false;
    this.factor = quality === 'high' ? 0.6 : quality === 'medium' ? 0.5 : 0.36;
    this.stepLen = quality === 'high' ? 0.17 : quality === 'medium' ? 0.23 : 0.3;
    this.quad = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: quadVert,
      fragmentShader: quadFrag,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
      uniforms: { tSmoke: { value: this.target.texture }, tDepth: { value: depth }, low: { value: new THREE.Vector2(1, 1) }, camNear: { value: 0.1 }, camFar: { value: 100 } },
    });
    this.fullscreenMaterial = this.quad;
  }

  /** Shader der Wolken und des Überlagerns vorab übersetzen */
  precompile(r: THREE.WebGLRenderer) {
    return Promise.all([this.clouds?.precompile(r, this.view), r.compileAsync(this.scene, this.camera)]);
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget) {
    const c = this.clouds;
    if (!c?.active) return;
    const { width: w, height: h } = this.target;
    c.prepare(this.view, this.depth, w, h, this.stepLen);
    const auto = renderer.autoClear,
      alpha = renderer.getClearAlpha(),
      shadows = renderer.shadowMap.autoUpdate;
    const col = renderer.getClearColor(new THREE.Color());
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    renderer.clear(true, false, false);
    renderer.render(c.scene, this.view);
    this.quad.uniforms.low.value.set(w, h);
    this.quad.uniforms.camNear.value = this.view.near;
    this.quad.uniforms.camFar.value = this.view.far;
    renderer.setRenderTarget(this.renderToScreen ? null : inputBuffer);
    renderer.render(this.scene, this.camera);
    renderer.setClearColor(col, alpha);
    renderer.autoClear = auto;
    renderer.shadowMap.autoUpdate = shadows;
  }

  override setSize(width: number, height: number) {
    this.target.setSize(Math.max(1, Math.round(width * this.factor)), Math.max(1, Math.round(height * this.factor)));
  }

  override dispose() {
    super.dispose();
    this.target.dispose();
    this.quad.dispose();
  }
}
