import * as THREE from 'three';
import { STEADY_GLOW } from './blending';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash32, type Decor, type MapDef, type MaterialId } from '@strike/shared';
import { AMBIENT_TIME } from './ambient';
import { softPulse } from './holo';
import { FireField, type FireSource } from './fire';
import { loadTexture } from './assets';
import { PHOTO_TEXTURES } from './assetManifest.gen';
import { oneArm } from './armMap';
import { surfaceDetail } from './surfaceDetail';

/**
 * Deko der Zombie-Escape-Maps, map-weit in wenige Meshes zusammengefasst: Gleise, Fahrbahnmarkierungen, Fahrspuren im
 * Schnee und Feuer. Einzelstücke (Radarkuppel, Flutlichtmast, Windrad, Markierungsfahne) baut `stationObject`.
 * Alles hier ist entweder flach (≤ 14 cm, ohne Kollision), hängt außer Reichweite oder füllt seine Kollisionskörper aus.
 */

/** Schienenoberkante über dem Boden – flach genug, um ohne Kollision darüberzulaufen */
export const RAIL_TOP = 0.13;
const GAUGE = 1.435;

type Mats = (id: MaterialId) => THREE.Material;

/** Box mit Welt-UVs (Meter), damit gekachelte Oberflächen passen */
function wbox(x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, uv = 0.5) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const p = g.getAttribute('position') as THREE.BufferAttribute,
    n = g.getAttribute('normal') as THREE.BufferAttribute,
    t = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)),
      ay = Math.abs(n.getY(i));
    const u = ax > 0.5 ? p.getZ(i) : p.getX(i),
      v = ay > 0.5 ? p.getZ(i) : p.getY(i);
    t.setXY(i, (u + x * 0.37) * uv, (v + z * 0.53) * uv);
  }
  if (yaw) g.rotateY(yaw);
  return g.translate(x, y + h / 2, z);
}

