import * as THREE from 'three';
import { SWELL, type MapDef } from '@strike/shared';
import { AMBIENT_TIME } from './ambient';
import { FLASH_U } from './stormFlash';
import { HAZE_GLSL, waveTexture, type HazeUniforms } from './sea';
import { cloudNoise } from './stormSky';

/**
 * Sturmsee rund um die Bohrinsel. Die großen Wellen verformen das Netz (dieselben vier Wellen wie `swellAt` in der
 * Simulation), feine kommen aus der kachelbaren Neigungskarte. Unter und auf der Insel ist das Wasser ruhiger, damit keine
 * Welle durch das Deck schlägt; der Stand steigt von Welle zu Welle, am Ende steht das Deck unter Wasser und man sieht
 * durch die flache Schicht hindurch auf den Boden.
 */

const f = (v: number) => v.toFixed(4);
/** Höhe und Neigung der großen Wellen, am Kamm nach vorn gezogen (Gerstner) */
const SWELL_GLSL = /* glsl */ `
void swell(vec2 p, float t, float k, out vec3 off, out vec2 slope) {
  off = vec3(0.0); slope = vec2(0.0);
  float ph;
${SWELL.map(([dx, dz, L, h, v]) => {
  const w = (Math.PI * 2) / L;
  return `  ph = dot(p, vec2(${f(dx)}, ${f(dz)})) * ${f(w)} - t * ${f(v * w)};
  off += vec3(${f(-dx)} * cos(ph) * ${f(h * 0.75)}, ${f(h)} * sin(ph), ${f(-dz)} * cos(ph) * ${f(h * 0.75)}) * k;
  slope += vec2(${f(dx)}, ${f(dz)}) * cos(ph) * ${f(h * w)} * k;`;
}).join('\n')}
}`;

