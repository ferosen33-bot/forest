// Fahndung: Verbrechen geben Sterne (0–5). Streifenwagen jagen dich über das Straßennetz,
// Polizisten steigen aus und greifen ein. Abhängen = außer Sicht bleiben, bis die Sterne verfallen.
import * as THREE from 'three';
import { Random } from '../core/Random';
import { Character } from '../entities/Character';
import { Vehicle, type DriveInput } from '../entities/Vehicle';
import type { City } from '../world/City';
import type { RoadGraph } from '../world/RoadGraph';
import type { GameContext } from './Context';
import { policeOutfit } from './Factions';

export type Crime = 'assault' | 'ko' | 'carTheft' | 'hitPolice' | 'koPolice' | 'runOver' | 'robbery' | 'bankRobbery' | 'smuggling' | 'shooting' | 'shotPolice';

const HEAT: Record<Crime, number> = { assault: 0.6, ko: 1, carTheft: 1, hitPolice: 0.8, koPolice: 1.5, runOver: 1.2, robbery: 2, bankRobbery: 3.6, smuggling: 1, shooting: 1.2, shotPolice: 1.6 };

/** ab so vielen Sternen ziehen Polizisten ihre Dienstwaffe */
export const ARMED_STARS = 3;

interface Unit {
  car: Vehicle;
  officers: Character[];
  route: THREE.Vector3[];
  routeT: number;
  stuck: number;
  reverse: number;
  deployed: boolean;
}

/** Reine Sterne-Logik (testbar). */
export class WantedLevel {
  heat = 0;
  /** Sekunden ohne Sichtkontakt */
  hidden = 0;

  get stars(): number {
    return this.heat <= 0 ? 0 : Math.min(5, Math.ceil(this.heat - 1e-6));
  }

  add(amount: number): void {
    this.heat = Math.min(5, Math.max(this.heat, 0) + amount);
    if (this.heat < 1) this.heat = 1; // jedes Verbrechen = mindestens 1 Stern
    this.hidden = 0;
  }

  /** Sekunden außer Sicht, bis die Fahndung endet */
  get escapeTime(): number {
    return 10 + this.stars * 5;
  }

  update(dt: number, seen: boolean): boolean {
    if (this.heat <= 0) return false;
    if (seen) {
      this.hidden = 0;
      return false;
    }
    this.hidden += dt;
    if (this.hidden >= this.escapeTime) {
      this.heat = 0;
      this.hidden = 0;
      return true; // abgehängt
    }
    return false;
  }

  clear(): void {
    this.heat = 0;
    this.hidden = 0;
  }
}

export class Police {
  readonly level = new WantedLevel();
  readonly units: Unit[] = [];
  private rng = new Random(77);
  private spawnTimer = 0;
  /** Spieler hält im Auto bei nahen Cops still → Festnahme-Zähler */
  private bustTimer = 0;
  /** Ein Polizist schießt (für Leuchtspur und Knall); `hit` = trifft den Spieler */
  onShot: ((o: Character, to: THREE.Vector3, hit: boolean) => void) | null = null;

  constructor(private ctx: GameContext, private city: City, private graph: RoadGraph) {}

  get officers(): Character[] {
    return this.units.flatMap((u) => u.officers);
  }

  get cars(): Vehicle[] {
    return this.units.map((u) => u.car);
  }

  get active(): boolean {
    return this.level.stars > 0;
  }

  report(crime: Crime): void {
    const before = this.level.stars;
    this.level.add(HEAT[crime] * (before > 0 ? 0.7 : 1));
    if (this.level.stars > before) this.ctx.bus.emit('toast', { text: `Fahndungslevel ${'★'.repeat(this.level.stars)}`, kind: 'bad' });
  }

  clear(): void {
    this.level.clear();
    for (const u of this.units) this.removeUnit(u);
    this.units.length = 0;
  }

  private removeUnit(u: Unit): void {
    u.car.dispose();
    for (const o of u.officers) {
      o.dispose();
      const i = this.ctx.rivals.indexOf(o);
      if (i >= 0) this.ctx.rivals.splice(i, 1);
    }
  }

