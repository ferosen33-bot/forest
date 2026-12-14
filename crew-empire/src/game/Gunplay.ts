// Schießen: Waffe wechseln, Zielhilfe (Handy) oder freies Zielen mit Fadenkreuz (Kopftreffer),
// Schüsse aus dem Autofenster, Einschläge in Autos, Scheiben, Wänden und Boden, Nachladen,
// Waffenladen, Beschlagnahme – und die Schüsse der anderen Spieler (Leuchtspur, Knall, Waffe in der Hand).
import * as THREE from 'three';
import type { GameAudio } from '../core/Audio';
import type { Character } from '../entities/Character';
import type { Vehicle } from '../entities/Vehicle';
import type { RemotePlayer } from '../net/RemotePlayer';
import { SHOT_WRAP } from '../net/Protocol';
import type { MenuItem } from '../ui/Chat';
import type { City } from '../world/City';
import type { CollisionWorld } from '../world/Collision';
import { Decals } from '../world/Decals';
import { Tracers } from '../world/Tracers';
import { rayCharacter, raySphere } from './Ballistics';
import type { GameStateData } from './State';
import type { Crime } from './Wanted';
import {
  addAmmo, canDriveBy, DRIVE_BY, encodeHits, hitChance, isGun, MAX_HITS, nextWeapon, pelletHits, pickTarget,
  SHOP_WEAPONS, shotDamage, WEAPON_IDS, WEAPONS, weaponByIndex, weaponLocked, type WeaponId,
} from './Weapons';

export interface GunHost {
  scene: THREE.Scene;
  city: City;
  camera: THREE.Camera;
  audio: GameAudio;
  readonly state: GameStateData;
  readonly player: Character;
  /** Gangs und Polizisten zu Fuß */
  readonly rivals: Character[];
  readonly peds: Character[];
  readonly remotes: RemotePlayer[];
  /** Autos in der Nähe (Verkehr, geparkt, Polizei, andere Spieler, eigenes) */
  vehicles(): Vehicle[];
  /** eigenes Auto (Fahrer) */
  readonly car: Vehicle | null;
  readonly indoors: boolean;
  /** Wände, die Kugeln aufhalten (draußen Stadt, drinnen Raum) */
  walls(): CollisionWorld;
  groundY(x: number, z: number): number;
  /** Kamera-Blickrichtung (waagrecht) */
  aimDir(out: THREE.Vector3): THREE.Vector3;
  /** Zielen per rechter Maustaste gehalten? */
  aimHeld(): boolean;
  shake(n: number): void;
  crime(c: Crime): void;
  panic(at: THREE.Vector3, radius: number): void;
  /** Treffer an einen anderen Spieler melden (n = encodeHits) */
  sendShot(r: RemotePlayer, n: number): void;
  toast(text: string, kind: 'good' | 'bad' | 'info'): void;
  menu(title: string, sub: string, items: MenuItem[]): void;
  reward(xp: number, cash: number, at?: THREE.Vector3): void;
  save(): void;
  /** darf hier gerade zu Fuß geschossen werden? (nicht gefesselt, nicht in Haft) */
  canShoot(): boolean;
  /** Effekte: Funken (Metall) oder Glassplitter an `at`, fliegen Richtung `dir` */
  fx?(kind: 'sparks' | 'glass', at: THREE.Vector3, dir: THREE.Vector3): void;
  /** K.o. durch den Spieler (Kopfschuss = true): kurze Zeitlupe */
  knockout?(head: boolean): void;
}

type Target = { pos: THREE.Vector3; char: Character; remote: RemotePlayer | null };

/** Ergebnis einer Kugelbahn */
interface Hit {
  kind: 'none' | 'char' | 'car' | 'wall' | 'ground';
  t: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  target?: Target;
  head?: boolean;
  car?: Vehicle;
  glass?: boolean;
  /** Treffpunkt und Normale im Auto */
  local?: THREE.Vector3;
  localN?: THREE.Vector3;
}

const _dir = new THREE.Vector3(), _from = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Vector3();
const _ray = new THREE.Ray(), _inv = new THREE.Matrix4(), _hp = new THREE.Vector3();
const _u = new THREE.Vector3(), _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const AIM_CONE = 0.45;
const CAR_CONE = 0.32;

/** Normale der getroffenen Seite eines Quaders */
function boxNormal(b: THREE.Box3, p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const d = [p.x - b.min.x, b.max.x - p.x, p.y - b.min.y, b.max.y - p.y, p.z - b.min.z, b.max.z - p.z];
  let k = 0;
  for (let i = 1; i < 6; i++) if (d[i] < d[k]) k = i;
  return out.set(k === 0 ? -1 : k === 1 ? 1 : 0, k === 2 ? -1 : k === 3 ? 1 : 0, k === 4 ? -1 : k === 5 ? 1 : 0);
}

