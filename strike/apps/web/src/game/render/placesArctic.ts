import * as THREE from 'three';
import type { Col, PlaceKit } from './placeKit';
import { DARKWOOD, IRON, STEEL, V, bottles, pick, rnd, stool, type Draw } from './placeBits';

/** Unverwechselbare Orte auf Frostline: Mammut im Labor, Gewächshaus, Eiskernlager, Bohrturm, Tauchboot, Iglu, Bunkertor, Bar. */

const WHITE = 0xe8ecee,
  SIGNAL = 0xd2562a,
  PINK = 0xff44c8;

/** Salatkopf: Blattrosette */
function lettuce(k: PlaceKit, x: number, y: number, z: number, r: number, seed: number) {
  const red = rnd(seed, 1) > 0.7;
  const n = k.detail >= 0.5 ? 7 : 4;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + rnd(seed, 2) * 6,
      q = 0.35 + 0.65 * (1 - i / n);
    const g = new THREE.SphereGeometry(r * 0.62, 5, 3, 0, Math.PI * 2, 0, 1.5);
    g.scale(0.75, 0.3, 1).rotateX(-0.9 + q * 0.75).translate(0, r * (0.22 + 0.5 * (1 - q)), r * 0.55 * q).rotateY(a).translate(x, y, z);
    k.add('plain', g, red ? 0x7a2a4a : i % 2 ? 0x5aa83c : 0x7cc450, 0.85 + 0.3 * rnd(seed, i, 3));
  }
}

const growrack: Draw = (k, _d, seed) => {
  for (const x of [-1.27, 1.27]) for (const z of [-0.34, 0.34]) k.box('blech', x, 0, z, 0.05, 2.25, 0.05, WHITE);
  k.box('blech', 0, 0.05, -0.37, 2.5, 2.15, 0.012, 0xc8ccce);
  for (let l = 0; l < 3; l++) {
    const y = 0.28 + l * 0.68;
    // Wanne mit Nährlösung, Töpfe, Pflanzen; darüber die Leuchten
    k.box('blech', 0, y, 0, 2.5, 0.1, 0.7, WHITE);
    k.box('plain', 0, y + 0.1, 0, 2.42, 0.006, 0.62, 0x2a201a);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) lettuce(k, -1.07 + i * 0.306, y + 0.1, -0.16 + j * 0.33, 0.12 + 0.03 * rnd(seed, i * 7 + l, j), seed + i * 13 + j * 5 + l * 101);
    k.box('blech', 0, y + 0.6, 0, 2.5, 0.03, 0.5, 0xb8bcc0);
    for (const z of [-0.13, 0.13]) k.box('glow', 0, y + 0.578, z, 2.4, 0.022, 0.05, l === 1 ? 0xff7ae0 : PINK, 2.4);
  }
  k.tube('gloss', [V(1.2, 0.05, -0.3), V(1.2, 1.2, -0.31), V(1.2, 2.2, -0.3)], 0.018, 0x2a6a9a, 8, 6);
  k.cyl('gloss', -1.0, 0.02, 0, 0.16, 0.16, 0.2, 0x2a6a9a, 1, 16);
};

const growbed: Draw = (k, _d, seed) => {
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      k.box('wood', s * 0.57, 0.01 + i * 0.197, 0, 0.05, 0.19, 4, 0xb89068, 0.85 + 0.25 * rnd(seed, i, s + 2));
      k.box('wood', 0, 0.01 + i * 0.197, s * 1.97, 1.1, 0.19, 0.05, 0xb89068, 0.85 + 0.25 * rnd(seed, i, s + 5));
    }
    for (const z of [-1.94, -0.65, 0.65, 1.94]) k.box('wood', s * 0.605, 0, z, 0.03, 0.8, 0.08, DARKWOOD);
  }
  k.box('dirt', 0, 0.6, 0, 1.1, 0.13, 3.9, 0x7a6252);
  for (let i = 0; i < 13; i++) for (let j = 0; j < 3; j++) lettuce(k, -0.34 + j * 0.34, 0.72, -1.76 + i * 0.293, 0.14 + 0.05 * rnd(seed, i, j), seed + i * 17 + j * 3);
  k.sign('print', 'greenhouse', 0.623, 0.42, 0, 1.3, 0.244, 1, Math.PI / 2);
  k.sign('print', 'greenhouse', -0.623, 0.42, 0, 1.3, 0.244, 1, -Math.PI / 2);
  // Pflanzenleuchte an Seilen
  k.box('blech', 0, 2.62, 0, 0.62, 0.09, 3.6, WHITE);
  for (const x of [-0.2, 0, 0.2]) k.box('glow', x, 2.6, 0, 0.08, 0.022, 3.4, x ? PINK : 0xff9aea, 2.8);
  for (const x of [-0.27, 0.27]) for (const z of [-1.6, 1.6]) k.cyl('metal', x, 2.7, z, 0.008, 0.008, 1.5, 0x6a6e72, 1, 4);
};

