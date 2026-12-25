import * as THREE from 'three';
import { ALGAE_TUBES } from '@strike/shared';
import type { Col, PlaceKit } from './placeKit';
import { IRON, STEEL, V, rnd, type Draw } from './placeBits';
import { ROOM_HANGING, ROOM_PLACES } from './placesRooms';
import { GLASSHOUSE_HANGING, GLASSHOUSE_PLACES } from './placesGlasshouse';
import { matScale } from './textures';

/**
 * Unverwechselbare Orte auf Terrarium: Glaskuppel, Basaltfelsen mit Wasserfall, Algenreaktoren, Pflanzregale, Magnetbahn.
 * Kollision: maps/coverGarden.ts bzw. die Karte selbst (Fels, Hecken). Pflanzen setzt flora.ts.
 */
const WHITE = 0xe9efec,
  PALE = 0xc9d3cf,
  ALGAE: Col = [0.16, 0.72, 0.06],
  PINK = 0xff4fd0;

// ---------------------------------------------------------------------------------------------------------------------
// Kuppel

export interface Net {
  struts: [THREE.Vector3, THREE.Vector3][];
  nodes: THREE.Vector3[];
}
/** Wabennetz auf einer Kugelkappe (Halbmesser r, Höhe h, Ursprung in der Mitte des Rings), n = Ringe des Dreiecksnetzes */
export function domeNet(r: number, h: number, n: number): Net {
  const R = (r * r + h * h) / (2 * h),
    A = Math.asin(Math.min(1, r / R));
  const dirs = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]] as const;
  const at = new Map<string, { p: THREE.Vector3; centre: boolean }>();
  const put = (a: number, b: number, q: number, phi: number) => {
    const th = (q / n) * A;
    at.set(`${a},${b}`, { p: V(R * Math.sin(th) * Math.cos(phi), h - R + R * Math.cos(th), R * Math.sin(th) * Math.sin(phi)), centre: (((a - b) % 3) + 3) % 3 === 0 });
  };
  put(0, 0, 0, 0);
  for (let q = 1; q <= n; q++)
    for (let s = 0; s < 6; s++)
      for (let j = 0; j < q; j++) {
        const d = dirs[s],
          e = dirs[(s + 2) % 6];
        put(q * d[0] + j * e[0], q * d[1] + j * e[1], q, ((s * q + j) / (6 * q)) * Math.PI * 2);
      }
  const net: Net = { struts: [], nodes: [] };
  for (const [key, o] of at) {
    if (o.centre) continue;
    const [a, b] = key.split(',').map(Number);
    net.nodes.push(o.p);
    for (const [da, db] of dirs.slice(0, 3)) {
      const t = at.get(`${a + da},${b + db}`);
      if (t && !t.centre) net.struts.push([o.p, t.p]);
    }
  }
  return net;
}
/** Stab zwischen zwei Punkten, Achse y des Querschnitts zeigt zur Kugelmitte */
export function strut(a: THREE.Vector3, b: THREE.Vector3, w: number, deep: number): THREE.BufferGeometry {
  const len = a.distanceTo(b),
    dir = b.clone().sub(a).normalize(),
    out = a.clone().add(b).normalize(),
    side = new THREE.Vector3().crossVectors(dir, out).normalize();
  const g = new THREE.BoxGeometry(w, deep, len);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(side, new THREE.Vector3().crossVectors(dir, side).negate(), dir));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
/** Haut der Kappe; `inside` dreht die Vorderseite nach innen */
export function domeSkin(r: number, h: number, inside: boolean): THREE.BufferGeometry {
  const R = (r * r + h * h) / (2 * h),
    A = Math.asin(Math.min(1, r / R));
  const g = new THREE.SphereGeometry(R, 72, 14, 0, Math.PI * 2, 0, A).translate(0, h - R, 0);
  if (inside) {
    const i = g.index!;
    for (let k = 0; k < i.count; k += 3) {
      const t = i.getX(k);
      i.setX(k, i.getX(k + 1));
      i.setX(k + 1, t);
    }
    const n = g.getAttribute('normal');
    for (let k = 0; k < n.count; k++) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
  }
  return g;
}

const glassdome: Draw = (k, d) => {
  const r = d.size!.x,
    h = d.size!.y;
  const net = domeNet(r, h, 12);
  for (const [a, b] of net.struts) k.add('blech', strut(a, b, 0.09, 0.2), WHITE);
  for (const p of net.nodes) {
    const out = V(p.x, p.y - (h - (r * r + h * h) / (2 * h)), p.z).normalize();
    k.add('blech', new THREE.CylinderGeometry(0.17, 0.17, 0.26, 8).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), out)).translate(p.x, p.y, p.z), PALE);
  }
  // Ringträger mit Wartungssteg, darunter Stützen auf den Dächern
  k.add('blech', new THREE.TorusGeometry(r, 0.3, 8, 96).rotateX(Math.PI / 2), WHITE);
  k.add('blech', new THREE.TorusGeometry(r + 0.05, 0.1, 6, 96).rotateX(Math.PI / 2).translate(0, -0.75, 0), PALE);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2,
      c = Math.cos(a) * r,
      s = Math.sin(a) * r;
    k.add('blech', strut(V(c, 0, s), V(Math.cos(a + 0.0654) * r, -0.75, Math.sin(a + 0.0654) * r), 0.08, 0.08), PALE);
    k.add('blech', strut(V(c, 0, s), V(Math.cos(a - 0.0654) * r, -0.75, Math.sin(a - 0.0654) * r), 0.08, 0.08), PALE);
  }
  k.add('dome', domeSkin(r - 0.12, h - 0.1, true), 0xdff2ea);
  k.add('dome', domeSkin(r + 0.12, h + 0.1, false), 0xdff2ea);
};

