// Überfälle: am Laden „Ausrauben“ drücken, dann die Kasse leeren (im Laden bleiben).
// Das löst die Alarmanlage aus: Fahndungssterne für die KI-Polizei, und Polizei-Spieler im Dienst
// bekommen einen stillen Alarm mit GPS. Jeder Laden ist danach eine Weile leer – auch für alle
// anderen Spieler (das Ereignis geht an alle).
// Bankraub: wie ein Ladenüberfall, aber der Tresor braucht viel länger. Andere Spieler (und die
// eigene Crew) können helfen – das geht schneller, die Beute wird geteilt. Großalarm, 4 Sterne.
import type * as THREE from 'three';
import type { Character } from '../entities/Character';
import type { Multiplayer } from '../net/Multiplayer';
import type { JobId, WorldKind } from '../net/Protocol';
import type { RemotePlayer } from '../net/RemotePlayer';
import type { Chat } from '../ui/Chat';
import type { RobSpot } from '../world/City';

/** Sekunden, bis die Kasse leer ist */
export const ROB_TIME = 24;
/** Sekunden für den Tresor (allein, ohne Hilfe) */
export const BANK_TIME = 80;
/** so weit darf man sich während des Überfalls vom Laden entfernen */
export const ROB_RADIUS = 8;
const BANK_RADIUS = 14;
/** danach ist der Laden wieder voll (echte Zeit, für alle) */
export const ROB_COOLDOWN_MS = 8 * 60 * 1000;
const BANK_COOLDOWN_MS = 20 * 60 * 1000;
const NEAR = 3.4;
/** Helfer müssen beim Öffnen des Tresors so nah sein, um ihren Anteil zu bekommen */
const SHARE_RANGE = 30;

export interface RobHost {
  readonly player: Character;
  /** wo der Spieler für den Überfall zählt (drinnen: vor der Ladentür) */
  readonly pos: THREE.Vector3;
  readonly mp: Multiplayer;
  readonly chat: Chat;
  readonly spots: readonly RobSpot[];
  readonly job: JobId;
  /** sitzt im Auto, gefesselt, in der Wohnung … → kein Überfall möglich */
  readonly busy: boolean;
  /** eigene Crew-Mitglieder (KI) in der Nähe eines Punkts */
  crewNear(at: { x: number; z: number }, r: number): number;
  toast(text: string, kind?: 'info' | 'good' | 'bad' | 'level'): void;
  reward(xp: number, cash: number, at?: THREE.Vector3): void;
  alarm(at: { x: number; z: number }): void;
  crime(bank: boolean): void;
  panic(at: { x: number; z: number }): void;
  setWaypoint(p: { x: number; z: number } | null, label?: string): void;
}

/** Beute: zufällig im Rahmen des Ladens, auf 10 $ gerundet */
export function lootFor(spot: RobSpot, rnd: number): number {
  const [lo, hi] = spot.loot;
  return Math.round((lo + (hi - lo) * Math.min(1, Math.max(0, rnd))) / 10) * 10;
}

/** Tempo beim Tresor: jeder Helfer +60 % (höchstens 3), jedes Crew-Mitglied +25 % (höchstens 4) */
export function drillSpeed(helpers: number, crew: number): number {
  return 1 + 0.6 * Math.min(3, helpers) + 0.25 * Math.min(4, crew);
}

/** Anteil pro Kopf, auf 10 $ gerundet */
export function shareOf(total: number, people: number): number {
  return Math.round(total / Math.max(1, people) / 10) * 10;
}

export class Robbery {
  active: { spot: RobSpot; t: number; helpers: Map<string, string> } | null = null;
  /** ich helfe bei einem Bankraub eines anderen */
  joined: { leader: string; name: string; spot: RobSpot; t: number } | null = null;
  /** laufende Bankraube anderer Spieler: Anführer → Bank */
  private others = new Map<string, RobSpot>();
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

  /** Anführer eines laufenden Bankraubs an dieser Bank (null = keiner, bei dem ich helfen kann) */
  helpable(spot: RobSpot): string | null {
    if (!spot.bank || this.active || this.joined) return null;
    for (const [id, s] of this.others) if (s.id === spot.id) return id;
    return null;
  }

