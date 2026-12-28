import * as THREE from 'three';
import { STEADY_GLOW } from './blending';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ThemeId } from '@strike/shared';
import { softPulse } from './holo';
import { domeNet, domeSkin, strut } from './placesGarden';

/**
 * Wahrzeichen je Map: ein großes, prozedurales Bauwerk weit außerhalb der Spielfläche,
 * das man über die Dächer sieht und an dem man sich orientiert.
 * Reine Kulisse ohne Kollision; es steht hinter der Map-Begrenzung und ist nicht erreichbar.
 *
 * - desert (Dustfront): Solarturm mit glühendem Receiver und Spiegelfeld
 * - industrial (Ironworks): Hochofen mit Winderhitzern, Schloten und Rauchfahnen
 * - neon: Hochhaus mit riesiger Hologramm-Tafel und Suchscheinwerfern
 * - garden (Terrarium): zwei weitere Glaskuppeln des Forschungsgartens
 * - arctic (Frostline): im Packeis festgefrorener Eisbrecher
 */

export interface Landmark {
  group: THREE.Group;
  /** Mittelpunkt und Radius der Grundfläche (Kulissenhäuser dort weglassen) */
  x: number;
  z: number;
  r: number;
  animate: (t: number) => void;
  dispose: () => void;
}

/** Wahrzeichen-Bauteile sollen auch auf Distanz sichtbar bleiben: Nebel wirkt nur abgeschwächt. */
function farFog<T extends THREE.Material>(m: T, k: number): T {
  const ks = k.toFixed(3);
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <fog_vertex>', `#ifdef USE_FOG\n  vFogDepth = - mvPosition.z * ${ks};\n#endif`);
  };
  m.customProgramCacheKey = () => 'farFog' + ks;
  return m;
}

/**
 * Bauteile der Wahrzeichen aus Platten statt aus einer Farbe: Stöße, von Platte zu Platte anderer Ton, Laufspuren unter
 * Kanten, Rost und Schmutz. Maße in Metern aus der Lage am Bauwerk (die Bauteile haben keine Bildkoordinaten); was
 * feiner als ein Bildpunkt wäre, blendet sich aus. `wear` 0 = sauber … 1 = stark verwittert.
 */
function plated(m: THREE.MeshStandardMaterial, k: number, wear: number): THREE.MeshStandardMaterial {
  farFog(m, k);
  const fog = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    fog(s, r);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLmP;\nvarying vec3 vLmN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLmP = position;\nvLmN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vLmP;
varying vec3 vLmN;
float lmH(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float lmV(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(lmH(i), lmH(i + vec2(1, 0)), f.x), mix(lmH(i + vec2(0, 1)), lmH(i + vec2(1, 1)), f.x), f.y); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 lmA = abs(vLmN);
  float lmTop = smoothstep(0.55, 0.85, lmA.y);
  vec2 lmU = lmA.y > 0.75 ? vLmP.xz : lmA.x > lmA.z ? vLmP.zy : vLmP.xy;
  vec2 lmW = max(fwidth(lmU), vec2(1e-4));
  float lmPx = max(lmW.x, lmW.y);
  // Platten 3,2 × 1,9 m im Verband
  vec2 lmC = lmU / vec2(3.2, 1.9);
  lmC.x += 0.5 * mod(floor(lmC.y), 2.0);
  vec2 lmE = (0.5 - abs(fract(lmC) - 0.5)) * vec2(3.2, 1.9);
  float lmS = max(1.0 - smoothstep(0.02, 0.03 + lmW.x, lmE.x), 1.0 - smoothstep(0.02, 0.03 + lmW.y, lmE.y)) * min(1.0, 0.05 / lmPx + 0.35);
  float lmT = lmH(floor(lmC) + 7.0) - 0.5;
  float lmG = lmV(lmU * 0.21) * 0.6 + lmV(lmU * 0.83 + 5.0) * 0.4;
  float lmF = mix(0.5, lmV(lmU * 5.0), 1.0 - smoothstep(0.08, 0.25, lmPx));
  // Laufspuren: schmal in der Breite, lang in der Höhe
  float lmR = smoothstep(0.52, 0.86, lmV(vec2(lmU.x * 1.9, lmU.y * 0.16))) * (1.0 - lmTop);
  diffuseColor.rgb *= 1.0 + lmT * 0.13 + (lmG - 0.5) * 0.32 + (lmF - 0.5) * 0.12;
  diffuseColor.rgb *= 1.0 - lmS * 0.42 * (1.0 - 0.6 * lmTop);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.5, 0.4), lmR * ${(0.75 * wear).toFixed(3)});
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.085, 0.035), smoothstep(0.66, 0.8, lmG + (lmF - 0.5) * 0.35) * ${(0.8 * wear).toFixed(3)});
}`,
      );
  };
  const key = 'landmark' + k.toFixed(3) + ':' + wear.toFixed(2);
  m.customProgramCacheKey = () => key;
  return m;
}

/** Sammelt Teilgeometrien je Material und fasst sie zu einem Mesh zusammen (wenige Draw Calls). */
class Kit {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private m4 = new THREE.Matrix4();
  add(mat: THREE.Material, geo: THREE.BufferGeometry, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    this.m4.compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale));
    g.applyMatrix4(this.m4);
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
  }
  /** Zylinder zwischen zwei Punkten */
  pipe(mat: THREE.Material, a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 10) {
    const d = b.clone().sub(a);
    const len = d.length();
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    const c = a.clone().add(b).multiplyScalar(0.5);
    this.add(mat, g, [c.x, c.y, c.z]);
  }
  build(group: THREE.Group) {
    for (const [mat, gs] of this.parts) {
      const merged = mergeGeometries(gs, false);
      for (const g of gs) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      group.add(mesh);
    }
    this.parts.clear();
  }
}

function rnd(i: number, s = 0): number {
  const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Weiche Rauchfahne als ein einziger Draw Call: zur Kamera gedrehte Quads, die aufsteigen und wachsen. */
function smokePlume(
  sources: {
    pos: THREE.Vector3;
    rate: number;
    height: number;
    size: number;
    tint: number;
  }[],
  wind: THREE.Vector3,
  fogK: number,
  perSource = 18,
) {
  const n = sources.length * perSource;
  const base = new Float32Array(n * 4 * 3);
  const seed = new Float32Array(n * 4 * 4);
  const corner = new Float32Array(n * 4 * 2);
  const tint = new Float32Array(n * 4 * 3);
  const idx: number[] = [];
  const cs = [-1, -1, 1, -1, 1, 1, -1, 1];
  const col = new THREE.Color();
  let q = 0;
  for (const s of sources) {
    col.setHex(s.tint);
    for (let i = 0; i < perSource; i++, q++) {
      for (let v = 0; v < 4; v++) {
        const o = q * 4 + v;
        base.set([s.pos.x, s.pos.y, s.pos.z], o * 3);
        seed.set([i / perSource, s.rate, s.height, s.size], o * 4);
        corner.set([cs[v * 2], cs[v * 2 + 1]], o * 2);
        tint.set([col.r, col.g, col.b], o * 3);
      }
      const b = q * 4;
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(base, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(sources[0].pos.clone(), 400);
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uWind: { value: wind } }]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      attribute vec4 seed; attribute vec2 corner; attribute vec3 tint;
      uniform float uTime; uniform vec3 uWind;
      varying vec2 vC; varying float vA; varying vec3 vTint; varying float vR;
      void main() {
        float age = fract(uTime * seed.y + seed.x);
        vec3 p = position + vec3(0.0, age * seed.z, 0.0) + uWind * pow(age, 1.4) * seed.z;
        float sz = seed.w * (0.5 + age * 2.6);
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        float rot = seed.x * 17.0 + age * 1.3;
        vec2 c = mat2(cos(rot), -sin(rot), sin(rot), cos(rot)) * corner;
        mvPosition.xy += c * sz;
        gl_Position = projectionMatrix * mvPosition;
        vC = corner; vR = seed.x * 31.0;
        vA = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.45, 1.0, age));
        vTint = tint * (1.0 - age * 0.35);
        #ifdef USE_FOG
          vFogDepth = - mvPosition.z * ${fogK.toFixed(3)};
        #endif
      }`,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      varying vec2 vC; varying float vA; varying vec3 vTint; varying float vR;
      float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.7); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float d = length(vC);
        float a = (1.0 - smoothstep(0.35, 1.0, d)) * (0.55 + 0.45 * n(vC * 2.5 + vR));
        gl_FragColor = vec4(vTint, a * vA * 0.55);
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return { mesh, mat, geo: g };
}