// ---------------------------------------------------------------------------------------------------------------------
// Fels und Wasser

/**
 * Sechseckige Basaltsäule aus übereinander sitzenden Trommeln, oben abgeschlagen und bemoost. `turn` = 0: Kante nach ±z.
 * `wet` dunkelt nach unten ab.
 */
function basaltColumn(k: PlaceKit, x: number, z: number, r: number, y0: number, y1: number, turn: number, seed: number, capped = true) {
  const S = matScale('basalt');
  const pos: number[] = [],
    uv: number[] = [],
    col: number[] = [];
  const tone = 0.62 + 0.3 * rnd(seed, 1),
    warm = 0.96 + 0.08 * rnd(seed, 2),
    u0 = rnd(seed, 3) * 9,
    v0 = rnd(seed, 4) * 9;
  const quad = (p: number[][], u: number[][], shade: number[][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) pos.push(...p[i]), uv.push((u0 + u[i][0]) / S, (v0 + u[i][1]) / S), col.push(...shade[i]);
  };
  const h = y1 - y0,
    n = Math.max(1, Math.round(h / (1.3 + rnd(seed, 5) * 1.1)));
  const corner = Array.from({ length: 6 }, (_, i) => ({ a: turn + Math.PI / 6 + (i * Math.PI) / 3 + (rnd(seed, i, 6) - 0.5) * 0.12, q: 1 - 0.07 * rnd(seed, i, 7) }));
  let below = y0;
  const moss = (y: number): number[] => {
    // oben Moos, unten dunkel und feucht
    const up = Math.max(0, 1 - (y1 - y) / 1.1),
      low = 0.72 + 0.28 * Math.min(1, (y - y0) / 1.6),
      t = tone * low;
    return [t * warm * (1 - 0.18 * up), t * (1 + 0.2 * up), t * (0.96 - 0.4 * up)];
  };
  for (let s = 0; s < n; s++) {
    const top = s === n - 1 ? y1 : y0 + (h * (s + 1)) / n + (rnd(seed, s, 8) - 0.5) * 0.3,
      ox = s ? (rnd(seed, s, 9) - 0.5) * 0.035 : 0,
      oz = s ? (rnd(seed, s, 10) - 0.5) * 0.035 : 0,
      last = s === n - 1;
    const edge = last ? 0.07 : 0.02,
      at = (i: number, y: number, f: number) => [x + ox + Math.cos(corner[i % 6].a) * r * corner[i % 6].q * f, y, z + oz + Math.sin(corner[i % 6].a) * r * corner[i % 6].q * f];
    for (let i = 0; i < 6; i++) {
      const w = r,
        lo = moss(below),
        hi = moss(top - edge);
      quad([at(i + 1, below, 1), at(i, below, 1), at(i, top - edge, 1), at(i + 1, top - edge, 1)], [[(i + 1) * w, below], [i * w, below], [i * w, top - edge], [(i + 1) * w, top - edge]], [lo, lo, hi, hi]);
      const f = 1 - edge / r,
        up = last ? moss(top).map((v) => v * 1.25) : hi;
      quad([at(i + 1, top - edge, 1), at(i, top - edge, 1), at(i, top, f), at(i + 1, top, f)], [[(i + 1) * w, top - edge], [i * w, top - edge], [i * w, top], [(i + 1) * w, top]], [hi, hi, up, up]);
      if (last && capped) {
        const a = at(i, top, f),
          b = at(i + 1, top, f);
        for (const p of [a, [x + ox, top + 0.012, z + oz], b]) pos.push(...p), uv.push((u0 + p[0]) / S, (v0 + p[2]) / S), col.push(...up);
      }
      // von unten sichtbar (Höhlendecke): Bruchfläche der Säule
      if (!capped && below === y0) for (const p of [at(i, y0, 1), at(i + 1, y0, 1), [x + ox, y0 - 0.02, z + oz]]) pos.push(...p), uv.push((u0 + p[0]) / S, (v0 + p[2]) / S), col.push(...lo.map((v) => v * 1.15));
    }
    below = top;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  k.add('basalt', g);
}

/** Säulen je Seite: Mitten und Umkreis, sodass die Kanten bündig mit dem Kollisionsquader stehen */
function basaltRow(len: number) {
  const n = Math.max(2, Math.round(len / 0.74)),
    pitch = len / n;
  return { n, pitch, r: (pitch / Math.sqrt(3)) * 1.04 };
}

const basalt: Draw = (k, d, seed) => {
  const { x: w, y: h, z: l } = d.size!;
  const hang = d.pos.y > 0.5, // Decke des Höhlengangs
    low = !hang && h < 2.5;
  const X = basaltRow(w),
    Z = basaltRow(l);
  let id = seed;
  const top = (outer: number, wx: number, wz: number) => {
    if (low) return h - 0.035 * rnd(id, 20);
    // Lippe des großen Wasserfalls bleibt gerade
    const lip = Math.abs(d.pos.x + wx) < 2.8 && d.pos.z + wz > 3.6;
    return h - (lip ? 0.12 : 1.25) * outer * rnd(id, 21) ** 1.6;
  };
  const foot = () => (hang ? 0.34 * rnd(id, 22) ** 2 : 0);
  if (low) {
    const rows = Math.max(2, Math.ceil((l - 2 * X.r) / (1.5 * X.r)) + 1);
    for (let j = 0; j < rows; j++) {
      const z = -l / 2 + X.r + (j * (l - 2 * X.r)) / (rows - 1);
      for (let i = 0; i < X.n + (j % 2); i++) {
        id++;
        const x = Math.max(-w / 2 + X.pitch / 2, Math.min(w / 2 - X.pitch / 2, -w / 2 + X.pitch * (i + (j % 2 ? 0 : 0.5))));
        basaltColumn(k, x, z, X.r, 0, top(0, x, z), 0, id);
      }
    }
    k.box('basalt', 0, 0, 0, w - 0.3, h - 0.12, l - 0.3, 0x4a4c44);
    return;
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < X.n; i++) {
      id++;
      const x = -w / 2 + X.pitch * (i + 0.5),
        z = s * (l / 2 - X.r - 0.09 * rnd(id, 23));
      basaltColumn(k, x, z, X.r, foot(), top(1, x, z), 0, id);
    }
    for (let i = 0; i < Z.n; i++) {
      id++;
      const z = -l / 2 + Z.pitch * (i + 0.5),
        x = s * (w / 2 - Z.r - 0.09 * rnd(id, 23));
      basaltColumn(k, x, z, Z.r, foot(), top(1, x, z), Math.PI / 6, id);
    }
  }
  // Kern: schließt die Fugen; an der Höhlendecke unregelmäßig wie abgebrochene Säulen
  k.box('basalt', 0, hang ? 0.3 : 0, 0, w - 0.62, h - (hang ? 0.45 : 1.6), l - 0.62, 0x3e4038);
  // oben schaut er zwischen kürzeren Säulen hervor: dort so hell wie sie
  if (!hang) k.box('basalt', 0, h - 1.6, 0, w - 0.62, 1.45, l - 0.62, 0xd2d4c8);
  if (hang)
    for (let i = 0; i < Math.round(w / 0.7); i++)
      for (let j = 0; j < Math.round(l / 0.62); j++) {
        id++;
        const x = -w / 2 + 0.4 + i * 0.72 + (j % 2) * 0.34,
          z = -l / 2 + 0.4 + j * 0.62;
        if (Math.abs(x) < w / 2 - 0.35 && Math.abs(z) < l / 2 - 0.35) basaltColumn(k, x, z, 0.42, 0.32 * rnd(id, 24) ** 2, 0.6, 0, id, false);
      }
};

