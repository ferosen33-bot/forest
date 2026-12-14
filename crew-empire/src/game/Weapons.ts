// Waffen: was es gibt, ab welchem Level, was sie kosten und wie sie treffen.
// Reine Daten und Rechenregeln (ohne Three.js) – damit testbar und überall gleich.

export type WeaponId = 'fists' | 'bat' | 'pistol' | 'shotgun' | 'smg' | 'rifle';

/** Reihenfolge = Nummer im Netz (nicht umsortieren, nur hinten anhängen) */
export const WEAPON_IDS: readonly WeaponId[] = ['fists', 'bat', 'pistol', 'shotgun', 'smg', 'rifle'];

export interface WeaponDef {
  id: WeaponId;
  name: string;
  icon: string;
  /** ab diesem Level im Waffenladen erhältlich */
  level: number;
  price: number;
  /** Schaden pro Treffer (Schrot: pro Kugel) */
  damage: number;
  /** Reichweite in Metern */
  range: number;
  /** Sekunden zwischen zwei Schüssen / Schlägen */
  rate: number;
  /** Schrotkugeln pro Schuss (1 = normale Waffe) */
  pellets: number;
  /** Grundgenauigkeit 0..1 (Trefferchance aus kurzer Entfernung im Stand) */
  acc: number;
  /** Schuss pro Magazin (0 = Nahkampf) */
  mag: number;
  /** Nachladen in Sekunden */
  reload: number;
  /** Munitionspaket im Laden: Anzahl und Preis */
  pack: number;
  packPrice: number;
  /** höchstens so viel Munition tragen */
  maxAmmo: number;
  /** mit beiden Händen gehalten */
  twoHanded: boolean;
  text: string;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  fists: { id: 'fists', name: 'Fäuste', icon: '👊', level: 1, price: 0, damage: 0, range: 1.5, rate: 0.45, pellets: 1, acc: 1, mag: 0, reload: 0, pack: 0, packPrice: 0, maxAmmo: 0, twoHanded: false, text: 'Immer dabei' },
  bat: { id: 'bat', name: 'Baseballschläger', icon: '🏏', level: 2, price: 150, damage: 22, range: 1.9, rate: 0.6, pellets: 1, acc: 1, mag: 0, reload: 0, pack: 0, packPrice: 0, maxAmmo: 0, twoHanded: true, text: 'Nahkampf, fast doppelt so stark wie die Faust' },
  pistol: { id: 'pistol', name: 'Pistole', icon: '🔫', level: 4, price: 900, damage: 18, range: 30, rate: 0.35, pellets: 1, acc: 0.9, mag: 12, reload: 1.3, pack: 24, packPrice: 60, maxAmmo: 240, twoHanded: false, text: '12 Schuss, handlich und genau' },
  shotgun: { id: 'shotgun', name: 'Schrotflinte', icon: '💥', level: 7, price: 2200, damage: 8, range: 14, rate: 0.9, pellets: 7, acc: 0.95, mag: 6, reload: 2.2, pack: 12, packPrice: 90, maxAmmo: 96, twoHanded: true, text: 'Verheerend auf kurze Distanz' },
  smg: { id: 'smg', name: 'Maschinenpistole', icon: '🔫', level: 10, price: 3800, damage: 9, range: 26, rate: 0.09, pellets: 1, acc: 0.7, mag: 30, reload: 1.8, pack: 60, packPrice: 120, maxAmmo: 480, twoHanded: true, text: 'Dauerfeuer, 30 Schuss' },
  rifle: { id: 'rifle', name: 'Sturmgewehr', icon: '🎯', level: 14, price: 6500, damage: 30, range: 45, rate: 0.2, pellets: 1, acc: 0.88, mag: 30, reload: 2.0, pack: 30, packPrice: 150, maxAmmo: 300, twoHanded: true, text: 'Große Reichweite, hoher Schaden' },
};

/** Was im Waffenladen steht (Reihenfolge = Freischaltung) */
export const SHOP_WEAPONS: readonly WeaponId[] = ['bat', 'pistol', 'shotgun', 'smg', 'rifle'];

