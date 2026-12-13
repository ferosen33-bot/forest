// Schießen: Waffe wechseln, Zielhilfe (fürs Handy), Treffer, Nachladen, Waffenladen,
// und die Schüsse der anderen Spieler (Leuchtspur, Knall, Waffe in der Hand).
import * as THREE from 'three';
import type { GameAudio } from '../core/Audio';
import type { Character } from '../entities/Character';
import type { RemotePlayer } from '../net/RemotePlayer';
import { MAX_SHOT, SHOT_WRAP } from '../net/Protocol';
import type { MenuItem } from '../ui/Chat';
import type { City } from '../world/City';
import { Tracers } from '../world/Tracers';
import type { GameStateData } from './State';
import type { Crime } from './Wanted';
import {
  addAmmo, falloff, hitChance, isGun, nextWeapon, pelletHits, pickTarget, SHOP_WEAPONS,
  WEAPON_IDS, WEAPONS, weaponByIndex, weaponLocked, type WeaponId,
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
  /** Kamera-Blickrichtung (waagrecht) */
  aimDir(out: THREE.Vector3): THREE.Vector3;
  shake(n: number): void;
  crime(c: Crime): void;
  panic(at: THREE.Vector3, radius: number): void;
  /** Schaden an einen anderen Spieler schicken */
  sendShot(r: RemotePlayer, dmg: number): void;
  toast(text: string, kind: 'good' | 'bad' | 'info'): void;
  menu(title: string, sub: string, items: MenuItem[]): void;
  reward(xp: number, cash: number, at?: THREE.Vector3): void;
  save(): void;
  /** darf hier gerade geschossen werden? (draußen, zu Fuß, nicht gefesselt) */
  canShoot(): boolean;
}

type Target = { pos: THREE.Vector3; char: Character; remote: RemotePlayer | null };

const _dir = new THREE.Vector3(), _from = new THREE.Vector3(), _to = new THREE.Vector3(), _p = new THREE.Vector3();
const AIM_CONE = 0.45;

export class Gunplay {
  readonly tracers: Tracers;
  /** Schuss im Magazin je Waffe (nicht gespeichert: nach dem Laden voll) */
  private clip: Partial<Record<WeaponId, number>> = {};
  private reloadT = 0;
  /** Schuss-Zähler und letzter Zielpunkt fürs Netz */
  shots: [number, number, number] | null = null;
  private crimeT = 0;
  private panicT = 0;
  /** gesammelter Schaden an echten Spielern (alle ¼ s verschickt) */
  private pending = new Map<RemotePlayer, number>();
  private flushT = 0;
  /** angepeiltes Ziel (für die Blickrichtung beim Schießen im Laufen) */
  facing: THREE.Vector3 | null = null;
  private facingT = 0;
  private lockT = 0;
  private lock: Target | null = null;
  private remoteShots = new Map<string, number>();
  private btn: HTMLElement;
  private icon: HTMLElement;
  private ammoEl: HTMLElement;
  private attackBtn: HTMLElement | null;
  private cross: HTMLDivElement;
  private uiKey = '';