  label(spot: RobSpot): string {
    if (this.helpable(spot)) return 'Beim Bankraub helfen';
    const left = this.emptyFor(spot.id);
    if (left > 0) return spot.bank ? `Tresor leer (${Math.ceil(left / 60)} min)` : `Kasse leer (${Math.ceil(left / 60)} min)`;
    return spot.bank ? 'Bank ausrauben' : `${spot.name} ausrauben`;
  }

  /** Aktion vor dem Laden: selbst ausrauben oder beim Bankraub eines anderen helfen */
  act(spot: RobSpot): void {
    const leader = this.helpable(spot);
    if (leader) this.join(leader, spot);
    else this.start(spot);
  }

  start(spot: RobSpot): void {
    const h = this.h;
    if (this.active || this.joined) return;
    if (h.job === 'police') { h.toast('Im Polizeidienst raubst du nichts aus.', 'bad'); return; }
    if (h.busy || !h.player.alive) return;
    const left = this.emptyFor(spot.id);
    if (left > 0) { h.toast(`Hier ist gerade nichts zu holen – komm in ${Math.ceil(left / 60)} min wieder.`, 'bad'); return; }
    this.active = { spot, t: 0, helpers: new Map() };
    this.bellT = 0;
    h.crime(!!spot.bank);
    h.panic(spot);
    h.alarm(spot);
    if (spot.bank) {
      h.toast('🏦 Bankraub! Der Tresor braucht Zeit – Helfer und deine Crew machen es schneller.', 'bad');
      h.chat.add('call', ' Großalarm – alle Streifen sind unterwegs. Andere Spieler können dir am Eingang helfen.', '🚨 BANKRAUB');
    } else {
      h.toast(`💰 Überfall auf ${spot.name}! Bleib im Laden, bis die Kasse leer ist.`, 'bad');
      h.chat.add('call', ' Die Alarmanlage geht los – die Polizei ist alarmiert.', `🚨 ${spot.name}`);
    }
    h.mp.world('rob', spot.id, 0, spot);
  }

  private join(leader: string, spot: RobSpot): void {
    const h = this.h;
    if (h.job === 'police') { h.toast('Im Polizeidienst hilfst du nicht beim Bankraub.', 'bad'); return; }
    if (h.busy || !h.player.alive) return;
    const r = h.mp.byId(leader);
    this.joined = { leader, name: r?.name ?? 'Unbekannt', spot, t: 0 };
    h.crime(true);
    h.toast(`🏦 Du hilfst ${this.joined.name} beim Tresor – bleib in der Nähe, dann bekommst du deinen Anteil.`, 'info');
    h.mp.world('robJoin', leader, 0, spot);
  }

  /** Überfall läuft: Fortschritt, Abbruch, Beute */
  update(dt: number): void {
    const h = this.h;
    const p = h.pos;
    const j = this.joined;
    if (j) {
      j.t += dt;
      // Anführer weg oder es dauert viel zu lange → vorbei
      if (!h.mp.byId(j.leader) || j.t > BANK_TIME * 2) { this.joined = null; h.toast('Der Bankraub ist vorbei.', 'info'); }
    }
    const a = this.active;
    if (!a) return;
    const bank = !!a.spot.bank;
    const d = Math.hypot(a.spot.x - p.x, a.spot.z - p.z);
    if (!h.player.alive || h.busy || d > (bank ? BANK_RADIUS : ROB_RADIUS)) {
      this.active = null;
      this.emptyUntil.set(a.spot.id, Date.now() + (bank ? BANK_COOLDOWN_MS : ROB_COOLDOWN_MS) / 2);
      h.toast(bank ? 'Bankraub abgebrochen – ohne Beute.' : 'Überfall abgebrochen – ohne Beute.', 'bad');
      h.mp.world('robEnd', a.spot.id, 0, a.spot);
      return;
    }
    // Helfer, die nicht mehr da sind, zählen nicht mehr
    for (const id of a.helpers.keys()) if (!h.mp.byId(id)) a.helpers.delete(id);
    const speed = bank ? drillSpeed(a.helpers.size, h.crewNear(a.spot, BANK_RADIUS)) : 1;
    a.t += dt * speed;
    this.bellT -= dt;
    if (this.bellT <= 0) { this.bellT = 4; h.alarm(a.spot); }
    if (a.t < (bank ? BANK_TIME : ROB_TIME)) return;
    this.active = null;
    const total = lootFor(a.spot, Math.random());
    const people = 1 + a.helpers.size;
    const share = shareOf(total, people);
    this.emptyUntil.set(a.spot.id, Date.now() + (bank ? BANK_COOLDOWN_MS : ROB_COOLDOWN_MS));
    h.reward(bank ? 150 : 40, share, p);
    if (bank) h.toast(people > 1 ? `🏦 Tresor offen: ${total} $ – dein Anteil ${share} $. Weg hier!` : `🏦 Tresor offen: ${total} $ erbeutet. Weg hier!`, 'good');
    else h.toast(`💰 ${share} $ erbeutet – jetzt weg hier!`, 'good');
    // n = Anteil pro Kopf (Helfer nehmen sich den selbst)
    h.mp.world('robEnd', a.spot.id, share, a.spot);
  }

