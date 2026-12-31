import * as THREE from 'three';
import { FLOOR, WHEEL, type HubPiece } from '@strike/shared';
import type { Col, PlaceKit, PlaceMat } from '../placeKit';
import { beam, bulb, DRIFT, festoon, grain, HEMP, HULL, hullSkin, paint, plank, rnd, sagging, seedOf, tint, trunk, V, type Build, type Low } from './lowtideBuild';

/**
 * LUNA PIER. Alles hier stand früher woanders: das Rad auf einem Rummel, die Boote im Hafen, die Boxen in einer Kirche.
 * Farben sind einmal zu oft überstrichen, Schilder von Hand gemalt. Ortskoordinaten wie in lowtideBuild.ts.
 */
const PI = Math.PI;
const CREAM = 0xe4dac3,
  CORAL = 0xb5432e,
  SEA = 0x3c7a76,
  MUSTARD = 0xd39a34,
  IRON = 0x2c4643,
  LAMP = 0xffc27a;

/** Rundstab von a nach b */
export function rod(k: PlaceKit, mat: PlaceMat, a: THREE.Vector3, b: THREE.Vector3, r: number, color: Col, seg = 7, shade = 1) {
  const d = b.clone().sub(a),
    L = d.length(),
    g = new THREE.CylinderGeometry(r, r, L, seg, 1, seg < 8),
    uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 3.2, (uv.getY(i) * L) / 2 + a.x * 0.37);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
  k.add(mat, g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color, shade);
}
/** Fachwerkträger mit quadratischem Querschnitt */
function girder(k: PlaceKit, a: THREE.Vector3, b: THREE.Vector3, w: number, r: number, color: Col, bay = 0.6, mat: PlaceMat = 'lack') {
  const dir = b.clone().sub(a),
    L = dir.length();
  dir.normalize();
  const side = Math.abs(dir.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0).cross(dir).normalize(),
    up = dir.clone().cross(side).normalize(),
    n = Math.max(2, Math.round(L / bay)),
    at = (t: number, q: number) => a.clone().addScaledVector(dir, t * L).addScaledVector(side, ([-1, 1, 1, -1][q % 4] * w) / 2).addScaledVector(up, ([-1, -1, 1, 1][q % 4] * w) / 2);
  for (let q = 0; q < 4; q++) {
    rod(k, mat, at(0, q), at(1, q), r, color, 8);
    for (let i = 0; i < n; i++) rod(k, mat, at(i / n, i % 2 ? q : q + 1), at((i + 1) / n, i % 2 ? q + 1 : q), r * 0.5, color, 5, 0.9);
  }
}

// ------------------------------------------------------------------ Steg

