import { newGunState, PF, reloadSeconds, weaponByIndex, WEAPON_BY_ID, type GunState, type PlayerSnap, type ReloadInfo, type SelfState } from '@strike/shared';

export type MateState = NonNullable<SelfState['mates']>[number];

/** Wem man zuschaut: bleibt beim selben Spieler, solange er lebt; `dir` springt zum nächsten oder vorigen. */
export function pickMate(alive: readonly number[], cur: number | null, dir = 0): number | null {
  if (!alive.length) return null;
  const s = [...alive].sort((a, b) => a - b);
  if (cur === null) return s[0];
  const i = s.indexOf(cur);
  if (i >= 0) return s[(((i + dir) % s.length) + s.length) % s.length];
  if (dir < 0) return s.filter((x) => x < cur).at(-1) ?? s[s.length - 1];
  return s.find((x) => x > cur) ?? s[0];
}

/**
 * Waffenzustand eines anderen Spielers für die Ich-Ansicht (Zuschauen, Killcam). Aus dem Snapshot sind Waffe,
 * Nachladen und Zielfernrohr bekannt; Magazin und Rückstoß kommen bei Mitspielern dazu, sonst gilt ein volles Magazin.
 */
export class ViewGun {
  readonly gun: GunState = newGunState();
  private who = -1;
  private weapon = -1;
  private flags = 0;

  update(who: number, row: PlayerSnap, reload: ReloadInfo | null, now: number, mate?: MateState): { gun: GunState; /** 1 = Schlag, 2 = Stich */ melee: 0 | 1 | 2; thrown: boolean } {
    const g = this.gun;
    const def = weaponByIndex(row[8]) ?? WEAPON_BY_ID.knife;
    const fresh = who !== this.who;
    g.time = now;
    if (fresh || row[8] !== this.weapon) {
      // Beim Umschalten auf einen anderen Spieler ist die Waffe schon in der Hand
      g.drawEnd = fresh ? 0 : now + def.drawTime;
      this.weapon = row[8];
      this.who = who;
    }
    const slot = def.category === 'grenade' ? 4 : def.category === 'knife' ? 3 : 1;
    g.slots = { 1: null, 2: null, 3: null };
    g.grenades = slot === 4 ? [def.grenade!] : [];
    g.grenadeSel = 0;
    g.active = slot;
    const mag = mate ? mate[1] : reload ? (reload.empty ? 0 : Math.max(1, def.magSize - reload.n)) : def.magSize;
    if (slot !== 4) g.slots[slot] = { id: def.id, mag, reserve: mate ? mate[2] : def.reserve };
    g.loadEmpty = reload?.empty ?? false;
    g.loads = reload?.n ?? 0;
    g.reloadEnd = reload ? now + (1 - reload.r) * reloadSeconds(def, reload.empty, reload.n) : 0;
    g.zoom = row[7] & PF.ZOOM ? Math.max(0, mate?.[5] ?? 0) : -1;
    g.pin = row[7] & PF.PIN ? (row[7] & PF.ALT ? 2 : 1) : 0;
    g.recoilYaw = mate?.[6] ?? 0;
    g.recoilPitch = mate?.[7] ?? 0;
    const before = fresh ? row[7] : this.flags;
    this.flags = row[7];
    const rose = (bit: number) => !(before & bit) && !!(row[7] & bit);
    return { gun: g, melee: rose(PF.MELEE) ? (row[7] & PF.ALT ? 2 : 1) : 0, thrown: rose(PF.THROWN) };
  }
}
