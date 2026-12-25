import * as THREE from 'three';
import { FERRIS, TRUSS } from '@strike/shared';
import type { Col, PlaceKit, PlaceMat } from './placeKit';
import { BRASS, IRON, STEEL, V, pick, rnd, type Draw } from './placeBits';

/** Unverwechselbare Orte auf ZE Outbreak: Rummelplatz, Straßenbahn, Kino, U-Bahnhof, Entseuchung, Marktbrücke. Kollision: maps/coverZombie.ts. */

const RED = 0xa81c24,
  GOLD = 0xe8b23a,
  IVORY = 0xf2e8cf,
  BULB = 0xffd48a,
  GREEN = 0x4f8a70;

/** Balken mit rechteckigem Querschnitt zwischen zwei Punkten (Breite w quer, Tiefe d in z) */
export function beam(k: PlaceKit, mat: PlaceMat, a: THREE.Vector3, b: THREE.Vector3, w: number, d: number, color: Col, shade = 1) {
  const dir = b.clone().sub(a),
    len = dir.length();
  const g = new THREE.BoxGeometry(w, len, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.5, (uv.getY(i) * len) / 2);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()));
  k.add(mat, g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color, shade);
}
/** Glühlampe; jede fünfte ist kaputt */
function bulb(k: PlaceKit, x: number, y: number, z: number, seed: number, col: Col = BULB, r = 0.045) {
  if (rnd(seed, 71) < 0.2) k.sphere('plain', x, y, z, r, 0x4a4038, 1, 0);
  else k.sphere('glow', x, y, z, r, col, 2.4, 0);
}
/** Lampenreihe zwischen zwei Punkten */
function bulbRow(k: PlaceKit, a: THREE.Vector3, b: THREE.Vector3, step: number, seed: number, col: Col = BULB, r = 0.045) {
  const n = Math.max(1, Math.round((a.distanceTo(b) / step) * (k.detail >= 0.5 ? 1 : 0.5)));
  for (let i = 0; i <= n; i++) bulb(k, a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n, a.z + ((b.z - a.z) * i) / n, seed * 97 + i, col, r);
}
/** Stoffbahnen eines Dachs, abwechselnd zweifarbig: von der hohen Kante (z0, y0) zur niedrigen (z1, y1), mit Bogenkante */
function stripes(k: PlaceKit, x0: number, x1: number, y0: number, z0: number, y1: number, z1: number, a: Col, b: Col, n: number, drop = 0.22) {
  const w = (x1 - x0) / n,
    len = Math.hypot(y1 - y0, z1 - z0),
    tilt = Math.atan2(y0 - y1, z1 - z0);
  for (let i = 0; i < n; i++) {
    const c = i % 2 ? b : a,
      x = x0 + (i + 0.5) * w;
    k.add('cloth', new THREE.PlaneGeometry(w, len).rotateX(-Math.PI / 2 + tilt).translate(x, (y0 + y1) / 2, (z0 + z1) / 2), c);
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(w / 2, -drop * 0.55);
    s.quadraticCurveTo(0, -drop * 1.35, -w / 2, -drop * 0.55);
    k.add('cloth', new THREE.ShapeGeometry(s, 5).translate(x, y1, z1), c, 0.92);
  }
}
/** Teddybär, etwa 0,34 · s hoch */
function teddy(k: PlaceKit, x: number, y: number, z: number, s: number, col: Col) {
  k.sphere('plain', x, y + 0.11 * s, z, 0.1 * s, col, 1, 1, 1.1);
  k.sphere('plain', x, y + 0.27 * s, z + 0.01 * s, 0.075 * s, col, 1.08, 1);
  k.sphere('plain', x, y + 0.255 * s, z + 0.075 * s, 0.034 * s, IVORY, 1, 1);
  k.sphere('plain', x, y + 0.27 * s, z + 0.106 * s, 0.012 * s, 0x1a1210, 1, 0);
  k.sphere('plain', x, y + 0.11 * s, z + 0.055 * s, 0.062 * s, IVORY, 0.92, 1);
  for (const q of [-1, 1]) {
    k.sphere('plain', x + q * 0.06 * s, y + 0.335 * s, z, 0.028 * s, col, 0.94, 0);
    k.sphere('plain', x + q * 0.028 * s, y + 0.29 * s, z + 0.066 * s, 0.009 * s, 0x100c0a, 1, 0);
    k.sphere('plain', x + q * 0.115 * s, y + 0.15 * s, z + 0.03 * s, 0.038 * s, col, 0.94, 0, 1.5);
    k.sphere('plain', x + q * 0.06 * s, y + 0.03 * s, z + 0.09 * s, 0.042 * s, col, 0.96, 0);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Rummelplatz

/** Fester Teil des Riesenrads: Gestell, Nabe, Einstieg, Kassenhaus. Rad und Gondeln drehen sich (render/zeEvents.ts). */
export const ferrisFrame: Draw = (k, _d, seed) => {
  const { hub, foot } = FERRIS;
  // zwei A-Böcke auf Betonfüßen; zwischen ihnen läuft das Rad, also keine Querverbindung außer der Achse
  for (const z of [-1.55, 1.55]) {
    for (const s of [-1, 1]) {
      beam(k, 'metal', V(s * foot, 0.2, z), V(s * 0.3, hub + 0.1, z), 0.3, 0.3, IVORY);
      k.box('concrete', s * foot, 0, z + (z > 0 ? 0.1 : -0.1), 0.9, 0.35, 0.9);
      k.box('metal_dark', s * foot, 0.35, z, 0.5, 0.05, 0.5, 0x6a6a6c);
    }
    beam(k, 'metal', V(-2.95, 3.65, z), V(2.95, 3.65, z), 0.16, 0.14, IVORY, 0.92);
    beam(k, 'metal', V(-1.7, 6.7, z), V(1.7, 6.7, z), 0.14, 0.12, IVORY, 0.92);
    for (const s of [-1, 1]) bulbRow(k, V(s * (foot - 0.3), 0.9, z + Math.sign(z) * 0.18), V(s * 0.45, hub - 0.4, z + Math.sign(z) * 0.18), 0.55, seed + (z > 0 ? 3 : 0) + s, BULB, 0.05);
  }
  // Nabe mit Sonnenscheibe
  k.cyl('metal', 0, hub, 0, 0.42, 0.42, 3.3, 0x8a8a8c, 1, 24, 'z');
  for (const s of [-1, 1]) {
    k.sign('lit', 'ferrisHub', 0, hub, s * 1.72, 1.9, 1.9, 1.1, s < 0 ? Math.PI : 0);
    k.cyl('blech', 0, hub, s * 1.66, 0.98, 0.98, 0.08, GOLD, 1, 28, 'z');
  }
  // Einstieg: Podest aus Riffelblech mit Stufe, Geländer, Steuerhebel
  k.box('metal_grate', 0, 0.34, 0.95, 4.6, 0.06, 3.9);
  k.box('blech', 0, 0, 0.95, 4.56, 0.34, 3.86, RED, 0.8);
  k.box('hazard', 0, 0.3, 2.905, 4.6, 0.1, 0.012);
  for (const s of [-1, 1]) {
    for (const z of [0.8, 1.8, 2.85]) k.cyl('metal', s * 2.25, 0.4, z, 0.025, 0.025, 1, GOLD, 1, 7);
    for (const y of [0.9, 1.38]) k.cyl('metal', s * 2.25, y, 1.82, 0.022, 0.022, 2.1, GOLD, 1, 7, 'z');
  }
  // Kassenhaus
  k.shift(3.55, 0, 2.8);
  kiosk(k, 0.6, 2.45, seed, 0x1c4a7a);
};

/** Radkränze, Speichen und Fachwerk um die Nabe (Ursprung), Achse z */
export function ferrisWheel(k: PlaceKit, seed: number) {
  const { r, n } = FERRIS;
  const at = (a: number, q: number, z: number) => V(Math.sin(a) * q, -Math.cos(a) * q, z);
  for (const s of [-1, 1]) {
    const z = s * 0.72;
    k.cyl('blech', 0, 0, z, 0.95, 0.95, 0.12, RED, 1, 28, 'z');
    for (const [q, t] of [[r, 0.075], [r - 0.75, 0.05], [r * 0.5, 0.04]] as const) k.add('metal', new THREE.TorusGeometry(q, t, 6, 60).translate(0, 0, z), q === r ? RED : IVORY);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2,
        half = Math.PI / n;
      beam(k, 'metal', at(a, 0.8, z), at(a, r, z), 0.09, 0.07, IVORY);
      beam(k, 'metal', at(a, r - 0.75, z), at(a + half, r, z), 0.05, 0.05, IVORY, 0.9);
      beam(k, 'metal', at(a + half, r, z), at(a + 2 * half, r - 0.75, z), 0.05, 0.05, IVORY, 0.9);
      beam(k, 'metal', at(a, r * 0.5, z), at(a + half * 2, r - 0.75, z), 0.035, 0.035, IVORY, 0.8);
      // Achse der Gondel
      if (s > 0) k.cyl('metal', at(a, r, 0).x, at(a, r, 0).y, 0, 0.05, 0.05, 1.6, 0x7a7a7c, 1, 8, 'z');
    }
    const nb = k.detail >= 0.5 ? 60 : 30;
    for (let i = 0; i < nb; i++) {
      const p = at(((i + 0.5) / nb) * Math.PI * 2, r + 0.02, z + s * 0.1);
      bulb(k, p.x, p.y, p.z, seed * 7 + i + (s > 0 ? 500 : 0), i % 3 ? BULB : 0xff5a4a, 0.055);
    }
    if (k.detail >= 0.5)
      for (let i = 0; i < n; i++)
        for (let j = 1; j < 7; j++) {
          const p = at((i / n) * Math.PI * 2, 0.9 + j * 0.92, z + s * 0.07);
          bulb(k, p.x, p.y, p.z, seed * 11 + i * 9 + j, 0xfff0c8, 0.04);
        }
  }
}

export const GONDOLA_PAINT = [0xc02a2a, 0x2a6ab0, 0xe0a020, 0x2f8a5a, 0xb03a88, 0xd86a20];
/** Eine Gondel, hängt am Ursprung (ihrer Achse). `body`: lackierte Teile in Weiß, die Farbe kommt je Gondel dazu; sonst der Rest. */
export function ferrisGondola(k: PlaceKit, body: boolean) {
  const y = 0;
  if (body) {
    k.box('blech', 0, y - 0.12, 0, 1.44, 0.07, 1.12);
    k.add('blech', new THREE.ConeGeometry(0.92, 0.3, 4, 1).rotateY(Math.PI / 4).scale(1.02, 1, 0.8).translate(0, y + 0.1, 0));
    for (const sz of [-1, 1]) k.box('blech', 0, y - 2.0, sz * 0.48, 1.32, 0.78, 0.04);
    for (const sx of [-1, 1]) k.box('blech', sx * 0.64, y - 2.0, 0, 0.04, 0.78, 0.94, 0xffffff, 0.92);
    return;
  }
  for (const sz of [-1, 1]) {
    k.box('blech', 0, y - 0.25, sz * 0.55, 1.44, 0.13, 0.02, IVORY); // Volant
    k.box('blech', 0, y - 1.72, sz * 0.503, 1.32, 0.1, 0.008, IVORY);
  }
  for (const sx of [-1, 1]) {
    k.box('blech', sx * 0.71, y - 0.25, 0, 0.02, 0.13, 1.1, IVORY);
    for (const sz of [-1, 1]) k.cyl('chrome', sx * 0.6, y - 1.25, sz * 0.45, 0.02, 0.02, 1.1, STEEL, 0.8, 6);
    k.box('plain', sx * 0.42, y - 1.72, 0, 0.36, 0.06, 0.84, 0x6a4630); // Bank
  }
  k.box('blech', 0, y - 2.05, 0, 1.24, 0.08, 0.94, 0x3a3230);
  k.box('chrome', 0, y - 1.24, 0, 1.36, 0.04, 1.0, STEEL, 0.8);
}

/** Riesenrad im Stillstand (Karten ohne Ereignis) */
const ferris: Draw = (k, d, seed) => {
  ferrisFrame(k, d, seed);
  const yaw = Math.round((d.yaw ?? 0) / (Math.PI / 2)) * (Math.PI / 2);
  ferrisWheel(k.place(d.pos.x, d.pos.y, d.pos.z, yaw).shift(0, FERRIS.hub, 0), seed);
  for (let i = 0; i < FERRIS.n; i++) {
    const a = (i / FERRIS.n) * Math.PI * 2;
    k.place(d.pos.x, d.pos.y, d.pos.z, yaw).shift(Math.sin(a) * FERRIS.r, FERRIS.hub - Math.cos(a) * FERRIS.r, 0);
    ferrisGondola(k, false);
    ferrisGondola(k, true);
  }
};

/** Kassenhäuschen: unten Paneele, darüber Scheiben, geschweiftes Dach; h = Höhe der Wände, hw = halbe Breite */
function kiosk(k: PlaceKit, hw: number, h: number, seed: number, col: Col) {
  const w = hw * 2;
  k.box('blech', 0, 0, 0, w, 1.0, w, col);
  for (const [x, z, yaw] of [[0, 1, 0], [0, -1, 0], [1, 0, 1], [-1, 0, 1]] as const)
    for (const q of [-1, 1]) k.box('blech', yaw ? x * (hw + 0.006) : q * hw * 0.47, 0.16, yaw ? q * hw * 0.47 : z * (hw + 0.006), yaw ? 0.02 : hw * 0.72, 0.68, yaw ? hw * 0.72 : 0.02, IVORY, 0.92);
  k.box('chrome', 0, 1.0, 0, w + 0.06, 0.05, w + 0.06, BRASS);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box('blech', sx * (hw - 0.05), 1.05, sz * (hw - 0.05), 0.1, h - 1.35, 0.1, col, 0.9);
  k.box('plain', 0, 1.05, 0, w * 0.5, 0.5, w * 0.4, 0x2a2024); // Kasse und Stuhl im Dunkeln
  k.box('glow', 0, h - 0.34, 0, w * 0.6, 0.02, w * 0.6, 0xffdca8, 1.5);
  for (const s of [-1, 1]) {
    k.box('glass', 0, 1.05, s * (hw - 0.04), w - 0.2, h - 1.35, 0.01, 0xd8ecf4);
    k.box('glass', s * (hw - 0.04), 1.05, 0, 0.01, h - 1.35, w - 0.2, 0xd8ecf4);
  }
  k.box('blech', 0, h - 0.3, 0, w, 0.3, w, col);
  k.sign('lit', 'kasse', 0, h - 0.15, hw + 0.012, Math.min(0.92, w * 0.78), 0.28, 1.1);
  bulbRow(k, V(-hw, h + 0.02, hw + 0.05), V(hw, h + 0.02, hw + 0.05), 0.2, seed + 5, BULB, 0.03);
}

const ticketbooth: Draw = (k, _d, seed) => {
  kiosk(k, 0.74, 2.45, seed, RED);
  k.box('blech', 0, 2.45, 0, 1.72, 0.09, 1.72, GOLD);
  k.add('blech', new THREE.ConeGeometry(1.14, 0.42, 4, 1).rotateY(Math.PI / 4).translate(0, 2.75, 0), IVORY);
  k.sphere('chrome', 0, 3.0, 0, 0.08, BRASS, 1, 1);
};

const fairgate: Draw = (k, _d, seed) => {
  for (const s of [-1, 1]) {
    const x = s * 5;
    k.box('concrete', x, 0, 0, 0.68, 0.3, 0.68);
    for (let i = 0; i < 10; i++) k.box('blech', x, 0.3 + i * 0.6, 0, 0.6, 0.6, 0.6, i % 2 ? IVORY : RED);
    k.box('blech', x, 6.3, 0, 0.72, 0.12, 0.72, GOLD);
    k.add('blech', new THREE.ConeGeometry(0.46, 0.7, 8).translate(x, 6.77, 0), RED);
    k.sphere('chrome', x, 7.16, 0, 0.09, BRASS, 1, 1);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) bulbRow(k, V(x + sx * 0.31, 0.7, sz * 0.31), V(x + sx * 0.31, 6.2, sz * 0.31), 0.5, seed + sx * 3 + sz + s * 11);
    // Wimpel
    k.add('cloth', new THREE.BufferGeometry().setFromPoints([V(x, 7.7, 0), V(x, 7.3, 0), V(x - s * 0.62, 7.5, 0)]), s > 0 ? GOLD : RED);
    k.cyl('metal', x, 7.1, 0, 0.012, 0.012, 0.62, BRASS, 1, 5);
  }
  k.box('metal_dark', 0, 4.5, 0, 9.4, 0.1, 0.36, GOLD);
  k.box('blech', 0, 4.6, 0, 9.36, 1.7, 0.28, 0x5c1018);
  // Zierbogen über dem Schild
  const arch = new THREE.Shape();
  arch.moveTo(-3.2, 0);
  arch.quadraticCurveTo(0, 1.5, 3.2, 0);
  k.slab('blech', arch, 0, 6.3, -0.1, 0.2, RED);
  const n = 22;
  for (const s of [-1, 1]) {
    k.sign('lit', 'fairName', 0, 5.45, s * 0.146, 8.7, 1.62, 1.05, s < 0 ? Math.PI : 0);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      bulb(k, -3.2 + 6.4 * t, 6.3 + 3 * t * (1 - t) - 0.06, s * 0.13, seed * 5 + i + (s > 0 ? 90 : 0), i % 2 ? 0xff5a4a : BULB, 0.055);
    }
  }
};