  constructor(private h: GunHost) {
    this.tracers = new Tracers(h.scene);
    this.btn = document.getElementById('btn-weapon')!;
    this.icon = document.getElementById('weapon-icon')!;
    this.ammoEl = document.getElementById('weapon-ammo')!;
    this.attackBtn = document.getElementById('btn-attack');
    this.btn.addEventListener('click', () => this.cycle());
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

  /**
   * Abzug drücken. true = Schusswaffe ausgerüstet (auch wenn leer oder beim Nachladen) –
   * dann gibt es keinen Faustschlag.
   */
  trigger(): boolean {
    const id = this.equipped;
    if (!isGun(id)) return false;
    const h = this.h, pl = h.player;
    if (!pl.canAttack() || this.reloadT > 0) return true;
    if (!h.canShoot()) { pl.attackCooldown = 0.4; return true; }
    const def = WEAPONS[id];
    if (this.clipOf(id) <= 0) {
      pl.attackCooldown = 0.35;
      if (this.ammoOf(id) > 0) this.reload();
      else {
        h.audio.dryFire();
        h.toast('Keine Munition – im Waffenladen nachkaufen', 'bad');
        pl.attackCooldown = 1.2;
      }
      return true;
    }
    this.fire(id);
    pl.attackCooldown = def.rate;
    return true;
  }

  private fire(id: WeaponId): void {
    const h = this.h, pl = h.player, def = WEAPONS[id];
    this.clip[id] = this.clipOf(id) - 1;
    h.state.arsenal.ammo[id] = this.ammoOf(id) - 1;
    if (!h.state.arsenal.ammo[id]) delete h.state.arsenal.ammo[id];

    const t = this.findTarget(def.range);
    const aim = h.aimDir(_dir);
    if (t) pl.faceTowards(t.pos);
    else pl.heading = Math.atan2(aim.x, aim.z);
    this.facing = t ? t.pos.clone() : null;
    this.facingT = 0.6;
    pl.aim(1.6);
    pl.flash();

    // Mündung aus der Blickrichtung (das Modell dreht sich erst im nächsten Bild)
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    _from.set(pl.position.x + fx * (def.twoHanded ? 0.72 : 0.62) - fz * 0.12, pl.position.y + 1.38, pl.position.z + fz * (def.twoHanded ? 0.72 : 0.62) + fx * 0.12);

    let hit = false;
    if (t) {
      const d = t.pos.distanceTo(pl.position);
      const moving = pl.speed > 0.5;
      let dmg = 0;
      if (def.pellets > 1) dmg = pelletHits(def, d, Math.random) * def.damage;
      else if (Math.random() < hitChance(def, d, moving)) dmg = def.damage;
      dmg = Math.round(dmg * falloff(d, def.range));
      hit = dmg > 0;
      if (hit) {
        _to.set(t.pos.x, t.char.position.y + 1.2, t.pos.z);
        this.damage(t, dmg);
      } else {
        // daneben: seitlich am Ziel vorbei, bis zur nächsten Wand
        const side = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.8);
        const dx = t.pos.x - pl.position.x, dz = t.pos.z - pl.position.z;
        const l = Math.hypot(dx, dz) || 1;
        const mx = dx / l - (dz / l) * side * 0.12, mz = dz / l + (dx / l) * side * 0.12;
        const ml = Math.hypot(mx, mz);
        const len = h.city.collision.rayLength(pl.position.x, pl.position.z, mx / ml, mz / ml, def.range);
        _to.set(pl.position.x + (mx / ml) * len, pl.position.y + 0.9 + Math.random() * 0.8, pl.position.z + (mz / ml) * len);
      }
    } else {
      const len = h.city.collision.rayLength(pl.position.x, pl.position.z, fx, fz, def.range);
      _to.set(pl.position.x + fx * len, pl.position.y + 1.3 - len * 0.01, pl.position.z + fz * len);
    }
    if (def.pellets > 1) {
      // Schrot: mehrere kurze Spuren im Fächer
      for (let i = 0; i < 4; i++) {
        _p.copy(_to).add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 1.2));
        this.tracers.shot(_from, _p, i === 0);
      }
    } else this.tracers.shot(_from, _to, true);

    const sh = this.shots;
    this.shots = [((sh?.[0] ?? 0) + 1) % SHOT_WRAP, Math.round(_to.x * 100) / 100, Math.round(_to.z * 100) / 100];
    h.audio.gunshot(id === 'shotgun' || id === 'smg' || id === 'rifle' ? id : 'pistol');
    h.shake(id === 'shotgun' ? 0.18 : id === 'rifle' ? 0.1 : 0.06);

    // Schüsse in der Öffentlichkeit: Leute flüchten, die Polizei wird gerufen
    if (this.panicT <= 0) { h.panic(pl.position, 40); this.panicT = 1; }
    if (this.crimeT <= 0) { h.crime('shooting'); this.crimeT = 6; }
    if (this.clipOf(id) <= 0 && this.ammoOf(id) > 0) this.reload();
  }

  private damage(t: Target, dmg: number): void {
    const h = this.h;
    if (t.remote) {
      t.remote.char.model.hit();
      this.pending.set(t.remote, Math.min(MAX_SHOT, (this.pending.get(t.remote) ?? 0) + dmg));
      return;
    }
    const c = t.char;
    const ko = c.takeDamage(dmg, h.player.position);
    if (c.team === 'civilian') {
      h.crime(ko ? 'ko' : 'assault');
    } else if (c.team === 'police') {
      h.crime(ko ? 'koPolice' : 'shotPolice');
      if (ko) { h.state.totalKos++; h.reward(10, 0, c.position); }
    }
  }

  /** bestes Ziel im Blickkegel mit freier Sicht */
  private findTarget(range: number): Target | null {
    const h = this.h, pl = h.player;
    const list: Target[] = [];
    const ok = (c: Character) => c.alive && !c.inVehicle && c.position.distanceToSquared(pl.position) < range * range;
    for (const c of h.rivals) if (ok(c)) list.push({ pos: c.position, char: c, remote: null });
    for (const c of h.peds) if (ok(c)) list.push({ pos: c.position, char: c, remote: null });
    for (const r of h.remotes) if (r.shown && r.sameRoom && !r.car && !r.state.ko && ok(r.char)) list.push({ pos: r.char.position, char: r.char, remote: r });
    const vis = list.filter((t) => !h.city.collision.blocked(pl.position.x, pl.position.z, t.pos.x, t.pos.z));
    const i = pickTarget(pl.position, h.aimDir(_dir), vis.map((t) => t.pos), range, AIM_CONE);
    return i >= 0 ? vis[i] : null;
  }

  update(dt: number, onFoot: boolean): void {
    const h = this.h;
    this.tracers.update(dt);
    this.crimeT -= dt;
    this.panicT -= dt;
    this.facingT -= dt;
    if (this.facingT <= 0) this.facing = null;
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        const id = this.equipped;
        this.clip[id] = Math.min(WEAPONS[id].mag, this.ammoOf(id));
      }
    }
    // gesammelten Schaden an echte Spieler schicken
    this.flushT -= dt;
    if (this.flushT <= 0 && this.pending.size) {
      this.flushT = 0.25;
      for (const [r, dmg] of this.pending) h.sendShot(r, dmg);
      this.pending.clear();
    }
    this.updateRemotes();
    this.updateUi(dt, onFoot);
  }

  /** Andere Spieler: Waffe in der Hand, neue Schüsse als Spur + Knall */
  private updateRemotes(): void {
    const h = this.h;
    for (const r of h.remotes) {
      const id = r.car || !r.shown ? 'fists' : weaponByIndex(r.state.wp);
      r.char.setWeapon(id);
      const sh = r.state.sh;
      if (!sh) continue;
      const last = this.remoteShots.get(r.id);
      this.remoteShots.set(r.id, sh[0]);
      if (last === undefined || last === sh[0] || !isGun(id) || !r.sameRoom) continue;
      const n = Math.min(4, (sh[0] - last + SHOT_WRAP) % SHOT_WRAP);
      const c = r.char;
      c.faceTowards(_p.set(sh[1], 0, sh[2]));
      c.aim(1.6);
      c.flash();
      const d = c.position.distanceTo(h.player.position);
      const vol = Math.max(0, 1 - d / 160);
      for (let i = 0; i < n; i++) {
        const fx = Math.sin(c.heading), fz = Math.cos(c.heading);
        _from.set(c.position.x + fx * 0.65, c.position.y + 1.38, c.position.z + fz * 0.65);
        _to.set(sh[1] + (i ? (Math.random() - 0.5) * 0.8 : 0), c.position.y + 1.1 + (i ? Math.random() * 0.4 : 0), sh[2] + (i ? (Math.random() - 0.5) * 0.8 : 0));
        this.tracers.shot(_from, _to, i === 0);
      }
      h.audio.gunshot(id === 'shotgun' || id === 'smg' || id === 'rifle' ? id : 'pistol', vol);
      if (d < 45) h.panic(c.position, 30);
    }
  }

  private updateUi(dt: number, onFoot: boolean): void {
    const id = this.equipped;
    const def = WEAPONS[id];
    const gun = isGun(id);
    const key = `${id}|${gun ? this.clipOf(id) : ''}|${gun ? this.ammoOf(id) : ''}|${this.reloadT > 0}`;
    if (key !== this.uiKey) {
      this.uiKey = key;
      this.icon.textContent = def.icon;
      this.ammoEl.textContent = !gun ? '' : this.reloadT > 0 ? 'LADEN' : `${this.clipOf(id)}/${Math.max(0, this.ammoOf(id) - this.clipOf(id))}`;
      this.btn.classList.toggle('reload', this.reloadT > 0 || (gun && this.ammoOf(id) === 0));
      this.attackBtn?.classList.toggle('gun', gun);
      this.attackBtn?.setAttribute('aria-label', gun ? 'Schießen' : 'Angreifen');
    }
    // Zielmarkierung über dem angepeilten Ziel
    this.lockT -= dt;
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

  /** nach K.O. oder Festnahme: Magazine leer, Zielen beenden */
  reset(): void {
    this.reloadT = 0;
    this.facing = null;
    this.pending.clear();
  }
}