/** Richtung leicht streuen (Kegel mit halbem Winkel `spread`) */
function jitter(d: THREE.Vector3, spread: number, out: THREE.Vector3): THREE.Vector3 {
  if (spread <= 0) return out.copy(d);
  _u.crossVectors(d, Math.abs(d.y) > 0.95 ? _p.set(1, 0, 0) : _up).normalize();
  _v.crossVectors(d, _u);
  const r = Math.sqrt(Math.random()) * Math.tan(spread), a = Math.random() * Math.PI * 2;
  return out.copy(d).addScaledVector(_u, Math.cos(a) * r).addScaledVector(_v, Math.sin(a) * r).normalize();
}

export class Gunplay {
  readonly tracers: Tracers;
  readonly decals = new Decals();
  /** Schuss im Magazin je Waffe (nicht gespeichert: nach dem Laden voll) */
  private clip: Partial<Record<WeaponId, number>> = {};
  private reloadT = 0;
  /** Schuss-Zähler und letzter Zielpunkt fürs Netz */
  shots: [number, number, number] | null = null;
  private crimeT = 0;
  private panicT = 0;
  /** gesammelte Treffer an echten Spielern (alle ¼ s gemeldet) */
  private pending = new Map<RemotePlayer, { hits: number; heads: number }>();
  private flushT = 0;
  /** angepeiltes Ziel (für die Blickrichtung beim Schießen im Laufen) */
  facing: THREE.Vector3 | null = null;
  private facingT = 0;
  private lockT = 0;
  private lock: Target | null = null;
  private remoteShots = new Map<string, number>();
  /** Zielmodus (Knopf am Handy) */
  private aimOn = false;
  /** Zielmodus gerade aktiv (Kamera über der Schulter, Fadenkreuz in der Mitte) */
  aimMode = false;
  private carFireT = 0;
  private carHintT = 0;
  private markT = 0;
  private btn: HTMLElement;
  private icon: HTMLElement;
  private ammoEl: HTMLElement;
  private attackBtn: HTMLElement | null;
  private aimBtn: HTMLElement | null;
  private carBtn: HTMLElement | null;
  private cross: HTMLDivElement;
  private uiKey = '';

  constructor(private h: GunHost) {
    this.tracers = new Tracers(h.scene);
    this.btn = document.getElementById('btn-weapon')!;
    this.icon = document.getElementById('weapon-icon')!;
    this.ammoEl = document.getElementById('weapon-ammo')!;
    this.attackBtn = document.getElementById('btn-attack');
    this.aimBtn = document.getElementById('btn-aim');
    this.carBtn = document.getElementById('btn-carshoot');
    this.btn.addEventListener('click', () => this.cycle());
    this.aimBtn?.addEventListener('click', (e) => { e.stopPropagation(); this.aimOn = !this.aimOn; h.audio.click(); });
    this.cross = document.createElement('div');
    this.cross.id = 'crosshair';
    this.cross.className = 'hidden';
    document.getElementById('hud')?.appendChild(this.cross);
    h.player.setWeapon(this.equipped);
  }

  get equipped(): WeaponId {
    return this.h.state.arsenal.equipped;
  }

  get def() {
    return WEAPONS[this.equipped];
  }

  /** Nummer der Waffe fürs Netz */
  get netIndex(): number {
    return WEAPON_IDS.indexOf(this.equipped);
  }

  get reloading(): boolean {
    return this.reloadT > 0;
  }

  equip(id: WeaponId, quiet = false): void {
    const a = this.h.state.arsenal;
    if (id !== 'fists' && !a.owned.includes(id)) return;
    a.equipped = id;
    this.reloadT = 0;
    this.h.player.setWeapon(id);
    if (!isGun(id)) this.aimOn = false;
    if (!quiet) {
      this.h.audio.click();
      const d = WEAPONS[id];
      this.h.toast(`${d.icon} ${d.name}${isGun(id) ? ` · ${this.ammoOf(id)} Schuss` : ''}`, 'info');
    }
    this.h.save();
  }

  cycle(): void {
    if (!this.h.player.alive) return;
    this.equip(nextWeapon(this.h.state.arsenal));
  }

  private ammoOf(id: WeaponId): number {
    return this.h.state.arsenal.ammo[id] ?? 0;
  }

  private clipOf(id: WeaponId): number {
    const c = this.clip[id];
    if (c !== undefined) return Math.min(c, this.ammoOf(id));
    const n = Math.min(WEAPONS[id].mag, this.ammoOf(id));
    this.clip[id] = n;
    return n;
  }

