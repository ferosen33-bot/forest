// Tauben und Möwen: kleine Tauben-Schwärme picken neben Bänken und Cafés und flattern auf, wenn jemand
// zu nahe kommt oder es knallt; Möwen kreisen über Strand und Hafen. Tauben mit Hals-Schiller, Flügelbinden und roten Füßen, Möwen mit geknickten zweiteiligen Flügeln; alles instanziert.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HangSpot } from './City';

interface Pigeon {
  x: number; y: number; z: number; yaw: number;
  /** 0 = am Boden, >0 = fliegt (Sekunden) */
  fly: number;
  vx: number; vy: number; vz: number;
  peck: number;
  step: number;
}

interface Flock { birds: Pigeon[]; home: { x: number; z: number; y: number }; alive: boolean }

const FLOCKS = 4;
const PER = 6;
const GULLS = 7;

/** Teil mit fester Farbe (Vertex-Farbe; die Instanzfarbe tönt das ganze Tier) */
function part(g: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

const sph = (r: number, sx: number, sy: number, sz: number, x: number, y: number, z: number) => new THREE.SphereGeometry(r, 10, 7).scale(sx, sy, sz).translate(x, y, z);

/** Taube (z nach vorn): grauer Körper, schillernder Hals, zwei dunkle Flügelbinden, roter Fuß, dunkle Schwanzbinde */
function pigeonBody(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    part(sph(0.1, 0.92, 0.74, 1.75, 0, 0.12, -0.01), '#8e939c'),
    part(sph(0.068, 1, 1.1, 0.9, 0, 0.165, 0.085), '#5d7f70'), // Hals grün schillernd
    part(sph(0.07, 1.05, 0.8, 0.8, 0, 0.13, 0.1), '#8b7f92'), // Brust violett-grau
    part(sph(0.046, 1, 1, 1.1, 0, 0.222, 0.135), '#6d717b'),
    part(new THREE.ConeGeometry(0.011, 0.04, 6).rotateX(Math.PI / 2).translate(0, 0.215, 0.192), '#35302f'),
    part(sph(0.012, 1.2, 0.8, 1, 0, 0.228, 0.172), '#e6e1d8'), // Nasenhaut
    part(sph(0.009, 1, 1, 1, 0.036, 0.232, 0.15), '#e8801c'),
    part(sph(0.009, 1, 1, 1, -0.036, 0.232, 0.15), '#e8801c'),
    // gefaltete Flügel an den Seiten, heller, mit zwei dunklen Binden
    part(sph(0.07, 0.45, 0.6, 1.5, 0.07, 0.14, -0.03), '#a4a9b2'),
    part(sph(0.07, 0.45, 0.6, 1.5, -0.07, 0.14, -0.03), '#a4a9b2'),
    part(new THREE.BoxGeometry(0.008, 0.035, 0.012).translate(0.1, 0.145, -0.005), '#24262a'),
    part(new THREE.BoxGeometry(0.008, 0.035, 0.012).translate(0.1, 0.145, -0.04), '#24262a'),
    part(new THREE.BoxGeometry(0.008, 0.035, 0.012).translate(-0.1, 0.145, -0.005), '#24262a'),
    part(new THREE.BoxGeometry(0.008, 0.035, 0.012).translate(-0.1, 0.145, -0.04), '#24262a'),
    // Schwanz mit dunkler Endbinde
    part(new THREE.BoxGeometry(0.085, 0.014, 0.12).rotateX(-0.25).translate(0, 0.125, -0.185), '#727782'),
    part(new THREE.BoxGeometry(0.087, 0.016, 0.03).rotateX(-0.25).translate(0, 0.139, -0.24), '#2b2d32'),
    // Beine und Zehen
    part(new THREE.CylinderGeometry(0.007, 0.006, 0.06, 5).translate(0.03, 0.03, 0.01), '#c4474a'),
    part(new THREE.CylinderGeometry(0.007, 0.006, 0.06, 5).translate(-0.03, 0.03, 0.01), '#c4474a'),
    part(new THREE.BoxGeometry(0.03, 0.006, 0.04).translate(0.03, 0.003, 0.025), '#b23f42'),
    part(new THREE.BoxGeometry(0.03, 0.006, 0.04).translate(-0.03, 0.003, 0.025), '#b23f42'),
  ];
  return mergeGeometries(parts)!;
}