const icecores: Draw = (k, _d, seed) => {
  // Regal: 6 m lang, Kerne liegen quer und sind von beiden Seiten zu sehen
  for (let i = 0; i <= 4; i++) for (const z of [-0.95, 0.95]) k.box('blech', -2.96 + i * 1.48, 0, z, 0.07, 2.12, 0.07, 0x3a5a6a);
  for (let l = 0; l < 6; l++) for (const z of [-0.95, 0.95]) k.box('blech', 0, 0.06 + l * 0.41, z, 5.95, 0.05, 0.06, 0x3a5a6a);
  k.box('plain', 0, 0, 0, 5.9, 0.08, 1.84, 0x20282c);
  for (let l = 0; l < 5; l++)
    for (let i = 0; i < 16; i++) {
      const g = Math.floor(i / 4),
        x = -2.96 + g * 1.48 + 0.21 + (i % 4) * 0.353,
        y = 0.3 + l * 0.41,
        r = rnd(seed, l * 20 + i, 1);
      if (r > 0.94) continue;
      const tube = r > 0.72;
      k.cyl(tube ? 'chrome' : 'ice', x, y, 0, 0.165, 0.165, 1.86, tube ? 0xb8c4ca : 0xc8ecfa, tube ? 0.9 : 1.1, 14, 'z');
      if (tube) continue;
      // Jahresschichten und Schimmer an den Stirnseiten
      for (const s of [-1, 1]) {
        k.cyl('glow', x, y, s * 0.932, 0.155, 0.155, 0.006, r > 0.4 ? 0x2a94c0 : 0x4ab4d4, 0.5 + 0.35 * r, 14, 'z');
        k.cyl('glow', x, y, s * 0.936, 0.1, 0.1, 0.005, r > 0.4 ? 0x5ac0e0 : 0x86d8ee, 0.5 + 0.35 * r, 12, 'z');
        for (const q of [-0.07, 0.03]) k.box('plain', x, y + q + 0.05 * rnd(seed, i, l), s * 0.94, 0.25, 0.008, 0.003, 0x1a4a62);
      }
    }
  k.box('ice', 0, 2.1, 0, 6, 0.1, 2, 0xe4f6fc);
  for (const s of [-1, 1]) {
    k.box('glow', 0, 2.075, s * 0.985, 5.9, 0.022, 0.015, 0x7ae0ff, 1.8);
    k.sign('print', 'iceStore', -1.48, 1.94, s * 0.99, 1.7, 0.3, 1, s > 0 ? 0 : Math.PI);
  }
  for (let i = 0; i < 22; i++) k.add('ice', new THREE.ConeGeometry(0.02 + 0.015 * rnd(seed, i, 2), 0.1 + 0.16 * rnd(seed, i, 3), 5).rotateX(Math.PI).translate(-2.9 + rnd(seed, i, 4) * 5.8, 2.03, (i % 2 ? 1 : -1) * 1.0), 0xe4f6fc);
};

/** Erlenmeyerkolben mit farbiger Lösung */
function flask(k: PlaceKit, x: number, y: number, z: number, h: number, c: Col) {
  k.lathe('gloss', x, y, z, [[0, 0], [h * 0.42, 0], [h * 0.42, h * 0.06], [h * 0.3, h * 0.36], [0, h * 0.36]], c, 1, 12);
  k.lathe('glass', x, y, z, [[h * 0.44, 0], [h * 0.44, h * 0.08], [h * 0.14, h * 0.66], [h * 0.14, h], [h * 0.18, h]], 0xffffff, 1, 12);
}
const labbench: Draw = (k, _d, seed) => {
  k.box('plain', 0, 0, 0, 3.8, 0.1, 1.8, 0x2a3034);
  const body = k.theme === 'garden' ? 'plain' : 'blech';
  k.box(body, 0, 0.1, 0, 3.94, 0.83, 1.94, WHITE);
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const x = -1.47 + i * 0.98;
      for (let j = 0; j < (i % 2 ? 1 : 3); j++) {
        const h = i % 2 ? 0.72 : 0.22;
        k.box(body, x, 0.16 + j * 0.245, s * 0.972, 0.9, h, 0.012, i % 2 ? (body === 'plain' ? 0xa9bba8 : 0x9ac4d2) : 0xf4f6f6);
        k.box('chrome', x, 0.16 + j * 0.245 + h * 0.72, s * 0.99, 0.26, 0.018, 0.02, STEEL);
      }
    }
  k.box('gloss', 0, 0.93, 0, 4, 0.07, 2, 0x20282e);
  // Reagenzienbord in der Mitte
  for (const x of [-1.86, 0, 1.86]) k.box('blech', x, 1, 0, 0.05, 0.5, 0.26, 0xb8c0c4);
  for (const y of [1.2, 1.47]) k.box('glass', 0, y, 0, 3.76, 0.02, 0.28, 0xcfeaf2);
  for (const y of [1.2, 1.47]) for (const z of [-0.14, 0.14]) k.box('chrome', 0, y, z, 3.76, 0.02, 0.012, STEEL);
  const fluid: Col[] = [0x2a8ac8, 0x3ab07a, 0xc84a7a, 0xe0a030, 0x7a4ac0, 0xd8e4ea];
  for (let i = 0; i < 17; i++) {
    const x = -1.72 + i * 0.215 + 0.04 * rnd(seed, i, 1);
    if (rnd(seed, i, 2) > 0.35) flask(k, x, 1.0, 0.02, 0.17, pick(fluid, rnd(seed, i, 3)));
    if (rnd(seed, i, 4) > 0.3) k.lathe('gloss', x, 1.22, 0, [[0, 0], [0.045, 0], [0.045, 0.13], [0.02, 0.16], [0.024, 0.2], [0, 0.2]], pick(fluid, rnd(seed, i, 5)), 0.9, 10);
  }
  // Zentrifuge, Petrischalen, Bildschirm, Probenständer
  for (const s of [-1, 1]) {
    k.lathe('gloss', s * 1.45, 1, s * 0.55, [[0, 0], [0.24, 0], [0.25, 0.16], [0.21, 0.24], [0, 0.26]], 0xdfe6e8, 1, 22);
    k.box('glow', s * 1.45, 1.07, s * 0.8, 0.12, 0.04, 0.008, 0x5affc8, 1.4);
    k.box('plain', s * -0.55, 1, s * 0.5, 0.2, 0.02, 0.16, IRON);
    k.box('plain', s * -0.55, 1.02, s * 0.48, 0.03, 0.12, 0.03, IRON);
    k.box('plain', s * -0.55, 1.1, s * 0.5, 0.56, 0.36, 0.03, IRON);
    k.sign('lit', 'telemetry', s * -0.55, 1.28, s * 0.517, 0.52, 0.32, 1.2, s > 0 ? 0 : Math.PI);
    k.box('plain', s * -0.55, 1, s * 0.78, 0.44, 0.02, 0.14, 0x2a3034);
    for (let i = 0; i < 5; i++) k.cyl('gloss', s * (0.35 + (i % 3) * 0.14), 1 + Math.floor(i / 3) * 0.02, s * (0.6 + (i % 2) * 0.13), 0.05, 0.05, 0.018, i % 2 ? 0xe0c890 : 0xc8e4d8, 1, 14);
  }
};