const fairbooth: Draw = (k, d, seed) => {
  const kind = d.text ?? 'lots';
  const [a, b] = kind === 'candy' ? [0xd86aa0, IVORY] : kind === 'shoot' ? [0x1f5a90, IVORY] : [0x2a7a48, IVORY];
  // Kiste: Rückwand, Seiten, Auslage, Tresen mit senkrechten Streifen
  k.box('wood', 0, 0, -1.23, 4.6, 2.95, 0.14, a, 0.7);
  for (const s of [-1, 1]) k.box('wood', s * 2.24, 0, -0.08, 0.12, 2.8, 2.16, a, 0.85);
  k.box('wood', 0, 0.02, -0.13, 4.36, 0.93, 2.06, 0x8a6a4a);
  k.box('wood', 0, 0, 1.08, 4.6, 0.98, 0.38, IVORY, 0.9);
  for (let i = 0; i < 12; i += 2) k.box('blech', -2.11 + i * 0.3836, 0.02, 1.276, 0.3836, 0.94, 0.012, a);
  k.box('wood', 0, 0.98, 1.1, 4.62, 0.07, 0.44, 0x9a7654);
  // Dach: nach vorn geneigte Stoffbahnen auf Holzrahmen
  k.box('wood', 0, 2.8, 0.04, 4.6, 0.06, 2.7, 0x7a5c40);
  stripes(k, -2.42, 2.42, 3.02, -1.38, 2.88, 1.52, a, b, 12, 0.26);
  // Leuchtschild
  k.box('wood', 0, 3.0, 1.27, 4.4, 0.86, 0.12, 0x4a3226);
  k.sign('lit', kind, 0, 3.43, 1.336, 4.2, 0.8, 1.1);
  bulbRow(k, V(-2.1, 2.72, 1.16), V(2.1, 2.72, 1.16), 0.42, seed, BULB, 0.05);
  // Warenregal an der Rückwand
  for (const y of [1.45, 1.98, 2.5]) k.box('wood', 0, y, -1.0, 4.3, 0.035, 0.34, 0xa8845c);
  const n = k.detail >= 0.5 ? 9 : 5;
  if (kind === 'shoot') {
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 5; i++) {
        const x = -1.72 + i * 0.86;
        k.cyl('blech', x, 1.72 + j * 0.53, -0.985, 0.2, 0.2, 0.02, 0xd8d0c0, 1, 20, 'z');
        k.sign('print', 'target', x, 1.72 + j * 0.53, -0.973, 0.38, 0.38);
      }
    // Dosenpyramiden auf der Auslage
    for (const x0 of [-1.4, 0.2, 1.5])
      for (let row = 0; row < 3; row++) for (let i = 0; i < 3 - row; i++) k.cyl('chrome', x0 + (i - (2 - row) / 2) * 0.15, 0.95 + row * 0.17, -0.55, 0.066, 0.066, 0.165, [0xc8382c, 0xd8b03a, 0x4a8ab0][(row + i) % 3], 1, 12);
    for (let i = 0; i < 4; i++) teddy(k, -1.6 + i * 1.05, 2.53, -0.96, 0.78, pick<Col>([0x8a5a34, 0xc89058, 0xe0d0b8, 0x5a3a28], rnd(seed, i, 2)));
  } else if (kind === 'candy') {
    // Zuckerwatte an der Leine, Gläser mit Bonbons, Maschine
    for (let i = 0; i < 7; i++) {
      const x = -1.95 + i * 0.65,
        c = pick<Col>([0xff9ac8, 0xa8d8ff, 0xfff0f6], rnd(seed, i, 1));
      k.cyl('plain', x, 1.98, 0.55, 0.01, 0.01, 0.4, IVORY, 1, 5);
      k.sphere('plain', x, 2.42, 0.55, 0.15, c, 1, 1, 1.15);
      k.sphere('plain', x + 0.07, 2.48, 0.6, 0.09, c, 1.06, 1);
      k.sphere('plain', x - 0.06, 2.38, 0.62, 0.09, c, 0.96, 1);
    }
    k.lathe('chrome', 1.3, 0.95, 0.1, [[0.2, 0], [0.2, 0.22], [0.42, 0.26], [0.46, 0.5], [0.44, 0.5], [0.4, 0.3], [0, 0.28]], STEEL, 0.95, 24);
    k.sphere('plain', 1.3, 1.32, 0.1, 0.2, 0xffa8d0, 1, 1, 0.5);
    for (let j = 0; j < 3; j++)
      for (let i = 0; i < n; i++) {
        const x = -1.95 + (i * 3.9) / (n - 1),
          y = 1.485 + j * 0.525,
          c = pick<Col>([0xd83a3a, 0xf0c030, 0x58a848, 0xe878b0, 0x4a90d0, 0xf08030], rnd(seed, i, j + 5));
        k.cyl('gloss', x, y, -0.98, 0.09, 0.09, 0.2, c, 1, 12);
        k.cyl('plain', x, y + 0.2, -0.98, 0.092, 0.092, 0.03, 0x3a2a24, 1, 12);
      }
    for (let i = 0; i < 6; i++) k.sphere('gloss', -1.7 + i * 0.3, 1.05, -0.1 + (i % 2) * 0.24, 0.09, 0xb01c1c, 1, 1), k.cyl('plain', -1.7 + i * 0.3, 1.1, -0.1 + (i % 2) * 0.24, 0.008, 0.008, 0.18, 0xe8d8b0, 1, 5);
  } else {
    // Losbude: Plüschtiere dicht an dicht, Lostrommel, Papierschnipsel
    for (let j = 0; j < 3; j++)
      for (let i = 0; i < n; i++) teddy(k, -1.95 + (i * 3.9) / (n - 1), 1.485 + j * 0.525, -0.98 + 0.04 * rnd(seed, i, j), 1.02 + 0.14 * rnd(seed, i, j + 3), pick<Col>([0x8a5a34, 0xd89a60, 0xe88aa8, 0x7aa8d8, 0xe8dcc4, 0x5a3a28, 0xf0c840], rnd(seed, i, j + 9)));
    teddy(k, -1.5, 0.95, -0.3, 2.6, 0xd88a9a);
    teddy(k, 1.65, 0.95, -0.4, 2.4, 0x9a6a3c);
    k.cyl('chrome', 0.1, 1.42, 0.2, 0.34, 0.34, 0.62, BRASS, 1, 22, 'x');
    for (const s of [-1, 1]) k.box('metal_dark', 0.1 + s * 0.36, 0.95, 0.2, 0.05, 0.5, 0.3, IRON);
    k.box('metal_dark', 0.54, 1.36, 0.2, 0.18, 0.03, 0.03, IRON);
    for (let i = 0; i < 26; i++) k.box('plain', -0.9 + 1.9 * rnd(seed, i, 21), 1.052, 0.94 + 0.3 * rnd(seed, i, 22), 0.06, 0.004, 0.035, pick<Col>([0xf0d030, 0xf0f0ea, 0xe87a8a], rnd(seed, i, 23)), 1, [0, rnd(seed, i, 24) * 3, 0]);
  }
};

