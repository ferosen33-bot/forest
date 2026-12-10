// Straßenrennen zwischen echten Spielern (oder allein gegen die Uhr).
// Wer im Auto sitzt, schreibt ein Rennen aus (/rennen oder Handy). Die Strecke entsteht aus dem
// Straßennetz und einer Saat → bei allen Teilnehmern exakt gleich, ohne dass Punkte übertragen werden.
// Fahrer in der Nähe werden gefragt, ob sie mitfahren. Nach der Wartezeit (oder „/rennen start“)
// zählt der Veranstalter für alle herunter; Kontrollpunkte, Zwischenstände und Zieleinlauf gehen an
// alle Teilnehmer. Jeder misst seine eigene Zeit – es gibt keinen Schiedsrichter-Server.
import * as THREE from 'three';
import type { Multiplayer } from '../net/Multiplayer';
import type { WorldKind } from '../net/Protocol';
import type { RemotePlayer } from '../net/RemotePlayer';
import { DIRS, type Dir, type RoadGraph } from '../world/RoadGraph';
import type { Chat } from '../ui/Chat';

export const RACE_CPS = 8;
/** Wartezeit, bis das Rennen startet (Sekunden) */
export const LOBBY_TIME = 25;
const COUNTDOWN = 3;
/** Kontrollpunkt gilt als erreicht innerhalb dieses Radius (Meter) */
export const CP_RADIUS = 11;
const JOIN_RANGE = 140;
const MAX_RACE = 360;
const PRIZES = [600, 300, 150];

/** Kleiner, deterministischer Zufall (gleiche Saat → gleiche Strecke bei allen) */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Strecke: von der Kreuzung am Start aus 1–2 Blocks geradeaus, dann abbiegen … – möglichst ohne
 * Kreuzungen doppelt zu befahren. Ergebnis: Kontrollpunkte (Kreuzungsmitten), der letzte ist das Ziel.
 */
export function buildTrack(g: RoadGraph, sx: number, sz: number, seed: number, count = RACE_CPS): { x: number; z: number }[] {
  const r = rng(seed);
  let { i, k } = g.nearest(sx, sz);
  const seen = new Set<string>([`${i},${k}`]);
  const pts: { x: number; z: number }[] = [];
  let dir = g.validDirs(i, k)[Math.floor(r() * g.validDirs(i, k).length)] ?? 0;
  for (let c = 0; c < count; c++) {
    const free = (d: Dir) => g.inGrid(i + DIRS[d][0], k + DIRS[d][1]) && !seen.has(`${i + DIRS[d][0]},${k + DIRS[d][1]}`);
    if (c > 0) {
      // abbiegen (links/rechts), sonst geradeaus, notfalls irgendwohin
      const back = ((dir + 2) % 4) as Dir;
      const turns = ([((dir + 1) % 4), ((dir + 3) % 4)] as Dir[]).filter(free);
      if (turns.length) dir = turns[Math.floor(r() * turns.length)];
      else if (!free(dir)) {
        const any = ([0, 1, 2, 3] as Dir[]).filter((d) => d !== back && free(d));
        dir = any.length ? any[0] : g.validDirs(i, k).find((d) => d !== back) ?? back;
      }
    }
    const steps = 1 + Math.floor(r() * 2);
    for (let s = 0; s < steps; s++) {
      const ni = i + DIRS[dir][0], nk = k + DIRS[dir][1];
      if (!g.inGrid(ni, nk) || (s > 0 && seen.has(`${ni},${nk}`))) break;
      i = ni; k = nk;
      seen.add(`${i},${k}`);
    }
    pts.push({ x: g.centers[i], z: g.centers[k] });
  }
  return pts;
}

/** Streckenlänge vom Start über alle Kontrollpunkte (Luftlinie je Abschnitt) */
export function trackLength(start: { x: number; z: number }, track: { x: number; z: number }[]): number {
  let m = 0;
  let a = start;
  for (const b of track) { m += Math.hypot(b.x - a.x, b.z - a.z); a = b; }
  return m;
}

export function formatTime(ms: number): string {
  const t = Math.max(0, ms) / 1000;
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0').replace('.', ',')}`;
}

