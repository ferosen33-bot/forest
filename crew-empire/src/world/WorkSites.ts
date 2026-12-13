// Arbeitsorte für die Jobs aus dem Jobcenter: Betriebshof (Container, Wertstoffmulden, Paketpaletten),
// Angelstege am Strand und der Fischmarkt auf der Promenade. Reine Kulisse + Kollision.
import * as THREE from 'three';
import type { CollisionWorld } from './Collision';

type Sign = (text: string, color: string) => THREE.Material;
type Box = { minX: number; minZ: number; maxX: number; maxZ: number };

let ribTex: THREE.CanvasTexture | null = null;
/** Wellblech: helle und dunkle Streifen (wird mit der Containerfarbe multipliziert) */
function corrugated(): THREE.CanvasTexture {
  if (ribTex) return ribTex;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 8;
  const g = c.getContext('2d')!;
  for (let x = 0; x < 128; x++) {
    const v = 0.72 + 0.28 * Math.sin((x / 128) * Math.PI * 2 * 16);
    const n = Math.round(v * 255);
    g.fillStyle = `rgb(${n},${n},${n})`;
    g.fillRect(x, 0, 1, 8);
  }
  ribTex = new THREE.CanvasTexture(c);
  ribTex.colorSpace = THREE.SRGBColorSpace;
  ribTex.wrapS = THREE.RepeatWrapping;
  return ribTex;
}

let stripeTex: THREE.CanvasTexture | null = null;
/** Markisenstoff: breite Streifen */
function stripes(): THREE.CanvasTexture {
  if (stripeTex) return stripeTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 4;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#f4f1e8' : '#1f7fa8';
    g.fillRect(i * 8, 0, 8, 4);
  }
  stripeTex = new THREE.CanvasTexture(c);
  stripeTex.colorSpace = THREE.SRGBColorSpace;
  return stripeTex;
}

function mesh(g: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = shadow;
  m.receiveShadow = true;
  g.add(m);
  return m;
}

/** Seecontainer (6 × 2,6 × 2,4 m), längs zur x-Achse oder gedreht */
function container(g: THREE.Group, x: number, y: number, z: number, color: string, along: 'x' | 'z'): void {
  const L = 6.06, H = 2.59, W = 2.44;
  const t = corrugated().clone();
  t.needsUpdate = true;
  t.repeat.set(3, 1);
  const side = new THREE.MeshStandardMaterial({ color, map: t, roughness: 0.62, metalness: 0.35 });
  const plain = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.35 });
  const ry = along === 'x' ? 0 : Math.PI / 2;
  const c = new THREE.Group();
  c.position.set(x, y, z);
  c.rotation.y = ry;
  // Seitenwände mit Sicke, Dach und Stirnseiten glatt
  mesh(c, new THREE.BoxGeometry(L, H, W), [plain, plain, plain, plain, side, side] as unknown as THREE.Material, 0, H / 2, 0);
  // Eckpfosten und Rahmen
  const frame = new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.5, metalness: 0.6 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mesh(c, new THREE.BoxGeometry(0.16, H + 0.02, 0.16), frame, sx * (L / 2 - 0.06), H / 2, sz * (W / 2 - 0.06), 0, false);
  for (const sy of [0.08, H - 0.08]) for (const sz of [-1, 1]) mesh(c, new THREE.BoxGeometry(L, 0.14, 0.12), frame, 0, sy, sz * (W / 2 - 0.04), 0, false);
  // Türseite: Verriegelungsstangen
  const bar = new THREE.MeshStandardMaterial({ color: '#9aa1a8', roughness: 0.35, metalness: 0.85 });
  for (const sz of [-0.85, -0.35, 0.35, 0.85]) mesh(c, new THREE.CylinderGeometry(0.025, 0.025, H - 0.3, 6), bar, L / 2 + 0.04, H / 2, sz, 0, false);
  g.add(c);
}

/** offene Wertstoffmulde (Absetzcontainer) mit Schrägen */
function skip(g: THREE.Group, x: number, y: number, z: number, color: string, label: string, sign: Sign): void {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.4 });
  const L = 3.6, W = 1.8, H = 1.3, T = 0.08;
  const s = new THREE.Group();
  s.position.set(x, y, z);
  mesh(s, new THREE.BoxGeometry(L - 0.8, T, W), m, 0, 0.12, 0);
  mesh(s, new THREE.BoxGeometry(L, H, T), m, 0, H / 2 + 0.1, W / 2);
  mesh(s, new THREE.BoxGeometry(L, H, T), m, 0, H / 2 + 0.1, -W / 2);
  for (const sx of [-1, 1]) {
    const end = mesh(s, new THREE.BoxGeometry(T, H * 1.12, W), m, sx * (L / 2 - 0.28), H / 2 + 0.1, 0);
    end.rotation.z = sx * 0.45;
  }
  // Inhalt: Säcke/Kartons
  const fill = new THREE.MeshStandardMaterial({ color: '#4b4f45', roughness: 0.95 });
  mesh(s, new THREE.BoxGeometry(L - 1.2, 0.5, W - 0.25), fill, 0, 0.5, 0, 0, false);
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), sign(label, '#ffffff'));
  lab.position.set(0, 1.05, W / 2 + 0.05);
  s.add(lab);
  g.add(s);
}