const VERT = /* glsl */ `
uniform float uT, uCalm;
uniform vec4 uDeck; // x0, z0, x1, z1
varying vec3 vW;
varying vec2 vP, vSlope;
varying float vOut, vHigh;
${SWELL_GLSL}
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec2 q = max(max(uDeck.xy - w.xz, w.xz - uDeck.zw), vec2(0.0));
  float d = length(q);
  vOut = smoothstep(0.0, 24.0, d);
  float k = mix(uCalm, 1.0, vOut) * (1.0 - smoothstep(420.0, 900.0, length(w.xz)));
  vec3 off; vec2 s;
  swell(w.xz, uT, k, off, s);
  off.xz *= vOut;
  vP = w.xz;
  vSlope = s;
  vHigh = off.y;
  w.xyz += off;
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
${HAZE_GLSL}
uniform float uT, uFlood;
uniform sampler2D tWave, tFoam;
uniform vec4 uFlash;
uniform vec4 uLegs[4]; // x, z, Halbmesser
uniform vec3 uFlareAt, uFlareCol, uDeep, uCrest;
varying vec3 vW;
varying vec2 vP, vSlope;
varying float vOut, vHigh;
#define PI 3.14159265
vec4 wave(vec2 p, float scale, vec2 drift) { return texture2D(tWave, p / scale + drift * uT); }

// Glanz einer Lichtquelle: Verteilung der Wellenneigungen
float glint(vec3 v, vec3 l, vec2 slope, float s2) {
  vec3 h = normalize(v + l);
  vec2 d2 = h.xz / max(h.y, 1e-3) + slope;
  float pd = exp(-dot(d2, d2) / (2.0 * s2)) / (2.0 * PI * s2);
  float F = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(h, v)), 5.0);
  return min(9.0, F * pd / (4.0 * pow(max(h.y, 0.08), 4.0) * max(0.22, v.y)));
}

void main() {
  vec3 toEye = cameraPosition - vW;
  float dist = length(toEye);
  vec3 v = toEye / dist;
  vec2 p = vP;
  vec2 q = mat2(0.8, 0.6, -0.6, 0.8) * p, r = mat2(0.36, -0.93, 0.93, 0.36) * p;
  vec4 a = wave(p, 31.0, vec2(-0.045, -0.028)), b = wave(q, 11.0, vec2(-0.09, 0.02)), c = wave(r, 4.1, vec2(0.13, -0.08)), e = wave(q.yx, 1.35, vec2(-0.23, 0.17));
  float rough = mix(0.32, 1.0, vOut);
  vec4 amp = vec4(0.13, 0.17, 0.15, 0.085) * rough;
  vec2 sb = mat2(0.8, -0.6, 0.6, 0.8) * b.xy, sc = mat2(0.36, 0.93, -0.93, 0.36) * c.xy, se = mat2(0.8, -0.6, 0.6, 0.8) * e.yx;
  vec2 slope = vSlope + a.xy * amp.x + sb * amp.y + sc * amp.z + se * amp.w;
  vec4 lost = max(vec4(0.0), vec4(a.a - dot(a.xy, a.xy) * 0.5, b.a - dot(b.xy, b.xy) * 0.5, c.a - dot(c.xy, c.xy) * 0.5, e.a - dot(e.xy, e.xy) * 0.5));
  float var = dot(lost, amp * amp) + 0.0007;
  float sig = sqrt(var);
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float nv = max(0.002, dot(n, v));
  float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0 * exp(-2.69 * sig)) / (1.0 + 22.7 * pow(sig, 1.5));

  vec3 R = reflect(-v, n);
  R.y = abs(R.y) + sig * 0.9;
  R = normalize(R);
  vec3 refl = skyAt(R, clamp(log2(1.0 + sig * 60.0) + 1.0, 1.0, 6.0));
  float fl = max(dot(R, uFlash.xyz), 0.0);
  refl += vec3(0.62, 0.74, 1.0) * uFlash.w * (0.12 + 0.55 * pow(fl, 4.0));

  // Wasserkörper: fast schwarz im Tal, flaschengrün durchscheinend am Kamm
  float high = clamp(vHigh * 0.24 + 0.5 + a.b * 0.12, 0.0, 1.0);
  vec3 toF = uFlareAt - vW;
  float fd = length(toF);
  vec3 lf = toF / fd;
  float glowF = 1.0 / (1.0 + fd * fd * 0.00055);
  vec3 body = mix(uDeep, uCrest, pow(high, 2.4) * 0.8);
  body *= 0.62 + 0.5 * uFlareCol * glowF * max(0.0, dot(n, lf)) + vec3(0.7, 0.85, 1.0) * uFlash.w * 2.2 * max(0.15, dot(n, uFlash.xyz));
  vec3 col = mix(body, refl, F);
  col += uFlareCol * glint(v, lf, slope, max(var, 0.004)) * 0.42 * (0.25 + glowF);
  col += vec3(0.7, 0.82, 1.0) * uFlash.w * glint(v, uFlash.xyz, slope, max(var, 0.006)) * 0.55;

  // Schaum: Kämme, vom Wind lang gezogene Streifen, Wirbel an den Säulen, Saum an der Bordwand
  vec2 wd = vec2(0.86, 0.51), along = vec2(dot(p, wd), dot(p, vec2(-wd.y, wd.x)));
  // Spitzenmuster aus dem zerrissenen Wolkenfeld in zwei gegeneinander verdrehten Maßstäben
  vec2 fp = q + slope * 0.6;
  float f1 = texture2D(tFoam, fp / 19.0 + vec2(uT * 0.010, -uT * 0.006)).g, f2 = texture2D(tFoam, r / 6.3 - vec2(uT * 0.017, uT * 0.004)).g, f3 = texture2D(tFoam, fp.yx / 1.9 + f1 * 0.2).g;
  float fine = (f1 * 0.45 + f2 * 0.35 + f3 * 0.2) * 2.0 - 1.0;
  float lace = smoothstep(-0.25, 0.55, fine);
  float crest = smoothstep(1.25, 2.6, vHigh + a.b * 0.8 + b.b * 0.55) * vOut;
  float streak = smoothstep(0.52, 0.86, texture2D(tFoam, vec2(along.x / 210.0 - uT * 0.006, along.y / 26.0)).g + a.b * 0.05) * vOut * 0.5;
  float legs = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 dl = p - uLegs[i].xy;
    float ld = length(dl) - uLegs[i].z, lee = max(0.0, dot(normalize(dl), wd));
    legs = max(legs, smoothstep(2.4 + lee * 9.0, 0.0, ld + fine * 0.9) * mix(1.0, smoothstep(0.0, 0.4, lee), step(2.2, ld)));
  }
  float foam = clamp(crest * (0.35 + 0.9 * lace) + streak * lace + legs * (0.3 + 0.75 * lace), 0.0, 1.0) * exp(-dist * 0.0018);
  foam *= mix(1.0, 0.22, uFlood * (1.0 - vOut));
  vec3 white = vec3(0.115, 0.13, 0.14) + uFlareCol * glowF * (0.09 + 0.16 * max(0.0, dot(n, lf))) + vec3(0.7, 0.82, 1.0) * uFlash.w * 0.9;
  col = mix(col, white, foam * 0.92);

  col = haze(col, toEye, dist) + vec3(0.6, 0.72, 1.0) * uFlash.w * 0.05 * (1.0 - exp(-dist * uHaze));
  // Auf dem überspülten Deck ist das Wasser knietief: Man sieht den Boden
  float clear = uFlood * (1.0 - smoothstep(0.0, 0.12, vOut));
  float alpha = mix(1.0, clamp(0.55 + F * 0.6 + foam * 0.4, 0.0, 1.0), clear);
  gl_FragColor = vec4(col * alpha, alpha);
}`;

