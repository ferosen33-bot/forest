// Straßenverkehr: KI-Autos fahren auf ihrer Spur, biegen an Kreuzungen ab, halten vor Hindernissen
// und hupen. Dazu parkende Autos, die man (legal oder nicht) benutzen kann.
// Es existieren nur Autos in der Nähe des Spielers – weiter weg werden sie recycelt.
import * as THREE from 'three';
import { Random } from '../core/Random';
import type { Character } from '../entities/Character';
import { Vehicle, type VehicleKind } from '../entities/Vehicle';
import { CITY, type City } from '../world/City';
import { DIRS, RoadGraph, type Dir } from '../world/RoadGraph';

export interface TrafficCar {
  v: Vehicle;
  i: number;
  k: number;
  dir: Dir;
  path: THREE.Vector3[];
  cruise: number;
  stuck: number;
  ignore: number;
  /** wartet an einer roten Ampel (oder steht in der Schlange dahinter) */
  waiting: boolean;
  /** bei Gelb entschieden: durchfahren */
  goYellow: boolean;
  /** Standzeit am Stoppschild (s) */
  stopT: number;
}

const TRAFFIC_KINDS: VehicleKind[] = ['sedan', 'sedan', 'suv', 'sport', 'taxi', 'van', 'muscle', 'sedan', 'suv'];
const PARKED_KINDS: VehicleKind[] = ['sedan', 'suv', 'sport', 'muscle', 'van', 'sedan'];

export class Traffic {
  readonly cars: TrafficCar[] = [];
  readonly parked: Vehicle[] = [];
  readonly graph: RoadGraph;
  private rng = new Random(99);
  onHonk: ((v: Vehicle) => void) | null = null;

  constructor(private scene: THREE.Scene, private city: City, private maxCars: number, parkedFraction: number) {
    this.graph = city.net;
    for (const spot of city.parkingSpots) {
      if (!this.rng.chance(parkedFraction)) continue;
      const v = new Vehicle(this.rng.pick(PARKED_KINDS));
      v.position.copy(spot.position);
      v.heading = spot.heading;
      v.updateVisual(1, city);
      this.parked.push(v);
      scene.add(v.object);
    }
  }

  setMaxCars(n: number): void {
    this.maxCars = n;
  }

  /** Alle Fahrzeuge, die KI-gesteuert unterwegs sind */
  get moving(): Vehicle[] {
    return this.cars.map((c) => c.v);
  }

  private spawn(near: THREE.Vector3): void {
    const g = this.graph;
    // nur Kreuzungen in Reichweite (das Land ist groß, die meisten sind weit weg)
    const cand = g.nodes.filter((nd) => Math.abs(g.xs[nd.i] - near.x) < 220 && Math.abs(g.zs[nd.k] - near.z) < 220);
    if (!cand.length) return;
    for (let tries = 0; tries < 12; tries++) {
      const { i, k } = this.rng.pick(cand);
      const dirs = g.validDirs(i, k);
      if (!dirs.length) continue;
      const dir = this.rng.pick(dirs);
      // Start irgendwo auf dem Abschnitt VOR der Kreuzung (i,k), aus Richtung `dir` kommend
      const pi = i - DIRS[dir][0], pk = k - DIRS[dir][1];
      if (!g.has(pi, pk, dir)) continue;
      const from = g.exit(pi, pk, dir);
      const to = g.approach(i, k, dir);
      const t = this.rng.range(0.1, 0.9);
      const pos = from.clone().lerp(to, t);
      const d = pos.distanceTo(near);
      if (d < 70 || d > 160) continue;
      if (this.cars.some((c) => c.v.position.distanceToSquared(pos) < 100)) continue;
      const v = new Vehicle(this.rng.pick(TRAFFIC_KINDS));
      v.position.copy(pos);
      v.heading = RoadGraph.heading(dir);
      v.occupied = true;
      // Landstraße: schneller
      const cruise = this.city.roadMask.isRural(i, k) ? this.rng.range(17, 22) : this.rng.range(10, 14);
      v.speed = cruise;
      v.velocity.copy(v.forward().multiplyScalar(cruise));
      this.scene.add(v.object);
      this.cars.push({ v, i, k, dir, path: [to], cruise, stuck: 0, ignore: 0, waiting: false, goYellow: false, stopT: 0 });
      return;
    }
  }