/** Palette mit gestapelten Paketen */
function parcels(g: THREE.Group, x: number, y: number, z: number, rnd: () => number): void {
  const wood = new THREE.MeshStandardMaterial({ color: '#a07b4f', roughness: 0.85 });
  const card = new THREE.MeshStandardMaterial({ color: '#b98d5b', roughness: 0.9 });
  const tape = new THREE.MeshStandardMaterial({ color: '#d9c49b', roughness: 0.6 });
  mesh(g, new THREE.BoxGeometry(1.2, 0.14, 1.0), wood, x, y + 0.07, z);
  let h = y + 0.14;
  for (let layer = 0; layer < 3; layer++) {
    const lh = 0.3 + rnd() * 0.15;
    for (const [ox, oz] of [[-0.3, -0.25], [0.3, -0.25], [-0.3, 0.25], [0.3, 0.25]]) {
      if (layer === 2 && rnd() < 0.4) continue;
      const w = 0.52 + rnd() * 0.06, d = 0.44 + rnd() * 0.04;
      mesh(g, new THREE.BoxGeometry(w, lh, d), card, x + ox, h + lh / 2, z + oz, (rnd() - 0.5) * 0.1, false);
      mesh(g, new THREE.BoxGeometry(w + 0.005, 0.012, 0.06), tape, x + ox, h + lh + 0.004, z + oz, 0, false);
    }
    h += lh;
  }
}

/**
 * Betriebshof neben dem Jobcenter: Zaun, Tor mit Schild, Container, Wertstoffmulden, Paketpaletten.
 * Offen zur Straße (z1). Gibt die Kollisionsboxen in die Welt.
 */
