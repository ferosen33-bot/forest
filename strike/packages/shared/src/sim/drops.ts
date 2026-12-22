import { BTN } from '../input';
import { activeWeapon, giveWeapon, selectBest, switchTo, type HeldWeapon } from '../gunplay';
import { dirFromAngles, q2, type Vec3 } from '../math';
import { stepGrenade } from '../projectiles';
import type { DropSnap } from '../protocol';
import { WEAPON_BY_ID, WEAPON_INDEX, WEAPONS, type WeaponDef } from '../weapons';
import type { CollisionWorld } from '../world/collision';
import type { SimEvent } from '../protocol';
import type { SimPlayer } from './types';

/** Waffen am Boden: fallen beim Tod, lassen sich abwerfen, aufheben und tauschen. Nur der Server entscheidet. */
export const DROPS = {
  /** Reichweite ab Auge, um eine angeschaute Waffe zu nehmen (m) */
  reach: 2.6,
  /** so weit darf der Blick an der Waffe vorbeigehen (m) */
  aim: 0.45,
  /** Aufheben durch Darüberlaufen (m, waagerecht) */
  touch: 0.9,
  /** Eigene abgeworfene Waffe nicht sofort wieder einsammeln (s) */
  ownDelay: 1.2,
  throwSpeed: 4.2,
  max: 24,
  /** Aufräumen im Warm-up, sonst bleiben Waffen bis zur nächsten Runde liegen (s) */
  warmupLife: 25,
} as const;

export interface DroppedWeapon {
  id: number;
  weapon: HeldWeapon;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  /** Zeit seit dem Abwurf zählt rückwärts von 0 (wie bei Granaten) */
  fuse: number;
  resting: boolean;
  bounces: number;
  by: number;
  /** Skin des letzten Besitzers (nur Aussehen) */
  skin?: string;
  /** Bitmaske der Teams, die die Waffe schon gesehen haben (Sichtbarkeitsfilter) */
  seen: number;
}

/** Zeile eines Snapshots → lesbare Form (Client) */
export const readDrop = (s: DropSnap) => ({ id: s[0], weapon: WEAPONS[s[1]]?.id ?? 'p9', pos: { x: s[2] / 100, y: s[3] / 100, z: s[4] / 100 }, yaw: (s[5] * Math.PI) / 180, skin: s[6] });

/** Die Waffe, die der Spieler gerade ansieht und erreichen kann. Server und Anzeige im Client nutzen dieselbe Regel. */
export function aimedDrop<T extends { pos: Vec3 }>(eye: Vec3, yaw: number, pitch: number, drops: Iterable<T>, world: CollisionWorld): T | null {
  const d = dirFromAngles(yaw, pitch);
  let best: T | null = null,
    miss: number = DROPS.aim;
  for (const o of drops) {
    const x = o.pos.x - eye.x,
      y = o.pos.y - eye.y,
      z = o.pos.z - eye.z;
    const l2 = x * x + y * y + z * z;
    if (l2 > DROPS.reach * DROPS.reach) continue;
    const along = x * d.x + y * d.y + z * d.z;
    if (along <= 0) continue;
    const off = Math.sqrt(Math.max(0, l2 - along * along));
    if (off < miss && world.lineOfSight(eye, { x: o.pos.x, y: o.pos.y + 0.08, z: o.pos.z })) {
      best = o;
      miss = off;
    }
  }
  return best;
}

interface DropHost {
  readonly players: Map<number, SimPlayer>;
  readonly world: CollisionWorld;
  readonly time: number;
  readonly tick: number;
  readonly events: SimEvent[];
  readonly vis: unknown;
  eyePos(p: SimPlayer): Vec3;
}

export class WeaponDrops {
  readonly list: DroppedWeapon[] = [];
  private nextId = 1;

  constructor(
    private sim: DropHost,
    /** Lebensdauer in Sekunden (Warm-up) oder Infinity */
    private life: () => number,
  ) {}

  clear() {
    this.list.length = 0;
  }

  /** Waffe aus Slot 1 oder 2 in die Welt legen */
  private put(p: SimPlayer, slot: 1 | 2, vel: Vec3, height: number) {
    const w = p.gun.slots[slot];
    if (!w) return;
    p.gun.slots[slot] = null;
    if (this.list.length >= DROPS.max) this.list.shift();
    this.list.push({
      id: this.nextId++,
      weapon: w,
      pos: { x: p.move.pos.x, y: p.move.pos.y + height, z: p.move.pos.z },
      vel,
      yaw: p.yaw + ((this.nextId * 2.4) % 1.2) - 0.6,
      fuse: 0,
      resting: false,
      bounces: 0,
      by: p.id,
      skin: p.skins?.[w.id],
      seen: 1 << p.team,
    });
  }

  /** Tod oder Verlassen: die beste Waffe bleibt zurück */
  dropBest(p: SimPlayer) {
    const slot = p.gun.slots[1] ? 1 : 2;
    const v = p.move.vel;
    // Aus der rechten Hand nach vorn und zur Seite, sonst läge sie unter dem Körper
    const f = dirFromAngles(p.yaw, 0);
    this.put(p, slot, { x: v.x * 0.5 + f.x * 1.5 - f.z * 1.9, y: 1.7, z: v.z * 0.5 + f.z * 1.5 + f.x * 1.9 }, 1.15);
  }

  /** Alte Waffe beim Kauf oder Tausch vor die Füße legen */
  dropSlot(p: SimPlayer, slot: 1 | 2) {
    const d = dirFromAngles(p.yaw, 0);
    this.put(p, slot, { x: d.x * 1.2, y: 0.6, z: d.z * 1.2 }, 1.0);
  }

