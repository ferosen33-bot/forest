// Aufträge: An einer Telefonzelle annehmen, Ware in der Zeit zum Ziel bringen.
// Vorlage für weitere Auftragsarten (Überfall, Eskorte, Rennen ...).
import * as THREE from 'three';
import { BALANCE } from '../config';
import type { GameContext } from './Context';

interface JobGiver {
  position: THREE.Vector3;
  group: THREE.Group;
}

export interface ActiveJob {
  target: THREE.Vector3;
  timeLeft: number;
  reward: { xp: number; cash: number };
  label: string;
}

const CARGO = ['ein Päckchen', 'eine Sporttasche', 'einen Koffer', 'eine Lieferung Sneaker', 'einen Umschlag', 'Ersatzteile'];

export class Jobs {
  readonly givers: JobGiver[] = [];
  active: ActiveJob | null = null;
  private marker: THREE.Group;
  private time = 0;

  constructor(private ctx: GameContext) {
    for (let i = 0; i < 3; i++) this.givers.push(this.makeGiver());
    this.marker = this.makeTargetMarker();
    this.marker.visible = false;
    ctx.scene.add(this.marker);
  }

  private randomSidewalkSpot(minDistFrom?: THREE.Vector3, minDist = 0): THREE.Vector3 {
    const { city } = this.ctx;
    for (let tries = 0; tries < 50; tries++) {
      const b = city.blocks[Math.floor(Math.random() * city.blocks.length)];
      const side = Math.floor(Math.random() * 4);
      const t = 0.2 + Math.random() * 0.6;
      const inset = 1.6;
      const p = new THREE.Vector3();
      if (side === 0) p.set(b.x0 + (b.x1 - b.x0) * t, 0, b.z1 - inset);
      else if (side === 1) p.set(b.x1 - inset, 0, b.z0 + (b.z1 - b.z0) * t);
      else if (side === 2) p.set(b.x0 + (b.x1 - b.x0) * t, 0, b.z0 + inset);
      else p.set(b.x0 + inset, 0, b.z0 + (b.z1 - b.z0) * t);
      p.y = city.groundHeight(p.x, p.z);
      if (!minDistFrom || p.distanceTo(minDistFrom) >= minDist) return p;
    }
    return city.spawnPoint.clone();
  }

  private makeGiver(): JobGiver {
    const g = new THREE.Group();
    const frame = new THREE.MeshStandardMaterial({ color: '#1d2a33', metalness: 0.7, roughness: 0.35 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#9fd8ff', roughness: 0.05, transmission: 0, transparent: true, opacity: 0.25, envMapIntensity: 2 });
    const booth = new THREE.Group();
    const posts = [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]];
    for (const [x, z] of posts) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.3, 0.08), frame);
      p.position.set(x, 1.15, z);
      p.castShadow = true;
      booth.add(p);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 1.15), frame);
    roof.position.y = 2.33;
    booth.add(roof);
    for (const [x, z, ry] of [[0, -0.5, 0], [-0.5, 0, Math.PI / 2], [0.5, 0, Math.PI / 2]] as const) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 2.1), glass);
      pane.position.set(x, 1.12, z);
      pane.rotation.y = ry;
      booth.add(pane);
    }
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.22, 1.0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 2.2, 3) }));
    sign.position.y = 2.2;
    booth.add(sign);
    g.add(booth);
    // Schwebendes Symbol als Hinweis
    const icon = new THREE.Mesh(new THREE.OctahedronGeometry(0.28), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.5, 3.5) }));
    icon.position.y = 3.1;
    icon.name = 'icon';
    g.add(icon);
    const pos = this.randomSidewalkSpot(this.ctx.city.spawnPoint, 25);
    g.position.copy(pos);
    this.ctx.scene.add(g);
    return { position: pos, group: g };
  }

  private makeTargetMarker(): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 2.4, 3.2), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 3, 32, 1, true).translate(0, 1.5, 0), mat);
    g.add(cyl);
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.9, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.6, 2.8, 3.6) }));
    arrow.position.y = 4.2;
    arrow.name = 'arrow';
    g.add(arrow);
    return g;
  }

  /** Ist der Boss an einer Telefonzelle? */
  giverInRange(p: THREE.Vector3): JobGiver | null {
    if (this.active) return null;
    return this.givers.find((g) => g.position.distanceTo(p) < 2.6) ?? null;
  }

  accept(giver: JobGiver): void {
    const target = this.randomSidewalkSpot(giver.position, 90);
    const dist = target.distanceTo(giver.position);
    const lvl = this.ctx.state.level;
    const base = BALANCE.rewards.jobBase;
    const k = dist / 100;
    this.active = {
      target,
      timeLeft: Math.round(dist / 4.5 + 15),
      reward: { xp: Math.round(base.xp * k * (1 + lvl * 0.1)), cash: Math.round(base.cash * k * (1 + lvl * 0.15)) },
      label: CARGO[Math.floor(Math.random() * CARGO.length)],
    };
    this.marker.position.copy(target);
    this.marker.visible = true;
    // Telefonzelle zieht um
    const np = this.randomSidewalkSpot(target, 40);
    giver.position.copy(np);
    giver.group.position.copy(np);
    this.ctx.bus.emit('toast', { text: `Bring ${this.active.label} zum Ziel – ${this.active.timeLeft} s!`, kind: 'info' });
  }

  update(dt: number): void {
    this.time += dt;
    for (const g of this.givers) {
      const icon = g.group.getObjectByName('icon');
      if (icon) {
        icon.rotation.y += dt * 2;
        icon.position.y = 3.1 + Math.sin(this.time * 2) * 0.15;
        icon.visible = !this.active;
      }
    }
    const arrow = this.marker.getObjectByName('arrow');
    if (arrow) arrow.position.y = 4.2 + Math.sin(this.time * 3) * 0.3;

    const job = this.active;
    if (!job) return;
    job.timeLeft -= dt;
    const p = this.ctx.player.position;
    if (Math.hypot(p.x - job.target.x, p.z - job.target.z) < 2.2) {
      this.ctx.state.jobsDone++;
      this.ctx.bus.emit('toast', { text: 'Auftrag erledigt!', kind: 'good' });
      this.ctx.reward(job.reward.xp, job.reward.cash, job.target);
      this.finish();
    } else if (job.timeLeft <= 0) {
      this.ctx.bus.emit('toast', { text: 'Zu spät – Auftrag gescheitert', kind: 'bad' });
      this.finish();
    }
  }

  cancel(): void {
    if (this.active) this.finish();
  }

  private finish(): void {
    this.active = null;
    this.marker.visible = false;
  }
}