const carousel: Draw = (k, _d, seed) => {
  // Lichterkränze am Dach, Stufe am Rand
  const n = k.detail >= 0.5 ? 40 : 20;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    bulb(k, Math.sin(a) * 3.4, 4.66, Math.cos(a) * 3.4, seed + i, i % 2 ? BULB : 0xff6a5a, 0.055);
    if (i % 2 === 0) bulb(k, Math.sin(a) * 1.72, 6.3, Math.cos(a) * 1.72, seed + i + 60, BULB, 0.05);
  }
  k.cyl('glow', 0, 4.58, 0, 1.1, 1.1, 0.02, 0xffdca8, 1.5, 24);
};

// ---------------------------------------------------------------------------------------------------------------------
// Straßenbahn

const tram: Draw = (k) => {
  // Scheiben und Türflügel ergänzen, was dem Modell fehlt
  for (const s of [-1, 1]) {
    k.box('glass', s * 1.16, 1.5, 0, 0.012, 1.04, 5.9, 0xc8d8dc);
    k.box('glass', s * 1.1, 1.5, 3.55, 0.012, 1.04, 0.86, 0xc8d8dc);
    k.box('glass', s * 1.1, 1.5, -3.55, 0.012, 1.04, 0.86, 0xc8d8dc);
    k.box('glass', 0, 1.5, s * 4.84, 1.8, 1.0, 0.012, 0xc8d8dc);
    // Türflügel (Seite +x offen im Modell): untere Füllung und Rahmen
    k.box('blech', 1.13, 0.62, s * 3.53, 0.04, 0.88, 0.86, 0x7c2418);
    k.box('blech', 1.145, 0.74, s * 3.53, 0.03, 0.6, 0.6, 0x5e1a12);
    k.box('blech', 1.13, 1.5, s * 3.53, 0.04, 1.02, 0.05, 0x8a7a68);
    k.box('chrome', 1.17, 1.1, s * 3.53 - 0.36, 0.03, 0.34, 0.03, BRASS);
    // Zielschild auf dem Dach
    k.box('metal_dark', 0, 2.98, s * 4.62, 1.16, 0.3, 0.12, IRON);
    k.sign('lit', 'tramDest', 0, 3.13, s * 4.685, 1.1, 0.24, 1.1, s < 0 ? Math.PI : 0);
    k.sphere('glow', 0, 1.18, s * 4.94, 0.1, 0xfff0c8, s > 0 ? 1.6 : 0.25, 1, 1);
  }
  k.box('glow', 0, 2.66, 0, 0.12, 0.03, 5.2, 0xffdca8, 1.3);
};