const pier: Build = (c, p) => {
  const { x: w, z: d } = p.size!,
    s = seedOf(p),
    sea = -2.4 - p.pos.y;
  for (const q of [-1, 1]) {
    beam(c, 0, -0.42, q * (d / 2 - 0.07), w + 0.06, 0.4, 0.16, DRIFT, 0.8);
    beam(c, q * (w / 2 - 0.07), -0.42, 0, 0.16, 0.4, d + 0.06, DRIFT, 0.76);
  }
  const nx = Math.max(1, Math.round(w / 4.4)),
    nz = Math.max(1, Math.round(d / 4.4)),
    X = (i: number) => -w / 2 + 0.3 + (i * (w - 0.6)) / nx,
    Z = (j: number) => -d / 2 + 0.3 + (j * (d - 0.6)) / nz;
  const pile = (x: number, z: number, i: number) => {
    const g = trunk([V(x + (rnd(s, i) - 0.5) * 0.1, sea - 1.6, z + (rnd(s, i + 40) - 0.5) * 0.1), V(x, sea * 0.5, z), V(x, -0.18, z)], () => 0.175 + rnd(s, i + 80) * 0.03, s + i, { seg: 9, around: 10, rough: 0.1 }),
      q = g.getAttribute('position'),
      col = new Float32Array(q.count * 3);
    // nass und bewachsen bis zur Flutlinie, darüber trocken
    for (let v = 0; v < q.count; v++) {
      const wet = 1 - THREE.MathUtils.smoothstep(q.getY(v), sea + 0.35, sea + 0.95);
      col.set([0, 1, 2].map((e) => DRIFT[e] * (0.78 - 0.5 * wet) * [1, 1 + 0.16 * wet, 1 - 0.1 * wet][e]), v * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    c.k.add('drift', g);
  };
  let n = 0;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) if (!i || i === nx || !j || j === nz) pile(X(i), Z(j), n++);
  // Kreuze zwischen den Randpfählen
  const cross = (a: THREE.Vector3, b: THREE.Vector3, i: number) => {
    for (const [u, v] of [[sea + 0.3, -0.45], [-0.45, sea + 0.3]]) c.k.add('drift', trunk([V(a.x, u, a.z), V(b.x, v, b.z)], () => 0.065, s + i, { seg: 3, around: 6, rough: 0.08 }), DRIFT, 0.55 + 0.15 * rnd(s, i));
  };
  for (const z of [Z(0) - 0.16, Z(nz) + 0.16]) for (let i = 0; i < nx; i++) cross(V(X(i), 0, z), V(X(i + 1), 0, z), i + (z > 0 ? 50 : 0));
  for (const x of [X(0) - 0.16, X(nx) + 0.16]) for (let j = 0; j < nz; j++) cross(V(x, 0, Z(j)), V(x, 0, Z(j + 1)), j + 100 + (x > 0 ? 50 : 0));
  // Autoreifen als Fender, wo Boote anlegen
  if (w > 20)
    for (let i = 0; i < 6; i++) {
      const x = -w / 2 + 3 + (i * (w - 6)) / 5 + (rnd(s, i + 200) - 0.5);
      c.k.add('plain', new THREE.TorusGeometry(0.24, 0.1, 9, 22).rotateZ(rnd(s, i) * 3).translate(x, -1.05 - rnd(s, i + 210) * 0.25, d / 2 + 0.13), 0x17181a);
      c.k.tube('cloth', [V(x, -0.82, d / 2 + 0.12), V(x + 0.02, -0.02, d / 2 + 0.04)], 0.014, HEMP, 4, 5);
    }
};

const pierrail: Build = (c, p) => {
  const L = p.size!.x,
    H = p.size!.y,
    s = seedOf(p),
    fence = p.text === 'fence',
    paintC: Col = fence ? CORAL : IRON,
    n = Math.max(1, Math.round(L / 1.9));
  for (let i = 0; i <= n; i++) {
    const x = -L / 2 + 0.06 + ((L - 0.12) * i) / n;
    c.k.lathe('lack', x, 0, 0, [[0.075, 0], [0.075, 0.03], [0.045, 0.055], [0.03, 0.12], [0.026, H * 0.52], [0.04, H * 0.55], [0.026, H * 0.58], [0.026, H - 0.09], [0.048, H - 0.05]], paintC, 0.85 + 0.3 * rnd(s, i), 10);
    if (fence) c.k.sphere('lack', x, H, 0, 0.05, CREAM, 1, 1);
  }
  for (const y of [H * 0.24, H * 0.55]) c.k.cyl('lack', 0, y, 0, 0.017, 0.017, L - 0.1, paintC, 1, 7, 'x');
  if (fence) {
    for (let i = 0, m = Math.round(L / 0.16); i < m; i++) c.k.cyl('lack', -L / 2 + ((i + 0.5) * L) / m, H * 0.24, 0, 0.008, 0.008, H * 0.31, paintC, 0.9, 5);
    c.k.cyl('lack', 0, H, 0, 0.022, 0.022, L - 0.1, CREAM, 1, 8, 'x');
    return;
  }
  // Handlauf: blank gegriffen
  const m = Math.max(1, Math.round(L / 3.8));
  for (let i = 0; i < m; i++) beam(c, -L / 2 + ((i + 0.5) * L) / m, H - 0.05, 0, L / m - 0.008, 0.05, 0.13, DRIFT, 1.05 + 0.3 * rnd(s, i + 30));
  // geschwungene Bänder in jedem zweiten Feld
  for (let i = 0; i < n; i += 2) {
    const x0 = -L / 2 + 0.06 + ((L - 0.12) * i) / n,
      w = (L - 0.12) / n;
    c.k.tube('lack', Array.from({ length: 9 }, (_, j) => V(x0 + (w * j) / 8, H * (0.395 + 0.12 * Math.sin((j / 8) * PI * 2)), 0)), 0.01, paintC, 18, 5);
  }
};

const pierlamp: Build = (c, p) => {
  const h = p.size!.y;
  c.k.lathe('lack', 0, 0, 0, [[0.17, 0], [0.17, 0.06], [0.12, 0.12], [0.13, 0.42], [0.075, 0.5], [0.06, 0.62], [0.045, h * 0.6], [0.06, h * 0.62], [0.042, h * 0.65], [0.036, h - 0.24], [0.09, h - 0.17], [0.1, h - 0.13]], IRON, 1, 16);
  for (const q of [-1, 1]) c.k.tube('lack', [V(q * 0.03, h - 0.55, 0), V(q * 0.2, h - 0.42, 0), V(q * 0.26, h - 0.2, 0), V(q * 0.2, h - 0.14, 0)], 0.012, IRON, 10, 6);
  // milchige Kugel mit Hut
  c.k.add('glass', new THREE.SphereGeometry(0.19, 20, 14).translate(0, h + 0.05, 0), 0xfff2dc, 1);
  c.k.lathe('lack', 0, h + 0.2, 0, [[0.13, 0], [0.12, 0.03], [0.05, 0.08], [0.018, 0.12], [0.012, 0.2]], IRON, 1, 14);
  bulb(c, 0, h + 0.05, 0, 0.1, 1.5, LAMP);
};

const lightline: Build = (c, p) => {
  const to = V(p.to!.x - p.pos.x, p.to!.y - p.pos.y, p.to!.z - p.pos.z);
  festoon(c, V(0, 0, 0), to, 0.25 + to.length() * 0.028, 0.5);
};

/** Der Mond trägt Kopfhörer. `R` = Halbmesser; Mitte im Ursprung, Gesicht nach +x, Vorderseite +z */
function moon(c: Low, k: PlaceKit, at: THREE.Vector3, R: number, flip: boolean) {
  const m = new THREE.Matrix4().makeRotationY(flip ? PI : 0).setPosition(at),
    put = (mat: PlaceMat, g: THREE.BufferGeometry, col: Col, sh = 1) => {
      const uv = g.getAttribute('uv');
      if (mat === 'lack') for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * R) / 2 + 0.13, (uv.getY(i) * R) / 2 + 0.62);
      k.add(mat, g.applyMatrix4(m), col, sh);
    },
    sh = new THREE.Shape(),
    f = [[0.44, 0.9], [0.12, 0.66], [-0.02, 0.36], [0, 0.18], [0.3, -0.04], [0.09, -0.13], [0.17, -0.22], [0.06, -0.28], [0.14, -0.37], [0.02, -0.46], [0.12, -0.62], [0.44, -0.9]];
  sh.absarc(0, 0, 1, Math.atan2(0.9, 0.44), Math.atan2(-0.9, 0.44) + PI * 2, false);
  sh.splineThru(f.slice(0, -1).reverse().map(([x, y]) => new THREE.Vector2(x, y)));
  const body = new THREE.ExtrudeGeometry(sh, { depth: 0.07, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 40 }).scale(R, R, R),
    q = body.getAttribute('position'),
    col = new Float32Array(q.count * 3),
    a = new THREE.Color(0xe9d49a),
    b = new THREE.Color(0xc98f3a);
  for (let i = 0; i < q.count; i++) {
    const t = THREE.MathUtils.clamp(0.5 - q.getY(i) / (2 * R) + 0.25 * Math.sin(q.getX(i) * 2.1), 0, 1);
    a.clone().lerp(b, t * 0.75).toArray(col, i * 3);
  }
  body.setAttribute('color', new THREE.BufferAttribute(col, 3));
  put('lack', body, 0xffffff);
  const z = 0.1 * R,
    line = (pts: number[][], r: number, color: Col) => put('lack', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y]) => V(x * R, y * R, z))), 14, r * R, 6), color);
  // Lid mit Wimpern, Braue, Mundwinkel, Wange
  line([[-0.4, 0.24], [-0.28, 0.16], [-0.14, 0.16], [-0.06, 0.22]], 0.014, 0x3a2a1c);
  for (const [x, y, u, v] of [[-0.33, 0.185, -0.37, 0.11], [-0.24, 0.157, -0.25, 0.08], [-0.15, 0.16, -0.13, 0.09]]) line([[x, y], [(x + u) / 2, (y + v) / 2], [u, v]], 0.009, 0x3a2a1c);
  line([[-0.44, 0.4], [-0.28, 0.45], [-0.1, 0.4]], 0.016, 0x6a4420);
  line([[0.07, -0.285], [-0.06, -0.27], [-0.13, -0.21]], 0.01, 0x7a3524);
  put('lack', new THREE.CircleGeometry(0.11 * R, 22).translate(-0.24 * R, -0.12 * R, z + 0.004), 0xd0714a);
  // Kopfhörer
  put('lack', new THREE.TorusGeometry(1.03 * R, 0.035 * R, 8, 40, 1.95).rotateZ(1.02).translate(0, 0.02 * R, 0.05 * R), CORAL);
  put('lack', new THREE.CylinderGeometry(0.27 * R, 0.24 * R, 0.13 * R, 26).rotateX(PI / 2).translate(-0.68 * R, 0.02 * R, 0.13 * R), CORAL);
  put('plain', new THREE.TorusGeometry(0.21 * R, 0.05 * R, 9, 26).translate(-0.68 * R, 0.02 * R, 0.21 * R), 0x24201e);
  put('lack', new THREE.CylinderGeometry(0.12 * R, 0.12 * R, 0.03 * R, 22).rotateX(PI / 2).translate(-0.68 * R, 0.02 * R, 0.22 * R), CREAM);
  // Birnen am Rand
  for (let i = 0, n = Math.round(R * 13); i <= n; i++) {
    const t = Math.atan2(0.9, 0.44) + ((PI * 2 - 2 * Math.atan2(0.9, 0.44)) * i) / n,
      v = V(Math.cos(t) * R * 0.955, Math.sin(t) * R * 0.955, z + 0.05).applyMatrix4(m);
    bulb(c, v.x, v.y, v.z, 0.035, 0.34, 0xffd48a);
  }
}

const lunagate: Build = (c, p) => {
  const { x: w, y: h } = p.size!,
    s = seedOf(p);
  for (const q of [-1, 1]) {
    girder(c.k, V((q * w) / 2, 0, 0), V((q * w) / 2, h - 0.2, 0), 0.34, 0.032, SEA, 0.5);
    c.k.box('lack', (q * w) / 2, 0, 0, 0.5, 0.12, 0.5, SEA, 0.75);
    c.k.sphere('lack', (q * w) / 2, h + 0.02, 0, 0.17, CREAM, 1, 2);
  }
  // Tafel: oben gewölbt, Bretter hinter gemaltem Rand
  const W = w - 0.1,
    b0 = h - 1.5,
    arch = (x: number) => 1.12 + 0.55 * Math.cos((x / W) * PI * 0.92),
    N = 17;
  for (let i = 0; i < N; i++) {
    const x = -W / 2 + ((i + 0.5) * W) / N,
      H = arch(x) - 0.16;
    c.k.add('drift', grain(new THREE.BoxGeometry(W / N - 0.006, H, 0.05), 1, s + i).translate(x, b0 + 0.08 + H / 2, 0), tint(0x21464c, 'drift', 0.08), 0.85 + 0.3 * rnd(s, i));
  }
  const edge = (y: (x: number) => number) => Array.from({ length: 21 }, (_, i) => V(-W / 2 + (W * i) / 20, y(-W / 2 + (W * i) / 20), 0));
  c.k.tube('lack', edge((x) => b0 + arch(x)), 0.055, CORAL, 40, 8);
  c.k.tube('lack', edge(() => b0 + 0.03), 0.055, CORAL, 24, 8);
  for (const q of [-1, 1]) rod(c.k, 'lack', V((q * W) / 2, b0, 0), V((q * W) / 2, b0 + arch(W / 2), 0), 0.055, CORAL, 8);
  for (const side of [0, PI]) {
    const z = side ? -0.031 : 0.031;
    paint(c, p.text!, 0, b0 + 0.72, z, 0.92, 0xf4e6c4, { yaw: side, max: W - 0.7 });
    for (let i = 0; i <= 26; i++) {
      const x = -W / 2 + 0.12 + ((W - 0.24) * i) / 26;
      bulb(c, x, b0 + arch(x) - 0.13, side ? -0.06 : 0.06, 0.03, 0.3, 0xffcf86);
      if (i % 2 === 0) bulb(c, x, b0 + 0.15, side ? -0.06 : 0.06, 0.03, 0.3, 0xffcf86);
    }
  }
  // Brettchen darunter: vorn für die, die kommen, hinten für die, die gehen
  c.k.add('drift', plank(1.5, 0.26, 0.03, s + 40).rotateZ(-0.03).translate(1.1, b0 - 0.32, 0.02), tint(0xc9bda2));
  for (const x of [0.5, 1.7]) c.k.tube('cloth', [V(x, b0, 0.02), V(x + 0.01, b0 - 0.2, 0.02)], 0.007, HEMP, 2, 5);
  paint(c, 'open. probably.', 1.1, b0 - 0.32, 0.042, 0.19, 0x2b2620, { hand: true, turn: -0.03, max: 1.36 });
  paint(c, 'Gute Nacht, Möwe', 1.1, b0 - 0.32, -0.002, 0.19, 0x2b2620, { hand: true, yaw: PI, turn: 0.03, max: 1.36 });
};