  private spawnUnit(target: THREE.Vector3): void {
    const g = this.graph;
    const cand = g.nodes.filter((nd) => Math.abs(g.xs[nd.i] - target.x) < 160 && Math.abs(g.zs[nd.k] - target.z) < 160);
    for (let tries = 0; tries < 20 && cand.length; tries++) {
      const { i, k } = this.rng.pick(cand);
      const p = g.center(i, k);
      const d = p.distanceTo(target);
      if (d < 70 || d > 150) continue;
      const car = new Vehicle('police');
      car.position.copy(p);
      car.heading = Math.atan2(target.x - p.x, target.z - p.z);
      car.siren = true;
      this.ctx.scene.add(car.object);
      this.units.push({ car, officers: [], route: [], routeT: 0, stuck: 0, reverse: 0, deployed: false });
      return;
    }
  }

  /**
   * @param playerPos Position des Spielers (zu Fuß oder im Auto)
   * @param playerCar Fahrzeug des Spielers oder null
   * @returns 'busted' wenn der Spieler festgenommen wird
   */
  update(dt: number, playerPos: THREE.Vector3, playerCar: Vehicle | null, indoors?: { seen: boolean }): 'busted' | 'escaped' | null {
    const stars = this.level.stars;
    if (indoors) {
      // Spieler ist in einem Gebäude: Streifen warten draußen, drinnen zählt nur, ob ein Beamter ihn sieht
      const esc = this.level.update(dt, indoors.seen);
      if (esc) {
        this.ctx.bus.emit('toast', { text: 'Die Polizei hat die Suche aufgegeben!', kind: 'good' });
        this.ctx.reward(25, 0);
      }
      if (this.level.stars === 0) this.clear();
      return esc ? 'escaped' : null;
    }
    // Wird der Spieler gesehen?
    let seen = false;
    for (const u of this.units) {
      if (u.car.position.distanceTo(playerPos) < 60) seen = true;
      for (const o of u.officers) if (o.alive && o.position.distanceTo(playerPos) < 35) seen = true;
    }
    const escaped = this.level.update(dt, seen || this.units.length === 0);
    if (escaped) {
      this.ctx.bus.emit('toast', { text: 'Polizei abgehängt!', kind: 'good' });
      this.ctx.reward(25, 0);
    }

    // Einheiten nachführen
    const want = this.level.stars === 0 ? 0 : Math.min(4, stars);
    this.spawnTimer -= dt;
    if (this.units.length < want && this.spawnTimer <= 0) {
      this.spawnTimer = 4;
      this.spawnUnit(playerPos);
    }
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      const far = u.car.position.distanceTo(playerPos) > 230;
      if ((this.level.stars === 0 && u.car.position.distanceTo(playerPos) > 60) || far) {
        this.removeUnit(u);
        this.units.splice(i, 1);
        continue;
      }
      this.driveUnit(u, dt, playerPos, playerCar);
    }

