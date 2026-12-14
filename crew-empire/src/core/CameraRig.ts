// Third-Person-Kamera: zu Fuß frei drehbar, im Auto automatisch hinter dem Wagen (mit
// Geschwindigkeits-FOV), im Charakter-Editor als Nahaufnahme von vorne.
import * as THREE from 'three';

export type CameraMode = 'foot' | 'drive' | 'showcase';

export interface CameraOptions {
  mode: CameraMode;
  /** Blickrichtung von Figur bzw. Fahrzeug */
  heading: number;
  /** m/s (nur im Auto) */
  speed?: number;
  /** Showcase: Abstand, Blickhöhe, seitlicher Versatz */
  dist?: number;
  height?: number;
  side?: number;
  /** Zielen: Kamera dicht über der rechten Schulter, enger Blick */
  aim?: boolean;
}

export class CameraRig {
  yaw = 0; // Kamera steht südlich (+z) und blickt nach Norden
  pitch = 0.36;
  distance = 7.5;
  private target = new THREE.Vector3();
  private shake = 0;
  private currentDist = 7.5;
  private ray = new THREE.Ray();
  private hit = new THREE.Vector3();
  private sinceLook = 99;
  private mode: CameraMode = 'foot';
  private baseFov: number;

  /** @param occluders Gebäude-Boxen: Die Kamera rückt näher, statt in einer Wand zu stecken. */
  constructor(readonly camera: THREE.PerspectiveCamera, public occluders: THREE.Box3[] = []) {
    this.baseFov = camera.fov;
  }

  addShake(amount: number): void {
    this.shake = Math.min(0.6, this.shake + amount);
  }

  update(dt: number, follow: THREE.Vector3, look: { x: number; y: number; zoom: number }, opt: CameraOptions = { mode: 'foot', heading: 0 }): void {
    const moved = Math.abs(look.x) + Math.abs(look.y) > 0.5;
    this.sinceLook = moved ? 0 : this.sinceLook + dt;
    if (opt.mode !== this.mode) {
      if (opt.mode === 'drive') { this.pitch = 0.26; this.yaw = opt.heading + Math.PI; }
      if (this.mode === 'showcase') { this.pitch = 0.36; this.yaw = opt.heading + Math.PI; }
      this.mode = opt.mode;
    }
    const speed = Math.abs(opt.speed ?? 0);
    let height = 1.5;
    let dist = this.distance;
    let side = 0;

    if (opt.mode === 'showcase') {
      // vor der Figur, leicht seitlich → Figur steht links, rechts ist Platz für das Menü
      this.yaw = THREE.MathUtils.lerp(this.yaw, opt.heading, 1 - Math.exp(-dt * 6));
      this.pitch = opt.dist && opt.dist > 5 ? 0.22 : 0.1;
      height = opt.height ?? 1.05;
      dist = opt.dist ?? 3.4;
      side = opt.side ?? 0.85;
      this.yaw -= look.x * 0.006;
    } else if (opt.aim && opt.mode === 'foot') {
      // ruhiger zielen: etwas langsamer drehen, auch nach oben schauen
      this.yaw -= look.x * 0.0042;
      this.pitch = THREE.MathUtils.clamp(this.pitch + look.y * 0.0028, -0.5, 0.85);
      height = 1.55;
      dist = 2.3;
      side = 0.62;
    } else {
      this.yaw -= look.x * 0.006;
      if (this.pitch < 0.08) this.pitch += (0.08 - this.pitch) * Math.min(1, dt * 6);
      this.pitch = THREE.MathUtils.clamp(this.pitch + look.y * 0.004, Math.min(this.pitch, 0.08), 1.25);
      this.distance = THREE.MathUtils.clamp(this.distance + look.zoom * 0.8, 4.5, 18);
      dist = this.distance;
      if (opt.mode === 'drive') {
        height = 1.7;
        dist = this.distance + 2 + speed * 0.07;
        // nach kurzer Zeit ohne Wischen schwenkt die Kamera wieder hinter das Auto
        if (this.sinceLook > 1.2 && speed > 1.5) {
          let d = opt.heading + Math.PI - this.yaw;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          this.yaw += d * (1 - Math.exp(-dt * 2.6));
          this.pitch += (0.26 - this.pitch) * (1 - Math.exp(-dt * 1.5));
        }
      }
    }
    const fov = this.baseFov + (opt.mode === 'drive' ? Math.min(14, speed * 0.32) : opt.aim ? -12 : 0);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-dt * (opt.aim ? 9 : 3)));
      this.camera.updateProjectionMatrix();
    }

    const goal = follow.clone();
    goal.y += height;
    if (side) goal.add(new THREE.Vector3(Math.cos(this.yaw) * side, 0, -Math.sin(this.yaw) * side));
    this.target.lerp(goal, 1 - Math.exp(-dt * (opt.mode === 'drive' ? 14 : opt.aim ? 22 : 10)));
    if (this.target.distanceToSquared(goal) > 400) this.target.copy(goal);

    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    // Kamera-Kollision: nächstes Gebäude zwischen Ziel und Kamera finden
    let allowed = dist;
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