// ------------------------------------------------------------------ Riesenrad

/** Alles am Rad, was steht */
const wheel: Build = (c, p) => {
  const { hub, gap, foot } = WHEEL,
    s = seedOf(p),
    zf = 2.35,
    zt = gap + 0.62;
  for (const q of [-1, 1]) {
    for (const u of [-1, 1]) {
      const a = V(u * foot, 0.55, q * zf),
        b = V(u * 0.42, hub - 0.1, q * zt);
      girder(c.k, a, b, 0.44, 0.052, CREAM, 0.95);
      c.k.box('concrete', u * foot, 0, q * zf, 1, 0.5, 1, 0xb9b4a8);
      c.k.box('lack', u * foot, 0.5, q * zf, 0.7, 0.06, 0.7, CORAL, 0.8);
      for (const [x, z] of [[-0.27, -0.27], [0.27, -0.27], [-0.27, 0.27], [0.27, 0.27]]) c.k.cyl('metal', u * foot + x, 0.55, q * zf + z, 0.03, 0.03, 0.09, 0x8b8f90, 1, 6);
    }
    // Riegel zwischen den Beinen; oben ein Umgang für den, der die Birnen wechselt
    for (const t of [0.34, 0.66]) {
      const x = foot + (0.42 - foot) * t,
        y = 0.55 + (hub - 0.65) * t,
        z = q * (zf + (zt - zf) * t);
      girder(c.k, V(-x, y, z), V(x, y, z), 0.26, 0.034, CREAM, 0.7);
    }
    c.k.box('metal_grate', 0, hub - 1.35, q * (zt + 0.5), 2.7, 0.05, 0.8, 0xa9a9a4);
    for (const y of [0.5, 1]) c.k.cyl('lack', 0, hub - 1.35 + y, q * (zt + 0.88), 0.018, 0.018, 2.7, CORAL, 1, 7, 'x');
    for (const x of [-1.33, 0, 1.33]) c.k.cyl('lack', x, hub - 1.33, q * (zt + 0.88), 0.018, 0.018, 1.02, CORAL, 1, 7);
    // Lagerbock
    c.k.box('lack', 0, hub - 0.62, q * zt, 1.15, 1.2, 0.34, CORAL, 0.9);
    c.k.cyl('metal', 0, hub, q * (zt + 0.24), 0.36, 0.36, 0.2, 0x6f7476, 1, 24, 'z');
    moon(c, c.k, V(0, hub + 0.2, q * (zt + 0.98)), 2.05, q < 0);
    // Steigleiter am linken Bein
    for (let i = 1; i < 46; i++) {
      const t = i / 48,
        x = -(foot + (0.42 - foot) * t),
        y = 0.55 + (hub - 0.65) * t,
        z = q * (zf + (zt - zf) * t + 0.3);
      c.k.cyl('metal', x, y, z, 0.013, 0.013, 0.36, 0x9a9c98, 1, 5, 'x');
    }
  }
  c.k.cyl('metal', 0, hub, 0, 0.3, 0.3, zt * 2 + 0.6, 0x7b8082, 1, 22, 'z');
  // Einstieg: Podest aus Bohlen, die unterste Gondel streift fast darüber
  for (let i = 0; i < 9; i++) beam(c, -1.42 + i * 0.355, 0.2, 0.55, 0.345, 0.07, 3.9, DRIFT, 0.85 + 0.3 * rnd(s, i));
  for (const x of [-1.4, 0, 1.4]) beam(c, x, 0, 0.55, 0.12, 0.2, 3.8, DRIFT, 0.6);
  // Kette vor dem Einstieg mit Schild
  const z = 2.75;
  c.k.tube('lack', sagging(V(-1.5, 0.92, z), V(1.5, 0.92, z), 0.2, 12), 0.014, CORAL, 20, 6);
  c.k.add('drift', plank(1.35, 0.42, 0.03, s + 9).rotateZ(0.02).translate(0, 0.5, z), tint(0xd8ccb0));
  paint(c, 'Grab a boat.', 0, 0.58, z + 0.02, 0.19, 0xa23a26, { hand: true, turn: 0.02, max: 1.2 });
  paint(c, 'It will not wait. (E)', 0, 0.42, z + 0.02, 0.16, 0x2b2620, { hand: true, turn: 0.02, max: 1.2 });
  for (const x of [-0.5, 0.5]) c.k.tube('metal', [V(x, 0.74, z), V(x, 0.69, z)], 0.006, 0x8b8f90, 2, 4);
  // Riemenantrieb am Boden: Reibrad gegen den Kranz
  c.k.box('lack', 0, 0.06, -1.9, 1.5, 0.75, 0.6, SEA, 0.85);
  c.k.cyl('plain', 0, 0.98, -1.9, 0.33, 0.33, 0.24, 0x1a1a1b, 1, 26, 'z');
  c.k.cyl('metal', 0, 0.98, -1.9, 0.12, 0.12, 0.34, 0x9a9c98, 1, 16, 'z');
};

/** Der drehende Teil, gezeichnet um die Nabe; `lamps` = Birnen (Ort in Radkoordinaten, Winkel, Halbmesser 0 … 1, Ring) */
export function wheelRim(k: PlaceKit): { p: THREE.Vector3; a: number; q: number }[] {
  const { r, gap, n } = WHEEL,
    lamps: { p: THREE.Vector3; a: number; q: number }[] = [],
    at = (a: number, q: number, z: number) => V(Math.sin(a) * q, -Math.cos(a) * q, z),
    SEG = n * 4;
  const lamp = (a: number, q: number, z: number) => {
    const p = at(a, q, z);
    k.sphere('gloss', p.x, p.y, p.z, 0.05, 0xf4e8cf, 1, 0);
    lamps.push({ p: at(a, q, z + Math.sign(z) * 0.04), a, q: q / r });
  };
  for (const s of [-1, 1]) {
    const z = s * gap;
    k.cyl('lack', 0, 0, s * (gap + 0.12), 1.05, 1.05, 0.16, CORAL, 1, 30, 'z');
    k.cyl('lack', 0, 0, s * (gap + 0.22), 0.62, 0.62, 0.1, CREAM, 1, 26, 'z');
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * PI * 2,
        b = ((i + 1) / SEG) * PI * 2,
        m = (a + b) / 2;
      // Kranz: zwei Gurte mit Zickzack, Farbe wechselt je Feld
      rod(k, 'lack', at(a, r, z), at(b, r, z), 0.062, i % 4 < 2 ? CORAL : CREAM, 8);
      rod(k, 'lack', at(a, r - 0.95, z), at(b, r - 0.95, z), 0.045, CREAM, 7);
      rod(k, 'lack', at(a, r - 0.95, z), at(m, r, z), 0.024, CREAM, 5, 0.9);
      rod(k, 'lack', at(m, r, z), at(b, r - 0.95, z), 0.024, CREAM, 5, 0.9);
      if (i % 2 === 0) rod(k, 'lack', at(a, r * 0.52, z), at(a + (4 * PI) / SEG, r * 0.52, z), 0.03, SEA, 6);
      for (const t of [0.25, 0.75]) lamp(a + (b - a) * t, r + 0.09, z + s * 0.05);
    }
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2;
      // zwei schlanke Speichen je Boot, zum Kranz hin gespreizt
      for (const d of [-0.055, 0.055]) rod(k, 'lack', at(a + d * 0.4, 0.9, s * (gap + 0.14)), at(a + d, r - 0.95, z), 0.036, CREAM, 6);
      rod(k, 'lack', at(a, r - 0.95, z), at(a, r + 0.12, z), 0.06, CORAL, 8);
      // Spannseile über Kreuz zur anderen Nabenseite
      rod(k, 'metal', at(a, 0.95, -s * (gap + 0.1)), at(a + PI / n, r - 0.95, z), 0.011, 0x9a9c98, 4);
      for (let j = 0; j < 13; j++) lamp(a, 1.5 + j * 0.9, z + s * 0.09);
      for (let j = 0; j < 3; j++) lamp(a + ((j + 1) / 4) * ((PI * 2) / n), r * 0.52, z + s * 0.05);
    }
  }
  // Achsen der Boote und Querverbände
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2,
      p = at(a, r, 0);
    k.cyl('metal', p.x, p.y, 0, 0.045, 0.045, gap * 2 + 0.3, 0x7b8082, 1, 10, 'z');
    for (const z of [-1, 1]) k.cyl('lack', p.x, p.y, z * (gap + 0.13), 0.13, 0.13, 0.08, MUSTARD, 1, 14, 'z');
    for (const q of [r - 0.95, r * 0.52]) rod(k, 'lack', at(a + PI / n, q, -gap), at(a + PI / n, q, gap), 0.026, CREAM, 6);
  }
  return lamps;
}