  /** Nachladen (von Hand oder automatisch bei leerem Magazin) */
  reload(): void {
    const id = this.equipped;
    if (!isGun(id) || this.reloadT > 0) return;
    const def = WEAPONS[id];
    if (this.clipOf(id) >= Math.min(def.mag, this.ammoOf(id))) return;
    this.reloadT = def.reload;
    this.h.audio.reload();
  }

  /** Schadenswerte für den Nahkampf (Fäuste oder Schläger) */
  melee(): { damage: number; range: number; cooldown: number } | null {
    if (this.equipped === 'bat') return { damage: WEAPONS.bat.damage, range: WEAPONS.bat.range, cooldown: WEAPONS.bat.rate };
    return null;
  }

  /** Magazin leer: nachladen oder melden. true = kein Schuss möglich */
  private empty(id: WeaponId): boolean {
    if (this.clipOf(id) > 0) return false;
    if (this.ammoOf(id) > 0) this.reload();
    else {
      this.h.audio.dryFire();
      this.h.toast('Keine Munition – im Waffenladen nachkaufen', 'bad');
    }
    return true;
  }

  /**
   * Abzug drücken (zu Fuß). true = Schusswaffe ausgerüstet (auch wenn leer oder beim Nachladen) –
   * dann gibt es keinen Faustschlag.
   */
  trigger(): boolean {
    const id = this.equipped;
    if (!isGun(id)) return false;
    const h = this.h, pl = h.player;
    if (!pl.canAttack() || this.reloadT > 0) return true;
    if (!h.canShoot()) { pl.attackCooldown = 0.4; return true; }
    if (this.empty(id)) { pl.attackCooldown = this.ammoOf(id) > 0 ? 0.35 : 1.2; return true; }
    this.fire(id, null);
    pl.attackCooldown = WEAPONS[id].rate;
    return true;
  }

  /** Waffe für Schüsse aus dem Auto: die ausgerüstete, sonst MP oder Pistole mit Munition */
  private driveWeapon(): WeaponId | null {
    const a = this.h.state.arsenal;
    if (canDriveBy(a.equipped) && this.ammoOf(a.equipped) > 0) return a.equipped;
    for (const id of [...DRIVE_BY].reverse()) if (a.owned.includes(id) && this.ammoOf(id) > 0) return id;
    return canDriveBy(a.equipped) ? a.equipped : null;
  }

  /** Schuss aus dem Autofenster (Abzug gehalten) */
  driveBy(car: Vehicle): void {
    const h = this.h;
    if (this.carFireT > 0 || this.reloadT > 0 || !h.player.alive) return;
    const id = this.driveWeapon();
    if (!id) {
      if (this.carHintT <= 0) { h.toast('Aus dem Auto geht nur Pistole oder Maschinenpistole', 'bad'); this.carHintT = 3; }
      this.carFireT = 0.5;
      return;
    }
    if (this.equipped !== id) this.equip(id, true);
    if (this.empty(id)) { this.carFireT = this.ammoOf(id) > 0 ? 0.35 : 1.2; return; }
    this.fire(id, car);
    this.carFireT = WEAPONS[id].rate;
  }

  /** Ziele, auf die man schießen kann (draußen auch Gangs und Passanten) */
  private targets(): Target[] {
    const h = this.h;
    const list: Target[] = [];
    const ok = (c: Character) => c.alive && !c.inVehicle;
    // drinnen liefert der Host nur die Leute im Raum (und die Polizei, die hereinkommt)
    for (const c of h.rivals) if (ok(c)) list.push({ pos: c.position, char: c, remote: null });
    for (const c of h.peds) if (ok(c)) list.push({ pos: c.position, char: c, remote: null });
    for (const r of h.remotes) if (r.shown && r.sameRoom && !r.car && !r.state.ko && ok(r.char)) list.push({ pos: r.char.position, char: r.char, remote: r });
    return list;
  }

  /** Mündung bzw. Autofenster für einen Schuss in Richtung `dir` */
  private muzzleFor(id: WeaponId, car: Vehicle | null, dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const pl = this.h.player;
    if (car) {
      // Fenster auf der Seite, in die geschossen wird
      const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
      const side = Math.sign(dir.x * fz - dir.z * fx) || 1;
      const half = car.spec.width / 2 + 0.12;
      return out.set(car.position.x + fz * half * side + fx * 0.2, car.position.y + 1.2, car.position.z - fx * half * side + fz * 0.2);
    }
    // Das Modell dreht sich erst im nächsten Bild: Mündung aus der Blickrichtung
    const def = WEAPONS[id];
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    const reach = def.twoHanded ? 0.72 : 0.62;
    return out.set(pl.position.x + fx * reach - fz * 0.12, pl.position.y + 1.38, pl.position.z + fz * reach + fx * 0.12);
  }

