import * as THREE from 'three';

/**
 * Lose Teile in der Welt (leere Magazine, Hülsen und Waffen gefallener Figuren): fallen, prallen einmal ab, bleiben flach liegen und
 * verschwinden nach einiger Zeit. Geometrie und Material gehören der Waffe – hier wird nur ein- und ausgehängt.
 */
interface Part {
  o: THREE.Object3D;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  floor: number;
  /** halbe Dicke im Liegen */
  rest: number;
  life: number;
  bounced: boolean;
  /** Ziel-Lage am Boden */
  flat: THREE.Quaternion | null;
}

export const LOOSE_MAX = 24;
/** halbe Dicke eines liegenden Magazins */
const REST = 0.014;
const UP = new THREE.Vector3(0, 1, 0);

export class LooseParts {
  private parts: Part[] = [];

  get count() {
    return this.parts.length;
  }

  add(o: THREE.Object3D, vel: THREE.Vector3, floor: number, life: number, rest = REST) {
    if (this.parts.length >= LOOSE_MAX) this.remove(0);
    this.parts.push({ o, vel: vel.clone(), floor, rest, life, bounced: false, flat: null, spin: new THREE.Vector3(2 + Math.random() * 3, Math.random() * 2 - 1, Math.random() * 4 - 2) });
  }

  update(dt: number) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.remove(i);
        continue;
      }
      if (p.flat) {
        p.o.quaternion.slerp(p.flat, 1 - Math.exp(-18 * dt));
        continue;
      }
      p.vel.y -= 9.8 * dt;
      p.o.position.addScaledVector(p.vel, dt);
      p.o.rotateX(p.spin.x * dt).rotateY(p.spin.y * dt).rotateZ(p.spin.z * dt);
      if (p.o.position.y > p.floor + p.rest || p.vel.y > 0) continue;
      p.o.position.y = p.floor + p.rest;
      if (!p.bounced && p.vel.y < -1) {
        p.bounced = true;
        p.vel.set(p.vel.x * 0.5, -p.vel.y * 0.22, p.vel.z * 0.5);
      } else {
        // auf die flache Seite (Querachse der Waffe) legen
        const side = new THREE.Vector3(1, 0, 0).applyQuaternion(p.o.quaternion);
        p.flat = new THREE.Quaternion().setFromUnitVectors(side, side.y < 0 ? UP.clone().negate() : UP).multiply(p.o.quaternion);
      }
    }
  }

  private remove(i: number) {
    this.parts.splice(i, 1)[0].o.removeFromParent();
  }

  clear() {
    while (this.parts.length) this.remove(0);
  }
}