/** Rotes Flugwarnlicht: kleine Kugeln, gemeinsam blinkend (ein Draw Call) */
function warnLights(kit: Kit, mat: THREE.Material, at: THREE.Vector3[]) {
  for (const p of at) kit.add(mat, new THREE.SphereGeometry(0.9, 8, 6), [p.x, p.y, p.z]);
}

function glowMat(color: number, strength: number, fogK: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(strength),
  });
  return farFog(m, fogK);
}

/** Wo steht das Wahrzeichen (Richtung ab Map-Mitte, Abstand) */
const PLACE: Partial<Record<ThemeId, { dir: [number, number]; dist: number }>> = {
  desert: { dir: [0.35, -1], dist: 185 },
  industrial: { dir: [-0.3, -1], dist: 150 },
  neon: { dir: [-0.25, -1], dist: 150 },
  arctic: { dir: [0.5, -1], dist: 125 },
  garden: { dir: [0.75, -1], dist: 165 },
};

export function landmarkPlacement(theme: ThemeId, cx: number, cz: number) {
  const p = PLACE[theme];
  if (!p) return null;
  const l = Math.hypot(p.dir[0], p.dir[1]);
  return { x: cx + (p.dir[0] / l) * p.dist, z: cz + (p.dir[1] / l) * p.dist };
}