/** Gleis im Pflaster und Fahrdraht */
const tramline: Draw = (k, d) => {
  if (!d.to) return;
  const a = V(d.pos.x, d.pos.y, d.pos.z),
    b = V(d.to.x, d.to.y, d.to.z),
    len = a.distanceTo(b),
    yaw = Math.atan2(b.x - a.x, b.z - a.z);
  const g = (w: number, h: number, x: number, y: number) => new THREE.BoxGeometry(w, h, len).translate(x, y, 0).rotateY(yaw).translate((a.x + b.x) / 2, a.y, (a.z + b.z) / 2);
  k.add('concrete_dark', g(2.3, 0.012, 0, 0.008), 0xb8b0a6);
  for (const s of [-1, 1]) {
    k.add('metal', g(0.062, 0.02, s * 0.72, 0.01), 0x9a9894);
    k.add('plain', g(0.045, 0.02, s * 0.665, 0.0085), 0x0c0b0a);
    k.add('metal', g(0.02, 0.02, s * 0.632, 0.01), 0x6a6864);
  }
  // Fahrdraht hängt am Tragseil
  const n = Math.max(2, Math.round(len / 14)),
    u = b.clone().sub(a).normalize();
  k.tube('plain', [a.clone().setY(a.y + 5.2), b.clone().setY(a.y + 5.2)], 0.014, 0x14100c, 1, 4);
  for (let i = 0; i < n; i++) {
    const p0 = a.clone().addScaledVector(u, (len * i) / n),
      p1 = a.clone().addScaledVector(u, (len * (i + 1)) / n);
    k.tube('plain', [0, 0.25, 0.5, 0.75, 1].map((t) => p0.clone().lerp(p1, t).setY(a.y + 5.85 - 2 * t * (1 - t))), 0.009, 0x14100c, 10, 4);
    for (const t of [0.25, 0.5, 0.75]) {
      const p = p0.clone().lerp(p1, t);
      k.cyl('plain', p.x, a.y + 5.2, p.z, 0.006, 0.006, 0.65 - 2 * t * (1 - t), 0x14100c, 1, 4);
    }
  }
};

