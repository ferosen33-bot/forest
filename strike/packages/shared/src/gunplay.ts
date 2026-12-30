import { DEG, hash32, mulberry32, type Vec3 } from './math';
import { BTN, type UserCmd } from './input';
import { MOVEMENT } from './config';
import { HIT_MULT, WEAPON_BY_ID, type GrenadeKind, type HitRegion, type WeaponDef, type WeaponSlot } from './weapons';

/** Fester Anteil der Rückstoß-Erholung (Grad je Sekunde) */
const RECOIL_SETTLE = 12;
/** Spätestens so lange nach einem Schuss beginnt die Erholung (s) */
const RECOIL_WAIT = 0.12;

export interface HeldWeapon {
  id: string;
  mag: number;
  reserve: number;
}

/** LETZTE SCHICHT: Faktoren aus Verbesserungen auf Nachladezeit, Schussabstand und Magazingröße */
export interface GunMod {
  reload: number;
  interval: number;
  mag: number;
}

/** Vollständiger Waffenzustand eines Spielers – wird vom Server autoritativ und vom Client vorhergesagt simuliert. */
export interface GunState {
  slots: { 1: HeldWeapon | null; 2: HeldWeapon | null; 3: HeldWeapon | null };
  grenades: GrenadeKind[];
  active: WeaponSlot;
  grenadeSel: number;
  /** Lokale Spielerzeit (Summe der verarbeiteten Tick-Zeiten). */
  time: number;
  nextFire: number;
  reloadEnd: number;
  /** Laufendes Nachladen: Patronen insgesamt, davon noch nicht in der Waffe, war sie leergeschossen? */
  loads: number;
  loadsLeft: number;
  loadEmpty: boolean;
  drawEnd: number;
  /** Fortlaufender Schusszähler (Float, baut sich ab) – Index ins Rückstoßmuster. */
  shotsFired: number;
  recoilYaw: number;
  recoilPitch: number;
  /** Akkumulierte Schussstreuung (Grad). */
  accum: number;
  lastShot: number;
  zoom: number;
  attackHeld: boolean;
  attack2Held: boolean;
  /** Granate: Stift gezogen ('throw' | 'lob') */
  pin: 0 | 1 | 2;
  shotCounter: number;
  /** Zurück zur vorherigen Waffe nach Granatenwurf */
  returnSlot: WeaponSlot;
  switchAt: number;
  mod?: GunMod;
}

/** Magazingröße dieser Waffe in diesen Händen */
export const magOf = (g: GunState, def: WeaponDef) => (g.mod && def.magSize > 0 ? Math.max(1, Math.round(def.magSize * g.mod.mag)) : def.magSize);

export const newGunState = (): GunState => ({
  slots: { 1: null, 2: null, 3: { id: 'knife', mag: 0, reserve: 0 } },
  grenades: [],
  active: 3,
  grenadeSel: 0,
  time: 0,
  nextFire: 0,
  reloadEnd: 0,
  loads: 0,
  loadsLeft: 0,
  loadEmpty: false,
  drawEnd: 0,
  shotsFired: 0,
  recoilYaw: 0,
  recoilPitch: 0,
  accum: 0,
  lastShot: -10,
  zoom: -1,
  attackHeld: false,
  attack2Held: false,
  pin: 0,
  shotCounter: 0,
  returnSlot: 2,
  switchAt: 0,
});

export const cloneGunState = (g: GunState): GunState => ({
  ...g,
  slots: {
    1: g.slots[1] && { ...g.slots[1] },
    2: g.slots[2] && { ...g.slots[2] },
    3: g.slots[3] && { ...g.slots[3] },
  },
  grenades: [...g.grenades],
});

export const grenadeWeaponId = (k: GrenadeKind) => k;

/** Aktive Waffen-Definition. */
export function activeWeapon(g: GunState): WeaponDef {
  if (g.active === 4) {
    const k = g.grenades[g.grenadeSel] ?? g.grenades[0];
    return WEAPON_BY_ID[k ?? 'knife'];
  }
  const w = g.slots[g.active];
  return WEAPON_BY_ID[w?.id ?? 'knife'];
}

export function activeHeld(g: GunState): HeldWeapon | null {
  return g.active === 4 ? null : g.slots[g.active];
}

export function giveWeapon(g: GunState, id: string, full = true) {
  const def = WEAPON_BY_ID[id];
  if (!def) return;
  if (def.category === 'grenade') {
    g.grenades.push(def.grenade!);
    return;
  }
  const slot = def.slot as 1 | 2 | 3;
  g.slots[slot] = { id, mag: full ? def.magSize : 0, reserve: full ? def.reserve : 0 };
}