function paint(g: THREE.BufferGeometry, r: number, gg = r, b = r) {
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([r, gg, b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

function merged(list: THREE.BufferGeometry[], mat: THREE.Material, name: string, cast = false) {
  const g = mergeGeometries(list)!;
  for (const x of list) x.dispose();
  const m = new THREE.Mesh(g, mat);
  m.name = `brushes:${name}`;
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

const BED_TOP = 1.5,
  BED_FOOT = 2.05,
  BED_H = 0.045;

/**
 * Schotterbett: flache Krone, abfallende Flanken. Der Rand löst sich Stein für Stein im Boden auf (Alpha der Eckenfarbe
 * gegen die Helligkeit des Fotos, siehe `ballastMaterial`), der Fuß läuft dafür unregelmäßig aus.
 */
export function ballastBed(ax: number, y: number, az: number, len: number, yaw: number): THREE.BufferGeometry {
  const step = 0.6,
    n = Math.max(1, Math.round(len / step));
  const pos: number[] = [],
    col: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const tile = PHOTO_TEXTURES.ballast.tile[0];
  const r = (i: number, k: number) => (hash32(i, k, 977) % 1000) / 1000;
  for (let i = 0; i <= n; i++) {
    const z = (i / n) * len;
    // quer: Fuß, Kante, Mitte, Kante, Fuß – außen durchscheinend, Mitte zwischen den Schienen dunkler (Öl und Bremsstaub)
    const row: [number, number, number, number][] = [
      [-BED_FOOT - r(i, 1) * 0.45, 0.004, 0.75, 0],
      [-BED_TOP + r(i, 2) * 0.12, BED_H, 1, 1],
      [0, BED_H, 0.72, 1],
      [BED_TOP - r(i, 3) * 0.12, BED_H, 1, 1],
      [BED_FOOT + r(i, 4) * 0.45, 0.004, 0.75, 0],
    ];
    for (const [x, h, v, a] of row) {
      const wx = ax + x * c + z * s,
        wz = az - x * s + z * c;
      const k = v * (0.9 + 0.2 * r(i, 5));
      pos.push(wx, y + h, wz);
      col.push(k, k * 0.98, k * 0.95, a);
      uv.push(wx / tile, wz / tile);
    }
    if (i < n)
      for (let q = 0; q < 4; q++) {
        const o = i * 5 + q;
        idx.push(o, o + 5, o + 1, o + 1, o + 5, o + 6);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ballastMaterial(): THREE.MeshStandardMaterial {
  const arm = loadTexture('textures/ballast_arm.jpg', false);
  const m = oneArm(
    new THREE.MeshStandardMaterial({
      name: 'ballast',
      map: loadTexture('textures/ballast_col.webp', true),
      normalMap: loadTexture('textures/ballast_nrm.jpg', false),
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: arm,
      aoMap: arm,
      roughness: 1,
      metalness: 0,
      vertexColors: true,
      alphaTest: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const before = m.onBeforeCompile.bind(m),
    key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (sh, r) => {
    before(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', `float bdE = diffuseColor.a;
diffuseColor.a = bdE > 0.985 ? 1.0 : clamp(bdE * 1.15 + (dot(sampledDiffuseColor.rgb, vec3(0.333)) - 0.19) * 2.6, 0.0, 1.0);
#include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => `${key()}|ballast`;
  return m;
}

export interface ZoneDecor {
  group: THREE.Group;
  fire: FireField | null;
  dispose: () => void;
}

export function buildZoneDecor(map: MapDef, mat: Mats, detail: number): ZoneDecor | null {
  const tracks = map.decor.filter((d) => d.kind === 'track' && d.to);
  const marks = map.decor.filter((d) => d.kind === 'marking' && d.to);
  const fires = map.decor.filter((d) => d.kind === 'fire');
  const water = map.decor.filter((d) => d.kind === 'water' && d.to);
  // im Schneesturm bekommen Lampen und Fluter Lichthöfe und Lichtkegel
  const lamps = map.storm ? map.decor.filter((d) => d.kind === 'lamp' || d.kind === 'floodlight') : [];
  if (!tracks.length && !marks.length && !fires.length && !water.length && !lamps.length) return null;
  const group = new THREE.Group();
  group.name = 'zoneDecor';
  const own: { dispose(): void }[] = [];

  // ---------------------------------------------------------------- Gleise: Schotterbett, Schwellen, Schienen, Kleineisen
  if (tracks.length) {
    const wood: THREE.BufferGeometry[] = [],
      steel: THREE.BufferGeometry[] = [],
      bed: THREE.BufferGeometry[] = [];
    for (const d of tracks) {
      const ax = d.pos.x,
        az = d.pos.z,
        dx = d.to!.x - ax,
        dz = d.to!.z - az;
      const len = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const ux = dx / len,
        uz = dz / len;
      const at = (s: number, o: number): [number, number] => [ax + ux * s + uz * o, az + uz * s - ux * o];
      const y = d.pos.y;
      bed.push(ballastBed(ax, y, az, len, yaw));
      const n = Math.floor(len / 0.62);
      for (let i = 0; i <= n; i++) {
        const h = hash32(Math.round(ax * 10), Math.round(az * 10), i);
        const [sx, sz] = at(Math.min(len - 0.13, 0.13 + i * 0.62), ((h % 100) / 100 - 0.5) * 0.06);
        const s = 0.42 + ((h >>> 8) % 100) / 420;
        wood.push(paint(wbox(sx, y + 0.005, sz, 2.5, 0.06, 0.25, yaw + (((h >>> 16) % 100) / 100 - 0.5) * 0.02, 0.5), s, s * 0.9, s * 0.8));
        if (detail >= 0.5)
          for (const side of [-1, 1]) {
            const [px, pz] = at(Math.min(len - 0.13, 0.13 + i * 0.62), (side * GAUGE) / 2);
            steel.push(paint(wbox(px, y + 0.06, pz, 0.3, 0.012, 0.16, yaw), 0.13, 0.085, 0.06));
          }
      }
      for (const side of [-1, 1]) {
        const [rx, rz] = at(len / 2, (side * (GAUGE + 0.066)) / 2);
        steel.push(paint(wbox(rx, y + 0.065, rz, 0.13, 0.014, len, yaw), 0.15, 0.09, 0.06)); // Fuß
        steel.push(paint(wbox(rx, y + 0.075, rz, 0.03, 0.03, len, yaw), 0.15, 0.09, 0.06)); // Steg
        steel.push(paint(wbox(rx, y + 0.1, rz, 0.068, RAIL_TOP - 0.1, len, yaw), 0.42, 0.42, 0.41)); // blank gefahrener Kopf
      }
    }
    const stone = ballastMaterial(),
      iron = surfaceDetail(new THREE.MeshStandardMaterial({ name: 'rail', color: 0xffffff, roughness: 0.42, metalness: 0.45, vertexColors: true }), 'metall');
    for (const m of [merged(bed, stone, 'track:bed'), merged(wood, mat('wood'), 'track:wood'), merged(steel, iron, 'track:steel')]) {
      group.add(m);
      own.push(m.geometry);
    }
    own.push(stone, iron);
  }

  // ---------------------------------------------------------------- Farbe auf der Fahrbahn und Fahrspuren im Schnee
  if (marks.length) {
    const pos: number[] = [],
      col: number[] = [],
      uv: number[] = [];
    const quad = (cx: number, cz: number, y: number, ux: number, uz: number, hl: number, hw: number, c: THREE.Color, a: number, type: number) => {
      const P = (s: number, o: number) => [cx + ux * s * hl + uz * o * hw, y, cz + uz * s * hl - ux * o * hw];
      const v = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)];
      const t = [[-hl, -1], [hl, -1], [hl, 1], [-hl, 1]];
      // Reihenfolge so, dass die Fläche nach oben zeigt
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(...v[i]);
        col.push(c.r, c.g, c.b, a);
        uv.push(t[i][0] + cx * 1.7 + cz * 2.3, t[i][1] + type * 4);
      }
    };
    for (const d of marks) {
      const dx = d.to!.x - d.pos.x,
        dz = d.to!.z - d.pos.z;
      const len = Math.hypot(dx, dz);
      const ux = dx / len,
        uz = dz / len;
      const y = d.pos.y + 0.022;
      const w = d.size?.x ?? 0.15;
      if (d.text === 'tyre') {
        // zwei Reifenspuren mit Profil, leicht geschlängelt
        const c = new THREE.Color(0x77838f);
        const seg = Math.max(2, Math.round(len / 2));
        const off = (s: number) => Math.sin((s / len) * Math.PI * 2) * 0.35;
        for (const side of [-1, 1])
          for (let i = 0; i < seg; i++) {
            const s0 = (i / seg) * len,
              s1 = ((i + 1) / seg) * len;
            const o0 = off(s0) + (side * w) / 2,
              o1 = off(s1) + (side * w) / 2;
            const p0 = [d.pos.x + ux * s0 + uz * o0, d.pos.z + uz * s0 - ux * o0],
              p1 = [d.pos.x + ux * s1 + uz * o1, d.pos.z + uz * s1 - ux * o1];
            const l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
            quad((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, y, (p1[0] - p0[0]) / l, (p1[1] - p0[1]) / l, l / 2 + 0.02, 0.17, c, 0.6, 1);
          }
        continue;
      }
      const c = new THREE.Color(d.color ?? 0xd9d9d2);
      const dash = d.size?.z ?? 0;
      if (!dash) quad(d.pos.x + dx / 2, d.pos.z + dz / 2, y, ux, uz, len / 2, w / 2, c, 0.85, 0);
      else for (let s = 0; s + dash <= len + 0.01; s += dash * 2) quad(d.pos.x + ux * (s + dash / 2), d.pos.z + uz * (s + dash / 2), y, ux, uz, dash / 2, w / 2, c, 0.85, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill([0, 1, 0]).flat(), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setAttribute('mk', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.MeshStandardMaterial({ name: 'marking', vertexColors: true, transparent: true, depthWrite: false, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 mk;\nvarying vec2 vMk;\nvarying vec3 vMw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMk = mk;\nvMw = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vMk;\nvarying vec3 vMw;\nfloat mh(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}\nfloat mn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mh(i),mh(i+vec2(1,0)),f.x),mix(mh(i+vec2(0,1)),mh(i+vec2(1,1)),f.x),f.y);}')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
{
  float px = length(fwidth(vMw.xz));
  if (vMk.y < 2.0) {
    // abgefahrene Farbe: Löcher und dünne Stellen, Kanten leicht ausgefranst
    float n = mn(vMw.xz * 9.0) * 0.6 + mn(vMw.xz * 31.0) * 0.4;
    float big = mn(vMw.xz * 0.7);
    diffuseColor.a *= mix(smoothstep(0.24, 0.42, n + 0.35 * big) , 0.8, smoothstep(0.02, 0.08, px));
    diffuseColor.rgb *= 0.72 + 0.28 * n;
  } else {
    // Reifenspur: Querstollen, weiche Kanten
    float e = abs(vMk.y - 4.0);
    float bar = mix(smoothstep(0.25, 0.5, abs(fract(vMk.x * 5.0 + e * 0.35) - 0.5) * 1.6), 0.55, smoothstep(0.03, 0.1, px));
    diffuseColor.a *= (1.0 - smoothstep(0.72, 1.0, e)) * (0.45 + 0.55 * bar) * (0.55 + 0.45 * mn(vMw.xz * 1.3));
  }
}`,
        );
    };
    m.customProgramCacheKey = () => 'marking1';
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'brushes:marking';
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    group.add(mesh);
    own.push(g, m);
  }

  // ---------------------------------------------------------------- Wasserbecken: dunkle Spiegelfläche mit wandernden Wellen
  if (water.length) {
    const geos = water.map((d) => {
      const w = d.to!.x - d.pos.x,
        l = d.to!.z - d.pos.z;
      return new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(d.pos.x + w / 2, d.pos.y, d.pos.z + l / 2);
    });
    const m = new THREE.MeshStandardMaterial({ name: 'water', color: 0x1b2a2a, roughness: 0.07, metalness: 0.1, transparent: true, opacity: 0.86, envMapIntensity: 1.3 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uWaterT = AMBIENT_TIME;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWaterT;\nvarying vec3 vWp;').replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec2 q = vWp.xz; float t = uWaterT;
  vec2 g = vec2(cos(q.x * 5.1 + q.y * 1.7 + t * 1.6) * 0.5 + cos(q.x * 11.0 - q.y * 7.0 - t * 2.3) * 0.35, cos(q.y * 4.7 - q.x * 2.2 + t * 1.3) * 0.5 + cos(q.y * 12.5 + q.x * 6.0 + t * 2.7) * 0.35);
  normal = normalize(normal + (viewMatrix * vec4(g.x, 0.0, g.y, 0.0)).xyz * 0.035);
}`,
      );
    };
    m.customProgramCacheKey = () => 'water1';
    const mesh = merged(geos, m, 'water');
    mesh.renderOrder = 1;
    group.add(mesh);
    own.push(mesh.geometry, m);
  }

  // ---------------------------------------------------------------- Lichthöfe und Lichtkegel im Schneetreiben (ein Draw Call)
  if (lamps.length) {
    const m = lampGlow(lamps);
    group.add(m);
    own.push(m.geometry, m.material as THREE.Material);
  }

  // ---------------------------------------------------------------- Feuer
  let fire: FireField | null = null;
  if (fires.length) {
    fire = new FireField(fires.length);
    fire.set(fires.map((d): FireSource => ({ x: d.pos.x, y: d.pos.y, z: d.pos.z, w: d.size?.x ?? 0.5, h: d.size?.y ?? 1, d: d.size?.z ?? 0.5, smoke: 0.8 })));
    group.add(fire.mesh);
    own.push(fire);
  }
  return { group, fire, dispose: () => own.forEach((o) => o.dispose()) };
}

/**
 * Lichthof (zur Kamera gedrehtes Quad) und Lichtkegel (um seine Achse zur Kamera gedrehtes Trapez) je Lampe,
 * additiv, mit weichem Rand und treibenden Schneeschwaden im Kegel. Verdeckung über den Tiefentest.
 */
function lampGlow(lamps: Decor[]): THREE.Mesh {
  const org: number[] = [],
    axis: number[] = [],
    corner: number[] = [],
    dim: number[] = [],
    col: number[] = [],
    idx: number[] = [];
  const quad = (o: number[], a: number[], w0: number, w1: number, len: number, c: THREE.Color, k: number) => {
    const b = org.length / 3;
    for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      org.push(...o);
      axis.push(...a);
      corner.push(x, y);
      dim.push(w0, w1, len);
      col.push(c.r * k, c.g * k, c.b * k);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  for (const d of lamps) {
    const yaw = d.yaw ?? 0;
    const f = (x: number, y: number, z: number) => [d.pos.x + x * Math.cos(yaw) + z * Math.sin(yaw), d.pos.y + y, d.pos.z - x * Math.sin(yaw) + z * Math.cos(yaw)];
    if (d.kind === 'lamp') {
      const c = new THREE.Color(d.color ?? 0xffe2b0);
      const o = f(0, 3.96, -1.2);
      quad(o, [0, 0, 0], 1.7, 1.7, 0, c, 0.34);
      quad(o, [0, -1, 0], 0.3, 2.1, 3.9, c, 0.2);
    } else {
      const c = new THREE.Color(d.color ?? 0xdfeaff);
      for (const x of [-0.5, 0.5]) {
        const o = f(x, 5.36, -0.22);
        quad(o, [0, 0, 0], 2.1, 2.1, 0, c, 0.36);
        const s = Math.sin(0.45),
          k = Math.cos(0.45);
        quad(o, [-Math.sin(yaw) * k, -s, -Math.cos(yaw) * k], 0.28, 3.4, 10.5, c, 0.2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(org, 3));
  g.setAttribute('axis', new THREE.Float32BufferAttribute(axis, 3));
  g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
  g.setAttribute('dim', new THREE.Float32BufferAttribute(dim, 3));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    name: 'lampGlow',
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    ...STEADY_GLOW,
    uniforms: { uTime: AMBIENT_TIME },
    vertexShader: /* glsl */ `
attribute vec3 axis; attribute vec2 corner; attribute vec3 dim; attribute vec3 tint;
varying vec3 vTint; varying vec3 vQ; varying vec3 vW;
void main() {
  vec3 p = position;
  float dist = distance(cameraPosition, position);
  vec4 mv;
  if (dim.z < 0.01) {
    mv = viewMatrix * vec4(p, 1.0);
    mv.xyz += normalize(-mv.xyz) * 0.35; // vor das Lampengehäuse
    mv.xy += vec2(corner.x, corner.y * 2.0 - 1.0) * dim.x;
    vW = p;
  } else {
    vec3 side = normalize(cross(axis, cameraPosition - p) + vec3(1e-4, 0.0, 0.0));
    p += axis * corner.y * dim.z + side * corner.x * mix(dim.x, dim.y, corner.y);
    vW = p;
    mv = viewMatrix * vec4(p, 1.0);
  }
  gl_Position = projectionMatrix * mv;
  // Dunst schwächt entfernte Lampen nur wenig; ganz nah (Kopf im Kegel) ausblenden
  vTint = tint * exp(-dist * 0.012) * (dim.z < 0.01 ? 1.0 : smoothstep(1.0, 5.0, dist));
  vQ = vec3(corner, dim.z);
}`,
    fragmentShader: /* glsl */ `
uniform float uTime;
varying vec3 vTint; varying vec3 vQ; varying vec3 vW;
float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float n3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
void main() {
  float a;
  if (vQ.z < 0.01) {
    float r = length(vec2(vQ.x, vQ.y * 2.0 - 1.0));
    float s = max(0.0, 1.0 - r);
    a = s * s * 0.8 + pow(s, 7.0) * 2.4;
  } else {
    float e = 1.0 - vQ.x * vQ.x;
    a = e * e * pow(1.0 - vQ.y, 1.5) * (0.55 + 0.9 * n3(vW * 0.9 + vec3(-uTime * 3.2, uTime * 0.8, -uTime * 1.5)));
  }
  if (a < 0.003) discard;
  gl_FragColor = vec4(vTint * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'brushes:lampGlow';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  return mesh;
}

interface ObjTools {
  /** gemeinsam genutztes Material – nicht nachträglich ändern, Besonderheiten über `extra` */
  std: (color: number, rough?: number, metal?: number, extra?: 'flat' | 'double') => THREE.MeshStandardMaterial;
  glow: (color: number, intensity?: number) => THREE.MeshStandardMaterial;
  animate: (f: (t: number, dt: number) => void) => void;
}

/** Einzelstücke der Polarstation (lokal, Ursprung unten mittig) */
export function stationObject(d: Decor, T: ObjTools): THREE.Object3D | null {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    g.add(o);
    return o;
  };
  switch (d.kind) {
    case 'dome': {
      // Radarkuppel aus Dreiecksplatten mit sichtbaren Fugen, unten auf einem Stahlring
      const r = d.size?.x || 2.6;
      const shell = new THREE.IcosahedronGeometry(r, 2);
      shell.computeVertexNormals();
      const white = T.std(0xe9edf0, 0.55, 0.05, 'flat');
      const cy = r * 0.55;
      add(shell, white, 0, cy, 0);
      const seams = new THREE.EdgesGeometry(shell, 1);
      const p = seams.getAttribute('position');
      const bars: THREE.BufferGeometry[] = [];
      const a = new THREE.Vector3(),
        b = new THREE.Vector3(),
        up = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < p.count; i += 2) {
        a.fromBufferAttribute(p, i);
        b.fromBufferAttribute(p, i + 1);
        if (a.y < -r * 0.55 && b.y < -r * 0.55) continue;
        const len = a.distanceTo(b);
        const s = new THREE.CylinderGeometry(0.022, 0.022, len, 4, 1, true);
        s.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize()));
        s.translate((a.x + b.x) / 2, (a.y + b.y) / 2 + cy, (a.z + b.z) / 2);
        bars.push(s);
      }
      seams.dispose();
      add(mergeGeometries(bars)!, T.std(0x9fa8b0, 0.5, 0.3));
      const rr = Math.sqrt(r * r - cy * cy);
      add(new THREE.CylinderGeometry(rr + 0.12, rr + 0.18, 0.28, 24), T.std(0xb0502a, 0.6, 0.3), 0, 0.14, 0);
      const lamp = add(new THREE.SphereGeometry(0.1, 8, 6), T.glow(0xff2a1a, 6), 0, cy + r + 0.08, 0);
      lamp.userData.noShadow = lamp.userData.dynamic = true;
      T.animate((t) => lamp.scale.setScalar(softPulse(t * 2.6)));
      break;
    }
    case 'floodlight': {
      // Teleskopmast (Kollision 0,16 m bis 5,2 m) auf Kreuzfuß, zwei Strahler
      const steel = T.std(0x8d969e, 0.45, 0.7),
        dark = T.std(0x2a2e33, 0.6, 0.4),
        lampM = T.glow(d.color ?? 0xdfeaff, 5);
      add(new THREE.BoxGeometry(0.16, 2.6, 0.16), steel, 0, 1.3, 0);
      add(new THREE.BoxGeometry(0.11, 2.7, 0.11), steel, 0, 3.9, 0);
      for (const a of [0, Math.PI / 2]) {
        const foot = add(new THREE.BoxGeometry(1.1, 0.07, 0.1), dark, 0, 0.035, 0);
        foot.rotation.y = a + Math.PI / 4;
      }
      add(new THREE.BoxGeometry(1.5, 0.08, 0.08), dark, 0, 5.22, 0);
      for (const x of [-0.5, 0.5]) {
        const h = new THREE.Group();
        const c = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.2), dark);
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.34, 0.02), lampM);
        l.position.z = -0.11;
        l.userData.noShadow = true;
        h.add(c, l);
        h.position.set(x, 5.4, -0.08);
        h.rotation.x = -0.45;
        g.add(h);
      }
      break;
    }
    case 'turbine': {
      // Windrad: Mast, Gondel, drei Blätter (dreht sich)
      const R = d.size?.x || 3,
        H = d.size?.y || 9;
      const white = T.std(0xdfe4e8, 0.5, 0.15);
      add(new THREE.CylinderGeometry(0.09, 0.17, H, 10), white, 0, H / 2, 0);
      const nac = add(new THREE.BoxGeometry(0.42, 0.42, 1.1), white, 0, H + 0.1, 0.15);
      nac.geometry.computeBoundingBox();
      const rotor = new THREE.Group();
      rotor.position.set(0, H + 0.1, -0.5);
      const parts: THREE.BufferGeometry[] = [new THREE.SphereGeometry(0.2, 10, 8).toNonIndexed()];
      for (let i = 0; i < 3; i++) {
        const b = new THREE.BoxGeometry(0.26, R, 0.05, 1, 4, 1);
        const p = b.getAttribute('position') as THREE.BufferAttribute;
        for (let k = 0; k < p.count; k++) {
          const f = (p.getY(k) + R / 2) / R;
          p.setX(k, p.getX(k) * (1 - 0.7 * f) + 0.05);
          p.setZ(k, p.getZ(k) + p.getX(k) * 0.35 * (1 - f));
        }
        b.computeVertexNormals();
        parts.push(b.translate(0, R / 2 + 0.12, 0).rotateZ((i * Math.PI * 2) / 3).toNonIndexed());
      }
      const blades = new THREE.Mesh(mergeGeometries(parts)!, white);
      blades.userData.noShadow = true;
      rotor.add(blades);
      rotor.userData.dynamic = true;
      g.add(rotor);
      const lamp = add(new THREE.SphereGeometry(0.09, 8, 6), T.glow(0xff2a1a, 6), 0, H + 0.42, 0.3);
      lamp.userData.noShadow = lamp.userData.dynamic = true;
      const ph = d.pos.x;
      T.animate((t, dt) => {
        rotor.rotation.z += dt * 3.4;
        lamp.scale.setScalar(softPulse(t * 2.6 + ph));
      });
      break;
    }
    case 'flag': {
      // Routenmarkierung: dünne Bambusstange mit orangem Wimpel (ohne Kollision, 3 cm dick)
      add(new THREE.CylinderGeometry(0.014, 0.018, 1.9, 6), T.std(0xb08a4a, 0.8), 0, 0.95, 0);
      const cloth = T.std(d.color ?? 0xff5a14, 0.8, 0, 'double');
      const geo = new THREE.PlaneGeometry(0.5, 0.3, 8, 1);
      const p = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const f = p.getX(i) / 0.5 + 0.5;
        p.setXYZ(i, f * 0.5, p.getY(i) * (1 - 0.55 * f) - 0.05 * f, Math.sin(f * 7) * 0.05 * f);
      }
      geo.computeVertexNormals();
      add(geo, cloth, 0, 1.72, 0);
      break;
    }
    default:
      return null;
  }
  return g;
}
