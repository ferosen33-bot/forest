import type { Vec3 } from '../../math';
import { q2 } from '../../math';
import { EMOTES, type EmoteId, type HubWish, type RoundInfo } from '../../protocol';
import type { SpawnPoint, Zone } from '../../world/types';
import type { Simulation } from '../Simulation';
import type { GameMode, SimPlayer } from '../types';

const dist2 = (a: Vec3, b: Vec3) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
const inZone = (p: Vec3, z: Zone) => p.x >= z.min.x && p.x <= z.max.x && p.y >= z.min.y && p.y <= z.max.y && p.z >= z.min.z && p.z <= z.max.z;

/** Auf der Insel läuft man etwas schneller als im Match: Die Wege sind lang, gekämpft wird hier nicht */
export const HUB_SPEED = 1.22;
/** Frühestens so oft (s): Schnellreise, Geste */
const PAUSE = 0.6;

/** So tief im Wasser (m unter dem Meeresspiegel) wird man an Land gesetzt */
const DROWN = 1.1;

/**
 * Basis: herumlaufen, andere treffen, Modus wählen. Niemand trägt eine Waffe, niemand nimmt Schaden. Wer ins Wasser
 * fällt, steht wieder am nächsten Ufer. Die Zeit auf der Sprungstrecke misst der Server.
 */
export class HubMode implements GameMode {
  readonly id = 'hub' as const;
  readonly harmless = true;
  finished = false;
  /** Läuferin/Läufer → nächstes Tor und Startzeit */
  private runs = new Map<number, { next: number; t0: number }>();

  constructor(private sim: Simulation) {}

  start() {}

  update() {
    const hub = this.sim.map.hub!;
    for (const p of this.sim.players.values()) {
      if (p.team === 0) continue;
      if (!p.alive) {
        this.sim.spawnPlayer(p);
        this.equip(p);
        continue;
      }
      if (p.move.pos.y < hub.sea - DROWN) this.ashore(p);
      this.course(p);
    }
  }

  /** Platsch: an der nächsten Stelle an Land weiter */
  private ashore(p: SimPlayer) {
    const at = p.move.pos;
    this.sim.events.push({ e: 'splash', p: p.id, x: q2(at.x), z: q2(at.z) });
    const hub = this.sim.map.hub!,
      spots = [...hub.stations, ...hub.spots].map((s) => s.arrive).concat(this.sim.map.spawns[1]);
    let best = spots[0];
    for (const s of spots) if (dist2(s.pos, at) < dist2(best.pos, at)) best = s;
    this.put(p, best);
  }

  private put(p: SimPlayer, at: SpawnPoint) {
    this.runs.delete(p.id);
    this.sim.spawnPlayer(p, at, true);
  }

  private busy = new Map<number, number>();
  private wait(p: SimPlayer) {
    if ((this.busy.get(p.id) ?? -1) > this.sim.time) return true;
    this.busy.set(p.id, this.sim.time + PAUSE);
    return false;
  }

  /** Wunsch eines Clients; alles Ungültige wird abgelehnt */
  request(p: SimPlayer, w: HubWish) {
    if (typeof w?.to === 'string') return this.travel(p, w.to);
    if (typeof w?.emote === 'string') return this.emote(p, w.emote);
    return false;
  }

  /** Schnellreise zu einer Station oder einem Ort */
  travel(p: SimPlayer, to: string) {
    const hub = this.sim.map.hub!,
      s = [...hub.stations, ...hub.spots].find((q) => q.id === to);
    if (!s || !p.alive || this.wait(p)) return false;
    this.put(p, s.arrive);
    return true;
  }

  /** Geste: für alle sichtbar, bis man weiterläuft */
  emote(p: SimPlayer, id: EmoteId) {
    if (!EMOTES.includes(id) || !p.alive || !p.move.onGround || this.wait(p)) return false;
    this.sim.events.push({ e: 'emote', p: p.id, id });
    return true;
  }

  private course(p: SimPlayer) {
    const gates = this.sim.map.hub!.course.gates;
    if (!p.move.onGround) return;
    if (inZone(p.move.pos, gates[0])) {
      this.runs.set(p.id, { next: 1, t0: this.sim.time });
      return;
    }
    const r = this.runs.get(p.id);
    if (!r || !inZone(p.move.pos, gates[r.next])) return;
    r.next++;
    const t = Math.round((this.sim.time - r.t0) * 100) / 100;
    this.sim.events.push({ e: 'course', p: p.id, k: r.next - 1, of: gates.length - 1, t });
    if (r.next >= gates.length) this.runs.delete(p.id);
  }

  equip(p: SimPlayer) {
    p.gun.slots = { 1: null, 2: null, 3: null };
    p.gun.grenades = [];
    p.gun.active = 3;
    p.armor = 0;
    p.helmet = false;
    p.money = 0;
    p.speedBonus = HUB_SPEED;
  }

  onJoin(p: SimPlayer) {
    p.respawnAt = this.sim.time;
  }
  onLeave(p: SimPlayer) {
    this.runs.delete(p.id);
    this.busy.delete(p.id);
  }
  /** Zählt für die Untätigkeit: Wer sehr lange nichts tut, macht seinen Platz frei */
  inPlay() {
    return true;
  }
  canMove() {
    return true;
  }
  canFire() {
    return false;
  }
  canBuy() {
    return false;
  }
  buyFree() {
    return false;
  }
  onKill() {}
  allowDamage() {
    return 0;
  }
  onUse() {}
  roundInfo(): RoundInfo {
    return { phase: 'practice', timeLeft: 0, round: 0, score: [0, 0], canBuy: false };
  }
}