  private fire(id: WeaponId, car: Vehicle | null): void {
    const h = this.h, pl = h.player, def = WEAPONS[id];
    this.clip[id] = this.clipOf(id) - 1;
    h.state.arsenal.ammo[id] = this.ammoOf(id) - 1;
    if (!h.state.arsenal.ammo[id]) delete h.state.arsenal.ammo[id];

    const results: Hit[] = [];
    const from = _from;
    const aimed = this.aimMode && !car;
    if (aimed) {
      // freies Zielen: Strahl von der Kamera durch die Bildmitte
      const cam = h.camera;
      const o = cam.position;
      const d = cam.getWorldDirection(new THREE.Vector3());
      pl.heading = Math.atan2(d.x, d.z);
      this.muzzleFor(id, null, d, from);
      const t0 = Math.max(0, _q.set(pl.position.x, pl.position.y + 1.4, pl.position.z).sub(o).dot(d));
      const spread = def.pellets > 1 ? 0.075 : (1 - def.acc) * 0.05 + (pl.speed > 0.5 ? 0.02 : 0);
      for (let i = 0; i < def.pellets; i++) results.push(this.trace(o, jitter(d, spread, new THREE.Vector3()), t0, t0 + def.range, true, null));
      this.facing = null;
    } else {
      // Zielhilfe: bestes Ziel im Blickkegel (aus dem Auto enger, ungenauer)
      const aim = h.aimDir(_dir).clone();
      if (car) this.muzzleFor(id, car, aim, from);
      const origin = car ? from : pl.position;
      const t = this.findTarget(def.range, origin, aim, car ? CAR_CONE : AIM_CONE);
      if (!car) {
        if (t) pl.faceTowards(t.pos);
        else pl.heading = Math.atan2(aim.x, aim.z);
        this.muzzleFor(id, null, aim, from);
        this.facing = t ? t.pos.clone() : null;
        this.facingT = 0.6;
      }
      let hits = 0;
      if (t) {
        const dist = t.pos.distanceTo(origin);
        const moving = car ? true : pl.speed > 0.5;
        if (def.pellets > 1) hits = pelletHits(def, dist, Math.random);
        else hits = Math.random() < hitChance(def, dist, moving) * (car ? 0.85 : 1) ? 1 : 0;
        for (let i = 0; i < hits; i++) {
          const pt = new THREE.Vector3(t.pos.x + (Math.random() - 0.5) * 0.25, t.char.position.y + 0.95 + Math.random() * 0.4, t.pos.z + (Math.random() - 0.5) * 0.25);
          results.push({ kind: 'char', t: dist, point: pt, normal: _up.clone(), target: t, head: false });
        }
      }
      // daneben (oder kein Ziel): Kugel fliegt weiter, bis sie Auto, Wand oder Boden trifft
      const misses = Math.min(def.pellets > 1 ? 3 : 1, def.pellets - hits);
      for (let i = 0; i < misses; i++) {
        const d = new THREE.Vector3();
        if (t) {
          d.set(t.pos.x - from.x, t.char.position.y + 1.1 - from.y, t.pos.z - from.z).normalize();
          const side = (Math.random() < 0.5 ? -1 : 1) * (0.05 + Math.random() * 0.07);
          d.x -= d.z * side; d.z += d.x * side; d.y += (Math.random() - 0.4) * 0.06;
          d.normalize();
        } else d.set(aim.x, -0.02 + (Math.random() - 0.5) * 0.02, aim.z).normalize();
        if (def.pellets > 1) jitter(d, 0.06, d);
        results.push(this.trace(from, d, 0, def.range, false, car));
      }
    }

    // Wirkung: Treffer an Figuren sammeln, Autos/Wände bekommen Löcher
    const per = new Map<Target, { hits: number; heads: number; dist: number }>();
    let marked: 'hit' | 'head' | null = null;
    for (const r of results) {
      if (r.kind === 'char' && r.target) {
        const e = per.get(r.target) ?? { hits: 0, heads: 0, dist: r.target.pos.distanceTo(car ? car.position : pl.position) };
        e.hits++;
        if (r.head) e.heads++;
        per.set(r.target, e);
        marked = r.head ? 'head' : marked ?? 'hit';
      } else if (r.kind === 'car') this.carHit(r, id, from);
      else if (r.kind === 'wall' || r.kind === 'ground') {
        this.decals.add(h.scene, r.point, r.normal, 'hole');
        h.audio.impact('wall', Math.max(0, 1 - r.point.distanceTo(pl.position) / 40) * 0.6);
      }
    }
    for (const [t, e] of per) this.damage(t, id, e.hits, e.heads, e.dist);
    if (marked) this.mark(marked);

    // Leuchtspuren (höchstens 4, Schrot als Fächer)
    if (car) this.tracers.flash(from, 0.55);
    else pl.flash();
    if (!car) pl.aim(1.6);
    for (let i = 0; i < Math.min(4, results.length); i++) {
      const r = results[i];
      this.tracers.shot(from, r.point, r.kind !== 'none');
    }
    const end = results[0]?.point ?? from;
    const sh = this.shots;
    this.shots = [((sh?.[0] ?? 0) + 1) % SHOT_WRAP, Math.round(end.x * 100) / 100, Math.round(end.z * 100) / 100];
    h.audio.gunshot(id === 'shotgun' || id === 'smg' || id === 'rifle' ? id : 'pistol');
    h.shake(id === 'shotgun' ? 0.18 : id === 'rifle' ? 0.1 : 0.06);

    // Schüsse in der Öffentlichkeit: Leute flüchten, die Polizei wird gerufen
    const at = car ? car.position : pl.position;
    if (this.panicT <= 0) { h.panic(at, 40); this.panicT = 1; }
    if (this.crimeT <= 0) { h.crime('shooting'); this.crimeT = 6; }
    if (this.clipOf(id) <= 0 && this.ammoOf(id) > 0) this.reload();
  }