export function switchTo(g: GunState, slot: WeaponSlot) {
  if (slot === 4) {
    if (g.grenades.length === 0) return false;
    if (g.active === 4) g.grenadeSel = (g.grenadeSel + 1) % g.grenades.length;
    else {
      g.returnSlot = g.active;
      g.grenadeSel = Math.min(g.grenadeSel, g.grenades.length - 1);
    }
  } else if (!g.slots[slot]) return false;
  if (slot === g.active && slot !== 4) return false;
  g.active = slot;
  const def = activeWeapon(g);
  g.drawEnd = g.time + def.drawTime;
  g.nextFire = Math.max(g.nextFire, g.drawEnd);
  g.reloadEnd = 0;
  g.zoom = -1;
  g.pin = 0;
  g.shotsFired = 0;
  g.accum = 0;
  return true;
}

/** Beste verfügbare Waffe auswählen (z. B. nach Granatenwurf oder Spawn). */
export function selectBest(g: GunState) {
  for (const s of [1, 2, 3] as const) if (g.slots[s]) return void switchTo(g, s);
}

export interface ShotRequest {
  weapon: WeaponDef;
  /** Blickwinkel inkl. Rückstoß (Radiant) */
  yaw: number;
  pitch: number;
  /** Streuungsradius (Grad) zum Schusszeitpunkt */
  inaccuracy: number;
  seed: number;
  /** Augpunkt so viele Ticks vor der Position nach dem Kommando (Klick zwischen zwei Ticks), sonst 0 */
  back: number;
}

export interface WeaponStepResult {
  shots: ShotRequest[];
  throwGrenade: { kind: GrenadeKind; lob: boolean } | null;
  melee: { heavy: boolean } | null;
  events: ('reload' | 'reloaded' | 'reloadStop' | 'dry' | 'draw' | 'zoom' | 'pin')[];
}

export interface MotionContext {
  speed: number;
  maxSpeed: number;
  onGround: boolean;
  duck: number;
  /** Ermüdung durch Sprung/Landung (MoveState.fatigue): kurz nach der Landung noch ungenau */
  fatigue?: number;
}

/** Aktuelle Streuung (Grad) – identisch für HUD-Fadenkreuz und Schusslogik. */
export function currentInaccuracy(g: GunState, def: WeaponDef, m: MotionContext): number {
  const sp = def.spread;
  let base = sp.stand + (sp.crouch - sp.stand) * m.duck;
  if (g.zoom >= 0 && def.zoomSpread !== undefined) base = def.zoomSpread;
  // Unter 34 % der Maximalgeschwindigkeit gilt man als „stehend“ (Counter-Strafing belohnt).
  const ref = MOVEMENT.runSpeed * def.speedFactor;
  const mf = Math.max(0, Math.min(1, (m.speed - ref * 0.34) / (ref * 0.66)));
  let inacc = base + sp.move * mf + g.accum;
  if (!m.onGround) inacc += sp.air;
  else if (m.fatigue) inacc += sp.air * 0.5 * Math.min(1, m.fatigue * 2.5);
  return inacc;
}

/** Dauer des Nachladens (s) für `n` Patronen */
export function reloadSeconds(def: WeaponDef, empty: boolean, n: number): number {
  const s = def.shells;
  if (s) return s.start + Math.max(1, n) * s.each + s.end + (empty ? s.pump : 0);
  return empty ? (def.reloadEmpty ?? def.reloadTime) : def.reloadTime;
}
/** Dauer des laufenden Nachladens in diesen Händen */
export const reloadTimeOf = (g: GunState) => reloadSeconds(activeWeapon(g), g.loadEmpty, g.loads) * (g.mod?.reload ?? 1);
export const canReload = (def: WeaponDef) => def.magSize > 0 && (def.reloadTime > 0 || !!def.shells);
/** Fortschritt des laufenden Nachladens 0…1, sonst -1 */
export function reloadProgress(g: GunState): number {
  if (g.reloadEnd <= 0) return -1;
  return Math.min(1, Math.max(0, 1 - (g.reloadEnd - g.time) / reloadTimeOf(g)));
}
/** So weit (Anteil) ist die Hand mit einer Patrone, wenn sie im Röhrenmagazin verschwindet */
const SHELL_IN = 0.72;

export const weaponSpeedScale = (g: GunState) => {
  const def = activeWeapon(g);
  let s = def.speedFactor;
  if (g.zoom >= 0) s *= 0.62;
  return s;
};

/**
 * Ein Tick der Waffenlogik. Feuerrate, Magazin, Nachladen und Wechsel werden hier erzwungen –
 * der Server nutzt exakt diese Funktion, daher sind manipulierte Schussfrequenzen wirkungslos.
 */
