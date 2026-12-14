// Menschen in Innenräumen und am Straßenrand: Personal, das sich zum Spieler dreht, Gäste auf Stühlen
// (Becken auf die Sitzfläche gelegt wie im Auto), Leute, die an einem Fleck stehen, und Kundschaft, die
// zwischen Stationen umhergeht. Die Wege der Kundschaft hängen nur von einer gemeinsamen Uhr ab, damit
// alle Spieler sie an derselben Stelle sehen. Bei einem Überfall heben alle die Hände; wer angegriffen
// wird, geht zu Boden, die anderen fliehen zum Ausgang oder ducken sich.
import * as THREE from 'three';
import type { Character, Ground } from '../entities/Character';
import type { RigPose } from '../entities/CharacterModel';

/** Station in Weltkoordinaten (Blickrichtung `yaw`) */
export interface CrowdSpot { x: number; z: number; yaw: number }

export interface Npc {
  ch: Character;
  role: 'staff' | 'guest';
  mode: 'stand' | 'sit' | 'walk' | 'lie';
  /** Weltposition des Platzes */
  x: number; z: number; y: number; yaw: number;
  pose: RigPose;
  /** Läufer: aktueller Weg und Wartezeit */
  path: { x: number; z: number }[];
  wait: number;
  look: number;
  /** Personal: dreht sich zum Spieler */
  attend: boolean;
  /** fester Zufallswert (Weg der Kundschaft) */
  seed: number;
  /** Zustand nach Gewalt: flieht, duckt sich, liegt am Boden */
  state: 'ok' | 'flee' | 'cower' | 'down';
  /** Sekunden, die die Figur noch mit dem Spieler redet */
  talkT: number;
  lastHp: number;
}

const _p = new THREE.Vector3();
const _dir = new THREE.Vector3();