const mammoth: Draw = (k) => {
  // Podest mit Lichtkante, Kies und Tafeln an beiden Längsseiten
  k.box('gloss', 0, 0, -0.65, 1.94, 0.12, 3.54, 0x12181c);
  k.box('plain', 0, 0.12, -0.65, 2.1, 0.86, 3.7, 0x23323a);
  k.box('glow', 0, 0.09, -0.65, 2.0, 0.03, 3.6, 0x6ad8ff, 1.7);
  k.box('blech', 0, 0.96, -0.65, 2.1, 0.09, 3.7, 0x8aa0aa);
  k.box('dirt', 0, 1.03, -0.65, 1.9, 0.024, 3.5, 0xa89880);
  for (const s of [-1, 1]) {
    k.sign('print', 'mammoth', s * 1.056, 0.6, -0.65, 1.9, 0.475, 1, (s * Math.PI) / 2);
    for (const z of [-2.1, 0.8]) {
      k.cyl('plain', s * 0.86, 1.05, z, 0.05, 0.06, 0.06, IRON, 1, 12);
      k.cyl('glow', s * 0.86, 1.108, z, 0.04, 0.04, 0.012, 0xffe6bc, 3, 12);
    }
  }
  // Haltestangen wie im Museum
  for (const z of [-1.6, 0.05]) k.cyl('chrome', 0, 1.05, z, 0.022, 0.022, 1.75, 0x4a5054, 1, 8);
};