export function stepWeapon(g: GunState, cmd: UserCmd, dt: number, m: MotionContext, playerSeed: number, opts?: { canFire?: boolean; aim?: { yaw: number; pitch: number }; keepNades?: boolean }): WeaponStepResult {
  const res: WeaponStepResult = { shots: [], throwGrenade: null, melee: null, events: [] };
  g.time += dt;
  const canFire = opts?.canFire ?? true;

  if (cmd.sw) {
    if (switchTo(g, cmd.sw as WeaponSlot)) res.events.push('draw');
  }
  // automatische Rückkehr nach Granatenwurf
  if (g.switchAt > 0 && g.time >= g.switchAt) {
    g.switchAt = 0;
    if (g.grenades.length > 0 && g.active === 4) {
      g.grenadeSel = Math.min(g.grenadeSel, g.grenades.length - 1);
      g.drawEnd = g.time + 0.4;
    } else {
      const back = g.slots[g.returnSlot as 1 | 2 | 3] ? g.returnSlot : 3;
      g.active = 4; // erzwingt Wechsel
      switchTo(g, back);
    }
    res.events.push('draw');
  }

  let def = activeWeapon(g);
  const held = activeHeld(g);
  const attack = (cmd.buttons & BTN.ATTACK) !== 0;
  const attack2 = (cmd.buttons & BTN.ATTACK2) !== 0;
  const attackPressed = attack && !g.attackHeld;
  const attack2Pressed = attack2 && !g.attack2Held;
  g.attackHeld = attack;
  g.attack2Held = attack2;

  // Schrotflinte: Patrone für Patrone; wer mit geladener Waffe abdrückt, bricht ab und schießt sofort
  if (g.reloadEnd > 0 && held && def.shells) {
    const k = g.mod?.reload ?? 1,
      last = g.reloadEnd - (def.shells.end + (g.loadEmpty ? def.shells.pump : 0)) * k;
    while (g.loadsLeft > 0 && held.reserve > 0 && g.time >= last - (g.loadsLeft - SHELL_IN) * def.shells.each * k) {
      held.mag++;
      held.reserve--;
      g.loadsLeft--;
    }
    if (attackPressed && canFire && held.mag > 0) {
      g.reloadEnd = 0;
      res.events.push('reloadStop');
    }
  }
  // Nachladen abschließen
  if (g.reloadEnd > 0 && g.time >= g.reloadEnd && held) {
    const take = Math.max(0, Math.min(def.shells ? g.loadsLeft : magOf(g, def) - held.mag, held.reserve));
    held.mag += take;
    held.reserve -= take;
    g.reloadEnd = 0;
    res.events.push('reloaded');
  }

  // Rückstoß- und Streuungserholung
  const sinceShot = g.time - g.lastShot;
  g.accum = Math.max(0, g.accum - def.spread.recovery * dt);
  // Automatik: erst wenn eine Gelegenheit zum Weiterschießen ausgelassen wurde (der nächste Schuss liegt höchstens einen Tick
  // später). Langsame Waffen kehren schon vor dem nächsten Schuss zurück, sonst stünde das Bild sekundenlang schief.
  const wait = Math.min(def.fireInterval, RECOIL_WAIT);
  if (sinceShot > Math.max(wait * 1.15, wait + dt)) {
    // exponentiell plus ein fester Anteil: schnell zurück und ohne langes Nachkriechen auf dem letzten Grad
    const size = Math.hypot(g.recoilPitch, g.recoilYaw);
    const k = size > 0 ? Math.max(0, Math.exp(-def.recoilRecovery * dt) - (RECOIL_SETTLE * dt) / size) : 0;
    g.recoilPitch *= k;
    g.recoilYaw *= k;
    g.shotsFired = Math.max(0, g.shotsFired - def.recoilRecovery * 2.2 * dt);
    if (Math.abs(g.recoilPitch) < 0.01) g.shotsFired = 0;
  }

  const ready = g.time >= g.drawEnd && g.time >= g.nextFire && g.reloadEnd === 0 && canFire;

  // --- Granaten ---
  if (def.category === 'grenade') {
    if (g.pin === 0 && ready && g.switchAt === 0) {
      if (attackPressed) {
        g.pin = 1;
        res.events.push('pin');
      } else if (attack2Pressed) {
        g.pin = 2;
        res.events.push('pin');
      }
    } else if (g.pin !== 0) {
      const released = g.pin === 1 ? !attack : !attack2;
      if (released) {
        const kind = g.grenades[g.grenadeSel];
        res.throwGrenade = { kind, lob: g.pin === 2 };
        if (!opts?.keepNades) g.grenades.splice(g.grenadeSel, 1);
        g.pin = 0;
        g.nextFire = g.time + def.fireInterval;
        g.switchAt = g.time + 0.45;
      }
    }
    return res;
  }

  // --- Messer ---
  if (def.category === 'knife') {
    if (ready && (attack || attack2)) {
      res.melee = { heavy: attack2 && !attack };
      g.nextFire = g.time + (res.melee.heavy ? 1.0 : def.fireInterval);
    }
    return res;
  }

  if (!held) return res;

  // Zoom umschalten
  if (attack2Pressed && def.zoom && g.time >= g.drawEnd && g.reloadEnd === 0) {
    g.zoom = g.zoom + 1 >= def.zoom.length ? -1 : g.zoom + 1;
    res.events.push('zoom');
  }

  // Nachladen starten
  const wantReload = (cmd.buttons & BTN.RELOAD) !== 0 || (attack && held.mag === 0 && ready);
  const size = magOf(g, def);
  if (wantReload && g.reloadEnd === 0 && held.mag < size && held.reserve > 0 && g.time >= g.drawEnd) {
    g.loads = g.loadsLeft = Math.min(size - held.mag, held.reserve);
    g.loadEmpty = held.mag === 0;
    g.reloadEnd = g.time + reloadTimeOf(g);
    g.zoom = -1;
    g.shotsFired = 0;
    res.events.push('reload');
    return res;
  }

  // Feuern
  const trigger = def.auto ? attack : attackPressed;
  if (trigger && ready) {
    if (held.mag <= 0) {
      if (attackPressed) res.events.push('dry');
      return res;
    }
    def = activeWeapon(g);
    const inacc = currentInaccuracy(g, def, m);
    const idx = Math.min(Math.floor(g.shotsFired), def.pattern.length - 1);
    const [py, pp] = def.pattern[idx];
    // Schuss geht in aktuelle Blickrichtung inkl. bisherigem Rückstoß; danach steigt der Rückstoß.
    const clicked = attackPressed && !!cmd.click;
    const aim = clicked && opts?.aim ? opts.aim : cmd;
    const shot: ShotRequest = {
      weapon: def,
      yaw: aim.yaw - g.recoilYaw * DEG,
      pitch: aim.pitch + g.recoilPitch * DEG,
      inaccuracy: inacc,
      seed: hash32(playerSeed, g.shotCounter, cmd.seq),
      back: clicked ? cmd.click![0] : 0,
    };
    res.shots.push(shot);
    g.shotCounter++;
    held.mag--;
    g.recoilYaw += py;
    g.recoilPitch += pp;
    g.shotsFired += 1;
    g.accum = Math.min(def.spread.max, g.accum + def.spread.perShot);
    g.lastShot = g.time;
    // Dauerfeuer: Die Feuerrate zählt ab dem Zeitpunkt, an dem der Schuss fällig war – sonst rundet jeder Tick sie nach unten
    g.nextFire = (attackPressed ? g.time : Math.max(g.nextFire, g.drawEnd, g.time - dt)) + def.fireInterval * (g.mod?.interval ?? 1);
    if (def.category === 'sniper') g.zoom = g.zoom >= 0 ? g.zoom : -1;
  }
  return res;
}

