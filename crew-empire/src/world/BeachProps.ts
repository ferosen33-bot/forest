// Strandausstattung mit echten Details: Sonnenschirme mit Stoffbahnen, Streben und Volant,
// Liegen mit Alurahmen und Holzlatten, Auflagen, Handtücher, Taschen, Kühlboxen,
// Rettungstürme mit Geländer, Rampe, Fenstern und Rettungsring, Beachvolleyball-Felder.
// Alles wird zu wenigen Geometrien zusammengefasst (instanziert) → wenige Draw Calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Random } from '../core/Random';
import { canvasTexture, instanced, mergePlain, mergeTinted, placeYaw } from './MeshKit';
import { ATMOS, atmosUniforms } from './Atmosphere';

/** Schirmstoff flattert zwischen den Streben – im Sturm kräftig */
function flutter(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  mat.onBeforeCompile = (sh) => {
    atmosUniforms(sh, mat);
    sh.uniforms.uWind = ATMOS.wind;
    sh.uniforms.uWTime = ATMOS.time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uWind; uniform float uWTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        float rr = length(transformed.xz) / 1.65;
        vec3 ip = vec3(0.0);
        #ifdef USE_INSTANCING
          ip = instanceMatrix[3].xyz;
        #endif
        float ph = ip.x * 0.5 + ip.z * 0.3;
        float ang = atan(transformed.z, transformed.x);
        float ws = uWind.z;
        transformed.y += sin(uWTime * (4.0 + ws * 9.0) + ang * 4.0 + ph) * rr * rr * (0.006 + ws * 0.07);
      }`);
  };
  mat.customProgramCacheKey = () => 'parasol-flutter';
  return mat;
}

export interface Umbrella { m: THREE.Matrix4; c: THREE.Color }

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Gewölbte Schirmbahn zwischen zwei Streben (Stoff hängt leicht durch, Rand zieht sich ein) */
function panel(a0: number, a1: number, R: number, apex: number, rim: number, lite: boolean): THREE.BufferGeometry {
  const NR = lite ? 3 : 5, NA = lite ? 3 : 5;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= NR; i++) {
    const t = i / NR;
    for (let j = 0; j <= NA; j++) {
      const u = j / NA;
      const a = a0 + (a1 - a0) * u;
      const between = Math.sin(Math.PI * u);
      const r = R * t * (1 - 0.05 * between * t);
      const y = apex - (apex - rim) * Math.pow(t, 1.35) - 0.05 * between * Math.sin(Math.PI * t);
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
  }
  for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) {
    const a = i * (NA + 1) + j, b = a + 1, c = a + NA + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  // Volant: kurzer Stoffstreifen am Rand mit zwei Bögen pro Bahn
  const base = pos.length / 3;
  const NV = lite ? 4 : 10;
  for (let j = 0; j <= NV; j++) {
    const u = j / NV;
    const a = a0 + (a1 - a0) * u;
    const r = R * (1 - 0.05 * Math.sin(Math.PI * u));
    const yTop = rim - 0.05 * Math.sin(Math.PI * u) * 0;
    const scallop = 0.1 + 0.06 * Math.abs(Math.sin(u * Math.PI * 2));
    pos.push(Math.cos(a) * r, yTop, Math.sin(a) * r);
    pos.push(Math.cos(a) * r * 1.005, yTop - scallop, Math.sin(a) * r * 1.005);
  }
  for (let j = 0; j < NV; j++) {
    const a = base + j * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, c, b, c, d, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function parasolParts(lite: boolean): { colored: THREE.BufferGeometry; white: THREE.BufferGeometry; frame: THREE.BufferGeometry; wood: THREE.BufferGeometry } {
  const R = 1.65, apex = 2.55, rim = 2.08, N = 8;
  const colored: THREE.BufferGeometry[] = [];
  const white: THREE.BufferGeometry[] = [];
  const ribs: THREE.BufferGeometry[] = [];
  for (let k = 0; k < N; k++) {
    const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
    (k % 2 === 0 ? colored : white).push(panel(a0, a1, R, apex, rim, lite));
    // Strebe unter dem Stoff
    const end = new THREE.Vector3(Math.cos(a0) * R * 0.98, rim - 0.02, Math.sin(a0) * R * 0.98);
    const start = new THREE.Vector3(0, apex - 0.04, 0);
    const mid = start.clone().lerp(end, 0.5);
    const len = start.distanceTo(end);
    const rib = new THREE.CylinderGeometry(0.008, 0.008, len, 4);
    rib.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(start).normalize()));
    rib.translate(mid.x, mid.y - 0.015, mid.z);
    ribs.push(rib);
    if (!lite) {
      // Stütze vom Läufer zur Strebe
      const s0 = new THREE.Vector3(0, 1.85, 0);
      const s1 = start.clone().lerp(end, 0.45).setY(start.clone().lerp(end, 0.45).y - 0.03);
      const sm = s0.clone().lerp(s1, 0.5);
      const st = new THREE.CylinderGeometry(0.006, 0.006, s0.distanceTo(s1), 4);
      st.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), s1.clone().sub(s0).normalize()));
      st.translate(sm.x, sm.y, sm.z);
      ribs.push(st);
      // Endkappe
      ribs.push(new THREE.SphereGeometry(0.018, 5, 4).translate(end.x, end.y - 0.02, end.z));
    }
  }
  const frame = mergePlain([
    ...ribs,
    new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8).translate(0, 1.85, 0),   // Läufer
    new THREE.CylinderGeometry(0.03, 0.03, 0.06, 8).translate(0, 1.4, 0),      // Gelenk
    new THREE.SphereGeometry(0.045, 8, 6).translate(0, apex + 0.04, 0),          // Spitze
    new THREE.CylinderGeometry(0.012, 0.03, 0.12, 8).translate(0, apex + 0.1, 0),
  ]);
  const wood = mergePlain([
    new THREE.CylinderGeometry(0.024, 0.028, apex, 8).translate(0, apex / 2, 0),
    // im Sand: kleiner Hügel um den Mast
    new THREE.CylinderGeometry(0.06, 0.22, 0.06, 10).translate(0, 0.03, 0),
  ]);
  return { colored: mergeGeometries(colored)!, white: mergeGeometries(white)!, frame, wood };
}

/** Liege mit Alurahmen, Holzlatten und hochgestellter Rückenlehne (Rücken bei -z) */
function loungerParts(lite: boolean): { frame: THREE.BufferGeometry; slats: THREE.BufferGeometry; cushion: THREE.BufferGeometry } {
  const W = 0.66, y = 0.34;
  const frame: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    frame.push(box(0.035, 0.05, 1.95, sx * W / 2, y, 0));
    for (const z of [-0.85, 0.85]) frame.push(box(0.035, y, 0.035, sx * W / 2, y / 2, z));
    // Rad am Fußende
    frame.push(new THREE.CylinderGeometry(0.07, 0.07, 0.03, 10).rotateZ(Math.PI / 2).translate(sx * (W / 2 + 0.03), 0.07, 0.92));
  }
  frame.push(box(W, 0.03, 0.035, 0, y - 0.04, -0.85), box(W, 0.03, 0.035, 0, y - 0.04, 0.85));
  const slats: THREE.BufferGeometry[] = [];
  const step = lite ? 0.2 : 0.1, sl = lite ? 0.17 : 0.075;
  for (let z = -0.28; z < 0.95; z += step) slats.push(box(W - 0.02, 0.022, sl, 0, y + 0.035, z));
  // Rückenlehne: Rahmen + Latten, um das Gelenk bei z=-0.33 hochgeklappt
  const back: THREE.BufferGeometry[] = [];
  for (let z = -0.95; z < -0.34; z += step) back.push(box(W - 0.02, 0.022, sl, 0, 0, z + 0.33));
  const backFrame: THREE.BufferGeometry[] = [box(0.035, 0.04, 0.66, -W / 2, -0.01, -0.33), box(0.035, 0.04, 0.66, W / 2, -0.01, -0.33)];
  const hinge = (g: THREE.BufferGeometry) => g.rotateX(0.75).translate(0, y + 0.035, -0.33);
  back.forEach(hinge);
  backFrame.forEach(hinge);
  // Stütze unter der Lehne
  frame.push(...backFrame, new THREE.BoxGeometry(0.03, 0.03, 0.42).rotateX(-0.6).translate(0, y + 0.1, -0.55));
  const cushion: THREE.BufferGeometry[] = [];
  const pad = (len: number) => new THREE.BoxGeometry(W - 0.06, 0.06, len, 1, 1, 4);
  cushion.push(pad(1.22).translate(0, y + 0.075, 0.32));
  cushion.push(hinge(pad(0.6).translate(0, 0.04, -0.31)));
  return { frame: mergePlain(frame), slats: mergePlain([...slats, ...back]), cushion: mergePlain(cushion) };
}

/** Handtuch-Atlas: 4 Muster nebeneinander */
function towelTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 256, (g) => {
    const designs: [string, string, string][] = [
      ['#ff6f91', '#ffffff', '#ffc75f'], ['#2ec4b6', '#f7fff7', '#1a535c'], ['#ffbf69', '#ff9f1c', '#ffffff'], ['#4361ee', '#ffffff', '#f72585'],
    ];
    designs.forEach(([a, b, c], k) => {
      const x0 = k * 128;
      for (let y = 0; y < 256; y += 16) {
        const band = Math.floor(y / 16) % 4;
        g.fillStyle = band === 0 ? a : band === 1 ? b : band === 2 ? a : c;
        g.fillRect(x0, y, 128, 16);
      }
      // Fransen und Webstruktur
      g.fillStyle = 'rgba(255,255,255,0.6)';
      for (let x = x0; x < x0 + 128; x += 4) { g.fillRect(x, 0, 2, 5); g.fillRect(x, 251, 2, 5); }
      g.fillStyle = 'rgba(0,0,0,0.05)';
      for (let y = 0; y < 256; y += 2) g.fillRect(x0, y, 128, 1);
    });
  });
}

/** Rettungsturm: Pfähle mit Kreuzverstrebung, Plattform mit Geländer, Hütte mit Fenstern, Rampe, Fahne */
function towerParts(): { wood: THREE.BufferGeometry; paint: THREE.BufferGeometry; glass: THREE.BufferGeometry; roof: THREE.BufferGeometry; red: THREE.BufferGeometry } {
  const wood: THREE.BufferGeometry[] = [];
  const legH = 2.3;
  for (const [x, z] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) wood.push(box(0.16, legH, 0.16, x, legH / 2, z));
  // Kreuzverstrebung auf allen vier Seiten
  const brace = (ax: number, az: number, bx: number, bz: number) => {
    const a = new THREE.Vector3(ax, 0.3, az), b = new THREE.Vector3(bx, legH - 0.2, bz);
    const g = new THREE.BoxGeometry(0.06, a.distanceTo(b), 0.08);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    const m = a.clone().lerp(b, 0.5);
    wood.push(g.translate(m.x, m.y, m.z));
  };
  brace(-1.1, -1.1, 1.1, -1.1); brace(1.1, -1.1, -1.1, -1.1);
  brace(-1.1, 1.1, 1.1, 1.1); brace(1.1, 1.1, -1.1, 1.1);
  brace(1.1, -1.1, 1.1, 1.1); brace(1.1, 1.1, 1.1, -1.1);
  // Plattform aus Dielen, größer als die Hütte (Umgang)
  for (let x = -1.7; x <= 1.7; x += 0.17) wood.push(box(0.15, 0.06, 3.4, x, legH + 0.03, 0));
  // Geländer am Umgang (vorne zum Meer und an den Seiten)
  const rail = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(x1 - x0, z1 - z0);
    for (const yy of [legH + 0.55, legH + 0.95]) {
      const g = new THREE.BoxGeometry(0.05, 0.05, len).rotateY(yaw).translate((x0 + x1) / 2, yy, (z0 + z1) / 2);
      wood.push(g);
    }
    const n = Math.max(2, Math.round(len / 0.55));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      wood.push(box(0.05, 0.95, 0.05, x0 + (x1 - x0) * t, legH + 0.5, z0 + (z1 - z0) * t));
    }
  };
  rail(1.68, -1.68, 1.68, 1.68);
  rail(-1.68, 1.68, 1.68, 1.68);
  rail(-1.68, -1.68, 1.68, -1.68);
  // Rampe zur Rückseite mit Querleisten und Handlauf
  const ramp: THREE.BufferGeometry[] = [];
  ramp.push(box(0.9, 0.06, 3.6, 0, 0, 0));
  for (let z = -1.7; z < 1.7; z += 0.3) ramp.push(box(0.9, 0.04, 0.04, 0, 0.05, z));
  for (const sx of [-1, 1]) {
    ramp.push(box(0.04, 0.04, 3.6, sx * 0.45, 0.85, 0));
    for (const z of [-1.6, 0, 1.6]) ramp.push(box(0.04, 0.85, 0.04, sx * 0.45, 0.43, z));
  }
  const tilt = 0.62;
  // zur Landseite (-x), mittig vor der Tür
  for (const g of ramp) wood.push(g.rotateX(-tilt).translate(0, legH / 2 + 0.02, -1.7 - Math.cos(tilt) * 1.8 + 0.25).rotateY(Math.PI / 2).translate(0, 0, 0.8));

  // Hütte: Wände mit Fensteröffnungen (Fensterband vorne und an den Seiten)
  const paint: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const hw = 1.25, y0 = legH + 0.06, hh = 1.9;
  const wallWithWindow = (axis: 'x' | 'z', sign: number, door: boolean) => {
    const thick = 0.08;
    const off = sign * hw;
    const put = (w: number, h: number, u: number, v: number) => {
      const g = axis === 'x' ? box(thick, h, w, off, y0 + v, u) : box(w, h, thick, u, y0 + v, off);
      paint.push(g);
    };
    put(hw * 2, 0.9, 0, 0.45);            // Brüstung
    put(hw * 2, 0.35, 0, hh - 0.175);     // Sturz
    if (door) {
      put(hw * 2 - 0.9, 0.65, -0.45, 1.225);
      glass.push(axis === 'x' ? box(0.02, 0.6, 0.8, off, y0 + 1.22, hw - 0.5) : box(0.8, 0.6, 0.02, hw - 0.5, y0 + 1.22, off));
    } else {
      for (const u of [-hw + 0.04, 0, hw - 0.04]) put(0.08, 0.65, u, 1.225); // Fensterpfosten
      glass.push(axis === 'x' ? box(0.02, 0.62, hw * 2 - 0.1, off, y0 + 1.22, 0) : box(hw * 2 - 0.1, 0.62, 0.02, 0, y0 + 1.22, off));
    }
  };
  wallWithWindow('x', 1, false);   // zum Meer (+x lokal)
  wallWithWindow('z', 1, false);
  wallWithWindow('z', -1, false);
  wallWithWindow('x', -1, true);   // Rückseite mit Tür
  // Holzverschalung: waagerechte Fugen als dünne Leisten
  for (let v = 0.12; v < 0.9; v += 0.15) {
    for (const s of [-1, 1]) {
      paint.push(box(0.012, 0.015, hw * 2, s * (hw + 0.045), y0 + v, 0));
      paint.push(box(hw * 2, 0.015, 0.012, 0, y0 + v, s * (hw + 0.045)));
    }
  }
  // Dach: flaches Walmdach mit Überstand, weißes Dach + Ortgang
  const roof = mergePlain([
    new THREE.ConeGeometry(2.35, 0.7, 4, 1).rotateY(Math.PI / 4).translate(0, y0 + hh + 0.35, 0),
    box(3.3, 0.08, 3.3, 0, y0 + hh + 0.02, 0),
  ]);
  // Fahnenmast + Fahne, Rettungsring an der Front, Schild
  const red: THREE.BufferGeometry[] = [];
  wood.push(new THREE.CylinderGeometry(0.025, 0.03, 2.2, 6).translate(1.55, y0 + hh + 0.9, 1.55));
  red.push(box(0.02, 0.45, 0.7, 1.55, y0 + hh + 1.75, 1.92).rotateY(0));
  red.push(new THREE.TorusGeometry(0.28, 0.07, 6, 16).rotateY(Math.PI / 2).translate(hw + 0.13, y0 + 0.5, -0.65));
  red.push(box(0.03, 0.35, 1.1, hw + 0.1, y0 + hh - 0.6, 0.5));
  return { wood: mergePlain(wood), paint: mergePlain(paint), glass: mergePlain(glass), roof, red: mergePlain(red) };
}

export class BeachProps {
  readonly towers: { x: number; z: number; color: THREE.Color }[] = [];
  /** Volleyballfelder (Mitte, Größe 8 × 16 m entlang z) */
  readonly courts: { x: number; z: number }[] = [];

  /** Liegt ein Punkt auf einem Volleyballfeld (inkl. Rand)? */
  onCourt(x: number, z: number): boolean {
    return this.courts.some((c) => Math.abs(x - c.x) < 6.5 && Math.abs(z - c.z) < 11);
  }

  build(group: THREE.Object3D, umbrellas: Umbrella[], loungers: THREE.Matrix4[], lite: boolean, addCollision: (b: { minX: number; minZ: number; maxX: number; maxZ: number }) => void): void {
    const rng = new Random(808);
    // --- Sonnenschirme
    if (umbrellas.length) {
      const p = parasolParts(lite);
      const fabric = flutter(new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }));
      const mats = umbrellas.map((u) => u.m);
      const im = instanced(group, p.colored, fabric, mats, !lite, false, 'parasol-color');
      umbrellas.forEach((u, i) => im.setColorAt(i, u.c));
      instanced(group, p.white, flutter(new THREE.MeshStandardMaterial({ color: '#f6f1e6', roughness: 0.85, side: THREE.DoubleSide })), mats, !lite, false, 'parasol-white');
      instanced(group, p.frame, new THREE.MeshStandardMaterial({ color: '#e8e8e8', roughness: 0.35, metalness: 0.7 }), mats, false, false, 'parasol-frame');
      instanced(group, p.wood, new THREE.MeshStandardMaterial({ color: '#b08a5c', roughness: 0.7 }), mats, false, true, 'parasol-pole');
    }
    // --- Liegen (ein Teil mit Auflage)
    if (loungers.length) {
      const l = loungerParts(lite);
      instanced(group, l.frame, new THREE.MeshStandardMaterial({ color: '#f2f2ef', roughness: 0.35, metalness: 0.6 }), loungers, !lite, false, 'lounger-frame');
      instanced(group, l.slats, new THREE.MeshStandardMaterial({ color: '#b78a5a', roughness: 0.75 }), loungers, !lite, true, 'lounger-slats');
      const withPad = loungers.filter(() => rng.chance(0.55));
      const pads = instanced(group, l.cushion, new THREE.MeshStandardMaterial({ roughness: 0.9 }), withPad, false, true, 'lounger-cushion');
      const padColors = ['#f4f1ea', '#2ec4b6', '#ff8fab', '#1d3557', '#ffd166'];
      withPad.forEach((_, i) => pads.setColorAt(i, new THREE.Color(rng.pick(padColors))));
    }
    // --- Handtücher, Taschen, Kühlboxen neben den Schirmen (eine Geometrie, ein Draw Call je Material)
    const towelGeo: THREE.BufferGeometry[] = [];
    const bagParts: [THREE.BufferGeometry, string][] = [];
    for (const u of umbrellas) {
      if (!rng.chance(0.55)) continue;
      const p = new THREE.Vector3().setFromMatrixPosition(u.m);
      const n = rng.chance(0.4) ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const g = new THREE.PlaneGeometry(0.9, 1.75, 1, 1).rotateX(-Math.PI / 2);
        const d = rng.int(0, 3);
        const uv = g.getAttribute('uv') as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setX(i, (d + uv.getX(i)) / 4);
        g.rotateY(rng.range(-0.5, 0.5) + Math.PI / 2).translate(p.x - 1.4 + rng.range(-0.3, 0.3), 0.012 + k * 0.002, p.z + (k ? 1.1 : -0.2) + rng.range(-0.3, 0.3));
        towelGeo.push(g);
      }
      if (rng.chance(0.5)) {
        // Strandtasche (Korb mit Henkeln) oder Kühlbox
        const bx = p.x - 0.6 + rng.range(-0.3, 0.3), bz = p.z + rng.range(-1.2, 1.2), yaw = rng.range(0, Math.PI);
        if (rng.chance(0.5)) {
          const body = new THREE.CylinderGeometry(0.2, 0.17, 0.34, 10).scale(1.4, 1, 0.6).rotateY(yaw).translate(bx, 0.17, bz);
          const handle = new THREE.TorusGeometry(0.14, 0.012, 4, 10, Math.PI).rotateY(yaw).translate(bx, 0.33, bz);
          bagParts.push([body, rng.pick(['#d9b77e', '#e9c46a', '#2a9d8f'])], [handle, '#6b4f2e']);
        } else {
          const body = box(0.55, 0.32, 0.36, 0, 0.16, 0).rotateY(yaw).translate(bx, 0, bz);
          const lid = box(0.57, 0.07, 0.38, 0, 0.355, 0).rotateY(yaw).translate(bx, 0, bz);
          bagParts.push([body, rng.pick(['#e63946', '#1d70b8', '#f4a261'])], [lid, '#f5f5f5']);
        }
      }
    }
    if (towelGeo.length) {
      const m = new THREE.Mesh(mergeGeometries(towelGeo)!, new THREE.MeshStandardMaterial({ map: towelTexture(), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1 }));
      m.receiveShadow = true;
      m.name = 'towels';
      group.add(m);
    }
    if (bagParts.length) {
      const m = new THREE.Mesh(mergeTinted(bagParts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
      m.castShadow = !lite;
      m.name = 'beach-bags';
      group.add(m);
    }

    // --- Rettungstürme
    if (this.towers.length) {
      const t = towerParts();
      const mats = this.towers.map((tw) => placeYaw(tw.x, 0, tw.z, 0));
      instanced(group, t.wood, new THREE.MeshStandardMaterial({ color: '#ddd0b8', roughness: 0.85 }), mats, true, true, 'tower-wood');
      const paint = instanced(group, t.paint, new THREE.MeshStandardMaterial({ roughness: 0.6 }), mats, true, true, 'tower-paint');
      this.towers.forEach((tw, i) => paint.setColorAt(i, tw.color));
      instanced(group, t.glass, new THREE.MeshStandardMaterial({ color: '#3a5563', roughness: 0.06, metalness: 0.3, envMapIntensity: 1.8 }), mats, false, false, 'tower-glass');
      instanced(group, t.roof, new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.5 }), mats, true, false, 'tower-roof');
      instanced(group, t.red, new THREE.MeshStandardMaterial({ color: '#e8452c', roughness: 0.6 }), mats, false, false, 'tower-red');
      for (const tw of this.towers) addCollision({ minX: tw.x - 1.3, minZ: tw.z - 1.3, maxX: tw.x + 1.3, maxZ: tw.z + 1.3 });
    }

    // --- Beachvolleyball: Pfosten, Netz mit Maschen, Spielfeldbänder
    if (this.courts.length) {
      // feine Maschen (10 cm), halbtransparent: aus der Ferne wird das Netz zu einem zarten Schleier
      const net = canvasTexture(512, 64, (g) => {
        g.clearRect(0, 0, 512, 64);
        g.strokeStyle = 'rgba(30,30,30,0.9)';
        g.lineWidth = 1.2;
        for (let x = 0; x <= 512; x += 5.5) { g.beginPath(); g.moveTo(x, 6); g.lineTo(x, 58); g.stroke(); }
        for (let y = 6; y <= 58; y += 5.5) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
        g.fillStyle = '#f2f2f2';
        g.fillRect(0, 0, 512, 6);
        g.fillStyle = '#1f6fd1';
        g.fillRect(0, 58, 512, 6);
      });
      const netMat = new THREE.MeshStandardMaterial({ map: net, transparent: true, alphaTest: 0.03, depthWrite: false, side: THREE.DoubleSide, roughness: 0.9 });
      const postMat = new THREE.MeshStandardMaterial({ color: '#e0e0dc', roughness: 0.4, metalness: 0.5 });
      const lineMat = new THREE.MeshStandardMaterial({ color: '#1f6fd1', roughness: 0.7 });
      for (const c of this.courts) {
        // Netz quer zur Strandrichtung (über die Breite des Felds, entlang x)
        const posts = [c.x - 4.6, c.x + 4.6];
        for (const px of posts) {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 10), postMat);
          p.position.set(px, 1.3, c.z);
          p.castShadow = !lite;
          group.add(p);
          addCollision({ minX: px - 0.1, minZ: c.z - 0.1, maxX: px + 0.1, maxZ: c.z + 0.1 });
          // Abspannseil
          const a = new THREE.Vector3(px, 2.5, c.z), b = new THREE.Vector3(px + Math.sign(px - c.x) * 1.3, 0, c.z);
          const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, a.distanceTo(b), 4), postMat);
          rope.position.copy(a).lerp(b, 0.5);
          rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
          group.add(rope);
        }
        const n = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 1.0), netMat);
        n.position.set(c.x, 2.0, c.z);
        group.add(n);
        // Begrenzungsbänder 8 × 16 m
        const bands = mergePlain([
          box(8, 0.02, 0.05, c.x, 0.01, c.z - 8), box(8, 0.02, 0.05, c.x, 0.01, c.z + 8),
          box(0.05, 0.02, 16, c.x - 4, 0.01, c.z), box(0.05, 0.02, 16, c.x + 4, 0.01, c.z),
        ]);
        const bm = new THREE.Mesh(bands, lineMat);
        bm.receiveShadow = true;
        group.add(bm);
        // Ball im Sand
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), new THREE.MeshStandardMaterial({ color: '#ffd23f', roughness: 0.5 }));
        ball.position.set(c.x + rng.range(-3, 3), 0.11, c.z + rng.range(2, 6));
        ball.castShadow = true;
        group.add(ball);
      }
    }
  }
}
