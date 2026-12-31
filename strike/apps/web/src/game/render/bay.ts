import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash32 } from '@strike/shared';
import { AMBIENT_TIME } from './ambient';
import { MOVING_ALPHA } from './blending';
import { HAZE_GLSL, type HazeUniforms } from './sea';

/**
 * Kulisse der Bucht rund um die Basis, alles selbst gebaut: die Stadt am Ufer gegenüber mit erleuchteten Fenstern,
 * Hügel dahinter, eine Schrägseilbrücke, Schiffe, Segelboote, Lieferdrohnen und ein Luftschiff. Ein Shader für alles
 * Ferne: Fenster entstehen aus der Lage auf der Fassade, der Dunst hat in jeder Richtung die Farbe des Himmels.
 */

const rnd = (i: number, k: number) => (hash32(i, k, 0x51a7) % 100000) / 100000;

/** Sammelt Quader und Prismen mit Fassadenmaßen (uv in Metern) */
class Block {
  private list: THREE.BufferGeometry[] = [];
  /** `kind`: 0 glatt, 1 Bürofassade, 2 Wohnhaus, 3 selbst leuchtend */
  add(g: THREE.BufferGeometry, color: number | THREE.Color, kind: number, seed: number) {
    const q = g.index ? g.toNonIndexed() : g;
    if (q !== g) g.dispose();
    const n = q.getAttribute('position').count,
      c = new THREE.Color(color as THREE.ColorRepresentation),
      col = new Float32Array(n * 3),
      inf = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3), inf.set([kind, seed], i * 2);
    q.setAttribute('color', new THREE.BufferAttribute(col, 3));
    q.setAttribute('info', new THREE.BufferAttribute(inf, 2));
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv', 'color', 'info'].includes(k)) q.deleteAttribute(k);
    this.list.push(q);
  }
  /** Prisma mit `seg` Seiten (4 = Quader), oben um `taper` schmaler */
  tower(x: number, y: number, z: number, w: number, d: number, h: number, yaw: number, color: number | THREE.Color, kind: number, seed: number, seg = 4, taper = 1) {
    const r = seg === 4 ? Math.SQRT1_2 : 0.5;
    const g = new THREE.CylinderGeometry(r * taper, r, h, seg, 1).toNonIndexed();
    if (seg === 4) g.rotateY(Math.PI / 4);
    g.scale(w, 1, d);
    if (seg <= 8) g.computeVertexNormals();
    const p = g.getAttribute('position'),
      nr = g.getAttribute('normal'),
      uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const nx = nr.getX(i),
        nz = nr.getZ(i),
        l = Math.hypot(nx, nz);
      // auf Dächern keine Fenster
      if (l < 0.5) uv.setXY(i, -1, -1);
      else uv.setXY(i, 500 + (p.getX(i) * nz - p.getZ(i) * nx) / l, p.getY(i) + h / 2);
    }
    this.add(g.rotateY(yaw).translate(x, y + h / 2, z), color, kind, seed);
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, kind = 0, yaw = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    this.add(g.rotateY(yaw).translate(x, y + h / 2, z), color, kind, 0);
  }
  build() {
    const g = mergeGeometries(this.list)!;
    for (const x of this.list) x.dispose();
    this.list = [];
    return g;
  }
}

const VERT = /* glsl */ `
attribute vec2 info;
varying vec3 vW, vN, vC;
varying vec2 vUv2;
varying vec2 vInfo;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vC = color;
  vUv2 = uv;
  vInfo = info;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAG = /* glsl */ `
