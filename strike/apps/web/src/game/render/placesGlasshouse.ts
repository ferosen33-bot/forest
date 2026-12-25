import * as THREE from 'three';
import { glassVault } from './gardenHouses';
import type { PlaceKit } from './placeKit';
import { V, rnd, type Draw } from './placeBits';
import { matScale } from './textures';

/** Terrarium: Palmenhaus und Wüstenhaus neben der Kuppel – Glastonnen, Pflanztröge, Sandstein, Kakteen, Urwaldstamm. */

/** glattes Rauschen aus Zufallswerten auf einem Gitter, −1 … 1 */
function noise(x: number, y: number, z: number, seed: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)],
    s = (t: number) => t * t * (3 - 2 * t),
    [u, v, w] = [s(x - i), s(y - j), s(z - k)];
  let r = 0;
  for (let a = 0; a < 2; a++)
    for (let b = 0; b < 2; b++)
      for (let c = 0; c < 2; c++) r += rnd(i + a + (k + c) * 57, j + b, seed) * (a ? u : 1 - u) * (b ? v : 1 - v) * (c ? w : 1 - w);
  return r * 2 - 1;
}

const glassvault: Draw = (k, d, seed) => glassVault(k, d.size!.x, d.size!.z, d.size!.y, { seed, every: 1.75 });

/** Hoher Pflanztrog: Betonwanne hinter Lärchenlatten, Sitzkante, Erde. Palmen und Farne setzt flora.ts. */
const palmbed: Draw = (k, d, seed) => {
  const { x: w, y: h, z: l } = d.size!;
  k.box('concrete', 0, 0, 0, w - 0.06, h - 0.1, l - 0.06, 0xd8dad2);
  k.box('concrete', 0, 0, 0, w, 0.12, l, 0x9a9e98);
  for (const s of [-1, 1]) {
    k.box('concrete', 0, h - 0.1, s * (l / 2 - 0.11), w, 0.1, 0.22, 0xf2f2ec);
    k.box('concrete', s * (w / 2 - 0.11), h - 0.1, 0, 0.22, 0.1, l - 0.44, 0xf2f2ec);
    const n = Math.round(w / 0.16),
      m = Math.round(l / 0.16);
    for (let i = 0; i < n; i++) k.box('wood', -w / 2 + (w * (i + 0.5)) / n, 0.14, s * (l / 2 - 0.018), w / n - 0.025, h - 0.26, 0.034, 0xc89a6a, 0.82 + 0.3 * rnd(seed, i, s + 2));
    for (let i = 0; i < m; i++) k.box('wood', s * (w / 2 - 0.018), 0.14, -l / 2 + (l * (i + 0.5)) / m, 0.034, h - 0.26, l / m - 0.025, 0xc89a6a, 0.82 + 0.3 * rnd(seed, i, s + 6));
  }
  k.box('forest', 0, h - 0.12, 0, w - 0.4, 0.07, l - 0.4);
};