/** Maschendrahtzaun: Pfosten alle 2,5 m, Rohr oben und unten, Draht dazwischen */
const meshfence: Draw = (k, d) => {
  if (!d.to) return;
  const h = d.size?.y ?? 4.4,
    len = Math.hypot(d.to.x - d.pos.x, d.to.z - d.pos.z),
    yaw = Math.atan2(d.to.x - d.pos.x, d.to.z - d.pos.z);
  k.place(d.pos.x, d.pos.y, d.pos.z, yaw);
  const n = Math.max(1, Math.round(len / 2.5));
  for (let i = 0; i <= n; i++) {
    const z = (len * i) / n;
    k.cyl('metal', 0, 0, z, 0.03, 0.03, h + 0.04, 0x8a9296, 1, 8);
    k.sphere('metal', 0, h + 0.05, z, 0.036, 0x8a9296, 1, 0);
  }
  for (const y of [0.08, h * 0.5, h]) k.cyl('metal', 0, y, len / 2, 0.018, 0.018, len, 0x8a9296, 1, 6, 'z');
  const g = new THREE.PlaneGeometry(len, h - 0.06);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * len) / 0.56, (uv.getY(i) * h) / 0.56);
  k.add('mesh', g.rotateY(Math.PI / 2).translate(0, h / 2 + 0.03, len / 2), 0xffffff);
};

