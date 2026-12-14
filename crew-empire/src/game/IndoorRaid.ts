// Polizei folgt in Gebäude: Wer mit Fahndung (und gesehen) einen Laden, ein Büro, eine Wohnung oder
// eine Praxis betritt oder drinnen ein Verbrechen begeht, bekommt nach kurzer Zeit Besuch durch die
// Eingangstür. Die Beamten verfolgen dich durch den Raum, ab drei Sternen schießen sie. Hände hoch
// neben einem Beamten = Festnahme. Wer sich unbemerkt versteckt, kann die Fahndung drinnen aussitzen.
import * as THREE from 'three';
import { Character, type Ground } from '../entities/Character';
import type { CollisionWorld } from '../world/Collision';
import { policeOutfit } from './Factions';
import { ARMED_STARS, type Police } from './Wanted';

export interface RaidRoom {
  /** Kennung des Raums (wechselt bei jedem Betreten) */
  readonly key: object;
  readonly ground: Ground;
  readonly collision: CollisionWorld;
  /** Eingangstür, durch die die Polizei kommt */
  readonly entry: THREE.Vector3;
}

export interface RaidHost {
  readonly scene: THREE.Scene;
  readonly player: Character;
  readonly rivals: Character[];
  readonly police: Police;
  room(): RaidRoom | null;
  /** Spieler hält die Hände hoch? */
  surrendering(): boolean;
  /** Spieler ist selbst im Polizeidienst */
  onDuty(): boolean;
  busted(): void;
  toast(text: string, kind: 'good' | 'bad' | 'info'): void;
  shot(o: Character, to: THREE.Vector3, hit: boolean): void;
  siren(): void;
}

export class IndoorRaid {
  readonly officers: Character[] = [];
  private key: object | null = null;
  private timer = -1;
  private waves = 0;
  private seed = 1;

  constructor(private h: RaidHost) {}

  /** Sekunden bis zum Eintreffen (mehr Sterne = schneller) */
  static delay(stars: number): number {
    return Math.max(5, 16 - stars * 2.2);
  }

  private rnd(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  get active(): boolean {
    return this.officers.some((o) => o.alive);
  }

  update(dt: number): void {
    const h = this.h;
    const r = h.room();
    const lvl = h.police.level;
    const stars = lvl.stars;
    if (!r || h.onDuty()) { this.clear(); return; }
    if (r.key !== this.key) {
      // neuer Raum: Kommt die Polizei hinterher? Nur, wenn sie dich gerade noch gesehen hat
      this.clear();
      this.key = r.key;
      this.timer = stars > 0 && lvl.hidden < 4 ? IndoorRaid.delay(stars) : -1;
      if (this.timer > 0) h.toast('🚨 Die Polizei hat gesehen, wo du hineingegangen bist!', 'bad');
    }
    if (stars === 0) {
      // Fahndung vorbei: Beamte ziehen ab
      if (this.officers.length) this.clear();
      this.timer = -1;
      return;
    }
    // Verbrechen drinnen (oder neue Sterne): Einsatz beginnt
    if (this.timer < 0 && !this.officers.length && lvl.hidden < 1) this.timer = IndoorRaid.delay(stars);
    const alive = this.officers.filter((o) => o.alive).length;
    if (alive > 0) lvl.hidden = 0; // die Beamten sehen dich
    if (this.timer > 0) {
      this.timer -= dt;
      if (this.timer <= 0) {
        if (this.waves < 2 + stars && alive < Math.min(3, stars + 1)) {
          this.spawn(r, Math.min(2, 1 + Math.floor(stars / 2)), stars);
          this.waves++;
        }
        this.timer = 20;
      }
    }
    this.drive(dt, r, stars);
  }

  private spawn(r: RaidRoom, n: number, stars: number): void {
    const h = this.h;
    for (let k = 0; k < n; k++) {
      const o = new Character('police', policeOutfit(Math.floor(this.rnd() * 1e9)), 80 + stars * 10, '#4aa3ff', 'Polizei');
      o.position.set(r.entry.x + (k - (n - 1) / 2) * 0.8, r.entry.y, r.entry.z);
      o.heading = Math.atan2(h.player.position.x - o.position.x, h.player.position.z - o.position.z);
      h.scene.add(o.object);
      this.officers.push(o);
      h.rivals.push(o);
    }
    h.siren();
    h.toast(stars >= ARMED_STARS ? '🚔 POLIZEI! Waffe weg und Hände hoch!' : '🚔 Polizei! Hände hoch, du bist festgenommen!', 'bad');
  }

  private drive(dt: number, r: RaidRoom, stars: number): void {
    const h = this.h, p = h.player;
    for (const o of this.officers) {
      if (!o.alive) { o.update(dt, r.ground); continue; }
      const d = o.position.distanceTo(p.position);
      // Hände hoch neben einem Beamten → Festnahme
      if (p.alive && h.surrendering() && d < 2.4) { h.busted(); return; }
      const armed = stars >= ARMED_STARS;
      o.setWeapon(armed ? 'pistol' : 'fists');
      const clear = armed && d > 2.5 && d < 14 && !r.collision.blocked(o.position.x, o.position.z, p.position.x, p.position.z, 0.3);
      if (p.alive && clear && !h.surrendering()) {
        if (d > 9) o.move(p.position.clone().sub(o.position), 3.6, dt);
        else o.speed = 0;
        o.faceTowards(p.position);
        o.aim(0.8);
        if (o.canAttack()) {
          o.attackCooldown = 1.0 + this.rnd() * 0.8;
          const hit = this.rnd() < 0.55 - d * 0.02;
          if (hit) p.takeDamage(4 + stars * 1.5, o.position);
          o.flash();
          h.shot(o, p.position, hit);
        }
      } else if (p.alive) {
        if (d > 1.5) o.move(p.position.clone().sub(o.position), h.surrendering() ? 2.2 : 5.6, dt);
        else {
          o.speed = 0;
          o.faceTowards(p.position);
          if (!h.surrendering() && o.canAttack()) o.attack(p, 9 + stars * 2, 0.8);
        }
      } else o.speed = 0;
      o.update(dt, r.ground);
    }
  }

  clear(): void {
    for (const o of this.officers) {
      o.dispose();
      const i = this.h.rivals.indexOf(o);
      if (i >= 0) this.h.rivals.splice(i, 1);
    }
    this.officers.length = 0;
    this.waves = 0;
    this.key = null;
    this.timer = -1;
  }
}
