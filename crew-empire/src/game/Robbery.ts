// Ladenüberfälle: am Laden „Ausrauben“ drücken, dann die Kasse leeren (im Laden bleiben).
// Das löst die Alarmanlage aus: Fahndungssterne für die KI-Polizei, und Polizei-Spieler im Dienst
// bekommen einen stillen Alarm mit GPS. Jeder Laden ist danach eine Weile leer – auch für alle
// anderen Spieler (das Ereignis geht an alle).
import type * as THREE from 'three';
import type { Character } from '../entities/Character';
import type { Multiplayer } from '../net/Multiplayer';
import type { JobId, WorldKind } from '../net/Protocol';
import type { RemotePlayer } from '../net/RemotePlayer';
import type { Chat } from '../ui/Chat';
import type { RobSpot } from '../world/City';

/** Sekunden, bis die Kasse leer ist */
export const ROB_TIME = 24;
/** so weit darf man sich während des Überfalls vom Laden entfernen */
export const ROB_RADIUS = 8;
/** danach ist der Laden wieder voll (echte Zeit, für alle) */
export const ROB_COOLDOWN_MS = 8 * 60 * 1000;
const NEAR = 3.4;

export interface RobHost {
  readonly player: Character;
  readonly mp: Multiplayer;
  readonly chat: Chat;
  readonly spots: readonly RobSpot[];
  readonly job: JobId;
  /** sitzt im Auto, gefesselt, in der Wohnung … → kein Überfall möglich */
  readonly busy: boolean;
  toast(text: string, kind?: 'info' | 'good' | 'bad' | 'level'): void;
  reward(xp: number, cash: number, at?: THREE.Vector3): void;
  alarm(at: { x: number; z: number }): void;
  crime(): void;
  panic(at: { x: number; z: number }): void;
  setWaypoint(p: { x: number; z: number } | null, label?: string): void;
}

/** Beute: zufällig im Rahmen des Ladens, auf 10 $ gerundet */
export function lootFor(spot: RobSpot, rnd: number): number {
  const [lo, hi] = spot.loot;
  return Math.round((lo + (hi - lo) * Math.min(1, Math.max(0, rnd))) / 10) * 10;
}

export class Robbery {
  active: { spot: RobSpot; t: number } | null = null;
  /** Laden-ID → leer bis (Date.now()) */
  private emptyUntil = new Map<string, number>();
  private bellT = 0;

  constructor(private h: RobHost) {}

  /** Laden vor der Tür (zu Fuß) */
  near(p: THREE.Vector3): RobSpot | null {
    let best: RobSpot | null = null;
    let bd = NEAR;
    for (const s of this.h.spots) {
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  /** Restzeit in Sekunden, bis der Laden wieder Geld in der Kasse hat */
  emptyFor(id: string, now = Date.now()): number {
    return Math.max(0, ((this.emptyUntil.get(id) ?? 0) - now) / 1000);
  }

  label(spot: RobSpot): string {
    const left = this.emptyFor(spot.id);
    if (left > 0) return `Kasse leer (${Math.ceil(left / 60)} min)`;
    return `${spot.name} ausrauben`;
  }

  start(spot: RobSpot): void {
    const h = this.h;
    if (this.active) return;
    if (h.job === 'police') { h.toast('Im Polizeidienst raubst du keine Läden aus.', 'bad'); return; }
    if (h.busy || !h.player.alive) return;
    const left = this.emptyFor(spot.id);
    if (left > 0) { h.toast(`Die Kasse ist noch leer – komm in ${Math.ceil(left / 60)} min wieder.`, 'bad'); return; }
    this.active = { spot, t: 0 };
    this.bellT = 0;
    h.crime();
    h.panic(spot);
    h.alarm(spot);
    h.toast(`💰 Überfall auf ${spot.name}! Bleib im Laden, bis die Kasse leer ist.`, 'bad');
    h.chat.add('call', ' Die Alarmanlage geht los – die Polizei ist alarmiert.', `🚨 ${spot.name}`);
    h.mp.world('rob', spot.id, 0, spot);
  }

  /** Überfall läuft: Fortschritt, Abbruch, Beute */
  update(dt: number): void {
    const a = this.active;
    if (!a) return;
    const h = this.h;
    const p = h.player.position;
    const d = Math.hypot(a.spot.x - p.x, a.spot.z - p.z);
    if (!h.player.alive || h.busy || d > ROB_RADIUS) {
      this.active = null;
      this.emptyUntil.set(a.spot.id, Date.now() + ROB_COOLDOWN_MS / 2);
      h.toast('Überfall abgebrochen – ohne Beute.', 'bad');
      h.mp.world('robEnd', a.spot.id, 0, a.spot);
      return;
    }
    a.t += dt;
    this.bellT -= dt;
    if (this.bellT <= 0) { this.bellT = 4; h.alarm(a.spot); }
    if (a.t < ROB_TIME) return;
    this.active = null;
    const cash = lootFor(a.spot, Math.random());
    this.emptyUntil.set(a.spot.id, Date.now() + ROB_COOLDOWN_MS);
    h.reward(40, cash, p);
    h.toast(`💰 ${cash} $ erbeutet – jetzt weg hier!`, 'good');
    h.mp.world('robEnd', a.spot.id, cash, a.spot);
  }

  /** Text für die Zielzeile oben */
  get objective(): string | null {
    const a = this.active;
    if (!a) return null;
    return `💰 Kasse leeren · ${Math.min(99, Math.floor((a.t / ROB_TIME) * 100))} %`;
  }

  /** Ereignis eines anderen Spielers */
  heard(from: RemotePlayer, w: WorldKind, id: string, n: number): void {
    if (w !== 'rob' && w !== 'robEnd') return;
    const h = this.h;
    const spot = h.spots.find((s) => s.id === id);
    if (!spot) return;
    const p = h.player.position;
    const d = Math.hypot(spot.x - p.x, spot.z - p.z);
    if (w === 'rob') {
      this.emptyUntil.set(id, Date.now() + ROB_COOLDOWN_MS);
      if (d < 90) h.alarm(spot);
      if (h.job === 'police') {
        h.toast(`🚨 Stiller Alarm: Überfall auf ${spot.name}!`, 'bad');
        h.chat.add('call', ' Überfall läuft – GPS gesetzt.', `🚨 ALARM ${spot.name}`);
        h.setWaypoint(spot, `🚨 Überfall: ${spot.name}`);
      } else if (d < 60) h.chat.add('me', `* Bei ${spot.name} schrillt eine Alarmanlage.`);
      return;
    }
    if (n <= 0) this.emptyUntil.set(id, Date.now() + ROB_COOLDOWN_MS / 2);
    if (h.job === 'police') {
      h.chat.add('call', n > 0 ? ` Täter mit Beute (${n} $) auf der Flucht.` : ' Täter ohne Beute geflohen.', `🚨 ${spot.name}`);
    }
    void from;
  }
}