const waterfall: Draw = (k, d, seed) => {
  const w = d.size!.x,
    H = d.size!.y,
    big = H > 4;
  // Profil: waagerecht über die Kante, dann Wurfparabel; z zeigt vom Fels weg. Jede Stelle der Kante wirft etwas anders weit
  const path: [number, number][] = [];
  const back = 0.9,
    rows = k.detail >= 0.5 ? 22 : 14;
  for (let i = 0; i <= 5; i++) path.push([-back + (i * back) / 5, 0.02 * (5 - i)]);
  for (let i = 1; i <= rows; i++) {
    const y = (i / rows) ** 1.5 * H;
    path.push([0.34 * Math.sqrt(y / 1.4) * (big ? 1 : 0.5), -y]);
  }
  const lip = (u: number, layer: number) => 0.5 * Math.sin(u * 11 + layer * 2.3 + seed) + 0.32 * Math.sin(u * 27 + layer * 5.1) + 0.18 * Math.sin(u * 53 + layer * 1.7);
  const sheet = (off: number, width: number, layer: number, rough: number, shift = 0) => {
    const nx = Math.round(width * (k.detail >= 0.5 ? 9 : 5)) + 2,
      pos: number[] = [],
      uv: number[] = [],
      col: number[] = [],
      idx: number[] = [];
    let run = 0;
    path.forEach(([z, y], j) => {
      if (j) run += Math.hypot(z - path[j - 1][0], y - path[j - 1][1]);
      const f = Math.min(1, -y / H);
      for (let i = 0; i <= nx; i++) {
        const u = i / nx,
          x = shift + (u - 0.5) * width * (1 - 0.12 * Math.sqrt(Math.max(0, f)));
        pos.push(x, y - (y < 0 ? 0 : 0.03 * lip(u, layer)), Math.min(0.62, z) + (off + rough * lip(u, layer)) * Math.min(1, Math.sqrt(Math.max(0, -y)) * 0.9));
        uv.push(x, run);
        col.push(u, layer, Math.min(1, Math.max(0, (run - 0.2) / (H + 0.7))));
        if (i && j) {
          const a = j * (nx + 1) + i,
            b = a - nx - 1;
          idx.push(b - 1, a - 1, a, b - 1, a, b);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    k.add('fall', g);
  };
  // von hinten nach vorn: geschlossener Vorhang, zwei Strangschichten, vorn einzelne Schleier
  sheet(-0.16, w, 0, 0.05);
  sheet(0, w * 0.94, 0.35, 0.1);
  sheet(0.14, w * 0.86, 0.7, 0.13);
  if (big) for (const s of [-1, 1]) sheet(0.3, w * 0.34, 1, 0.12, s * w * 0.22);
  // Felszähne an der Kante teilen das Wasser, Steine am Fuß brechen es
  const rock = (x: number, y: number, z: number, r: number, i: number, sy = 0.7) =>
    k.add('basalt', new THREE.DodecahedronGeometry(r, big ? 1 : 0).scale(1.25, sy, 1).rotateY(rnd(seed, i, 3) * 6).translate(x, y, z), 0x70746a, 0.7 + 0.25 * rnd(seed, i, 9));
  if (big) for (let i = 0; i < 4; i++) rock((i / 3 - 0.5) * w * 0.92 + 0.3 * (rnd(seed, i, 7) - 0.5), 0.02, -0.12 + 0.12 * rnd(seed, i, 8), 0.16 + 0.1 * rnd(seed, i, 6), i + 60, 0.9);
  for (let i = 0; i < Math.round(w * 2.4); i++) {
    const r = 0.12 + 0.2 * rnd(seed, i, 2);
    rock((rnd(seed, i, 1) - 0.5) * (w + 1.2), -H - 0.12 + r * 0.3, 0.05 + rnd(seed, i, 4) * 0.7, r, i);
  }
};

const pond: Draw = (k, d, seed) => {
  const w = d.to!.x - d.pos.x,
    l = d.to!.z - d.pos.z,
    cx = d.pos.x + w / 2;
  const g = new THREE.PlaneGeometry(w, l, 28, 14).rotateX(-Math.PI / 2).translate(cx, d.pos.y, d.pos.z + l / 2);
  const p = g.getAttribute('position'),
    c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const dx = Math.max(0, Math.abs(p.getX(i) - cx) - 1.9),
      dz = p.getZ(i) - d.pos.z - 0.6;
    c[i * 3] = Math.max(0, 1 - Math.hypot(dx, dz) / 1.7);
    c[i * 3 + 1] = Math.min(1, Math.hypot(Math.max(0, Math.abs(p.getX(i) - cx) - 1.6), dz) / 8);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  k.add('pool', g);
  for (let i = 0; i < 26; i++) {
    const x = d.pos.x + rnd(seed, i, 1) * w,
      z = d.pos.z + rnd(seed, i, 2) * l,
      r = 0.06 + 0.13 * rnd(seed, i, 3);
    k.add('basalt', new THREE.IcosahedronGeometry(r, 1).scale(1.3, 0.55, 1).rotateY(i).translate(x, r * 0.2, z), 0x8a8e80, 0.7 + 0.4 * rnd(seed, i, 4));
  }
};

// ---------------------------------------------------------------------------------------------------------------------
// Wasserwerk

const algaetower: Draw = (k) => {
  k.lathe('blech', 0, 0, 0, [[1.45, 0], [1.45, 0.42], [1.3, 0.58], [1.22, 0.7], [0, 0.7]], WHITE, 1, 32);
  k.cyl('metal_dark', 0, 0, 0, 1.47, 1.47, 0.08, 0x8a9092, 1, 32);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    k.cyl('algae', Math.cos(a) * 1.01, 0.78, Math.sin(a) * 1.01, 0.18, 0.18, 3.74, ALGAE, i % 3 === 0 ? 1.45 : 1.05, 14);
    for (const y of [0.7, 4.48]) k.cyl('chrome', Math.cos(a) * 1.01, y, Math.sin(a) * 1.01, 0.2, 0.2, 0.1, STEEL, 0.8, 14);
  }
  k.cyl('algae', 0, 0.75, 0, 0.62, 0.62, 3.8, ALGAE, 0.7, 24);
  for (const y of [1.95, 3.25]) k.add('blech', new THREE.TorusGeometry(1.13, 0.055, 6, 40).rotateX(Math.PI / 2).translate(0, y, 0), WHITE);
  k.lathe('blech', 0, 4.58, 0, [[1.22, 0], [1.35, 0.08], [1.35, 0.42], [1.1, 0.62], [0.5, 0.78], [0, 0.8]], WHITE, 1, 32);
  k.add('glow', new THREE.TorusGeometry(1.36, 0.02, 5, 48).rotateX(Math.PI / 2).translate(0, 4.84, 0), 0xb8ff5a, 2);
  // Leitungen vom Sockel, Ventilrad, Anzeige
  for (const s of [-1, 1]) k.tube('chrome', [V(s * 0.5, 0.2, 1.36), V(s * 0.5, 0.2, 1.52), V(s * 0.5, 0.06, 1.6)], 0.05, STEEL, 8, 8);
  k.add('gloss', new THREE.TorusGeometry(0.13, 0.018, 6, 20).translate(0, 0.32, 1.5), 0xd84a2a);
  k.cyl('chrome', 0, 0.32, 1.46, 0.02, 0.02, 0.1, STEEL, 1, 8, 'z');
  k.box('blech', 0.62, 0.62, 1.16, 0.5, 0.36, 0.09, 0x2a3632, 1, [-0.2, 0.46, 0]);
  k.sign('lit', 'algaeScreen', 0.645, 0.8, 1.216, 0.44, 0.272, 1.1, 0.46, -0.2);
  // Steigleiter
  for (const s of [-1, 1]) k.cyl('chrome', s * 0.2, 0.6, -1.27, 0.018, 0.018, 4.4, STEEL, 0.8, 6);
  for (let y = 0.8; y < 4.9; y += 0.3) k.cyl('chrome', 0, y, -1.27, 0.014, 0.014, 0.4, STEEL, 0.8, 6, 'x');
};

const algaerow: Draw = (k) => {
  k.box('blech', 0, 0, 0, 4.2, 0.5, 1.0, WHITE);
  k.box('metal_dark', 0, 0.5, 0, 4.2, 0.05, 1.0, 0x9aa09c);
  k.box('metal_dark', 0, 0, 0, 4.22, 0.07, 1.02, 0x6a706c);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.box('blech', -1.5 + i, 0.1, s * 0.502, 0.86, 0.33, 0.012, PALE);
  for (const [i, x] of ALGAE_TUBES.x.entries()) {
    k.cyl('algae', x, 0.6, 0, ALGAE_TUBES.r - 0.03, ALGAE_TUBES.r - 0.03, 1.9, ALGAE, 0.95 + 0.25 * (i % 2), 22);
    for (const [y, h] of [[0.55, 0.09], [2.46, 0.09]] as const) k.cyl('chrome', x, y, 0, ALGAE_TUBES.r, ALGAE_TUBES.r, h, STEEL, 0.85, 22);
    k.tube('chrome', [V(x, 2.78, 0), V(x, 2.95, 0), V(x + 0.2, 3.02, 0)], 0.035, STEEL, 6, 7);
  }
  k.box('blech', 0, 2.55, 0, 4.2, 0.25, 0.72, WHITE);
  k.cyl('chrome', 0, 3.02, 0, 0.05, 0.05, 3.9, STEEL, 0.85, 10, 'x');
  for (const s of [-1, 1]) k.box('glow', 0, 2.56, s * 0.363, 4, 0.03, 0.008, 0xb8ff5a, 1.8);
};

// ---------------------------------------------------------------------------------------------------------------------
// Hydrokultur

const hydrorack: Draw = (k) => {
  for (const x of [-2.46, -0.82, 0.82, 2.46]) for (const z of [-0.51, 0.51]) k.box('blech', x, 0, z, 0.07, 2.55, 0.07, WHITE);
  // Rückwand in der Mitte: von beiden Seiten bestückt, nicht durchsichtig
  k.box('blech', 0, 0.05, 0, 4.9, 2.45, 0.05, 0xdfe6e2);
  k.box('blech', 0, 0, 0, 5, 0.16, 1.1, 0x59645f);
  k.box('blech', 0, 2.47, 0, 5, 0.08, 1.1, WHITE);
  for (let l = 0; l < 3; l++) {
    const y = 0.26 + l * 0.75;
    k.box('blech', 0, y, 0, 4.96, 0.12, 1.06, WHITE);
    for (const s of [-1, 1]) {
      k.box('plain', 0, y + 0.12, s * 0.28, 4.86, 0.006, 0.42, 0x1c1712);
      const lamp = l < 2 ? y + 0.72 : 2.45;
      k.box('glow', 0, lamp, s * 0.2, 4.8, 0.022, 0.045, l === 1 ? 0xff86e4 : PINK, 2.5);
      k.box('glow', 0, lamp, s * 0.4, 4.8, 0.022, 0.045, l === 1 ? PINK : 0xffa8ea, 2.2);
    }
  }
  for (const s of [-1, 1]) {
    k.tube('gloss', [V(s * 2.46, 0.1, 0.12), V(s * 2.52, 1.2, 0.12), V(s * 2.46, 2.5, 0.12)], 0.022, 0x2b7fb0, 8, 6);
    k.box('blech', s * 2.503, 1.2, -0.2, 0.012, 0.34, 0.3, 0x24302c);
    k.box('glow', s * 2.512, 1.4, -0.24, 0.008, 0.03, 0.12, 0x6affb0, 2);
  }
};

const hydrobed: Draw = (k) => {
  k.box('blech', 0, 0.12, 0, 5, 0.78, 1.4, WHITE);
  k.box('metal_dark', 0, 0, 0, 4.8, 0.12, 1.2, 0x4a524e);
  k.box('blech', 0, 0.9, 0, 5.02, 0.06, 1.42, 0xbfcac5);
  for (let r = 0; r < 4; r++) {
    const z = -0.51 + r * 0.34;
    k.box('blech', 0, 0.94, z, 4.9, 0.07, 0.24, 0xeef3f0);
    k.box('plain', 0, 1.008, z, 4.84, 0.006, 0.12, 0x1c1712);
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) k.box('blech', -1.86 + i * 1.24, 0.22, s * 0.703, 1.1, 0.56, 0.01, PALE);
    k.box('glow', 0, 0.875, s * 0.712, 4.9, 0.016, 0.008, 0x6affb0, 1.6);
  }
};

const harvester: Draw = (k) => {
  k.box('metal_dark', 0, 0, 0, 2.6, 0.12, 1.4, 0x5a605c);
  for (const z of [-0.5, 0.5]) k.box('chrome', 0, 0.12, z, 2.6, 0.08, 0.1, STEEL, 0.7);
  k.box('hazard', 0, 0.12, 0.7, 2.6, 0.16, 0.012);
  k.box('hazard', 0, 0.12, -0.7, 2.6, 0.16, 0.012);
  k.box('blech', 0, 0.2, 0, 1.24, 0.72, 1.24, 0xe8a32c);
  k.cyl('metal_dark', 0, 0.92, 0, 0.5, 0.44, 0.38, 0x6a706c, 1, 24);
  k.box('blech', 0, 1.2, 0, 0.44, 0.4, 0.44, 0xe8a32c);
  // Arm: Oberarm steht, Unterarm über Kopfhöhe ausgestreckt
  k.box('blech', 0, 1.5, 0, 0.32, 1.1, 0.3, 0xf0f3f1);
  k.cyl('metal_dark', 0, 2.6, 0, 0.24, 0.24, 0.5, 0x5a605c, 1, 20, 'z');
  k.box('blech', 0.95, 2.52, 0, 1.9, 0.22, 0.2, 0xf0f3f1);
  k.cyl('metal_dark', 1.9, 2.63, 0, 0.15, 0.15, 0.34, 0x5a605c, 1, 16, 'z');
  k.box('blech', 2.2, 2.55, 0, 0.6, 0.16, 0.16, 0xe8a32c);
  for (const s of [-1, 1]) k.box('chrome', 2.6, 2.56, s * 0.09, 0.26, 0.03, 0.03, STEEL, 0.9);
  k.tube('plain', [V(0.12, 1.4, 0.17), V(0.5, 2.2, 0.22), V(0.5, 2.8, 0.16), V(1.9, 2.82, 0.12)], 0.025, IRON, 14, 6);
  k.box('glow', 0, 1.02, 0.63, 0.5, 0.05, 0.012, 0xffb040, 2.2);
};

const growlight: Draw = (k, d) => {
  const w = d.size!.x,
    l = d.size!.z;
  k.box('blech', 0, 0.05, 0, w, 0.08, l, WHITE);
  const n = Math.max(2, Math.round(l / 0.42));
  for (let i = 0; i < n; i++) k.box('glow', 0, 0.03, -l / 2 + (l * (i + 0.5)) / n, w - 0.16, 0.022, 0.1, i % 2 ? 0xffa6ec : PINK, 2.7);
  for (const x of [-w / 2 + 0.2, w / 2 - 0.2]) for (const z of [-l / 2 + 0.1, l / 2 - 0.1]) k.cyl('metal', x, 0.12, z, 0.01, 0.01, d.size!.y, 0x7a807c, 1, 5);
};

// ---------------------------------------------------------------------------------------------------------------------
// Foyer, Samenarchiv, Promenade

const planterbig: Draw = (k, _d, seed) => {
  k.lathe('concrete', 0, 0, 0, [[1.52, 0], [1.6, 0.06], [1.62, 0.46], [1.62, 0.5]], 0xf0f0ea, 1, 40);
  // Sitzrand aus Holzlamellen
  const n = k.detail >= 0.5 ? 40 : 24;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    k.box('wood', Math.sin(a) * 1.47, 0.5, Math.cos(a) * 1.47, (2 * Math.PI * 1.47) / n - 0.025, 0.1, 0.44, 0xc89a6a, 0.85 + 0.25 * rnd(seed, i), [0, a, 0]);
  }
  k.lathe('concrete', 0, 0, 0, [[1.26, 0.52], [1.2, 0.62], [1.18, 0.52]], 0xe4e4de, 1, 40);
  k.lathe('forest', 0, 0, 0, [[1.2, 0.54], [0.7, 0.62], [0, 0.66]], 0xffffff, 1, 24);
  k.box('plain', 0.2, 0.62, 1.05, 0.02, 0.2, 0.02, IRON);
  k.box('plain', 0.2, 0.8, 1.05, 0.3, 0.1, 0.015, IRON, 1, [-0.4, 0, 0]);
  k.sign('print', `tag${seed % 3}`, 0.2, 0.855, 1.062, 0.28, 0.093, 1, 0, -0.4);
};

const seedshelf: Draw = (k, _d, seed) => {
  k.box('plain', 0, 0.02, 0, 2.97, 2.34, 0.66, WHITE);
  k.box('plain', 0, 0, 0.02, 3, 0.12, 0.7, 0x4a5651);
  k.sign('print', 'seeds', 0, 1.23, 0.345, 2.86, 2.16);
  k.box('plain', 0, 2.32, 0.02, 3, 0.08, 0.7, 0x4a5651);
  k.box('glow', 0, 2.3, 0.352, 2.9, 0.018, 0.012, 0xd8fff0, 2);
  // einzelne offene Schublade mit Samentüten
  const c = Math.floor(rnd(seed, 1) * 8),
    x = -1.43 + 2.86 * ((c + 0.5) / 8);
  k.box('blech', x, 1.02, 0.35, 0.32, 0.015, 0.02, PALE);
  for (let i = 0; i < 5; i++) for (const y of [0.35, 1.7]) k.box('chrome', -1.25 + i * 0.62, y, 0.352, 0.1, 0.018, 0.02, STEEL, 0.7);
};

const infodesk: Draw = (k) => {
  const slat = (x: number, z: number, w: number, yaw: number) => {
    const n = Math.round(w / 0.09);
    for (let i = 0; i < n; i++) {
      const u = -w / 2 + ((i + 0.5) * w) / n;
      k.box('oak', x + Math.cos(yaw) * u, 0.1, z - Math.sin(yaw) * u, 0.055, 0.9, 0.03, 0xf0e6d8, 0.85 + 0.3 * rnd(i, Math.round(x * 10)), [0, yaw, 0]);
    }
  };
  k.box('blech', 0, 0, 0, 3.2, 1.03, 0.78, 0x26342e);
  k.box('gloss', 0, 1.03, 0, 3.24, 0.05, 0.84, 0xf4f7f4);
  slat(0, 0.405, 3.2, 0);
  slat(0, -0.405, 3.2, 0);
  for (const s of [-1, 1]) {
    k.box('blech', s * 2.0, 0, -0.4, 0.78, 1.03, 1.36, 0x26342e);
    k.box('gloss', s * 2.0, 1.03, -0.4, 0.84, 0.05, 1.4, 0xf4f7f4);
    slat(s * 2.405, -0.4, 1.36, Math.PI / 2);
    slat(s * 2.0, 0.285, 0.78, 0);
    slat(s * 2.0, -1.085, 0.78, 0);
  }
  k.box('glow', 0, 0.02, 0.43, 3.1, 0.03, 0.012, 0x6affb0, 1.8);
  k.sign('lit', 'dome', 0, 0.62, 0.428, 2.2, 0.344, 0.95);
  k.sign('lit', 'dome', 0, 0.62, -0.428, 2.2, 0.344, 0.95, Math.PI);
  for (const x of [-0.8, 0.8]) {
    k.box('chrome', x, 1.08, 0, 0.2, 0.02, 0.16, IRON);
    k.box('chrome', x, 1.1, 0, 0.03, 0.12, 0.03, IRON);
    k.box('plain', x, 1.2, 0, 0.56, 0.36, 0.03, 0x101614);
    k.sign('lit', 'climate', x, 1.38, -0.017, 0.52, 0.322, 0.9, Math.PI);
  }
};

/** Leuchtpilze: am Fuß der Felswand auf Stielen, darüber als Konsolen aus dem Stein */
const glowcaps: Draw = (k, _d, seed) => {
  const cap = (x: number, y: number, z: number, r: number, i: number) => {
    const c = i % 3 ? 0x3cf0b4 : 0x58c8ff;
    k.lathe('glow', x, y, z, [[0.12 * r, -0.02 * r], [0.8 * r, -0.1 * r], [r, 0], [0.86 * r, 0.28 * r], [0.5 * r, 0.48 * r], [0, 0.56 * r]], c, 0.75 + 0.5 * rnd(seed, i, 1), 12);
  };
  for (let i = 0; i < 9; i++) {
    const x = (rnd(seed, i, 2) - 0.5) * 1.3,
      z = 0.1 + 0.3 * rnd(seed, i, 3),
      h = 0.08 + 0.3 * rnd(seed, i, 4) ** 1.5,
      r = 0.035 + 0.075 * rnd(seed, i, 5);
    k.cyl('plain', x, 0, z, r * 0.3, r * 0.2, h, 0xb8d8c4, 1, 7);
    cap(x, h, z, r, i);
  }
  for (let i = 0; i < 7; i++) {
    const r = 0.05 + 0.08 * rnd(seed, i, 6);
    cap((rnd(seed, i, 7) - 0.5) * 0.9, 0.6 + i * 0.17 + 0.1 * rnd(seed, i, 8), 0.02, r, i + 9);
  }
};

/** Runde Tresortür des Samenarchivs, liegt flach auf der Wand (12 cm) */
const seeddoor: Draw = (k) => {
  k.cyl('blech', 0, 0, 0.03, 1.5, 1.5, 0.06, 0x59645f, 1, 40, 'z');
  k.cyl('chrome', 0, 0, 0.055, 1.3, 1.3, 0.08, STEEL, 0.62, 40, 'z');
  k.add('metal_dark', new THREE.TorusGeometry(1.3, 0.05, 8, 48).translate(0, 0, 0.08), 0x8a9290);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    k.cyl('chrome', Math.cos(a) * 1.13, Math.sin(a) * 1.13, 0.1, 0.05, 0.05, 0.04, STEEL, 0.95, 8, 'z');
  }
  k.cyl('chrome', 0, 0, 0.1, 0.3, 0.3, 0.05, STEEL, 0.8, 24, 'z');
  for (let i = 0; i < 5; i++) k.box('chrome', 0, -0.03, 0.115, 1.36, 0.06, 0.02, STEEL, 0.9, [0, 0, (i * Math.PI) / 5]);
  k.add('chrome', new THREE.TorusGeometry(0.68, 0.035, 8, 40).translate(0, 0, 0.115), STEEL, 0.9);
  k.add('glow', new THREE.TorusGeometry(1.42, 0.018, 6, 56).translate(0, 0, 0.066), 0xffc25a, 1.8);
};

