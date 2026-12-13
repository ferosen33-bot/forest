// Mehrspieler: hält den eigenen Zustand im Raum aktuell, baut für jeden anderen Spieler einen
// RemotePlayer und reicht Chat und Aktionen an das Rollenspiel weiter.
import * as THREE from 'three';
import { INTERIOR_ORIGIN } from '../world/Interior';
import type { TurfClaim } from '../game/GangTurf';
import type { Ground } from '../entities/Character';
import type { Outfit } from '../entities/CharacterModel';
import type { Vehicle } from '../entities/Vehicle';
import type { City } from '../world/City';
import {
  byteSize, MAX_EVENTS, PROTO, r2, sanitizeState,
  type ActKind, type ChatChannel, type JobId, type NetCar, type NetEvent, type NetState, type Pose,
  type WorldKind,
} from './Protocol';
import { RemotePlayer } from './RemotePlayer';
import { openTransport, WsTransport, type Transport } from './Transport';
import { CloudStaff, LocalStaff, NoStaff, ServerStaff, type Staff } from './Staff';

export interface MpLocal {
  name: string;
  outfit: Outfit;
  job: JobId;
  pos: THREE.Vector3;
  heading: number;
  speed: number;
  hp: number;
  ko: boolean;
  pose: Pose;
  wanted: number;
  car: Vehicle | null;
  ride: string | null;
  /** Raum ('' = draußen) */
  room: string;
  jailed: boolean;
  /** aufgestellte Boombox */
  boombox: [number, number, number] | null;
  /** eigene Gang */
  gang: { name: string; color: string; leader: boolean } | null;
  turf: TurfClaim[];
  /** ausgerüstete Waffe (Nummer aus WEAPON_IDS) */
  weapon: number;
  /** Schuss-Zähler und letzter Zielpunkt */
  shots: [number, number, number] | null;
}

export type MpStatus = 'offline' | 'connecting' | 'online' | 'failed';

const SEND_MOVING = 0.1; // 10× pro Sekunde, solange sich etwas bewegt
const SEND_IDLE = 1.0;
const EVENT_TTL = 20000;

export class Multiplayer {
  transport: Transport | null = null;
  /** Rollen, Bewerbungen, Admin (je nach Verbindung: Claude-Speicher, eigener Server oder lokal) */
  staff: Staff = new NoStaff();
  /** Rollen/Bewerbungen haben sich geändert */
  onStaff: (() => void) | null = null;
  onStaffNotice: ((text: string, kind: 'good' | 'bad' | 'info') => void) | null = null;
  readonly remotes = new Map<string, RemotePlayer>();
  /** Chat von einem anderen Spieler (schon geprüft, Hörweite noch nicht) */
  onChat: ((from: RemotePlayer, ch: ChatChannel, tx: string, at: { x: number; z: number }) => void) | null = null;
  /** Aktion eines anderen Spielers an mich */
  onAct: ((from: RemotePlayer, a: ActKind, n: number) => void) | null = null;
  /** Welt-Ereignis eines anderen Spielers (Überfall, Rennen) */
  /** private Nachricht an mich */
  onPm: ((from: RemotePlayer, tx: string) => void) | null = null;
  /** gesprochener Satz im Telefonat */
  onCallTalk: ((from: RemotePlayer, tx: string) => void) | null = null;
  onWorld: ((from: RemotePlayer, w: WorldKind, s: string, n: number, at: { x: number; z: number }) => void) | null = null;
  onJoin: ((p: RemotePlayer) => void) | null = null;
  onLeave: ((p: RemotePlayer) => void) | null = null;
  /** für Gäste/Spieler, die stumm geschaltet wurden (über Neuladen hinweg nach Name) */
  private mutedNames = new Set<string>();
  private outbox: { e: NetEvent; at: number }[] = [];
  private seq = 1;
  private sendT = 0;
  private lastSent = new Map<string, string>();
  private lastPos = '';
  private starting = false;
  private layer: HTMLElement;
  private noCollide: Ground;
  private everOnline = false;
  private lastNow = 0;