  /**
   * Kugelbahn: nächster Treffer an Figur (Kopf/Körper), Auto (Blech/Scheibe), Wand oder Boden.
   * @param tMin ab hier zählt es (beim Zielen: auf Höhe des Schützen, nicht hinter ihm)
   * @param skip eigenes Auto (beim Schießen aus dem Fenster)
   */
  private trace(o: THREE.Vector3, d: THREE.Vector3, tMin: number, tMax: number, chars: boolean, skip: Vehicle | null): Hit {
    const h = this.h;
    let best: Hit = { kind: 'none', t: tMax, point: o.clone().addScaledVector(d, tMax), normal: d.clone().negate() };
    if (chars) {
      for (const t of this.targets()) {
        const c = t.char.position;
        // grob: liegt die Figur überhaupt in der Nähe der Bahn?
        _p.set(c.x - o.x, c.y + 1 - o.y, c.z - o.z);
        const along = _p.dot(d);
        if (along < tMin - 1 || along > best.t + 1 || _p.lengthSq() - along * along > 4) continue;
        const r = rayCharacter(o, d, c);
        if (r && r.t >= tMin && r.t < best.t) best = { kind: 'char', t: r.t, point: o.clone().addScaledVector(d, r.t), normal: d.clone().negate(), target: t, head: r.head };
      }
    }
    if (!h.indoors) {
      _ray.set(o, d);
      for (const v of h.vehicles()) {
        if (v === skip || !v.object.visible) continue;
        if (raySphere(o, d, _q.set(v.position.x, v.position.y + 1, v.position.z), Math.max(v.spec.length, 2.5) * 0.6) < 0) continue;
        const s = v.spec;
        const deck = s.wheelR * 0.85 + s.bodyH;
        v.object.updateMatrixWorld();
        _inv.copy(v.object.matrixWorld).invert();
        const lr = _ray.clone().applyMatrix4(_inv);
        const boxes: [THREE.Box3, boolean][] = [
          [new THREE.Box3(new THREE.Vector3(-s.width / 2, 0.22, -s.length / 2), new THREE.Vector3(s.width / 2, deck, s.length / 2)), false],
          [new THREE.Box3(new THREE.Vector3(-s.width * 0.43, deck, s.cabinZ - s.cabinLen / 2), new THREE.Vector3(s.width * 0.43, deck + s.cabinH, s.cabinZ + s.cabinLen / 2)), true],
        ];
        for (const [b, cabin] of boxes) {
          if (!lr.intersectBox(b, _hp)) continue;
          const t = _hp.distanceTo(lr.origin);
          if (t < tMin || t >= best.t) continue;
          const ln = boxNormal(b, _hp, new THREE.Vector3());
          const glass = cabin && ln.y < 0.5;
          best = {
            kind: 'car', t, point: o.clone().addScaledVector(d, t), normal: ln.clone().transformDirection(v.object.matrixWorld),
            car: v, glass, local: _hp.clone(), localN: ln,
          };
        }
      }
    }
    // Wände (waagrecht gemessen, dann auf die 3D-Bahn umgerechnet)
    const hl = Math.hypot(d.x, d.z);
    if (hl > 0.05) {
      const w = h.walls();
      const sx = o.x + d.x * tMin, sz = o.z + d.z * tMin;
      const lim = (best.t - tMin) * hl;
      const len = w.rayLength(sx, sz, d.x / hl, d.z / hl, lim);
      if (len < lim) {
        const t = tMin + len / hl;
        const p = o.clone().addScaledVector(d, t);
        const b = w.wallBox(p.x, p.z);
        const n = new THREE.Vector3(-d.x / hl, 0, -d.z / hl);
        if (b) {
          // auf die getroffene Seite der Wand legen
          const back = o.clone().addScaledVector(d, Math.max(tMin, t - 0.6 / hl));
          const faces = [[b.minX, -1, 'x'], [b.maxX, 1, 'x'], [b.minZ, -1, 'z'], [b.maxZ, 1, 'z']] as const;
          let bestF = 1e9;
          for (const [pos, sgn, ax] of faces) {
            const outside = ax === 'x' ? (back.x - pos) * sgn : (back.z - pos) * sgn;
            if (outside < -0.01) continue;
            const den = ax === 'x' ? d.x : d.z;
            if (Math.abs(den) < 1e-4) continue;
            const tt = ((pos - (ax === 'x' ? o.x : o.z)) / den);
            if (tt < tMin || tt > t + 0.1 || tt > bestF) continue;
            bestF = tt;
            n.set(ax === 'x' ? sgn : 0, 0, ax === 'z' ? sgn : 0);
          }
          if (bestF < 1e9) p.copy(o).addScaledVector(d, bestF);
        }
        if (p.y > 0.05) best = { kind: 'wall', t: p.distanceTo(o), point: p, normal: n };
      }
    }
    // Boden
    if (d.y < -0.01) {
      const gy = h.groundY(o.x, o.z);
      const t = (gy + 0.02 - o.y) / d.y;
      if (t >= tMin && t < best.t) {
        const p = o.clone().addScaledVector(d, t);
        p.y = h.groundY(p.x, p.z) + 0.01;
        best = { kind: 'ground', t, point: p, normal: _up.clone() };
      }
    }
    return best;
  }