export interface RaceHost {
  readonly mp: Multiplayer;
  readonly chat: Chat;
  readonly graph: RoadGraph;
  readonly scene: THREE.Scene;
  readonly name: string;
  /** Position des eigenen Autos (null = nicht am Steuer) */
  readonly carPos: THREE.Vector3 | null;
  toast(text: string, kind?: 'info' | 'good' | 'bad' | 'level'): void;
  reward(xp: number, cash: number): void;
  setWaypoint(p: { x: number; z: number } | null, label?: string): void;
  beep(go: boolean): void;
  checkpoint(): void;
  /** eigener Zieleinlauf (für die Bestenliste) */
  finished?(place: number, field: number, meters: number, ms: number): void;
}

type Phase = 'idle' | 'lobby' | 'countdown' | 'racing' | 'done';

export class Race {
  phase: Phase = 'idle';
  /** Veranstalter: null = ich selbst */
  private hostId: string | null = null;
  private seed = 0;
  private track: { x: number; z: number }[] = [];
  private start = { x: 0, z: 0 };
  private t = 0;
  private cp = 0;
  /** Teilnehmer (Peer-ID) → erreichter Kontrollpunkt (−1 = am Start), Zeit im Ziel */
  private riders = new Map<string, { name: string; cp: number; fin: number | null }>();
  private finishers: string[] = [];
  private lastCount = -1;
  private marker: THREE.Group;
  private beamMat: THREE.MeshBasicMaterial;

