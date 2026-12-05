// Passanten: laufen um die Blöcke und über die Strandpromenade, bleiben mal stehen,
// fliehen bei Gewalt in der Nähe. Nur in der Nähe des Spielers aktiv (recycelt).
import * as THREE from 'three';
import { Random } from '../core/Random';
import { Character } from '../entities/Character';
import { CITY, type City } from '../world/City';
import { civilianOutfit, CREW_NAMES } from './Factions';

interface Walker {
  c: Character;
  route: THREE.Vector3[];
  idx: number;
  speed: number;
  pause: number;
  flee: number;
  fleeFrom: THREE.Vector3;
}

export class Pedestrians {
  readonly walkers: Walker[] = [];
  private rng = new Random(321);

  constructor(private scene: THREE.Scene, private city: City, private max: number) {}

  get characters(): Character[] {
    return this.walkers.map((w) => w.c);
  }

  setMax(n: number): void {
    this.max = n;
  }

  /** Route: Rechteck um einen Block auf dem Gehweg oder Strecke über die Promenade */
  private makeRoute(near: THREE.Vector3): THREE.Vector3[] | null {
    if (this.rng.chance(0.2) && near.x > CITY.half - 80) {
      const x = CITY.half + this.rng.range(2, 5);
      const z0 = THREE.MathUtils.clamp(near.z + this.rng.range(-110, 110), -CITY.half, CITY.half);
      const z1 = THREE.MathUtils.clamp(z0 + this.rng.range(-120, 120), -CITY.half, CITY.half);
      return [new THREE.Vector3(x, 0, z0), new THREE.Vector3(x, 0, z1)];
    }
    const cands = this.city.blocks.filter((b) => {
      const d = Math.hypot(b.cx - near.x, b.cz - near.z);
      return d > 25 && d < 120;
    });
    if (!cands.length) return null;
    const b = this.rng.pick(cands);
    const ins = 1.6;
    const pts = [
      new THREE.Vector3(b.x0 + ins, 0, b.z0 + ins), new THREE.Vector3(b.x1 - ins, 0, b.z0 + ins),
      new THREE.Vector3(b.x1 - ins, 0, b.z1 - ins), new THREE.Vector3(b.x0 + ins, 0, b.z1 - ins),
    ];
    return this.rng.chance(0.5) ? pts : pts.reverse();
  }

  private spawn(near: THREE.Vector3): void {
    const route = this.makeRoute(near);
    if (!route) return;
    const c = new Character('civilian', civilianOutfit(this.rng.int(0, 1e9)), 40, null, this.rng.pick(CREW_NAMES));
    const idx = this.rng.int(0, route.length - 1);
    const a = route[idx], b = route[(idx + 1) % route.length];
    c.position.copy(a).lerp(b, this.rng.next());
    if (c.position.distanceTo(near) < 22) { c.dispose(); return; }
    this.scene.add(c.object);
    this.walkers.push({ c, route, idx: (idx + 1) % route.length, speed: this.rng.range(1.1, 1.7), pause: 0, flee: 0, fleeFrom: new THREE.Vector3() });
  }

  /** Figur (z. B. aus dem Auto gezerrter Fahrer) als flüchtenden Passanten übernehmen */
  adopt(c: Character, fleeFrom: THREE.Vector3): void {
    const route = this.makeRoute(c.position) ?? [c.position.clone()];
    this.walkers.push({ c, route, idx: 0, speed: this.rng.range(1.1, 1.7), pause: 0, flee: 7, fleeFrom: fleeFrom.clone() });
  }

  /** Gewalt/Schüsse/Unfall bei `at`: Passanten in der Nähe rennen weg. */
  panic(at: THREE.Vector3, radius = 25): void {
    for (const w of this.walkers) {
      if (w.c.alive && w.c.position.distanceTo(at) < radius) {
        w.flee = 6 + Math.random() * 3;
        w.fleeFrom.copy(at);
      }
    }
  }

  update(dt: number, player: THREE.Vector3): void {
    let tries = 0;
    while (this.walkers.length < this.max && tries++ < 3) this.spawn(player);
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      const c = w.c;
      const d = c.position.distanceTo(player);
      if (d > 140 || (!c.alive && c.koTimer > 25 && d > 30)) {
        c.dispose();
        this.walkers.splice(i, 1);
        continue;
      }
      c.object.visible = d < 95;
      if (!c.alive) {
        // wieder aufstehen und davonlaufen
        if (c.koTimer > 14) { c.revive(0.5); w.flee = 8; w.fleeFrom.copy(player); }
        c.update(dt, this.city);
        continue;
      }
      if (w.flee > 0) {
        w.flee -= dt;
        const away = c.position.clone().sub(w.fleeFrom).setY(0);
        c.move(away, 5.2, dt);
      } else if (w.pause > 0) {
        w.pause -= dt;
        c.speed = 0;
      } else {
        const t = w.route[w.idx];
        const to = new THREE.Vector3(t.x - c.position.x, 0, t.z - c.position.z);
        if (to.length() < 0.8) {
          w.idx = (w.idx + 1) % w.route.length;
          if (this.rng.chance(0.25)) w.pause = this.rng.range(1.5, 5);
        } else c.move(to, w.speed, dt, 6);
      }
      c.update(dt, this.city);
    }
  }
}