const derrick: Draw = (k, _d, seed) => {
  const H = 14,
    half = (y: number) => 1.9 - (1.45 * y) / H;
  const levels = [0, 3.2, 5.6, 7.8, 9.8, 11.6, 13, H];
  for (let i = 0; i + 1 < levels.length; i++) {
    const y0 = levels[i],
      y1 = levels[i + 1],
      a = half(y0),
      b = half(y1),
      c: Col = i % 2 ? WHITE : SIGNAL;
    const r = i ? 0.055 : 0.1;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        k.tube('blech', [V(sx * a, y0, sz * a), V(sx * b, y1, sz * b)], r, c, 1, 8);
      }
    for (const s of [-1, 1]) {
      // Riegel und Kreuzstreben
      k.box('blech', 0, y1 - 0.05, s * b, 2 * b, 0.08, 0.08, c);
      k.box('blech', s * b, y1 - 0.05, 0, 0.08, 0.08, 2 * b, c);
      if (!i) continue;
      for (const t of [-1, 1]) {
        k.tube('blech', [V(t * a, y0, s * a), V(-t * b, y1, s * b)], 0.028, c, 1, 5);
        k.tube('blech', [V(s * a, y0, t * a), V(s * b, y1, -t * b)], 0.028, c, 1, 5);
      }
    }
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box('concrete', sx * 1.9, 0, sz * 1.9, 0.3, 0.1, 0.3);
  // Arbeitsbühne mit Geländer
  k.box('metal_grate', 0, 3.32, 0, 4.1, 0.1, 4.1);
  for (const s of [-1, 1]) {
    k.box('metal_dark', 0, 3.2, s * 2, 4.1, 0.22, 0.08, 0x5a6064);
    k.box('metal_dark', s * 2, 3.2, 0, 0.08, 0.22, 4.1, 0x5a6064);
    for (const y of [3.95, 4.4]) {
      k.cyl('blech', 0, y, s * 2, 0.022, 0.022, 4.05, 0xe0b030, 1, 6, 'x');
      k.cyl('blech', s * 2, y, 0, 0.022, 0.022, 4.05, 0xe0b030, 1, 6, 'z');
    }
    for (const t of [-2, -0.7, 0.7, 2]) {
      k.cyl('blech', t, 3.42, s * 2, 0.022, 0.022, 1, 0xe0b030, 1, 6);
      k.cyl('blech', s * 2, 3.42, t, 0.022, 0.022, 1, 0xe0b030, 1, 6);
    }
  }
  // Bohrstrang mit Kraftdrehkopf, Antrieb, Seile, Rolle an der Spitze
  k.cyl('chrome', 0, 1.9, 0, 0.075, 0.075, 10.6, 0x9aa2a8, 1, 14);
  k.box('blech', 0, 6.6, 0, 0.6, 0.9, 0.5, 0x2a5a7a);
  k.box('blech', 0, 0, 0, 1.4, 0.3, 1.4, 0x4a5256);
  k.box('blech', 0, 0.3, 0, 1.2, 1.15, 1.2, 0xe0a828);
  k.cyl('metal', 0, 1.45, 0, 0.52, 0.42, 0.34, 0x8a9094, 1, 22);
  k.cyl('metal', 0, 1.79, 0, 0.24, 0.2, 0.21, 0x6a7074, 1, 18);
  for (const s of [-1, 1]) {
    k.box('plain', 0, 0.45, s * 0.603, 0.84, 0.8, 0.008, 0x1a2024);
    for (let i = 0; i < 7; i++) k.box('blech', 0, 0.5 + i * 0.105, s * 0.612, 0.84, 0.035, 0.02, 0xe0a828, 0.85);
    k.box('hazard', s * 0.606, 0.36, 0, 0.012, 0.26, 1.1);
    k.cyl('metal', s * 0.24, 7.5, 0, 0.012, 0.012, 6.3, 0x3a3e42, 1, 4);
  }
  k.cyl('metal', 0, 13.9, 0, 0.3, 0.3, 0.16, 0x8a9094, 1, 18, 'z');
  k.sphere('glow', 0, 14.35, 0, 0.13, 0xff3a24, 3, 1);
  k.cyl('blech', 0, 14, 0, 0.03, 0.03, 0.3, IRON, 1, 6);
  // Spülpumpe mit Tank, Schläuche, Schild
  k.box('blech', 0, 0, 1.38, 3.2, 0.16, 0.74, 0x4a5256);
  k.cyl('blech', -0.55, 0.78, 1.38, 0.36, 0.36, 1.9, WHITE, 1, 24, 'x');
  k.box('blech', 1.02, 0.16, 1.38, 1.0, 1.2, 0.66, 0x2a5a7a);
  k.sign('print', 'derrick', -0.55, 0.78, 1.752, 1.3, 0.325);
  for (const x of [0.8, 1.05, 1.3]) k.cyl('plain', x, 1.05, 1.716, 0.07, 0.07, 0.012, 0xf2efe4, 1, 14, 'z');
  k.tube('gloss', [V(1.0, 1.36, 1.38), V(0.9, 2.2, 1.3), V(0.4, 2.7, 0.6), V(0.1, 2.3, 0.05)], 0.05, 0x16181a, 20, 8);
  k.tube('gloss', [V(-0.9, 1.1, 1.3), V(-1.2, 1.5, 1.0), V(-0.9, 1.2, 0.5), V(-0.5, 0.9, 0.3)], 0.045, 0x16181a, 16, 8);
  for (let i = 0; i < 5; i++) k.sphere('snow', -1.4 + rnd(seed, i, 1) * 2.8, 3.42, -1.8 + rnd(seed, i, 2) * 3.6, 0.2 + 0.2 * rnd(seed, i, 3), 0xffffff, 1, 2, 0.22);
};

const submarine: Draw = (k) => {
  // fahrbares Gestell (Modell liegt 0,55 m hoch)
  for (const s of [-1, 1]) {
    k.box('blech', 0, 0.2, s * 1.35, 2.2, 0.16, 0.28, 0x3a4a54);
    for (const x of [-0.88, 0.88]) {
      k.box('blech', x, 0.36, s * 1.35, 0.4, 0.19, 0.24, 0x3a4a54);
      k.box('rubber', x, 0.53, s * 1.35, 0.42, 0.05, 0.26, 0x9a9a9a);
      k.cyl('rubber', x, 0.14, s * 1.35, 0.14, 0.14, 0.12, 0x9a9a9a, 1, 16, 'x');
    }
    k.box('blech', s * 0.95, 0.24, 0, 0.12, 0.12, 2.5, 0x3a4a54);
    k.sign('print', 'subName', s * 1.016, 0.3, 0, 0.9, 0.1875, 1, (s * Math.PI) / 2);
  }
  k.tube('gloss', [V(0.5, 0.05, -1.6), V(0.9, 0.04, -2.2), V(0.2, 0.04, -2.7), V(-0.8, 0.04, -2.3), V(-0.6, 0.3, -1.6)], 0.04, 0xe0641c, 30, 7);
};