export function buildYard(group: THREE.Group, col: CollisionWorld, x0: number, z0: number, x1: number, z1: number, y: number, sign: Sign): void {
  const g = new THREE.Group();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const add = (b: Box) => col.add(b);
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  // Betonboden mit Fahrspur-Markierung
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: '#7d8087', roughness: 0.92 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(cx, y + 0.012, cz);
  floor.receiveShadow = true;
  g.add(floor);
  const paint = new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.7 });
  for (const sx of [-1, 1]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.16, d - 6), paint);
    line.rotation.x = -Math.PI / 2;
    line.position.set(cx + sx * 2.2, y + 0.016, z1 - (d - 6) / 2);
    g.add(line);
  }
  // Maschendrahtzaun: hinten und an den Seiten
  const post = new THREE.MeshStandardMaterial({ color: '#8d959c', roughness: 0.4, metalness: 0.8 });
  const wire = new THREE.MeshStandardMaterial({ color: '#b8c0c6', roughness: 0.5, metalness: 0.6, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });
  const FH = 2.3;
  const fence = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 2.5));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      mesh(g, new THREE.CylinderGeometry(0.045, 0.045, FH, 6), post, ax + (bx - ax) * t, y + FH / 2, az + (bz - az) * t, 0, false);
    }
    const ry = Math.atan2(-(bz - az), bx - ax);
    const net = mesh(g, new THREE.PlaneGeometry(len, FH - 0.1), wire, (ax + bx) / 2, y + FH / 2, (az + bz) / 2, ry, false);
    net.receiveShadow = false;
    mesh(g, new THREE.CylinderGeometry(0.03, 0.03, len, 6).rotateZ(Math.PI / 2), post, (ax + bx) / 2, y + FH, (az + bz) / 2, ry, false);
    add({ minX: Math.min(ax, bx) - 0.08, minZ: Math.min(az, bz) - 0.08, maxX: Math.max(ax, bx) + 0.08, maxZ: Math.max(az, bz) + 0.08 });
  };
  fence(x0, z0, x1, z0);
  fence(x1, z0, x1, z1);
  fence(x0, z0, x0, z1);
  // Torrahmen mit Schild und Schiebetor (offen, zur Seite geschoben)
  const steel = new THREE.MeshStandardMaterial({ color: '#30353c', roughness: 0.45, metalness: 0.7 });
  for (const sx of [x0 + 0.3, x1 - 0.3]) {
    mesh(g, new THREE.BoxGeometry(0.22, 4.4, 0.22), steel, sx, y + 2.2, z1 - 0.2);
    add({ minX: sx - 0.15, minZ: z1 - 0.35, maxX: sx + 0.15, maxZ: z1 - 0.05 });
  }
  mesh(g, new THREE.BoxGeometry(w - 0.4, 0.9, 0.16), steel, cx, y + 4.2, z1 - 0.2);
  const s = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(8, w - 1.2), 0.8), sign('BETRIEBSHOF', '#ffd23f'));
  s.position.set(cx, y + 4.2, z1 - 0.1);
  g.add(s);
  const gate = new THREE.Group();
  gate.position.set(x1 - 0.5, y, z1 - 0.6);
  for (let i = 0; i <= 10; i++) mesh(gate, new THREE.BoxGeometry(0.05, 1.8, 0.05), post, -i * 0.42, 1.0, 0, 0, false);
  for (const gy of [0.15, 1.85]) mesh(gate, new THREE.BoxGeometry(4.3, 0.08, 0.08), post, -2.1, gy, 0, 0, false);
  gate.rotation.y = Math.PI / 2;
  g.add(gate);
  add({ minX: x1 - 0.75, minZ: z1 - 4.9, maxX: x1 - 0.35, maxZ: z1 - 0.5 });
  // Container an der Rückseite, einer gestapelt
  container(g, x0 + 3.6, y, z0 + 1.6, '#b8432f', 'x');
  container(g, x0 + 3.6, y + 2.6, z0 + 1.6, '#2b6cb0', 'x');
  container(g, x1 - 2.0, y, z0 + 4.2, '#2f8f5b', 'z');
  add({ minX: x0 + 0.5, minZ: z0 + 0.3, maxX: x0 + 6.7, maxZ: z0 + 2.9 });
  add({ minX: x1 - 3.3, minZ: z0 + 1.1, maxX: x1 - 0.7, maxZ: z0 + 7.3 });
  // Wertstoffmulden an der linken Seite
  const kinds: [string, string][] = [['#f2c230', 'VERPACKUNG'], ['#2b6cb0', 'PAPIER'], ['#2f9e44', 'GLAS']];
  kinds.forEach(([c, l], i) => {
    const zz = z0 + 5.6 + i * 2.6;
    skip(g, x0 + 2.2, y, zz, c, l, sign);
    add({ minX: x0 + 0.3, minZ: zz - 1.0, maxX: x0 + 4.1, maxZ: zz + 1.0 });
  });
  // Paketpaletten vor dem Container rechts
  for (let i = 0; i < 3; i++) {
    const px = x1 - 2.0, pz = z0 + 9.0 + i * 1.4;
    if (pz > z1 - 5) break;
    parcels(g, px, y, pz, rnd);
    add({ minX: px - 0.65, minZ: pz - 0.55, maxX: px + 0.65, maxZ: pz + 0.55 });
  }
  group.add(g);
}

/** Angelsteg: Planken auf Pfählen, Eimer, Rutenhalter und Schild. Deckhöhe = JETTY_Y. */
export const JETTY_Y = 0.2;
export const JETTY = { from: -5, to: 6, half: 1.1 };

export function buildJetty(group: THREE.Group, shore: number, z: number, sign: Sign): void {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#8a6a48', roughness: 0.88 });
  const dark = new THREE.MeshStandardMaterial({ color: '#5b4632', roughness: 0.9 });
  const x0 = shore + JETTY.from, x1 = shore + JETTY.to;
  for (let x = x0 + 0.1; x < x1; x += 0.32) mesh(g, new THREE.BoxGeometry(0.28, 0.06, JETTY.half * 2), wood, x + 0.14, JETTY_Y - 0.03, z, 0, false);
  for (const sz of [-1, 1]) mesh(g, new THREE.BoxGeometry(x1 - x0, 0.14, 0.1), dark, (x0 + x1) / 2, JETTY_Y - 0.13, z + sz * (JETTY.half - 0.05), 0, false);
  for (let x = x0 + 1; x <= x1; x += 2.5) for (const sz of [-1, 1]) mesh(g, new THREE.CylinderGeometry(0.09, 0.1, 1.6, 8), dark, x, JETTY_Y - 0.8, z + sz * (JETTY.half - 0.05), 0, false);
  // Geländer am Ende
  for (const sz of [-1, 1]) mesh(g, new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), dark, x1 - 0.1, JETTY_Y + 0.45, z + sz * (JETTY.half - 0.1), 0, false);
  mesh(g, new THREE.BoxGeometry(0.06, 0.06, JETTY.half * 2 - 0.2), dark, x1 - 0.1, JETTY_Y + 0.9, z, 0, false);
  // Eimer + Rutenhalter
  const bucket = new THREE.MeshStandardMaterial({ color: '#2f7fd1', roughness: 0.5 });
  mesh(g, new THREE.CylinderGeometry(0.17, 0.13, 0.32, 14, 1, true), bucket, x1 - 1.2, JETTY_Y + 0.16, z + 0.7);
  const holder = new THREE.MeshStandardMaterial({ color: '#c9ccd1', metalness: 0.8, roughness: 0.3 });
  mesh(g, new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), holder, x1 - 0.4, JETTY_Y + 0.25, z - 0.8, 0, false);
  // Schild am Anfang
  const pole = mesh(g, new THREE.BoxGeometry(0.1, 2.2, 0.1), dark, x0 + 0.2, 1.1, z + JETTY.half + 0.2, 0, false);
  pole.castShadow = true;
  const s = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.45), sign('ANGELPLATZ', '#5ce1ff'));
  s.position.set(x0 + 0.2, 2.1, z + JETTY.half + 0.27);
  s.rotation.y = -Math.PI / 2;
  g.add(s);
  group.add(g);
}