/** Hecke im Trog: Kern aus dichtem Laub (die Ranken davor setzt flora.ts) */
const greenwall: Draw = (k, d) => {
  const { x: w, y: h, z: l } = d.size!;
  k.box('wood', 0, 0.45, 0, w, 0.06, l + 0.2, 0xb88a5c);
  k.box('hedge', 0, 0.5, 0, w - 0.04, h - 0.52, l - 0.24, 0xb8c8a0);
  for (const s of [-1, 1]) for (let x = -w / 2 + 0.03; x <= w / 2; x += (w - 0.06) / Math.round(w / 1.2)) k.box('blech', x, 0.5, s * (l / 2 - 0.02), 0.05, h - 0.5, 0.05, 0x3e4a44);
  k.box('blech', 0, h - 0.04, 0, w, 0.05, 0.06, 0x3e4a44);
};

// ---------------------------------------------------------------------------------------------------------------------
// Magnetbahn

/** Wagenkasten der Bahn entlang x, Unterkante y = 0,35: Länge ohne Nasen `half` × 2 */
export function trainBody(k: PlaceKit, half: number, nose: number) {
  const prof: [number, number][] = [];
  // rechte Hälfte von unten nach oben (z, y), 1 = volle Breite/Höhe
  for (const p of [[0.55, 0], [0.84, 0.02], [0.96, 0.12], [1, 0.26], [1, 0.72], [0.95, 0.86], [0.78, 0.97], [0.45, 1], [0, 1]] as [number, number][]) prof.push(p);
  const ring = [...prof, ...prof.slice(0, -1).reverse().map(([a, b]): [number, number] => [-a, b])];
  const xs: [number, number, number][] = []; // x, Breite, Höhe
  const N = 7;
  for (let i = 0; i <= N; i++) {
    const t = i / N,
      f = Math.sqrt(1 - (1 - t) ** 2);
    xs.push([-half - nose * (1 - t), 0.34 + 0.96 * Math.min(1, f * 1.06 - 0.06 * t), 0.55 + 2.6 * f ** 0.85]);
  }
  const all = [...xs, ...xs.map(([x, a, b]): [number, number, number] => [-x, a, b]).reverse()];
  const pos: number[] = [],
    idx: number[] = [],
    m = ring.length;
  all.forEach(([x, w, h], j) => {
    for (const [a, b] of ring) pos.push(x, 0.35 + b * h, a * w);
    if (j)
      for (let i = 0; i < m; i++) {
        const a = (j - 1) * m + i,
          b = (j - 1) * m + ((i + 1) % m);
        idx.push(a, a + m, b, b, a + m, b + m);
      }
  });
  for (const j of [0, all.length - 1]) for (let i = 1; i < m - 1; i++) idx.push(...(j ? [j * m, j * m + i, j * m + i + 1] : [0, i + 1, i]));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  k.add('gloss', g, 0xf2f6f4);
  for (const s of [-1, 1]) {
    // Fensterband, Türen, Streifen
    k.box('gloss', 0, 1.55, s * 1.296, half * 2 - 0.3, 0.88, 0.02, 0x0c1614);
    const doors = Math.max(1, Math.round((half * 2) / 5.4));
    for (let i = 0; i < doors; i++) {
      const x = -half + (half * 2 * (i + 0.5)) / doors;
      k.box('gloss', x, 0.62, s * 1.302, 1.5, 2.0, 0.02, 0xdfe7e3);
      for (const q of [-1, 1]) k.box('gloss', x + q * 0.37, 1.3, s * 1.314, 0.56, 1.16, 0.012, 0x0c1614);
      k.box('plain', x, 0.62, s * 1.315, 0.02, 2.0, 0.012, IRON);
      k.box('glow', x, 2.68, s * 1.314, 0.5, 0.05, 0.01, 0x6affb0, 2);
    }
    k.box('glow', 0, 0.98, s * 1.312, half * 2 - 0.2, 0.05, 0.012, 0x3affa0, 1.6);
    k.box('gloss', 0, 0.9, s * 1.306, half * 2 - 0.2, 0.2, 0.012, 0x1f6b4a);
    // Innenlicht hinter den Scheiben
    k.box('glow', 0, 2.28, s * 1.308, half * 2 - 1, 0.035, 0.008, 0xfff0d0, 1.4);
    k.sign('print', 'line', s * half * 0.55, 2.75, s * 1.29, 1.7, 0.3, 1, s > 0 ? 0 : Math.PI);
    // Scheinwerfer und Frontscheibe
    for (const z of [-0.45, 0.45]) k.sphere('glow', s * (half + nose * 0.93), 0.72, z * 0.8, 0.07, s > 0 ? 0xfff6e0 : 0xff3a24, 2.4, 1);
    const front = new THREE.PlaneGeometry(1.25, 0.95, 6, 1).rotateY((s * Math.PI) / 2);
    const p = front.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const top = p.getY(i) > 0 ? 1 : 0,
        z = p.getZ(i) * (top ? 1.25 : 1);
      p.setXYZ(i, s * (half + nose * (top ? 0.42 : 0.79) - z * z * 0.32) + s * 0.03, top ? 2.72 : 1.95, z);
    }
    front.computeVertexNormals();
    k.add('gloss', front, 0x0c1614);
  }
}