const igloo: Draw = (k, _d, seed) => {
  const R = 1.66;
  const block = (w: number, h: number, d: number, m: THREE.Matrix4, i: number) => {
    const g = new THREE.BoxGeometry(w * 0.965, h * 0.95, d, 2, 1, 1).toNonIndexed();
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let q = 0; q < uv.count; q++) uv.setXY(q, uv.getX(q) * w * 0.5 + i * 0.37, uv.getY(q) * h * 0.5 + i * 0.61);
    g.applyMatrix4(m);
    k.add('snow', g, [0.93, 0.97, 1.0], 0.9 + 0.14 * rnd(seed, i, 1));
  };
  // dunkler Kern in den Fugen, darauf Reihen gesägter Schneeblöcke
  k.add('snow', new THREE.SphereGeometry(R - 0.13, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0x9cb8c8);
  const rows = 6;
  let id = 0;
  for (let j = 0; j < rows; j++) {
    const p = ((j + 0.5) / (rows + 0.35)) * (Math.PI / 2),
      ring = Math.cos(p) * (R - 0.08),
      h = ((Math.PI / 2) * R) / (rows + 0.35);
    const n = Math.max(5, Math.round((ring * 2 * Math.PI) / 0.62));
    for (let i = 0; i < n; i++) {
      const a = ((i + (j % 2) * 0.5) / n) * Math.PI * 2;
      if (j < 3 && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.3) continue; // Eingang
      const m = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeTranslation(0, Math.sin(p) * (R - 0.08), ring)).multiply(new THREE.Matrix4().makeRotationX(-p));
      block((ring * 2 * Math.PI) / n, h, 0.17, m, id++);
    }
  }
  k.cyl('snow', 0, R - 0.1, 0, 0.3, 0.24, 0.11, 0xf0f8ff, 1, 10);
  // Eingangstunnel aus Bogensteinen, Fell vor der Öffnung, Laternenschein
  for (let t = 0; t < 3; t++)
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + ((i + 0.5) / 7) * Math.PI,
        r = 0.5;
      const m = new THREE.Matrix4().makeTranslation(Math.sin(a) * r, 0.44 + Math.cos(a) * r, 1.52 + t * 0.3).multiply(new THREE.Matrix4().makeRotationZ(-a));
      block(0.25, 0.18, 0.3, m, id++);
    }
  for (const s of [-1, 1]) for (let t = 0; t < 3; t++) for (let j = 0; j < 2; j++) block(0.18, 0.23, 0.3, new THREE.Matrix4().makeTranslation(s * 0.5, 0.11 + j * 0.23, 1.52 + t * 0.3), id++);
  k.box('plain', 0, 0, 2.16, 0.84, 0.44, 0.02, 0x2a1a10);
  k.add('plain', new THREE.CircleGeometry(0.42, 18, 0, Math.PI).translate(0, 0.44, 2.17), 0x2a1a10);
  k.box('cloth', 0, 0.02, 2.19, 0.78, 0.76, 0.03, 0x7a5638);
  k.box('glow', 0.28, 0.02, 2.215, 0.05, 0.7, 0.004, 0xffa850, 1.5);
  // Laterne und Schaufel
  k.box('metal_dark', -0.78, 0, 2.2, 0.15, 0.03, 0.15, IRON);
  k.box('glow', -0.78, 0.03, 2.2, 0.09, 0.15, 0.09, 0xffb04a, 2.2);
  k.box('metal_dark', -0.78, 0.18, 2.2, 0.15, 0.03, 0.15, IRON);
  k.tube('wood', [V(0.95, 0, 1.75), V(0.86, 1.25, 1.45)], 0.018, 0x9a7a50, 1, 6);
  k.box('metal', 0.96, 0, 1.78, 0.24, 0.32, 0.02, 0x9aa2a8, 1, [-0.24, 0, 0]);
};

const snowman: Draw = (k) => {
  k.sphere('snow', 0, 0.36, 0, 0.43, 0xffffff, 1, 3, 0.92);
  k.sphere('snow', 0, 0.95, 0, 0.31, 0xffffff, 1, 3, 0.95);
  k.sphere('snow', 0, 1.4, 0, 0.21, 0xffffff, 1, 3);
  for (const s of [-1, 1]) k.sphere('plain', s * 0.075, 1.45, 0.187, 0.024, 0x111111, 1, 1);
  k.add('plain', new THREE.ConeGeometry(0.03, 0.2, 8).rotateX(Math.PI / 2).translate(0, 1.39, 0.3), 0xe0701c);
  for (let i = 0; i < 5; i++) k.sphere('plain', -0.08 + i * 0.04, 1.305 - 0.018 * (1 - ((i - 2) / 2) ** 2) + 0.012, 0.187, 0.012, 0x111111, 1, 0);
  for (let i = 0; i < 3; i++) k.sphere('plain', 0, 0.84 + i * 0.12, 0.305 - 0.006 * i * i, 0.024, 0x111111, 1, 1);
  // Schal, Zylinder, Astarme
  k.add('cloth', new THREE.TorusGeometry(0.19, 0.05, 8, 22).rotateX(Math.PI / 2).translate(0, 1.22, 0), 0xb0281c);
  k.box('cloth', 0.12, 0.88, 0.27, 0.1, 0.34, 0.03, 0xb0281c, 1, [0.12, 0.2, 0]);
  k.cyl('plain', 0, 1.56, 0, 0.27, 0.27, 0.025, 0x16181c, 1, 22);
  k.cyl('plain', 0, 1.58, 0, 0.17, 0.18, 0.28, 0x16181c, 1, 22);
  k.cyl('plain', 0, 1.6, 0, 0.176, 0.178, 0.06, 0xb0281c, 1, 22);
  for (const s of [-1, 1]) {
    k.tube('wood', [V(s * 0.25, 1.0, 0), V(s * 0.5, 1.16, 0.05), V(s * 0.72, 1.34, 0.08)], 0.016, 0x6a4a2c, 6, 5);
    for (const t of [-0.1, 0.12]) k.tube('wood', [V(s * 0.6, 1.24, 0.06), V(s * (0.72 + t * 0.3), 1.28 + t, 0.1)], 0.01, 0x6a4a2c, 2, 4);
  }
};

