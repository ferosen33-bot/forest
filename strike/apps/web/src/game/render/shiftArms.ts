import * as THREE from 'three';
import { ARM, ARM_POINTS, ARM_WEAK, armCurve, armRadius, GAME, SHIFT, type RigDef, type ShiftSnap } from '@strike/shared';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { moving } from './blending';
import { cloudNoise } from './stormSky';

/**
 * Fangarme aus der Tiefe (Welle 10). Die Mittellinie rechnet `armCurve` aus Zustand und Zeit – dieselbe Rechnung wie für
 * die Treffer auf dem Server; hier kommen Haut, Saugnäpfe, Leuchtadern und die verwundbare Stelle dazu.
 */

const RINGS = 56,
  SIDES = 20,
  CUPS = 24; // je Reihe
const MAX = SHIFT.deep.arms[1] + 1;

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _t = V(),
  _b = V(),
  _v = V(),
  _p = V(),
  _q = new THREE.Quaternion(),
  _s = V(),
  _m = new THREE.Matrix4();

function skin(uni: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  const m = moving(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0 }));
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 skin;\nvarying vec2 vSkin;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkin = skin;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
varying vec2 vSkin;
uniform sampler2D tNoise;
uniform float uTime, uHurt, uOpen, uDead;
float bumpAt(vec2 k) {
  // Warzen und Querfalten; auf der Bauchseite glatter
  float belly = smoothstep(0.32, 0.02, abs(vSkin.x - 0.5));
  float a = texture2D(tNoise, vec2(k.x * 1.0, k.y * 2.6)).g, b = texture2D(tNoise, vec2(k.x * 3.0 + 0.3, k.y * 9.0)).g;
  float fold = 0.5 + 0.5 * sin(k.y * 260.0 + a * 9.0);
  return (a * 0.9 + b * 0.55) * (1.0 - belly * 0.75) + fold * 0.10;
}`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `#include <map_fragment>
  vec2 sk = vSkin;
  // x = 0,5 Bauchseite, 0/1 Rücken
  float back = smoothstep(0.16, 0.36, abs(sk.x - 0.5));
  float n1 = texture2D(tNoise, vec2(sk.x * 2.0, sk.y * 5.0)).g, n2 = texture2D(tNoise, vec2(sk.x * 5.0, sk.y * 14.0)).g;
  vec3 dark = mix(vec3(0.020, 0.012, 0.028), vec3(0.115, 0.030, 0.062), smoothstep(0.35, 0.75, n1));
  vec3 flesh = mix(vec3(0.44, 0.17, 0.17), vec3(0.62, 0.37, 0.30), n2);
  diffuseColor.rgb = mix(flesh, dark, back) * (0.75 + 0.5 * n2);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.15, 0.15) * (0.6 + 0.6 * n2), uDead * 0.85);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `#include <normal_fragment_maps>
  {
    float h0 = bumpAt(sk);
    vec2 dx = dFdx(sk), dy = dFdy(sk);
    float hx = bumpAt(sk + dx) - h0, hy = bumpAt(sk + dy) - h0;
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
    vec3 r1 = cross(py, normal), r2 = cross(normal, px);
    float det = dot(px, r1);
    vec3 g = sign(det) * (hx * r1 + hy * r2) * 0.16;
    if (abs(sk.x - 0.5) < 0.47) normal = normalize(abs(det) * normal - g);
  }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\n  roughnessFactor = mix(0.42, 0.2, smoothstep(0.3, 0.7, n1));',
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
  {
    // Leuchtadern an den Flanken: ein Puls läuft vom Fuß zur Spitze
    float side = smoothstep(0.075, 0.0, abs(abs(sk.x - 0.5) - 0.23));
    float vein = smoothstep(0.10, 0.0, abs(texture2D(tNoise, vec2(sk.x * 1.5 + 0.1, sk.y * 4.0)).g - 0.5));
    float pulse = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(sk.y * 34.0 - uTime * 5.2), 4.0);
    float spots = smoothstep(0.62, 0.72, texture2D(tNoise, vec2(sk.x * 6.0, sk.y * 22.0)).g);
    vec3 lum = vec3(0.05, 0.85, 0.75) * (side * vein * 2.6 + spots * back * 0.55) * pulse;
    float ringd = smoothstep(0.13, 0.0, abs(sk.y - ${ARM_WEAK.toFixed(2)}));
    vec3 sore = vec3(1.0, 0.26, 0.05) * ringd * (0.35 + 1.5 * uOpen) * (0.7 + 0.3 * sin(uTime * 7.0)) * (0.35 + vein);
    totalEmissiveRadiance += (lum + sore) * (1.0 - uDead) + vec3(1.0, 0.32, 0.2) * uHurt * 0.8;
  }`,
      );
  };
  m.customProgramCacheKey = () => 'fangarm';
  return m;
}