/** ausgebreiteter Taubenflügel ab der Schulter (Seite `s` = ±1), mit dunkler Spitze */
function pigeonWing(s: number): THREE.BufferGeometry {
  return mergeGeometries([
    part(new THREE.BoxGeometry(0.2, 0.01, 0.13).translate(s * 0.1, 0, -0.01), '#9aa0a9'),
    part(new THREE.BoxGeometry(0.02, 0.012, 0.11).translate(s * 0.07, 0, -0.02), '#26282c'),
    part(new THREE.BoxGeometry(0.02, 0.012, 0.11).translate(s * 0.11, 0, -0.02), '#26282c'),
    part(new THREE.BoxGeometry(0.08, 0.009, 0.1).translate(s * 0.24, 0, -0.025), '#3b3e45'),
  ])!;
}

/** Möwe: weiß, grauer Rücken, gelber Schnabel mit rotem Fleck */
function gullBody(): THREE.BufferGeometry {
  return mergeGeometries([
    part(sph(0.12, 1, 0.88, 2.1, 0, 0, 0), '#f4f4f0'),
    part(sph(0.11, 1.02, 0.5, 1.7, 0, 0.045, -0.02), '#b7bec7'),
    part(sph(0.075, 1, 1, 1.15, 0, 0.05, 0.27), '#f6f6f2'),
    part(new THREE.ConeGeometry(0.018, 0.09, 6).rotateX(Math.PI / 2).translate(0, 0.04, 0.38), '#f0c23a'),
    part(sph(0.008, 1, 1, 1, 0, 0.03, 0.37), '#d0352a'),
    part(sph(0.01, 1, 1, 1, 0.045, 0.07, 0.31), '#1c1c1c'),
    part(sph(0.01, 1, 1, 1, -0.045, 0.07, 0.31), '#1c1c1c'),
    part(new THREE.BoxGeometry(0.13, 0.02, 0.13).translate(0, 0.01, -0.3), '#f2f2ee'),
  ])!;
}

/** Möwenflügel: innerer Teil (grau) und äußerer Teil (grau mit schwarzer Spitze und weißem Fleck) */
function gullInner(s: number): THREE.BufferGeometry {
  return part(new THREE.BoxGeometry(0.36, 0.016, 0.2).translate(s * 0.18, 0, 0), '#bfc6ce');
}
function gullOuter(s: number): THREE.BufferGeometry {
  return mergeGeometries([
    part(new THREE.BoxGeometry(0.24, 0.013, 0.16).translate(s * 0.12, 0, -0.02), '#bfc6ce'),
    part(new THREE.BoxGeometry(0.14, 0.012, 0.12).translate(s * 0.31, 0, -0.035), '#1d1e21'),
    part(new THREE.BoxGeometry(0.03, 0.014, 0.04).translate(s * 0.34, 0, -0.03), '#f2f2f2'),
  ])!;
}

export class Birds {
  readonly group = new THREE.Group();
  private bodies: THREE.InstancedMesh;
  /** ausgebreitete Flügel links/rechts (nur im Flug sichtbar) */
  private wingL: THREE.InstancedMesh;
  private wingR: THREE.InstancedMesh;
  private gullBodies: THREE.InstancedMesh;
  /** Möwenflügel: innen/außen, links/rechts */
  private gw: THREE.InstancedMesh[];
  private flocks: Flock[] = [];
  private time = 0;
  private relocate = 0;
  private m = new THREE.Matrix4();
  private m2 = new THREE.Matrix4();
  private m3 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();