const snowfort: Draw = (k, _d, seed) => {
  let id = 0;
  const block = (x: number, y: number, z: number, w: number, h: number, d: number) => {
    const j = (n: number) => (rnd(seed, id, n) - 0.5) * 0.05;
    k.box('snow', x + j(1), y, z + j(2), w * 0.98, h * 0.97, d + j(3), [0.94, 0.97, 1], 0.92 + 0.12 * rnd(seed, id++, 4), [0, j(5) * 1.2, 0]);
  };
  for (let r = 0; r < 3; r++) {
    const n = 6;
    for (let i = 0; i < n; i++) block(-2 + (4 / n) * (i + 0.5) + (r % 2 ? 0.0 : 0), r * 0.33, 0.68, 4 / n, 0.33, 0.62);
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) block(s * 1.7, r * 0.33, -0.66 + i * 0.67, 0.6, 0.33, 0.66);
  }
  // Vorrat an Schneebällen, Fahne
  for (let i = 0; i < 10; i++) k.sphere('snow', 0.9 + (i % 4) * 0.15 - Math.floor(i / 4) * 0.07, 0.07 + (i > 6 ? 0.11 : 0), 0.1 - Math.floor((i % 7) / 4) * 0.14, 0.075, 0xffffff, 1, 1);
  k.tube('wood', [V(-1.75, 0.95, 0.6), V(-1.8, 2.5, 0.6)], 0.018, 0x8a6a48, 1, 6);
  const g = new THREE.PlaneGeometry(0.62, 0.36, 8, 4);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), 1 - uv.getX(i)); // am Mast fest, außen weht es
  k.add('wind', g.translate(-1.49, 2.28, 0.6), 0xd0402a);
};

const signpost: Draw = (k) => {
  k.cyl('wood', 0, 0, 0, 0.075, 0.065, 3.9, 0xc8a47c, 1, 12);
  k.sphere('snow', 0, 3.9, 0, 0.1, 0xffffff, 1, 2, 0.6);
  k.sphere('snow', 0, 0, 0, 0.34, 0xffffff, 1, 2, 0.45);
  // Pfeile zeigen in die (grob) richtige Himmelsrichtung, −z = Norden
  const dirs = [2.9, 0.5, 3.5, 1.57, 5.2];
  dirs.forEach((a, i) => {
    const y = 2.02 + i * 0.36,
      L = 1.24,
      h = 0.27;
    const q = new THREE.Shape();
    q.moveTo(-0.16, -h / 2).lineTo(L - 0.16, -h / 2).lineTo(L, 0).lineTo(L - 0.16, h / 2).lineTo(-0.16, h / 2).closePath();
    const col = [0xc8462c, 0xf0e6cc, 0xe0a02c, 0x2c6a9a, 0x2f8a6a][i];
    const r = new THREE.Matrix4().makeRotationY(a);
    k.add('blech', new THREE.ExtrudeGeometry(q, { depth: 0.035, bevelEnabled: false }).translate(0, 0, 0.06).applyMatrix4(r).translate(0, y, 0), col);
    for (const s of [1, -1]) {
      const c = new THREE.Vector3(0.44, 0, s > 0 ? 0.098 : 0.057).applyAxisAngle(V(0, 1, 0), a);
      k.sign('print', `way${i}`, c.x, y, c.z, 1.16, 0.2175, 1, a + (s > 0 ? 0 : Math.PI));
    }
    const top = new THREE.Vector3(0.4, 0, 0.078).applyAxisAngle(V(0, 1, 0), a);
    k.add('snow', new THREE.SphereGeometry(1, 12, 6).scale(0.5, 0.035, 0.035).rotateY(a).translate(top.x, y + h / 2, top.z), 0xffffff);
  });
};