  /** Einschlag im Auto: Loch oder Sprung in der Scheibe, Schaden (bei anderen Spielern: dort verrechnet) */
  private carHit(r: Hit, id: WeaponId, from: THREE.Vector3): void {
    const h = this.h, v = r.car!;
    this.decals.add(v.object, r.local!, r.localN!, r.glass ? 'crack' : 'metal');
    h.audio.impact(r.glass ? 'glass' : 'metal', Math.max(0, 1 - r.point.distanceTo(h.player.position) / 45));
    h.fx?.(r.glass ? 'glass' : 'sparks', r.point, from.clone().sub(r.point).normalize());
    const owner = h.remotes.find((x) => x.car === v);
    if (owner) {
      const e = this.pending.get(owner) ?? { hits: 0, heads: 0 };
      e.hits = Math.min(MAX_HITS, e.hits + 1);
      this.pending.set(owner, e);
      return;
    }
    const dmg = shotDamage(id, 1, 0, r.point.distanceTo(from));
    v.health = Math.max(0, v.health - dmg / 260);
    if (v.occupied) h.panic(v.position, 10);
  }

  /** Treffer an einer Figur: KI sofort, echte Spieler rechnen selbst (gemeldet werden nur Treffer) */
  private damage(t: Target, id: WeaponId, hits: number, heads: number, dist: number): void {
    const h = this.h;
    if (t.remote) {
      t.remote.char.model.hit();
      const e = this.pending.get(t.remote) ?? { hits: 0, heads: 0 };
      e.hits = Math.min(MAX_HITS, e.hits + hits);
      e.heads = Math.min(e.hits, e.heads + heads);
      this.pending.set(t.remote, e);
      return;
    }
    const c = t.char;
    const ko = c.takeDamage(shotDamage(id, hits, heads, dist), h.player.position);
    if (ko) h.knockout?.(heads > 0);
    if (c.team === 'civilian') {
      h.crime(ko ? 'ko' : 'assault');
    } else if (c.team === 'police') {
      h.crime(ko ? 'koPolice' : 'shotPolice');
      if (ko) { h.state.totalKos++; h.reward(10, 0, c.position); }
    }
  }

  /** Treffer-Rückmeldung am Fadenkreuz */
  private mark(kind: 'hit' | 'head'): void {
    this.markT = kind === 'head' ? 0.3 : 0.16;
    this.cross.classList.remove('hit', 'head');
    this.cross.classList.add(kind);
    if (kind === 'head') this.h.toast('💥 Kopftreffer!', 'good');
  }

  /** bestes Ziel im Blickkegel mit freier Sicht */
  private findTarget(range: number, origin: THREE.Vector3 = this.h.player.position, dir: THREE.Vector3 = this.h.aimDir(_dir), cone = AIM_CONE): Target | null {
    const w = this.h.walls();
    const vis = this.targets().filter((t) => t.pos.distanceToSquared(origin) < range * range && !w.blocked(origin.x, origin.z, t.pos.x, t.pos.z));
    const i = pickTarget(origin, dir, vis.map((t) => t.pos), range, cone);
    return i >= 0 ? vis[i] : null;
  }