  constructor(private h: RaceHost) {
    // Markierung des nächsten Kontrollpunkts: Lichtsäule + Bodenring
    this.marker = new THREE.Group();
    this.beamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.1, 0.2), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(CP_RADIUS * 0.55, CP_RADIUS * 0.55, 40, 32, 1, true), this.beamMat);
    beam.position.y = 20;
    const ring = new THREE.Mesh(new THREE.RingGeometry(CP_RADIUS * 0.5, CP_RADIUS * 0.62, 48).rotateX(-Math.PI / 2), this.beamMat);
    ring.position.y = 0.25;
    this.marker.add(beam, ring);
    this.marker.visible = false;
    h.scene.add(this.marker);
  }

  get active(): boolean {
    return this.phase !== 'idle';
  }

  /** Auto festhalten (Countdown) */
  get holding(): boolean {
    return this.phase === 'countdown';
  }

  /** /rennen: ausschreiben, „start“ = sofort starten (nur Veranstalter) */
  command(start: boolean): void {
    const h = this.h;
    if (start) {
      if (this.phase === 'lobby' && this.hostId === null) this.go();
      else h.chat.add('sys', 'Starten kann nur, wer das Rennen ausgeschrieben hat.');
      return;
    }
    if (this.phase !== 'idle') { h.chat.add('sys', 'Du bist schon in einem Rennen. Aussteigen beendet es.'); return; }
    const p = h.carPos;
    if (!p) { h.chat.add('sys', 'Rennen gibt es nur am Steuer eines Autos.'); return; }
    this.seed = (Math.random() * 2 ** 31) | 0;
    this.hostId = null;
    this.setup(p.x, p.z);
    this.riders.set('', { name: h.name, cp: -1, fin: null });
    h.mp.world('race', String(this.seed), 0, p);
    const solo = !h.mp.online || h.mp.count <= 1;
    h.toast(solo ? '🏁 Rennen gegen die Uhr – gleich geht’s los!' : `🏁 Rennen ausgeschrieben – Start in ${LOBBY_TIME} s (/rennen start = sofort)`, 'info');
    h.chat.add('sys', solo ? ' Niemand in der Nähe – du fährst gegen die Uhr.' : ' Fahrer in der Nähe können mitmachen.', '🏁 Straßenrennen');
    this.t = solo ? LOBBY_TIME - 2 : 0;
  }

  private setup(x: number, z: number): void {
    this.track = buildTrack(this.h.graph, x, z, this.seed);
    this.start = { x, z };
    this.phase = 'lobby';
    this.cp = 0;
    this.t = 0;
    this.finishers = [];
    this.riders.clear();
    this.lastCount = -1;
  }

  private go(): void {
    const h = this.h;
    this.phase = 'countdown';
    this.t = 0;
    if (this.hostId === null) h.mp.world('raceGo', String(this.seed), this.riders.size, h.carPos ?? { x: 0, z: 0 });
  }

  /** aussteigen, Auto weg, aufgegeben */
  quit(reason = 'Rennen beendet.'): void {
    if (this.phase === 'idle') return;
    const h = this.h;
    if (this.phase !== 'done') {
      h.mp.world('raceLeave', this.hostId ?? '', 0, h.carPos ?? { x: 0, z: 0 });
      h.toast(`🏁 ${reason}`, 'info');
    }
    this.phase = 'idle';
    this.marker.visible = false;
    this.riders.clear();
    h.setWaypoint(null);
  }

  update(dt: number): void {
    if (this.phase === 'idle') return;
    const h = this.h;
    const p = h.carPos;
    if (!p) { this.quit('Ausgestiegen – Rennen aufgegeben.'); return; }
    this.t += dt;
    this.beamMat.opacity = 0.28 + Math.sin(this.t * 5) * 0.08;
    if (this.phase === 'lobby') {
      // zum Start (erster Kontrollpunkt liegt dahinter – Start ist der Ausschreibungsort)
      if (this.hostId === null && this.t >= LOBBY_TIME) this.go();
      else if (this.hostId !== null && this.t > LOBBY_TIME + 30) this.quit('Das Rennen ist nicht gestartet.');
      return;
    }
    if (this.phase === 'countdown') {
      const n = Math.ceil(COUNTDOWN - this.t);
      if (n !== this.lastCount) {
        this.lastCount = n;
        if (n > 0) { h.beep(false); h.toast(`🏁 ${n}`, 'level'); }
      }
      if (this.t >= COUNTDOWN) {
        this.phase = 'racing';
        this.t = 0;
        h.beep(true);
        h.toast('🏁 LOS!', 'level');
        this.showCp();
      }
      return;
    }
    if (this.phase === 'racing') {
      const c = this.track[this.cp];
      if (Math.hypot(c.x - p.x, c.z - p.z) < CP_RADIUS) {
        this.cp++;
        h.checkpoint();
        const me = this.riders.get('');
        if (me) me.cp = this.cp - 1;
        if (this.cp >= this.track.length) this.finish();
        else {
          h.mp.world('raceCp', this.hostId ?? '', this.cp - 1, c);
          this.showCp();
        }
      } else if (this.t > MAX_RACE) this.quit('Zeit abgelaufen.');
    }
  }

  private showCp(): void {
    const c = this.track[this.cp];
    const last = this.cp === this.track.length - 1;
    this.marker.position.set(c.x, 0, c.z);
    this.marker.visible = true;
    this.beamMat.color.set(last ? new THREE.Color(1.8, 1.8, 1.8) : new THREE.Color(1.6, 1.1, 0.2));
    this.h.setWaypoint(c, last ? '🏁 Ziel' : `🏁 Kontrollpunkt ${this.cp + 1}/${this.track.length}`);
  }

  private finish(): void {
    const h = this.h;
    const ms = Math.round(this.t * 1000);
    const place = this.finishers.length + 1;
    this.finishers.push('');
    const me = this.riders.get('');
    if (me) me.fin = ms;
    this.phase = 'done';
    this.marker.visible = false;
    h.setWaypoint(null);
    h.mp.world('raceFin', this.hostId ?? '', ms, h.carPos ?? { x: 0, z: 0 });
    const others = this.riders.size > 1;
    const prize = others ? PRIZES[place - 1] ?? 50 : 150;
    h.reward(others ? 60 - place * 10 : 25, prize);
    h.toast(others ? `🏁 Platz ${place} · ${formatTime(ms)} · +${prize} $` : `🏁 Im Ziel: ${formatTime(ms)} · +${prize} $`, 'level');
    h.chat.add('sys', ` ${place}. ${h.name} · ${formatTime(ms)}`, '🏁');
    h.finished?.(place, this.riders.size, trackLength(this.start, this.track), ms);
    // nach dem Zieleinlauf noch kurz die Ergebnisse der anderen sammeln, dann frei
    setTimeout(() => { if (this.phase === 'done') this.phase = 'idle'; }, 60_000);
  }

  /** Text für die Zielzeile oben */
  get objective(): string | null {
    switch (this.phase) {
      case 'lobby': return this.hostId === null
        ? `🏁 Rennen · ${this.riders.size} Fahrer · Start in ${Math.max(0, Math.ceil(LOBBY_TIME - this.t))} s`
        : '🏁 Warte auf den Start …';
      case 'countdown': return '🏁 Gleich geht’s los …';
      case 'racing': {
        const ahead = [...this.riders.entries()].filter(([id, r]) => id !== '' && (r.fin !== null || r.cp + 1 > this.cp)).length;
        return `🏁 Kontrollpunkt ${this.cp + 1}/${this.track.length} · Platz ${ahead + 1}/${this.riders.size} · ${formatTime(this.t * 1000)}`;
      }
      default: return null;
    }
  }

  /** Ereignis eines anderen Spielers */
  heard(from: RemotePlayer, w: WorldKind, s: string, n: number, at: { x: number; z: number }): void {
    const h = this.h;
    const me = h.mp.selfId;
    if (w === 'race') {
      const p = h.carPos;
      if (this.phase !== 'idle' || !p) {
        if (!this.active) h.chat.add('sys', ` ${from.name} schreibt ein Straßenrennen aus (nur am Steuer).`, '🏁');
        return;
      }
      if (Math.hypot(at.x - p.x, at.z - p.z) > JOIN_RANGE) return;
      const seed = parseInt(s, 10);
      if (!Number.isFinite(seed)) return;
      h.chat.ask('🏁 Straßenrennen', `${from.name} fordert dich heraus. Mitfahren?`, 'Dabei!', 'Nein', (ok) => {
        if (!ok || this.phase !== 'idle' || !h.carPos) return;
        this.seed = seed;
        this.setup(at.x, at.z);
        this.hostId = from.id;
        this.riders.set('', { name: h.name, cp: -1, fin: null });
        this.riders.set(from.id, { name: from.name, cp: -1, fin: null });
        h.mp.world('raceJoin', from.id, 0, h.carPos);
        h.setWaypoint(at, `🏁 Start bei ${from.name}`);
        h.toast('🏁 Du bist dabei – fahr zum Start!', 'good');
      }, 20);
      return;
    }
    if (!this.active) return;
    const host = this.hostId ?? me;
    if (w === 'raceJoin' && s === host) {
      // jemand macht bei meinem (bzw. unserem) Rennen mit
      if (!this.riders.has(from.id)) {
        this.riders.set(from.id, { name: from.name, cp: -1, fin: null });
        h.chat.add('sys', ` ${from.name} fährt mit (${this.riders.size} Fahrer).`, '🏁');
      }
      return;
    }
    if (w === 'raceGo' && from.id === this.hostId && this.phase === 'lobby') {
      if (String(this.seed) !== s) return;
      this.go();
      return;
    }
    // Veranstalter selbst schickt seine Kontrollpunkte mit s = '' (eigene Rennen-ID)
    const ours = s === host || (s === '' && from.id === this.hostId);
    if (!ours) return;
    let r = this.riders.get(from.id);
    if (!r && (w === 'raceCp' || w === 'raceFin')) {
      // später beigetreten, als ich schon dabei war → jetzt mitzählen
      r = { name: from.name, cp: -1, fin: null };
      this.riders.set(from.id, r);
    }
    if (!r) return;
    if (w === 'raceCp') r.cp = Math.max(r.cp, n);
    else if (w === 'raceFin' && r.fin === null) {
      r.fin = n;
      r.cp = this.track.length - 1;
      this.finishers.push(from.id);
      h.chat.add('sys', ` ${this.finishers.length}. ${from.name} · ${formatTime(n)}`, '🏁');
    } else if (w === 'raceLeave') {
      this.riders.delete(from.id);
      h.chat.add('sys', ` ${from.name} ist ausgestiegen.`, '🏁');
      if (from.id === this.hostId && this.phase === 'lobby') this.quit('Der Veranstalter hat abgesagt.');
    }
  }

  dispose(): void {
    this.marker.removeFromParent();
  }
}