const bunkerdoor: Draw = (k, _d, seed) => {
  // Betonrahmen mit Fase, Stahltor aus zwei Flügeln, Verriegelung
  for (const s of [-1, 1]) {
    k.box('concrete_dark', s * 3.95, 0, 0.45, 1.1, 6.4, 0.9);
    k.box('concrete', s * 3.95, 0, 0.47, 1.16, 0.5, 0.92);
    k.box('hazard', s * 3.38, 0.5, 0.9, 0.06, 4.7, 0.02);
    // Rundumleuchte und Strahler
    k.box('metal_dark', s * 3.95, 4.35, 0.94, 0.3, 0.3, 0.1, IRON);
    k.cyl('glow', s * 3.95, 4.5, 1.02, 0.11, 0.11, 0.09, 0xff4a24, 2.4, 16, 'z');
    k.box('metal_dark', s * 2.2, 5.05, 1.0, 0.5, 0.16, 0.24, IRON, 1, [0.5, 0, 0]);
    k.box('glow', s * 2.2, 5.02, 1.04, 0.42, 0.02, 0.16, 0xf0f8ff, 2.6, [0.5, 0, 0]);
    k.sign('print', 'doorNumber', s * 3.95, 2.4, 0.906, 0.7, 0.7);
  }
  k.box('concrete_dark', 0, 5.2, 0.45, 6.8, 1.2, 0.9);
  k.box('snow', 0, 6.4, 0.42, 9.1, 0.12, 0.98, 0xffffff);
  k.sign('print', 'bunker', 0, 5.8, 0.906, 6.4, 0.9);
  for (const s of [-1, 1]) {
    k.box('blech', s * 1.7, 0.06, 0.16, 3.32, 5.1, 0.3, 0x6e7c82);
    for (let j = 0; j < 4; j++) {
      k.box('blech', s * 1.7, 0.3 + j * 1.25, 0.34, 3.0, 1.0, 0.06, 0x7e8c92);
      if (k.detail >= 0.5) for (const x of [-1.35, 1.35]) for (const y of [0.42, 1.18]) k.sphere('metal', s * 1.7 + x, y + j * 1.25, 0.375, 0.035, 0x9aa2a6, 1, 1);
    }
    for (const x of [0.35, 3.05]) k.box('blech', s * x, 0.06, 0.36, 0.2, 5.1, 0.1, 0x5a676c);
    k.cyl('metal', s * 3.32, 0.9, 0.38, 0.1, 0.1, 0.6, 0x4a5256, 1, 14);
    k.cyl('metal', s * 3.32, 3.7, 0.38, 0.1, 0.1, 0.6, 0x4a5256, 1, 14);
  }
  // Drehräder und Riegelstangen
  for (const s of [-1, 1]) {
    const x = s * 0.95;
    k.add('metal', new THREE.TorusGeometry(0.34, 0.035, 8, 28).translate(x, 1.45, 0.44), 0xd0402a);
    for (let i = 0; i < 3; i++) k.box('metal', x, 1.43, 0.43, 0.66, 0.035, 0.03, 0xd0402a, 1, [0, 0, (i * Math.PI) / 3]);
    k.cyl('metal', x, 1.45, 0.4, 0.07, 0.07, 0.12, 0x8a9296, 1, 14, 'z');
    for (const y of [2.6, 3.9]) k.cyl('metal', s * 1.7, y, 0.41, 0.045, 0.045, 3.2, 0x9aa2a6, 1, 10, 'x');
  }
  k.sign('print', 'doorNumber', 0, 3.3, 0.46, 1.5, 1.5);
  k.box('plain', 0, 0.06, 0.375, 0.03, 5.1, 0.02, 0x101416);
  // Schnee und Eiszapfen am Sturz
  for (let i = 0; i < 16; i++) k.add('ice', new THREE.ConeGeometry(0.035, 0.2 + 0.3 * rnd(seed, i, 1), 6).rotateX(Math.PI).translate(-3.2 + i * 0.42 + 0.2 * rnd(seed, i, 2), 5.08, 0.84), 0xe4f6fc);
};

const polarbar: Draw = (k, _d, seed) => {
  // Rückwand mit beleuchteten Borden
  k.box('wood', 0, 0, -0.77, 4.3, 0.9, 0.34, 0x6a4a32);
  for (let i = 0; i < 4; i++) k.box('wood', -1.6 + i * 1.07, 0.08, -0.594, 0.96, 0.72, 0.012, 0x7a583c);
  k.box('wood', 0, 0.9, -0.77, 4.3, 0.05, 0.36, DARKWOOD);
  k.box('wood', 0, 0.95, -0.93, 4.3, 1.25, 0.04, 0x4a3424);
  for (let i = 0; i < 2; i++) {
    const y = 1.3 + i * 0.42;
    k.box('wood', 0, y, -0.79, 4.2, 0.035, 0.26, DARKWOOD);
    k.box('glow', 0, y + 0.004, -0.9, 4.1, 0.02, 0.02, 0x5ad0ff, 2.2);
    bottles(k, -2, 1.95, y + 0.035, -0.79, 0.3, seed + i * 31);
  }
  k.box('chrome', -1.4, 0.95, -0.76, 0.55, 0.32, 0.3, STEEL, 0.9);
  k.box('glow', -1.25, 1.12, -0.606, 0.05, 0.03, 0.008, 0xff5a2a, 2);
  k.box('wood', 0, 2.17, -0.78, 4.3, 0.05, 0.36, DARKWOOD);
  // Tresen: Holzlatten, Eisplatte mit Unterlicht
  for (let i = 0; i < 27; i++) k.box('wood', -2.07 + i * 0.159, 0.06, 0.92, 0.145, 0.9, 0.03, 0xa07a52, 0.8 + 0.35 * rnd(seed, i, 2));
  k.box('wood', 0, 0, 0.64, 4.26, 0.96, 0.54, 0x4a3424);
  for (const s of [-1, 1]) k.box('wood', s * 2.13, 0, 0.65, 0.04, 0.98, 0.6, DARKWOOD);
  k.box('ice', 0, 0.97, 0.65, 4.3, 0.08, 0.62, 0xd8f2fc);
  k.box('glow', 0, 0.948, 0.955, 4.2, 0.02, 0.012, 0x5ad0ff, 2.6);
  for (let i = 0; i < 6; i++) k.cyl('gloss', -0.35 + i * 0.12, 1.05, 0.55, 0.032, 0.038, 0.12, 0xb8d8e4, 0.95, 10);
  k.box('chrome', 1.1, 1.05, 0.55, 0.42, 0.34, 0.1, STEEL);
  for (let i = 0; i < 3; i++) k.cyl('gloss', 0.97 + i * 0.13, 1.39, 0.55, 0.016, 0.022, 0.15, [0xe8ecee, 0x2a6a9a, 0xc87a2a][i], 1, 10);
  for (const x of [-1.6, -0.7, 1.7]) k.cyl('glow', x, 1.052, 0.7, 0.035, 0.03, 0.07, 0xffb45a, 1.8, 10);
  // Leuchtschild über dem Tresen
  for (const x of [-2.09, 2.09]) k.box('wood', x, 1.04, 0.65, 0.1, 1.28, 0.1, DARKWOOD);
  k.box('wood', 0, 2.3, 0.65, 4.3, 0.5, 0.14, DARKWOOD);
  k.sign('lit', 'bear', 0, 2.55, 0.726, 2.44, 0.5, 1.25);
  for (const x of [-1.68, 1.68]) k.box('wood', x, 2.34, 0.724, 0.78, 0.42, 0.008, 0x7a583c);
  for (let i = 0; i < 5; i++) {
    k.cyl('metal_dark', -1.6 + i * 0.8, 2.12, 0.5, 0.007, 0.007, 0.2, IRON, 1, 4);
    k.lathe('gloss', -1.6 + i * 0.8, 2.0, 0.5, [[0.1, 0], [0.08, 0.08], [0.015, 0.13]], 0x24607a, 1, 14);
    k.sphere('glow', -1.6 + i * 0.8, 2.01, 0.5, 0.04, 0xffd9a0, 2.4, 1);
  }
  for (const x of [-1.4, -0.4, 0.6, 1.5]) stool(k, x, 1.35, 0.72, 0x24607a);
};