  update(dt: number, onFoot: boolean): void {
    const h = this.h;
    this.tracers.update(dt);
    this.decals.update(dt);
    this.crimeT -= dt;
    this.panicT -= dt;
    this.facingT -= dt;
    this.carFireT -= dt;
    this.carHintT -= dt;
    if (this.facingT <= 0) this.facing = null;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const id = this.equipped;
        this.clip[id] = Math.min(WEAPONS[id].mag, this.ammoOf(id));
      }
    }
    const gun = isGun(this.equipped);
    if (!onFoot || !gun || !h.player.alive) this.aimOn = false;
    this.aimMode = onFoot && gun && h.player.alive && h.canShoot() && (this.aimOn || h.aimHeld());
    // gesammelte Treffer an echte Spieler melden
    this.flushT -= dt;
    if (this.flushT <= 0 && this.pending.size) {
      this.flushT = 0.25;
      for (const [r, e] of this.pending) h.sendShot(r, encodeHits(e.hits, e.heads));
      this.pending.clear();
    }
    this.updateRemotes();
    this.updateUi(dt, onFoot);
  }

  /** Andere Spieler: Waffe in der Hand, neue Schüsse als Spur + Knall (auch aus dem Autofenster) */
  private updateRemotes(): void {
    const h = this.h;
    for (const r of h.remotes) {
      const wid = weaponByIndex(r.state.wp);
      r.char.setWeapon(r.car || !r.shown ? 'fists' : wid);
      const sh = r.state.sh;
      if (!sh) continue;
      const last = this.remoteShots.get(r.id);
      this.remoteShots.set(r.id, sh[0]);
      const shooter = r.car ? canDriveBy(wid) : isGun(wid);
      if (last === undefined || last === sh[0] || !shooter || !r.sameRoom || !r.shown) continue;
      const n = Math.min(4, (sh[0] - last + SHOT_WRAP) % SHOT_WRAP);
      const c = r.char;
      _p.set(sh[1], 0, sh[2]);
      if (r.car) {
        _dir.set(sh[1] - r.car.position.x, 0, sh[2] - r.car.position.z).normalize();
        this.muzzleFor(wid, r.car, _dir, _from);
        this.tracers.flash(_from, 0.55);
      } else {
        c.faceTowards(_p);
        c.aim(1.6);
        c.flash();
        const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
        _from.set(c.position.x + fx * 0.65, c.position.y + 1.38, c.position.z + fz * 0.65);
      }
      const d = r.position.distanceTo(h.player.position);
      const vol = Math.max(0, 1 - d / 160);
      for (let i = 0; i < n; i++) {
        _q.set(sh[1] + (i ? (Math.random() - 0.5) * 0.8 : 0), c.position.y + 1.1 + (i ? Math.random() * 0.4 : 0), sh[2] + (i ? (Math.random() - 0.5) * 0.8 : 0));
        this.tracers.shot(_from, _q, i === 0);
      }
      h.audio.gunshot(wid === 'shotgun' || wid === 'smg' || wid === 'rifle' ? wid : 'pistol', vol);
      if (d < 45) h.panic(r.position, 30);
    }
  }

  private updateUi(dt: number, onFoot: boolean): void {
    const id = this.equipped;
    const def = WEAPONS[id];
    const gun = isGun(id);
    const drive = !!this.h.car && this.driveWeapon() !== null;
    const key = `${id}|${gun ? this.clipOf(id) : ''}|${gun ? this.ammoOf(id) : ''}|${this.reloadT > 0}|${this.aimOn}|${gun && onFoot}|${drive}`;
    if (key !== this.uiKey) {
      this.uiKey = key;
      this.icon.textContent = def.icon;
      this.ammoEl.textContent = !gun ? '' : this.reloadT > 0 ? 'LADEN' : `${this.clipOf(id)}/${Math.max(0, this.ammoOf(id) - this.clipOf(id))}`;
      this.btn.classList.toggle('reload', this.reloadT > 0 || (gun && this.ammoOf(id) === 0));
      this.attackBtn?.classList.toggle('gun', gun);
      this.attackBtn?.setAttribute('aria-label', gun ? 'Schießen' : 'Angreifen');
      this.aimBtn?.classList.toggle('hidden', !(gun && onFoot));
      this.aimBtn?.classList.toggle('on', this.aimOn);
      this.carBtn?.classList.toggle('hidden', !drive);
    }
    this.markT -= dt;
    if (this.markT <= 0) this.cross.classList.remove('hit', 'head');
    this.lockT -= dt;
    // Zielmodus: festes Fadenkreuz in der Bildmitte
    if (this.aimMode) {
      this.lock = null;
      this.cross.classList.remove('hidden', 'lock');
      this.cross.classList.add('center');
      this.cross.style.left = '50%';
      this.cross.style.top = '50%';
      return;
    }
    this.cross.classList.remove('center');
    // Zielhilfe: Markierung über dem angepeilten Ziel
    if (!gun || !onFoot || !this.h.player.alive) { this.lock = null; this.cross.classList.add('hidden'); return; }
    if (this.lockT <= 0) {
      this.lockT = 0.12;
      this.lock = this.findTarget(def.range);
    }
    const t = this.lock;
    if (!t || !t.char.alive) { this.cross.classList.add('hidden'); return; }
    _p.set(t.pos.x, t.char.position.y + 1.25, t.pos.z).project(this.h.camera);
    if (_p.z > 1) { this.cross.classList.add('hidden'); return; }
    this.cross.classList.remove('hidden');
    this.cross.classList.add('lock');
    this.cross.style.left = `${((_p.x * 0.5 + 0.5) * 100).toFixed(2)}%`;
    this.cross.style.top = `${((-_p.y * 0.5 + 0.5) * 100).toFixed(2)}%`;
  }

  // ---------------------------------------------------------------- Waffenladen

  openShop(): void {
    const h = this.h, s = h.state, a = s.arsenal;
    const items: MenuItem[] = [];
    for (const id of SHOP_WEAPONS) {
      const d = WEAPONS[id];
      if (weaponLocked(id, s.level)) {
        items.push({ label: `🔒 ${d.icon} ${d.name} · ab Level ${d.level}`, disabled: true, run: () => undefined });
        continue;
      }
      if (!a.owned.includes(id)) {
        items.push({ label: `${d.icon} ${d.name} · ${d.price.toLocaleString('de-DE')} $ – ${d.text}`, disabled: s.cash < d.price, run: () => { this.buyWeapon(id); this.openShop(); } });
      } else if (!isGun(id)) {
        items.push({ label: `✓ ${d.icon} ${d.name} – gehört dir`, disabled: true, run: () => undefined });
      } else {
        const full = this.ammoOf(id) >= d.maxAmmo;
        items.push({ label: `📦 ${d.pack} Schuss ${d.name} · ${d.packPrice} $ (${this.ammoOf(id)}/${d.maxAmmo})`, disabled: s.cash < d.packPrice || full, run: () => { this.buyAmmo(id); this.openShop(); } });
      }
    }
    const owned = a.owned.length ? a.owned.map((id) => WEAPONS[id].icon + ' ' + WEAPONS[id].name).join(', ') : 'noch keine';
    h.menu('🎯 Waffenladen', `Level ${s.level} · Bargeld ${s.cash.toLocaleString('de-DE')} $ · Deine Waffen: ${owned}`, items);
  }

  private buyWeapon(id: WeaponId): void {
    const h = this.h, s = h.state, d = WEAPONS[id];
    if (weaponLocked(id, s.level) || s.arsenal.owned.includes(id) || s.cash < d.price) return;
    s.cash -= d.price;
    s.arsenal.owned.push(id);
    if (isGun(id)) addAmmo(s.arsenal, id, d.mag * 2);
    h.audio.cash();
    h.toast(`${d.icon} ${d.name} gekauft${isGun(id) ? ` (+${d.mag * 2} Schuss)` : ''} – mit 🔄 wechseln`, 'good');
    this.equip(id, true);
  }

  private buyAmmo(id: WeaponId): void {
    const h = this.h, s = h.state, d = WEAPONS[id];
    if (s.cash < d.packPrice) return;
    const n = addAmmo(s.arsenal, id, d.pack);
    if (!n) return;
    s.cash -= d.packPrice;
    h.audio.cash();
    h.toast(`📦 +${n} Schuss ${d.name}`, 'good');
    h.save();
  }

  /** Polizei: alle Schusswaffen samt Munition abnehmen. Gibt die Namen zurück. */
  confiscate(): string[] {
    const a = this.h.state.arsenal;
    const guns = a.owned.filter(isGun);
    if (!guns.length) return [];
    a.owned = a.owned.filter((id) => !isGun(id));
    for (const id of guns) { delete a.ammo[id]; delete this.clip[id]; }
    if (isGun(a.equipped)) this.equip('fists', true);
    this.aimOn = false;
    this.reloadT = 0;
    this.h.save();
    return guns.map((id) => `${WEAPONS[id].icon} ${WEAPONS[id].name}`);
  }

  /** nach K.O. oder Festnahme: Zielen beenden */
  reset(): void {
    this.reloadT = 0;
    this.facing = null;
    this.aimOn = false;
    this.pending.clear();
  }
}