/** Die Flotte: Name, Anstrich, Farbe der Schrift, Streifen im Dach */
export const FLEET: [string, number, number, number][] = [
  ['LUISE', 0xa63c2c, 0xf3e8d0, 0xa63c2c],
  ['NO REFUNDS', 0x2f6f78, 0xf3e8d0, 0x2f6f78],
  ['SEASICK', 0xd0a03a, 0x2a2f34, 0x34506a],
  ['PFANDFLASCHE', 0x4d7a4a, 0xf0e2b8, 0x4d7a4a],
  ['GOOD ENOUGH', 0xe2d8c2, 0xa03828, 0xc05a34],
  ['TANTE GERDA', 0x8a4a6a, 0xf3e8d0, 0x8a4a6a],
  ['LAST CALL', 0x27384a, 0xe8b552, 0xd39a34],
  ['WET SOCKS', 0x7fa6a8, 0x20343a, 0xb5432e],
  ['RÜDIGER', 0xc4653a, 0xf6ead0, 0x3c7a76],
  ['MAYBE TOMORROW', 0x5b6f8c, 0xf3e8d0, 0x5b6f8c],
  ['FAST EIN SCHIFF', 0xd9c79a, 0x3a5a54, 0x4d7a4a],
  ['NOT A METAPHOR', 0x6a3a30, 0xecd9ae, 0xd0a03a],
];

/** Ein Boot, hängt an seiner Achse im Ursprung; Bug nach +x */
export function wheelBoat(c: Low, i: number) {
  const k = c.k,
    [name, hue, ink, stripe] = FLEET[i % FLEET.length],
    s = 700 + i * 31,
    L = 3,
    Y = -WHEEL.hang,
    { half, sheer } = HULL,
    color = new THREE.Color(...tint(hue, 'drift', 0.1)),
    bare = new THREE.Color(...DRIFT),
    down = (g: THREE.BufferGeometry) => g.translate(0, Y, 0);
  k.add('drift', down(hullSkin(L, s, false, color, bare)));
  k.add('drift', down(hullSkin(L, s, true, color, bare)));
  const tr = new THREE.Shape();
  tr.moveTo(-half(0), sheer(0));
  tr.quadraticCurveTo(-half(0), 0.1, 0, 0.02);
  tr.quadraticCurveTo(half(0), 0.1, half(0), sheer(0));
  tr.closePath();
  k.add('drift', down(grain(new THREE.ExtrudeGeometry(tr, { depth: 0.035, bevelEnabled: false }).rotateY(-PI / 2).translate(-L / 2 + 0.02, 0, 0), 2, s)), color.toArray() as [number, number, number], 0.95);
  for (const q of [-1, 1]) k.add('drift', down(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 12 }, (_, j) => V(-L / 2 + (j / 11) * L, sheer(j / 11) + 0.005, q * (half(j / 11) + 0.006)))), 20, 0.026, 6)), tint(ink === 0xf3e8d0 ? 0xd8ccb0 : ink));
  // zwei Bänke mit Kissen, die niemand zusammenpassend gekauft hat
  for (const [j, x] of [-0.72, 0.6].entries()) {
    const w = half((x + L / 2) / L) * 2 - 0.05;
    k.add('drift', plank(w, 0.34, 0.03, s + j).rotateX(-PI / 2).rotateY(PI / 2).translate(x, Y + 0.38, 0), DRIFT);
    for (const q of [-1, 1]) k.add('cloth', new THREE.SphereGeometry(0.17, 12, 8).scale(1, 0.28, 0.95).translate(x, Y + 0.425, q * 0.23), [0xb5432e, 0x3c7a76, 0xd39a34, 0x5b4a6a, 0xc9bda2, 0x34506a][(i + j * 2 + (q > 0 ? 1 : 0)) % 6], 0.9);
  }
  for (let j = -2; j <= 2; j++) k.add('drift', grain(new THREE.BoxGeometry(1.7, 0.018, 0.13), 0, s + j).translate(-0.2, Y + 0.09 + Math.abs(j) * 0.012, j * 0.145), DRIFT, 0.7 + 0.2 * rnd(s, j + 9));
  // Gestänge: von der Achse zu Heck und Bug, je Seite; oben ein Bügel
  const g = WHEEL.gap - 0.32;
  for (const z of [-1, 1]) {
    for (const x of [-0.98, 0.88]) {
      const t = (x + L / 2) / L;
      rod(k, 'lack', V(0, 0, z * g), V(x, Y + sheer(t), z * half(t)), 0.02, CREAM, 7);
    }
    k.cyl('lack', 0, 0, z * g, 0.085, 0.085, 0.09, MUSTARD, 1, 14, 'z');
  }
  // Sonnensegel, zwei Farben, vom Wind ausgebeult
  const W = 2.5,
    D = 1.5,
    A = new THREE.Color(stripe),
    B = new THREE.Color(0xe9dfc8),
    top = (x: number, z: number) => -0.42 - 0.13 * (x / (W / 2)) ** 2 - 0.09 * (z / (D / 2)) ** 2 + 0.02 * Math.sin(x * 4 + i);
  const nx = 10,
    nz = 6;
  for (const flip of [false, true]) {
    const pos: number[] = [],
      col: number[] = [];
    for (let a = 0; a < nx; a++)
      for (let b = 0; b < nz; b++) {
        const q = [[a, b], [a, b + 1], [a + 1, b], [a + 1, b], [a, b + 1], [a + 1, b + 1]];
        for (const [e, f] of flip ? [q[0], q[2], q[1], q[3], q[5], q[4]] : q) {
          const x = -W / 2 + (e / nx) * W,
            z = -D / 2 + (f / nz) * D;
          pos.push(x, top(x, z) - (flip ? 0.006 : 0), z);
          col.push(...(a % 2 ? A : B).clone().multiplyScalar(flip ? 0.7 : 1).toArray());
        }
      }
    // Volant ringsum
    for (let a = 0; a < nx; a++)
      for (const z of [-D / 2, D / 2]) {
        const x0 = -W / 2 + (a / nx) * W,
          x1 = x0 + W / nx,
          xm = (x0 + x1) / 2,
          C = (a % 2 ? A : B).clone().multiplyScalar(0.92).toArray();
        const tri = [[x0, 0], [xm, -0.13], [x1, 0]].map(([x, d]) => [x, top(x0 + (x - x0), z) + d, z]);
        for (const v of (z > 0) !== flip ? tri : [tri[0], tri[2], tri[1]]) pos.push(...v), col.push(...C);
      }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    cg.computeVertexNormals();
    k.add('cloth', cg);
  }
  for (const x of [-0.95, 0.95]) for (const z of [-1, 1]) rod(k, 'lack', V(x * 0.3, -0.42 * 0.75, z * g * 0.98), V(x, top(x, z * 0.62), z * 0.62), 0.011, CREAM, 5);
  // Laterne unter dem Dach, Name an beiden Seiten
  k.cyl('metal_dark', 0, -0.72, 0, 0.05, 0.05, 0.03, 0x24272a, 1, 12);
  k.add('glass', new THREE.CylinderGeometry(0.055, 0.055, 0.13, 14, 1, true).translate(0, -0.79, 0), 0xffe9c4, 1);
  k.cyl('metal_dark', 0, -0.87, 0, 0.06, 0.06, 0.02, 0x24272a, 1, 12);
  c.bulbs.push({ p: V(0, -0.79, 0), r: 0.03, halo: 0.75, color: 0xffb35c });
  for (const q of [-1, 1]) {
    const t = 0.42,
      y = 0.36;
    // die Bordwand steht oben weiter aus als unten
    paint(c, name, -0.12, Y + y, q * (half(t) * 0.965 + 0.018), 0.185, ink, { yaw: q > 0 ? 0 : PI, tilt: 0.3, max: 1.5, wear: 0.4 });
  }
}