  constructor(private scene: THREE.Scene, private city: City) {
    this.layer = document.getElementById('nametags')!;
    // drinnen (Wohnungen liegen weit im Süden) ist der Boden flach
    this.noCollide = { collision: { resolve: () => { /* Position kommt vom Netz */ } }, groundHeight: (x, z) => (z < -1500 ? INTERIOR_ORIGIN.y : city.groundHeight(x, z)) };
  }

  async start(): Promise<void> {
    if (this.transport || this.starting) return;
    this.starting = true;
    try {
      this.transport = await openTransport();
    } finally {
      this.starting = false;
    }
    void this.setupStaff();
  }

  private async setupStaff(): Promise<void> {
    const t = this.transport;
    let st: Staff;
    if (t instanceof WsTransport) st = new ServerStaff(t);
    else if (t) st = (await CloudStaff.open()) ?? new NoStaff();
    else st = new LocalStaff();
    if (t !== this.transport) return; // inzwischen neu verbunden
    this.staff.onChange = this.staff.onNotice = null;
    this.staff = st;
    st.onChange = () => {
      for (const r of this.remotes.values()) r.raw = null; // Rollen neu prüfen
      this.onStaff?.();
    };
    st.onNotice = (tx, k) => this.onStaffNotice?.(tx, k);
    this.onStaff?.();
  }

  /** Beanspruchte Rolle prüfen: Polizei/Sanitäter nur mit vergebener Rolle, sonst Zivilist */
  private gate(peer: string, s: NetState): boolean {
    const st = this.staff;
    const ok = !!s.u && st.verify(s.u, peer) === true;
    const admin = ok && s.u === st.adminUid();
    if ((s.job === 'police' || s.job === 'medic') && !admin && !(ok && st.roleOf(s.u) === s.job)) s.job = 'civ';
    return admin;
  }

  /** darf ich diesen Dienst antreten? */
  mayWork(job: JobId): boolean {
    if (job !== 'police' && job !== 'medic') return true;
    return this.staff.admin || this.staff.myRole() === job;
  }

  /** Server wechseln (oder trennen mit null) */
  async restart(): Promise<void> {
    this.transport?.close();
    this.transport = null;
    for (const r of this.remotes.values()) r.dispose();
    this.remotes.clear();
    this.lastSent.clear();
    this.lastPos = '';
    this.staff.onChange = this.staff.onNotice = null;
    this.staff = new NoStaff();
    await this.start();
  }

  get status(): MpStatus {
    const t = this.transport;
    if (!t) return this.starting ? 'connecting' : 'offline';
    if (t.failure()) return 'failed';
    return t.connected() ? 'online' : 'connecting';
  }

  get label(): string {
    return this.transport?.label ?? '';
  }

  get selfId(): string | null {
    return this.transport?.selfId() ?? null;
  }

  /** Anzahl Spieler inkl. mir */
  get count(): number {
    return this.status === 'online' ? this.remotes.size + 1 : 1;
  }

  get online(): boolean {
    return this.status === 'online';
  }

  mute(p: RemotePlayer, on: boolean): void {
    p.muted = on;
    if (on) this.mutedNames.add(p.name);
    else this.mutedNames.delete(p.name);
  }

  // ---------------------------------------------------------------- senden

  private push(e: NetEvent): void {
    this.outbox.push({ e, at: performance.now() });
    while (this.outbox.length > MAX_EVENTS) this.outbox.shift();
    this.sendT = SEND_IDLE; // sofort mitschicken
  }

  chat(ch: ChatChannel, tx: string, at: THREE.Vector3): void {
    this.push({ i: this.seq++, k: 'chat', ch, tx, x: r2(at.x), z: r2(at.z) });
  }

  /** Welt-Ereignis an alle (Überfall-Alarm, Rennen) */
  world(w: WorldKind, s: string, n: number, at: { x: number; z: number }): void {
    this.push({ i: this.seq++, k: 'w', w, s, n: Math.round(n), x: r2(at.x), z: r2(at.z) });
  }

  /** private Handy-Nachricht (kommt nur an, solange beide im Raum sind) */
  pm(to: RemotePlayer, tx: string): void {
    this.push({ i: this.seq++, k: 'pm', to: to.id, tx });
  }