/** Sandsteinblock: gerundeter Quader mit Schichtung und ausgewaschenen Bändern, füllt seinen Kollisionskörper */
const boulder: Draw = (k, d, seed) => {
  const { x: w, y: h, z: l } = d.size!,
    S = matScale('basalt'),
    fine = k.detail >= 0.5 ? 1 : 0.6;
  const g = new THREE.BoxGeometry(2, 1, 2, Math.round(w * 7 * fine), Math.round(h * 8 * fine), Math.round(l * 7 * fine)).toNonIndexed();
  g.deleteAttribute('normal');
  const p = g.getAttribute('position'),
    uv = g.getAttribute('uv'),
    c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const [cx, cy, cz] = [p.getX(i), p.getY(i) + 0.5, p.getZ(i)];
    // oben und an den Seiten abgerundet, unten steht er breit im Sand
    const q = 9,
      f = Math.max(1e-9, Math.abs(cx) ** q + Math.max(0, cy) ** (q * 1.2) + Math.abs(cz) ** q) ** (-1 / q),
      o = Math.max(Math.abs(cx), Math.abs(cz), cy) * f;
    let x = cx * o * (w / 2),
      y = cy * (cy > 0.5 ? 1 - (1 - o) * (cy - 0.5) * 2 : 1) * h,
      z = cz * o * (l / 2);
    const wx = d.pos.x + x,
      wz = d.pos.z + z,
      strata = noise(y * 4.2, 3.1, seed % 97, 5) * 0.7 + noise(y * 9, wx * 0.4, wz * 0.4, 6) * 0.5,
      rough = noise(wx * 1.7, y * 2.2, wz * 1.7, 8);
    const cut = Math.min(0, strata * 0.075 + rough * 0.05 - 0.025),
      e = 1 + cut / Math.max(0.6, Math.min(w, l) / 2);
    (x *= e), (z *= e), (y += cy > 0.98 ? rough * 0.03 - 0.03 : 0);
    p.setXYZ(i, x, y, z);
    const t = 0.86 + 0.16 * strata + 0.07 * rough - (y < 0.12 ? 0.12 : 0);
    c.set([t * (2.05 + 0.2 * strata), t * 1.5, t * (1.15 - 0.12 * strata)], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  // Textur von der Seite, die am ehesten zur Fläche passt
  const [A, B, C] = [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)];
  for (let i = 0; i < p.count; i += 3) {
    A.fromBufferAttribute(p, i), B.fromBufferAttribute(p, i + 1), C.fromBufferAttribute(p, i + 2);
    const n = B.clone().sub(A).cross(C.clone().sub(A));
    const [ax, ay, az] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    for (let j = i; j < i + 3; j++) {
      const [x, y, z] = [p.getX(j), p.getY(j), p.getZ(j)];
      if (ay > ax && ay > az) uv.setXY(j, x / S, z / S);
      else if (ax > az) uv.setXY(j, z / S, y / S);
      else uv.setXY(j, x / S, y / S);
    }
  }
  smooth(g);
  k.add('basalt', g);
  // Geröll am Fuß, kleine Kugelkakteen an den Ecken
  for (let i = 0; i < 12; i++) {
    const a = rnd(seed, i, 1) * 6.28,
      r = 0.05 + 0.11 * rnd(seed, i, 2),
      u = Math.max(-1, Math.min(1, Math.cos(a) * 1.4)),
      v = Math.max(-1, Math.min(1, Math.sin(a) * 1.4));
    k.add('basalt', new THREE.DodecahedronGeometry(r, 0).scale(1.2, 0.7, 1).rotateY(a).translate(u * (w / 2 + 0.12), r * 0.3, v * (l / 2 + 0.12)), 0xf0c090, 1.7 + 0.6 * rnd(seed, i, 3));
  }
  for (let i = 0; i < 2; i++) barrel(k, (i ? -1 : 1) * (w / 2 + 0.16), 0, (i ? 1 : -1) * (l / 2 - 0.3), 0.15 + 0.05 * rnd(seed, i, 4), seed + i);
};