export function buildLandmark(theme: ThemeId, cx: number, cz: number, fogDensity: number, sunDir: [number, number, number], detail = 1): Landmark | null {
  // große transparente Flächen (Rauch, Lichtkegel, Schein) nur ab mittlerer Effektstufe
  const fx = detail >= 0.5;
  const at = landmarkPlacement(theme, cx, cz);
  if (!at) return null;
  // Nebel so abschwächen, dass das Bauwerk aus ~230 m etwa zur Hälfte im Dunst steht
  const fogK = Math.min(1, 0.78 / (230 * Math.max(1e-4, fogDensity)));
  const group = new THREE.Group();
  group.name = 'landmark';
  group.position.set(at.x, 0, at.z);
  // zur Map-Mitte drehen: lokale +z zeigt zur Mitte
  group.rotation.y = Math.atan2(cx - at.x, cz - at.z);
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const texs: THREE.Texture[] = [];
  const M = <T extends THREE.Material>(m: T) => (mats.push(m), m);
  const std = (color: number, rough: number, metal = 0, wear = 0.45) => M(plated(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }), fogK, wear));
  const anims: ((t: number) => void)[] = [];
  const kit = new Kit();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  let r = 40;

  if (theme === 'desert') {
    r = 100;
    const concrete = std(0xd9cdb8, 0.9);
    const steel = std(0x4a4d52, 0.5, 0.7);
    const H = 118;
    kit.add(concrete, new THREE.CylinderGeometry(3.8, 6.8, H, 28, 1, true), [0, H / 2, 0]);
    kit.add(concrete, new THREE.BoxGeometry(22, 5, 22), [0, 2.5, 0]);
    // Ringbänder, Aufzugsschacht und Wartungsbühnen gliedern den Schaft
    const band = std(0xb9ad98, 0.85);
    for (const y of [28, 58, 88]) {
      const rr = 6.8 - (y / H) * 3.0;
      kit.add(band, new THREE.CylinderGeometry(rr + 0.25, rr + 0.3, 1.6, 28, 1, true), [0, y, 0]);
    }
    kit.add(steel, new THREE.BoxGeometry(1.6, H - 6, 1.6), [0, (H - 6) / 2 + 3, 5.4], [-Math.atan(3 / H), 0, 0]);
    for (const y of [H - 2, H + 19.5]) kit.add(steel, new THREE.CylinderGeometry(8.4, 8.4, 0.5, 28), [0, y, 0]);
    kit.add(steel, new THREE.CylinderGeometry(7.2, 7.2, 1.2, 28), [0, H + 0.6, 0]);
    kit.add(steel, new THREE.CylinderGeometry(7.2, 7.2, 1.2, 28), [0, H + 17.4, 0]);
    kit.add(steel, new THREE.CylinderGeometry(4.2, 5, 6, 20), [0, H + 21, 0]);
    kit.add(steel, new THREE.CylinderGeometry(0.35, 0.35, 14, 6), [0, H + 31, 0]);
    // Receiver: glühend, der hellste Punkt der Map
    const recv = M(glowMat(0xffd9a0, 7, fogK));
    kit.add(recv, new THREE.CylinderGeometry(6.6, 6.6, 15.6, 28), [0, H + 9, 0]);
    // Lichtschein um den Receiver
    const haloTex = radialTexture();
    texs.push(haloTex);
    const halo = new THREE.Sprite(
      M(
        new THREE.SpriteMaterial({
          map: haloTex,
          color: new THREE.Color(0xffc98a).multiplyScalar(1.4),
          ...STEADY_GLOW,
          depthWrite: false,
          transparent: true,
          fog: false,
        }),
      ),
    );
    halo.scale.set(70, 70, 1);
    halo.position.set(0, H + 9, 0);
    if (fx) group.add(halo);
    const warn = M(glowMat(0xff2a1a, 6, fogK));
    const wk = new Kit();
    warnLights(wk, warn, [V(0, H + 38, 0), V(5.2, H + 24, 0), V(-5.2, H + 24, 0)]);
    const wg = new THREE.Group();
    wk.build(wg);
    group.add(wg);
    const warnBase = warn.color.clone();
    anims.push((t) => warn.color.copy(warnBase).multiplyScalar(softPulse(t * 2.2)));
    // Spiegelfeld: Heliostate, jeweils zum Receiver gekippt (zwei Instanz-Meshes)
    const mirrorMat = M(
      farFog(
        new THREE.MeshStandardMaterial({
          color: 0xa9bfd6,
          roughness: 0.08,
          metalness: 1,
        }),
        fogK,
      ),
    );
    const postMat = steel;
    const sun = new THREE.Vector3(...sunDir).normalize();
    // Sonnenrichtung in den lokalen Raum der Gruppe drehen
    sun.applyAxisAngle(new THREE.Vector3(0, 1, 0), -group.rotation.y);
    const recvP = V(0, H + 9, 0);
    const spots: THREE.Vector3[] = [];
    for (let ring = 0; ring < 9; ring++) {
      const rr = 20 + ring * 9;
      const count = Math.floor((2 * Math.PI * rr) / 8);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + ring * 0.37;
        spots.push(V(Math.cos(a) * rr, 2.6, Math.sin(a) * rr));
      }
    }
    const mGeo = new THREE.BoxGeometry(5.2, 3.4, 0.12);
    const pGeo = new THREE.CylinderGeometry(0.14, 0.18, 2.6, 5);
    geos.push(mGeo, pGeo);
    const mirrors = new THREE.InstancedMesh(mGeo, mirrorMat, spots.length);
    const posts = new THREE.InstancedMesh(pGeo, postMat, spots.length);
    const o = new THREE.Object3D();
    spots.forEach((p, i) => {
      const toR = recvP.clone().sub(p).normalize();
      const nrm = toR.add(sun).normalize();
      o.position.copy(p);
      o.quaternion.setFromUnitVectors(V(0, 0, 1), nrm);
      o.scale.set(1, 1, 1);
      o.updateMatrix();
      mirrors.setMatrixAt(i, o.matrix);
      o.position.set(p.x, 1.3, p.z);
      o.quaternion.identity();
      o.updateMatrix();
      posts.setMatrixAt(i, o.matrix);
    });
    group.add(mirrors, posts);
  } else if (theme === 'industrial') {
    r = 60;
    const rust = std(0x6e4b37, 0.75, 0.35);
    const steel = std(0x3b3f44, 0.6, 0.6);
    const stove = std(0x8c9298, 0.6, 0.45);
    const shed = std(0x5b6066, 0.85, 0.2);
    const white = std(0xd8d6d0, 0.7);
    const red = std(0xa6302a, 0.7);
    // Hochofen
    kit.add(rust, new THREE.CylinderGeometry(7, 9.5, 40, 22), [0, 20, 0]);
    kit.add(rust, new THREE.CylinderGeometry(3.2, 7, 10, 22), [0, 45, 0]);
    kit.add(steel, new THREE.CylinderGeometry(10.5, 10.5, 1, 22), [0, 30, 0]);
    kit.add(steel, new THREE.CylinderGeometry(8.6, 8.6, 1, 22), [0, 40.2, 0]);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const x = Math.cos(a) * 2.2,
        z = Math.sin(a) * 2.2;
      kit.pipe(rust, V(x, 49, z), V(x * 1.4, 64, z * 1.4), 1.1);
    }
    kit.pipe(rust, V(0, 63, 0), V(-24, 40, 4), 1.7);
    kit.add(rust, new THREE.CylinderGeometry(4.2, 4.2, 12, 16), [-24, 34, 4]);
    kit.add(rust, new THREE.ConeGeometry(4.2, 6, 16), [-24, 25, 4], [Math.PI, 0, 0]);
    for (const [x, z] of [
      [-27, 1],
      [-21, 1],
      [-27, 7],
      [-21, 7],
    ])
      kit.add(steel, new THREE.BoxGeometry(0.6, 22, 0.6), [x, 11, z]);
    // Stahlgerüst um den Ofen
    for (const sx of [-11, 11]) for (const sz of [-11, 11]) kit.add(steel, new THREE.BoxGeometry(0.9, 66, 0.9), [sx, 33, sz]);
    for (let y = 8; y <= 64; y += 8)
      for (const s of [-11, 11]) {
        kit.add(steel, new THREE.BoxGeometry(22, 0.6, 0.6), [0, y, s]);
        kit.add(steel, new THREE.BoxGeometry(0.6, 0.6, 22), [s, y, 0]);
      }
    for (let y = 0; y < 64; y += 8) for (const s of [-11, 11]) kit.pipe(steel, V(-11, y, s), V(11, y + 8, s), 0.22, 4);
    // Winderhitzer (Cowper)
    for (let i = 0; i < 3; i++) {
      const x = 22 + i * 10.5,
        z = -10;
      kit.add(stove, new THREE.CylinderGeometry(4.6, 4.6, 34, 18), [x, 17, z]);
      kit.add(stove, new THREE.SphereGeometry(4.6, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), [x, 34, z]);
      kit.pipe(steel, V(x, 8, z + 4.6), V(x - 3, 8, 2), 0.9);
    }
    kit.pipe(steel, V(19, 8, 2), V(9, 8, 2), 1.1);
    // Gießhalle
    kit.add(shed, new THREE.BoxGeometry(34, 13, 20), [0, 6.5, 18]);
    kit.add(shed, new THREE.BoxGeometry(34, 1.2, 22), [0, 13.4, 18], [0.12, 0, 0]);
    // Schlote mit rot-weißen Ringen
    const stacks = [V(-34, 0, -16), V(42, 0, 14)];
    for (const s of stacks) {
      const H = 92;
      kit.add(white, new THREE.CylinderGeometry(2.4, 3.6, H, 16), [s.x, H / 2, s.z]);
      for (let b = 0; b < 3; b++) {
        const y = H - 4 - b * 14;
        kit.add(red, new THREE.CylinderGeometry(2.48 + b * 0.18, 2.55 + b * 0.18, 7, 16, 1, true), [s.x, y, s.z]);
      }
    }
    // Glut: Abstich in der Gießhalle und Gichtöffnung
    const ember = M(glowMat(0xff7a22, 5, fogK));
    kit.add(ember, new THREE.PlaneGeometry(10, 5), [0, 3, 28.05]);
    const throat = M(glowMat(0xff9a40, 4, fogK));
    kit.add(throat, new THREE.CylinderGeometry(3.25, 3.25, 0.6, 22), [0, 50.2, 0]);
    const warn = M(glowMat(0xff2a1a, 6, fogK));
    const wk = new Kit();
    warnLights(
      wk,
      warn,
      stacks.map((s) => V(s.x, 93.5, s.z)),
    );
    const wg = new THREE.Group();
    wk.build(wg);
    group.add(wg);
    const emberBase = (ember.color as THREE.Color).clone(),
      warnBase = warn.color.clone();
    anims.push((t) => {
      warn.color.copy(warnBase).multiplyScalar(softPulse(t * 2.4));
      const f = 0.85 + 0.15 * Math.sin(t * 2.3) * Math.sin(t * 1.1 + 1.2);
      ember.color.copy(emberBase).multiplyScalar(f);
    });
    // Rauch aus Schloten und Gicht
    if (fx) {
      const plume = smokePlume(
        [
          {
            pos: V(stacks[0].x, 93, stacks[0].z),
            rate: 0.05,
            height: 80,
            size: 5,
            tint: 0x9a9590,
          },
          {
            pos: V(stacks[1].x, 93, stacks[1].z),
            rate: 0.045,
            height: 80,
            size: 5,
            tint: 0xa8a39c,
          },
          { pos: V(0, 66, 0), rate: 0.07, height: 50, size: 4, tint: 0x8a7468 },
        ],
        V(1.2, 0, 0.5),
        fogK,
      );
      group.add(plume.mesh);
      mats.push(plume.mat);
      geos.push(plume.geo);
      anims.push((t) => (plume.mat.uniforms.uTime.value = t));
    }
  } else if (theme === 'neon') {
    r = 45;
    // Fensterraster als leuchtende Textur
    const winTex = windowTexture();
    texs.push(winTex);
    const glass = M(
      farFog(
        new THREE.MeshStandardMaterial({
          color: 0x0a0c15,
          roughness: 0.22,
          metalness: 0.75,
          emissive: 0xffffff,
          emissiveMap: winTex,
          emissiveIntensity: 0.9,
        }),
        fogK,
      ),
    );
    const lower = new THREE.BoxGeometry(28, 170, 28);
    const upper = new THREE.BoxGeometry(19, 44, 19);
    // ein Fenster ≈ 3 m breit, ein Geschoss ≈ 3,5 m hoch (Textur: 16 × 40 Fenster)
    scaleUv(lower, 28 / 48, 170 / 140);
    scaleUv(upper, 19 / 48, 44 / 140);
    geos.push(lower, upper);
    const m1 = new THREE.Mesh(lower, glass);
    m1.position.y = 85;
    const m2 = new THREE.Mesh(upper, glass);
    m2.position.y = 192;
    group.add(m1, m2);
    const dark = std(0x14161d, 0.5, 0.6);
    kit.add(dark, new THREE.BoxGeometry(30, 3, 30), [0, 171.3, 0]);
    kit.add(dark, new THREE.CylinderGeometry(0.6, 1.2, 34, 6), [0, 231, 0]);
    // LED-Kanten (cyan) und Bänder (magenta)
    const cyan = M(glowMat(0x19e0ff, 3.2, fogK));
    const mag = M(glowMat(0xff2bd6, 3.2, fogK));
    for (const sx of [-14.1, 14.1]) for (const sz of [-14.1, 14.1]) kit.add(cyan, new THREE.BoxGeometry(0.5, 170, 0.5), [sx, 85, sz]);
    for (const sx of [-9.6, 9.6]) for (const sz of [-9.6, 9.6]) kit.add(mag, new THREE.BoxGeometry(0.4, 44, 0.4), [sx, 192, sz]);
    for (let y = 30; y <= 150; y += 40) kit.add(mag, new THREE.BoxGeometry(28.4, 0.5, 28.4), [0, y, 0]);
    const warn = M(glowMat(0xff2a1a, 7, fogK));
    const wk = new Kit();
    warnLights(wk, warn, [V(0, 248.5, 0), V(9.7, 214.5, 9.7), V(-9.7, 214.5, -9.7)]);
    const wg = new THREE.Group();
    wk.build(wg);
    group.add(wg);
    // Hologramm-Tafel vor der Fassade (zur Map gewandt)
    const holoTex = holoAdTexture();
    texs.push(holoTex);
    const holo = holoMaterial(holoTex, fogK);
    mats.push(holo);
    const hp = new THREE.PlaneGeometry(46, 62);
    geos.push(hp);
    const hm = new THREE.Mesh(hp, holo);
    hm.position.set(0, 122, 21);
    hm.renderOrder = 3;
    group.add(hm);
    // Projektor-Ausleger
    kit.add(dark, new THREE.BoxGeometry(2, 2, 8), [-20, 90, 18]);
    kit.add(dark, new THREE.BoxGeometry(2, 2, 8), [20, 90, 18]);
    // Suchscheinwerfer: zwei Lichtkegel vom Dach, langsam schwenkend
    const beamMat = beamMaterial(fogK);
    mats.push(beamMat);
    const beamGeo = new THREE.CylinderGeometry(14, 0.8, 260, 18, 1, true);
    beamGeo.translate(0, 130, 0);
    geos.push(beamGeo);
    const beams: THREE.Object3D[] = [];
    for (const s of fx ? [-1, 1] : []) {
      const pivot = new THREE.Object3D();
      pivot.position.set(s * 8, 214, s * 8);
      const b = new THREE.Mesh(beamGeo, beamMat);
      b.renderOrder = 4;
      b.frustumCulled = false;
      pivot.add(b);
      group.add(pivot);
      beams.push(pivot);
    }
    const warnBase = warn.color.clone();
    anims.push((t) => {
      warn.color.copy(warnBase).multiplyScalar(softPulse(t * 1.9));
      holo.uniforms.uTime.value = t;
      beams.forEach((p, i) => {
        const ph = t * 0.23 + i * 2.6;
        p.rotation.set(0.42 + 0.12 * Math.sin(ph * 1.7), ph, 0, 'YXZ');
      });
    });
  } else if (theme === 'garden') {
    // Schwesterkuppeln: Wabennetz, spiegelndes Glas, dahinter dunkles Grün
    r = 78;
    const frame = std(0xf0f3ef, 0.5, 0.1);
    const base = std(0xd6d2c4, 0.85);
    const glass = M(farFog(new THREE.MeshStandardMaterial({ color: 0xbfe0d6, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.3, depthWrite: false, envMapIntensity: 1.4 }), fogK));
    const green = [std(0x3c5f2a, 0.95), std(0x557a35, 0.95), std(0x2c4a24, 0.95)];
    const domes: [number, number, number, number, number][] = [
      [-26, 0, 38, 24, 11],
      [36, -8, 27, 17, 9],
      [4, -46, 20, 12, 8],
    ];
    domes.forEach(([x, z, R, h, n], q) => {
      const y = 5;
      kit.add(base, new THREE.CylinderGeometry(R + 1, R + 1.6, y + 3, 56, 1, true), [x, (y - 3) / 2, z]);
      kit.add(frame, new THREE.TorusGeometry(R, 0.55, 6, 72).rotateX(Math.PI / 2), [x, y, z]);
      const net = domeNet(R, h, detail >= 0.5 ? n : Math.round(n * 0.7));
      for (const [a, b] of net.struts) kit.add(frame, strut(a, b, 0.32, 0.4), [x, y, z]);
      kit.add(glass, domeSkin(R - 0.2, h - 0.2, false), [x, y, z]);
      for (let i = 0; i < R * 1.5; i++) {
        const a = rnd(i, q + 40) * Math.PI * 2,
          d = Math.sqrt(rnd(i, q + 41)) * R * 0.86,
          top = h * (1 - (d / R) ** 2) * (0.45 + 0.3 * rnd(i, q + 42)),
          s = 2.4 + rnd(i, q + 43) * 3;
        kit.add(green[i % 3], new THREE.IcosahedronGeometry(1, 1), [x + Math.cos(a) * d, y + top - s * 0.4, z + Math.sin(a) * d], [rnd(i, 44) * 3, rnd(i, 45) * 3, 0], [s, s * 0.8, s]);
      }
    });
    // gläserner Gang zwischen den beiden großen Kuppeln
    kit.add(base, new THREE.BoxGeometry(12, 5, 8), [10, 2, -4]);
    kit.add(glass, new THREE.CylinderGeometry(4, 4, 12, 20, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), [10, 4.5, -4]);
    for (let i = 0; i < 5; i++) kit.add(frame, new THREE.TorusGeometry(4, 0.2, 5, 20, Math.PI).rotateY(Math.PI / 2), [5 + i * 2.5, 4.5, -4]);
  } else if (theme === 'arctic') {
    r = 75;
    const hullRed = std(0x8f231c, 0.6, 0.15, 0.9);
    const white = std(0xb9bdba, 0.7, 0, 0.6);
    const dark = std(0x1a2028, 0.4, 0.3, 0.2);
    const yellow = std(0xb07a18, 0.7, 0, 0.55);
    const orange = std(0xb8481a, 0.65, 0, 0.3);
    const snow = M(farFog(new THREE.MeshStandardMaterial({ color: 0xd4dbe2, roughness: 0.95 }), fogK));
    const ice = M(
      farFog(
        new THREE.MeshStandardMaterial({
          color: 0xbcd9ea,
          roughness: 0.25,
          metalness: 0.05,
        }),
        fogK,
      ),
    );
    // Rumpf: Grundriss mit spitzem Bug, senkrecht extrudiert
    const L = 112,
      B = 21;
    const shape = new THREE.Shape();
    shape.moveTo(-L / 2, -B / 2);
    shape.lineTo(L * 0.22, -B / 2);
    shape.quadraticCurveTo(L * 0.44, -B / 2, L / 2, 0);
    shape.quadraticCurveTo(L * 0.44, B / 2, L * 0.22, B / 2);
    shape.lineTo(-L / 2, B / 2);
    shape.lineTo(-L / 2, -B / 2);
    const ship = new Kit();
    const hull = new THREE.ExtrudeGeometry(shape, {
      depth: 15,
      bevelEnabled: false,
      curveSegments: 10,
    });
    hull.rotateX(-Math.PI / 2);
    ship.add(hullRed, hull, [0, -6, 0]);
    const deckSnow = new THREE.ExtrudeGeometry(shape, {
      depth: 0.5,
      bevelEnabled: false,
      curveSegments: 10,
    });
    deckSnow.rotateX(-Math.PI / 2);
    ship.add(snow, deckSnow, [0, 9, 0], [0, 0, 0], [0.98, 1, 0.96]);
    // Aufbauten am Heck
    ship.add(white, new THREE.BoxGeometry(32, 8, 17), [-30, 13.5, 0]);
    ship.add(white, new THREE.BoxGeometry(24, 6, 15), [-28, 20.5, 0]);
    ship.add(white, new THREE.BoxGeometry(14, 4.5, 22), [-24, 25.7, 0]);
    ship.add(dark, new THREE.BoxGeometry(14.2, 1.6, 22.2), [-24, 26.2, 0]);
    // Fenster einzeln statt als Band, Türen, Relings, Rettungsboote, Lüfter und Leitern
    const glass = M(farFog(new THREE.MeshStandardMaterial({ color: 0x0c1218, roughness: 0.12, metalness: 0.2 }), fogK));
    for (const [cx, w, d, y, n, m] of [
      [-30, 32, 17, 15.2, 13, 6],
      [-30, 32, 17, 11.8, 13, 6],
      [-28, 24, 15, 21.2, 9, 5],
    ] as const) {
      for (let i = 0; i < n; i++)
        for (const s of [-1, 1]) {
          const x = cx - w / 2 + (w * (i + 0.5)) / n;
          ship.add(dark, new THREE.BoxGeometry(1.25, 1.35, 0.1), [x, y, s * (d / 2 + 0.02)]);
          ship.add(glass, new THREE.BoxGeometry(0.95, 1.05, 0.14), [x, y, s * (d / 2 + 0.03)]);
        }
      for (let i = 0; i < m; i++)
        for (const s of [-1, 1]) {
          const z = -d / 2 + (d * (i + 0.5)) / m;
          ship.add(dark, new THREE.BoxGeometry(0.1, 1.35, 1.25), [cx + s * (w / 2 + 0.02), y, z]);
          ship.add(glass, new THREE.BoxGeometry(0.14, 1.05, 0.95), [cx + s * (w / 2 + 0.03), y, z]);
        }
    }
    const rail = (x0: number, x1: number, y: number, z0: number, z1: number) => {
      for (const h of [0.55, 1.1]) ship.pipe(white, V(x0, y + h, z0), V(x1, y + h, z1), 0.045, 5);
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2));
      for (let i = 0; i <= n; i++) ship.pipe(white, V(x0 + ((x1 - x0) * i) / n, y, z0 + ((z1 - z0) * i) / n), V(x0 + ((x1 - x0) * i) / n, y + 1.1, z0 + ((z1 - z0) * i) / n), 0.05, 5);
    };
    for (const [cx, w, d, y] of [
      [-30, 32, 17, 18.1],
      [-28, 24, 15, 23.9],
      [-24, 14, 22, 28.3],
    ] as const) {
      for (const s of [-1, 1]) rail(cx - w / 2, cx + w / 2, y, (s * d) / 2, (s * d) / 2), rail(cx + (s * w) / 2, cx + (s * w) / 2, y, -d / 2, d / 2);
    }
    for (const s of [-1, 1]) {
      rail(-55, 24, 9.4, s * 10.2, s * 10.2);
      for (const x of [-41, -33]) {
        ship.add(orange, new THREE.CapsuleGeometry(1.25, 4.6, 5, 12).rotateZ(Math.PI / 2), [x, 19.9, s * 9.1]);
        ship.add(white, new THREE.CapsuleGeometry(1.27, 4.6, 4, 12).rotateZ(Math.PI / 2), [x, 19.65, s * 9.1], [0, 0, 0], [1, 0.5, 1]);
        for (const q of [-2.2, 2.2]) ship.pipe(yellow, V(x + q, 18, s * 7.4), V(x + q, 22.3, s * 8.9), 0.14, 6);
      }
      ship.add(dark, new THREE.BoxGeometry(1.2, 2.3, 0.12), [-16.2, 10.9, s * 8.3]);
    }
    for (let i = 0; i < 6; i++) {
      const x = -14 + rnd(i, 21) * 34;
      ship.add(i % 2 ? white : yellow, new THREE.CylinderGeometry(0.6, 0.6, 1.8, 12), [x, 10.4, (rnd(i, 22) - 0.5) * 12]);
      ship.add(snow, new THREE.CylinderGeometry(0.8, 0.8, 0.35, 12), [x, 11.4, (rnd(i, 22) - 0.5) * 12]);
    }
    // Ladeluken und Container an Deck
    for (const x of [-4, 6]) ship.add(dark, new THREE.BoxGeometry(7, 1.2, 9), [x, 10, 0]);
    ship.add(orange, new THREE.BoxGeometry(6, 2.6, 2.4), [15, 10.7, 3]);
    ship.add(white, new THREE.BoxGeometry(6, 2.6, 2.4), [15, 10.7, -3]);
    for (const [y, w, d] of [
      [17.9, 32.4, 17.4],
      [23.65, 24.4, 15.4],
      [28.1, 14.4, 22.4],
    ] as const)
      ship.add(snow, new THREE.BoxGeometry(w, 0.5, d), [y === 17.9 ? -30 : y === 23.65 ? -28 : -24, y, 0]);
    ship.add(yellow, new THREE.BoxGeometry(7, 11, 6), [-40, 29, 0]);
    ship.add(dark, new THREE.BoxGeometry(7.2, 1.6, 6.2), [-40, 34.6, 0]);
    ship.add(white, new THREE.BoxGeometry(7.12, 1.5, 6.12), [-40, 31.2, 0]);
    for (const x of [-42, -40, -38]) ship.add(dark, new THREE.CylinderGeometry(0.55, 0.55, 2, 10), [x, 36.2, 0]);
    for (const y of [25.5, 27.2, 28.9]) for (let i = 0; i < 4; i++) ship.add(dark, new THREE.BoxGeometry(1.3, 0.16, 6.16), [-42.4 + i * 1.6, y, 0]);
    // Mast, Radar, Kran am Bug
    ship.add(yellow, new THREE.CylinderGeometry(0.45, 0.6, 18, 8), [-20, 36.6, 0]);
    ship.add(yellow, new THREE.BoxGeometry(0.4, 0.4, 9), [-20, 40, 0]);
    ship.add(dark, new THREE.BoxGeometry(5, 0.8, 0.8), [-20, 44, 0]);
    ship.add(yellow, new THREE.CylinderGeometry(0.9, 1.1, 10, 8), [26, 14, 0]);
    ship.pipe(yellow, V(26, 18, 0), V(42, 26, 3), 0.55, 6);
    // Eiszapfen an der Bordwand
    for (let i = 0; i < 26; i++) {
      const x = -L / 2 + 4 + i * 3.6;
      if (x > L * 0.24) break;
      const len = 1.2 + rnd(i, 3) * 3.4;
      for (const s of [-1, 1]) ship.add(ice, new THREE.ConeGeometry(0.35, len, 5), [x + rnd(i, s) * 2, 9 - len / 2, s * (B / 2 + 0.05)], [Math.PI, 0, 0]);
    }
    const sg = new THREE.Group();
    ship.build(sg);
    // Schiff quer zur Map, leicht krängend festgefroren
    sg.rotation.set(0.11, 0.3, 0.02, 'YXZ');
    group.add(sg);
    // Packeis und Pressrücken rund um den Rumpf
    for (let i = 0; i < 46; i++) {
      const a = rnd(i, 1) * Math.PI * 2;
      const d = 16 + rnd(i, 2) * 46;
      const s = 2 + rnd(i, 4) * 6;
      kit.add(
        ice,
        new THREE.IcosahedronGeometry(1, 0),
        [Math.cos(a) * d * 1.6, s * 0.15, Math.min(25, Math.sin(a) * d)],
        [rnd(i, 5) * 3, rnd(i, 6) * 3, rnd(i, 7) * 3],
        [s * 1.4, s * 0.55, s],
      );
    }
    for (let i = 0; i < 14; i++) {
      const x = -60 + i * 9 + rnd(i, 8) * 4;
      if (x > 25) break; // sonst ragen die Schollen in die Spielfläche
      for (const s of [-1, 1])
        kit.add(ice, new THREE.IcosahedronGeometry(1, 0), [s * (11 + rnd(i, 9) * 4), 1, x], [rnd(i, 10) * 3, rnd(i, 11) * 3, 0], [4, 2.5 + rnd(i, 12) * 2, 5]);
    }
    const warn = M(glowMat(0xff2a1a, 6, fogK));
    const wk = new Kit();
    warnLights(wk, warn, [V(-20, 46, 0)]);
    const wg = new THREE.Group();
    wk.build(wg);
    sg.add(wg);
    // ein einzelnes, schwach erleuchtetes Brückenfenster
    const lit = M(glowMat(0xffc27a, 1.6, fogK));
    const lk = new Kit();
    lk.add(lit, new THREE.PlaneGeometry(3, 1.2), [-16.9, 26.2, 4], [0, Math.PI / 2, 0]);
    lk.build(sg);
    const warnBase = warn.color.clone();
    anims.push((t) => warn.color.copy(warnBase).multiplyScalar(softPulse(t * 1.6)));
  }
  kit.build(group);
  group.traverse((o) => {
    o.userData.landmark = true;
    if ((o as THREE.Mesh).isMesh) geos.push((o as THREE.Mesh).geometry);
  });
  // Nur weiche Kulisse: keine Schatten, keine Raycasts
  group.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
    o.raycast = () => {};
  });
  return {
    group,
    x: at.x,
    z: at.z,
    r,
    animate: (t) => {
      for (const a of anims) a(t);
    },
    dispose: () => {
      for (const g of new Set(geos)) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
    },
  };
}

