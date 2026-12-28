import * as THREE from 'three';
import type { Col, PlaceKit } from './placeKit';
import { BRASS, IRON, STEEL, V, pick, rnd, type Draw } from './placeBits';
import { beam } from './placesZombie';

/** Unverwechselbare Orte auf ZE Last Train (Bahnhof, Signale) und ZE Whiteout (Flugzeugwrack, Eis, Raupe). Kollision: maps/coverZombie.ts. */

const BRICK = 0xd8a088,
  SAND = 0xe0d2b4,
  CAST = 0x3a5a50,
  WARM = 0xffcf8a;

// ---------------------------------------------------------------------------------------------------------------------
// Last Train

const canopy: Draw = (k) => {
  // Bahnsteigdach: Gusssäulen mit Schwingen, Schmetterlingsdach mit Holzunterseite und Zackenblende
  for (const s of [-1, 1]) {
    const x = s * 3;
    k.lathe('blech', x, 0, 0, [[0.27, 0], [0.27, 0.12], [0.19, 0.2], [0.16, 0.85], [0.19, 0.9], [0.12, 1.0], [0.1, 3.3], [0.17, 3.38], [0.13, 3.46], [0.13, 4.45]], CAST, 1, 16);
    for (const q of [-1, 1]) {
      const c = new THREE.QuadraticBezierCurve3(V(x, 3.4, q * 0.08), V(x, 4.25, q * 0.5), V(x, 4.62, q * 3.3));
      k.add('blech', new THREE.TubeGeometry(c, 14, 0.055, 6), CAST);
      k.add('blech', new THREE.TorusGeometry(0.24, 0.022, 6, 18).rotateY(Math.PI / 2).translate(x, 4.14, q * 0.62), CAST, 0.9);
    }
  }
  k.box('blech', 0, 4.38, 0, 12, 0.22, 0.2, CAST, 0.9);
  const tilt = Math.atan2(0.36, 4);
  for (const q of [-1, 1]) {
    const L = Math.hypot(4, 0.36);
    k.add('wood', new THREE.BoxGeometry(12, 0.05, L).rotateX(-q * tilt).translate(0, 4.76, q * 2), 0xb08c68);
    k.add('metal', new THREE.BoxGeometry(12.1, 0.05, L).rotateX(-q * tilt).translate(0, 4.82, q * 2), 0x6a7270);
    if (k.detail >= 0.5) for (let i = 0; i < 9; i++) k.add('wood', new THREE.BoxGeometry(12, 0.09, 0.06).rotateX(-q * tilt).translate(0, 4.66 + i * 0.04, q * (0.3 + i * 0.44)), 0x8a6a4c);
    // Zackenblende
    k.box('wood', 0, 4.86, q * 4.0, 12.1, 0.18, 0.05, SAND);
    const n = 40,
      w = 12.1 / n;
    const z = new THREE.Shape();
    z.moveTo(-6.05, 0);
    z.lineTo(6.05, 0);
    for (let i = n; i > 0; i--) z.lineTo(-6.05 + (i - 0.5) * w, -0.2), z.lineTo(-6.05 + (i - 1) * w, -0.05);
    k.slab('wood', z, 0, 4.86, q * 4.0 - 0.015, 0.03, SAND);
  }
  for (const s of [-1, 1]) k.box('blech', s * 6.02, 4.55, 0, 0.04, 0.3, 7.6, CAST, 0.8);
  // Hängelampen
  for (const x of [-4.5, -1.5, 1.5, 4.5]) {
    k.cyl('plain', x, 4.05, 0, 0.01, 0.01, 0.4, IRON, 1, 5);
    k.lathe('blech', x, 3.86, 0, [[0.26, 0], [0.24, 0.05], [0.09, 0.14], [0.05, 0.2]], 0x24443c, 1, 18);
    k.sphere('glow', x, 3.87, 0, 0.09, WARM, 2.2, 1);
  }
  k.sign('print', 'track1', 0, 4.08, 0.12, 0.88, 0.4);
  k.sign('print', 'track1', 0, 4.08, -0.12, 0.88, 0.4, 1, Math.PI);
  k.box('metal_dark', 0, 3.86, 0, 0.94, 0.46, 0.2, 0x20262c);
};