/** ganzzahliger Mischer für feste Wege */
function mix(a: number, b: number): number {
  let h = (a ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export class Crowd {
  readonly group = new THREE.Group();
  readonly npcs: Npc[] = [];
  /** Stationen der Kundschaft und Quergang (Weltkoordinaten) */
  browse: CrowdSpot[] = [];
  walkZ = 0;
  /** Ausgang (Weltkoordinaten): hierhin fliehen Gäste */
  exit: { x: number; z: number } | null = null;
  panic = false;
  /** gerade Gewalt im Raum (Schüsse, Schlägerei) */
  alarmed = false;
  /** jemand wurde getroffen (Game meldet das Verbrechen) */
  onHurt: ((n: Npc) => void) | null = null;

  /**
   * `parent` liegt im Innenraum-Ursprung (bzw. ist die Szene); die Figuren arbeiten in Weltkoordinaten.
   * `clock` = gemeinsame Uhr in Sekunden (ohne Uhr laufen die Wege zufällig)
   */
  constructor(parent: THREE.Object3D, private readonly ground: Ground, private readonly clock?: () => number) {
    this.group.position.copy(parent.position).multiplyScalar(-1);
    parent.add(this.group);
  }

  /** Figur an einen Platz (Weltkoordinaten) stellen bzw. setzen */
  add(ch: Character, role: Npc['role'], mode: Npc['mode'], x: number, z: number, yaw: number, pose: RigPose, y = 0): Npc {
    const n: Npc = { ch, role, mode, x, z, y, yaw, pose, path: [], wait: 0, look: 0, attend: role === 'staff' && mode === 'stand', seed: 0, state: 'ok', talkT: 0, lastHp: ch.hp };
    ch.position.set(n.x, 0, n.z);
    ch.heading = yaw;
    ch.model.setPose(pose);
    this.group.add(ch.object);
    this.npcs.push(n);
    this.placeSeated(n, 0);
    return n;
  }

  /** Figur herausnehmen (ohne sie zu entsorgen) */
  remove(n: Npc): void {
    const i = this.npcs.indexOf(n);
    if (i >= 0) this.npcs.splice(i, 1);
  }

  /** Figuren, die man angreifen kann */
  get targets(): Character[] {
    return this.npcs.filter((n) => n.ch.alive && n.ch.object.visible).map((n) => n.ch);
  }

  /** nächste Figur zum Ansprechen */
  nearest(p: THREE.Vector3, r: number): Npc | null {
    let best: Npc | null = null;
    let bd = r * r;
    for (const n of this.npcs) {
      if (n.state !== 'ok' || !n.ch.alive || !n.ch.object.visible) continue;
      const d = (n.ch.position.x - p.x) ** 2 + (n.ch.position.z - p.z) ** 2;
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  /** Figur redet ein paar Sekunden mit dem Spieler */
  talk(n: Npc, secs = 6): void {
    n.talkT = secs;
  }

  /** Gewalt bei `at`: Gäste rennen zum Ausgang, Personal duckt sich hinter die Theke */
  alarm(at?: THREE.Vector3): void {
    this.alarmed = true;
    for (const n of this.npcs) {
      if (n.state !== 'ok' || !n.ch.alive) continue;
      if (n.mode === 'sit' || n.mode === 'lie') this.standUp(n);
      if (n.role === 'guest' && this.exit) {
        n.state = 'flee';
        n.path = [];
        const ch = n.ch;
        if (Math.abs(ch.position.z - this.walkZ) > 0.6 && Math.abs(ch.position.x - this.exit.x) > 0.8) n.path.push({ x: ch.position.x, z: this.walkZ });
        n.path.push({ x: this.exit.x, z: this.walkZ }, { x: this.exit.x, z: this.exit.z });
      } else {
        n.state = 'cower';
        if (at) n.look = Math.atan2(at.x - n.ch.position.x, at.z - n.ch.position.z);
      }
    }
  }

  /** vom Stuhl aufstehen: vor den Sitz stellen */
  private standUp(n: Npc): void {
    const fx = Math.sin(n.yaw), fz = Math.cos(n.yaw);
    n.mode = 'stand';
    n.x += fx * 0.45; n.z += fz * 0.45;
    n.ch.position.set(n.x, 0, n.z);
    n.ch.object.position.y = 0;
    n.ch.object.rotation.set(0, n.yaw, 0);
    n.ch.model.setPose('none');
  }

  update(dt: number, viewer?: THREE.Vector3): void {
    for (const n of this.npcs) {
      // getroffen? → Alarm für alle
      if (n.ch.hp < n.lastHp) {
        n.lastHp = n.ch.hp;
        if (n.mode === 'sit' || n.mode === 'lie') this.standUp(n);
        this.onHurt?.(n);
        this.alarm(n.ch.position);
      }
      if (n.ch.object.visible) this.updateNpc(n, dt, viewer);
    }
    // Geflohene verschwinden durch die Tür
    for (let i = this.npcs.length - 1; i >= 0; i--) {
      const n = this.npcs[i];
      if (n.state === 'flee' && !n.path.length) {
        this.npcs.splice(i, 1);
        n.ch.dispose();
      }
    }
  }

  dispose(): void {
    for (const n of this.npcs) n.ch.dispose();
    this.npcs.length = 0;
    this.group.removeFromParent();
  }

  /** Becken der sitzenden Figur auf die Sitzfläche legen (wie im Auto) */
  private placeSeated(n: Npc, dt: number): void {
    const root = n.ch.object;
    root.position.set(n.x, n.mode === 'lie' ? n.y : 0, n.z);
    root.rotation.set(0, n.yaw, 0);
    n.ch.model.update(dt, 0);
    if (n.mode === 'lie') { this.placeLying(n); return; }
    if (n.mode !== 'sit') return;
    const b = n.ch.model.seatBones();
    if (!b) { root.position.y = n.y - 0.45; return; }
    root.updateMatrixWorld(true);
    _p.setFromMatrixPosition(b.pelvis.matrixWorld);
    const fx = Math.sin(n.yaw), fz = Math.cos(n.yaw);
    // Becken etwas hinter die Sitzmitte (Rücken an die Lehne)
    root.position.x += n.x - fx * 0.06 - _p.x;
    root.position.z += n.z - fz * 0.06 - _p.z;
    root.position.y += n.y + 0.1 - _p.y;
  }

  /** Liegen: Kopf auf (x, z), Körper in Richtung `yaw`, Becken knapp über der Liegefläche `y` */
  private placeLying(n: Npc): void {
    const root = n.ch.object;
    const b = n.ch.model.seatBones();
    if (!b) { root.position.y = n.y; root.rotation.set(-Math.PI / 2, n.yaw, 0, 'YXZ'); return; }
    root.updateMatrixWorld(true);
    const hd = _p.setFromMatrixPosition(b.head.matrixWorld);
    const hx = hd.x, hz = hd.z;
    _dir.setFromMatrixPosition(b.pelvis.matrixWorld);
    const a0 = Math.atan2(_dir.x - hx, _dir.z - hz);
    root.rotation.y += n.yaw - a0;
    root.updateMatrixWorld(true);
    _p.setFromMatrixPosition(b.head.matrixWorld);
    root.position.x += n.x - _p.x;
    root.position.z += n.z - _p.z;
    root.updateMatrixWorld(true);
    _dir.setFromMatrixPosition(b.pelvis.matrixWorld);
    root.position.y += n.y + 0.12 - _dir.y;
  }

  private updateNpc(n: Npc, dt: number, viewer?: THREE.Vector3): void {
    const ch = n.ch;
    if (!ch.alive) {
      // am Boden: Umfallen abspielen, liegen bleiben
      n.state = 'down';
      ch.speed = 0;
      ch.update(dt, this.ground);
      return;
    }
    const near = viewer ? Math.hypot(viewer.x - ch.position.x, viewer.z - ch.position.z) : 99;
    if (n.state === 'flee') {
      const tgt = n.path[0];
      ch.model.setPose('none');
      if (tgt) {
        _dir.set(tgt.x - ch.position.x, 0, tgt.z - ch.position.z);
        if (_dir.length() < 0.35) n.path.shift();
        else {
          ch.heading = Math.atan2(_dir.x, _dir.z);
          _dir.normalize();
          ch.position.addScaledVector(_dir, Math.min(4.6 * dt, _dir.length() * 99));
          ch.speed = 4.6;
        }
      }
      ch.update(dt, this.ground);
      return;
    }
    if (n.state === 'cower') {
      ch.speed = 0;
      ch.turnTowards(n.look, dt * 4);
      ch.model.setPose(this.panic ? 'handsup' : 'crouch');
      ch.update(dt, this.ground);
      return;
    }
    if (this.panic) {
      ch.model.setPose(n.mode === 'sit' ? 'sit' : n.mode === 'lie' ? 'lie' : 'handsup');
      if (n.mode === 'sit' || n.mode === 'lie') { this.placeSeated(n, dt); return; }
      if (viewer) ch.faceTowards(viewer);
      ch.speed = 0;
      ch.update(dt, this.ground);
      return;
    }
    if (n.talkT > 0) n.talkT -= dt;
    if (n.mode === 'sit' || n.mode === 'lie') {
      ch.model.setPose(n.mode === 'lie' ? 'lie' : 'sit');
      this.placeSeated(n, dt);
      return;
    }
    if (n.mode === 'stand') {
      let want = n.yaw;
      if (viewer && (n.attend || n.talkT > 0 ? near < 5 : near < 2.2)) want = Math.atan2(viewer.x - ch.position.x, viewer.z - ch.position.z);
      ch.turnTowards(want, dt * 3);
      ch.model.setPose((n.attend && near < 2.6) || n.talkT > 0 ? 'talk' : n.pose);
      ch.position.x = n.x; ch.position.z = n.z;
      ch.speed = 0;
      ch.update(dt, this.ground);
      return;
    }
    if (this.clock && this.browse.length >= 2) { this.scheduled(n, dt, viewer); return; }
    // Kundschaft ohne gemeinsame Uhr: zum nächsten Ziel gehen, dort schauen, weiter
    if (n.wait > 0) {
      n.wait -= dt;
      ch.speed = 0;
      ch.turnTowards(n.look, dt * 4);
      if (n.wait <= 0) this.planWalk(n);
      ch.model.setPose(n.wait > 0 && n.wait < 2 && (n.look * 1000) % 3 < 1 ? 'phone' : 'none');
      ch.update(dt, this.ground);
      return;
    }
    ch.model.setPose('none');
    const tgt = n.path[0];
    if (!tgt) { n.wait = 2 + Math.random() * 4; return; }
    _dir.set(tgt.x - ch.position.x, 0, tgt.z - ch.position.z);
    const dist = _dir.length();
    if (viewer && near < 0.8) { ch.speed = 0; ch.update(dt, this.ground); return; } // Spieler im Weg: kurz warten
    if (dist < 0.25) {
      n.path.shift();
      if (!n.path.length) n.wait = 3 + Math.random() * 6;
    } else ch.move(_dir, 1.05, dt, 6);
    ch.update(dt, this.ground);
  }

  /** Station Nummer `k` im festen Plan einer Figur */
  private station(n: Npc, k: number): CrowdSpot {
    const len = this.browse.length;
    const i = mix(n.seed, k) % len;
    const prev = mix(n.seed, k - 1) % len;
    return this.browse[i === prev ? (i + 1) % len : i];
  }

  /** Kundschaft nach gemeinsamer Uhr: Lage ist eine reine Funktion der Zeit */
  private scheduled(n: Npc, dt: number, viewer?: THREE.Vector3): void {
    const ch = n.ch;
    const T = 9 + (n.seed % 5);
    const t = this.clock!() + (n.seed % 997);
    const k = Math.floor(t / T);
    const tau = t - k * T;
    const a = this.station(n, k - 1), b = this.station(n, k);
    // Weg über den Quergang
    const pts = Math.abs(a.x - b.x) > 0.8 ? [a, { x: a.x, z: this.walkZ }, { x: b.x, z: this.walkZ }, b] : [a, b];
    let L = 0;
    for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    const v = Math.max(1.05, L / (T * 0.75));
    let s = tau * v;
    if (n.talkT > 0) {
      // redet mit dem Spieler: stehen bleiben und zuhören
      ch.speed = 0;
      if (viewer) ch.turnTowards(Math.atan2(viewer.x - ch.position.x, viewer.z - ch.position.z), dt * 4);
      ch.model.setPose('talk');
      ch.update(dt, this.ground);
      return;
    }
    if (s >= L) {
      ch.position.x = b.x; ch.position.z = b.z;
      ch.speed = 0;
      ch.turnTowards(b.yaw, dt * 4);
      ch.model.setPose(tau > T - 3 && n.seed % 3 === 0 ? 'phone' : 'none');
    } else {
      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1], p1 = pts[i];
        const l = Math.hypot(p1.x - p0.x, p1.z - p0.z);
        if (s <= l || i === pts.length - 1) {
          const f = l > 1e-4 ? Math.min(1, s / l) : 1;
          const x = p0.x + (p1.x - p0.x) * f, z = p0.z + (p1.z - p0.z) * f;
          if (l > 1e-4) ch.turnTowards(Math.atan2(p1.x - p0.x, p1.z - p0.z), dt * 8);
          ch.position.x = x; ch.position.z = z;
          break;
        }
        s -= l;
      }
      ch.speed = v;
      ch.model.setPose('none');
    }
    // eigene Kollision überspringen: der Weg ist fest
    const gy = this.ground.groundHeight(ch.position.x, ch.position.z);
    ch.position.y = gy;
    ch.object.position.copy(ch.position);
    ch.object.rotation.y = ch.heading;
    ch.model.update(dt, ch.speed);
  }

  /** neuer Weg: über den Quergang zur nächsten Station */
  private planWalk(n: Npc): void {
    if (this.browse.length < 2) { n.wait = 5; return; }
    const ch = n.ch;
    let b = this.browse[Math.floor(Math.random() * this.browse.length)];
    for (let k = 0; k < 4 && Math.hypot(b.x - ch.position.x, b.z - ch.position.z) < 0.6; k++) b = this.browse[Math.floor(Math.random() * this.browse.length)];
    n.path = [];
    if (Math.abs(b.x - ch.position.x) > 0.8) {
      n.path.push({ x: ch.position.x, z: this.walkZ }, { x: b.x, z: this.walkZ });
    }
    n.path.push({ x: b.x, z: b.z });
    n.look = b.yaw;
  }
}