const wheelhouse: Build = (c, p) => {
  const { x: w, y: h, z: d } = p.size!,
    s = seedOf(p);
  // drei Wände aus Altholz, vorn eine Theke mit Hebel
  c.k.box('scrap', 0, 0, -d / 2 + 0.03, w, h - 0.1, 0.05);
  for (const q of [-1, 1]) c.k.box('scrap', q * (w / 2 - 0.03), 0, 0, 0.05, h - 0.12, d, 0xffffff, 0.92);
  c.k.box('teal', 0, 0, d / 2 - 0.03, w, 1.02, 0.05);
  beam(c, 0, 1.02, d / 2 - 0.02, w + 0.14, 0.05, 0.34);
  for (const q of [-1, 1]) beam(c, q * (w / 2 - 0.04), 1.05, d / 2 - 0.04, 0.08, h - 1.1, 0.08);
  c.k.box('tin', 0, h - 0.06, 0.12, w + 0.5, 0.03, d + 0.75, 0xffffff, 1, [0.13, 0, 0]);
  c.k.box('metal_dark', 0, 1.07, d / 2 - 0.28, 0.5, 0.34, 0.28, 0x33413f);
  for (const [i, col] of [0xc23a24, 0xd9a52c, 0x3f8a55].entries()) c.k.cyl('gloss', -0.15 + i * 0.15, 1.3, d / 2 - 0.13, 0.026, 0.026, 0.025, col, 1, 12, 'z');
  c.k.tube('metal', [V(0.42, 1.05, d / 2 - 0.2), V(0.44, 1.35, d / 2 - 0.18), V(0.47, 1.6, d / 2 - 0.13)], 0.017, 0xa8aaa6, 6, 7);
  c.k.sphere('gloss', 0.475, 1.63, d / 2 - 0.12, 0.05, 0xc23a24, 1, 2);
  // Kaffeebecher, Fernglas, Klingel
  c.k.lathe('gloss', -0.55, 1.07, d / 2 - 0.05, [[0.03, 0], [0.036, 0.01], [0.04, 0.09], [0.036, 0.09], [0.033, 0.015], [0, 0.015]], 0xe8e0cc, 1, 14);
  c.k.lathe('metal', 0.72, 1.07, d / 2 - 0.02, [[0.05, 0], [0.05, 0.012], [0.042, 0.02], [0.03, 0.045], [0.006, 0.052], [0.006, 0.065], [0, 0.07]], 0xb89a4a, 1, 16);
  c.k.add('drift', plank(1.45, 0.4, 0.03, s).rotateZ(-0.02).translate(0, h + 0.13, d / 2 + 0.3), tint(0x21464c, 'drift', 0.08));
  paint(c, 'TICKETS: FREE', 0, h + 0.18, d / 2 + 0.321, 0.2, 0xf2c14e, { turn: -0.02, max: 1.3 });
  paint(c, 'Trinkgeld: Fisch', 0, h + 0.03, d / 2 + 0.321, 0.13, 0xe9e0cc, { hand: true, turn: -0.02, max: 1.2 });
  paint(c, 'If it stops,', 0, 0.68, d / 2 + 0.002, 0.17, 0xe9e0cc, { hand: true, max: 1.4 });
  paint(c, 'hit it here  >>', 0.05, 0.5, d / 2 + 0.002, 0.17, 0xe9e0cc, { hand: true, max: 1.4 });
  bulb(c, 0, h - 0.35, 0.1, 0.045, 0.8);
  // Schiffsdiesel nebenan, Auspuff durch das Dach
  c.k.box('lack', -w / 2 - 0.55, 0.12, -0.1, 0.85, 0.62, 0.75, SEA, 0.7);
  c.k.cyl('lack', -w / 2 - 0.55, 0.85, -0.1, 0.17, 0.17, 0.66, SEA, 0.8, 18, 'x');
  c.k.tube('metal_dark', [V(-w / 2 - 0.3, 0.95, -0.1), V(-w / 2 - 0.25, 1.5, -0.12), V(-w / 2 - 0.24, 2.6, -0.12), V(-w / 2 - 0.34, 2.75, -0.12)], 0.045, 0x4a3a30, 14, 9);
  c.k.box('hazard', -w / 2 - 0.55, 0.1, 0.285, 0.85, 0.09, 0.01);
  paint(c, 'PROPERTY OF STATION 88,8', -w / 2 - 0.55, 0.52, 0.279, 0.09, 0xf0e6d0, { max: 0.76 });
  paint(c, 'back by tuesday', -w / 2 - 0.55, 0.4, 0.279, 0.09, 0xf0e6d0, { hand: true, max: 0.7 });
};

// ------------------------------------------------------------------ Tanzfläche

const dancefloor: Build = (c, p) => {
  const { x: w, y: h } = p.size!;
  c.k.box('gloss', 0, 0, 0, w - 0.16, h - 0.004, w - 0.16, 0x14171b);
  for (const q of [-1, 1]) {
    beam(c, 0, 0, q * (w / 2 - 0.04), w, h, 0.09, DRIFT, 0.8);
    beam(c, q * (w / 2 - 0.04), 0, 0, 0.09, h, w - 0.18, DRIFT, 0.8);
  }
};

const bassboat: Build = (c, p) => {
  const s = seedOf(p),
    L = 3.5,
    { half, sheer } = HULL,
    hue = new THREE.Color(...tint(0x22303c, 'drift', 0.06)),
    bare = new THREE.Color(...DRIFT),
    up = 0.42;
  // auf Bierkästen aufgebockt
  for (const x of [-1.05, 0.7]) for (const y of [0, 0.21]) c.k.box('gloss', x + y * 0.1, y, 0, 0.42, 0.205, 0.62, y ? 0x7a3a1e : 0x2f5a3a, 0.9, [0, y * 0.4, 0]);
  c.k.add('drift', hullSkin(L, s, false, hue, bare).translate(0, up, 0));
  c.k.add('drift', hullSkin(L, s, true, hue, bare).translate(0, up, 0));
  for (const q of [-1, 1]) c.k.add('drift', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 12 }, (_, j) => V(-L / 2 + (j / 11) * L, up + sheer(j / 11), q * half(j / 11)))), 20, 0.03, 6), tint(CORAL));
  paint(c, 'BASS BOAT', -0.15, up + 0.33, half(0.45) * 0.97 + 0.02, 0.34, 0xf2c14e, { tilt: 0.24, max: 2.1 });
  // Tischplatte quer über den Bordwänden
  const y = up + 0.6;
  for (let i = 0; i < 4; i++) beam(c, -0.25, y, -0.3 + i * 0.2, 2.5, 0.035, 0.19, DRIFT, 0.8 + 0.3 * rnd(s, i));
  const deck = (x: number, col: number) => {
    c.k.box('gloss', x, y + 0.035, 0, 0.46, 0.09, 0.36, col);
    c.k.cyl('metal', x - 0.04, y + 0.125, 0, 0.158, 0.158, 0.018, 0x9a9ea0, 1, 32);
    c.k.cyl('gloss', x - 0.04, y + 0.143, 0, 0.15, 0.15, 0.004, 0x0c0c0d, 1, 32);
    c.k.cyl('plain', x - 0.04, y + 0.147, 0, 0.05, 0.05, 0.001, x < 0 ? 0xc8542e : 0x3c7a76, 1, 20);
    c.k.tube('metal', [V(x + 0.18, y + 0.17, -0.13), V(x + 0.17, y + 0.175, 0.04), V(x + 0.09, y + 0.155, 0.1)], 0.006, 0xc4c8ca, 8, 5);
  };
  deck(-0.95, 0x2a2d30);
  deck(0.45, 0xb9b4a6);
  c.k.box('gloss', -0.25, y + 0.035, 0, 0.36, 0.08, 0.34, 0x1e2124);
  for (let i = 0; i < 12; i++) c.k.cyl('chrome', -0.37 + (i % 4) * 0.08, y + 0.115, -0.1 + Math.floor(i / 4) * 0.07, 0.012, 0.01, 0.02, 0xb8bcc0, 1, 8);
  for (let i = 0; i < 3; i++) c.k.box('glow', -0.33 + i * 0.08, y + 0.1155, 0.12, 0.05, 0.004, 0.012, [0x4aff8a, 0xffc84a, 0xff5a3a][i], 1.4);
  // Kassettenrekorder, Kopfhörer, Kabelsalat, Flaschen
  c.k.box('gloss', 0.98, y + 0.035, 0.02, 0.4, 0.23, 0.14, 0x7a2f26, 1, [0, -0.25, 0]);
  for (const x of [0.88, 1.08]) c.k.add('plain', new THREE.CylinderGeometry(0.07, 0.07, 0.012, 18).rotateX(PI / 2).rotateY(-0.25).translate(x, y + 0.14, 0.1 + (x - 0.98) * 0.25), 0x1b1c1e);
  c.k.add('plain', new THREE.TorusGeometry(0.09, 0.014, 7, 18, PI).rotateX(-1.2).translate(-0.55, y + 0.06, 0.22), 0x1a1b1c);
  for (const x of [-0.64, -0.46]) c.k.cyl('plain', x, y + 0.035, 0.24, 0.04, 0.04, 0.035, 0x1a1b1c, 1, 14);
  for (let i = 0; i < 4; i++) c.k.tube('plain', [V(-1 + i * 0.5, y, -0.36), V(-0.9 + i * 0.45, y - 0.35, -0.46), V(-1.4 + i * 0.9, 0.03, -0.5 - 0.1 * i), V(-2.2 + i * 1.5, 0.02, -0.4)], 0.011, [0x17181a, 0x7a2a20, 0x17181a, 0x2a4a5a][i], 16, 5);
};