const radarconsole: Draw = (k, _d, seed) => {
  k.box('blech', 0, 0, -0.03, 3, 0.72, 0.8, 0x5c6c74);
  for (const x of [-1, 0, 1]) k.box('blech', x, 0.08, 0.376, 0.94, 0.56, 0.01, 0x6c7c84);
  k.box('plain', 0, 0.72, 0, 3, 0.06, 0.9, 0x2a3238);
  k.box('blech', 0, 0.78, -0.24, 3, 0.56, 0.4, 0x5c6c74);
  // Rundsichtgeräte in Fassungen, Messkurven dazwischen
  for (const x of [-0.98, 0.98]) {
    k.cyl('plain', x, 1.06, -0.035, 0.265, 0.265, 0.03, 0x14181c, 1, 28, 'z');
    k.sign('lit', 'radar', x, 1.06, -0.012, 0.5, 0.5, 1.3);
    k.add('plain', new THREE.RingGeometry(0.235, 0.37, 32).translate(x, 1.06, -0.008), 0x3a464c);
    k.add('chrome', new THREE.TorusGeometry(0.24, 0.014, 6, 30).translate(x, 1.06, -0.005), 0x9aa2a8);
  }
  k.box('plain', 0, 0.86, -0.045, 0.62, 0.44, 0.02, 0x14181c);
  k.sign('lit', 'telemetry', 0, 1.08, -0.032, 0.56, 0.4, 1.2);
  for (let i = 0; i < 30; i++) {
    const lit = rnd(seed, i, 1) > 0.6;
    k.box(lit ? 'glow' : 'plain', -1.38 + (i % 15) * 0.197, 0.78, 0.16 + Math.floor(i / 15) * 0.13, 0.07, 0.02, 0.06, lit ? [0x5aff9a, 0xffb84a, 0xff4a2a][i % 3] : 0x9aa6ac, lit ? 1.3 : 0.8);
  }
  // Mikrofon
  k.tube('chrome', [V(0.5, 0.78, 0.1), V(0.5, 0.98, 0.12), V(0.46, 1.06, 0.26)], 0.008, 0x3a3e42, 8, 5);
  k.sphere('plain', 0.455, 1.065, 0.28, 0.024, 0x16181a, 1, 1);
};

// ---------------------------------------------------------------------------------------------------------------------
// flach auf Wand und Boden (keine Kollision)

const situation: Draw = (k) => {
  k.box('blech', 0, -0.82, 0.03, 3.5, 1.64, 0.06, 0x39464c);
  k.sign('lit', 'situation', 0, 0, 0.066, 3.36, 1.51, 1.15);
};

/** Hubschrauberlandeplatz: freigeräumte Fläche mit Kreis, H und Randleuchten; size.x = Radius */
const helipad: Draw = (k, d) => {
  const R = d.size?.x ?? 5.5;
  const disc = new THREE.CircleGeometry(R, 56).rotateX(-Math.PI / 2);
  const p = disc.getAttribute('position'),
    uv = disc.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 4, p.getZ(i) / 4);
  k.add('concrete_dark', disc.translate(0, 0.01, 0), 0xc4ccd0);
  k.add('plain', new THREE.RingGeometry(R - 0.75, R - 0.4, 64).rotateX(-Math.PI / 2).translate(0, 0.016, 0), SIGNAL);
  for (const s of [-1, 1]) k.add('plain', new THREE.PlaneGeometry(0.5, 3.4).rotateX(-Math.PI / 2).translate(s * 1.05, 0.016, 0), 0xf4f6f4);
  k.add('plain', new THREE.PlaneGeometry(1.7, 0.5).rotateX(-Math.PI / 2).translate(0, 0.016, 0), 0xf4f6f4);
  for (let i = 0; i < 12; i++) {
    const a = (i + 0.5) * 0.5236;
    k.cyl('plain', Math.sin(a) * (R - 0.2), 0, Math.cos(a) * (R - 0.2), 0.09, 0.08, 0.05, IRON, 1, 12);
    k.cyl('glow', Math.sin(a) * (R - 0.2), 0.05, Math.cos(a) * (R - 0.2), 0.05, 0.03, 0.03, 0x6affc0, 2.4, 10);
  }
};

export const ARCTIC_PLACES = { growrack, growbed, icecores, labbench, mammoth, derrick, submarine, igloo, snowman, snowfort, signpost, bunkerdoor, polarbar, radarconsole, situation, helipad };