const monotrain: Draw = (k) => {
  k.box('concrete', 0, 0, 0, 19.2, 0.35, 1.2, 0xe4e6e0);
  for (const s of [-1, 1]) k.box('chrome', 0, 0.12, s * 0.61, 19.2, 0.14, 0.03, STEEL, 0.7);
  trainBody(k, 7.4, 2);
};

/** So weit reicht der Fahrweg auf beiden Seiten über die Map hinaus, dort steht je eine Wagenhalle */
export const MONORAIL_REACH = 66;

/** Fahrweg über den Dächern: Tragschiene und Kabel auf dem Balken, den die Karte als Körper setzt */
const monorail: Draw = (k, d) => {
  const a = d.pos,
    b = d.to!,
    z0 = Math.min(a.z, b.z),
    z1 = Math.max(a.z, b.z),
    from = z0 - MONORAIL_REACH,
    to = z1 + MONORAIL_REACH,
    L = to - from,
    cz = (from + to) / 2;
  for (const s of [-1, 1]) {
    k.box('chrome', a.x + s * 0.56, a.y - 0.34, cz, 0.06, 0.2, L, STEEL, 0.75);
    k.box('metal_dark', a.x + s * 0.6, a.y - 0.95, cz, 0.12, 0.08, L, 0x5a625e);
  }
  k.box('glow', a.x, a.y + 0.004, cz, 0.05, 0.02, L, 0x3affa0, 0.9);
  for (let z = from + 2; z < to; z += 4) k.box('metal_dark', a.x, a.y, z, 0.9, 0.05, 0.24, 0x8a928e);
  // außerhalb der Map: Balken auf Stützen, am Ende die Wagenhalle
  for (const s of [-1, 1]) {
    const edge = s < 0 ? z0 : z1;
    k.box('concrete', a.x, a.y - 1.1, edge + (s * MONORAIL_REACH) / 2, 1.1, 1.1, MONORAIL_REACH, 0xe2e5df);
    for (let q = 10; q < MONORAIL_REACH - 4; q += 18) {
      k.box('concrete', a.x, 0, edge + s * q, 1.3, a.y - 1.9, 0.9, 0xd6dad3);
      k.box('concrete', a.x, a.y - 1.9, edge + s * q, 2.3, 0.8, 1.1, 0xe2e5df);
    }
    const hall = edge + s * (MONORAIL_REACH + 21);
    k.box('concrete', a.x, 0, hall, 13, a.y - 1.4, 42, 0xd3d8d2);
    k.box('plaster_white', a.x, a.y - 1.4, hall, 11, 0.4, 41, 0xf2f5f2);
    for (const q of [-1, 1]) k.box('plaster_white', a.x + q * 4.2, a.y - 1, hall, 2.4, 6.4, 40, 0xf2f5f2);
    k.box('plaster_white', a.x, a.y + 4.4, hall, 11.4, 1.3, 41, 0xf2f5f2);
    k.box('plain', a.x, a.y - 1, hall + s * 6, 6, 5.4, 1, 0x0c1210);
    k.box('glow', a.x, a.y + 4.32, edge + s * (MONORAIL_REACH + 0.4), 5.6, 0.09, 0.1, 0x3affa0, 1.6);
    for (const q of [-1, 1]) k.box('gloss', a.x + q * 5.42, a.y + 0.6, hall, 0.06, 2.2, 36, 0x12201c);
  }
};

export const GARDEN_PLACES = { glassdome, basalt, waterfall, algaetower, algaerow, hydrorack, hydrobed, harvester, growlight, planterbig, seedshelf, infodesk, seeddoor, glowcaps, greenwall, monotrain, ...GLASSHOUSE_PLACES, ...ROOM_PLACES };
export const GARDEN_SPANS = { pond, monorail };
/** ohne eigene Kollision (die Karte setzt sie) */
export const GARDEN_HANGING = ['glassdome', 'basalt', 'waterfall', 'pond', 'growlight', 'seeddoor', 'glowcaps', 'greenwall', 'monorail', ...GLASSHOUSE_HANGING, ...ROOM_HANGING] as const;