const speakers: Build = (c, p) => {
  const s = seedOf(p),
    w = p.size!.x,
    left = p.pos.x < FLOOR.x;
  let y = 0;
  const cone = (x: number, cy: number, z: number, r: number, col = 0x1c1d1f) => {
    c.k.add('metal_dark', new THREE.TorusGeometry(r, r * 0.09, 8, 30).translate(x, cy, z), 0x55585a);
    c.k.add('plain', new THREE.LatheGeometry([[r * 0.98, 0], [r * 0.8, -r * 0.08], [r * 0.3, -r * 0.42], [r * 0.28, -r * 0.4], [0, -r * 0.3]].map(([a, b]) => new THREE.Vector2(a, b)).reverse(), 28).rotateX(PI / 2).translate(x, cy, z + 0.01), col);
  };
  // jede Kiste von jemand anderem
  const crates: [number, number, PlaceMat, Col, (z: number, y: number, h: number) => void][] = left
    ? [
        [w, 0.82, 'scrap', 0xffffff, (z, a, h) => cone(0, a + h / 2, z, 0.34)],
        [w * 0.92, 0.72, 'lack', 0x2b3338, (z, a, h) => (cone(-0.26, a + h / 2, z, 0.22), cone(0.26, a + h / 2, z, 0.22))],
        [w * 0.8, 0.5, 'teal', 0xffffff, (z, a, h) => (cone(-0.22, a + h / 2, z, 0.16), cone(0.2, a + h / 2, z, 0.12, 0xb8a272))],
        [0.42, 0.3, 'lack', CORAL, (z, a, h) => cone(0, a + h / 2, z, 0.1)],
      ]
    : [
        [w, 0.9, 'lack', 0x33302c, (z, a, h) => cone(0, a + h / 2, z, 0.37, 0x8a7a5a)],
        [w * 0.96, 0.6, 'scrap', 0xffffff, (z, a, h) => (cone(-0.28, a + h / 2, z, 0.21), cone(0.28, a + h / 2, z, 0.21))],
        [w * 0.7, 0.62, 'lack', MUSTARD, (z, a, h) => (cone(0, a + h * 0.36, z, 0.17), cone(0, a + h * 0.78, z, 0.08))],
        [w * 0.55, 0.2, 'drift', DRIFT, () => undefined],
      ];
  for (const [i, [bw, h, mat, col, face]] of crates.entries()) {
    const x = (rnd(s, i) - 0.5) * 0.08;
    c.k.box(mat, x, y, 0, bw, h - 0.012, 0.8 - i * 0.09, col, 0.9);
    c.k.shift(x, 0, 0);
    face(0.4 - i * 0.045, y, h);
    c.k.shift(-x, 0, 0);
    y += h;
  }
  if (left) paint(c, 'LAUTER', 0, 0.075, 0.402, 0.1, 0xf0e6d0, { hand: true });
  else paint(c, 'NICHT DRAUFSETZEN, KUTTER', 0, 0.96, 0.36, 0.085, 0xf0e6d0, { hand: true, max: 1 });
};