const stationfront: Draw = (k) => {
  // Empfangsgebäude aus Ziegel: Mittelportal mit Bogenfenster, vier Bogenfenster, Giebel mit Uhr
  const arch = (w: number, h: number) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, h - w / 2);
    s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false);
    s.lineTo(-w / 2, 0);
    return s;
  };
  k.box('brick', 0, 0, 0.12, 14, 6.4, 0.24, BRICK);
  k.box('sandstone', 0, 0, 0.17, 14, 0.7, 0.34, SAND);
  k.box('sandstone', 0, 3.98, 0.15, 14, 0.16, 0.32, SAND);
  k.box('sandstone', 0, 6.3, 0.2, 14.1, 0.3, 0.46, SAND);
  for (const x of [-6.85, -2.75, 2.75, 6.85]) for (let i = 0; i < 9; i++) k.box('sandstone', x, 0.7 + i * 0.62, 0.17, i % 2 ? 0.3 : 0.42, 0.56, 0.32, SAND, 0.96);
  // Giebel mit Uhr
  const g = new THREE.Shape();
  for (const [x, y] of [[-2.6, 0], [2.6, 0], [2.6, 1.0], [1.7, 1.25], [1.45, 2.2], [0, 2.85], [-1.45, 2.2], [-1.7, 1.25], [-2.6, 1.0]] as const) g.lineTo(x, y);
  k.slab('brick', g, 0, 6.6, 0, 0.3, BRICK);
  k.box('sandstone', 0, 9.38, 0.18, 0.5, 0.22, 0.44, SAND);
  k.cyl('sandstone', 0, 7.95, 0.3, 0.86, 0.86, 0.14, SAND, 1, 32, 'z');
  k.sign('lit', 'clock', 0, 7.95, 0.376, 1.42, 1.42, 1.05);
  // Fenster und Portal: leuchtende Bögen mit Sprossen
  const opening = (x: number, y: number, w: number, h: number, col: Col, lit: number) => {
    k.slab('sandstone', arch(w + 0.36, h + 0.18), x, y, 0.2, 0.1, SAND);
    k.slab('innen', arch(w, h), x, y, 0.302, 0.004, col, lit * 1.9);
    k.slab('glass', arch(w, h), x, y, 0.312, 0.004, 0xd8ecf0);
    for (let i = -1; i <= 1; i++) k.box('blech', x + (i * w) / 4, y, 0.325, 0.05, i ? h - w * 0.07 - 0.12 : h, 0.03, CAST);
    for (const yy of [0.33, 0.66]) k.box('blech', x, y + h * yy, 0.325, w, 0.05, 0.03, CAST);
    k.box('sandstone', x, y - 0.1, 0.3, w + 0.5, 0.1, 0.26, SAND);
  };
  opening(-5.7, 1.0, 1.4, 2.7, WARM, 0.75);
  opening(-3.7, 1.0, 1.4, 2.7, 0x30241a, 0.6);
  opening(3.7, 1.0, 1.4, 2.7, WARM, 0.8);
  opening(5.7, 1.0, 1.4, 2.7, 0x30241a, 0.6);
  for (const x of [-5.7, -3.7, 3.7, 5.7]) opening(x, 4.5, 1.1, 1.6, x < -5 ? WARM : 0x20242c, 0.6);
  opening(0, 4.35, 3.4, 1.85, WARM, 0.7);
  // Doppeltüren aus Eiche, mit Balken verriegelt
  k.box('sandstone', 0, 0, 0.26, 4.6, 3.6, 0.12, SAND);
  for (const s of [-1, 1]) {
    k.box('wood', s * 1.02, 0.06, 0.345, 1.96, 3.3, 0.06, 0x7a4c30);
    for (const q of [-1, 1]) {
      k.box('wood', s * 1.02 + q * 0.46, 0.3, 0.385, 0.72, 0.95, 0.03, 0x5c3622);
      k.box('glow', s * 1.02 + q * 0.46, 1.55, 0.378, 0.66, 1.5, 0.012, WARM, 0.55);
      k.box('wood', s * 1.02 + q * 0.46, 2.26, 0.39, 0.7, 0.05, 0.02, 0x5c3622);
    }
    k.box('chrome', s * 0.14, 1.1, 0.4, 0.04, 0.5, 0.05, BRASS);
  }
  k.box('wood', 0, 1.2, 0.43, 3.7, 0.2, 0.07, 0xa88058, 1, [0, 0, 0.03]);
  // Vordach aus Glas und Eisen, Schriftzug
  k.box('blech', 0, 3.72, 1.2, 5.7, 0.1, 1.6, CAST);
  k.box('glass', 0, 3.83, 1.2, 5.6, 0.03, 1.56, 0xd8ecf0);
  for (let i = -3; i <= 3; i++) k.box('blech', i * 0.93, 3.82, 1.2, 0.04, 0.09, 1.6, CAST);
  for (const s of [-1, 1]) k.add('blech', new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V(s * 2.6, 2.7, 0.36), V(s * 2.6, 3.65, 0.6), V(s * 2.6, 3.72, 1.9)), 12, 0.04, 6), CAST);
  k.box('metal_dark', 0, 3.86, 1.99, 5.4, 0.72, 0.06, 0x18202a);
  k.sign('lit', 'hbfName', 0, 4.22, 2.026, 5.2, 0.684, 1.1);
  for (const x of [-1.8, 1.8]) k.box('glow', x, 3.705, 1.2, 1.2, 0.02, 0.14, WARM, 1.6);
  // Fahrpläne neben dem Portal
  for (const s of [-1, 1]) {
    k.box('metal_dark', s * 2.42, 1.0, 0.36, 0.72, 1.06, 0.05, 0x20262c);
    k.sign('print', 'timetable', s * 2.42, 1.53, 0.388, 0.66, 0.99);
  }
};

const depboard: Draw = (k) => {
  for (const x of [-1.1, 1.1]) k.cyl('metal', x, 0.55, 0, 0.02, 0.02, 0.5, 0x4a4e52, 1, 6);
  k.box('metal_dark', 0, -0.6, 0, 2.9, 1.2, 0.3, 0x1c2024);
  for (const s of [-1, 1]) k.sign('lit', 'depBoard', 0, 0, s * 0.153, 2.76, 1.11, 1, s < 0 ? Math.PI : 0);
};
const stationclock: Draw = (k) => {
  k.cyl('blech', 0, 0.45, 0, 0.025, 0.025, 0.6, CAST, 1, 8);
  k.cyl('blech', 0, 0, 0, 0.5, 0.5, 0.2, CAST, 1, 28, 'z');
  for (const s of [-1, 1]) {
    k.add('chrome', new THREE.TorusGeometry(0.47, 0.03, 8, 30).translate(0, 0, s * 0.1), BRASS);
    k.sign('lit', 'clock', 0, 0, s * 0.104, 0.9, 0.9, 1.1, s < 0 ? Math.PI : 0);
  }
};