export function scaleUv(g: THREE.BufferGeometry, su: number, sv: number) {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

function radialTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)');
  gr.addColorStop(0.18, 'rgba(255,255,255,0.35)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.07)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Fensterraster eines Hochhauses: zufällig beleuchtete Büros, warm und kühl */
export function windowTexture(): THREE.CanvasTexture {
  const W = 128,
    H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const cols = 16,
    rows = 40;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const k = rnd(x + y * 97, 4);
      if (k < 0.55) continue;
      const warm = rnd(x + y * 31, 5) > 0.35;
      const b = 0.25 + rnd(x * 7 + y, 6) * 0.75;
      g.fillStyle = warm ? `rgba(255,${Math.round(190 * b + 40)},${Math.round(120 * b)},${b})` : `rgba(${Math.round(150 * b)},${Math.round(200 * b + 30)},255,${b})`;
      g.fillRect(x * (W / cols) + 1, y * (H / rows) + 1, W / cols - 2, H / rows - 2.5);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.anisotropy = 4;
  return t;
}

/** Motiv der Hologramm-Tafel: Aegis-Wappen (Sechseck) mit Schriftzug – eigene Spielwelt, keine echte Marke */
function holoAdTexture(): THREE.CanvasTexture {
  const W = 512,
    H = 690;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, W, H);
  const hex = (cx: number, cy: number, r: number) => {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    g.closePath();
  };
  g.lineWidth = 14;
  g.strokeStyle = '#fff';
  hex(W / 2, 250, 170);
  g.stroke();
  g.lineWidth = 6;
  hex(W / 2, 250, 128);
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath();
  g.moveTo(W / 2, 150);
  g.lineTo(W / 2 + 75, 320);
  g.lineTo(W / 2 + 30, 320);
  g.lineTo(W / 2, 250);
  g.lineTo(W / 2 - 30, 320);
  g.lineTo(W / 2 - 75, 320);
  g.closePath();
  g.fill();
  g.font = 'bold 112px sans-serif';
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.fillText('AEGIS', W / 2, 530);
  g.font = '26px sans-serif';
  g.fillStyle = 'rgba(255,255,255,0.75)';
  g.fillText('SICHERHEIT · RUND UM DIE UHR', W / 2, 590);
  g.fillRect(60, 620, W - 120, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function holoMaterial(tex: THREE.Texture, fogK: number) {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uTex: { value: null } }]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #ifdef USE_FOG
          vFogDepth = - mvPosition.z * ${fogK.toFixed(3)};
        #endif
      }`,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform float uTime; uniform sampler2D uTex;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv;
        // langsames Atmen und Farbwechsel cyan <-> magenta
        float cyc = 0.5 + 0.5 * sin(uTime * 0.35);
        vec3 col = mix(vec3(0.1, 0.9, 1.0), vec3(1.0, 0.25, 0.85), cyc);
        float r = texture2D(uTex, uv + vec2(0.004, 0.0)).a;
        float g = texture2D(uTex, uv).a;
        float b = texture2D(uTex, uv - vec2(0.004, 0.0)).a;
        vec3 img = vec3(r, g, b) * col * 2.6;
        // Rasterlinien, wandernder Lichtbalken, Rand
        // Linien nur zeigen, solange sie mehrere Bildpunkte breit sind – feiner aufgelöst flimmern sie bei jeder Bewegung
        float scan = 0.72 + 0.28 * sin(uv.y * 900.0) * (1.0 - smoothstep(0.6, 1.6, fwidth(uv.y) * 900.0));
        float sweep = smoothstep(0.06, 0.0, abs(fract(uv.y - uTime * 0.08) - 0.5));
        float edge = smoothstep(0.0, 0.03, uv.x) * smoothstep(1.0, 0.97, uv.x) * smoothstep(0.0, 0.03, uv.y) * smoothstep(1.0, 0.97, uv.y);
        float frame = (1.0 - smoothstep(0.004, 0.012, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)))) * 0.9;
        vec3 c = (img * scan + col * (sweep * 0.25 + 0.05 + frame)) * edge * 0.9;
        gl_FragColor = vec4(c, 1.0);
        #ifdef FOG_EXP2
          gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #endif
      }`,
    transparent: true,
    ...STEADY_GLOW,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
  m.uniforms.uTex.value = tex;
  return m;
}

/** Lichtkegel eines Suchscheinwerfers: additiv, zur Spitze hin heller, an den Rändern weich */
function beamMaterial(fogK: number) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying float vY; varying vec3 vN; varying vec3 vV;
      void main() {
        vY = uv.y;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mvPosition.xyz);
        gl_Position = projectionMatrix * mvPosition;
        #ifdef USE_FOG
          vFogDepth = - mvPosition.z * ${fogK.toFixed(3)};
        #endif
      }`,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      varying float vY; varying vec3 vN; varying vec3 vV;
      void main() {
        float rim = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float a = rim * pow(1.0 - vY, 1.6) * 0.45;
        gl_FragColor = vec4(vec3(0.75, 0.82, 1.0) * a, 1.0);
        #ifdef FOG_EXP2
          gl_FragColor.rgb *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #endif
      }`,
    transparent: true,
    ...STEADY_GLOW,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: true,
  });
}