/** gemeinsame Normalen an gleichen Orten */
function smooth(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position'),
    sum = new Map<string, THREE.Vector3>(),
    key = (i: number) => `${Math.round(p.getX(i) * 500)},${Math.round(p.getY(i) * 500)},${Math.round(p.getZ(i) * 500)}`;
  const [a, b, c] = [V(0, 0, 0), V(0, 0, 0), V(0, 0, 0)];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i), b.fromBufferAttribute(p, i + 1), c.fromBufferAttribute(p, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    for (let j = i; j < i + 3; j++) {
      const s = sum.get(key(j));
      if (s) s.add(n);
      else sum.set(key(j), n.clone());
    }
  }
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const n = sum.get(key(i))!.clone().normalize();
    out.set([n.x, n.y, n.z], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

/** gerippte Säule oder Kugel eines Kaktus: Halbmesser je Höhe, Rippen mit hellen Dornenreihen */
function ribbed(k: PlaceKit, path: THREE.Vector3[], radius: (t: number) => number, ribs: number, rings: number, green: [number, number, number], seed: number) {
  const curve = path.length > 2 ? new THREE.CatmullRomCurve3(path) : new THREE.LineCurve3(path[0], path[1]);
  const seg = ribs * 4,
    pos: number[] = [],
    col: number[] = [],
    idx: number[] = [];
  const up = V(0, 1, 0);
  for (let j = 0; j <= rings; j++) {
    const t = j / rings,
      o = curve.getPoint(t),
      dir = curve.getTangent(t).normalize(),
      side = (Math.abs(dir.y) > 0.95 ? V(1, 0, 0) : new THREE.Vector3().crossVectors(up, dir)).normalize(),
      fwd = new THREE.Vector3().crossVectors(dir, side).normalize(),
      s2 = new THREE.Vector3().crossVectors(fwd, dir);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2,
        rip = Math.cos(a * ribs) * 0.5 + 0.5,
        r = radius(t) * (0.84 + 0.16 * rip);
      pos.push(o.x + (s2.x * Math.cos(a) + fwd.x * Math.sin(a)) * r, o.y + (s2.y * Math.cos(a) + fwd.y * Math.sin(a)) * r, o.z + (s2.z * Math.cos(a) + fwd.z * Math.sin(a)) * r);
      const spine = rip > 0.98 && j % 2 === 0 ? 1 : 0,
        t2 = Math.min(1, t * 6),
        f = (0.42 + 0.62 * rip) * (0.88 + 0.24 * rnd(seed, j)),
        cork = 0.5 * (1 - t2); // unten verkorkt
      col.push(green[0] * f * (1 + cork) + spine * 0.2, green[1] * f * (1 - 0.3 * cork) + spine * 0.18, green[2] * f + spine * 0.12);
      if (i && j) {
        const b = j * (seg + 1) + i,
          c = b - seg - 1;
        idx.push(c - 1, c, b, c - 1, b, b - 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  k.add('plain', g);
}

/** Kugelkaktus („Schwiegermutterstuhl“) */
function barrel(k: PlaceKit, x: number, y: number, z: number, r: number, seed: number) {
  ribbed(k, [V(x, y - 0.03, z), V(x, y + r * 1.75, z)], (t) => r * Math.sqrt(Math.max(0.0004, 1 - (t * 1.86 - 0.86) ** 2)), 14, 12, [0.14, 0.215, 0.1], seed);
  if (rnd(seed, 5) < 0.5) for (let i = 0; i < 6; i++) k.sphere('plain', x + Math.sin(i * 1.05) * r * 0.34, y + r * 1.62, z + Math.cos(i * 1.05) * r * 0.34, r * 0.13, 0xf2c230, 1, 1);
}

/** Säulenkaktus mit Armen; Kollision des Stamms: GARDEN_PARTS.saguaro */
const saguaro: Draw = (k, _d, seed) => {
  const H = 3.1,
    g: [number, number, number] = [0.13, 0.2, 0.105];
  ribbed(k, [V(0, -0.05, 0), V(0, H, 0)], (t) => 0.235 * (0.86 + 0.14 * Math.sin(t * 2.6)) * Math.sqrt(Math.max(0.002, 1 - Math.max(0, (t - 0.93) / 0.07) ** 2)), 13, 26, g, seed);
  const arms = 1 + (seed % 2);
  for (let i = 0; i < arms; i++) {
    // Arme erst über Kopfhöhe
    const a = rnd(seed, i, 1) * 0.6 + i * Math.PI + 0.4,
      y0 = 2.05 + 0.2 * i,
      [dx, dz] = [Math.sin(a), Math.cos(a)],
      top = 0.9 - 0.25 * i;
    ribbed(k, [V(dx * 0.12, y0, dz * 0.12), V(dx * 0.42, y0 + 0.02, dz * 0.42), V(dx * 0.56, y0 + 0.24, dz * 0.56), V(dx * 0.57, y0 + top, dz * 0.57)], (t) => 0.125 * Math.sqrt(Math.max(0.004, 1 - Math.max(0, (t - 0.9) / 0.1) ** 2)), 10, 16, g, seed + i + 1);
  }
};

/** Beet im Wüstenhaus: Kies, Kugelkakteen, Agaven; alles unter Hüfthöhe */
const cactusbed: Draw = (k, d, seed) => {
  const w = d.size!.x,
    l = d.size!.z;
  for (let i = 0; i < w * 5; i++) {
    const r = 0.03 + 0.08 * rnd(seed, i, 1) ** 2;
    k.add('basalt', new THREE.DodecahedronGeometry(r, 0).scale(1.2, 0.7, 1).rotateY(i).translate((rnd(seed, i, 2) - 0.5) * (w - 0.2), r * 0.25, (rnd(seed, i, 3) - 0.5) * (l - 0.2)), 0xf0c898, 1.6 + 0.8 * rnd(seed, i, 4));
  }
  const n = Math.round(w / 0.95);
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (w * (i + 0.5)) / n + (rnd(seed, i, 5) - 0.5) * 0.3,
      z = (rnd(seed, i, 6) - 0.5) * (l - 0.7);
    if (rnd(seed, i, 7) < 0.55) {
      barrel(k, x, 0, z, 0.15 + 0.14 * rnd(seed, i, 8), seed + i);
      if (rnd(seed, i, 9) < 0.5) barrel(k, x + 0.32, 0, z + 0.1, 0.1 + 0.05 * rnd(seed, i, 10), seed + i + 40);
    } else agave(k, x, z, 0.4 + 0.16 * rnd(seed, i, 11), seed + i);
  }
};

function agave(k: PlaceKit, x: number, z: number, r: number, seed: number) {
  const pos: number[] = [],
    col: number[] = [],
    n = 22;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + rnd(seed, i) * 0.2,
      lift = 0.25 + 0.95 * (i / n),
      len = r * (1.1 - 0.3 * (i / n)),
      [s, c] = [Math.sin(a), Math.cos(a)];
    const at = (t: number, side: number, fold: number) => {
      const out = len * t * Math.cos(lift * (0.7 + 0.5 * t)),
        y = len * t * Math.sin(lift * (0.7 + 0.5 * t)) + 0.02,
        half = side * r * 0.13 * Math.sin(Math.min(1, t * 1.15 + 0.22) * Math.PI) ** 0.8;
      return [x + s * out + c * half, y + fold * r * 0.05, z + c * out - s * half];
    };
    for (let j = 0; j < 4; j++) {
      const [t0, t1] = [j / 4, (j + 1) / 4];
      for (const q of [-1, 1]) {
        const [m0, m1, e0, e1] = [at(t0, 0, 0), at(t1, 0, 0), at(t0, q, 1), at(t1, q, 1)];
        for (const v of q > 0 ? [m0, e0, e1, m0, e1, m1] : [m0, e1, e0, m0, m1, e1]) pos.push(...v), col.push(...(v === e0 || v === e1 ? [0.42, 0.5, 0.3] : [0.2, 0.34, 0.27]));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  k.add('leaf', g);
}

/** Umgestürzter Urwaldriese entlang x: tief gefurchte Rinde, oben Moos, Baumpilze, abgebrochene Enden */
const trunk: Draw = (k, d, seed) => {
  const { x: len, y: h, z: l } = d.size!,
    R = l / 2,
    fine = k.detail >= 0.5;
  const nx = fine ? 72 : 30,
    na = fine ? 72 : 28,
    pos: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    idx: number[] = [];
  const cy = h - R,
    S = matScale('basalt');
  const radius = (x: number, a: number) => {
    const furrow = Math.abs(noise(a * 6.5 + 0.8 * noise(x * 1.3, a, 3, 7), x * 0.5, 2, seed % 89)) * 0.65 + Math.abs(noise(a * 14, x * 1.3, 5, seed % 83)) * 0.35,
      swell = noise(x * 0.6, a * 0.6, 9, seed % 71) * 0.05;
    return R * (1.02 - 0.12 * (1 - Math.min(1, furrow * 2.4)) + swell) + 0.05 * Math.max(0, x / len - 0.3);
  };
  for (let j = 0; j <= nx; j++)
    for (let i = 0; i <= na; i++) {
      const a = (i / na) * Math.PI * 2,
        aw = (i % na) * ((Math.PI * 2) / na),
        ragged = j === 0 || j === nx ? (noise(Math.cos(aw) * 3, Math.sin(aw) * 3, j, seed % 61) - 0.6) * 0.12 : 0,
        x = -len / 2 + (len * j) / nx - Math.sign(j - 1) * Math.abs(ragged),
        r = Math.min(R + 0.02, radius(x, aw < Math.PI ? aw : Math.PI * 2 - aw)),
        y = cy + Math.sin(a) * r,
        z = Math.cos(a) * r;
      pos.push(x, y, z);
      uv.push(x / (S * 1.6), ((a * R) / S) * 1.5);
      const deep = (r - R * 0.88) / (R * 0.14),
        moss = Math.max(0, Math.min(1, (Math.sin(a) - 0.35 + noise(x * 1.6, z * 2, 1, 4) * 0.45) * 1.9)),
        t = 0.42 + 1.15 * Math.max(0, Math.min(1, deep)) ** 1.3;
      col.push(t * (0.78 - 0.42 * moss), t * (0.62 + 0.12 * moss), t * (0.46 - 0.32 * moss));
      if (i && j) {
        const b = j * (na + 1) + i,
          c = b - na - 1;
        idx.push(c - 1, b - 1, b, c - 1, b, c);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  k.add('basalt', g);
  // Bruchflächen: Jahresringe, innen morsch
  for (const s of [-1, 1])
    for (const [r, tone, off] of [[0.93, 0xa8845c, 0.05], [0.7, 0xc09a6a, 0.055], [0.52, 0x94704a, 0.06], [0.3, 0x3a2a1c, 0.065]] as const)
      k.add('oak', new THREE.CylinderGeometry(R * r, R * r, 0.01, 22).rotateZ(Math.PI / 2).translate(s * (len / 2 - 0.12 + off), cy, 0), tone, 0.8);
  // Baumpilze in Stufen an der Seite
  for (let i = 0; i < 16; i++) {
    const s = rnd(seed, i, 1) < 0.5 ? -1 : 1,
      x = (rnd(seed, i, 2) - 0.5) * (len - 0.8),
      a = 0.1 + 0.7 * rnd(seed, i, 3),
      r = 0.07 + 0.1 * rnd(seed, i, 4);
    k.add('plain', new THREE.SphereGeometry(r, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.3, 0.35, 0.9).translate(x, cy + Math.sin(a) * R, s * (Math.cos(a) * R - r * 0.25)), i % 3 ? 0xd8a860 : 0xe8d0a4, 0.8 + 0.3 * rnd(seed, i, 5));
  }
};

export const GLASSHOUSE_PLACES = { glassvault, palmbed, boulder, trunk, saguaro, cactusbed };
/** ohne eigene Kollision (die Karte setzt sie) */
export const GLASSHOUSE_HANGING = ['glassvault', 'palmbed', 'boulder', 'trunk', 'cactusbed'] as const;