/** Fischmarkt-Stand: Theke mit Eis und Fischen, gestreifte Markise, Schild. Theke zeigt nach Westen (Promenade). */
export function buildFishMarket(group: THREE.Group, col: CollisionWorld, x: number, z: number, sign: Sign): void {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#e8e2d2', roughness: 0.7 });
  const trim = new THREE.MeshStandardMaterial({ color: '#1f7fa8', roughness: 0.5 });
  // Theke
  mesh(g, new THREE.BoxGeometry(1.0, 1.0, 4.2), wood, x, 0.5, z);
  mesh(g, new THREE.BoxGeometry(1.1, 0.08, 4.3), trim, x, 1.02, z);
  // Eis + Fische
  const ice = new THREE.MeshStandardMaterial({ color: '#e9f6ff', roughness: 0.25, metalness: 0.05 });
  mesh(g, new THREE.BoxGeometry(0.8, 0.1, 3.9), ice, x - 0.05, 1.1, z, 0, false);
  const fishM = [new THREE.MeshStandardMaterial({ color: '#9fb4c4', roughness: 0.3, metalness: 0.6 }), new THREE.MeshStandardMaterial({ color: '#d9776a', roughness: 0.35, metalness: 0.4 })];
  for (let i = 0; i < 9; i++) {
    const f = mesh(g, new THREE.SphereGeometry(0.1, 10, 6).scale(2.6, 0.55, 1), fishM[i % 3 === 0 ? 1 : 0], x - 0.2 + (i % 2) * 0.3, 1.18, z - 1.7 + i * 0.42, 0.3 + (i % 3) * 0.2, false);
    f.castShadow = false;
  }
  // Rückwand, Pfosten, Markise
  mesh(g, new THREE.BoxGeometry(0.12, 2.4, 4.2), wood, x + 1.6, 1.2, z);
  for (const sz of [-2.05, 2.05]) for (const sx of [-0.45, 1.6]) mesh(g, new THREE.BoxGeometry(0.1, 2.7, 0.1), trim, x + sx, 1.35, z + sz);
  const awn = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.6), new THREE.MeshStandardMaterial({ map: stripes(), roughness: 0.8, side: THREE.DoubleSide }));
  awn.rotation.set(-Math.PI / 2 + 0.28, Math.PI / 2, 0, 'YXZ');
  awn.position.set(x + 0.4, 2.85, z);
  awn.castShadow = true;
  g.add(awn);
  const s = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.75), sign('FISCHMARKT', '#5ce1ff'));
  s.position.set(x + 1.53, 2.15, z);
  s.rotation.y = -Math.PI / 2;
  g.add(s);
  // Kühlbox und Kisten daneben
  const box = new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.5 });
  mesh(g, new THREE.BoxGeometry(0.7, 0.5, 0.5), box, x + 0.8, 0.25, z + 2.7);
  const crate = new THREE.MeshStandardMaterial({ color: '#2f6f9f', roughness: 0.7 });
  mesh(g, new THREE.BoxGeometry(0.6, 0.3, 0.45), crate, x + 0.8, 0.15, z - 2.7);
  mesh(g, new THREE.BoxGeometry(0.6, 0.3, 0.45), crate, x + 0.8, 0.45, z - 2.7, 0.2);
  col.add({ minX: x - 0.55, minZ: z - 2.2, maxX: x + 1.7, maxZ: z + 2.2 });
  col.add({ minX: x + 0.4, minZ: z + 2.4, maxX: x + 1.2, maxZ: z + 3.0 });
  col.add({ minX: x + 0.45, minZ: z - 3.0, maxX: x + 1.15, maxZ: z - 2.4 });
  group.add(g);
}