const signalbridge: Draw = (k) => {
  const RAIL = 0x7a8286,
    hw = 9.3;
  for (const s of [-1, 1]) {
    k.box('concrete', s * hw, 0, 0, 0.9, 0.24, 0.9);
    for (const x of [-0.24, 0.24]) for (const z of [-0.24, 0.24]) k.box('metal', s * hw + x, 0.2, z, 0.09, 7.1, 0.09, RAIL);
    for (let i = 0; i < 9; i++) {
      const y = 0.35 + i * 0.76;
      for (const q of [-1, 1]) {
        beam(k, 'metal', V(s * hw - 0.24, y, q * 0.24), V(s * hw + 0.24, y + 0.76, q * 0.24), 0.035, 0.035, RAIL, 0.9);
        const g = new THREE.BoxGeometry(0.035, 0.9, 0.035).rotateX((i % 2 ? 1 : -1) * 0.56).translate(s * hw + q * 0.24, y + 0.38, 0);
        k.add('metal', g, RAIL, 0.9);
      }
    }
  }
  // Fachwerkträger mit Laufsteg
  for (const z of [-0.38, 0.38]) {
    for (const y of [6.2, 7.22]) k.box('metal', 0, y, z, 18.6, 0.1, 0.09, RAIL);
    for (let i = 0; i < 18; i++) beam(k, 'metal', V(-9 + i, i % 2 ? 7.2 : 6.25, z), V(-8 + i, i % 2 ? 6.25 : 7.2, z), 0.05, 0.05, RAIL, 0.92);
  }
  k.box('metal_grate', 0, 6.24, 0, 18.4, 0.04, 0.72);
  // Lichtsignale: Tafel, Blenden, Leuchten (zwei Rot, eins Grün)
  for (const [x, z, on] of [[-4, -1, 0], [-1.4, -1, 0], [4, 1, 0], [1.4, 1, 2]] as const) {
    k.box('metal_dark', x, 6.02, z * 0.52, 0.52, 1.5, 0.1, 0x101214);
    for (let i = 0; i < 3; i++) {
      const y = 7.18 - i * 0.44;
      k.cyl('metal_dark', x, y, z * 0.62, 0.17, 0.17, 0.16, 0x0c0d0f, 1, 16, 'z');
      const c = [0xff2a18, 0xffb020, 0x30ff70][i];
      k.add('glow', new THREE.CircleGeometry(0.13, 18).rotateY(z < 0 ? Math.PI : 0).translate(x, y, z * 0.705), c, i === on ? 2.6 : 0.06);
      const hood = new THREE.CylinderGeometry(0.18, 0.18, 0.22, 14, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2);
      k.add('cloth', hood.translate(x, y, z * 0.78), 0x0c0d0f);
    }
  }
  // Scheinwerfer nach unten, Steigleiter
  for (const x of [-6, 0, 6]) k.box('metal_dark', x, 6.02, 0, 0.6, 0.16, 0.34, 0x24282c), k.box('glow', x, 6.0, 0, 0.5, 0.02, 0.26, 0xffe6b8, 2.2);
  for (let i = 0; i < 16; i++) k.cyl('metal', hw - 0.36, 0.7 + i * 0.36, 0, 0.012, 0.012, 0.4, RAIL, 1, 5, 'z');
  for (const z of [-0.2, 0.2]) k.cyl('metal', hw - 0.36, 0.4, z, 0.016, 0.016, 5.9, RAIL, 1, 5);
};

const steamloco: Draw = (k) => {
  // Laternen und Feuerschein, die dem Modell fehlen
  for (const [x, y, z] of [[-0.72, 1.42, 10.18], [0.72, 1.42, 10.18], [0, 3.32, 10.0]] as const) {
    k.cyl('metal_dark', x, y, z, 0.14, 0.14, 0.2, 0x1a1a1c, 1, 16, 'z');
    k.add('chrome', new THREE.TorusGeometry(0.135, 0.018, 6, 18).translate(x, y, z + 0.1), BRASS);
    k.add('glow', new THREE.CircleGeometry(0.115, 18).translate(x, y, z + 0.108), 0xfff0c0, 2.8);
  }
  for (const s of [-1, 1]) k.box('glow', s * 1.32, 2.62, -0.95, 0.01, 0.48, 0.5, 0xff8a34, 0.9);
  k.box('glow', 0, 1.7, -2.38, 0.8, 0.5, 0.02, 0xff6a1a, 1.8);
  // Kohlen auf dem Tender
  for (let i = 0; i < 46; i++) k.sphere('plain', (rnd(3, i, 1) - 0.5) * 1.5, 3.56 + 0.16 * rnd(3, i, 2), -6.0 + 3.4 * rnd(3, i, 3), 0.1 + 0.12 * rnd(3, i, 4), 0x17171a, 1, 0);
};

// ---------------------------------------------------------------------------------------------------------------------
// Whiteout

/** Fläche aus einem Gitter u,v ∈ [−1, 1]; f liefert den Punkt */
function sheet(nu: number, nv: number, f: (u: number, v: number) => THREE.Vector3) {
  const g = new THREE.PlaneGeometry(2, 2, nu, nv),
    p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const q = f(p.getX(i), -p.getY(i));
    p.setXYZ(i, q.x, q.y, q.z);
  }
  g.computeVertexNormals();
  return g;
}
/** Schneewehe: läuft am Rand flach in den Boden aus */
const heap = (k: PlaceKit, x: number, y: number, z: number, rx: number, h: number, rz: number) => {
  const sd = Math.round(x * 13 + z * 29);
  k.add(
    'snow',
    sheet(18, 14, (u, v) => {
      // Quadrat auf Kreis abbilden, Rand unregelmäßig
      const cx = u * Math.sqrt(1 - (v * v) / 2),
        cz = v * Math.sqrt(1 - (u * u) / 2),
        d = Math.min(1, Math.hypot(cx, cz)),
        a = Math.atan2(cz, cx);
      const e = 1.35 * (1 + 0.1 * Math.sin(a * 3 + sd) + 0.07 * Math.sin(a * 5 + sd * 2));
      const c = Math.cos((d * Math.PI) / 2);
      return V(x + cx * rx * e, y - 0.02 + h * c * c * (1 + 0.12 * Math.sin(cx * 5 + sd) * Math.cos(cz * 4)), z + cz * rz * e);
    }),
    0xffffff,
  );
};
/** Schneeauflage auf einem liegenden Zylinder (Achse z): Radius R um (x, y), halber Öffnungswinkel A, Länge 2·rz, Steigung der Achse */
const drape = (k: PlaceKit, x: number, y: number, z: number, R: number, A: number, rz: number, h: number, slope = 0) =>
  k.add(
    'snow',
    sheet(10, 24, (u, v) => {
      const w = A * (1 + 0.22 * Math.sin(v * 9 + x * 5) + 0.12 * Math.sin(v * 21));
      const t = Math.cos((u * Math.PI) / 2) ** 0.7 * Math.cos((v * Math.PI) / 2) ** 0.5;
      const q = R - 0.03 + h * t;
      return V(x + Math.sin(u * w) * q, y + Math.cos(u * w) * q + slope * v * rz, z + v * rz);
    }),
    0xffffff,
  );