export class StormSea {
  readonly mesh: THREE.Mesh;
  /** Meeresspiegel (weich nachgeführt) */
  level: number;
  private want: number;
  private mat: THREE.ShaderMaterial;
  private wave: THREE.DataTexture;
  private decks: number[];

  constructor(map: MapDef, o: { haze: HazeUniforms; flare: THREE.Vector3; flareCol: THREE.Color }) {
    const rig = map.rig!;
    this.level = this.want = rig.sea;
    this.wave = waveTexture();
    const legs = rig.pieces.filter((p) => p.kind === 'legs').map((p) => new THREE.Vector4(p.pos.x, p.pos.z, 2.55, 0));
    const slab = rig.pieces.filter((p) => p.kind === 'underdeck');
    const box = new THREE.Box2();
    for (const p of slab) (box.expandByPoint(new THREE.Vector2(p.pos.x - p.size!.x / 2, p.pos.z - p.size!.z / 2)), box.expandByPoint(new THREE.Vector2(p.pos.x + p.size!.x / 2, p.pos.z + p.size!.z / 2)));
    this.decks = [-5, 0];
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      // Der Alphawert über 1 meldet der zeitlichen Kantenglättung Bewegung (blending.ts)
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: {
        uT: AMBIENT_TIME,
        uFlash: FLASH_U,
        tWave: { value: this.wave },
        tFoam: { value: cloudNoise() },
        ...o.haze,
        uCalm: { value: 0.5 },
        uFlood: { value: 0 },
        uDeck: { value: new THREE.Vector4(box.min.x - 1, box.min.y - 1, box.max.x + 1, box.max.y + 1) },
        uLegs: { value: [0, 1, 2, 3].map((i) => legs[i] ?? new THREE.Vector4(1e5, 1e5, 1, 0)) },
        uFlareAt: { value: o.flare.clone() },
        uFlareCol: { value: o.flareCol.clone() },
        uDeep: { value: new THREE.Color(0x030709) },
        uCrest: { value: new THREE.Color(0x10302f) },
      },
    });
    // Ringe um die Mitte der Insel: innen eng genug für die kurzen Wellen
    const R = 1500,
      rings = 150,
      seg = 220,
      pos: number[] = [],
      idx: number[] = [];
    for (let i = 0; i <= rings; i++) {
      const r = R * (0.045 * (i / rings) + 0.955 * Math.pow(i / rings, 3.1));
      for (let j = 0; j < seg; j++) pos.push(Math.cos((j / seg) * Math.PI * 2) * r, 0, Math.sin((j / seg) * Math.PI * 2) * r);
    }
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < seg; j++) {
        const a = i * seg + j,
          b = i * seg + ((j + 1) % seg);
        idx.push(a, b, a + seg, b, b + seg, a + seg);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'sea';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
    this.mesh.position.set((box.min.x + box.max.x) / 2, this.level, (box.min.y + box.max.y) / 2);
    this.mesh.userData.dynamic = true;
  }

  /** Meeresspiegel aus der Simulation */
  set(level: number, snap = false) {
    this.want = level;
    if (snap) this.level = level;
  }

  update(dt: number) {
    this.level += (this.want - this.level) * Math.min(1, dt * 3);
    this.mesh.position.y = this.level;
    const near = Math.min(...this.decks.map((d) => Math.abs(this.level - d)));
    this.mat.uniforms.uCalm.value = THREE.MathUtils.clamp(near * 0.2, 0.015, 0.5);
    this.mat.uniforms.uFlood.value = THREE.MathUtils.smoothstep(this.level, -0.05, 0.1);
  }

  dispose() {
    this.mat.dispose();
    this.wave.dispose();
  }
}