  /** Auto aus dem KI-Verkehr nehmen (z. B. weil der Spieler es übernimmt). */
  release(v: Vehicle): void {
    const idx = this.cars.findIndex((c) => c.v === v);
    if (idx >= 0) this.cars.splice(idx, 1);
    const p = this.parked.indexOf(v);
    if (p >= 0) this.parked.splice(p, 1);
  }

  /** Fahrzeug als geparkt übernehmen (nach dem Aussteigen bleibt es stehen) */
  park(v: Vehicle): void {
    if (!this.parked.includes(v)) this.parked.push(v);
  }

  update(dt: number, player: THREE.Vector3, obstacles: Character[], others: Vehicle[]): void {
    while (this.cars.length < this.maxCars) {
      const before = this.cars.length;
      this.spawn(player);
      if (this.cars.length === before) break;
    }
    const g = this.graph;
    for (let ci = this.cars.length - 1; ci >= 0; ci--) {
      const c = this.cars[ci];
      const v = c.v;
      // zu weit weg → recyceln
      if (v.position.distanceTo(player) > 190) {
        v.dispose();
        this.cars.splice(ci, 1);
        continue;
      }
      // Wegpunkte abarbeiten
      let target = c.path[0];
      if (!target || Math.hypot(target.x - v.position.x, target.z - v.position.z) < 2.6) {
        c.path.shift();
        if (!c.path.length) {
          // an der Einfahrt der Kreuzung (c.i,c.k): weiter
          const out = g.nextDir(c.i, c.k, c.dir, this.rng.next());
          c.path.push(...g.turnPath(c.i, c.k, c.dir, out));
          c.dir = out;
          c.i += DIRS[out][0];
          c.k += DIRS[out][1];
          c.path.push(g.approach(c.i, c.k, out));
          c.goYellow = false;
          c.stopT = 0;
          // Tempo passt sich an: Landstraße schnell, Stadt gemütlich
          const rural = this.city.roadMask.isRural(c.i, c.k);
          if (rural && c.cruise < 16) c.cruise += 7;
          else if (!rural && c.cruise > 15) c.cruise -= 7;
        }
        target = c.path[0];
      }
      const dx = target.x - v.position.x, dz = target.z - v.position.z;
      const desired = Math.atan2(dx, dz);
      let diff = desired - v.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const turnRate = 2.4;
      v.heading += THREE.MathUtils.clamp(diff, -turnRate * dt, turnRate * dt);
      v.steer = THREE.MathUtils.clamp(-diff * 1.5, -0.5, 0.5);

      let targetSpeed = Math.abs(diff) > 0.25 || c.path.length > 2 ? 6.5 : c.cruise;
      // Ampel: vor der Haltelinie anhalten, bei Gelb nur, wenn es noch bequem geht
      c.waiting = false;
      if (c.path.length === 1) {
        const D = DIRS[c.dir];
        const dist = (g.xs[c.i] - v.position.x) * D[0] + (g.zs[c.k] - v.position.z) * D[1];
        const stopAt = CITY.road / 2 + 3.75 + v.spec.length / 2;
        const light = this.city.signalState(c.i, c.k, c.dir);
        if (this.city.roadMask.stop(c.i, c.k, c.dir) && !c.goYellow) {
          // Stoppschild: an der Linie ganz anhalten, kurz schauen, dann weiter
          const room = dist - (CITY.road / 2 + 3.75 + v.spec.length / 2);
          const allowed = room < 0.3 ? 0 : Math.sqrt(2 * 4 * room);
          if (allowed < targetSpeed) targetSpeed = allowed;
          if (room < 1.2 && Math.abs(v.speed) < 0.6) {
            c.stopT += dt;
            if (c.stopT > 1.1) c.goYellow = true;
          }
          if (room < 20) c.waiting = true;
        } else if (light === 'green') c.goYellow = false;
        else if (dist > stopAt - 0.8 && !c.goYellow) {
          const room = dist - stopAt;
          // Bremsweg bei Gelb gemütlich (6 m/s²), bei Rot notfalls kräftig (10 m/s²)
          const need = (v.speed * v.speed) / (2 * (light === 'yellow' ? 6 : 10));
          if (room > 0.3 && room < need - 0.5) c.goYellow = true; // reicht nicht mehr → durchfahren
          else {
            const allowed = room < 0.25 ? 0 : Math.sqrt(2 * 4.5 * room);
            if (allowed < targetSpeed) targetSpeed = allowed;
            if (room < 25) c.waiting = true;
          }
        }
      }
      // Hindernisse vor dem Auto?
      c.ignore -= dt;
      const blocker = c.ignore <= 0 ? this.blocked(v, obstacles, others) : null;
      if (blocker) {
        targetSpeed = 0;
        // in der Schlange vor einer Ampel wird nicht gehupt
        const queued = blocker !== true && blocker.waiting;
        if (queued) { c.waiting = true; c.stuck = 0; } else {
          c.stuck += dt;
          if (c.stuck > 1.2 && c.stuck - dt <= 1.2) this.onHonk?.(v);
          if (c.stuck > 5) { c.ignore = 1.5; c.stuck = 0; }
        }
      } else c.stuck = 0;

      const acc = targetSpeed > v.speed ? 5 : 12;
      v.speed += THREE.MathUtils.clamp(targetSpeed - v.speed, -acc * dt, acc * dt);
      v.velocity.copy(v.forward().multiplyScalar(v.speed));
      v.position.addScaledVector(v.velocity, dt);
      v.braking = targetSpeed < v.speed - 0.5;
      v.updateVisual(dt, this.city);
    }
    for (const p of this.parked) {
      // geparkte Autos: weit weg ausblenden (spart Draw Calls)
      const far = p.position.distanceToSquared(player) > 150 * 150;
      p.object.visible = !far;
      if (!far && p.velocity.lengthSq() > 0.01) {
        // angeschoben: ausrollen lassen
        p.velocity.multiplyScalar(Math.max(0, 1 - dt * 3));
        p.position.addScaledVector(p.velocity, dt);
        p.collide(this.city);
        p.updateVisual(dt, this.city);
      } else if (!far && p.doorActive) p.updateDoor(dt);
    }
  }