  constructor(private spots: readonly HangSpot[], private ground: (x: number, z: number) => number, private coastX: number) {
    const pm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.75, vertexColors: true });
    this.bodies = new THREE.InstancedMesh(pigeonBody(), pm, FLOCKS * PER);
    this.wingL = new THREE.InstancedMesh(pigeonWing(-1), pm, FLOCKS * PER);
    this.wingR = new THREE.InstancedMesh(pigeonWing(1), pm, FLOCKS * PER);
    const c = new THREE.Color();
    for (let i = 0; i < FLOCKS * PER; i++) {
      // Tauben sind verschieden: hell, dunkel, manche bräunlich
      const v = 0.82 + Math.random() * 0.36;
      c.setRGB(v, v, v);
      if (i % 7 === 3) c.setRGB(1.25, 0.95, 0.75);
      if (i % 9 === 5) c.setRGB(0.55, 0.55, 0.6);
      this.bodies.setColorAt(i, c);
      this.wingL.setColorAt(i, c);
      this.wingR.setColorAt(i, c);
    }
    this.gullBodies = new THREE.InstancedMesh(gullBody(), pm, GULLS);
    this.gw = [gullInner(-1), gullInner(1), gullOuter(-1), gullOuter(1)].map((g) => new THREE.InstancedMesh(g, pm, GULLS));
    for (const im of [this.bodies, this.wingL, this.wingR, this.gullBodies, ...this.gw]) {
      im.frustumCulled = false;
      im.castShadow = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(im);
    }
    for (let f = 0; f < FLOCKS; f++) this.flocks.push({ birds: [], home: { x: 0, y: -50, z: 0 }, alive: false });
  }

  private place(f: Flock, near: THREE.Vector3): void {
    const cands = this.spots.filter((h) => h.kind === 'bench' && Math.abs(h.x - near.x) < 60 && Math.abs(h.z - near.z) < 60 && Math.hypot(h.x - near.x, h.z - near.z) > 20);
    f.birds = [];
    if (!cands.length) { f.alive = false; return; }
    const h = cands[Math.floor(Math.random() * cands.length)];
    // neben der Bank/dem Tisch auf dem Gehweg (nicht auf der Fahrbahn davor)
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), tx = Math.cos(h.yaw), tz = -Math.sin(h.yaw);
    const side = Math.random() < 0.5 ? -1 : 1;
    const cx = h.x + tx * 1.9 * side - fx * 0.35, cz = h.z + tz * 1.9 * side - fz * 0.35;
    f.home = { x: cx, z: cz, y: h.y };
    f.alive = true;
    const n = 3 + Math.floor(Math.random() * (PER - 2));
    for (let i = 0; i < n; i++) {
      const x = cx + (Math.random() - 0.5) * 1.2, z = cz + (Math.random() - 0.5) * 1.2;
      f.birds.push({ x, z, y: this.ground(x, z), yaw: Math.random() * 6.28, fly: 0, vx: 0, vy: 0, vz: 0, peck: Math.random() * 3, step: Math.random() * 2 });
    }
  }

  /** Schreck bei `at` (Schuss, Unfall) */
  scare(at: THREE.Vector3, r = 20): void {
    for (const f of this.flocks) for (const b of f.birds) if (b.fly === 0 && Math.hypot(b.x - at.x, b.z - at.z) < r) this.takeOff(b, at);
  }

  private takeOff(b: Pigeon, from: { x: number; z: number }): void {
    const dx = b.x - from.x, dz = b.z - from.z, l = Math.hypot(dx, dz) || 1;
    b.fly = 0.001;
    b.vx = (dx / l) * 5 + (Math.random() - 0.5) * 2;
    b.vz = (dz / l) * 5 + (Math.random() - 0.5) * 2;
    b.vy = 3 + Math.random() * 1.5;
    b.yaw = Math.atan2(b.vx, b.vz);
  }

  update(dt: number, player: THREE.Vector3, cars: readonly { position: THREE.Vector3 }[], visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;
    this.time += dt;
    this.relocate -= dt;
    let idx = 0;
    for (const f of this.flocks) {
      const far = !f.alive || Math.hypot(f.home.x - player.x, f.home.z - player.z) > 80;
      const gone = f.alive && f.birds.every((b) => b.fly > 5);
      if ((far || gone) && this.relocate <= 0) { this.place(f, player); this.relocate = 0.5; }
      for (const b of f.birds) {
        if (b.fly === 0) {
          // erschreckt von Spieler oder Auto
          if (Math.hypot(b.x - player.x, b.z - player.z) < 3.5) this.takeOff(b, player);
          else for (const c of cars) if (Math.abs(c.position.x - b.x) < 6 && Math.abs(c.position.z - b.z) < 6) { this.takeOff(b, c.position); break; }
        }
        let pitch = 0, flap = 1;
        if (b.fly > 0) {
          b.fly += dt;
          b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
          b.vy = Math.max(0.6, b.vy - dt * 0.8);
          pitch = -0.4;
          flap = Math.sin(this.time * 38 + idx) * 0.9;
        } else {
          // picken und trippeln
          b.peck -= dt;
          if (b.peck < 0) {
            b.peck = 0.6 + Math.random() * 2.5; b.step = 0.35;
            // nicht vom Gehweg weglaufen: zurück zur Stelle drehen
            const hx = f.home.x - b.x, hz = f.home.z - b.z;
            b.yaw = Math.hypot(hx, hz) > 0.9 ? Math.atan2(hx, hz) : b.yaw + (Math.random() - 0.5) * 2;
          }
          if (b.step > 0) {
            b.step -= dt;
            b.x += Math.sin(b.yaw) * 0.35 * dt; b.z += Math.cos(b.yaw) * 0.35 * dt;
            b.y = this.ground(b.x, b.z);
          } else pitch = Math.max(0, Math.sin(this.time * 9 + idx * 1.3)) * 0.6;
          flap = 0.12;
        }
        this.q.setFromEuler(this.e.set(pitch, b.yaw, 0));
        this.bodies.setMatrixAt(idx, this.m.compose(this.p.set(b.x, b.y, b.z), this.q, this.s.set(1, 1, 1)));
        if (b.fly > 0) {
          // Flügel schlagen um die Schulter auf und ab
          this.m2.makeTranslation(0, 0.16, 0.01);
          this.wingR.setMatrixAt(idx, this.m3.copy(this.m).multiply(this.m2).multiply(this.m2.makeRotationZ(flap)));
          this.m2.makeTranslation(0, 0.16, 0.01);
          this.wingL.setMatrixAt(idx, this.m3.copy(this.m).multiply(this.m2).multiply(this.m2.makeRotationZ(-flap)));
        } else {
          this.wingL.setMatrixAt(idx, this.m2.makeScale(0, 0, 0));
          this.wingR.setMatrixAt(idx, this.m2);
        }
        idx++;
      }
    }
    for (; idx < FLOCKS * PER; idx++) {
      this.bodies.setMatrixAt(idx, this.m.makeScale(0, 0, 0));
      this.wingL.setMatrixAt(idx, this.m);
      this.wingR.setMatrixAt(idx, this.m);
    }
    this.bodies.instanceMatrix.needsUpdate = this.wingL.instanceMatrix.needsUpdate = this.wingR.instanceMatrix.needsUpdate = true;
    // Möwen: kreisen über dem Wasser vor dem Strand, nahe beim Spieler
    const gx = this.coastX + 25, gz = THREE.MathUtils.clamp(player.z, -400, 400);
    const coast = player.x > this.coastX - 220;
    const [inL, inR, outL, outR] = this.gw;
    for (let i = 0; i < GULLS; i++) {
      if (!coast) {
        this.gullBodies.setMatrixAt(i, this.m.makeScale(0, 0, 0));
        for (const w of this.gw) w.setMatrixAt(i, this.m);
        continue;
      }
      const r = 14 + (i % 3) * 9, sp = 0.18 + (i % 4) * 0.04, a = this.time * sp + i * 1.7;
      const x = gx + Math.cos(a) * r - (i % 2) * 20, z = gz + Math.sin(a) * r + (i - 3) * 12, y = 13 + (i % 3) * 5 + Math.sin(this.time * 0.5 + i) * 1.5;
      const yaw = Math.atan2(-Math.sin(a), Math.cos(a)) + Math.PI / 2;
      this.q.setFromEuler(this.e.set(0, yaw, 0.35));
      this.gullBodies.setMatrixAt(i, this.m.compose(this.p.set(x, y, z), this.q, this.s.set(1, 1, 1)));
      // Gleiten mit gelegentlichen Flügelschlägen; der äußere Teil schwingt nach (geknickter Möwenflügel)
      const beat = Math.max(0, Math.sin(this.time * 0.6 + i * 2.1));
      const w = Math.sin(this.time * 5.5 + i) * 0.5 * beat + 0.12;
      const wo = w * 0.8 - 0.18;
      for (const [im, s, outer] of [[inL, -1, false], [inR, 1, false], [outL, -1, true], [outR, 1, true]] as const) {
        this.m3.copy(this.m).multiply(this.m2.makeTranslation(s * 0.08, 0.04, 0.02)).multiply(this.m2.makeRotationZ(s * w));
        if (outer) this.m3.multiply(this.m2.makeTranslation(s * 0.36, 0, 0)).multiply(this.m2.makeRotationZ(s * wo));
        im.setMatrixAt(i, this.m3);
      }
    }
    for (const w of this.gw) w.instanceMatrix.needsUpdate = true;
    this.gullBodies.instanceMatrix.needsUpdate = true;
  }
}