const trampole: Draw = (k, d) => {
  const reach = d.size?.z ?? 2.6;
  k.lathe('metal', 0, 0, 0, [[0.2, 0], [0.2, 0.08], [0.13, 0.14], [0.11, 0.9], [0.09, 0.95], [0.07, 6.4], [0.1, 6.42], [0.02, 6.56]], GREEN, 0.8, 14);
  k.cyl('metal', 0, 5.86, reach / 2, 0.035, 0.035, reach, GREEN, 0.8, 8, 'z');
  beam(k, 'metal', V(0, 6.38, 0), V(0, 5.88, reach * 0.72), 0.02, 0.02, GREEN, 0.8);
  k.cyl('gloss', 0, 5.86, reach - 0.12, 0.05, 0.05, 0.16, 0x5a2a18, 1, 10, 'z');
  // Schnörkel unter dem Ausleger
  k.add('metal', new THREE.TorusGeometry(0.34, 0.016, 5, 20, Math.PI * 1.4).rotateY(Math.PI / 2).translate(0, 5.5, 0.4), GREEN, 0.8);
};

// ---------------------------------------------------------------------------------------------------------------------
// U-Bahnhof

const metrocar: Draw = (k, _d, seed) => {
  for (const s of [-1, 1]) {
    for (const q of [-1, 1]) {
      // geschlossene Türflügel mit Fenster
      for (const l of [-1, 1]) {
        const z = q * 1.88 + l * 0.275;
        k.box('metal', s * 1.3, 0.82, z, 0.05, 1.06, 0.53, 0xb8babc);
        k.box('metal', s * 1.3, 2.86, z, 0.05, 0.18, 0.53, 0xb8babc);
        for (const e of [-1, 1]) k.box('metal', s * 1.3, 1.88, z + e * 0.225, 0.05, 0.98, 0.08, 0xb8babc);
        k.box('glass', s * 1.3, 1.88, z, 0.012, 0.98, 0.38, 0xb8d0d8);
      }
      k.box('rubber', s * 1.31, 0.82, q * 1.88, 0.05, 2.22, 0.022, 0x18181a);
      k.box('glass', s * 1.27, 1.84, q * 4.6, 0.012, 1.2, 0.86, 0xb8d0d8);
      k.sphere('glow', s * 1.33, 3.14, q * 1.88, 0.045, rnd(seed, s + 2, q + 2) > 0.5 ? 0xffb030 : 0xff3a20, 2.2, 0);
    }
    k.box('glass', s * 1.27, 1.84, 0, 0.012, 1.2, 1.7, 0xb8d0d8);
    k.box('glow', s * 0.52, 2.98, 0, 0.12, 0.03, 10.4, 0xe8f4ff, 1.35);
    // Haltestangen
    for (const z of [-2.9, -0.9, 0.9, 2.9]) k.cyl('chrome', s * 0.72, 0.8, z, 0.018, 0.018, 2.2, STEEL, 0.9, 7);
  }
};
const stationsign: Draw = (k, d) => {
  const exit = d.text === 'exit',
    w = exit ? 1.38 : 2.98;
  for (const x of [-w / 3, w / 3]) k.cyl('metal', x, 0.26, 0, 0.018, 0.018, 0.7, 0x5a5c60, 1, 6);
  k.box('metal_dark', 0, -0.26, 0, w + 0.12, 0.52, 0.14, 0x2a2c30);
  for (const s of [-1, 1]) k.sign('lit', exit ? 'stationExit' : 'stationName', 0, 0, s * 0.073, w, 0.48, 1, s < 0 ? Math.PI : 0);
};
const metromap: Draw = (k) => {
  k.box('metal', 0, -0.68, 0.03, 2.08, 1.36, 0.06, 0x8a8c90);
  k.sign('print', 'metroMap', 0, 0, 0.064, 1.96, 1.26);
  k.box('glow', 0, 0.71, 0.12, 1.8, 0.03, 0.05, 0xe8f4ff, 1.5);
  k.box('metal_dark', 0, 0.73, 0.09, 1.9, 0.06, 0.14, 0x2a2c30);
};
const evacboard: Draw = (k) => {
  k.box('wood', 0, -0.78, 0.03, 2.76, 1.56, 0.06, 0x7a5a3c);
  k.sign('print', 'evacMap', 0, 0, 0.064, 2.62, 1.42);
};
const bridgesign: Draw = (k) => {
  k.box('metal_dark', 0, -0.32, 0, 3.8, 0.64, 0.06, 0x24352c);
  k.sign('print', 'bridgeName', 0, 0, 0.034, 3.68, 0.58);
};

// ---------------------------------------------------------------------------------------------------------------------
// Entseuchung, Kino, Klinik, Brücke

const decon: Draw = (k) => {
  // Aufgeblasener Tunnel: Schläuche als Rippen, Folie dazwischen
  const YEL = 0xe0a81c,
    path = [V(1.72, 0, 0), V(1.72, 1.2, 0), V(1.71, 2.1, 0), V(1.42, 2.54, 0), V(0.7, 2.64, 0), V(0, 2.65, 0), V(-0.7, 2.64, 0), V(-1.42, 2.54, 0), V(-1.71, 2.1, 0), V(-1.72, 1.2, 0), V(-1.72, 0, 0)];
  for (let i = 0; i < 7; i++) k.add('plain', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path.map((p) => p.clone().setZ(-2.84 + i * 0.947))), 34, 0.16, 10), i % 6 === 0 ? 0xe06a18 : YEL);
  const ring = (o: number, y: number, r: number) => {
    const s: [number, number][] = [[-o, 0], [-o, y - r]];
    for (let i = 1; i <= 5; i++) s.push([-o + r * (1 - Math.cos((i * Math.PI) / 10)), y - r + r * Math.sin((i * Math.PI) / 10)]);
    return [...s, ...s.map(([a, b]) => [-a, b] as [number, number]).reverse()];
  };
  const pts = [...ring(1.8, 2.73, 0.42), ...ring(1.66, 2.56, 0.36).reverse()];
  k.slab('plain', new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), 0, 0, -2.84, 5.68, 0xd4cfbc, 0.9, 4);
  // Düsenbögen, Rohre, Leuchten, Wanne
  for (const z of [-1.6, 0, 1.6]) {
    for (const s of [-1, 1]) {
      k.cyl('metal', s * 1.5, 0.1, z, 0.022, 0.022, 2.25, STEEL, 1, 7);
      for (const y of [0.5, 1.1, 1.7]) k.cyl('chrome', s * 1.45, y, z, 0.03, 0.012, 0.09, BRASS, 1, 8, 'x');
    }
    k.cyl('metal', 0, 2.36, z, 0.022, 0.022, 3, STEEL, 1, 7, 'x');
    for (const x of [-0.8, 0, 0.8]) k.cyl('chrome', x, 2.26, z, 0.04, 0.014, 0.1, BRASS, 1, 8);
  }
  for (const s of [-1, 1]) k.box('glow', s * 0.95, 2.42, 0, 0.09, 0.03, 5.2, 0xd8f4ff, 1.7);
  k.box('metal_grate', 0, 0.004, 0, 3.0, 0.02, 5.7);
  for (const s of [-1, 1]) {
    k.box('metal_dark', 0, 2.86, s * 2.86, 2.9, 0.54, 0.1, 0x2a2620);
    k.sign('lit', 'decon', 0, 3.13, s * 2.915, 2.8, 0.5, 1, s < 0 ? Math.PI : 0);
    for (const q of [-1, 1]) {
      k.sign('print', 'quarantine', q * 1.72, 1.45, s * 3.005, 0.3, 0.355, 1, s < 0 ? Math.PI : 0);
      k.sphere('glow', q * 1.62, 2.95, s * 2.86, 0.07, 0xff8a1c, 2.4, 1);
    }
  }
  // Schlauch zum Tank an der Seite
  k.tube('rubber', [V(1.86, 1.9, -1.6), V(2.1, 1.4, -1.5), V(2.02, 0.2, -1.2), V(1.95, 0.06, -0.4), V(1.9, 0.04, 0.6)], 0.035, 0x1a1a1c, 18, 6);
};