/** Traverse über der Tanzfläche mit Spiegelkugel; die Scheinwerfer (HEADS) bewegt lunaScene.ts */
const truss: Build = (c, p) => {
  const { x: w, y: h, z: d } = p.size!;
  for (const x of [-w / 2, w / 2]) {
    for (const z of [-d / 2, d / 2]) {
      girder(c.k, V(x, 0, z), V(x, h, z), 0.27, 0.024, 0xb4b8ba, 0.45, 'metal');
      c.k.box('metal', x, 0, z, 0.6, 0.03, 0.6, 0x8b8f90);
    }
    girder(c.k, V(x, h - 0.14, -d / 2), V(x, h - 0.14, d / 2), 0.27, 0.024, 0xb4b8ba, 0.5, 'metal');
  }
  for (const z of [-d / 2, d / 2]) girder(c.k, V(-w / 2, h - 0.14, z), V(w / 2, h - 0.14, z), 0.27, 0.024, 0xb4b8ba, 0.5, 'metal');
  const bz = FLOOR.z - p.pos.z;
  girder(c.k, V(-w / 2, h - 0.14, bz), V(w / 2, h - 0.14, bz), 0.2, 0.018, 0xb4b8ba, 0.5, 'metal');
  c.k.tube('metal', [V(0, h - 0.24, bz), V(0, h - 0.62, bz)], 0.008, 0x9a9ea0, 2, 5);
  // Spiegelkugel: Facetten einzeln gekippt
  const g = new THREE.SphereGeometry(0.36, 26, 18).toNonIndexed(),
    q = g.getAttribute('position');
  g.computeVertexNormals();
  const col = new Float32Array(q.count * 3);
  for (let i = 0; i < q.count; i += 3) for (let j = 0; j < 3; j++) col.fill(0.55 + 0.45 * rnd(5, Math.floor(i / 6)), (i + j) * 3, (i + j) * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  c.k.add('chrome', g.translate(0, h - 0.98, bz));
  for (const e of HEADS) {
    const x = e[0] - p.pos.x,
      z = e[1] - p.pos.z;
    c.k.box('metal_dark', x, h - 0.42, z, 0.3, 0.14, 0.26, 0x1c1e20);
    for (const o of [-1, 1]) c.k.box('metal_dark', x + o * 0.16, h - 0.76, z, 0.04, 0.38, 0.12, 0x1c1e20);
  }
};
/** Scheinwerfer an der Traverse: x, z (Welt), Farbe */
export const HEADS: [number, number, number][] = (() => {
  const { x, z, half } = FLOOR,
    a = z + half + 3,
    b = z - half - 0.63;
  return [[x - 3.4, a, 0xff4a7a], [x - 1.2, a, 0xffa23a], [x + 1.2, a, 0x35c8ff], [x + 3.4, a, 0x8a6aff], [x - 3, b, 0x35c8ff], [x + 3, b, 0xff6a3a]];
})();

// ------------------------------------------------------------------ Buden und Bänke

const fishstand: Build = (c, p) => {
  const { x: w, y: h } = p.size!,
    s = seedOf(p),
    fz = 0.55,
    bz = -0.9;
  // Theke aus Brettern, Platte, Glasvitrine auf Eis
  c.k.box('teal', 0, 0.08, fz, w - 0.1, 0.94, 0.05);
  for (const q of [-1, 1]) c.k.box('teal', q * (w / 2 - 0.08), 0.08, -0.17, 0.05, 0.94, 1.42, 0xffffff, 0.9);
  for (let i = 0; i < 3; i++) beam(c, 0, 1.02, fz - 0.16 + i * 0.15, w + 0.12, 0.045, 0.145, DRIFT, 0.95 + 0.25 * rnd(s, i));
  for (const x of [-w / 2 + 0.1, w / 2 - 0.1]) for (const z of [bz, fz + 0.75]) beam(c, x, z > 0 ? 1.07 : 0, z > 0 ? fz + 0.1 : z, 0.09, h - (z > 0 ? 1.07 : 0), 0.09, tint(0xd8ccb0));
  c.k.box('plain', -0.75, 1.065, fz - 0.02, 1.15, 0.1, 0.4, 0xdfe6e8);
  for (let i = 0; i < 9; i++) {
    const x = -1.22 + i * 0.12,
      f = new THREE.SphereGeometry(0.05, 10, 7).scale(0.45, 0.35, 1.9).rotateY(0.2 * (rnd(s, i) - 0.5)).translate(x, 1.185, fz - 0.02);
    c.k.add('gloss', f, i % 3 === 2 ? 0xc88a6a : 0x8fa3b0);
  }
  c.k.box('glass', -0.75, 1.165, fz + 0.17, 1.15, 0.24, 0.012, 0xe8f4f6);
  c.k.box('glass', -0.75, 1.4, fz, 1.15, 0.012, 0.36, 0xe8f4f6);
  // Brötchen im Korb, Zitronen, Flaschen, Kasse aus einer Munitionskiste
  c.k.lathe('stoff', 0.28, 1.065, fz, [[0.15, 0], [0.2, 0.1], [0.21, 0.11], [0.19, 0.1], [0.14, 0.02], [0, 0.02]], 0xa8824e, 1, 18);
  for (let i = 0; i < 9; i++) c.k.add('plain', new THREE.SphereGeometry(0.062, 10, 8).scale(1.25, 0.72, 0.9).rotateY(i).translate(0.28 + Math.cos(i * 2.4) * 0.1 * (i > 5 ? 0.4 : 1), 1.14 + (i > 5 ? 0.075 : 0), fz + Math.sin(i * 2.4) * 0.1 * (i > 5 ? 0.4 : 1)), i % 2 ? 0xc78a42 : 0xd9a45c);
  for (let i = 0; i < 4; i++) c.k.add('gloss', new THREE.SphereGeometry(0.034, 10, 8).scale(1.25, 1, 1).translate(0.62 + (i % 2) * 0.075, 1.095 + (i > 1 ? 0.03 : 0), fz + 0.08 - Math.floor(i / 2) * 0.06), 0xe2c22e);
  for (const [i, col] of [0xb02a1c, 0xe0b02a, 0xe9e4d4].entries()) c.k.lathe('gloss', 0.95 + i * 0.09, 1.065, fz + 0.06, [[0.032, 0], [0.034, 0.02], [0.034, 0.12], [0.012, 0.165], [0.006, 0.2], [0, 0.2]], col, 1, 12);
  c.k.box('metal', 1.28, 1.065, fz - 0.08, 0.3, 0.17, 0.18, 0x5a6048);
  // Rückwand mit Tafel, Pfannen, Rettungsring aus Tau
  c.k.box('scrap', 0, 0, bz, w - 0.16, h - 0.1, 0.05);
  c.k.box('plain', -0.62, 1.35, bz + 0.035, 1.3, 0.82, 0.03, 0x1e2422);
  for (const [i, t] of ['heute: Hering', 'morgen: auch Hering', 'Ketchup: nein.', '2 for 1 if you', 'beat the seagull'].entries()) paint(c, t, -0.62, 2.05 - i * 0.145, bz + 0.052, 0.13, i > 2 ? 0xe8b552 : 0xe9e6da, { hand: true, max: 1.15, turn: (rnd(s, i + 60) - 0.5) * 0.03 });
  for (const [i, r] of [0.13, 0.1, 0.16].entries()) {
    c.k.add('metal_dark', new THREE.CylinderGeometry(r, r * 0.86, 0.04, 22).rotateX(PI / 2).translate(0.5 + i * 0.36, 1.8, bz + 0.05), 0x2a2b2c);
    c.k.box('metal_dark', 0.5 + i * 0.36, 1.8 + r - 0.01, bz + 0.05, 0.024, 0.2, 0.012, 0x3a3b3c);
  }
  // Markise: Bahnen in zwei Farben, vorn mit Bogenkante
  const n = 9,
    AW = w + 0.5,
    y0 = h + 0.32,
    y1 = h - 0.18,
    z0 = bz - 0.15,
    z1 = fz + 0.95;
  for (let i = 0; i < n; i++) {
    const x = -AW / 2 + ((i + 0.5) * AW) / n,
      bw = AW / n,
      col = i % 2 ? CORAL : 0xeae0ca,
      len = Math.hypot(y1 - y0, z1 - z0),
      tilt = Math.atan2(y0 - y1, z1 - z0);
    for (const [flip, k] of [[0, 1], [PI, 0.62]]) c.k.add('cloth', new THREE.PlaneGeometry(bw, len).rotateX(-PI / 2 + tilt + flip).translate(x, (y0 + y1) / 2 - (flip ? 0.004 : 0), (z0 + z1) / 2), col, k);
    const sh = new THREE.Shape();
    sh.moveTo(-bw / 2, 0);
    sh.lineTo(bw / 2, 0);
    sh.lineTo(bw / 2, -0.1);
    sh.quadraticCurveTo(0, -0.27, -bw / 2, -0.1);
    for (const e of [0, PI]) c.k.add('cloth', new THREE.ShapeGeometry(sh, 6).rotateY(e).translate(x, y1, z1 + (e ? -0.002 : 0)), col, 0.95);
  }
  for (const q of [-1, 1]) rod(c.k, 'metal', V(q * (w / 2 - 0.1), h - 0.5, fz + 0.1), V(q * (w / 2 - 0.1), y1 + 0.02, z1 - 0.05), 0.012, 0x8b8f90, 6);
  // Schild auf dem Dach
  c.k.add('drift', plank(2.9, 0.56, 0.045, s + 5).rotateZ(0.012).translate(0, h + 0.5, 0.12), tint(0xe2d6ba, 'drift', 0.1));
  for (const q of [-1, 1]) beam(c, q * 1.05, h + 0.05, 0.08, 0.06, 0.5, 0.05, DRIFT, 0.7);
  paint(c, 'FISCHBRÖTCHEN', 0, h + 0.5, 0.147, 0.44, 0xa23a26, { turn: 0.012, max: 2.65 });
  festoon(c, V(-w / 2 - 0.15, y1 - 0.02, z1 - 0.03), V(w / 2 + 0.15, y1 - 0.02, z1 - 0.03), 0.12, 0.3);
  // Kisten, Eimer, Hocker davor
  c.k.box('scrap', w / 2 + 0.42, 0, -0.35, 0.6, 0.42, 0.45, 0xffffff, 0.9, [0, 0.2, 0]);
  c.k.box('scrap', w / 2 + 0.4, 0.42, -0.36, 0.55, 0.36, 0.42, 0xffffff, 1.05, [0, -0.1, 0]);
  c.k.lathe('lack', -w / 2 - 0.35, 0, 0.35, [[0.11, 0], [0.13, 0.02], [0.16, 0.3], [0.17, 0.31], [0.15, 0.29], [0.11, 0.04], [0, 0.04]], 0x9aa4a6, 1, 20);
};

const photobooth: Build = (c, p) => {
  const { x: w, y: h, z: d } = p.size!;
  c.k.box('lack', 0, 0, -d / 2 + 0.03, w, h, 0.06, CORAL);
  c.k.box('lack', -w * 0.21, 0, 0.02, w * 0.58, h, d - 0.06, CORAL, 0.95);
  c.k.box('lack', w / 2 - 0.03, 0, 0, 0.06, h, d, CORAL, 0.9);
  c.k.box('lack', 0, h - 0.06, 0, w + 0.1, 0.1, d + 0.1, CREAM);
  c.k.box('lack', 0, 0, 0, w + 0.04, 0.08, d + 0.04, 0x3a3634, 0.9);
  // Hocker und Vorhang, halb zu
  c.k.cyl('lack', w * 0.29, 0.08, -0.1, 0.025, 0.025, 0.42, 0x8b8f90, 1, 8);
  c.k.cyl('gloss', w * 0.29, 0.5, -0.1, 0.17, 0.17, 0.06, 0x2a2a2c, 1, 20);
  c.k.cyl('metal', w * 0.29, h - 0.2, d / 2 - 0.05, 0.012, 0.012, w * 0.42, 0xb8bcc0, 1, 7, 'x');
  const folds = 34,
    pts: number[] = [],
    cw = w * 0.25,
    ch = 1.3,
    x0 = w * 0.29 - w * 0.2;
  for (let i = 0; i < folds; i++) {
    const a = i / folds,
      b = (i + 1) / folds,
      za = Math.sin(a * PI * 13) * 0.028,
      zb = Math.sin(b * PI * 13) * 0.028,
      q = [x0 + a * cw, x0 + b * cw];
    pts.push(q[0], 0, za, q[1], 0, zb, q[1], ch, zb * 0.6, q[0], 0, za, q[1], ch, zb * 0.6, q[0], ch, za * 0.6);
    pts.push(q[0], 0, za, q[1], ch, zb * 0.6, q[1], 0, zb, q[0], 0, za, q[0], ch, za * 0.6, q[1], ch, zb * 0.6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.computeVertexNormals();
  c.k.add('cloth', g.translate(0, h - 0.22 - ch, d / 2 - 0.05), 0x2f5a66);
  // Leuchtschild, Musterstreifen, Geldschlitz
  c.k.box('innen', 0, h + 0.05, d / 2 - 0.1, w * 0.72, 0.3, 0.14, 0xffe3b0, 1.1);
  paint(c, 'PHOTOS', 0, h + 0.2, d / 2 - 0.026, 0.26, 0x9a2f1e, { max: w * 0.66, wear: 0.1 });
  const f = d / 2 - 0.009;
  for (let q = 0; q < 2; q++)
    for (let i = 0; i < 4; i++) {
      const x = -w * 0.38 + q * 0.17,
        y = 1.62 - i * 0.165;
      if (!i) c.k.box('plain', x, 1.03, f + 0.004, 0.135, 0.7, 0.006, 0xece6d8);
      const sky = [0x6a8a94, 0xa87a5a, 0x5a6a52, 0x8a5a5a][(i + q) % 4];
      c.k.box('gloss', x, y - 0.07, f + 0.009, 0.115, 0.145, 0.004, sky);
      // zwei Köpfe, jedes Mal anders zusammengesteckt
      for (const e of [-1, 1]) {
        const hx = x + e * (0.026 - 0.008 * ((i + e) % 2)),
          hy = y - 0.02 + 0.01 * ((i * 3 + e + q) % 3);
        c.k.add('plain', new THREE.CircleGeometry(0.02, 14).translate(hx, hy, f + 0.0145), [0xc99a78, 0x8a5c40, 0xdab08c, 0x6a4632][(e > 0 ? 1 : 0) + q * 2]);
        c.k.add('plain', new THREE.CircleGeometry(0.0225, 14, 0, PI).translate(hx, hy + 0.003, f + 0.0142), e > 0 ? 0x2a1c14 : 0xa0522a);
        c.k.add('plain', new THREE.CircleGeometry(0.032, 12, 0, PI).scale(1, 0.95, 1).translate(hx, y - 0.069, f + 0.0141), e > 0 ? CORAL : IRON);
      }
    }
  c.k.box('metal', -w * 0.13, 1.18, f, 0.2, 0.34, 0.02, 0x9a9ea0);
  c.k.box('plain', -w * 0.13, 1.38, f + 0.012, 0.09, 0.012, 0.004, 0x111111);
  c.k.box('glow', -w * 0.13, 1.24, f + 0.012, 0.05, 0.05, 0.004, 0x58ff8a, 1.2);
  paint(c, '4 pics. no filter.', -w * 0.26, 0.82, f + 0.004, 0.15, 0xf0e6d0, { hand: true, max: w * 0.5 });
  paint(c, 'Bitte nicht zu fünft.', -w * 0.26, 0.64, f + 0.004, 0.13, 0xf0e6d0, { hand: true, max: w * 0.5 });
};

const pierbench: Build = (c, p) => {
  const s = seedOf(p),
    w = 1.9;
  for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) {
    c.k.tube('lack', [V(x, 0, 0.27), V(x, 0.2, 0.2), V(x, 0.4, 0.27), V(x, 0.43, 0), V(x, 0.42, -0.2), V(x, 0.62, -0.29), V(x, 0.92, -0.36)], 0.022, IRON, 22, 7);
    c.k.tube('lack', [V(x, 0, -0.32), V(x, 0.22, -0.18), V(x, 0.42, -0.2)], 0.022, IRON, 10, 7);
    c.k.tube('lack', [V(x, 0.63, -0.28), V(x, 0.66, 0), V(x, 0.62, 0.2), V(x, 0.42, 0.26)], 0.018, IRON, 14, 7);
  }
  for (let i = 0; i < 4; i++) c.k.add('drift', grain(new THREE.BoxGeometry(w, 0.032, 0.105), 0, s + i).translate(0, 0.462, 0.2 - i * 0.12), DRIFT, 1 + 0.25 * rnd(s, i));
  for (let i = 0; i < 3; i++) c.k.add('drift', grain(new THREE.BoxGeometry(w, 0.1, 0.03), 0, s + i + 5).rotateX(-0.2).translate(0, 0.6 + i * 0.13, -0.265 - i * 0.03), DRIFT, 0.95 + 0.25 * rnd(s, i + 5));
};

const anglers: Build = (c, p) => {
  const s = seedOf(p),
    sea = -2.4 - p.pos.y;
  // vorn (+z) geht es über das Geländer ins Wasser
  for (const [i, x] of [-2.2, -0.3, 1.9].entries()) {
    const lean = 0.25 + 0.2 * rnd(s, i),
      tip = V(x + (rnd(s, i + 5) - 0.5) * 0.9, 2.15 + 0.3 * rnd(s, i + 7), 2.3 + lean);
    const butt = V(x, 0.45, 0.35),
      mid = butt.clone().lerp(tip, 0.55).add(V(0, 0.12, 0));
    c.k.tube('gloss', [butt, mid, tip.clone().add(V(0, -0.02, 0)), tip.clone().add(V(0, -0.1, 0.22))], 0.0085, [0x3a2616, 0x1f2a30, 0x6a2a1c][i], 18, 6);
    c.k.cyl('plain', butt.x, 0.42, butt.z, 0.016, 0.016, 0.02, 0x222222, 1, 8);
    rod(c.k, 'plain', butt, butt.clone().lerp(mid, 0.28), 0.015, 0x9a7a4e, 8);
    c.k.add('metal', new THREE.CylinderGeometry(0.035, 0.035, 0.05, 14).rotateZ(PI / 2).translate(x + 0.01, 0.68, 0.62), 0x8b8f90);
    c.k.tube('plain', sagging(tip.clone().add(V(0, -0.1, 0.22)), V(tip.x + 0.2, sea, tip.z + 1.2), 0.25, 8), 0.0022, 0xd8dcdc, 10, 3);
    c.k.sphere('gloss', tip.x + 0.2, sea + 0.03, tip.z + 1.2, 0.045, 0xc8351f, 1, 1);
    // Halter am Geländer
    c.k.tube('metal', [V(x, 0.02, 0.32), V(x, 0.42, 0.34), V(x, 0.7, 0.62)], 0.014, 0x6a6e70, 6, 6);
  }
  c.k.lathe('lack', 0.75, 0, -0.35, [[0.12, 0], [0.135, 0.02], [0.165, 0.3], [0.175, 0.31], [0.155, 0.29], [0.115, 0.04], [0, 0.04]], 0x3f6f86, 1, 20);
  c.k.cyl('gloss', 0.75, 0.2, -0.35, 0.145, 0.145, 0.012, 0x2a4a52, 1, 20);
  c.k.box('lack', -1.25, 0, -0.45, 0.46, 0.2, 0.24, 0x7a2f26, 1, [0, 0.35, 0]);
  c.k.box('lack', -1.25, 0.2, -0.45, 0.47, 0.03, 0.25, 0x5a2018, 1, [0, 0.35, 0]);
  c.k.add('drift', plank(1.5, 0.46, 0.03, s + 30).rotateZ(0.03).rotateX(-0.12).translate(2.4, 0.62, 0.1), tint(0xc9bda2));
  for (const x of [1.85, 2.95]) beam(c, x, 0, 0.03, 0.05, 0.75, 0.05, DRIFT, 0.75);
  paint(c, 'ONLY SEAGULLS BITE', 2.4, 0.7, 0.131, 0.15, 0x2b2620, { tilt: -0.12, turn: 0.03, max: 1.36 });
  paint(c, 'Rekord: 4,2 kg (Kutter lügt)', 2.4, 0.55, 0.113, 0.12, 0xa23a26, { tilt: -0.12, turn: 0.03, hand: true, max: 1.36 });
};

export const LUNA_BUILD: Partial<Record<HubPiece['kind'], Build>> = { pier, pierrail, pierlamp, lightline, lunagate, wheel, wheelhouse, dancefloor, bassboat, speakers, truss, fishstand, photobooth, pierbench, anglers };