${HAZE_GLSL}
uniform vec3 uSun, uSunCol, uAmb;
uniform float uT, uAlpha, uGlow, uLate;
varying vec3 vW, vN, vC;
varying vec2 vUv2;
varying vec2 vInfo;
float h1(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
void main() {
  vec3 toEye = cameraPosition - vW;
  float dist = length(toEye);
  vec3 v = toEye / dist, n = normalize(vN);
  float nl = max(0.0, dot(n, uSun));
  vec3 alb = vC;
  vec3 glow = vec3(0.0);
  float kind = vInfo.x;
  if (kind > 2.5) glow = vC * 3.2 * uGlow, alb = vec3(0.0);
  float glass = 0.0;
  if (kind > 0.5 && kind < 2.5 && vUv2.x > 0.0) {
    bool office = kind < 1.5;
    vec2 cell = office ? vec2(3.4, 4.1) : vec2(5.2, 3.3);
    vec2 g = vUv2 / cell, id = floor(g), f = fract(g), e = vec2(fwidth(g.x), fwidth(g.y)) + 0.001;
    // in der Ferne werden Fenster kleiner als ein Bildpunkt: dort der Mittelwert
    float near = 1.0 - smoothstep(0.3, 0.85, max(e.x, e.y));
    // Büroturm: durchgehende Glasbänder mit feinen Pfosten; Wohnhaus: einzelne Fenster
    vec2 lo = office ? vec2(0.035, 0.2) : vec2(0.24, 0.26), hi = office ? vec2(0.965, 0.98) : vec2(0.76, 0.8);
    vec2 in2 = smoothstep(lo - e, lo + e, f) * smoothstep(hi + e, hi - e, f);
    float win = mix((hi.x - lo.x) * (hi.y - lo.y), in2.x * in2.y, near);
    // Lichter: je Raum einige Achsen breit, dazu wenige ganze Geschosse
    float room = h1(vec2(floor(id.x / 3.0), id.y) + vInfo.y * 57.0), floorOn = step(0.93, h1(vec2(id.y, vInfo.y * 91.0)));
    // abends gehen nach und nach mehr Lichter an, spät in der Nacht die meisten wieder aus
    float dark = 1.0 - (office ? 0.14 + uLate * 0.2 : 0.26 + uLate * 0.36);
    float lit = max(step(dark, room), office ? floorOn : 0.0);
    lit = mix(1.0 - dark, lit, near);
    vec3 lamp = mix(vec3(1.0, 0.68, 0.36), vec3(0.86, 0.92, 1.0), step(0.8, h1(vec2(floor(id.x / 3.0) + 9.0, id.y) + vInfo.y)));
    glass = win;
    alb = mix(alb, alb * vec3(0.1, 0.13, 0.17), win);
    glow += lamp * win * lit * (0.3 + 0.5 * h1(id + 7.0)) * 0.9 * uGlow;
  }
  vec3 col = alb * (uAmb * (0.62 + 0.38 * n.y) + uSunCol * nl / 3.14159);
  // Glas spiegelt den Himmel, flach gesehen und zur Sonne hin golden
  vec3 R = reflect(-v, n);
  float F = 0.06 + 0.94 * pow(1.0 - max(0.0, dot(n, v)), 5.0);
  if (glass > 0.0) {
    vec3 s = skyAt(normalize(vec3(R.x, abs(R.y) + 0.05, R.z)), 3.0);
    float spec = pow(max(0.0, dot(R, uSun)), 90.0);
    col += glass * (s * (0.22 + F * 0.78) + uSunCol * spec * 1.6);
  }
  col += glow;
  gl_FragColor = vec4(haze(col, toEye, dist), uAlpha);
}`;

export interface Bay {
  group: THREE.Group;
  animate: (t: number) => void;
  /** Licht der Uhrzeit; `glow` Stärke der Lampen, `late` wie viele Fenster hell sind (0 wie am Tag, 1 am Abend) */
  setDaylight(dir: readonly number[], sun: THREE.Color, amb: THREE.Color, glow: number, late: number): void;
  dispose(): void;
}

/** Zielpunkt auf der Küste gegenüber: Winkel (atan2(z, x)) und Entfernung */
const polar = (a: number, r: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];

export function buildBay(o: { sea: number; sun: THREE.Vector3; sunCol: THREE.Color; amb: THREE.Color; haze: HazeUniforms; detail: number; screen: THREE.Texture | null }): Bay {
  const group = new THREE.Group();
  group.name = 'bay';
  const day = { uSun: { value: o.sun.clone().normalize() }, uSunCol: { value: o.sunCol }, uAmb: { value: o.amb }, uGlow: { value: 1 }, uLate: { value: 0 } };
  const mk = (alpha: number) =>
    new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      vertexColors: true,
      uniforms: { ...o.haze, ...day, uT: AMBIENT_TIME, uAlpha: { value: alpha } },
    });
  const still = mk(1),
    drift = mk(MOVING_ALPHA);
  const trash: { dispose(): void }[] = [still, drift];
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, name: string) => {
    const q = new THREE.Mesh(g, m);
    q.name = `brushes:bay:${name}`;
    trash.push(g);
    return q;
  };
  const S = o.sea;

  // ------------------------------------------------------------------ Stadt: von Norden über Osten bis Südosten
  const b = new Block();
  const COOL = [0xb9c2cc, 0x8f9cab, 0xd6d2ca, 0xa8a49c, 0x7d8894, 0xc9bfae, 0x5f6b78];
  const peaks: [number, number, number][] = [
    [-0.98, 0.17, 215], // Hochhausviertel hinter der Arena
    [-0.42, 0.12, 150],
    [0.12, 0.16, 118],
  ];
  // Reihen hintereinander mit Gassen dazwischen: vorn niedrig, hohe Türme in der zweiten bis vierten Reihe
  const ROWS: [number, number, number][] = o.detail > 0.5 ? [[292, 40, 0.3], [326, 34, 0.72], [372, 32, 1], [430, 30, 0.95], [505, 30, 0.8]] : [[292, 28, 0.3], [340, 24, 0.85], [430, 22, 0.95]];
  const spots: [number, number, number][] = [];
  ROWS.forEach(([r, k, tall], j) => {
    for (let i = 0; i < k; i++) spots.push([-1.52 + 2.05 * ((i + 0.5 + (rnd(i, j + 80) - 0.5) * 0.7) / k), r + (rnd(i, j + 90) - 0.5) * 22, tall]);
  });
  for (let i = 0; i < spots.length; i++) {
    const [a, r, tall] = spots[i];
    const [x, z] = polar(a, r);
    let peak = 0;
    for (const [pa, pw, ph] of peaks) peak += ph * Math.exp(-(((a - pa) / pw) ** 2));
    const h = Math.max(9, 14 + 16 * rnd(i, 2) + peak * tall * Math.pow(rnd(i, 3), 1.35) * 1.05);
    const w = 12 + rnd(i, 4) * 9 + h * 0.045,
      d = w * (0.75 + rnd(i, 5) * 0.5),
      yaw = -a + (rnd(i, 6) - 0.5) * 0.7;
    const col = new THREE.Color(COOL[Math.floor(rnd(i, 7) * COOL.length)]).multiplyScalar(0.72 + rnd(i, 8) * 0.4);
    const kind = h > 45 || rnd(i, 9) > 0.55 ? 1 : 2,
      seed = Math.floor(rnd(i, 10) * 97);
    const seg = h > 60 ? [4, 4, 8, 6, 4][Math.floor(rnd(i, 11) * 5)] : 4;
    b.tower(x, S, z, w, d, h * (h > 60 ? 0.72 : 1), yaw, col, kind, seed, seg, h > 90 && rnd(i, 12) > 0.6 ? 0.82 : 1);
    if (h > 60) {
      b.tower(x, S + h * 0.72, z, w * 0.72, d * 0.72, h * 0.28, yaw, col, kind, seed + 3, seg, rnd(i, 13) > 0.6 ? 0.6 : 1);
      // Dachkante leuchtet, Antenne mit Warnlicht
      const edge = [0xff8a3c, 0x46c8ff, 0xffe2b0, 0xff8a3c][Math.floor(rnd(i, 14) * 4)];
      if (rnd(i, 15) > 0.45) b.tower(x, S + h * 0.72 - 0.9, z, w * 1.015, d * 1.015, 1, yaw, edge, 3, 0, seg);
      if (rnd(i, 16) > 0.55) {
        b.box(x, S + h, z, 0.9, h * 0.16, 0.9, 0x9aa2aa);
        b.box(x, S + h * 1.16, z, 1.6, 1.6, 1.6, 0xff3020, 3);
      }
    } else if (rnd(i, 17) > 0.5) b.box(x + 2, S + h, z, w * 0.3, 2.6, d * 0.3, 0x8d9298, 0, yaw);
  }
  // Wahrzeichen der Stadt: der Signalturm, eine schlanke Nadel mit drei Lichtringen
  {
    const [x, z] = polar(-0.84, 372);
    b.tower(x, S, z, 22, 22, 150, 0.3, 0xdfe5ea, 1, 41, 8, 0.55);
    b.tower(x, S + 150, z, 12, 12, 88, 0.3, 0xe8edf0, 0, 0, 8, 0.16);
    for (const [y, r] of [[118, 19], [152, 17], [178, 11]] as const) {
      b.add(new THREE.TorusGeometry(r, 1.5, 8, 40).rotateX(Math.PI / 2).translate(x, S + y, z), 0xf2f5f7, 0, 0);
      b.add(new THREE.TorusGeometry(r + 0.6, 0.7, 6, 40).rotateX(Math.PI / 2).translate(x, S + y - 1.7, z), 0xff7a26, 3, 0);
    }
  }
  // Ufer: Kaimauer, Baumband, Straßenlichter
  const shore = (a0: number, a1: number, r: number) => {
    const k = Math.ceil((a1 - a0) * 22);
    for (let i = 0; i < k; i++) {
      const a = a0 + ((a1 - a0) * (i + 0.5)) / k,
        [x, z] = polar(a, r + 170),
        w = (a1 - a0) * (r + 170) * 1.04;
      b.box(x, S - 2, z, 340, 4.6, w / k, 0x7a766c, 0, -a);
      const [tx, tz] = polar(a, r + 6);
      b.box(tx, S + 2.6, tz, 7, 3 + rnd(i, 30) * 4, (w / k) * 0.62, 0x2f4028, 0, -a);
      for (let q = 0; q < 3; q++) {
        const [lx, lz] = polar(a + (q - 1) * 0.0145, r + 1.5);
        b.box(lx, S + 7, lz, 0.7, 0.7, 0.7, 0xffc27a, 3);
      }
    }
  };
  shore(-1.58, 0.6, 268);
  group.add(mesh(b.build(), still, 'city'));

  // ------------------------------------------------------------------ Hügel hinter der Stadt und flache Inseln im Westen
  {
    const ridge = (a0: number, a1: number, r: number, h: number, seed: number, color: number) => {
      const seg = 90,
        pos: number[] = [],
        idx: number[] = [];
      const f = (t: number) => {
        let v = 0,
          amp = 1;
        for (let k = 0; k < 5; k++, amp *= 0.5) {
          const u = t * (3 + seed * 0.13) * Math.pow(2.1, k) + seed * 7.7 + k * 3.1,
            i = Math.floor(u),
            q = u - i,
            s = q * q * (3 - 2 * q);
          v += amp * (rnd(i, 60 + k + seed) * (1 - s) + rnd(i + 1, 60 + k + seed) * s);
        }
        return v / 1.94;
      };
      for (let i = 0; i <= seg; i++) {
        const t = i / seg,
          a = a0 + (a1 - a0) * t,
          e = Math.min(1, Math.min(t, 1 - t) * 6);
        const top = h * (0.25 + 0.95 * f(t)) * e * e * (3 - 2 * e);
        const [x0, z0] = polar(a, r),
          [x1, z1] = polar(a, r + top * 2.2 + 1);
        pos.push(x0, S - 1, z0, x1, S + top, z1);
        if (i < seg) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
      const nr = g.getAttribute('normal') as THREE.BufferAttribute;
      for (let i = 0; i < nr.count; i++) if (nr.getY(i) < 0) nr.setXYZ(i, -nr.getX(i), -nr.getY(i), -nr.getZ(i));
      hills.add(g, color, 0, 0);
    };
    const hills = new Block();
    ridge(-1.75, 0.95, 660, 150, 1, 0x4c5a44);
    ridge(-1.35, 0.4, 840, 235, 2, 0x55614f);
    ridge(1.9, 2.75, 700, 70, 3, 0x4c5a44);
    ridge(-2.35, -1.95, 760, 95, 4, 0x505d49);
    const g = hills.build();
    const m = mk(1);
    m.side = THREE.DoubleSide;
    trash.push(m);
    group.add(mesh(g, m, 'hills'));
  }

  // ------------------------------------------------------------------ Schrägseilbrücke über die Bucht
  {
    const q = new Block();
    const A = new THREE.Vector3(...([polar(0.5, 300)[0], 0, polar(0.5, 300)[1]] as [number, number, number])),
      B = new THREE.Vector3(-150, 0, 500);
    const dir = B.clone().sub(A),
      L = dir.length();
    dir.normalize();
    const yaw = Math.atan2(-dir.z, dir.x),
      side = new THREE.Vector3(-dir.z, 0, dir.x);
    const at = (s: number, off = 0) => A.clone().addScaledVector(dir, s).addScaledVector(side, off);
    const deckY = (s: number) => S + 17 + 9 * Math.sin((Math.PI * Math.min(Math.max(s, 0), L)) / L);
    for (let i = 0; i < 40; i++) {
      const s0 = (L * i) / 40,
        s1 = (L * (i + 1)) / 40,
        c = at((s0 + s1) / 2),
        y0 = deckY(s0),
        y1 = deckY(s1);
      const g = new THREE.BoxGeometry(L / 40 + 0.4, 2, 15).rotateZ(Math.atan2(y1 - y0, L / 40)).rotateY(yaw);
      q.add(g.translate(c.x, (y0 + y1) / 2, c.z), 0xdad6cc, 0, 0);
      for (const o2 of [-7.6, 7.6]) {
        const l = at((s0 + s1) / 2, o2);
        q.box(l.x, (y0 + y1) / 2 + 1.1, l.z, L / 40 + 0.3, 0.32, 0.3, 0xff8a3c, 3, yaw);
      }
      if (i % 4 === 0 && i) q.box(at(s0).x, S - 2, at(s0).z, 4, y0 - S + 1, 9, 0xb9b4a8, 0, yaw);
    }
    for (const f of [0.31, 0.69]) {
      const s = L * f,
        H = 92;
      for (const o2 of [-8.6, 8.6]) {
        // Pylon in A-Form
        const foot = at(s, o2 * 1.25),
          top = at(s, o2 * 0.12);
        const v0 = new THREE.Vector3(foot.x, S - 2, foot.z),
          v1 = new THREE.Vector3(top.x, S + H, top.z);
        const g = new THREE.CylinderGeometry(1.5, 2.6, v0.distanceTo(v1), 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v1.clone().sub(v0).normalize()));
        q.add(g.translate((v0.x + v1.x) / 2, (v0.y + v1.y) / 2, (v0.z + v1.z) / 2), 0xf0ece2, 0, 0);
        for (let k = 1; k <= 9; k++)
          for (const sg of [-1, 1]) {
            const e = at(s + sg * k * 11.5, o2 * 0.88),
              w0 = new THREE.Vector3(top.x, S + H - 3 - k * 2.6, top.z),
              w1 = new THREE.Vector3(e.x, deckY(s + sg * k * 11.5) + 1, e.z);
            const c = new THREE.CylinderGeometry(0.2, 0.2, w0.distanceTo(w1), 4).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), w1.clone().sub(w0).normalize()));
            q.add(c.translate((w0.x + w1.x) / 2, (w0.y + w1.y) / 2, (w0.z + w1.z) / 2), 0xe8e2d6, 0, 0);
          }
      }
      const t = at(s);
      q.box(t.x, S + H, t.z, 1.8, 1.8, 1.8, 0xff3020, 3);
    }
    group.add(mesh(q.build(), still, 'bridge'));
  }

  // ------------------------------------------------------------------ Schiffe
  const movers: ((t: number) => void)[] = [];
  const ship = () => {
    const q = new Block();
    const hull = new THREE.Shape();
    hull.moveTo(-46, 0).lineTo(44, 0).lineTo(54, 9.5).lineTo(-48, 9.5).lineTo(-46, 0);
    const g = new THREE.ExtrudeGeometry(hull, { depth: 15, bevelEnabled: false }).translate(0, 0, -7.5);
    q.add(g, 0x27394a, 0, 0);
    q.box(2, 9.5, 0, 100, 0.8, 15.4, 0xd8d2c6);
    const C = [0xb5492e, 0x2f6f8f, 0xc9a13a, 0x8b9096, 0x3f7a52, 0xd9d4c8];
    for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) for (let y = 0; y < 2 + Math.floor(rnd(i * 3 + k, 40) * 3); y++) q.box(-22 + i * 8, 10.3 + y * 2.7, -4.8 + k * 4.8, 7.7, 2.6, 4.5, C[Math.floor(rnd(i * 9 + k * 3 + y, 41) * 6)]);
    q.tower(-38, 10, 0, 9, 13, 15, 0, 0xf0ece2, 2, 5);
    q.box(-38, 25, 0, 3, 5, 3, 0xff7a26);
    q.box(-38, 30, 0, 0.8, 0.8, 0.8, 0xffffff, 3);
    return q.build();
  };
  const sg = ship();
  trash.push(sg);
  for (const [r, a0, w] of [[430, 2.4, 0.0034], [560, -2.2, -0.0026]] as const) {
    const m = new THREE.Mesh(sg, drift);
    m.name = 'brushes:bay:ship';
    group.add(m);
    movers.push((t) => {
      // zwischen den Inseln im Westen hin und her, ohne die Stadt oder die Brücke zu kreuzen
      const s = Math.sin(t * Math.abs(w) + a0),
        a = Math.PI + s * 0.95;
      m.position.set(Math.cos(a) * r, S - 1.2, Math.sin(a) * r);
      m.rotation.y = -a + (Math.cos(t * Math.abs(w) + a0) > 0 ? -Math.PI / 2 : Math.PI / 2);
    });
  }
  // Segelboote ankern und kreuzen in der Bucht
  const yacht = (sail: number) => {
    const q = new Block();
    const h = new THREE.Shape();
    h.moveTo(-5, 0).lineTo(4, 0).lineTo(6.4, 1.5).lineTo(-5.4, 1.5).lineTo(-5, 0);
    q.add(new THREE.ExtrudeGeometry(h, { depth: 2.6, bevelEnabled: false }).translate(0, 0, -1.3), 0xf6f3ec, 0, 0);
    q.box(-1, 1.5, 0, 4.6, 0.7, 1.7, 0xc98f52);
    q.box(0.6, 1.5, 0, 0.16, 14, 0.16, 0xd8dadc);
    const tri = (x0: number, x1: number, y0: number, y1: number, belly: number) => {
      const k = 6,
        pos: number[] = [];
      const P = (u: number, v: number): [number, number, number] => [x0 + (x1 - x0) * u * (1 - v), y0 + (y1 - y0) * v, belly * Math.sin(Math.PI * u) * (1 - v) * 1.1];
      for (let i = 0; i < k; i++)
        for (let j = 0; j < k; j++) {
          const A = P(i / k, j / k),
            B2 = P((i + 1) / k, j / k),
            C2 = P((i + 1) / k, (j + 1) / k),
            D = P(i / k, (j + 1) / k);
          pos.push(...A, ...B2, ...C2, ...A, ...C2, ...D, ...A, ...C2, ...B2, ...A, ...D, ...C2);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
      q.add(g, sail, 0, 0);
    };
    tri(0.4, -4.8, 2.6, 15, 0.9);
    tri(0.9, 5.8, 2.2, 13, 0.8);
    q.box(0.6, 15.5, 0, 0.25, 0.25, 0.25, 0xffe0b0, 3);
    return q.build();
  };
  const sails = [0xfbf6ea, 0xff8a3c, 0xfbf6ea, 0x9fd8e8];
  for (let i = 0; i < 6; i++) {
    const m = mesh(yacht(sails[i % 4]), drift, 'yacht');
    group.add(m);
    const [cx, cz] = polar([2.75, 3.35, 3.9, 1.95, 1.2, 2.3][i], [150, 205, 175, 190, 165, 270][i]);
    movers.push((t) => {
      const w = 0.018 + rnd(i, 50) * 0.012,
        R = 26 + rnd(i, 51) * 30,
        a = t * w + i * 2.1;
      m.position.set(cx + Math.cos(a) * R, S - 0.35 + Math.sin(t * 0.8 + i) * 0.12, cz + Math.sin(a) * R * 0.6);
      m.rotation.set(Math.sin(t * 0.7 + i) * 0.03, -a - Math.PI / 2, 0.09 + Math.sin(t * 0.9 + i * 2) * 0.03, 'YXZ');
    });
  }

  // ------------------------------------------------------------------ Luftschiff und Lieferdrohnen
  {
    const q = new Block();
    q.add(new THREE.SphereGeometry(1, 28, 18).scale(21, 5.6, 5.6), 0xeef0f0, 0, 0);
    for (const [y, z, rx] of [[5, 0, 0], [-5, 0, 0], [0, 5, 1], [0, -5, 1]] as const) q.box(-18, y * 0.75 - (rx ? 0.1 : 1.6), z * 0.75, 6, rx ? 0.24 : 3.4, rx ? 3.6 : 0.24, 0xff7a26);
    q.box(2, -7.2, 0, 8, 1.9, 2.2, 0x2a3138);
    q.box(2.2, -6.6, 0, 7.6, 0.7, 2.3, 0xffd9a0, 3);
    for (const s of [-1, 1]) q.box(-4, -5.4, s * 4, 2, 1.1, 1.1, 0x3a4148);
    const ship2 = new THREE.Group();
    ship2.add(mesh(q.build(), drift, 'airship'));
    if (o.screen) {
      // Schriftzug auf beiden Flanken
      const mat = new THREE.MeshBasicMaterial({ map: o.screen, transparent: true, depthWrite: false, color: new THREE.Color(1.7, 1.7, 1.7) });
      trash.push(mat);
      for (const s of [-1, 1]) {
        const g = new THREE.PlaneGeometry(22, 4.4, 22, 6);
        const p = g.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i),
            y = p.getY(i) + 0.4,
            r = 5.68 * Math.sqrt(Math.max(0, 1 - (x / 21.2) ** 2));
          p.setXYZ(i, x * s, y, s * Math.sqrt(Math.max(0, r * r - y * y)));
        }
        trash.push(g);
        const w = new THREE.Mesh(g, mat);
        w.name = 'brushes:bay:name';
        ship2.add(w);
      }
    }
    group.add(ship2);
    movers.push((t) => {
      const a = t * 0.011 - 1.9;
      ship2.position.set(Math.cos(a) * 128, 52 + Math.sin(t * 0.21) * 1.6, Math.sin(a) * 128 - 10);
      ship2.rotation.set(0, -a - Math.PI / 2, Math.sin(t * 0.17) * 0.02);
    });
  }
  const dr = new Block();
  dr.box(0, -0.16, 0, 0.8, 0.26, 0.5, 0xe9ecee);
  dr.box(0, -0.62, 0, 0.62, 0.44, 0.5, 0xc98f52);
  for (const [x, z] of [[-0.6, -0.5], [0.6, -0.5], [-0.6, 0.5], [0.6, 0.5]]) {
    dr.box(x * 0.6, 0.02, z * 0.6, 0.62, 0.05, 0.06, 0x333a40, 0, Math.atan2(-z, x));
    dr.add(new THREE.CylinderGeometry(0.36, 0.36, 0.02, 14).translate(x, 0.12, z), 0x59636b, 0, 0);
  }
  dr.box(0.42, -0.1, 0, 0.06, 0.06, 0.3, 0x46d8ff, 3);
  dr.box(-0.42, -0.1, 0, 0.06, 0.06, 0.2, 0xff4020, 3);
  const dg = dr.build();
  trash.push(dg);
  const drones = Math.round(4 + 6 * o.detail);
  for (let i = 0; i < drones; i++) {
    const m = new THREE.Mesh(dg, drift);
    m.name = 'brushes:bay:drone';
    group.add(m);
    const R = 24 + rnd(i, 70) * 34,
      y = 15 + rnd(i, 71) * 11,
      w = (0.045 + rnd(i, 72) * 0.05) * (i % 2 ? 1 : -1),
      ph = rnd(i, 73) * 6.3,
      e = 0.7 + rnd(i, 74) * 0.5;
    movers.push((t) => {
      const a = ph + t * w;
      m.position.set(Math.cos(a) * R, y + Math.sin(t * 0.6 + i) * 0.7, Math.sin(a) * R * e);
      m.rotation.set(0, Math.atan2(-Math.cos(a) * R * e * Math.sign(w), -Math.sin(a) * R * Math.sign(w)), -0.14, 'YXZ');
    });
  }

  const signs = trash.filter((x): x is THREE.MeshBasicMaterial => x instanceof THREE.MeshBasicMaterial);
  return {
    group,
    setDaylight: (dir, sun, amb, glow, late) => {
      day.uSun.value.set(dir[0], dir[1], dir[2]);
      day.uSunCol.value.copy(sun);
      day.uAmb.value.copy(amb).multiplyScalar(1 / Math.PI);
      day.uGlow.value = glow;
      day.uLate.value = late;
      for (const m of signs) m.color.setScalar(0.2 + 2 * glow);
    },
    animate: (t) => {
      for (const f of movers) f(t);
    },
    dispose: () => {
      for (const x of trash) x.dispose();
    },
  };
}
