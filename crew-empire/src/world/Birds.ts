// Tauben und Möwen: kleine Tauben-Schwärme picken neben Bänken und Cafés und flattern auf, wenn jemand
// zu nahe kommt oder es knallt; Möwen kreisen über Strand und Hafen. Alles in vier Instanzen-Meshes.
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

export class Birds {
  readonly group = new THREE.Group();
  private bodies: THREE.InstancedMesh;
  private wings: THREE.InstancedMesh;
  private gullBodies: THREE.InstancedMesh;
  private gullWings: THREE.InstancedMesh;
  private flocks: Flock[] = [];
  private time = 0;
  private relocate = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();

  constructor(private spots: readonly HangSpot[], private ground: (x: number, z: number) => number, private coastX: number) {
    const body = mergeGeometries([
      new THREE.SphereGeometry(0.11, 8, 6).scale(1, 0.85, 1.5),
      new THREE.SphereGeometry(0.06, 8, 6).translate(0, 0.09, 0.15),
      new THREE.ConeGeometry(0.015, 0.05, 5).rotateX(Math.PI / 2).translate(0, 0.08, 0.22),
      new THREE.BoxGeometry(0.12, 0.02, 0.12).translate(0, 0.01, -0.2),
    ])!.translate(0, 0.1, 0);
    const wing = new THREE.BoxGeometry(0.5, 0.012, 0.14).translate(0, 0.14, -0.02);
    const pm = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });
    this.bodies = new THREE.InstancedMesh(body, pm, FLOCKS * PER);
    this.wings = new THREE.InstancedMesh(wing, pm, FLOCKS * PER);
    const c = new THREE.Color();
    for (let i = 0; i < FLOCKS * PER; i++) {
      const v = 0.45 + Math.random() * 0.25;
      c.setRGB(v * 0.95, v, v * 1.08);
      if (i % 7 === 3) c.set('#8a6a52');
      this.bodies.setColorAt(i, c);
      this.wings.setColorAt(i, c.multiplyScalar(0.85));
    }
    const gb = new THREE.SphereGeometry(0.16, 8, 6).scale(1, 0.8, 2.2);
    const gw = mergeGeometries([new THREE.BoxGeometry(0.75, 0.015, 0.22).translate(0.42, 0, 0), new THREE.BoxGeometry(0.75, 0.015, 0.22).translate(-0.42, 0, 0)])!;
    this.gullBodies = new THREE.InstancedMesh(gb, new THREE.MeshStandardMaterial({ color: '#f6f6f2', roughness: 0.7 }), GULLS);
    this.gullWings = new THREE.InstancedMesh(gw, new THREE.MeshStandardMaterial({ color: '#c9ced4', roughness: 0.7 }), GULLS);
    for (const im of [this.bodies, this.wings, this.gullBodies, this.gullWings]) {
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
        this.wings.setMatrixAt(idx, this.m.compose(this.p, this.q, this.s.set(Math.max(0.15, Math.abs(flap)), 1, 1)));
        idx++;
      }
    }
    for (; idx < FLOCKS * PER; idx++) {
      this.bodies.setMatrixAt(idx, this.m.makeScale(0, 0, 0));
      this.wings.setMatrixAt(idx, this.m);
    }
    this.bodies.instanceMatrix.needsUpdate = this.wings.instanceMatrix.needsUpdate = true;
    // Möwen: kreisen über dem Wasser vor dem Strand, nahe beim Spieler
    const gx = this.coastX + 25, gz = THREE.MathUtils.clamp(player.z, -400, 400);
    const coast = player.x > this.coastX - 220;
    for (let i = 0; i < GULLS; i++) {
      if (!coast) { this.gullBodies.setMatrixAt(i, this.m.makeScale(0, 0, 0)); this.gullWings.setMatrixAt(i, this.m); continue; }
      const r = 14 + (i % 3) * 9, sp = 0.18 + (i % 4) * 0.04, a = this.time * sp + i * 1.7;
      const x = gx + Math.cos(a) * r - (i % 2) * 20, z = gz + Math.sin(a) * r + (i - 3) * 12, y = 13 + (i % 3) * 5 + Math.sin(this.time * 0.5 + i) * 1.5;
      const yaw = Math.atan2(-Math.sin(a), Math.cos(a)) + Math.PI / 2;
      this.q.setFromEuler(this.e.set(0, yaw, 0.35));
      this.gullBodies.setMatrixAt(i, this.m.compose(this.p.set(x, y, z), this.q, this.s.set(1, 1, 1)));
      const fl = 0.55 + Math.sin(this.time * 4 + i) * 0.45;
      this.gullWings.setMatrixAt(i, this.m.compose(this.p.set(x, y + 0.05, z), this.q, this.s.set(0.55 + fl * 0.45, 1, 1)));
    }
    this.gullBodies.instanceMatrix.needsUpdate = this.gullWings.instanceMatrix.needsUpdate = true;
  }
}