/** Saugnapf: Wulst mit Vertiefung, Öffnung nach +y */
function cup(): THREE.BufferGeometry {
  const pts = [
    [0.02, 0.02],
    [0.3, 0.06],
    [0.62, 0.22],
    [0.84, 0.42],
    [1, 0.34],
    [1.02, 0.12],
    [0.86, -0.25],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 14);
  g.deleteAttribute('uv');
  return g;
}

/** Zysten an der verwundbaren Stelle */
function sores(): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + (i % 2) * 0.2,
      r = 0.24 + 0.13 * (((i * 7) % 5) / 4);
    list.push(new THREE.IcosahedronGeometry(r, 3).scale(1, 0.85, 1).translate(Math.cos(a) * 0.93, ((i * 5) % 7) / 7 - 0.45, Math.sin(a) * 0.93));
  }
  return mergeGeometries(list.map((g) => (g.deleteAttribute('uv'), g)))!;
}

export const sacTime = { value: 0 };
/** Prall gefüllte Blase: leuchtet von innen, dunkle Äderchen, heller Rand */
export function sacMaterial(color: number, extra: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
  return moving(
    new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(color) }, uTime: sacTime, uK: { value: 1 }, uFast: { value: 0 }, tNoise: { value: cloudNoise() }, ...extra },
      vertexShader: /* glsl */ `varying vec3 vN, vP; varying vec3 vO;
void main() { vO = position; vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * p; }`,
      fragmentShader: /* glsl */ `uniform vec3 uCol; uniform float uTime, uK, uFast; uniform sampler2D tNoise; varying vec3 vN, vP, vO;
void main() {
  vec3 n = normalize(vN), v = normalize(cameraPosition - vP);
  float f = clamp(dot(n, v), 0.0, 1.0);
  float veins = smoothstep(0.09, 0.0, abs(texture2D(tNoise, vO.xy * 1.3 + vO.z * 0.7).g - 0.5));
  float pulse = 0.72 + 0.28 * sin(uTime * mix(4.2, 26.0, uFast) + vP.x + vP.z);
  // glüht von innen; Hautreste und Adern liegen dunkel darüber
  float skin = smoothstep(0.44, 0.60, texture2D(tNoise, vO.yz * 0.62 + vO.x * 0.5).g);
  vec3 c = uCol * (0.05 + 1.25 * f * f * f) * pulse * uK;
  c *= (1.0 - veins * 0.8) * (1.0 - skin * 0.72);
  c += vec3(0.055, 0.03, 0.022) * skin * (0.4 + 0.6 * f);
  vec3 h = normalize(v + vec3(0.3, 0.8, -0.35));
  c += vec3(1.0, 0.95, 0.85) * pow(max(dot(n, h), 0.0), 60.0) * 0.7;
  gl_FragColor = vec4(c, 1.5);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    }),
  );
}

class ArmVis {
  readonly mesh: THREE.Mesh;
  readonly cups: THREE.InstancedMesh;
  readonly sore: THREE.Mesh;
  private pos: Float32Array;
  private nor: Float32Array;
  readonly uni = { uHurt: { value: 0 }, uOpen: { value: 0 }, uDead: { value: 0 } };
  private last = 1;
  /** Mittellinie im letzten Bild (Welt) */
  line: THREE.Vector3[] = [];

  constructor(
    group: THREE.Group,
    private own: { dispose(): void }[],
    cupGeo: THREE.BufferGeometry,
    cupMat: THREE.Material,
    soreGeo: THREE.BufferGeometry,
  ) {
    const g = new THREE.BufferGeometry(),
      n = (RINGS + 1) * (SIDES + 1);
    this.pos = new Float32Array(n * 3);
    this.nor = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2),
      idx: number[] = [];
    for (let i = 0; i <= RINGS; i++)
      for (let j = 0; j <= SIDES; j++) {
        const k = i * (SIDES + 1) + j;
        uv[k * 2] = j / SIDES;
        uv[k * 2 + 1] = i / RINGS;
        if (i < RINGS && j < SIDES) idx.push(k, k + 1, k + SIDES + 1, k + 1, k + SIDES + 2, k + SIDES + 1);
      }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('skin', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    const mat = skin({ ...this.uni, uTime: sacTime, tNoise: { value: cloudNoise() } });
    this.mesh = new THREE.Mesh(g, mat);
    this.cups = new THREE.InstancedMesh(cupGeo, cupMat, CUPS * 2);
    const soreMat = sacMaterial(0xff5a14);
    this.sore = new THREE.Mesh(soreGeo, soreMat);
    for (const m of [this.mesh, this.cups, this.sore]) {
      m.frustumCulled = false;
      m.userData.dynamic = true;
      m.visible = false;
      group.add(m);
    }
    this.mesh.name = 'fangarm';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.own.push(g, mat, soreMat);
  }

  hide() {
    this.mesh.visible = this.cups.visible = this.sore.visible = false;
    this.line = [];
    this.last = 1;
    this.uni.uDead.value = 0;
  }

  set(rig: RigDef, a: NonNullable<ShiftSnap['a']>[number], sea: number, tick: number, dt: number) {
    const [site, ph, from, yaw, len, hp, deck] = a,
      foot = rig.arms[site];
    if (!foot) return this.hide();
    const age = Math.max(0, (tick - from) / GAME.tickRate),
      curve = armCurve(foot, { ph, age, yaw, len }, sea, tick / GAME.tickRate, deck);
    this.mesh.visible = this.cups.visible = true;
    this.sore.visible = true;
    if (hp < this.last - 0.0005) this.uni.uHurt.value = Math.min(0.6, this.uni.uHurt.value + 0.22);
    this.last = hp;
    this.uni.uHurt.value *= Math.exp(-dt * 9);
    const open = ph === ARM.rest ? 1 : ph === ARM.wind ? 0.35 : 0.12;
    this.uni.uOpen.value += (open - this.uni.uOpen.value) * Math.min(1, dt * 7);
    this.uni.uDead.value += ((ph === ARM.cut ? 1 : 0) - this.uni.uDead.value) * Math.min(1, dt * 3);
    const pts = curve.map((p) => V(p.x, p.y, p.z)),
      spline = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    this.line = pts;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const time = tick / GAME.tickRate;
    const ring = (s: number, i: number) => {
      // Parameter nach Punkten, nicht nach Länge: So sitzt die Schwachstelle genau dort, wo der Server sie trifft
      spline.getPoint(s, _p);
      spline.getTangent(s, _t);
      // Bauchseite: vorn, wenn der Arm steht; unten, wenn er liegt
      _b.set(-fz, 0, fx);
      _b.addScaledVector(_t, -_b.dot(_t)).normalize();
      _v.crossVectors(_b, _t).normalize();
      const f = fx * _t.x + fz * _t.z;
      // Vorzeichen: (T_y · vorn − T_vorn · oben)
      if (_v.x * fx * _t.y + _v.z * fz * _t.y - _v.y * f < 0) _v.negate();
      const bulge = Math.exp(-(((s - ARM_WEAK) / 0.045) ** 2)) * 0.1,
        r = i >= RINGS ? 0.015 : armRadius(s) * (1 + 0.03 * Math.sin(s * 40 - time * 4)) + bulge;
      return r;
    };
    let c = 0;
    for (let i = 0; i <= RINGS; i++) {
      const s = i / RINGS,
        r = ring(s, i);
      for (let j = 0; j <= SIDES; j++) {
        // j = SIDES/2 zeigt zur Bauchseite; der Querschnitt ist unten flacher
        const w = (j / SIDES) * Math.PI * 2,
          cs = -Math.cos(w),
          sn = Math.sin(w),
          flat = cs > 0 ? 0.86 : 1.06,
          k = c * 3;
        const nx = _v.x * cs + _b.x * sn,
          ny = _v.y * cs + _b.y * sn,
          nz = _v.z * cs + _b.z * sn;
        this.nor[k] = nx;
        this.nor[k + 1] = ny;
        this.nor[k + 2] = nz;
        this.pos[k] = _p.x + (_v.x * cs * flat + _b.x * sn) * r;
        this.pos[k + 1] = _p.y + (_v.y * cs * flat + _b.y * sn) * r;
        this.pos[k + 2] = _p.z + (_v.z * cs * flat + _b.z * sn) * r;
        c++;
      }
    }
    this.mesh.geometry.getAttribute('position').needsUpdate = true;
    this.mesh.geometry.getAttribute('normal').needsUpdate = true;
    // Saugnäpfe in zwei versetzten Reihen
    const n = V(),
      up = V(0, 1, 0);
    for (let q = 0; q < CUPS * 2; q++) {
      const s = 0.12 + ((q >> 1) + (q & 1 ? 0.5 : 0)) * (0.86 / CUPS),
        r = ring(s, 0),
        w = q & 1 ? 0.52 : -0.52;
      n.copy(_v).multiplyScalar(Math.cos(w)).addScaledVector(_b, Math.sin(w)).normalize();
      _q.setFromUnitVectors(up, n);
      _p.addScaledVector(_v, Math.cos(w) * r * 0.86).addScaledVector(_b, Math.sin(w) * r);
      _s.setScalar(r * 0.33);
      this.cups.setMatrixAt(q, _m.compose(_p, _q, _s));
    }
    this.cups.instanceMatrix.needsUpdate = true;
    // Schwachstelle: Kranz aus Zysten, im Liegen prall
    const r = ring(ARM_WEAK, 0);
    _q.setFromUnitVectors(up, _t);
    this.sore.position.copy(_p);
    this.sore.quaternion.copy(_q);
    const o = this.uni.uOpen.value,
      sm = this.sore.material as THREE.ShaderMaterial;
    this.sore.scale.set(r * (0.9 + 0.22 * o), r * 1.1, r * (0.9 + 0.22 * o));
    sm.uniforms.uK.value = (0.55 + 1.7 * o) * (1 - this.uni.uDead.value);
    sm.uniforms.uFast.value = ph === ARM.rest ? 0.25 : 0;
  }
}

export class ShiftArms {
  readonly group = new THREE.Group();
  private vis: ArmVis[] = [];
  private own: { dispose(): void }[] = [];

  constructor(private rig: RigDef) {
    this.group.name = 'fangarme';
    const c = cup(),
      cm = moving(new THREE.MeshStandardMaterial({ color: 0xc88a7c, roughness: 0.38 })),
      s = sores();
    this.own.push(c, cm, s);
    for (let i = 0; i < MAX; i++) this.vis.push(new ArmVis(this.group, this.own, c, cm, s));
  }
  /** Schwachstellen und Füße der sichtbaren Arme (Licht, Gischt) */
  get spots(): { weak: THREE.Vector3; foot: THREE.Vector3; line: THREE.Vector3[]; open: number }[] {
    return this.vis
      .filter((v) => v.mesh.visible && v.line.length)
      .map((v) => ({ weak: v.line[Math.round(ARM_WEAK * (ARM_POINTS - 1))], foot: v.line[0], line: v.line, open: v.uni.uOpen.value }));
  }
  update(list: ShiftSnap['a'], sea: number, tick: number, dt: number) {
    for (let i = 0; i < this.vis.length; i++) {
      const a = list?.[i];
      if (a) this.vis[i].set(this.rig, a, sea, tick, dt);
      else if (this.vis[i].mesh.visible) this.vis[i].hide();
    }
  }
  dispose() {
    for (const o of this.own) o.dispose();
    for (const v of this.vis) v.cups.dispose();
  }
}