  /** Text für die Zielzeile oben */
  get objective(): string | null {
    const a = this.active;
    if (a) {
      const pct = Math.min(99, Math.floor((a.t / (a.spot.bank ? BANK_TIME : ROB_TIME)) * 100));
      if (!a.spot.bank) return `💰 Kasse leeren · ${pct} %`;
      return `🏦 Tresor knacken · ${pct} %${a.helpers.size ? ` · ${a.helpers.size + 1} Leute` : ''}`;
    }
    if (this.joined) return `🏦 Hilf ${this.joined.name} · Eingang sichern`;
    return null;
  }

  /** Ereignis eines anderen Spielers */
  heard(from: RemotePlayer, w: WorldKind, id: string, n: number): void {
    const h = this.h;
    if (w === 'robJoin') {
      // jemand hilft bei meinem Bankraub
      if (this.active?.spot.bank && id === h.mp.selfId && !this.active.helpers.has(from.id)) {
        this.active.helpers.set(from.id, from.name);
        h.chat.add('sys', ` hilft dir beim Tresor (${this.active.helpers.size + 1} Leute – geht schneller, Beute wird geteilt).`, `🏦 ${from.name}`);
      }
      return;
    }
    if (w !== 'rob' && w !== 'robEnd') return;
    const spot = h.spots.find((s) => s.id === id);
    if (!spot) return;
    const p = h.pos;
    const d = Math.hypot(spot.x - p.x, spot.z - p.z);
    const cooldown = spot.bank ? BANK_COOLDOWN_MS : ROB_COOLDOWN_MS;
    if (w === 'rob') {
      this.emptyUntil.set(id, Date.now() + cooldown);
      if (spot.bank) this.others.set(from.id, spot);
      if (d < 90) h.alarm(spot);
      if (h.job === 'police') {
        h.toast(spot.bank ? `🚨🚨 GROSSALARM: Bankraub bei ${spot.name}!` : `🚨 Stiller Alarm: Überfall auf ${spot.name}!`, 'bad');
        h.chat.add('call', spot.bank ? ' Bankraub läuft – alle Einheiten, GPS gesetzt.' : ' Überfall läuft – GPS gesetzt.', `🚨 ALARM ${spot.name}`);
        h.setWaypoint(spot, `🚨 ${spot.bank ? 'Bankraub' : 'Überfall'}: ${spot.name}`);
      } else if (spot.bank && d < 120) {
        h.chat.add('sys', ` raubt die Bank aus. Am Eingang kannst du helfen und mitkassieren.`, `🏦 ${from.name}`);
      } else if (d < 60) h.chat.add('me', `* Bei ${spot.name} schrillt eine Alarmanlage.`);
      return;
    }
    // robEnd
    this.others.delete(from.id);
    if (n <= 0) this.emptyUntil.set(id, Date.now() + cooldown / 2);
    const j = this.joined;
    if (j && j.leader === from.id) {
      this.joined = null;
      if (n > 0 && d < SHARE_RANGE) {
        h.reward(120, n, p);
        h.toast(`🏦 Tresor offen – dein Anteil: ${n} $. Weg hier!`, 'good');
      } else if (n > 0) h.toast('🏦 Der Tresor ist offen, aber du warst zu weit weg – kein Anteil.', 'bad');
      else h.toast('Der Bankraub wurde abgebrochen.', 'bad');
    }
    if (h.job === 'police') {
      h.chat.add('call', n > 0 ? (spot.bank ? ' Bankräuber mit Beute auf der Flucht!' : ` Täter mit Beute (${n} $) auf der Flucht.`) : ' Täter ohne Beute geflohen.', `🚨 ${spot.name}`);
    }
  }
}
