// Menschen in Innenräumen: Personal, das sich zum Spieler dreht, Gäste auf Stühlen (Becken auf die
// Sitzfläche gelegt wie im Auto), Leute, die an einem Fleck stehen, und Kundschaft, die zwischen
// Stationen umhergeht. Bei einem Überfall heben alle die Hände.
import * as THREE from 'three';
import type { Character, Ground } from '../entities/Character';
import type { RigPose } from '../entities/CharacterModel';

/** Station in Weltkoordinaten (Blickrichtung `yaw`) */
export interface CrowdSpot { x: number; z: number; yaw: number }

export interface Npc {
  ch: Character;
  role: 'staff' | 'guest';
  mode: 'stand' | 'sit' | 'walk';
  /** Weltposition des Platzes */
  x: number; z: number; y: number; yaw: number;
  pose: RigPose;
  /** Läufer: aktueller Weg und Wartezeit */
  path: { x: number; z: number }[];
  wait: number;
  look: number;
  /** Personal: dreht sich zum Spieler */
  attend: boolean;
}

const _p = new THREE.Vector3();
const _dir = new THREE.Vector3();

export class Crowd {
  readonly group = new THREE.Group();
  readonly npcs: Npc[] = [];
  /** Stationen der Kundschaft und Quergang (Weltkoordinaten) */
  browse: CrowdSpot[] = [];
  walkZ = 0;
  panic = false;

  /** `parent` liegt im Innenraum-Ursprung; die Figuren arbeiten in Weltkoordinaten */
  constructor(parent: THREE.Object3D, private readonly ground: Ground) {
    this.group.position.copy(parent.position).multiplyScalar(-1);
    parent.add(this.group);
  }

  /** Figur an einen Platz (Weltkoordinaten) stellen bzw. setzen */
  add(ch: Character, role: Npc['role'], mode: Npc['mode'], x: number, z: number, yaw: number, pose: RigPose, y = 0): Npc {
    const n: Npc = { ch, role, mode, x, z, y, yaw, pose, path: [], wait: 0, look: 0, attend: role === 'staff' && mode === 'stand' };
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

  update(dt: number, viewer?: THREE.Vector3): void {
    for (const n of this.npcs) if (n.ch.object.visible) this.updateNpc(n, dt, viewer);
  }

  dispose(): void {
    for (const n of this.npcs) n.ch.dispose();
    this.group.removeFromParent();
  }

  /** Becken der sitzenden Figur auf die Sitzfläche legen (wie im Auto) */
  private placeSeated(n: Npc, dt: number): void {
    const root = n.ch.object;
    root.position.set(n.x, 0, n.z);
    root.rotation.y = n.yaw;
    n.ch.model.update(dt, 0);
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

  private updateNpc(n: Npc, dt: number, viewer?: THREE.Vector3): void {
    const ch = n.ch;
    const near = viewer ? Math.hypot(viewer.x - ch.position.x, viewer.z - ch.position.z) : 99;
    if (this.panic) {
      ch.model.setPose(n.mode === 'sit' ? 'sit' : 'handsup');
      if (n.mode === 'sit') { this.placeSeated(n, dt); return; }
      if (viewer) ch.faceTowards(viewer);
      ch.speed = 0;
      ch.update(dt, this.ground);
      return;
    }
    if (n.mode === 'sit') {
      ch.model.setPose('sit');
      this.placeSeated(n, dt);
      return;
    }
    if (n.mode === 'stand') {
      let want = n.yaw;
      if (viewer && (n.attend ? near < 5 : near < 2.2)) want = Math.atan2(viewer.x - ch.position.x, viewer.z - ch.position.z);
      ch.turnTowards(want, dt * 3);
      ch.model.setPose(n.attend && near < 2.6 ? 'talk' : n.pose);
      ch.position.x = n.x; ch.position.z = n.z;
      ch.speed = 0;
      ch.update(dt, this.ground);
      return;
    }
    // Kundschaft: zum nächsten Ziel gehen, dort schauen, weiter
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