  /** Satz im Telefonat an den Gesprächspartner */
  callTalk(to: RemotePlayer, tx: string): void {
    this.push({ i: this.seq++, k: 'pm', to: to.id, tx, c: 1 });
  }

  act(to: RemotePlayer, a: ActKind, n = 0): void {
    this.push({ i: this.seq++, k: 'act', to: to.id, a, n: Math.round(n) });
  }

  private publish(local: MpLocal, force: boolean): void {
    const t = this.transport!;
    const now = performance.now();
    this.outbox = this.outbox.filter((o) => now - o.at < EVENT_TTL);
    const v = local.car;
    const p: [number, number, number, number, number] = v && !local.ride
      ? [r2(v.position.x), r2(v.position.y), r2(v.position.z), r2(v.heading), r2(v.speed)]
      : [r2(local.pos.x), r2(local.pos.y), r2(local.pos.z), r2(local.heading), r2(local.speed)];
    let car: NetCar | null = null;
    if (v && !local.ride) {
      const tn = v.tune;
      car = { k: v.kind, c: tn.color, f: tn.finish, ne: tn.neon, ri: tn.rims, sp: tn.spoiler, ti: tn.tint, st: r2(v.steer), si: v.siren, br: v.braking, hp: r2(v.health) };
    }
    const full: Record<string, unknown> = {
      v: PROTO, n: local.name, o: local.outfit, job: local.job, hp: r2(local.hp), ko: local.ko, pose: local.pose,
      w: local.wanted, car, ride: local.ride, in: local.room, j: local.jailed, bx: local.boombox, g: local.gang?.name ?? '', gc: local.gang?.color ?? '#ffffff', gl: !!local.gang?.leader, tf: local.turf, u: this.staff.uid, wp: local.weapon, sh: local.shots, ev: this.outbox.map((o) => o.e),
    };
    // nur Geändertes schicken; Position immer mit Zeitstempel
    const patch: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(full)) {
      const js = JSON.stringify(val);
      if (force || this.lastSent.get(k) !== js) { patch[k] = val; this.lastSent.set(k, js); }
    }
    const pk = JSON.stringify(p);
    if (force || pk !== this.lastPos || Object.keys(patch).length || this.sendT >= SEND_IDLE) {
      patch.p = p;
      patch.t = Date.now();
      this.lastPos = pk;
    }
    if (!Object.keys(patch).length) return;
    // Sicherheitsnetz für das 4-KiB-Limit: zur Not ältere Ereignisse weglassen
    while (byteSize({ ...full, p, t: 0 }) > 3800 && this.outbox.length > 1) {
      this.outbox.shift();
      full.ev = patch.ev = this.outbox.map((o) => o.e);
    }
    t.publish(patch);
    this.sendT = 0;
  }

  // ---------------------------------------------------------------- empfangen

  private receive(now: number): void {
    const t = this.transport!;
    const me = t.selfId();
    const seen = new Set<string>();
    for (const peer of t.peers()) {
      if (peer.me || peer.id === me) continue;
      seen.add(peer.id);
      let r = this.remotes.get(peer.id);
      if (r && r.raw === peer.state) continue; // unverändert
      const s = sanitizeState(peer.state);
      if (!s) continue;
      const admin = this.gate(peer.id, s);
      if (!r) {
        r = new RemotePlayer(peer.id, s, this.scene, this.layer, peer.guest);
        // alte Ereignisse (vor meinem Eintreffen) nicht nachspielen
        r.lastEvent = s.ev.reduce((m, e) => Math.max(m, e.i), 0);
        if (this.mutedNames.has(s.n)) r.muted = true;
        this.remotes.set(peer.id, r);
        this.onJoin?.(r);
      } else r.apply(s, now);
      r.admin = admin;
      r.raw = peer.state;
      for (const e of s.ev) {
        if (e.i <= r.lastEvent) continue;
        r.lastEvent = e.i;
        if (e.k === 'act' && e.a === 'hit') r.punch();
        if (r.muted) continue;
        if (e.k === 'chat') this.onChat?.(r, e.ch, e.tx, { x: e.x, z: e.z });
        else if (e.k === 'w') this.onWorld?.(r, e.w, e.s, e.n, { x: e.x, z: e.z });
        else if (e.k === 'pm') { if (e.to === me) (e.c ? this.onCallTalk : this.onPm)?.(r, e.tx); }
        else if (e.to === me) this.onAct?.(r, e.a, e.n);
      }
    }
    for (const [id, r] of this.remotes) {
      if (seen.has(id)) continue;
      this.onLeave?.(r);
      r.dispose();
      this.remotes.delete(id);
    }
  }

  update(dt: number, local: MpLocal): void {
    const t = this.transport;
    if (!t) return;
    const online = t.connected();
    if (online && !this.everOnline) { this.everOnline = true; this.lastSent.clear(); }
    const now = performance.now();
    // Sendetakt nach echter Zeit (die Spielzeit wird bei Rucklern gebremst)
    const real = this.lastNow ? Math.min(1, (now - this.lastNow) / 1000) : dt;
    this.lastNow = now;
    if (online) {
      const me = t.selfId();
      if (me) this.staff.bindPeer(me);
      this.receive(now);
      this.sendT += real;
      const moving = local.speed !== 0 || (local.car && Math.abs(local.car.speed) > 0.05);
      if (this.sendT >= (moving ? SEND_MOVING : SEND_IDLE)) this.publish(local, false);
    } else if (this.remotes.size && t.failure()) {
      for (const r of this.remotes.values()) r.dispose();
      this.remotes.clear();
    } else if (!online) this.lastSent.clear(); // nach dem Wiederverbinden alles neu schicken
    // Mitfahrer sitzen im Auto ihres Fahrers (bei uns oder bei einem anderen Spieler)
    const me = t.selfId();
    for (const r of this.remotes.values()) {
      const ride = r.state.ride;
      r.rideCar = !ride || r.state.in ? null : ride === me ? local.car : this.remotes.get(ride)?.car ?? null;
      r.sameRoom = r.state.in === local.room;
    }
    for (const r of this.remotes.values()) r.update(dt, now, this.city, this.noCollide);
  }

  /** Namensschilder positionieren (nach der Kamera) */
  updateTags(camera: THREE.Camera, viewer: THREE.Vector3, myJob: JobId): void {
    const w = window.innerWidth, h = window.innerHeight;
    for (const r of this.remotes.values()) r.updateTag(camera, viewer, w, h, myJob);
  }

  /** Nächster sichtbarer Spieler zu Fuß in Reichweite */
  nearestOnFoot(p: THREE.Vector3, range: number): RemotePlayer | null {
    let best: RemotePlayer | null = null;
    let bd = range * range;
    for (const r of this.remotes.values()) {
      if (!r.shown || r.car) continue;
      const d = r.char.position.distanceToSquared(p);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  /** Nächstes Auto eines anderen Spielers in Reichweite */
  nearestCar(p: THREE.Vector3, range: number): RemotePlayer | null {
    let best: RemotePlayer | null = null;
    let bd = range * range;
    for (const r of this.remotes.values()) {
      if (!r.shown || !r.car) continue;
      const d = Math.min(r.car.position.distanceToSquared(p), r.car.doorPosition(tmp).distanceToSquared(p));
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  }

  /** Figuren anderer Spieler zu Fuß (für Ausweichen, Verkehr) */
  characters(): RemotePlayer['char'][] {
    const out = [];
    for (const r of this.remotes.values()) if (r.shown && !r.car) out.push(r.char);
    return out;
  }

  vehicles(): Vehicle[] {
    const out: Vehicle[] = [];
    for (const r of this.remotes.values()) if (r.shown && r.car) out.push(r.car);
    return out;
  }

  byId(id: string | null): RemotePlayer | null {
    return id ? this.remotes.get(id) ?? null : null;
  }

  dispose(): void {
    this.transport?.close();
    for (const r of this.remotes.values()) r.dispose();
    this.remotes.clear();
  }
}

const tmp = new THREE.Vector3();