const wreck: Draw = (k, _d, seed) => {
  // Bruchstelle: Spanten, Schott, hängende Kabel; innen Sitze im Dunkeln
  const ring = (x: number, y: number, z: number, r: number, yaw: number) => k.add('metal', new THREE.TorusGeometry(r, 0.045, 6, 30).rotateY(yaw).translate(x, y, z), 0x9ab0a4);
  for (const z of [-2.1, -1.75, -1.4]) ring(0.02, 1.83, z, 1.27, 0);
  k.add('plain', new THREE.CircleGeometry(1.26, 26).rotateY(Math.PI).translate(0.02, 1.83, -1.25), 0x15181a);
  for (const s of [-1, 1]) for (const y of [0, 1]) k.box('cloth', 0.02 + s * 0.68, 1.0 + y * 0.42, -1.45 + y * 0.12, 0.5, y ? 0.62 : 0.36, y ? 0.1 : 0.4, 0x2a4a5a);
  for (const [i, z] of [-4.35, -4.7, -5.05].entries()) ring(-0.62 - i * 0.09, 1.12, z, 1.18, 0.24);
  k.add('plain', new THREE.CircleGeometry(1.17, 26).rotateY(0.24).translate(-0.86, 1.12, -5.15), 0x15181a);
  for (let i = 0; i < 9; i++) {
    const a = rnd(seed, i, 1) * 6.28,
      x = Math.sin(a) * 1.15,
      y = 1.83 + Math.cos(a) * 1.15;
    k.tube('plain', [V(x, y, -2.0), V(x * 0.95, y - 0.12, -2.5 - 0.3 * rnd(seed, i, 2)), V(x * 0.9, Math.max(0.1, y - 0.6 - rnd(seed, i, 3)), -2.7 - 0.3 * rnd(seed, i, 4))], 0.014, pick<Col>([0xc83020, 0xe8b020, 0x202428, 0x3a70b0], rnd(seed, i, 5)), 8, 4);
  }
  // Schnee liegt auf Rumpf, Flügeln und Gondeln und türmt sich am Bug
  drape(k, 0.02, 1.98, 2.6, 1.3, 0.62, 4.5, 0.13, 0.03);
  drape(k, 3.85, 1.32, 1.5, 0.66, 0.8, 1.9, 0.1);
  drape(k, -3.7, 1.32, 2.1, 0.66, 0.8, 1.9, 0.1);
  drape(k, -0.95, 1.2, -6.4, 1.2, 0.5, 2.2, 0.1, -0.02);
  heap(k, 0.4, 0, 9.7, 2.0, 0.62, 1.3);
  heap(k, -1.6, 0, 7.6, 1.1, 0.42, 1.9);
  heap(k, 1.7, 0, 6.4, 1.0, 0.36, 2.0);
  heap(k, -3.2, 0, -7.6, 1.6, 0.4, 1.6);
  // verstreutes Gepäck, Kisten, Blechteile
  for (let i = 0; i < 14; i++) {
    const x = -4.6 + 9.4 * rnd(seed, i, 11),
      z = -2.7 - 1.3 * rnd(seed, i, 12) - (Math.abs(x) > 1.6 ? 1.4 * rnd(seed, i, 13) : 0);
    if (i % 2) k.box('gloss', x, 0.0, z, 0.52, 0.2, 0.36, pick<Col>([0x7a3a24, 0x2a4a6a, 0x3a3a3c, 0x8a7a3c], rnd(seed, i, 14)), 1, [0, rnd(seed, i, 15) * 3, 0.06]);
    else k.box('metal', x, 0.02, z, 0.6 + 0.6 * rnd(seed, i, 16), 0.025, 0.4, 0xc8ccce, 1, [0.1 * rnd(seed, i, 17), rnd(seed, i, 18) * 3, 0.12]);
  }
  k.sphere('glow', 0, 3.42, 5.4, 0.07, 0xff3020, 2.6, 1); // Blinklicht, noch in Betrieb
};
const wreckwing: Draw = (k) => {
  for (const [x, y, z, rx, rz] of [[2.6, 0.72, -0.3, 2.7, 0.62], [-2.4, 0.86, -1.6, 2.2, 0.8]] as const) heap(k, x, y, z, rx, 0.14, rz);
  drape(k, -5.25, 0.86, 2.0, 0.62, 0.8, 1.2, 0.1);
  heap(k, 6.2, 0, 0.1, 1.5, 0.62, 1.4);
  heap(k, -6.4, 0, -1.6, 1.1, 0.55, 1.6);
};

