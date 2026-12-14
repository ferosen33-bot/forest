// Taxi-Job (RP-Beruf): Im Taxi warten Fahrgäste am Straßenrand. Anhalten, einsteigen lassen,
// ans Ziel fahren – bezahlt wird nach Strecke, mit Bonus für schnelle Fahrten.
import * as THREE from 'three';
import { Character } from '../entities/Character';
import type { Vehicle } from '../entities/Vehicle';
import { townOfPoint } from '../world/WorldMap';
import type { GameContext } from './Context';
import { civilianOutfit } from './Factions';

type Phase = 'idle' | 'pickup' | 'ride';

export class Taxi {
  phase: Phase = 'idle';
  private passenger: Character | null = null;
  private pickupPos = new THREE.Vector3();
  readonly target = new THREE.Vector3();
  private startPos = new THREE.Vector3();
  timer = 0;
  private marker: THREE.Mesh;
  private cooldown = 0;

  constructor(private ctx: GameContext) {
    this.marker = new THREE.Mesh(
      new THREE.CylinderGeometry(2.2, 2.2, 2.5, 32, 1, true).translate(0, 1.25, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.3, 0.4), transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    this.marker.visible = false;
    ctx.scene.add(this.marker);
  }

  get active(): boolean {
    return this.phase !== 'idle';
  }

  /** aktuelles Ziel für GPS/Minikarte */
  get waypoint(): THREE.Vector3 | null {
    if (this.phase === 'pickup') return this.pickupPos;
    if (this.phase === 'ride') return this.target;
    return null;
  }

  /** Punkt am Gehwegrand eines Blocks (Solara Bay oder Kleinstadt) im Abstand minD..maxD */
  private sidewalkSpot(minFrom: THREE.Vector3, minD: number, maxD: number, overland = false): THREE.Vector3 | null {
    const { city } = this.ctx;
    const pool: { x0: number; z0: number; x1: number; z1: number }[] = overland
      ? [...city.blocks, ...city.towns.blocks].filter((b) => Math.hypot((b.x0 + b.x1) / 2 - minFrom.x, (b.z0 + b.z1) / 2 - minFrom.z) > minD)
      : [...city.blocks, ...city.towns.blocks];
    if (!pool.length) return null;
    for (let t = 0; t < 80; t++) {
      const b = pool[Math.floor(Math.random() * pool.length)];
      const side = Math.floor(Math.random() * 4);
      const u = 0.2 + Math.random() * 0.6;
      const p = new THREE.Vector3();
      if (side === 0) p.set(b.x0 + (b.x1 - b.x0) * u, 0, b.z1 - 0.8);
      else if (side === 1) p.set(b.x1 - 0.8, 0, b.z0 + (b.z1 - b.z0) * u);
      else if (side === 2) p.set(b.x0 + (b.x1 - b.x0) * u, 0, b.z0 + 0.8);
      else p.set(b.x0 + 0.8, 0, b.z0 + (b.z1 - b.z0) * u);
      const d = p.distanceTo(minFrom);
      if (d >= minD && d <= maxD) return p.setY(city.groundHeight(p.x, p.z));
    }
    return null;
  }

  update(dt: number, car: Vehicle | null): void {
    const isTaxi = car?.kind === 'taxi';
    this.marker.rotation.y += dt;
    if (!isTaxi) {
      if (this.phase !== 'idle') this.cancel('Fahrgast ist ausgestiegen – Taxi verlassen');
      return;
    }
    const p = car!.position;
    if (this.phase === 'idle') {
      this.cooldown -= dt;
      if (this.cooldown > 0) return;
      const spot = this.sidewalkSpot(p, 50, 160);
      if (!spot) { this.cooldown = 4; return; } // auf freier Strecke wartet niemand
      this.pickupPos.copy(spot);
      const c = new Character('civilian', civilianOutfit(Math.floor(Math.random() * 1e9)), 40, null, 'Fahrgast');
      c.position.copy(this.pickupPos);
      this.ctx.scene.add(c.object);
      this.passenger = c;
      this.phase = 'pickup';
      this.marker.position.copy(this.pickupPos);
      this.marker.visible = true;
      this.ctx.bus.emit('toast', { text: '🚕 Fahrgast wartet – folge dem gelben Punkt', kind: 'info' });
      return;
    }
    if (this.phase === 'pickup' && this.passenger) {
      const c = this.passenger;
      c.faceTowards(p);
      c.update(dt, this.ctx.city);
      // Winkt dem Taxi
      if (p.distanceTo(this.pickupPos) < 7 && Math.abs(car!.speed) < 2.5) {
        c.dispose();
        this.passenger = null;
        // jede fünfte Fahrt geht über Land in eine andere Stadt
        const far = Math.random() < 0.2 ? this.sidewalkSpot(p, 600, 2200, true) : null;
        this.target.copy(far ?? this.sidewalkSpot(p, 120, 320) ?? this.sidewalkSpot(p, 60, 600) ?? p);
        this.startPos.copy(p);
        const dist = this.target.distanceTo(p);
        this.timer = Math.round(far ? dist / 15 + 40 : dist / 9 + 20);
        this.phase = 'ride';
        this.marker.position.copy(this.target);
        this.ctx.bus.emit('toast', { text: far ? `Überlandfahrt! ${town(this.target)} – ${Math.round(dist)} m, ${this.timer} s` : `Fahrgast eingestiegen – ${Math.round(dist)} m, ${this.timer} s`, kind: 'good' });
      }
      return;
    }
    if (this.phase === 'ride') {
      this.timer -= dt;
      if (p.distanceTo(this.target) < 8 && Math.abs(car!.speed) < 3) {
        const dist = this.startPos.distanceTo(this.target);
        const fast = this.timer > 0;
        const fare = Math.round(35 + Math.min(dist, 600) * 0.55 + Math.max(0, dist - 600) * 0.35 + (fast ? 40 : 0));
        const tip = fast ? Math.round(fare * 0.25) : 0;
        this.ctx.state.taxiFares++;
        this.ctx.bus.emit('toast', { text: fast ? `Fahrt bezahlt + ${tip} $ Trinkgeld!` : 'Fahrt bezahlt (zu spät, kein Trinkgeld)', kind: 'good' });
        this.ctx.reward(Math.round(20 + dist * 0.12), fare + tip, this.target);
        this.phase = 'idle';
        this.marker.visible = false;
        this.cooldown = 3;
      }
    }
  }

  cancel(reason?: string): void {
    if (reason && this.phase !== 'idle') this.ctx.bus.emit('toast', { text: reason, kind: 'bad' });
    this.passenger?.dispose();
    this.passenger = null;
    this.phase = 'idle';
    this.marker.visible = false;
    this.cooldown = 2;
  }
}

function town(p: THREE.Vector3): string {
  return 'nach ' + (townOfPoint(p.x, p.z)?.name ?? 'Solara Bay');
}