const cinema: Draw = (k, _d, seed) => {
  const WINE = 0x6a1420;
  // Fassade: Kacheln unten, Lisenen oben, gestufter Aufsatz
  k.box('kachel', 0, 0, 0.17, 10.4, 3.45, 0.34, WINE);
  k.box('plaster', 0, 3.45, 0.15, 10.4, 3.95, 0.3, IVORY);
  k.box('concrete', 0, 7.4, 0.22, 10.6, 0.22, 0.5, IVORY);
  k.box('plaster', 0, 7.62, 0.15, 6.4, 0.7, 0.3, IVORY);
  k.box('concrete', 0, 8.32, 0.2, 6.6, 0.16, 0.42, IVORY);
  k.box('plaster', 0, 8.48, 0.15, 3.2, 0.6, 0.3, IVORY);
  k.box('concrete', 0, 9.08, 0.2, 3.4, 0.14, 0.42, IVORY);
  for (let i = -5; i <= 5; i++) k.box('plaster', i * 0.92, 4.4, 0.31, 0.16, i % 5 === 0 ? 3 : 4.6 - Math.abs(i) * 0.22 - (Math.abs(i) > 3 ? 0.6 : 0), 0.06, i % 2 ? IVORY : GOLD, 0.95);
  // drei hohe Fenster, dahinter dunkel
  for (const x of [-2.3, 0, 2.3]) {
    k.box('metal_dark', x, 4.75, 0.33, 0.78, 2.1, 0.06, 0x2a2224);
    k.box('gloss', x, 4.81, 0.366, 0.68, 1.98, 0.006, 0x0c1016);
    for (const y of [5.4, 6.05]) k.box('metal', x, y, 0.374, 0.7, 0.035, 0.012, BRASS);
  }
  // Vordach: Leuchtband vorn, Glühlampen, Unterseite als Lichtdecke
  k.box('metal_dark', 0, 3.45, 1.43, 9.4, 0.9, 2.12, 0x3a1218);
  k.sign('lit', 'marquee', 0, 3.9, 2.498, 6.6, 0.76, 1.15);
  for (const s of [-1, 1]) {
    k.box('glow', s * 4.704, 3.52, 1.43, 0.006, 0.76, 1.95, 0xfbe8c0, 1.0);
    k.box('gloss', s * 4.0, 3.52, 2.494, 1.24, 0.76, 0.006, 0x7a1420);
    for (let i = 0; i < 3; i++) k.sphere('glow', s * (3.6 + i * 0.4), 3.9, 2.5, 0.09, GOLD, 1.8, 1);
  }
  for (const y of [3.49, 4.31]) bulbRow(k, V(-4.6, y, 2.51), V(4.6, y, 2.51), 0.3, seed + (y > 4 ? 40 : 0));
  for (let j = 0; j < 3; j++) bulbRow(k, V(-4.3, 3.43, 0.75 + j * 0.65), V(4.3, 3.43, 0.75 + j * 0.65), 0.62, seed + 100 + j * 40, 0xffe0a8, 0.055);
  // senkrechtes Leuchtschild
  k.box('metal_dark', -4.55, 4.35, 0.95, 0.3, 5.85, 1.18, 0x2a0c12);
  k.box('blech', -4.55, 10.2, 0.95, 0.34, 0.12, 1.24, GOLD);
  for (const s of [-1, 1]) {
    k.sign('lit', 'astoria', -4.55 + s * 0.156, 7.28, 0.95, 1.08, 5.76, 1.2, (s * Math.PI) / 2);
    for (const z of [0.42, 1.5]) bulbRow(k, V(-4.55 + s * 0.17, 4.5, z), V(-4.55 + s * 0.17, 10.0, z), 0.36, seed + 300 + s * 7 + z * 10);
  }
  // Eingang: vier Flügeltüren, mit Brettern vernagelt
  k.box('metal_dark', 0, 0.1, 0.345, 5.3, 2.62, 0.03, 0x1a1214);
  for (let i = 0; i < 4; i++) {
    const x = -1.92 + i * 1.28;
    k.box('gloss', x, 0.24, 0.362, 1.06, 2.34, 0.008, 0x0e1218);
    for (const s of [-1, 1]) k.box('metal', x + s * 0.57, 0.12, 0.372, 0.09, 2.56, 0.04, BRASS), k.box('chrome', x + s * 0.08, 0.95, 0.392, 0.03, 0.5, 0.04, BRASS);
    k.box('metal', x, 0.12, 0.37, 1.2, 0.2, 0.03, BRASS), k.box('metal', x, 2.56, 0.37, 1.2, 0.12, 0.03, BRASS);
    k.box('metal', x, 0.24, 0.372, 0.05, 2.34, 0.03, BRASS);
  }
  for (const [x, y, a] of [[-1.5, 1.5, 0.12], [-0.6, 0.9, -0.16], [1.2, 1.25, 0.09], [1.7, 1.85, -0.12]] as const) k.box('wood', x, y, 0.425, 2.3, 0.19, 0.035, 0xb8905c, 1, [0, 0, a]);
  k.sign('print', 'quarantine', 0.1, 1.62, 0.45, 0.62, 0.73);
  // Schaukästen mit Plakaten
  for (const [x, c] of [[-4.35, 'poster0'], [-3.25, 'poster1'], [3.25, 'poster2'], [4.35, 'poster0']] as const) {
    k.box('metal', x, 0.86, 0.36, 0.98, 1.44, 0.06, BRASS);
    k.sign('print', c, x, 1.58, 0.394, 0.88, 1.32);
    k.box('glow', x, 2.33, 0.42, 0.8, 0.03, 0.05, 0xffe8c0, 1.5);
  }
  k.box('concrete', 0, 0, 0.36, 10.4, 0.1, 0.08);
};