/** Deterministische Richtungen einer Salve (Schrot: mehrere Pellets). */
export function shotDirections(s: ShotRequest): Vec3[] {
  const rnd = mulberry32(s.seed);
  const out: Vec3[] = [];
  for (let p = 0; p < s.weapon.pellets; p++) {
    // Mittenbetonte Streuung: Radius = inacc · u, Winkel gleichverteilt
    const r = s.inaccuracy * DEG * (s.weapon.pellets > 1 ? Math.sqrt(rnd()) : rnd());
    const a = rnd() * Math.PI * 2;
    const yaw = s.yaw + Math.cos(a) * r;
    const pitch = s.pitch + Math.sin(a) * r;
    const cp = Math.cos(pitch);
    out.push({ x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp });
  }
  return out;
}

/** Schadensberechnung inkl. Distanz, Trefferzone, Rüstung. */
export function computeDamage(
  def: WeaponDef,
  region: HitRegion,
  distance: number,
  armor: number,
  helmet: boolean,
  penetrationFactor = 1,
): { health: number; armor: number } {
  let dmg = def.damage * Math.pow(def.falloff, distance / 10) * HIT_MULT[region] * penetrationFactor;
  const armored = armor > 0 && (region === 'chest' || region === 'stomach' || (region === 'head' && helmet));
  if (!armored) return { health: Math.round(dmg), armor: 0 };
  const hp = dmg * def.armorPen;
  const ap = Math.min(armor, (dmg - hp) * 0.5);
  return { health: Math.round(hp), armor: Math.round(ap) };
}
