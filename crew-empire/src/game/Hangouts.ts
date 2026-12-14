// Stadtleben am Rand der Wege: Leute auf Parkbänken, Wartende an Bushaltestellen, Plaudergruppen vor
// Läden und Gäste an den Tischen der Straßencafés. Wer wo sitzt, hängt nur vom Platz und von der
// Spielstunde ab (die alle Spieler teilen): Jeder sieht dieselben Leute, und wer weggeht und
// zurückkommt, findet sie wieder. Gezeichnet werden nur Plätze in der Nähe. Wer getroffen wird,
// geht zu Boden; die anderen am Platz springen auf und fliehen als normale Passanten.
import * as THREE from 'three';
import { Character } from '../entities/Character';
import type { RigPose } from '../entities/CharacterModel';
import type { City, HangSpot } from '../world/City';
import { Crowd, type Npc } from '../world/Crowd';
import { civilianOutfit, CREW_NAMES } from './Factions';

const CELL = 40;
const NEAR = 80;
const FAR = 105;
/** näher als das wird ein Platz beim Stundenwechsel nicht umbesetzt (man würde es sehen) */
const KEEP = 35;

/** fester Mischer: Platz-Nummer und Stunde → Zufallszahl */
export function hangHash(a: number, b: number): number {
  let h = (Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/** Wahrscheinlichkeit, dass ein Platz der Art `kind` zur Stunde `hour` belegt ist */
export function hangChance(kind: HangSpot['kind'], hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const night = h >= 23 || h < 6;
  switch (kind) {
    case 'cafe': return night ? 0.05 : h < 8 ? 0.35 : h < 11 ? 0.6 : h < 15 ? 0.8 : h < 20 ? 0.65 : 0.4;
    case 'bench': return night ? 0.12 : h < 9 ? 0.4 : h < 19 ? 0.75 : 0.45;
    case 'wait': return night ? 0.15 : h < 9 ? 0.8 : h < 17 ? 0.55 : h < 20 ? 0.75 : 0.35;
    default: return night ? 0.2 : h < 10 ? 0.35 : h < 18 ? 0.6 : 0.7;
  }
}

interface Live { people: Npc[]; slot: number }

export class Hangouts {
  private crowd: Crowd;
  private grid = new Map<string, HangSpot[]>();
  private index = new Map<HangSpot, number>();
  private active = new Map<HangSpot, Live>();
  private timer = 0;
  /** Spielstunde (ganzzahlig) der aktuellen Belegung */
  private slot = -1;
  /** Regenstärke (für alle gleich) und ob ein Platz ein Dach hat: bei Regen bleiben offene Plätze leer */
  rain = 0;
  covered: (h: HangSpot) => boolean = () => false;
  private rainy = false;
  private roof = new Map<HangSpot, boolean>();

  constructor(private scene: THREE.Scene, city: City, private max: number, private onFlee: (c: Character, from: THREE.Vector3) => void) {
    this.crowd = new Crowd(scene, city);
    city.hangSpots.forEach((h, i) => {
      this.index.set(h, i);
      const k = `${Math.floor(h.x / CELL)},${Math.floor(h.z / CELL)}`;
      let l = this.grid.get(k);
      if (!l) this.grid.set(k, (l = []));
      l.push(h);
    });
  }

  setMax(n: number): void {
    this.max = n;
  }

  get characters(): Character[] {
    return this.crowd.npcs.map((n) => n.ch);
  }

  private count(): number {
    let n = 0;
    for (const l of this.active.values()) n += l.people.length;
    return n;
  }

  /** belegt dieser Platz zur Stunde `slot`? */
  private occupied(h: HangSpot, slot: number): boolean {
    return hangHash(this.index.get(h) ?? 0, slot) / 4294967296 < hangChance(h.kind, slot) * this.rainFactor(h);
  }

  /** bei Regen: unter freiem Himmel kaum jemand, an überdachten Plätzen wie sonst */
  private rainFactor(h: HangSpot): number {
    if (!this.rainy) return 1;
    let r = this.roof.get(h);
    if (r === undefined) { r = this.covered(h); this.roof.set(h, r); }
    if (r) return 1;
    return h.kind === 'wait' ? 0.6 : h.kind === 'cafe' ? 0.2 : 0.1;
  }

  private fill(h: HangSpot, slot: number): void {
    const people: Npc[] = [];
    // feste Zahlenfolge je Platz und Stunde → alle Spieler sehen dieselben Leute
    let s = hangHash(this.index.get(h) ?? 0, slot * 31 + 5) || 1;
    const rnd = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    const mk = () => new Character('civilian', civilianOutfit(Math.floor(rnd() * 1e9)), 40, null, CREW_NAMES[Math.floor(rnd() * CREW_NAMES.length)]);
    const tx = Math.cos(h.yaw), tz = -Math.sin(h.yaw);
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
    if (h.kind === 'bench') {
      const n = rnd() < 0.45 ? 2 : 1;
      const offs = n === 2 ? [-0.4, 0.4] : [rnd() < 0.5 ? -0.35 : 0.35];
      // Sitzfläche etwas vor der Banklehne
      for (const o of offs) people.push(this.crowd.add(mk(), 'guest', 'sit', h.x + tx * o + fx * 0.08, h.z + tz * o + fz * 0.08, h.yaw, 'sit', h.y + 0.44));
    } else if (h.kind === 'cafe') {
      people.push(this.crowd.add(mk(), 'guest', 'sit', h.x, h.z, h.yaw, 'sit', h.y + 0.47));
    } else if (h.kind === 'wait') {
      const n = 1 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        const o = -0.9 + (1.8 * (i + 0.5)) / n + (rnd() - 0.5) * 0.3;
        const pose: RigPose = (['none', 'phone', 'fold', 'none'] as const)[Math.floor(rnd() * 4)];
        people.push(this.crowd.add(mk(), 'guest', 'stand', h.x + tx * o, h.z + tz * o, h.yaw + (rnd() - 0.5) * 0.8, pose));
      }
    } else {
      // Plaudergruppe: zwei bis drei Leute im Kreis
      const n = rnd() < 0.6 ? 2 : 3;
      const a0 = rnd() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * Math.PI * 2;
        const x = h.x + Math.sin(a) * 0.6, z = h.z + Math.cos(a) * 0.6;
        const pose: RigPose = i === 0 ? 'talk' : (['none', 'fold', 'talk', 'phone'] as const)[Math.floor(rnd() * 4)];
        people.push(this.crowd.add(mk(), 'guest', 'stand', x, z, a + Math.PI, pose));
      }
    }
    for (const p of people) {
      p.ch.position.y = h.y;
      p.lastHp = p.ch.hp;
    }
    this.active.set(h, { people, slot });
  }

  private release(h: HangSpot): void {
    for (const n of this.active.get(h)?.people ?? []) {
      this.crowd.remove(n);
      n.ch.dispose();
    }
    this.active.delete(h);
  }

  /** Leute eines Platzes aufscheuchen: sie werden zu normalen Passanten (Getroffene bleiben liegen) */
  private scatter(h: HangSpot, list: Npc[], at: THREE.Vector3): void {
    for (const n of list) {
      this.crowd.remove(n);
      if (n.ch.alive) {
        n.ch.model.setPose('none');
        n.ch.position.set(n.x, h.y, n.z);
      }
      this.scene.add(n.ch.object);
      this.onFlee(n.ch, at);
    }
    this.active.delete(h);
  }

  /** Gewalt bei `at`: alle in der Nähe springen auf und rennen weg */
  panic(at: THREE.Vector3, radius = 25): void {
    for (const [h, live] of [...this.active]) {
      if (Math.hypot(h.x - at.x, h.z - at.z) > radius) continue;
      this.scatter(h, live.people, at);
    }
  }

  /** `hours` = Spielzeit (alle Spieler teilen sie) */
  update(dt: number, player: THREE.Vector3, hours: number): void {
    // Treffer: wer verletzt oder k.o. ist, bringt seinen ganzen Platz in Aufruhr
    for (const [h, live] of [...this.active]) {
      const hurt = live.people.find((n) => !n.ch.alive || n.ch.hp < n.lastHp - 0.01);
      if (hurt) {
        const at = hurt.ch.position.clone();
        this.scatter(h, live.people, at);
        this.panic(at, 14);
      }
    }
    const slot = Math.floor(hours);
    this.timer -= dt;
    // Regen setzt ein: wer draußen ohne Dach sitzt, steht auf und geht schnell weg
    const rainy = this.rain > 0.3;
    if (rainy !== this.rainy) {
      this.rainy = rainy;
      if (rainy) {
        for (const [h, live] of [...this.active]) {
          if (this.rainFactor(h) >= 1 || hangHash(this.index.get(h) ?? 0, slot) / 4294967296 < hangChance(h.kind, slot) * this.rainFactor(h)) continue;
          this.scatter(h, live.people, new THREE.Vector3(h.x, h.y, h.z));
        }
      }
      this.timer = 0;
    }
    if (this.timer <= 0 || slot !== this.slot) {
      this.timer = 0.8;
      const hourChanged = slot !== this.slot;
      this.slot = slot;
      for (const [h, live] of [...this.active]) {
        const d = Math.hypot(h.x - player.x, h.z - player.z);
        if (d > FAR) this.release(h);
        // neue Stunde: Plätze außer Sicht neu besetzen (gehen oder kommen)
        else if (hourChanged && live.slot !== slot && d > KEEP && !this.occupied(h, slot)) this.release(h);
        else if (hourChanged && live.slot !== slot && d > KEEP) { this.release(h); this.fill(h, slot); }
      }
      let have = this.count();
      if (have < this.max) {
        const cx = Math.floor(player.x / CELL), cz = Math.floor(player.z / CELL);
        const cands: { h: HangSpot; d: number }[] = [];
        for (let a = cx - 2; a <= cx + 2; a++) for (let b = cz - 2; b <= cz + 2; b++) {
          for (const h of this.grid.get(`${a},${b}`) ?? []) {
            if (this.active.has(h)) continue;
            const d = Math.hypot(h.x - player.x, h.z - player.z);
            // Plätze, die man gerade sieht, nicht plötzlich füllen (außer beim ersten Laden)
            if (d < NEAR && (d > KEEP || this.count() === 0 || hourChanged) && this.occupied(h, slot)) cands.push({ h, d });
          }
        }
        // nahe Plätze zuerst, damit es dort lebt, wo man hinschaut
        cands.sort((a, b) => a.d - b.d);
        for (const { h } of cands) {
          if (have >= this.max) break;
          this.fill(h, slot);
          have = this.count();
        }
      }
    }
    for (const live of this.active.values()) for (const n of live.people) n.ch.object.visible = Math.hypot(n.x - player.x, n.z - player.z) < 90;
    this.crowd.update(dt, player);
  }

  dispose(): void {
    for (const h of [...this.active.keys()]) this.release(h);
    this.crowd.dispose();
  }
}