const clinic: Draw = (k, _d, seed) => {
  k.box('plaster_white', 0, 0, 0.13, 9.2, 5.2, 0.26);
  k.box('concrete', 0, 5.2, 0.15, 9.3, 0.16, 0.36);
  k.box('kachel', 0, 0, 0.27, 9.2, 0.9, 0.04, 0x4a7a86);
  // Schiebetür, dahinter kaltes Restlicht
  k.box('metal', 0, 0, 0.275, 3.5, 2.86, 0.05, 0xb8bcc0);
  k.box('glow', 0, 0.1, 0.292, 3.2, 2.6, 0.02, 0x9ad0d8, 0.16);
  for (let i = 0; i < 4; i++) {
    const x = -1.2 + i * 0.8;
    k.box('glass', x, 0.12, 0.33, 0.76, 2.56, 0.012, 0xd0e8ee);
    for (const s of [-1, 1]) k.box('metal', x + s * 0.385, 0.08, 0.33, 0.04, 2.64, 0.04, 0xd0d4d8);
    k.box('metal', x, 0.08, 0.33, 0.8, 0.14, 0.04, 0xd0d4d8);
    k.box('gloss', x, 1.25, 0.345, 0.74, 0.1, 0.004, 0xb01c1c);
  }
  for (const s of [-1, 1]) k.box('hazard', 0, 1.1, 0.375, 3.2, 0.12, 0.01, 0xffffff, 1, [0, 0, s * 0.42]);
  // Vordach mit Leuchtschild
  k.box('metal', 0, 3.17, 1.2, 6.4, 0.2, 1.8, 0xc8ccd0);
  k.box('metal_dark', 0, 3.15, 1.2, 6.3, 0.02, 1.7, 0x8a9094);
  for (const x of [-2, 0, 2]) k.box('glow', x, 3.135, 1.2, 1.2, 0.02, 0.2, 0xe8f8ff, rnd(seed, x + 3) < 0.35 ? 0.3 : 1.9);
  k.box('metal_dark', 0, 3.4, 1.98, 5.2, 0.86, 0.14, 0x2a1414);
  k.sign('lit', 'clinic', 0, 3.83, 2.055, 5.0, 0.8, 1.1);
  for (const s of [-1, 1]) beam(k, 'metal', V(s * 2.9, 4.9, 0.3), V(s * 2.9, 3.4, 1.9), 0.04, 0.04, STEEL);
  // Fenster mit Jalousien
  for (const x of [-3.4, 3.4]) {
    k.box('metal', x, 1.15, 0.285, 1.7, 1.5, 0.05, 0xd0d4d8);
    k.box('gloss', x, 1.22, 0.306, 1.56, 1.36, 0.02, 0x101820);
    for (let i = 0; i < 9; i++) k.box('plain', x, 1.74 + i * 0.09, 0.318, 1.5, 0.05, 0.012, 0xc8ccc4, 1, [0.5, 0, i === 2 ? 0.05 : 0]);
  }
  for (const x of [-3.4, -1.7, 0, 1.7, 3.4]) k.box('gloss', x, 4.55, 0.27, 1.2, 0.42, 0.02, 0x101820);
  k.sign('print', 'quarantine', 2.1, 1.5, 0.3, 0.55, 0.65);
};

const truss: Draw = (k) => {
  const { w, h } = TRUSS,
    hw = w / 2;
  // Gurte als Kastenprofil mit Flanschen
  for (const [y, t] of [[0, 0.6], [h - 0.42, 0.42]] as const) {
    k.box('blech', 0, y + 0.05, 0, w, t - 0.1, 0.18, GREEN);
    k.box('blech', 0, y, 0, w, 0.05, 0.32, GREEN, 0.9);
    k.box('blech', 0, y + t - 0.05, 0, w, 0.05, 0.34, GREEN, 0.9);
  }
  for (const x of [-hw + 0.14, 0, hw - 0.14]) {
    k.box('blech', x, 0.6, 0, 0.2, h - 1.02, 0.1, GREEN, 0.95);
    for (const s of [-1, 1]) k.box('blech', x + s * 0.12, 0.6, 0, 0.04, h - 1.02, 0.24, GREEN, 0.9);
  }
  for (const s of [-1, 1]) {
    beam(k, 'blech', V(s * (hw - 0.2), 0.6, 0), V(s * 0.1, h - 0.42, 0), 0.24, 0.14, GREEN, 0.92);
    // Knotenbleche mit Nieten
    for (const [x, y] of [[s * (hw - 0.42), 0.82], [s * 0.3, h - 0.7]] as const) {
      k.box('blech', x, y - 0.34, 0, 0.78, 0.68, 0.2, GREEN, 0.82);
      if (k.detail >= 0.5) for (let i = 0; i < 6; i++) for (const q of [-1, 1]) k.sphere('blech', x - 0.28 + (i % 3) * 0.28, y - 0.2 + Math.floor(i / 3) * 0.4, q * 0.102, 0.026, GREEN, 1.1, 0);
    }
  }
};

export const ZOMBIE_PLACES = { ferris, fairgate, fairbooth, ticketbooth, carousel, tram, trampole, metrocar, stationsign, metromap, evacboard, bridgesign, decon, cinema, clinic, truss };
export const ZOMBIE_SPANS = { tramline, meshfence };
/** Arten ohne Kollision */
export const ZOMBIE_HANGING = ['tramline', 'meshfence', 'stationsign', 'metromap', 'evacboard', 'bridgesign'] as const;
