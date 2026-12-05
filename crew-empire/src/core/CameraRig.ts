// Third-Person-Kamera: folgt dem Boss weich, lässt sich drehen und zoomen.
import * as THREE from 'three';

export class CameraRig {
  yaw = 0; // Kamera steht südlich (+z) und blickt nach Norden
  pitch = 0.36;
  distance = 7.5;
  private target = new THREE.Vector3();
  private shake = 0;
  private currentDist = 7.5;
  private ray = new THREE.Ray();
  private hit = new THREE.Vector3();

  /** @param occluders Gebäude-Boxen: Die Kamera rückt näher, statt in einer Wand zu stecken. */
  constructor(readonly camera: THREE.PerspectiveCamera, private occluders: THREE.Box3[] = []) {}

  addShake(amount: number): void {
    this.shake = Math.min(0.5, this.shake + amount);
  }

  update(dt: number, follow: THREE.Vector3, look: { x: number; y: number; zoom: number }): void {
    this.yaw -= look.x * 0.006;
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.y * 0.004, 0.12, 1.25);
    this.distance = THREE.MathUtils.clamp(this.distance + look.zoom * 0.8, 4.5, 18);

    const goal = follow.clone().add(new THREE.Vector3(0, 1.5, 0));
    this.target.lerp(goal, 1 - Math.exp(-dt * 10));
    if (this.target.distanceToSquared(goal) > 400) this.target.copy(goal);

    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    // Kamera-Kollision: nächstes Gebäude zwischen Boss und Kamera finden
    let allowed = this.distance;
    this.ray.set(this.target, dir);
    for (const b of this.occluders) {
      if (b.containsPoint(this.target)) continue;
      const p = this.ray.intersectBox(b, this.hit);
      if (p) {
        const d = p.distanceTo(this.target) - 0.4;
        if (d < allowed) allowed = Math.max(1.2, d);
      }
    }
    // sofort heranzoomen, langsam wieder zurück
    this.currentDist = allowed < this.currentDist ? allowed : this.currentDist + (allowed - this.currentDist) * (1 - Math.exp(-dt * 3));
    this.camera.position.copy(this.target).addScaledVector(dir, this.currentDist);
    if (this.camera.position.y < 0.6) this.camera.position.y = 0.6;
    this.camera.lookAt(this.target);

    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
  }

  /** Richtung "vorwärts" auf dem Boden (für die Joystick-Steuerung). */
  forward(out: THREE.Vector3): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }
}