export const isGun = (id: WeaponId): boolean => WEAPONS[id].mag > 0;

/** noch gesperrt für dieses Level? */
export function weaponLocked(id: WeaponId, level: number): boolean {
  return level < WEAPONS[id].level;
}

/** Netz-Nummer → Waffe (ungültig = Fäuste) */
export function weaponByIndex(n: unknown): WeaponId {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < WEAPON_IDS.length ? WEAPON_IDS[n] : 'fists';
}

/** Schaden nimmt ab der halben Reichweite ab, am Ende bleibt die Hälfte */
export function falloff(dist: number, range: number): number {
  if (dist <= range * 0.5) return 1;
  if (dist >= range) return 0.5;
  return 1 - ((dist - range * 0.5) / (range * 0.5)) * 0.5;
}

/** Trefferchance: weiter weg und in Bewegung ungenauer */
export function hitChance(def: WeaponDef, dist: number, moving: boolean): number {
  const c = def.acc - (dist / def.range) * 0.35 - (moving ? 0.15 : 0);
  return Math.min(0.98, Math.max(0.15, c));
}

/** Wie viele Schrotkugeln treffen (nah fast alle, am Ende der Reichweite ein Viertel) */
export function pelletHits(def: WeaponDef, dist: number, rand: () => number): number {
  const p = Math.min(1, Math.max(0.25, 1.15 - dist / def.range));
  let n = 0;
  for (let i = 0; i < def.pellets; i++) if (rand() < p) n++;
  return n;
}

/**
 * Zielhilfe: bestes Ziel im Kegel vor dem Schützen.
 * @param dir Blickrichtung (x, z), muss nicht normiert sein
 * @param cone halber Öffnungswinkel in rad
 * @returns Index in `cands` oder −1
 */
export function pickTarget(origin: { x: number; z: number }, dir: { x: number; z: number }, cands: readonly { x: number; z: number }[], range: number, cone: number): number {
  const dl = Math.hypot(dir.x, dir.z) || 1;
  const fx = dir.x / dl, fz = dir.z / dl;
  let best = -1, bestScore = Infinity;
  for (let i = 0; i < cands.length; i++) {
    const dx = cands[i].x - origin.x, dz = cands[i].z - origin.z;
    const d = Math.hypot(dx, dz);
    if (d > range || d < 0.05) continue;
    const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / d)));
    // ganz nah (Nahkampf-Abstand) zählt auch seitlich
    if (ang > cone && d > 2) continue;
    const score = ang * 8 + d / range;
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}

/** Spielerbesitz an Waffen und Munition (Teil des Spielstands) */
export interface Arsenal {
  /** gekaufte Waffen (Fäuste hat jeder) */
  owned: WeaponId[];
  /** Munition je Schusswaffe (inkl. Magazin) */
  ammo: Partial<Record<WeaponId, number>>;
  /** ausgerüstet */
  equipped: WeaponId;
}

export function newArsenal(): Arsenal {
  return { owned: [], ammo: {}, equipped: 'fists' };
}

/** Gespeichertes Arsenal prüfen (alter Spielstand, Cloud) */
export function cleanArsenal(raw: unknown): Arsenal {
  const a = newArsenal();
  if (!raw || typeof raw !== 'object') return a;
  const r = raw as Record<string, unknown>;
  if (Array.isArray(r.owned)) {
    for (const id of r.owned) if (WEAPON_IDS.includes(id as WeaponId) && id !== 'fists' && !a.owned.includes(id as WeaponId)) a.owned.push(id as WeaponId);
  }
  const ammo = r.ammo && typeof r.ammo === 'object' ? (r.ammo as Record<string, unknown>) : {};
  for (const id of a.owned) {
    const v = ammo[id];
    const def = WEAPONS[id];
    if (def.mag > 0 && typeof v === 'number' && Number.isFinite(v)) {
      const n = Math.max(0, Math.min(def.maxAmmo, Math.floor(v)));
      if (n) a.ammo[id] = n;
    }
  }
  const eq = r.equipped as WeaponId;
  a.equipped = a.owned.includes(eq) ? eq : 'fists';
  return a;
}

