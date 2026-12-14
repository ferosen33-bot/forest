// Stadtleben am Rand der Wege: Leute auf Parkbänken, Wartende an Bushaltestellen, Plaudergruppen vor
// Läden und Gäste an den Tischen der Straßencafés. Nur in der Nähe des Spielers belegt (recycelt);
// bei Gewalt springen alle auf und fliehen als normale Passanten.
import * as THREE from 'three';
import { Character } from '../entities/Character';
import type { RigPose } from '../entities/CharacterModel';
import type { City, HangSpot } from '../world/City';
import { Crowd, type Npc } from '../world/Crowd';
import { civilianOutfit, CREW_NAMES } from './Factions';

const CELL = 40;
const NEAR = 75;
const FAR = 100;

export class Hangouts {
  private crowd: Crowd;
  private grid = new Map<string, HangSpot[]>();
  private active = new Map<HangSpot, Npc[]>();
  private timer = 0;
  private seed = 7;

  constructor(private scene: THREE.Scene, city: City, private max: number, private onFlee: (c: Character, from: THREE.Vector3) => void) {
    this.crowd = new Crowd(scene, city);
    for (const h of city.hangSpots) {
      const k = `${Math.floor(h.x / CELL)},${Math.floor(h.z / CELL)}`;
      let l = this.grid.get(k);
      if (!l) this.grid.set(k, (l = []));
      l.push(h);
    }
  }

  setMax(n: number): void {
    this.max = n;
  }

  get characters(): Character[] {
    return this.crowd.npcs.map((n) => n.ch);
  }

  private rnd(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private count(): number {
    let n = 0;
    for (const l of this.active.values()) n += l.length;
    return n;
  }

  private fill(h: HangSpot): void {
    const people: Npc[] = [];
    const mk = () => new Character('civilian', civilianOutfit(Math.floor(this.rnd() * 1e9)), 40, null, CREW_NAMES[Math.floor(this.rnd() * CREW_NAMES.length)]);
    const tx = Math.cos(h.yaw), tz = -Math.sin(h.yaw);
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
    if (h.kind === 'bench') {
      const n = this.rnd() < 0.45 ? 2 : 1;
      const offs = n === 2 ? [-0.4, 0.4] : [this.rnd() < 0.5 ? -0.35 : 0.35];
      // Sitzfläche etwas vor der Banklehne
      for (const o of offs) people.push(this.crowd.add(mk(), 'guest', 'sit', h.x + tx * o + fx * 0.08, h.z + tz * o + fz * 0.08, h.yaw, 'sit', h.y + 0.44));
    } else if (h.kind === 'cafe') {
      people.push(this.crowd.add(mk(), 'guest', 'sit', h.x, h.z, h.yaw, 'sit', h.y + 0.47));
    } else if (h.kind === 'wait') {
      const n = 1 + Math.floor(this.rnd() * 3);
      for (let i = 0; i < n; i++) {
        const o = -0.9 + (1.8 * (i + 0.5)) / n + (this.rnd() - 0.5) * 0.3;
        const pose: RigPose = (['none', 'phone', 'fold', 'none'] as const)[Math.floor(this.rnd() * 4)];
        people.push(this.crowd.add(mk(), 'guest', 'stand', h.x + tx * o, h.z + tz * o, h.yaw + (this.rnd() - 0.5) * 0.8, pose));
      }
    } else {
      // Plaudergruppe: zwei bis drei Leute im Kreis
      const n = this.rnd() < 0.6 ? 2 : 3;
      const a0 = this.rnd() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * Math.PI * 2;
        const x = h.x + Math.sin(a) * 0.6, z = h.z + Math.cos(a) * 0.6;
        const pose: RigPose = i === 0 ? 'talk' : (['none', 'fold', 'talk', 'phone'] as const)[Math.floor(this.rnd() * 4)];
        people.push(this.crowd.add(mk(), 'guest', 'stand', x, z, a + Math.PI, pose));
      }
    }
    for (const p of people) p.ch.position.y = h.y;
    this.active.set(h, people);
  }

  private release(h: HangSpot): void {
    for (const n of this.active.get(h) ?? []) {
      this.crowd.remove(n);
      n.ch.dispose();
    }
    this.active.delete(h);
  }

  /** Gewalt bei `at`: alle in der Nähe springen auf und rennen weg */
  panic(at: THREE.Vector3, radius = 25): void {
    for (const [h, list] of this.active) {
      if (Math.hypot(h.x - at.x, h.z - at.z) > radius) continue;
      for (const n of list) {
        this.crowd.remove(n);
        n.ch.model.setPose('none');
        n.ch.position.set(n.x, h.y, n.z);
        this.scene.add(n.ch.object);
        this.onFlee(n.ch, at);
      }
      this.active.delete(h);
    }
  }

  /** `scale` = Anteil der Plätze, die belegt sind (nachts weniger) */
  update(dt: number, player: THREE.Vector3, scale = 1): void {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.8;
      for (const h of [...this.active.keys()]) if (Math.hypot(h.x - player.x, h.z - player.z) > FAR) this.release(h);
      const want = Math.round(this.max * scale);
      let have = this.count();
      if (have < want) {
        const cx = Math.floor(player.x / CELL), cz = Math.floor(player.z / CELL);
        const cands: { h: HangSpot; d: number }[] = [];
        for (let a = cx - 2; a <= cx + 2; a++) for (let b = cz - 2; b <= cz + 2; b++) {
          for (const h of this.grid.get(`${a},${b}`) ?? []) {
            if (this.active.has(h)) continue;
            const d = Math.hypot(h.x - player.x, h.z - player.z);
            if (d < NEAR && d > 2.5) cands.push({ h, d: d + this.rnd() * 30 });
          }
        }
        // nahe Plätze zuerst (mit etwas Zufall), damit es dort lebt, wo man hinschaut
        cands.sort((a, b) => a.d - b.d);
        for (const { h } of cands) {
          if (have >= want) break;
          this.fill(h);
          have = this.count();
        }
      }
    }
    for (const list of this.active.values()) for (const n of list) n.ch.object.visible = Math.hypot(n.x - player.x, n.z - player.z) < 90;
    this.crowd.update(dt, player);
  }

  dispose(): void {
    for (const h of [...this.active.keys()]) this.release(h);
    this.crowd.dispose();
  }
}