/** Unregelmäßiger Klotz: Quader mit verschobenen Ecken */
function chunk(k: PlaceKit, mat: 'icy' | 'snow', w: number, h: number, d: number, x: number, y: number, z: number, seed: number, rough: number, color: Col, shade = 1) {
  const g = new THREE.BoxGeometry(w, h, d, 5, 4, 3).toNonIndexed();
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const X = p.getX(i),
      Y = p.getY(i),
      Z = p.getZ(i);
    const q = [Math.round((X + 9) * 20), Math.round((Y + 9) * 20), Math.round((Z + 9) * 20)];
    const t = 1 - 0.13 * ((Y + h / 2) / h); // nach oben schmaler
    const n = (s: number) => (rnd(q[0] + seed, q[1] + s * 97, q[2]) - 1) * rough;
    const edge = (v: number, half: number) => (Math.abs(v) > half - 0.02 ? 1 : 0);
    p.setXYZ(i, X * t + Math.sign(X) * n(1) * edge(X, w / 2), Y + (Y > h / 2 - 0.02 ? n(2) : 0), Z * t + Math.sign(Z) * n(3) * edge(Z, d / 2));
  }
  g.computeVertexNormals();
  k.add(mat, g.translate(x, y + h / 2, z), color, shade);
}
/** Eingefrorene Gestalt: nur als dunkler Umriss im trüben Eis zu erkennen; arm: Winkel der Arme (0 hängend … π erhoben) */
function frozen(k: PlaceKit, x: number, y: number, z: number, yaw: number, arm: number, lean: number, coat: Col) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(lean, yaw, lean * 0.6, 'YXZ')).setPosition(x, y, z);
  const put = (g: THREE.BufferGeometry, c: Col, s = 1) => k.add('plain', g.applyMatrix4(m), c, s);
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, c: Col) => {
    const dir = b.clone().sub(a),
      L = dir.length(),
      q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
    put(new THREE.CylinderGeometry(r1, r0, L, 9).applyQuaternion(q).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), c);
    put(new THREE.SphereGeometry(r1 * 1.02, 8, 6).translate(b.x, b.y, b.z), c);
  };
  // Rumpf mit Schultern und Hüfte, Mantelsaum, Kopf mit hängendem Kinn
  const torso = new THREE.LatheGeometry([[0.001, 0], [0.24, 0], [0.2, 0.22], [0.17, 0.36], [0.23, 0.58], [0.21, 0.7], [0.08, 0.78], [0.065, 0.88]].map(([a, b]) => new THREE.Vector2(a, b)), 12).scale(1, 1, 0.66).translate(0, 0.78, 0);
  put(torso, coat);
  put(new THREE.SphereGeometry(0.115, 12, 10).scale(0.88, 1.15, 1).translate(0.02, 1.71, 0.05), 0x37423e);
  put(new THREE.SphereGeometry(0.07, 8, 6).scale(0.9, 0.7, 1).translate(0.02, 1.62, 0.1), 0x2c3432);
  for (const s of [-1, 1]) {
    const knee = V(s * 0.13, 0.46, 0.07 + s * 0.06);
    limb(V(s * 0.1, 0.84, 0), knee, 0.095, 0.065, 0x161c22);
    limb(knee, V(s * 0.15, 0.08, -0.05), 0.065, 0.045, 0x161c22);
    put(new THREE.BoxGeometry(0.1, 0.09, 0.27).translate(s * 0.15, 0.045, 0.02), 0x101316);
    const bend = arm - (s > 0 ? 0.35 : 0);
    const el = V(s * (0.25 + 0.14 * Math.sin(bend)), 1.42 - 0.29 * Math.cos(bend), 0.08 + 0.16 * Math.sin(bend)),
      hand = el.clone().add(V(s * -0.02, -0.24 * Math.cos(bend * 1.2), 0.17));
    limb(V(s * 0.21, 1.43, 0), el, 0.062, 0.05, coat);
    limb(el, hand, 0.048, 0.034, coat);
    for (let i = -1; i <= 1; i++) limb(hand, hand.clone().add(V(i * 0.035, -0.09 * Math.cos(bend * 1.2) + 0.02, 0.07)), 0.013, 0.008, 0x37423e);
  }
}
const iceblock: Draw = (k, _d, seed) => {
  const o = seed % 2 ? 1 : -1;
  frozen(k, -1.0, 0.12, 0.62, 0.35, 2.4, -0.12, 0x2a1612);
  frozen(k, 0.75, 0.08, 0.5, -0.3, 1.3, 0.1, 0x141e26);
  frozen(k, 1.55 * o, 0.1, -0.35, 2.7, 2.0, 0.12, 0x20221a);
  // trüber Kern hinter den Gestalten, klare Hülle davor
  chunk(k, 'icy', 4.8, 2.4, 2.8, 0, 0, 0, seed, 0.3, 0x86c4de);
  chunk(k, 'icy', 4.1, 2.2, 0.9, 0, 0, -0.05, seed + 3, 0.2, 0x9fd6ea);
  chunk(k, 'icy', 1.5, 1.2, 1.3, -1.75, 0, 1.0, seed + 5, 0.2, 0xa8dcf0);
  chunk(k, 'icy', 1.1, 0.7, 0.9, 1.8, 0, 1.2, seed + 8, 0.2, 0xa8dcf0);
  // Schneehaube mit Überhang, Eiszapfen, Verwehung am Fuß
  chunk(k, 'snow', 4.25, 0.16, 2.45, 0, 2.24, 0, seed + 11, 0.08, 0xffffff);
  heap(k, 0.1, 2.36, 0, 1.5, 0.34, 0.85);
  for (let i = 0; i < 16; i++) {
    const L = 0.12 + 0.34 * rnd(seed, i, 31);
    k.add('icy', new THREE.ConeGeometry(0.03 + 0.02 * rnd(seed, i, 32), L, 6).rotateX(Math.PI).translate(-2 + (4 * i) / 15 + 0.1 * rnd(seed, i, 33), 2.2 - L / 2, 1.2 - 0.06 * rnd(seed, i, 34)), 0xd8f0f8);
  }
  heap(k, 1.6, 0, 1.45, 1.1, 0.34, 0.6);
  heap(k, -0.8, 0, 1.75, 1.0, 0.24, 0.5);
  heap(k, -0.4, 0, -1.35, 1.9, 0.4, 0.5);
};

