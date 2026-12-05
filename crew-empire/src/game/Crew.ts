// Deine Crew: Mitglieder rekrutieren, Formation hinter dem Boss, gemeinsam kämpfen.
import * as THREE from 'three';
import { BALANCE } from '../config';
import { Character } from '../entities/Character';
import { CREW_COLOR, CREW_NAMES, crewOutfit } from './Factions';
import type { GameContext } from './Context';
import { maxCrewSize, recruitCost } from './Progression';

const tmp = new THREE.Vector3();

export class Crew {
  readonly members: Character[] = [];

  constructor(private ctx: GameContext) {
    for (const m of ctx.state.crew) this.spawn(m.name, m.seed, ctx.city.spawnPoint);
  }

  get size(): number {
    return this.members.length;
  }

  get capacity(): number {
    return maxCrewSize(this.ctx.state.level);
  }

  get nextCost(): number {
    return recruitCost(this.members.length);
  }

  /** Gründe, warum gerade nicht rekrutiert werden kann (oder null). */
  recruitBlocker(): string | null {
    if (this.size >= this.capacity) return `Crew voll (${this.size}/${this.capacity}) – steig im Level auf!`;
    if (this.ctx.state.cash < this.nextCost) return `Zu wenig Geld (${this.nextCost} $ nötig)`;
    return null;
  }

  recruit(): boolean {
    const block = this.recruitBlocker();
    if (block) {
      this.ctx.bus.emit('toast', { text: block, kind: 'bad' });
      return false;
    }
    const s = this.ctx.state;
    s.cash -= this.nextCost;
    const used = new Set(this.members.map((m) => m.name));
    const name = CREW_NAMES.find((n) => !used.has(n)) ?? `Mitglied ${this.size + 1}`;
    const seed = Math.floor(Math.random() * 1e9);
    s.crew.push({ name, seed });
    const at = this.ctx.city.hqRecruitPoint.clone().add(new THREE.Vector3(0, 0, 1.5));
    this.spawn(name, seed, at);
    this.ctx.bus.emit('toast', { text: `${name} ist jetzt in deiner Crew!`, kind: 'good' });
    this.ctx.bus.emit('stateChanged');
    this.ctx.save();
    return true;
  }

  private spawn(name: string, seed: number, at: THREE.Vector3): void {
    const c = new Character('crew', crewOutfit(seed), BALANCE.member.maxHp, CREW_COLOR, name);
    c.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3));
    this.members.push(c);
    this.ctx.crew.push(c);
    this.ctx.scene.add(c.object);
  }

  /** Alle zurück zum HQ und wiederbeleben (z. B. nachdem der Boss k.o. ging). */
  regroup(at: THREE.Vector3): void {
    for (const m of this.members) {
      m.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, 2 + Math.random() * 3));
      if (!m.alive) m.revive(0.6);
    }
  }

  update(dt: number): void {
    const { player, rivals, city } = this.ctx;
    const B = BALANCE.member;
    const level = this.ctx.state.level;
    const dmg = B.damage * (1 + (level - 1) * 0.05);

    this.members.forEach((m, i) => {
      if (m.inVehicle) return; // fährt mit dem Boss mit
      if (!m.alive) {
        if (m.koTimer > B.reviveTime) {
          m.revive(0.5);
          this.ctx.bus.emit('toast', { text: `${m.name} ist wieder auf den Beinen`, kind: 'info' });
        }
        m.update(dt, city);
        return;
      }
      // Ziel suchen: nächster Rivale in der Nähe des Bosses
      let target: Character | null = null;
      let best = 11 * 11;
      for (const r of rivals) {
        if (!r.alive) continue;
        const dBoss = r.position.distanceToSquared(player.position);
        if (dBoss > 14 * 14) continue;
        const d = r.position.distanceToSquared(m.position);
        if (d < best) { best = d; target = r; }
      }

      if (target && player.alive) {
        const d = Math.sqrt(best);
        if (d > B.attackRange) {
          m.move(tmp.subVectors(target.position, m.position), B.speed, dt);
        } else {
          m.speed = 0;
          m.faceTowards(target.position);
          if (m.canAttack()) {
            m.attack(target, dmg * (0.8 + Math.random() * 0.4), B.attackCooldown * (0.8 + Math.random() * 0.4));
          }
        }
      } else {
        // Formation: Reihen zu je 3 hinter dem Boss
        const row = Math.floor(i / 3) + 1;
        const col = (i % 3) - 1;
        const back = -1.9 * row;
        const side = col * 1.5;
        const sin = Math.sin(player.heading), cos = Math.cos(player.heading);
        const slot = tmp.set(player.position.x + sin * back + cos * side, 0, player.position.z + cos * back - sin * side);
        const dist = Math.hypot(slot.x - m.position.x, slot.z - m.position.z);
        if (dist > 45) {
          // Zu weit weg (z. B. hinter einem Gebäude hängen geblieben) → aufschließen
          m.position.set(slot.x, m.position.y, slot.z);
        } else if (dist > 0.6) {
          const spd = Math.min(B.speed * 1.1, dist * 2.2 + 1);
          m.move(slot.sub(m.position).setY(0), spd, dt);
        } else {
          m.speed = 0;
          m.turnTowards(player.heading, dt * 4);
        }
        m.heal(dt * 3);
      }
      m.update(dt, city);
    });
  }
}
