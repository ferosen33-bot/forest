// Feuerwerk über dem Meer vor dem Strand: jeden Abend um 21 Uhr eine Stunde lang (eine echte Minute)
// und kurz um Mitternacht – nur ohne Regen. Welche Rakete wann steigt, hängt an der echten Uhr,
// damit alle Spieler dasselbe Feuerwerk sehen. Jede Explosion lässt die Stadt kurz farbig aufleuchten.
import * as THREE from 'three';
import { Particles } from './Particles';
import { whash } from './Weather';

const SLOT_MS = 600;
const RISE = 1.5;
type Kind = 'peony' | 'ring' | 'willow' | 'palm' | 'crackle';
const KINDS: Kind[] = ['peony', 'peony', 'ring', 'willow', 'palm', 'crackle'];
const COLORS: [number, number, number][] = [
  [4, 0.6, 0.9], [0.6, 2.4, 4], [4, 2.6, 0.6], [1, 4, 1.4], [3, 1, 4], [4, 4, 3.4], [4, 1.2, 0.5], [0.8, 3.4, 3.6],
];

interface Rocket { x: number; z: number; y: number; top: number; t: number; kind: Kind; col: [number, number, number]; col2: [number, number, number]; size: number }

/** Läuft gerade ein Feuerwerk (Spielstunde `hour`, Regenstärke)? */
export function fireworksOn(hour: number, rain: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return rain < 0.2 && ((h >= 21 && h < 22) || h < 0.5);
}

export class Fireworks {
  readonly sparks = new Particles(3200, 3.2);
  private trail = new Particles(500, 0.9);
  readonly group = new THREE.Group();
  private rockets: Rocket[] = [];
  private lastSlot = -1;
  /** Licht der letzten drei Explosionen (Position, Farbe, Stärke) – Game legt sie auf freie Punktlichter */
  readonly flashes = [0, 1, 2].map(() => ({ pos: new THREE.Vector3(), color: new THREE.Color(), k: 0 }));
  private nextFlash = 0;
  /** die stärkste (für Ton und Kompatibilität) */
  get flash(): { pos: THREE.Vector3; color: THREE.Color; k: number } {
    return this.flashes.reduce((a, b) => (b.k > a.k ? b : a));
  }
  /** Abschuss/Knall-Ereignisse für den Ton */
  onLaunch: ((at: THREE.Vector3) => void) | null = null;
  onBurst: ((at: THREE.Vector3, big: boolean) => void) | null = null;

  constructor(private shore: number) {
    this.group.add(this.sparks.points, this.trail.points);
  }

  get active(): boolean {
    return this.rockets.length > 0 || this.flash.k > 0.01;
  }

  update(dt: number, on: boolean, near: THREE.Vector3, nowMs = Date.now()): void {
    const slot = Math.floor(nowMs / SLOT_MS);
    if (on) {
      // höchstens ein paar verpasste Fenster nachholen (Tab war im Hintergrund)
      if (this.lastSlot < slot - 3) this.lastSlot = slot - 1;
      for (let s = this.lastSlot + 1; s <= slot; s++) this.maybeLaunch(s, near);
    }
    this.lastSlot = slot;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.t += dt;
      const k = Math.min(1, r.t / RISE);
      r.y = r.top * (1 - (1 - k) * (1 - k));
      // glühender Schweif
      this.trail.emit(r.x + (Math.random() - 0.5) * 0.3, r.y, r.z + (Math.random() - 0.5) * 0.3, 0, -2, 0, 3, 2, 1, 0.5, 2, 2);
      if (k >= 1) {
        this.burst(r);
        this.rockets.splice(i, 1);
      }
    }
    for (const f of this.flashes) f.k *= Math.exp(-dt * 3.2);
    this.sparks.update(dt);
    this.trail.update(dt);
    this.group.visible = this.rockets.length > 0 || this.flash.k > 0.005 || on;
  }

  private maybeLaunch(slot: number, near: THREE.Vector3): void {
    const h = whash(slot, 21);
    if (h > 0.7) return;
    // vor dem Strand, entlang der Küste dort, wo der Spieler ist (in 80-m-Abschnitten, für alle gleich)
    const seg = Math.round(near.z / 80) * 80;
    const x = this.shore + 85 + whash(slot, 22) * 70;
    const z = seg + (whash(slot, 23) - 0.5) * 160;
    const kind = KINDS[Math.floor(whash(slot, 24) * KINDS.length)];
    const col = COLORS[Math.floor(whash(slot, 25) * COLORS.length)];
    const col2 = COLORS[Math.floor(whash(slot, 26) * COLORS.length)];
    const r: Rocket = { x, z, y: 0, top: 55 + whash(slot, 27) * 55, t: 0, kind, col, col2, size: 0.8 + whash(slot, 28) * 0.6 };
    this.rockets.push(r);
    this.onLaunch?.(new THREE.Vector3(x, 0, z));
  }

  private burst(r: Rocket): void {
    const S = this.sparks;
    const n = r.kind === 'ring' ? 90 : r.kind === 'willow' ? 150 : 170;
    const speed = 22 * r.size;
    // Ringebene zufällig gekippt
    const tilt = new THREE.Euler(Math.random() * 1.2, Math.random() * 6.28, 0);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      if (r.kind === 'ring') {
        const a = (i / n) * Math.PI * 2;
        v.set(Math.cos(a), 0, Math.sin(a)).applyEuler(tilt);
      } else if (r.kind === 'palm') {
        const a = (i % 9) / 9 * Math.PI * 2, u = 0.35 + Math.random() * 0.15;
        v.set(Math.cos(a) * Math.sqrt(1 - u * u), u, Math.sin(a) * Math.sqrt(1 - u * u)).multiplyScalar(0.7 + (i / n) * 0.5);
      } else {
        const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
        v.set(Math.cos(a) * s, u, Math.sin(a) * s);
      }
      const c = i % 3 === 0 ? r.col2 : r.col;
      const sp = speed * (r.kind === 'peony' || r.kind === 'crackle' ? 0.85 + Math.random() * 0.2 : 1);
      if (r.kind === 'willow') S.emit(r.x, r.top, r.z, v.x * sp * 0.6, v.y * sp * 0.6, v.z * sp * 0.6, 4, 2.6, 0.9, 3.8 + Math.random(), 3.5, 1.4, 0);
      else S.emit(r.x, r.top, r.z, v.x * sp, v.y * sp, v.z * sp, c[0], c[1], c[2], 2 + Math.random() * 0.8, 6, 1.6, r.kind === 'crackle' ? 1 : 0);
    }
    const f = this.flashes[this.nextFlash];
    this.nextFlash = (this.nextFlash + 1) % this.flashes.length;
    f.pos.set(r.x, r.top, r.z);
    f.color.setRGB(r.col[0], r.col[1], r.col[2]).multiplyScalar(0.25);
    f.k = 1;
    this.onBurst?.(f.pos.clone(), r.kind !== 'ring');
  }
}