const genset: Draw = (k) => {
  const YEL = 0xd8901c,
    DG = 0x38544c;
  // Grundrahmen mit Warnkante
  k.box('metal_dark', 0, 0, 0, 6.4, 0.34, 1.9, 0x5a5a5c);
  for (const s of [-1, 1]) k.box('blech', 0, 0.12, s * 0.97, 6.4, 0.3, 0.07, YEL), k.box('hazard', 2.2, 0.14, s * 1.008, 1.7, 0.24, 0.008);
  // V-Motor: Block, Ölwanne, zwei schräge Zylinderbänke mit Hauben und Krümmern
  k.box('blech', 0.7, 0.44, 0, 2.9, 0.86, 0.86, DG);
  k.box('metal_dark', 0.7, 0.36, 0, 2.6, 0.16, 0.7, 0x4a4a4c);
  for (const s of [-1, 1]) {
    k.box('blech', 0.7, 1.16, s * 0.4, 2.86, 0.56, 0.46, DG, 1.05, [s * 0.5, 0, 0]);
    k.box('metal', 0.7, 1.58, s * 0.62, 2.8, 0.16, 0.36, 0xc8ccce, 1, [s * 0.5, 0, 0]);
    k.cyl('metal', 0.7, 1.34, s * 0.88, 0.085, 0.085, 2.8, 0x8a5a40, 1, 12, 'x');
    for (let i = 0; i < 6; i++) {
      k.cyl('chrome', -0.45 + i * 0.46, 1.72, s * 0.62, 0.035, 0.035, 0.07, BRASS, 1, 8);
      k.box('blech', -0.45 + i * 0.46, 0.62, s * 0.44, 0.3, 0.42, 0.03, DG, 1.25);
      k.cyl('chrome', -0.45 + i * 0.46, 0.83, s * 0.46, 0.022, 0.022, 0.03, STEEL, 1, 8, 'z');
    }
    k.tube('metal', [V(-0.2, 1.3, s * 0.9), V(-0.6, 1.7, s * 0.7), V(-0.3, 2.1, s * 0.3), V(0.3, 2.3, 0)], 0.07, 0x8a5a40, 14, 8);
  }
  // Luftfilter, Turbolader, Auspuff mit Schalldämpfer durch das Dach
  k.cyl('blech', 1.4, 1.94, 0, 0.24, 0.24, 0.9, YEL, 1, 22, 'x');
  k.lathe('metal', 0.3, 1.9, 0, [[0.12, 0], [0.24, 0.1], [0.24, 0.26], [0.1, 0.36], [0.1, 0.8]], 0xa8a8aa, 1, 20);
  k.cyl('metal', 0.3, 2.7, 0, 0.23, 0.23, 1.2, 0x7a6a60, 1, 20);
  k.cyl('metal', 0.3, 3.9, 0, 0.1, 0.1, 1.6, 0x7a6a60, 1, 14);
  // Generator mit Lüftungsschlitzen
  k.cyl('blech', -1.6, 1.08, 0, 0.66, 0.66, 1.5, YEL, 1, 30, 'x');
  for (const x of [-2.3, -0.9]) k.cyl('blech', x, 1.08, 0, 0.71, 0.71, 0.08, YEL, 0.85, 30, 'x');
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    k.box('plain', -1.6, 1.08 + Math.cos(a) * 0.662 - 0.02, Math.sin(a) * 0.662, 1.0, 0.04, 0.012, 0x1c1610, 1, [a, 0, 0]);
  }
  k.box('metal_dark', -1.6, 0.34, 0, 1.2, 0.2, 0.9, 0x4a4a4c);
  // Kühler mit Lüfter
  k.box('blech', 2.75, 0.42, 0, 0.62, 1.86, 1.96, YEL);
  for (const s of [-1, 1]) for (let i = 0; i < 16; i++) k.box('metal_dark', 2.75 + s * 0.315, 0.56 + i * 0.1, 0, 0.012, 0.05, 1.7, 0x2a2c30);
  k.cyl('metal', 2.38, 1.3, 0, 0.62, 0.62, 0.06, 0x2a2c30, 1, 26, 'x');
  for (let i = 0; i < 6; i++) k.box('metal', 2.32, 1.02, 0, 0.03, 0.56, 0.16, 0xb8bcc0, 1, [(i * Math.PI) / 3, 0, 0]);
  k.box('metal_dark', 2.62, 2.28, 0, 0.2, 0.1, 0.3, 0x3a3a3c);
  // Schaltkasten
  k.box('blech', -2.85, 0.42, 0, 0.58, 1.58, 1.16, 0x5a6a6e);
  k.box('glow', -3.145, 1.5, 0, 0.012, 0.22, 0.46, 0x5affb0, 0.8);
  for (let i = 0; i < 5; i++) k.sphere('glow', -3.15, 1.3, -0.3 + i * 0.15, 0.022, [0x5aff8a, 0x5aff8a, 0xffc24a, 0xff4a2a, 0x5aff8a][i], 2, 0);
  k.box('blech', -3.15, 0.6, 0, 0.02, 0.56, 0.9, 0x6a7a7e);
  k.tube('rubber', [V(-2.85, 0.9, 0.58), V(-2.6, 0.5, 0.9), V(-2.0, 0.42, 0.7), V(-1.8, 0.7, 0.6)], 0.04, 0x141416, 14, 6);
};

