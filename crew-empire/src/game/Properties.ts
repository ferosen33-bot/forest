// Wohnungen: schwebende Haus-Symbole an den Eingängen, Kauf und Besitz.
import * as THREE from 'three';
import type { City, PropertyDef } from '../world/City';
import type { GameContext } from './Context';

export class Properties {
  private markers = new Map<string, { g: THREE.Group; mat: THREE.MeshBasicMaterial }>();
  private time = 0;

  constructor(private ctx: GameContext, private city: City) {
    for (const p of city.properties) {
      const g = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 2, 2), transparent: true, opacity: 0.9 });
      // kleines Haus: Würfel + Dach
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.5), mat);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.32, 4).rotateY(Math.PI / 4), mat);
      roof.position.y = 0.36;
      g.add(body, roof);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 0.95, 32).rotateX(-Math.PI / 2), mat);
      ring.position.y = -2.25;
      g.add(ring);
      g.position.copy(p.door).add(new THREE.Vector3(0, 2.3, 0));
      ctx.scene.add(g);
      this.markers.set(p.id, { g, mat });
    }
  }

  get all(): PropertyDef[] {
    return this.city.properties;
  }

  owned(id: string): boolean {
    return this.ctx.state.ownedProperties.includes(id);
  }

  /** Wohnungstür in Reichweite */
  near(p: THREE.Vector3, range = 2.2): PropertyDef | null {
    for (const d of this.city.properties) if (Math.hypot(d.door.x - p.x, d.door.z - p.z) < range) return d;
    return null;
  }

  /** nächste eigene Wohnung (z. B. als Startpunkt nach K.O.) */
  nearestOwned(p: THREE.Vector3): PropertyDef | null {
    let best: PropertyDef | null = null;
    let bd = Infinity;
    for (const d of this.city.properties) {
      if (!this.owned(d.id)) continue;
      const dist = d.door.distanceTo(p);
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  }

  buy(d: PropertyDef): boolean {
    const s = this.ctx.state;
    if (this.owned(d.id)) return true;
    if (s.cash < d.price) {
      this.ctx.bus.emit('toast', { text: `Zu wenig Geld – ${d.name} kostet ${d.price.toLocaleString('de-DE')} $`, kind: 'bad' });
      return false;
    }
    s.cash -= d.price;
    s.ownedProperties.push(d.id);
    this.ctx.bus.emit('toast', { text: `🏠 ${d.name} gehört jetzt dir!`, kind: 'level' });
    this.ctx.reward(100 + d.tier * 150, 0, d.door);
    return true;
  }

  update(dt: number, visible: boolean): void {
    this.time += dt;
    for (const d of this.city.properties) {
      const m = this.markers.get(d.id)!;
      m.g.visible = visible;
      m.g.rotation.y += dt * 1.2;
      m.g.position.y = d.door.y + 2.3 + Math.sin(this.time * 2 + d.tier) * 0.12;
      if (this.owned(d.id)) m.mat.color.setRGB(0.4, 2.6, 1.0);
      else m.mat.color.setRGB(2.2, 2.2, 2.2);
    }
  }
}