    // Festnahme im Auto: langsam + Streife direkt daneben
    if (stars > 0 && playerCar && Math.abs(playerCar.speed) < 2 && this.units.some((u) => u.car.position.distanceTo(playerPos) < 7)) {
      this.bustTimer += dt;
      if (this.bustTimer > 3) {
        this.bustTimer = 0;
        return 'busted';
      }
    } else this.bustTimer = Math.max(0, this.bustTimer - dt);
    return escaped ? 'escaped' : null;
  }

  private driveUnit(u: Unit, dt: number, target: THREE.Vector3, playerCar: Vehicle | null): void {
    const car = u.car;
    const stars = this.level.stars;
    car.siren = stars > 0;
    const dist = car.position.distanceTo(target);

    // Zu Fuß weitermachen, wenn nah und Spieler nicht im Auto
    if (!playerCar && dist < 16 && stars > 0 && !u.deployed) {
      u.deployed = true;
      for (let k = 0; k < Math.min(2, 1 + Math.floor(stars / 2)); k++) {
        const o = new Character('police', policeOutfit(this.rng.int(0, 1e9)), 80 + stars * 10, '#4aa3ff', 'Polizei');
        o.position.copy(car.doorPosition()).add(new THREE.Vector3(k * 0.9, 0, 0));
        this.ctx.scene.add(o.object);
        u.officers.push(o);
        this.ctx.rivals.push(o);
      }
    }

    let input: DriveInput = { throttle: 0, steer: 0, handbrake: false };
    if (!u.deployed || playerCar) {
      u.routeT -= dt;
      if (u.routeT <= 0 || !u.route.length) {
        u.routeT = 1.2;
        u.route = dist < 45 ? [target.clone()] : this.graph.route(car.position.x, car.position.z, target.x, target.z);
        // ersten Punkt überspringen, wenn er hinter uns liegt
        if (u.route.length > 1 && u.route[0].distanceTo(car.position) < 12) u.route.shift();
      }
      const wp = u.route[0];
      if (wp && wp.distanceTo(car.position) < 7 && u.route.length > 1) u.route.shift();
      const aim = u.route[0] ?? target;
      let diff = Math.atan2(aim.x - car.position.x, aim.z - car.position.z) - car.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (u.reverse > 0) {
        u.reverse -= dt;
        input = { throttle: -1, steer: diff > 0 ? 1 : -1, handbrake: false };
      } else {
        const sharp = Math.abs(diff) > 0.9;
        input = {
          throttle: stars === 0 ? 0 : sharp && car.speed > 12 ? -0.6 : dist < 8 && !playerCar ? -1 : 1,
          steer: THREE.MathUtils.clamp(-diff * 2.2, -1, 1),
          handbrake: sharp && car.speed > 16,
        };
        if (car.speed < 1.2 && input.throttle > 0) {
          u.stuck += dt;
          if (u.stuck > 1.4) { u.stuck = 0; u.reverse = 1.1; }
        } else u.stuck = 0;
      }
    } else {
      input = { throttle: -1, steer: 0, handbrake: true };
    }
    car.drive(dt, input, this.city);
    car.updateVisual(dt, this.city);

    // Polizisten zu Fuß: verfolgen und zuschlagen
    for (const o of [...u.officers]) {
      if (!o.alive) { o.update(dt, this.city); continue; }
      const p = this.ctx.player;
      const d = o.position.distanceTo(p.position);
      const armed = stars >= ARMED_STARS;
      o.setWeapon(armed ? 'pistol' : 'fists');
      const clear = armed && d > 3 && d < 20 && !this.city.collision.blocked(o.position.x, o.position.z, p.position.x, p.position.z);
      if (stars > 0 && p.alive && !p.inVehicle && clear) {
        // aus der Entfernung schießen: stehen bleiben, zielen, Feuerstoß
        if (d > 13) o.move(p.position.clone().sub(o.position), 4.2, dt);
        else o.speed = 0;
        o.faceTowards(p.position);
        o.aim(0.8);
        if (o.canAttack()) {
          o.attackCooldown = 0.9 + this.rng.next() * 0.7;
          const hit = this.rng.next() < 0.62 - d * 0.015;
          if (hit) p.takeDamage(4 + stars * 1.5, o.position);
          o.flash();
          this.onShot?.(o, p.position, hit);
        }
      } else if (stars > 0 && p.alive && !p.inVehicle && d < 40) {
        if (d > 1.6) o.move(p.position.clone().sub(o.position), 6.4, dt);
        else {
          o.speed = 0;
          o.faceTowards(p.position);
          if (o.canAttack()) o.attack(p, 9 + stars * 2, 0.8);
        }
      } else {
        // zurück zum Wagen und einsteigen
        const door = car.doorPosition();
        if (o.position.distanceTo(door) > 1.5) o.move(door.sub(o.position), 5, dt);
        else if (stars === 0 || p.inVehicle) {
          o.dispose();
          u.officers.splice(u.officers.indexOf(o), 1);
          const ri = this.ctx.rivals.indexOf(o);
          if (ri >= 0) this.ctx.rivals.splice(ri, 1);
          if (!u.officers.length) u.deployed = false;
          continue;
        }
      }
      o.update(dt, this.city);
    }
  }
}