const snowcat: Draw = (k) => {
  const ORG = 0xd8501c;
  // Raupenketten: Laufrollen, Band mit Stegen
  for (const s of [-1, 1]) {
    const x = s * 1.0,
      path: [number, number][] = [];
    const band = new THREE.Shape();
    band.moveTo(-1.6, 0.06);
    band.lineTo(1.5, 0.06);
    band.absarc(1.52, 0.44, 0.38, -Math.PI / 2, Math.PI / 2, false);
    band.lineTo(-1.6, 0.86);
    band.absarc(-1.62, 0.46, 0.4, Math.PI / 2, (3 * Math.PI) / 2, false);
    const hole = new THREE.Path();
    hole.moveTo(-1.6, 0.13);
    hole.lineTo(1.5, 0.13);
    hole.absarc(1.52, 0.44, 0.31, -Math.PI / 2, Math.PI / 2, false);
    hole.lineTo(-1.6, 0.79);
    hole.absarc(-1.62, 0.46, 0.33, Math.PI / 2, (3 * Math.PI) / 2, false);
    band.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(band, { depth: 0.62, bevelEnabled: false, curveSegments: 10 }).rotateY(-Math.PI / 2).translate(x + 0.31, 0, 0);
    k.add('rubber', g, 0x2a2c2e);
    for (let i = 0; i < 24; i++) path.push([-1.6 + (3.1 * i) / 23, 0]);
    for (const [z] of path) for (const y of [0.03, 0.87]) k.box('metal', x, y, z, 0.66, 0.04, 0.035, 0xa8acae);
    for (const z of [-1.62, -0.98, -0.34, 0.3, 0.94, 1.52]) k.cyl('metal_dark', x, 0.42, z, 0.28, 0.28, 0.5, 0x4a4e52, 1, 18, 'x'), k.cyl('blech', x + s * 0.27, 0.42, z, 0.13, 0.13, 0.04, ORG, 1, 12, 'x');
  }
  k.box('metal_dark', 0, 0.4, 0, 1.36, 0.6, 4.0, 0x2a2e32);
  // Aufbau: Haube, Kabine mit Schrägscheibe, Pritsche
  k.box('blech', 0, 0.98, -0.15, 2.34, 0.34, 4.1, ORG);
  k.box('blech', 0, 1.3, 1.7, 1.9, 0.12, 0.42, ORG, 0.9);
  const side = new THREE.Shape();
  for (const [z, y] of [[-0.4, 1.32], [1.58, 1.32], [1.5, 1.72], [1.02, 2.56], [-0.34, 2.56]] as const) side.lineTo(z, y);
  k.add('blech', new THREE.ExtrudeGeometry(side, { depth: 1.94, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 3 }).rotateY(-Math.PI / 2).translate(0.97, 0, 0), ORG);
  k.box('gloss', 0, 1.78, -0.46, 1.5, 0.62, 0.02, 0x101a22);
  k.cyl('metal', -1.12, 1.3, -0.62, 0.05, 0.05, 1.5, 0x5a5450, 1, 10); // Auspuff
  for (const s of [-1, 1]) {
    const w = new THREE.Shape();
    const pts = [[-0.24, 1.7], [1.4, 1.7], [0.98, 2.46], [-0.24, 2.46]] as const;
    for (const [z, y] of s > 0 ? [...pts].reverse() : pts) w.lineTo(-s * z, y);
    k.add('gloss', new THREE.ShapeGeometry(w).rotateY((s * Math.PI) / 2).translate(s * 1.036, 0, 0), 0x101a22);
    k.box('blech', s * 1.04, 1.32, 0.36, 0.02, 1.16, 0.05, 0x1a1c1e);
    k.box('chrome', s * 1.06, 1.58, 0.52, 0.03, 0.04, 0.18, STEEL);
    k.box('metal_dark', s * 1.22, 1.9, 1.5, 0.1, 0.3, 0.05, 0x1a1c1e);
    k.sign('print', 'hangar', s * 1.178, 1.14, -1.25, 1.1, 0.26, 1, (s * Math.PI) / 2);
  }
  k.add('gloss', new THREE.PlaneGeometry(1.8, 0.84).rotateX(-0.52).translate(0, 2.18, 1.335), 0x14222c);
  k.box('blech', 0, 2.56, 0.32, 2.16, 0.09, 1.5, IRON);
  for (const x of [-0.75, -0.25, 0.25, 0.75]) k.cyl('metal_dark', x, 2.74, 1.02, 0.1, 0.1, 0.12, 0x1a1c1e, 1, 14, 'z'), k.add('glow', new THREE.CircleGeometry(0.085, 14).translate(x, 2.74, 1.085), 0xfff0d0, 2.6);
  k.cyl('glow', 0.7, 2.65, -0.1, 0.07, 0.06, 0.14, 0xff8a1c, 2.2, 12);
  for (const s of [-1, 1]) k.add('glow', new THREE.CircleGeometry(0.1, 14).translate(s * 0.75, 1.5, 1.915), 0xfff0d0, 2), k.cyl('metal_dark', s * 0.75, 1.5, 1.87, 0.12, 0.12, 0.08, 0x1a1c1e, 1, 14, 'z');
  // Pritsche mit Kisten unter Schnee
  for (const s of [-1, 1]) k.box('blech', s * 1.03, 1.32, -1.28, 0.05, 0.38, 1.74, ORG, 0.9);
  k.box('blech', 0, 1.32, -2.13, 2.1, 0.38, 0.05, ORG, 0.9);
  k.box('wood', -0.4, 1.32, -1.5, 0.9, 0.42, 0.8, 0xb08c60);
  k.box('blech', 0.55, 1.32, -1.0, 0.5, 0.5, 0.4, 0x3a5a3a);
  heap(k, -0.4, 1.73, -1.5, 0.36, 0.1, 0.32);
  heap(k, 0, 2.63, 0.2, 0.75, 0.09, 0.42);
  // Räumschild an Hubarmen
  const blade = new THREE.Shape();
  blade.moveTo(0, 0.08);
  blade.quadraticCurveTo(-0.22, 0.55, 0.06, 1.02);
  blade.lineTo(0.12, 1.02);
  blade.quadraticCurveTo(-0.14, 0.55, 0.08, 0.08);
  k.add('blech', new THREE.ExtrudeGeometry(blade, { depth: 2.9, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(1.45, 0, 2.5), 0xe0a020);
  k.box('metal', 0, 0.05, 2.57, 2.94, 0.1, 0.05, 0xb8bcbe);
  for (const s of [-1, 1]) beam(k, 'metal_dark', V(s * 0.5, 0.62, 1.9), V(s * 0.5, 0.5, 2.44), 0.12, 0.12, 0x4a4e52), beam(k, 'chrome', V(s * 0.25, 1.1, 1.92), V(s * 0.3, 0.8, 2.42), 0.06, 0.06, STEEL);
  heap(k, 0, 0, 2.95, 1.5, 0.42, 0.55);
};

const polemarker: Draw = (k) => {
  // Markierung des „nördlichsten Punkts“: Ringelpfosten mit Spiegelkugel, sechs Flaggen im Halbkreis
  k.cyl('concrete', 0, 0, 0, 0.44, 0.4, 0.3, 0xffffff, 1, 20);
  for (let i = 0; i < 7; i++) k.cyl('gloss', 0, 0.3 + i * 0.15, 0, 0.075, 0.075, 0.15, i % 2 ? 0xf0f0ee : 0xc8241c, 1, 16);
  k.sphere('chrome', 0, 1.6, 0, 0.25, 0xf4f6f8, 1, 3);
  k.box('wood', 0, 0.55, 0.62, 1.3, 0.48, 0.05, 0x7a5a3c);
  k.sign('print', 'poleSign', 0, 0.79, 0.65, 1.22, 0.436);
  for (const s of [-1, 1]) k.box('wood', s * 0.5, 0, 0.6, 0.06, 0.6, 0.06, 0x7a5a3c);
  for (let i = 0; i < 6; i++) {
    const a = Math.PI + ((i - 2.5) / 5) * Math.PI * 0.9,
      x = Math.sin(a) * 2.6,
      z = Math.cos(a) * 2.6;
    k.cyl('chrome', x, 0, z, 0.025, 0.02, 4.1, 0xd8dcde, 1, 8);
    k.sphere('chrome', x, 4.12, z, 0.05, BRASS, 1, 1);
    heap(k, x, 0, z, 0.3, 0.16, 0.3);
    for (const s of [0, Math.PI]) k.sign('print', `flag${i}`, x + 0.5, 3.72, z + (s ? -0.004 : 0.004), 0.95, 0.614, 1, s);
  }
};

const switchgear: Draw = (k) => {
  // Schaltanlage: fünf Felder mit Zeigern, Leuchten und Hebeln, Leuchtschaltbild
  for (let i = 0; i < 5; i++) {
    const x = -1.68 + i * 0.84;
    k.box('blech', x, 0.1, 0, 0.82, 2.1, 0.66, 0x6a7c78);
    k.box('blech', x, 0.16, 0.334, 0.76, 1.98, 0.012, 0x7a8c88);
    if (i !== 2) {
      for (const q of [-1, 1]) {
        k.cyl('plain', x + q * 0.18, 1.9, 0.345, 0.11, 0.11, 0.02, 0xf2efe4, 1, 20, 'z');
        k.add('metal_dark', new THREE.TorusGeometry(0.11, 0.014, 6, 20).translate(x + q * 0.18, 1.9, 0.356), 0x20282a);
        k.box('plain', x + q * 0.18, 1.88, 0.36, 0.008, 0.09, 0.004, 0xb0281a, 1, [0, 0, q * 0.6 + i * 0.2]);
      }
      for (let j = 0; j < 4; j++) k.sphere('glow', x - 0.24 + j * 0.16, 1.62, 0.348, 0.028, [0x5aff8a, 0xff4a2a, 0xffc24a, 0x5aff8a][(i + j) % 4], 2, 1);
      k.box('metal_dark', x, 1.02, 0.35, 0.22, 0.4, 0.05, 0x2a3032);
      beam(k, 'metal', V(x, 1.2, 0.36), V(x, i % 2 ? 1.5 : 1.04, 0.52), 0.04, 0.04, STEEL);
      k.sphere('gloss', x, i % 2 ? 1.52 : 1.02, 0.53, 0.05, 0xc8241c, 1, 1);
    }
    for (let j = 0; j < 5; j++) k.box('plain', x, 0.3 + j * 0.07, 0.342, 0.5, 0.025, 0.006, 0x24302e);
  }
  k.box('metal_dark', 0, 1.06, 0.36, 0.86, 1.02, 0.05, 0x1a2422);
  k.sign('lit', 'gridPanel', 0, 1.62, 0.388, 0.8, 0.457, 0.9);
  k.box('metal_dark', 0, 0, 0, 4.24, 0.1, 0.7, IRON);
  k.box('metal_dark', 0, 2.2, 0, 4.24, 0.05, 0.7, IRON);
  for (const x of [-1.6, 0, 1.6]) k.cyl('metal', x, 2.25, -0.1, 0.07, 0.07, 1.1, 0x8a9094, 1, 12);
};

export const ZOMBIE_NORTH_PLACES = { canopy, stationfront, depboard, stationclock, signalbridge, steamloco, wreck, wreckwing, iceblock, genset, snowcat, polemarker, switchgear };
export const ZOMBIE_NORTH_HANGING = ['depboard', 'stationclock'] as const;
