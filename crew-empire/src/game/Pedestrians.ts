// Passanten: laufen von Ecke zu Ecke über die Gehwege, warten an der Fußgängerampel und gehen
// bei Grün über den Zebrastreifen; dazu Spaziergänger auf der Strandpromenade. Sie bleiben mal stehen,
// fliehen bei Gewalt in der Nähe. Nur in der Nähe des Spielers aktiv (recycelt).
import * as THREE from 'three';
import { Random } from '../core/Random';
import { Character } from '../entities/Character';
import { CITY, type City } from '../world/City';
import { lineX, lineZ, TOWNS, townOfPoint } from '../world/WorldMap';
import { civilianOutfit, CREW_NAMES } from './Factions';
import { cornerPos, crossingPoints, legsFrom, nearestCorner, sameCorner, type Corner, type Crossing, type GridSpec } from './Sidewalks';

interface Step {
  x: number;
  z: number;
  /** vor dem Betreten der Fahrbahn: auf Grün warten */
  wait?: Crossing;
  /** auf dem Zebrastreifen (bei blinkendem Grün schneller gehen) */
  cross?: Crossing;
}

interface Walker {
  c: Character;
  steps: Step[];
  /** Ecke, auf die der Passant gerade zuläuft (null = Promenade) */
  corner: Corner | null;
  prev: Corner | null;
  promenade: [number, number][] | null;
  speed: number;
  pause: number;
  /** Reaktionszeit, wenn die Ampel auf Grün springt */
  react: number;
  flee: number;
  fleeFrom: THREE.Vector3;
  /** Gehweg-Raster (Solara Bay mit Ampeln oder Kleinstadt ohne) */
  grid: Grid;
}

/** Raster einer Stadt; `lights` = es gibt Fußgängerampeln */
interface Grid extends GridSpec { lights: boolean; town: string }