/** Munitionspaket dazu (bis zum Maximum). Gibt die tatsächlich hinzugefügte Menge zurück. */
export function addAmmo(a: Arsenal, id: WeaponId, n: number): number {
  const def = WEAPONS[id];
  const have = a.ammo[id] ?? 0;
  const add = Math.max(0, Math.min(n, def.maxAmmo - have));
  if (add) a.ammo[id] = have + add;
  return add;
}

/** Nächste Waffe beim Durchschalten (Fäuste → eigene Waffen in Ladenreihenfolge → Fäuste) */
export function nextWeapon(a: Arsenal): WeaponId {
  const list: WeaponId[] = ['fists', ...SHOP_WEAPONS.filter((id) => a.owned.includes(id))];
  const i = list.indexOf(a.equipped);
  return list[(i + 1) % list.length];
}

// ---------------------------------------------------------------- Schüsse im Netz

/** Kopftreffer zählen doppelt */
export const HEAD_MULT = 2;
/** höchstens so viele Treffer pro Meldung (je Feld 6 Bit) */
export const MAX_HITS = 63;
/** Aus dem Autofenster geht nur, was man mit einer Hand halten kann */
export const DRIVE_BY: readonly WeaponId[] = ['pistol', 'smg'];
export const canDriveBy = (id: WeaponId): boolean => DRIVE_BY.includes(id);

/**
 * Treffermeldung fürs Netz: Der Schütze meldet nur, WIE OFT er getroffen hat (davon Kopftreffer) –
 * den Schaden rechnet der Getroffene selbst aus.
 */
export function encodeHits(hits: number, heads: number): number {
  const h = Math.max(0, Math.min(MAX_HITS, Math.floor(hits)));
  const k = Math.max(0, Math.min(h, Math.floor(heads)));
  return h + k * 64;
}

export function decodeHits(n: number): { hits: number; heads: number } {
  const v = Math.max(0, Math.floor(n)) & 4095;
  const hits = v & 63;
  return { hits, heads: Math.min(hits, v >> 6) };
}

/** Schaden aus Treffern: eigene Waffentabelle, eigene Entfernung, Kopftreffer doppelt */
export function shotDamage(id: WeaponId, hits: number, heads: number, dist: number): number {
  const def = WEAPONS[id];
  if (def.mag <= 0 || dist > def.range + 6 || hits <= 0) return 0;
  const per = def.damage * falloff(dist, def.range);
  return Math.round(per * (hits + Math.min(heads, hits) * (HEAD_MULT - 1)));
}

/** Feuerraten-Guthaben beim Getroffenen: höchstens so viele Schüsse auf einmal */
export const SHOT_BURST = 3;

/** Guthaben an Schüssen auffüllen – genau so schnell, wie die Waffe schießen kann (+25 % Spielraum fürs Netz) */
export function refillShots(id: WeaponId, tokens: number, elapsed: number): number {
  const def = WEAPONS[id];
  if (def.mag <= 0) return 0;
  return Math.min(SHOT_BURST, Math.max(0, tokens) + (Math.max(0, elapsed) / def.rate) * 1.25);
}

/**
 * Wie viele Treffer sind glaubhaft? Nicht mehr Kugeln, als der Schütze laut seinem Schusszähler
 * seit der letzten Meldung abgefeuert hat, und nicht mehr, als das Feuerraten-Guthaben hergibt.
 * @param fired Zähler-Fortschritt seit der letzten angenommenen Meldung
 * @param tokens Guthaben aus refillShots
 */
export function allowedHits(id: WeaponId, fired: number, tokens: number): number {
  const def = WEAPONS[id];
  if (def.mag <= 0 || fired <= 0) return 0;
  return Math.min(fired, Math.floor(tokens + 1e-9), def.mag) * def.pellets;
}