  /** Was blockiert die Fahrt? Ein KI-Auto (für Schlangen an Ampeln), sonst true, oder null. */
  private blocked(v: Vehicle, chars: Character[], vehicles: Vehicle[]): TrafficCar | true | null {
    const f = v.forward(new THREE.Vector3());
    const look = 5 + v.speed * 0.6;
    const check = (p: THREE.Vector3, otherHeading: number | null, rad: number) => {
      const dx = p.x - v.position.x, dz = p.z - v.position.z;
      const ahead = dx * f.x + dz * f.z;
      if (ahead < 0.5 || ahead > look) return false;
      const side = Math.abs(dx * f.z - dz * f.x);
      if (side > rad) return false;
      if (otherHeading !== null) {
        let hd = otherHeading - v.heading;
        hd = Math.abs(Math.atan2(Math.sin(hd), Math.cos(hd)));
        // Querverkehr nur beachten, wenn er wirklich nah ist
        if (hd > 1.0 && ahead > 4.5) return false;
      }
      return true;
    };
    for (const c of this.cars) if (c.v !== v && check(c.v.position, c.v.heading, 2.2)) return c;
    for (const ch of chars) if (ch.alive && !ch.inVehicle && check(ch.position, null, 1.6)) return true;
    for (const o of vehicles) if (o !== v && check(o.position, o.heading, 2.2)) return true;
    return null;
  }
}