export class Pedestrians {
  readonly walkers: Walker[] = [];
  private rng = new Random(321);
  private grid: Grid;
  private grids = new Map<string, Grid>();
  private tmp = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private city: City, private max: number) {
    this.grid = { centers: city.roadCenters, road: CITY.road, lights: true, town: 'solara' };
    this.grids.set('solara', this.grid);
    for (const t of TOWNS) {
      if (t.id === 'solara') continue;
      const xs: number[] = [], zs: number[] = [];
      for (let i = t.i0; i <= t.i1; i++) xs.push(lineX(i));
      for (let k = t.k0; k <= t.k1; k++) zs.push(lineZ(k));
      this.grids.set(t.id, { centers: xs, zs, road: 14, lights: false, town: t.id });
    }
  }

  /** Raster der Stadt, in der/nahe der man ist (null = auf dem Land) */
  private gridNear(p: THREE.Vector3): Grid | null {
    const t = townOfPoint(p.x, p.z, 140);
    return t ? this.grids.get(t.id) ?? null : null;
  }

  get characters(): Character[] {
    return this.walkers.map((w) => w.c);
  }

  setMax(n: number): void {
    this.max = n;
  }

  /** Nächsten Wegabschnitt ab der aktuellen Ecke planen: am Block entlang oder über die Straße */
  private plan(w: Walker): void {
    if (w.promenade) {
      w.promenade.reverse();
      for (const [x, z] of w.promenade) w.steps.push({ x, z });
      return;
    }
    const from = w.corner!;
    const g = w.grid;
    let legs = legsFrom(from, g);
    if (w.prev && legs.length > 1) legs = legs.filter((l) => !sameCorner(l.to, w.prev!));
    const cross = legs.filter((l) => l.crossing);
    const leg = cross.length && this.rng.chance(0.45) ? this.rng.pick(cross) : this.rng.pick(legs);
    if (leg.crossing) {
      const [[wx, wz], [ex, ez]] = crossingPoints(from, leg, g, this.rng.range(-0.4, 0.9));
      w.steps.push({ x: wx, z: wz, wait: leg.crossing }, { x: ex, z: ez, cross: leg.crossing });
    }
    const [tx, tz] = cornerPos(leg.to, g);
    w.steps.push({ x: tx + this.rng.range(-0.3, 0.3), z: tz + this.rng.range(-0.3, 0.3) });
    w.prev = from;
    w.corner = leg.to;
  }

  private spawn(near: THREE.Vector3): void {
    const c = new Character('civilian', civilianOutfit(this.rng.int(0, 1e9)), 40, null, this.rng.pick(CREW_NAMES));
    const grid = this.gridNear(near);
    if (!grid) { c.dispose(); return; }
    const w: Walker = { c, steps: [], corner: null, prev: null, promenade: null, speed: this.rng.range(1.1, 1.7), pause: 0, react: 0, flee: 0, fleeFrom: new THREE.Vector3(), grid };
    if (grid.lights && this.rng.chance(0.2) && near.x > CITY.half - 80) {
      // Strandpromenade
      const x = CITY.half + this.rng.range(2, 5);
      const z0 = THREE.MathUtils.clamp(near.z + this.rng.range(-110, 110), -CITY.half, CITY.half);
      const z1 = THREE.MathUtils.clamp(z0 + this.rng.range(-120, 120), -CITY.half, CITY.half);
      w.promenade = [[x, z0], [x, z1]];
      c.position.set(x, 0, THREE.MathUtils.lerp(z0, z1, this.rng.next()));
      w.steps.push({ x, z: z1 });
    } else {
      // irgendwo auf einem Gehweg-Abschnitt zwischen zwei Ecken
      // Blöcke des Rasters (Index ix/iz) in passender Entfernung
      const zs = grid.zs ?? grid.centers;
      const cands: { ix: number; iz: number }[] = [];
      for (let ix = 0; ix < grid.centers.length - 1; ix++) {
        for (let iz = 0; iz < zs.length - 1; iz++) {
          const d = Math.hypot((grid.centers[ix] + grid.centers[ix + 1]) / 2 - near.x, (zs[iz] + zs[iz + 1]) / 2 - near.z);
          if (d > 25 && d < 120) cands.push({ ix, iz });
        }
      }
      if (!cands.length) { c.dispose(); return; }
      const b = this.rng.pick(cands);
      const a: Corner = { ix: b.ix, iz: b.iz, sx: this.rng.chance(0.5) ? 1 : 0, sz: this.rng.chance(0.5) ? 1 : 0 };
      const to: Corner = this.rng.chance(0.5) ? { ...a, sx: (1 - a.sx) as 0 | 1 } : { ...a, sz: (1 - a.sz) as 0 | 1 };
      const [ax, az] = cornerPos(a, grid), [tx, tz] = cornerPos(to, grid);
      const t = this.rng.next();
      c.position.set(ax + (tx - ax) * t, 0, az + (tz - az) * t);
      w.steps.push({ x: tx, z: tz });
      w.corner = to;
      w.prev = a;
    }
    if (c.position.distanceTo(near) < 22) { c.dispose(); return; }
    c.position.y = this.city.groundHeight(c.position.x, c.position.z);
    this.scene.add(c.object);
    this.walkers.push(w);
  }

  /** Figur (z. B. aus dem Auto gezerrter Fahrer) als flüchtenden Passanten übernehmen */
  adopt(c: Character, fleeFrom: THREE.Vector3): void {
    const grid = this.gridNear(c.position) ?? this.grid;
    const corner = nearestCorner(c.position.x, c.position.z, grid);
    const [x, z] = cornerPos(corner, grid);
    this.walkers.push({ c, steps: [{ x, z }], corner, prev: null, promenade: null, speed: this.rng.range(1.1, 1.7), pause: 0, react: 0, flee: 7, fleeFrom: fleeFrom.clone(), grid });
  }

  /** Gewalt/Schüsse/Unfall bei `at`: Passanten in der Nähe rennen weg. */
  panic(at: THREE.Vector3, radius = 25): void {
    for (const w of this.walkers) {
      if (w.c.alive && w.c.position.distanceTo(at) < radius) {
        w.flee = 6 + Math.random() * 3;
        w.fleeFrom.copy(at);
      }
    }
    this.onPanic?.(at, radius);
  }

  /** Gewalt auch an Sitzende/Wartende und Tauben weitergeben */
  onPanic?: (at: THREE.Vector3, radius: number) => void;

  /** Nach dem Weglaufen zurück ins Wegenetz: zur nächsten Ecke */
  private rejoin(w: Walker): void {
    if (w.promenade) {
      w.steps = [{ x: w.promenade[1][0], z: w.promenade[1][1] }];
      return;
    }
    const corner = nearestCorner(w.c.position.x, w.c.position.z, w.grid);
    const [x, z] = cornerPos(corner, w.grid);
    w.steps = [{ x, z }];
    w.corner = corner;
    w.prev = null;
  }

  update(dt: number, player: THREE.Vector3): void {
    let tries = 0;
    while (this.walkers.length < this.max && tries++ < 3) this.spawn(player);
    const signals = this.city.signals;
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
      if (c.exiting) {
        // rutscht gerade aus dem Auto – erst danach losrennen
        c.speed = 0;
        c.update(dt, this.city);
        continue;
      }
      if (w.flee > 0) {
        w.flee -= dt;
        const away = c.position.clone().sub(w.fleeFrom).setY(0);
        c.move(away, 5.2, dt);
        if (w.flee <= 0) this.rejoin(w);
      } else if (w.pause > 0) {
        w.pause -= dt;
        c.speed = 0;
      } else {
        if (!w.steps.length) this.plan(w);
        const st = w.steps[0];
        const to = this.tmp.set(st.x - c.position.x, 0, st.z - c.position.z);
        const arrived = to.length() < (st.wait || st.cross ? 0.35 : 0.7);
        if (st.wait && arrived) {
          // an der Bordsteinkante: zur anderen Straßenseite schauen und auf Grün warten
          const nx = w.steps[1];
          if (nx) c.turnTowards(Math.atan2(nx.x - c.position.x, nx.z - c.position.z), 5 * dt);
          c.speed = 0;
          // Kleinstadt ohne Fußgängerampel: kurz links und rechts schauen, dann gehen
          const s = w.grid.lights ? signals.walk(st.wait.i, st.wait.k, st.wait.axis) : 'walk';
          if (s === 'walk') {
            if (w.react <= 0) w.react = this.rng.range(0.25, 1.4);
            else if ((w.react -= dt) <= 0) { w.react = 0; w.steps.shift(); }
          } else w.react = 0;
        } else if (arrived) {
          w.steps.shift();
          if (!w.steps.length && !w.promenade && this.rng.chance(0.12)) w.pause = this.rng.range(1.5, 4);
        } else {
          // auf dem Zebrastreifen bei Blinken oder Rot zügig weitergehen
          let v = w.speed;
          if (st.cross && w.grid.lights && signals.walk(st.cross.i, st.cross.k, st.cross.axis) !== 'walk') v *= 1.6;
          c.move(to, v, dt, 6);
        }
      }
      c.update(dt, this.city);
    }
  }
}