  /** Für Mitspieler gekaufte Waffe vor die Füße legen */
  gift(p: SimPlayer, def: WeaponDef) {
    const slot = def.slot as 1 | 2;
    const own = p.gun.slots[slot];
    p.gun.slots[slot] = { id: def.id, mag: def.magSize, reserve: def.reserve };
    const d = dirFromAngles(p.yaw, 0);
    this.put(p, slot, { x: d.x * 3.2, y: 1.6, z: d.z * 3.2 }, 1.2);
    p.gun.slots[slot] = own;
    this.sound(p, 'draw');
  }

  /** Waffe in der Hand wegwerfen */
  private toss(p: SimPlayer) {
    const slot = p.gun.active;
    if ((slot !== 1 && slot !== 2) || !p.gun.slots[slot]) return;
    const d = dirFromAngles(p.yaw, p.pitch),
      v = p.move.vel,
      s = DROPS.throwSpeed;
    this.put(p, slot, { x: d.x * s + v.x, y: d.y * s + 1.4, z: d.z * s + v.z }, p.move.duck > 0.5 ? 0.9 : 1.35);
    selectBest(p.gun);
    this.sound(p, 'draw');
  }

  private sound(p: SimPlayer, s: 'pickup' | 'draw') {
    this.sim.events.push({ e: 'snd', s, x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: p.id });
  }

  private take(p: SimPlayer, o: DroppedWeapon, equip: boolean) {
    const slot = WEAPON_BY_ID[o.weapon.id].slot as 1 | 2;
    if (p.gun.slots[slot]) this.dropSlot(p, slot);
    this.list.splice(this.list.indexOf(o), 1);
    giveWeapon(p.gun, o.weapon.id, false);
    Object.assign(p.gun.slots[slot]!, o.weapon);
    // Gezückte Waffe wurde getauscht: neu ziehen, auch wenn der Slot derselbe bleibt
    if (p.gun.active === slot) {
      p.gun.active = 3;
      switchTo(p.gun, slot);
    } else if (equip && !p.gun.pin) switchTo(p.gun, slot);
    this.sound(p, 'pickup');
  }

  /** Tasten eines Spielers (nach der Aktion des Modus: Legen und Entschärfen gehen vor) */
  input(p: SimPlayer, buttons: number) {
    if (!p.alive || p.action || p.zclass) return;
    const down = buttons & ~p.lastButtons;
    if (down & BTN.DROP) this.toss(p);
    if (down & BTN.USE) {
      const o = aimedDrop(this.sim.eyePos(p), p.yaw, p.pitch, this.list, this.sim.world);
      if (o) this.take(p, o, true);
    }
  }

  step(dt: number) {
    const life = this.life();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const o = this.list[i];
      if (stepGrenade(o, this.sim.world, dt)) this.sim.events.push({ e: 'snd', s: 'bounce', x: q2(o.pos.x), y: q2(o.pos.y), z: q2(o.pos.z) });
      if (o.pos.y < -60 || -o.fuse > life) this.list.splice(i, 1);
    }
    if (!this.list.length) return;
    for (const p of this.sim.players.values()) {
      if (!p.alive || p.zclass || (p.gun.slots[1] && p.gun.slots[2])) continue;
      const o = this.list.find((w) => {
        const slot = WEAPON_BY_ID[w.weapon.id].slot as 1 | 2;
        return !p.gun.slots[slot] && (w.by !== p.id || -w.fuse > DROPS.ownDelay) && Math.hypot(w.pos.x - p.move.pos.x, w.pos.z - p.move.pos.z) < DROPS.touch && Math.abs(w.pos.y - p.move.pos.y) < 1.4;
      });
      if (o) this.take(p, o, activeWeapon(p.gun).category !== 'grenade' && (WEAPON_BY_ID[o.weapon.id].slot === 1 || p.gun.active === 3));
    }
    if (this.sim.vis && this.sim.tick % 8 === 0) this.look();
  }

  /** Sichtbarkeitsfilter: Eine Waffe wird einem Team erst gemeldet, wenn ein lebendes Mitglied sie sehen konnte */
  private look() {
    for (const o of this.list)
      for (const p of this.sim.players.values()) {
        if (!p.alive || o.seen & (1 << p.team)) continue;
        const e = this.sim.eyePos(p),
          t = { x: o.pos.x, y: o.pos.y + 0.15, z: o.pos.z };
        if (Math.hypot(e.x - t.x, e.y - t.y, e.z - t.z) < 4 || this.sim.world.lineOfSight(e, t)) o.seen |= 1 << p.team;
      }
  }

  private row(o: DroppedWeapon): DropSnap {
    const r: DropSnap = [o.id, WEAPON_INDEX[o.weapon.id], Math.round(o.pos.x * 100), Math.round(o.pos.y * 100), Math.round(o.pos.z * 100), Math.round((((o.yaw * 180) / Math.PI) % 360) + 360) % 360];
    if (o.skin) r.push(o.skin);
    return r;
  }
  snapshot(): DropSnap[] {
    return this.list.map((o) => this.row(o));
  }
  /** Zeilen, die ein Team kennen darf */
  visibleTo(rows: DropSnap[], team: number): DropSnap[] {
    const ok = new Set(this.list.filter((o) => o.seen & (1 << team)).map((o) => o.id));
    return rows.filter((r) => ok.has(r[0]));
  }
}
